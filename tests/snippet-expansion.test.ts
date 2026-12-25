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
import {
  classifyKeystrokeForMatcher,
  createKeystrokeBridgeController,
  detectCraftKeystrokeTap,
  normalizeKeystrokeEvent,
} from '../resources/functions/keystroke-bridge'
import type {
  CraftKeystrokeHost,
  KeystrokeForwardPayload,
  KeystrokeTapAdapter,
  NativeKeystrokeEvent,
} from '../resources/functions/keystroke-bridge'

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

test('keystroke normalization and classification enforce synthetic, modifier, and secure-input guards', () => {
  expect(normalizeKeystrokeEvent({ detail: { key: ';', keyCode: 41, timestamp: 100 } })).toEqual({
    key: ';',
    keyCode: 41,
    synthetic: false,
    secureInput: false,
    timestamp: 100,
  })
  expect(normalizeKeystrokeEvent({ key: 'Backspace' })?.key).toBe('Backspace')
  expect(normalizeKeystrokeEvent({ key: 'F12' })).toBeNull()
  expect(normalizeKeystrokeEvent({ secureInput: true })).toEqual({
    key: '',
    secureInput: true,
    synthetic: false,
  })

  expect(classifyKeystrokeForMatcher({ key: 'v', synthetic: true })).toEqual({ action: 'ignore', reason: 'synthetic' })
  expect(classifyKeystrokeForMatcher({ key: '', secureInput: true })).toEqual({ action: 'reset', reason: 'secure-input' })
  expect(classifyKeystrokeForMatcher({ key: 'v', modifiers: { cmd: true } })).toEqual({ action: 'reset', reason: 'modifier' })
  expect(classifyKeystrokeForMatcher({ key: 'Enter' })).toEqual({ action: 'reset', reason: 'boundary-key' })
  expect(classifyKeystrokeForMatcher({ key: 'a', modifiers: { shift: true } })).toEqual({ action: 'feed', key: 'a' })
})

test('Craft CGEventTap bridge detects availability, forwards events in order, suppresses post-expansion bursts, and falls back cleanly', async () => {
  // Missing native bridge falls back cleanly without throwing.
  const unavailable = detectCraftKeystrokeTap({})
  expect(unavailable.available).toBe(false)
  expect(unavailable.mode).toBe('unavailable')
  const reportedUnavailable: { available: boolean, active: boolean, mode: string }[] = []
  const fallbackController = createKeystrokeBridgeController({
    adapter: unavailable,
    dispatch: async () => ({ expanded: false }),
    reportState: (s) => { reportedUnavailable.push({ available: s.available, active: s.active, mode: s.mode }) },
  })
  const fallbackState = await fallbackController.sync(true)
  expect(fallbackState.available).toBe(false)
  expect(fallbackState.active).toBe(false)
  expect(reportedUnavailable[0]).toEqual({ available: false, active: false, mode: 'unavailable' })

  // Present Craft CGEventTap bridge attaches via craft:keystroke and detaches cleanly on stop.
  let listener: ((event: unknown) => void) | null = null
  let starts = 0
  let stops = 0
  const host: CraftKeystrokeHost = {
    craft: {
      keystrokeTap: {
        start: async () => { starts++; return { ok: true } },
        stop: async () => { stops++ },
      },
    },
    addEventListener: (type, cb) => { if (type === 'craft:keystroke') listener = cb },
    removeEventListener: (type, cb) => { if (type === 'craft:keystroke' && listener === cb) listener = null },
  }

  let clock = 1000
  const forwarded: KeystrokeForwardPayload[] = []
  const adapter = detectCraftKeystrokeTap(host)
  const controller = createKeystrokeBridgeController({
    adapter,
    now: () => clock,
    suppressMs: 150,
    dispatch: async (payload) => {
      forwarded.push(payload)
      return { expanded: payload.key === 'g' }
    },
  })

  const startedState = await controller.sync(true)
  expect(startedState.available).toBe(true)
  expect(startedState.active).toBe(true)
  expect(starts).toBe(1)
  expect(listener).not.toBeNull()

  // Emit synthetic event (ignored), printable burst, and trailing synthetic paste event (suppressed).
  listener!({ detail: { key: 'x', synthetic: true } })
  listener!({ detail: { key: ';' } })
  listener!({ detail: { key: 's' } })
  listener!({ detail: { key: 'i' } })
  listener!({ detail: { key: 'g' } })
  await new Promise(resolve => setTimeout(resolve, 10))
  // Immediately after expansion, stray keystroke within suppressMs is dropped.
  clock += 40
  listener!({ detail: { key: 'v' } })
  // Secure input still resets even during suppression window.
  listener!({ detail: { secureInput: true } })
  await new Promise(resolve => setTimeout(resolve, 10))

  expect(forwarded.map(p => p.reset ? '<reset>' : p.key)).toEqual([';', 's', 'i', 'g', '<reset>'])

  await controller.sync(false)
  expect(stops).toBe(1)
  expect(listener).toBeNull()
})

