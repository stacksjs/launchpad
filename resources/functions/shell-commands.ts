import type { Result } from './search'
import { quicklinkArgument } from './search'

export type ShellOutputMode = 'show' | 'copy' | 'silent'

export interface ShellRunResult {
  exitCode: number
  stdout: string
  stderr: string
  durationMs: number
  truncated: boolean
  timedOut: boolean
}

/**
 * Quote a single argument safely for POSIX shells (`/bin/zsh`, `/bin/sh`).
 * Wraps in single quotes and replaces embedded single quotes with `'\''`,
 * eliminating command substitution, variable expansion, globbing and pipes.
 */
export function posixShellQuote(value: string): string {
  const clean = (value ?? '').replace(/\0/g, '')
  return `'${clean.replace(/'/g, '\'\\\'\'')}'`
}

/** True when a shell command template expects a query argument (`{query}` or `{arg}`). */
export function shellCommandTakesArgument(template: string): boolean {
  return /\{(?:query|arg)\}/.test(template || '')
}

/** Substitute `{query}` and `{arg}` placeholders with POSIX-escaped user arguments. */
export function interpolateShellCommand(template: string, argument = ''): string {
  const quoted = posixShellQuote(argument)
  return (template || '').replace(/\{(?:query|arg)\}/g, () => quoted)
}

/** Extract the query argument typed after a shell command's alias or title. */
export function shellCommandArgument(item: Pick<Result, 'title' | 'alias' | 'content'>, input: string): string {
  if (!shellCommandTakesArgument(item.content)) return ''
  const synthetic: Result = { key: 'shell:arg', subtitle: '', kind: 'shell', title: item.title, alias: item.alias, content: item.content.replace(/\{arg\}/g, '{query}') }
  return quicklinkArgument(synthetic, input) ?? ''
}

const destructivePatterns: readonly RegExp[] = [
  /(?:^|[\s;|&(])rm(?:\s|$)/i,
  /(?:^|[\s;|&(])sudo(?:\s|$)/i,
  /(?:^|[\s;|&(])mkfs(?:\.[a-z0-9]+)?(?:\s|$)/i,
  /(?:^|[\s;|&(])dd(?:\s|$)/i,
  /\bdiskutil\s+(?:erase|zeroDisk|secureErase|partitionDisk|apfs\s+delete)/i,
  /(?:^|[\s;|&(])(?:shutdown|reboot|halt|poweroff)(?:\s|$)/i,
  /(?:^|[\s;|&(])(?:killall|pkill|kill\s+-9)(?:\s|$)/i,
  /\b(?:chmod|chown)\s+[^\n]*-R\b/i,
  />\s*\/dev\//i,
  /(?:^|[\s;|&(])truncate(?:\s|$)/i,
  /\bgit\s+(?:reset\s+--hard|clean\s+-[a-z]*f|push\s+[^\n]*(?:--force|-f\b))/i,
  /\blaunchctl\s+(?:unload|bootout|remove)\b/i,
  /\bsrm\b/i,
]

/** Detect shell commands that can mutate or erase system/user data so Scout always asks first. */
export function isDestructiveShellCommand(command: string): boolean {
  const text = (command || '').trim()
  if (!text) return false
  return destructivePatterns.some(pattern => pattern.test(text))
}

/** True when a shell command must ask for confirmation before running. */
export function requiresShellConfirmation(command: { content: string, confirm?: boolean }): boolean {
  return Boolean(command.confirm) || isDestructiveShellCommand(command.content)
}

/** Combine stdout/stderr into a clean display string for the output viewer or clipboard. */
export function formatShellOutput(result: ShellRunResult): string {
  const out = result.stdout.trimEnd()
  const err = result.stderr.trimEnd()
  if (out && err) return `${out}\n\n--- stderr ---\n${err}`
  return out || err || '(No output)'
}
