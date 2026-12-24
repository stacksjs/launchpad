import { access, readdir, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { toAttrs } from '@stacksjs/orm/define-model'
import SearchFolder from '../Models/SearchFolder'
import type { FileMatch } from './files'
import { nameMatches, rankFiles, searchWords } from './files'
import { normalizeSearchFolder, searchFolderLabel, shouldSkipFolderEntry, validateSearchFolderPath } from '../../resources/functions/search-folders'
import type { FolderAccessStatus, SearchFolderRecord } from '../../resources/functions/search-folders'

export interface FolderIndexOptions {
  home?: string
  maxEntriesPerFolder?: number
  maxTotalEntries?: number
  maxDepth?: number
  now?: () => number
}

const noStore = { 'cache-control': 'private, no-store' }

function classifyAccessError(reason: unknown): FolderAccessStatus {
  const code = (reason as { code?: string } | null)?.code ?? ''
  if (code === 'ENOENT' || code === 'ENOTDIR') return 'missing'
  return 'revoked'
}

/**
 * Bounded, cancellable background indexer for user-selected folders.
 *
 * Works cleanly inside App Sandbox (using security-scoped bookmarks) as well as direct builds,
 * detects revoked or missing folders with a recoverable UI state, and enforces strict entry/depth caps.
 */
export function createFolderIndexer(options: FolderIndexOptions = {}) {
  const home = options.home ?? homedir()
  const maxEntriesPerFolder = options.maxEntriesPerFolder ?? 4000
  const maxTotalEntries = options.maxTotalEntries ?? 12000
  const maxDepth = options.maxDepth ?? 8
  const now = options.now ?? Date.now

  const indexedByFolder = new Map<number, FileMatch[]>()
  let activeController: AbortController | null = null
  let totalIndexed = 0

  function formatFolder(path: string): string {
    return dirname(path).replace(home, '~')
  }

  /** Walk one granted folder breadth-first with exclusions, depth bound, entry cap and AbortSignal cancellation. */
  async function scanFolder(rootPath: string, budget: number, signal?: AbortSignal): Promise<{ entries: FileMatch[], status: FolderAccessStatus, aborted: boolean }> {
    if (signal?.aborted) return { entries: [], status: 'active', aborted: true }
    try {
      await access(rootPath, constants.R_OK)
      const rootInfo = await stat(rootPath)
      if (!rootInfo.isDirectory()) return { entries: [], status: 'missing', aborted: false }
    }
    catch (reason) {
      return { entries: [], status: classifyAccessError(reason), aborted: false }
    }

    const entries: FileMatch[] = []
    const queue: { dir: string, depth: number }[] = [{ dir: rootPath, depth: 0 }]
    const cap = Math.max(0, Math.min(maxEntriesPerFolder, budget))

    while (queue.length > 0 && entries.length < cap) {
      if (signal?.aborted) return { entries, status: 'active', aborted: true }
      const current = queue.shift()!
      let dirents
      try {
        dirents = await readdir(current.dir, { withFileTypes: true })
      }
      catch (reason) {
        if (current.depth === 0) return { entries: [], status: classifyAccessError(reason), aborted: false }
        continue
      }
      for (const dirent of dirents) {
        if (signal?.aborted) return { entries, status: 'active', aborted: true }
        if (entries.length >= cap) break
        if (shouldSkipFolderEntry(dirent.name)) continue
        const fullPath = join(current.dir, dirent.name)
        const isDir = dirent.isDirectory()
        let modifiedAt = 0
        try {
          const info = await stat(fullPath)
          modifiedAt = info.mtimeMs
        }
        catch {
          continue
        }
        entries.push({
          path: fullPath,
          name: basename(fullPath),
          folder: formatFolder(fullPath),
          directory: isDir,
          modifiedAt,
        })
        if (isDir && current.depth + 1 < maxDepth) queue.push({ dir: fullPath, depth: current.depth + 1 })
      }
    }
    return { entries, status: 'active', aborted: false }
  }

  async function listFolders(): Promise<SearchFolderRecord[]> {
    const rows = await SearchFolder.orderBy('id', 'asc').limit(100).get()
    return rows.map(row => normalizeSearchFolder(toAttrs<Record<string, unknown>>(row)))
  }

  async function reindex(targetId?: number): Promise<SearchFolderRecord[]> {
    activeController?.abort()
    const controller = new AbortController()
    activeController = controller
    const folders = await listFolders()
    const activeIds = new Set(folders.map(f => f.id))
    for (const id of indexedByFolder.keys()) {
      if (!activeIds.has(id)) indexedByFolder.delete(id)
    }

    let remainingBudget = maxTotalEntries
    for (const folder of folders) {
      if (controller.signal.aborted) break
      if (!folder.enabled) {
        indexedByFolder.delete(folder.id)
        continue
      }
      if (targetId !== undefined && folder.id !== targetId) {
        remainingBudget = Math.max(0, remainingBudget - (indexedByFolder.get(folder.id)?.length ?? 0))
        continue
      }
      const scanned = await scanFolder(folder.path, remainingBudget, controller.signal)
      if (scanned.aborted) break
      if (scanned.status === 'active') {
        indexedByFolder.set(folder.id, scanned.entries)
        remainingBudget = Math.max(0, remainingBudget - scanned.entries.length)
        await SearchFolder.update(folder.id, {
          accessStatus: 'active',
          indexedCount: scanned.entries.length,
          lastIndexedAt: now(),
        })
      }
      else {
        indexedByFolder.delete(folder.id)
        await SearchFolder.update(folder.id, {
          accessStatus: scanned.status,
          indexedCount: 0,
        })
      }
    }

    totalIndexed = 0
    for (const list of indexedByFolder.values()) totalIndexed += list.length
    if (activeController === controller) activeController = null
    return await listFolders()
  }

  function cancel() {
    activeController?.abort()
    activeController = null
  }

  function search(query: string, limit = 30): FileMatch[] {
    const words = searchWords(query)
    if (words.join('').length < 2) return []
    const matched: FileMatch[] = []
    for (const list of indexedByFolder.values()) {
      for (let i = 0; i < list.length; i++) {
        const entry = list[i]!
        if (nameMatches(entry.name, words)) matched.push(entry)
      }
    }
    return rankFiles(matched, query).slice(0, limit)
  }

  async function stats(): Promise<{ activeFolders: number, revokedFolders: number, indexedEntries: number, activeRoots: string[] }> {
    const folders = await listFolders()
    const activeRoots: string[] = []
    let revokedFolders = 0
    for (const folder of folders) {
      if (!folder.enabled) continue
      if (folder.accessStatus === 'active') activeRoots.push(folder.path)
      else if (folder.accessStatus === 'revoked') revokedFolders++
    }
    return { activeFolders: activeRoots.length, revokedFolders, indexedEntries: totalIndexed, activeRoots }
  }

  return { scanFolder, reindex, cancel, search, stats, listFolders }
}

export type FolderIndexer = ReturnType<typeof createFolderIndexer>

export function createSearchFoldersApi(indexer: FolderIndexer, home = homedir()) {
  return async (request: Request): Promise<Response | null> => {
    const { pathname } = new URL(request.url)
    if (pathname !== '/api/search-folders/reindex' && pathname !== '/api/search-folders/add' && pathname !== '/api/search-folders/regrant') return null
    if (request.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405, headers: noStore })

    let body: Record<string, unknown> = {}
    try {
      const text = await request.text()
      if (text.trim()) {
        const parsed = JSON.parse(text)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid')
        body = parsed as Record<string, unknown>
      }
    }
    catch {
      return Response.json({ error: 'Expected a JSON object.' }, { status: 400, headers: noStore })
    }

    if (pathname === '/api/search-folders/reindex') {
      const id = typeof body.id === 'number' && Number.isInteger(body.id) ? body.id : undefined
      const folders = await indexer.reindex(id)
      return Response.json({ data: folders }, { headers: noStore })
    }

    if (pathname === '/api/search-folders/add') {
      const path = validateSearchFolderPath(String(body.path ?? ''))
      if (!path) return Response.json({ error: 'Choose a valid user folder to index.' }, { status: 422, headers: noStore })
      const existing = await SearchFolder.where('path', path).first()
      let id: number
      if (existing) {
        const row = toAttrs<Record<string, unknown>>(existing)
        id = Number(row.id)
        await SearchFolder.update(id, { enabled: true, accessStatus: 'active' })
      }
      else {
        const created = await SearchFolder.create({
          path,
          label: searchFolderLabel(path, home),
          enabled: true,
          accessStatus: 'active',
          indexedCount: 0,
          lastIndexedAt: 0,
        })
        id = Number(toAttrs<Record<string, unknown>>(created).id)
      }
      const folders = await indexer.reindex(id)
      return Response.json({ data: folders }, { status: existing ? 200 : 201, headers: noStore })
    }

    if (pathname === '/api/search-folders/regrant') {
      const id = typeof body.id === 'number' && Number.isInteger(body.id) ? body.id : 0
      const path = validateSearchFolderPath(String(body.path ?? ''))
      if (!id && !path) return Response.json({ error: 'Folder id or path is required.' }, { status: 422, headers: noStore })
      const existing = id ? await SearchFolder.find(id) : await SearchFolder.where('path', path!).first()
      if (!existing) return Response.json({ error: 'Search folder not found.' }, { status: 404, headers: noStore })
      const row = toAttrs<Record<string, unknown>>(existing)
      const targetId = Number(row.id)
      await SearchFolder.update(targetId, { accessStatus: 'active', enabled: true })
      const folders = await indexer.reindex(targetId)
      return Response.json({ data: folders }, { headers: noStore })
    }

    return null
  }
}
