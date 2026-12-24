import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { toAttrs } from '@stacksjs/orm/define-model'
import AppPreference from '../Models/AppPreference'
import Command from '../Models/Command'
import { interpolateShellCommand, requiresShellConfirmation } from '../../resources/functions/shell-commands'
import type { ShellRunResult } from '../../resources/functions/shell-commands'

const noStore = { 'cache-control': 'private, no-store' }
const defaultTimeoutMs = 15_000
const maxStreamBytes = 64 * 1024

export interface ShellExecutorPorts {
  sandboxed?: () => boolean
  timeoutMs?: number
  maxBytes?: number
  cwd?: string
}

async function readBoundedStream(stream: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<{ text: string, truncated: boolean }> {
  if (!stream) return { text: '', truncated: false }
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  let truncated = false
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      if (total + value.byteLength > maxBytes) {
        const remaining = maxBytes - total
        if (remaining > 0) chunks.push(value.subarray(0, remaining))
        truncated = true
        await reader.cancel().catch(() => {})
        break
      }
      chunks.push(value)
      total += value.byteLength
    }
  }
  catch { /* stream closed on kill */ }
  finally {
    reader.releaseLock()
  }
  const merged = new Uint8Array(chunks.reduce((acc, chunk) => acc + chunk.byteLength, 0))
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { text: new TextDecoder().decode(merged), truncated }
}

/** Run a reviewed shell command string inside a bounded `/bin/zsh -c` child with timeout and cleanup. */
export async function executeReviewedShell(script: string, options: { timeoutMs?: number, maxBytes?: number, cwd?: string, signal?: AbortSignal } = {}): Promise<ShellRunResult> {
  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs
  const maxBytes = options.maxBytes ?? maxStreamBytes
  const started = performance.now()
  let timedOut = false
  const shellBin = existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/sh'
  const proc = Bun.spawn([shellBin, '-c', script], {
    cwd: options.cwd ?? homedir(),
    stdout: 'pipe',
    stderr: 'pipe',
    stdin: 'ignore',
    env: {
      PATH: process.env.PATH || '/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin',
      HOME: homedir(),
      USER: process.env.USER || '',
      LANG: process.env.LANG || 'en_US.UTF-8',
      TERM: 'dumb',
    },
  })

  const kill = () => {
    try { proc.kill('SIGTERM') }
    catch { /* already exited */ }
    const hard = setTimeout(() => {
      try { proc.kill('SIGKILL') }
      catch { /* already exited */ }
    }, 250)
    hard.unref?.()
  }

  const timer = setTimeout(() => {
    timedOut = true
    kill()
  }, timeoutMs)
  timer.unref?.()
  options.signal?.addEventListener('abort', kill, { once: true })

  try {
    const [out, err, exitCode] = await Promise.all([
      readBoundedStream(proc.stdout as ReadableStream<Uint8Array>, maxBytes),
      readBoundedStream(proc.stderr as ReadableStream<Uint8Array>, maxBytes),
      proc.exited,
    ])
    return {
      exitCode: typeof exitCode === 'number' ? exitCode : -1,
      stdout: out.text,
      stderr: err.text,
      durationMs: Math.max(0, Math.round(performance.now() - started)),
      truncated: out.truncated || err.truncated,
      timedOut,
    }
  }
  finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', kill)
  }
}

async function shellCommandsEnabled(): Promise<boolean> {
  const pref = await AppPreference.where('key', 'shell').first()
  if (!pref) return false
  try { return JSON.parse(pref.value).enabled === true }
  catch { return false }
}

export function createShellCommandsApi(ports: ShellExecutorPorts = {}) {
  const isSandboxed = ports.sandboxed ?? (() => Boolean(process.env.APP_SANDBOX_CONTAINER_ID))

  return async (request: Request): Promise<Response | null> => {
    const { pathname } = new URL(request.url)

    if (pathname === '/api/shell-commands/status' && request.method === 'GET') {
      const sandboxed = isSandboxed()
      const enabled = sandboxed ? false : await shellCommandsEnabled()
      return Response.json({ data: { available: !sandboxed, sandboxed, enabled } }, { headers: noStore })
    }

    if (pathname !== '/api/shell-commands/run') return null
    if (request.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405, headers: noStore })

    if (isSandboxed()) {
      return Response.json({ error: 'Custom shell commands are only available in direct-download builds of Scout.' }, { status: 403, headers: noStore })
    }
    if (!await shellCommandsEnabled()) {
      return Response.json({ error: 'Enable custom shell commands in Settings before running shell commands.' }, { status: 403, headers: noStore })
    }

    let body: Record<string, unknown>
    try {
      const parsed = await request.json()
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid')
      body = parsed as Record<string, unknown>
    }
    catch {
      return Response.json({ error: 'Expected a JSON object.' }, { status: 400, headers: noStore })
    }

    const commandId = Number(body.commandId ?? 0)
    if (!Number.isInteger(commandId) || commandId <= 0)
      return Response.json({ error: 'Only saved, reviewed shell commands can be executed.' }, { status: 422, headers: noStore })

    const model = await Command.find(commandId)
    if (!model) return Response.json({ error: 'Saved shell command not found.' }, { status: 404, headers: noStore })
    const row = toAttrs<Record<string, unknown>>(model)
    if (String(row.kind) !== 'shell')
      return Response.json({ error: 'That saved command is not a shell command.' }, { status: 422, headers: noStore })

    const template = String(row.content ?? '')
    const confirm = Boolean(row.confirm)
    if (requiresShellConfirmation({ content: template, confirm }) && body.confirmed !== true) {
      return Response.json({ error: 'This shell command requires confirmation before running.', needsConfirmation: true }, { status: 400, headers: noStore })
    }

    const argument = typeof body.argument === 'string' ? body.argument.slice(0, 2000) : ''
    const interpolated = interpolateShellCommand(template, argument)
    const result = await executeReviewedShell(interpolated, {
      timeoutMs: ports.timeoutMs,
      maxBytes: ports.maxBytes,
      cwd: ports.cwd,
      signal: request.signal,
    })

    return Response.json({ data: result }, { headers: noStore })
  }
}
