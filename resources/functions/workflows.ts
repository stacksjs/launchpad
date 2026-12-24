import { calculate } from './calculator'
import type { Result } from './search'
import { normalizeShortcut } from './shortcuts'
import type { ShortcutHolder } from './shortcuts'
import { expandSnippet } from './snippets'

export type WorkflowTriggerKind = 'keyword' | 'hotkey' | 'selection'

export type WorkflowStepCategory = 'transform' | 'filter' | 'output'

export type ConditionOperator =
  | 'non-empty'
  | 'contains'
  | 'starts-with'
  | 'ends-with'
  | 'equals'
  | 'matches-regex'
  | 'length-gt'
  | 'length-lt'

export type WorkflowStepKind =
  | 'trim'
  | 'lowercase'
  | 'uppercase'
  | 'titlecase'
  | 'slugify'
  | 'replace'
  | 'template'
  | 'encode-url'
  | 'decode-url'
  | 'base64-encode'
  | 'base64-decode'
  | 'json-extract'
  | 'json-format'
  | 'math'
  | 'regex-extract'
  | 'line-filter'
  | 'sort-lines'
  | 'dedupe-lines'
  | 'prefix-suffix'
  | 'condition'
  | 'copy'
  | 'paste'
  | 'open-url'
  | 'open-file'
  | 'show'
  | 'notify'

export interface WorkflowStep {
  id: string
  kind: WorkflowStepKind
  label?: string
  find?: string
  replaceWith?: string
  useRegex?: boolean
  flags?: string
  template?: string
  path?: string
  pattern?: string
  group?: number
  contains?: string
  invert?: boolean
  prefix?: string
  suffix?: string
  operator?: ConditionOperator
  operand?: string
  onFalse?: 'stop' | 'fallback'
  fallbackValue?: string
  title?: string
}

export interface WorkflowDefinition {
  id?: number
  name: string
  description: string
  triggerKind: WorkflowTriggerKind
  triggerValue: string
  steps: WorkflowStep[]
  enabled: boolean
}

export interface WorkflowStepMeta {
  kind: WorkflowStepKind
  label: string
  category: WorkflowStepCategory
  description: string
}

export const workflowStepCatalog: readonly WorkflowStepMeta[] = [
  { kind: 'trim', label: 'Trim whitespace', category: 'transform', description: 'Remove leading and trailing spaces.' },
  { kind: 'lowercase', label: 'Lowercase', category: 'transform', description: 'Convert input to lowercase.' },
  { kind: 'uppercase', label: 'Uppercase', category: 'transform', description: 'Convert input to uppercase.' },
  { kind: 'titlecase', label: 'Title Case', category: 'transform', description: 'Capitalize each word.' },
  { kind: 'slugify', label: 'Slugify', category: 'transform', description: 'Convert text into a URL-friendly slug.' },
  { kind: 'replace', label: 'Find & Replace', category: 'transform', description: 'Replace matching text or regex.' },
  { kind: 'template', label: 'Format Template', category: 'transform', description: 'Combine {input}, {clipboard}, {date}, {uuid}.' },
  { kind: 'prefix-suffix', label: 'Add Prefix / Suffix', category: 'transform', description: 'Wrap text with prefix and suffix.' },
  { kind: 'encode-url', label: 'URL Encode', category: 'transform', description: 'Percent-encode text for URLs.' },
  { kind: 'decode-url', label: 'URL Decode', category: 'transform', description: 'Decode percent-encoded text.' },
  { kind: 'base64-encode', label: 'Base64 Encode', category: 'transform', description: 'Encode UTF-8 text to Base64.' },
  { kind: 'base64-decode', label: 'Base64 Decode', category: 'transform', description: 'Decode Base64 back to UTF-8 text.' },
  { kind: 'json-extract', label: 'JSON Extract Path', category: 'transform', description: 'Read a dot-path field from JSON.' },
  { kind: 'json-format', label: 'Format JSON', category: 'transform', description: 'Pretty-print valid JSON input.' },
  { kind: 'math', label: 'Calculate Math', category: 'transform', description: 'Evaluate a bounded arithmetic expression.' },
  { kind: 'regex-extract', label: 'Regex Extract', category: 'transform', description: 'Extract a regex match or capture group.' },
  { kind: 'line-filter', label: 'Filter Lines', category: 'transform', description: 'Keep or remove lines matching text.' },
  { kind: 'sort-lines', label: 'Sort Lines', category: 'transform', description: 'Sort lines alphabetically.' },
  { kind: 'dedupe-lines', label: 'Deduplicate Lines', category: 'transform', description: 'Remove duplicate lines while keeping order.' },
  { kind: 'condition', label: 'Filter / Branch Condition', category: 'filter', description: 'Stop or substitute a fallback when a condition fails.' },
  { kind: 'copy', label: 'Copy to Clipboard', category: 'output', description: 'Put the current value on the clipboard.' },
  { kind: 'paste', label: 'Paste into Front App', category: 'output', description: 'Copy and paste into the active app.' },
  { kind: 'open-url', label: 'Open URL', category: 'output', description: 'Open an http/https URL using {input}.' },
  { kind: 'open-file', label: 'Open File', category: 'output', description: 'Open a local file path.' },
  { kind: 'show', label: 'Show Result', category: 'output', description: 'Display the result inside Scout.' },
  { kind: 'notify', label: 'Show Notification', category: 'output', description: 'Send a local notification with the result.' },
]

