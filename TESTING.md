# PigeonPost Testing

## Philosophy

- Correctness first. The domain and application layers hold the logic that must be right; they
  are covered to 100%.
- No mock libraries. Collaborators are exercised through real implementations or small, hand-written
  fakes that implement the same interfaces (with error-injection fields). This keeps tests honest
  about real behaviour.
- Deterministic. The domain never reads the wall clock; time is injected via a `Clock`, so
  time-dependent behaviour is reproducible.

## The coverage gate

There is a hard 100% coverage gate on the correctness core:

- `internal/domain`
- `internal/application`

`./test.ps1` runs these steps in order:

1. `gofmt -l .` over the whole tree; any file it names fails the run.
2. `go vet ./...`.
3. `go test ./...` with a coverage profile; any failing test fails the run.
4. Prints the full per-function coverage report, then fails if any function in `internal/domain` or
   `internal/application` is below 100%.

The two cheap checks run first, so a formatting slip is reported in seconds rather than after a full
coverage run.

`go vet` earns its own step even though `go test` applies a few of the same analysers. That subset is
short (printf and a handful of others), so anything outside it, a copied lock or a malformed struct
tag, reaches nothing without the explicit step.

```powershell
./test.ps1          # check formatting, vet, run tests and enforce the gate
./test.ps1 -Html    # also open the HTML coverage report
go test ./...       # plain run without the gate
```

### Reading a result

Read the exit code, not the last line of output. `./test.ps1` exits 0 only when every step passed and
ends by printing that the coverage gate passed. Any failing step stops the script with a non-zero exit
code: a formatting failure lists the files to run `gofmt -w` on, a gate failure lists the uncovered
functions in red and a vet or test failure leaves its own output above the error.

```powershell
pwsh -File ./test.ps1; $LASTEXITCODE
```

Whole-repo 100% is deliberately not the target. The layers below only orchestrate live network I/O,
a native GUI, Win32 system calls or process startup; forcing coverage there would mean mocking the
operating system, which the no-mocks policy rejects. Instead, the *logic* in each of those packages
is factored into pure functions that are fully tested; the thin I/O shell is excluded and
documented here.

## What is tested and how

