import { resolveRexTheme } from './rex-themes'

/**
 * The palette draws every colour from a CSS custom property on `:root`, with a dark override. A theme is that same set
 * of names carrying values of someone's choosing, so applying one means setting those properties rather than swapping a
 * stylesheet. Nothing here touches the document: these are the values and the rules about them.
 */
export const themeTokens = [
  'surface', 'ink', 'muted', 'line', 'accent', 'selected', 'icon-surface', 'footer',
  'key', 'field', 'border', 'outline', 'selected-border', 'error-bg', 'error-ink',
] as const

export type ThemeToken = typeof themeTokens[number]
export type ThemeColors = Record<ThemeToken, string>
export type ThemeMode = 'light' | 'dark'
export interface ThemeFont { family: string, size: number }
export interface Theme { name: string, light: ThemeColors, dark: ThemeColors, font: ThemeFont }

/** Below 11 the result rows stop being readable; above 18 they stop fitting the window the app opens at. */
export const minFontSize = 11
export const maxFontSize = 18
/** An empty family means the stylesheet's own stack, so a theme that says nothing about type changes nothing. */
export const defaultFont: ThemeFont = { family: '', size: 13 }
/** What the stylesheet asks for when a theme names no family of its own. */
export const defaultFontStack = '-apple-system, BlinkMacSystemFont, system-ui, sans-serif'

/** The values the stylesheet ships with. A modern monochrome black-and-white default; any omitted token falls back here. */
export const builtInTheme: Theme = {
  name: 'Scout',
  light: {
    'surface': '#ffffff', 'ink': '#0a0a0c', 'muted': '#63636a', 'line': '#e5e5ea', 'accent': '#111113',
    'selected': '#f1f1f4', 'icon-surface': '#f3f3f6', 'footer': '#f7f7f9', 'key': '#eaeaef', 'field': '#ffffff',
    'border': '#c7c7d0', 'outline': '#d4d4dc', 'selected-border': '#d4d4dc', 'error-bg': '#fef0f1', 'error-ink': '#a61b29',
  },
  dark: {
    'surface': '#0c0c0e', 'ink': '#fafafa', 'muted': '#8e8e96', 'line': '#232328', 'accent': '#ffffff',
    'selected': '#1d1d22', 'icon-surface': '#18181c', 'footer': '#09090b', 'key': '#222227', 'field': '#131316',
    'border': '#3a3a42', 'outline': '#2c2c33', 'selected-border': '#3d3d46', 'error-bg': '#2b1719', 'error-ink': '#ffb4bc',
  },
  font: defaultFont,
}

export interface BuiltInThemePreset { id: string, theme: Theme }

