import { getDatabase } from '@stacksjs/query-builder'
import { bundledPackageCatalog, bundledPackageCatalogRevision, fetchPackageCatalog } from 'ts-pantry/catalog'
import type { PackageCatalogEntry } from 'ts-pantry/catalog'
import type { DesktopFetch, DesktopInstallJob } from 'ts-pantry/desktop'
import CatalogPackage from '../Models/CatalogPackage'
import AppPreference from '../Models/AppPreference'
import { pantryPackageKinds } from '../../resources/functions/activity'

const maxPantryBodyBytes = 4096
const noStore = { 'cache-control': 'private, no-store' }
const validPackageKinds = new Set<string>(pantryPackageKinds)

let bundledKindByDomain: Map<string, PackageCatalogEntry['kind']> | undefined
function lookupBundledKind(domain: string): PackageCatalogEntry['kind'] | undefined {
  bundledKindByDomain ??= new Map(bundledPackageCatalog().map(entry => [entry.domain, entry.kind]))
  return bundledKindByDomain.get(domain)
}

async function readBoundedText(request: Request, maxBytes: number): Promise<string | null> {
  const header = request.headers.get('content-length')
  if (header !== null) {
    const declared = Number(header)
    if (!Number.isFinite(declared) || declared < 0 || declared > maxBytes) return null
  }
  if (!request.body) return ''
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let text = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > maxBytes) {
        await reader.cancel().catch(() => {})
        return null
      }
      text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
    return text
  }
  finally { reader.releaseLock() }
}

let seeded: Promise<void> | undefined
let refreshing: Promise<PackageCatalogEntry[]> | undefined
let cachedCatalogJson: string | null = null
let cachedCatalogDb: unknown = null
const jsonHeaders = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store' }
async function store(entries: readonly PackageCatalogEntry[]) {
  cachedCatalogJson = null
  cachedCatalogDb = null
  const unique = new Map<string, PackageCatalogEntry>()
  for (const entry of entries) {
    if (!entry || typeof entry.domain !== 'string' || !entry.domain || entry.domain.length > 255) continue
    if (typeof entry.name !== 'string' || !entry.name || entry.name.length > 160) continue
    if (typeof entry.kind !== 'string' || !validPackageKinds.has(entry.kind)) continue
    if (!unique.has(entry.domain)) unique.set(entry.domain, entry)
  }
  const db = getDatabase() as { exec?: (sql: string) => void } | null
  const inTransaction = Boolean(db?.exec)
  if (inTransaction) db!.exec!('BEGIN IMMEDIATE')
  try {
    const existing = await CatalogPackage.limit(50000).get()
    const byDomain = new Map(existing.map(row => [row.domain, row]))
    for (const entry of unique.values()) {
      const metadata = JSON.stringify(entry)
      const previous = byDomain.get(entry.domain)
      const data = { domain: entry.domain, name: entry.name, kind: entry.kind, metadata }
      if (!previous) await CatalogPackage.create(data)
      else if (previous.metadata !== metadata) await CatalogPackage.update(previous.id, data)
    }
    for (const previous of existing) if (!unique.has(previous.domain)) await CatalogPackage.destroy(previous.id)
    if (inTransaction) db!.exec!('COMMIT')
  }
  catch (reason) {
    if (inTransaction) {
      try { db!.exec!('ROLLBACK') }
      catch { /* already rolled back */ }
    }
    throw reason
  }
}
async function ensureSeeded() {
  seeded ??= (async () => {
    const saved = await AppPreference.where('key', 'pantryCatalog').first()
    if (saved?.value !== bundledPackageCatalogRevision) {
      await store(bundledPackageCatalog())
      if (saved) await AppPreference.update(saved.id, { value: bundledPackageCatalogRevision })
      else await AppPreference.create({ key: 'pantryCatalog', value: bundledPackageCatalogRevision })
    }
  })().catch(error => {
    seeded = undefined
    throw error
  })
  await seeded
}
async function catalogJson(): Promise<string> {
  await ensureSeeded()
  const db = getDatabase()
  if (cachedCatalogJson !== null && cachedCatalogDb === db) return cachedCatalogJson
  const rows = await CatalogPackage.orderBy('name').limit(50000).get()
  // One damaged row must not hide the rest of the catalog; the next refresh rewrites it.
  const entries = rows.flatMap((row) => {
    try { return [JSON.parse(row.metadata) as PackageCatalogEntry] }
    catch { return [] }
  })
  cachedCatalogJson = JSON.stringify({ data: entries })
  cachedCatalogDb = db
  return cachedCatalogJson
}

