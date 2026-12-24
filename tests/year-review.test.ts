import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ActivitySummary } from '../resources/functions/activity'
import { buildYearReview, hasSufficientYearData, renderYearReviewSvg } from '../resources/functions/year-review'
import { createYearReviewImageApi, decodePngBase64, validateExportPngPath } from '../app/Desktop/clipboard-image'

// Minimal valid 1x1 transparent PNG.
const samplePngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

const makeSummary = (overrides: Partial<ActivitySummary> = {}): ActivitySummary => ({
  year: 2026,
  commands: 420,
  paletteOpens: 215,
  sessions: 38,
  runningMs: 14_400_000,
  visibleMs: 900_000,
  applicationsOpened: 260,
  linksOpened: 75,
  activeDays: 42,
  longestStreak: 11,
  daily: { '2026-01-12': 18, '2026-05-03': 64, '2026-05-04': 32, '2026-11-19': 40 },
  tools: { application: 260, quicklink: 55, clipboard: 45, calculator: 35, snippet: 25 },
  topApplications: [
    { name: 'Ghostty', count: 110 },
    { name: 'Safari & Web <Dev>', count: 80 },
    { name: 'Xcode', count: 40 },
  ],
  pantry: {
    installed: 6,
    failed: 1,
    byKind: { app: 2, cli: 2, library: 1, font: 1 },
    installMs: 24_000,
    timedInstalls: 6,
    daily: { '2026-05-03': 4 },
    topPackages: [{ domain: 'jqlang.org', kind: 'cli', count: 1 }],
  },
  ...overrides,
})

test('detects sufficient vs low-data states honestly without inventing time-saved claims', () => {
  const empty = makeSummary({ commands: 2, paletteOpens: 2, activeDays: 1, longestStreak: 1, pantry: { installed: 0, failed: 0, byKind: { app: 0, cli: 0, library: 0, font: 0 }, installMs: 0, timedInstalls: 0, daily: {}, topPackages: [] } })
  expect(hasSufficientYearData(empty)).toBe(false)
  const lowReview = buildYearReview(empty)
  expect(lowReview.sufficient).toBe(false)
  expect(lowReview.headline).toContain('getting started')

  const rich = makeSummary()
  expect(hasSufficientYearData(rich)).toBe(true)
  const review = buildYearReview(rich)
  expect(review.busiestDay).toEqual({ day: '2026-05-03', count: 64 })
  expect(review.busiestMonth).toEqual({ label: 'May', count: 96 })
  expect(review.topApps[0]).toMatchObject({ name: 'Ghostty', count: 110, share: 100 })
  expect(review.topTools[0]).toMatchObject({ kind: 'application', label: 'Apps', count: 260 })

  // Never invent time-saved claims in either view model or rendered SVG.
  const darkSvg = renderYearReviewSvg(review, 'dark')
  const lightSvg = renderYearReviewSvg(review, 'light')
  for (const svg of [darkSvg, lightSvg]) {
    expect(svg).toStartWith('<svg ')
    expect(svg).toEndWith('</svg>')
    expect(svg).toContain('420 commands in 2026')
    expect(svg).toContain('Safari &amp; Web &lt;Dev&gt;')
    expect(svg.toLowerCase()).not.toContain('time saved')
    expect(svg.toLowerCase()).not.toContain('hours saved')
  }
})

test('PNG validation, clipboard image copy, and atomic file export reject malformed payloads', async () => {
  expect(decodePngBase64(samplePngBase64)?.length).toBeGreaterThan(20)
  expect(decodePngBase64('not-a-png')).toBeNull()
  expect(validateExportPngPath('/tmp/scout-2026.png')).toBe('/tmp/scout-2026.png')
  expect(validateExportPngPath('/tmp/../escape.png')).toBeNull()
  expect(validateExportPngPath('/tmp/not-png.txt')).toBeNull()

  const dir = mkdtempSync(join(tmpdir(), 'scout-review-'))
  try {
    let copiedBytes = 0
    const api = createYearReviewImageApi({
      copyPng: async (bytes) => { copiedBytes = bytes.length },
    })

    const copyOk = await api(new Request('http://localhost/api/clipboard/image', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pngBase64: samplePngBase64 }),
    }))
    expect(copyOk?.status).toBe(200)
    expect(copiedBytes).toBeGreaterThan(20)

    const copyBad = await api(new Request('http://localhost/api/clipboard/image', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pngBase64: Buffer.from('hello').toString('base64') }),
    }))
    expect(copyBad?.status).toBe(422)

    const outPath = join(dir, 'scout-review-2026.png')
    const exportOk = await api(new Request('http://localhost/api/year-review/export', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: outPath, pngBase64: samplePngBase64 }),
    }))
    expect(exportOk?.status).toBe(200)
    expect(readFileSync(outPath).subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4E, 0x47]))
  }
  finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