/** Curated built-in themes available out of the box alongside the default monochrome Scout theme. */
export const builtInThemes: readonly BuiltInThemePreset[] = [
  { id: '', theme: builtInTheme },
  {
    id: 'preset:noir',
    theme: {
      name: 'Noir',
      light: {
        'surface': '#fcfcfd', 'ink': '#000000', 'muted': '#58585f', 'line': '#e2e2e7', 'accent': '#000000',
        'selected': '#ededf0', 'icon-surface': '#f2f2f5', 'footer': '#f5f5f7', 'key': '#e4e4e9', 'field': '#ffffff',
        'border': '#bdbdc6', 'outline': '#ceced6', 'selected-border': '#c2c2cb', 'error-bg': '#fdecee', 'error-ink': '#9e1927',
      },
      dark: {
        'surface': '#000000', 'ink': '#ffffff', 'muted': '#8a8a91', 'line': '#1c1c20', 'accent': '#ffffff',
        'selected': '#16161a', 'icon-surface': '#121215', 'footer': '#050506', 'key': '#1c1c21', 'field': '#0a0a0c',
        'border': '#34343c', 'outline': '#26262c', 'selected-border': '#3a3a43', 'error-bg': '#261214', 'error-ink': '#ffadb6',
      },
      font: defaultFont,
    },
  },
  {
    id: 'preset:graphite',
    theme: {
      name: 'Graphite',
      light: {
        'surface': '#f9f9fb', 'ink': '#18181b', 'muted': '#67676f', 'line': '#e4e4e8', 'accent': '#27272a',
        'selected': '#ececf0', 'icon-surface': '#efeff3', 'footer': '#f2f2f5', 'key': '#e5e5ea', 'field': '#ffffff',
        'border': '#c4c4cc', 'outline': '#d4d4db', 'selected-border': '#ccccd4', 'error-bg': '#fdf0f1', 'error-ink': '#a32130',
      },
      dark: {
        'surface': '#161618', 'ink': '#f4f4f5', 'muted': '#9c9ca4', 'line': '#2c2c31', 'accent': '#e4e4e7',
        'selected': '#25252a', 'icon-surface': '#202024', 'footer': '#121214', 'key': '#2a2a30', 'field': '#1c1c1f',
        'border': '#44444c', 'outline': '#35353c', 'selected-border': '#4c4c56', 'error-bg': '#321c1f', 'error-ink': '#ffbcc3',
      },
      font: defaultFont,
    },
  },
  {
    id: 'preset:ocean',
    theme: {
      name: 'Scout Blue',
      light: {
        'surface': '#fbfdff', 'ink': '#142238', 'muted': '#4d6078', 'line': '#dce6f2', 'accent': '#215ccf',
        'selected': '#e4eeff', 'icon-surface': '#ecf3fb', 'footer': '#f1f6fc', 'key': '#e2ebf7', 'field': '#ffffff',
        'border': '#6d819d', 'outline': '#b9cce3', 'selected-border': '#9ab9e9', 'error-bg': '#fde9e9', 'error-ink': '#922634',
      },
      dark: {
        'surface': '#151f2e', 'ink': '#eff5ff', 'muted': '#a9bad1', 'line': '#2d3e54', 'accent': '#8bb6ff',
        'selected': '#243b60', 'icon-surface': '#243349', 'footer': '#111a28', 'key': '#26374e', 'field': '#192638',
        'border': '#6c809e', 'outline': '#3c526e', 'selected-border': '#567bb4', 'error-bg': '#432b2e', 'error-ink': '#ffccd1',
      },
      font: defaultFont,
    },
  },
  {
    id: 'preset:paper',
    theme: {
      name: 'Paper',
      light: {
        'surface': '#faf8f5', 'ink': '#1c1917', 'muted': '#6c665f', 'line': '#e7e2da', 'accent': '#1c1917',
        'selected': '#efeae2', 'icon-surface': '#f3efe8', 'footer': '#f4f0ea', 'key': '#e9e4dc', 'field': '#ffffff',
        'border': '#c9c1b6', 'outline': '#d8d1c7', 'selected-border': '#cdc5b9', 'error-bg': '#fdefef', 'error-ink': '#a1232d',
      },
      dark: {
        'surface': '#141311', 'ink': '#f5f2ec', 'muted': '#9a948a', 'line': '#292622', 'accent': '#f5f2ec',
        'selected': '#22201c', 'icon-surface': '#1c1a17', 'footer': '#0f0e0c', 'key': '#262420', 'field': '#191714',
        'border': '#423e38', 'outline': '#33302b', 'selected-border': '#4a453e', 'error-bg': '#2e1a1c', 'error-ink': '#ffb5bc',
      },
      font: defaultFont,
    },
  },
  {
    id: 'preset:slate',
    theme: {
      name: 'Slate',
      light: {
        'surface': '#f8fafc', 'ink': '#0f172a', 'muted': '#5b677a', 'line': '#e2e8f0', 'accent': '#0f172a',
        'selected': '#e9eff6', 'icon-surface': '#eef2f7', 'footer': '#f1f5f9', 'key': '#e2e8f0', 'field': '#ffffff',
        'border': '#b6c2d1', 'outline': '#cbd5e1', 'selected-border': '#bfcddd', 'error-bg': '#fef1f2', 'error-ink': '#a51d2d',
      },
      dark: {
        'surface': '#0f131a', 'ink': '#f1f5f9', 'muted': '#909eb2', 'line': '#222a36', 'accent': '#e2e8f0',
        'selected': '#1b222e', 'icon-surface': '#161c26', 'footer': '#0b0e14', 'key': '#202836', 'field': '#131820',
        'border': '#394558', 'outline': '#2c3647', 'selected-border': '#425066', 'error-bg': '#2d181c', 'error-ink': '#ffb5bd',
      },
      font: defaultFont,
    },
  },
  {
    id: 'preset:emerald',
    theme: {
      name: 'Emerald',
      light: {
        'surface': '#ffffff', 'ink': '#0b1410', 'muted': '#566860', 'line': '#e1ebe6', 'accent': '#059669',
        'selected': '#ecf7f2', 'icon-surface': '#f0f7f4', 'footer': '#f4faf7', 'key': '#e3efe9', 'field': '#ffffff',
        'border': '#b5cdc1', 'outline': '#cadcd3', 'selected-border': '#86d4b3', 'error-bg': '#fef0f1', 'error-ink': '#a61b29',
      },
      dark: {
        'surface': '#0b0f0d', 'ink': '#f3faf6', 'muted': '#889c92', 'line': '#1d2923', 'accent': '#34d399',
        'selected': '#14241d', 'icon-surface': '#121b17', 'footer': '#080b09', 'key': '#192620', 'field': '#0f1613',
        'border': '#31473c', 'outline': '#24362d', 'selected-border': '#2f6a52', 'error-bg': '#2b1719', 'error-ink': '#ffb4bc',
      },
      font: defaultFont,
    },
  },
  {
    id: 'preset:amber',
    theme: {
      name: 'Amber',
      light: {
        'surface': '#fffdf9', 'ink': '#19140c', 'muted': '#6d6253', 'line': '#ece3d5', 'accent': '#b45309',
        'selected': '#f9f0e1', 'icon-surface': '#faf3e8', 'footer': '#fbf6ee', 'key': '#efe5d5', 'field': '#ffffff',
        'border': '#d0bfa6', 'outline': '#e0d3be', 'selected-border': '#e2b574', 'error-bg': '#fef0f1', 'error-ink': '#a61b29',
      },
      dark: {
        'surface': '#0e0d0b', 'ink': '#fbf8f2', 'muted': '#9b9182', 'line': '#27231c', 'accent': '#f59e0b',
        'selected': '#211c14', 'icon-surface': '#191611', 'footer': '#0a0907', 'key': '#252019', 'field': '#14120e',
        'border': '#443c30', 'outline': '#342e24', 'selected-border': '#6f5120', 'error-bg': '#2d1819', 'error-ink': '#ffb4bc',
      },
      font: defaultFont,
    },
  },
]

