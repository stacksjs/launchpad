import { expect, test } from 'bun:test'
import { calculate } from '../resources/functions/calculator'
import { actionLabelFor, categoryOrder, composeResults, fileResults, inlineClipboard, inlineFiles, isRankable, narrowFiles, nextCategory, secondaryActions } from '../resources/functions/launcher-results'
import { emojiResults } from '../resources/functions/emoji'
import { createResultSearch } from '../resources/functions/search'
import type { Result } from '../resources/functions/search'
import { defaultSearchSettings } from '../resources/functions/search-settings'
import { systemCommandResults } from '../resources/functions/system-commands'
import { extensionResults, sampleManifest } from '../resources/functions/extensions'

const app = (title: string): Result => ({ key: `/Applications/${title}.app`, title, subtitle: 'Application', kind: 'application', content: `/Applications/${title}.app` })
const file = (name: string): Result => ({ key: `file:/h/${name}`, title: name, subtitle: '~', kind: 'file', content: `/h/${name}`, detail: `/h/${name}` })
const local = createResultSearch([app('Mail'), app('Maps'), app('Notes'), ...systemCommandResults(), ...extensionResults([{ name: 'Team shortcuts', manifest: sampleManifest }])])
const emoji = createResultSearch(emojiResults())

function compose(overrides: Partial<Parameters<typeof composeResults>[0]> = {}) {
  return composeResults({ category: 'all', query: '', searchLocal: local, searchEmoji: emoji, files: [], windows: [], contacts: [], events: [], rates: { enabled: false }, settings: defaultSearchSettings, calculate, ...overrides })
}
const titles = (items: Result[]) => items.map(item => item.title)

test('the idle list shows apps and commands, never system actions, emoji or extension commands', () => {
  const idle = compose()
  expect(titles(idle)).toEqual(['Mail', 'Maps', 'Notes'])
  expect(compose({ category: 'quicklink' }).every(item => item.kind === 'quicklink')).toBe(true)
})

test('an ordinary search leads with an answer, then local matches, then files, then the web', () => {
  const files = Array.from({ length: 9 }, (_, i) => file(`mail ${i}.txt`))
  const results = compose({ query: 'mail', files })
  expect(titles(results).slice(0, 1)).toEqual(['Mail'])
  const kinds = results.map(item => item.kind)
  expect(kinds.filter(kind => kind === 'file')).toHaveLength(inlineFiles)
  expect(kinds.at(-1)).toBe('web')
  expect(kinds.indexOf('file')).toBeGreaterThan(kinds.indexOf('application'))
  expect(results.at(-1)!.title).toBe('Search the web for “mail”')
})

test('math and conversions lead the list, and a conversion never competes with a calculation', () => {
  expect(compose({ query: '2+2' })[0]).toMatchObject({ kind: 'calculator', content: '4' })
  expect(compose({ query: '5 km in miles' })[0]).toMatchObject({ kind: 'calculator', title: '5 km = 3.106855961 mi' })
  expect(compose({ query: '100 usd to eur' })[0]).toMatchObject({ kind: 'setup', content: 'search' })
  const rates = { enabled: true as const, table: { rates: { USD: 1.25 }, updatedAt: Date.parse('2026-10-30') } }
  expect(compose({ query: '100 usd to eur', rates })[0]).toMatchObject({ kind: 'calculator', content: '80' })
  expect(compose({ query: '2020' })[0]?.kind).not.toBe('calculator')
})

test('system commands are found by search', () => {
  expect(compose({ query: 'dark mode' })[0]).toMatchObject({ kind: 'system', content: 'toggle-dark-mode' })
  expect(compose({ query: 'docs onboarding' }).some(item => item.key === 'extension:Team shortcuts:docs')).toBe(true)
})

