import { readdir, stat } from 'node:fs/promises'
import { watch } from 'node:fs'
import type { FSWatcher } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, normalize } from 'node:path'
import type { Result } from '../../resources/functions/search'
import { readApplicationMetadata } from '@stacksjs/desktop/application-metadata'
import { applicationSearchAliases } from '../../resources/functions/application-aliases'

const appCollator = new Intl.Collator()

/** One unreadable bundle falls back to its filename instead of failing the whole scan. */
function readMetadata(path: string): ReturnType<typeof readApplicationMetadata> {
  try { return readApplicationMetadata(path) }
  catch { return null }
}

/** Scan application folders without walking inside bundles or following directory symlinks. */
export function createApplicationDiscovery(roots = ['/Applications', '/System/Applications', join(homedir(), 'Applications')], options: { watch?: boolean, maxAgeMs?: number } = {}) {
  let pending: Promise<Result[]> | undefined
  let snapshot: Result[] | undefined
  let scannedAt = 0
  let revision = 0
  let scannedRevision = -1
  let closed = false
  const watchers = new Map<string, FSWatcher>()
  const metadata = new Map<string, ReturnType<typeof readApplicationMetadata>>()
  const maxAge = options.maxAgeMs ?? 30000
  function observe(root: string) {
    if (closed || watchers.has(root)) return false
    try {
      // Watch only discovery directories, never entire app resource trees.
      const watcher = watch(root, (_event, filename) => {
        // Ignore hidden Finder metadata files (.DS_Store, .localized) so browsing /Applications never flushes app metadata.
        if (filename && filename.startsWith('.')) return
        revision++
        if (filename && /\.app$/i.test(filename)) metadata.delete(join(root, filename))
        else metadata.clear()
      })
      watcher.unref()
      watcher.on('error', () => {
        watcher.close()
        watchers.delete(root)
        revision++
        metadata.clear()
      })
      watchers.set(root, watcher)
      return true
    }
    catch { /* Missing or unwatchable roots are retried on the next visible refresh. */ }
    return false
  }
  const discover = (): Promise<Result[]> => {
    if (options.watch) {
      for (const root of new Set(roots)) if (observe(root)) revision++
      if (snapshot && scannedRevision === revision && performance.now() - scannedAt < maxAge) return Promise.resolve(snapshot)
    }
    pending ??= (async () => {
      const scanningRevision = revision
      // A periodic safety scan also refreshes metadata in case a filesystem event was lost.
      if (!options.watch || performance.now() - scannedAt >= maxAge) metadata.clear()
      const apps = new Map<string, Result>()
      const neededWatchers = new Set(roots)
      const directories = [...new Set(roots)].map(path => ({ path, depth: 0 }))
      while (directories.length && !closed) {
        await Promise.all(directories.splice(0, 4).map(async ({ path: root, depth }) => {
          if (closed) return
          if (options.watch) {
            neededWatchers.add(root)
            observe(root)
          }
          let entries
          try { entries = await readdir(root, { withFileTypes: true }) }
          catch (error) {
            // A folder that vanished or became a file mid-scan must not discard every other app.
            if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes((error as NodeJS.ErrnoException).code || '')) return
            throw error
          }
          for (const entry of entries) {
            if (entry.name.startsWith('.')) continue
            const path = join(root, entry.name)
            if (/\.app$/i.test(entry.name) && (entry.isDirectory() || entry.isSymbolicLink())) {
              const filename = entry.name.slice(0, -4)
              if (!metadata.has(path)) metadata.set(path, readMetadata(path))
              const info = metadata.get(path)
              const title = info?.displayName || filename
              const searchAliases = applicationSearchAliases({ filename, displayName: title, bundleName: info?.bundleName, bundleId: info?.bundleId })
              apps.set(path, { key: path, title, bundleId: info?.bundleId || '', searchAliases, subtitle: 'Application', kind: 'application', content: path })
            }
            else if (entry.isDirectory() && depth < 4) directories.push({ path, depth: depth + 1 })
          }
        }))
      }
      for (const path of metadata.keys()) if (!apps.has(path)) metadata.delete(path)
      for (const [path, watcher] of watchers) if (!neededWatchers.has(path)) {
        watcher.close()
        watchers.delete(path)
      }
      const sorted = [...apps.values()].sort((a, b) => appCollator.compare(a.title, b.title) || appCollator.compare(a.key, b.key))
      if (closed) {
        for (const watcher of watchers.values()) watcher.close()
        watchers.clear()
        metadata.clear()
        return sorted
      }
      snapshot = sorted
      scannedAt = performance.now()
      scannedRevision = scanningRevision
      if (revision !== scanningRevision) metadata.clear()
      return snapshot
    })().finally(() => { pending = undefined })
    return pending
  }
  return Object.assign(discover, { close: () => {
    closed = true
    for (const watcher of watchers.values()) watcher.close()
    watchers.clear()
    metadata.clear()
    snapshot = undefined
    revision++
  } })
}

