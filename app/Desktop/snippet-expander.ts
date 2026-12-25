import { dlopen, FFIType } from 'bun:ffi'
import { toAttrs } from '@stacksjs/orm/define-model'
import AppPreference from '../Models/AppPreference'
import Command from '../Models/Command'
import { expandSnippet } from '../../resources/functions/snippets'
import {
  InlineSnippetMatcher,
  readSnippetExpansionSettings,
} from '../../resources/functions/snippet-expansion'
import type { ExpandableSnippet, SnippetExpansionSettings } from '../../resources/functions/snippet-expansion'
import {
  classifyKeystrokeForMatcher,
  normalizeKeystrokeEvent,
} from '../../resources/functions/keystroke-bridge'
import type {
  KeystrokeBridgeMode,
  KeystrokeForwardPayload,
  KeystrokeTapAdapter,
  NativeKeystrokeEvent,
} from '../../resources/functions/keystroke-bridge'

const noStore = { 'cache-control': 'private, no-store' }

let axTrustFn: (() => boolean) | null | undefined
let secureInputFn: (() => boolean) | null | undefined

/** Check macOS Accessibility permission (`AXIsProcessTrusted`) without prompting. */
export function isAccessibilityTrusted(): boolean {
  if (process.platform !== 'darwin') return false
  if (axTrustFn === undefined) {
    try {
      const lib = dlopen('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices', {
        AXIsProcessTrusted: { args: [], returns: FFIType.bool },
      })
      axTrustFn = () => Boolean(lib.symbols.AXIsProcessTrusted())
    }
    catch {
      axTrustFn = null
    }
  }
  return axTrustFn ? axTrustFn() : false
}

/** Check macOS Carbon `IsSecureEventInputEnabled()` so password fields are never inspected. */
export function isSecureEventInputEnabled(): boolean {
  if (process.platform !== 'darwin') return false
  if (secureInputFn === undefined) {
    try {
      const lib = dlopen('/System/Library/Frameworks/Carbon.framework/Carbon', {
        IsSecureEventInputEnabled: { args: [], returns: FFIType.bool },
      })
      secureInputFn = () => Boolean(lib.symbols.IsSecureEventInputEnabled())
    }
    catch {
      secureInputFn = null
    }
  }
  return secureInputFn ? secureInputFn() : false
}

const replaceTypedTextScript = `
ObjC.import("AppKit");
function run(argv) {
  var backspaces = Math.max(0, Math.min(80, Number(argv[0] || 0)));
  var text = String(argv[1] || "");
  var pb = $.NSPasteboard.generalPasteboard;
  var previous = pb.stringForType($.NSPasteboardTypeString);
  var hadPrevious = Boolean(previous);
  var prevStr = hadPrevious ? ObjC.unwrap(previous) : "";
  pb.clearContents;
  pb.setStringForType(text, $.NSPasteboardTypeString);
  var se = Application("System Events");
  for (var i = 0; i < backspaces; i++) {
    se.keyCode(51);
  }
  se.keystroke("v", { using: "command down" });
  delay(0.12);
  if (hadPrevious) {
    pb.clearContents;
    pb.setStringForType(prevStr, $.NSPasteboardTypeString);
  }
  return "ok";
}
`

const readPasteboardTextScript = `
ObjC.import("AppKit");
function run() {
  var pb = $.NSPasteboard.generalPasteboard;
  var value = pb.stringForType($.NSPasteboardTypeString);
  return value ? ObjC.unwrap(value) : "";
}
`

async function readClipboardText(): Promise<string> {
  if (process.platform !== 'darwin') return ''
  const proc = Bun.spawn(['/usr/bin/osascript', '-l', 'JavaScript', '-e', readPasteboardTextScript], {
    stdout: 'pipe',
    stderr: 'ignore',
    stdin: 'ignore',
  })
  const out = await new Response(proc.stdout as ReadableStream<Uint8Array>).text()
  await proc.exited
  return out.replace(/\n$/, '')
}

async function replaceTypedTrigger(backspaces: number, expandedText: string): Promise<void> {
  if (process.platform !== 'darwin') return
  const proc = Bun.spawn(['/usr/bin/osascript', '-l', 'JavaScript', '-e', replaceTypedTextScript, String(backspaces), expandedText], {
    stdout: 'pipe',
    stderr: 'ignore',
    stdin: 'ignore',
  })
  await proc.exited
}

