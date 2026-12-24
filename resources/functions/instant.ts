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
  bst: { zone: 'Europe/London', label: 'British Summer Time' },
  pst: { zone: 'America/Los_Angeles', label: 'Pacific Time' },
  pdt: { zone: 'America/Los_Angeles', label: 'Pacific Time' },
  mst: { zone: 'America/Denver', label: 'Mountain Time' },
  mdt: { zone: 'America/Denver', label: 'Mountain Time' },
  cst: { zone: 'America/Chicago', label: 'Central Time' },
  cdt: { zone: 'America/Chicago', label: 'Central Time' },
  est: { zone: 'America/New_York', label: 'Eastern Time' },
  edt: { zone: 'America/New_York', label: 'Eastern Time' },
  cet: { zone: 'Europe/Berlin', label: 'Central European Time' },
  cest: { zone: 'Europe/Berlin', label: 'Central European Time' },
  ist: { zone: 'Asia/Kolkata', label: 'India Standard Time' },
  jst: { zone: 'Asia/Tokyo', label: 'Japan Standard Time' },
  kst: { zone: 'Asia/Seoul', label: 'Korea Standard Time' },
  sgt: { zone: 'Asia/Singapore', label: 'Singapore Time' },
  hkt: { zone: 'Asia/Hong_Kong', label: 'Hong Kong Time' },
  aest: { zone: 'Australia/Sydney', label: 'Sydney' },
  aedt: { zone: 'Australia/Sydney', label: 'Sydney' },
  nzst: { zone: 'Pacific/Auckland', label: 'Auckland' },
  sf: { zone: 'America/Los_Angeles', label: 'San Francisco' },
  'san francisco': { zone: 'America/Los_Angeles', label: 'San Francisco' },
  la: { zone: 'America/Los_Angeles', label: 'Los Angeles' },
  'los angeles': { zone: 'America/Los_Angeles', label: 'Los Angeles' },
  seattle: { zone: 'America/Los_Angeles', label: 'Seattle' },
  vancouver: { zone: 'America/Vancouver', label: 'Vancouver' },
  honolulu: { zone: 'Pacific/Honolulu', label: 'Honolulu' },
  anchorage: { zone: 'America/Anchorage', label: 'Anchorage' },
  denver: { zone: 'America/Denver', label: 'Denver' },
  phoenix: { zone: 'America/Phoenix', label: 'Phoenix' },
  austin: { zone: 'America/Chicago', label: 'Austin' },
  dallas: { zone: 'America/Chicago', label: 'Dallas' },
  chicago: { zone: 'America/Chicago', label: 'Chicago' },
  'mexico city': { zone: 'America/Mexico_City', label: 'Mexico City' },
  nyc: { zone: 'America/New_York', label: 'New York' },
  'new york': { zone: 'America/New_York', label: 'New York' },
  boston: { zone: 'America/New_York', label: 'Boston' },
  miami: { zone: 'America/New_York', label: 'Miami' },
  atlanta: { zone: 'America/New_York', label: 'Atlanta' },
  toronto: { zone: 'America/Toronto', label: 'Toronto' },
  montreal: { zone: 'America/Toronto', label: 'Montreal' },
  bogota: { zone: 'America/Bogota', label: 'Bogotá' },
  santiago: { zone: 'America/Santiago', label: 'Santiago' },
  'buenos aires': { zone: 'America/Argentina/Buenos_Aires', label: 'Buenos Aires' },
  'sao paulo': { zone: 'America/Sao_Paulo', label: 'São Paulo' },
  london: { zone: 'Europe/London', label: 'London' },
  dublin: { zone: 'Europe/Dublin', label: 'Dublin' },
  lisbon: { zone: 'Europe/Lisbon', label: 'Lisbon' },
  madrid: { zone: 'Europe/Madrid', label: 'Madrid' },
  paris: { zone: 'Europe/Paris', label: 'Paris' },
  brussels: { zone: 'Europe/Brussels', label: 'Brussels' },
  amsterdam: { zone: 'Europe/Amsterdam', label: 'Amsterdam' },
  berlin: { zone: 'Europe/Berlin', label: 'Berlin' },
  munich: { zone: 'Europe/Berlin', label: 'Munich' },
  zurich: { zone: 'Europe/Zurich', label: 'Zurich' },
  vienna: { zone: 'Europe/Vienna', label: 'Vienna' },
  prague: { zone: 'Europe/Prague', label: 'Prague' },
  warsaw: { zone: 'Europe/Warsaw', label: 'Warsaw' },
  rome: { zone: 'Europe/Rome', label: 'Rome' },
  stockholm: { zone: 'Europe/Stockholm', label: 'Stockholm' },
  oslo: { zone: 'Europe/Oslo', label: 'Oslo' },
  copenhagen: { zone: 'Europe/Copenhagen', label: 'Copenhagen' },
  helsinki: { zone: 'Europe/Helsinki', label: 'Helsinki' },
  athens: { zone: 'Europe/Athens', label: 'Athens' },
  istanbul: { zone: 'Europe/Istanbul', label: 'Istanbul' },
  'tel aviv': { zone: 'Asia/Jerusalem', label: 'Tel Aviv' },
  cairo: { zone: 'Africa/Cairo', label: 'Cairo' },
  lagos: { zone: 'Africa/Lagos', label: 'Lagos' },
  nairobi: { zone: 'Africa/Nairobi', label: 'Nairobi' },
  riyadh: { zone: 'Asia/Riyadh', label: 'Riyadh' },
  doha: { zone: 'Asia/Qatar', label: 'Doha' },
  dubai: { zone: 'Asia/Dubai', label: 'Dubai' },
  mumbai: { zone: 'Asia/Kolkata', label: 'Mumbai' },
  delhi: { zone: 'Asia/Kolkata', label: 'Delhi' },
  bangalore: { zone: 'Asia/Kolkata', label: 'Bengaluru' },
  bengaluru: { zone: 'Asia/Kolkata', label: 'Bengaluru' },
  india: { zone: 'Asia/Kolkata', label: 'India' },
  bangkok: { zone: 'Asia/Bangkok', label: 'Bangkok' },
  'ho chi minh': { zone: 'Asia/Ho_Chi_Minh', label: 'Ho Chi Minh City' },
  jakarta: { zone: 'Asia/Jakarta', label: 'Jakarta' },
  'kuala lumpur': { zone: 'Asia/Kuala_Lumpur', label: 'Kuala Lumpur' },
  singapore: { zone: 'Asia/Singapore', label: 'Singapore' },
  manila: { zone: 'Asia/Manila', label: 'Manila' },
  'hong kong': { zone: 'Asia/Hong_Kong', label: 'Hong Kong' },
  taipei: { zone: 'Asia/Taipei', label: 'Taipei' },
  shanghai: { zone: 'Asia/Shanghai', label: 'Shanghai' },
  beijing: { zone: 'Asia/Shanghai', label: 'Beijing' },
  seoul: { zone: 'Asia/Seoul', label: 'Seoul' },
  tokyo: { zone: 'Asia/Tokyo', label: 'Tokyo' },
  osaka: { zone: 'Asia/Tokyo', label: 'Osaka' },
  perth: { zone: 'Australia/Perth', label: 'Perth' },
  brisbane: { zone: 'Australia/Brisbane', label: 'Brisbane' },
  melbourne: { zone: 'Australia/Melbourne', label: 'Melbourne' },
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
  crates: { name: 'crates.io', template: 'https://crates.io/search?q={query}' },
  pypi: { name: 'PyPI', template: 'https://pypi.org/search/?q={query}' },
  docker: { name: 'Docker Hub', template: 'https://hub.docker.com/search?q={query}' },
  caniuse: { name: 'Can I Use', template: 'https://caniuse.com/?search={query}' },
  hn: { name: 'Hacker News', template: 'https://hn.algolia.com/?q={query}' },
  x: { name: 'X', template: 'https://x.com/search?q={query}' },
  tr: { name: 'Google Translate', template: 'https://translate.google.com/?sl=auto&tl=en&text={query}' },
  def: { name: 'Merriam-Webster', template: 'https://www.merriam-webster.com/dictionary/{query}' },
  bun: { name: 'Bun Docs', template: 'https://bun.sh/docs?q={query}' },
  zig: { name: 'Zig Stdlib', template: 'https://ziglang.org/documentation/master/std/#?{query}' },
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

const cronMacros: Record<string, [schedule: string, expr: string]> = {
  '@hourly': ['Every hour at :00', '0 * * * *'],
  '@daily': ['Every day at 00:00', '0 0 * * *'],
  '@midnight': ['Every day at 00:00', '0 0 * * *'],
  '@weekly': ['Every Sunday at 00:00', '0 0 * * 0'],
  '@monthly': ['1st of every month at 00:00', '0 0 1 * *'],
  '@yearly': ['Jan 1 at 00:00 every year', '0 0 1 1 *'],
  '@annually': ['Jan 1 at 00:00 every year', '0 0 1 1 *'],
  '@reboot': ['Once at system startup', '@reboot'],
}