export const installedApplications = createApplicationDiscovery(undefined, { watch: true })

export interface ApplicationLaunchProcess {
  exited: Promise<number>
  stderr?: ReadableStream<Uint8Array> | number | null
  unref?: () => void
}

export interface ApplicationLaunchOptions {
  sandboxed?: boolean
  graceMs?: number
  stat?: (path: string) => Promise<{ isDirectory: () => boolean }>
  spawn?: (path: string) => ApplicationLaunchProcess
}

/** Accept only normalized absolute `.app` bundle paths without control characters or traversal. */
export function isValidApplicationPath(path: string): boolean {
  if (!path || path.includes('\0') || !isAbsolute(path)) return false
  const cleaned = path.replace(/\/+$/, '')
  if (!/\.app$/i.test(cleaned)) return false
  if (cleaned.split('/').includes('..')) return false
  return normalize(cleaned) === cleaned
}

/**
 * Launch macOS `.app` bundles from the backend process via `/usr/bin/open` so heavy launches
 * never stall the Craft UI thread under system load. Waits only a brief grace window to surface
 * immediate failures before returning 202 and letting Launch Services finish in the background.
 */
export function createApplicationLaunchApi(options: ApplicationLaunchOptions = {}) {
  const sandboxed = options.sandboxed ?? Boolean(process.env.APP_SANDBOX_CONTAINER_ID)
  const graceMs = options.graceMs ?? 120
  const check = options.stat ?? stat
  const spawn = options.spawn ?? ((path: string) => Bun.spawn(['/usr/bin/open', path], { stdin: 'ignore', stdout: 'ignore', stderr: 'pipe' }))
  const headers = { 'cache-control': 'private, no-store' }

  return async (request: Request): Promise<Response | null> => {
    if (new URL(request.url).pathname !== '/api/applications/launch' || request.method !== 'POST') return null
    if (sandboxed) return Response.json({ fallback: true, error: 'Use native shell bridge in sandbox.' }, { status: 501, headers })
    let body: { path?: unknown } | null = null
    try { body = await request.json() as { path?: unknown } }
    catch { return Response.json({ launched: false, error: 'Invalid launch request.' }, { status: 400, headers }) }
    const path = typeof body?.path === 'string' ? body.path.trim().replace(/\/+$/, '') : ''
    if (!isValidApplicationPath(path)) return Response.json({ launched: false, error: 'Invalid application path.' }, { status: 400, headers })
    try {
      const info = await check(path)
      if (!info.isDirectory()) return Response.json({ launched: false, error: 'Application could not be found.' }, { status: 404, headers })
    }
    catch { return Response.json({ launched: false, error: 'Application could not be found.' }, { status: 404, headers }) }

    let child: ApplicationLaunchProcess
    try { child = spawn(path) }
    catch { return Response.json({ fallback: true, error: 'Background launcher unavailable.' }, { status: 501, headers }) }
    child.unref?.()

    const stderrPromise = child.stderr && typeof child.stderr !== 'number'
      ? new Response(child.stderr).text().catch(() => '')
      : Promise.resolve('')

    let timer: ReturnType<typeof setTimeout> | undefined
    const outcome = await Promise.race([
      child.exited.then(code => ({ done: true as const, code })),
      new Promise<{ done: false }>(resolve => {
        timer = setTimeout(() => resolve({ done: false }), graceMs)
        timer.unref?.()
      }),
    ])
    if (timer) clearTimeout(timer)

    if (!outcome.done) {
      // Drain pipes/exit quietly so the detached launch finishes in the background without backpressure.
      void stderrPromise
      void child.exited.catch(() => {})
      return Response.json({ launched: true, background: true }, { status: 202, headers })
    }
    if (outcome.code === 0) {
      void stderrPromise
      return Response.json({ launched: true, background: false }, { headers })
    }
    const detail = (await stderrPromise).trim().slice(0, 300)
    return Response.json({ launched: false, error: detail || 'Application could not be opened.' }, { status: 422, headers })
  }
}
