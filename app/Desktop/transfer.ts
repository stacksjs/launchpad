import { rename, stat, unlink } from 'node:fs/promises'
import { hostname } from 'node:os'
import { isAbsolute } from 'node:path'
import { getDatabase } from '@stacksjs/query-builder'
import AppPreference from '../Models/AppPreference'
import Command from '../Models/Command'
import Extension from '../Models/Extension'
import LaunchRecord from '../Models/LaunchRecord'
import Theme from '../Models/Theme'
import {
  buildDocument,
  carriedPreferences,
  describeDifference,
  describePlan,
  describeReport,
  documentName,
  folderPath,
  identity,
  planMerge,
  readDocument,
  sameRow,
  serializeDocument,
} from '../../resources/functions/transfer'
import type { ConflictChoice, TransferCommand, TransferDocument, TransferExtension, TransferFavorite, TransferKind, TransferPreference, TransferRow, TransferSource, TransferTheme } from '../../resources/functions/transfer'

/**
 * Writing a setup to a file the person chose, and reading one back.
 *
 * The file is the only thing that moves. Scout never reaches the network for this and never puts the document
 * anywhere the person did not name, so a folder watched by a syncing service is a choice they make rather than a
 * service this app connects to. `resources/functions/transfer.ts` owns the format and the merge; this owns the disk
 * and the database.
 */

/** Large enough for any real setup, small enough that a wrong file is refused rather than read into memory. */
const maxBytes = 4 * 1024 * 1024
/** One page of rows. Every table read here is configuration, so none of them is expected to be long. */
const page = 1000

/** Read a whole table by paging on the identifier, so one long table cannot be silently cut off at a page. */
async function allRows<T extends { id: number }>(fetch: (cursor: number) => T[] | Promise<T[]>): Promise<T[]> {
  const rows: T[] = []
  for (let cursor = 0; ;) {
    const part = await fetch(cursor)
    rows.push(...part)
    if (part.length < page) return rows
    cursor = part.at(-1)!.id
  }
}

/** The configuration as it stands on this Mac, with the row identifiers an import needs to update anything. */
async function readLocal(): Promise<{ source: TransferSource, ids: Map<string, number> }> {
  const commands = await allRows(cursor => Command.where('id', '>', cursor).orderBy('id').limit(page).get())
  const themes = await allRows(cursor => Theme.where('id', '>', cursor).orderBy('id').limit(page).get())
  const extensions = await allRows(cursor => Extension.where('id', '>', cursor).orderBy('id').limit(page).get())
  const preferences = await allRows(cursor => AppPreference.where('id', '>', cursor).orderBy('id').limit(page).get())
  const favorites = await allRows(cursor => LaunchRecord.where('id', '>', cursor).orderBy('id').limit(page).get())
  const source: TransferSource = {
    // Custom shell commands stay local to the Mac where they were written and reviewed; never transport them in settings files.
    commands: commands.filter(row => row.kind === 'quicklink' || row.kind === 'snippet').map(row => ({ title: row.title, kind: row.kind as 'quicklink' | 'snippet', content: row.content, alias: row.alias ?? '', shortcut: row.shortcut ?? '' })),
    themes: themes.map(row => ({ name: row.name, light: row.light, dark: row.dark, font: row.font ?? '' })),
    // SQLite has no boolean type, so these columns come back as 0 and 1. Comparing them against `true` would have
    // quietly dropped every favourite and exported every disabled extension as enabled.
    extensions: extensions.map(row => ({ name: row.name, manifest: row.manifest, enabled: Boolean(row.enabled) })),
    preferences: preferences.map(row => ({ key: row.key, value: row.value })),
    favorites: favorites.map(row => ({ key: row.key, aliases: row.aliases ?? '', favorite: Boolean(row.favorite) })),
  }
  const ids = new Map<string, number>()
  const remember = (kind: TransferKind, rows: readonly { id: number }[], values: readonly unknown[]) => {
    rows.forEach((row, index) => { ids.set(`${kind}:${identity(kind, values[index] as TransferRow)}`, row.id) })
  }
  remember('command', commands, source.commands)
  remember('theme', themes, source.themes)
  remember('extension', extensions, source.extensions)
  remember('preference', preferences, source.preferences)
  remember('favorite', favorites, source.favorites)
  return { source, ids }
}

