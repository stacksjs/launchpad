import { clipboardResults } from './clipboard'
import { conversionResult } from './convert'
import type { RatesState } from './convert'
import { parseDictionaryQuery } from './dictionary'
import { emojiQuery } from './emoji'
import { instantResults } from './instant'
import { idleVisible } from './result-list'
import { createResultSearch } from './search'
import { normalizeSearchText } from './search-text'
import type { Result } from './search'
import type { SearchSettings } from './search-settings'
import { webSearchResult } from './web-search'

type Search = (input: string, category?: string) => Result[]

export interface ComposeInputs {
  category: string
  query: string
  clipboardSource?: string
  /** Applications, saved commands, clipboard, installed packages, system commands and extension commands. */
  searchLocal: Search
  /** Emoji search, already weighted by the person's own use. */
  searchEmoji: Search
  files: readonly Result[]
  windows: readonly Result[]
  contacts: readonly Result[]
  events: readonly Result[]
  /** What Music has loaded, or the tracks matching the query. Both arrive already shaped by the music source. */
  music?: readonly Result[]
  /** Rows earned by a selection macOS handed over, which lead the list because they are what was asked for. */
  selection?: readonly Result[]
  /** Saved logins by title, already narrowed to the query. */
  passwords?: readonly Result[]
  /** Offline macOS dictionary definitions and spelling suggestions. */
  dictionary?: readonly Result[]
  rates: RatesState
  settings: SearchSettings
  calculate: (input: string) => string | null
  /** True while a folder is open, when the listing stands on its own and needs no query to be worth showing. */
  browsing?: boolean
  /** Current user's home directory, used for direct ~/... path quick-open. */
  home?: string
}

/** How many file matches ride along at the end of an ordinary search. The Files tab shows them all. */
export const inlineFiles = 5
/** How many clipboard matches ride along in an ordinary All search. Clipboard History shows them all. */
export const inlineClipboard = 3
/** Shorter queries match too much for Spotlight to answer quickly, so they wait for another letter. */
export const inlineFileMinimum = 3
export const fileTabMinimum = 2

/**
 * Keep only files whose name contains every word. Results from the previous keystroke may still be on screen while the next
 * search runs; narrowing them keeps what is shown correct for what is typed.
 */
export function narrowFiles(files: readonly Result[], query: string): Result[] {
  const words = normalizeSearchText(query).split(/\s+/).filter(Boolean)
  if (!words.length) return [...files]
  return files.filter((file) => {
    const name = normalizeSearchText(file.title)
    return words.every(word => name.includes(word))
  })
}

const calculatorRow = (answer: string): Result => ({ key: 'calculator', title: answer, subtitle: 'Calculator · Copy result', kind: 'calculator', content: answer })

const memoizedSearches = new WeakMap<readonly Result[], ReturnType<typeof createResultSearch>>()
function cachedListSearch(list: readonly Result[]) {
  let search = memoizedSearches.get(list)
  if (!search) {
    search = createResultSearch(list)
    memoizedSearches.set(list, search)
  }
  return search
}

/** Everything the result list can show, for the active tab and query. Pure, so the whole pipeline is testable. */
export function composeResults(input: ComposeInputs): Result[] {
  const { category, query } = input
  const text = query.trim()
  if (category === 'clipboard') return clipboardResults(input.searchLocal('', 'clipboard'), query, input.clipboardSource)
  if (category === 'emoji') return input.searchEmoji(query, 'emoji')
  if (category === 'file') return input.browsing || text.length >= fileTabMinimum ? narrowFiles(input.files, query) : []
  if (category === 'contact') return text.length >= 2 ? [...input.contacts] : []
  if (category === 'window') return text ? cachedListSearch(input.windows)(query) : [...input.windows]
  if (category === 'event') return text ? cachedListSearch(input.events)(query) : [...input.events]
  // Music answers the query itself, by searching the library, so the rows arrive already narrowed.
  if (category === 'music') return [...(input.music ?? [])]
  if (category !== 'all') return input.searchLocal(query, category)

  const emoji = emojiQuery(query)
  if (emoji !== null) return input.searchEmoji(emoji, 'emoji')

  const dictQuery = parseDictionaryQuery(query)
  if (dictQuery !== null) {
    const dictRows = [...(input.dictionary ?? [])]
    const web = webSearchResult(query, input.settings.web)
    return web ? [...dictRows, web] : dictRows
  }

  const found = input.searchLocal(query, 'all')
  if (!text) return found.filter(idleVisible)

  let clipboardCount = 0
  const boundedFound = found.filter(item => item.kind !== 'clipboard' || ++clipboardCount <= inlineClipboard)
  const answer = input.calculate(query)
  const conversion = answer === null ? conversionResult(query, input.rates) : null
  const instant = answer === null && !conversion ? instantResults(query, { home: input.home }) : []
  const lead = answer !== null ? [calculatorRow(answer)] : conversion ? [conversion] : instant
  const files = input.settings.files && text.length >= inlineFileMinimum ? narrowFiles(input.files, query).slice(0, inlineFiles) : []
  const web = webSearchResult(query, input.settings.web)
  return [...(input.selection ?? []), ...lead, ...boundedFound, ...(input.passwords ?? []), ...files, ...(web ? [web] : [])]
}

/** Only things with a stable identity earn favorites and launch counts. Paths, people, windows and events do not. */
export function isRankable(kind: string): boolean {
  return !['calculator', 'file', 'window', 'contact', 'event', 'music', 'password', 'web', 'setup', 'pantry', 'mode', 'dictionary'].includes(kind)
}

export function actionLabelFor(kind: string | undefined): string {
  if (kind === 'pantry') return 'Details'
  if (kind === 'system' || kind === 'shell' || kind === 'workflow') return 'Run'
  if (kind === 'setup') return 'Settings'
  if (kind === 'window') return 'Switch'
  if (kind === 'password') return 'Open'
  if (kind === 'music') return 'Play'
  if (kind && ['application', 'quicklink', 'github', 'web', 'file', 'contact', 'event', 'bookmark', 'mode'].includes(kind)) return 'Open'
  return 'Copy'
}

export interface SecondaryAction { reveal: boolean, copy: string }

/** Command Return reveals a file in Finder; Shift Command C copies its path, URL, email address, phone number or headword. */
export function secondaryActions(item: Pick<Result, 'kind' | 'content' | 'detail'> | undefined): SecondaryAction {
  return { reveal: item?.kind === 'file', copy: item?.kind === 'file' ? item.content : item?.kind === 'contact' || item?.kind === 'bookmark' || item?.kind === 'github' || item?.kind === 'dictionary' ? item.detail ?? '' : '' }
}

export interface FileRow { path: string, name: string, folder: string, directory: boolean }

export function fileResults(files: readonly FileRow[]): Result[] {
  return files.map(file => ({
    key: `file:${file.path}`, title: file.name, subtitle: `${file.directory ? 'Folder · ' : ''}${file.folder}`, kind: 'file', content: file.path, detail: file.path, directory: Boolean(file.directory),
  }))
}

/** Tab order. Command ] and Command [ step through it and wrap around. */
export const categoryOrder = ['all', 'application', 'file', 'quicklink', 'snippet', 'clipboard', 'emoji', 'window', 'contact', 'event', 'music', 'github', 'pantry'] as const

export function nextCategory(current: string, step: 1 | -1): string {
  const index = categoryOrder.indexOf(current as typeof categoryOrder[number])
  return categoryOrder[(Math.max(0, index) + step + categoryOrder.length) % categoryOrder.length]!
}
