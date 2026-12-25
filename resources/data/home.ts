import type { DiffLine } from './highlight'

export interface HeroTab {
  label: string
  icon: string
  active?: boolean
}

export interface HeroAgentEvent {
  kind: 'prompt' | 'tool' | 'result' | 'diff' | 'pass' | 'note'
  delayMs: number
  text?: string
  label?: string
  detail?: string
  diff?: DiffLine[]
}

export interface HeroPaneLine {
  kind: 'cmd' | 'ready' | 'url' | 'hmr' | 'ok' | 'dim'
  delayMs: number
  prefix?: string
  text: string
}

export interface HeroCompanionEvent {
  kind: 'info' | 'diff-mini' | 'pass' | 'live'
  delayMs: number
  label?: string
  detail: string
}

export interface HeroScene {
  workspace: string
  branch: string
  tabs: readonly HeroTab[]
  agentEvents: readonly HeroAgentEvent[]
  devPane: readonly HeroPaneLine[]
  deployPane: readonly HeroPaneLine[]
  phoneEvents: readonly HeroCompanionEvent[]
}

export const heroScene: HeroScene = {
  workspace: 'Scout',
  branch: 'macOS 26 · Liquid Glass',
  tabs: [
    { label: 'Palette', icon: 'i-hugeicons-search-01', active: true },
    { label: 'Instant', icon: 'i-hugeicons-flash' },
    { label: 'Pantry', icon: 'i-hugeicons-package' },
  ],
  agentEvents: [
    { kind: 'prompt', delayMs: 0, text: 'pantry install ripgrep' },
    { kind: 'tool', delayMs: 0, label: 'Search', detail: 'Apps · Instant · Pantry' },
    { kind: 'result', delayMs: 60, detail: 'ripgrep 14.1.1 · CLI tool' },
    {
      kind: 'diff',
      delayMs: 140,
      diff: [
        { line: 8, kind: 'ctx', code: 'window: {' },
        { line: 9, kind: 'del', code: '  transparent: false,' },
        { line: 10, kind: 'add', code: '  transparent: true, vibrancy: \'glass\',' },
        { line: 11, kind: 'ctx', code: '},' },
      ],
    },
    { kind: 'pass', delayMs: 280, detail: '40+ offline tools · 0 network calls' },
    { kind: 'prompt', delayMs: 400, text: 'open ~/Projects/scout' },
    { kind: 'note', delayMs: 560, detail: 'Focused in 14ms · local SQLite ranking' },
  ],
  devPane: [
    { kind: 'cmd', delayMs: 0, prefix: '⌘', text: '#215ccf' },
    { kind: 'ready', delayMs: 0, text: 'hsl(220, 72%, 47%)' },
    { kind: 'url', delayMs: 80, prefix: 'rgb', text: '33, 92, 207' },
    { kind: 'hmr', delayMs: 200, prefix: 'cron', text: 'Mon 09:00 local' },
    { kind: 'ok', delayMs: 340, text: 'WCAG AA 6.4:1 pass' },
  ],
  deployPane: [
    { kind: 'cmd', delayMs: 0, prefix: '$', text: 'pantry install ripgrep' },
    { kind: 'ok', delayMs: 120, text: 'verified sha256 digest' },
    { kind: 'ok', delayMs: 260, text: 'linked ~/.pantry/bin/rg' },
    { kind: 'url', delayMs: 420, prefix: 'ok', text: 'ready in Scout All tab' },
  ],
  phoneEvents: [
    { kind: 'info', delayMs: 0, label: 'Clipboard · 12s ago', detail: 'https://scout.stacksjs.com' },
    { kind: 'diff-mini', delayMs: 80, label: 'Color Swatch', detail: '#215ccf -> rgba(33,92,207,1)' },
    { kind: 'pass', delayMs: 240, label: 'Pantry Job', detail: 'ripgrep installed · 0.8s' },
    { kind: 'live', delayMs: 420, label: 'GitHub · PR #36', detail: 'Rex marketing page ready' },
  ],
}

export interface CodeTabSource {
  id: string
  label: string
  file: string
  code: string
}