test('settings turn files and the web fallback off', () => {
  const files = [file('mail.txt')]
  const off = compose({ query: 'mail', files, settings: { ...defaultSearchSettings, files: false, web: 'off' } })
  expect(off.some(item => item.kind === 'file' || item.kind === 'web')).toBe(false)
  expect(compose({ query: 'ma', files: [file('mail.txt')] }).some(item => item.kind === 'file')).toBe(false)
  expect(compose({ query: 'mai', files: [file('mail.txt')] }).some(item => item.kind === 'file')).toBe(true)
  expect(compose({ query: 'zzzz', settings: { ...defaultSearchSettings, web: 'google' } }).map(item => item.subtitle)).toEqual(['Google · Opens in your browser'])
})

test('a leading colon or the Emoji tab searches only emoji', () => {
  expect(compose({ query: ':rocket' })[0]).toMatchObject({ kind: 'emoji', content: '🚀' })
  expect(compose({ query: ':rocket' }).every(item => item.kind === 'emoji')).toBe(true)
  expect(compose({ category: 'emoji', query: 'rocket' })[0]?.content).toBe('🚀')
  expect(compose({ category: 'emoji', query: '' }).length).toBeGreaterThan(300)
})

test('each live tab shows its own list and filters locally where it can', () => {
  const windows: Result[] = [{ key: 'window:1:1', title: 'Inbox', subtitle: 'Mail · Window', kind: 'window', content: '{}', searchAliases: ['Mail'] }, { key: 'window:2:1', title: 'Budget', subtitle: 'Numbers · Window', kind: 'window', content: '{}', searchAliases: ['Numbers'] }]
  expect(compose({ category: 'window', windows })).toHaveLength(2)
  expect(titles(compose({ category: 'window', query: 'budget', windows }))).toEqual(['Budget'])
  expect(titles(compose({ category: 'window', query: 'mail', windows }))).toEqual(['Inbox'])
  const contacts: Result[] = [{ key: 'contact:1', title: 'Ada', subtitle: 'Contact', kind: 'contact', content: '1' }]
  expect(compose({ category: 'contact', query: 'a', contacts })).toEqual([])
  expect(compose({ category: 'contact', query: 'ad', contacts })).toEqual(contacts)
  const events: Result[] = [{ key: 'event:1', title: 'Standup', subtitle: 'Today', kind: 'event', content: '1' }, { key: 'event:2', title: 'Dentist', subtitle: 'Tomorrow', kind: 'event', content: '2' }]
  expect(compose({ category: 'event', events })).toHaveLength(2)
  expect(titles(compose({ category: 'event', query: 'dent', events }))).toEqual(['Dentist'])
  expect(compose({ category: 'file', query: '', files: [file('a')] })).toEqual([])
  expect(titles(compose({ category: 'file', query: 'ab', files: [file('abc')] }))).toEqual(['abc'])
  // An open folder stands on its own, so its listing shows without anything typed, and typing narrows it.
  expect(titles(compose({ category: 'file', query: '', files: [file('a')], browsing: true }))).toEqual(['a'])
  expect(titles(compose({ category: 'file', query: 'ab', files: [file('abc'), file('zz')], browsing: true }))).toEqual(['abc'])
  expect(compose({ category: 'file', query: 'q', files: [file('abc')], browsing: true })).toEqual([])
})

test('only stable things earn favorites and launch counts', () => {
  for (const kind of ['application', 'quicklink', 'snippet', 'clipboard', 'github', 'system', 'emoji']) expect(isRankable(kind)).toBe(true)
  for (const kind of ['file', 'window', 'contact', 'event', 'web', 'setup', 'calculator', 'pantry']) expect(isRankable(kind)).toBe(false)
})

test('buttons say what Return does, and secondary actions exist only where they mean something', () => {
  expect(Object.fromEntries(['application', 'system', 'setup', 'window', 'file', 'web', 'emoji', 'snippet', 'pantry', undefined].map(kind => [String(kind), actionLabelFor(kind)]))).toEqual({
    application: 'Open', system: 'Run', setup: 'Settings', window: 'Switch', file: 'Open', web: 'Open', emoji: 'Copy', snippet: 'Copy', pantry: 'Details', undefined: 'Copy',
  })
  expect(secondaryActions(file('a.txt'))).toEqual({ reveal: true, copy: '/h/a.txt' })
  expect(secondaryActions({ kind: 'contact', content: 'id', detail: 'ada@example.com' })).toEqual({ reveal: false, copy: 'ada@example.com' })
  expect(secondaryActions({ kind: 'application', content: '/x' })).toEqual({ reveal: false, copy: '' })
  expect(secondaryActions(undefined)).toEqual({ reveal: false, copy: '' })
})