export function builtInThemeById(id: string): Theme | null {
  return builtInThemes.find(entry => entry.id === id)?.theme ?? null
}

/** Resolves a stored preference id against built-in presets, the 41-theme Rex catalog, then user-saved themes. */
export function resolveThemeSelection(
  id: string,
  saved: readonly { id?: unknown, name?: unknown, light?: unknown, dark?: unknown, font?: unknown }[],
): Theme {
  const preset = builtInThemeById(id)
  if (preset) return preset
  const rex = resolveRexTheme(id, defaultFont)
  if (rex) return rex
  const row = saved.find(item => String(item.id) === id)
  return row ? readStoredTheme(row) : builtInTheme
}

/**
 * Only `#rgb` and `#rrggbb`. Named colours and functional notation are refused so a value can never carry a `url()`,
 * a variable reference or anything else that would mean more than a colour.
 */
export function isThemeColor(value: unknown): value is string {
  return typeof value === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim())
}

/**
 * A family is a list of names, so the separators stay. Everything outside letters, digits, spaces, quotes, commas,
 * hyphens, underscores and periods is dropped, which leaves nothing that could end a declaration.
 */
export function readFontFamily(value: unknown): string {
  if (typeof value !== 'string') return defaultFont.family
  return value.replace(/[^\w ,'".-]/g, '').trim().slice(0, 200)
}

export function readFontSize(value: unknown): number {
  const size = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''))
  if (!Number.isFinite(size)) return defaultFont.size
  return Math.min(maxFontSize, Math.max(minFontSize, Math.round(size)))
}

export function readThemeFont(value: unknown): ThemeFont {
  const saved = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
  return { family: readFontFamily(saved.family), size: readFontSize(saved.size) }
}

/** Every token is filled: a saved value is used when it is a colour, and the built-in value stands in when it is not. */
export function readThemeColors(value: unknown, fallback: ThemeColors): ThemeColors {
  const saved = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
  const colors = {} as ThemeColors
  for (const token of themeTokens) colors[token] = isThemeColor(saved[token]) ? (saved[token] as string).trim().toLowerCase() : fallback[token]
  return colors
}