export const scoutCodeTabs: readonly CodeTabSource[] = [
  {
    id: 'code-tab-0',
    label: 'Glass',
    file: 'craft.config.ts',
    code: `export default {
  name: 'Scout',
  bundleId: 'com.stacksjs.launchpad',
  minimumSystemVersion: '15.0',
  runtimeProfile: 'webview',
  capabilities: [
    'clipboard', 'fs', 'keychain', 'shell', 'shortcuts',
  ],
  window: {
    width: 720, height: 450,
    frameless: true, transparent: true,
    cornerRadius: 16, vibrancy: 'glass',
  },
}`,
  },
  {
    id: 'code-tab-1',
    label: 'Instant',
    file: 'resources/functions/instant.ts',
    code: `// Every keystroke runs locally with zero network round-trips
const queries = [
  '#215ccf',          // Hex, RGB, HSL, OKLCH + shade ramp
  '24% off 189',      // Natural math, currency & unit conversion
  'cron 0 9 * * 1',   // Human schedule + next local run
  'chmod 755',        // Symbolic rwxr-xr-x + octal breakdown
  'uuid',             // Fresh UUID v4, ULID, or passphrase
]`,
  },
  {
    id: 'code-tab-2',
    label: 'Theme',
    file: 'scout-blue.theme.json',
    code: `{
  "name": "Scout Blue",
  "font": { "family": "", "size": 13 },
  "light": {
    "surface": "#fbfdff",
    "ink": "#142238",
    "accent": "#215ccf",
    "selected": "#e4eeff"
  },
  "dark": {
    "surface": "#151f2e",
    "ink": "#eff5ff",
    "accent": "#8bb6ff",
    "selected": "#243b60"
  }
}`,
  },
  {
    id: 'code-tab-3',
    label: 'Extension',
    file: 'team-commands.scout.json',
    code: `{
  "name": "Team Shortcuts",
  "commands": [
    {
      "kind": "quicklink",
      "title": "Search GitHub PRs",
      "alias": "prs",
      "content": "https://github.com/pulls?q={query}"
    },
    {
      "kind": "snippet",
      "title": "Release checklist",
      "alias": "rel",
      "content": "./buddy lint && ./buddy typecheck && ./buddy test"
    }
  ]
}`,
  },
  {
    id: 'code-tab-4',
    label: 'Pantry',
    file: 'pantry.json',
    code: `{
  "native": {
    "runtime": { "version": "0.0.603" },
    "macos": { "notarize": true },
    "checks": {
      "before": [
        ["bun", "run", "lint"],
        ["bun", "run", "typecheck"],
        ["bun", "run", "test"]
      ]
    }
  }
}`,
  },
]

export interface StatItem {
  value: string
  label: string
}

export const scoutStats: readonly StatItem[] = [
  { value: '40+', label: 'Instant offline tools built right into the search bar' },
  { value: '8', label: 'Built-in themes plus custom JSON themes and Liquid Glass' },
  { value: '0', label: 'Cloud accounts, telemetry, or subscriptions required' },
  { value: 'MIT', label: 'Free, open source, signed and notarized for Apple Silicon' },
]

export interface ProofRow {
  icon: string
  name: string
  what: string
  host: string
  url: string
}

export const scoutProofRows: readonly ProofRow[] = [
  {
    icon: 'i-hugeicons-search-01',
    name: 'Apps, aliases, and folders',
    what: 'Sub-frame fuzzy search, custom app aliases (Cmd+E), and live directory browsing.',
    host: 'Cmd+Space',
    url: '#features',
  },
  {
    icon: 'i-hugeicons-flash',
    name: '40+ instant developer tools',
    what: 'Math, units, currencies, colors, WCAG contrast, cron, JWT, UUID, ULID, hashes, and regex.',
    host: '0ms offline',
    url: '#dx',
  },
  {
    icon: 'i-hugeicons-clipboard',
    name: 'Opt-in local Clipboard History',
    what: 'Source app tracking, URL/JSON/color previews, retention limits, and one-key snippet save.',
    host: 'Local SQLite',
    url: '#features',
  },
  {
    icon: 'i-hugeicons-github',
    name: 'GitHub without switching tabs',
    what: 'Search public repos immediately or connect via Keychain for PRs, reviews, and notifications.',
    host: 'Keychain auth',
    url: '#features',
  },
  {
    icon: 'i-hugeicons-package',
    name: 'Built-in Pantry package manager',
    what: 'Browse apps, CLIs, libraries, and fonts with live install logs and managed uninstall.',
    host: 'pantry.dev',
    url: '#pantry',
  },
]