test('file rows show their folder, mark directories, and carry the path for Copy', () => {
  const rows = fileResults([{ path: '/h/Documents/Plan.pdf', name: 'Plan.pdf', folder: '~/Documents', directory: false }, { path: '/h/Documents/Plans', name: 'Plans', folder: '~/Documents', directory: true }])
  expect(rows[0]).toMatchObject({ key: 'file:/h/Documents/Plan.pdf', title: 'Plan.pdf', subtitle: '~/Documents', kind: 'file', content: '/h/Documents/Plan.pdf', detail: '/h/Documents/Plan.pdf' })
  expect(rows[1]!.subtitle).toBe('Folder · ~/Documents')
})

test('category cycling wraps in both directions and recovers from an unknown tab', () => {
  expect(nextCategory('all', 1)).toBe('application')
  expect(nextCategory('all', -1)).toBe('pantry')
  expect(nextCategory('pantry', 1)).toBe('all')
  expect(nextCategory('nonsense', 1)).toBe('application')
  let current = 'all'
  const seen = new Set<string>()
  for (let step = 0; step < categoryOrder.length; step++) { seen.add(current); current = nextCategory(current, 1) }
  expect(seen.size).toBe(categoryOrder.length)
  expect(current).toBe('all')
})

test('stale file results are narrowed to what is typed now, and the Files tab starts at two letters', () => {
  const stale = [file('Annual Report.pdf'), file('Annual Budget.xlsx'), file('Résumé.pdf')]
  expect(narrowFiles(stale, 'annual').map(item => item.title)).toEqual(['Annual Report.pdf', 'Annual Budget.xlsx'])
  expect(narrowFiles(stale, 'annual rep').map(item => item.title)).toEqual(['Annual Report.pdf'])
  expect(narrowFiles(stale, 'resume').map(item => item.title)).toEqual(['Résumé.pdf'])
  expect(narrowFiles(stale, 'budget report')).toEqual([])
  expect(narrowFiles(stale, '  ')).toHaveLength(3)
  expect(compose({ category: 'file', query: 'a', files: stale })).toEqual([])
  expect(compose({ category: 'file', query: 'annual', files: stale })).toHaveLength(2)
  expect(compose({ query: 'annual rep', files: stale }).filter(item => item.kind === 'file')).toHaveLength(1)
})

test('the Music tab shows what the music source returned, untouched', () => {
  const track = { key: 'music:track:4231', title: 'Clair de Lune', subtitle: 'Music · Debussy', kind: 'music', content: '4231' }
  // Music answered the query by searching the library, so the rows are not narrowed a second time here.
  expect(titles(compose({ category: 'music', query: 'nothing like it', music: [track] }))).toEqual(['Clair de Lune'])
  expect(compose({ category: 'music', query: '' })).toEqual([])
  // A track plays rather than opening or copying, and it earns no launch count of its own.
  expect(actionLabelFor('music')).toBe('Play')
  expect(isRankable('music')).toBe(false)
})

test('the Music tab sits in the tab order and is reachable by stepping', () => {
  expect(categoryOrder).toContain('music')
  expect(nextCategory('event', 1)).toBe('music')
  expect(nextCategory('music', -1)).toBe('event')
})

test('a selection handed over leads the list, ahead of what the query itself finds', () => {
  const copy = { key: 'selection:copy', title: 'Copy “sales”', subtitle: 'Selection · Copies to the clipboard', kind: 'clipboard', content: 'sales' }
  const rows = compose({ query: 'Notes', selection: [copy] })
  expect(rows[0]!.key).toBe('selection:copy')
  // The query still does its own work underneath; the selection rows are extra, not a replacement.
  expect(titles(rows)).toContain('Notes')
  // Nothing handed over means nothing added.
  expect(compose({ query: 'Notes' })[0]!.key).not.toBe('selection:copy')
})

