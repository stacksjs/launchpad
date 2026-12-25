---
title: "Scout 1.0: Opening up our Mac launcher"
description: "We built Scout as an internal keyboard launcher for our own Macs. Opening it up to the public in 1.2.0 and now shipping Scout 1.3 with Liquid Glass, 40+ instant tools, workflows, inline snippets, image clipboard, GitHub OAuth, and an encrypted iOS Companion."
date: 2026-12-03
author: Chris Breuer
authorBio: Creator of Stacks and Scout. Building native Mac tools and TypeScript software in the open.
image: /images/blog/introducing-scout-cover.jpg
tags:
  - macOS
  - Productivity
  - Pantry
  - Open Source
  - Scout
  - Liquid Glass
featured: true
---

We have been using Scout on our own Macs every day for a while now. Today is the first time we are opening it up to everyone else, and we have already followed up with the big **Scout 1.3** release.

If you check the GitHub releases page, you will see `v1.2.0` as our first public launch build and `v1.3.1` as the current release. The earlier `1.0.x` and `1.1.x` builds were internal releases while we renamed the app from Launchpad to Scout, used it through normal workdays, and fixed the rough edges you only hit after opening a launcher hundreds of times a week. Version `1.2.0` is what we called Scout 1.0 publicly: signed, notarized, free, and MIT licensed. Version `1.3` builds directly on that foundation with macOS 26 Liquid Glass and a huge wave of local-first power features.

![Scout 1.3 searching installed Mac applications in native macOS 26 Liquid Glass](/images/applications-light.jpg)

## Why we built our own launcher

