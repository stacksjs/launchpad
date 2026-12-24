import type { Result } from './search'

export type DictionaryMode = 'define' | 'spell'

export interface DictionaryQuery {
  mode: DictionaryMode
  word: string
}

export interface ParsedDefinition {
  headword: string
  pronunciation: string
  partOfSpeech: string
  summary: string
  fullText: string
}

export interface DictionaryLookupResponse {
  word: string
  mode: DictionaryMode
  definition: string | null
  misspelled: boolean
  suggestions: readonly string[]
  available: boolean
}

const definePrefix = /^(?:define|def|dict|dictionary|meaning)\s+(.+)$/i
const spellPrefix = /^(?:spell|spelling|spellcheck)\s+(.+)$/i
const maxWordLength = 80

/** Clean the looked-up term while preserving apostrophes, hyphens, spaces and Unicode letters. */
function cleanWord(raw: string): string {
  return raw
    .trim()
    .replace(/^["'“”‘’([{\s]+|["'“”‘’)\]}.,!?;:\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, maxWordLength)
}

/** Match explicit dictionary (`define <word>`, `dict <word>`) or spell-check (`spell <word>`) queries. */
export function parseDictionaryQuery(input: string): DictionaryQuery | null {
  const trimmed = (input || '').trim()
  if (!trimmed) return null
  const def = definePrefix.exec(trimmed)
  if (def) {
    const word = cleanWord(def[1] ?? '')
    return word.length >= 1 ? { mode: 'define', word } : null
  }
  const spell = spellPrefix.exec(trimmed)
  if (spell) {
    const word = cleanWord(spell[1] ?? '')
    return word.length >= 1 ? { mode: 'spell', word } : null
  }
  return null
}

const partsOfSpeech = ['noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'interjection', 'exclamation', 'determiner', 'abbreviation', 'prefix', 'suffix']
const posPattern = new RegExp(`\\b(${partsOfSpeech.join('|')})\\b\\s+(.+)`, 'i')

/**
 * Parse raw plain text returned by macOS `DCSCopyTextDefinition` into structured metadata
 * (headword, pronunciation, part of speech, concise one-line summary, and readable full text).
 */
export function parseSystemDefinition(word: string, raw: string): ParsedDefinition {
  const normalized = (raw || '').replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
  if (!normalized) {
    return { headword: word, pronunciation: '', partOfSpeech: '', summary: '', fullText: '' }
  }
  const pronMatch = /\|\s*([^|]{1,64}?)\s*\|/.exec(normalized)
  const pronunciation = pronMatch ? pronMatch[1]!.trim() : ''
  const afterPron = pronMatch ? normalized.slice(pronMatch.index + pronMatch[0].length).trim() : normalized

  const posMatch = posPattern.exec(afterPron)
  const partOfSpeech = posMatch ? posMatch[1]!.toLowerCase() : ''
  const body = (posMatch ? posMatch[2]! : afterPron).trim()

  // Extract a crisp first definition sentence for the palette row subtitle.
  const clipped = body.split(/\b(?:ORIGIN|DERIVATIVES|PHRASES|USAGE|ARCHAIC)\b/)[0]!.trim()
  const firstClause = clipped.replace(/^1\s+/, '').split(/\s+\d+\s+/)[0]!.trim()
  const summary = firstClause.length > 180 ? `${firstClause.slice(0, 177).trimEnd()}…` : firstClause

  // Format a clean Markdown document for Detail preview (Cmd+Y).
  const sections: string[] = []
  const header = pronunciation ? `## ${word} · /${pronunciation}/` : `## ${word}`
  sections.push(header)
  if (partOfSpeech) sections.push(`*${partOfSpeech}*`)
  const formattedBody = body
    .replace(/\s+(ORIGIN|DERIVATIVES|PHRASES|USAGE)\b/g, '\n\n### $1\n')
    .replace(/\s+•\s+/g, '\n- ')
    .trim()
  if (formattedBody) sections.push(formattedBody)
  const fullText = sections.join('\n\n')

  return { headword: word, pronunciation, partOfSpeech, summary: summary || normalized.slice(0, 180), fullText }
}

/** Turn an offline macOS dictionary & spell-check response into palette rows. */
export function dictionaryResults(payload: DictionaryLookupResponse): Result[] {
  const word = payload.word.trim()
  if (!word) return []
  const rows: Result[] = []
  const parsed = payload.definition ? parseSystemDefinition(word, payload.definition) : null

  if (payload.mode === 'spell') {
    if (!payload.misspelled) {
      rows.push({
        key: `dictionary:ok:${word.toLowerCase()}`,
        title: word,
        subtitle: 'Spelled correctly · Copy word',
        kind: 'dictionary',
        content: word,
        detail: word,
      })
    }
    else {
      for (const suggestion of payload.suggestions.slice(0, 8)) {
        rows.push({
          key: `dictionary:spell:${suggestion.toLowerCase()}`,
          title: suggestion,
          subtitle: `Spelling correction for "${word}" · Copy word`,
          kind: 'dictionary',
          content: suggestion,
          detail: suggestion,
        })
      }
    }
    if (parsed?.summary) {
      const label = [parsed.partOfSpeech, parsed.pronunciation ? `/${parsed.pronunciation}/` : ''].filter(Boolean).join(' · ')
      rows.push({
        key: `dictionary:def:${word.toLowerCase()}`,
        title: `${word}${label ? ` (${label})` : ''}`,
        subtitle: parsed.summary,
        kind: 'dictionary',
        content: parsed.fullText || parsed.summary,
        detail: word,
      })
    }
    return rows
  }

  // mode === 'define'
  if (parsed?.summary) {
    const meta = [parsed.partOfSpeech, parsed.pronunciation ? `/${parsed.pronunciation}/` : ''].filter(Boolean).join(' · ')
    rows.push({
      key: `dictionary:def:${word.toLowerCase()}`,
      title: `${word}${meta ? ` · ${meta}` : ''}`,
      subtitle: parsed.summary,
      kind: 'dictionary',
      content: parsed.fullText || parsed.summary,
      detail: word,
    })
    rows.push({
      key: `dictionary:word:${word.toLowerCase()}`,
      title: `Copy "${word}"`,
      subtitle: 'Dictionary · Copy headword',
      kind: 'dictionary',
      content: word,
      detail: word,
    })
  }

  if (payload.misspelled && payload.suggestions.length) {
    for (const suggestion of payload.suggestions.slice(0, 6)) {
      rows.push({
        key: `dictionary:spell:${suggestion.toLowerCase()}`,
        title: suggestion,
        subtitle: `Did you mean "${suggestion}"? · Copy spelling`,
        kind: 'dictionary',
        content: suggestion,
        detail: suggestion,
      })
    }
  }

  return rows
}
