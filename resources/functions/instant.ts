import type { Result } from './search'

export interface InstantOptions {
  home?: string
  now?: () => number
  uuid?: () => string
}

const knownTlds = new Set([
  'ai', 'ca', 'ch', 'cloud', 'co', 'codes', 'com', 'de', 'design', 'dev', 'edu', 'eu', 'fm',
  'fr', 'gg', 'gov', 'info', 'io', 'jp', 'ly', 'me', 'net', 'new', 'nl', 'org', 'page', 'sh',
  'site', 'so', 'tech', 'to', 'tools', 'tv', 'uk', 'us', 'xyz',
])

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)))
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map(v => clampByte(v).toString(16).padStart(2, '0')).join('')}`
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const delta = max - min
  const l = (max + min) / 2
  let h = 0
  let s = 0
  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1))
    if (max === rn) h = 60 * (((gn - bn) / delta) % 6)
    else if (max === gn) h = 60 * ((bn - rn) / delta + 2)
    else h = 60 * ((rn - gn) / delta + 4)
  }
  if (h < 0) h += 360
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)]
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sn = Math.max(0, Math.min(100, s)) / 100
  const ln = Math.max(0, Math.min(100, l)) / 100
  const hn = ((h % 360) + 360) % 360
  const c = (1 - Math.abs(2 * ln - 1)) * sn
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1))
  const m = ln - c / 2
  const [r, g, b] = hn < 60 ? [c, x, 0]
    : hn < 120 ? [x, c, 0]
      : hn < 180 ? [0, c, x]
        : hn < 240 ? [0, x, c]
          : hn < 300 ? [x, 0, c]
            : [c, 0, x]
  return [clampByte((r + m) * 255), clampByte((g + m) * 255), clampByte((b + m) * 255)]
}

/** Parse #rgb, #rrggbb, rgb(r,g,b), or hsl(h,s%,l%) into live-swatch color conversion rows. */
export function colorResults(raw: string): Result[] {
  const text = raw.trim()
  if (!text || text.length > 48) return []
  let source: 'hex' | 'rgb' | 'hsl' | null = null
  let r = 0
  let g = 0
  let b = 0

  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text)
  if (hex) {
    source = 'hex'
    const digits = hex[1]!.length === 3 ? hex[1]!.split('').map(c => c + c).join('') : hex[1]!
    r = Number.parseInt(digits.slice(0, 2), 16)
    g = Number.parseInt(digits.slice(2, 4), 16)
    b = Number.parseInt(digits.slice(4, 6), 16)
  }
  else {
    const rgb = /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*\)$/i.exec(text)
    if (rgb) {
      r = Number(rgb[1])
      g = Number(rgb[2])
      b = Number(rgb[3])
      if (r > 255 || g > 255 || b > 255) return []
      source = 'rgb'
    }
    else {
      const hsl = /^hsla?\(\s*(-?\d{1,3})\s*[,\s]\s*(\d{1,3})%?\s*[,\s]\s*(\d{1,3})%?\s*\)$/i.exec(text)
      if (hsl) {
        const h = Number(hsl[1])
        const s = Number(hsl[2])
        const l = Number(hsl[3])
        if (s > 100 || l > 100) return []
        ;[r, g, b] = hslToRgb(h, s, l)
        source = 'hsl'
      }
    }
  }
  if (!source) return []
  const hexValue = rgbToHex(r, g, b)
  const rgbValue = `rgb(${r}, ${g}, ${b})`
  const [h, s, l] = rgbToHsl(r, g, b)
  const hslValue = `hsl(${h}, ${s}%, ${l}%)`
  const entries: { key: string, value: string, label: string }[] = source === 'hex'
    ? [{ key: 'rgb', value: rgbValue, label: 'RGB' }, { key: 'hsl', value: hslValue, label: 'HSL' }]
    : source === 'rgb'
      ? [{ key: 'hex', value: hexValue, label: 'HEX' }, { key: 'hsl', value: hslValue, label: 'HSL' }]
      : [{ key: 'hex', value: hexValue, label: 'HEX' }, { key: 'rgb', value: rgbValue, label: 'RGB' }]
  return entries.map(entry => ({
    key: `color:${entry.key}:${hexValue}`,
    title: entry.value,
    subtitle: `Color · ${entry.label} (${hexValue}) · Copy result`,
    kind: 'calculator',
    content: entry.value,
    color: hexValue,
  }))
}

const baseTargets: Record<string, { radix: number, prefix: string, label: string }> = {
  hex: { radix: 16, prefix: '0x', label: 'Hexadecimal' },
  hexadecimal: { radix: 16, prefix: '0x', label: 'Hexadecimal' },
  bin: { radix: 2, prefix: '0b', label: 'Binary' },
  binary: { radix: 2, prefix: '0b', label: 'Binary' },
  oct: { radix: 8, prefix: '0o', label: 'Octal' },
  octal: { radix: 8, prefix: '0o', label: 'Octal' },
  dec: { radix: 10, prefix: '', label: 'Decimal' },
  decimal: { radix: 10, prefix: '', label: 'Decimal' },
}

/** Convert integer literals across decimal, hexadecimal, binary, and octal bases. */
export function baseConversionResult(raw: string): Result | null {
  const match = /^\s*(0x[0-9a-f]+|0b[01]+|0o[0-7]+|\d+)\s*(?:\s(?:in|to|as)\s|=|->|→)\s*(hex(?:adecimal)?|bin(?:ary)?|oct(?:al)?|dec(?:imal)?)\s*$/i.exec(raw)
  if (!match) return null
  const literal = match[1]!.toLowerCase()
  const target = baseTargets[match[2]!.toLowerCase()]
  if (!target) return null
  const value = literal.startsWith('0x') ? Number.parseInt(literal.slice(2), 16)
    : literal.startsWith('0b') ? Number.parseInt(literal.slice(2), 2)
      : literal.startsWith('0o') ? Number.parseInt(literal.slice(2), 8)
        : Number.parseInt(literal, 10)
  if (!Number.isSafeInteger(value) || value < 0) return null
  const formatted = `${target.prefix}${value.toString(target.radix)}`
  return {
    key: `base:${literal}:${target.radix}`,
    title: `${match[1]} = ${formatted}`,
    subtitle: `Base conversion · ${target.label} · Copy result`,
    kind: 'calculator',
    content: formatted,
  }
}

/** Decode 10-digit (seconds) or 13-digit (milliseconds) Unix timestamps, or generate UUID / current timestamp. */
export function utilityResults(raw: string, options: InstantOptions = {}): Result[] {
  const text = raw.trim()
  if (!text || text.length > 40) return []
  const lower = text.toLocaleLowerCase()
  const now = options.now ?? Date.now
  const uuid = options.uuid ?? (() => crypto.randomUUID())

  if (lower === 'uuid') {
    const generated = uuid()
    return [{ key: 'instant:uuid', title: generated, subtitle: 'UUID v4 · Copy generated identifier', kind: 'calculator', content: generated }]
  }
  if (lower === 'timestamp' || lower === 'unix time' || lower === 'epoch') {
    const ms = now()
    const seconds = String(Math.floor(ms / 1000))
    const iso = new Date(ms).toISOString()
    return [
      { key: 'instant:epoch', title: seconds, subtitle: 'Unix timestamp (seconds) · Copy result', kind: 'calculator', content: seconds },
      { key: 'instant:iso', title: iso, subtitle: 'ISO 8601 UTC · Copy result', kind: 'calculator', content: iso },
    ]
  }
  if (/^\d{10}$/.test(text) || /^\d{13}$/.test(text)) {
    const ms = text.length === 10 ? Number(text) * 1000 : Number(text)
    if (!Number.isFinite(ms)) return []
    const date = new Date(ms)
    if (Number.isNaN(date.getTime())) return []
    const iso = date.toISOString()
    const local = date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' })
    return [{
      key: `instant:ts:${text}`,
      title: local,
      subtitle: `Unix ${text.length === 10 ? 'seconds' : 'ms'} · ${iso} · Copy ISO`,
      kind: 'calculator',
      content: iso,
    }]
  }
  return []
}

/** Recognize a direct URL, localhost address, or clean domain name so Enter opens it instead of searching the web. */
export function directUrlResult(raw: string): Result | null {
  const text = raw.trim()
  if (!text || text.length > 2000 || /\s/.test(text)) return null
  let href = ''
  if (/^https?:\/\//i.test(text)) {
    try {
      const parsed = new URL(text)
      if (!parsed.hostname) return null
      href = parsed.href
    }
    catch { return null }
  }
  else if (/^localhost(?::\d{1,5})?(?:\/[^\s]*)?$/i.test(text)) {
    try { href = new URL(`http://${text}`).href }
    catch { return null }
  }
  else {
    const domain = /^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)(?::\d{1,5})?(\/[^\s]*)?$/i.exec(text)
    if (!domain) return null
    const host = domain[1]!.toLowerCase()
    const tld = host.split('.').pop() || ''
    if (!knownTlds.has(tld)) return null
    try { href = new URL(`https://${text}`).href }
    catch { return null }
  }
  const display = text.length > 80 ? `${text.slice(0, 80)}…` : text
  return {
    key: `direct:url:${href}`,
    title: `Open ${display}`,
    subtitle: `${href.replace(/^https?:\/\//, '')} · Opens directly in your browser`,
    kind: 'quicklink',
    content: href,
  }
}

