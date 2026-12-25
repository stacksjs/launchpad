import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  builtInTheme, builtInThemeById, builtInThemes, defaultFont, defaultFontStack, isBuiltInTheme, isThemeColor, maxFontSize, minFontSize,
  parseThemeDocument, readFontFamily, readFontSize, readStoredTheme, readTheme, readThemeColors,
  resolveThemeSelection, serializeTheme, themeFontVariables, themeTokens, themeVariables,
} from '../resources/functions/theme'
import {
  buildRexThemeSelectionId, defaultRexDarkId, defaultRexLightId, displayP3ToHex, isRexThemeId,
  parseRexThemeSelection, rexCatalogCount, rexDarkSwatches, rexLightSwatches, resolveRexTheme, selectRexPaletteId,
} from '../resources/functions/rex-themes'

test('only plain hex colours are accepted', () => {
  for (const good of ['#fff', '#FFF', '#245eb7', '#245EB7', ' #abc ']) expect(isThemeColor(good)).toBe(true)
  // Anything that could carry more than a colour is refused, so a value can never reference a URL or another variable.
  for (const bad of ['', 'red', '#ff', '#ffff', '#12345', '#1234567', 'rgb(0,0,0)', 'var(--ink)', 'url(x)', '#fff;}', null, 7, {}])
    expect(isThemeColor(bad)).toBe(false)
})

test('every token is filled, from the saved value or the built-in one', () => {
  const colors = readThemeColors({ surface: '#000000', ink: 'not a colour' }, builtInTheme.light)
  expect(colors.surface).toBe('#000000')
  expect(colors.ink).toBe(builtInTheme.light.ink)
  expect(Object.keys(colors).sort()).toEqual([...themeTokens].sort())
  // A hex value is stored one way, so two spellings of the same colour compare equal.
  expect(readThemeColors({ surface: ' #ABCDEF ' }, builtInTheme.light).surface).toBe('#abcdef')
  for (const bad of [null, 'text', [], 7]) expect(readThemeColors(bad, builtInTheme.dark)).toEqual(builtInTheme.dark)
})

test('a font family keeps its separators and loses everything else', () => {
  expect(readFontFamily('Helvetica Neue, system-ui')).toBe('Helvetica Neue, system-ui')
  expect(readFontFamily('Menlo"; background: url(x)')).toBe('Menlo" background urlx')
  expect(readFontFamily('a'.repeat(400))).toHaveLength(200)
  for (const bad of [null, 7, {}]) expect(readFontFamily(bad)).toBe(defaultFont.family)
})

test('a font size is clamped to what still fits the window', () => {
  expect(readFontSize(13)).toBe(13)
  expect(readFontSize('15')).toBe(15)
  expect(readFontSize(13.4)).toBe(13)
  expect(readFontSize(2)).toBe(minFontSize)
  expect(readFontSize(99)).toBe(maxFontSize)
  for (const bad of ['', 'big', null, Number.NaN, Number.POSITIVE_INFINITY]) expect(readFontSize(bad)).toBe(defaultFont.size)
})

test('a theme reads from an object or its stored JSON, and survives nonsense', () => {
  const theme = readTheme({ name: ' Midnight ', light: { surface: '#111111' }, font: { family: 'Menlo', size: 40 } })
  expect(theme.name).toBe('Midnight')
  expect(theme.light.surface).toBe('#111111')
  expect(theme.dark).toEqual(builtInTheme.dark)
  expect(theme.font).toEqual({ family: 'Menlo', size: maxFontSize })
  expect(readTheme(serializeTheme(theme))).toEqual(theme)
  for (const bad of ['', 'not json', '[]', null, 7]) expect(readTheme(bad)).toEqual(builtInTheme)
  expect(readTheme({}, 'Fallback').name).toBe('Fallback')
})

test('variables are named as the stylesheet names them', () => {
  const variables = themeVariables(builtInTheme, 'dark')
  expect(variables['--surface']).toBe(builtInTheme.dark.surface)
  expect(Object.keys(variables)).toHaveLength(themeTokens.length)
  expect(Object.keys(variables).every(name => name.startsWith('--'))).toBe(true)
  expect(themeVariables(builtInTheme, 'light')['--surface']).toBe(builtInTheme.light.surface)
})