const stepMetaMap = new Map(workflowStepCatalog.map(item => [item.kind, item]))
export const maxWorkflowSteps = 25
const maxRegexPatternLength = 120

export function stepMeta(kind: WorkflowStepKind): WorkflowStepMeta {
  return stepMetaMap.get(kind) ?? { kind, label: kind, category: 'transform', description: '' }
}

/** Create a new declarative step with sensible defaults for the visual chain builder. */
export function createWorkflowStep(kind: WorkflowStepKind): WorkflowStep {
  const id = `step-${Math.random().toString(36).slice(2, 9)}`
  if (kind === 'replace') return { id, kind, find: '', replaceWith: '', useRegex: false, flags: 'g' }
  if (kind === 'template') return { id, kind, template: '{input}' }
  if (kind === 'prefix-suffix') return { id, kind, prefix: '', suffix: '' }
  if (kind === 'json-extract') return { id, kind, path: '' }
  if (kind === 'regex-extract') return { id, kind, pattern: '', group: 0 }
  if (kind === 'line-filter') return { id, kind, contains: '', invert: false }
  if (kind === 'condition') return { id, kind, operator: 'non-empty', operand: '', onFalse: 'stop', fallbackValue: '' }
  if (kind === 'open-url') return { id, kind, template: 'https://example.com/?q={input}' }
  if (kind === 'open-file') return { id, kind, path: '{input}' }
  if (kind === 'show') return { id, kind, title: '' }
  if (kind === 'notify') return { id, kind, title: 'Scout Workflow' }
  return { id, kind }
}

function safeHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null
  }
  catch {
    return null
  }
}

