# <img width="64" height="64" alt="pigeonpost" src="https://github.com/user-attachments/assets/fcc90cad-786e-4d04-a7a9-6f5d82be309d" /> PigeonPost

A cross-platform desktop email, calendar and address book client. Go core, React front end,
local-first. A calmer, more predictable alternative to Thunderbird.

![Released](https://img.shields.io/badge/status-released-brightgreen)

> **Commercial licences available.** PigeonPost is free and open source under GPL-3.0, with an
> additional term under section 7(b) requiring credit to the original author to be kept. If those
> terms do not suit what you are building, such as a closed-source product, a commercial licence can
> be bought from me separately. It covers my own code; third-party libraries keep their own
> licences. See [commercial licensing](https://ernster.dev/commercial-licensing.html).

## Who it is for

- IMAP/POP3 mailbox users (self-hosted, ISP, Fastmail, corporate) who want a fast, native,
  local-first desktop client.
- Gmail, iCloud, Yahoo, Zoho, Fastmail and StartMail users (the setup wizard fills in the servers);
  most of these need an app password, Zoho only when two-factor sign-in is on.
- Microsoft users (Outlook.com, Hotmail, Live, Microsoft 365) who sign in through Microsoft OAuth in
  the browser; the refresh token is kept in the OS keychain. Microsoft ships a new Outlook.com or
  Hotmail mailbox with IMAP switched off, so turn it on first. See "Turning on IMAP for a Microsoft
  account" below, which is worth reading before you start if the mailbox is new.

## Who it is not for

- Webmail-only users who never want a desktop install.
- Google Workspace (work/school) accounts: OAuth-only, so an app password will not work. Personal
  Gmail works via an app password; only the one-click "Sign in with Google" is declined, because its
  full-mail scope carries a paid annual assessment.

## Turning on IMAP for a Microsoft account

PigeonPost reads Microsoft mail over IMAP. Microsoft switches IMAP off on every new Outlook.com and
Hotmail mailbox, so a sign-in can succeed and the account still refuse to add. Turn it on at
outlook.com: open Settings (the gear, top right), then Mail, then either "Sync email" or "Forwarding
and IMAP" depending on which Outlook you have, then switch on "Let devices and apps use IMAP" and
save.

A new mailbox puts three obstacles in the way of that; none of them announces itself.

**The page may show no switches.** Instead you get an advert for the Outlook mobile app and a Sign in
button. Microsoft documents this for the same panel: "You might be prompted to Sign in on the
Forwarding and IMAP page. If so, you will need to complete authentication before the ... settings
become available." Press Sign in, authenticate, then the switches appear.

**The switch may revert.** On a mailbox only a day or two old it accepts the change, saves it, then
puts itself back to off. This is Microsoft holding IMAP down on new accounts while they build
reputation. Nothing at your end clears it: browser changes, private windows and cache clearing are
all reported not to help. The only reported cure is time, usually 10 to 24 hours from account
creation and occasionally longer. Leave it, switch IMAP on again the next day, confirm it has stayed
on, then add the account.

**A new mailbox may be refused anyway.** With IMAP on and staying on, Microsoft can still accept the
sign-in and then refuse the session, answering "User is authenticated but not connected". This is a
fault at Microsoft's end and there is nothing PigeonPost can do about it: the endpoint, the port and
the scopes are the ones Microsoft documents; mailboxes more than a few days old connect normally
on the same build. The same failure is reported publicly against consumer Outlook.com accounts with an
identical configuration and has been unanswered by Microsoft since December 2024. If you have just
created the mailbox, give it a few days and try again. An established Outlook.com or Hotmail account
is unaffected.

You need only IMAP. Leave "Let devices and apps use POP" off, because PigeonPost never uses POP for a
Microsoft account.

**Sending is held back separately from reading.** A new personal mailbox can read over IMAP perfectly
while Microsoft still refuses to accept mail from an email app, so a send fails on an account that is
otherwise working; the same account can send from Outlook on the web at that moment. PigeonPost says so
rather than showing the server's reply: "Microsoft accepted the sign-in then refused to send." There is
no switch for this on a personal account, so nothing needs turning on and nothing is wrong with the
account as it was added. It is the mailbox's age again, so the answer is the same as above: leave it and
try later.

If an account still will not add, `mail-errors.log` beside the database holds what the mail server
actually said, one failure per line. PigeonPost replaces a server's own words with a message fit to
read; where that message names a setting and the steps it asserts a cause, which can be wrong, so the
log is the copy kept and a wrong reading can be seen for what it is. Some of the messages assert
nothing: a refused sign-in says it was refused and points at the address and password rather than
claiming which of them is at fault. Besides the errors that were replaced it records every sync failure,
every failed background mail check, every sent message whose copy could not be saved to Sent and every
snooze that came due with its message gone. It is
created on the first failure. It holds mail server responses and the address they concern, so read it
before attaching it to anything. `run.log` in the same folder shows when each run started, a line as each
folder listing, folder fetch and flag replay against the server starts and ends and the report of any
crash.

## Capabilities

- **Accounts**: IMAP and POP3 from a two-step wizard (presets for Gmail, iCloud, Yahoo, Zoho, Fastmail
  and StartMail, plus a manual host/port/security path), credentials verified before saving. A preset
  whose provider needs an app password says so plainly (a normal login password will not work); for Gmail,
  iCloud and Yahoo it also links to the page that creates one. Microsoft accounts
  sign in through OAuth in the browser after a details step for the sender name. Each account keeps its own inbox, with an optional unified mailbox (a View tick)
  that merges every inbox into one list, each row dotted with its account's colour; replies from it send
  from the row's own account. Send-as addresses. The accounts section is a dropdown holding the account
  you are in, badged with its unread count; picking an account opens its inbox, including the account you
  are already in; the app reopens on the account you left. Mail arriving on an account other than
  the one you are in lights a second, outlined badge on the closed dropdown. Only mail newer than your last
  visit to an account lights it, so a standing backlog never does; once lit, it shows the unread total of
  the accounts that lit it and its tooltip says how many accounts that is. POP3 downloads into one local mailbox with read
  and star marks kept locally.
- **Mail**: folders and summaries cached to local SQLite and read offline; bodies fetched on open and
  cached. HTML renders faithfully in a sandboxed frame that keeps the sender's own styles while running
  no scripts and making no remote requests; remote images are blocked by default until you load them
  (per message or a "Load images by default" toggle), which also restores the backgrounds a message styles
  with CSS. In the dark theme the reader darkens a message region by region rather than all at once: a block
  its sender already designed dark is left in that design and a light block is darkened, so a message that
  mixes the two (a dark brand panel above a white footer, say) reads correctly throughout, with photos and
  logos keeping their true colour. Text a sender coloured for a background image that has not loaded is
  corrected so it stays readable rather than disappearing into its own background. Bare web addresses in a message are clickable (opening in
  your browser, never inside the app), markdown-style `[label](url)` links show their label and a link
  standing alone on its own line is presented as a button. Hovering a link shows where it really goes in
  the tray at the foot of the window, with its site in bold, so it can be judged before it is clicked;
  the same works over a link in the compose window, a signature or an attached email. A
  link whose visible text names a different site says so in red; a link PigeonPost will not open (a
  `javascript:` link, say) says that instead. A site name written with lookalike letters from another
  alphabet shows in its `xn--` form, so it cannot pass for the real one. Emoticons and shortcodes such as
  `:)` and `:tada:` show as their emoji while the stored message keeps what the sender wrote; hovering an
  emoji names it. Attachments save from the reader one at a time or all at once into a folder you pick (cached for
  offline); an attached email opens in the in-app viewer and any message saves as a standard `.eml` file
  other mail clients open. Sync runs per account with its
  own progress cue.
- **Compose**: TipTap rich text, To/Cc/Bcc, reply, reply-all and forward (Ctrl+R, Ctrl+Shift+R and
  Ctrl+L), file or message attachments
  (25 MB), reusable message templates, per-account signatures and server Drafts. A template carries a
  subject, a body written with the same formatting the compose window offers and the files that go with
  it, all inserted together from the template button on the formatting strip: a template inserted into
  a blank message fills its subject, though one you have already typed is left alone. A template's files
  are stored rather than referenced, so a template still attaches what it promised after the original
  file has moved or gone. A template's files may total no more than a single message may carry, which is
  refused while you are still looking at the editor rather than at every send. A saved draft
  reopens for editing from the Drafts folder (double-click or Enter on it, else Edit draft in the
  reader) with its recipients, subject, body and attached files as they were saved; only Bcc has to be
  typed again, since a saved draft carries no Bcc. Finishing it, by sending or saving again, replaces
  the stored copy rather than leaving a stale one behind. The compose window can be dragged by its title bar
  to uncover the message beneath it; it always opens centred. Typing in To, Cc
  or Bcc suggests matching addresses from your contacts (accept with Enter, Tab or a click); a
  suggestion just inserts text, so you can edit it freely afterwards; accepting with Enter or a
  click adds the separator too, so you can type the next address straight away. Typing a space after
  a complete address does the same, so a list flows without punctuation. Each suggestion shows the
  contact's name beside its address on one line (long values shorten with an ellipsis) and a contact
  whose name is just its own address shows it once. Paste an image
  (a screenshot, a copied picture, an image file) and it embeds in the body at the cursor, keeping
  its original bytes and sent as a proper inline image every mail client renders; paste or drop any
  other kind of file and it attaches. The one rule: images embed, files attach; the 25 MB limit
  counts embedded images too and forwarding a message carries its embedded images along. In-progress writing autosaves locally and is
  offered back after a crash; closing a message you have edited (by any route, including a click
  outside the window) asks before discarding it. Send later schedules a message for a chosen moment (presets or an
  exact date and time); it waits in the Outbox with Cancel send (marked with a paperclip when it
  carries files) and leaves while the app is running or at the next launch after the chosen time. Sends made offline queue in a per-account outbox and deliver on the next
  sync you run (the Sync button or F9), which sends what every account has queued. A send the mail
  server turns away by saying it is temporarily unavailable queues the same way rather than failing.
  URLs you type or paste go out as real links in any recipient's client and long lines are encoded so
  no mail server can fold and corrupt them in transit. Emoticons and shortcodes become emoji as you type
  in a message, a template or a signature: a face such as `:)` converts when the next space or
  punctuation is typed (or Enter), a shortcode such as `:thumbsup:` as its closing colon is typed and
  one left at the very end of a line when you send. Backspace straight after a conversion puts the text
  back. Pasted text does not convert as it lands. Code and the quoted message in a reply stay as
  written; so do faces that begin with a letter or a digit (`XP`, `8)`), which read as ordinary text
  far more often than as faces.
- **Organise**: mark read/star, delete to Trash or purge, junk and not-junk (a wrongly junked message
  moves back to the inbox with the server told the verdict), instant offline full-text search with
  operators (from:, to:, has:attachment, dates and more) and colour tags
  that sync across devices as IMAP keywords. Snooze hides a message until a chosen time then returns it
  untouched, announced in the window as a banner you can click to open it and on the desktop as a
  notification (while the app is running or at the next launch); hidden messages wait in a Snoozed view
  with their due times and an Unsnooze. Move or copy messages by menu; move them by dragging onto a folder:
  drag one message or a whole selection, however you picked it (Ctrl-click for scattered rows, Shift-click
  for a run); dragging any row of that selection takes all of it. A
  dragged message leaves the list the moment you drop it rather than when the server has finished, the
  folder that took it flashes twice so you can see where it went, dragging onto a collapsed folder springs
  it open and holding a drag near the top or bottom of the folder pane scrolls it. Undo and redo (Ctrl+Z; Ctrl+Y or Ctrl+Shift+Z) unwind the mail
  actions: delete, move, junk and its rescue, their bulk forms and the read, star and tag toggles,
  with each menu entry naming what it will unwind. Cut, copy and paste messages file-manager style
  (Ctrl+X/C/V, the Edit menu or a right-click): cut or copy a selection, then paste it into the
  folder being viewed or straight onto a right-clicked folder; cut rows dim until pasted. A pasted cut
  appears at once; a pasted copy appears as the server reports each copy's number. From a server that reports
  none it appears at the next sync. Create, rename and delete folders: the plus beside the Folders heading makes
  one at the top level and New subfolder on a folder's right-click menu makes one inside it. Reorganise the
  tree by dragging a folder to nest it, move it out or reorder its siblings; the order you choose and
  the folders you keep collapsed are remembered per account and survive an update; a reinstall keeps them too unless you told the
  uninstaller to remove your data.
  One folder each holds Inbox, Sent, Drafts, Trash, Junk and Archive, leading a collapsible tree with
  unread badges per folder, account and total. A folder's name is bold while it or any folder inside it
  holds unread mail. The archive is the one folder that never badges: archiving
  puts a message out of the way, so it stops asking for attention. On Gmail the archive is All Mail, which
  holds a copy of every message you have, so a count there would be the whole mailbox rather than anything
  about archived mail. Reading a message marks it read everywhere it appears, which on Gmail is every
  label it carries. Filter rules combine several conditions (all fields at
  once; or From, To, Cc, any recipient, Subject, sender domain) with all-or-any matching and a
  per-condition match-case switch, then mark read, flag, move to a folder of your choice or delete
  permanently. Beneath its conditions a rule keeps a second list, its exceptions: a message matching any
  one of them is left alone whatever else it matches, whichever match mode the rule is on. So one rule
  can say any of these, never those: a rule filing two music shops keeps filing both while excluding a
  sender you never want filed. An exception takes any comparison, which gives every comparison its
  opposite: is not, does not start with, does not end with, does not contain. Each row carries a button
  that moves it across to the other list. The editor prints the joining word between the rows, so a
  rule reads as what it does. A new rule starts on all-of-these, where a second condition narrows it. A
  rule
  runs on every account unless you limit it to the ones you pick. Delete permanently means exactly that: removed on the server,
  never cached and not recoverable. On most providers the message is expunged where it stands and never
  touches Trash. Gmail is the exception: it treats its folders as labels and answers an expunge by
  archiving rather than deleting, so there PigeonPost moves the message to the Bin and empties it from
  the Bin, which is the only route Gmail honours as a deletion. A server offering neither MOVE nor UIDPLUS
  cannot remove only the chosen messages, so there PigeonPost refuses to move or delete rather than risk
  mail another client marked deleted. Unattended, rules run on the Inbox and only on mail arriving
  after the rule exists, so adding one never reaches back over the mail you have; a mailbox the server
  renumbers is taken as it stands rather than as new mail. One gap remains: mail another program moves
  into the Inbox arrives there under a new number, so a rule treats it as new. Adding an account is
  the one exception: its first sync applies your rules' mark-read and flag actions to what its Inbox
  already holds, while their moves and deletions never touch that backlog. A Now button on each rule
  is how you ask it to: it applies that one rule to the mail you already have, across every folder of every
  account the rule covers. It first shows what the rule found (how many stored messages it was checked
  against and how many it would mark, flag, move or delete) and acts only once you agree; a rule that would
  change nothing says so instead. A progress bar counts folders while it checks and messages while it
  applies, each knowing its total before it starts; Cancel stops it. Stopping is not an undo: the
  report then tells you what had already been done, because that part really did happen. A run the
  server partly refuses reports the same way: what was done, then what the server refused. A run that
  changed nothing at all shows the server's error instead.
  A rule set moves between installations through a file: Export writes every rule as readable JSON and
  Import reads one back. The file carries nothing local to the machine that wrote it, so a rule keeps no
  id and no position while a move names its destination as the account plus the mailbox path rather than
  as the folder id those two are joined into. An import is described before it is applied, since rules act
  unattended: what the file holds, what it replaces, what arrives switched off and what moves or deletes
  mail. A rule matching a stored one by name replaces it in place rather than duplicating it; anything
  else is appended in file order. A rule this installation cannot run, because it names a destination
  folder or accounts held nowhere here, arrives switched off and is named in the report; switch it on by
  hand once that folder syncs or that account is added.
- **Read**: an optional reading pane (mark-on-view, F8 toggle) where only the message body scrolls: the
  tabs, the toolbar, the sender and the subject stay pinned above it, while its attachments stay pinned at
  the foot, so Open and Save are one click away however long the thread is rather than below every quoted
  round. The dialogs work the same way, a dialog's title and leading fields (the compose addresses, an
  event's title, a rule's name) held on screen while the rest scrolls. The pane has draggable dividers
  (widths remembered, double-click to reset), a right-click context menu, in-app
  reader tabs, a double-click (or Enter) that pops the message out into its own dialog, mouse and
  keyboard multi-select with bulk actions (Ctrl+A takes the whole folder, including rows not yet scrolled
  into view; a bulk mark-read updates every unread badge at once), plus full keyboard control
  through an explicit focus ring, with typing to jump to an entry in a dialog's dropdowns;
  after ten seconds without input the app settles back on the active account's Inbox: the Inbox becomes
  the selected folder with keyboard focus on its row (never while a dialog is open, while you are
  mid-entry in a text field or while a message is open in the reader), so the window always resumes
  from a known place. The list loads a page at a time, so a folder of tens of thousands of messages is
  never read into it whole. A Date sort and
  an optional threaded conversation view. In that view the header above a grouped conversation opens it
  whole: every message of the exchange gathered across the account's folders rather than the open one, so
  the reply you sent sits with the message it answers instead of staying out of sight in Sent. Each
  message names the folder it lives in, opens in place for reading and can be lifted into its own reader
  tab. Mail > Open conversation (Ctrl+Shift+T) does the same for the message you are on, so a thread is
  reachable without a mouse. An open message also lists its conversation under the header as a way
  through it. The setting
  governs the whole feature: switch it off and the list goes flat, the strip goes and any open thread
  closes.
  A `.eml` file opens in an in-app viewer; on Windows and macOS
  PigeonPost can be set as the default `.eml` handler. PigeonPost registers as a system mail handler on
  Windows, macOS and Linux, so it can be chosen as the default email client (Windows Default apps, the
  macOS default email reader, GNOME Default Apps) and a clicked mailto: link anywhere opens a pre-filled
  compose window. Print a message through the system print dialog; remote images appear in the printout
  only while they are showing for that message in the reader.
- **Notifications**: new mail raises a native desktop notification and updates a Windows taskbar badge.
  Each IMAP account is watched by a persistent IDLE connection with a 60-second poll backstop (and for
  POP3). A push from the server checks that account alone and only an inbox that has grown counts as new
  mail. Mail already in an inbox when the app starts is not announced; nor is mail already in the inbox
  of an account added while the app runs, which only announces mail arriving after its first check. On Windows PigeonPost sounds its own chimes rather than the
  shell's default; each of the three things it announces has its own: new mail, a calendar reminder
  and a snoozed message coming back. They differ in how many notes sound and in their rhythm, so they
  are told apart by ear from each other and from every other app's notification; elsewhere the sound is
  the one your desktop theme chooses.
- **Calendar**: month, week and day views (a multi-day event is drawn as one bar across its days), recurring events with per-event time zones (every so many days, weeks, months or years, such as every two weeks; a monthly or yearly one lands on a date or on a weekday such as the third Tuesday), nine
  emoji-labelled event categories, on-screen reminders at a lead you choose (from the moment the event
  starts out to a week before) and ICS import/export (RFC 5545). Every date field in the app (event times, repeat-until, a contact's
  birthday, send later, snooze) opens a themed calendar picker, with direct typing still first-class. Meeting
  invites over iTIP/iMIP (accept, tentative, decline, cancel and reply) with clickable join links (Teams, Meet, Zoom,
  Webex). Answering an invitation leaves a proper trail: the reply is saved to Sent, the invitation
  message gains the replied arrow and the invite card shows everyone's current response, updated as
  replies arrive on meetings you organise and as the organiser's updated invitations arrive on
  meetings you attend (queued through the outbox if you answer while offline). On a meeting you
  attend, another attendee's reply goes to the organiser alone, so until the organiser sends an
  update it reads "Not known" rather than "No response yet". Clicking the
  answer you already gave warns before resending it. Only the organiser's account emails a meeting's
  attendees: a meeting you were invited to saves to your calendar without emailing anyone and offers
  no resend or cancel. A mailed cancellation changes your calendar only when it comes from the meeting's
  organiser; a reply changes it only when it comes from the attendee it answers for. Anything else stays unread
  for you to act on, as does an invitation older than the copy you hold. Re-saving a meeting you organise emails the
  attendees an update only when something they can
  see changed; a reminder or calendar tweak saves locally without emailing anyone and the save button
  says which it will be. Early two-way CalDAV sync: a calendar-server account (app password) syncs events both ways,
  server-wins on conflict with the losing local edit kept as a copy.
- **Contacts**: an address book with postal addresses and birthdays, plus vCard (.vcf) import/export
  (Thunderbird and Outlook cards, including Outlook's older vCard 2.1; detail the address book has no
  field for, such as nicknames, web links and categories, is kept and written back on export; every part
  of a name and of an address is kept, from a middle name and a prefix to a PO box; photos are not kept;
  a card with no name is skipped and counted) and CSV import/export in the column
  layout Outlook's bulk export uses. People you email are added to the
  address book automatically (a minimal contact per new recipient, ready to flesh out or delete),
  with a toggle on the Contacts page to turn the collection off. CSV import reads both exporters'
  column conventions (including UK and US wording for regions and postcodes) and the encodings they
  actually write, so accented names survive. Importing the same export twice updates the contacts it
  matches instead of duplicating them; a match is merged so an import never overwrites what you
  have already recorded.
- **Guide**: Help > Guide names every picture the window draws (each menu and control on the top bar,
  every folder mark and the donate button) beside what it does, then states the rules the windows cannot
  state for themselves: what is held on your machine, what a permanent delete means, when a rule acts and
  what a snooze or a scheduled send needs from the app.
- **Trust**: a dark theme with a light toggle, passwords held in the OS keychain (never the database)
  and external links opened in your browser. The app checks GitHub's releases shortly after launch and
  once a day while running; only a formally published release can prompt and the request carries
  no identifier, account detail or mail content. A newer release offers the download for your platform, with Skip
  This Version remembered and Later; Help > Check for Updates runs the same check on demand and also
  reports up to date or unreachable. An action that fails (a move the server refused, say) is
  reported in a banner under the toolbar with its own dismiss control, so a stale error never lingers.
  A mail server's own words are not what you read there: a server that turns down a sign-in says so and
  points at the address and password, naming an app password where the server itself asked for one;
  a server that says it is temporarily unavailable is reported as a problem at the mail provider rather
  than with your password; a reply the app cannot read says that rather than showing you the protocol. What the server actually
  said is kept in `mail-errors.log` for a bug report. On Windows, closing the window while something is still
  open (a half-written message, say) surfaces the keep-in-tray-or-quit choice on top at once and warns that
  unsaved work may be lost, with Go back as the default so nothing is lost silently.

Planned: calendar reminders the operating system delivers while PigeonPost is closed (today a reminder
fires only while the app is running; one missed while it was closed fires at the next launch if its
event is still to come), two-way CardDAV contact sync. The
candidates parked beyond these are triaged with their rationale in
[FEATURES_PLAN.md](FEATURES_PLAN.md).

## Stack

| Concern | Choice |
|---|---|
| Shell | Wails v2 (Go + system WebView) |
| Backend | Go |
| Front end | React + TypeScript (Vite) |
| Mail | emersion go-imap / go-smtp / go-message |
| Storage | modernc.org/sqlite (pure Go) + FTS5 |
| Credentials | OS keychain (zalando/go-keyring) |
| Delivery | Windows installer (a Wails app, same theme), macOS DMG (Apple Silicon), Linux Flatpak |

## Documentation

- [DEVELOPMENT.md](DEVELOPMENT.md): prerequisites, running, building and packaging.
- [ARCHITECTURE.md](ARCHITECTURE.md): the clean-architecture invariants and how they are enforced.
- [TESTING.md](TESTING.md): the test strategy, the coverage gate and how to run everything.
- [TECH_DEBT.md](TECH_DEBT.md): the standing technical-debt reference.
- [DECISIONS-TRADEOFFS.md](DECISIONS-TRADEOFFS.md): the decisions PigeonPost rests on, with what each
  one gains and what it costs.
- [FEATURES_PLAN.md](FEATURES_PLAN.md): the triaged feature backlog (parked candidates and confirmed
  won't-dos, each with its rationale).

## Install and run

Download the setup program (Windows), the DMG (macOS, Apple Silicon) or the Flatpak bundle (Linux) from
the [latest release](https://github.com/oernster/pigeonpost/releases/latest). To run from source with
hot reload (prerequisites in [DEVELOPMENT.md](DEVELOPMENT.md)):

```powershell
git clone https://github.com/oernster/pigeonpost
cd pigeonpost
wails dev
```

## Test

```powershell
./test.ps1                    # formatting, vet, the Go suite and the 100% gate on domain and application
cd frontend; npx vitest run   # the front-end suite
```

## Build

```powershell
./build.ps1                   # the app exe and the installer (Windows)
```

```bash
bash builddmg.sh              # the signed, notarized DMG (macOS, Apple Silicon)
bash build_flatpak.sh         # build and install the Flatpak (Linux)
```

## Supporting the project

PigeonPost is free and stays free. There is no paid tier, no licence key and nothing held back behind a
donation. Donations support maintenance and continued development.

A tray at the foot of the window carries a donate button at its left; the rest of the tray shows where
a hovered link goes. The button opens a PayPal payment page in your browser; the app itself sends
nothing and asks for nothing.

<a href="https://www.paypal.com/ncp/payment/Q2U2RRG5WV7YJ"><img src="docs/donate.png" alt="Donate to PigeonPost" width="120"></a>

## Licence

GPL-3.0. See [LICENSE](LICENSE); the full text is also in the app under Help > Licence.

Credit to the original author (Oliver Ernster) must be retained in all copies and derivative works,
under all circumstances. Removing or omitting this attribution is not permitted. The requirement is
stated in the LICENSE file's own licensing notice as a GPLv3 section 7(b) additional term and repeated
in Help > About.

A commercial licence for my own code is also available, separately from the open-source licence: see
[commercial licensing](https://ernster.dev/commercial-licensing.html).