export interface ImportReport { added: number, replaced: number, unchanged: number, conflicts: number, summary: string }

/**
 * Apply an already-read document.
 *
 * The plan the person agreed to is advisory: it is derived again here against the rows as they are now, so an import
 * cannot act on a view of the database that has moved on. A conflict is written only when its incoming side was
 * chosen, and a favourite keeps its launch count either way — that number belongs to this Mac.
 */
async function applyDocument(document: TransferDocument, choice: ConflictChoice): Promise<ImportReport> {
  const db = getDatabase() as { exec?: (sql: string) => void } | null
  const inTransaction = Boolean(db?.exec)
  if (inTransaction) db!.exec!('BEGIN IMMEDIATE')
  try {
    const { source, ids } = await readLocal()
    const plan = planMerge(document, source)
    let added = 0
    let replaced = 0
    for (const entry of plan.add) {
      const key = `${entry.kind}:${identity(entry.kind, entry.row)}`
      const id = ids.get(key)
      // A LaunchRecord with only a launch count already has a row ID; update its favorite/aliases without losing counts.
      if (entry.kind === 'favorite' && id !== undefined) {
        await updateRow('favorite', id, entry.row)
        added++
        continue
      }
      if (id !== undefined) continue
      await createRow(entry.kind, entry.row)
      added++
    }
    if (choice === 'theirs') {
      for (const entry of plan.conflicts) {
        const key = `${entry.kind}:${identity(entry.kind, entry.row)}`
        const id = ids.get(key)
        if (id === undefined || sameRow(entry.kind, entry.mine, entry.row)) continue
        await updateRow(entry.kind, id, entry.row)
        replaced++
      }
    }
    if (inTransaction) db!.exec!('COMMIT')
    const report = { added, replaced, unchanged: plan.unchanged, conflicts: plan.conflicts.length }
    return { ...report, summary: describeReport(report) }
  }
  catch (reason) {
    if (inTransaction) {
      try { db!.exec!('ROLLBACK') }
      catch { /* already rolled back */ }
    }
    throw reason
  }
}

async function createRow(kind: TransferKind, row: TransferRow): Promise<void> {
  if (kind === 'command') {
    const { title, kind: sort, content, alias, shortcut } = row as TransferCommand
    await Command.create({ title, kind: sort, content, alias, shortcut })
  }
  else if (kind === 'theme') {
    const { name, light, dark, font } = row as TransferTheme
    await Theme.create({ name, light, dark, font })
  }
  else if (kind === 'extension') {
    const { name, manifest, enabled } = row as TransferExtension
    await Extension.create({ name, manifest, enabled })
  }
  else if (kind === 'preference') {
    const { key, value } = row as TransferPreference
    await AppPreference.create({ key, value })
  }
  else {
    // A new ranking row starts with no launches: the favourite travelled, the count did not.
    const { key, aliases, favorite } = row as TransferFavorite
    await LaunchRecord.create({ key, aliases, favorite, launches: 0, lastUsed: 0 })
  }
}

async function updateRow(kind: TransferKind, id: number, row: TransferRow): Promise<void> {
  if (kind === 'command') {
    const { title, kind: sort, content, alias, shortcut } = row as TransferCommand
    await Command.update(id, { title, kind: sort, content, alias, shortcut })
  }
  else if (kind === 'theme') {
    const { name, light, dark, font } = row as TransferTheme
    await Theme.update(id, { name, light, dark, font })
  }
  else if (kind === 'extension') {
    const { name, manifest, enabled } = row as TransferExtension
    await Extension.update(id, { name, manifest, enabled })
  }
  else if (kind === 'preference') {
    await AppPreference.update(id, { value: (row as TransferPreference).value })
  }
  else {
    // Only the two chosen fields are written, so an import can never rewrite a launch count or a last-used time.
    const { aliases, favorite } = row as TransferFavorite
    await LaunchRecord.update(id, { aliases, favorite })
  }
}

export interface TransferPorts {
  read?: (path: string) => Promise<{ text: string, bytes: number }>
  write?: (path: string, text: string) => Promise<number>
  machine?: () => string
  now?: () => Date
  version?: string
}

const refuse = (reason: string, status = 400) => Response.json({ error: reason }, { status, headers: { 'cache-control': 'private, no-store' } })

