import { expect, test } from 'bun:test'
import { releaseOrm } from '@stacksjs/query-builder'
import { openNativeDatabase } from '@stacksjs/orm/native'
import Workflow from '../app/Models/Workflow'
import {
  normalizeWorkflowRow,
  parseWorkflowFile,
  runWorkflow,
  sampleWorkflows,
  selectionWorkflowResults,
  serializeWorkflowFile,
  validateWorkflowDefinition,
  workflowResults,
  workflowShortcutHolders,
} from '../resources/functions/workflows'
import type { WorkflowDefinition, WorkflowExecutionPorts } from '../resources/functions/workflows'

const makePorts = () => {
  const events: string[] = []
  const ports: WorkflowExecutionPorts = {
    clipboardRead: async () => 'CLIP_TEXT',
    copyText: async (text) => { events.push(`copy:${text}`) },
    pasteText: async (text) => { events.push(`paste:${text}`) },
    openUrl: async (url) => { events.push(`url:${url}`) },
    openFile: async (path) => { events.push(`file:${path}`) },
    showResult: async (title, content) => { events.push(`show:${title}:${content}`) },
    notify: async (title, body) => { events.push(`notify:${title}:${body}`) },
    now: () => new Date('2026-12-24T10:30:00Z'),
    uuid: () => '11111111-2222-3333-4444-555555555555',
  }
  return { ports, events }
}

test('runs declarative transforms, filters, branches, and outputs with full step-by-step debugging trace', async () => {
  const workflow: WorkflowDefinition = {
    id: 1,
    name: 'Clean & Share',
    description: 'Slugify and copy',
    triggerKind: 'keyword',
    triggerValue: 'clean',
    enabled: true,
    steps: [
      { id: '1', kind: 'trim' },
      { id: '2', kind: 'condition', operator: 'non-empty', operand: '', onFalse: 'stop' },
      { id: '3', kind: 'slugify' },
      { id: '4', kind: 'prefix-suffix', prefix: 'post-', suffix: '-2026' },
      { id: '5', kind: 'copy' },
      { id: '6', kind: 'open-url', template: 'https://scout.stacksjs.com/posts/{input}' },
      { id: '7', kind: 'notify', title: 'Done' },
    ],
  }

  // Dry-run executes transforms and previews side effects without firing external actions.
  const dry = makePorts()
  const dryOut = await runWorkflow(workflow, '  Hello, World!  ', dry.ports, { dryRun: true })
  expect(dryOut.ok).toBe(true)
  expect(dryOut.finalValue).toBe('post-hello-world-2026')
  expect(dryOut.trace).toHaveLength(7)
  expect(dryOut.trace[5]!.dryRunEffect).toBe('Would open URL: https://scout.stacksjs.com/posts/post-hello-world-2026')
  expect(dry.events).toEqual([])

  // Step-by-step debugger stops cleanly at maxStepIndex.
  const step2 = await runWorkflow(workflow, '  Hello, World!  ', dry.ports, { dryRun: true, maxStepIndex: 2 })
  expect(step2.trace).toHaveLength(3)
  expect(step2.finalValue).toBe('hello-world')

  // Live run fires outputs in order.
  const live = makePorts()
  const liveOut = await runWorkflow(workflow, '  Hello, World!  ', live.ports)
  expect(liveOut.ok).toBe(true)
  expect(live.events).toEqual([
    'copy:post-hello-world-2026',
    'url:https://scout.stacksjs.com/posts/post-hello-world-2026',
    'notify:Done:post-hello-world-2026',
  ])

  // Failing condition with onFalse='stop' halts and marks downstream steps skipped.
  const stopped = makePorts()
  const emptyOut = await runWorkflow(workflow, '   ', stopped.ports)
  expect(emptyOut.stopped).toBe(true)
  expect(emptyOut.trace[1]!.passed).toBe(false)
  expect(emptyOut.trace[2]!.skipped).toBe(true)
  expect(stopped.events).toEqual([])
})

