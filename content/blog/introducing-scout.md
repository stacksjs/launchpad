---
title: "Scout 1.0: Opening up our Mac launcher"
description: "We built Scout as an internal keyboard launcher for our own Macs. Today we are opening it up to the public with version 1.2.0: signed, notarized, free, and open source."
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
featured: true
---

We have been using Scout on our own Macs every day for a while now. Today is the first time we are opening it up to everyone else.

If you check the GitHub releases page, you will see `v1.2.0` instead of `v1.0.0`. The earlier `1.0.x` and `1.1.x` builds were internal releases while we renamed the app from Launchpad to Scout, used it through normal workdays, and fixed the rough edges you only hit after opening a launcher hundreds of times a week. Version `1.2.0` is what we are calling Scout 1.0 publicly: signed, notarized, free, and MIT licensed.

![Scout searching installed Mac applications with real app icons](/images/applications-light.jpg)

## Why we built our own launcher

Credit where it is due: [Raycast](https://www.raycast.com) deserves a lot of the inspiration behind Scout, alongside Spotlight and Alfred. Raycast proved how much work belongs inside `Command + Space` once a launcher goes past opening apps and treats clipboard history, snippets, quicklinks, window switching, and GitHub as everyday tools.

We built Scout anyway for two reasons. First, we wanted a launcher we own end to end, free and open source, wired straight into the tools we use all day without a subscription or a cloud account sitting in the middle. Your clipboard history, saved commands, preferences, and usage records stay in a local SQLite database on your Mac.

Second, we wanted a real Mac app running on our own stack every day. Scout is built with [Stacks](https://stacksjs.com), `stx`, and Craft. Living in an app you summon with `Command + Space` all day long is a fast way to find every slow path in a desktop runtime.

## Built around Pantry

One of the main reasons Scout exists is its integration with [Pantry](https://pantry.dev), our native package manager for macOS apps, CLI tools, libraries, and fonts.

In Scout, your day-to-day search (`All`) keeps installed Mac applications, saved commands, and installed Pantry packages right beside each other. When you want to find something new, switch to the `Pantry` tab to browse the full Pantry catalog right from the keyboard, complete with original package logos, descriptions, versions, and upstream links. You can search the catalog before connecting anything.

![The Pantry catalog inside Scout with package details and install status](/images/pantry.jpg)

When you connect Scout to Pantry's local desktop service, Scout becomes a front end for installing and managing packages under your user account:

- Run `pantry desktop setup --yes` once, then paste the single-use pairing code into Settings > Pantry. Scout stores the connection token in macOS Keychain.
- Click Install on any Mac app, CLI tool, library, or font in the catalog and watch the live job status (queued, running, succeeded, or failed) with collapsible operation logs right inside the details sheet.
- Switch to Pantry > Installed (or Settings > Pantry > Manage installed packages) to inspect everything Pantry manages on your Mac, reinstall the latest version, or uninstall with confirmation. Removal moves Pantry-managed user files to Trash without touching your app data or preferences.

If you install a Mac app through Pantry, it shows up in Scout's regular application search as soon as the job finishes, ready to open on `Command + Space`.

## What changed before opening it up

Daily use caught problems that unit tests did not.

The biggest one was opening heavy apps while the Mac was already busy. Under CPU load, launching something like GitHub Desktop could hold the palette open and make the window feel sluggish. In `v1.2.0`, Scout hides the palette first and hands `.app` launches off in the background, restoring the window only if macOS refuses the launch.

Other changes came straight from living in the app:

- Real macOS app icons warm up and decode off-screen in bounded batches, so scrolling through installed apps does not stutter or flash placeholders.
- Result lists stay bounded in the DOM, even when browsing hundreds of clipboard entries or packages.
- Clipboard history is opt-in, stays in your local database, and lets you filter by source app, preview full entries, turn a copy into a reusable snippet, or clear everything at once.
- Local usage records (sessions, opens, palette time, and Pantry install counts) never leave your Mac, and search queries, URLs, and clipboard contents are excluded from them.

## What else is in Scout today

Scout runs from your menu bar with no Dock icon and opens on `Command + Space`. Right now it covers:

- Installed Mac applications with localized names, custom aliases, favorites, and recency ranking.
- File search through Spotlight's index plus folder browsing starting from your home directory.
- Quicklinks with query arguments and snippets with `{date}`, `{time}`, `{uuid}`, and `{clipboard}` placeholders.
- Local calculator and unit or currency conversions (`5 km in miles`, `72 f to c`, `100 usd to eur`).
- GitHub search for repositories, issues, pull requests, review requests, and notifications, using a personal access token stored in macOS Keychain if you want private repos.
- Browser bookmarks (Chrome, Brave, Edge, Vivaldi, Chromium, and Arc), open window switching, Contacts, Calendar, Apple Music, 1Password titles via `op`, emoji, and macOS system commands.
- Custom light and dark themes, plus one-file JSON settings export and folder sync with conflict review.

## How to try it

Scout requires macOS 15 or later on an Apple Silicon Mac.

If you use Pantry, install it in one command:

```sh
pantry install launchpad
```

Otherwise, grab the signed and notarized download from the [latest GitHub release](https://github.com/stacksjs/launchpad/releases/latest), unzip it, open the disk image, and drag Scout into Applications. Open it once, turn on Launch at login in General settings if you want it ready after a restart, and use Software Update whenever you want to pull new releases automatically.

The source is public under the MIT license at [github.com/stacksjs/launchpad](https://github.com/stacksjs/launchpad). If you run into a bug, want a shortcut to behave differently, or have an idea worth building, open an issue on GitHub or [subscribe on the home page](/#updates) for future release notes.

Chris
