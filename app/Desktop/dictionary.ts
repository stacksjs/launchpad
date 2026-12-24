import { CString, dlopen, FFIType, ptr } from 'bun:ffi'
import type { DictionaryLookupResponse, DictionaryMode } from '../../resources/functions/dictionary'

const kCFStringEncodingUTF8 = 0x08000100
const maxWordLength = 80
const cacheLimit = 128

interface NativeDictionaryBindings {
  cf: {
    CFStringCreateWithCString: (alloc: null, bytes: ReturnType<typeof ptr>, encoding: number) => ReturnType<typeof ptr> | null
    CFStringGetLength: (ref: ReturnType<typeof ptr>) => bigint | number
    CFStringGetMaximumSizeForEncoding: (len: number, encoding: number) => bigint | number
    CFStringGetCString: (ref: ReturnType<typeof ptr>, buf: ReturnType<typeof ptr>, maxSize: number, encoding: number) => boolean
    CFRelease: (ref: ReturnType<typeof ptr>) => void
  }
  cs: {
    DCSCopyTextDefinition: (dict: null, text: ReturnType<typeof ptr>, loc: number, len: number) => ReturnType<typeof ptr> | null
  }
}

let bindings: NativeDictionaryBindings | null | undefined

function loadBindings(): NativeDictionaryBindings | null {
  if (bindings !== undefined) return bindings
  if (process.platform !== 'darwin') {
    bindings = null
    return null
  }
  try {
    const cf = dlopen('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation', {
      CFStringCreateWithCString: { args: [FFIType.ptr, FFIType.cstring, FFIType.u32], returns: FFIType.ptr },
      CFStringGetLength: { args: [FFIType.ptr], returns: FFIType.i64 },
      CFStringGetMaximumSizeForEncoding: { args: [FFIType.i64, FFIType.u32], returns: FFIType.i64 },
      CFStringGetCString: { args: [FFIType.ptr, FFIType.ptr, FFIType.i64, FFIType.u32], returns: FFIType.bool },
      CFRelease: { args: [FFIType.ptr], returns: FFIType.void },
    })
    const cs = dlopen('/System/Library/Frameworks/CoreServices.framework/CoreServices', {
      DCSCopyTextDefinition: { args: [FFIType.ptr, FFIType.ptr, FFIType.i64, FFIType.i64], returns: FFIType.ptr },
    })
    bindings = { cf: cf.symbols as unknown as NativeDictionaryBindings['cf'], cs: cs.symbols as unknown as NativeDictionaryBindings['cs'] }
    return bindings
  }
  catch {
    bindings = null
    return null
  }
}

/**
 * Look up a word offline in macOS CoreServices Dictionary Services (`DCSCopyTextDefinition`).
 * Runs in-process via FFI (< 1ms) with zero subprocesses and zero network traffic.
 */
export function lookupSystemDefinition(word: string): string | null {
  const clean = word.trim().slice(0, maxWordLength)
  if (!clean) return null
  const loaded = loadBindings()
  if (!loaded) return null
  const utf8 = Buffer.from(`${clean}\0`, 'utf8')
  const cfWord = loaded.cf.CFStringCreateWithCString(null, ptr(utf8), kCFStringEncodingUTF8)
  if (!cfWord) return null
  try {
    const cfLen = Number(loaded.cf.CFStringGetLength(cfWord))
    const cfDef = loaded.cs.DCSCopyTextDefinition(null, cfWord, 0, cfLen)
    if (!cfDef) return null
    try {
      const defLen = Number(loaded.cf.CFStringGetLength(cfDef))
      const maxBytes = Number(loaded.cf.CFStringGetMaximumSizeForEncoding(defLen, kCFStringEncodingUTF8)) + 1
      if (!Number.isFinite(maxBytes) || maxBytes <= 1 || maxBytes > 256 * 1024) return null
      const out = Buffer.alloc(maxBytes)
      if (!loaded.cf.CFStringGetCString(cfDef, ptr(out), maxBytes, kCFStringEncodingUTF8)) return null
      return new CString(ptr(out)).toString().trim() || null
    }
    finally {
      loaded.cf.CFRelease(cfDef)
    }
  }
  finally {
    loaded.cf.CFRelease(cfWord)
  }
}