export interface ModeTarget {
  id: string
  icon: string
  name: string
  note: string
  command: string
  buildCommand: string
  surfaceTitle: string
  surfaceBadge: string
  surfaceOutput: string
}

export const scoutModes: readonly ModeTarget[] = [
  {
    id: 'target-apps',
    icon: 'i-hugeicons-laptop',
    name: 'Apps',
    note: 'Fuzzy matches localized names, CamelCase initials, and your own aliases while ranking frequent launches first.',
    command: 'pantry install launchpad',
    buildCommand: 'open -a Scout',
    surfaceTitle: 'Application Search',
    surfaceBadge: 'Cmd+1..9',
    surfaceOutput: 'Frequency-ranked results with real macOS app icons',
  },
  {
    id: 'target-instant',
    icon: 'i-hugeicons-flash',
    name: 'Instant',
    note: 'Type colors, math, cron expressions, HTTP codes, chmod masks, CIDR blocks, timestamps, or JSON to inspect with Cmd+Y.',
    command: '24% off 189 | #215ccf | cron 0 9 * * 1',
    buildCommand: 'chmod 755 | uuid | sha256 hello',
    surfaceTitle: '40+ Offline Utilities',
    surfaceBadge: 'Zero latency',
    surfaceOutput: 'Tab chains math answers; Enter copies straight to clipboard',
  },
  {
    id: 'target-clipboard',
    icon: 'i-hugeicons-clipboard',
    name: 'Clipboard',
    note: 'Chronological local text history with source app filters, color/JSON previews, retention pruning, and reusable snippets.',
    command: 'Clipboard -> Cmd+S save as snippet',
    buildCommand: 'Clipboard -> filter by source app',
    surfaceTitle: 'Local Clipboard History',
    surfaceBadge: 'Opt-in only',
    surfaceOutput: 'Stored strictly in local SQLite on your Mac',
  },
  {
    id: 'target-github',
    icon: 'i-hugeicons-github',
    name: 'GitHub',
    note: 'Jump to repositories, issues, pull requests, assigned work, review requests, and notifications from one keyboard tab.',
    command: 'gh stacksjs/scout',
    buildCommand: 'GitHub -> Reviews & Notifications',
    surfaceTitle: 'GitHub Command Tab',
    surfaceBadge: 'Keychain token',
    surfaceOutput: 'Public search needs no sign-in; token never touches SQLite',
  },
  {
    id: 'target-pantry',
    icon: 'i-hugeicons-package',
    name: 'Pantry',
    note: 'Browse the full Pantry catalog of Mac apps, CLI tools, libraries, and fonts, follow install progress live, and open installed apps.',
    command: 'pantry desktop setup --yes',
    buildCommand: 'pantry install ripgrep',
    surfaceTitle: 'Pantry Catalog & Jobs',
    surfaceBadge: 'Local daemon',
    surfaceOutput: 'Paired via single-use code stored in macOS Keychain',
  },
]

export interface WorkflowCard {
  id: string
  title: string
  body: string
  command: string
  visual: 'install' | 'instant' | 'privacy'
}

export const workflowHighlights: readonly WorkflowCard[] = [
  {
    id: 'install',
    title: 'Install with one command.',
    body: 'Download a signed, notarized Apple Silicon DMG from GitHub or install straight through Pantry.',
    command: 'pantry install launchpad',
    visual: 'install',
  },
  {
    id: 'instant',
    title: 'Answers before you hit Enter.',
    body: 'Over forty offline tools evaluate math, colors, cron schedules, hashes, and encodings on every keystroke.',
    command: 'cron 0 9 * * 1',
    visual: 'instant',
  },
  {
    id: 'privacy',
    title: 'Local by default, always.',
    body: 'Usage stats, rankings, and opt-in clipboard history live in SQLite on your Mac. Secrets live in Keychain.',
    command: 'pantry desktop setup --yes',
    visual: 'privacy',
  },
]

export interface DxLine {
  kind: 'cmd' | 'ok' | 'info' | 'dim' | 'tree' | 'diff-add'
  text: string
  meta?: string
}

export interface DxPrimitive {
  id: string
  title: string
  command: string
  paneTitle: string
  lines: readonly DxLine[]
}

