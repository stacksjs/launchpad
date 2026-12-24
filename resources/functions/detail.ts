import type { Result } from './search'

/**
 * A result that needs a page rather than a row. A long snippet or a saved block of text says nothing useful in one
 * line, so it earns a view of its own.
 *
 * The text is read into blocks here and rendered as blocks by the view. Markdown is never turned into HTML: content
 * reaches the palette from the clipboard, from bookmarks and from other apps, and none of it is trusted enough to
 * become markup. That also keeps the whole of this file pure and testable.
 */
export type DetailBlock =
  | { kind: 'heading', level: 1 | 2 | 3, text: string }
  | { kind: 'paragraph', text: string }
  | { kind: 'code', text: string, language: string }
  | { kind: 'list', ordered: boolean, items: readonly string[] }
  | { kind: 'quote', text: string }
  | { kind: 'image', url: string, alt: string }
  | { kind: 'rule' }

export interface Detail { title: string, subtitle: string, blocks: readonly DetailBlock[] }

/** Past this a result says more in a page than in a row. Shorter than this and the row already shows all of it. */
export const detailMinimum = 200
/** A document longer than this is read elsewhere; the palette shows its beginning. */
export const maxDetailLength = 20000
/** Enough blocks to read, few enough that one paste cannot stall the window. */
export const maxDetailBlocks = 300

/** Only public HTTPS images. Local, loopback and non-HTTPS URLs stay as plain text. */
function imageUrl(url: string): string | null {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:') return null
    const host = parsed.hostname.toLowerCase()
    if (host === 'localhost' || host.endsWith('.local') || /^127\.|^10\.|^192\.168\.|^169\.254\.|^\[?::1\]?$|^0\.0\.0\.0$/.test(host)) return null
    return parsed.href
  }
  catch { return null }
}

const headingAt = (line: string) => /^(#{1,3})\s+(.*)$/.exec(line)
const bulletAt = (line: string) => /^\s*[-*+]\s+(.*)$/.exec(line)
const numberAt = (line: string) => /^\s*\d{1,3}[.)]\s+(.*)$/.exec(line)
const imageAt = (line: string) => /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(line.trim())

/**
 * A deliberate subset of Markdown: headings, fenced code, bullet and numbered lists, quotes, rules, standalone images,
 * and paragraphs. Anything else stays as the text it already is, which is the right answer for a block of prose that
 * was never Markdown in the first place.
 */
export function parseDetail(text: string): DetailBlock[] {
  const lines = (text ?? '').slice(0, maxDetailLength).replace(/\r\n?/g, '\n').split('\n')
  const blocks: DetailBlock[] = []
  let paragraph: string[] = []
  const flush = () => {
    const joined = paragraph.join(' ').trim()
    paragraph = []
    if (joined) blocks.push({ kind: 'paragraph', text: joined })
  }
  for (let index = 0; index < lines.length && blocks.length < maxDetailBlocks; index++) {
    const line = lines[index]!
    const fence = /^```\s*([\w+#.-]*)\s*$/.exec(line.trim())
    if (fence) {
      flush()
      const body: string[] = []
      index++
      while (index < lines.length && !/^```\s*$/.test(lines[index]!.trim())) body.push(lines[index++]!)
      blocks.push({ kind: 'code', text: body.join('\n'), language: fence[1] ?? '' })
      continue
    }
    if (!line.trim()) {
      flush()
      continue
    }
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      flush()
      blocks.push({ kind: 'rule' })
      continue
    }
    const image = imageAt(line)
    const url = image ? imageUrl(image[2]!) : null
    if (image && url) {
      flush()
      blocks.push({ kind: 'image', url, alt: image[1] ?? '' })
      continue
    }
    const heading = headingAt(line)
    if (heading) {
      flush()
      const text = heading[2]!.trim()
      if (text) blocks.push({ kind: 'heading', level: heading[1]!.length as 1 | 2 | 3, text })
      continue
    }
    if (/^\s*>\s?/.test(line)) {
      flush()
      const body: string[] = []
      while (index < lines.length && /^\s*>\s?/.test(lines[index]!)) body.push(lines[index++]!.replace(/^\s*>\s?/, ''))
      index--
      const text = body.join(' ').trim()
      if (text) blocks.push({ kind: 'quote', text })
      continue
    }
    const bullet = bulletAt(line)
    const numbered = bullet ? null : numberAt(line)
    if (bullet || numbered) {
      flush()
      const ordered = Boolean(numbered)
      const items: string[] = []
      while (index < lines.length) {
        const match = ordered ? numberAt(lines[index]!) : bulletAt(lines[index]!)
        if (!match) break
        items.push(match[1]!.trim())
        index++
      }
      index--
      blocks.push({ kind: 'list', ordered, items })
      continue
    }
    paragraph.push(line.trim())
  }
  flush()
  return blocks.slice(0, maxDetailBlocks)
}

