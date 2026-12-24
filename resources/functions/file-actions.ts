import { basename, dirname, extname, join } from 'node:path'
import { isWithin, normalizePath } from './browse'

export type FileActionKind = 'rename' | 'duplicate' | 'move' | 'copy' | 'trash' | 'open-with'

/** Validate a single file or folder name for rename operations. */
export function validateFileName(raw: string): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 255) return null
  if (trimmed === '.' || trimmed === '..') return null
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('\0')) return null
  if (/[\x00-\x1F\x7F]/.test(trimmed)) return null
  return trimmed
}

/** Check whether `target` sits strictly within at least one allowed root (home or granted search folder). */
export function isAllowedFilePath(target: string, allowedRoots: readonly string[], allowRootItself = false): boolean {
  if (typeof target !== 'string' || !target.startsWith('/') || target.includes('\0') || target.split('/').includes('..'))
    return false
  const normalized = normalizePath(target)
  for (const root of allowedRoots) {
    if (!root) continue
    const base = normalizePath(root)
    if (normalized === base) return allowRootItself
    if (isWithin(normalized, base)) return true
  }
  return false
}

/** Generate a non-colliding macOS-style duplicate name (`file copy.txt`, `file copy 2.txt`). */
export function duplicateFileName(existingName: string, taken: ReadonlySet<string>): string {
  const ext = extname(existingName)
  const stem = ext && existingName.length > ext.length ? existingName.slice(0, -ext.length) : existingName
  const first = `${stem} copy${ext}`
  if (!taken.has(first)) return first
  for (let n = 2; n < 1000; n++) {
    const candidate = `${stem} copy ${n}${ext}`
    if (!taken.has(candidate)) return candidate
  }
  return `${stem} copy ${Date.now()}${ext}`
}

/** Resolve a non-colliding copy target path inside `destinationDir`. */
export function copyTargetPath(sourcePath: string, destinationDir: string, taken: ReadonlySet<string>): string {
  const name = basename(sourcePath)
  if (!taken.has(name)) return join(destinationDir, name)
  return join(destinationDir, duplicateFileName(name, taken))
}

/** Validate that moving/copying `sourcePath` into `destinationDir` does not move a folder into itself. */
export function isValidDestination(sourcePath: string, destinationDir: string): boolean {
  const src = normalizePath(sourcePath)
  const dst = normalizePath(destinationDir)
  if (src === dst) return false
  if (dst.startsWith(`${src}/`)) return false
  return dirname(src) !== dst || true
}