| Layer | Test type | Real resource |
|---|---|---|
| `internal/domain` | pure unit | none |
| `internal/application` | unit against hand-written fakes | none |
| `internal/infrastructure/storage` | integration against a real SQLite file | temp dir |
| `internal/infrastructure/message` | unit on the RFC 5322 MIME builder | none |
| `internal/infrastructure/mailparse` | unit on the MIME body parsing, HTML sanitising, URL linkifying (bare and markdown-labelled links, solo-line button marking), image and CSS-background parking, hidden-preheader removal that keeps MJML layout wrappers and the outgoing embedded-image extraction (data: URI to cid part) | none |
| `internal/infrastructure/mailrouter` | unit on the per-protocol dispatch | none |
| `internal/infrastructure/smtp` | unit on the mailbox-refused and app-password detectors and the marking they feed, the marking of a temporary AUTH reply (421 and 454) as the server being unavailable while 432 and 535 stay refusals, plus `Send` against a scripted loopback SMTP server (a server that drops the connection at QUIT after accepting the message still counts as delivered); MIME building lives in `message` | local TCP server |
| `internal/infrastructure/imap` | unit on the source adapter's pure helpers (parsing moved to `mailparse`), plus, driven against a scripted local IMAP server: the fetch and sign-in paths; the listing that refreshes a settled folder (UIDs and flags only) and the by-UID fetch of only its new messages; the bulk commands (`SetSeenMany`, `MoveMany`, `DeleteMany`: one login per folder, UID chunking, the command each sends); the replay of pending flag and tag changes (one connection per folder, settled only where the server's read-back agrees); a session replacing a connection the client closed; the IDLE watcher reading only a grown inbox as an arrival; the parked connection that actions reuse (one login across several actions, a dropped or silent connection replaced, logout at the idle limit, never reused for an account edited to another server) | local TCP server |
| `internal/infrastructure/pop3` | unit on the response and UIDL parsing, the client's protocol handling against a scripted server and the batched delete against a loopback server; live download excluded | local TCP server |
| `internal/infrastructure/ics` | unit on the RFC 5545 codec round-trip, recurrence and scheduling payloads | none |
| `internal/infrastructure/recurrence` | unit on RRULE expansion and truncation | none |
| `internal/infrastructure/vcard` | unit on the vCard codec round-trip, the vCard 2.1 reading and the passthrough that keeps the properties the model does not hold | none |
| `internal/infrastructure/csv` | unit on the Outlook CSV codec round-trip | none |
| `internal/infrastructure/rulefile` | unit on the rules-file JSON codec: the round trip of every field, the readable shape (indented, ending in a newline, no folder id in it), an empty export and the refusals (not a rules file, malformed JSON, a later format version) | none |
| `internal/infrastructure/caldav` | unit against a local stub CalDAV server (httptest) | local HTTP server |
| `internal/infrastructure/oauth` | unit against stubbed token endpoints (httptest) | local HTTP server |
| `internal/infrastructure/remoteimage` | unit on the SSRF guard and the resolver for both parked images and parked CSS backgrounds, against local stub servers (httptest) and an injected fetch seam | local HTTP server |
| `internal/infrastructure/update` | unit on the GitHub latest-release source via an injected HTTP client | none |
| `internal/infrastructure/errlog` | unit on the append, the one-line-per-failure encoding and the rollover | temp dir |
| `internal/infrastructure/runlog` | unit on the start line, starting an oversized log afresh, a folder it cannot make and log lines reaching the file; the Windows error-output redirect excluded | temp dir |
| `internal/infrastructure/keychain` | unit via go-keyring's in-memory mock | none |
| `internal/infrastructure/taskbar` | unit on the pure label formatting and the balloon-suppression rule, plus a source scan holding the chime call in `Notify` rather than in the balloon; Win32 overlay excluded | none |
| `internal/infrastructure/sound` | unit on the three chimes' synthesis and WAV encoding, including that they are scored with different note counts and render to different audio; the winmm playback call excluded | none |
| `internal/installer` | unit on payload extraction and paths | temp dir |
| `main` (the Wails facade) | unit on its pure helpers only: mailto parsing, attachment decoding and the encoding that hands a reopened draft's files back to the composer (round-tripped through the decoder), the Outbox row mapping, the mail-error translations with their recording of the error each replaces, the sync entry points recording every failure once, a lost Sent copy recorded rather than reported as a failed send, the resurfaced-snooze notification text with its wire mapping, the rule-backfill error summariser and how a partly refused run carries its counts, the reminder filter that skips occurrences a sleep left behind with the occurrence end it measures against, the link-scheme check that decides which URLs reach the operating system (matched case-insensitively), the recording of a snooze that came due with its message gone, the outbox recovery's logging, the count of a partly refused bulk action, plus the DTO wire shape; two source scans hold the send and account-setup surfaces to routing their errors through the translator | none |
| `tests/structural` | AST scan of the source tree | file reads |

## Coverage floors

Only the two gated packages have an enforced floor. Every other figure is the statement coverage
`go test ./... -cover` measured, recorded with the reason the remainder is uncovered; it is a reading,
not a gate.

