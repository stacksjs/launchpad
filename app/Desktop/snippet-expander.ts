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

const noStore = { 'cache-control': 'private, no-store' }

let axTrustFn: (() => boolean) | null | undefined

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
  readClipboard?: () => Promise<string>
  replaceText?: (backspaces: number, expandedText: string) => Promise<void>
  now?: () => Date
  uuid?: () => string
}

/**
 * Coordinates opt-in inline snippet expansion across the Mac.
 *
 * - Disabled by default globally and per snippet.
 * - Gated off in sandboxed Mac App Store builds and when Accessibility is not granted.
 * - Matching runs strictly in volatile memory (`InlineSnippetMatcher`); nothing typed is recorded, stored, or logged.
 */
export function createSnippetExpander(ports: SnippetExpanderPorts = {}) {
  const isSandboxed = ports.sandboxed ?? (() => Boolean(process.env.APP_SANDBOX_CONTAINER_ID))
  const checkAccessibility = ports.accessibilityTrusted ?? isAccessibilityTrusted
  const readClipboard = ports.readClipboard ?? readClipboardText
  const replaceText = ports.replaceText ?? replaceTypedTrigger
  const now = ports.now ?? (() => new Date())
  const uuid = ports.uuid ?? (() => crypto.randomUUID())

  const matcher = new InlineSnippetMatcher()
  let settings: SnippetExpansionSettings = readSnippetExpansionSettings(undefined)
  let running = false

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

  async function sync(): Promise<void> {
    const pref = await AppPreference.where('key', 'snippetExpansion').first()
    settings = readSnippetExpansionSettings(pref?.value)
    const snippets = await loadEnabledSnippets()
    matcher.update(snippets, settings)
    const canRun = !isSandboxed() && settings.enabled && checkAccessibility() && matcher.activeCount > 0
    running = canRun
    if (!running) matcher.reset()
  }

  /** Process one in-memory keystroke event when active; never logs or persists keystrokes. */
  async function handleKeystroke(key: string): Promise<{ expanded: boolean, snippetId?: number, output?: string }> {
    if (!running) return { expanded: false }
    if (key === 'Backspace') {
      matcher.backspace()
      return { expanded: false }
    }
    if (key === 'Escape' || key === 'Enter' || key === 'Tab' || key.startsWith('Arrow')) {
      matcher.reset()
      return { expanded: false }
    }
    const matched = matcher.feed(key)
    if (!matched) return { expanded: false }
    const expanded = await expandSnippet(matched.snippet.content, {
      now: now(),
      uuid,
      clipboard: readClipboard,
    })
    await replaceText(matched.backspaces, expanded)
    return { expanded: true, snippetId: matched.snippet.id, output: expanded }
  }

  function status() {
    const sandboxed = isSandboxed()
    const accessibilityGranted = sandboxed ? false : checkAccessibility()
    return {
      available: !sandboxed,
      sandboxed,
      accessibilityGranted,
      enabled: sandboxed ? false : settings.enabled,
      prefix: settings.prefix,
      suffix: settings.suffix,
      activeCount: matcher.activeCount,
      running,
    }
  }

  function stop() {
    running = false
    matcher.reset()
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

  return { sync, stop, status, handleKeystroke, handleRequest }
}
