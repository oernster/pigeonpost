# PigeonPost Architecture

## Invariant

`UI -> Application -> Domain <- Infrastructure`

Dependencies point inward. The Domain is the stable core and depends on nothing. Every rule in the table below
is enforced by a test in `tests/structural/` (`boundary_test.go` for the layers, `network_test.go` for
the outbound list), not by convention.

| Invariant | Enforcing test |
|---|---|
| Domain imports nothing from application/infrastructure/ui/wails | `TestDomainHasNoOutwardImports` |
| Domain is pure: no net, os, log, database/sql, io/ioutil, math/rand; no time.Now, time.Since or time.Until | `TestDomainIsPure` |
| Application never imports infrastructure or wails | `TestApplicationDoesNotImportInfrastructure` |
| No Go source file exceeds the module-size limit (test files excepted by design) | `TestNoFileExceedsLineLimit` |
| Only the composition root (package `main` at the repo root) may import both application and infrastructure | `TestCompositionRootIsWhitelisted` |
| Only the packages on the documented outbound list may import a package that opens a connection: `imap`, `pop3`, `smtp` and `caldav` (your own servers), `oauth` (Microsoft sign-in), `remoteimage` (images you choose to load) and `update` (the GitHub releases check); `main.go` may import one only to build the sign-in client it hands on. Format-only packages such as `net/url` and `net/mail` are exempt from the outbound list; the domain still may not import them, since `TestDomainIsPure` refuses every `net` package there | `TestOnlyTheListedPackagesReachTheNetwork`, `TestEveryNetworkExemptionExists`, `TestNetworkPackageRecognitionIsExact` |
| The front end makes no request of its own: no `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource` or `sendBeacon` in `frontend/src` | `TestTheFrontEndMakesNoRequestOfItsOwn`, `TestFrontEndRequestRecognition` |

## Layers

- **Domain** (`internal/domain`): pure Go, standard library only. Immutable value objects validated
  on construction (`With*` copy methods for change). No IO, no wall-clock reads; time enters through
  the injected `Clock`. This is where correctness lives and where the 100% coverage gate applies,
  together with the Application layer.
- **Application** (`internal/application`): use cases plus the port interfaces they depend on
  (`AccountStore`, `CredentialStore`, `AccountVerifier`, `MailStore`, `MailSource`, `MailActions`,
  `MailTransport`, `FolderActions`, `DraftSaver`, `OutboxStore`, `TagStore`, `RuleStore` and the domain
  `Clock`, plus the later feature ports for contacts, calendar, recurrence, scheduling, draft recovery,
  remote images, CalDAV, the folder display state and the update check's `ReleaseSource`, each
  introduced with its feature below; also the smaller seams `TemplateStore`, `SnoozeStore`, `SentSaver`,
  `OAuthAuthorizer`, `RuleCodec`, `RuleBackfillActions`, `TagSyncer` and `FlagSyncer`). The
  `MailSource`, `MailActions` and `AccountVerifier` ports are satisfied by the `mailrouter` adapter,
  which dispatches to the IMAP or POP3 implementation per account protocol. Depends on Domain and the
  standard library only. Never imports Infrastructure or the Wails runtime.
- **Infrastructure** (`internal/infrastructure`): concrete adapters implementing the Application
  ports. Owns SQLite (`storage`), IMAP (`imap`), POP3 (`pop3`, a hand-rolled client), SMTP (`smtp`), the
  shared RFC 5322 MIME builder (`message`, used by both `smtp` for send and `imap` for draft append so
  the message-format logic is not duplicated), the shared message-body parser with HTML sanitising and
  image-blocking (`mailparse`, used by both the IMAP and POP3 read paths and by the MIME builder for
  the outgoing linkify and embedded-image extraction), the per-protocol dispatcher
  (`mailrouter`, which routes reads, verification and actions to the IMAP or POP3 adapter by account
  protocol), the reminder and unread surfaces (`taskbar`: the Windows taskbar unread-overlay badge and
  reminder flash, no-ops off Windows, plus the notification tray, a Windows tray icon that also carries
  the unread badge or a native desktop notification elsewhere), the notification chimes (`sound`, one
  synthesised WAV per announcement kind, played through `winmm` on Windows and a no-op elsewhere), the OS keychain (`keychain`), the
  calendar and contacts codecs (`ics`, `recurrence`, `vcard` and `csv`), the CalDAV sync client
  (`caldav`), the Microsoft OAuth token flow (`oauth`), the SSRF-guarded remote-image fetcher
  (`remoteimage`), the rule-set file codec (`rulefile`), the GitHub latest-release source behind the
  update check (`update`), the mail error log (`errlog`, which keeps the raw text of an error the facade is
  about to replace with one fit to read) and the run log (`runlog`, see Errors). Never imported by Domain or Application. The
  separate `internal/installer` package holds the setup program's install logic and is consumed by the
  `installer/` Wails setup app.
- **UI**: the React front end plus the thin Wails facade in package `main` (`app.go` with one binding
  file per feature surface: accounts, mail, folders, send, draft recovery, outbox, snooze, tags, rules,
  the rule-set file (`rulesfileapi.go`, the export and import of a rule set), templates and their
  attachments, calendar, CalDAV, contacts, scheduling, export, `.eml` files, updates and About, plus the
  `dto.go` DTO mappers and the `clock.go` clock). The facade calls the Application use cases plus, for a few
  things, infrastructure directly: the stateless codecs (`ics`, `vcard`, `csv`, `rulefile`), `mailparse`
  helpers and the tray and sound surfaces. It maps domain results to DTOs and holds no business logic.

## Composition root

`main.go` is the single composition root. It constructs concrete infrastructure adapters and injects
them into the application use cases by constructor injection, then hands the assembled facade to
Wails. There are no global singletons, no service locator and no auto-wiring. The structural test
allows only files in package `main` at the repo root to import both `application` and `infrastructure`:
`main.go` wires the long-lived adapters while a few facade files build a stateless codec on demand.

## Dependency direction

```
             +-------------------+
   Wails/UI  |   app.go (facade) |
             +---------+---------+
                       | calls
             +---------v---------+
             |    application    |  ports (interfaces) + use cases
             +----+---------+----+
        depends on |         ^ implements
             +-----v----+    |
             |  domain  |    |
             +----------+    |
                       +-----+---------------+
                       |   infrastructure    |  sqlite, imap, ...
                       +---------------------+
```

## Execution flow

Sync and read:

1. `main.go` opens the SQLite store, builds the use cases (accounts, mailbox, sync, compose) and the
   Wails facade, injecting the concrete adapters.
2. The React UI asks the facade for accounts, folders and message summaries.
3. The sync use case pulls folders and message summaries from the mail source and persists them
   through the store; the UI reads from the store so it works offline. The `mailrouter` picks the
   adapter by account protocol: an IMAP account lists its server folders, while a POP3 account
   downloads into a single local inbox (POP3 has no server-side folders), deduped by its UIDL, with
   read and star marks kept locally since POP3 carries no server flags. The message server handle is an
   opaque string that holds an IMAP UID or a POP3 UIDL. Folder unread and total counts are
   computed from the cached messages, so the per-folder, per-account and total badges are populated
   without a separate server STATUS pass. On the front end, every message action that can change an
   unread count (mark read/unread, delete, junk, move, the bulk forms, a paste and an undo) refreshes the
   account badges and the folder tree together through the one `refreshBadges` that `useUnreadBadges`
   builds, so no badge surface can go stale alone. Mail
   arriving refreshes both surfaces too, whether it is announced by the poller (`mail:new`) or brought
   in by the background folder poll: the counts and the folder list are separate reads, so refreshing
   only the counts badges the titlebar and the account picker while leaving the folder row bare. Every
   folder-list write is claimed by the account it was fetched for, so a fetch that outlives an account
   switch is discarded rather than putting the previous account's folders under the new selection.

Summaries are asked for with the extended body structure that tells the list whether each message
carries an attachment: a folder's whole set on a full fetch, only the UIDs the cache lacks on an
incremental one (see IMAP connections). One message the client cannot decode ends the entire FETCH and
closes the connection with it, so the summary fetch (`fetchScoped`, behind `FetchMessagesValidity`
and `FetchMessagesByUID`; `FetchMessages` reaches it through the former) asks again on another connection for everything
except the structure (`fetchSummaries`, gated on `isBodyStructureError`). A message/rfc822 part carrying
NIL where its envelope belongs is the measured case, reproduced against the pinned library: without the
second attempt a single such message costs the folder every summary it holds, which is what emptied a
Gmail All Mail. The trade is stated rather than hidden: the fallback loses the paperclip for every message in that
fetch (the whole folder on a full fetch, the new UIDs on an incremental one), since nothing read a
structure, while every message still arrives. It covers the whole fetch rather than one message because
the parse takes the connection down; confining the loss would mean fetching in
batches, which was weighed and left alone: across six real accounts the fallback fired on no folder at
all (TECH_DEBT.md, "Looks like debt"). A folder that syncs normally is unaffected, since
the second attempt is made only after the first has failed in that particular way.

A sync that stops part way has still cached the folder list and every folder it reached before it
stopped, so the front end refreshes its views whether or not the sync finished; only the failure itself
is reported. Skipping the refresh on failure left the sidebar saying no folders were cached while the
store held them, which reads as the account having lost its mail.

Add account:

1. The UI submits the setup wizard payload (identity, password, incoming and outgoing servers) to the
   facade's `AddAccount`.
2. The facade maps the wire strings to domain enums and builds a validated `Account` (its id is the
   email address), then calls the `AccountSetupService`.
3. The setup use case verifies the credentials against the incoming server through the
   `AccountVerifier` port (an IMAP or POP3 login) *first*, then stores the password through the `CredentialStore`
   port (keychain) and persists the account through `AccountStore`. Because nothing is written until
   the password is known good, a failed verify leaves the keychain and store untouched.

Edit account:

1. The UI opens the wizard prefilled from the account (its email is fixed, so that field is locked)
   and calls the facade's `UpdateAccount`.
2. The `AccountSetupService.Update` use case verifies first: a blank password re-verifies with the
   existing keychain secret (read server-side, never sent to the UI); a new password is verified and
   (only if good) replaces the stored one. The account is then persisted. A failed verify never
   disturbs the working account's stored password.

Add a Microsoft account:

1. Microsoft signs in through OAuth rather than an app password, so the wizard has no password or
   server fields and no email field either: the sign-in supplies the address. Everything else is
   collected exactly as it is for a password account. The details step takes the sender name, the
   signature and the send-as addresses, then calls the facade's `SignInMicrosoft` with a
   `MicrosoftSignInRequest` carrying all three.
2. `MicrosoftSetupService.Configure` opens the system browser for consent, waits for the loopback
   redirect, builds the account from the signed-in address, applies the signature and identities,
   verifies mailbox access with the live token, stores the token through the `CredentialStore` port
   and persists the account. The signed-in address is the account id, so re-adding the same Microsoft
   account updates it in place.
3. Collecting the profile before the sign-in rather than after is deliberate. The wizard once showed
   the reduced OAuth form (name only) and left the signature to a later edit, which made Microsoft the
   one provider whose add form produced an incomplete account. What a provider needs to authenticate
   is a property of the provider; what an account carries is not.

Remove account:

1. The UI confirms the destructive action in a modal, then calls the facade's `RemoveAccount`.
2. The `AccountService` deletes the account row (so it leaves the UI at once), then clears its cached
   folders and messages through `MailStore` and finally deletes its keychain secret through
   `CredentialStore`. The account's mail on the server is never touched.

Read a message body:

1. Opening a message calls the facade's `GetMessageBody`.
2. The `MessageBodyService` serves the cached body when present; on a miss it resolves the message,
   its folder and account through the stores, fetches the full body from the `MailSource`, caches it
   (the `message_body` table) and returns it. The message therefore reads offline after its
   first open. The parser also extracts attachment parts, cached alongside the body (the
   `message_attachment` table) so a received attachment can be saved offline from the reader; the list
   shows a paperclip for a message whose fetched IMAP body structure (BODYSTRUCTURE) has an
   attachment-disposition part, where one was read at all (see the fallback under Sync and read).
   A one-off migration clears the cached bodies so each re-fetches with the
   attachment-aware parser. Subjects and display names are RFC 2047 decoded (through a charset reader, so
   windows-1252 and the like decode) and HTML-entity unescaped in the mail-source mapping via
   `mailparse.DecodeHeader`, shared by the IMAP envelope path and POP3, so encoded-word and
   template-built headers read as text. The shared `mailparse` package (used by both the IMAP and POP3
   read paths) parses the MIME into plain-text and HTML parts; the HTML is sanitised there (bluemonday) so only safe markup ever
   enters the cache; an HTML-only message also gets a plain-text rendering derived from the HTML.
   The same pre-sanitise pass drops nodes the sender hid with inline CSS (a preheader / preview-text
   block): the sanitiser strips the style that hid them, so left in place they would surface and
   duplicate the visible content. Before sanitising, every `<img src>` that is not `data:` or `cid:` is parked in
   a `data-pp-src` attribute (and `srcset` dropped) so images do not auto-load, which would leak that
   the reader opened the message; the UI shows a "Load images" action that restores the source on
   request. Between the prepare pass and the sanitiser, bare web addresses in the message text are
   linkified the way mainstream clients do (`mailparse` linkify: http, https, mailto and www hosts become
   anchors; markdown-style `[label](url)` links render as their label; text already inside an anchor,
   a script, a style, a textarea or the title is left alone) and an anchor standing alone on its own line, between
   `<br>`s or block edges, is marked `pp-solo-link` so the reader presents it as a call-to-action button;
   the sanitiser then applies its usual scheme policy to the new anchors. The UI renders the sanitised
   HTML when present (links open in the external browser via the
   facade, never the app's own webview) and falls back to the plain text otherwise; the plain-text view
   applies the same linkify rules through the `LinkifiedText` component, including the solo-line button
   presentation, themed via the app's accent tokens. The plain-text view and the attached-email viewer
   pass the body through `translateEmoji` (`emoji.ts`) before drawing it and wear the same pointer probe
   (`useHoverProbe`) as the frame below, so a link or emoji under the pointer reads out in the tray there
   too.
3. The sanitised HTML renders inside a sandboxed iframe (`EmailHtmlFrame`) rather than the app's own
   document: the frame is `sandbox="allow-same-origin allow-scripts"` (popups, top navigation, forms and
   downloads all stay blocked) under a strict content-security-policy (`default-src 'none'`, images and
   fonts restricted to `data:`), so no script in the message runs and the frame makes zero remote requests,
   meaning opening a message cannot leak that it was read. Script execution is denied by the CSP (no
   `script-src`) plus the sanitiser rather than the sandbox flag: WebKit (WKWebView, WebKitGTK) refuses to
   dispatch event listeners inside a scripts-disabled browsing context, including listeners the parent
   registered on the frame's document, so a scriptless sandbox left the reader's link-click interception
   dead on macOS and Linux. The parent also writes the frame's document itself
   (`contentDocument.open()/write()/close()` rather than the `srcdoc` attribute), because WebKit does not
   reliably fire the iframe load event for `srcdoc`, which left listeners bound to the dead initial
   document. Beside the click handler the frame binds a `mousemove` listener that passes the frame's
   document to `hoverStatusAt` (`hoverProbe.ts`); the reading reaches the bottom tray through the hover
   channel `App` owns (`useHoverStatus`) and leaving the frame clears it. The click handler and the tray
   read one scheme list, `isOpenableHref` in `hoverStatus.ts`, so the tray never calls a link openable
   that the click handler would ignore. Before the colour pass the same attach step runs
   `translateEmojiInDocument` (`emojiDocument.ts`), which rewrites emoticons and shortcodes in the
   document's text nodes as emoji. It is display only: attributes are never touched, text inside code,
   pre, kbd, samp, style, script and textarea is left as written and the cached body, a reply's quote and
   a forward keep what the sender wrote. Loading the parked images routes through a server-side proxy: the application
   `RemoteImageService` over the `remoteimage` resolver fetches each blocked image and inlines it as a
   `data:` URI, sidestepping the CORP/CORS rules that would otherwise stop the iframe embedding it by URL.
   The fetch is SSRF-guarded by a `net.Dialer.Control` hook that checks the real post-DNS connect IP and
   rejects private, loopback, link-local and CGNAT addresses, under size, timeout and redirect caps and an
   image-only content-type check. A remote CSS `url(...)` is parked too, behind an unfetchable
   `pp-blocked:` scheme with the target base64url-encoded, so a background image is restored by the same
   proxy on the same request. Encoding keeps the parked value inside the character set the sanitiser's CSS
   value check accepts, so a URL with a query string cannot take its whole declaration (background colour and
   all) down with it; a `@font-face` source is emptied rather than parked, since the proxy's image-only
   content-type check would reject a font anyway and parking one would only buy a futile outbound request.
4. The frame is pinned to the light colour scheme in both themes, so every message renders in its light
   design. The pin sits as `color-scheme: light` on the iframe ELEMENT, because an embedded document takes
   its colour-scheme preference from its embedder and the same declaration inside the frame's own document
   does not change it (measured in Chromium/WebView2); the print path pins its frame the same way. Without
   the pin the frame inherits the app's dark scheme and any `prefers-color-scheme: dark` rules the message
   carries switch themselves on; dark-mode support in HTML email is almost always partial, a media query
   recolouring a handful of elements while `bgcolor` attributes and inline styles keep the bulk of the page
   white, so deferring to it left the reader blinding in the dark theme.

   The theme is then applied per element by `emailDarkMode`, which walks the written document. A single
   document-wide invert cannot work, because one message routinely mixes light-designed and dark-designed
   regions: Steam's wishlist mail is a dark panel (`bgcolor #212429`, white text) inside a white wrapper with
   a white footer; inverting the lot renders half of it upside down. Classifying the whole message either
   way fails for the same reason. So the walk inverts at the root and inverts a second time wherever the
   sender already designed dark, which returns that region to its authored colours. A `filter` on an element
   and one on its descendants compound, so what governs is the PARITY of the filters above a node: the walk
   carries it down and flips only where parity disagrees with the background the author gave that element.
   The invariant is uniform, every region ends up rendering dark. Media (`img`, `picture`, `video`, `svg`,
   `canvas`) is forced to an even parity so a photo or logo always shows true colour; media flipped back
   inside an inverted region carries a 2px mid-grey frame (with `box-sizing: border-box` so it does not resize
   the image) so a genuinely dark image keeps an edge against the now-dark surround.

   The same walk repairs text that cannot be read against its own background, in both themes. The cause is
   usually a background image that did not render: ClearScore's hero colours its heading `#ffffff` for a
   remote photo and leaves `#EAF5F5` as the fallback, so with the image absent the heading is white on
   near-white, which the invert turned into black on black. Text under a contrast ratio of 2 is reset to the
   frame's dark ink on a light background or its light ink on a dark one; the repair is skipped wherever a background image is actually painting, since the sender's
   choice is then the right one. What counts as painting is a `data:` image or a gradient, not merely a
   computed `background-image` that is not `none`: a parked or emptied `url()` still computes as a url (an
   empty one resolves against the document itself) while painting nothing, so testing for `none` would
   suppress the repair on exactly the elements that lost their backdrop.

Printing a message reuses the same sanitised HTML. The message's remote images stay parked unless the reader
is showing that message with its images loaded (`imagesShownFor`, the record the Load images bar keeps); then
the HTML passes through the same LoadRemoteImages proxy and prints with its images inlined as `data:` URIs. The
print frame carries the reader frame's Content-Security-Policy (`emailContentPolicy.ts`). The document is rendered into a hidden iframe that is invoked through the browser's print
dialog, so only the message prints rather than the whole app window. The frame is parked far off-screen but
given a real page-sized layout box (a zero-size frame has no viewport for the engine to lay the document into
and prints blank) and is pinned to a light colour scheme so it does not inherit the app's dark scheme and
prints as dark text on white paper. The frame is inserted and its document written directly
(`open()/write()/close()`, as the reader does), because WebKit does not reliably fire load for a `srcdoc`
navigation. The print fires only once a marker element from the print document is present, so the momentary
`about:blank` load is ignored and the dialog never captures a blank page.

Send (also reply, reply-all and forward, which just pre-fill the same compose window before the
identical send path runs: reply pre-fills the sender; reply-all pre-fills the sender plus the original
To and Cc with the reader's own address and duplicates removed; forward pre-fills the quoted original;
all set a `Re:`/`Fwd:` subject). Reply-all is possible because the cached message summary now stores the
original To and Cc:

1. The UI submits a compose request (recipients, subject, body) to the facade.
2. The facade parses the addresses into domain value objects and calls the compose use case.
3. The compose use case loads the account, builds a validated `OutgoingMessage` (sender taken from
   the account) and hands it to the SMTP transport, which authenticates using the keychain password
   and delivers it. The compose editor is TipTap rich text: the draft carries both a plain-text body
   and an optional HTML body; when HTML is present the shared `message` MIME builder emits a
   `multipart/alternative` message (plain text first, HTML second) so plain-text clients still render.
   The builder linkifies bare and markdown-labelled URLs in the outgoing HTML (so a pasted or
   mailto:-prefilled link reaches recipients in any client as a real anchor) and encodes text parts
   quoted-printable rather than 8bit, so a long line (a URL, an unwrapped paragraph) folds losslessly
   instead of being hard-folded mid-content by a relay.
   An image pasted or dropped into the composer lives in the editor HTML as a `data:` URI, the same
   representation the reader produces when it resolves a received message's `cid:` images for display,
   so autosave, draft recovery, the outbox row and a forwarded message's quoted images all ride the
   existing `html_body` plumbing with no extra state. The conversion to wire shape happens only in the
   builder: `mailparse.ExtractDataImages` lifts each embedded image out of the HTML, rewrites its src
   to a `cid:` reference (the id a hash of the image bytes, so a repeated image becomes one part) and
   the builder emits `multipart/alternative(text/plain, multipart/related(text/html, image parts))`,
   the nesting that keeps the plain-text variant image-free. The symmetry closes the round trip:
   incoming cid becomes data: for display, outgoing data: becomes cid on the wire. Whether a send
   carries the HTML body at all is decided by `bodyHasContent` (`composeContent.ts`), the same rule
   the discard guard reads: words count and so does an image. A picture has no text, so a body holding
   only a pasted picture reads as empty to the editor's plain text; judged on that alone it went out
   as empty plain text with the picture dropped before the builder ever saw it.
   Bcc recipients are added to the SMTP envelope (de-duplicated with To and Cc) but never
   written to the headers. Attachments turn the body into `multipart/mixed`: files chosen
   from disk, files pasted or dropped into the compose window (carried as bytes over the bridge
   where the engine hands the page File objects or by path where a paste exposes only file://
   URIs, as WebKit does for Finder-copied files) plus, optionally, an existing message fetched
   as a `message/rfc822` part, bounded by a total-size cap in the facade that counts embedded images
   too.

Signatures and pasted markup: an account carries an optional signature as HTML (the `account.signature`
column, edited in the setup wizard through the same TipTap editor the composer uses). `replyDraft` seeds
it into a new message and above the quoted original on a reply or forward; an empty editor is stored as
the empty string rather than the `<p></p>` an empty document serialises to, so an account without a
signature adds no block.

**Message templates.** A template is a reusable {name, subject, HTML body, files} skeleton the compose
window inserts. `TemplateService` manages them over the `TemplateStore` port, whose reads are split in
two because the two halves are wanted at different moments: `ListTemplates` fills the compose picker and
so runs for every template, while `TemplateFiles` returns one template's bytes and runs only when a
template is inserted or opened for editing. A `domain.Template` therefore carries `TemplateAttachment`
DESCRIPTIONS (filename, content type, size) rather than content; the listing reads `LENGTH(content)`
instead of the blob. Carrying content on the listing would have read every byte of every template to draw
a menu of names, which a template holding a whole message's worth of files makes expensive rather than
merely wasteful.

The bytes are stored (`template_attachment`, `schemaV57`) rather than a path being remembered. A path is
a claim about a filesystem that may have moved on, so a template pointing at a file since deleted would
look complete and attach nothing: the same silent-failure shape the rules editor refuses elsewhere. The
cost is duplication in the database, which is the price of a template that still does what it says a year
later. A template's files are held to the same total a single message is (`domain.MaxTotalAttachmentBytes`,
one home now shared with the send path), refused at the save rather than at every send.

An edit states what became of the stored files rather than sending them back: `KeepFiles` names the
positions to carry over, in the order they should end up in; `AddFiles` carries the newly chosen
ones, which follow. Anything unnamed is dropped. `TemplateService.Save` reads the kept ones back through
the port and writes the whole set again, so changing a subject does not push megabytes across the bridge
and back, while the saved set is still exactly what the editor was showing. `domain.NewTemplateFromFiles`
builds the template from those same files, so its descriptions and the bytes stored beside them cannot
disagree. The facade reads the newly chosen paths, since reading a path is its business; the front
end's pure `templateFiles` module owns the split.

Inserting a template attaches its files through the path the composer already had: the facade hands them
over base64 encoded in the same shape a pasted file travels in; `useComposeIntake.add` takes them
under the same size check a paste gets, since a template at the limit can still overflow a message that
already carries something.

Every rich-text surface (the composer, the template editor and the signature field) cleans clipboard
markup before ProseMirror parses it, through `transformPastedHTML` over the gated pure `pastedHtml`
module. Windows carries HTML on the clipboard in the CF_HTML format, which the webview reconstructs with
newlines around the `<!--StartFragment-->` markers; those newlines are text nodes at block level, so
ProseMirror read them as content and a signature copied from one account into another arrived with a
blank line above it and two below, with a further blank line between lines when the markup carried any
of its own layout. The module keeps the fragment and removes whitespace that both carries a newline and
sits between blocks. Inline whitespace is left alone, because ProseMirror already collapses that
correctly and a space between two words or two marks is content. The link mark is configured once,
through `StarterKit.configure({link})` rather than a second Link extension beside it: registering the
name twice makes TipTap keep only one of the two configurations, which can silently discard
`openOnClick: false`.

The same three surfaces carry the `EmojiInput` TipTap extension (`composeEmoji.ts`) and the hover probe.
An emoticon converts once the character after it is typed, a shortcode on its closing colon and Enter
converts one just before the caret; each conversion is an undoable input rule. Nothing converts inside
code or a quoted message. An emoticon at the very end of a line has nothing typed after it, so
`useComposeSend` runs `translateTrailingEmoji` over the body before a send or a scheduled send; Save draft
does not. The emoji tables come from the `emojibase-data` package (Unicode CLDR names, emoticons and
GitHub shortcodes); only an emoticon that starts with a symbol is acted on and a token must stand on its
own, preceded by whitespace, so a web address is never touched.

Recipient autocomplete: the To, Cc and Bcc fields suggest matching addresses from the address book
as an address fragment is typed. The matching, ranking and text-splicing logic is the gated pure
`recipientSuggest` module; the shared suggestion pool loads lazily through the contacts use case on
the first touch of a recipient field, so an untouched compose makes no call. Accepting a suggestion
only inserts text into the ordinary input, so the field stays freely editable and the backend
remains the address validator. Acceptance by Enter or click also appends the canonical separator
("; ") so the next address can be typed immediately (Tab does not, since focus is leaving the
field) and a space typed at the end of a complete address inserts the separator the same way; both
are pure `recipientSuggest` functions sharing the separator constant with the separator-correction
helper in `composeAddresses`. The suggestion pool treats a display name that is the contact's own
address as no name, so such a contact (auto-collected ones often are) is offered as the bare
address rather than the address twice. In the stylesheet the fixed-width label column of a compose
row is scoped to the field's direct child span, keeping it off the suggestion rows, whose name and
address spans stay on one line and ellipsise rather than wrap or overflow.

Save draft: Compose > Save draft calls the compose use case, which resolves the account's Drafts
mailbox from the cached folders and (through the `DraftSaver` port) renders the message with the shared
`message` builder and appends it to that mailbox on the server (IMAP APPEND, flagged `\Draft \Seen`).
Unlike a send, a draft may be incomplete (no recipients, empty body), so it is built with the lenient
`NewDraftMessage`.

Edit draft: opening a message that lives in a Drafts folder routes to the composer rather than the
reader (double-click or Enter on the row, else the reader toolbar's Edit draft action, which
replaces reply, reply-all and forward there). The front end fetches the stored body and rebuilds the compose
fields from the draft itself through the gated pure `draftEdit` module: no signature is seeded and
nothing is quoted, both being already in the saved text, so a reopen never duplicates them. When the
body lists attachments the launcher also asks the facade for their bytes (`DraftAttachments`, read
through `MessageBodyService`, so from the cache when the body is held and from the server otherwise), which come back base64 encoded in the shape a pasted file travels in. The composer
therefore holds them exactly as it holds a pasted file: shown as chips, removable and sent through the
same `attachmentData` path. A reopen that cannot fetch them reports the failure rather than opening the
draft without its files, since a draft reopened without them is sent, scheduled or saved again with
nothing attached. The draft's own id rides the compose state as `draftId`; once the replacement has been sent or saved,
that superseded Drafts copy is deleted permanently (routing every intermediate save through Trash
would fill it with versions of one message) and a failed delete leaves a duplicate draft rather than
losing anything. Two stated limits: Bcc does not round-trip, since a saved draft carries no Bcc
header; and the route reads the selected account's folder list, so a draft row belonging to another
account seen in the unified mailbox still opens in the reader.

The compose window is movable by its title bar, so a long reply can be pushed aside to re-read the
message underneath. The clamp geometry is the gated pure `modalDrag` module (a strip of the window
always stays reachable at the sides and foot; the top edge never leaves the screen, because the
header is the only handle); `useModalDrag` owns the pointer capture and applies the offset as a
translation on top of the backdrop's flex centring, so every compose opens centred, the offset is
re-clamped on a window resize and a closed window forgets where it was put. A press on a control
sitting on the bar (the close cross) reaches that control rather than starting a drag.

Compose discard guard: every discard path out of the compose window (backdrop click, Escape, the
close cross, Cancel) routes through one guard in `ComposeModal`: a compose the user has actually
edited (the autosave's dirty flag or a file picked by path) that still holds content confirms "Discard message?" before
closing, so a stray click, such as the one that refocuses the app window onto the backdrop, can
never silently lose a message. An untouched or emptied-out compose closes at once. Send and Save
draft close directly, having preserved the message. A confirmed discard does two things before it
closes: it stops the autosave, then it clears the local recovery slot. The order is the point, since
the snapshot is debounced, so one already scheduled would otherwise land after the clear and write the
slot straight back, which is how a discarded message came back on the next launch. The modal's render in `App` is gated on the
composing flag alone (not the resolved account), so an account-state change can never unmount a
compose in progress; the neutral-focus anchor declines to take focus while any dialog is open.

Draft recovery: separately from the server-side Save draft, the compose window autosaves its in-progress
content (debounced, once the user has edited it) to a single-row local slot through the
`DraftRecoveryStore` port (the `draft_recovery` table). It is local only and never sent to the
server; on the next launch the UI offers to restore it; sending, saving a server draft or discarding
it clears the slot.

Offline outbox: the SMTP, IMAP and POP3 adapters wrap a failed dial with the `ErrOffline` sentinel. A
server that is reachable but says it cannot serve the request right now is marked `ErrServerUnavailable`
instead: an IMAP login answered `NO [UNAVAILABLE]` (RFC 5530) and an SMTP AUTH reply of 421 or 454. SMTP
432 is a temporary reply too but is left out deliberately, because it asks for a password change; it is
named code by code rather than taken as the whole 4xx class for that reason. `domain.IsRetryLater` is the
one home for the judgement that a failure may pass (either sentinel), so every queueing path agrees on it.
When the compose use case sees such a failure from a send or a draft append, instead of failing it queues the
operation through the `OutboxStore` port (the `outbox` table, which also carries Bcc and
attachments so a queued message keeps them on replay) and returns success; the UI surfaces the
queue as a per-account outbox folder where the waiting messages can be reviewed or cancelled. After the
next successful sync the UI calls replay, which drains the queue oldest-first: each item is re-sent or
re-appended, removed on success, left in place if still offline or still unavailable; one that can never succeed is kept but marked failed (its reason
shown in the Outbox and not retried). A replay claims an item before sending it: one conditional UPDATE moves
it from queued to sending (schemaV59), so only one sender wins it, whether two replays race or a replay meets
the send-later dispatcher. A cancel deletes only an unclaimed item and is told when it was too late; the claims a crashed run
left behind go back to the queue when the dispatcher starts. A send counts as delivered once the server
accepts DATA, whatever QUIT then answers. A replayed send keeps the same best-effort Sent copy a direct send leaves. The
queue covers outgoing mail only; delete and move remain online-only by design, while flag changes are
replayed through their own intent table (below). IMAP and POP3 dials are bounded by a 10-second timeout
covering DNS and the TCP connect (on an implicit-TLS port the TLS handshake falls inside it too, while a
STARTTLS upgrade happens after the dial and is not bounded by it), so an action taken while offline fails within seconds rather than
blocking on the operating system's default wait; SMTP relies on go-smtp's own 30-second dial timeout. Because the online-only actions cannot be queued, their `ErrOffline` is translated
once at the Wails facade into a plain, user-facing message (the technical dial detail never reaches the
interface); a batched action carries an offline flag alongside its error so the front end shows that
message on its own rather than wrapping it in a "N of M could not be ..." line. Whatever the source,
an error surfaces in the main window's `ErrorBar` (a banner under the toolbar carrying an explicit
dismiss control), where it persists until dismissed or replaced by a later action's error.