const spellCheckScript = `
ObjC.import("AppKit");
function run(argv) {
  var word = String(argv[0] || "").trim();
  if (!word) return JSON.stringify({ misspelled: false, suggestions: [] });
  var checker = $.NSSpellChecker.sharedSpellChecker;
  var range = checker.checkSpellingOfStringStartingAt(word, 0);
  var misspelled = range.length > 0;
  var suggestions = [];
  if (misspelled) {
    var lang = checker.language ? ObjC.unwrap(checker.language) : "en";
    var guesses = checker.guessesForWordRangeInStringLanguageInSpellDocumentWithTag(range, word, lang, 0);
    var count = guesses ? Math.min(guesses.count, 8) : 0;
    for (var i = 0; i < count; i++) {
      var item = ObjC.unwrap(guesses.objectAtIndex(i));
      if (typeof item === "string" && item.trim()) suggestions.push(item.trim());
    }
  }
  return JSON.stringify({ misspelled: misspelled, suggestions: suggestions });
}
`

export interface SpellCheckResult {
  misspelled: boolean
  suggestions: string[]
  available: boolean
}

/**
 * Offline macOS spell-check via `NSSpellChecker`. User text is passed strictly via argv,
 * never interpolated into script source, and bounded by a 2s timeout.
 */
export async function checkSystemSpelling(word: string, signal?: AbortSignal): Promise<SpellCheckResult> {
  const clean = word.trim().slice(0, maxWordLength)
  if (!clean || process.platform !== 'darwin') return { misspelled: false, suggestions: [], available: false }
  let proc: ReturnType<typeof Bun.spawn>
  try {
    proc = Bun.spawn(['/usr/bin/osascript', '-l', 'JavaScript', '-e', spellCheckScript, clean], {
      stdout: 'pipe',
      stderr: 'ignore',
      stdin: 'ignore',
    })
  }
  catch {
    return { misspelled: false, suggestions: [], available: false }
  }
  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    try { proc.kill('SIGKILL') }
    catch { /* already finished */ }
  }
  const timer = setTimeout(stop, 2000)
  timer.unref?.()
  signal?.addEventListener('abort', stop, { once: true })
  try {
    const output = await new Response(proc.stdout as ReadableStream<Uint8Array>).text()
    const code = await proc.exited
    if (code !== 0 || !output.trim()) return { misspelled: false, suggestions: [], available: false }
    const parsed = JSON.parse(output.trim()) as { misspelled?: boolean, suggestions?: unknown }
    const suggestions = Array.isArray(parsed.suggestions)
      ? parsed.suggestions.filter((item): item is string => typeof item === 'string' && item.length > 0).slice(0, 8)
      : []
    return { misspelled: Boolean(parsed.misspelled), suggestions, available: true }
  }
  catch {
    return { misspelled: false, suggestions: [], available: false }
  }
  finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

export interface DictionaryPorts {
  define?: (word: string) => string | null | Promise<string | null>
  spell?: (word: string, signal?: AbortSignal) => Promise<SpellCheckResult>
}

export function createDictionaryApi(ports: DictionaryPorts = {}) {
  const define = ports.define ?? lookupSystemDefinition
  const spell = ports.spell ?? checkSystemSpelling
  const cache = new Map<string, DictionaryLookupResponse>()

  function remember(key: string, value: DictionaryLookupResponse) {
    cache.delete(key)
    cache.set(key, value)
    while (cache.size > cacheLimit) cache.delete(cache.keys().next().value!)
  }

  return async (request: Request): Promise<Response | null> => {
    const url = new URL(request.url)
    if (url.pathname !== '/api/dictionary' || request.method !== 'GET') return null
    const headers = { 'cache-control': 'private, no-store' }
    const word = (url.searchParams.get('q') ?? '').trim().slice(0, maxWordLength)
    const mode: DictionaryMode = url.searchParams.get('mode') === 'spell' ? 'spell' : 'define'
    if (!word) return Response.json({ data: { word: '', mode, definition: null, misspelled: false, suggestions: [], available: true } }, { headers })

    const key = `${mode}\0${word.toLocaleLowerCase()}`
    const cached = cache.get(key)
    if (cached) return Response.json({ data: cached }, { headers })

    const definition = await Promise.resolve(define(word)).catch(() => null)
    // Skip subprocess spellcheck when a direct definition was already found in `define` mode.
    const needsSpell = mode === 'spell' || !definition
    const spellOutcome = needsSpell
      ? await spell(word, request.signal).catch((): SpellCheckResult => ({ misspelled: false, suggestions: [], available: false }))
      : { misspelled: false, suggestions: [], available: true }

    const result: DictionaryLookupResponse = {
      word,
      mode,
      definition,
      misspelled: spellOutcome.misspelled,
      suggestions: spellOutcome.suggestions,
      available: Boolean(definition) || spellOutcome.available || process.platform === 'darwin',
    }
    if (!request.signal.aborted) remember(key, result)
    return Response.json({ data: result }, { headers })
  }
}
