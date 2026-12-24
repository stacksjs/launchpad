import type { Result } from './search'

export interface InstantOptions {
  home?: string
  now?: () => number
  uuid?: () => string
  randomInt?: (min: number, max: number) => number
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

/** Parse #rgb, #rrggbb, #rrggbbaa, rgb(r,g,b), or hsl(h,s%,l%) into live-swatch color conversion rows. */
export function colorResults(raw: string): Result[] {
  const text = raw.trim()
  if (!text || text.length > 48) return []
  let source: 'hex' | 'rgb' | 'hsl' | null = null
  let r = 0
  let g = 0
  let b = 0
  let alpha: number | null = null

  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(text)
  if (hex) {
    source = 'hex'
    const rawHex = hex[1]!
    const digits = rawHex.length === 3 ? rawHex.split('').map(c => c + c).join('') : rawHex
    r = Number.parseInt(digits.slice(0, 2), 16)
    g = Number.parseInt(digits.slice(2, 4), 16)
    b = Number.parseInt(digits.slice(4, 6), 16)
    if (digits.length === 8) alpha = Math.round((Number.parseInt(digits.slice(6, 8), 16) / 255) * 1000) / 1000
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
  const swatchValue = alpha !== null ? text.toLowerCase() : hexValue
  const rgbValue = alpha !== null ? `rgba(${r}, ${g}, ${b}, ${alpha})` : `rgb(${r}, ${g}, ${b})`
  const [h, s, l] = rgbToHsl(r, g, b)
  const hslValue = alpha !== null ? `hsla(${h}, ${s}%, ${l}%, ${alpha})` : `hsl(${h}, ${s}%, ${l}%)`
  const entries: { key: string, value: string, label: string }[] = source === 'hex'
    ? [{ key: 'rgb', value: rgbValue, label: alpha !== null ? 'RGBA' : 'RGB' }, { key: 'hsl', value: hslValue, label: alpha !== null ? 'HSLA' : 'HSL' }]
    : source === 'rgb'
      ? [{ key: 'hex', value: hexValue, label: 'HEX' }, { key: 'hsl', value: hslValue, label: 'HSL' }]
      : [{ key: 'hex', value: hexValue, label: 'HEX' }, { key: 'rgb', value: rgbValue, label: 'RGB' }]
  return entries.map(entry => ({
    key: `color:${entry.key}:${swatchValue}`,
    title: entry.value,
    subtitle: `Color · ${entry.label} (${swatchValue}) · Copy result`,
    kind: 'calculator',
    content: entry.value,
    color: swatchValue,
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

function cryptoRandomInt(min: number, max: number): number {
  const span = max - min + 1
  if (span <= 1) return min
  const buf = new Uint32Array(1)
  const limit = Math.floor(0x1_0000_0000 / span) * span
  while (true) {
    crypto.getRandomValues(buf)
    if (buf[0]! < limit) return min + (buf[0]! % span)
  }
}

const worldTimeZones: Record<string, { zone: string, label: string }> = {
  utc: { zone: 'UTC', label: 'UTC' },
  gmt: { zone: 'Etc/GMT', label: 'GMT' },
  pst: { zone: 'America/Los_Angeles', label: 'Pacific Time' },
  pdt: { zone: 'America/Los_Angeles', label: 'Pacific Time' },
  mst: { zone: 'America/Denver', label: 'Mountain Time' },
  cst: { zone: 'America/Chicago', label: 'Central Time' },
  est: { zone: 'America/New_York', label: 'Eastern Time' },
  edt: { zone: 'America/New_York', label: 'Eastern Time' },
  cet: { zone: 'Europe/Berlin', label: 'Central European Time' },
  ist: { zone: 'Asia/Kolkata', label: 'India Standard Time' },
  jst: { zone: 'Asia/Tokyo', label: 'Japan Standard Time' },
  aest: { zone: 'Australia/Sydney', label: 'Sydney' },
  sf: { zone: 'America/Los_Angeles', label: 'San Francisco' },
  'san francisco': { zone: 'America/Los_Angeles', label: 'San Francisco' },
  la: { zone: 'America/Los_Angeles', label: 'Los Angeles' },
  'los angeles': { zone: 'America/Los_Angeles', label: 'Los Angeles' },
  seattle: { zone: 'America/Los_Angeles', label: 'Seattle' },
  vancouver: { zone: 'America/Vancouver', label: 'Vancouver' },
  austin: { zone: 'America/Chicago', label: 'Austin' },
  chicago: { zone: 'America/Chicago', label: 'Chicago' },
  'mexico city': { zone: 'America/Mexico_City', label: 'Mexico City' },
  nyc: { zone: 'America/New_York', label: 'New York' },
  'new york': { zone: 'America/New_York', label: 'New York' },
  toronto: { zone: 'America/Toronto', label: 'Toronto' },
  'sao paulo': { zone: 'America/Sao_Paulo', label: 'São Paulo' },
  london: { zone: 'Europe/London', label: 'London' },
  dublin: { zone: 'Europe/Dublin', label: 'Dublin' },
  paris: { zone: 'Europe/Paris', label: 'Paris' },
  amsterdam: { zone: 'Europe/Amsterdam', label: 'Amsterdam' },
  berlin: { zone: 'Europe/Berlin', label: 'Berlin' },
  zurich: { zone: 'Europe/Zurich', label: 'Zurich' },
  dubai: { zone: 'Asia/Dubai', label: 'Dubai' },
  mumbai: { zone: 'Asia/Kolkata', label: 'Mumbai' },
  india: { zone: 'Asia/Kolkata', label: 'India' },
  bangkok: { zone: 'Asia/Bangkok', label: 'Bangkok' },
  singapore: { zone: 'Asia/Singapore', label: 'Singapore' },
  'hong kong': { zone: 'Asia/Hong_Kong', label: 'Hong Kong' },
  seoul: { zone: 'Asia/Seoul', label: 'Seoul' },
  tokyo: { zone: 'Asia/Tokyo', label: 'Tokyo' },
  sydney: { zone: 'Australia/Sydney', label: 'Sydney' },
  auckland: { zone: 'Pacific/Auckland', label: 'Auckland' },
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

function decodeUtf8Base64(input: string): string | null {
  try {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/')
    const binary = atob(normalized)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  }
  catch { return null }
}

const bangEngines: Record<string, { name: string, template: string }> = {
  g: { name: 'Google', template: 'https://www.google.com/search?q={query}' },
  d: { name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q={query}' },
  gh: { name: 'GitHub', template: 'https://github.com/search?q={query}' },
  yt: { name: 'YouTube', template: 'https://www.youtube.com/results?search_query={query}' },
  w: { name: 'Wikipedia', template: 'https://en.wikipedia.org/w/index.php?search={query}' },
  mdn: { name: 'MDN Web Docs', template: 'https://developer.mozilla.org/en-US/search?q={query}' },
  npm: { name: 'npm', template: 'https://www.npmjs.com/search?q={query}' },
  px: { name: 'Perplexity', template: 'https://www.perplexity.ai/search?q={query}' },
  r: { name: 'Reddit', template: 'https://www.reddit.com/search/?q={query}' },
  so: { name: 'Stack Overflow', template: 'https://stackoverflow.com/search?q={query}' },
  maps: { name: 'Google Maps', template: 'https://www.google.com/maps/search/{query}' },
  a: { name: 'Amazon', template: 'https://www.amazon.com/s?k={query}' },
}

/** Fast !bang web searches (!g, !gh, !yt, !w, !mdn, !npm, !px, !r, !so, !maps, !a, !d). */
export function bangSearchResult(raw: string): Result | null {
  const match = /^!([a-z]{1,6})\s+(.+)$/i.exec(raw.trim())
  if (!match) return null
  const key = match[1]!.toLowerCase()
  const engine = Object.hasOwn(bangEngines, key) ? bangEngines[key] : undefined
  if (!engine) return null
  const term = match[2]!.trim()
  if (!term) return null
  const href = engine.template.replace('{query}', encodeURIComponent(term))
  const display = term.length > 72 ? `${term.slice(0, 72)}…` : term
  return {
    key: `direct:url:bang:${key}:${term}`,
    title: `Search ${engine.name} for “${display}”`,
    subtitle: `!${key} · Opens directly in your browser`,
    kind: 'quicklink',
    content: href,
  }
}

function parseHexRgb(raw: string): [number, number, number] | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw.trim())
  if (!hex) return null
  const digits = hex[1]!.length === 3 ? hex[1]!.split('').map(c => c + c).join('') : hex[1]!
  return [Number.parseInt(digits.slice(0, 2), 16), Number.parseInt(digits.slice(2, 4), 16), Number.parseInt(digits.slice(4, 6), 16)]
}

function relativeLuminance(r: number, g: number, b: number): number {
  const linear = [r, g, b].map((channel) => {
    const c = channel / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!
}

/** WCAG 2.1 contrast ratio between two hex colors ("contrast #ffffff #0c0c0e"). */
export function contrastResult(raw: string): Result | null {
  const match = /^contrast\s+(#[0-9a-f]{3}|#[0-9a-f]{6})\s+(#[0-9a-f]{3}|#[0-9a-f]{6})$/i.exec(raw.trim())
  if (!match) return null
  const first = parseHexRgb(match[1]!)
  const second = parseHexRgb(match[2]!)
  if (!first || !second) return null
  const l1 = relativeLuminance(...first)
  const l2 = relativeLuminance(...second)
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
  const formatted = `${ratio.toFixed(2)}:1`
  const grade = ratio >= 7 ? 'AAA · AA' : ratio >= 4.5 ? 'AA · Large AAA' : ratio >= 3 ? 'AA Large only' : 'Fails WCAG AA'
  return {
    key: `instant:contrast:${match[1]!.toLowerCase()}:${match[2]!.toLowerCase()}`,
    title: `${formatted} — ${grade}`,
    subtitle: `WCAG contrast · ${match[1]!.toLowerCase()} on ${match[2]!.toLowerCase()} · Copy ratio`,
    kind: 'calculator',
    content: formatted,
    color: match[1]!.toLowerCase(),
  }
}

/** Decode a pasted JWT locally (zero network) and summarize claims and expiration. */
export function jwtResult(raw: string, now = Date.now): Result | null {
  const text = raw.trim()
  if (text.length < 30 || text.length > 16000 || /\s/.test(text)) return null
  const parts = text.split('.')
  if (parts.length !== 3 || !parts.every(part => /^[A-Za-z0-9_-]+$/.test(part))) return null
  const headerText = decodeUtf8Base64(parts[0]!)
  const payloadText = decodeUtf8Base64(parts[1]!)
  if (!headerText || !payloadText) return null
  let header: Record<string, unknown>
  let payload: Record<string, unknown>
  try {
    const parsedHeader = JSON.parse(headerText)
    const parsedPayload = JSON.parse(payloadText)
    if (!parsedHeader || typeof parsedHeader !== 'object' || Array.isArray(parsedHeader)) return null
    if (!parsedPayload || typeof parsedPayload !== 'object' || Array.isArray(parsedPayload)) return null
    header = parsedHeader as Record<string, unknown>
    payload = parsedPayload as Record<string, unknown>
  }
  catch { return null }
  const pretty = JSON.stringify(payload, null, 2)
  const alg = typeof header.alg === 'string' ? header.alg : 'JWT'
  const summaryParts: string[] = []
  if (typeof payload.sub === 'string' && payload.sub) summaryParts.push(`sub: ${payload.sub}`)
  if (typeof payload.iss === 'string' && payload.iss) summaryParts.push(`iss: ${payload.iss}`)
  if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
    const expMs = payload.exp * 1000
    const when = new Date(expMs).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    summaryParts.push(expMs < now() ? `Expired ${when}` : `Valid until ${when}`)
  }
  if (!summaryParts.length) summaryParts.push(`${Object.keys(payload).length} claims`)
  return {
    key: 'instant:jwt',
    title: `JWT (${alg}) · ${summaryParts.join(' · ')}`,
    subtitle: 'Decoded locally · Copy formatted JSON payload',
    kind: 'calculator',
    content: pretty,
  }
}

/** Format or minify pasted JSON objects/arrays locally. */
export function jsonResults(raw: string): Result[] {
  const text = raw.trim()
  if (text.length < 2 || text.length > 20000) return []
  const first = text[0]
  const last = text[text.length - 1]
  if (!((first === '{' && last === '}') || (first === '[' && last === ']'))) return []
  let parsed: unknown
  try { parsed = JSON.parse(text) }
  catch { return [] }
  const pretty = JSON.stringify(parsed, null, 2)
  const minified = JSON.stringify(parsed)
  const label = Array.isArray(parsed) ? `Array (${parsed.length} items)` : `Object (${Object.keys(parsed as object).length} keys)`
  return [
    { key: 'instant:json:pretty', title: `Format JSON · ${label}`, subtitle: `${pretty.split('\n').length} lines · Copy pretty JSON`, kind: 'calculator', content: pretty },
    { key: 'instant:json:min', title: `Minify JSON · ${minified.length} chars`, subtitle: 'Single line · Copy compact JSON', kind: 'calculator', content: minified },
  ]
}

const cronWeekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
function describeCronField(value: string, unit: string, names?: readonly string[]): string | null {
  if (value === '*') return ''
  if (/^\*\/\d+$/.test(value)) {
    const step = Number(value.slice(2))
    return step > 0 ? `every ${step} ${unit}s` : null
  }
  const mapName = (n: number) => names ? (names[n % 7] ?? String(n)) : String(n)
  if (/^\d+$/.test(value)) return mapName(Number(value))
  const range = /^(\d+)-(\d+)$/.exec(value)
  if (range) return `${mapName(Number(range[1]))}–${mapName(Number(range[2]))}`
  if (value.includes(',')) {
    const segments = value.split(',')
    if (segments.every(part => /^\d+$/.test(part))) return segments.map(part => mapName(Number(part))).join(', ')
  }
  return value
}

/** Human-readable 5-field cron explainer ("cron 0 9 * * 1-5", "cron *\/5 * * * *"). */
export function cronResult(raw: string): Result | null {
  const match = /^cron\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)$/i.exec(raw.trim())
  if (!match) return null
  const [, min, hour, dom, month, dow] = match as unknown as [string, string, string, string, string, string]
  const parts: string[] = []
  if (min === '*' && hour === '*') parts.push('Every minute')
  else if (/^\*\/\d+$/.test(min) && hour === '*') parts.push(`Every ${min.slice(2)} minutes`)
  else if (/^\d+$/.test(min) && /^\d+$/.test(hour)) parts.push(`At ${hour.padStart(2, '0')}:${min.padStart(2, '0')}`)
  else if (/^\d+$/.test(min) && /^\*\/\d+$/.test(hour)) parts.push(`At :${min.padStart(2, '0')} every ${hour.slice(2)} hours`)
  else if (/^\d+$/.test(min) && hour === '*') parts.push(`Every hour at :${min.padStart(2, '0')}`)
  else {
    const m = describeCronField(min, 'minute')
    const h = describeCronField(hour, 'hour')
    if (m === null || h === null) return null
    parts.push([m ? `minute ${m}` : '', h ? `hour ${h}` : ''].filter(Boolean).join(', ') || 'Every minute')
  }
  const domDesc = describeCronField(dom, 'day')
  const monthDesc = describeCronField(month, 'month')
  const dowDesc = describeCronField(dow, 'weekday', cronWeekdays)
  if (domDesc === null || monthDesc === null || dowDesc === null) return null
  if (domDesc) parts.push(`on day ${domDesc}`)
  if (monthDesc) parts.push(`in month ${monthDesc}`)
  if (dowDesc) parts.push(`on ${dowDesc}`)
  const summary = parts.join(' · ')
  return {
    key: `instant:cron:${min}:${hour}:${dom}:${month}:${dow}`,
    title: summary,
    subtitle: `Cron (${min} ${hour} ${dom} ${month} ${dow}) · Copy description`,
    kind: 'calculator',
    content: summary,
  }
}

function splitCaseWords(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
}

/** World clock queries ("time in tokyo"), date math ("days until 2027-01-01"), and quick codecs/text transforms. */
export function textAndTimeResults(raw: string, options: InstantOptions = {}): Result[] {
  const text = raw.trim()
  if (!text || text.length > 500) return []
  const now = options.now ?? Date.now
  const randomInt = options.randomInt ?? cryptoRandomInt

  const world = /^time\s+(?:in\s+)?([a-z][a-z\s]{1,24})$/i.exec(text)
  if (world) {
    const key = world[1]!.trim().toLowerCase().replace(/\s+/g, ' ')
    const place = Object.hasOwn(worldTimeZones, key) ? worldTimeZones[key] : undefined
    if (place) {
      const date = new Date(now())
      const formattedTime = new Intl.DateTimeFormat(undefined, { timeZone: place.zone, hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(date)
      const formattedDay = new Intl.DateTimeFormat(undefined, { timeZone: place.zone, weekday: 'short', month: 'short', day: 'numeric', timeZoneName: 'short' }).format(date)
      return [{
        key: `instant:time:${place.zone}`,
        title: `${formattedTime} — ${place.label}`,
        subtitle: `World clock · ${formattedDay} · Copy time`,
        kind: 'calculator',
        content: formattedTime,
      }]
    }
  }

  const lower = text.toLocaleLowerCase()
  if (lower === 'today' || lower === 'date') {
    const date = new Date(now())
    const pad = (n: number) => String(n).padStart(2, '0')
    const iso = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    const readable = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(date)
    return [{
      key: `instant:today:${iso}`,
      title: readable,
      subtitle: `Today · ${iso} · Copy ISO date`,
      kind: 'calculator',
      content: iso,
    }]
  }

  const dayDiff = /^days\s+(until|since)\s+(\d{4}-\d{2}-\d{2})$/i.exec(text)
  if (dayDiff) {
    const direction = dayDiff[1]!.toLowerCase()
    const targetMs = Date.parse(`${dayDiff[2]}T00:00:00Z`)
    if (Number.isFinite(targetMs)) {
      const current = new Date(now())
      const todayUtc = Date.UTC(current.getFullYear(), current.getMonth(), current.getDate())
      const delta = direction === 'until' ? Math.round((targetMs - todayUtc) / 86_400_000) : Math.round((todayUtc - targetMs) / 86_400_000)
      const absDays = Math.abs(delta)
      const unit = absDays === 1 ? 'day' : 'days'
      const summary = delta === 0 ? `Today (${dayDiff[2]})` : direction === 'until'
        ? (delta > 0 ? `${delta} ${unit} until ${dayDiff[2]}` : `${absDays} ${unit} since ${dayDiff[2]}`)
        : (delta >= 0 ? `${delta} ${unit} since ${dayDiff[2]}` : `${absDays} ${unit} until ${dayDiff[2]}`)
      return [{
        key: `instant:days:${direction}:${dayDiff[2]}`,
        title: summary,
        subtitle: 'Date calculation · Copy number of days',
        kind: 'calculator',
        content: String(absDays),
      }]
    }
  }

  const rand = /^(?:rand|random)(?:\s+(\d{1,9})(?:\s+(\d{1,9}))?)?$/i.exec(text)
  if (rand) {
    const first = rand[1] ? Number(rand[1]) : 100
    const second = rand[2] ? Number(rand[2]) : null
    const min = second === null ? 1 : Math.min(first, second)
    const max = second === null ? Math.max(1, first) : Math.max(first, second)
    const picked = String(randomInt(min, max))
    return [{
      key: `instant:rand:${min}:${max}`,
      title: picked,
      subtitle: `Random integer (${min}–${max}) · Copy result`,
      kind: 'calculator',
      content: picked,
    }]
  }

  const codec = /^(base64|b64|b64decode|unbase64|urlencode|urldecode|slug|kebab|camel|snake|pascal|title|len|count|upper|lower)\s+([\s\S]+)$/i.exec(text)
  if (codec) {
    const op = codec[1]!.toLowerCase()
    const payload = codec[2]!
    if (op === 'base64' || op === 'b64') {
      const encoded = encodeUtf8Base64(payload)
      return [{ key: 'instant:b64', title: encoded, subtitle: 'Base64 encode · Copy result', kind: 'calculator', content: encoded }]
    }
    if (op === 'b64decode' || op === 'unbase64') {
      const decoded = decodeUtf8Base64(payload.trim())
      if (decoded !== null) return [{ key: 'instant:b64d', title: decoded, subtitle: 'Base64 decode · Copy result', kind: 'calculator', content: decoded }]
    }
    if (op === 'urlencode') {
      const encoded = encodeURIComponent(payload)
      return [{ key: 'instant:urle', title: encoded, subtitle: 'URL encode · Copy result', kind: 'calculator', content: encoded }]
    }
    if (op === 'urldecode') {
      try {
        const decoded = decodeURIComponent(payload)
        return [{ key: 'instant:urld', title: decoded, subtitle: 'URL decode · Copy result', kind: 'calculator', content: decoded }]
      }
      catch { return [] }
    }
    if (op === 'slug' || op === 'kebab') {
      const slug = splitCaseWords(payload).map(word => word.toLowerCase()).join('-')
      if (slug) return [{ key: 'instant:slug', title: slug, subtitle: 'kebab-case · Copy result', kind: 'calculator', content: slug }]
    }
    if (op === 'camel') {
      const words = splitCaseWords(payload)
      if (words.length) {
        const out = words.map((word, index) => index === 0 ? word.toLowerCase() : word[0]!.toUpperCase() + word.slice(1).toLowerCase()).join('')
        return [{ key: 'instant:camel', title: out, subtitle: 'camelCase · Copy result', kind: 'calculator', content: out }]
      }
    }
    if (op === 'pascal') {
      const words = splitCaseWords(payload)
      if (words.length) {
        const out = words.map(word => word[0]!.toUpperCase() + word.slice(1).toLowerCase()).join('')
        return [{ key: 'instant:pascal', title: out, subtitle: 'PascalCase · Copy result', kind: 'calculator', content: out }]
      }
    }
    if (op === 'snake') {
      const words = splitCaseWords(payload)
      if (words.length) {
        const out = words.map(word => word.toLowerCase()).join('_')
        return [{ key: 'instant:snake', title: out, subtitle: 'snake_case · Copy result', kind: 'calculator', content: out }]
      }
    }
    if (op === 'title') {
      const out = payload.replace(/\S+/g, word => word[0]!.toUpperCase() + word.slice(1).toLowerCase())
      return [{ key: 'instant:title', title: out, subtitle: 'Title Case · Copy result', kind: 'calculator', content: out }]
    }
    if (op === 'len' || op === 'count') {
      const chars = Array.from(payload).length
      const words = payload.trim() ? payload.trim().split(/\s+/).length : 0
      const bytes = new TextEncoder().encode(payload).length
      return [{
        key: 'instant:len',
        title: `${chars} ${chars === 1 ? 'character' : 'characters'} · ${words} ${words === 1 ? 'word' : 'words'}`,
        subtitle: `Text count · ${bytes} UTF-8 bytes · Copy character count`,
        kind: 'calculator',
        content: String(chars),
      }]
    }
    if (op === 'upper') {
      const out = payload.toUpperCase()
      return [{ key: 'instant:upper', title: out, subtitle: 'UPPERCASE · Copy result', kind: 'calculator', content: out }]
    }
    if (op === 'lower') {
      const out = payload.toLowerCase()
      return [{ key: 'instant:lower', title: out, subtitle: 'lowercase · Copy result', kind: 'calculator', content: out }]
    }
  }
  return []
}

const httpStatusCodes: Record<number, [name: string, detail: string]> = {
  100: ['Continue', 'Initial request headers received; continue sending body'],
  101: ['Switching Protocols', 'Server accepted protocol upgrade request'],
  103: ['Early Hints', 'Preload links before final response headers'],
  200: ['OK', 'Request succeeded'],
  201: ['Created', 'Request succeeded and created a new resource'],
  202: ['Accepted', 'Request accepted for asynchronous processing'],
  204: ['No Content', 'Succeeded with no response body'],
  206: ['Partial Content', 'Serving requested byte range'],
  301: ['Moved Permanently', 'Resource permanently moved to Location header'],
  302: ['Found', 'Temporary redirect to Location header'],
  303: ['See Other', 'Redirect to another URI using GET'],
  304: ['Not Modified', 'Cached representation is still fresh'],
  307: ['Temporary Redirect', 'Temporary redirect preserving HTTP method'],
  308: ['Permanent Redirect', 'Permanent redirect preserving HTTP method'],
  400: ['Bad Request', 'Malformed syntax or invalid parameters'],
  401: ['Unauthorized', 'Authentication required or credentials invalid'],
  402: ['Payment Required', 'Payment or active subscription required'],
  403: ['Forbidden', 'Authenticated but not permitted to access resource'],
  404: ['Not Found', 'Requested resource does not exist'],
  405: ['Method Not Allowed', 'HTTP method is not supported on this resource'],
  406: ['Not Acceptable', 'No representation matches Accept headers'],
  408: ['Request Timeout', 'Server timed out waiting for client request'],
  409: ['Conflict', 'Request conflicts with current resource state'],
  410: ['Gone', 'Resource was permanently removed'],
  412: ['Precondition Failed', 'Conditional header check failed'],
  413: ['Content Too Large', 'Request body exceeds server limit'],
  415: ['Unsupported Media Type', 'Request Content-Type is not supported'],
  418: ['I\'m a Teapot', 'RFC 2324 teapot refusal'],
  422: ['Unprocessable Content', 'Syntax valid, but semantic validation failed'],
  425: ['Too Early', 'Refused to risk replaying early TLS data'],
  426: ['Upgrade Required', 'Client must switch to a newer protocol'],
  429: ['Too Many Requests', 'Rate limit exceeded — slow down requests'],
  451: ['Unavailable For Legal Reasons', 'Blocked due to legal demand'],
  500: ['Internal Server Error', 'Unexpected server failure'],
  501: ['Not Implemented', 'Server does not support requested functionality'],
  502: ['Bad Gateway', 'Invalid response received from upstream server'],
  503: ['Service Unavailable', 'Server overloaded or down for maintenance'],
  504: ['Gateway Timeout', 'Upstream server did not respond in time'],
}

/** Offline HTTP status code reference ("http 429", "status 204"). */
export function httpStatusResult(raw: string): Result | null {
  const match = /^(?:http|status)\s+(\d{3})$/i.exec(raw.trim())
  if (!match) return null
  const code = Number(match[1])
  const info = Object.hasOwn(httpStatusCodes, code) ? httpStatusCodes[code] : undefined
  if (!info) return null
  return {
    key: `instant:http:${code}`,
    title: `${code} ${info[0]}`,
    subtitle: `HTTP status · ${info[1]} · Copy`,
    kind: 'calculator',
    content: `${code} ${info[0]}`,
  }
}

const chmodTriplet = (digit: number) => `${digit & 4 ? 'r' : '-'}${digit & 2 ? 'w' : '-'}${digit & 1 ? 'x' : '-'}`
const parseTriplet = (triplet: string) => (triplet[0] === 'r' ? 4 : 0) + (triplet[1] === 'w' ? 2 : 0) + (triplet[2] === 'x' ? 1 : 0)

/** Unix chmod calculator ("chmod 755", "chmod 0644", "chmod rwxr-xr-x"). */
export function chmodResult(raw: string): Result | null {
  const text = raw.trim()
  const octal = /^chmod\s+0?([0-7]{3})$/i.exec(text)
  if (octal) {
    const digits = octal[1]!
    const owner = chmodTriplet(Number(digits[0]))
    const group = chmodTriplet(Number(digits[1]))
    const other = chmodTriplet(Number(digits[2]))
    const symbolic = `${owner}${group}${other}`
    return {
      key: `instant:chmod:${digits}`,
      title: `${symbolic} (0${digits})`,
      subtitle: `chmod · Owner: ${owner} · Group: ${group} · Other: ${other} · Copy`,
      kind: 'calculator',
      content: symbolic,
    }
  }
  const sym = /^chmod\s+([r-][w-][x-][r-][w-][x-][r-][w-][x-])$/i.exec(text)
  if (sym) {
    const s = sym[1]!.toLowerCase()
    const u = parseTriplet(s.slice(0, 3))
    const g = parseTriplet(s.slice(3, 6))
    const o = parseTriplet(s.slice(6, 9))
    const code = `${u}${g}${o}`
    return {
      key: `instant:chmod:${s}`,
      title: `chmod ${code} (${s})`,
      subtitle: `chmod · Owner: ${s.slice(0, 3)} · Group: ${s.slice(3, 6)} · Other: ${s.slice(6, 9)} · Copy octal`,
      kind: 'calculator',
      content: code,
    }
  }
  return null
}

function ipToUint32(ip: string): number | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  let value = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const octet = Number(part)
    if (octet < 0 || octet > 255) return null
    value = ((value << 8) | octet) >>> 0
  }
  return value
}

function uint32ToIp(value: number): string {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join('.')
}

/** IPv4 CIDR subnet calculator ("cidr 192.168.1.0/24" or "10.0.0.0/16"). */
export function cidrResult(raw: string): Result | null {
  const match = /^(?:cidr\s+)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\/(\d{1,2})$/i.exec(raw.trim())
  if (!match) return null
  const ip = ipToUint32(match[1]!)
  const prefix = Number(match[2])
  if (ip === null || prefix < 0 || prefix > 32) return null
  const mask = prefix === 0 ? 0 : (0xFFFF_FFFF << (32 - prefix)) >>> 0
  const network = (ip & mask) >>> 0
  const broadcast = (network | (~mask >>> 0)) >>> 0
  const total = 2 ** (32 - prefix)
  const usable = prefix === 32 ? 1 : prefix === 31 ? 2 : Math.max(0, total - 2)
  const first = prefix >= 31 ? network : (network + 1) >>> 0
  const last = prefix >= 31 ? broadcast : (broadcast - 1) >>> 0
  const range = `${uint32ToIp(first)} – ${uint32ToIp(last)}`
  return {
    key: `instant:cidr:${uint32ToIp(network)}/${prefix}`,
    title: `${range} (${usable.toLocaleString()} ${usable === 1 ? 'host' : 'hosts'})`,
    subtitle: `CIDR ${uint32ToIp(network)}/${prefix} · Mask ${uint32ToIp(mask)} · Broadcast ${uint32ToIp(broadcast)} · Copy range`,
    kind: 'calculator',
    content: range,
  }
}

const romanTable: readonly [number, string][] = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
  [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
]
const romanValues: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }

/** Roman numeral converter ("roman 2026" -> "MMXXVI", "roman MMXXVI" -> "2026"). */
export function romanResult(raw: string): Result | null {
  const match = /^roman\s+(\d{1,4}|[ivxlcdm]+)$/i.exec(raw.trim())
  if (!match) return null
  const token = match[1]!
  if (/^\d+$/.test(token)) {
    let n = Number(token)
    if (n < 1 || n > 3999) return null
    let out = ''
    for (const [val, sym] of romanTable) {
      while (n >= val) {
        out += sym
        n -= val
      }
    }
    return { key: `instant:roman:${token}`, title: `${token} = ${out}`, subtitle: 'Roman numeral · Copy result', kind: 'calculator', content: out }
  }
  const upper = token.toUpperCase()
  let total = 0
  for (let i = 0; i < upper.length; i++) {
    const cur = romanValues[upper[i]!]!
    const next = i + 1 < upper.length ? romanValues[upper[i + 1]!]! : 0
    total += cur < next ? -cur : cur
  }
  if (total < 1 || total > 3999) return null
  return { key: `instant:roman:${upper}`, title: `${upper} = ${total}`, subtitle: 'Roman numeral · Copy decimal', kind: 'calculator', content: String(total) }
}

const durationUnits: Record<string, { seconds: number, label: string }> = {
  s: { seconds: 1, label: 's' },
  sec: { seconds: 1, label: 's' },
  secs: { seconds: 1, label: 's' },
  seconds: { seconds: 1, label: 's' },
  m: { seconds: 60, label: 'min' },
  min: { seconds: 60, label: 'min' },
  mins: { seconds: 60, label: 'min' },
  minutes: { seconds: 60, label: 'min' },
  h: { seconds: 3600, label: 'h' },
  hr: { seconds: 3600, label: 'h' },
  hrs: { seconds: 3600, label: 'h' },
  hours: { seconds: 3600, label: 'h' },
  d: { seconds: 86400, label: 'd' },
  days: { seconds: 86400, label: 'd' },
}

/** Compound duration math ("2h 30m in min", "1h 45m 30s"). */
export function durationResult(raw: string): Result | null {
  const text = raw.trim()
  const parts = /^((?:\d+(?:\.\d+)?\s*(?:d|days?|h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?)\s*){2,})(?:(?:in|to|as)\s+([a-z]+))?$/i.exec(text)
  if (!parts) return null
  let totalSeconds = 0
  for (const segment of parts[1]!.matchAll(/(\d+(?:\.\d+)?)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)/gi)) {
    const amount = Number(segment[1])
    const unitKey = segment[2]!.toLowerCase().replace(/^(day|hour|minute|second)$/, '$1s')
    const unit = durationUnits[unitKey]
    if (!unit || !Number.isFinite(amount)) return null
    totalSeconds += amount * unit.seconds
  }
  const targetRaw = parts[2]?.toLowerCase().replace(/^(day|hour|minute|second)$/, '$1s')
  const target = targetRaw ? durationUnits[targetRaw] : undefined
  if (parts[2] && !target) return null
  if (target) {
    const converted = Number((totalSeconds / target.seconds).toPrecision(10))
    return {
      key: `instant:dur:${totalSeconds}:${target.label}`,
      title: `${parts[1]!.trim()} = ${converted} ${target.label}`,
      subtitle: `Duration · ${totalSeconds.toLocaleString()} s total · Copy result`,
      kind: 'calculator',
      content: String(converted),
    }
  }
  const mins = Number((totalSeconds / 60).toPrecision(8))
  return {
    key: `instant:dur:${totalSeconds}`,
    title: `${totalSeconds.toLocaleString()} s (${mins} min)`,
    subtitle: `Duration · ${parts[1]!.trim()} · Copy total seconds`,
    kind: 'calculator',
    content: String(totalSeconds),
  }
}

/** Instant answers evaluated locally on every query before web fallback: bangs, colors, contrast, JWT, JSON, cron, HTTP, chmod, CIDR, roman, durations, bases, timestamps, UUIDs, world clock, codecs, URLs, and paths. */
export function instantResults(query: string, options: InstantOptions = {}): Result[] {
  const bang = bangSearchResult(query)
  if (bang) return [bang]
  const http = httpStatusResult(query)
  if (http) return [http]
  const chmod = chmodResult(query)
  if (chmod) return [chmod]
  const cidr = cidrResult(query)
  if (cidr) return [cidr]
  const roman = romanResult(query)
  if (roman) return [roman]
  const duration = durationResult(query)
  if (duration) return [duration]
  const contrast = contrastResult(query)
  if (contrast) return [contrast]
  const colors = colorResults(query)
  if (colors.length) return colors
  const jwt = jwtResult(query, options.now)
  if (jwt) return [jwt]
  const json = jsonResults(query)
  if (json.length) return json
  const cron = cronResult(query)
  if (cron) return [cron]
  const base = baseConversionResult(query)
  if (base) return [base]
  const util = utilityResults(query, options)
  if (util.length) return util
  const textTime = textAndTimeResults(query, options)
  if (textTime.length) return textTime
  const url = directUrlResult(query)
  if (url) return [url]
  const path = directPathResult(query, options.home)
  if (path) return [path]
  return []
}
