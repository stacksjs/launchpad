import { formatUsageTime } from './activity'
import type { ActivitySummary } from './activity'

export type ReviewCardTheme = 'dark' | 'light'

export interface YearReviewMonth {
  index: number
  label: string
  commands: number
  intensity: 0 | 1 | 2 | 3 | 4
}

export interface YearReviewTool {
  kind: string
  label: string
  count: number
  share: number
}

export interface YearReviewApp {
  name: string
  count: number
  share: number
}

export interface YearReviewModel {
  year: number
  sufficient: boolean
  headline: string
  subheadline: string
  commands: number
  paletteOpens: number
  sessions: number
  activeDays: number
  longestStreak: number
  applicationsOpened: number
  linksOpened: number
  runningLabel: string
  visibleLabel: string
  busiestDay: { day: string, count: number } | null
  busiestMonth: { label: string, count: number } | null
  months: YearReviewMonth[]
  topApps: YearReviewApp[]
  topTools: YearReviewTool[]
  pantryInstalled: number
  pantryInstallTime: string
  pantryByKind: { app: number, cli: number, library: number, font: number }
}

const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const toolLabels: Record<string, string> = {
  application: 'Apps',
  quicklink: 'Quicklinks',
  snippet: 'Snippets',
  clipboard: 'Clipboard',
  calculator: 'Calculator',
  github: 'GitHub',
  pantry: 'Pantry',
  file: 'Files',
  system: 'System',
  web: 'Web',
  window: 'Windows',
  contact: 'People',
  event: 'Calendar',
  emoji: 'Emoji',
  bookmark: 'Bookmarks',
  music: 'Music',
  password: 'Passwords',
  dictionary: 'Dictionary',
  workflow: 'Workflows',
  shell: 'Shell',
}

/** True once local history holds enough real activity to make a meaningful year review. */
export function hasSufficientYearData(summary: ActivitySummary): boolean {
  return summary.activeDays >= 3 || summary.commands >= 10 || summary.paletteOpens >= 5 || summary.pantry.installed >= 1
}