/** Recognize ~/... or absolute macOS paths so users can jump straight to a folder or file. */
export function directPathResult(raw: string, home = ''): Result | null {
  const text = raw.trim()
  if (!text || text.length > 1024 || /[\r\n\0]/.test(text)) return null
  if (!text.startsWith('~/') && text !== '~' && !/^\/(?:Applications|Users|Volumes|System|Library|tmp|var|etc|opt)(?:\/|$)/.test(text)) return null
  const normalizedHome = home.replace(/\/+$/, '')
  if ((text === '~' || text.startsWith('~/')) && !normalizedHome) return null
  const resolved = text === '~' ? normalizedHome : text.startsWith('~/') ? `${normalizedHome}${text.slice(1)}` : text.replace(/\/+$/, '') || '/'
  const isDirectory = text === '~' || text.endsWith('/') || !/\.[a-z0-9]{1,8}$/i.test(resolved.split('/').pop() || '')
  return {
    key: `direct:path:${resolved}`,
    title: text,
    subtitle: isDirectory ? 'Path · Open in Finder or press Tab to browse' : 'Path · Open file',
    kind: 'file',
    content: resolved,
    detail: resolved,
    directory: isDirectory && Boolean(normalizedHome) && (resolved === normalizedHome || resolved.startsWith(`${normalizedHome}/`)),
  }
}

/** Instant answers evaluated locally on every query before web fallback: colors, bases, timestamps, UUIDs, URLs, and paths. */
export function instantResults(query: string, options: InstantOptions = {}): Result[] {
  const colors = colorResults(query)
  if (colors.length) return colors
  const base = baseConversionResult(query)
  if (base) return [base]
  const util = utilityResults(query, options)
  if (util.length) return util
  const url = directUrlResult(query)
  if (url) return [url]
  const path = directPathResult(query, options.home)
  if (path) return [path]
  return []
}
