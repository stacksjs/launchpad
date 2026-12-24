/**
 * Regression contract for Scout's Rex-style marketing home page:
 * server-side CLI/code/diff syntax highlighting, synchronized hero/workflow
 * scenes, reduced-motion guardrails, scroll-nav observer safety, zero client
 * `<script>` tags, and zero em-dash / en-dash copy across all home sections.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'bun:test'
import { escapeHtml, highlight, highlightCli, highlightDiff } from '../../resources/data/highlight'
import {
  buildScoutJsonLdScript,
  corePillars,
  designChoices,
  dxPrimitives,
  heroScene,
  localPrivacySteps,
  privacyTargets,
  scoutBentoFeatures,
  scoutCodeTabs,
  scoutFaqs,
  scoutLongTail,
  scoutModes,
  scoutProofRows,
  scoutStats,
  workflowHighlights,
  workflowShapes,
} from '../../resources/data/home'
import { themeBootScript } from '../../resources/data/theme'

const root = join(import.meta.dir, '../..')
const homeTemplate = readFileSync(join(root, 'resources/views/site/index.stx'), 'utf8')
const homeCss = readFileSync(join(root, 'public/assets/styles/home.css'), 'utf8')
const marketingCss = readFileSync(join(root, 'public/assets/styles/marketing.css'), 'utf8')

describe('CLI, TypeScript, and diff syntax highlighting', () => {
  test('highlightCli escapes HTML and wraps binaries, subcommands, flags, and operators', () => {
    const html = highlightCli('pantry desktop setup --yes && buddy security:scan --fail-on high')

    expect(html).toContain('<span class="tok-cmd">pantry</span>')
    expect(html).toContain('<span class="tok-flag">--yes</span>')
    expect(html).toContain('<span class="tok-op">&amp;&amp;</span>')
    expect(html).toContain('<span class="tok-cmd">buddy</span>')
    expect(html).toContain('<span class="tok-fn">security:scan</span>')
    expect(escapeHtml('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;')
  })

  test('highlightDiff renders line numbers, +/- markers, and highlighted code inside rows', () => {
    const html = highlightDiff([
      { line: 8, kind: 'ctx', code: 'window: {' },
      { line: 9, kind: 'del', code: '  transparent: false,' },
      { line: 10, kind: 'add', code: '  transparent: true, vibrancy: \'glass\',' },
    ])

    expect(html).toContain('diff-row--ctx')
    expect(html).toContain('diff-row--del')
    expect(html).toContain('diff-row--add')
    expect(html).toContain('<span class="diff-num">9</span><span class="diff-sign">-</span>')
    expect(html).toContain('<span class="diff-num">10</span><span class="diff-sign">+</span>')
    expect(html).toContain('<span class="tok-bool">true</span>')
    expect(highlight('const x = "ok"')).toContain('<span class="tok-key">const</span>')
  })
})

describe('Scout Rex-style home scene data and template contracts', () => {
  test('defines synchronized hero events, 5 code tabs, 5 modes, 3 workflow cards, 6 steps, and 8 pillars', () => {
    expect(heroScene.agentEvents.some(event => event.kind === 'prompt')).toBe(true)
    expect(heroScene.agentEvents.some(event => event.kind === 'diff' && (event.diff?.length ?? 0) > 0)).toBe(true)
    expect(heroScene.devPane.length).toBeGreaterThanOrEqual(4)
    expect(heroScene.deployPane.length).toBeGreaterThanOrEqual(3)
    expect(heroScene.phoneEvents.length).toBeGreaterThanOrEqual(4)
    expect(scoutCodeTabs).toHaveLength(5)
    expect(scoutStats).toHaveLength(4)
    expect(scoutModes).toHaveLength(5)
    expect(workflowHighlights).toHaveLength(3)
    expect(dxPrimitives).toHaveLength(6)
    expect(corePillars).toHaveLength(8)
    expect(scoutFaqs.length).toBeGreaterThanOrEqual(5)
  })

  test('contains zero em-dashes or en-dashes in user-visible home copy and template', () => {
    const visibleStrings = [
      ...heroScene.agentEvents.flatMap(event => [event.text ?? '', event.label ?? '', event.detail ?? '']),
      ...heroScene.devPane.map(line => line.text),
      ...heroScene.deployPane.map(line => line.text),
      ...heroScene.phoneEvents.map(event => `${event.label ?? ''} ${event.detail}`),
      ...scoutCodeTabs.flatMap(tab => [tab.label, tab.file, tab.code]),
      ...scoutStats.flatMap(stat => [stat.value, stat.label]),
      ...scoutProofRows.flatMap(row => [row.name, row.what, row.host]),
      ...scoutModes.flatMap(mode => [mode.name, mode.note, mode.command, mode.buildCommand, mode.surfaceTitle, mode.surfaceOutput]),
      ...workflowHighlights.flatMap(card => [card.title, card.body, card.command]),
      ...dxPrimitives.flatMap(step => [step.title, step.command, step.paneTitle, ...step.lines.map(line => `${line.text} ${line.meta ?? ''}`)]),
      ...scoutBentoFeatures.flatMap(feature => [feature.title, feature.blurb, feature.command, feature.imageAlt ?? '']),
      ...scoutLongTail.map(item => item.label),
      ...localPrivacySteps.flatMap(step => [step.name, step.detail]),
      ...privacyTargets.map(target => target.label),
      ...corePillars.flatMap(pillar => [pillar.title, pillar.text]),
      ...workflowShapes.map(shape => shape.title),
      ...designChoices.map(choice => choice.name),
      ...scoutFaqs.flatMap(faq => [faq.question, faq.answer, faq.extra ?? '', faq.linkLabel ?? '']),
      homeTemplate,
    ].join('\n')

    expect(visibleStrings).not.toMatch(/[\u2013\u2014]/)
  })

  test('keeps zero client script tags and wires zero-JS controls, icons, JSON-LD, and reduced motion', () => {
    expect(homeTemplate).not.toContain('<script client')
    expect(homeTemplate.match(/<script\b/g)?.length).toBe(1)
    expect(homeTemplate).toContain('data-home-bento="true"')
    expect(homeTemplate).toContain('id="hero-pause"')
    expect(homeTemplate).toContain('name="code-tab"')
    expect(homeTemplate).toContain('name="target-tab"')
    expect(homeTemplate).toContain('name="dx-step"')
    expect(homeTemplate).toContain('name="home-faq"')
    expect(homeTemplate).toContain('id="features"')
    expect(homeTemplate).toContain('id="pantry"')
    expect(homeTemplate).toContain('id="setup"')
    expect(homeTemplate).toContain('id="updates"')
    expect(homeTemplate).toContain('id="subscriber-email"')
    expect(homeTemplate).not.toContain('i-f7-')

    expect(homeCss).toContain('@media (prefers-reduced-motion: reduce)')
    expect(homeCss).toContain('.term-type')
    expect(homeCss).toContain('.term-line')
    expect(homeCss).toContain('animation-play-state: paused')
    expect(marketingCss).toContain('.diff-row--add')
    expect(marketingCss).toContain('.tok-cmd')

    const ld = buildScoutJsonLdScript('https://scout.stacksjs.com', 'Scout launcher')
    expect(ld).toContain('"@type":"FAQPage"')
    expect(ld).toContain('"@type":"SoftwareApplication"')
    expect(ld).toContain('How do I install Scout?')
  })

  test('themeBootScript toggles home nav visibility via IntersectionObserver', () => {
    const body = themeBootScript.slice('<script>'.length, -'</script>'.length)
    const attributes: Record<string, string> = {}
    let observerCallback: ((entries: Array<{ isIntersecting: boolean }>) => void) | undefined
    const heroNode = { nodeName: 'SECTION' }

    class MockIntersectionObserver {
      constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
        observerCallback = cb
      }

      observe(target: unknown): void {
        expect(target).toBe(heroNode)
      }
    }

    const document = {
      readyState: 'complete',
      body: { getAttribute: (name: string) => (name === 'data-home-bento' ? 'true' : null) },
      documentElement: {
        setAttribute: (name: string, value: string) => { attributes[name] = value },
        getAttribute: (name: string) => attributes[name] ?? null,
      },
      querySelector: (selector: string) => (selector === '.home-hero' ? heroNode : null),
      querySelectorAll: () => [],
      addEventListener: () => {},
    }

    // eslint-disable-next-line no-new-func
    new Function('window', 'document', 'location', 'localStorage', 'matchMedia', 'IntersectionObserver', body)(
      {},
      document,
      { search: '' },
      { getItem: () => null, setItem: () => {} },
      () => ({ matches: true }),
      MockIntersectionObserver,
    )

    expect(attributes['data-theme']).toBe('dark')
    expect(attributes['data-home-nav']).toBe('ready')
    expect(attributes['data-home-nav-visible']).toBe('false')

    observerCallback?.([{ isIntersecting: false }])
    expect(attributes['data-home-nav-visible']).toBe('true')

    observerCallback?.([{ isIntersecting: true }])
    expect(attributes['data-home-nav-visible']).toBe('false')
  })
})