/** Validate a declarative workflow definition strictly before saving or importing. */
export function validateWorkflowDefinition(def: Partial<WorkflowDefinition>): string[] {
  const issues: string[] = []
  const name = (def.name ?? '').trim()
  if (!name) issues.push('Give the workflow a name.')
  else if (name.length > 120) issues.push('Workflow name must be 120 characters or fewer.')

  const triggerKind = def.triggerKind
  if (!triggerKind || !['keyword', 'hotkey', 'selection'].includes(triggerKind))
    issues.push('Choose a valid trigger: keyword, hotkey, or selection.')

  const triggerValue = (def.triggerValue ?? '').trim()
  if (triggerKind === 'keyword' && !triggerValue)
    issues.push('Keyword workflows need a trigger keyword.')
  if (triggerKind === 'hotkey' && (!triggerValue || !normalizeShortcut(triggerValue)))
    issues.push('Hotkey workflows need a valid shortcut with a modifier key.')

  if (!Array.isArray(def.steps) || def.steps.length === 0) {
    issues.push('Add at least one step to the workflow chain.')
    return issues
  }
  if (def.steps.length > maxWorkflowSteps)
    issues.push(`A workflow can contain at most ${maxWorkflowSteps} steps.`)

  for (let i = 0; i < def.steps.length; i++) {
    const step = def.steps[i]
    if (!step || typeof step !== 'object' || !stepMetaMap.has(step.kind)) {
      issues.push(`Step ${i + 1} has an unsupported step type.`)
      continue
    }
    if (step.kind === 'open-url') {
      const sample = (step.template || '').replaceAll('{input}', 'test')
      if (!safeHttpUrl(sample)) issues.push(`Step ${i + 1} (Open URL) must use an http:// or https:// URL template.`)
    }
    if (step.kind === 'replace' && step.useRegex) {
      if (!step.find || step.find.length > maxRegexPatternLength) issues.push(`Step ${i + 1} regex pattern must be 1–${maxRegexPatternLength} characters.`)
      else {
        try { void new RegExp(step.find, (step.flags || 'g').replace(/[^gimsu]/g, '')) }
        catch { issues.push(`Step ${i + 1} has an invalid regular expression.`) }
      }
    }
    if (step.kind === 'regex-extract') {
      if (!step.pattern || step.pattern.length > maxRegexPatternLength) issues.push(`Step ${i + 1} regex pattern must be 1–${maxRegexPatternLength} characters.`)
      else {
        try { void new RegExp(step.pattern) }
        catch { issues.push(`Step ${i + 1} has an invalid regular expression.`) }
      }
    }
    if (step.kind === 'condition' && step.operator === 'matches-regex') {
      if (!step.operand || step.operand.length > maxRegexPatternLength) issues.push(`Step ${i + 1} condition regex must be 1–${maxRegexPatternLength} characters.`)
      else {
        try { void new RegExp(step.operand) }
        catch { issues.push(`Step ${i + 1} condition has an invalid regular expression.`) }
      }
    }
  }
  return issues
}

export interface WorkflowStepTrace {
  stepId: string
  kind: WorkflowStepKind
  label: string
  input: string
  output: string
  passed: boolean
  skipped: boolean
  dryRunEffect?: string
  durationMs: number
  error?: string
}

export interface WorkflowExecutionPorts {
  clipboardRead: () => Promise<string>
  copyText: (text: string) => Promise<void>
  pasteText: (text: string) => Promise<void>
  openUrl: (url: string) => Promise<void>
  openFile: (path: string) => Promise<void>
  showResult: (title: string, content: string) => Promise<void> | void
  notify: (title: string, body: string) => Promise<void> | void
  now?: () => Date
  uuid?: () => string
}

export interface WorkflowRunOptions {
  dryRun?: boolean
  /** When set (0-indexed inclusive), stops after executing this step for step-by-step debugging. */
  maxStepIndex?: number
}

