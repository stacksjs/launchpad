import { normalizeSearchText, parseApplicationAliases } from './search-text'

export interface Result {
  key: string
  title: string
  subtitle: string
  kind: string
  content: string
  alias?: string
  aliases?: string
  searchAliases?: readonly string[]
  searchText?: string
  id?: number
  favorite?: boolean
  launches?: number
  lastUsed?: number
  /** When clipboard text was captured, independent of when it was used. */
  capturedAt?: number
  sourceApp?: string
  sourceAppName?: string
  sourceAppPath?: string
  bundleId?: string
  package?: import('ts-pantry/catalog').PackageCatalogEntry
  installedVersion?: string
  icon?: string
  /** What a secondary Copy takes: a file path, an email address or a phone number. */
  detail?: string
  /** True for a folder, which is stepped into rather than opened. */
  directory?: boolean
  /** Hex color shown as a live swatch inside the row icon tile for color utility results. */
  color?: string
  /** Clipboard entry payload kind (`text`, `image`, or `file`). */
  clipboardType?: 'text' | 'image' | 'file'
  /** Local image preview URL for image clipboard entries. */
  mediaUrl?: string
  /** Media/file byte size for rich clipboard entries. */
  byteSize?: number
  /** Image pixel dimensions for image clipboard entries. */
  width?: number
  height?: number
  /** Whether a saved shell command requires explicit confirmation before running. */
  confirm?: boolean
  /** Output behavior for saved shell commands (`show`, `copy`, or `silent`). */
  outputMode?: 'show' | 'copy' | 'silent'
  /** Per-snippet inline expansion keyword (without shared prefix/suffix). */
  expandKeyword?: string
  /** Per-snippet inline auto-expansion opt-in (off by default). */
  autoExpand?: boolean
}