test('supports JSON extraction, base64, templates, line filtering, math, and fallback branching', async () => {
  const { ports, events } = makePorts()
  const workflow: WorkflowDefinition = {
    name: 'Data Pipeline',
    description: '',
    triggerKind: 'selection',
    triggerValue: '',
    enabled: true,
    steps: [
      { id: '1', kind: 'json-extract', path: 'user.name' },
      { id: '2', kind: 'condition', operator: 'non-empty', operand: '', onFalse: 'fallback', fallbackValue: 'anonymous' },
      { id: '3', kind: 'uppercase' },
      { id: '4', kind: 'template', template: '{input}|{clipboard}|{year}' },
      { id: '5', kind: 'base64-encode' },
      { id: '6', kind: 'base64-decode' },
      { id: '7', kind: 'show', title: 'Decoded' },
    ],
  }
  const out = await runWorkflow(workflow, '{"user":{"name":"chris"}}', ports)
  expect(out.ok).toBe(true)
  expect(out.finalValue).toBe('CHRIS|CLIP_TEXT|2026')
  expect(events).toEqual(['show:Decoded:CHRIS|CLIP_TEXT|2026'])

  // Fallback triggers when field is missing.
  const fallbackOut = await runWorkflow(workflow, '{}', makePorts().ports)
  expect(fallbackOut.finalValue).toBe('ANONYMOUS|CLIP_TEXT|2026')
})

test('validates workflow definitions strictly and round-trips single-file JSON import/export', () => {
  const valid = sampleWorkflows[0]!
  expect(validateWorkflowDefinition(valid)).toEqual([])

  const serialized = serializeWorkflowFile(valid)
  const parsed = parseWorkflowFile(serialized)
  expect(parsed.ok).toBe(true)
  if (parsed.ok) {
    expect(parsed.workflow.name).toBe(valid.name)
    expect(parsed.workflow.steps).toHaveLength(valid.steps.length)
  }

  // Rejects unsafe URL schemes and unknown step kinds.
  expect(validateWorkflowDefinition({
    name: 'Evil',
    description: '',
    triggerKind: 'keyword',
    triggerValue: 'evil',
    enabled: true,
    steps: [{ id: '1', kind: 'open-url', template: 'javascript:alert(1)' }],
  }).length).toBeGreaterThan(0)

  const badImport = parseWorkflowFile('{"schema":2,"kind":"workflow"}')
  expect(badImport.ok).toBe(false)
})

test('Workflow native model persists cleanly and projects keyword, selection, and hotkey triggers', async () => {
  const db = openNativeDatabase({ path: ':memory:', models: { Workflow } })
  try {
    const w1 = await Workflow.create({
      name: 'Slugger',
      description: 'Create slug',
      triggerKind: 'keyword',
      triggerValue: 'slug',
      steps: JSON.stringify(sampleWorkflows[0]!.steps),
      enabled: true,
    })
    const w2 = await Workflow.create({
      name: 'Selection Upper',
      description: 'Uppercase selection',
      triggerKind: 'selection',
      triggerValue: '',
      steps: JSON.stringify([{ id: '1', kind: 'uppercase' }, { id: '2', kind: 'copy' }]),
      enabled: true,
    })
    const w3 = await Workflow.create({
      name: 'Quick Hotkey',
      description: '',
      triggerKind: 'hotkey',
      triggerValue: 'Cmd+Shift+U',
      steps: JSON.stringify([{ id: '1', kind: 'trim' }, { id: '2', kind: 'copy' }]),
      enabled: true,
    })

    const rows = [w1, w2, w3].map(m => normalizeWorkflowRow(m as unknown as Record<string, unknown>))
    expect(workflowResults(rows)).toHaveLength(1)
    expect(workflowResults(rows)[0]!.alias).toBe('slug')
    expect(selectionWorkflowResults(rows, 'hello')).toHaveLength(1)
    expect(workflowShortcutHolders(rows)).toEqual([{ id: `workflow:${w3.id}`, title: 'Quick Hotkey', shortcut: 'Cmd+Shift+U' }])
  }
  finally {
    releaseOrm()
    db.close()
  }
})