export type InlineSpan =
  | { kind: 'text', text: string }
  | { kind: 'bold', text: string }
  | { kind: 'italic', text: string }
  | { kind: 'strike', text: string }
  | { kind: 'code', text: string }
  | { kind: 'link', text: string, url: string }

function safeInlineUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null
  }
  catch { return null }
}

/** Split inline **bold**, *italic*, ~~strike~~, `code`, and safe [label](https://...) spans without ever generating raw HTML. */
export function parseInline(text: string): InlineSpan[] {
  if (!text) return []
  const spans: InlineSpan[] = []
  let last = 0
  for (const match of text.matchAll(/`([^`\n]+)`|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|\*([^*\n]+)\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)\n]+)\)/g)) {
    const start = match.index ?? 0
    if (start > last) spans.push({ kind: 'text', text: text.slice(last, start) })
    if (match[1] !== undefined) spans.push({ kind: 'code', text: match[1] })
    else if (match[2] !== undefined) spans.push({ kind: 'bold', text: match[2] })
    else if (match[3] !== undefined) spans.push({ kind: 'strike', text: match[3] })
    else if (match[4] !== undefined) spans.push({ kind: 'italic', text: match[4] })
    else if (match[5] !== undefined && match[6] !== undefined) {
      const url = safeInlineUrl(match[6])
      if (url) spans.push({ kind: 'link', text: match[5], url })
      else spans.push({ kind: 'text', text: match[0] })
    }
    last = start + match[0].length
  }
  if (last < text.length) spans.push({ kind: 'text', text: text.slice(last) })
  return spans.length ? spans : [{ kind: 'text', text }]
}

/** Detect Markdown task-list prefixes (`[x] Done`, `[ ] Todo`) for checklist rendering. */
export function parseTaskItem(item: string): { checked: boolean | null, text: string } {
  const match = /^\[([ xX])\]\s+([\s\S]+)$/.exec(item)
  if (!match) return { checked: null, text: item }
  return { checked: match[1]!.toLowerCase() === 'x', text: match[2]! }
}

/** Concise document stats shown in the Detail header. */
export function detailStats(text: string): string {
  const trimmed = (text ?? '').trim()
  if (!trimmed) return ''
  const chars = Array.from(trimmed).length
  const words = trimmed.split(/\s+/).filter(Boolean).length
  const mins = Math.max(1, Math.round(words / 220))
  return `${chars.toLocaleString()} chars · ${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}${words >= 150 ? ` · ~${mins} min read` : ''}`
}

/** Every heading, so the view can offer them as places to jump to. */
export function detailOutline(blocks: readonly DetailBlock[]): { index: number, text: string, level: number }[] {
  return blocks.flatMap((block, index) => block.kind === 'heading' ? [{ index, text: block.text, level: block.level }] : [])
}

/**
 * The page a result earns, or null when its row already says everything. Only what the palette itself holds is read:
 * a file is opened by its own application rather than previewed here.
 */
export function detailFor(result: Pick<Result, 'kind' | 'title' | 'subtitle' | 'content'> | undefined): Detail | null {
  if (!result) return null
  const text = (result.content ?? '').trim()
  if (result.kind === 'calculator') {
    if (!text.includes('\n') && text.length < 64) return null
    const looksJson = (text.startsWith('{') && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'))
    const blocks: DetailBlock[] = looksJson
      ? [{ kind: 'code', text: text.slice(0, maxDetailLength), language: 'json' }]
      : parseDetail(text)
    return { title: result.title, subtitle: result.subtitle, blocks }
  }
  if (result.kind === 'dictionary') {
    if (text.length < 48) return null
    return { title: result.title, subtitle: result.subtitle, blocks: parseDetail(text) }
  }
  if (result.kind !== 'clipboard' && result.kind !== 'snippet') return null
  if (text.length < detailMinimum) return null
  return { title: result.title, subtitle: result.subtitle, blocks: parseDetail(text) }
}