Credit where it is due: [Raycast](https://www.raycast.com) deserves a lot of the inspiration behind Scout, alongside Spotlight and Alfred. Raycast proved how much work belongs inside `Command + Space` once a launcher goes past opening apps and treats clipboard history, snippets, quicklinks, window switching, and GitHub as everyday tools.

We built Scout anyway for two reasons. First, we wanted a launcher we own end to end, free and open source, wired straight into the tools we use all day without a subscription or a cloud account sitting in the middle. Your clipboard history, saved commands, preferences, workflows, and usage records stay in a local SQLite database on your Mac.

Second, we wanted a real Mac app running on our own stack every day. Scout is built with [Stacks](https://stacksjs.com), `stx`, and Craft. Living in an app you summon with `Command + Space` all day long is a fast way to find every slow path in a desktop runtime.

## What is new in Scout 1.3

Between `v1.2.0` and `v1.3.1`, Scout grew from a fast app launcher into a complete native macOS command surface while keeping zero cloud accounts and zero telemetry:

- **Native macOS 26 Liquid Glass & 8 Themes**: True behind-window `NSGlassEffectView` translucency on macOS 26 (with crisp HUD fallback on macOS 15), plus eight built-in presets (`Monochrome`, `Noir`, `Graphite`, `Scout Blue`, `Paper`, `Slate`, `Emerald`, `Amber`) and a shareable JSON theme editor.
- **40+ Offline Instant Tools & Detail Inspector (`Cmd+Y`)**: Evaluate natural math with `Tab` chaining, currency and unit conversions, color tokens (`Hex`, `RGB`, `HSL`, `OKLCH`, 9-step shade ramps, and WCAG AA/AAA contrast), cron expressions, `chmod` masks, CIDR blocks, JWT decoders, UUID/ULID, SHA-256/CRC32, timezone converters, Tailwind spacing, semver, and bounded regex tests with zero network calls. Press `Cmd+Y` for the full Detail Inspector or `Cmd+L` for Large Type.
- **Global Inline Snippet Auto-Expansion**: Opt-in `CGEventTap` keystroke bridge that expands triggers like `;release` or `!addr` inside any Mac app with `{date}`, `{time}`, `{uuid}`, and `{clipboard}` placeholders.
- **Declarative Multi-Step Workflows & Saved Shell Commands**: Build chained automations with a visual workflow editor, step debugger, and JSON import/export, plus direct-download saved shell commands with safe argument escaping and confirmation prompts.
- **Text, Image & File Clipboard History**: Local SQLite plus disk media store capturing copied text, screenshots, images, colors, and files with source-app filtering, rich visual previews, retention pruning, and one-key conversion (`Cmd+S`) to reusable snippets.
- **Secretless GitHub Device Flow OAuth**: Connect your GitHub account with zero embedded client secrets via Device Flow stored in macOS Keychain to search private repos, pull requests, issues, review requests, and notifications.
- **Quick Look Previews, Custom Search Folders & Offline Dictionary**: Preview files right from the palette with Quick Look, pin custom persistent folder roots, safely Trash files with confirmation, and look up offline macOS Dictionary definitions and spell-check suggestions.
- **Local Year in Review & Encrypted iOS Companion (`ScoutCompanion`)**: Export a local-only Year in Review usage card as an image or PNG, and pair an iPhone over your local network via an encrypted QR-paired bridge to trigger commands, inspect clipboard entries, and run workflows remotely.

![Scout 1.3 Instant Tools and Detail Inspector showing a live color ramp, WCAG contrast, math chaining, and inline snippet expansion](/images/workflows-instant.jpg)

## Built around Pantry

One of the main reasons Scout exists is its integration with [Pantry](https://pantry.dev), our native package manager for macOS apps, CLI tools, libraries, and fonts.

In Scout, your day-to-day search (`All`) keeps installed Mac applications, saved commands, and installed Pantry packages right beside each other. When you want to find something new, switch to the `Pantry` tab to browse the full Pantry catalog right from the keyboard, complete with package logos, descriptions, versions, and upstream links. You can search the catalog before connecting anything.

![The Pantry catalog inside Scout 1.3 connected via Keychain with installed status and live sha256 verification logs](/images/pantry.jpg)

When you connect Scout to Pantry's local desktop service, Scout becomes a front end for installing and managing packages under your user account:

- Run `pantry desktop setup --yes` once, then paste the single-use pairing code into Settings > Pantry. Scout stores the connection token in macOS Keychain.
- Click Install on any Mac app, CLI tool, library, or font in the catalog and watch the live job status (queued, running, succeeded, or failed) with collapsible operation logs right inside the details sheet.
- Switch to Pantry > Installed (or Settings > Pantry > Manage installed packages) to inspect everything Pantry manages on your Mac, reinstall the latest version, or uninstall with confirmation. Removal moves Pantry-managed user files to Trash without touching your app data or preferences.

If you install a Mac app through Pantry, it shows up in Scout's regular application search as soon as the job finishes, ready to open on `Command + Space`.

## Clipboard history and GitHub built for daily flow

In Scout 1.3, Clipboard History moved beyond plain text. Screenshots from CleanShot X or macOS, color tokens copied from Figma, shell one-liners from your terminal, links from Safari, and copied files from Finder all land in a local SQLite index backed by a local disk media store. Everything is opt-in, prunable on your retention schedule, and never leaves your Mac.

![Scout 1.3 local Clipboard History with screenshot image previews, color chips, code snippets, and retention controls](/images/clipboard.jpg)

GitHub search got the same treatment. Public repository, issue, and pull request lookup still works out of the box with zero sign-in, and signing in now uses secretless GitHub Device Flow OAuth stored directly in macOS Keychain so your review requests, open PRs, and notifications stay one shortcut away.

![Scout 1.3 GitHub mode signed in via Device Flow OAuth showing pull requests and issues on stacksjs/scout](/images/github.jpg)

## What changed from living in the app

Daily use caught problems that unit tests did not.

The biggest one was opening heavy apps while the Mac was already busy. Under CPU load, launching something like GitHub Desktop could hold the palette open and make the window feel sluggish. Scout hides the palette first and hands `.app` launches off in the background, restoring the window only if macOS refuses the launch.

Other changes came straight from living in the app:

- Real macOS app icons warm up and decode off-screen in bounded batches, so scrolling through installed apps does not stutter or flash placeholders.
- Result lists stay bounded in the DOM, even when browsing hundreds of clipboard entries or packages.
- Startup parallelizes tray setup, preferences, bookmarks, and update checks, and Settings panes stay mounted so switching tabs is instantaneous.
- Local usage records (sessions, opens, palette time, and Pantry install counts) never leave your Mac, and search queries, URLs, and clipboard contents are excluded from them.

## How to try it

Scout requires macOS 15 or later on an Apple Silicon Mac, with native Liquid Glass enabled automatically on macOS 26.

If you use Pantry, install it in one command:

```sh
pantry install launchpad
```

Otherwise, grab the signed and notarized download from the [latest GitHub release](https://github.com/stacksjs/scout/releases/latest), unzip it, open the disk image, and drag Scout into Applications. Open it once, turn on Launch at login in General settings if you want it ready after a restart, and use Software Update whenever you want to pull new releases automatically.

The source is public under the MIT license at [github.com/stacksjs/scout](https://github.com/stacksjs/scout). If you run into a bug, want a shortcut to behave differently, or have an idea worth building, open an issue on GitHub or [subscribe on the home page](/#updates) for future release notes.

Chris
