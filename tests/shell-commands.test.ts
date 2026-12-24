import { expect, test } from 'bun:test'
import { releaseOrm } from '@stacksjs/query-builder'
import { openNativeDatabase } from '@stacksjs/orm/native'
import AppPreference from '../app/Models/AppPreference'
import Command from '../app/Models/Command'
import { createShellCommandsApi } from '../app/Desktop/shell-commands'
import {
  formatShellOutput,
  interpolateShellCommand,
  isDestructiveShellCommand,
  posixShellQuote,
  requiresShellConfirmation,
  shellCommandArgument,
} from '../resources/functions/shell-commands'
import { rankResults } from '../resources/functions/search'

test('POSIX quoting neutralizes shell metacharacters and destructive detection flags risky commands', () => {
  expect(posixShellQuote('hello world')).toBe("'hello world'")
  expect(posixShellQuote("it's $(whoami); rm -rf /")).toBe("'it'\\''s $(whoami); rm -rf /'")
  expect(interpolateShellCommand('printf %s {query}', '$(id)')).toBe("printf %s '$(id)'")
  expect(interpolateShellCommand('echo {arg}', '`uname`')).toBe("echo '`uname`'")

  expect(isDestructiveShellCommand('rm -rf ./dist')).toBe(true)
  expect(isDestructiveShellCommand('sudo dscacheutil -flushcache')).toBe(true)
  expect(isDestructiveShellCommand('git reset --hard HEAD~1')).toBe(true)
  expect(isDestructiveShellCommand('echo "hello" && date')).toBe(false)
  expect(requiresShellConfirmation({ content: 'echo hi', confirm: true })).toBe(true)
  expect(requiresShellConfirmation({ content: 'echo hi', confirm: false })).toBe(false)
})

test('shell command argument matching works via alias and title in search ranking', () => {
  const item = { key: 'command:1', title: 'Echo text', alias: 'sh-echo', kind: 'shell', content: 'printf "%s" {query}', subtitle: 'Shell' }
  expect(rankResults([item], 'sh-echo hello world')).toEqual([item])
  expect(shellCommandArgument(item, 'sh-echo hello world')).toBe('hello world')
})

test('shell command API enforces direct-only sandbox gate, opt-in gate, saved-ID-only, confirmation, and safe argument escaping', async () => {
  const db = openNativeDatabase({ path: ':memory:', models: { AppPreference, Command } })
  try {
    const safeCmd = await Command.create({ title: 'Safe Echo', kind: 'shell', content: 'printf "VAL=%s" {query}', alias: 'secho', confirm: false, outputMode: 'show' })
    const riskyCmd = await Command.create({ title: 'Cleanup', kind: 'shell', content: 'rm -rf /tmp/nonexistent-scout-test', alias: 'clean', confirm: false, outputMode: 'show' })
    const slowCmd = await Command.create({ title: 'Slow', kind: 'shell', content: 'sleep 5', alias: 'slow', confirm: false, outputMode: 'show' })
    const linkCmd = await Command.create({ title: 'Link', kind: 'quicklink', content: 'https://example.com', alias: 'ex' })

    const post = (api: ReturnType<typeof createShellCommandsApi>, body: object) =>
      api(new Request('http://localhost/api/shell-commands/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))

    // 1. Sandboxed (App Store) build refuses execution outright.
    const sandboxApi = createShellCommandsApi({ sandboxed: () => true })
    const sandboxStatus = await (await sandboxApi(new Request('http://localhost/api/shell-commands/status')))!.json()
    expect(sandboxStatus.data).toEqual({ available: false, sandboxed: true, enabled: false })
    expect((await post(sandboxApi, { commandId: safeCmd.id }))?.status).toBe(403)

    // 2. Direct build still refuses until explicitly opted in.
    const directApi = createShellCommandsApi({ sandboxed: () => false, timeoutMs: 200 })
    expect((await post(directApi, { commandId: safeCmd.id }))?.status).toBe(403)

    // 3. Opt in via AppPreference.
    await AppPreference.create({ key: 'shell', value: JSON.stringify({ enabled: true }) })
    const status = await (await directApi(new Request('http://localhost/api/shell-commands/status')))!.json()
    expect(status.data).toEqual({ available: true, sandboxed: false, enabled: true })

    // 4. Rejects non-shell commands and missing IDs.
    expect((await post(directApi, { commandId: linkCmd.id }))?.status).toBe(422)
    expect((await post(directApi, { commandId: 999999 }))?.status).toBe(404)

    // 5. Destructive commands require explicit confirmation.
    const needsConfirm = await post(directApi, { commandId: riskyCmd.id })
    expect(needsConfirm?.status).toBe(400)
    expect((await needsConfirm!.json()).needsConfirmation).toBe(true)

    // 6. Runs safe command and preserves shell metacharacters verbatim without code injection.
    const injectionArg = '$(echo PWNED); `id` \'quoted\''
    const ok = await post(directApi, { commandId: safeCmd.id, argument: injectionArg })
    expect(ok?.status).toBe(200)
    const result = (await ok!.json()).data
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toBe(`VAL=${injectionArg}`)
    expect(formatShellOutput(result)).toBe(`VAL=${injectionArg}`)

    // 7. Timeout terminates runaway commands cleanly.
    const timed = await post(directApi, { commandId: slowCmd.id })
    expect(timed?.status).toBe(200)
    expect((await timed!.json()).data.timedOut).toBe(true)
  }
  finally {
    releaseOrm()
    db.close()
  }
})