/** Public catalog refreshes never send a search term. The installer stays in Pantry's own process. */
export async function pantryApi(request: Request, options: { fetch?: DesktopFetch, onJobs?: (jobs: readonly DesktopInstallJob[]) => Promise<void> } = {}): Promise<Response | null> {
  const url = new URL(request.url)
  const json = (data: unknown, status = 200) => Response.json({ data }, { status, headers: noStore })
  const fail = (error: string, status: number) => Response.json({ error }, { status, headers: noStore })
  if (url.pathname === '/api/pantry/catalog' && request.method === 'GET') return new Response(await catalogJson(), { headers: jsonHeaders })
  if (url.pathname === '/api/pantry/catalog/refresh' && request.method === 'POST') {
    refreshing ??= (async () => {
      await ensureSeeded()
      const entries = await fetchPackageCatalog()
      await store(entries)
      return entries
    })().finally(() => { refreshing = undefined })
    try { return json(await refreshing) }
    catch (error) { return fail(error instanceof Error ? error.message : 'Catalog refresh failed. The saved catalog is still available.', 502) }
  }
  const prefix = '/api/pantry/desktop'
  if (!url.pathname.startsWith(`${prefix}/`)) return null
  const path = url.pathname.slice(prefix.length)
  const allowed = (request.method === 'GET' && (path === '/health' || path === '/v1/installed' || path === '/v1/jobs' || /^\/v1\/jobs\/[a-f0-9-]{36}$/i.test(path)))
    || (request.method === 'POST' && ['/pair', '/v1/install', '/v1/uninstall'].includes(path))
    || (request.method === 'DELETE' && path === '/v1/connection')
  if (!allowed) return fail('Unsupported Pantry request.', 404)
  try {
    const headers = new Headers()
    const authorization = request.headers.get('authorization')
    if (authorization) headers.set('authorization', authorization)
    if (request.method === 'POST') headers.set('content-type', 'application/json')
    // Refuse an oversized body while streaming UTF-8 bytes so chunked payloads cannot exhaust memory.
    const body = request.method === 'POST' ? await readBoundedText(request, maxPantryBodyBytes) : undefined
    if (body === null) return fail('Pantry request is too large.', 413)
    const response = await (options.fetch ?? fetch)(`http://127.0.0.1:46473${path}`, { method: request.method, headers, body, signal: AbortSignal.timeout(15000), redirect: 'error' })
    const text = await response.text()
    if (response.ok && options.onJobs && (path === '/v1/install' || path === '/v1/uninstall' || path.startsWith('/v1/jobs'))) {
      try {
        const payload = JSON.parse(text)
        const candidates = Array.isArray(payload.jobs) ? payload.jobs : [payload.job]
        const jobs: DesktopInstallJob[] = []
        for (const candidate of candidates) {
          if (!candidate || typeof candidate !== 'object' || typeof candidate.domain !== 'string') continue
          const job = { ...candidate } as DesktopInstallJob
          // Older v1 services omit kind; the package catalog owns that classification.
          if (!job.kind) {
            job.kind = lookupBundledKind(job.domain) ?? (await CatalogPackage.where('domain', job.domain).first())?.kind
          }
          jobs.push(job)
        }
        await options.onJobs(jobs)
      }
      catch { console.warn('Local Pantry usage is waiting for a checkpoint retry.') }
    }
    return new Response(text, { status: response.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
  }
  catch { return fail('Pantry Desktop is unavailable. Run pantry desktop setup --yes in your terminal, then connect in Settings.', 503) }
}
