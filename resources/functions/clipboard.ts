import type { Result } from './search'
import { normalizeSearchText } from './search-text'

/** Matches the ClipboardEntry model, which refuses longer text. */
export const maxClipboardText = 20000

/** Consecutive transient bridge timeouts tolerated before pausing background clipboard polling. */
export const maxClipboardPollFailures = 5

/** Detect transient native IPC / bridge timeouts that should back off rather than abort recording. */
export function isTransientBridgeError(reason: unknown): boolean {
  const message = reason instanceof Error ? reason.message : String(reason ?? '')
  return /timed?\s*out|timeout|temporarily unavailable|eagain|ebusy/i.test(message)
}

/** Exponential backoff for transient clipboard bridge polling timeouts (1.6s .. 16s). */
export function clipboardPollBackoffMs(failures: number): number {
  const step = Math.max(1, Math.min(8, Math.floor(failures)))
  return Math.min(16_000, 1600 * (2 ** (step - 1)))
}

/** Rewrite raw Craft bridge RPC timeouts into calm, user-readable messages without altering ordinary errors. */
export function friendlyErrorMessage(reason: unknown): string {
  const message = (reason instanceof Error ? reason.message : String(reason ?? '')).trim()
  if (!message) return 'Something went wrong. Try again.'
  if (/craft bridge timed out for\s+clipboard\//i.test(message))
    return 'Scout could not reach the macOS clipboard right now. Try again.'
  if (/craft bridge timed out/i.test(message))
    return 'Scout took too long to reach macOS. Try again.'
  return message
}

/** Classify copied text before it reaches the local API, so one bad copy never stops recording. */
export function clipboardDecision(text: string | null | undefined): 'save' | 'empty' | 'too-large' {
  if (!text || !text.trim()) return 'empty'
  return text.length > maxClipboardText ? 'too-large' : 'save'
}

/** One line, at most 100 characters, never splitting an emoji or other surrogate pair. */
export function clipboardTitle(content: string): string {
  let slice = content.trimStart().slice(0, 400)
  const last = slice.charCodeAt(slice.length - 1)
  if (last >= 0xD800 && last <= 0xDBFF) slice = slice.slice(0, -1)
  return Array.from(slice.replace(/\s+/g, ' ').trim()).slice(0, 100).join('')
}

/** Display title for result rows: appends an ellipsis when the copied text was truncated past 100 characters. */
export function clipboardDisplayTitle(item: Pick<Result, 'title' | 'content' | 'kind'>): string {
  if (item.kind !== 'clipboard' || item.title.length < 100) return item.title
  const sample = item.content.trimStart().slice(0, 450).replace(/\s+/g, ' ').trim()
  return sample.length > item.title.length ? `${item.title}…` : item.title
}

function validTime(value: unknown): number {
  const time = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number.isFinite(Number(value)) ? Number(value) : Date.parse(value) : 0
  return Number.isFinite(time) && time > 0 && time <= 8640000000000000 ? time : 0
}

/** Display and retention use the same fallback for legacy entries. */
export function clipboardCapturedAt(row: { capturedAt?: unknown, captured_at?: unknown, createdAt?: unknown, created_at?: unknown }): number {
  return validTime(row.capturedAt ?? row.captured_at) || validTime(row.createdAt ?? row.created_at)
}

/** Human-readable byte size for clipboard image and file previews. */
export function formatClipboardBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Retain copy time, including rows created before capturedAt was populated. Never use launch recency. */
export function clipboardResult(row: {
  id: number
  content: string
  capturedAt?: unknown
  captured_at?: unknown
  createdAt?: unknown
  created_at?: unknown
  sourceApp?: string
  source_app?: string
  entryType?: string
  entry_type?: string
  mediaPath?: string
  media_path?: string
  byteSize?: number
  byte_size?: number
  width?: number
  height?: number
}): Result {
  const source = row.sourceApp || row.source_app || ''
  const capturedAt = clipboardCapturedAt(row)
  const rawType = row.entryType || row.entry_type || 'text'
  const clipboardType: 'text' | 'image' | 'file' = rawType === 'image' || rawType === 'file' ? rawType : 'text'
  const mediaPath = row.mediaPath || row.media_path || ''
  const byteSize = Math.max(0, Number(row.byteSize ?? row.byte_size ?? 0) || 0)
  const width = Math.max(0, Number(row.width ?? 0) || 0)
  const height = Math.max(0, Number(row.height ?? 0) || 0)

  if (clipboardType === 'image') {
    const mediaUrl = mediaPath ? `/api/clipboard-media/${encodeURIComponent(mediaPath)}` : ''
    const dims = width > 0 && height > 0 ? `${width}×${height}` : 'PNG'
    const size = byteSize > 0 ? ` · ${formatClipboardBytes(byteSize)}` : ''
    return {
      key: `clipboard:${row.id}`,
      id: row.id,
      title: `Image · ${dims}`,
      subtitle: source ? `Image · ${clipboardSourceName(source)}${size}` : `Image${size}`,
      kind: 'clipboard',
      content: row.content,
      capturedAt,
      sourceApp: source,
      clipboardType: 'image',
      icon: mediaUrl,
      mediaUrl,
      byteSize,
      width,
      height,
    }
  }

  if (clipboardType === 'file') {
    const paths = row.content.split('\n').map(line => line.trim()).filter(Boolean)
    const first = paths[0] || row.content
    const name = first.split('/').pop() || first
    const title = paths.length > 1 ? `${name} + ${paths.length - 1} more` : name
    return {
      key: `clipboard:${row.id}`,
      id: row.id,
      title: clipboardTitle(title),
      subtitle: first,
      kind: 'clipboard',
      content: row.content,
      detail: first,
      capturedAt,
      sourceApp: source,
      clipboardType: 'file',
      byteSize,
    }
  }

  return {
    key: `clipboard:${row.id}`,
    id: row.id,
    title: clipboardTitle(row.content),
    subtitle: source ? `Clipboard · ${clipboardSourceName(source)}` : 'Saved clipboard text',
    kind: 'clipboard',
    content: row.content,
    capturedAt,
    sourceApp: source,
    clipboardType: 'text',
  }
}

const numericCollator = new Intl.Collator(undefined, { numeric: true })
const normalizedClipboardText = new WeakMap<Result, string>()
function searchableClipboardText(item: Result): string {
  let text = normalizedClipboardText.get(item)
  if (text === undefined) {
    text = normalizeSearchText(`${item.content}\n${item.sourceApp || ''}\n${item.sourceAppName || ''}\n${item.subtitle}`)
    normalizedClipboardText.set(item, text)
  }
  return text
}

const clipboardSnapshotCache = new WeakMap<readonly Result[], { sorted: Result[], queries: Map<string, Result[]> }>()

/** History is chronological even when a match is starred or has been copied many times. Search all of the text. */
export function clipboardResults(items: readonly Result[], query = '', source = 'all'): Result[] {
  let entry = clipboardSnapshotCache.get(items)
  if (!entry) {
    const sorted = items.filter(item => item.kind === 'clipboard')
      .sort((a, b) => validTime(b.capturedAt) - validTime(a.capturedAt) || (b.id ?? 0) - (a.id ?? 0) || numericCollator.compare(b.key, a.key))
    entry = { sorted, queries: new Map() }
    clipboardSnapshotCache.set(items, entry)
  }
  const normalizedQuery = normalizeSearchText(query).trim()
  if (!normalizedQuery && source === 'all') return entry.sorted
  const cacheKey = `${source}\0${normalizedQuery}`
  const cached = entry.queries.get(cacheKey)
  if (cached) {
    entry.queries.delete(cacheKey)
    entry.queries.set(cacheKey, cached)
    return cached
  }
  const words = normalizedQuery ? normalizedQuery.split(/\s+/u) : []
  const matched: Result[] = []
  for (let index = 0; index < entry.sorted.length; index++) {
    const item = entry.sorted[index]!
    if (source !== 'all' && (item.sourceApp || '') !== source) continue
    if (words.length) {
      const text = searchableClipboardText(item)
      let allFound = true
      for (let w = 0; w < words.length; w++) {
        if (!text.includes(words[w]!)) {
          allFound = false
          break
        }
      }
      if (!allFound) continue
    }
    matched.push(item)
  }
  if (entry.queries.size >= 64) entry.queries.delete(entry.queries.keys().next().value!)
  entry.queries.set(cacheKey, matched)
  return matched
}

/** Explicit local dates stay understandable without a timer constantly aging relative labels. */
export function clipboardTime(timestamp: number | undefined, now = Date.now()): string {
  if (!validTime(timestamp)) return 'Copy time unavailable'
  const copied = new Date(timestamp!)
  const today = new Date(now)
  const yesterday = new Date(now)
  yesterday.setDate(today.getDate() - 1)
  const day = copied.toDateString() === today.toDateString() ? 'Today' : copied.toDateString() === yesterday.toDateString() ? 'Yesterday' : copied.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(copied.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) })
  return `${day} · ${copied.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
}

export function clipboardSummary(content: string): string {
  let characters = 0
  let lines = 1
  for (let index = 0; index < content.length; index++) {
    const code = content.charCodeAt(index)
    characters++
    if (code >= 0xD800 && code <= 0xDBFF && index + 1 < content.length) {
      const next = content.charCodeAt(index + 1)
      if (next >= 0xDC00 && next <= 0xDFFF) index++
    }
    else if (code === 0x0D) {
      lines++
      if (index + 1 < content.length && content.charCodeAt(index + 1) === 0x0A) {
        characters++
        index++
      }
    }
    else if (code === 0x0A) {
      lines++
    }
  }
  return `${characters.toLocaleString()} ${characters === 1 ? 'character' : 'characters'} · ${lines.toLocaleString()} ${lines === 1 ? 'line' : 'lines'}`
}

/** Follow new copies at the top; keep the same entry selected while someone is reviewing older text. */
export function clipboardSelection(previous: Result | undefined, index: number, next: readonly Result[], browsing = index > 0): number {
  if (!browsing || !next.length) return 0
  const found = next.findIndex(item => item.key === previous?.key)
  return found >= 0 ? found : Math.max(0, Math.min(index, next.length - 1))
}

export function clipboardSourceName(source: string): string {
  return source ? source.split('.').pop() || source : 'Unknown source'
}

/** Resolve identities from installed app metadata; clipboard content never supplies an application path. */
export function clipboardWithSources(items: readonly Result[], now = Date.now()): Result[] {
  const apps = new Map(items.filter(item => item.kind === 'application' && item.bundleId).map(item => [item.bundleId, item]))
  return items.map((item) => {
    if (item.kind !== 'clipboard') return item
    const hasSource = Boolean(item.sourceApp)
    const app = hasSource ? apps.get(item.sourceApp) : undefined
    const sourceAppName = app?.title || clipboardSourceName(item.sourceApp || '')
    const subtitle = item.clipboardType === 'image' || item.clipboardType === 'file'
      ? item.subtitle
      : hasSource
        ? `Clipboard · ${sourceAppName}`
        : validTime(item.capturedAt)
          ? `Clipboard · ${clipboardTime(item.capturedAt, now)}`
          : 'Clipboard'
    return { ...item, sourceAppName, sourceAppPath: app?.content || '', subtitle }
  })
}

export function clipboardEntrySummary(item: Pick<Result, 'content' | 'clipboardType' | 'width' | 'height' | 'byteSize'>): string {
  if (item.clipboardType === 'image') {
    const parts: string[] = []
    if (item.width && item.height) parts.push(`${item.width}×${item.height}`)
    if (item.byteSize) parts.push(formatClipboardBytes(item.byteSize))
    parts.push('PNG')
    return parts.join(' · ')
  }
  if (item.clipboardType === 'file') {
    const paths = item.content.split('\n').map(line => line.trim()).filter(Boolean)
    const countLabel = `${paths.length} ${paths.length === 1 ? 'file' : 'files'}`
    return item.byteSize ? `${countLabel} · ${formatClipboardBytes(item.byteSize)}` : countLabel
  }
  return clipboardSummary(item.content)
}

/** Row subtitle inside Clipboard History: omits "Unknown source" noise in favor of clean content size metadata. */
export function clipboardListSubtitle(item: Pick<Result, 'capturedAt' | 'sourceApp' | 'sourceAppName' | 'content' | 'clipboardType' | 'width' | 'height' | 'byteSize'>, now = Date.now()): string {
  const time = clipboardTime(item.capturedAt, now)
  if (item.clipboardType === 'image') return `${time} · ${clipboardEntrySummary(item)}`
  if (item.clipboardType === 'file') return `${time} · ${item.content.split('\n')[0] || clipboardEntrySummary(item)}`
  if (item.sourceApp) return `${time} · ${item.sourceAppName || clipboardSourceName(item.sourceApp)}`
  return `${time} · ${clipboardSummary(item.content)}`
}

export interface ClipboardSource { id: string, title: string, path: string, count: number }
export function clipboardSources(items: readonly Result[]): ClipboardSource[] {
  const sources = new Map<string, ClipboardSource>()
  for (const item of items) {
    if (item.kind !== 'clipboard') continue
    const id = item.sourceApp || ''
    const source = sources.get(id)
    if (source) source.count++
    else sources.set(id, { id, title: item.sourceAppName || clipboardSourceName(id), path: item.sourceAppPath || '', count: 1 })
  }
  return [...sources.values()].sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
}

/** Command names have a 120 UTF-16 unit limit, which is shorter than 100 emoji. */
export function clipboardSnippetTitle(content: string): string {
  let title = ''
  for (const character of clipboardTitle(content)) {
    if (title.length + character.length > 120) break
    title += character
  }
  return title || 'Clipboard snippet'
}

/** Return a safe http/https URL when copied clipboard text is a standalone link. */
export function clipboardUrl(content: string): string | null {
  const trimmed = (content || '').trim()
  if (!trimmed || trimmed.length > 2048 || /\s/.test(trimmed)) return null
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null
  }
  catch { return null }
}

/** Return a pretty-printed JSON string when copied clipboard text is a JSON object or array. */
export function clipboardFormatJson(content: string): string | null {
  const trimmed = (content || '').trim()
  if (trimmed.length < 2 || trimmed.length > maxClipboardText) return null
  const first = trimmed[0]
  if (first !== '{' && first !== '[') return null
  try {
    const parsed = JSON.parse(trimmed)
    if (!parsed || typeof parsed !== 'object') return null
    return JSON.stringify(parsed, null, 2)
  }
  catch { return null }
}

/** Return a normalized hex color when copied clipboard text is a standalone #rgb/#rrggbb/#rrggbbaa color. */
export function clipboardColor(content: string): string | null {
  const trimmed = (content || '').trim()
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed) ? trimmed.toLowerCase() : null
}
