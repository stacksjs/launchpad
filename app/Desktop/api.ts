import { existsSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import type { Database } from 'bun:sqlite'
import { applicationDataDirectory, createNativeUpdateApi } from '@stacksjs/desktop'
import pkg from '../../package.json'
import { createNativeModelApi, openNativeDatabase } from '@stacksjs/orm/native'
import LaunchRecord from '../Models/LaunchRecord'
import { models } from './models'
import { pantryApi } from './pantry'
import { clearClipboardHistory, pruneClipboardHistory } from './history'
import { createClipboardMediaApi, gcClipboardMedia } from './clipboard-media'
import { createActivityApi, startActivityRuntime } from './activity'
import { createApplicationLaunchApi, installedApplications } from './applications'
import { createRatesApi } from './rates'
import { createFilesApi, createFileSearch } from './files'
import { createFolderIndexer, createSearchFoldersApi } from './search-folders'
import { createFileActionsApi } from './file-actions'
import { createShellCommandsApi } from './shell-commands'
import { createSnippetExpander } from './snippet-expander'
import { createCompanionBridge } from './companion'
import { createDictionaryApi } from './dictionary'
import { createYearReviewImageApi } from './clipboard-image'
import { createPasswordsApi } from './passwords'
import { createGitHubOAuthApi } from './github-oauth'
import { createAiSubscriptionApi } from './ai-subscription'
import { createTransferApi } from './transfer'
import { createRankingApi } from './ranking'
import { createAutomaticUpdates } from './updates'
import { asidePath, databaseSidecars, isPermissionDeniedError, isSchemaConflict, recoveryNotice } from '../../resources/functions/database-recovery'

/**
 * The model boot refuses an upgrade that would drop anything, so a store written by a newer build leaves this one
 * unable to start — and with no Dock icon, unable to say so. A launcher that will not open is worse than one that
 * has forgotten something, so the old store is set aside and a fresh one takes its place.
 *
 * Only that one failure is recovered from. A full disk or an unwritable path still throws, because losing the store
 * would be the wrong answer to either.
 */
function configureDatabasePragmas(db: Database) {
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -16000;')
}

function openDatabase(path: string): { db: Database, setAside: string } {
  try {
    const db = openNativeDatabase({ path, models })
    configureDatabasePragmas(db)
    return { db, setAside: '' }
  }
  catch (reason) {
    if (!isSchemaConflict(reason)) throw reason
    const movedTo = asidePath(path)
    renameSync(path, movedTo)
    // A journal left from the old store would be replayed against the new one.
    for (const suffix of databaseSidecars) if (existsSync(path + suffix)) renameSync(path + suffix, movedTo + suffix)
    const db = openNativeDatabase({ path, models })
    configureDatabasePragmas(db)
    return { db, setAside: movedTo }
  }
}

// Craft/stx owns the authenticated loopback session and backend process.
function openApplicationDatabase(): { db: Database, setAside: string, dataDir: string } {
  const standard = applicationDataDirectory('Launchpad')
  const preferred = applicationDataDirectory('Launchpad', { bundleIdentifier: 'com.stacksjs.launchpad' })
  try {
    return { ...openDatabase(join(preferred, 'launchpad.sqlite')), dataDir: preferred }
  }
  catch (reason) {
    // A pre-existing App Store container may be inaccessible to a Developer ID build.
    // Keep using the previous database wherever this copy of Scout can open it.
    if (!isPermissionDeniedError(reason) || preferred === standard || process.env.APP_SANDBOX_CONTAINER_ID)
      throw reason
    return { ...openDatabase(join(standard, 'launchpad.sqlite')), dataDir: standard }
  }
}

const { db: applicationDatabase, setAside: databaseSetAside, dataDir: applicationDataDir } = openApplicationDatabase()
const clipboardMediaDir = join(applicationDataDir, 'clipboard-media')
if (databaseSetAside) console.warn(recoveryNotice(databaseSetAside))
const modelApi = createNativeModelApi({ models, authorize: () => true })
const updates = createNativeUpdateApi({ repository: 'stacksjs/launchpad', currentVersion: pkg.version })
const automaticUpdates = createAutomaticUpdates(updates)
// Warm up the first update check shortly after launch so Settings -> Software Update is already current on first visit.
const updateWarmupTimer = setTimeout(() => { void automaticUpdates().catch(console.error) }, 5_000)
updateWarmupTimer.unref()
const updateTimer = setInterval(() => { void automaticUpdates().catch(console.error) }, 60_000)
updateTimer.unref()
const rankingApi = createRankingApi(modelApi)
const activityApi = createActivityApi(modelApi)
const stopActivity = startActivityRuntime(activityApi)
const applicationLaunchApi = createApplicationLaunchApi()
const ratesApi = createRatesApi()
const folderIndexer = createFolderIndexer()
const searchFoldersApi = createSearchFoldersApi(folderIndexer)
const fileActionsApi = createFileActionsApi({
  allowedRoots: async () => (await folderIndexer.stats()).activeRoots,
})
const shellCommandsApi = createShellCommandsApi()
const snippetExpander = createSnippetExpander()
const companionBridge = createCompanionBridge()
const filesApi = createFilesApi(createFileSearch(), {
  indexedSearch: (query, limit) => folderIndexer.search(query, limit),
  folderStats: () => folderIndexer.stats(),
})
const folderWarmupTimer = setTimeout(() => {
  void folderIndexer.reindex().catch(console.error)
  void snippetExpander.sync().catch(console.error)
  void companionBridge.syncServer().catch(console.error)
}, 1500)
folderWarmupTimer.unref()
const dictionaryApi = createDictionaryApi()
const yearReviewImageApi = createYearReviewImageApi()
const clipboardMediaApi = createClipboardMediaApi({
  mediaDir: clipboardMediaDir,
  prune: () => pruneClipboardHistory(undefined, Date.now(), clipboardMediaDir),
})
const passwordsApi = createPasswordsApi()
const githubOAuthApi = createGitHubOAuthApi()
const aiSubscriptionApi = createAiSubscriptionApi()
const transferApi = createTransferApi({ version: pkg.version })
let shuttingDown = false
export const shutdown = async () => {
  if (shuttingDown) return
  shuttingDown = true
  clearTimeout(updateWarmupTimer)
  clearTimeout(folderWarmupTimer)
  clearInterval(updateTimer)
  folderIndexer.cancel()
  snippetExpander.stop()
  companionBridge.stop()
  installedApplications.close()
  try { await stopActivity() }
  finally {
    try { applicationDatabase.close() }
    catch { /* already closed */ }
  }
}

let cachedAppsRef: unknown = null
let cachedAppsBody = ''
const privateJsonHeaders = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store' }

export default async function handle(request: Request): Promise<Response | null> {
  const update = await updates(request)
  if (update) return update
  const url = new URL(request.url)
  const pathname = url.pathname
  const pantry = await pantryApi(request, { onJobs: activityApi.recordPantryJobs })
  if (pantry) return pantry
  if (pathname === '/api/startup' && request.method === 'GET')
    return Response.json({ databaseSetAside, notice: databaseSetAside ? recoveryNotice(databaseSetAside) : '' }, { headers: { 'cache-control': 'private, no-store' } })
  if (pathname === '/api/applications' && request.method === 'GET') {
    const apps = await installedApplications()
    if (apps !== cachedAppsRef) {
      cachedAppsRef = apps
      cachedAppsBody = JSON.stringify({ data: apps })
    }
    return new Response(cachedAppsBody, { headers: privateJsonHeaders })
  }
  const applicationLaunch = await applicationLaunchApi(request)
  if (applicationLaunch) return applicationLaunch
  if (pathname === '/api/clipboard-history' && request.method === 'DELETE') {
    await clearClipboardHistory(clipboardMediaDir)
    return new Response(null, { status: 204 })
  }
  if (pathname === '/api/clipboard-entries' && request.method === 'GET') {
    const page = url.searchParams.get('page')
    if (!page || page === '1') await pruneClipboardHistory(undefined, Date.now(), clipboardMediaDir)
  }
  const clipboardMedia = await clipboardMediaApi(request)
  if (clipboardMedia) return clipboardMedia
  const rates = await ratesApi(request)
  if (rates) return rates
  const searchFolders = await searchFoldersApi(request)
  if (searchFolders) return searchFolders
  const fileActions = await fileActionsApi(request)
  if (fileActions) return fileActions
  const shellCommands = await shellCommandsApi(request)
  if (shellCommands) return shellCommands
  const snippetExpansion = await snippetExpander.handleRequest(request)
  if (snippetExpansion) return snippetExpansion
  const companion = await companionBridge.handleApi(request)
  if (companion) return companion
  const files = await filesApi(request)
  if (files) return files
  const dictionary = await dictionaryApi(request)
  if (dictionary) return dictionary
  const yearReviewImage = await yearReviewImageApi(request)
  if (yearReviewImage) return yearReviewImage
  const passwords = await passwordsApi(request)
  if (passwords) return passwords
  const githubOAuth = await githubOAuthApi(request)
  if (githubOAuth) return githubOAuth
  const aiSubscription = await aiSubscriptionApi(request)
  if (aiSubscription) return aiSubscription
  const transfer = await transferApi(request)
  if (transfer) return transfer
  const ranking = await rankingApi(request)
  if (ranking) return ranking
  const activity = await activityApi(request)
  if (activity) return activity
  const response = await modelApi(request)
  if (pathname.startsWith('/api/commands') && ['POST', 'PATCH', 'DELETE'].includes(request.method) && response?.ok) void snippetExpander.sync().catch(() => {})
  if (pathname.startsWith('/api/search-folders') && ['POST', 'PATCH', 'DELETE'].includes(request.method) && response?.ok) void folderIndexer.reindex().catch(() => {})
  if (pathname === '/api/clipboard-entries' && request.method === 'POST' && response?.ok) await pruneClipboardHistory(undefined, Date.now(), clipboardMediaDir)
  const deletedClipboard = request.method === 'DELETE' && response?.ok ? /^\/api\/clipboard-entries\/(\d+)$/.exec(pathname) : null
  if (deletedClipboard) {
    await LaunchRecord.where('key', `clipboard:${deletedClipboard[1]}`).delete()
    await gcClipboardMedia(clipboardMediaDir).catch(() => {})
  }
  return response
}