test('saved logins ride along with an ordinary search, and are never ranked', () => {
  const login = { key: 'password:abc', title: 'Example Login', subtitle: '1Password · Login · Private', kind: 'password', content: 'abc' }
  const rows = compose({ query: 'Notes', passwords: [login] })
  // They sit after what the query itself found, the way inline file matches do.
  expect(rows.map(row => row.kind)).toContain('password')
  // An item in a vault has no identity the palette should count launches against.
  expect(isRankable('password')).toBe(false)
  expect(actionLabelFor('password')).toBe('Open')
})


test('the Clipboard History pipeline bypasses launcher ranking and searches text after the title', () => {
  const rows: Result[] = [
    { key: 'clipboard:1', id: 1, kind: 'clipboard', title: 'Alpha', content: 'Alpha needle', subtitle: 'Clipboard', capturedAt: 100, favorite: true, launches: 999 },
    { key: 'clipboard:2', id: 2, kind: 'clipboard', title: 'Zulu', content: 'Zulu ' + 'x'.repeat(200) + ' needle', subtitle: 'Clipboard', capturedAt: 200 },
  ]
  const searchLocal = createResultSearch(rows)
  expect(searchLocal('', 'clipboard').map(row => row.id)).toEqual([1, 2])
  expect(compose({ category: 'clipboard', searchLocal }).map(row => row.id)).toEqual([2, 1])
  expect(compose({ category: 'clipboard', query: 'needle', searchLocal }).map(row => row.id)).toEqual([2, 1])
  // Launcher-wide search retains its existing relevance/favorite ranking.
  expect(compose({ category: 'all', query: 'alpha', searchLocal })[0]!.id).toBe(1)
})

test('clipboard history never outranks matching apps and is bounded in All search', () => {
  const bughq = app('BugHQ')
  const copies: Result[] = Array.from({ length: 6 }, (_, index) => ({
    key: `clipboard:${index + 1}`,
    id: index + 1,
    kind: 'clipboard',
    title: `## BugHQ Triage Digest ${index + 1}`,
    content: `## BugHQ Triage Digest ${index + 1}`,
    subtitle: 'Clipboard',
    capturedAt: 100 + index,
    favorite: index === 0,
    launches: index === 0 ? 50 : 0,
  }))
  const searchLocal = createResultSearch([bughq, ...copies])
  const all = compose({ category: 'all', query: 'bugh', searchLocal })
  expect(all[0]?.key).toBe(bughq.key)
  expect(all.filter(item => item.kind === 'clipboard')).toHaveLength(inlineClipboard)
  expect(compose({ category: 'clipboard', query: 'bugh', searchLocal })).toHaveLength(6)
})

test('mode rows open without being rankable, and searchText matches bookmarks and passwords without leaking Pantry prose into All', () => {
  expect(actionLabelFor('mode')).toBe('Open')
  expect(isRankable('mode')).toBe(false)
  const items: Result[] = [
    { key: 'bookmark:Chrome:1', title: 'Dashboard', subtitle: 'Chrome', kind: 'bookmark', content: 'https://github.com/org', searchText: 'https://github.com/org Work' },
    { key: 'password:abc', title: 'Bank', subtitle: '1Password', kind: 'password', content: 'abc', searchText: 'https://chase.com' },
    { key: 'pantry:pkg', title: 'Tool', subtitle: 'Pantry', kind: 'pantry', content: 'pkg', searchText: 'chase work github' },
    { key: 'app:foo', title: 'foo bar/', subtitle: 'Application', kind: 'application', content: '/Applications/foo bar.app' },
  ]
  const search = createResultSearch(items)
  expect(search('github', 'all').map(row => row.key)).toEqual(['bookmark:Chrome:1'])
  expect(search('work', 'all').map(row => row.key)).toEqual(['bookmark:Chrome:1'])
  expect(search('chase', 'all').map(row => row.key)).toEqual(['password:abc'])
  expect(search('fbar', 'all').map(row => row.key)).toEqual(['app:foo'])
})