/** A path the person picked in a native dialog, which is still checked: an export writes, and writing the wrong thing is unrecoverable. */
function checkPath(value: unknown): string | null {
  if (typeof value !== 'string' || !value || value !== value.trim() || value.length > 1024) return null
  if (!isAbsolute(value) || value.includes('\0') || value.split('/').includes('..')) return null
  return value
}

export function createTransferApi(options: TransferPorts = {}) {
  const machine = options.machine ?? hostname
  const now = options.now ?? (() => new Date())
  const version = options.version ?? ''
  let importQueue: Promise<unknown> = Promise.resolve()
  const serializeImport = <T>(work: () => Promise<T>): Promise<T> => {
    const task = importQueue.then(work)
    importQueue = task.catch(() => {})
    return task
  }
  const read = options.read ?? (async (path: string) => {
    const info = await stat(path)
    if (!info.isFile()) throw new Error('That file could not be read.')
    if (info.size > maxBytes) throw new Error('That file is too large to be a Scout settings file.')
    const text = await Bun.file(path).text()
    const bytes = new TextEncoder().encode(text).length
    if (bytes > maxBytes) throw new Error('That file is too large to be a Scout settings file.')
    return { text, bytes }
  })
  const write = options.write ?? (async (path: string, text: string) => {
    const bytes = new TextEncoder().encode(text).length
    const temporary = `${path}.${crypto.randomUUID()}.tmp`
    try {
      await Bun.write(temporary, text)
      await rename(temporary, path)
      return bytes
    }
    catch (reason) {
      await unlink(temporary).catch(() => {})
      throw reason
    }
  })

  async function document(): Promise<TransferDocument> {
    const { source } = await readLocal()
    return buildDocument(source, { version, at: now() })
  }

  return async (request: Request): Promise<Response | null> => {
    const { pathname } = new URL(request.url)
    if (pathname !== '/api/transfer' && !pathname.startsWith('/api/transfer/')) return null
    const headers = { 'cache-control': 'private, no-store' }

    if (pathname === '/api/transfer' && request.method === 'GET') {
      const built = await document()
      return Response.json({ data: { document: built, name: documentName(machine()), carried: carriedPreferences } }, { headers })
    }

    if (request.method !== 'POST') return refuse('Method not allowed', 405)
    let raw: unknown
    try { raw = await request.json() }
    catch { return refuse('Expected a JSON body.') }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return refuse('Expected a JSON object.')
    const body = raw as Record<string, unknown>
    // A kept copy names its folder and lets the file be named here, so every Mac's copy is named the same way.
    const folder = checkPath(body.folder)
    const path = folder ? folderPath(folder, documentName(machine())) : checkPath(body.path)
    if (!path) return refuse('That is not a usable file path.')

    if (pathname === '/api/transfer/export') {
      const text = serializeDocument(await document())
      try {
        const bytes = await write(path, text)
        return Response.json({ data: { path, bytes } }, { headers })
      }
      catch { return refuse('That file could not be written. Choose another folder.') }
    }

    if (pathname === '/api/transfer/preview' || pathname === '/api/transfer/import') {
      let text: string
      try { text = (await read(path)).text }
      catch (reason) { return refuse(reason instanceof Error && reason.message.includes('too large') ? reason.message : 'That file could not be read.') }
      const parsed = readDocument(text)
      if (!parsed.ok) return refuse(parsed.reason)
      if (pathname === '/api/transfer/preview') {
        const { source } = await readLocal()
        const plan = planMerge(parsed.document, source)
        return Response.json({
          data: {
            from: parsed.document.launchpad,
            exportedAt: parsed.document.exportedAt,
            add: plan.add.map(entry => ({ kind: entry.kind, label: entry.label })),
            // Both sides travel with the conflict so the screen can show the difference rather than assert it.
            conflicts: plan.conflicts.map(entry => ({ kind: entry.kind, label: entry.label, differences: describeDifference(entry.kind, entry.mine, entry.row) })),
            unchanged: plan.unchanged,
            summary: describePlan(plan),
          },
        }, { headers })
      }
      const choice: ConflictChoice = body.choice === 'theirs' ? 'theirs' : 'mine'
      try {
        return Response.json({ data: await serializeImport(() => applyDocument(parsed.document, choice)) }, { headers })
      }
      catch { return refuse('That settings file could not be imported.', 422) }
    }

    return refuse('Not found', 404)
  }
}
