# PigeonPost Development Guide

How to set up, run, test, build and package PigeonPost from source.

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Go | the `go` directive in `go.mod` | Its `toolchain` line names the first release carrying the standard-library security fixes the code needs; an older Go downloads it on first build (Go's default `GOTOOLCHAIN=auto`). |
| Node.js | the floor jsdom's `engines` field declares | jsdom is the front-end test runner's DOM, so its floor is the project's. Ships with npm. |
| Wails CLI | the Wails module version in `go.mod` | `go install github.com/wailsapp/wails/v2/cmd/wails@<that version>`. Needed only for `wails dev` and `wails doctor`; `build.ps1`, `builddmg.sh` and `build_flatpak.sh` run the pinned version themselves through `go run`. |
| WebView2 runtime | current | Pre-installed on Windows 11. Wails uses the system WebView. |
| PowerShell | 7+ | For `build.ps1` and `test.ps1` on Windows. |

Platform build dependencies (C toolchains, Xcode tools on macOS, gcc/WebKit on Linux) are described by
`wails doctor`. Run it once after installing the CLI:

```powershell
wails doctor
```

Note: the Go backend's own code needs no CGO (pure-Go SQLite via modernc.org/sqlite), so on Windows
the app builds without a C compiler. On macOS and Linux Wails binds to the system WebView through CGO,
which is why those builds need the C toolchain `wails doctor` describes.

## Running from source

```powershell
git clone https://github.com/oernster/pigeonpost
cd pigeonpost
wails dev
```

`wails dev` installs the front-end dependencies, builds the React app, generates the JavaScript
bindings from the Go facade and launches the app with hot reload.

The app stores its data in a per-user directory:

- Windows: `%APPDATA%\PigeonPost\pigeonpost.db`
- macOS: `~/Library/Application Support/PigeonPost/pigeonpost.db`
- Linux, running from source on the host: `~/.config/PigeonPost/pigeonpost.db` (the directory follows
  `XDG_CONFIG_HOME`, which the Flatpak sets to its own sandbox location)

Passwords are never stored there; they live in the OS keychain.

### Where the logs live

Two logs sit beside the database, in the same folder (`%APPDATA%\PigeonPost\` on Windows).

- `run.log` is written by every run. It opens with a line naming when the run started, then holds every
  line the Go core writes through its standard logger, a start and an end line for each folder listing, folder fetch and replayed
  flag push against an IMAP server, plus the Go runtime's report of any crash. A windowed Windows program
  has no error output of its own, so without this file those lines went nowhere. Once it is over 1 MiB it
  is started afresh at the next launch.
- `mail-errors.log` holds the raw text of mail failures, one per line: every error the interface
  replaced with a message of its own, every sync failure (translated or not), every failed background
  mail check, every sent message whose copy could not be saved to Sent and every snooze that came due with
  no message left to return. It is created on the first such failure, so an installation that never has one
  never grows it. It rolls over at a quarter of a megabyte keeping one previous generation.

## Project layout

```text
main.go + app.go + one binding file per feature surface (accounts, mail, folders, send, draft recovery, outbox, snooze, tags, rules, rules files, templates, calendar, CalDAV, contacts, scheduling, export, .eml files, updates, About) + the background goroutines (mailnotifier.go, alarmscheduler.go, outboxdispatcher.go, the snooze scheduler) + mailerrors.go (turns a mail server's own words into a message fit to read, recording the original through errlog) + dto.go + clock.go + app_actions.go (mail actions) + mailto*.go and openurl_*.go (the per-OS mailto and browser hand-offs) + lifecycle.go   composition root + Wails facade (package main)
internal/domain/            pure value objects, no IO (100% test gate)
internal/application/        use cases + port interfaces (100% test gate)
internal/infrastructure/
    storage/                SQLite store (migrations, outbox with send-later holds, snooze state, rules, contacts, calendar, reminders, meeting scheduling, draft recovery, cached message attachments, CalDAV accounts, two-way calendar sync, folder display state, full-text search index)
    imap/                   emersion go-imap source adapter (sync from a UID and flags listing, bodies, draft append, batched flag and tag replay, IDLE watcher, one parked connection per account)
    pop3/                   hand-rolled POP3 client (download-to-inbox, local flags)
    smtp/                   emersion go-smtp transport
    mailrouter/             dispatches reads, verification and actions by account protocol
    mailparse/              shared message-body parsing (MIME to plain-text and HTML, invite extraction, outgoing embedded-image extraction)
    message/                shared RFC 5322 MIME builder (used by smtp and imap)
    ics/                    emersion go-ical calendar codec (RFC 5545 round-trip, recurrence, iTIP scheduling)
    recurrence/             RRULE expansion over teambition/rrule-go
    vcard/                  emersion go-vcard contacts codec (plus the passthrough that keeps card properties the model does not hold)
    csv/                    Outlook CSV contacts codec
    rulefile/               filter-rule set file codec (the readable JSON behind rule export and import)
    caldav/                 two-way CalDAV calendar sync client
    oauth/                  Microsoft OAuth token flow (authorization code + PKCE, loopback redirect)
    remoteimage/            SSRF-guarded fetcher that inlines blocked remote images and CSS backgrounds on request
    update/                 GitHub latest-release source for the update check
    errlog/                 mail-errors.log: raw text of mail failures, including those the facade replaces with a message fit to read
    runlog/                 run.log: each run's start line, log lines and crash reports
    keychain/               OS keychain vault
    taskbar/                Windows taskbar unread badge, tray icon and desktop notifications (no-op stub elsewhere)
    sound/                  synthesised notification chimes, one per announcement kind, played through winmm on Windows (no-op stub elsewhere)
internal/installer/         install logic used by the setup program
installer/                  bespoke per-user setup program (Wails app: install/repair/upgrade/uninstall)
assets/                     masters for the title-bar and folder-list glyphs, one PNG per glyph
tools/genicons/             image generator (the masters -> ico + png set, the donate artwork and the glyphs)
tools/stampassets/          versions the site's stylesheet and script links by content hash (run by build.ps1)
tests/structural/           architecture-enforcement tests
frontend/                   React + TypeScript (Vite)
docs/                       GitHub Pages landing site
```

## Common tasks

Run the app in development:

```powershell
wails dev
```

Regenerate the front-end bindings after changing an `App` method:

```powershell
wails generate module
```

Run the tests (see [TESTING.md](TESTING.md) for detail):

```powershell
go test ./...                    # Go suite
./test.ps1                       # formatting, vet, Go suite and the coverage gate
cd frontend; npx vitest run      # front-end suite (Vitest + jsdom)
```

## Generated assets

Regenerate the derived image assets after changing any master: `pigeonpost.png` (the app icon) or
`donate.png` (the donate button's artwork) at the repo root; or any PNG in `assets/` (the title-bar and
folder-list glyphs):

```powershell
go run ./tools/genicons
```

It is idempotent: run on an unchanged master it rewrites the same bytes. `build.ps1` and `builddmg.sh` run
it before they build anything; `build_flatpak.sh` runs it inside the sandbox before the Go binary is
built (after the front end, which therefore bundles the committed artwork). A release never ships stale
artwork as long as a regenerated asset is committed with its master.

Its output is committed, which is deliberate. Those three scripts are the only things that run it:
`wails.json` carries no hook, so `wails dev` and a bare `wails build` never generate anything. An asset
the front end imports therefore has to be in a fresh clone already; otherwise the build cannot resolve
it. A regeneration that changes an asset shows up as an ordinary modification and is committed with the
master that caused it. The one output not committed is the flatpak hicolor set under `build/linux/`,
which nothing but `build_flatpak.sh` reads and which that script generates itself.

The front end imports the glyphs through `frontend/src/icons.ts`, which is the one home for the mapping
from a name to a picture.

A glyph master is cropped to its visible pixels and scaled to one common ink height, its width following
the artwork, so the file carries ink and no padding. That is deliberate: it leaves each surface free to
size the glyph as it needs, the folder list by height and the title bar inside a square box (see
ARCHITECTURE.md). Dropping a new PNG into `assets/` is enough to generate it; naming it in `icons.ts` is
what puts it on screen.

The masters differ in size and need not match: most carry 1254px on their longest side (`junk` and `sent-messages` a little more), while
`File` and `mail` are still the original 512px drawings. What actually bounds the generated
height is the shortest ink height among them, since artwork is only ever reduced and never enlarged. That
is `File` at 360px of ink. Raising `--titlebar-glyph-size` means raising `glyphHeight` with it; 360px is
the number it must stay under.

## Building

Each platform has one entry-point script at the repo root; each produces that platform's
distributable.

### Windows

Build just the application executable:

```powershell
wails build
```

Output: `build/bin/PigeonPost.exe`. `./build.ps1 -SkipInstaller` produces the same file after first
regenerating the icons and the site's asset links, so it can modify tracked files where a bare
`wails build` touches none.

Build the application and the bespoke installer:

```powershell
./build.ps1
```

`build.ps1` runs in order:

1. read the Wails module version from `go.mod`; every Wails step below runs that exact CLI through
   `go run` rather than an installed one. A Wails step that fails stops the build;
2. generate icons (`tools/genicons`);
3. version the site's stylesheet and script links by content (`tools/stampassets`, which stops the
   build if a page links a file that is missing);
4. `wails build` the app;
5. zip `build/bin` as `installer/payload.zip`;
6. `wails build` the installer under `installer/`, which embeds that payload and is stamped with the
   version read from `VERSION`;
7. copy the setup program to `dist-installer/`;
8. put the tiny empty-zip placeholder back in `installer/payload.zip`, so `go build ./...` keeps working
   without a full build.

The installer is a Wails app so it shares the application's WebView and dark theme; it supports
install, repair, upgrade and uninstall, plus a launch-on-boot option.

Outputs:

- `build/bin/PigeonPost.exe`: the application.
- `dist-installer/PigeonPostSetup.exe`: the per-user setup program that embeds the app, installs to
  `%LOCALAPPDATA%\Programs\PigeonPost`, writes the uninstall registry entry and creates shortcuts.

### macOS (Apple Silicon)

Prerequisites: an arm64 Mac with the Xcode command line tools, Go and Homebrew; the script
installs Node and `create-dmg` itself when they are missing. It needs no Wails CLI installed: it
reads the Wails module version from `go.mod` and runs that exact CLI through `go run`, so the
build cannot pick up a CLI from another release.

```bash
bash builddmg.sh
```

The script generates icons, builds the app with `wails build -platform darwin/arm64`, stamps the
bundle version from `VERSION`, codesigns the `.app` with the hardened runtime, notarizes and
staples the `.app`, wraps it in a drag-to-Applications DMG, stamps the DMG's own Finder icon, signs
the DMG, then notarizes and staples that too, verifying the result with `stapler` and `spctl`. The
signing identity comes from `DEVELOPER_ID_APPLICATION` (a default is built in).

Notarization is mandatory: since macOS 10.15 Gatekeeper rejects a signed-but-unnotarized app on
every machine except the one that signed it, so every build notarizes unless told otherwise. The
credential comes from one of two places. With `APPLE_ID` and `APPLE_APP_PASSWORD` both set, the
script notarizes as that Apple ID (`APPLE_TEAM_ID` overridable); the password must be an
app-specific one and is checked for shape before anything is built, so a wrong one stops the build
in a second rather than after a full `wails build`. With either unset, it notarizes through the
keychain profile, created once with `xcrun notarytool store-credentials`
(`APPLE_KEYCHAIN_PROFILE` overrides the name). Either way the password never reaches the logs.
`ALLOW_UNNOTARIZED=1` builds without notarizing for local testing only; a DMG built that way must
never be released.

Output: `PigeonPost.dmg` in the repo root.

### Linux (Flatpak; verified target Ubuntu)

Prerequisites: `flatpak` and `flatpak-builder` (the script installs them through apt, dnf, pacman or
zypper if missing), plus Go on the host. The front-end bindings are generated on the host with
`wails generate module` before the tree is copied into the sandbox, since the sandbox has no Wails
CLI; the script runs the CLI at the Wails module version `go.mod` pins through `go run`, so none needs
installing. Node and WebKit come from the
flatpak SDKs, as do the Go toolchain and Node used for the build itself.

```bash
bash build_flatpak.sh
```

The script adds flathub, installs the GNOME runtime (which carries the webkit2gtk-4.1 that Wails
renders through) plus the golang and node SDK extensions, generates the front-end bindings on the host,
generates the desktop file (which claims the
mailto scheme, so GNOME's Default Apps can select PigeonPost as the email client), metainfo and
manifest, then builds the front end and the Go binary inside the sandbox with
`-tags desktop,production,webkit2_41`. It installs the app for the current user and exports a
distributable bundle.

Outputs: a user install (`flatpak run uk.codecrafter.PigeonPost`) and `pigeonpost.flatpak`.

```bash
bash cleanup_flatpak.sh
```

removes the user install and the flatpak build outputs (the bundle, the build, repo and builder
directories, the generated manifest and `packaging/`), touching nothing the Windows or macOS builds
produced. The generated front-end bindings and the hicolor icons under `build/linux/` are left in
place.

For a plain `wails dev` or `wails build` on a Linux host instead of the flatpak, install the
platform packages `wails doctor` lists (gcc, gtk3 and webkit2gtk development headers); on a distro
that ships only webkit2gtk-4.1 (Ubuntu 24.04 and later), add `-tags webkit2_41`.

## Line endings

`.gitattributes` declares `* text=auto eol=lf`, so a checkout is LF on every platform regardless of the
machine's `core.autocrlf`. Nothing needs configuring per machine. Leaving it to `core.autocrlf` on a
Windows checkout had git reporting over a hundred Go files as modified with no content behind any of
them, which buries a real change among the noise; `git diff` was empty while `git status` was not.

One consequence on a checkout that predates the attribute: git does not rewrite files already on
disk, so some working copies still hold CRLF even though every blob and every fresh checkout is LF.
Git reports nothing modified (it normalises on the way in, which is the point) but `gofmt -l` lists
each such file, purely for its line endings and with no formatting difference behind it. Run
`git ls-files --eol` to see which files those are; re-checking them out is what converts them.

This is no longer merely untidy. `./test.ps1` checks formatting over the whole tree, so a working copy
still holding CRLF fails the gate on every one of those files before a single test runs. Converting
them costs nothing: the blobs are already LF, so rewriting the working copy to match leaves `git diff`
empty and only marks the index stat-dirty until git next refreshes it. A fresh clone is unaffected,
because the attribute forces LF on checkout whatever the machine's `core.autocrlf` says.

## Versioning

The single source of truth for the version is the `VERSION` file at the repo root. The runtime reads
it (embedded via `go:embed`); the Windows build stamps it into the installer, the macOS build stamps
it into the app bundle's Info.plist and the flatpak build stamps it into the metainfo release entry.
Do not hardcode a version anywhere else.

## Cutting a release

1. Set the new version in `VERSION` and commit it.
2. Build each platform's distributable from that commit: `./build.ps1` on Windows, `bash builddmg.sh` on
   an Apple Silicon Mac (notarized; never `ALLOW_UNNOTARIZED=1`) and `bash build_flatpak.sh` on Linux.
3. Tag the commit `v` plus the contents of `VERSION`, matching the existing tags.
4. Publish a GitHub release on that tag carrying the three files under exactly these names:
   `PigeonPostSetup.exe`, `PigeonPost.dmg` and `pigeonpost.flatpak`. The site's download buttons link
   `releases/latest/download/<name>`, so a renamed file breaks them.

```powershell
$version = (Get-Content VERSION).Trim()
gh release create "v$version" dist-installer/PigeonPostSetup.exe PigeonPost.dmg pigeonpost.flatpak
```

Publish it as a full release. The in-app update check reads GitHub's latest-release endpoint, which never
reports a draft or a prerelease, so neither of those prompts anyone to update.

## Licence

GPL-3.0 (see [LICENSE](LICENSE)), with credit to the original author (Oliver Ernster) retained in
all copies and derivative works, under all circumstances. Removing or omitting this attribution is
not permitted. The requirement is stated in the LICENSE file's own licensing notice as a GPLv3
section 7(b) additional term and repeated in Help > About.