/** Human-readable 5-field cron explainer ("cron 0 9 * * 1-5", "cron *\/5 * * * *", "cron @daily"). */
export function cronResult(raw: string): Result | null {
  const macro = /^(?:cron\s+)?(@(?:hourly|daily|midnight|weekly|monthly|yearly|annually|reboot))$/i.exec(raw.trim())
  if (macro) {
    const key = macro[1]!.toLowerCase()
    const entry = cronMacros[key]!
    return { key: `instant:cron:${key}`, title: `${entry[0]} (${entry[1]})`, subtitle: `Cron macro ${key} · Copy expression`, kind: 'calculator', content: entry[1] }
  }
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

  const codec = /^(base64|b64|b64decode|unbase64|urlencode|urldecode|htmlencode|htmldecode|hex|unhex|reverse|jsonstr|sort|unique|slug|kebab|camel|snake|pascal|const|dot|path|title|len|count|upper|lower)\s+([\s\S]+)$/i.exec(text)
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
    if (op === 'htmlencode') {
      const encoded = payload
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
      return [{ key: 'instant:htmle', title: encoded, subtitle: 'HTML entities · Copy result', kind: 'calculator', content: encoded }]
    }
    if (op === 'htmldecode') {
      const decoded = payload
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
          const cp = Number.parseInt(hex, 16)
          return cp >= 0 && cp <= 0x10FFFF ? String.fromCodePoint(cp) : _
        })
        .replace(/&#(\d+);/g, (_, dec) => {
          const cp = Number(dec)
          return cp >= 0 && cp <= 0x10FFFF ? String.fromCodePoint(cp) : _
        })
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, '\'')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
      return [{ key: 'instant:htmld', title: decoded, subtitle: 'HTML decode · Copy result', kind: 'calculator', content: decoded }]
    }
    if (op === 'reverse') {
      const out = Array.from(payload).reverse().join('')
      return [{ key: 'instant:reverse', title: out, subtitle: 'Reversed text · Copy result', kind: 'calculator', content: out }]
    }
    if (op === 'hex') {
      const bytes = new TextEncoder().encode(payload)
      const out = Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join(' ')
      return [{ key: 'instant:hex', title: out, subtitle: `UTF-8 hex (${bytes.length} bytes) · Copy result`, kind: 'calculator', content: out }]
    }
    if (op === 'unhex') {
      const clean = payload.replace(/[\s:,-]+/g, '').replace(/^0x/i, '')
      if (/^[0-9a-f]{2,}$/i.test(clean) && clean.length % 2 === 0 && clean.length <= 4096) {
        try {
          const bytes = new Uint8Array(clean.length / 2)
          for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16)
          const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
          return [{ key: 'instant:unhex', title: decoded, subtitle: 'Hex to UTF-8 text · Copy result', kind: 'calculator', content: decoded }]
        }
        catch { return [] }
      }
      return []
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
    if (op === 'const') {
      const words = splitCaseWords(payload)
      if (words.length) {
        const out = words.map(word => word.toUpperCase()).join('_')
        return [{ key: 'instant:const', title: out, subtitle: 'CONSTANT_CASE · Copy result', kind: 'calculator', content: out }]
      }
    }
    if (op === 'dot') {
      const words = splitCaseWords(payload)
      if (words.length) {
        const out = words.map(word => word.toLowerCase()).join('.')
        return [{ key: 'instant:dot', title: out, subtitle: 'dot.case · Copy result', kind: 'calculator', content: out }]
      }
    }
    if (op === 'path') {
      const words = splitCaseWords(payload)
      if (words.length) {
        const out = words.map(word => word.toLowerCase()).join('/')
        return [{ key: 'instant:path', title: out, subtitle: 'path/case · Copy result', kind: 'calculator', content: out }]
      }
    }
    if (op === 'jsonstr') {
      const out = JSON.stringify(payload)
      return [{ key: 'instant:jsonstr', title: out, subtitle: 'JSON string literal · Copy result', kind: 'calculator', content: out }]
    }
    if (op === 'sort' || op === 'unique') {
      const sep = payload.includes(',') ? ',' : /\s+/
      const items = payload.split(sep).map(s => s.trim()).filter(Boolean)
      if (items.length >= 2) {
        const list = op === 'unique' ? Array.from(new Set(items)) : [...items].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
        const out = list.join(payload.includes(',') ? ', ' : ' ')
        return [{ key: `instant:${op}`, title: out, subtitle: `${op === 'unique' ? `Deduplicated (${list.length} unique)` : `Sorted (${list.length} items)`} · Copy result`, kind: 'calculator', content: out }]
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

const sha256K = new Uint32Array([
  0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5, 0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
  0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3, 0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
  0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC, 0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
  0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7, 0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
  0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13, 0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
  0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3, 0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
  0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5, 0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
  0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208, 0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2,
])

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits))
}

/** Synchronous pure-TS SHA-256 over UTF-8 text (FIPS 180-4). */
export function sha256Hex(text: string): string {
  const src = new TextEncoder().encode(text)
  const bitLen = src.length * 8
  const paddedLen = Math.ceil((src.length + 9) / 64) * 64
  const buf = new Uint8Array(paddedLen)
  buf.set(src)
  buf[src.length] = 0x80
  const view = new DataView(buf.buffer)
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x1_0000_0000), false)
  view.setUint32(paddedLen - 4, bitLen >>> 0, false)
  let h0 = 0x6A09E667
  let h1 = 0xBB67AE85
  let h2 = 0x3C6EF372
  let h3 = 0xA54FF53A
  let h4 = 0x510E527F
  let h5 = 0x9B05688C
  let h6 = 0x1F83D9AB
  let h7 = 0x5BE0CD19
  const w = new Uint32Array(64)
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false)
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3)
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10)
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0
    }
    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4
    let f = h5
    let g = h6
    let h = h7
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (h + S1 + ch + sha256K[i]! + w[i]!) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) >>> 0
      h = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }
    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
    h5 = (h5 + f) >>> 0
    h6 = (h6 + g) >>> 0
    h7 = (h7 + h) >>> 0
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map(v => v.toString(16).padStart(8, '0')).join('')
}

const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
    table[i] = c >>> 0
  }
  return table
})()

/** Standard IEEE 802.3 CRC-32 checksum over UTF-8 text. */
export function crc32Hex(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let crc = 0xFFFFFFFF
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]!) & 0xFF]! ^ (crc >>> 8)
  return ((crc ^ 0xFFFFFFFF) >>> 0).toString(16).padStart(8, '0')
}

/** Local cryptographic hash / checksum helpers ("sha256 hello", "crc32 hello"). */
export function hashResult(raw: string): Result | null {
  const text = raw.trim()
  const sha = /^sha256\s+(.+)$/i.exec(text)
  if (sha) {
    const digest = sha256Hex(sha[1]!)
    return { key: `instant:sha256:${digest.slice(0, 16)}`, title: digest, subtitle: 'SHA-256 digest · Copy hex', kind: 'calculator', content: digest }
  }
  const crc = /^crc32\s+(.+)$/i.exec(text)
  if (crc) {
    const digest = crc32Hex(crc[1]!)
    return { key: `instant:crc32:${digest}`, title: digest, subtitle: 'CRC-32 checksum · Copy hex', kind: 'calculator', content: digest }
  }
  return null
}

const passphraseWords = [
  'amber', 'anchor', 'apple', 'atlas', 'autumn', 'badge', 'bamboo', 'beacon',
  'birch', 'breeze', 'bridge', 'canyon', 'cedar', 'cinder', 'cloud', 'cobalt',
  'compass', 'copper', 'coral', 'crater', 'crystal', 'dawn', 'delta', 'drift',
  'ember', 'falcon', 'fjord', 'flint', 'forest', 'frost', 'glacier', 'granite',
  'harbor', 'horizon', 'indigo', 'island', 'ivory', 'jasper', 'kestrel', 'lagoon',
  'lantern', 'laurel', 'maple', 'marble', 'meadow', 'meteor', 'nebula', 'north',
  'oasis', 'obsidian', 'olive', 'onyx', 'orchid', 'osprey', 'pebble', 'pine',
  'prism', 'quartz', 'raven', 'redwood', 'ridge', 'river', 'saffron', 'summit',
]

/** Cryptographic password and diceware passphrase generator ("pwgen", "genpass 24", "passphrase 5"). */
export function passwordResult(raw: string): Result | null {
  const text = raw.trim()
  const phrase = /^passphrase(?:\s+(\d{1,2}))?$/i.exec(text)
  if (phrase) {
    const words = Math.max(3, Math.min(10, phrase[1] ? Number(phrase[1]) : 4))
    const picked: string[] = []
    for (let i = 0; i < words; i++) picked.push(passphraseWords[cryptoRandomInt(0, passphraseWords.length - 1)]!)
    const value = picked.join('-')
    return { key: `instant:passphrase:${words}`, title: value, subtitle: `Passphrase (${words} words) · Copy secret`, kind: 'calculator', content: value }
  }
  const pw = /^(?:pwgen|genpass|passgen)(?:\s+(\d{1,2}))?$|^pass(?:word)?\s+(\d{1,2})$/i.exec(text)
  if (!pw) return null
  const len = Math.max(8, Math.min(64, Number(pw[1] || pw[2] || 20)))
  const lower = 'abcdefghijkmnopqrstuvwxyz'
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const digits = '23456789'
  const symbols = '!@#$%^&*_-+='
  const all = lower + upper + digits + symbols
  const chars = [
    lower[cryptoRandomInt(0, lower.length - 1)]!,
    upper[cryptoRandomInt(0, upper.length - 1)]!,
    digits[cryptoRandomInt(0, digits.length - 1)]!,
    symbols[cryptoRandomInt(0, symbols.length - 1)]!,
  ]
  while (chars.length < len) chars.push(all[cryptoRandomInt(0, all.length - 1)]!)
  for (let i = chars.length - 1; i > 0; i--) {
    const j = cryptoRandomInt(0, i)
    const tmp = chars[i]!
    chars[i] = chars[j]!
    chars[j] = tmp
  }
  const value = chars.join('')
  return { key: `instant:pw:${len}`, title: value, subtitle: `Random password (${len} chars) · Copy secret`, kind: 'calculator', content: value }
}

