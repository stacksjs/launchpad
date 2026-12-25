import type { Result } from './search'

/**
 * The palette's modes, as things you search for rather than a row of tabs.
 *
 * A tab strip has to name every mode at once, which is a lot of chrome for something used one at a time. Typing
 * "clipboard" and pressing Return is both quieter and quicker, and it leaves room for modes that are not worth a tab.
 *
 * `id` is the category the palette switches to, so nothing about how a mode works lives here.
 */
export interface Mode { id: string, title: string, subtitle: string, aliases: readonly string[] }

export const modes: readonly Mode[] = [
  { id: 'application', title: 'Search Applications', subtitle: 'Scout · Every app installed on this Mac', aliases: ['apps', 'applications', 'programs'] },
  { id: 'file', title: 'Search Files', subtitle: 'Scout · Find a file by name, or browse a folder', aliases: ['files', 'documents', 'folders', 'finder'] },
  { id: 'quicklink', title: 'Search Links', subtitle: 'Scout · Your saved quicklinks', aliases: ['links', 'quicklinks', 'bookmarks', 'urls'] },
  { id: 'snippet', title: 'Search Snippets', subtitle: 'Scout · Your saved text', aliases: ['snippets', 'text', 'templates'] },
  { id: 'clipboard', title: 'Clipboard History', subtitle: 'Scout · What you have copied', aliases: ['clipboard', 'copied', 'paste', 'history'] },
  { id: 'emoji', title: 'Search Emoji', subtitle: 'Scout · Find an emoji and copy it', aliases: ['emoji', 'emoticon', 'symbols'] },
  { id: 'window', title: 'Switch Windows', subtitle: 'Scout · Every open window, by title', aliases: ['windows', 'switch', 'open windows'] },
  { id: 'contact', title: 'Search People', subtitle: 'Scout · Your contacts', aliases: ['people', 'contacts', 'address book'] },
  { id: 'event', title: 'Search Calendar', subtitle: 'Scout · What is coming up', aliases: ['calendar', 'events', 'meetings', 'schedule'] },
  { id: 'music', title: 'Music', subtitle: 'Scout · What is playing, and your library', aliases: ['music', 'songs', 'tracks', 'library'] },
  { id: 'github', title: 'Search GitHub', subtitle: 'Scout · Repositories, issues and pull requests', aliases: ['github', 'repos', 'issues', 'pull requests'] },
  { id: 'pantry', title: 'Browse Pantry', subtitle: 'Scout · Find and install packages', aliases: ['pantry', 'packages', 'install'] },
]

const byId = new Map(modes.map(mode => [mode.id, mode]))

/** Unknown identifiers return null, so a forged result can never switch the palette into a mode that does not exist. */
export function modeById(id: string): Mode | null {
  return byId.get(id) ?? null
}

/**
 * Rows for the searchable set. They are deliberately absent from the idle list: someone who has just opened the
 * palette wants their own things, not a menu of the palette itself.
 */
const results: readonly Result[] = modes.map(mode => ({
  key: `mode:${mode.id}`,
  title: mode.title,
  subtitle: mode.subtitle,
  kind: 'mode',
  content: mode.id,
  searchAliases: mode.aliases,
}))

export function modeResults(): readonly Result[] {
  return results
}

const setupRows: readonly Result[] = [
  { key: 'setup:general', title: 'Scout Settings', subtitle: 'Settings · General, login items, and startup', kind: 'setup', content: 'general', searchAliases: ['preferences', 'settings', 'open settings'] },
  { key: 'setup:appearance', title: 'Scout Appearance & Themes', subtitle: 'Settings · Light, dark, monochrome, and custom themes', kind: 'setup', content: 'appearance', searchAliases: ['themes', 'color scheme', 'monochrome', 'noir', 'dark mode theme'] },
  { key: 'setup:shortcuts', title: 'Scout Shortcuts', subtitle: 'Settings · Global hotkeys and palette key cheatsheet', kind: 'setup', content: 'shortcuts', searchAliases: ['hotkeys', 'keybindings', 'keyboard shortcuts'] },
  { key: 'setup:updates', title: 'Check for Scout Updates', subtitle: 'Settings · Software Update and release downloads', kind: 'setup', content: 'updates', searchAliases: ['software update', 'upgrade scout', 'update scout'] },
  { key: 'setup:search', title: 'Scout Search Settings', subtitle: 'Settings · Files, bookmarks, web engine, and currencies', kind: 'setup', content: 'search', searchAliases: ['web engine', 'bookmarks settings', 'currency settings'] },
  { key: 'setup:clipboard', title: 'Scout Clipboard Settings', subtitle: 'Settings · Recording, retention, and clear history', kind: 'setup', content: 'clipboard', searchAliases: ['clipboard retention', 'clipboard preferences'] },
  { key: 'setup:github', title: 'Scout GitHub Settings', subtitle: 'Settings · Connect or disconnect your GitHub token', kind: 'setup', content: 'github', searchAliases: ['github token', 'github account', 'connect github'] },
  { key: 'setup:pantry', title: 'Scout Pantry Settings', subtitle: 'Settings · Pair Pantry Desktop and manage packages', kind: 'setup', content: 'pantry', searchAliases: ['pantry pairing', 'connect pantry', 'pantry settings'] },
  { key: 'setup:extensions', title: 'Scout Extensions', subtitle: 'Settings · Install and manage JSON command extensions', kind: 'setup', content: 'extensions', searchAliases: ['install extension', 'extension manifest', 'extensions settings'] },
  { key: 'setup:workflows', title: 'Scout Workflows', subtitle: 'Settings · Visual workflow automation editor and debugger', kind: 'setup', content: 'workflows', searchAliases: ['workflow', 'workflows', 'automation', 'visual editor'] },
  { key: 'setup:companion', title: 'Scout iOS Companion', subtitle: 'Settings · Encrypted local-network pairing and command grid', kind: 'setup', content: 'companion', searchAliases: ['ios companion', 'iphone', 'remote', 'pairing'] },
  { key: 'setup:sync', title: 'Scout Sync & Backup', subtitle: 'Settings · Export and import your setup across Macs', kind: 'setup', content: 'sync', searchAliases: ['export settings', 'import settings', 'backup scout'] },
  { key: 'setup:usage', title: 'Scout Usage Statistics & Year Review', subtitle: 'Settings · Local activity summary and Year in Review image export', kind: 'setup', content: 'usage', searchAliases: ['activity stats', 'year in review', 'year review', 'wrapped', 'usage stats'] },
  { key: 'setup:ai', title: 'Scout AI & Plan', subtitle: 'Settings · Subscription allowance, reset period, and AI privacy consent', kind: 'setup', content: 'ai', searchAliases: ['ai subscription', 'allowance', 'credits', 'plan', 'upgrade', 'billing', 'pro'] },
]

/** Searchable shortcuts directly into Scout's own Settings panes; hidden from the idle view. */
export function settingsResults(): readonly Result[] {
  return setupRows
}
