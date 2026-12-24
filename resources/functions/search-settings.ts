import { parsePreference } from './preferences'

export const webEngines = {
  duckduckgo: { name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q={query}' },
  google: { name: 'Google', template: 'https://www.google.com/search?q={query}' },
  bing: { name: 'Bing', template: 'https://www.bing.com/search?q={query}' },
  brave: { name: 'Brave Search', template: 'https://search.brave.com/search?q={query}' },
  kagi: { name: 'Kagi', template: 'https://kagi.com/search?q={query}' },
  perplexity: { name: 'Perplexity', template: 'https://www.perplexity.ai/search?q={query}' },
} as const
export type WebEngine = keyof typeof webEngines

export interface SearchSettings {
  /** Search file names on this Mac through Spotlight's index. */
  files: boolean
  /** Download daily exchange rates so currency conversions work. Off until opted in. */
  currency: boolean
  /** Engine for the final "Search the web" row, or off. */
  web: WebEngine | 'off'
  /** Paste a chosen snippet into the app that was frontmost, not only copy it. */
  paste: boolean
  /** Read bookmarks from the browsers chosen here. Read only, and off until a browser is picked. */
  bookmarks: readonly string[]
  /** List saved logins by title through the 1Password CLI. Titles and identifiers only, and off until opted in. */
  passwords: boolean
}

export const defaultSearchSettings: SearchSettings = { files: true, currency: false, web: 'duckduckgo', paste: false, bookmarks: [], passwords: false }

/** Stored as JSON text on the `search` preference. Unknown or damaged fields fall back to their defaults. */
export function readSearchSettings(value: string | undefined): SearchSettings {
  const saved = parsePreference(value)
  return {
    files: typeof saved.files === 'boolean' ? saved.files : defaultSearchSettings.files,
    currency: saved.currency === true,
    web: saved.web === 'off' || (typeof saved.web === 'string' && Object.hasOwn(webEngines, saved.web)) ? saved.web as SearchSettings['web'] : defaultSearchSettings.web,
    paste: saved.paste === true,
    bookmarks: Array.isArray(saved.bookmarks) ? saved.bookmarks.filter(value => typeof value === 'string').slice(0, 10) as string[] : defaultSearchSettings.bookmarks,
    passwords: saved.passwords === true,
  }
}