export const dxPrimitives: readonly DxPrimitive[] = [
  {
    id: 'dx-install',
    title: 'Install Scout on Apple Silicon in seconds',
    command: 'pantry install launchpad',
    paneTitle: 'pantry · install',
    lines: [
      { kind: 'cmd', text: 'pantry install launchpad' },
      { kind: 'ok', text: 'Downloaded Scout 1.3.0 (arm64, notarized)' },
      { kind: 'tree', text: '/Applications/Scout.app', meta: 'signed · Craft 0.0.603' },
      { kind: 'info', text: 'Press Command + Space to open the palette' },
    ],
  },
  {
    id: 'dx-search',
    title: 'Search apps, bookmarks, files, and aliases',
    command: 'Cmd+Space -> antigravity',
    paneTitle: 'scout · all',
    lines: [
      { kind: 'cmd', text: 'antigravity' },
      { kind: 'ok', text: 'Antigravity.app (Suggested · Cmd+1)' },
      { kind: 'tree', text: 'Bookmarks · Safari, Chrome, Arc, Dia', meta: 'instant filter' },
      { kind: 'dim', text: 'Press Cmd+E on any app to add your own search aliases' },
    ],
  },
  {
    id: 'dx-instant',
    title: 'Evaluate 40+ developer tools without leaving your keyboard',
    command: '#215ccf | chmod 755 | 140 usd to eur',
    paneTitle: 'scout · instant',
    lines: [
      { kind: 'cmd', text: '#215ccf' },
      { kind: 'diff-add', text: 'hsl(220, 72%, 47%) · rgb(33, 92, 207) · WCAG AA 6.4:1' },
      { kind: 'tree', text: 'Cmd+Y Detail Inspector', meta: 'formatted JSON, shades, copy spans' },
      { kind: 'ok', text: 'Tab chains calculator output into the next expression' },
    ],
  },
  {
    id: 'dx-clipboard',
    title: 'Recall copied text and turn it into reusable snippets',
    command: 'Clipboard -> Cmd+S',
    paneTitle: 'scout · clipboard',
    lines: [
      { kind: 'cmd', text: 'clipboard filter: Terminal' },
      { kind: 'tree', text: './buddy lint && ./buddy typecheck', meta: '2m ago' },
      { kind: 'ok', text: 'Saved as snippet "verify" with global shortcut' },
      { kind: 'dim', text: 'Retention policy prunes expired text automatically' },
    ],
  },
  {
    id: 'dx-pantry',
    title: 'Pair Pantry to install apps, CLIs, libraries, and fonts',
    command: 'pantry desktop setup --yes',
    paneTitle: 'pantry · desktop',
    lines: [
      { kind: 'cmd', text: 'pantry desktop setup --yes' },
      { kind: 'ok', text: 'Local Pantry bridge listening · pairing code generated' },
      { kind: 'tree', text: 'macOS Keychain', meta: 'com.stacksjs.launchpad' },
      { kind: 'info', text: 'Install, follow live logs, and uninstall directly inside Scout' },
    ],
  },
  {
    id: 'dx-sync',
    title: 'Sync themes, quicklinks, and snippets as one portable file',
    command: 'Settings -> Sync -> Choose folder',
    paneTitle: 'scout · sync',
    lines: [
      { kind: 'cmd', text: 'Export MacBook-Pro.scout.json' },
      { kind: 'tree', text: 'Quicklinks, snippets, aliases, themes', meta: 'included' },
      { kind: 'diff-add', text: 'Clipboard history, tokens, launch counts excluded' },
      { kind: 'ok', text: 'Drop in iCloud Drive or Dropbox; review every conflict before import' },
    ],
  },
]

export interface BentoFeature {
  title: string
  blurb: string
  icon: string
  cols: number
  tone?: 'tint' | 'gradient'
  visual?: 'image' | 'code' | 'capabilities' | 'deploy'
  image?: string
  imageAlt?: string
  command: string
  href: string
  codeFile?: string
  code?: string
  capabilities?: readonly string[]
  deployLines?: readonly { name: string, note: string }[]
}