export interface SnippetExpanderPorts {
  sandboxed?: () => boolean
  accessibilityTrusted?: () => boolean
  secureEventInput?: () => boolean
  readClipboard?: () => Promise<string>
  replaceText?: (backspaces: number, expandedText: string) => Promise<void>
  tap?: KeystrokeTapAdapter
  now?: () => Date
  monotonicNow?: () => number
  suppressionMs?: number
  uuid?: () => string
}

export interface KeystrokeHandleResult {
  expanded: boolean
  snippetId?: number
  output?: string
  latencyMs?: number
  skippedReason?: 'inactive' | 'suppressed' | 'secure-input' | 'synthetic' | 'modifier' | 'boundary-key' | 'reset' | 'invalid'
}

/**
 * Coordinates opt-in inline snippet expansion across the Mac.
 *
 * - Disabled by default globally and per snippet.
 * - Gated off in sandboxed Mac App Store builds, when Accessibility is not granted, and during Secure Event Input.
 * - Matching runs strictly in volatile memory (`InlineSnippetMatcher`); nothing typed is recorded, stored, or logged.
 */
export function createSnippetExpander(ports: SnippetExpanderPorts = {}) {
  const isSandboxed = ports.sandboxed ?? (() => Boolean(process.env.APP_SANDBOX_CONTAINER_ID))
  const checkAccessibility = ports.accessibilityTrusted ?? isAccessibilityTrusted
  const checkSecureInput = ports.secureEventInput ?? isSecureEventInputEnabled
  const readClipboard = ports.readClipboard ?? readClipboardText
  const replaceText = ports.replaceText ?? replaceTypedTrigger
  const tap = ports.tap
  const now = ports.now ?? (() => new Date())
  const monotonicNow = ports.monotonicNow ?? (() => performance.now())
  const suppressionMs = Math.max(0, ports.suppressionMs ?? (ports.tap ? 120 : 0))
  const uuid = ports.uuid ?? (() => crypto.randomUUID())

  const matcher = new InlineSnippetMatcher()
  let settings: SnippetExpansionSettings = readSnippetExpansionSettings(undefined)
  let running = false
  let expanding = false
  let suppressUntil = 0
  let lastExpansionMs: number | null = null
  let tapStarted = false
  let bridgeAvailable = Boolean(tap?.available)
  let bridgeActive = false
  let bridgeMode: KeystrokeBridgeMode = tap?.available ? tap.mode : 'unavailable'
  let bridgeReason = tap?.available ? '' : 'Awaiting Craft CGEventTap bridge in direct-download runtime.'
  let serialQueue: Promise<void> = Promise.resolve()

  async function loadEnabledSnippets(): Promise<ExpandableSnippet[]> {
    const rows = await Command.where('kind', 'snippet').limit(1000).get()
    const list: ExpandableSnippet[] = []
    for (const model of rows) {
      const row = toAttrs<Record<string, unknown>>(model)
      const autoExpand = Boolean(row.autoExpand ?? row.auto_expand)
      const expandKeyword = String(row.expandKeyword ?? row.expand_keyword ?? '').trim()
      if (!autoExpand || !expandKeyword) continue
      list.push({
        id: Number(row.id),
        title: String(row.title ?? ''),
        content: String(row.content ?? ''),
        expandKeyword,
        autoExpand,
      })
    }
    return list
  }

  async function syncTapLifecycle(shouldRun: boolean): Promise<void> {
    if (!tap) return
    bridgeAvailable = tap.available
    bridgeMode = tap.mode
    if (!tap.available) {
      tapStarted = false
      bridgeActive = false
      bridgeReason = 'Craft native CGEventTap bridge is not present in this runtime.'
      return
    }
    if (shouldRun && !tapStarted) {
      const outcome = await tap.start((event: NativeKeystrokeEvent) => {
        void enqueueKeystrokeEvent(event)
      })
      tapStarted = outcome.ok
      bridgeActive = outcome.ok
      bridgeReason = outcome.ok ? '' : (outcome.reason || 'Craft CGEventTap could not be started.')
      return
    }
    if (!shouldRun && tapStarted) {
      tapStarted = false
      bridgeActive = false
      bridgeReason = ''
      await tap.stop()
    }
  }

  async function sync(): Promise<void> {
    const pref = await AppPreference.where('key', 'snippetExpansion').first()
    settings = readSnippetExpansionSettings(pref?.value)
    const snippets = await loadEnabledSnippets()
    matcher.update(snippets, settings)
    const canRun = !isSandboxed() && settings.enabled && checkAccessibility() && matcher.activeCount > 0
    running = canRun
    if (!running) {
      matcher.reset()
      suppressUntil = 0
    }
    await syncTapLifecycle(canRun)
  }

  /** Process one volatile in-memory keystroke event; never logs or persists typed input. */
  async function processKeystrokeEvent(input: KeystrokeForwardPayload | NativeKeystrokeEvent): Promise<KeystrokeHandleResult> {
    if (!running) return { expanded: false, skippedReason: 'inactive' }
    if (input.secureInput || checkSecureInput()) {
      matcher.reset()
      return { expanded: false, skippedReason: 'secure-input' }
    }
    if ('reset' in input && input.reset) {
      matcher.reset()
      return { expanded: false, skippedReason: 'reset' }
    }
    if (expanding || monotonicNow() < suppressUntil) {
      return { expanded: false, skippedReason: 'suppressed' }
    }

    const normalized = normalizeKeystrokeEvent(input)
    if (!normalized) return { expanded: false, skippedReason: 'invalid' }

    const action = classifyKeystrokeForMatcher(normalized)
    if (action.action === 'ignore') {
      return { expanded: false, skippedReason: action.reason === 'synthetic' ? 'synthetic' : 'invalid' }
    }
    if (action.action === 'reset') {
      matcher.reset()
      return { expanded: false, skippedReason: action.reason }
    }
    if (action.key === 'Backspace') {
      matcher.backspace()
      return { expanded: false }
    }

    const matched = matcher.feed(action.key)
    if (!matched) return { expanded: false }

    const startedAt = monotonicNow()
    expanding = true
    try {
      const expanded = await expandSnippet(matched.snippet.content, {
        now: now(),
        uuid,
        clipboard: readClipboard,
      })
      await replaceText(matched.backspaces, expanded)
      const latencyMs = Math.max(0, Math.round((monotonicNow() - startedAt) * 100) / 100)
      lastExpansionMs = latencyMs
      return { expanded: true, snippetId: matched.snippet.id, output: expanded, latencyMs }
    }
    finally {
      expanding = false
      suppressUntil = monotonicNow() + suppressionMs
    }
  }

  /** Serialize keystroke handling in FIFO order so rapid native tap bursts never race. */
  function enqueueKeystrokeEvent(input: KeystrokeForwardPayload | NativeKeystrokeEvent): Promise<KeystrokeHandleResult> {
    const result = serialQueue.then(() => processKeystrokeEvent(input))
    serialQueue = result.then(() => {}, () => {})
    return result
  }

  /** Process one in-memory keystroke event when active; never logs or persists keystrokes. */
  function handleKeystroke(key: string): Promise<KeystrokeHandleResult> {
    return enqueueKeystrokeEvent({ key })
  }

  function handleKeystrokeEvent(event: KeystrokeForwardPayload | NativeKeystrokeEvent): Promise<KeystrokeHandleResult> {
    return enqueueKeystrokeEvent(event)
  }

  function reportBridgeState(report: { available?: boolean, active?: boolean, mode?: KeystrokeBridgeMode, reason?: string }) {
    if (isSandboxed() || tap) return
    bridgeAvailable = Boolean(report.available)
    bridgeActive = bridgeAvailable && running && Boolean(report.active)
    bridgeMode = report.mode === 'craft-cgeventtap' && bridgeAvailable ? 'craft-cgeventtap' : 'unavailable'
    bridgeReason = typeof report.reason === 'string' ? report.reason.slice(0, 200) : ''
  }

  function status() {
    const sandboxed = isSandboxed()
    const accessibilityGranted = sandboxed ? false : checkAccessibility()
    const secureInputActive = sandboxed ? false : checkSecureInput()
    return {
      available: !sandboxed,
      sandboxed,
      accessibilityGranted,
      secureInputActive,
      enabled: sandboxed ? false : settings.enabled,
      prefix: settings.prefix,
      suffix: settings.suffix,
      activeCount: matcher.activeCount,
      running,
      bridgeAvailable: sandboxed ? false : bridgeAvailable,
      bridgeActive: sandboxed ? false : (running && bridgeActive),
      bridgeMode: sandboxed ? 'unavailable' as KeystrokeBridgeMode : bridgeMode,
      bridgeReason: sandboxed ? 'Unavailable in sandboxed Mac App Store builds.' : bridgeReason,
      lastExpansionMs,
    }
  }

  function stop() {
    running = false
    expanding = false
    suppressUntil = 0
    matcher.reset()
    if (tap && tapStarted) {
      tapStarted = false
      bridgeActive = false
      void Promise.resolve(tap.stop()).catch(() => {})
    }
    else {
      bridgeActive = false
    }
  }

  async function handleRequest(request: Request): Promise<Response | null> {
    const { pathname } = new URL(request.url)
    if (pathname === '/api/snippet-expansion/status' && request.method === 'GET') {
      await sync()
      return Response.json({ data: status() }, { headers: noStore })
    }
    if (pathname === '/api/snippet-expansion/sync' && request.method === 'POST') {
      await sync()
      return Response.json({ data: status() }, { headers: noStore })
    }
    if (pathname === '/api/snippet-expansion/bridge-state' && request.method === 'POST') {
      let body: Record<string, unknown>
      try {
        body = await request.json() as Record<string, unknown>
      }
      catch {
        return Response.json({ error: 'Expected a JSON object.' }, { status: 400, headers: noStore })
      }
      reportBridgeState({
        available: body.available === true,
        active: body.active === true,
        mode: body.mode === 'craft-cgeventtap' ? 'craft-cgeventtap' : 'unavailable',
        reason: typeof body.reason === 'string' ? body.reason : '',
      })
      return Response.json({ data: status() }, { headers: noStore })
    }
    if (pathname === '/api/snippet-expansion/keystroke' && request.method === 'POST') {
      if (isSandboxed()) {
        return Response.json({ data: { expanded: false, skippedReason: 'inactive' } }, { headers: noStore })
      }
      let body: Record<string, unknown>
      try {
        body = await request.json() as Record<string, unknown>
      }
      catch {
        return Response.json({ error: 'Expected a JSON object.' }, { status: 400, headers: noStore })
      }
      const outcome = await handleKeystrokeEvent({
        key: typeof body.key === 'string' ? body.key : undefined,
        keyCode: typeof body.keyCode === 'number' ? body.keyCode : undefined,
        modifiers: typeof body.modifiers === 'object' && body.modifiers !== null ? body.modifiers as KeystrokeForwardPayload['modifiers'] : undefined,
        synthetic: body.synthetic === true,
        secureInput: body.secureInput === true,
        reset: body.reset === true,
        timestamp: typeof body.timestamp === 'number' ? body.timestamp : undefined,
      })
      // Never echo typed text or expanded snippet contents over HTTP responses.
      return Response.json({
        data: {
          expanded: outcome.expanded,
          ...(outcome.snippetId !== undefined ? { snippetId: outcome.snippetId } : {}),
          ...(outcome.latencyMs !== undefined ? { latencyMs: outcome.latencyMs } : {}),
          ...(outcome.skippedReason ? { skippedReason: outcome.skippedReason } : {}),
        },
      }, { headers: noStore })
    }
    if (pathname === '/api/snippet-expansion/preview' && request.method === 'POST') {
      let body: Record<string, unknown>
      try {
        body = await request.json() as Record<string, unknown>
      }
      catch {
        return Response.json({ error: 'Expected a JSON object.' }, { status: 400, headers: noStore })
      }
      await sync()
      const sample = String(body.sample ?? '').slice(0, 64)
      const tempMatcher = new InlineSnippetMatcher(await loadEnabledSnippets(), settings)
      for (const ch of sample) {
        const hit = tempMatcher.feed(ch)
        if (hit) {
          const expanded = await expandSnippet(hit.snippet.content, {
            now: now(),
            uuid,
            clipboard: readClipboard,
          })
          return Response.json({ data: { matched: true, trigger: hit.trigger, title: hit.snippet.title, expanded } }, { headers: noStore })
        }
      }
      return Response.json({ data: { matched: false } }, { headers: noStore })
    }
    return null
  }

  return { sync, stop, status, handleKeystroke, handleKeystrokeEvent, reportBridgeState, handleRequest }
}