const commonPorts: Record<number, [service: string, description: string]> = {
  20: ['FTP Data', 'TCP · File Transfer Protocol data'],
  21: ['FTP Control', 'TCP · File Transfer Protocol control'],
  22: ['SSH / SFTP', 'TCP · Secure Shell and SFTP'],
  23: ['Telnet', 'TCP · Unencrypted terminal access'],
  25: ['SMTP', 'TCP · Mail transfer between servers'],
  53: ['DNS', 'TCP/UDP · Domain Name System'],
  67: ['DHCP Server', 'UDP · Dynamic Host Configuration'],
  68: ['DHCP Client', 'UDP · Dynamic Host Configuration'],
  80: ['HTTP', 'TCP · Hypertext Transfer Protocol'],
  110: ['POP3', 'TCP · Post Office Protocol'],
  123: ['NTP', 'UDP · Network Time Protocol'],
  143: ['IMAP', 'TCP · Internet Message Access Protocol'],
  161: ['SNMP', 'UDP · Simple Network Management Protocol'],
  389: ['LDAP', 'TCP · Lightweight Directory Access Protocol'],
  443: ['HTTPS', 'TCP/UDP · HTTP over TLS / QUIC'],
  465: ['SMTPS', 'TCP · Implicit TLS mail submission'],
  587: ['SMTP Submission', 'TCP · STARTTLS mail submission'],
  636: ['LDAPS', 'TCP · LDAP over TLS'],
  993: ['IMAPS', 'TCP · IMAP over TLS'],
  995: ['POP3S', 'TCP · POP3 over TLS'],
  1433: ['SQL Server', 'TCP · Microsoft SQL Server'],
  1521: ['Oracle DB', 'TCP · Oracle Database listener'],
  2375: ['Docker', 'TCP · Unencrypted Docker REST API'],
  2376: ['Docker TLS', 'TCP · Encrypted Docker REST API'],
  3000: ['Dev Server', 'TCP · Common Node / Bun / Rails dev server'],
  3306: ['MySQL / MariaDB', 'TCP · Default MySQL database server'],
  3389: ['RDP', 'TCP/UDP · Remote Desktop Protocol'],
  4369: ['EPMD', 'TCP · Erlang Port Mapper Daemon'],
  5000: ['Flask / AirPlay', 'TCP · Common local HTTP or AirPlay receiver'],
  5173: ['Vite', 'TCP · Default Vite dev server'],
  5432: ['PostgreSQL', 'TCP · Default PostgreSQL database server'],
  5672: ['AMQP / RabbitMQ', 'TCP · Message broker protocol'],
  6379: ['Redis / Valkey', 'TCP · In-memory key-value store'],
  6443: ['Kubernetes API', 'TCP · Kubernetes API server'],
  8000: ['HTTP Alt', 'TCP · Common Django / local dev server'],
  8080: ['HTTP Proxy / Alt', 'TCP · Common alternate HTTP port'],
  8443: ['HTTPS Alt', 'TCP · Alternate HTTPS / Tomcat TLS'],
  9000: ['PHP-FPM / MinIO', 'TCP · FastCGI or object storage'],
  9090: ['Prometheus', 'TCP · Default Prometheus web UI'],
  9200: ['Elasticsearch', 'TCP · Elasticsearch REST API'],
  11211: ['Memcached', 'TCP/UDP · Distributed memory cache'],
  27017: ['MongoDB', 'TCP · Default MongoDB database server'],
}

/** Well-known TCP/UDP port reference ("port 5432", "port 6379"). */
export function portResult(raw: string): Result | null {
  const match = /^port\s+(\d{1,5})$/i.exec(raw.trim())
  if (!match) return null
  const port = Number(match[1])
  if (port < 1 || port > 65535) return null
  const entry = commonPorts[port]
  if (!entry) return null
  return {
    key: `instant:port:${port}`,
    title: `${port} · ${entry[0]}`,
    subtitle: `${entry[1]} · Copy port`,
    kind: 'calculator',
    content: String(port),
  }
}

/** Unicode codepoint & UTF-8 inspector ("char 🚀", "unicode 1F680", "U+1F680"). */
export function unicodeResult(raw: string): Result | null {
  const text = raw.trim()
  let cp: number | null = null
  let glyph = ''
  const byHex = /^(?:unicode\s+(?:u\+)?|u\+)([0-9a-f]{2,6})$/i.exec(text)
  if (byHex) {
    const parsed = Number.parseInt(byHex[1]!, 16)
    if (parsed >= 0 && parsed <= 0x10FFFF && !(parsed >= 0xD800 && parsed <= 0xDFFF)) {
      cp = parsed
      glyph = String.fromCodePoint(parsed)
    }
  }
  else {
    const byChar = /^(?:char|codepoint)\s+(.+)$/i.exec(text)
    if (byChar) {
      const chars = Array.from(byChar[1]!)
      if (chars.length === 1) {
        glyph = chars[0]!
        cp = glyph.codePointAt(0) ?? null
      }
    }
  }
  if (cp === null || !glyph) return null
  const hex = cp.toString(16).toUpperCase().padStart(4, '0')
  const utf8 = Array.from(new TextEncoder().encode(glyph)).map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ')
  const display = cp < 0x20 || cp === 0x7F ? `U+${hex}` : `${glyph}  U+${hex}`
  return {
    key: `instant:unicode:${hex}`,
    title: display,
    subtitle: `Dec ${cp} · UTF-8 ${utf8} · &#x${hex}; · Copy ${byHex ? 'character' : 'codepoint'}`,
    kind: 'calculator',
    content: byHex ? glyph : `U+${hex}`,
  }
}

const loremSentences = [
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit.',
  'Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.',
  'Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.',
  'Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur.',
  'Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.',
  'Curabitur pretium tincidunt lacus, nulla gravida orci a odio.',
  'Nullam varius, turpis et commodo pharetra, est eros bibendum elit, nec luctus magna felis sollicitudin mauris.',
  'Integer in mauris eu nibh euismod gravida.',
  'Duis ac tellus et risus vulputate vehicula.',
  'Donec lobortis risus a elit, et ullamcorper ipsum facilisis.',
]

/** Placeholder text generator ("lorem", "lorem 3"). */
export function loremResult(raw: string): Result | null {
  const match = /^lorem(?:\s+(\d{1,2}))?$/i.exec(raw.trim())
  if (!match) return null
  const count = Math.max(1, Math.min(10, match[1] ? Number(match[1]) : 2))
  const text = loremSentences.slice(0, count).join(' ')
  return {
    key: `instant:lorem:${count}`,
    title: text.length > 72 ? `${text.slice(0, 71)}…` : text,
    subtitle: `Lorem ipsum (${count} ${count === 1 ? 'sentence' : 'sentences'}) · Copy text`,
    kind: 'calculator',
    content: text,
  }
}