export interface WorkflowRunOutcome {
  ok: boolean
  stopped: boolean
  finalValue: string
  trace: WorkflowStepTrace[]
  error?: string
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

function fromBase64(encoded: string): string {
  const binary = atob(encoded.trim())
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

function extractJsonPath(input: string, path: string): string {
  const parsed = JSON.parse(input) as unknown
  const segments = (path || '').split('.').map(s => s.trim()).filter(Boolean)
  let current: unknown = parsed
  for (const seg of segments) {
    if (current === null || current === undefined || typeof current !== 'object') return ''
    if (Array.isArray(current)) {
      const idx = Number(seg)
      current = Number.isInteger(idx) && idx >= 0 && idx < current.length ? current[idx] : undefined
    }
    else {
      const obj = current as Record<string, unknown>
      current = Object.hasOwn(obj, seg) ? obj[seg] : undefined
    }
  }
  if (current === undefined || current === null) return ''
  return typeof current === 'string' ? current : JSON.stringify(current, null, 2)
}

function evaluateCondition(value: string, step: WorkflowStep): boolean {
  const op = step.operator ?? 'non-empty'
  const operand = step.operand ?? ''
  if (op === 'non-empty') return value.trim().length > 0
  if (op === 'contains') return value.toLocaleLowerCase().includes(operand.toLocaleLowerCase())
  if (op === 'starts-with') return value.toLocaleLowerCase().startsWith(operand.toLocaleLowerCase())
  if (op === 'ends-with') return value.toLocaleLowerCase().endsWith(operand.toLocaleLowerCase())
  if (op === 'equals') return value.trim() === operand.trim()
  if (op === 'length-gt') return value.length > Number(operand || 0)
  if (op === 'length-lt') return value.length < Number(operand || 0)
  if (op === 'matches-regex') {
    if (!operand || operand.length > maxRegexPatternLength) return false
    return new RegExp(operand).test(value)
  }
  return false
}

/**
 * Execute a declarative workflow chain step by step.
 * Sandbox-safe: interprets only the declared vocabulary; never evaluates user code.
 */
export async function runWorkflow(
  workflow: WorkflowDefinition,
  initialInput: string,
  ports: WorkflowExecutionPorts,
  options: WorkflowRunOptions = {},
): Promise<WorkflowRunOutcome> {
  const trace: WorkflowStepTrace[] = []
  let current = initialInput ?? ''
  const dryRun = options.dryRun === true
  const lastIndex = options.maxStepIndex !== undefined
    ? Math.min(workflow.steps.length - 1, Math.max(-1, options.maxStepIndex))
    : workflow.steps.length - 1

  for (let i = 0; i <= lastIndex; i++) {
    const step = workflow.steps[i]!
    const started = performance.now()
    const input = current
    const label = step.label?.trim() || stepMeta(step.kind).label
    let passed = true
    let dryRunEffect: string | undefined

    try {
      switch (step.kind) {
        case 'trim':
          current = input.trim()
          break
        case 'lowercase':
          current = input.toLocaleLowerCase()
          break
        case 'uppercase':
          current = input.toLocaleUpperCase()
          break
        case 'titlecase':
          current = input.replace(/\b(\p{L})(\p{L}*)/gu, (_, first: string, rest: string) => first.toLocaleUpperCase() + rest.toLocaleLowerCase())
          break
        case 'slugify':
          current = input.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
          break
        case 'replace': {
          const find = step.find ?? ''
          const replacement = step.replaceWith ?? ''
          if (!find) break
          if (step.useRegex) {
            const flags = (step.flags || 'g').replace(/[^gimsu]/g, '')
            current = input.replace(new RegExp(find, flags), replacement)
          }
          else {
            current = input.replaceAll(find, replacement)
          }
          break
        }
        case 'template': {
          const withInput = (step.template ?? '{input}').replaceAll('{input}', input)
          current = await expandSnippet(withInput, {
            now: ports.now ? ports.now() : new Date(),
            uuid: ports.uuid ?? (() => crypto.randomUUID()),
            clipboard: ports.clipboardRead,
          })
          break
        }
        case 'prefix-suffix':
          current = `${step.prefix ?? ''}${input}${step.suffix ?? ''}`
          break
        case 'encode-url':
          current = encodeURIComponent(input)
          break
        case 'decode-url':
          current = decodeURIComponent(input)
          break
        case 'base64-encode':
          current = toBase64(input)
          break
        case 'base64-decode':
          current = fromBase64(input)
          break
        case 'json-extract':
          current = extractJsonPath(input, step.path ?? '')
          break
        case 'json-format':
          current = JSON.stringify(JSON.parse(input), null, 2)
          break
        case 'math': {
          const answer = calculate(input)
          if (answer === null) throw new Error('Input is not a valid arithmetic expression.')
          current = answer
          break
        }
        case 'regex-extract': {
          const regex = new RegExp(step.pattern ?? '')
          const match = regex.exec(input)
          const group = Math.max(0, Number(step.group ?? 0) || 0)
          current = match ? (match[group] ?? match[0] ?? '') : ''
          break
        }
        case 'line-filter': {
          const needle = (step.contains ?? '').toLocaleLowerCase()
          const invert = Boolean(step.invert)
          current = input
            .split(/\r?\n/)
            .filter(line => {
              const matched = !needle || line.toLocaleLowerCase().includes(needle)
              return invert ? !matched : matched
            })
            .join('\n')
          break
        }
        case 'sort-lines':
          current = input.split(/\r?\n/).sort((a, b) => a.localeCompare(b)).join('\n')
          break
        case 'dedupe-lines': {
          const seen = new Set<string>()
          current = input.split(/\r?\n/).filter(line => {
            if (seen.has(line)) return false
            seen.add(line)
            return true
          }).join('\n')
          break
        }
        case 'condition': {
          passed = evaluateCondition(input, step)
          if (!passed) {
            if (step.onFalse === 'fallback') {
              current = step.fallbackValue ?? ''
            }
            else {
              trace.push({ stepId: step.id, kind: step.kind, label, input, output: input, passed: false, skipped: false, durationMs: Math.round(performance.now() - started) })
              for (let r = i + 1; r <= lastIndex; r++) {
                const rest = workflow.steps[r]!
                trace.push({ stepId: rest.id, kind: rest.kind, label: rest.label?.trim() || stepMeta(rest.kind).label, input: '', output: '', passed: false, skipped: true, durationMs: 0 })
              }
              return { ok: true, stopped: true, finalValue: input, trace }
            }
          }
          break
        }
        case 'copy':
          if (dryRun) dryRunEffect = `Would copy ${current.length} characters to clipboard`
          else await ports.copyText(current)
          break
        case 'paste':
          if (dryRun) dryRunEffect = `Would copy and paste ${current.length} characters into frontmost app`
          else {
            await ports.copyText(current)
            await ports.pasteText(current)
          }
          break
        case 'open-url': {
          const built = (step.template || '').replaceAll('{input}', encodeURIComponent(current))
          const valid = safeHttpUrl(built)
          if (!valid) throw new Error('Workflow URL must use http:// or https://.')
          if (dryRun) dryRunEffect = `Would open URL: ${valid}`
          else await ports.openUrl(valid)
          break
        }
        case 'open-file': {
          const resolved = (step.path || '{input}').replaceAll('{input}', current).trim()
          if (!resolved.startsWith('/') || resolved.includes('\0') || resolved.split('/').includes('..'))
            throw new Error('Workflow file path must be an absolute path without "..".')
          if (dryRun) dryRunEffect = `Would open file: ${resolved}`
          else await ports.openFile(resolved)
          break
        }
        case 'show':
          if (dryRun) dryRunEffect = `Would show result (${step.title || workflow.name})`
          else await ports.showResult(step.title?.trim() || workflow.name, current)
          break
        case 'notify':
          if (dryRun) dryRunEffect = `Would notify "${step.title || workflow.name}": ${current.slice(0, 80)}`
          else await ports.notify(step.title?.trim() || workflow.name, current.slice(0, 240))
          break
      }

      trace.push({
        stepId: step.id,
        kind: step.kind,
        label,
        input,
        output: current,
        passed,
        skipped: false,
        ...(dryRunEffect ? { dryRunEffect } : {}),
        durationMs: Math.max(0, Math.round(performance.now() - started)),
      })
    }
    catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason)
      trace.push({
        stepId: step.id,
        kind: step.kind,
        label,
        input,
        output: current,
        passed: false,
        skipped: false,
        durationMs: Math.max(0, Math.round(performance.now() - started)),
        error: message,
      })
      return { ok: false, stopped: true, finalValue: current, trace, error: message }
    }
  }

