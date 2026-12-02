<p align="center">
  <img src="public/images/scout.svg" width="88" height="88" alt="Scout logo">
</p>

<h1 align="center">Scout</h1>

<p align="center">
  Your apps, links and tools. One keyboard shortcut.<br>
  A free, native macOS launcher built with Stacks, stx and Craft.
</p>

<p align="center">
  <a href="https://scout.stacksjs.com">Website</a> ·
  <a href="https://github.com/stacksjs/launchpad/releases/latest">Download for Mac</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="#development">Development</a> ·
  <a href="https://github.com/stacksjs/launchpad/issues">Issues</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/applications.jpg">
  <source media="(prefers-color-scheme: light)" srcset="assets/screenshots/applications-light.jpg">
  <img src="assets/screenshots/applications-light.jpg" width="1440" height="900" alt="Scout application search with real Mac icons">
</picture>

<p align="center"><sub>Real app icons, light and dark appearance, and a palette that stays out of your way.</sub></p>

## Get started

**Requires macOS 15 or later on an Apple Silicon Mac.** Bun is needed for development, not for running the installed app.

With [Pantry](https://pantry.dev) 0.11.142 or later:

```sh
pantry install launchpad
```

Or [download the latest release](https://github.com/stacksjs/launchpad/releases/latest), unzip the download, open the disk image, and drag Scout into Applications. Public direct-download builds are signed and notarized.

Open Scout once, then press **Command + Space** from another app to start typing. Use the arrow keys to select a result and Return to open or copy it. Escape or clicking outside dismisses the palette.

Scout lives in the menu bar with no Dock or app-switcher icon. First launch opens General settings, where you can opt into **Launch at login**. Later starts stay hidden until you open the palette. Click the Scout icon in the menu bar to open it, or right-click for support, updates, community links, settings and diagnostics.

Software Update in Settings checks for and downloads verified updates automatically. You choose when to install and restart. Automatic Updates can be turned off on this Mac.

If another launcher owns Command + Space, quit it or reassign its shortcut before opening Scout.

## What you can do

| Tool | What it does |
| --- | --- |
| **Applications** | Find and open installed apps with localized macOS names and real icons. New installations are discovered when the palette opens and while it stays visible. |
| **Search** | Prioritize names and genuine aliases. Favorites and recent use refine relevant results; compact abbreviations such as `vsc` and `sst` still work. |
| **Quicklinks** | Save websites or search templates such as `https://example.com/?q={query}`, then use a named alias with your search argument. |
| **Snippets** | Keep reusable text close and copy it with Return. Fill in `{date}`, `{time}`, `{datetime}`, `{weekday}`, `{year}`, `{uuid}` or `{clipboard}` as you use one, and optionally paste it straight into the app you were in. |
| **Files** | Find files and folders by name through Spotlight's index, in your home folder. Return opens, Command Return reveals in Finder, Shift Command C copies the path. The Files tab also opens on your home folder, so you can step into a folder with Return and back out with Command Up. |
| **System commands** | Sleep, Lock Screen, Restart, Shut Down, Log Out, Empty Trash, Eject, dark mode, mute and every System Settings pane, found by familiar names such as `wifi` or `reboot`. Anything that ends work or deletes data asks first. |
| **Conversions** | `5 km in miles`, `72 f to c`, `1.5 gb in mb`, `2 hours in minutes`, and currencies such as `100 usd to eur` once you opt in to exchange rates. |
| **Web search** | Every search ends with a row that searches the web with DuckDuckGo, Google, Bing, Brave Search or Kagi. Choose or turn it off in Settings. |
| **Emoji** | Type `:rocket` or open the Emoji tab, then press Return to copy. |
| **Large type** | Press Command L to fill the window with the selected result, scaled to fit. Useful for reading a code aloud or holding a number up to someone. Escape closes it; the text stays selectable. |
| **Bookmarks** | Search the bookmarks already saved in Chrome, Brave, Edge, Vivaldi, Chromium or Arc, across every profile. Choose which browsers in Settings. Read only. |
| **Windows** | List and switch between open windows. Needs the Accessibility permission. |
| **People and Calendar** | Look up contacts and see the next two weeks of events from the Contacts and Calendar apps. They ask for Automation permission, and nothing they find is saved. |
| **Music** | See what is playing, toggle playback, and search your Apple Music library by track, artist or album. |
| **1Password** | Optionally list saved login titles and URLs via the 1Password CLI (`op`) without ever reading secrets; choosing one opens it in 1Password. |
| **Extensions** | Install packs of quicklinks and snippets from a JSON file in Settings. Extensions are data only: they cannot run code, use the network or read files. |
| **Calculator** | Calculate locally with parentheses, powers, percentages, `×`, `÷`, `−` and thousands separators such as `1,250`, then copy the answer. |
| **Clipboard History** | Search and preview saved text, with opt-in recording, retention controls and individual deletion. |
| **GitHub** | Search repositories, issues and pull requests, or check assigned issues, review requests and notifications. |
| **Pantry** | Browse apps, CLI tools, libraries and fonts, inspect upstream details, and request installs from the Pantry CLI. |
| **Local usage** | See app sessions, palette time, app and link opens, commands and Pantry install totals. These records prepare for a future year review. |
| **Appearance and themes** | Choose System, Light or Dark, or create, edit and share custom light/dark themes and typography in Settings. |
| **Settings sync** | Export your commands, themes, extensions, favorites and preferences to one JSON file, review conflicts before importing, or keep a copy updated in a folder you choose. |

**All shows your installed tools.** Suggested brings together favorites and recently used apps and commands using only local records. Scroll through the full list without a Show more button. Installed Pantry packages sit alongside Mac apps and saved commands. The Pantry tab shows the full discovery catalog. Ordinary launcher search matches package identities; descriptions are searchable on the Pantry page.

## GitHub and Pantry

| GitHub | Pantry |
| --- | --- |
| ![GitHub issue search scoped to the Stacks repository](assets/screenshots/github.jpg) | ![Pantry catalog with original package logos and package types](assets/screenshots/pantry.jpg) |

### GitHub

Public repository search works without signing in. Choose a view and optionally narrow the scope to `owner/repository`. Connect a personal access token in Settings for account features and authorized private resources. The token stays in macOS Keychain and can be removed by disconnecting.

GitHub searches go to GitHub's API. Your app, snippet and clipboard searches stay on your Mac.

### Pantry

You can browse the catalog before connecting the installer. To install through Scout, set up [Pantry](https://pantry.dev)'s local desktop service:

```sh
pantry desktop setup --yes
```

Open **Settings → Pantry** and enter the single-use pairing code. Scout stores the connection token in macOS Keychain. Package details show original logos, upstream links, installed versions and job status. The separately installed Pantry service manages packages under your user account.

Choose **Pantry → Installed**, or **Settings → Pantry → Manage installed packages**, to review your apps, CLI tools, libraries and fonts. Package details offer **Reinstall latest** and, with Pantry Desktop 0.11.180 or later, **Uninstall**. Removal requires confirmation and moves Pantry-managed user files to Trash while keeping app data, preferences and other packages. Quit a running app before removing it. Apps installed outside Pantry remain openable; their files are kept. Packages missing from the public catalog remain removable.

To enable uninstall on an existing connection, run `pantry upgrade` and `pantry desktop setup --yes`, then refresh the connection in Scout.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| <kbd>⌘</kbd> <kbd>Space</kbd> | Open Scout and focus search |
| <kbd>↑</kbd> / <kbd>↓</kbd>, <kbd>Ctrl</kbd> <kbd>P</kbd> / <kbd>Ctrl</kbd> <kbd>N</kbd> | Move through results |
| <kbd>Page Up</kbd> / <kbd>Page Down</kbd> | Jump eight results |
| <kbd>Return</kbd> | Open or copy the selected result |
| <kbd>⌘</kbd> <kbd>Delete</kbd> | Clear the search |
| <kbd>⌘</kbd> <kbd>N</kbd> | Create a quicklink or snippet |
| <kbd>⌘</kbd> <kbd>D</kbd> | Toggle a favorite |
| <kbd>⌘</kbd> <kbd>E</kbd> | Edit the selected saved command |
| <kbd>⌘</kbd> <kbd>G</kbd> | Open GitHub search |
| <kbd>⌘</kbd> <kbd>L</kbd> | Show the selected result in large type |
| <kbd>⌘</kbd> <kbd>Y</kbd> | Show full text preview for a long snippet or clipboard entry |
| <kbd>⌘</kbd> <kbd>↑</kbd> | Step out to the enclosing folder while browsing |
| <kbd>⌘</kbd> <kbd>]</kbd> / <kbd>⌘</kbd> <kbd>[</kbd> | Next or previous mode |
| <kbd>⌘</kbd> <kbd>Return</kbd> | Reveal the selected file in Finder, or copy and keep browsing in Clipboard History |
| <kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>C</kbd> | Copy a file's path, a bookmark's URL, or a contact's email or phone |
| <kbd>⌘</kbd> <kbd>Shift</kbd> <kbd>V</kbd> | Open Clipboard History |
| <kbd>⌘</kbd> <kbd>,</kbd> | Open Settings |
| <kbd>Escape</kbd> | Dismiss the palette |

A quicklink or snippet can also carry a shortcut of its own, set when you create or edit it. That shortcut runs the
command from anywhere without opening the palette. Settings > Shortcuts lists every one in a single place.

Saved commands and clipboard entries have a separate Delete control. Command + Delete clears what you typed.

## Your data

Scout works without a Stacks account or hosted API. Its local SQLite database holds commands, preferences, favorites, clipboard entries and usage records in the macOS app container.

- **Clipboard recording is opt-in.** Keep up to 200 text entries with 1, 7 or 30 day retention. Protected pasteboard types are skipped, but unmarked sensitive text can still be captured. Pause recording before copying private material.
- **Usage stays local.** Inspect, pause or clear it in Settings. Search queries, URLs, file paths, clipboard text and snippet contents are excluded from activity records. Year-review image export is planned; the current app collects and summarizes the local records.
- **Files, windows, contacts and events are looked up, not stored.** File names come from Spotlight and are never saved, ranked by use or counted. Windows, contacts and events come from the apps that own them, stay in memory while the tab is open, and never enter usage records. None of it is sent anywhere.
- **Exchange rates are opt-in.** When you turn them on, Scout downloads the European Central Bank's published rates about once a day from `api.frankfurter.dev`. The request carries no search text.
- **Credentials use Keychain.** GitHub and Pantry connection tokens are separate from the local database.
- **Connected services use the network.** GitHub receives GitHub searches. Catalog refreshes and logos come from Pantry's public sources; installations contact the registry and upstream providers through Pantry.
- **Settings travel as a file, not a service.** Export your commands, themes, extensions, favorites and preferences to one JSON file, and import it on another Mac after reading what it would change. Clipboard history, usage records, launch counts and Keychain tokens are not in it. Keep a copy in a folder you choose — iCloud Drive, Dropbox, anything — and that service, not Scout, carries it.
- **No cloud synchronization of its own.** Scout has no account and no hosted service. Local clipboard history and usage history have separate clear controls.

Read the [privacy policy](PRIVACY.md) and [local usage contract](docs/local-usage.md) for retention, metric definitions and API behavior.

## Development

Use an Apple Silicon Mac with macOS 15 or later and Bun 1.3 or later. Buddy provisions the immutable Craft runtime and toolchain declared in `pantry.json`.

```sh
git clone https://github.com/stacksjs/launchpad.git
cd launchpad
bun install --frozen-lockfile
./buddy dev
```

### Checks and builds

```sh
./buddy lint
./buddy typecheck
./buddy test
./buddy build
./buddy package
```

`bun run test:usage-native` additionally qualifies the compiled backend with the Pantry Craft runtime active, or an explicit `CRAFT_BIN` for development. It uses isolated fixtures for model persistence, timing and Pantry job receipts. `bun scripts/benchmark-search.ts` measures local search computation; see [performance notes](docs/performance.md).

### How it fits together

[Stacks](https://stacksjs.com) provides the model API and application tooling. [stx](https://github.com/stacksjs/stx) and ts-css render the interface; [Craft](https://github.com/home-lang/craft) supplies the native window, menu bar, global shortcut, application icons, clipboard and Keychain bridge. The backend ships with the app and uses an authenticated loopback session. App Store packages use the macOS App Sandbox; direct downloads use Developer ID signing and hardened runtime so the native updater can replace the app bundle.

| Path | Responsibility |
| --- | --- |
| `resources/views/launcher.stx` | Native launcher interface |
| `resources/functions/` | Search, execution and native integrations |
| `app/Models/` | Local schema, validation and generated API definitions |
| `app/Desktop/` | Bundled API, discovery, clipboard and usage services |
| `resources/views/site/` | Marketing website |
| `assets/` | App icon sources, licensed fonts and real screenshots |
| `tests/` | Regression tests and API qualification |
| `craft.config.ts` | Native app and window configuration |
| `pantry.json` | Pinned runtime, checks and delivery targets |

Model definitions drive native schema upgrades. Keep application features in the Stacks model API and improve shared framework capabilities at their sources.

### Website and branding

```sh
./buddy dev --site
bun run build:site
```

Scout owns its website at [scout.stacksjs.com](https://scout.stacksjs.com). Its own workflow builds `dist/site` and attaches the website and API to the shared host using `config/cloud.ts`. The previous hostname redirects links to the same path on Scout. Run `bun run deploy:website` for a native deployment.

The Scout mark starts at `assets/brand/scout.svg`. When changing the mark, run `bun run generate:brand` and commit the generated assets. Buddy packages the committed macOS icon and shared mark. `config/images.ts` defines the website's share cards, generated by `./buddy generate:images --social`.

### Releases

```sh
bun run release:patch
```

Run the command on a clean `main` checkout with Pantry 0.11.214 on `PATH`. Buddy qualifies the app, commits the patch version bump, and pushes the tag. The `Native app` GitHub workflow uses [Pantry's reusable native workflow](https://github.com/pantry-pm/pantry/blob/v0.11.214/.github/workflows/native-app.yml) to sign, notarize, and publish the direct download and Pantry archive. Mac App Store builds use their own marketing version, build number, and upstream-ICU Bun runtime.

Run a Store qualification using the authenticated GitHub CLI. The marketing version applies only to the runner checkout.

```sh
bun run release:app-store -f version=1.0.1 -f build-number=175 -f mode=validate
```

The `Mac App Store` workflow checks the pinned Bun archive and executable, then uses the released Pantry SDK to build, sign, and validate the package. It saves the signed package and Apple's receipt with the workflow run, along with a separate artifact for the listing metadata and screenshots. Set `mode=submit` when ready to upload the package, apply its listing assets, and submit for review. The submit command checks for an active Mac review or pending release before uploading.

For App Store packaging, put the Bun build with upstream ICU first in `PATH` before running Buddy. The native build uses that Bun executable to compile `Contents/MacOS/stx-backend`. Verify the final signed bundle with `otool -L` and `nm -um` before upload. Both the Craft executable and the helper must pass without an import from Apple's `libicucore`. Keep the ICU license with the release. [Stacks desktop packaging guide](https://github.com/stacksjs/stacks/blob/main/docs/packages/desktop.md).

Release inputs are encrypted in `.env.production`; `.env.keys` remains private. Keep credentials and signing material out of source changes and issue reports.

## Contributing

Read [AGENTS.md](AGENTS.md), branch before editing `main`, and include a focused regression test for behavior changes. Run the relevant checks above and use conventional commit messages. Report bugs and propose features in [GitHub Issues](https://github.com/stacksjs/launchpad/issues); include your app version, macOS version and reproduction steps, without tokens or private clipboard contents.

The [v1 plan](docs/planning/v1.md), [research](docs/planning/research.md) and [changelog](CHANGELOG.md) document scope and shipped changes.

## License and credits

Scout declares the MIT license in [package.json](package.json). Bundled [fonts](assets/fonts/LICENSE.txt) and the [Scout mark's source artwork](assets/brand/NOTICE.md) retain their respective notices.

## Website subscription service

The optional website updates form uses `/api/subscribe` on scout.stacksjs.com.
Its models, actions and routes live in the top-level `app/`, `routes/` and `config/`
directories. `config/cloud.ts` makes Scout the owner of both its website and
API, attached to the shared Stacks compute host.

Scout’s own workflow deploys main through its protected `website-production`
environment. `bun run deploy:website` reads `.env.web` only, keeping Mac signing
credentials out of the web service. Native persistent state keeps the subscriber
database outside release directories. Desktop usage and clipboard data stay on
this Mac, in the native backend’s separate database and explicit model registry.