/** Relative date offset ("in 30 days", "in 2 weeks", "45 days ago"). */
export function relativeDateResult(raw: string, now = Date.now()): Result | null {
  const text = raw.trim()
  const forward = /^in\s+(\d{1,4})\s+(days?|weeks?|months?|years?)$/i.exec(text)
  const backward = /^(\d{1,4})\s+(days?|weeks?|months?|years?)\s+ago$/i.exec(text)
  const match = forward || backward
  if (!match) return null
  const amount = Number(match[1]) * (backward ? -1 : 1)
  const unit = match[2]!.toLowerCase().replace(/s$/, '')
  const target = new Date(now)
  if (unit === 'day') target.setDate(target.getDate() + amount)
  else if (unit === 'week') target.setDate(target.getDate() + amount * 7)
  else if (unit === 'month') target.setMonth(target.getMonth() + amount)
  else target.setFullYear(target.getFullYear() + amount)
  if (!Number.isFinite(target.getTime())) return null
  const iso = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`
  const readable = target.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
  return {
    key: `instant:reldate:${iso}`,
    title: `${readable} (${iso})`,
    subtitle: `Date · ${text} · Copy ISO date`,
    kind: 'calculator',
    content: iso,
  }
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a))
  let y = Math.abs(Math.round(b))
  while (y !== 0) {
    const t = y
    y = x % y
    x = t
  }
  return x || 1
}

/** Aspect ratio calculator ("aspect 1920x1080", "ratio 2560 1600"). */
export function aspectResult(raw: string): Result | null {
  const match = /^(?:aspect|ratio)\s+(\d{1,6})\s*(?:[x×:/,]|\s)\s*(\d{1,6})$/i.exec(raw.trim())
  if (!match) return null
  const w = Number(match[1])
  const h = Number(match[2])
  if (w <= 0 || h <= 0) return null
  const d = gcd(w, h)
  let rw = w / d
  let rh = h / d
  // 8:5 displays (MacBook 2560x1600, 1440x900, 1920x1200) are universally known as 16:10.
  if (rw === 8 && rh === 5) {
    rw = 16
    rh = 10
  }
  const ratio = `${rw}:${rh}`
  const decimal = (w / h).toFixed(3).replace(/\.?0+$/, '')
  return {
    key: `instant:aspect:${w}:${h}`,
    title: `${ratio} (${decimal}:1)`,
    subtitle: `Aspect ratio · ${w} × ${h} · Copy ${ratio}`,
    kind: 'calculator',
    content: ratio,
  }
}

/** Percentage ratio & percent change ("pct 50 of 200", "change 80 to 100"). */
export function percentChangeResult(raw: string): Result | null {
  const text = raw.trim()
  const ratio = /^(?:pct|percent)\s+(-?\d+(?:\.\d+)?)\s+(?:of|\/)\s+(-?\d+(?:\.\d+)?)$/i.exec(text)
  if (ratio) {
    const part = Number(ratio[1])
    const whole = Number(ratio[2])
    if (!Number.isFinite(part) || !Number.isFinite(whole) || whole === 0) return null
    const pct = Number(((part / whole) * 100).toPrecision(8))
    const formatted = `${pct}%`
    return {
      key: `instant:pct:${part}:${whole}`,
      title: formatted,
      subtitle: `${part} is ${formatted} of ${whole} · Copy percentage`,
      kind: 'calculator',
      content: formatted,
    }
  }
  const delta = /^(?:change|diff|delta)\s+(-?\d+(?:\.\d+)?)\s+(?:to|->|→)\s+(-?\d+(?:\.\d+)?)$/i.exec(text)
  if (delta) {
    const from = Number(delta[1])
    const to = Number(delta[2])
    if (!Number.isFinite(from) || !Number.isFinite(to) || from === 0) return null
    const pct = Number((((to - from) / Math.abs(from)) * 100).toPrecision(8))
    const sign = pct > 0 ? '+' : ''
    const diff = Number((to - from).toPrecision(10))
    const diffSign = diff > 0 ? '+' : ''
    const formatted = `${sign}${pct}%`
    return {
      key: `instant:change:${from}:${to}`,
      title: `${formatted} (${diffSign}${diff})`,
      subtitle: `Percent change from ${from} to ${to} · Copy percentage`,
      kind: 'calculator',
      content: formatted,
    }
  }
  return null
}

/** Parse URL query strings into pretty JSON ("qs a=1&b=hello%20world"). */
export function queryStringResult(raw: string): Result | null {
  const match = /^qs\s+(.+)$/i.exec(raw.trim())
  if (!match) return null
  const input = match[1]!.trim()
  const qs = input.includes('?') ? input.slice(input.indexOf('?') + 1) : input
  const clean = qs.split('#')[0] ?? ''
  if (!clean.includes('=')) return null
  const params = new URLSearchParams(clean)
  const out: Record<string, string | string[]> = {}
  let count = 0
  for (const [k, v] of params.entries()) {
    count++
    if (Object.hasOwn(out, k)) {
      const existing = out[k]!
      out[k] = Array.isArray(existing) ? [...existing, v] : [existing, v]
    }
    else out[k] = v
  }
  if (!count) return null
  const json = JSON.stringify(out, null, 2)
  const compact = JSON.stringify(out)
  return {
    key: 'instant:qs',
    title: compact.length > 76 ? `${compact.slice(0, 75)}…` : compact,
    subtitle: `Query string (${count} ${count === 1 ? 'param' : 'params'}) · Copy JSON`,
    kind: 'calculator',
    content: json,
  }
}

/** Convert an ISO date string to Unix timestamp ("epoch 2026-12-24", "unix 2026-12-24T12:00:00Z"). */
export function dateToEpochResult(raw: string): Result | null {
  const match = /^(?:epoch|unix|ts)\s+(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})?)?)$/i.exec(raw.trim())
  if (!match) return null
  const iso = match[1]!.includes('T') || match[1]!.includes(' ') ? match[1]!.replace(' ', 'T') : `${match[1]!}T00:00:00Z`
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return null
  const sec = Math.floor(ms / 1000)
  return {
    key: `instant:d2e:${sec}`,
    title: String(sec),
    subtitle: `Unix seconds for ${match[1]!} · ${ms} ms · Copy seconds`,
    kind: 'calculator',
    content: String(sec),
  }
}

/** ISO week number & day-of-year lookup ("week", "week number"). */
export function weekResult(raw: string, now = Date.now()): Result | null {
  if (!/^(?:week|week\s+number|iso\s+week)$/i.test(raw.trim())) return null
  const d = new Date(now)
  const utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const dayNum = utc.getUTCDay() || 7
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil((((utc.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7)
  const localStart = new Date(d.getFullYear(), 0, 0)
  const dayOfYear = Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - localStart.getTime()) / 86_400_000)
  const isLeap = (d.getFullYear() % 4 === 0 && d.getFullYear() % 100 !== 0) || d.getFullYear() % 400 === 0
  const totalDays = isLeap ? 366 : 365
  const label = `W${String(weekNo).padStart(2, '0')}`
  return {
    key: `instant:week:${utc.getUTCFullYear()}:${weekNo}`,
    title: `Week ${weekNo} of ${utc.getUTCFullYear()} · Day ${dayOfYear} of ${totalDays}`,
    subtitle: `ISO 8601 week (${label}) · Copy ${label}`,
    kind: 'calculator',
    content: label,
  }
}

function zoneDateParts(zone: string, utcMs: number) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(utcMs))
  const get = (type: string) => Number(parts.find(p => p.type === type)?.value ?? 0)
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') }
}

function zoneOffsetMinutes(zone: string, utcMs: number): number {
  const p = zoneDateParts(zone, utcMs)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return Math.round((asUtc - utcMs) / 60_000)
}

/** Natural offline timezone conversion ("3pm pst in london", "14:30 utc to tokyo"). */
export function timezoneConvertResult(raw: string, now = Date.now()): Result | null {
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s+([a-z][a-z\s]{1,24}?)\s+(?:in|to|->|→)\s+([a-z][a-z\s]{1,24})$/i.exec(raw.trim())
  if (!match) return null
  let hour = Number(match[1])
  const minute = match[2] ? Number(match[2]) : 0
  const meridiem = match[3]?.toLowerCase()
  if (minute < 0 || minute > 59) return null
  if (meridiem) {
    if (hour < 1 || hour > 12) return null
    if (meridiem === 'pm' && hour !== 12) hour += 12
    if (meridiem === 'am' && hour === 12) hour = 0
  }
  else {
    if (hour < 0 || hour > 23) return null
    if (!match[2]) return null
  }
  const fromKey = match[4]!.trim().toLowerCase().replace(/\s+/g, ' ')
  const toKey = match[5]!.trim().toLowerCase().replace(/\s+/g, ' ')
  const fromZone = Object.hasOwn(worldTimeZones, fromKey) ? worldTimeZones[fromKey] : undefined
  const toZone = Object.hasOwn(worldTimeZones, toKey) ? worldTimeZones[toKey] : undefined
  if (!fromZone || !toZone) return null
  try {
    const today = zoneDateParts(fromZone.zone, now)
    const wallUtc = Date.UTC(today.year, today.month - 1, today.day, hour, minute, 0)
    const guess = wallUtc - zoneOffsetMinutes(fromZone.zone, now) * 60_000
    const exactUtc = wallUtc - zoneOffsetMinutes(fromZone.zone, guess) * 60_000
    const targetParts = zoneDateParts(toZone.zone, exactUtc)
    const dayDiff = Math.round((Date.UTC(targetParts.year, targetParts.month - 1, targetParts.day) - Date.UTC(today.year, today.month - 1, today.day)) / 86_400_000)
    const dayNote = dayDiff === 1 ? ' (next day)' : dayDiff === -1 ? ' (prev day)' : ''
    const formatted = new Intl.DateTimeFormat('en-US', { timeZone: toZone.zone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(exactUtc))
    const srcFormatted = new Intl.DateTimeFormat('en-US', { timeZone: fromZone.zone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(exactUtc))
    return {
      key: `instant:tzconv:${fromKey}:${toKey}:${hour}:${minute}`,
      title: `${formatted}${dayNote} · ${toZone.label}`,
      subtitle: `${srcFormatted} (${fromZone.label}) → ${toZone.label} · Copy time`,
      kind: 'calculator',
      content: formatted,
    }
  }
  catch { return null }
}

/** Tailwind CSS spacing scale helper ("tw 4" -> "1rem · 16px", "tw 24px" -> "6 (1.5rem)"). */
export function tailwindSpacingResult(raw: string): Result | null {
  const text = raw.trim()
  const pxMatch = /^tw\s+(\d+(?:\.\d+)?)\s*px$/i.exec(text)
  if (pxMatch) {
    const px = Number(pxMatch[1])
    if (!Number.isFinite(px) || px < 0 || px > 4096) return null
    const step = Number((px / 4).toPrecision(6))
    const rem = Number((px / 16).toPrecision(6))
    return {
      key: `instant:tw:px:${px}`,
      title: `${step} (${rem}rem)`,
      subtitle: `Tailwind spacing · ${px}px = p-${step} / gap-${step} · Copy scale`,
      kind: 'calculator',
      content: String(step),
    }
  }
  const stepMatch = /^tw\s+(\d+(?:\.\d+)?)$/i.exec(text)
  if (!stepMatch) return null
  const step = Number(stepMatch[1])
  if (!Number.isFinite(step) || step < 0 || step > 1000) return null
  const rem = Number((step * 0.25).toPrecision(6))
  const px = Number((step * 4).toPrecision(6))
  return {
    key: `instant:tw:${step}`,
    title: `${rem}rem · ${px}px`,
    subtitle: `Tailwind spacing (${step}) · Copy rem`,
    kind: 'calculator',
    content: `${rem}rem`,
  }
}

/** Semver bump helper ("semver 1.2.2" or "semver 1.2.2 patch"). */
export function semverResults(raw: string): Result[] {
  const match = /^semver\s+v?(\d{1,5})\.(\d{1,5})\.(\d{1,5})(?:\s+(patch|minor|major))?$/i.exec(raw.trim())
  if (!match) return []
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])
  const current = `${major}.${minor}.${patch}`
  const target = match[4]?.toLowerCase()
  const nextPatch = `${major}.${minor}.${patch + 1}`
  const nextMinor = `${major}.${minor + 1}.0`
  const nextMajor = `${major + 1}.0.0`
  const all: [string, string, string][] = [
    ['patch', nextPatch, `Patch bump · ${current} → ${nextPatch}`],
    ['minor', nextMinor, `Minor bump · ${current} → ${nextMinor}`],
    ['major', nextMajor, `Major bump · ${current} → ${nextMajor}`],
  ]
  const chosen = target ? all.filter(([kind]) => kind === target) : all
  return chosen.map(([kind, ver, sub]) => ({
    key: `instant:semver:${kind}:${ver}`,
    title: ver,
    subtitle: `${sub} · Copy version`,
    kind: 'calculator',
    content: ver,
  }))
}

const nanoAlphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz-'

/** Cryptographic hex API tokens and URL-safe NanoIDs ("token 32", "hexkey 64", "nanoid 21"). */
export function tokenResult(raw: string): Result | null {
  const text = raw.trim()
  const nano = /^nanoid(?:\s+(\d{1,2}))?$/i.exec(text)
  if (nano) {
    const len = Math.max(6, Math.min(64, nano[1] ? Number(nano[1]) : 21))
    let out = ''
    for (let i = 0; i < len; i++) out += nanoAlphabet[cryptoRandomInt(0, nanoAlphabet.length - 1)]!
    return {
      key: `instant:nanoid:${len}`,
      title: out,
      subtitle: `NanoID (${len} chars) · Copy ID`,
      kind: 'calculator',
      content: out,
    }
  }
  const hex = /^(?:token|hexkey)(?:\s+(\d{1,3}))?$/i.exec(text)
  if (!hex) return null
  const chars = Math.max(8, Math.min(128, hex[1] ? Number(hex[1]) : 32))
  const byteCount = Math.ceil(chars / 2)
  const buf = new Uint8Array(byteCount)
  crypto.getRandomValues(buf)
  const out = Array.from(buf).map(b => b.toString(16).padStart(2, '0')).join('').slice(0, chars)
  return {
    key: `instant:token:${chars}`,
    title: out,
    subtitle: `Random hex token (${chars * 4}-bit) · Copy token`,
    kind: 'calculator',
    content: out,
  }
}

/** Blend two hex colors or lighten/darken a hex color with a live swatch ("mix #fff #000 30%", "lighten #3b82f6 20%"). */
export function colorMixResult(raw: string): Result | null {
  const text = raw.trim()
  const mix = /^mix\s+(#[0-9a-f]{3}|#[0-9a-f]{6})\s+(#[0-9a-f]{3}|#[0-9a-f]{6})(?:\s+(\d{1,3})%?)?$/i.exec(text)
  if (mix) {
    const a = parseHexRgb(mix[1]!)
    const b = parseHexRgb(mix[2]!)
    if (!a || !b) return null
    const pct = Math.max(0, Math.min(100, mix[3] ? Number(mix[3]) : 50))
    const t = pct / 100
    const hex = rgbToHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)
    return {
      key: `instant:mix:${hex}`,
      title: hex,
      subtitle: `Color mix · ${100 - pct}% ${mix[1]!.toLowerCase()} + ${pct}% ${mix[2]!.toLowerCase()} · Copy hex`,
      kind: 'calculator',
      content: hex,
      color: hex,
    }
  }
  const adjust = /^(lighten|darken)\s+(#[0-9a-f]{3}|#[0-9a-f]{6})(?:\s+(\d{1,3})%?)?$/i.exec(text)
  if (!adjust) return null
  const base = parseHexRgb(adjust[2]!)
  if (!base) return null
  const op = adjust[1]!.toLowerCase()
  const pct = Math.max(0, Math.min(100, adjust[3] ? Number(adjust[3]) : 20))
  const t = pct / 100
  const target = op === 'lighten' ? 255 : 0
  const hex = rgbToHex(base[0] + (target - base[0]) * t, base[1] + (target - base[1]) * t, base[2] + (target - base[2]) * t)
  return {
    key: `instant:${op}:${hex}`,
    title: hex,
    subtitle: `${op === 'lighten' ? 'Lighten' : 'Darken'} ${adjust[2]!.toLowerCase()} by ${pct}% · Copy hex`,
    kind: 'calculator',
    content: hex,
    color: hex,
  }
}

/** IPv4 scope, 32-bit integer, and hex inspector ("ip 192.168.1.42"). */
export function ipInfoResult(raw: string): Result | null {
  const match = /^ip\s+(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i.exec(raw.trim())
  if (!match) return null
  const octets = match.slice(1, 5).map(Number)
  if (octets.some(o => o < 0 || o > 255)) return null
  const [a, b, c, d] = octets as [number, number, number, number]
  const intVal = (((a << 24) | (b << 16) | (c << 8) | d) >>> 0)
  const hex = `0x${intVal.toString(16).toUpperCase().padStart(8, '0')}`
  let scope = 'Public IPv4'
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) scope = 'Private (RFC 1918)'
  else if (a === 127) scope = 'Loopback (RFC 1122)'
  else if (a === 100 && b >= 64 && b <= 127) scope = 'CGNAT / Tailscale (RFC 6598)'
  else if (a === 169 && b === 254) scope = 'Link-Local (RFC 3927)'
  else if (a >= 224 && a <= 239) scope = 'Multicast'
  else if (a === 0) scope = 'This network (RFC 1122)'
  return {
    key: `instant:ip:${intVal}`,
    title: `${a}.${b}.${c}.${d} · ${scope}`,
    subtitle: `Int ${intVal} · Hex ${hex} · Copy integer`,
    kind: 'calculator',
    content: String(intVal),
  }
}

const unixSignals: readonly [num: number, name: string, desc: string][] = [
  [1, 'SIGHUP', 'Hangup / reload configuration'],
  [2, 'SIGINT', 'Interrupt from keyboard (Ctrl+C)'],
  [3, 'SIGQUIT', 'Quit from keyboard with core dump'],
  [4, 'SIGILL', 'Illegal CPU instruction'],
  [5, 'SIGTRAP', 'Trace / breakpoint trap'],
  [6, 'SIGABRT', 'Abort signal from abort()'],
  [9, 'SIGKILL', 'Force kill (cannot be caught or ignored)'],
  [10, 'SIGBUS', 'Bus error (invalid memory alignment)'],
  [11, 'SIGSEGV', 'Segmentation fault (invalid memory access)'],
  [13, 'SIGPIPE', 'Broken pipe (write with no readers)'],
  [14, 'SIGALRM', 'Timer alarm clock'],
  [15, 'SIGTERM', 'Graceful termination request'],
  [17, 'SIGSTOP', 'Stop process (cannot be caught)'],
  [18, 'SIGTSTP', 'Terminal stop (Ctrl+Z)'],
  [19, 'SIGCONT', 'Continue stopped process'],
  [20, 'SIGCHLD', 'Child process stopped or terminated'],
  [30, 'SIGUSR1', 'User-defined signal 1 (macOS)'],
  [31, 'SIGUSR2', 'User-defined signal 2 (macOS)'],
]

/** POSIX / macOS Unix signal lookup ("sig 9", "sig 15", "sigterm", "sigkill"). */
export function signalResult(raw: string): Result | null {
  const text = raw.trim()
  const byNum = /^(?:sig|signal)\s+(\d{1,2})$/i.exec(text)
  if (byNum) {
    const num = Number(byNum[1])
    const found = unixSignals.find(([n]) => n === num)
    if (!found) return null
    return { key: `instant:sig:${found[0]}`, title: `${found[1]} (${found[0]})`, subtitle: `${found[2]} · Copy name`, kind: 'calculator', content: found[1] }
  }
  const byName = /^(?:(?:sig|signal)\s+)?(sig[a-z0-9]{2,6})$/i.exec(text)
  if (!byName) return null
  const upper = byName[1]!.toUpperCase()
  const found = unixSignals.find(([, name]) => name === upper)
  if (!found) return null
  return { key: `instant:sig:${found[0]}`, title: `${found[1]} (${found[0]})`, subtitle: `${found[2]} · Copy signal number`, kind: 'calculator', content: String(found[0]) }
}

/** ASCII character <-> decimal/hex/binary lookup ("ascii 65", "ascii A"). */
export function asciiResult(raw: string): Result | null {
  const match = /^ascii\s+(.+)$/i.exec(raw.trim())
  if (!match) return null
  const token = match[1]!
  if (/^\d{1,3}$/.test(token)) {
    const code = Number(token)
    if (code < 0 || code > 127) return null
    const hex = `0x${code.toString(16).toUpperCase().padStart(2, '0')}`
    const bin = `0b${code.toString(2).padStart(8, '0')}`
    const glyph = code >= 32 && code <= 126 ? (code === 32 ? 'SPACE' : String.fromCharCode(code)) : `CTRL (${code})`
    return {
      key: `instant:ascii:${code}`,
      title: `${glyph} (${hex})`,
      subtitle: `ASCII Dec ${code} · ${bin} · Copy character`,
      kind: 'calculator',
      content: code >= 32 && code <= 126 ? String.fromCharCode(code) : hex,
    }
  }
  if (token.length === 1) {
    const code = token.charCodeAt(0)
    if (code > 127) return null
    const hex = `0x${code.toString(16).toUpperCase().padStart(2, '0')}`
    const bin = `0b${code.toString(2).padStart(8, '0')}`
    return {
      key: `instant:ascii:ch:${code}`,
      title: `${code} (${hex} · ${bin})`,
      subtitle: `ASCII code for "${token}" · Copy decimal`,
      kind: 'calculator',
      content: String(code),
    }
  }
  return null
}

const mimeTypes: Record<string, string> = {
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  ts: 'text/typescript',
  json: 'application/json',
  xml: 'application/xml',
  yaml: 'application/yaml',
  yml: 'application/yaml',
  toml: 'application/toml',
  csv: 'text/csv',
  txt: 'text/plain',
  md: 'text/markdown',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  mp4: 'video/mp4',
  webm: 'video/webm',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  pdf: 'application/pdf',
  zip: 'application/zip',
  gz: 'application/gzip',
  tar: 'application/x-tar',
  wasm: 'application/wasm',
  dmg: 'application/x-apple-diskimage',
}

/** MIME type lookup by file extension ("mime json", "mime .svg", "mime wasm"). */
export function mimeResult(raw: string): Result | null {
  const match = /^mime\s+\.?([a-z0-9]{1,8})$/i.exec(raw.trim())
  if (!match) return null
  const ext = match[1]!.toLowerCase()
  const mime = Object.hasOwn(mimeTypes, ext) ? mimeTypes[ext] : undefined
  if (!mime) return null
  return {
    key: `instant:mime:${ext}`,
    title: mime,
    subtitle: `MIME type for .${ext} · Copy Content-Type`,
    kind: 'calculator',
    content: mime,
  }
}

/** Fluid CSS clamp() generator ("clamp 16 24", "clamp 16 32 375 1440"). */
export function clampResult(raw: string): Result | null {
  const match = /^clamp\s+(\d+(?:\.\d+)?)(?:px)?\s+(\d+(?:\.\d+)?)(?:px)?(?:\s+(\d{3,4})(?:px)?\s+(\d{3,4})(?:px)?)?$/i.exec(raw.trim())
  if (!match) return null
  const minPx = Number(match[1])
  const maxPx = Number(match[2])
  const minVw = match[3] ? Number(match[3]) : 375
  const maxVw = match[4] ? Number(match[4]) : 1280
  if (!(minPx > 0) || !(maxPx > minPx) || !(maxVw > minVw)) return null
  const fmt = (n: number) => Number(n.toFixed(3)).toString()
  const minRem = minPx / 16
  const maxRem = maxPx / 16
  const slope = (maxPx - minPx) / (maxVw - minVw)
  const interceptRem = (minPx - slope * minVw) / 16
  const vw = slope * 100
  const sign = interceptRem >= 0 ? '+' : '-'
  const preferred = `${fmt(Math.abs(interceptRem))}rem ${sign} ${fmt(vw)}vw`
  const expr = interceptRem >= 0
    ? `clamp(${fmt(minRem)}rem, ${preferred}, ${fmt(maxRem)}rem)`
    : `clamp(${fmt(minRem)}rem, ${fmt(vw)}vw - ${fmt(Math.abs(interceptRem))}rem, ${fmt(maxRem)}rem)`
  return {
    key: `instant:clamp:${minPx}:${maxPx}:${minVw}:${maxVw}`,
    title: expr,
    subtitle: `Fluid CSS clamp (${minPx}px → ${maxPx}px across ${minVw}–${maxVw}px) · Copy`,
    kind: 'calculator',
    content: expr,
  }
}

const sizeBytes: Record<string, number> = { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 }
const speedBytesPerSec: Record<string, number> = { bps: 0.125, kbps: 125, mbps: 125_000, gbps: 125_000_000, 'b/s': 1, 'kb/s': 1e3, 'mb/s': 1e6, 'gb/s': 1e9 }

/** Download / transfer duration estimator ("dl 10 GB at 100 Mbps", "eta 2.5 GB at 50 MB/s"). */
export function transferTimeResult(raw: string): Result | null {
  const match = /^(?:dl|download|eta)\s+(\d+(?:\.\d+)?)\s*(tb|gb|mb|kb|tib|gib|mib|kib|b)\s+(?:at|@|on)\s+(\d+(?:\.\d+)?)\s*(gbps|mbps|kbps|bps|gb\/s|mb\/s|kb\/s|b\/s)$/i.exec(raw.trim())
  if (!match) return null
  const amount = Number(match[1])
  const speed = Number(match[3])
  const bytes = amount * sizeBytes[match[2]!.toLowerCase()]!
  const rate = speed * speedBytesPerSec[match[4]!.toLowerCase()]!
  if (!Number.isFinite(bytes) || !Number.isFinite(rate) || rate <= 0 || bytes <= 0) return null
  const totalSec = Math.round(bytes / rate)
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  const formatted = h > 0 ? `${h}h ${m}m ${s}s` : m > 0 ? `${m}m ${s}s` : `${totalSec < 1 ? '< 1' : s}s`
  const mbps = Number((rate / 1e6).toPrecision(4))
  return {
    key: `instant:dl:${bytes}:${rate}`,
    title: formatted,
    subtitle: `${match[1]} ${match[2]} at ${match[3]} ${match[4]} (${mbps} MB/s) · Copy duration`,
    kind: 'calculator',
    content: formatted,
  }
}

/** Fair cryptographic dice roller & coin flip ("roll 2d6", "roll d20", "roll 4d8+3", "coin", "flip"). */
export function diceResult(raw: string, randomInt = cryptoRandomInt): Result | null {
  const text = raw.trim()
  if (/^(?:coin|flip|coin\s*flip)$/i.test(text)) {
    const face = randomInt(0, 1) === 0 ? 'Heads' : 'Tails'
    return { key: 'instant:coin', title: face, subtitle: 'Coin flip · Copy result', kind: 'calculator', content: face }
  }
  const match = /^roll\s+(\d{0,2})d(\d{1,4})(?:\s*([+-])\s*(\d{1,4}))?$/i.exec(text)
  if (!match) return null
  const count = match[1] ? Number(match[1]) : 1
  const sides = Number(match[2])
  const mod = match[3] && match[4] ? (match[3] === '-' ? -Number(match[4]) : Number(match[4])) : 0
  if (count < 1 || count > 20 || sides < 2 || sides > 1000) return null
  const rolls: number[] = []
  let sum = mod
  for (let i = 0; i < count; i++) {
    const r = randomInt(1, sides)
    rolls.push(r)
    sum += r
  }
  const detail = count === 1 && mod === 0 ? `${count}d${sides}` : `[${rolls.join(', ')}]${mod ? (mod > 0 ? ` + ${mod}` : ` - ${Math.abs(mod)}`) : ''}`
  return {
    key: `instant:dice:${count}d${sides}`,
    title: `${sum} (${detail})`,
    subtitle: `Dice roll (${text.slice(5).trim()}) · Copy total`,
    kind: 'calculator',
    content: String(sum),
  }
}

/** Bounded local regex tester ("regex /\d+/g order 42 item 99"). Rejects nested quantifiers to stay instant. */
export function regexResult(raw: string): Result | null {
  const match = /^regex\s+\/([^\n/]{1,80})\/([gimsuy]{0,6})\s+([\s\S]{1,300})$/i.exec(raw.trim())
  if (!match) return null
  const source = match[1]!
  const flags = match[2]!
  const sample = match[3]!
  // Reject obvious nested quantifiers like (a+)+ or (.*)* to prevent ReDoS.
  if (/\([^)]*[+*][^)]*\)[+*{]/.test(source)) return null
  try {
    const re = new RegExp(source, flags)
    if (flags.includes('g')) {
      const found = Array.from(sample.matchAll(re)).slice(0, 20).map(m => m[0])
      if (!found.length) return { key: 'instant:regex:none', title: 'No match', subtitle: `/${source}/${flags} · 0 matches`, kind: 'calculator', content: '' }
      const joined = found.join(', ')
      return {
        key: `instant:regex:${found.length}`,
        title: `${found.length} ${found.length === 1 ? 'match' : 'matches'}: ${joined.length > 64 ? `${joined.slice(0, 63)}…` : joined}`,
        subtitle: `/${source}/${flags} · Copy matches`,
        kind: 'calculator',
        content: joined,
      }
    }
    const found = re.exec(sample)
    if (!found) return { key: 'instant:regex:none', title: 'No match', subtitle: `/${source}/${flags} · 0 matches`, kind: 'calculator', content: '' }
    return {
      key: `instant:regex:1:${found.index}`,
      title: `Match at index ${found.index}: "${found[0]}"`,
      subtitle: `/${source}/${flags} · Copy match`,
      kind: 'calculator',
      content: found[0],
    }
  }
  catch { return null }
}

const crockford32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** Cryptographically valid 26-character Crockford Base32 ULID ("ulid"). */
export function ulidResult(raw: string, now = Date.now()): Result | null {
  if (!/^ulid$/i.test(raw.trim())) return null
  let ts = Math.max(0, Math.floor(now))
  const timeChars = new Array<string>(10)
  for (let i = 9; i >= 0; i--) {
    timeChars[i] = crockford32[ts % 32]!
    ts = Math.floor(ts / 32)
  }
  const randBytes = new Uint8Array(16)
  crypto.getRandomValues(randBytes)
  let randChars = ''
  for (let i = 0; i < 16; i++) randChars += crockford32[randBytes[i]! & 31]!
  const id = timeChars.join('') + randChars
  return {
    key: 'instant:ulid',
    title: id,
    subtitle: 'ULID (time-ordered, Crockford Base32) · Copy ID',
    kind: 'calculator',
    content: id,
  }
}

/** Human-readable byte formatter ("bytes 1048576", "bytes 1536000000"). */
export function bytesResult(raw: string): Result | null {
  const match = /^bytes\s+(\d{1,16})$/i.exec(raw.trim())
  if (!match) return null
  const n = Number(match[1])
  if (!Number.isFinite(n) || n < 0) return null
  const fmt = (value: number, base: number, units: readonly string[]) => {
    let v = value
    let u = 0
    while (v >= base && u < units.length - 1) {
      v /= base
      u++
    }
    return `${Number(v.toPrecision(4))} ${units[u]}`
  }
  const iec = fmt(n, 1024, ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'])
  const si = fmt(n, 1000, ['B', 'KB', 'MB', 'GB', 'TB', 'PB'])
  return {
    key: `instant:bytes:${n}`,
    title: iec === si ? iec : `${iec} (${si})`,
    subtitle: `${n.toLocaleString()} bytes · Copy binary size`,
    kind: 'calculator',
    content: iec,
  }
}

/** Compound interest quick calculator ("compound 10000 7% 10y"). */
export function compoundResult(raw: string): Result | null {
  const match = /^compound\s+\$?([\d,]+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)%?\s+(\d+(?:\.\d+)?)\s*(?:y|yr|yrs|years?)?$/i.exec(raw.trim())
  if (!match || !/\d/.test(match[1]!)) return null
  const principal = Number(match[1]!.replaceAll(',', ''))
  const ratePct = Number(match[2])
  const years = Number(match[3])
  if (!(principal > 0) || ratePct < 0 || ratePct > 1000 || years < 0 || years > 200) return null
  const finalVal = principal * ((1 + ratePct / 100) ** years)
  if (!Number.isFinite(finalVal)) return null
  const gain = finalVal - principal
  const gainPct = ((gain / principal) * 100).toFixed(1)
  const formatted = finalVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return {
    key: `instant:compound:${principal}:${ratePct}:${years}`,
    title: `$${formatted} (+${gainPct}%)`,
    subtitle: `$${principal.toLocaleString()} at ${ratePct}% for ${years}y (+$${gain.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) · Copy total`,
    kind: 'calculator',
    content: finalVal.toFixed(2),
  }
}

/** Reading & speaking time estimator ("readtime 1500"). */
export function readtimeResult(raw: string): Result | null {
  const match = /^(?:readtime|reading\s+time)\s+(\d{1,7})(?:\s+words?)?$/i.exec(raw.trim())
  if (!match) return null
  const words = Number(match[1])
  if (words <= 0) return null
  const readMins = Math.max(1, Math.round(words / 220))
  const speakMins = Math.max(1, Math.round(words / 150))
  return {
    key: `instant:readtime:${words}`,
    title: `${readMins} min read · ${speakMins} min speaking`,
    subtitle: `${words.toLocaleString()} words (220 wpm read / 150 wpm speak) · Copy read time`,
    kind: 'calculator',
    content: `${readMins} min`,
  }
}

const cssNamedColors: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  cyan: '#00ffff',
  magenta: '#ff00ff',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  maroon: '#800000',
  olive: '#808000',
  lime: '#00ff00',
  aqua: '#00ffff',
  teal: '#008080',
  navy: '#000080',
  fuchsia: '#ff00ff',
  purple: '#800080',
  orange: '#ffa500',
  pink: '#ffc0cb',
  coral: '#ff7f50',
  crimson: '#dc143c',
  tomato: '#ff6347',
  gold: '#ffd700',
  indigo: '#4b0082',
  violet: '#ee82ee',
  plum: '#dda0dd',
  salmon: '#fa8072',
  khaki: '#f0e68c',
  turquoise: '#40e0d0',
  orchid: '#da70d6',
  chocolate: '#d2691e',
  sienna: '#a0522d',
  ivory: '#fffff0',
  beige: '#f5f5dc',
  linen: '#faf0e6',
  lavender: '#e6e6fa',
  mintcream: '#f5fffa',
  slategray: '#708090',
  slateblue: '#6a5acd',
  steelblue: '#4682b4',
  dodgerblue: '#1e90ff',
  cornflowerblue: '#6495ed',
  rebeccapurple: '#663399',
  mediumseagreen: '#3cb371',
  darkorange: '#ff8c00',
  hotpink: '#ff69b4',
}

/** Named CSS color lookup with live swatch ("css rebeccapurple", "css coral"). */
export function cssColorResult(raw: string): Result | null {
  const match = /^css\s+([a-z]{3,20})$/i.exec(raw.trim())
  if (!match) return null
  const name = match[1]!.toLowerCase()
  const hex = Object.hasOwn(cssNamedColors, name) ? cssNamedColors[name] : undefined
  if (!hex) return null
  const rgb = parseHexRgb(hex)!
  return {
    key: `instant:csscolor:${name}`,
    title: `${hex} · rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`,
    subtitle: `CSS named color "${name}" · Copy hex`,
    kind: 'calculator',
    content: hex,
    color: hex,
  }
}

/** Generate a 5-step color shade scale with live swatches ("shades #3b82f6"). */
export function colorShadesResults(raw: string): Result[] {
  const match = /^shades\s+(#[0-9a-f]{3}|#[0-9a-f]{6})$/i.exec(raw.trim())
  if (!match) return []
  const base = parseHexRgb(match[1]!)
  if (!base) return []
  const steps: readonly [label: string, target: number, t: number][] = [
    ['Lighter +30%', 255, 0.3],
    ['Light +15%', 255, 0.15],
    ['Base', 0, 0],
    ['Dark -15%', 0, 0.15],
    ['Darker -30%', 0, 0.3],
  ]
  return steps.map(([label, target, t], idx) => {
    const hex = rgbToHex(base[0] + (target - base[0]) * t, base[1] + (target - base[1]) * t, base[2] + (target - base[2]) * t)
    return {
      key: `instant:shade:${idx}:${hex}`,
      title: `${hex} · ${label}`,
      subtitle: `Shade of ${match[1]!.toLowerCase()} · Copy hex`,
      kind: 'calculator',
      content: hex,
      color: hex,
    }
  })
}

/** Tip and split-bill calculator ("tip 18% on 85", "split 142.50 by 4", "tip 20% on 120 by 3"). */
export function tipSplitResult(raw: string): Result | null {
  const text = raw.trim()
  const tip = /^tip\s+(\d+(?:\.\d+)?)%?\s+(?:on|of)\s+\$?(\d+(?:\.\d+)?)(?:\s+(?:by|\/|split)\s+(\d{1,3}))?$/i.exec(text)
  if (tip) {
    const pct = Number(tip[1])
    const bill = Number(tip[2])
    const people = tip[3] ? Number(tip[3]) : 1
    if (!(bill > 0) || pct < 0 || pct > 200 || people < 1) return null
    const tipAmt = bill * (pct / 100)
    const total = bill + tipAmt
    if (people > 1) {
      const each = total / people
      return {
        key: `instant:tip:${bill}:${pct}:${people}`,
        title: `$${each.toFixed(2)} each ($${tipAmt.toFixed(2)} tip · $${total.toFixed(2)} total)`,
        subtitle: `${pct}% tip on $${bill.toFixed(2)} split ${people} ways · Copy per-person`,
        kind: 'calculator',
        content: each.toFixed(2),
      }
    }
    return {
      key: `instant:tip:${bill}:${pct}`,
      title: `$${tipAmt.toFixed(2)} tip · $${total.toFixed(2)} total`,
      subtitle: `${pct}% tip on $${bill.toFixed(2)} · Copy total`,
      kind: 'calculator',
      content: total.toFixed(2),
    }
  }
  const split = /^split\s+\$?(\d+(?:\.\d+)?)\s+(?:by|\/|between|among)\s+(\d{1,4})$/i.exec(text)
  if (!split) return null
  const amount = Number(split[1])
  const ways = Number(split[2])
  if (!(amount > 0) || ways < 1) return null
  const each = amount / ways
  return {
    key: `instant:split:${amount}:${ways}`,
    title: `$${each.toFixed(2)} each`,
    subtitle: `$${amount.toFixed(2)} split ${ways} ways · Copy per-person`,
    kind: 'calculator',
    content: each.toFixed(2),
  }
}

/** Weekday and relative offset lookup for a calendar date ("day 2026-12-25", "weekday 2027-01-01"). */
export function weekdayResult(raw: string, now = Date.now()): Result | null {
  const match = /^(?:day|weekday)\s+(\d{4})-(\d{2})-(\d{2})$/i.exec(raw.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const d = new Date(year, month - 1, day)
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null
  const today = new Date(now)
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  const diffDays = Math.round((d.getTime() - todayStart) / 86_400_000)
  const rel = diffDays === 0 ? 'Today' : diffDays === 1 ? 'Tomorrow' : diffDays === -1 ? 'Yesterday' : diffDays > 0 ? `in ${diffDays} days` : `${Math.abs(diffDays)} days ago`
  const weekday = d.toLocaleDateString('en-US', { weekday: 'long' })
  const pretty = d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })
  return {
    key: `instant:day:${match[1]}-${match[2]}-${match[3]}`,
    title: `${pretty} (${rel})`,
    subtitle: `Calendar date · Copy weekday (${weekday})`,
    kind: 'calculator',
    content: weekday,
  }
}

/** Normalize MAC addresses into colon, hyphen, and Cisco dot formats ("mac 001122334455"). */
export function macAddressResults(raw: string): Result[] {
  const match = /^mac\s+([0-9a-f:.\- ]{12,23})$/i.exec(raw.trim())
  if (!match) return []
  const hex = match[1]!.replace(/[^0-9a-f]/gi, '').toLowerCase()
  if (hex.length !== 12) return []
  const pairs = hex.match(/.{2}/g)!
  const colon = pairs.join(':')
  const hyphen = pairs.join('-')
  const cisco = `${hex.slice(0, 4)}.${hex.slice(4, 8)}.${hex.slice(8, 12)}`
  return [
    { key: `instant:mac:colon:${hex}`, title: colon, subtitle: `MAC address (colon) · ${hyphen} · ${cisco} · Copy`, kind: 'calculator', content: colon },
    { key: `instant:mac:cisco:${hex}`, title: cisco, subtitle: `MAC address (Cisco) · Copy`, kind: 'calculator', content: cisco },
  ]
}

const morseMap: Record<string, string> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---',
  K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-',
  U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
}
const reverseMorseMap = Object.fromEntries(Object.entries(morseMap).map(([ch, code]) => [code, ch]))

/** Offline ITU Morse code encoder & decoder ("morse sos", "unmorse ... --- ..."). */
export function morseResult(raw: string): Result | null {
  const text = raw.trim()
  const enc = /^morse\s+([a-z0-9 ]{1,120})$/i.exec(text)
  if (enc) {
    const out = enc[1]!.trim().toUpperCase().split(/\s+/).map(word => Array.from(word).map(c => morseMap[c] || '').filter(Boolean).join(' ')).join(' / ')
    if (!out) return null
    return { key: 'instant:morse', title: out, subtitle: 'Morse code · Copy result', kind: 'calculator', content: out }
  }
  const dec = /^unmorse\s+([.\-/ ]{1,300})$/i.exec(text)
  if (!dec) return null
  const out = dec[1]!.trim().split(/\s*\/\s*/).map(word => word.split(/\s+/).map(sym => reverseMorseMap[sym] || '').join('')).join(' ').trim()
  if (!out) return null
  return { key: 'instant:unmorse', title: out, subtitle: 'Decoded Morse · Copy text', kind: 'calculator', content: out }
}

/** Ordinal & scientific notation helpers ("ord 42" -> "42nd", "sci 1250000" -> "1.25e6"). */
export function numberFormatResult(raw: string): Result | null {
  const text = raw.trim()
  const ord = /^ord\s+(\d{1,12})$/i.exec(text)
  if (ord) {
    const n = Number(ord[1])
    const mod100 = n % 100
    const suffix = mod100 >= 11 && mod100 <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'
    const out = `${n.toLocaleString()}${suffix}`
    return { key: `instant:ord:${n}`, title: out, subtitle: 'Ordinal number · Copy result', kind: 'calculator', content: `${n}${suffix}` }
  }
  const sci = /^sci\s+([-+]?\d+(?:\.\d+)?)$/i.exec(text)
  if (!sci) return null
  const n = Number(sci[1])
  if (!Number.isFinite(n)) return null
  const out = n.toExponential(4).replace(/\.?0+e/, 'e').replace('e+', 'e')
  return { key: `instant:sci:${n}`, title: out, subtitle: `Scientific notation for ${n.toLocaleString()} · Copy`, kind: 'calculator', content: out }
}

/** Instant answers evaluated locally on every query before web fallback. */
export function instantResults(query: string, options: InstantOptions = {}): Result[] {
  const bang = bangSearchResult(query)
  if (bang) return [bang]
  const tzConv = timezoneConvertResult(query, options.now?.())
  if (tzConv) return [tzConv]
  const tw = tailwindSpacingResult(query)
  if (tw) return [tw]
  const sv = semverResults(query)
  if (sv.length) return sv
  const ulid = ulidResult(query, options.now?.())
  if (ulid) return [ulid]
  const tok = tokenResult(query)
  if (tok) return [tok]
  const bytes = bytesResult(query)
  if (bytes) return [bytes]
  const comp = compoundResult(query)
  if (comp) return [comp]
  const rt = readtimeResult(query)
  if (rt) return [rt]
  const cssCol = cssColorResult(query)
  if (cssCol) return [cssCol]
  const shades = colorShadesResults(query)
  if (shades.length) return shades
  const tip = tipSplitResult(query)
  if (tip) return [tip]
  const wd = weekdayResult(query, options.now?.())
  if (wd) return [wd]
  const macs = macAddressResults(query)
  if (macs.length) return macs
  const morse = morseResult(query)
  if (morse) return [morse]
  const numFmt = numberFormatResult(query)
  if (numFmt) return [numFmt]
  const mix = colorMixResult(query)
  if (mix) return [mix]
  const ip = ipInfoResult(query)
  if (ip) return [ip]
  const sig = signalResult(query)
  if (sig) return [sig]
  const asc = asciiResult(query)
  if (asc) return [asc]
  const mime = mimeResult(query)
  if (mime) return [mime]
  const clamp = clampResult(query)
  if (clamp) return [clamp]
  const xfer = transferTimeResult(query)
  if (xfer) return [xfer]
  const dice = diceResult(query, options.randomInt)
  if (dice) return [dice]
  const rx = regexResult(query)
  if (rx) return [rx]
  const http = httpStatusResult(query)
  if (http) return [http]
  const port = portResult(query)
  if (port) return [port]
  const chmod = chmodResult(query)
  if (chmod) return [chmod]
  const cidr = cidrResult(query)
  if (cidr) return [cidr]
  const roman = romanResult(query)
  if (roman) return [roman]
  const duration = durationResult(query)
  if (duration) return [duration]
  const aspect = aspectResult(query)
  if (aspect) return [aspect]
  const pctChange = percentChangeResult(query)
  if (pctChange) return [pctChange]
  const qs = queryStringResult(query)
  if (qs) return [qs]
  const d2e = dateToEpochResult(query)
  if (d2e) return [d2e]
  const wk = weekResult(query, options.now?.())
  if (wk) return [wk]
  const hash = hashResult(query)
  if (hash) return [hash]
  const secret = passwordResult(query)
  if (secret) return [secret]
  const uni = unicodeResult(query)
  if (uni) return [uni]
  const lorem = loremResult(query)
  if (lorem) return [lorem]
  const relDate = relativeDateResult(query, options.now?.())
  if (relDate) return [relDate]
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