export const scoutBentoFeatures: readonly BentoFeature[] = [
  {
    title: 'Apps, files, and bookmarks in one pass',
    blurb: 'Type a few letters for instant frequency-ranked apps, CamelCase initials, custom aliases, folder browsing, and browser bookmarks.',
    icon: 'i-hugeicons-search-01',
    cols: 7,
    tone: 'tint',
    visual: 'image',
    image: '/images/applications.jpg',
    imageAlt: 'Scout native application search with real Mac app icons in dark mode',
    command: 'Cmd+Space -> Cmd+1..9',
    href: '#setup',
  },
  {
    title: '40+ instant offline tools',
    blurb: 'Calculator with math chaining, color converters with live swatches, cron parsers, JWT decoders, UUID/ULID generators, chmod, CIDR, and !bangs.',
    icon: 'i-hugeicons-flash',
    cols: 5,
    visual: 'code',
    codeFile: 'instant.queries',
    code: `#215ccf              // hex, rgb, hsl, shades
24% off 189          // 143.64 (Tab chains)
100 usd to eur       // live local conversion
72 f to c            // 22.22 C
cron 0 9 * * 1       // Mondays at 09:00
chmod 755            // rwxr-xr-x
10.0.0.0/24          // 254 usable hosts
jwt eyJhbGciOi...    // header + payload decoded
base64 hello scout   // aGVsbG8gc2NvdXQ=
uuid                 // v4 copied on Enter`,
    command: 'Cmd+Y inspect detail',
    href: '#dx',
  },
  {
    title: 'GitHub, without the detour',
    blurb: 'Search public repositories, issues, and pull requests right away, or connect with your own Keychain-stored token for reviews and notifications.',
    icon: 'i-hugeicons-github',
    cols: 6,
    visual: 'image',
    image: '/images/github.jpg',
    imageAlt: 'Scout showing issues from the Stacks GitHub repository',
    command: 'GitHub tab -> Issues & PRs',
    href: '#setup',
  },
  {
    title: 'Copy. Find. Use again.',
    blurb: 'Opt-in local Clipboard History with source app filtering, URL/JSON/color previews, retention controls, and one-shortcut conversion to saved snippets.',
    icon: 'i-hugeicons-clipboard',
    cols: 6,
    visual: 'image',
    image: '/images/clipboard.jpg',
    imageAlt: 'Local Clipboard History with saved text, preview pane, and retention controls',
    command: 'Clipboard -> Cmd+S snippet',
    href: '#setup',
  },
  {
    title: 'Native macOS 26 Liquid Glass & Themes',
    blurb: 'True behind-window NSGlassEffectView translucency on macOS 26 with HUD fallback on macOS 15, eight built-in presets, and a shareable JSON theme editor.',
    icon: 'i-hugeicons-paint-board',
    cols: 5,
    visual: 'capabilities',
    capabilities: [
      'Liquid Glass',
      '8 Built-in Presets',
      'Custom Hex Tokens',
      'Reduced Transparency',
      'Font & Size Controls',
      'Per-Window Contrast',
      'Instant Dark / Light',
      'JSON Import / Export',
    ],
    command: 'Settings -> Appearance',
    href: '#setup',
  },
  {
    title: 'Pantry package manager built in',
    blurb: 'Browse apps, command-line tools, libraries, and fonts from Pantry, run installations with live logs, and open or uninstall managed packages from Scout.',
    icon: 'i-hugeicons-package',
    cols: 7,
    tone: 'gradient',
    visual: 'deploy',
    image: '/images/pantry.jpg',
    imageAlt: 'The Pantry catalog inside Scout with original package logos and package types',
    deployLines: [
      { name: 'apps', note: 'signed Mac applications' },
      { name: 'cli', note: 'developer tools on PATH' },
      { name: 'libraries', note: 'local runtimes & deps' },
      { name: 'fonts', note: 'installed in one search' },
    ],
    command: 'pantry desktop setup --yes',
    href: '#pantry',
  },
]