  return { ok: true, stopped: false, finalValue: current, trace }
}

/** Serialize a single workflow to a portable, shareable JSON document. */
export function serializeWorkflowFile(workflow: WorkflowDefinition): string {
  return JSON.stringify({
    schema: 1,
    app: 'scout',
    kind: 'workflow',
    workflow: {
      name: workflow.name.trim(),
      description: workflow.description.trim(),
      triggerKind: workflow.triggerKind,
      triggerValue: workflow.triggerValue.trim(),
      enabled: Boolean(workflow.enabled),
      steps: workflow.steps,
    },
  }, null, 2)
}

/** Parse and strictly validate a single-file JSON workflow export. */
export function parseWorkflowFile(raw: string): { ok: true, workflow: WorkflowDefinition } | { ok: false, issues: string[] } {
  let parsed: unknown
  try { parsed = JSON.parse(raw) }
  catch { return { ok: false, issues: ['That file is not valid JSON.'] } }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    return { ok: false, issues: ['Workflow file must be a JSON object.'] }
  const doc = parsed as Record<string, unknown>
  if (doc.schema !== 1 || doc.kind !== 'workflow' || !doc.workflow || typeof doc.workflow !== 'object')
    return { ok: false, issues: ['Expected a Scout v1 workflow file (schema: 1, kind: "workflow").'] }
  const w = doc.workflow as Record<string, unknown>
  const candidate: WorkflowDefinition = {
    name: String(w.name ?? '').trim(),
    description: String(w.description ?? '').trim(),
    triggerKind: String(w.triggerKind ?? 'keyword') as WorkflowTriggerKind,
    triggerValue: String(w.triggerValue ?? '').trim(),
    enabled: w.enabled !== false,
    steps: Array.isArray(w.steps) ? (w.steps as WorkflowStep[]) : [],
  }
  const issues = validateWorkflowDefinition(candidate)
  if (issues.length) return { ok: false, issues }
  return { ok: true, workflow: candidate }
}