| Package | Coverage | Notes |
|---|---|---|
| internal/domain | 100% | gated |
| internal/application | 100% | gated |
| internal/infrastructure/message | 100% | the RFC 5322 MIME builder (pure): multipart assembly, the inline-image related nesting, outgoing linkify, quoted-printable text parts |
| internal/infrastructure/mailrouter | 100% | per-protocol dispatch (pure) |
| internal/infrastructure/errlog | 100% | the mail-error log: append, rollover, the nil case, an unwritable location and concurrent writers |
| internal/infrastructure/keychain | 100% | account and CalDAV calendar password paths via go-keyring's in-memory mock |
| internal/infrastructure/rulefile | ~97% | the rules-file codec (pure): the field round trip, the readable shape, the empty and unscoped cases and every refusal; only the `json.MarshalIndent` error branch is uncovered, which a plain struct tree cannot reach |
| internal/infrastructure/recurrence | ~97% | RRULE expansion and truncation; a few defensive edges uncovered |
| internal/infrastructure/vcard | ~98% | vCard codec round-trip, vCard 2.1 reading and the passthrough |
| internal/infrastructure/sound | ~97% | the three notification chimes' synthesis, normalisation and WAV encoding (pure); only the winmm playback call is excluded |
| internal/infrastructure/oauth | ~95% | token flow against stubbed endpoints; real-network edges excluded |
| internal/infrastructure/update | ~88% | the GitHub latest-release source against an injected fake client; the live-wired constructor and defensive request/read branches excluded |
| internal/infrastructure/mailparse | ~94% | MIME body parsing, HTML sanitising, URL linkifying, image and CSS-background parking (including the font-source exception) and hidden-preheader removal that keeps MJML layout wrappers and mso-hide content (pure); a few defensive decode branches uncovered |
| internal/infrastructure/ics | ~94% | RFC 5545 codec round-trip, recurrence and scheduling payloads |
| internal/infrastructure/remoteimage | ~92% | the SSRF guard and the resolver for parked images and parked CSS backgrounds against stub servers; the live-wired constructor excluded |
| internal/infrastructure/csv | ~96% | Outlook CSV codec round-trip |
| internal/infrastructure/caldav | ~82% | request and parse logic against a stub server; live-server edges and the live-wired writer factory excluded |
| internal/infrastructure/storage | ~80% | logic and error paths covered, including keyset message pagination, the atomic tag-keyword and flag-pending sync writes, the folder-baseline mark, the archive reporting no unread on any surface and a flag change reaching every cached copy of its message; see exclusions |
| internal/infrastructure/imap | ~76% | the source adapter's pure helpers plus the fetch, listing, sign-in, bulk, replay, parked-connection and IDLE growth paths against a scripted local server; the wire-to-domain and HTML logic lives in `mailparse`; excluded: live append (Drafts and Sent), the one-message flag and tag setters, copy, folder create, rename and delete, the body fetch and the IDLE watcher's reconnect loop |
| internal/infrastructure/smtp | ~78% | the detectors, `authError`, the temporary-reply marking and `Send` against a scripted loopback server; the OAuth and keychain branches of the SASL client setup excluded |
| internal/infrastructure/runlog | ~63% | opening, the start line, the size reset and the logger redirect covered; the Windows call that points the process's error output at the file excluded |
| internal/infrastructure/pop3 | ~57% | response and UIDL parsing, the client protocol and the batched delete covered against scripted servers; the source's live sign-in and download excluded |
| internal/installer | ~22% | extract and paths covered; Win32 side effects excluded |
| internal/infrastructure/taskbar | ~17% | the pure label formatting, the balloon-suppression rule and the no-op stub covered; the Windows-only Win32 overlay excluded, with a source scan standing in for the chime's placement inside it |
| main package | ~12% | composition root and the Wails facade, excluded; the covered statements are the package's own pure helpers, each listed in the `main` row of the table above |
| installer app, tools/genicons, tools/stampassets | 0% | GUI and one-shot tooling, excluded |

## Documented exclusions (and why)