test('backend expander integrates native tap lifecycle, Secure Event Input, re-entrancy suppression, and keystroke HTTP API', async () => {
  const db = openNativeDatabase({ path: ':memory:', models: { AppPreference, Command } })
  try {
    await AppPreference.create({ key: 'snippetExpansion', value: JSON.stringify({ enabled: true, prefix: ';', suffix: '' }) })
    await Command.create({
      title: 'Greeting',
      kind: 'snippet',
      content: 'Hello from Scout',
      expandKeyword: 'hi',
      autoExpand: true,
    })

    let emit: ((event: NativeKeystrokeEvent) => void) | null = null
    let tapStarts = 0
    let tapStops = 0
    let secureInput = false
    let axTrusted = true
    let clock = 100
    const replacements: { backspaces: number, text: string }[] = []

    const tap: KeystrokeTapAdapter = {
      mode: 'craft-cgeventtap',
      available: true,
      start(onEvent) {
        tapStarts++
        emit = onEvent
        return { ok: true }
      },
      stop() {
        tapStops++
        emit = null
      },
    }

    const expander = createSnippetExpander({
      sandboxed: () => false,
      accessibilityTrusted: () => axTrusted,
      secureEventInput: () => secureInput,
      tap,
      monotonicNow: () => clock,
      suppressionMs: 120,
      replaceText: async (backspaces, text) => {
        clock += 5
        replacements.push({ backspaces, text })
      },
    })

    await expander.sync()
    expect(tapStarts).toBe(1)
    expect(expander.status()).toMatchObject({
      running: true,
      bridgeAvailable: true,
      bridgeActive: true,
      bridgeMode: 'craft-cgeventtap',
      secureInputActive: false,
    })

    // Typing under macOS Secure Event Input resets and never expands.
    secureInput = true
    for (const ch of ';hi') {
      const res = await expander.handleKeystrokeEvent({ key: ch })
      expect(res).toEqual({ expanded: false, skippedReason: 'secure-input' })
    }
    expect(replacements).toHaveLength(0)

    // Restoring normal input allows tap events to expand and records non-PII latency.
    secureInput = false
    emit!({ key: ';' })
    emit!({ key: 'h' })
    emit!({ key: 'i' })
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(replacements).toEqual([{ backspaces: 3, text: 'Hello from Scout' }])
    expect(expander.status().lastExpansionMs).toBe(5)

    // Keystrokes inside post-expansion suppression window are dropped.
    clock += 30
    const suppressed = await expander.handleKeystrokeEvent({ key: ';' })
    expect(suppressed).toEqual({ expanded: false, skippedReason: 'suppressed' })

    // After suppression window, HTTP keystroke endpoint expands without echoing typed or snippet text.
    clock += 200
    let lastJson: Record<string, unknown> = {}
    for (const ch of ';hi') {
      const res = await expander.handleRequest(new Request('http://localhost/api/snippet-expansion/keystroke', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: ch }),
      }))
      expect(res?.status).toBe(200)
      lastJson = (await res!.json()).data as Record<string, unknown>
    }
    expect(lastJson.expanded).toBe(true)
    expect(lastJson.output).toBeUndefined()
    expect(replacements).toHaveLength(2)

    // Revoking Accessibility stops the native tap immediately.
    axTrusted = false
    await expander.sync()
    expect(tapStops).toBe(1)
    expect(expander.status().bridgeActive).toBe(false)
    expect(emit).toBeNull()
  }
  finally {
    releaseOrm()
    db.close()
  }
})

test('bridge-state endpoint reports renderer Craft bridge availability and honors sandbox gating', async () => {
  const db = openNativeDatabase({ path: ':memory:', models: { AppPreference, Command } })
  try {
    await AppPreference.create({ key: 'snippetExpansion', value: JSON.stringify({ enabled: true, prefix: ';', suffix: '' }) })
    await Command.create({ title: 'Sig', kind: 'snippet', content: 'Chris', expandKeyword: 'sig', autoExpand: true })

    const direct = createSnippetExpander({ sandboxed: () => false, accessibilityTrusted: () => true })
    await direct.sync()
    const res = await direct.handleRequest(new Request('http://localhost/api/snippet-expansion/bridge-state', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ available: true, active: true, mode: 'craft-cgeventtap', reason: '' }),
    }))
    expect(res?.status).toBe(200)
    expect((await res!.json()).data).toMatchObject({
      bridgeAvailable: true,
      bridgeActive: true,
      bridgeMode: 'craft-cgeventtap',
    })

    const sandboxed = createSnippetExpander({ sandboxed: () => true, accessibilityTrusted: () => true })
    await sandboxed.sync()
    const blocked = await sandboxed.handleRequest(new Request('http://localhost/api/snippet-expansion/keystroke', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: ';' }),
    }))
    expect(blocked?.status).toBe(200)
    expect((await blocked!.json()).data).toEqual({ expanded: false, skippedReason: 'inactive' })
  }
  finally {
    releaseOrm()
    db.close()
  }
})