const titleCollator = new Intl.Collator()
const nonAscii = /[^\x00-\x7F]/
const splitWords = (value: string) => value.split(/[^\p{L}\p{N}+#]+/u).filter(Boolean)
function splitCamel(value: string): string {
  return value
    .replace(/([\p{Ll}\p{N}])([\p{Lu}])/gu, '$1 $2')
    .replace(/([\p{Lu}]+)([\p{Lu}][\p{Ll}])/gu, '$1 $2')
}

function prepareField(value: string) {
  const text = normalizeSearchText(value)
  const camel = normalizeSearchText(splitCamel(value))
  const parts = camel.split(/[\s._/-]+/).filter(Boolean)
  let initials = ''
  for (let index = 0; index < parts.length; index++) initials += parts[index]![0] || ''
  return { text, compact: text.replace(/[\s._-]+/gu, ''), parts, tokens: splitWords(camel), initials }
}
type SearchField = ReturnType<typeof prepareField>

/** A bounded cache belongs to one data snapshot, so edits naturally invalidate it. */
export function cacheResultQueries(search: (input: string, category: string) => Result[], capacity = 64) {
  const cache = new Map<string, Result[]>()
  return (input: string, category = 'all'): Result[] => {
    const trimmed = input.trim()
    const lowered = nonAscii.test(trimmed) ? trimmed.toLocaleLowerCase() : trimmed.toLowerCase()
    const key = `${category}\0${lowered}`
    const previous = cache.get(key)
    if (previous) {
      cache.delete(key)
      cache.set(key, previous)
      return previous
    }
    const result = search(input, category)
    if (cache.size >= capacity) cache.delete(cache.keys().next().value!)
    cache.set(key, result)
    return result
  }
}

/** Prepare an immutable result snapshot once. Optional keys select SDK catalog candidates. */
export function createResultSearch(items: readonly Result[]) {
  const prepared = items.map((item) => {
    const title = prepareField(item.title)
    const rawAliases: string[] = []
    if (item.alias) rawAliases.push(item.alias)
    if (item.searchAliases) rawAliases.push(...item.searchAliases)
    if (item.kind === 'application' && item.aliases) rawAliases.push(...parseApplicationAliases(item.aliases))
    let aliases: SearchField[] = []
    if (rawAliases.length) {
      const seen = new Set<string>()
      aliases = []
      for (let index = 0; index < rawAliases.length; index++) {
        const raw = rawAliases[index]!
        const folded = normalizeSearchText(raw)
        if (!folded || seen.has(folded)) continue
        seen.add(folded)
        aliases.push(prepareField(raw))
      }
    }
    return {
      item,
      title,
      aliases,
      fields: aliases.length ? [title, ...aliases] : [title],
      versionless: withoutVersion(title.text),
      description: item.searchText ? splitWords(normalizeSearchText(item.searchText)) : [],
      order: 0,
    }
  })
  // Explicit favorites lead each relevance tier. Frequency is never capped; recency breaks frequency ties.
  const compare = (a: typeof prepared[number], b: typeof prepared[number]) => Number(Boolean(b.item.favorite)) - Number(Boolean(a.item.favorite)) || (b.item.launches ?? 0) - (a.item.launches ?? 0) || (b.item.lastUsed ?? 0) - (a.item.lastUsed ?? 0) || Number(b.item.kind === 'application') - Number(a.item.kind === 'application') || titleCollator.compare(a.item.title, b.item.title)
  const ordered = prepared.slice().sort(compare)
  for (let index = 1; index < ordered.length; index++) ordered[index]!.order = ordered[index - 1]!.order + (compare(ordered[index - 1]!, ordered[index]!) === 0 ? 0 : 1)
  const byKey = new Map<string, typeof prepared[number]>()
  const byCategory = new Map<string, typeof prepared>()
  for (let index = 0; index < ordered.length; index++) {
    const entry = ordered[index]!
    byKey.set(entry.item.key, entry)
    let bucket = byCategory.get(entry.item.kind)
    if (!bucket) {
      bucket = []
      byCategory.set(entry.item.kind, bucket)
    }
    bucket.push(entry)
  }
  const defaults = new Map<string, Result[]>()
  const search = (input: string, category = 'all', keys?: readonly string[]): Result[] => {
    const query = normalizeSearchText(input.trim())
    if (!query && !keys) {
      let cachedDefault = defaults.get(category)
      if (!cachedDefault) {
        const list = category === 'all' ? ordered : (byCategory.get(category) ?? [])
        cachedDefault = list.map(entry => entry.item)
        defaults.set(category, cachedDefault)
      }
      return cachedDefault
    }
    const queryWords = splitWords(query)
    const compactQuery = query.replace(/\s+/gu, '')
    const appQuery = query.endsWith('.app') ? query.slice(0, -4).trimEnd() : query
    const appWords = appQuery === query ? queryWords : splitWords(appQuery)
    const appCompact = appQuery.replace(/[\s._-]+/gu, '')
    let candidates: typeof prepared
    if (keys) {
      candidates = []
      for (let index = 0; index < keys.length; index++) {
        const entry = byKey.get(keys[index]!)
        if (entry && (category === 'all' || entry.item.kind === category)) candidates.push(entry)
      }
    }
    else {
      candidates = category === 'all' ? prepared : (byCategory.get(category) ?? [])
    }
    const matches: { item: Result, relevance: number, distance: number, order: number }[] = []
    let fuzzyPool: { entry: typeof prepared[number], compact: string }[] | null = query ? [] : null
    let hasIdentityMatch = false
    for (let index = 0; index < candidates.length; index++) {
      const entry = candidates[index]!
      const { item, title, aliases, fields, versionless, description, order } = entry
      let relevance = 0
      let distance = 0
      if (query) {
        const argument = (item.kind === 'quicklink' || item.kind === 'shell') ? quicklinkArgument({ ...item, content: item.kind === 'shell' ? item.content.replace(/\{arg\}/g, '{query}') : item.content }, input) : null
        const application = item.kind === 'application'
        const term = argument === null ? (application ? appQuery : query) : normalizeSearchText(item.alias || item.title)
        const words = argument === null ? (application ? appWords : queryWords) : splitWords(term)
        const compact = argument === null ? (application ? appCompact : compactQuery) : term.replace(/\s+/g, '')
        if (!term) continue
        let abbreviation: number | null = null
        if (title.text === term || versionless === term || (application && title.compact === compact)) relevance = 6
        else if (aliases.some(alias => alias.text === term || (application && alias.compact === compact))) relevance = 5
        else if (title.text.startsWith(term) || title.parts.some(word => word.startsWith(term))) relevance = 4
        else if (application && (abbreviation = fuzzyDistance(title, compact)) !== null && abbreviation <= 2) {
          relevance = 4
          distance = abbreviation
        }
        else if (aliases.some(alias => alias.text.startsWith(term))) relevance = 3
        else if (fields.some(field => field.text.includes(term)) || (words.length > 0 && words.every(word => fields.some(field => field.tokens.some(token => token.startsWith(word)))))) relevance = 2
        else {
          // Non-Pantry results (bookmarks, 1Password, calendar, contacts, music) carry searchable metadata in searchText;
          // Pantry descriptions remain scoped to the Pantry category so package prose never pollutes All search.
          const descriptionMatch = (category === 'pantry' || item.kind !== 'pantry') && description.length > 0 && words.length > 0 && words.every(word => fields.some(field => field.tokens.some(token => token.startsWith(word))) || description.some(token => token.startsWith(word)))
          if (!descriptionMatch) {
            // Defer fuzzy fallback: whenever any literal identity match exists, weak fuzzy matches are discarded.
            if (!hasIdentityMatch && fuzzyPool) fuzzyPool.push({ entry, compact })
            continue
          }
        }
        // In All search, clipboard history is secondary to named applications and commands so copied text never outranks an app name match.
        if (category === 'all' && item.kind === 'clipboard' && relevance > 2) relevance = 2
        if (relevance >= 2) {
          hasIdentityMatch = true
          fuzzyPool = null
        }
      }
      matches.push({ item, relevance, distance, order })
    }
    if (!hasIdentityMatch && fuzzyPool && fuzzyPool.length) {
      for (let index = 0; index < fuzzyPool.length; index++) {
        const { entry, compact } = fuzzyPool[index]!
        let best = Infinity
        for (let f = 0; f < entry.fields.length; f++) {
          const dist = fuzzyDistance(entry.fields[f]!, compact)
          if (dist !== null && dist < best) best = dist
        }
        if (best < Infinity) matches.push({ item: entry.item, relevance: 1, distance: best, order: entry.order })
      }
    }
    matches.sort((a, b) => b.relevance - a.relevance || a.distance - b.distance || a.order - b.order)
    const out = new Array<Result>(matches.length)
    for (let index = 0; index < matches.length; index++) out[index] = matches[index]!.item
    return out
  }
  const cached = cacheResultQueries(search)
  return (input: string, category = 'all', keys?: readonly string[]) => keys ? search(input, category, keys) : cached(input, category)
}

export function rankResults(items: Result[], input: string, category = 'all'): Result[] {
  return createResultSearch(items)(input, category)
}

function withoutVersion(title: string): string {
  let end = title.length
  if (title.at(-1)! < '0' || title.at(-1)! > '9') return title
  while (end > 0 && ((title[end - 1]! >= '0' && title[end - 1]! <= '9') || title[end - 1] === '.')) end--
  return title.slice(0, end).trimEnd()
}

function fuzzyDistance(field: SearchField, term: string): number | null {
  if (term.length < 2) return null
  const words = field.parts
  const initials = field.initials
  if (initials === term) return 0
  const prefix = initials.slice(0, -1)
  if (words.length > 1 && term.length > prefix.length && term.startsWith(prefix) && words.at(-1)!.startsWith(term.slice(prefix.length))) return 0
  let best: number | null = null
  for (const part of [field.text, ...words]) {
    let position = -1
    let first = -1
    let gaps = 0
    let complete = true
    for (const char of term) {
      const next = part.indexOf(char, position + 1)
      if (next < 0) {
        complete = false
        break
      }
      if (first < 0) first = next
      else gaps += next - position - 1
      position = next
    }
    if (complete && first <= 2 && gaps <= Math.max(2, Math.floor(term.length * 0.75))) best = Math.min(best ?? Infinity, gaps + first)
  }
  return best
}

export function quicklinkArgument(item: Result, input: string): string | null {
  if (item.kind !== 'quicklink' && item.kind !== 'shell' && item.kind !== 'workflow') return null
  const value = input.trim()
  const triggers = ([item.alias, item.title].filter(Boolean) as string[]).sort((a, b) => b.length - a.length)
  for (const trigger of triggers) {
    const target = normalizeSearchText(trigger.trim()).replace(/\s+/gu, ' ')
    for (const boundary of value.matchAll(/\s+/gu)) {
      const prefix = normalizeSearchText(value.slice(0, boundary.index)).replace(/\s+/gu, ' ')
      if (prefix === target) return value.slice(boundary.index + boundary[0].length).trim()
      if (prefix.length > target.length) break
    }
  }
  return null
}

export function quicklinkUrl(template: string, query: string): string {
  const value = template.replaceAll('{query}', encodeURIComponent(query))
  let url: URL
  try { url = new URL(value) }
  catch { throw new Error('Enter a full http or https address for the quicklink, such as https://example.com/?q={query}.') }
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Quicklinks must use an http or https URL.')
  return url.href
}