test('type variables fall back to the stylesheet stack and carry a unit', () => {
  expect(themeFontVariables(builtInTheme)).toEqual({ '--font-family': defaultFontStack, '--font-size': '13px' })
  const themed = readTheme({ font: { family: 'Menlo', size: 16 } })
  expect(themeFontVariables(themed)).toEqual({ '--font-family': 'Menlo', '--font-size': '16px' })
})

test('a stored row is read back with each part parsed from its JSON', () => {
  const stored = { name: 'Midnight', light: JSON.stringify({ surface: '#111111' }), dark: JSON.stringify({ ink: '#eeeeee' }), font: JSON.stringify({ size: 15 }) }
  const theme = readStoredTheme(stored)
  expect(theme.name).toBe('Midnight')
  expect(theme.light.surface).toBe('#111111')
  expect(theme.dark.ink).toBe('#eeeeee')
  expect(theme.font.size).toBe(15)
  // A row written before a column existed, or holding something unreadable, still produces a usable theme.
  expect(readStoredTheme({ name: 'Broken', light: 'not json', dark: undefined, font: '' })).toEqual({ ...builtInTheme, name: 'Broken' })
})

test('the built-in theme is recognised so the app knows it has nothing to apply', () => {
  expect(isBuiltInTheme(builtInTheme)).toBe(true)
  expect(isBuiltInTheme(readTheme({ light: { accent: '#ff0000' } }))).toBe(false)
  expect(isBuiltInTheme(readTheme({ font: { size: 16 } }))).toBe(false)
})

test('a shared theme is checked rather than quietly corrected', () => {
  const good = parseThemeDocument(JSON.stringify({ name: 'Midnight', light: { surface: '#111111' } }))
  expect(good.ok).toBe(true)
  if (good.ok) {
    expect(good.theme.name).toBe('Midnight')
    expect(good.theme.light.surface).toBe('#111111')
    // What the document does not mention keeps the built-in value instead of being blanked.
    expect(good.theme.dark).toEqual(builtInTheme.dark)
  }
  const errorsFor = (text: string) => {
    const result = parseThemeDocument(text)
    return result.ok ? [] : result.errors
  }
  expect(errorsFor('')).toEqual(['Paste a theme first.'])
  expect(errorsFor('   ')).toEqual(['Paste a theme first.'])
  expect(errorsFor('{nope')).toEqual(['That is not valid JSON.'])
  expect(errorsFor('[]')).toEqual(['A theme is a JSON object.'])
  expect(errorsFor('"text"')).toEqual(['A theme is a JSON object.'])
  expect(errorsFor('{}')).toEqual(['A theme needs light or dark colours.'])
  expect(errorsFor(JSON.stringify({ light: 'blue' }))).toEqual(['"light" is a set of colours.'])
  expect(errorsFor(JSON.stringify({ light: { surface: 'red' } }))[0]).toContain('not a hex colour')
  expect(errorsFor(JSON.stringify({ light: { nonsense: '#fff' } }))[0]).toContain('not a colour this palette uses')
  expect(errorsFor(JSON.stringify({ light: { surface: '#fff' }, font: 'Menlo' }))[0]).toContain('"font"')
  expect(errorsFor('x'.repeat(50_001))[0]).toContain('too large')
  // A document full of mistakes reports a readable number of them, not one per token.
  expect(errorsFor(JSON.stringify({ light: Object.fromEntries(themeTokens.map(token => [token, 'red'])) })).length).toBeLessThanOrEqual(8)
})

// The built-in values are a copy of what the stylesheet ships. If the stylesheet moves on, a theme would quietly
// restore the old colours, so the copy is checked against the source rather than trusted.
test('the built-in values match the stylesheet', () => {
  const source = readFileSync(join(import.meta.dir, '..', 'resources', 'views', 'launcher.stx'), 'utf8')
  const read = (selector: string) => {
    const line = source.split(/\r?\n/).find(row => row.trimStart().startsWith(`${selector} {`) && row.includes('--surface'))
    if (!line) throw new Error(`${selector} was not found in the stylesheet`)
    return Object.fromEntries([...line.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{3,6})/gi)].map(match => [match[1], match[2]!.toLowerCase()]))
  }
  expect(read(':root')).toMatchObject(builtInTheme.light)
  expect(read(':root.dark')).toMatchObject(builtInTheme.dark)
})

