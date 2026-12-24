import { parsePreference } from './preferences'

export const allowedExpansionPrefixes = [';', '//', '!', '::', '/', ''] as const
export const allowedExpansionSuffixes = ['', ' ', ';'] as const

export interface SnippetExpansionSettings {
  /** Global master switch. Off until explicitly opted in. */
  enabled: boolean
  /** Shared prefix typed before every snippet keyword (e.g. `;` -> `;email`). */
  prefix: string
  /** Optional shared suffix typed after every snippet keyword (e.g. space). */
  suffix: string
}

export const defaultSnippetExpansionSettings: SnippetExpansionSettings = {
  enabled: false,
  prefix: ';',
  suffix: '',
}

/** Parse persisted JSON preference for inline snippet expansion. Always defaults to OFF. */
export function readSnippetExpansionSettings(raw: string | undefined): SnippetExpansionSettings {
  const saved = parsePreference(raw)
  const prefix = typeof saved.prefix === 'string' && (allowedExpansionPrefixes as readonly string[]).includes(saved.prefix)
    ? saved.prefix
    : defaultSnippetExpansionSettings.prefix
  const suffix = typeof saved.suffix === 'string' && (allowedExpansionSuffixes as readonly string[]).includes(saved.suffix)
    ? saved.suffix
    : defaultSnippetExpansionSettings.suffix
  // Guardrail: at least a prefix or a suffix must be active so ordinary words are never swallowed.
  const effectivePrefix = !prefix && !suffix ? ';' : prefix
  return {
    enabled: saved.enabled === true,
    prefix: effectivePrefix,
    suffix,
  }
}

const validKeyword = /^[a-zA-Z0-9._-]{1,40}$/

/** Validate a per-snippet expansion keyword (1–40 non-whitespace characters). */
export function validateExpandKeyword(raw: string): string | null {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return ''
  return validKeyword.test(trimmed) ? trimmed : null
}

/** Combine shared prefix/suffix with a snippet keyword into the exact typed trigger token. */
export function buildTriggerToken(keyword: string, settings: Pick<SnippetExpansionSettings, 'prefix' | 'suffix'>): string | null {
  const clean = validateExpandKeyword(keyword)
  if (!clean) return null
  if (!settings.prefix && !settings.suffix) return null
  return `${settings.prefix}${clean}${settings.suffix}`
}

export interface ExpandableSnippet {
  id: number
  title: string
  content: string
  expandKeyword: string
  autoExpand: boolean
}

export interface ExpansionMatch {
  snippet: ExpandableSnippet
  trigger: string
  /** Number of characters to erase via Backspace before pasting the expanded text. */
  backspaces: number
}

const maxBufferLength = 64
const boundaryChar = /[\s([{'"`.,:;!?<>/-]/

/**
 * Pure in-memory ring-buffer matcher for inline snippet expansion.
 *
 * Privacy invariant: holds at most 64 recent characters strictly in volatile memory,
 * never writes to disk, and never emits logs of typed input.
 */
export class InlineSnippetMatcher {
  private buffer = ''
  private triggers: { trigger: string, snippet: ExpandableSnippet }[] = []

  constructor(snippets: readonly ExpandableSnippet[] = [], settings: Pick<SnippetExpansionSettings, 'prefix' | 'suffix'> = defaultSnippetExpansionSettings) {
    this.update(snippets, settings)
  }

  /** Rebuild the in-memory trigger table (longest triggers checked first). */
  update(snippets: readonly ExpandableSnippet[], settings: Pick<SnippetExpansionSettings, 'prefix' | 'suffix'>): void {
    const next: { trigger: string, snippet: ExpandableSnippet }[] = []
    const seen = new Set<string>()
    for (const snippet of snippets) {
      if (!snippet.autoExpand) continue
      const trigger = buildTriggerToken(snippet.expandKeyword, settings)
      if (!trigger || seen.has(trigger)) continue
      seen.add(trigger)
      next.push({ trigger, snippet })
    }
    next.sort((a, b) => b.trigger.length - a.trigger.length)
    this.triggers = next
  }

  get activeCount(): number {
    return this.triggers.length
  }

  /** Clear the volatile buffer immediately (e.g. on Escape, Return, arrow keys, or focus change). */
  reset(): void {
    this.buffer = ''
  }

  /** Handle Backspace in the volatile buffer. */
  backspace(): void {
    if (this.buffer.length > 0) this.buffer = this.buffer.slice(0, -1)
  }

  /** Feed one typed character and return a matching enabled snippet if a trigger boundary just completed. */
  feed(character: string): ExpansionMatch | null {
    if (!character || character.length !== 1) return null
    if (character === '\n' || character === '\r' || character === '\t' || character === '\x1b') {
      this.reset()
      return null
    }
    this.buffer = (this.buffer + character).slice(-maxBufferLength)
    for (let i = 0; i < this.triggers.length; i++) {
      const entry = this.triggers[i]!
      if (!this.buffer.endsWith(entry.trigger)) continue
      const beforeIndex = this.buffer.length - entry.trigger.length - 1
      if (beforeIndex >= 0 && !boundaryChar.test(this.buffer[beforeIndex]!)) continue
      this.reset()
      return {
        snippet: entry.snippet,
        trigger: entry.trigger,
        backspaces: entry.trigger.length,
      }
    }
    return null
  }
}