- **The IMAP paths no scripted test reaches** (in `imap/source_actions.go` and `imap/source_fetch.go`:
  the append to Drafts and Sent, the one-message flag and tag setters, copy, folder create, rename and
  delete and the body fetch; in `imap/idle.go`, the watcher's reconnect loop) and **the live POP3 sign-in
  and download** (`pop3/source.go`): these dial a real server, authenticate and stream data. The IMAP
  path also sits behind a skippable integration test (below). The rest of the IMAP adapter is no longer
  excluded: `fakeserver_test.go` scripts just enough of an IMAP server on a loopback port to drive a real
  client through it, which is what lets the body-structure fallback and the sign-in marking be proved
  against errors the mail library itself produced rather than against strings written beside the
  assertions. It can also record every command it receives and advertise extra capabilities, so
  `source_bulk_test.go` asserts what a bulk mark-read, move or delete puts on the wire: one login per
  folder, UIDs chunked by `bulkBatchSize`. Advertising MOVE matters there: without it the mail library
  falls back to COPY, STORE `\Deleted` and EXPUNGE. The same server drives the folder listing, the
  flag and tag replay, the parked connection and the IDLE watcher's growth check. SMTP `Send` runs
  against a hand-written loopback server in `transport_send_test.go`; POP3's client and batched delete
  run against scripted servers too. The pure logic is separated out and covered independently: MIME
  body parsing plus HTML sanitising and image-blocking in the shared `internal/infrastructure/mailparse`
  package, the RFC 5322 MIME builder in `internal/infrastructure/message`, plus the response and UIDL
  parsing in `pop3`.
- **The run log's Windows error-output redirect** (`runlog/output_windows.go`): it repoints the whole
  process's error output at the file, so a test calling it would redirect the test process's own.
- **Live CalDAV, OAuth and remote-image network paths** (`caldav`, `oauth`, `remoteimage`): the
  request, parse and guard logic is tested against local `httptest` stub servers; the live-wired
  constructors and real-network edges (a real CalDAV server, the browser hand-off, a real image host)
  are excluded.
- **Windows taskbar overlay** (`taskbar/overlay_windows.go`): the Win32 `ITaskbarList3` calls that draw
  the unread badge are Windows-only and build-tagged; the no-op stub and the pure label formatting are
  covered.
- **Notification chime playback** (`sound/play_windows.go`): the `winmm` `PlaySound` call and the
  `Play` entry point that reaches it would make an audible noise on every test run. The synthesis
  behind it is pure and fully covered, down to the WAV header fields and the fades at both ends, so
  what is excluded is the syscall alone.
- **Win32 side effects** (`installer/windows.go`): registry writes, shortcut creation and shell-folder
  resolution. These mutate the real machine and are verified by running the installer, not in unit
  tests.
- **Installer GUI** (`installer/`, a Wails app) and its facade: driven by the WebView, verified by
  running the setup program, not by unit tests.
- **Composition root and startup** (the whole `main` package: `main.go` plus the Wails facade files,
  namely `app.go`, one binding file per feature surface (accounts, mail, folders, send, draft recovery,
  outbox, snooze, tags, rules, rules files, templates and their files, calendar, CalDAV, contacts, scheduling, export, `.eml`
  files, updates and About), the background goroutines (the new-mail notifier, the reminder scheduler, the outbox
  dispatcher and the snooze scheduler) plus the DTO mappers and clock), the **icon tool**
  (`tools/genicons`) and the **site asset stamper** (`tools/stampassets`): wiring and one-shot programs, verified by the app and the build succeeding. The
  exclusion is the wiring, not the whole package: the pure helpers that do live here carry their own
  unit tests. `rulesapi_test.go` is the one to copy when adding another: it asserts on the DTO's
  marshalled JSON bytes rather than on a hand-written fixture, because a Go nil slice encodes as
  `null` while the generated front-end type declares an array; only the real encoder output shows
  that. The same file pins the rule-backfill progress DTO for a different reason: that one travels on
  a Wails event rather than as a binding's return, so Wails generates no TypeScript type for it and
  the front end's interface is hand-written. Nothing type-checks the two against each other, so the
  encoder output is what holds them in step.
- **A few defensive branches in storage** (a commit failing after a successful transaction, a driver
  read error mid-iteration): not reachably triggerable with a real SQLite file.

## Migration tests

A migration that backfills or rewrites data decides how an existing installation behaves the moment it
updates, which a fresh database can never exercise: applied to an empty schema every backfill is a
no-op and passes vacuously. Those steps are tested against a database built at the version the step
upgrades FROM: apply `migrations[:n]` by hand, set `PRAGMA user_version = n`, write the old-shape rows,
then `Open` the file so the real migration runs and assert on what comes back.

The worked examples, each paired with a fresh-database counterpart proving the other side:

- `TestRuleMigrationCarriesLegacyRules`: a flat rule reads back as an equivalent one-condition rule.
- `TestContactPassthroughMigrationKeepsExistingContacts`: a contact saved before the passthrough column
  existed comes through with none; the upgraded table then keeps one.
- `TestFolderBaselineMigrationMarksExistingFolders`: an existing folder comes out baselined, so the
  first sync after updating does not re-arm the destructive-rule exemption.
- `TestOrphanMessageMigrationClearsWhatEarlierVersionsLeft`: a message whose folder has gone is
  cleared, while one whose folder is still there is not.
- `TestRuleMatchModeMigrationDisarmsOneConditionRules`: a one-condition rule moves to the all mode
  (identical behaviour with one condition), while a two-condition rule keeps the mode it was given.
- `TestNegateMigrationRewritesTheRetiredOperator`: a not-contains condition reads back as
  contains-and-negated, the same test under the spelling every operator now shares.

The `n` in each is a fixed number with a comment saying so, never an offset from `schemaVersion`, so a
later migration cannot quietly move the test off the step it exists to cover. Each was also watched to
fail: a migration that runs against nothing passes vacuously. The match-mode step did exactly that
until the test caught that `schemaVersion` had not been bumped with it.

## Skippable live integration tests

One test connects to a real server and is skipped unless the environment is configured.

IMAP (`internal/infrastructure/imap`):

```powershell
$env:PIGEONPOST_IMAP_HOST = 'imap.example.com'
$env:PIGEONPOST_IMAP_PORT = '993'
$env:PIGEONPOST_IMAP_EMAIL = 'you@example.com'
$env:PIGEONPOST_IMAP_PASSWORD = 'your-app-password'
go test ./internal/infrastructure/imap/ -run TestSourceLive -v
```

When these variables are unset (the default, including CI), the test calls `t.Skip`, so `go test ./...`
stays fully offline.

## Structural tests

`tests/structural/boundary_test.go` parses the repository and enforces the architecture as executable
rules, not review conventions:

- the domain imports nothing outward and stays free of IO and wall-clock reads;
- the application layer never imports infrastructure or the UI framework;
- no source file exceeds the module-size limit;
- only the composition root wires both the application and infrastructure layers.

`tests/structural/network_test.go` holds the outbound list the same way: only the seven packages it
names (the mail and calendar protocols, Microsoft sign-in, remote images and the update check) may
import a package that opens a connection, plus `main.go`, which only builds the sign-in package's HTTP
client; the front end may make no request of its own. A new way
out of the machine therefore fails the suite until it is named there. It reads source, so a request
Wails or its web view makes on its own account is outside what it can see.

A violation fails `go test`, the same as any other test.

## Front-end tests

The React front end has its own suite under `frontend/`, run with Vitest on jsdom:

```powershell
cd frontend
npx vitest run              # run the front-end suite once
npx vitest                  # watch mode
npx vitest run --coverage   # enforce the pure-module coverage gate
```

- **Pure modules gated to 100%.** The pure logic modules (`messageText`, `shortcuts`, `print`,
  `readerFormat`, `composeAddresses`, `composeAttachment`, `composeIntake`, `recipientSuggest`,
  `autoCollect`, `datePicker`, `accountProviders`, `templateFiles`, `sidebarDnd`, `calendarModel`, `replyDraft`,
  `caldavAccount`, `unified`, `schedule`, `snooze`, `toolbarNav`, `pastedHtml`, `confirmations`,
  `undoStack`, `editClipboard`, `paneLayout`, `emailColors`, `dragScroll`, `optimisticList`,
  `autoScroll`, `draftEdit`, `modalDrag`, `emoji`, `emojiDocument`, `hoverStatus`, `hoverProbe`,
  `composeEmoji`, `dropdownMenu`)
  carry a v8 coverage gate at 100% lines, functions, statements and branches, listed in `vite.config.ts`
  under `coverage.include`. Hooks and components are tested but not gated: a React hook fuses logic with
  framework plumbing, so a blanket 100% there buys brittle tests, not correctness.
- **Structural boundary test.** `src/test/boundary.test.ts` holds a named list of top-level `src/*.ts`
  pure modules free of React, the generated Wails bindings and the runtime `api` object, the front-end
  analogue of `boundary_test.go`. The list names every gated module plus a few pure ones the coverage
  gate leaves out (`tz`, `folderPaths`, `threads`, `outbox`, `tagColours`, `categories`).
- **Module-size test.** `src/test/loc.test.ts` holds the 400-line limit over every front-end source
  module, the other half of what `boundary_test.go` does for Go and what the front end previously had
  nothing enforcing. It also holds the band beneath the limit, derived from the limit rather than
  written as a second number so the two cannot drift: a module that creeps into the band is reduced
  properly rather than shaved back under, since the next edit would otherwise break it again. The
  one module still over the limit from before it existed (`App.tsx`) is named in an exemption list that
  may only shrink; a file
  exempt while no longer over the limit fails, so an entry cannot outlive the debt it records. `App.tsx` is
  kept there by decision, held under the ceiling recorded for it; TECH_DEBT.md records why. Test files are outside the limit by design. All four rules were
  verified by planting a violation against each.
- **Native select test.** `src/test/nativeSelect.test.ts` fails if any front-end module renders a native
  `select`, whose popup the page cannot size; `Dropdown.tsx` is the control to use. It was watched to fail
  on a planted one.
- **Stylesheet test.** `src/styles/stylesheets.test.ts` holds twelve rules the stylesheets state about
  themselves. The first: a `:hover` rule on a class worn by a button must also require `:enabled`. The
  app mark borrowed `.icon-btn` for its geometry and asked for a transparent border, which an ungated
  `.icon-btn:hover` repainted on specificity, so hovering the mark drew a rectangle round it; the
  comment beside the mark already claimed the gate that no test held. The second asserts every class it
  names still appears in the stylesheets, so a rename cannot empty the list into a sweep of nothing. The
  third holds the pane watermark the mark became: it must sit at `z-index: -1` inside an isolated
  stacking context, else it is painted behind the application's background and vanishes; it must take no
  pointer, else it swallows every click meant for a message row. The fourth holds the message list's
  empty line the same way: it is stretched over the whole pane to centre on the watermark, so it lies
  over the search box and must take no pointer, else a search that finds nothing leaves the query
  impossible to click into or clear. None of these failures is visible to a rendered-component test,
  because jsdom computes neither stacking nor hit testing. The fifth takes the watermark's size and
  opacity from the shared tokens rather than from numbers written out once per pane. The sixth holds the
  window's leading line: both bars and the sidebar's section labels take their leading inset from
  `--bar-ink-x` rather than writing a number of their own; the leading title-bar group is taken out of
  the flow while it is empty, since an empty box between the bar's edge and its first control put that
  control eight pixels right of every label under it. The seventh holds `.titlebar-left` against
  shrinking: a bar too narrow for everything on it otherwise squeezes the leading group until the
  controls after it are painted over what it holds. Three more hold the headers that stay on screen while content
  scrolls. The reader's top carries no height cap and no overflow of its own, while its conversation list
  carries both: capped as a whole, a long thread scrolled the subject and sender out of view inside it.
  The guide's section headings are sticky, opaque and spaced by padding, so the text passing under one
  cannot show through. The attached-email viewer is a flex column that does not scroll, with the body the
  one part that shrinks and scrolls. Each was measured in a browser on the real stylesheets before it was
  written down, since jsdom lays nothing out. Another holds the bold name of a folder with unread mail in
  its subtree, since the sidebar tests see the class and not what it draws. The last holds every concern file under
  `src/styles/` to the 500 lines ARCHITECTURE.md gives as the split figure; it was watched to fail on a
  planted 501-line file. The rules above read their rule through `ruleBlock`, which searches every
  stylesheet and fails when none holds the selector, so splitting a file cannot leave a negative check
  passing on a file the rule has left. Unlike the
  boundary and module-size tests it reads the files through `node:fs` rather than Vite's glob: measured,
  a raw glob of the stylesheets finds every file and returns an empty string for each, because Vitest
  does not process CSS. The first seven rules were verified by planting a violation against each.
- **The guide is held to its own claim.** `HelpModals.test.tsx` asserts every entry in the guide is drawn
  with the icon it declares, taken from the same `icons.ts` mapping the title bar and folder list read. The
  screen exists to tell one picture from another, so an entry showing anything but its own icon would be
  worse than no guide at all.
- **Modal layout test.** `src/components/modalLayout.test.ts` scans the dialog source and holds three
  rules: every modal carrying an action row pins it; every pinned modal has something that
  actually scrolls; the licence viewer is the only pinned dialog whose scroller is something other than
  a `.modal-body`. Both matter because a dialog that scrolls as one block takes its buttons off a
  short window, which is invisible on a large screen and so cannot be left to review. It reads raw
  source through Vite's glob rather than `node:fs`, the same as the boundary test; it asserts it
  found panels at all so a rename cannot turn it into a vacuous pass.
- **The reader's colour treatment** is tested on both halves: its colour arithmetic (colour parsing, alpha
  compositing, sRGB relative luminance, contrast ratio, what counts as a dark background and what counts as
  a background image that actually paints) lives in `src/emailColors.ts` under the gate above, pinned
  directly by `emailColors.test.ts`; the DOM walk that applies those judgements stays in
  `components/emailDarkMode.ts` and its per-region decisions go through the rendered frame in
  `EmailHtmlFrame.test.tsx`, which reads the resulting element styles rather than a stylesheet string
  because the decision depends on each element's own background.