/** Accepts a parsed object or the JSON a stored theme holds. Anything unreadable becomes the built-in theme. */
export function readTheme(value: unknown, name = builtInTheme.name): Theme {
  let source = value
  if (typeof source === 'string') {
    try { source = JSON.parse(source) }
    catch { source = {} }
  }
  const saved = source && typeof source === 'object' && !Array.isArray(source) ? source as Record<string, unknown> : {}
  const title = typeof saved.name === 'string' && saved.name.trim() ? saved.name.trim().slice(0, 60) : name
  return {
    name: title,
    light: readThemeColors(saved.light, builtInTheme.light),
    dark: readThemeColors(saved.dark, builtInTheme.dark),
    font: readThemeFont(saved.font),
  }
}

export function serializeTheme(theme: Theme): string {
  return JSON.stringify({ name: theme.name, light: theme.light, dark: theme.dark, font: theme.font })
}

/** The custom properties to set for one mode, keyed by their CSS names, ready to hand to `setProperty`. */
export function themeVariables(theme: Theme, mode: ThemeMode): Record<string, string> {
  const colors = mode === 'dark' ? theme.dark : theme.light
  const variables: Record<string, string> = {}
  for (const token of themeTokens) variables[`--${token}`] = colors[token]
  return variables
}

/**
 * The type properties. Sizes elsewhere in the palette are expressed against `--font-size`, so setting it moves the
 * query field, the result titles and their subtitles together instead of each needing a value of its own.
 */
export function themeFontVariables(theme: Theme): Record<string, string> {
  return { '--font-family': theme.font.family || defaultFontStack, '--font-size': `${theme.font.size}px` }
}

/** A row as the model stores it, where each part is held as JSON text rather than an object. */
export function readStoredTheme(row: { name?: unknown, light?: unknown, dark?: unknown, font?: unknown }): Theme {
  const part = (value: unknown) => {
    if (typeof value !== 'string') return value
    try { return JSON.parse(value) }
    catch { return {} }
  }
  return readTheme({ name: row.name, light: part(row.light), dark: part(row.dark), font: part(row.font) })
}

/**
 * A theme someone was given. It is refused rather than quietly corrected, because a theme that silently loses half its
 * colours looks like the app ignoring it. `readTheme` still fills anything the document simply does not mention.
 */
export function parseThemeDocument(text: string): { ok: true, theme: Theme } | { ok: false, errors: string[] } {
  const trimmed = (text || '').trim()
  if (!trimmed) return { ok: false, errors: ['Paste a theme first.'] }
  if (trimmed.length > 50_000) return { ok: false, errors: ['That theme document is too large.'] }
  let parsed: unknown
  try { parsed = JSON.parse(trimmed) }
  catch { return { ok: false, errors: ['That is not valid JSON.'] } }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, errors: ['A theme is a JSON object.'] }
  const source = parsed as Record<string, unknown>
  const errors: string[] = []
  if (source.font !== undefined && (!source.font || typeof source.font !== 'object' || Array.isArray(source.font)))
    errors.push('"font" must be an object with optional family and size.')
  for (const mode of ['light', 'dark'] as const) {
    const colors = source[mode]
    if (colors === undefined) continue
    if (!colors || typeof colors !== 'object' || Array.isArray(colors)) {
      errors.push(`"${mode}" is a set of colours.`)
      continue
    }
    for (const [token, value] of Object.entries(colors as Record<string, unknown>)) {
      if (!(themeTokens as readonly string[]).includes(token)) {
        errors.push(`"${token}" is not a colour this palette uses.`)
      }
      else if (!isThemeColor(value)) {
        errors.push(`"${token}" is not a hex colour such as #245eb7.`)
      }
    }
  }
  if (source.light === undefined && source.dark === undefined) errors.push('A theme needs light or dark colours.')
  return errors.length ? { ok: false, errors: errors.slice(0, 8) } : { ok: true, theme: readTheme(source) }
}

/** True when a theme is the built-in one in every respect, which is how the app knows it has nothing to apply. */
export function isBuiltInTheme(theme: Theme): boolean {
  return themeTokens.every(token => theme.light[token] === builtInTheme.light[token] && theme.dark[token] === builtInTheme.dark[token])
    && theme.font.family === defaultFont.family && theme.font.size === defaultFont.size
}