/** Normalize a raw Workflow model row from SQLite / REST API. */
export function normalizeWorkflowRow(row: Record<string, unknown>): WorkflowDefinition {
  let steps: WorkflowStep[] = []
  try {
    const parsed = typeof row.steps === 'string' ? JSON.parse(row.steps) : row.steps
    if (Array.isArray(parsed)) steps = parsed as WorkflowStep[]
  }
  catch { steps = [] }
  const rawTrigger = String(row.triggerKind ?? row.trigger_kind ?? 'keyword')
  const triggerKind: WorkflowTriggerKind = rawTrigger === 'hotkey' || rawTrigger === 'selection' ? rawTrigger : 'keyword'
  return {
    id: Number(row.id ?? 0),
    name: String(row.name ?? ''),
    description: String(row.description ?? ''),
    triggerKind,
    triggerValue: String(row.triggerValue ?? row.trigger_value ?? ''),
    steps,
    enabled: Boolean(row.enabled ?? true),
  }
}

/** Convert enabled keyword workflows into searchable palette results. */
export function workflowResults(workflows: readonly WorkflowDefinition[]): Result[] {
  return workflows
    .filter(w => w.enabled && w.triggerKind === 'keyword' && w.id)
    .map(w => ({
      key: `workflow:${w.id}`,
      id: w.id,
      title: w.name,
      subtitle: w.description || `Workflow · ${w.steps.length} ${w.steps.length === 1 ? 'step' : 'steps'}`,
      kind: 'workflow',
      content: String(w.id),
      alias: w.triggerValue,
    }))
}

/** Convert enabled selection workflows into leading rows when text is handed over from macOS Services. */
export function selectionWorkflowResults(workflows: readonly WorkflowDefinition[], selectionText: string): Result[] {
  if (!selectionText.trim()) return []
  return workflows
    .filter(w => w.enabled && w.triggerKind === 'selection' && w.id)
    .map(w => ({
      key: `workflow-sel:${w.id}`,
      id: w.id,
      title: w.name,
      subtitle: `Run workflow on selection · ${w.steps.length} ${w.steps.length === 1 ? 'step' : 'steps'}`,
      kind: 'workflow',
      content: String(w.id),
      detail: selectionText,
    }))
}

/** Convert enabled hotkey workflows into global shortcut holders for Craft registration. */
export function workflowShortcutHolders(workflows: readonly WorkflowDefinition[]): ShortcutHolder[] {
  return workflows
    .filter(w => w.enabled && w.triggerKind === 'hotkey' && w.triggerValue && w.id)
    .map(w => ({ id: `workflow:${w.id}`, title: w.name, shortcut: w.triggerValue }))
}

export const sampleWorkflows: readonly WorkflowDefinition[] = [
  {
    name: 'URL Slug & Copy',
    description: 'Trim, convert input into a clean kebab-case slug, and copy it.',
    triggerKind: 'keyword',
    triggerValue: 'slug',
    enabled: true,
    steps: [
      { id: 's1', kind: 'trim' },
      { id: 's2', kind: 'condition', operator: 'non-empty', operand: '', onFalse: 'stop' },
      { id: 's3', kind: 'slugify' },
      { id: 's4', kind: 'copy' },
      { id: 's5', kind: 'notify', title: 'Slug copied' },
    ],
  },
  {
    name: 'GitHub Issue Search',
    description: 'Trim query and open GitHub issues search in your browser.',
    triggerKind: 'keyword',
    triggerValue: 'ghfind',
    enabled: true,
    steps: [
      { id: 's1', kind: 'trim' },
      { id: 's2', kind: 'open-url', template: 'https://github.com/search?q={input}&type=issues' },
    ],
  },
]
