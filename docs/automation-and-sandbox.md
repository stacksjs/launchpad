# Automation, Extensions, and App Sandbox Capability Matrix

This document establishes what Scout can run inside the **Mac App Store sandbox** versus the **Developer ID direct-download build**, grounded in Apple's primary-source App Sandbox and App Review documentation. Every automation or extension capability in Scout is classified here before shipping, and App Store metadata (`app-store.config.ts`, `PRIVACY.md`) must never claim a capability that is disabled in the Store build.

## Primary Sources

- [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) — Sections 2.1 (App Completeness), 2.4.5 (Mac App Store sandboxing and self-contained behavior), 2.5.2 (no downloading or executing unreviewed code), 3.1.1 (In-App Purchase for digital features).
- [Protecting User Data with App Sandbox](https://developer.apple.com/documentation/security/protecting-user-data-with-app-sandbox) — Explicitly marks Accessibility control of other apps, arbitrary Apple Events, modifying other apps' preferences, and terminating other apps as incompatible with App Sandbox.
- [Security-Scoped Bookmarks](https://developer.apple.com/documentation/security/accessing-files-from-the-macos-app-sandbox) — Persistent user-granted folder access across launches via `NSOpenPanel` + bookmark resolution.
- [`NSPasteboard.AccessBehavior`](https://developer.apple.com/documentation/appkit/nspasteboard/accessbehavior-swift.enum) — Programmatic pasteboard permission states (`default`, `ask`, `alwaysAllow`, `alwaysDeny`).
- [Dictionary Services (`DCSCopyTextDefinition`)](https://developer.apple.com/documentation/coreservices/dictionary_services) & [`NSSpellChecker`](https://developer.apple.com/documentation/appkit/nsspellchecker) — Built-in offline macOS system frameworks compatible with App Sandbox.

## Capability Matrix

| Capability | Mechanism | Mac App Store (Sandboxed) | Direct Download (Hardened Runtime) | Product Decision & Guardrails |
| --- | --- | --- | --- | --- |
| Global palette shortcut (`Cmd+Space`) & command hotkeys | Carbon global hotkeys via Craft `globalShortcuts` | **Supported** | **Supported** | Conflict detection via `globalShortcuts.list()`. Never silently remaps system shortcuts. |
| Application search & launch | Standard `/Applications` discovery + `NSWorkspace` / `shell.openPath` | **Supported** | **Supported** | Direct build offloads cold `.app` launches via `/usr/bin/open`; sandboxed build falls back cleanly to `shell.openPath`. |
| User-selected file search (#4) | `NSOpenPanel` (`requestFolderAccess`) + security-scoped bookmarks + bounded indexer | **Supported** | **Supported** | Explicit user folder grant; revoked bookmarks surface a recoverable Re-grant UI state. |
| Spotlight home file search | `/usr/bin/mdfind -onlyin ~` | **Limited / Unavailable** | **Supported** | Sandboxed builds rely on explicitly granted `SearchFolder` entries; UI explains availability honestly. |
| Folder browsing, Quick Look, Rename, Duplicate, Move, Copy, Trash (#22) | Craft `quickLook`, `fs`, `NSFileManager.trashItemAtURL` | **Supported (within granted folders)** | **Supported (within home & granted folders)** | Destructive actions (Move to Trash) require confirmation and use macOS Trash, never permanent `unlink`. |
| Offline Dictionary & Spell-Check (#28) | `DCSCopyTextDefinition` + `NSSpellChecker` | **Supported** | **Supported** | 100% offline, reads macOS system dictionaries only; looked-up words are never persisted. |
| Local Year Review & Image Export (#8) | Local SQLite models + SVG/Canvas PNG export + `showSaveDialog` | **Supported** | **Supported** | No hosted analytics; no invented "time saved" claims; sufficient-data empty states. |
| Clipboard History (text, images, files) (#3, #19) | Craft `historySnapshot` + protected pasteboard marker checks + local media store | **Supported (opt-in)** | **Supported (opt-in)** | Disabled by default; respects `AccessBehavior`, skips concealed/transient/password-manager types; bounded 200 entries & 5 MB media cap. |
| Declarative Extensions | Validated JSON quicklink/snippet packs (`app/Models/Extension.ts`) | **Supported** | **Supported** | Data-only schema; cannot run code, read files, or hit the network (compliant with Guideline 2.5.2). |
| Declarative Visual Workflows (#17) | Interpreted step vocabulary (`app/Models/Workflow.ts`) | **Supported** | **Supported** | Pure declarative interpreter (transforms, filters, branches, outputs). No arbitrary JS/script host, keeping Store parity intact. |
| Apple Shortcuts (`shortcuts run`) | macOS Shortcuts CLI / `shortcuts://` URL scheme | **URL scheme only (`shortcuts://`)** | **Supported** | Sandboxed apps cannot spawn arbitrary subprocesses outside their container; URL handoff stays Store-safe. |
| System Commands, Contacts, Calendar, Music | Targeted Apple Events (`NSAppleEventsUsageDescription`) | **Unavailable (no temporary exceptions)** | **Supported (with Automation prompt)** | Direct build carries `com.apple.security.automation.apple-events`; Store build disables gracefully with clear copy. |
| Window Control & Paste-on-Return | Accessibility API (`System Events`) | **Unavailable** | **Supported (opt-in + Accessibility)** | Apple Sandbox forbids controlling other apps via Accessibility. Direct build checks `permissions.check('accessibility')` first. |
| Inline Snippet Expansion (#18) | Accessibility keystroke monitor (`CGEventTap`) + in-memory ring buffer | **Unavailable** | **Supported (opt-in + Accessibility)** | Global & per-snippet switches off by default; zero keystroke logging or persistence; gated out in sandboxed builds. |
| Custom Shell Commands (#25) | Saved, reviewed `Command` (`kind: 'shell'`) executed via `/bin/zsh` | **Unavailable** | **Supported (opt-in, direct only)** | Violates Guideline 2.5.2 and App Sandbox if shipped in Store. Strictly gated on `!process.env.APP_SANDBOX_CONTAINER_ID` + explicit Settings opt-in + saved-ID-only execution + POSIX arg escaping + destructive confirmation. |
| Local Network iOS Companion (#32) | Opt-in LAN server + Bonjour + 6-digit pairing + ECDH/AES-256-GCM | **Unavailable (loopback-only Store policy)** | **Supported (opt-in, LAN only)** | Store build binds strictly to `127.0.0.1` as disclosed in `app-store.config.ts`. Direct build enables opt-in encrypted LAN pairing on explicit user action. |

## Deliberate Extra-Distribution Policy

Scout maintains **one codebase** with explicit runtime capability gating (`APP_SANDBOX_CONTAINER_ID` detection and native permission checks):

1. **Never hide or smuggle restricted features into the Store build.** Capabilities incompatible with App Sandbox or Guideline 2.5.2 (inline keystroke expansion, custom shell commands, arbitrary Apple Events, Accessibility window control, LAN companion server) are disabled in sandboxed builds and never advertised in `app-store.config.ts`.
2. **Design Store-first wherever possible.** Declarative Extensions, Declarative Visual Workflows (#17), Security-Scoped Folder Search (#4), Quick Look & Trash (#22), Offline Dictionary & Spell-Check (#28), Clipboard History (#3/#19), and Year Review (#8) all use public, sandbox-compatible APIs or pure interpreted data so Store users get a complete, first-class launcher.
3. **Keep App Store metadata truthful.** `app-store.config.ts` and `PRIVACY.md` describe only what the packaged Store binary does, including the loopback-only backend guarantee and external Pantry CLI disclosure.