- **Clipboard markup is tested as shapes, not as a clipboard.** `pastedHtml.test.ts` pins the pure
  normalisation and `signaturePaste.test.ts` drives a real editor built with the shared configuration,
  pasting each shape a clipboard actually delivers: a plain fragment, a CF_HTML payload carrying the
  `data-pm-slice` marker a ProseMirror copy stamps, then markup pretty-printed between its block tags.
  Both were watched to fail with the transform removed, the CF_HTML case reproducing the reported blank
  line above and two below. The synthetic paste is what makes this testable at all: jsdom has no
  clipboard and no `ClipboardEvent`, so the suite stubs the constructor and calls the view's own
  `pasteHTML`.
- **Emoji conversion runs a real editor.** `composeEmoji.test.ts` builds a TipTap editor with the
  extension and types into it one character at a time through ProseMirror's own text-input hook, the way
  a keystroke arrives, so the input rules, Backspace undo, Enter and the send-time pass are exercised as
  they run in the app. The compose window's own tests replace the module with
  `src/test/composeEmojiStub.ts`, since their editor is a fake with no document for the pass to read.
- **The hover probe is fed its geometry.** jsdom has no caret-from-point lookup and lays nothing out, so
  `hoverProbe.test.ts` supplies the caret each pointer position would give and the box each emoji would
  be drawn in. Whether a real engine answers those the same way was checked in a browser rather than
  here.
