import { expect, test } from 'bun:test'
import { dictionaryResults, parseDictionaryQuery, parseSystemDefinition } from '../resources/functions/dictionary'
import { createDictionaryApi, lookupSystemDefinition } from '../app/Desktop/dictionary'
import { activityPayload } from '../resources/functions/activity'
import { composeResults, isRankable, secondaryActions } from '../resources/functions/launcher-results'
import { detailFor } from '../resources/functions/detail'
import { defaultSearchSettings } from '../resources/functions/search-settings'

test('parses define and spell keywords and ignores ordinary queries', () => {
  expect(parseDictionaryQuery('define serendipity')).toEqual({ mode: 'define', word: 'serendipity' })
  expect(parseDictionaryQuery('DICT "ephemeral."')).toEqual({ mode: 'define', word: 'ephemeral' })
  expect(parseDictionaryQuery('meaning ubiquitous')).toEqual({ mode: 'define', word: 'ubiquitous' })
  expect(parseDictionaryQuery('spell accomodate')).toEqual({ mode: 'spell', word: 'accomodate' })
  expect(parseDictionaryQuery('spelling recieve')).toEqual({ mode: 'spell', word: 'recieve' })
  expect(parseDictionaryQuery('define   ')).toBeNull()
  expect(parseDictionaryQuery('Safari')).toBeNull()
})

test('extracts pronunciation, part of speech, concise summary and Detail Markdown from system definitions', () => {
  const raw = 'serendipity ser·en·dip·i·ty | ˌserənˈdipədē | noun the occurrence and development of events by chance in a happy or beneficial way: a fortunate stroke of serendipity. ORIGIN 1754: coined by Horace Walpole.'
  const parsed = parseSystemDefinition('serendipity', raw)
  expect(parsed.pronunciation).toBe('ˌserənˈdipədē')
  expect(parsed.partOfSpeech).toBe('noun')
  expect(parsed.summary).toContain('occurrence and development of events by chance')
  expect(parsed.fullText).toContain('## serendipity')
  expect(parsed.fullText).toContain('### ORIGIN')

  const rows = dictionaryResults({ word: 'serendipity', mode: 'define', definition: raw, misspelled: false, suggestions: [], available: true })
  expect(rows.length).toBe(2)
  expect(rows[0]!.kind).toBe('dictionary')
  expect(rows[0]!.detail).toBe('serendipity')
  expect(rows[1]!.content).toBe('serendipity')
  expect(detailFor(rows[0])?.blocks.length).toBeGreaterThan(0)
})

test('offers spelling corrections for misspelled words and confirms correct spelling', () => {
  const misspelled = dictionaryResults({ word: 'serendipiti', mode: 'define', definition: null, misspelled: true, suggestions: ['serendipity'], available: true })
  expect(misspelled).toHaveLength(1)
  expect(misspelled[0]!.title).toBe('serendipity')
  expect(misspelled[0]!.content).toBe('serendipity')

  const correct = dictionaryResults({ word: 'serendipity', mode: 'spell', definition: 'serendipity | ˌserənˈdipədē | noun fortunate chance', misspelled: false, suggestions: [], available: true })
  expect(correct[0]!.subtitle).toContain('Spelled correctly')
  expect(correct[0]!.content).toBe('serendipity')
  expect(correct).toHaveLength(2)
})

test('dictionary API caches lookups, skips spellcheck when define succeeds, and handles empty queries', async () => {
  let defineCalls = 0
  let spellCalls = 0
  const api = createDictionaryApi({
    define: (word) => {
      defineCalls++
      return word === 'apple' ? 'apple | ˈapəl | noun the round fruit of a tree of the rose family.' : null
    },
    spell: async (word) => {
      spellCalls++
      return { misspelled: word === 'aple', suggestions: word === 'aple' ? ['apple', 'ample'] : [], available: true }
    },
  })

  const first = await api(new Request('http://localhost/api/dictionary?mode=define&q=apple'))
  expect(first?.status).toBe(200)
  expect((await first!.json()).data.definition).toContain('round fruit')
  expect(defineCalls).toBe(1)
  expect(spellCalls).toBe(0)

  // Cached repeat does not invoke define again.
  await api(new Request('http://localhost/api/dictionary?mode=define&q=APPLE'))
  expect(defineCalls).toBe(1)

  // Misspelled lookup falls back to spellchecker and returns suggestions.
  const typo = await api(new Request('http://localhost/api/dictionary?mode=define&q=aple'))
  const typoData = (await typo!.json()).data
  expect(typoData.misspelled).toBe(true)
  expect(typoData.suggestions).toEqual(['apple', 'ample'])
  expect(spellCalls).toBe(1)

  // Unrelated path returns null.
  expect(await api(new Request('http://localhost/api/other'))).toBeNull()
})

test('dictionary results stay unranked, lead composeResults, and never leak words into usage activity', () => {
  const dictRow = { key: 'dictionary:def:apple', title: 'apple · noun', subtitle: 'the round fruit', kind: 'dictionary', content: '## apple\n\nthe round fruit', detail: 'apple' }
  expect(isRankable('dictionary')).toBe(false)
  expect(secondaryActions(dictRow)).toEqual({ reveal: false, copy: 'apple' })

  const payload = activityPayload('command_executed', dictRow, 12)
  expect(payload.kind).toBe('dictionary')
  expect(payload.applicationName).toBe('')

  const composed = composeResults({
    category: 'all',
    query: 'define apple',
    searchLocal: () => [{ key: 'app:apple', title: 'Apple', subtitle: 'App', kind: 'application', content: '/Applications/Apple.app' }],
    searchEmoji: () => [],
    files: [],
    windows: [],
    contacts: [],
    events: [],
    dictionary: [dictRow],
    rates: { enabled: false },
    settings: defaultSearchSettings,
    calculate: () => null,
  })
  expect(composed[0]).toEqual(dictRow)
})

test('live macOS CoreServices dictionary resolves a real English word offline', () => {
  if (process.platform !== 'darwin') return
  const def = lookupSystemDefinition('serendipity')
  expect(def).not.toBeNull()
  expect(def!.toLowerCase()).toContain('chance')
})
