import { expect, test } from 'bun:test'
import { releaseOrm } from '@stacksjs/query-builder'
import { openNativeDatabase } from '@stacksjs/orm/native'
import AppPreference from '../app/Models/AppPreference'
import Command from '../app/Models/Command'
import { createSnippetExpander } from '../app/Desktop/snippet-expander'
import {
  buildTriggerToken,
  defaultSnippetExpansionSettings,
  InlineSnippetMatcher,
  readSnippetExpansionSettings,
  validateExpandKeyword,
} from '../resources/functions/snippet-expansion'

test('defaults to OFF, enforces a shared prefix or suffix, and validates keywords', () => {
  expect(defaultSnippetExpansionSettings).toEqual({ enabled: false, prefix: ';', suffix: '' })
  expect(readSnippetExpansionSettings(undefined).enabled).toBe(false)
  // Refuses both prefix and suffix empty so ordinary words cannot be swallowed.
  expect(readSnippetExpansionSettings(JSON.stringify({ enabled: true, prefix: '', suffix: '' })).prefix).toBe(';')
  expect(readSnippetExpansionSettings(JSON.stringify({ enabled: true, prefix: '', suffix: ' ' }))).toEqual({ enabled: true, prefix: '', suffix: ' ' })

  expect(validateExpandKeyword('sig')).toBe('sig')
  expect(validateExpandKeyword('my-email_1')).toBe('my-email_1')
  expect(validateExpandKeyword('has space')).toBeNull()
  expect(buildTriggerToken('sig', { prefix: ';', suffix: '' })).toBe(';sig')
  expect(buildTriggerToken('sig', { prefix: '', suffix: '' })).toBeNull()
})

test('in-memory matcher respects word boundaries, backspace, reset, longest-match, and per-snippet opt-in', () => {
  const matcher = new InlineSnippetMatcher([
    { id: 1, title: 'Email', content: 'chris@stacksjs.com', expandKeyword: 'em', autoExpand: true },
    { id: 2, title: 'Email Long', content: 'support@stacksjs.com', expandKeyword: 'email', autoExpand: true },
    { id: 3, title: 'Disabled', content: 'nope', expandKeyword: 'off', autoExpand: false },
  ], { prefix: ';', suffix: ' ' })

  expect(matcher.activeCount).toBe(2)

  // Ordinary word or disabled snippet never triggers.
  for (const ch of 'hello ;off ') expect(matcher.feed(ch)).toBeNull()

  // Embedded inside a word without boundary never triggers.
  for (const ch of 'foo;em ') expect(matcher.feed(ch)).toBeNull()

  // Word-bounded trigger matches and computes exact backspace count.
  let hit = null
  for (const ch of 'send to ;em ') hit = matcher.feed(ch)
  expect(hit?.snippet.id).toBe(1)
  expect(hit?.trigger).toBe(';em ')
  expect(hit?.backspaces).toBe(4)

  // Backspace corrects a typo in memory before matching.
  for (const ch of ';emaiz') expect(matcher.feed(ch)).toBeNull()
  matcher.backspace()
  expect(matcher.feed('l')).toBeNull()
  const corrected = matcher.feed(' ')
  expect(corrected?.snippet.id).toBe(2)
  expect(corrected?.backspaces).toBe(7)

  // Escape/Enter clears volatile buffer immediately.
  for (const ch of ';em') matcher.feed(ch)
  matcher.feed('\x1b')
  expect(matcher.feed(' ')).toBeNull()
})

test('backend expander enforces sandbox & Accessibility gates, expands placeholders, and reads clipboard lazily', async () => {
  const db = openNativeDatabase({ path: ':memory:', models: { AppPreference, Command } })
  try {
    await Command.create({
      title: 'Today Note',
      kind: 'snippet',
      content: 'Logged {date} ({year}) · {uuid} · {clipboard}',
      expandKeyword: 'today',
      autoExpand: true,
    })
    await Command.create({
      title: 'Plain Sig',
      kind: 'snippet',
      content: 'Best, Chris',
      expandKeyword: 'sig',
      autoExpand: true,
    })

    let clipboardReads = 0
    const replacements: { backspaces: number, text: string }[] = []

    // Sandboxed build stays disabled even if preference is toggled on.
    await AppPreference.create({ key: 'snippetExpansion', value: JSON.stringify({ enabled: true, prefix: ';', suffix: '' }) })
    const sandboxed = createSnippetExpander({ sandboxed: () => true, accessibilityTrusted: () => true })
    await sandboxed.sync()
    expect(sandboxed.status().running).toBe(false)
    expect(sandboxed.status().available).toBe(false)

    // Without Accessibility permission, expander stays idle.
    const noAx = createSnippetExpander({ sandboxed: () => false, accessibilityTrusted: () => false })
    await noAx.sync()
    expect(noAx.status().running).toBe(false)

    // With direct build + opt-in + Accessibility, triggers expand with placeholders.
    const expander = createSnippetExpander({
      sandboxed: () => false,
      accessibilityTrusted: () => true,
      readClipboard: async () => { clipboardReads++; return 'PASTE_VAL' },
      replaceText: async (backspaces, text) => { replacements.push({ backspaces, text }) },
      now: () => new Date(2026, 11, 24, 9, 5),
      uuid: () => 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    })
    await expander.sync()
    expect(expander.status().running).toBe(true)
    expect(expander.status().activeCount).toBe(2)

    // Plain snippet never touches clipboard.
    for (const ch of ';sig') await expander.handleKeystroke(ch)
    expect(clipboardReads).toBe(0)
    expect(replacements[0]).toEqual({ backspaces: 4, text: 'Best, Chris' })

    // Placeholder snippet expands {date}, {year}, {uuid}, and reads {clipboard}.
    let last: { expanded: boolean, output?: string } = { expanded: false }
    for (const ch of ' ;today') last = await expander.handleKeystroke(ch)
    expect(last.expanded).toBe(true)
    expect(clipboardReads).toBe(1)
    expect(replacements[1]).toEqual({
      backspaces: 6,
      text: 'Logged 2026-12-24 (2026) · aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee · PASTE_VAL',
    })

    // Preview endpoint works without side effects.
    const previewRes = await expander.handleRequest(new Request('http://localhost/api/snippet-expansion/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sample: ';sig' }),
    }))
    expect(previewRes?.status).toBe(200)
    expect((await previewRes!.json()).data).toMatchObject({ matched: true, trigger: ';sig', expanded: 'Best, Chris' })
  }
  finally {
    releaseOrm()
    db.close()
  }
})