test('built-in theme presets include the monochrome default and resolve alongside saved themes', () => {
  expect(builtInThemes[0]?.id).toBe('')
  expect(builtInThemes[0]?.theme).toEqual(builtInTheme)
  expect(builtInThemeById('')).toEqual(builtInTheme)
  expect(builtInThemeById('preset:noir')?.dark.surface).toBe('#000000')
  expect(builtInThemeById('preset:ocean')?.name).toBe('Scout Blue')
  expect(builtInThemeById('preset:unknown')).toBeNull()
  for (const preset of builtInThemes) {
    for (const mode of ['light', 'dark'] as const) {
      for (const token of themeTokens) expect(isThemeColor(preset.theme[mode][token])).toBe(true)
    }
  }
  const saved = [{ id: 7, name: 'Custom', light: JSON.stringify({ surface: '#eeeeee' }), dark: JSON.stringify({ surface: '#121212' }), font: '' }]
  expect(resolveThemeSelection('preset:graphite', saved).name).toBe('Graphite')
  expect(resolveThemeSelection('7', saved).name).toBe('Custom')
  expect(resolveThemeSelection('missing', saved)).toEqual(builtInTheme)
})

test('Rex 41-theme catalog exposes 14 light and 27 dark palettes, produces valid hex tokens for every theme, and handles tampered IDs cleanly', () => {
  expect(rexCatalogCount).toBe(41)
  expect(rexLightSwatches).toHaveLength(14)
  expect(rexDarkSwatches).toHaveLength(27)
  expect(rexLightSwatches[0]?.id).toBe(defaultRexLightId)
  expect(rexDarkSwatches[0]?.id).toBe(defaultRexDarkId)

  // Display P3 conversion produces clean lowercase #rrggbb hex values.
  expect(isThemeColor(displayP3ToHex('color(display-p3 0.114485 0.414946 0.809652)', '#000000'))).toBe(true)
  expect(displayP3ToHex('#ABC', '#000000')).toBe('#aabbcc')
  expect(displayP3ToHex('not-a-color', '#123456')).toBe('#123456')

  // Every light and dark Rex palette produces all 15 valid hex Scout tokens.
  for (const light of rexLightSwatches) {
    const resolved = resolveRexTheme(`rex:${light.id}`, defaultFont)
    expect(resolved).not.toBeNull()
    for (const token of themeTokens) {
      expect(isThemeColor(resolved!.light[token])).toBe(true)
      expect(isThemeColor(resolved!.dark[token])).toBe(true)
    }
  }
  for (const dark of rexDarkSwatches) {
    const resolved = resolveRexTheme(`rex:${dark.id}`, defaultFont)
    expect(resolved).not.toBeNull()
    for (const token of themeTokens) {
      expect(isThemeColor(resolved!.light[token])).toBe(true)
      expect(isThemeColor(resolved!.dark[token])).toBe(true)
    }
  }

  // Independent Light + Dark selection pairs cleanly and falls back safely on unknown/tampered values.
  const paired = selectRexPaletteId('', 'light', 'newsprint-fog')
  expect(paired).toBe(buildRexThemeSelectionId('newsprint-fog', defaultRexDarkId))
  const updated = selectRexPaletteId(paired, 'dark', 'midnight-tundra')
  expect(updated).toBe('rex:newsprint-fog|midnight-tundra')
  expect(isRexThemeId(updated)).toBe(true)
  expect(resolveThemeSelection(updated, []).name).toBe('Newsprint Fog / Midnight Tundra')

  expect(parseRexThemeSelection('rex:bogus|also-bogus')).toEqual({
    lightId: defaultRexLightId,
    darkId: defaultRexDarkId,
  })
  expect(parseRexThemeSelection('preset:noir')).toBeNull()
})