/** Build a factual, local-only Year Review view model with zero invented time-saved claims. */
export function buildYearReview(summary: ActivitySummary): YearReviewModel {
  const sufficient = hasSufficientYearData(summary)
  const monthTotals = new Array<number>(12).fill(0)
  let busiestDay: { day: string, count: number } | null = null

  for (const [day, count] of Object.entries(summary.daily || {})) {
    if (!Number.isFinite(count) || count <= 0) continue
    if (!busiestDay || count > busiestDay.count || (count === busiestDay.count && day < busiestDay.day))
      busiestDay = { day, count }
    const month = Number(day.slice(5, 7)) - 1
    if (month >= 0 && month < 12) monthTotals[month] = (monthTotals[month] ?? 0) + count
  }

  const maxMonth = Math.max(0, ...monthTotals)
  const months: YearReviewMonth[] = monthLabels.map((label, index) => {
    const commands = monthTotals[index] ?? 0
    const ratio = maxMonth > 0 ? commands / maxMonth : 0
    const intensity: 0 | 1 | 2 | 3 | 4 = commands === 0 ? 0 : ratio >= 0.75 ? 4 : ratio >= 0.5 ? 3 : ratio >= 0.25 ? 2 : 1
    return { index, label, commands, intensity }
  })

  let busiestMonth: { label: string, count: number } | null = null
  for (const month of months) {
    if (month.commands > 0 && (!busiestMonth || month.commands > busiestMonth.count))
      busiestMonth = { label: month.label, count: month.commands }
  }

  const maxAppCount = Math.max(1, summary.topApplications[0]?.count ?? 1)
  const topApps: YearReviewApp[] = summary.topApplications.slice(0, 5).map(app => ({
    name: app.name,
    count: app.count,
    share: Math.max(8, Math.round((app.count / maxAppCount) * 100)),
  }))

  const totalToolCommands = Math.max(1, Object.values(summary.tools || {}).reduce((acc, value) => acc + value, 0))
  const topTools: YearReviewTool[] = Object.entries(summary.tools || {})
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([kind, count]) => ({
      kind,
      label: toolLabels[kind] ?? kind,
      count,
      share: Math.round((count / totalToolCommands) * 100),
    }))

  const headline = sufficient
    ? `${summary.commands.toLocaleString()} commands in ${summary.year}`
    : `Your ${summary.year} review is getting started`

  const subheadline = sufficient
    ? `${summary.activeDays.toLocaleString()} active ${summary.activeDays === 1 ? 'day' : 'days'} · ${summary.longestStreak.toLocaleString()}-day longest streak · ${summary.paletteOpens.toLocaleString()} palette opens`
    : 'Keep using Scout on this Mac. Once you have at least 3 active days or 10 commands, your full yearly summary and monthly chart will fill in here.'

  return {
    year: summary.year,
    sufficient,
    headline,
    subheadline,
    commands: summary.commands,
    paletteOpens: summary.paletteOpens,
    sessions: summary.sessions,
    activeDays: summary.activeDays,
    longestStreak: summary.longestStreak,
    applicationsOpened: summary.applicationsOpened,
    linksOpened: summary.linksOpened,
    runningLabel: formatUsageTime(summary.runningMs),
    visibleLabel: formatUsageTime(summary.visibleMs),
    busiestDay,
    busiestMonth,
    months,
    topApps,
    topTools,
    pantryInstalled: summary.pantry.installed,
    pantryInstallTime: formatUsageTime(summary.pantry.installMs),
    pantryByKind: { ...summary.pantry.byKind },
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

/**
 * Render a deterministic, branded 1200x760 SVG Year in Review card.
 * Works completely offline in both Node/Bun tests and the native WebView.
 */
export function renderYearReviewSvg(review: YearReviewModel, theme: ReviewCardTheme = 'dark'): string {
  const palette = theme === 'light'
    ? {
        bg: '#f7f8fa',
        card: '#ffffff',
        border: '#e2e6ee',
        ink: '#111827',
        muted: '#5c6678',
        accent: '#2563eb',
        accentSoft: '#dbeafe',
        barTrack: '#eef2f7',
        levels: ['#eef2f7', '#bfdbfe', '#93c5fd', '#3b82f6', '#1d4ed8'],
      }
    : {
        bg: '#0b0d12',
        card: '#131722',
        border: '#242b3a',
        ink: '#f3f6fc',
        muted: '#8d99ae',
        accent: '#60a5fa',
        accentSoft: '#1e293b',
        barTrack: '#1c2333',
        levels: ['#1c2333', '#1e3a5f', '#2563eb', '#3b82f6', '#60a5fa'],
      }

  const font = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Geist", system-ui, sans-serif'
  const kpis = [
    { label: 'Commands', value: review.commands.toLocaleString() },
    { label: 'Active days', value: review.activeDays.toLocaleString() },
    { label: 'Longest streak', value: `${review.longestStreak.toLocaleString()}d` },
    { label: 'Palette opens', value: review.paletteOpens.toLocaleString() },
  ]

  const kpiSvg = kpis.map((item, idx) => {
    const x = 56 + idx * 276
    return `<g transform="translate(${x}, 182)">
      <rect width="260" height="104" rx="16" fill="${palette.card}" stroke="${palette.border}" />
      <text x="22" y="50" fill="${palette.ink}" font-family="${font}" font-size="34" font-weight="700">${escapeXml(item.value)}</text>
      <text x="22" y="80" fill="${palette.muted}" font-family="${font}" font-size="15" font-weight="500">${escapeXml(item.label)}</text>
    </g>`
  }).join('')

  const maxMonth = Math.max(1, ...review.months.map(m => m.commands))
  const barsSvg = review.months.map((month, idx) => {
    const x = 24 + idx * 44
    const height = month.commands > 0 ? Math.max(10, Math.round((month.commands / maxMonth) * 116)) : 4
    const y = 132 - height
    const fill = palette.levels[month.intensity]
    return `<g transform="translate(${x}, 0)">
      <rect x="4" y="${y}" width="26" height="${height}" rx="6" fill="${fill}" />
      <text x="17" y="156" text-anchor="middle" fill="${palette.muted}" font-family="${font}" font-size="12">${month.label}</text>
    </g>`
  }).join('')

  const appsSvg = review.topApps.length
    ? review.topApps.map((app, idx) => {
        const y = 64 + idx * 42
        const barWidth = Math.max(20, Math.round((app.share / 100) * 320))
        return `<g transform="translate(24, ${y})">
          <text x="0" y="14" fill="${palette.ink}" font-family="${font}" font-size="14" font-weight="600">${escapeXml(truncate(app.name, 26))}</text>
          <text x="456" y="14" text-anchor="end" fill="${palette.muted}" font-family="${font}" font-size="13">${app.count.toLocaleString()}</text>
          <rect x="0" y="22" width="456" height="8" rx="4" fill="${palette.barTrack}" />
          <rect x="0" y="22" width="${Math.min(456, Math.round((barWidth / 320) * 456))}" height="8" rx="4" fill="${palette.accent}" />
        </g>`
      }).join('')
    : `<text x="24" y="110" fill="${palette.muted}" font-family="${font}" font-size="14">Open applications with Scout to populate your top apps.</text>`

  const toolsText = review.topTools.length
    ? review.topTools.map(tool => `${tool.label} ${tool.count.toLocaleString()}`).join('  ·  ')
    : 'No command categories recorded yet'

  const timingText = `App running: ${review.runningLabel}  ·  Palette open: ${review.visibleLabel}  ·  Pantry installs: ${review.pantryInstalled.toLocaleString()}`

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="760" viewBox="0 0 1200 760" role="img" aria-label="Scout Year in Review ${review.year}">
  <rect width="1200" height="760" rx="28" fill="${palette.bg}" />
  <rect x="1" y="1" width="1198" height="758" rx="27" fill="none" stroke="${palette.border}" stroke-width="2" />
  <g transform="translate(56, 54)">
    <rect width="126" height="32" rx="16" fill="${palette.accentSoft}" />
    <text x="63" y="21" text-anchor="middle" fill="${palette.accent}" font-family="${font}" font-size="13" font-weight="700">SCOUT · ${review.year}</text>
    <text x="0" y="78" fill="${palette.ink}" font-family="${font}" font-size="38" font-weight="700">${escapeXml(review.headline)}</text>
    <text x="0" y="106" fill="${palette.muted}" font-family="${font}" font-size="16">${escapeXml(truncate(review.subheadline, 110))}</text>
  </g>
  ${kpiSvg}
  <g transform="translate(56, 312)">
    <rect width="564" height="278" rx="18" fill="${palette.card}" stroke="${palette.border}" />
    <text x="24" y="36" fill="${palette.ink}" font-family="${font}" font-size="17" font-weight="600">Monthly activity</text>
    <text x="540" y="36" text-anchor="end" fill="${palette.muted}" font-family="${font}" font-size="13">${escapeXml(review.busiestMonth ? `Peak: ${review.busiestMonth.label} (${review.busiestMonth.count.toLocaleString()})` : 'No peak month yet')}</text>
    <g transform="translate(0, 82)">${barsSvg}</g>
  </g>
  <g transform="translate(640, 312)">
    <rect width="504" height="278" rx="18" fill="${palette.card}" stroke="${palette.border}" />
    <text x="24" y="36" fill="${palette.ink}" font-family="${font}" font-size="17" font-weight="600">Top applications</text>
    <text x="480" y="36" text-anchor="end" fill="${palette.muted}" font-family="${font}" font-size="13">${review.applicationsOpened.toLocaleString()} launches</text>
    ${appsSvg}
  </g>
  <g transform="translate(56, 612)">
    <rect width="1088" height="86" rx="16" fill="${palette.card}" stroke="${palette.border}" />
    <text x="24" y="34" fill="${palette.ink}" font-family="${font}" font-size="14" font-weight="600">${escapeXml(truncate(toolsText, 115))}</text>
    <text x="24" y="62" fill="${palette.muted}" font-family="${font}" font-size="13">${escapeXml(timingText)}</text>
  </g>
  <text x="56" y="732" fill="${palette.muted}" font-family="${font}" font-size="13">Recorded locally on this Mac · No hosted analytics</text>
  <text x="1144" y="732" text-anchor="end" fill="${palette.muted}" font-family="${font}" font-size="13">scout.stacksjs.com</text>
</svg>`
}

/** Browser helper: rasterize a Year Review SVG string into a base64-encoded PNG (without data URL prefix). */
export async function renderSvgToPngBase64(svg: string, width = 1200, height = 760): Promise<string> {
  if (typeof document === 'undefined' || typeof Image === 'undefined')
    throw new Error('Image rendering requires a browser canvas.')
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('Could not render Year Review image.'))
      element.src = url
    })
    const scale = 2
    const canvas = document.createElement('canvas')
    canvas.width = width * scale
    canvas.height = height * scale
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D context is unavailable.')
    ctx.scale(scale, scale)
    ctx.drawImage(img, 0, 0, width, height)
    const dataUrl = canvas.toDataURL('image/png')
    return dataUrl.replace(/^data:image\/png;base64,/, '')
  }
  finally {
    URL.revokeObjectURL(url)
  }
}