export const scoutLongTail: readonly { icon: string, label: string }[] = [
  { icon: 'i-hugeicons-link-01', label: 'Quicklinks with {query}' },
  { icon: 'i-hugeicons-text-font', label: 'Reusable Snippets' },
  { icon: 'i-hugeicons-calculator-01', label: 'Math & Tab Chaining' },
  { icon: 'i-hugeicons-clock-01', label: 'World Clock & Timezones' },
  { icon: 'i-hugeicons-bookmark-02', label: 'Safari, Chrome, Arc & Dia' },
  { icon: 'i-hugeicons-smile', label: 'Emoji & Symbol Grid' },
  { icon: 'i-hugeicons-layers-02', label: 'Open Window Switcher' },
  { icon: 'i-hugeicons-contact-01', label: 'Contacts Search' },
  { icon: 'i-hugeicons-calendar-03', label: 'Calendar Events' },
  { icon: 'i-hugeicons-music-note-03', label: 'Apple Music Control' },
  { icon: 'i-hugeicons-settings-01', label: 'macOS System Commands' },
  { icon: 'i-hugeicons-sparkles', label: 'Large Type (Cmd+L)' },
  { icon: 'i-hugeicons-code', label: 'Detail Inspector (Cmd+Y)' },
  { icon: 'i-hugeicons-keyboard', label: 'Global Command Hotkeys' },
  { icon: 'i-hugeicons-magic-wand-01', label: 'App Search Aliases (Cmd+E)' },
  { icon: 'i-hugeicons-share-01', label: 'macOS Services Menu' },
  { icon: 'i-hugeicons-key-01', label: 'Keychain Credentials' },
  { icon: 'i-hugeicons-chart-bar-line', label: 'Local Usage & Year Review' },
  { icon: 'i-hugeicons-folder-01', label: 'File & Folder Browser' },
  { icon: 'i-hugeicons-refresh', label: 'Single-File Mac Sync' },
]

export const localPrivacySteps: readonly { name: string, detail: string }[] = [
  { name: 'App sessions & visible time', detail: 'SQLite on this Mac' },
  { name: 'Launches & Pantry counts', detail: 'Year review ready' },
  { name: 'Search queries & URLs', detail: 'Never recorded' },
  { name: 'Clipboard text', detail: 'Opt-in & prunable' },
  { name: 'GitHub & Pantry tokens', detail: 'macOS Keychain only' },
  { name: 'Pause or clear anytime', detail: 'Settings -> Usage' },
]

export const privacyTargets: readonly { icon: string, label: string }[] = [
  { icon: 'i-hugeicons-apple', label: 'Apple Silicon' },
  { icon: 'i-hugeicons-database-02', label: 'Local SQLite' },
  { icon: 'i-hugeicons-key-01', label: 'macOS Keychain' },
  { icon: 'i-hugeicons-shield-01', label: 'Notarized DMG' },
]

export interface CorePillar {
  icon: string
  title: string
  text: string
}

export const corePillars: readonly CorePillar[] = [
  { icon: 'i-hugeicons-dashboard-speed-01', title: 'Instant focus', text: 'Press Command + Space and type immediately with virtualized sub-frame results.' },
  { icon: 'i-hugeicons-sparkles', title: 'Liquid Glass', text: 'Native macOS 26 NSGlassEffectView translucency with crisp HUD fallback on macOS 15.' },
  { icon: 'i-hugeicons-chip', title: 'Native Craft shell', text: 'Lightweight Zig and AppKit runtime instead of a bundled Chromium browser.' },
  { icon: 'i-hugeicons-lock-password', title: 'Zero telemetry', text: 'No analytics beacons, no account walls, and no background cloud syncing.' },
  { icon: 'i-hugeicons-key-01', title: 'Keychain secrets', text: 'GitHub tokens and Pantry pairing keys stay in macOS Keychain, never in SQLite.' },
  { icon: 'i-hugeicons-paint-board', title: 'Eight themes', text: 'Monochrome, Noir, Graphite, Scout Blue, Paper, Slate, Emerald, Amber, plus custom JSON.' },
  { icon: 'i-hugeicons-puzzle', title: 'Open extensions', text: 'Import and share declarative quicklink and snippet manifests without code execution.' },
  { icon: 'i-hugeicons-github', title: 'MIT open source', text: 'Built in the open with Stacks, stx, and Craft. Inspect every line or make it yours.' },
]

export const workflowShapes: readonly { icon: string, title: string, href: string }[] = [
  { icon: 'i-hugeicons-code', title: 'TypeScript & Zig devs', href: '#dx' },
  { icon: 'i-hugeicons-paint-board', title: 'Designers & color tokens', href: '#features' },
  { icon: 'i-hugeicons-github', title: 'Open-source maintainers', href: '#features' },
  { icon: 'i-hugeicons-computer-terminal-01', title: 'CLI & Pantry workflows', href: '#pantry' },
  { icon: 'i-hugeicons-keyboard', title: 'Keyboard-first writers', href: '#dx' },
  { icon: 'i-hugeicons-laptop', title: 'Multi-Mac setups', href: '#setup' },
]