Send later: a send can be held rather than delivered. The composer's Send later control (presets plus a
date-time field) passes `sendAtMs` on the compose request; `ComposeService.ScheduleSend` validates the
instant is in the future and queues the message in the same outbox with a hold instant
(`hold_until_ms`), returning the queued id. A held item is invisible to the ordinary replay (no path may
send it early); once the hold elapses, a small dispatcher goroutine in the facade
(`runOutboxDispatcher`, started at app start-up, woken by a short tick and gated on the store's earliest hold) sends it and
announces the change over the `outbox:changed` event. The Outbox shows the item with its send time
(and a paperclip when the queued message carries files, read from the names `OutboxItemDTO` lists) and
offers Cancel send, which reports whether the item was still queued so a cancel that lost the race is
told so. A due item that finds the server unreachable or unavailable has its hold cleared, degrading it to an ordinary
offline-queued item for the next sync rather than being retried every tick; a hold outlasting an app
restart sends on the next launch. A scheduled reply does not flag its original (a schedule cancelled
days later must not have already marked it); the composer states the local-first constraint plainly: the
message leaves while the app runs or at the next launch after the chosen time.

Snooze: a message can be hidden until a chosen moment (context-menu or Mail-menu presets or a
pick-a-time dialog). Snooze is local-only state, one row per message in `message_snooze`:
nothing reaches the server and read/flag state is untouched. The visible listings
(`MailStore.ListMessagesVisible`, `ListMessagesPageVisible` and the snooze-aware `UnreadByAccount`
and `NewestUnreadByAccount`)
exclude a hidden message until its instant passes, while the plain listings the sync and the new-mail
notifier read see everything, so known-message sets and POP3 flag carry-over are unaffected; search also
still finds hidden messages. The Snoozed view is the synthetic folder `__snoozed__` (the Outbox
pattern), listing every hidden message across accounts with its due time, an Unsnooze action and the
same per-account dots and cross-account rules as the unified mailbox (rows compose from their own
account; Move, Copy and Junk live in the real folder). A scheduler goroutine (`runSnoozeScheduler`,
gated on the store's earliest snooze) pops due snoozes in one transaction, then announces what came
back: `snooze:changed` so the badges and listings refresh, `snooze:resurfaced` carrying the messages so
the front end raises a toast for each (`SnoozeNotifications`, sharing the reminder toasts' stack) plus a
desktop notification, since a snooze is an alarm the user set. The toast is what makes the expiry
observable rather than the notification: a Windows balloon reaches the user only if the shell's
notification pipeline lets it through, which the app can neither see nor control, so an expiry announced
by the balloon alone can pass with nothing shown. A snooze missed while the app was closed pops on the
first tick after launch; a snooze orphaned by its message's deletion or move is swept
(`SaveMessages`) rather than resurfacing as a ghost.

`PopDueSnoozed` returns the resurfaced messages **and** the number of snooze rows cleared; the
scheduler acts on the count. The two differ only where a due snooze outlived the message it hid, which
is exactly the case a messages-only signature turned into silence: the row removed, the hidden
state gone, the badges stale and nothing shown. Such an expiry now refreshes the front end and is
recorded through the error log, so it leaves a trace rather than being indistinguishable afterwards
from the scheduler never having run.

Junk, conversations and list order: marking a message as junk moves it to the account's Junk folder
through the same online path as Move (`MessageActionService.MarkJunk`, resolving the Junk folder by kind);
Not junk (`MarkNotJunk`, offered on a message sitting in Junk) rescues it back to the Inbox the same way.
Both record the spam verdict on the server first as best-effort IMAP keywords (the `$Junk`/`Junk` pair set
and the `$NotJunk`/`NonJunk` pair cleared or the reverse), so other clients reading either keyword
convention agree; the folder move stays the authoritative action since keyword support varies by server.
Conversation grouping and list order are read-side concerns over the same cached summaries the flat list
uses: the domain `GroupThreads` groups a folder's summaries into conversations by normalised subject
(reply/forward prefixes stripped), exposed through `MailboxService.Threads`; the UI sorts the list by
date in either direction.

`MailboxService.Conversation` answers the question that grouping raises but cannot settle: a folder's
threading shows that a message has replies, while the replies themselves live elsewhere, above all the
ones the user sent, which are in Sent. It gathers the open message's thread across every folder of its
account. Two surfaces read it. The reader lists it under an open message's header as a strip, each entry
naming its folder and opening in its own reader tab. The conversation header row in the list opens the
thread whole in the reader (`ThreadView`), where each message expands in place, its body fetched the
first time it is opened; that row is the mouse route and the Mail menu's Open conversation is the
keyboard one, so the list keeps its single roving tab stop. Both surfaces are gated on the conversation
view setting along with the grouping itself: the tick is one switch over the whole feature, so turning it
off flattens the list, withholds the strip's lookup and closes any thread being read. Membership is
`domain.ThreadKey` equality, the exported form of the grouping's own normalisation, so a message cannot
thread one way in the list and another way in the reader. The store's `ThreadMessages` narrows the
candidates with a subject-suffix LIKE (the key is always a suffix of the raw subject; SQL cannot apply
the domain's stripping rule), capped at 200, with the exact comparison done in the service. Real RFC
threading over `In-Reply-To` and `References` would need those headers fetched and stored, which the
cache does not hold today; subject threading is what both surfaces already agree on. The desktop list
mirrors the grouping client-side so it updates instantly with optimistic changes, keeping the domain
function as the single tested definition.

Large folders: the message list is fully virtualised (`@tanstack/react-virtual`) so only on-screen rows
exist in the DOM and it loads in pages of 200 through keyset pagination. `Store.ListMessagesPageVisible` (the
snooze-aware form of `ListMessagesPage`), exposed as `MailboxService.MessagesPage`, walks an indexed `(folder_id, date_ms, id)` order (the
`idx_message_folder_date` index) and resumes strictly after the last row returned, its `(date_ms, id)` tie-break a
total order so no row is skipped or repeated. Toggling a message read or unread mutates the row in place and
refreshes the unread counts and the folder list (which carries each folder's count) rather than
refetching the folder's messages, so a folder of tens of thousands of
messages never reloads every row.

Select all is the one action that must see past the loaded pages: marking only the rows paged in so far
would select however much had been scrolled into view. `useSelectAll` (behind both Ctrl+A and Edit >
Select all) therefore loads the rest of the folder first, through `FolderPagination.loadAll` and the
whole-folder `api.listMessages`, then marks every row. The pagination remembers that folder as loaded
whole, so the poll and sync reloads of it answer the whole folder rather than page one; otherwise the next
background reload would shrink the list (and the selection with it) back to 200 rows. Opening another
folder ends that and paging resumes. A search already holds its whole result set, so it loads nothing.

Unified mailbox: a View tick shows an All-inboxes entry in the sidebar whose list merges every account's
inbox, newest first. It is read-side aggregation only: `UnifiedMailboxService` fans the same keyset
cursor out to each inbox folder through the existing `MailStore.ListMessagesPageVisible`, merges the returned
pages in the store's `(date_ms, id)` order and keeps the first page-worth, so the walk stays total and
no storage changes. In the UI the view is the synthetic folder `__unified__` (the Outbox pattern): the
api module routes its listing, paging and sync calls to the unified endpoints, so pagination, the
conversation view, sorting and the background poll (which refreshes every inbox via
`SyncService.SyncInboxes`) all work on it unchanged. Each row carries its owning account: a colour dot
labels it in the list and a reply or forward composes from that account, not the sidebar selection.
Move, copy and junk are unavailable in the combined view (the folder targets belong to one account) and
a drag onto a folder of a different account is filtered out; the message's real folder offers all of
them.

Delete a message: after a confirmation modal, the UI calls the facade, routed through the
`MessageActionService`. It resolves the message's folder and account, then via the `MailActions` port
moves the message to the account's Trash folder when one exists or deletes it permanently (mark
`\Deleted`, then `UID EXPUNGE` of exactly the chosen messages, so mail another client flagged is never
taken with them; a server without UIDPLUS is refused rather than sent a plain `EXPUNGE`) when the message is already in Trash or the account has no Trash folder. The
cached message and everything derived from it (body, tags, index row) are then removed locally.

Permanent deletion: a purge, whether the user asks for one or a rule's destroy action does, is one step on
an ordinary IMAP server: mark `\Deleted` and expunge where the message stands. That is not a deletion on
every provider. Gmail's mailboxes are labels, so an expunge removes the label the message was expunged
from and then applies the account's own IMAP setting, which defaults to archiving; the message survives in
All Mail. This was not theoretical: a rule named for destroying LinkedIn mail was found to have kept all
30 of the messages it reported destroying.

`domain.Account.ExpungeArchivesInPlace` names the providers this applies to, matched on the incoming host
exactly as `SavesSentServerSide` matches the outgoing one; `application.purgeViaTrashReporting` takes the
route Gmail does honour: move the messages to the Trash, then expunge them from the Trash. It reports
whether it handled the deletion and which messages left the folder, so the three permanent-delete callers (the single delete, the batched one and the
rule executor's destroy) keep their original single-step route on every other provider and no port changed
shape to carry it. The hop is skipped where it cannot help: inside Trash, where an expunge already
deletes; also on an account with no Trash folder, where there is nowhere to hop to. A message the server moves
without reporting where it landed cannot be addressed in the Trash afterwards, so it is left there and
included in the error's count rather than reported as destroyed: recoverable and stated.

Move a message: the UI offers the account's other folders; choosing one routes through the
`MessageActionService`, which checks the destination is in the same account, moves the message on the
server via the `MailActions` port and removes the local copy. Where the server reports the destination
UID, the message is filed into the destination folder's cache under its new id at once (`RehomeMessages`),
so the next sync of that folder, the Inbox above all, does not read it as an arrival for the rules to act
on; without a reported UID the destination re-lists it on its next sync. On a server without MOVE the adapter
issues `UID COPY`, waits for its answer and only then marks and `UID EXPUNGE`s exactly the copied UIDs, because
go-imap's own fallback sends all three before COPY is answered and so removed the message even when the copy was
refused; with neither MOVE nor UIDPLUS it refuses (`ErrNoSelectiveExpunge`) and changes nothing. A batch the server
accepts only in part reports the part that landed, which leaves the list and keeps its undo. Copy is the same
path without removing the original.

Every move-shaped action (move, delete to Trash, junk and its rescue, copy, the bulk forms) also
reports where the message landed: the IMAP adapter reads the server's COPYUID reply (RFC 4315),
pairing each source UID with its destination UID; the service maps that to the id the message
carries in its destination (`domain.MessageIDFor`, the single spelling of the folder-plus-UID
identity). The facade returns it in `MoveResultDTO`/`BulkResultDTO`; a server without UIDPLUS
reports nothing and the id is empty rather than guessed.

The reader is a fixed frame with a scrolling middle, not one long scrolling column. Three siblings
share the column: `.reader-top` holds the tabs and the message header (toolbar, sender, subject and the
conversation strip), `.reader-scroll` holds the body alone and `.reader-footer` holds whatever the message
offers at its base. Only the middle scrolls, so who sent a message, what it is about and its toolbar stay
on screen however far down it is read, as does its foot. As one column the foot came after the body, so on
a long reply chain the attachment's Save button sat below every quoted round and could only be reached by
scrolling past the lot. The base is capped at a share of the pane and scrolls internally past that, so a
message with twenty attachments cannot squeeze the email off the screen; it is not rendered at all when
the message has nothing to put in it.

The top is deliberately never capped as a whole. Capped, a long thread made the whole block scroll inside
itself, which could carry the subject and sender out of view: the very thing it exists to keep. The one
part of it that can grow long is the conversation strip's list, so that alone carries a cap
(`--conversation-list-max`, tied to the window height because a percentage would resolve against the
header's own automatic height and cap nothing) and scrolls within it. `stylesheets.test.ts` holds both
halves. The message popout hosts the same reader and therefore stops scrolling it as one block; otherwise
the header and the foot would leave the screen again. Adding a new bottom-of-message control means
extending the footer's condition, not the layout.

The thread view applies the same rule one level down: each open message's head and To line are sticky
within that message (`.thread-message-top`), so a long message in the middle of a thread still says whose
it is while it is read. The attached-email viewer is a fixed column whose body is the only part that
scrolls, so its subject, its From, To and Date lines and its close control stay put.

Dragging a message onto a folder is optimistic and says so. An IMAP move is a live server round trip
that can take seconds, so `useBulkActions` takes the dropped rows out of every on-screen list at the
moment of the drop rather than when the server answers: a list that does not visibly change reads as a
drop that missed; the reflex is to drag again. The rollback is what makes the optimism safe.
`optimisticList.ts` (a gated pure module) lifts each row with the id of the nearest row before it that
STAYED in the list; a refused or partial move splices the untouched rows back into those gaps. The
anchor is an id and not an index on purpose: a partial move leaves some of the batch gone for good,
which shifts every index after them. The same handler holds the ids whose move is still open, so a
repeat drop of a message already in flight is dropped rather than issued twice; it reports whether
it took the drop at all, which is what the sidebar's landing flash is gated on (a drop skipped for being
same-folder, cross-account or in flight must not be confirmed on screen).

A dragged row that belongs to the selection carries the whole selection, whichever gesture built it: the
drop handler takes the marked ids when the dropped id is one of them and that one id otherwise, so a
Ctrl-built and a Shift-built selection are the same thing by the time they reach it. What differed was
upstream, at the drag start. A Shift-click extends the document text selection across every row it spans;
the browser then drags that text rather than the messages, so the row used to cancel the mousedown
default when Shift was held. Cancelling that default cancels the native drag the browser would have begun
from the same mousedown, which left a Shift-built range selectable but undraggable. The rows are marked
`user-select: none` in CSS instead: nothing to smear; the mousedown reaches the browser intact. A row
is a selection target rather than a text surface, so the suppression belongs on the surface as a standing
property, not on the event as a special case.

`user-select: none` stops the smear but Blink goes further: it classifies a Shift-held mousedown as
"extend the selection" and refuses to start a native drag from it at all, so the range could be built
with Shift down yet only dragged after letting go, which reads as drag-and-drop being broken. The
engine's one escape hatch is the computed `-webkit-user-drag: element` of the pressed node (the
`draggable` attribute is never consulted and the check runs on the deepest hit-tested node, where the
property does not inherit), so the rows and all their descendants carry it in `list-rows.css`. That
makes the pressed child the drag source, so the row's `onDragStart` resets the drag image to the whole
row at the grab point and the drag looks the same whichever child the press lands on. The rule is
pinned by a stylesheet-scan test in `App.test.tsx` beside the mousedown-default test above.

Two drag ergonomics live in the sidebar, both as a pure geometry module plus a hook holding the event
and frame plumbing. `dragScroll.ts` sizes the edge hot zone that auto-scrolls the folder pane during a
drag: the browser's own is a couple of pixels deep at the pane's edge and runs only while the pointer
moves, so `useDragAutoScroll` widens it to a band (capped at a quarter of the pane's height, so a short
pane keeps a neutral middle), ramps the speed with depth into the band and drives it from an animation
frame loop keyed off the last pointer position, so resting in the band keeps scrolling. `autoScroll.ts`
is the self-reading cycle for long help content, at the pace the desktop apps use: hold still on open,
read down a pixel every second tick, hold at the tail, rewind fast, repeat. `useAutoScroll` adds what is
a property of the page rather than the cycle: any manual reading input suspends it for a stillness
window and it resumes from wherever the reader left it (never switches off); a surface underneath
another modal is frozen rather than suspended so its phase and position survive the modal above. All three
Help panes put the cycle on their inner body and pin their action row beneath it (`.modal.pinned-actions`, a
flex column whose body is the scroller), so Close never drifts off as the content reads itself. That
layout is no longer particular to these three: every dialog carrying an action row now wears it, so a
tall dialog scrolls its body instead of taking its buttons off the bottom of a short window. The
furniture around the body (a title, an intro, a toolbar above it, the action row below) is held at
`flex: none` by one rule rather than one per element; `modalLayout.test.ts` scans the source so a
new dialog that forgets the class fails on the day it is written.

A body that should fill the dialog rather than scroll needs one more rule. `.modal-body` is a block box,
so a view inside it that sizes itself with `flex: 1` gets nothing from it and shrinks to its content. The
calendar is the case: its month grid and its week and day time-grid are both sized that way, so once
they moved into the body each week of the month view shrank to a single line of text. `.calendar-modal
.modal-body` makes that body a flex column, which hands its height on to whichever view it holds.

A form's leading fields belong to that furniture too, so they stay on screen while the rest of the form
scrolls: the compose window's From, To, Cc, Bcc and Subject (`.compose-header`), the event form's title
and calendar, the rule name, the account's name and email (`.account-identity`) and the title field of
each stacked editor below. Each of these headers sits outside the scrolling `.modal-body`; for the
stacked editors (event, contact, group, template and remote calendar), whose header is a `rule-form`
row, `.pinned-form-header` keeps that row styling while dropping the lower margin it would otherwise
stack on the body's. The compose, account and rule-name headers carry classes of their own. About pins its icon, name and
tagline the same way above the scrolling credits; the licence names itself in its title (`Licence:
GPL-3.0`, the name taken from About's licence field) because its opening lines scroll away.

An editor that belongs to a list opens as its own dialog stacked over that list rather than as a form
inside it: the contact and group editors over the address book (`ContactFormModal`,
`ContactGroupFormModal`), the template editor over the template list (`TemplateEditorModal`, opened by
New template) and the remote calendar add form over the remote calendar list
(`CalDAVAccountFormModal`). A stacked editor closes on Escape and returns focus to what opened it; a
click on the backdrop beside it does nothing (`useNestedDialogClose`), because it is where typing happens
and a stray click must not drop what was typed. The list dialogs beneath keep the ordinary
`useBackdropDismiss`, which shares that focus return through `useReturnFocus`.
Neither this nor the drop flash is gated on `prefers-reduced-motion`: on Windows that query follows the
general "Animation effects" switch, which people turn off for performance rather than motion
sensitivity, so gating on it silently removed both features on a machine that had it off. Stopping the
cycle is what touching the pane is for. The self-reading cycle, unlike the pinned layout above, is worn
by the three Help panes only (the guide, About and Licence); every other scrollable surface in the app
is a work or decision surface, where content that moves on its own would fight the user.

Undo, redo and the message clipboard (front end): the reported destination ids are what make undo
possible. `undoStack.ts` (a gated pure module) models the undo and redo stacks: entries for move,
delete, junk and not-junk (copy is not undoable) plus the read, star and tag toggles, capped at a fixed depth, each labelled with
what it will unwind ("Undo delete"). `useUndoRedo` executes an entry through the same api actions and
rebinds the entry's message ids from each execution's own COPYUID reply, so undo and redo can
ping-pong indefinitely; an action whose server reported no id is simply never recorded, so the menu
never promises what it cannot address. `useMessageClipboard` is the file-manager cut/copy/paste:
cut or copy takes the selection onto an internal clipboard (cut rows dim in the list via `cutIds`)
and paste files it into a folder. A pasted cut is optimistic: rows join the open folder at once,
the batched server move settles behind them and each row is re-pointed at its reported new id
(refused rows roll back; a wholly failed paste restores the clipboard). A pasted copy inserts each
duplicate's row the moment the server reports the id its copy carries, cloned from the original;
without a reported id the copy appears on the destination sync instead, so a row is never shown
under an invented identity. `editClipboard.ts` (also gated pure) decides the text-versus-message
context, so Cut, Copy and Paste act on a text selection first and messages otherwise. Menu
accelerators are wired once in `useMenus` from the same item definitions the menus render (submenu
children flattened in), so a hint and its key cannot drift. The exception is an item marked `hintOnly`
(Cut, Copy, Paste and Select all among them): its key is owned by the native editor or the list's own
keyboard handler, so the menu only displays it and the two are kept in step by hand.

Folder operations: the `FolderService` creates, renames and deletes mailboxes on the server through the
`FolderActions` port. Each cached `Folder` records the server's mailbox hierarchy delimiter,
captured from the IMAP `LIST` response, so the leaf name and a rename's destination path are
derived with the real separator ("." on StartMail, not the default "/"); a folder with an unknown
delimiter falls back to "/". A folder is created either way round: `Create` takes an account and a
full path (the plus beside the Folders heading passes a bare name, which lands at the top level), while `CreateChild` takes a parent folder id and a LEAF name and
joins the two with that parent's own delimiter (`Folder.ChildPath`), so the caller never has to know
what the server's delimiter is. A leaf holding the delimiter is refused
(`ErrFolderNameHasSeparator`) rather than quietly nesting deeper than the name asked for; the parent
also supplies the account, so a subfolder cannot be created against the wrong one. `FolderService.Move` reparents a folder, moving it under a new parent through
the same path-to-path rename (an empty parent is the top level) and rejecting a move across accounts or
into the folder's own subtree; the sidebar's folder drag-and-drop calls this, while a same-level reorder is
a local per-account display order, since IMAP has no folder order. That display state (the custom folders'
order and the collapsed folder paths) persists durably in the database via `FolderUIStateService` and the
`folder_ui_state` table, so it survives an application update; the WebView's localStorage holds only a
warm cache of it for the first paint. localStorage lives in the WebView2 browser profile (by default
`%APPDATA%\PigeonPost.exe`, a directory named after the executable and managed by the browser runtime,
not by PigeonPost), which sits outside the application's own data directory and has proven not to
survive an update or reinstall, so nothing durable may live only there. Classification
gives each well-known role to exactly one folder: the server's RFC 6154 special-use attributes are
authoritative, otherwise the well-known leaf name is used; a name match nested under a different
special folder is rejected, so a stray "Sent" under Drafts never becomes the account Sent. Any stray sent
folders are reconciled into one top-level Sent at the start of each account sync (not the lighter
single-folder or all-inboxes refresh).

`\All` is read as the archive, which is what it means on Gmail: All Mail is where a message is found once
its Inbox label is removed; Gmail declares no `\Archive` of its own, so the two never compete there.
Without it the archive role fell to any folder merely named Archive while All Mail read as an ordinary
folder, which left one account pointing its archive at a folder that had never been synced. Nothing is
migrated for this: `SaveFolders` clears and rewrites every folder for an account on each sync, so the
roles settle on the next one. All Mail also holds a copy of every labelled message, so a message appears
there as well as in its label's folder. That is Gmail's model rather than a fault; it is also why a delete
in one place leaves the copy in the other visible until the folder is synced again.

The two copies are one message; its flags are shared. Measured on a live account: of two messages
unread in both INBOX and All Mail, one was marked read in the INBOX alone; on the next sync the All Mail
copy came back read while the untouched message stayed unread in both. So a bulk mark-as-read over the
archive would mark the whole mailbox read, the inbox included. It must never be offered: on Gmail the
archive is not a subset of the mail, it is all of it.

Mark read/unread and star/flag: the UI calls the facade, which routes through the
`MessageActionService`. It writes the flag to the local cache together with a pending intent, then pushes `\Seen` or
`\Flagged` to the server best-effort (via the `MailActions` port); the intent keeps the change durable
until the server is seen to agree (a replay's read-back or a fetch), so a sync never overwrites it with
stale server state. The unread
(bold) state and the star follow the cached flags. A bulk mark-read splits the two halves: `MarkReadMessages`
writes the whole selection to the cache (`SetFlagMany`, one transaction for the server-flagged accounts'
rows with their pending intent and one for any POP3 rows, which carry none) and returns. The front end then
refreshes the unread counts and the folders' own counts from it; only after that does
`PushReadMessages` land the change on the server with one batch per folder (`SetSeenMany`). The
badges therefore follow the list at once instead of waiting on a login per message. A flag change reaches every cached copy of that
message in the account rather than the named row alone: the named row's whole flag set, with the change
applied, is written onto each copy, so a flag one copy carried and the named row did not is overwritten
along with it. A server can present one message in several
mailboxes, which Gmail does for every label: a message labelled Work sits in Work, in the Inbox and in All
Mail as three rows with three UIDs, so reading it in one left the others bold until each folder happened
to be opened and synced, showing as unread mail the user had just read. Sameness is
`(message_id, date_ms, from_address, subject)` within the one account; an empty Message-ID matches
nothing, since otherwise every message without one would be treated as the same message. Message-ID alone
is not enough: it is shared across rows far too often to be an identity key (measured under the unread
counts below). Those collisions were inspected and are the same message stored twice, differing only in UID and stored size, so updating each of them is correct. Only the cache
is propagated, never the pending intent, which belongs to the message the caller named: where a server
shares flags between the copies its own push covers them all. Where one does not, the next sync of
that folder replaces its rows and the server's truth wins. `UnreadCounts` is the single derived-total choke
point: it reflects the cross-account total onto both the taskbar overlay badge and the tray icon (the
tray icon composites the app icon with the same red count badge, so the count stays visible even when
the window is hidden to the tray). Beside the counts it carries each account's newest unread message
date (`NewestUnreadByAccount`, the same snooze-aware visible set); the front end compares those dates
to per-account "last looked" watermarks it keeps in localStorage (`newMail.ts`, stamped on every
account switch) to light the account picker's elsewhere badge only for mail that arrived after you
last had that account open, so a standing unread backlog never lights a permanent cue.

Both account-level aggregates leave the archive out; `ListFolders` reports it as having no unread
either, so nothing anywhere badges archived mail; the archive still reports its total, so the folder says
what it holds. Archiving is the act of putting a message out of the way, so it should not keep
demanding attention; on Gmail the exclusion is load-bearing rather than a preference,
since the archive there is All Mail and holds a copy of every labelled message, so one unread message
counted twice, once where it is filed and once in the archive. Deduplicating the aggregate by Message-ID
was the obvious alternative and was measured and rejected: across two real accounts more than 900
messages each shared a Message-ID with another row, 601 of them inside a single folder, so it is not an
identity key and deduplicating would have undercounted every account.

Search: local, offline, operator-grammar full-text search over the cached mail. The grammar is a
domain concept: `domain.ParseSearchQuery` turns raw input into a modelled `SearchQuery` (bare prefix
words, exact `"phrases"`, `OR` groups, `-negation`, the field operators `from:` `to:` `subject:`
`filename:` and the structural predicates `has:attachment`, `is:unread`/`is:read`/`is:flagged`,
`in:<folder>`, `account:<name>` and `before:`/`after:`/`on:` ISO dates). The parser never fails: an
unclosed quote degrades the whole input to plain free text (flagged so the UI can hint), while an
unknown operator or operand stays literal search text. `MailboxService.Search` applies policy (the
UI's folder or account scope, the result cap) and hands the modelled query to the `MailStore`.

The index is `message_search` (FTS5): subject, snippet, sender, recipients, the plain
body and the attachment filenames. Bodies are cached lazily on first open, so body text becomes
searchable as messages are read (headers and the snippet cover everything from sync); the body-cache
save re-indexes its message in the same transaction. The `message_searchable_text` view is the single
definition of a message's searchable text: every insert site and the schema backfill select from it,
so the indexed shape cannot drift. The index is deliberately self-contained rather than FTS5
external-content: the text spans three tables (`message`, `message_body`, `message_attachment`);
external content requires every delete to reproduce the exact values as indexed, which cross-table
mutation ordering cannot guarantee; self-contained keeps every consistency path an idempotent DELETE
or reinsert by message id, at the cost of the index holding its own copy of the text. Folder, account,
flag and date predicates stay relational (joined in SQL, never indexed), so moves, flag flips and
scoping need no index maintenance at all. Ranking is BM25 with subject and sender boosted over the
body; each hit carries a `snippet()` of the matched text with matches wrapped in control-character
markers the UI splits on, so message content is never interpreted as markup. The consistency contract
(insert, body cache, folder replace, delete, account removal, flag changes) is pinned by the
`search_store_test.go` suite; a future index format change ships as a migration that drops and refills
from the view, the pattern that built the current index. The UI runs the query debounced with a scope selector (all mail, this
folder, this account), highlights matches in the result rows and is reachable via Edit > Search
(Ctrl+K). Clearing the query ends the search view rather than editing it: the hits go and the message
the reader was showing from them goes with them, along with the multi-selection and the full-width
reader; all three belonged to a listing that is no longer on screen. `useSearch` owns that teardown and
fires it on the transition out of an active query, so an ordinary edit of a running query leaves the
open message alone while a cleared box returns the folder listing with nothing open over it.

Coloured tags: the `TagService` use case manages user-defined tags (a name plus a validated `#rrggbb`
`Colour`) and their many-to-many association with messages, through the `TagStore` port. Tags and the
`message_tag` link table have their own migration; migrations apply incrementally from the recorded
`user_version`. Tags now round-trip onto IMAP keywords so an assignment made on one device reconciles on
another. Each `Tag` carries a frozen keyword, `$PPtag_` followed by the lowercase hex of the tag name's
UTF-8 bytes (domain `KeywordForName`, backfilled into a new `tag.keyword` column by a migration), so the same
tag derives the same keyword everywhere and a rename never rewrites it. Every assign or unassign writes the
local `message_tag` row and a row in the `message_tag_pending` intent table in one SQLite
transaction, so the assignment and its sync intent can never drift. Assigning pushes nothing at once: the
application `TagSyncService.FlushPending` replays the pending intents at the start of each sync, one batch
per folder, tag and value through the `MailActions.PushKeyword` port (an IMAP STORE of the custom keyword
followed by a read-back on the same connection). Each intent the read-back settles is cleared; a batch
that fails keeps its intents for the next sync. When a folder is fetched the service also reconciles the
server's own tag keywords back into local assignments, clearing a pending intent once the server agrees.
POP3 accounts skip all of this by design, since POP3 messages carry no keywords.

Flag changes (read, starred, answered, forwarded) round-trip the same way, through the
`message_flag_pending` intent table and the application `FlagSyncService`. A mark action writes the cache
flag and its pending intent in one transaction (`MailStore.SetFlag`), then pushes to the server
best-effort: a push that fails (offline; or against a server that accepts the STORE then drops it) leaves
the intent for every sync to replay. `FlushPending` re-resolves each message's current UID at push time
and pushes one batch per folder, flag and value through `MailActions.PushFlag`, clearing each intent the
read-back on that connection settles. Before a sync saves fetched summaries it overlays each unconfirmed
intent onto them (`ReconcileFetched`), so a fetch that still reports the old value, which Outlook.com does
routinely because it applies flag STOREs lazily or sheds them, cannot regress a change the user just made;
a fetch that shows the server agreeing clears the intent too. This is why viewing a message in the
reader marks it read durably: without the guard, the IDLE-triggered inbox re-fetch would write the
server's stale unseen flag straight back over the cache. POP3 accounts record no intents: their flags
are purely local and the sync's `preserveFlags` carries them across fetches whole.

Filter rules: the `RuleService` use case manages user-defined rules through the `RuleStore` port and the
`RuleExecutor` carries out what they decide. A domain `Rule` is ordered, can be switched off, can be limited
to named accounts and holds several conditions combined by a match mode (all or any) plus several
actions. A rule naming no account covers every account, including one added after the rule was written:
"unscoped" has to mean all, never "the accounts that existed at the time"; otherwise a rule would
quietly stop covering a user's mail the moment they add an address. `RulesForAccount` narrows the set before
evaluation, so scope is enforced in one place rather than checked per message. A condition matches one
field (all fields, From, To, Cc, any recipient, Subject or sender domain) against a value with an operator
(contains, is, starts with or ends with), case-insensitively unless the condition sets its
case-sensitivity flag, optionally NEGATED. Negation is a property of the condition rather than of one
operator, so every comparison has its opposite; the earlier `RuleOpNotContains` is retired into
contains-and-negated and its stored value stays reserved. A negation is read against the whole field: it
holds only when NO candidate string satisfies the operator, so "From does not contain acme.com" is false
when the address holds it even though the display name does not. The all-fields option reaches the sender,
every recipient, the subject and the sender's domain at once; it is what a new condition starts on,
alongside an all-of-these match mode, so a second condition narrows the rule.

The match mode combines the conditions, with one qualification: under `RuleMatchAny` a NEGATED condition
is still required, while the plain ones combine with or. A negation is an exclusion; an exclusion offered
as one arm of an or is satisfied by almost every message the rule was never about, so the rule
stops being about its subject at all: a rule filing two music shops widened, on the addition of a single
exclusion, to filing an entire mailbox. Nobody writes an exclusion meaning "or anything that is not
this". `Rule.matchesAny` is what says so; a rule holding only exclusions is satisfied by meeting all of
them. This changes nothing for a rule with no negated condition. Bcc is deliberately absent: the sending
server strips it, so a received message never carries one and such a condition could never fire. The
actions are mark read, flag, move to a named folder and delete permanently.

Evaluation stays pure: `EvaluateRules` returns one `RuleOutcome` per message describing what should
happen (flags applied, a destination folder, a destruction) and performs no I/O, because a move and a
destruction act on a remote server. Rules are tried in position order; flag actions accumulate, the first
move wins, a destroy ends evaluation for that message and `StopProcessing` ends it after a match.

`RuleExecutor` executes the outcomes during the sync, on messages just fetched and not yet cached, so a
destroyed message never enters the local store: `MailActions.DeleteMany` with an empty trash path marks
`\Deleted` and expunges where the message stands, with no Trash copy and nothing to tidy up afterwards.
That single step is wrong on a provider that archives on an expunge rather than deleting, where it left
every message a destroying rule claimed to remove sitting in Gmail's All Mail; `purgeViaTrashReporting` (the
reporting form of `purgeViaTrash`) takes the two-step route there instead (see Permanent deletion above).
Moves are batched per destination through `MoveMany`. Three guards bound the destruction, each pinned by
a test: rules run on the **Inbox only**, so mail the user has already filed by hand is never touched;
they act on **arrivals only** (an id the local store does not hold), so adding a rule never reaches
back over existing mail of its own accord (the Now button below is the one way it does, only when
asked); and destructive actions (moves as well as destroys) are held back until the folder has been **baselined**, the one
pass that records what a folder already holds, which is what stops a newly added account being
emptied by mail that arrived long before the rule. A batch the server refuses leaves its messages in
place and reports the failure.

The baseline is a stored fact (`folder_baseline`, keyed by folder id), read through
`MailStore.FolderBaselined` and written by `MarkFolderBaselined` only after the fetched messages are
safely saved: a folder marked ahead of a failed save would have its whole backlog read as arrivals on
the next pass. It is deliberately not inferred from the cached messages. That inference, "the local
store holds no messages for this folder", is equally true of an inbox the user has simply emptied, so
it exempted every message arriving into a filed-clean mailbox from the destructive actions, silently
and every time; for anyone who keeps their inbox at zero a destroying rule then essentially never ran.
It also cannot live on the folder row, because `SaveFolders` clears and rewrites every folder for an
account on each sync and would take the mark with it, re-arming the exemption forever.

`SaveFolders` also sweeps the messages whose folder has gone, in the same transaction. A folder id is its
account plus its path, so renaming or moving a folder brings the mailbox back under a NEW id while every
cached message keeps the old one: nothing lists those rows, nothing counts them and nothing deleted them,
so they accumulated for the life of the cache (one account held 2,439 of them across 18 dead folder ids).
The sweep is not limited to the account being saved, since a row is an orphan only when no folder
anywhere references it and another account's folders are untouched by that transaction. `schemaV54`
clears what earlier versions left behind, so an existing installation does not wait for a full account
sync. A message row is a cache of server data, so dropping it costs a re-fetch and nothing else.

**Applying a rule on demand.** `RuleBackfillService` is the on-demand counterpart, reached by the
Now button on a rule's row. It is
the one path that reaches mail the sync will not touch: it evaluates a single named rule over every
folder of every account that rule covers, over the messages already stored. It carries the outcome
out through `MessageActionService` rather than the server directly, so a backfilled move or deletion
goes through the same code as the manual one and the cache cannot drift from the server. It is
deliberately wider than the sync path in scope, because it is an explicit instruction about mail
already filed rather than an unattended reaction to mail arriving; it is narrower in one respect:
it evaluates that rule alone, so `StopProcessing` has nothing to stop. Its `Preview` runs
the same evaluation and touches nothing, so the counts in the confirmation are measured rather than
promised; a run reports the work that SUCCEEDED, taken from what each batch came back with, never
from the plan. A disabled rule is refused outright (`ErrRuleDisabled`) rather than silently
reporting that it changed nothing.

Both halves report progress, because both are slow enough on a real mailbox that silence reads as a
hang. The service takes a `RuleBackfillReport`, a plain function rather than a port interface since
it has one method and no state; a nil one is valid. It reports two phases, each with a total it
knows before it begins: the scan counts folders, which is why `targets` gathers every folder before
any is read (a bar that learns its own length as it goes cannot say how far along it is); the
applying phase counts messages, which is known once the scan has finished. It counts ATTEMPTS rather
than successes, so a refused batch does not shorten the bar while the run carries on. The facade
supplies a reporter that emits `rules:backfill-progress`, keeping the application layer free of
Wails; the front end holds one listener for both phases and draws a determinate bar.

The applying phase sends moves and destroys in batches of `actionBatchSize` rather than one call per
destination; mark read and flag go one message at a time, since that is the shape of the underlying
action. Grouping alone was not enough: a rule filing 2414 messages into one folder issued a
single `MoveMany` and so reported once, leaving the bar at its opening reading for the whole
operation, which reads as a hang. For moves and destroys the batch is the unit of three things at
once: one server round trip, one progress step and one cancellation check. It also bounds a single IMAP UID set to a length
every server accepts.

Cancelling separates the decision to STOP from the context the work runs on. `workContext` is
where that separation lives: every store and server call runs on `context.WithoutCancel` of the
caller's, while the caller's own context is read only between batches and between folders.

Threading the cancellable context straight down was tried first and is the thing to avoid. A cancel
then landed INSIDE `MessageActionService.MoveMany`, after the server had moved a batch of 200 and
before their rows were dropped from the cache; every one of those cache deletes failed with
`context canceled`. The mail had moved on the server while the local cache still listed it where it
had been; two hundred joined errors reached the interface. Stopping between batches costs
nothing because a batch is bounded; stopping inside one costs consistency.

The facade derives a cancellable context per run and publishes its cancel for `CancelRuleBackfill`,
clearing it under a generation so a finished run cannot strand a newer one. A cancel is NOT an
error: the counts come back with `Cancelled` set, reporting the work that had already landed. A
backfill's work is irreversible, so a cancel that reported nothing would be a lie about the mailbox.
A run refused in part while the rest landed answers no error either: `backfillRunResult` carries the
summarised refusal in `RuleBackfillDTO.Refused` beside the counts of what was done, because a Wails
binding that returns an error rejects its promise and the counts would never reach the page. A run
that changed nothing still returns the error, so a run refused outright reads as the failure it is.

What does reach the interface is bounded. A backfill acts on thousands of messages, so a failing
server can produce thousands of errors; `summariseBackfillError` shows the first
`maxReportedBackfillFailures` and then says how many more there were, since the difference between
four failures and four hundred is the whole story and a banner is meant for a sentence.

`RuleBackfillProgressDTO` is the one DTO on this surface Wails generates no TypeScript type for,
since it travels on an event rather than as a bound method's return and generation follows binding
signatures. Its front-end interface is therefore hand-written: the wire stated twice.
`TestRuleBackfillProgressWireShape` pins the marshalled bytes to the shape that interface declares, so a
change on the Go side fails the test; nothing reads the TypeScript itself, so a change there has to be
mirrored in the test by hand.

Because a rule runs unattended, the confirmation for a destructive action moves to rule-creation time:
the UI warns before saving a rule that moves or destroys mail and marks a destroying rule in the list.
A backfill is confirmed separately at the point it is asked for, against the previewed counts, since
it acts on a backlog the user can already see.
Conditions and actions live in the `rule_condition` and `rule_action` child tables keyed by rule id and
ordered by position (`schemaV50`); rules written before that carry over verbatim as one-condition,
one-action rules, their stored field, operator and action integers unchanged. `schemaV51` adds the
per-condition case-sensitivity flag, defaulting to 0 so an existing condition keeps comparing
case-insensitively, which is all any of them ever did. `schemaV52` adds the `rule_account` scope table;
a rule with no row there applies everywhere, so nothing needed backfilling. `schemaV53` adds
`folder_baseline` and marks every folder already in the database, since those installations established
their baseline through ordinary use; a folder written after that step, which is what a newly added
account produces, has no row and so still gets its one protected pass. `schemaV55` puts every
one-condition rule on the all mode: with one condition the two modes are identical, so no rule changes
what it matches, while a second condition then narrows rather than widens it. `schemaV56` adds the
per-condition negation flag and rewrites each stored not-contains condition to contains-and-negated,
which is the same test under the spelling every operator now shares.

The editor keeps the scope and a move destination consistent: a scoped rule is offered only folders in
the accounts it covers; narrowing the scope clears a destination that falls outside it. Without
that, a rule could name a folder it can never reach and the move would silently do nothing on every
sync; clearing it instead blocks the save until a reachable folder is chosen.

The editor lays the conditions out as the engine reads them: one list of what a message must match,
combined by the match mode, then a second of exceptions, any one of which lets a message off
(`RuleConditions.tsx`). A condition's list is its negation flag, so the move control on each row flips
that flag in place and the stored rule keeps the shape it always had. A per-row NOT switch came first and
is the thing to avoid: its word was printed whether it was on or off, so a plain condition read as a
negated one and the screen showed one flat list where the engine applied two.

**Moving a rule set between installations.** `RuleTransferService` is a separate use case from
`RuleService` because the two answer different questions: one edits a rule on this machine, the other
moves a set of them to another, where nothing local may be assumed. Its three methods are `Export`,
`Plan` and `Import`; it holds the `RuleStore`, the `AccountStore`, a folder lister and an id generator,
all injected; it knows the file only through a `RuleCodec` interface that round-trips a
`[]RuleTransfer`. The format itself lives in infrastructure, in the `rulefile` package, so the
application layer carries no JSON.

The travelling record deliberately drops local identity. A rule keeps no id, since an id is local to the
database that minted it; it keeps no position either, since the order is the order of the file. A move's destination
is written as an account plus a mailbox path rather than as a folder id: `domain.FolderIDFor` and
`domain.SplitFolderID` are the one spelling of that composition, so nothing is lost while the file stays
readable and an import can say which folder a rule wanted when this installation does not hold it. The
file is indented JSON headed by `kind` and `version`, so a JSON document of some other shape is refused
by name (`ErrNotARulesFile`) rather than read as an empty rule set; a file from a later format
version is refused outright (`ErrFutureVersion`) rather than read with its unknown fields dropped.

Name is the identity across machines. An incoming rule matching a stored one by name replaces it in
place, keeping its position, so re-importing a file updates rather than duplicates; anything else is
appended after the existing rules in file order.

A rule that cannot act as written here arrives switched off; both the plan and the result name it.
Two things a file can claim that the reader may not have: a destination folder and an account scope
(a scope counts as missing only when none of the accounts it names is held here).
Neither is an error, since both may exist later, so the rule is imported verbatim and disabled rather
than rewritten. Disabling is the honest answer because both alternatives are worse: left enabled, a rule
whose destination is unknown silently does nothing on every sync while looking active, which is the
failure the editor already refuses to save; dropping the unreachable part instead would quietly change
what the user wrote; for a scope that would mean widening a rule to every account.

`Plan` is `Import` with nothing written, so the confirmation is measured rather than promised. It
reports what would be added, what would be replaced, what would arrive switched off and which rules move
or destroy mail. That last group is why the confirmation exists at all: an imported rule runs unattended
on the next sync, so agreeing to a file is agreeing to whatever its rules do.

**The guide.** Help > Guide is the first entry on the menu: it names every picture the title bar, the
folder list and the foot strip draw, then states the rules the windows cannot state for themselves (what
is cached locally, what needs the app running, what a permanent delete does) and closes on the keyboard
shortcuts. It is the one Help panel
with nothing to fetch, since its words ship with the front end; `useHelpPanels` holds it as a flag beside
the two loaded panels so App carries one value for the whole menu.

The words live in `guideContent.ts` as data and `GuideModal.tsx` only draws them, so what the app says
about itself is one document rather than markup. Every entry takes its picture from the same source as the
surface it describes (`icons.ts` for the title bar and folder list, the donate artwork itself for the foot
tray), which is what stops the guide showing something other than the icon it names; `HelpModals.test.tsx` holds that, asserting each drawn image against the entry that declared it.

Each section heading is sticky within its own section, so the heading of the section being read holds at
the top of the body until the next one pushes it away. It sits on the dialog's background with its gap
below as padding rather than margin, because a margin is not painted and the text passing under it would
show through; `stylesheets.test.ts` holds all three declarations.

**Update check.** The application `UpdateService` compares the embedded VERSION against the newest
published GitHub release through the `ReleaseSource` port, implemented by
`infrastructure/update.GitHubReleaseSource` (a 5 second `net/http` GET of the latest-release
endpoint, which reports published, non-draft, non-prerelease releases only, so a tag pushed
mid-development can never prompt; the HTTP client is injected for tests). The service picks the
download asset for the running OS by filename suffix (`.exe` / `.dmg` / `.flatpak`), reports an
unreachable source as no update and treats a version the user skipped as seen but not available.
The facade binding (`updatesapi.go`, `CheckForUpdates`) runs the check off the main thread as every
Wails bound call is; the front end owns the triggers (`useUpdateCheck`: a launch check shortly
after start, a daily re-check and the manual Help / tray path, which ignores the skip) and renders
the outcome in `UpdateModal` (Download via the existing `OpenExternal` scheme allowlist, Skip This
Version persisted in localStorage with the other presentation preferences, Later). Automatic checks
surface nothing on failure or when up to date; the manual check reports both.

## IMAP connections

Every IMAP read and action reaches the server through `Source.connect` and gives its connection back
through `Source.release` (`internal/infrastructure/imap/source_auth.go`, `session.go`). What happens
between the two is the whole of PigeonPost's connection policy, held in one place because a mail client
that logs in too often gets its address blocked: StartMail did exactly that on 2026-10-07. Two paths
stand outside it. The account wizard's credential check (`Source.Verify`) logs in and out on its own,
since the account it checks does not exist yet. The IDLE watcher keeps its own long-lived connection per
account, since it is waiting on the server and cannot share one.

Each rule below is held by the tests named beside it, in `internal/infrastructure/imap` unless stated.

- **A full account sync is one session.** `SyncAccount` opens one through `MailSource.BeginSession`;
  every operation of that sync on that account (the folder list, the replays' pushes to it, every
  folder's fetch) shares one connection. A full sync of StartMail's 49 folders made about 51 logins
  before it. The lighter paths (`SyncFolder`, the inbox passes) open no session and rely on the parked
  connection below. `TestFullSyncUnderASessionLogsInOnce`, `TestSessionEndsAndKeepsToItsAccount`.
- **Between operations one connection per account is parked** (`parking.go`). `release` parks a
  connection rather than logging it out; the next operation for the same account, the same server, the
  same user and the same sign-in method takes it, after a NOOP proves it still answers within the dial
  timeout. A parked connection is logged out after five minutes idle, well inside the 30 minutes RFC
  3501 has a server keep one. Two operations at once each get a connection; when both finish one is
  parked and the other logged out, so the idle count never passes one. A session's connection is
  parked when the session ends, so a click after a sync costs no login.
  `TestParkedConnectionIsReusedOnceItAnswers`, `TestSilentParkedConnectionIsReplacedAtTheCheckLimit`,
  `TestParkedConnectionIsLoggedOutAtTheIdleLimit`, `TestEditedAccountDoesNotReuseTheOldServer`,
  `TestASecondConcurrentConnectionIsLoggedOut`.
- **A dead connection is never handed out.** The client library closes a connection whose reply it
  cannot decode; `connect` replaces a session's closed connection and the lot drops a closed one rather
  than parking it, so the fallback fetch and every later folder of the sync get a working connection.
  `TestSessionReplacesAConnectionTheClientClosed`, `TestUnlentAndClosedConnectionsAreNotParked`,
  `TestDroppedParkedConnectionIsReplaced`.
- **Replays go one folder at a time.** Pending flag and tag intents are pushed as one batch per folder,
  key and value (`MailActions.PushFlag`, `PushKeyword`), each over one connection; each intent is cleared
  as soon as the read-back on that connection shows the server agrees. A keyword ($Forwarded, a tag) is
  settled on an add only where the SELECT's PERMANENTFLAGS lists `\*` or the keyword itself, since a
  session-only keyword would otherwise clear the intent guarding a local tag; a removal is always
  settled from the read-back. `TestPushFlagUsesOneConnectionAndAnswersWhatSettled`,
  `TestPushFlagSettlesForwardedOnlyWhereTheServerKeepsIt`,
  `TestPushKeywordSettlesNoAddWhereTheServerMayNotKeepIt`; in `internal/application`,
  `TestFlagSyncFlushBatchesAFolderAndClearsWhatSettles` and
  `TestFlushPendingBatchesAFolderAndClearsWhatSettles`.
- **A folder synced before is refreshed from its listing** (`application/sync_incremental.go`). The sync
  asks for every message's UID, flags and tag keywords without headers (`MailSource.FetchListing`), then
  fetches full summaries only for the UIDs it has not cached (`FetchMessagesByUID`, in chunks);
  `domain.MergeListing` gives cached messages the server's current flags and keywords and drops what the
  server no longer lists. Fetching every summary on every sync was measured at up to 40 seconds for 410
  messages against Outlook.com, so a 54-folder account never finished one. The cache is trusted only
  under the UIDVALIDITY the folder was settled with. A folder never settled is fetched in full, as is a
  renumbered one (including one renumbered between the listing and the fetch) and every POP3 folder,
  since POP3 reports no UIDVALIDITY. `TestFetchListingAsksForFlagsOnly`, `TestFetchMessagesByUIDFetchesOnlyThoseUIDs`; in
  `internal/application`, `TestFetchFolderRefreshesASettledFolderFromItsListing` and
  `TestFetchFolderFetchesInFullWhereTheCacheCannotBeTrusted`.

Every summary fetch, listing, folder list and replay push writes a start line and an end line to the
run log through `traceStep` (`trace.go`): the account, the step, the folder, the time it took, the
message count and the error. A stalled sync therefore leaves the step it stalled in on record.

## Errors

Wrapped with `fmt.Errorf("...: %w", err)` and matched with `errors.Is` against sentinel errors. No
custom error types beyond sentinels.

A message the cache no longer holds is one of those sentinels (`application.ErrMessageNotCached`) rather
than a bare `sql.ErrNoRows`, because it is a state the interface meets in normal use: a list read before
a sync, a move or a folder rename still shows rows whose messages the store no longer has; every
action on such a row then asks for a message that is not there. On the bindings that route through
`mailError` (below), `friendlyMailError` turns it into a sentence
saying the message has moved on, so the reader is never shown the query that failed. The front end
re-reads the open folder when a body cannot be read, so the row leaves the list instead of staying there
unusable. A message that is still cached and merely failed to fetch survives that re-read.

`friendlyMailError` (`mailerrors.go`) translates eight cases and returns every other error unchanged so a
genuine fault keeps its detail: a connectivity failure becomes the plain offline message, a server that
takes the sign-in then refuses an IMAP session becomes `errIMAPRefused` (which names the setting to check
without claiming it is off), a server that takes the sign-in then refuses to accept mail becomes
`errSMTPRefused`, an uncached message becomes the message-has-moved-on sentence, a server that says it
is temporarily unavailable becomes `errServerUnavailable` (checked before either sign-in case, so an
outage never sends the reader to a correct password),
a server that declines the credential becomes `errSignInRefused`, a server that states it wants an
application-specific password becomes `errAppPasswordRequired` and a reply the client cannot decode
becomes `errUnreadableResponse`. `App.mailError` wraps it. It first records and removes any
`ErrSentCopyNotSaved`, since a lost Sent copy belongs to a message that was delivered and must never
reach the interface as a failed send. Then, where the translation replaces the original it
records the original through `errlog` first, because a message fit to read asserts a cause and asserting
a cause is exactly when the evidence for it stops being available. An error passed through unchanged
still carries its own detail, so it is not recorded and the log stays a list of the cases where something
was hidden.

The sync bindings (`SyncAccount`, `SyncFolder`, `SyncAllInboxes`) are the exception and go through
`App.syncMailError`, which records every failure, translated or not. The premise above does not hold for
them. The front end calls `SyncFolder` after every move, on a timer and on opening a folder; it treats a
failure as something the next sync reconciles, so it shows nothing and an untranslated error's detail
reaches nobody. A Hotmail account's Sent folder stopped refreshing for six weeks that way with nothing in
the log. `TestSyncMailErrorRecordsEveryFailureOnce` holds it. The new-mail notifier's own inbox passes record
their failures through the same error log directly.

Beside that error log sits the run log: `run.log` in the application's data folder, beside the database,
kept by `internal/infrastructure/runlog`. `keepRunLog` in `main.go` opens it before anything else can
fail. Each run appends a line naming when it started; a run that finds the file past 1 MiB starts it afresh.
Every line written through Go's `log` package lands there, the IMAP progress lines above included. A
windowed Windows program is started with no error output, so where the run has none its error output is
pointed at the file as well and the Go runtime's crash report lands there; where it has one, the crash
report is copied to the file. A run that cannot open the log carries on without one.

The last four are worded to assert as little as the failure carries, which is what the recording above
exists to compensate for and is better than needing it. `errServerUnavailable` reports only what the
server itself stated: that it is down for now and that this is a problem at the provider rather than
with the account. It adds only that PigeonPost will try again. A tagged refusal names no reason, so
`errSignInRefused` says the sign-in was refused and points at the two fields worth checking rather than
claiming the password is wrong: a mistyped password, an app password since revoked and a provider that
has stopped taking plain passwords all arrive identically. `errAppPasswordRequired` is the one case where
a remedy may be named; it is named only because the server named it: `domain.IsAppPasswordRequired` matches the
provider's own words, held in the domain beside the sentinel so the IMAP reader and the SMTP sender
cannot spell the phrase two ways. `errUnreadableResponse` asserts nothing at all, since the exchange
failed rather than anything the reader owns.

The marking happens where the library error is produced, never by reading text at the facade:
`imap.markRefusal` reads a tagged NO off the client's own `*imap.Error` (marking it unavailable rather
than refused when it carries the `UNAVAILABLE` response code), `smtp.authError` does the
equivalent for a refused submission, the SMTP transport marks an AUTH reply of 421 or 454 unavailable by
its reply code and `imap.markUnreadable` labels a decode failure by the library's
decoder prefix, that last being a string match only because the library raises no sentinel for it.

The send surface reaches the translator through the same wrapper as every other binding. It did not
always: send and Save draft returned the raw transport error, so a mailbox refusing authenticated
submission surfaced as the server's own text with no reading of it. Send, Save draft, a reopened
draft's file fetch (`DraftAttachments`), sync, the move, copy, junk and delete actions and the account wizard's add and
update now route through `mailError`, which is what
makes a refusal legible at the point it happens. The wizard was the last of those and mattered most: it
is where a credential is first offered, so a refusal there is the ordinary outcome rather than a fault; a sign-in message that never reached it would have missed the case it was written for.
`TestSendSurfaceTranslatesItsErrors` and `TestAccountSetupSurfaceTranslatesItsErrors` scan the source to
hold both, since a detector that is right and wired to nothing reads exactly like one that works. Not
every mail-facing binding routes through it yet: the folder bindings in `foldersapi.go` (create,
create subfolder, rename, delete, move) and the single-message read, flag, replied and forwarded marks
in `app_actions.go` still return the raw error, as do the meeting sends in `schedulingapi.go`
(`RespondToInvitation`, `SendMeetingRequest`, `SendMeetingCancel`). The bulk mark-read bindings (`MarkReadMessages`,
`PushReadMessages`) do route through it.

## Quality enforcement

- `internal/domain` and `internal/application` at 100% test coverage, enforced by `./test.ps1`, which
  fails the run when either drops below it. The same script checks formatting and runs `go vet` first,
  each failing it outright. A bare `go test ./...` checks no formatting, applies no coverage gate and
  runs only the small subset of vet analysers `go test` carries.
- Application use cases tested against hand-written fakes (no mock libraries).
- Infrastructure tested against a real SQLite database in a temp directory.
- Structural AST tests enforce layering, domain purity, the module-size limit, the composition
  root whitelist and the outbound list.
- The React front end has its own Vitest and jsdom suite: a coverage gate on the pure logic modules, a
  structural boundary test that keeps them pure and a module-size test holding the same 400-line limit
  the Go guard holds, with `App.tsx`, the one module over it, exempt by decision and held under the
  ceiling recorded for it. The coverage gate in `vite.config.ts` covers the pure modules the boundary
  test names except `tz`, `folderPaths`, `threads`, `outbox`, `tagColours` and `categories`.
  `src/test/setup.ts` points `localStorage` and `sessionStorage` at jsdom's storage, because Node 25 and
  later define Web Storage getters of their own that answer undefined without a flag; the suite then runs
  on any Node version. Two further
  structural tests read source rather than behaviour: one holds every dialog's action row and scrolling
  body, the other holds the stylesheets' hover gating, the pane watermark's stacking, pointer and
  token declarations, the empty-list line's pointer gate, the leading line the two bars and the sidebar labels share (see Styles below),
  the bold name of a folder holding unread mail
  and the pinned headers: the reader's whole top with its capped conversation list, the guide's sticky
  section headings and the attached-email viewer's fixed column.

## Styles (frontend)

`frontend/src/App.css` is a manifest: a header comment, then nothing but `@import` lines pointing at per-concern files under
`frontend/src/styles/`, listed in the order the sections had in the original single stylesheet so the
cascade is unchanged. The split is by concern, not by component, because shared globals (`.btn`, `.modal`,
`.icon-btn`, the theme variables and the focus/hover rules) belong to no single component.

Rule for new styles: add a file under `frontend/src/styles/` and `@import` it from `App.css` in the right
place. Keep `App.css` a manifest (its header comment and `@import` lines only); never inline component rules back into it or let a
per-component file own a shared global. A concern file past 500 lines is split at a top-level comment
boundary, its tail going to a new file imported straight after it so the cascade order is unchanged;
`stylesheets.test.ts` fails the suite when one is over. Tests that hold a rule read it through
`ruleBlock`, which finds it in whichever stylesheet holds it, so a split cannot leave a check reading a
file the rule has left.

A `:hover` rule on a class worn by a button must also require `:enabled`;
`frontend/src/styles/stylesheets.test.ts` fails the suite when one does not. It reads the stylesheets
themselves rather than a rendered component, because the defect it exists for is a rule that wins on
specificity over another rule in the same file. The app mark shipped with a rectangle drawn round it
under the mouse this way: the mark borrowed `.icon-btn` for its geometry and asked for a transparent
border, which an ungated `.icon-btn:hover` then repainted. The comment beside the mark already said the
hover rule was gated, so the intent was written down while the code disagreed with it. A comment cannot
fail. The same test now pins the pane watermark that mark became, for the same reason: its two
load-bearing declarations are invisible to a rendered-component test, because jsdom computes neither
stacking nor hit testing.

Every control in the header and every row in the folder list carries drawn artwork rather than an emoji.
An emoji is rendered by whichever font the platform happens to ship, so neither its weight nor its
palette can be relied on across Windows, macOS and Linux; a set of pictures the repository owns is the
same set everywhere. `frontend/src/icons.ts` is the one home for the mapping from a name to a picture:
it holds every glyph import and the `folderIcon` map from a folder kind to its mark, so a component names
a glyph rather than carrying a path of its own. The two pictures that are not glyphs are imported where
they are drawn: the application icon (About, the splash) and the donate artwork (the foot tray, the guide). The pictures themselves are generated from the masters in
`assets/` by `tools/genicons` (see [DEVELOPMENT.md](DEVELOPMENT.md)), which crops each to its visible pixels and
scales it to one common ink height, its width following the artwork. A glyph file therefore carries ink
and no padding, which is what lets each surface normalise as it wants; the two want different things.
The folder list sizes by height (`--folder-icon-size`), so a column of marks reads as one optical height;
a fixed slot beside it holds every label at the same x while the marks themselves differ in width. The
title bar fits each into an explicit square box (`--titlebar-glyph-size` on both axes with `object-fit`),
which normalises on the longer side and is what keeps every button identical.

Squaring in the generator was tried first and is the thing to avoid: it bakes the padding into the file,
so both surfaces are forced to normalise the same way and a wide drawing pays for its width in height.
Measured across this set the ink aspect runs from 0.94 (deleted items) to 1.49 (sent), with inbox next at
1.34, so a square box sizes each mark by whichever side happens to be longer and the wide marks stand
visibly shorter than their square neighbours.

The header's size rule is scoped to the `header.titlebar` element rather than the class, because the
footer is built from `.titlebar` too and its donate mark keeps the smaller `--titlebar-icon-size`.

The window is topped and tailed by the same bar. `TitleBar` is the header carrying the menus and the
working controls. The application's own icon is not on it: it stood in the left corner wearing an icon
button's box, where it repeated at 61px what the window title already says in text while taking room from
the controls. It is now the watermark behind the two working panes (below), so the identity is stated once
and stated large. There is no wordmark either, for the same reason.

`.titlebar-left` therefore holds the all-accounts unread badge alone; the controls read left to right
from it: the File, Edit and View menus, then the rules and templates pair, then the Mail menu with
compose, add account and sync, then Contacts and Calendar. The theme toggle and Help close the bar at the
far end. `margin-right: auto` on `.titlebar-actions` is what holds that shape, taking the spare width on
its right so the working group stays on the left while `.titlebar-right` is pushed to the edge. Three
`.titlebar-sep` rules group the working controls; no rule stands before the theme toggle, because the
width between the two groups already separates them.

The bar's leading control starts on the same line as the sidebar's section labels below it (ACCOUNTS,
FOLDERS) and as the donate mark in the tray at the foot, which is the header's own padding since the
footer wears `.titlebar` too. `--bar-ink-x` in `style.css` names that line and the surfaces take their
leading inset from it, rather than each writing a number that drifts the
moment one of them is tuned. The token alone did not line them up, because `.titlebar-left` sits between
the bar's edge and its first control: it holds the all-accounts unread badge and nothing else, so with
nothing unread it was an empty box contributing a gap of its own and the File menu stood eight pixels
right of every label under it. It is taken out of the flow while it is empty (`.titlebar-left:empty`);
when the badge is there it takes that leading place itself. `stylesheets.test.ts` holds both halves,
since jsdom lays nothing out.

A first attempt aligned the artwork inside those boxes instead, pulling each bar left by its own button's
inset so the pictures met the line. It was measured and rejected on sight: the buttons then began outside
the line every label kept, so the bar read as overhanging the window's edge rather than as sharing it.
What the eye lines up here is the control, not the ink inside it.

`.titlebar-left` carries `flex-shrink: 0`, so the leading group keeps its width whatever else is on the
bar. Without it a window too narrow for the full run squeezes that group first and the controls after it
are painted over what it holds; `stylesheets.test.ts` holds the rule.

Three other arrangements were tried and none survived a maximised window. The first left the menus in the
left group and moved only the working controls to the centre, which split one sequence into two with a
gap in the middle of it. The second moved the menus too and held the whole run dead centre with a
three-column grid, which measured exactly centred and still read as a row floating in an empty bar. The
third gathered every control against the right edge, which put the whole run a screen's width from the
left corner and grew worse the wider the window got. All three are recorded in `TitleBar.tsx` and in the
stylesheet so the ground is not covered again.

The message list and the reader each carry the application's icon as a watermark, centred and fixed in
the pane while its contents scroll inside it. It is painted by a `::before` on the pane rather than as a
background image on it, because a background cannot be faded on its own and `opacity` on the pane would
take the message rows down with it. The pseudo-element sits at `z-index: -1` inside a stacking context the
pane is given explicitly (`isolation: isolate`), which is what puts the mark after the pane's own
background and before every child of it; without the stacking context that negative index escapes to the
nearest one and the mark disappears behind the application's background instead. `pointer-events: none`
is the other half: the element covers the whole pane, so without it every click in the list would land on
the watermark rather than on the row under the cursor. Both declarations are held by `stylesheets.test.ts`.
Its size and opacity are `--watermark-size` and `--watermark-opacity` in `style.css` beside the palette,
so the two panes are tuned together and cannot drift apart; the size is capped as well as proportional, so
a maximised window does not hand the mark the whole pane. The proportion is of the WINDOW rather than of the
pane, because a `background-size` percentage resolves against the element it paints: one token drew the mark
at half the size in the narrower message list, which is the drift a shared token exists to prevent. The cap
keeps the one size wearable in that narrower pane, which opens at 380px and does not widen with the window.

`BottomBar` is the footer at the foot of the window. It wears
`.titlebar` itself rather than a stylesheet of its own, so the two match in height, padding and
background by construction instead of by two sets of numbers kept in step by hand. `.bottombar` adds
only what genuinely differs: the rule moves from the bottom edge to the top and `margin-top: auto`
pins the bar down on a screen whose body does not take the spare height itself (the welcome screen;
`.panes` already holds it there with its own `flex: 1`). Its one control is the donate button, which
hands the payment page to the browser through the same `OpenExternal` scheme allowlist every link in
a message takes, so the app makes no request of its own. The rest of the bar is the hover readout
(`HoverReadout`): a hovered link's real destination with its host in bold, a warning first when the
link's visible text names a different site and a refusal for a scheme PigeonPost will not open; else the
name of a hovered emoji. While it has a reading the tray takes `.bottombar-raised` (`z-index: 45`), above an
open dialog's backdrop (40) yet below the close choice and the pickers (60 and over), so a link hovered in
the compose window or a popped-out message reads at full contrast.

A control at that corner needs its tooltip flipped. The shared `[data-tip]` tip opens downwards and
centred, which is right everywhere above the fold and wrong in both axes here: measured against a
720px viewport, a tip 6px below a button whose own bottom sits 8px from the foot took the document to
742px and rendered off-screen; centred on a button held at the far left of the bar its first words
were cut off by the window edge. The tip is positioned against the button rather than the bar, so one
`.bottombar` rule opening it upwards and anchoring its left edge covers both.

An empty message list says so in the middle of the pane, on the mark, exactly as the reader does.
`.empty-state` is a centring flex box taking `flex: 1`, which the reader's own column layout gives height
from; the list's scroll region is a plain block, so `flex: 1` was inert there and the line sat at the top of
the list against a mark centred behind it. The box is taken out of flow and stretched over the pane
(`position: absolute; inset: 0`) rather than given a height inside the scroll region, so both panes centre
their line on the same box the mark is centred in; sizing it to the region instead left it a couple of dozen
pixels lower than the reader's, which is two panes saying the same kind of thing in two places. The region is
not made a flex container either, because the virtualised list is an absolutely positioned column of a
measured height and a flex item would be shrunk to the pane, taking the scroll with it; absolute positioning
is safe because the list and the empty state are never rendered together. Measured in the engine the app
renders in, with panes of 380px and 760px: both lines centre at the same height, each on its own pane.

Stretched over the pane, that box also lies over the search bar and everything else above the scroll
region, so it carries `pointer-events: none`. It shipped without it and took every click meant for the
search box and its clear button whenever a search found nothing, so the query could be neither edited
nor cleared: hit testing at the cross and at the input both answered the empty-state box. The box only
ever holds a line of text, so nothing inside it needs the pointer. `stylesheets.test.ts` holds the
declaration, since jsdom does no hit testing.

One sidebar layout rule: `.pane.sidebar` disables the pane's own overflow and scrolls an inner
`.sidebar-scroll` region holding the folder tree alone, so the cross-account entries, the account picker
and the Folders header (all inside the pinned `.sidebar-header`) stay put while the folders scroll
beneath them. The accounts section is one dropdown rather than a list precisely so the folders keep
that space. A new sidebar section belongs in `.sidebar-header` unless it is meant to scroll with the
folders. `Sidebar.test.tsx` pins this structure.

A folder row carries two unread cues with different reach, both read from the cached counts.
`descendantUnread` (`folderPaths.ts`) sums the subtree. The badge adds that sum only while the folder is
collapsed, since an expanded folder's children show their own. The `has-unread` class, which draws the
name in bold, takes it either way, so every folder above an unread message is bold until the whole
subtree is read. `Sidebar.test.tsx` holds which rows wear the class; `stylesheets.test.ts` holds that
the class draws bold.

That dropdown is a listbox built in `AccountPicker.tsx`, not a native `select`, for one behavioural
reason: a native select is silent when the option already showing is re-picked, so choosing the account
you are already in did nothing, when it should take you back to that account's inbox. Every pick reports
its account and App opens that account's inbox from there, current one included. It remains a single
focus-ring stop as the select was: focus rests on the trigger and never enters the popup, with Up and Down
walking the options through `aria-activedescendant`, Enter picking, Escape dismissing and Tab or the
horizontal arrows closing it as the ring steps away. The closed trigger also carries the elsewhere
badge (outlined, matching the folder tree's rolled-up badge: an outline means "not here") summing the
unread on accounts with mail newer than their watermarks, with the per-account breakdown one click
away in the open list.

Every other pick-from-a-list control is `Dropdown.tsx`; the app holds no native `select`. A native
select's popup is a window of its own that the web engine sizes: on Windows it has twice come up about
two rows tall, a fault whose cause lies outside the page and was never found. `Dropdown` draws its list in
the page instead, on the document body at a fixed position, so no scrolling dialog clips it and no dragged
dialog shifts it. `placeMenu` (`dropdownMenu.ts`) decides where it opens: a list the window can hold is
always shown whole; only a taller one scrolls, in the roomier side. The keys are the account picker's plus
Home, End, Page Up, Page Down and typing to jump. `nativeSelect.test.ts` fails if a native select returns.

## Calendar and contacts

This section records the shape of the address book and calendar; each piece is held to
the same layer rules and tests as the body above.
The invariant is unchanged: `UI -> Application -> Domain <- Infrastructure`, same layer rules, same
composition root, same 100% domain gate. The address book is built before the calendar because it is
the simpler half (no recurrence, timezones or RRULE) and it exercises the shared import/export seam the
calendar then reuses.

**Domain.** New pure value objects, immutable and validated on construction like the mail entities.
Address book first: `Contact` (id, vCard UID for lossless round-trip, formatted name, the five vCard N
parts (given, middle, family, honorific prefix and suffix), organisation, title, note, birthday and
slices of `ContactEmail`, `ContactPhone` and `ContactAddress` (all seven vCard ADR parts, PO box and
extended address included), each a labelled value, plus an opaque passthrough: the vCard property lines the model does not
hold, kept so an export writes them back) and `ContactGroup` (id, name, member contact ids, with `With*` copy methods for membership).
Calendar: `Calendar` and `Event` (id, ICS UID, summary, start/end, all-day flag, location,
description and an optional recurrence rule); time enters only as already-resolved values, so the
domain still reads no wall clock.

**Application.** Ports mirroring the mail stores: `ContactStore` (list, get, save and delete contacts;
list, save and delete groups; read a stored contact's passthrough) and `CalendarStore` (calendars, events and preserved passthrough components). Import and export sit behind a codec seam
so the use case is format-agnostic: a `ContactCodec` interface with `DecodeImport([]byte) ([]domain.Contact,
int, error)` (the int counts records skipped because they cannot form a contact, so one bad record
costs only itself) and `Encode([]domain.Contact) ([]byte, error)`, implemented once per format and a
`CalendarCodec` likewise. The facade picks the codec for the chosen format
(`contactCodec`) and hands it to the `ImportContacts` / `ExportContacts` use case, which reconciles by id,
then a shared email address, then display name for a contact with no email, so a re-import updates rather
than duplicates.

**Infrastructure.** Adapters implementing the ports: `storage` holds `contact`, `contact_email`,
`contact_phone`, `contact_address`, `contact_group` and `contact_group_member` tables, plus `calendar` and
`event` tables. Codec adapters: `vcard` (emersion/go-vcard) and `csv`
(stdlib `encoding/csv`) for contacts, plus `ics` (emersion/go-ical) for calendar. Two contact codecs
exist deliberately: vCard covers Thunderbird and single-contact Outlook; CSV covers Outlook's bulk
contact export/import (Outlook exports the address book as CSV, not vCard; Thunderbird reads CSV too).
The vCard codec keeps each card's unmodelled properties as the card's own lines rather than as decoded
go-vcard fields, because go-vcard's decoder unescapes a value and so loses whether `CATEGORIES:a,b`
named two categories or one; PHOTO, LOGO and SOUND (inline media) and PRODID and REV (the exporter's own
stamps) are dropped; no line naming a modelled property is kept, so a stale copy cannot contradict an
edit. `ContactService.SaveContact` carries the stored passthrough across an edit through
`ContactStore.ContactPassthrough`, since the form never sees it; it lives in `contact.vcard_passthrough`.
The pure decode/encode logic lives in these packages and is unit-tested (see TESTING.md for the measured
coverage). They sit outside the 100% gate, which covers the domain and application layers only.

**Automatic collection.** `ContactService.CollectAddresses` adds a minimal contact (the address as
its display name) for each given address not already anywhere in the address book, case-insensitively
and best-effort: a malformed address is skipped, never an error. The front end calls it fire-and-forget
after a successful send with the message's recipients (the sender's own addresses filtered out by the
gated pure `autoCollect` module), gated by a locally persisted on-by-default setting toggled on the
Contacts page. Collection is a side effect of sending, so it can never fail a send that succeeded.

The `csv` package is split by concern because the two exporters agree on almost nothing: `mapping.go`
holds the column-alias tables and the row-to-contact rules, `encoding.go` normalises input to UTF-8
(neither exporter reliably writes it; a byte-order mark left in place binds to the first header
and silently drops that column), `delimiter.go` detects the field separator (a comma by default; a semicolon
where Excel and Outlook write one on a decimal-comma locale; a tab), `dates.go` normalises birthdays to the ISO form
the editor accepts and `csv.go` orchestrates. Reconciling a re-import is deliberately NOT the codec's job: CSV carries no
stable per-contact id, so matching is a policy over the whole address book and lives in
`ContactService.ImportContacts`, which matches on id, shared email address or (for a contact with no
email) display name and merges through the
pure `Contact.MergedWith` in the domain.

**UI.** A contacts dialog and calendar month, week and day views, both clients of the Application
use cases only. The contacts dialog is wide, laying the address book out as a three-column card
grid; each card opens its contact on click or via its edit pencil, in an editor stacked over the
address book (`ContactFormModal`; groups have `ContactGroupFormModal`). Deletion lives in that editor's
action row beside Save (still behind the confirm-before-delete rule, whose confirmation belongs to the
address book) rather than on the list rows. A postal address in the editor is a three-column field grid
with its remove control alongside, so it cannot be squeezed out of view. Date entry
everywhere in the app (a contact's birthday, an event's start and end, repeat-until, send later and
the snooze picker) is the shared `DateField` component: the native input stays for typing, while its
calendar button opens the themed `DatePickerDialog` instead of the engine's minimal native picker;
the dialog's month-grid model is the gated pure `datePicker` module and picking a day merges only
the date, so a datetime field keeps the time already typed. The week and day
views are an hour time-grid: an all-day strip, timed events sized by start and end, clashing events in
side-by-side lanes. The month view lays each week's events out as bars: a multi-day event spans the day
columns it covers as one continuous bar, squared where a week boundary clips it and stacked in lanes above
the single-day chips, with a "+N more" when a day overflows; the span and lane placement is pure and tested
in `calendarModel`.

**Interop acceptance.** What the tests hold: input in the shape Outlook and Thunderbird write (a
Thunderbird vCard and calendar, Outlook's Teams and Windows-zone calendar properties, both programs' CSV
headers and encodings) decodes into PigeonPost; a PigeonPost export decodes back into PigeonPost
without loss for calendar (ICS) and contacts (vCard and CSV). That input is written into the tests; no
test imports a file exported by a running copy of either program, nor checks that either program
accepts a PigeonPost export.

**Calendar recurrence (RFC 5545 expansion).** The `Event` now models the whole recurrence set: the raw
RRULE plus RDATE and EXDATE occurrence lists and a RECURRENCE-ID for an override event, all as
already-resolved values so the domain still reads no wall clock (the date lists are stored as
comma-separated Unix milliseconds and the recurrence id as milliseconds). Expansion needs an RRULE
parser, which the domain must not depend on, so it lives behind a new Application port,
`RecurrenceService` (`Expand` an event into `EventInstance` occurrences within a window; `TruncateBefore`
rewrite a rule to end before a time; `SplitCountForward` reduce a COUNT rule for the forward half of a
split), implemented in `infrastructure/recurrence` over the pure-Go
`teambition/rrule-go` library. `CalendarService.ListEventInstances(from, to)` groups events by series
(UID or id when absent), expands each master, suppresses the generated occurrence an override replaces
and merges one-off events, all sorted by start; a malformed rule degrades to a single instance rather
than losing the event. Editing or deleting a recurring occurrence carries a scope (this, this-and-future,
all): `this` writes a single-occurrence override, `future` truncates the master with UNTIL and starts a
new series from the split (migrating later overrides) and `all` rewrites the master. When the split
leaves the recurrence unchanged, `SplitCountForward` reduces a COUNT-based rule by the occurrences before
the split so the forward series carries the remaining count and the two halves keep the original total
(an open-ended or UNTIL rule needs no adjustment; a rule the user changed is honoured as given). The `ics` codec
extracts and re-emits RDATE, EXDATE and RECURRENCE-ID alongside the existing opaque `Extra`
pass-through, so the round-trip stays lossless.

**Event timezones.** An `Event` also carries an IANA zone (the `time_zone` column), so a recurring event
keeps its local wall-clock time across daylight-saving changes: its Start and End stay absolute instants;
the zone says how they are shown and expanded. The expander anchors DTSTART in that zone before
generating, so a 9am daily event stays 9am local while its UTC instant shifts across the DST boundary;
the IANA database is embedded (`time/tzdata`) so `LoadLocation` resolves on Windows. The `ics` codec reads
the `TZID` parameter on import and writes `DTSTART;TZID=...` on export (the IANA name, which Google,
Outlook and Thunderbird resolve from their own databases); a UTC or all-day event carries no zone. On the
front end a zone picker sets the event zone, the form interprets and shows its wall-clock times in that
zone; occurrences render in the browser's local zone. Export also emits a `VTIMEZONE` for every zone
the events use, so the file defines the zones its `TZID` parameters reference rather than relying on the
reading application's own database. Each is generated by probing the zone across the earliest event's
year to find its standard and daylight offsets and the transitions between them, then writing STANDARD
and DAYLIGHT sub-components with an RRULE derived from each transition date (a zone without daylight
saving gets a single STANDARD). RDATE, EXDATE and RECURRENCE-ID are written as UTC instants.

**To-dos and journals.** The `ics` codec models only VEVENTs but a VTODO or VJOURNAL is preserved
verbatim as a `domain.CalendarPassthrough` (UID, kind, the component re-serialised as a standalone
VCALENDAR) rather than dropped. `Decode` returns passthrough alongside the events; `ImportEvents` stores
each in the `calendar_passthrough` table (keyed by UID so a re-import replaces); and
`ExportEvents` re-emits them. So an imported calendar's tasks and notes survive an import and export
round-trip even though PigeonPost does not yet display them.

**Reminders.** An `Event` carries a list of `Alarm` reminders, each a signed trigger offset from the start
(stored as comma-separated seconds; the facade exposes them to the UI as whole
minutes-before). The `ics` codec reads relative-trigger `VALARM` children into alarms and re-emits one
`DISPLAY VALARM` per modelled alarm with a friendly duration (`-PT15M`, not the library's `-PT900S`);
it replaces only the alarms it models (a relative trigger with a DISPLAY action), so an exotic imported
alarm (an absolute trigger, an EMAIL or AUDIO action) is left untouched and survives the round trip.

**Reminder scheduling.** `CalendarService.DueReminders(since, now)` expands events and
returns the reminders whose trigger falls in that window; a scheduler goroutine in the composition root
polls it every thirty seconds and emits a Wails event that the front end shows as an on-screen banner. On
launch it first calls `PendingReminders(now)`, which fires reminders for still-imminent events (starting
at or after now) whose trigger lapsed while the app was closed, so a reminder for an upcoming event is not
missed; a reminder for an event already started or past is not resurrected; the catch-up and live
windows do not overlap.

**Alerting.** When a batch of reminders fires, the composition root also draws attention from
outside the window: it flashes the taskbar button through an injected `ReminderAlerter` (the `taskbar`
package's `Flasher`, a build-tagged no-op off Windows) and raises a notification through the `taskbar`
package's `Tray`. The tray notification is a Windows balloon on the tray icon or a native desktop
notification off Windows (a freedesktop D-Bus notification on Linux, an `osascript` notification on
macOS, a no-op on any other platform). The taskbar flash and the balloon both skip while the window is
in the foreground, since the in-window banner already shows the reminder there; each makes that check
through the shared `isForeground`, keeping its own handling of a window it cannot find. The chime is
outside that rule (see The notification sound below), because nothing in the window makes a noise.

**The notification sound.** On Windows a balloon raised through `Shell_NotifyIconW` plays the shell's
one default notification sound, which is the same sound every other app and tool raising a stock
notification gets, so a PigeonPost alert cannot be told apart by ear from anything else on the machine.
The tray therefore sets the Win32 `NIIF_NOSOUND` flag (`niifNoSound` in the code) to silence the shell and plays its own chime through
`infrastructure/sound`.

The chime is not tied to the balloon. `Notify` sounds it first, then decides whether to raise the
balloon at all. The two were one call for a release, with `sound.Play` inside `showBalloon`: the rule
that withholds a balloon over a focused window silenced the chime with it, so a reminder falling due
while the user was looking at the window arrived with no noise. Nothing in the window makes a sound, so
that rule had no audible duplicate to defer to. `balloonSuppressed` is now named for what it governs
and takes the two facts it decides on, while `chime_placement_test.go` scans the source to keep the
call in `Notify`; the Win32 half around them is outside unit testing, so where the call sits is what
can be asserted.

The chimes are synthesised from named constants rather than shipped as assets, so there is no binary in
the repository and nothing to resolve at runtime across the dev, Wails and packaged builds; the
synthesis is a pure function and is unit tested, leaving only the `winmm` `PlaySound` call itself
outside coverage. Playback is asynchronous and reads the buffer after the call returns, which is safe
because each kind's rendering is cached once for the life of the process.

Each of the three things PigeonPost announces has its own voice (`sound.Kind`), passed to `Notify` by
the caller that raised it: new mail is three short wooden notes climbing a triad, a due reminder is two
quick knocks on one bright pitch, a returning snoozed message is a single low note voiced slowly. They
differ by note count and rhythm rather than by pitch alone, because that is what a listener tells apart
across a small speaker and a noisy room; a test asserts the counts differ and that no two render the
same audio. A soft falling pair is deliberately not among them: that shape is what every desktop
assistant and notification tool reaches for; PigeonPost used one for all three alerts, so it could
be told apart neither from the other tools on the machine nor between its own alerts. Off Windows the
sound is left to the desktop's own notification service, which chooses it from the user's theme, so
there is nothing to override.

**Close to tray.** On Windows the `Tray` is a persistent, clickable
notification-area icon: left-clicking it reopens the window; its right-click menu carries About,
Licence and Check for Updates plus Open and Quit. It does not carry the guide, which explains the
window's own furniture and so has nothing to say to somebody whose window is hidden. Where a restorable tray icon exists (only
Windows, gated by `Tray.CanHideToTray`), the window's close button does not quit: `OnBeforeClose` keeps
the window open and emits `app:close-request`; the front end shows its own dark-themed dialog
offering Minimise to tray or Quit. The dialog renders last in App's overlay list on a raised backdrop
(`modal-backdrop top`), so it surfaces above whatever dialog is open when the close button is pressed
rather than painting beneath a later-mounted sibling; the Escape stack still closes one layer at a
time. When another dialog is open as it appears (a message being written, a contact being edited), it
samples that fact once on open, states plainly that unsaved work may be lost on quit and offers Go
back as the focused default so the user can finish or save first; Quit stays one deliberate click
away. Minimise calls `MinimiseToTray` (which hides the window so the
scheduler and mail sync keep running in the background); Quit calls `RequestQuit`; dismissing the dialog
leaves the window open. A native dialog is deliberately avoided so the prompt matches the app theme.
Where no tray icon exists the close button simply quits. The tray menu's Quit sets a flag so it exits
without re-triggering that prompt, since it drives the same close path. To keep the `taskbar` package
free of any UI-framework dependency, the tray's Open and menu items invoke callbacks supplied by the
`App` facade, which reveal the window (`revealWindow`, below), quit or emit `menu:*` Wails events the
front end turns into the same dialogs the in-window Help menu opens.

**Meeting scheduling (iTIP / iMIP).** An event with attendees is a meeting; PigeonPost sends and
receives the RFC 5546 scheduling messages (REQUEST, REPLY, CANCEL) as RFC 6047 iMIP `text/calendar` mail
parts. New pure domain value objects carry the data: `Organizer` (a validated address plus an optional
common name) and `Attendee` (address, common name, a `Role` and a `ParticipationStatus` enum each parsed
leniently and an RSVP flag with a `WithStatus` copy method), with `Event` gaining an organiser and an
attendee list (stored as an `event.organizer` column and a JSON `event.attendees`
column). A `scheduling.go` domain file adds the `Method` enum, the `SchedulingMessage` (a method plus its
events) and the `CalendarPart` (a method plus the encoded bytes) that an outgoing message carries. These
value objects and their parse rules are held to the 100% domain gate.

The codec seam gains a `SchedulingCodec` port (`DecodeScheduling` reads a VCALENDAR's METHOD and events;
`EncodeRequest`, `EncodeReply` and `EncodeCancel` build the payloads), satisfied by the same `ics`
adapter over go-ical. The `SchedulingService` use case (application layer, 100% gated) drives the flows:
`Respond` saves an incoming REQUEST to the calendar with the chosen PARTSTAT and emails a REPLY to the
organiser; `ApplyReply` folds an incoming REPLY into the organiser's stored meeting, recording the
responder's status on every event the reply covers (the named occurrence or the series master plus
every override when it names none) and appending a responder the meeting does not list (a delegate or
a guest answering from a different address) rather than dropping the response; `ApplyCancellation`
removes the meeting a CANCEL withdraws; and `SendRequest` / `SendCancel` email a REQUEST or CANCEL to a
meeting's attendees from the organising account. They refuse with `ErrNotOrganizer` unless the sending
account IS the meeting's organiser (matched by address, ignoring case; a meeting naming no organiser is
refused too), since an attendee sending one would invite every other attendee to someone else's meeting
from the wrong person. The event form holds the same rule on its side: an attendee's copy saves locally,
never emails and offers no resend or cancel. A recurring meeting is matched as its series master
plus any overrides, keyed by UID and RECURRENCE-ID. Every scheduling send (`scheduling_send.go`) leaves
the same record an ordinary composed message does: the shared `saveCopyToSent` helper appends a
best-effort copy to the account's Sent mailbox (skipped for providers that save sent mail server-side),
an unreachable or unavailable server queues the message in the offline outbox for the compose dispatcher to replay
(outbox rows persist the iMIP calendar part so the replayed message keeps its payload); a
successful response marks the invite message answered. `Invitation` resolves an invite for display by
overlaying attendee statuses from the stored calendar copy of the meeting, which is where `Respond`
records the recipient's answer and `ApplyReply` lands everyone else's, so the card shows the current
truth rather than the email's frozen ICS. Where the viewer could not have heard a reply (another
attendee's row in a meeting the viewer does not organise), NEEDS-ACTION reads "Not known" rather than
"No response yet", because that reply went to the organiser alone.

Arriving scheduling mail is folded in automatically by `ApplyIncoming` (`scheduling_apply.go`), fed by
the new-mail notifier for every fresh message. It distinguishes changed (the calendar moved, so the
front end reloads it) from resolved (the message needed nothing from the user, so it is marked read):
a REPLY and a CANCEL are both; an updated REQUEST for a meeting already held locally is changed but
never resolved, because it may carry alterations the user must still look at. The update path folds
only the organiser's attendee-status snapshot into the stored meeting (`applyRequestStatuses`), never
the meeting's content: statuses of attendees other than the recipient, matched by address, with a
NEEDS-ACTION snapshot value never downgrading a recorded response and the recipient's own row left to
their local answer. This is deliberate iTIP shape: an attendee's reply travels only to the organiser,
so the organiser's updated REQUEST is the sole channel through which one attendee learns another's
response. The organiser themselves need not appear in the attendee list; their participation is
implicit in the ORGANIZER property and no attendee row is invented for them.

Mail carries the invites both ways. Incoming: the shared `mailparse` parser diverts a `text/calendar`
part into a `ParsedBody.Invite`; the cached `MessageBody` gains an `invite` column with
`HasInvite` / `Invite`, so a message reading offline still shows its invitation. The `MailSource.FetchBody`
port and both the IMAP and POP3 adapters return the raw calendar bytes alongside the plain and HTML
parts. Outgoing: an `OutgoingMessage` carries an optional `CalendarPart`; the shared `message` MIME
builder writes it as a `text/calendar; method=...; charset=utf-8` part inside the `multipart/mixed` body,
so one sent message is both a readable email and a valid iMIP scheduling message.

The Wails facade (`schedulingapi.go`) exposes the flow through `OrganizerDTO`, `AttendeeDTO` and
`InvitationDTO` and the methods `GetInvitation`, `RespondToInvitation`, `RemoveCancelledMeeting`,
`ApplyMeetingReply`, `SendMeetingRequest` and `SendMeetingCancel`; `EventDTO` and `EventRequest` carry the
organiser and attendees so a meeting round-trips through the calendar editor. As with the rest of the
facade, these binding files are build-verified rather than unit-tested: beyond DTO mapping they only load
the event (`SendMeetingRequest` refusing one with no attendees), mark an answered invite and log each step; the correctness lives in the domain and application layers behind them. In the UI the reader
shows an invite card (Accept, Tentative or Decline a request, remove a cancellation, apply a reply) and
the calendar event editor edits a meeting's attendee list and sends its invitations and cancellations.
Re-saving an existing meeting emails an update only when a field the attendees can see changed: the form
snapshots the attendee-visible slice of the event on open (title, times, zone, location, description,
category, recurrence and the attendee list, the fields the encoded REQUEST carries) and compares it on
save, so a reminder or local calendar tweak saves without emailing an update; the primary button and the
hint text state in advance whether the save will email the attendees. A
join link an invite carries in its location or description (Microsoft Teams, Google Meet, Zoom or Webex,
matched by host) surfaces as a Join button in the event editor; any other link in the description is
clickable; both open in the external browser through the existing `OpenExternal` facade method, so this
adds no new port. The invite card also guards against pointless resends: clicking the answer already on
record shows an inline confirmation naming the recorded response before an identical REPLY is sent
again, while a changed answer sends immediately.

**New-mail notifications and IMAP IDLE.** New mail is surfaced the moment it arrives. A
`runMailNotifier` goroutine in the composition root owns the flow: it primes a baseline first (an existing
inbox is cached, not announced), then feeds two detection paths through one serialised `checkMailWith`, so
a push and the backstop poll can never double-notify. The poll (`checkMail`) runs `SyncInboxes`
(application), which refreshes every account's inbox; an IDLE push (`checkAccountMail`) runs
`SyncAccountInbox` for the pushing account alone, since syncing every account on one account's push would
connect to every server whenever any of them announced mail (`TestSyncAccountInboxSyncsOnlyThatAccount`).
Both return the messages whose id is not already cached, keyed on arrival rather than read state, so a
message another client already marked read still counts while only a filter-rule read-on-arrival is
silenced. A new message raises a desktop notification through the same `taskbar` `Tray` the reminders use,
forced to show even when the window is focused because new mail has no in-window cue.

Instant delivery is an IMAP IDLE watcher. `infrastructure/imap`'s `Watcher` holds a persistent,
authenticated IDLE connection per IMAP account and invokes a callback when the inbox grows and once at the
start of each connection, so mail that arrived while it reconnected is caught. Growth is judged against the
size the server last reported on that connection (set by the SELECT, raised by a larger EXISTS, lowered by
each EXPUNGE), because a server may repeat an unchanged EXISTS on every IDLE; read as new mail, that made a
mail check every few seconds and StartMail blocked the address for it on 2026-10-07
(`TestWatchIgnoresAnUnchangedMailboxSize`, `TestMailboxSizeReadsOnlyGrowthAsArrival`). The watcher
reconnects with capped exponential backoff (five seconds doubling to five minutes) and reissues the IDLE
every 20 minutes, inside the server's timeout window; a server without the IDLE capability stops cleanly
and is left to the poll. The watcher is
injected into the facade behind the `MailWatcher` interface declared in `app.go` (not one of the
application ports), so the application layer keeps no IMAP dependency. A
60-second poll is the backstop for a missed push and for POP3, which has no IDLE.

The watcher set is kept in step with the accounts, so an account added after launch gets instant push
without a restart. Each account's watcher runs under its own cancellable child of the app context, tracked
by id: `AddAccount` starts one, `UpdateAccount` restarts it so changed server settings take effect (and a
switch to POP3 drops the IMAP watcher) and `RemoveAccount` stops it so no stale connection is left.
Shutdown cancels the app context and stops them all. A fired reminder banner is clickable, opening the
calendar on that event through the existing calendar binding.

Only one PigeonPost runs per user, enforced by Wails' `SingleInstanceLock` (a named mutex on Windows).
A second launch does not open a new window: the running instance's `OnSecondInstanceLaunch` reveals its
window through the same `revealWindow` path the tray and the close prompt use, so relaunching an app
hidden in the tray simply brings it back.

`revealWindow` holds one invariant: revealing the window never changes whether it is maximised. The
un-minimise is therefore conditional and the maximised state is read and restored around the calls,
rather than the state being branched on per platform. Wails turns `WindowUnminimise` into a
`WM_SYSCOMMAND` carrying `SC_RESTORE`, which restores a MAXIMISED window to its pre-maximised size just
as readily as it raises a minimised one, so asking for it unconditionally shrank a maximised window
every time the close button was pressed, before the close-choice dialog had even appeared. The tray's
Open item and a second launch reveal through the same function, so all three carried it.

A clicked `mailto:` link or opened `.eml` reaches the app by two platform routes into one shared
mechanism. On Windows the payload arrives as a command-line argument (of the cold launch or the second
instance); on macOS it arrives as an Apple Event through the Wails `Mac.OnUrlOpen` and `Mac.OnFileOpen`
handlers, never as argv. Both routes park a payload that beats the front end in the same mutex-guarded
pending slots that `domReady` flushes, so a cold start opens the compose or viewer exactly once the UI
can receive it. The macOS bundle declares the `mailto` scheme and the `eml` extension through
`wails.json` (`info.protocols`, `info.fileAssociations`), which the `build/darwin/Info.plist` template
renders as `CFBundleURLTypes` and `CFBundleDocumentTypes`, making PigeonPost selectable as the system
default mail reader. On Linux the Flatpak's desktop entry claims `x-scheme-handler/mailto` with a `%u`
field code, so GNOME's Default Apps offers PigeonPost as the email client and a clicked link arrives as
the same argv payload the Windows route uses (or through the single-instance forward when the app is
already running). Claiming `message/rfc822` (.eml) on Linux is deferred: a file-manager launch hands a
`file://` URI the `.eml` opener does not parse.

## Design decisions

The standing choices behind the stack and the product shape, recorded so they are not relitigated.
[DECISIONS-TRADEOFFS.md](DECISIONS-TRADEOFFS.md) states each product decision with what it was chosen
over, what it gains and what it costs. The feature backlog beyond these decisions (parked candidates
and confirmed won't-dos) is triaged in [FEATURES_PLAN.md](FEATURES_PLAN.md).

Go + Wails + React was chosen over Rust + Tauri because the Emersion Go mail suite covers the entire
email, calendar and contacts surface in one coherent family (including CalDAV/CardDAV via go-webdav),
it matches the proven native-Go-on-Wails delivery lineage (locus, focus-reader) and it avoids learning
async Rust under load on a protocol-heavy app. All chosen dependencies are permissive (MIT/BSD) and
GPL-3.0 compatible.

| Concern | Choice | Rationale |
|---|---|---|
| Shell | Wails v2 (WebView2/WebKit hosting React + TS) | Proven delivery lineage; single small binary. |
| Backend | Go | Second first-class language; native cross-platform. The minimum Go release is the `go` directive in `go.mod`. |
| IMAP | emersion/go-imap (v2, IDLE) | Async push, mature. |
| POP3 | small hand-rolled client | POP3 is a small protocol. |
| SMTP send | emersion/go-smtp | Pairs with the suite. |
| MIME parse/build | emersion/go-message | Production-tested in real clients. |
| Emoji data | emojibase-data (Unicode CLDR) | Names, emoticons and shortcodes come from the package rather than a hand-typed list; MIT licensed. |
| SASL | emersion/go-sasl | SASL PLAIN for SMTP AUTH; the XOAUTH2 client is the app's own, since go-sasl ships none. |
| Calendar ICS | emersion/go-ical | RFC 5545 round-trip (Thunderbird and Outlook). |
| Contacts vCard | emersion/go-vcard | vCard 3/4 round-trip. |
| Contacts CSV | stdlib encoding/csv | Outlook bulk contact import/export (Outlook exports CSV, not vCard). |
| CalDAV / CardDAV | emersion/go-webdav | Two-way sync affordable in Go. |
| Storage | modernc.org/sqlite (pure Go, no CGO) + FTS5 | Local-first, single-writer/multi-reader. |
| Credentials | zalando/go-keyring | OS keychain; never in the DB. |
| Front end | React + TypeScript (Vite) | Existing React/TS + Wails lineage. |
| List virtualisation | @tanstack/react-virtual | Draws only the rows on screen; a real 48,700-message Trash that froze when drawn whole no longer does. |
| Drag/drop | native HTML5 drag-and-drop | Message-to-folder, folder reparent and reorder. The pane's edge auto-scroll and the drop confirmation are the app's own; the engine's are unusable or absent. |
| Rich-text compose | TipTap (ProseMirror) | Clean, sanitisable, email-safe HTML. |
| HTML mail render | sandboxed iframe + sanitiser | Untrusted HTML is the top security surface. |

Locked product decisions:

- Licence: GPL-3.0, whole app, with credit to the original author (Oliver Ernster) retained in all
  copies and derivative works (an author-attribution additional term of the kind GPLv3 section 7(b)
  permits). Removing or omitting the attribution is not permitted. The term is stated in the LICENSE
  file's own licensing notice (shown by Help > Licence, which renders that file) and repeated in
  Help > About.
- Auth: password (or app password) over generic IMAP/POP3 is the core path; XOAUTH2 OAuth is
  implemented and Microsoft uses it (authorization-code plus PKCE, loopback redirect, free Entra
  registration). Gmail personal accounts are supported via an app-password preset; one-click Google
  sign-in is declined (annual CASA fee) and Workspace accounts are OAuth-only, so they are not covered
  by the personal preset.
- Calendar/contacts: file ICS/vCard import/export and two-way CalDAV calendar sync are delivered;
  two-way CardDAV contact sync is planned. The delivered CalDAV sync has
  not yet been exercised against a live server, so its per-provider edges (ETag and href formats,
  whether 412 is the conflict status, whether a server accepts a client-chosen object name, CTag
  support) are unproven until a first real account exercises them.
- Compose: light TipTap rich text, with no full HTML-editor parity. There is no plain-text composing
  mode and no toggle for one: every message carries a plain-text part regardless, because the MIME
  builder emits `multipart/alternative` (plain first, HTML second) whenever an HTML body is present.
  A composer holding neither text nor a picture sends no HTML alternative at all.
- Inboxes: each account keeps its own separate inbox in storage; the unified mailbox is a read-side
  merge of the cached inboxes (a synthetic folder in the UI, aggregation in gated application code),
  never a storage-level combination. Move, copy and junk stay per-account actions, so the combined view
  does not offer them.