- **Storage on Node 25 and later.** Node 25 added a `localStorage` of its own that answers undefined
  without a storage file and hides jsdom's, which failed every test that touches storage. The setup file
  points both storage names at jsdom's, so the suite needs no flag on any Node version.
- **Time and frames are driven, never waited on.** The drag auto-scroll and the self-reading help panes
  both run on a clock, so their tests replace it: `useDragAutoScroll.test.tsx` stubs
  `requestAnimationFrame` with a queue it steps one frame at a time; `useAutoScroll.test.tsx` uses
  fake timers. jsdom lays nothing out, so both stub `scrollTop` and the scroll metrics; the drag test
  also stubs the pane's bounds and dispatches drag events by hand: jsdom drops `clientY` and `relatedTarget` from a drag event's
  init, so the fields are set as own properties on a plain `Event` (the same workaround the sidebar drop
  tests use). No test sleeps.
- **The api mock is built from the real api.** `src/test/apiMock.ts` constructs the `../api` module
  mock from the real module's own keys rather than from a list written beside it. A hand-written mock is
  the wire stated twice with nothing comparing the two statements: a method the app calls that the mock
  never declared is undefined, so the call throws a TypeError; nearly every api call site sits in a
  try/catch that turns a failure into a message in the error bar. The test then passes while the
  behaviour under test never ran. Five holes were found one at a time by tests that happened to reach
  them; switching `App.test.tsx` to the built mock immediately found a sixth (`snoozedCount`, called on
  mount by every test in the file). A declared spy is used as given, so tests configure it exactly as
  before; anything else records that it was reached and throws, then an `afterEach` fails the test
  naming the method. A companion test checks the other direction, that no spy is declared under a name the api
  does not have, since such a spy binds to nothing and every test configuring it passes for the wrong
  reason. Both directions were verified by planting a violation. Every one of the 34 test files that
  mocks the api now uses it, each carrying the `afterEach` drain; all but three hook tests
  (`useMessageExport`, `useOutbox` and `useSync`) also carry the companion check. Converting
  them found two more holes of exactly the kind it exists to catch. `MessageBodyView.test.tsx` declared
  a `messageInvite` spy under a name the api has never had. `Sidebar.test.tsx` spread the real `api`
  object into its mock, so any method beyond the two it overrode reached a live Wails binding rather
  than a stub.
- **Characterisation-first.** The `App.tsx` and component decomposition was done test-first: each
  extraction was preceded by a characterisation test pinning the behaviour on the un-extracted code, so
  every move was behaviour-preserving by construction. `App.test.tsx` characterises App at its outer
  interface (what it renders and which `api` calls fire); the one Wails seam (`../api`) and the runtime
  bindings are stubbed while the pure modules run for real.
- The Go `./test.ps1` gate and this front-end suite are separate; run both to verify the whole app.