export const designChoices: readonly { icon: string, name: string, href: string }[] = [
  { icon: 'i-hugeicons-chip', name: 'Native Craft vs Electron', href: '/blog/introducing-scout' },
  { icon: 'i-hugeicons-database-02', name: 'Local SQLite vs Cloud', href: '#privacy' },
  { icon: 'i-hugeicons-package', name: 'Pantry vs Manual DMGs', href: '#pantry' },
  { icon: 'i-hugeicons-sparkles', name: 'Liquid Glass vs Flat', href: '#features' },
  { icon: 'i-hugeicons-shield-01', name: 'MIT Free vs Subscriptions', href: '#setup' },
  { icon: 'i-hugeicons-file-01', name: 'File Sync vs Vendor Lock', href: '#dx' },
]

export interface FaqEntry {
  question: string
  answer: string
  command?: string
  extra?: string
  linkLabel?: string
  linkUrl?: string
}

export const scoutFaqs: readonly FaqEntry[] = [
  {
    question: 'How do I install Scout?',
    answer: 'Download the latest signed, notarized release for Apple Silicon from GitHub, open the disk image, and drag Scout into Applications. Or install it directly with Pantry in one command.',
    command: 'pantry install launchpad',
    extra: 'Launch it once and turn on Launch at login in General settings to keep it ready in your menu bar. If another app owns Command + Space, release that shortcut in its settings first.',
    linkLabel: 'Download latest macOS release',
    linkUrl: 'https://github.com/stacksjs/scout/releases/latest',
  },
  {
    question: 'How does Pantry installation work?',
    answer: 'Install Pantry separately, run the desktop setup command below, and connect inside Scout Settings using the single-use pairing code. The credential stays in macOS Keychain while Pantry handles package jobs locally.',
    command: 'pantry desktop setup --yes',
    linkLabel: 'Explore Pantry',
    linkUrl: 'https://pantry.dev',
  },
  {
    question: 'Do I need a GitHub account?',
    answer: 'Public GitHub repository, issue, and pull request search works without signing in. Add your own read-only access token in Settings for private repositories, review requests, and notifications. Scout stores tokens in macOS Keychain, never in its database.',
  },
  {
    question: 'What appearance, Liquid Glass, and shortcuts are available?',
    answer: 'Scout supports System, Light, and Dark modes, eight built-in presets, custom shareable JSON themes, and native macOS 26 Liquid Glass with HUD fallback on macOS 15. Command + Space opens search, Cmd+1 through Cmd+9 launch rows directly, Cmd+Y opens Detail, Cmd+L opens Large Type, and Escape dismisses the palette.',
  },
  {
    question: 'Is Scout free and private?',
    answer: 'Yes. Scout is free and open source under the MIT license. Usage counters and opt-in Clipboard History stay strictly on your Mac in local SQLite, and search text or clipboard contents never leave your machine.',
    linkLabel: 'Read PRIVACY.md',
    linkUrl: 'https://github.com/stacksjs/scout/blob/main/PRIVACY.md',
  },
]

export function buildScoutJsonLdScript(siteUrl: string, pageDescription: string): string {
  const payload = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${siteUrl}/#org`,
        name: 'Stacks',
        url: 'https://stacksjs.com',
      },
      {
        '@type': 'WebSite',
        '@id': `${siteUrl}/#website`,
        name: 'Scout',
        url: `${siteUrl}/`,
        publisher: { '@id': `${siteUrl}/#org` },
      },
      {
        '@type': 'SoftwareApplication',
        name: 'Scout',
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'macOS 15 or later (Apple Silicon)',
        description: pageDescription,
        url: `${siteUrl}/`,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        license: 'https://opensource.org/licenses/MIT',
        isAccessibleForFree: true,
      },
      {
        '@type': 'FAQPage',
        '@id': `${siteUrl}/#faq`,
        mainEntity: scoutFaqs.map(faq => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: { '@type': 'Answer', text: faq.extra ? `${faq.answer} ${faq.extra}` : faq.answer },
        })),
      },
    ],
  })
  return `<script type="application/ld+json">${payload}</script>`
}
