import { DESKTOP_PALETTES, paletteFor, themeSwatches } from '@stacksjs/stx/native/desktop'
import type { DesktopDarkPaletteId, DesktopLightPaletteId, DesktopPaletteDefaults, DesktopScheme, DesktopThemeSwatch, RexDesktopPalette } from '@stacksjs/stx/native/desktop'
import type { Theme, ThemeColors } from './theme'

export const defaultRexLightId: DesktopLightPaletteId = 'porcelain-morning'
export const defaultRexDarkId: DesktopDarkPaletteId = 'abyssal-trench'

export const scoutRexDefaults: Readonly<DesktopPaletteDefaults> = {
  light: defaultRexLightId,
  dark: defaultRexDarkId,
}

const rexPrefix = 'rex:'
const p3Pattern = /^color\(display-p3\s+([0-9.e+-]+)\s+([0-9.e+-]+)\s+([0-9.e+-]+)(?:\s*\/\s*([0-9.e+-]+))?\s*\)$/i
const hex6Pattern = /^#[0-9a-f]{6}$/i
const hex3Pattern = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function p3ToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function linearToSrgb(c: number): number {
  const clamped = clamp01(c)
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055
}

function channelToHex(value: number): string {
  return Math.round(clamp01(value) * 255).toString(16).padStart(2, '0')
}

/** Convert a CSS Display P3 color string (or hex color) into a normalized `#rrggbb` sRGB hex value. */
export function displayP3ToHex(value: string, fallback: string): string {
  const clean = (value ?? '').trim()
  if (hex6Pattern.test(clean)) return clean.toLowerCase()
  const short = hex3Pattern.exec(clean)
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase()

  const match = p3Pattern.exec(clean)
  if (!match) return fallback.toLowerCase()

  const lr = p3ToLinear(Number(match[1]))
  const lg = p3ToLinear(Number(match[2]))
  const lb = p3ToLinear(Number(match[3]))

  // CSS Color 4 linear Display P3 -> linear sRGB matrix.
  const sr = 1.2249401 * lr - 0.2249401 * lg
  const sg = -0.0420569 * lr + 1.0420569 * lg
  const sb = -0.0196376 * lr - 0.0786361 * lg + 1.0982737 * lb

  return `#${channelToHex(linearToSrgb(sr))}${channelToHex(linearToSrgb(sg))}${channelToHex(linearToSrgb(sb))}`
}

const lightIds = new Set(DESKTOP_PALETTES.filter(item => item.appearance === 'light').map(item => item.id))
const darkIds = new Set(DESKTOP_PALETTES.filter(item => item.appearance === 'dark').map(item => item.id))

/** Map one Rex design-token palette from `@stacksjs/stx/native/desktop` onto Scout's 15 CSS tokens. */
export function rexPaletteToThemeColors(palette: RexDesktopPalette): ThemeColors {
  const surface = displayP3ToHex(palette.backgroundHex, palette.appearance === 'dark' ? '#0c0c0e' : '#ffffff')
  const ink = displayP3ToHex(palette.content, palette.foregroundHex)
  const muted = displayP3ToHex(palette.contentSecondary, palette.foregroundHex)
  const line = displayP3ToHex(palette.strokeSubtle, surface)
  const border = displayP3ToHex(palette.stroke, line)
  const accent = displayP3ToHex(palette.accentSolid, palette.cursorHex)
  const selected = displayP3ToHex(palette.selectionBackgroundHex, displayP3ToHex(palette.surfaceRaised, surface))
  const iconSurface = displayP3ToHex(palette.surfaceSubtle, surface)
  const footer = displayP3ToHex(palette.sidebarBackground, iconSurface)
  const key = displayP3ToHex(palette.surfaceRaised, iconSurface)
  const field = displayP3ToHex(palette.paneBackground, surface)
  const errorBg = displayP3ToHex(palette.dangerContainer, surface)
  const errorInk = displayP3ToHex(palette.danger, ink)

  return {
    'surface': surface,
    'ink': ink,
    'muted': muted,
    'line': line,
    'accent': accent,
    'selected': selected,
    'icon-surface': iconSurface,
    'footer': footer,
    'key': key,
    'field': field,
    'border': border,
    'outline': line,
    'selected-border': border,
    'error-bg': errorBg,
    'error-ink': errorInk,
  }
}

export interface RexThemePair {
  lightId: string
  darkId: string
}

export const rexLightSwatches: readonly DesktopThemeSwatch[] = themeSwatches('light', scoutRexDefaults)
export const rexDarkSwatches: readonly DesktopThemeSwatch[] = themeSwatches('dark', scoutRexDefaults)
export const rexCatalogCount = DESKTOP_PALETTES.length

export function isRexThemeId(id: string): boolean {
  return typeof id === 'string' && id.startsWith(rexPrefix)
}

/**
 * Parse a persisted `rex:<lightId>|<darkId>` or single `rex:<id>` preference value.
 * Unknown or tampered IDs always fall back safely to Scout's Rex defaults.
 */
export function parseRexThemeSelection(id: string): RexThemePair | null {
  if (!isRexThemeId(id)) return null
  const body = id.slice(rexPrefix.length).trim()
  if (!body) return { lightId: defaultRexLightId, darkId: defaultRexDarkId }

  if (body.includes('|')) {
    const [rawLight = '', rawDark = ''] = body.split('|')
    return {
      lightId: lightIds.has(rawLight.trim()) ? rawLight.trim() : defaultRexLightId,
      darkId: darkIds.has(rawDark.trim()) ? rawDark.trim() : defaultRexDarkId,
    }
  }

  if (lightIds.has(body)) return { lightId: body, darkId: defaultRexDarkId }
  if (darkIds.has(body)) return { lightId: defaultRexLightId, darkId: body }
  return { lightId: defaultRexLightId, darkId: defaultRexDarkId }
}

/** Serialize an independent Rex Light + Dark theme pair into Scout's `theme` preference value. */
export function buildRexThemeSelectionId(lightId: string, darkId: string): string {
  const safeLight = lightIds.has(lightId) ? lightId : defaultRexLightId
  const safeDark = darkIds.has(darkId) ? darkId : defaultRexDarkId
  return `${rexPrefix}${safeLight}|${safeDark}`
}

/** Update one half (light or dark) of the active Rex theme selection while keeping the other side intact. */
export function selectRexPaletteId(currentId: string, scheme: DesktopScheme, paletteId: string): string {
  const current = parseRexThemeSelection(currentId) ?? { lightId: defaultRexLightId, darkId: defaultRexDarkId }
  if (scheme === 'light') return buildRexThemeSelectionId(paletteId, current.darkId)
  return buildRexThemeSelectionId(current.lightId, paletteId)
}

/** Resolve any `rex:...` theme selection into a complete Scout `Theme` with both Light and Dark modes filled. */
export function resolveRexTheme(id: string, defaultFont: { family: string, size: number }): Theme | null {
  const pair = parseRexThemeSelection(id)
  if (!pair) return null
  const lightPalette = paletteFor('light', pair.lightId, scoutRexDefaults)
  const darkPalette = paletteFor('dark', pair.darkId, scoutRexDefaults)
  return {
    name: `${lightPalette.name} / ${darkPalette.name}`,
    light: rexPaletteToThemeColors(lightPalette),
    dark: rexPaletteToThemeColors(darkPalette),
    font: defaultFont,
  }
}
