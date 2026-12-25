import { app, appleScript, clipboard, fs, globalShortcuts, iap, nativeWindow, nativeTray, nativeAutoLaunch, notifications, permissions, quickLook, requestFolderAccess, revokeFolderAccess, serviceMenu, shell, showOpenDialog, showSaveDialog, windowEvents, menu, standardMenus } from '@stacksjs/desktop/browser'
import { launcherDiagnostics, launcherTrayMenu, supportLinks } from './tray-menu'
import { createExecutor } from './execution'
import { createApplicationIconLoader } from './application-icons'
import { bookmarkBrowsers, bookmarkFile, bookmarkRoot, maxBookmarks, orderProfiles, parseChromiumBookmarks } from './bookmarks'
import type { Bookmark } from './bookmarks'
import { browseEntries } from './browse'
import type { BrowseEntry } from './browse'
import { clipboardDecision } from './clipboard'
import { PermissionError, describeScriptFailure } from './applescript'
import { contactOpenScript } from './contacts'
import { eventOpenScript } from './calendar'
import { playTrackScript } from './music'
import { readSelection } from './selection'
import type { Selection } from './selection'
import { createSources } from './sources'
import { expandSnippet } from './snippets'
import { commandIdFromShortcut, shortcutId, shortcutPlan } from './shortcuts'
import type { ShortcutHolder } from './shortcuts'
import { runSystemPlan } from './system-commands'
import { scoutTrayIcon } from './scout-brand'
import { windowFocusScript } from './windows'
import { createKeystrokeBridgeController, detectCraftKeystrokeTap } from './keystroke-bridge'
import type { KeystrokeBridgeStatus, KeystrokeForwardPayload } from './keystroke-bridge'
import { inspectStoreKitBilling } from './ai-allowance'
import { normalizePermissionState } from './permissions-ui'
import type { PermissionCheckState } from './permissions-ui'

export { nativeWindow, nativeAutoLaunch, clipboard, shell, windowEvents, menu, standardMenus }

export async function configureTray(show: () => void, settings: () => void, updates: () => void, about: () => void = settings, failed: (reason: unknown) => void = () => {}): Promise<() => void> {
  const open = async () => {
    await nativeWindow.show()
    await nativeWindow.focus()
    show()
  }
  const stopClick = nativeTray.onClick(() => { void open().catch(failed) })
  const stopMenu = nativeTray.onMenuAction(event => {
    const action = event.action.replace(/^(?:scout|launchpad)\./, '')
    if (action === 'open') void open().catch(failed)
    else if (action === 'settings') settings()
    else if (action === 'updates') updates()
    else if (action === 'about') about()
    else if (action === 'console') void shell.openPath('/System/Applications/Utilities/Console.app').catch(failed)
    else if (action === 'diagnostics') void app.getInfo().then(info => clipboard.writeText(launcherDiagnostics(info))).catch(failed)
    else if (Object.hasOwn(supportLinks, action)) void shell.openExternal(supportLinks[action]!).catch(failed)
  })
  try {
    await Promise.all([
      nativeWindow.center(),
      nativeTray.setIcon(scoutTrayIcon),
      nativeTray.setTitle(''),
      nativeTray.setTooltip('Scout · Command + Space'),
      nativeTray.setMenu(launcherTrayMenu),
    ])
    return () => {
      stopClick()
      stopMenu()
    }
  }
  catch (reason) {
    stopClick()
    stopMenu()
    throw reason
  }
}

export const applicationIcons = createApplicationIconLoader(path => app.icon(path))

export async function registerLauncher(show: () => void): Promise<() => void> {
  if (!nativeWindow.available) throw new Error('Scout requires its native Craft window.')
  const unsubscribe = globalShortcuts.on(async (event) => {
    if (event.id !== 'launchpad.toggle') return
    await nativeWindow.show()
    await nativeWindow.focus()
    show()
  })
  try {
    await globalShortcuts.register('launchpad.toggle', 'Cmd+Space')
    const registered = await globalShortcuts.list()
    if (!registered.some(entry => entry.id === 'launchpad.toggle' && entry.enabled))
      throw new Error('Command + Space is in use. Quit the other launcher or change its shortcut, then reopen Scout.')
    return () => {
      unsubscribe()
      void globalShortcuts.unregister('launchpad.toggle')
    }
  }
  catch (error) {
    unsubscribe()
    throw error
  }
}

/**
 * Puts the saved commands' shortcuts in place and reports the ids macOS would not give us. A shortcut another
 * application already owns is only discovered this way: `register` resolves either way, and the entry comes back
 * from `list` disabled, which is the same check the launcher's own shortcut makes.
 */
export async function applyCommandShortcuts(commands: readonly ShortcutHolder[]): Promise<string[]> {
  const registered = await globalShortcuts.list().catch(() => [])
  const { drop, add } = shortcutPlan(commands, registered)
  for (const id of drop) await globalShortcuts.unregister(id).catch(() => {})
  for (const entry of add) await globalShortcuts.register(entry.id, entry.accelerator).catch(() => {})
  if (!add.length) return []
  const settled = await globalShortcuts.list().catch(() => [])
  return add.filter(entry => !settled.some(row => row.id === entry.id && row.enabled)).map(entry => entry.id)
}

/** Fires when a command's own shortcut is pressed, with the command's id. The launcher's own shortcut is not ours. */
export function onCommandShortcut(run: (commandId: string) => void): () => void {
  return globalShortcuts.on((event) => {
    const commandId = commandIdFromShortcut(event.id)
    if (commandId) run(commandId)
  })
}

/** Lets the view name a registration without knowing how ids are built. */
export const commandShortcutId = shortcutId

/** The name macOS advertises this Service under. It has to match `NSMessage` in the bundle, or nothing appears. */
const selectionServiceName = 'searchWithLaunchpad'

/**
 * Offers Scout in the Services menu of every app, and reports what was handed over. macOS reads `NSServices` from
 * the installed bundle, so a build without that key registers happily here and still never appears in the menu.
 *
 * Returns a function that withdraws the registration and stops listening.
 */
export async function onSelectionService(run: (selection: Selection) => void): Promise<() => void> {
  const stop = serviceMenu.onInvoked((event) => {
    if (event.name === selectionServiceName) run(readSelection(event.payload))
  })
  const outcome = await serviceMenu.register(selectionServiceName).catch((): { ok: boolean, reason?: string } => ({ ok: false }))
  // A refused registration leaves the listener attached but idle, which costs nothing and keeps the caller simple.
  if (!outcome.ok) return stop
  return () => {
    stop()
    void serviceMenu.unregister(selectionServiceName).catch(() => {})
  }
}

/**
 * Reads the chosen browsers' bookmarks. A browser that is not installed, a profile that cannot be read, and a file
 * the browser happens to be rewriting are each skipped rather than failing the set: one of them must not cost the
 * others. Nothing is read for a browser that was not chosen.
 */
export async function readBookmarks(chosen: readonly string[]): Promise<Bookmark[]> {
  if (!chosen.length) return []
  const home = await fs.homeDir().catch(() => '')
  if (!home) return []
  const activeBrowsers = bookmarkBrowsers.filter(browser => chosen.includes(browser.id))
  if (!activeBrowsers.length) return []
  // Read all chosen browsers and their profile Bookmark files in parallel, then merge in deterministic order.
  const perBrowser = await Promise.all(activeBrowsers.map(async (browser) => {
    const root = bookmarkRoot(home, browser)
    const entries = await fs.readDir(root).catch(() => [])
    const profiles = orderProfiles(entries.filter(entry => entry.isDirectory).map(entry => entry.name))
    const files = await Promise.all(profiles.map(async profile => ({
      profile,
      text: await fs.readFile(bookmarkFile(home, browser, profile)).catch(() => ''),
    })))
    return { browser, files }
  }))
  const found: Bookmark[] = []
  const seenUrls = new Set<string>()
  const seenKeys = new Set<string>()
  for (const { browser, files } of perBrowser) {
    if (found.length >= maxBookmarks) break
    for (const { profile, text } of files) {
      if (found.length >= maxBookmarks) break
      if (!text) continue
      for (const entry of parseChromiumBookmarks(text, browser.name)) {
        if (found.length >= maxBookmarks) break
        const urlKey = entry.url.toLocaleLowerCase()
        if (seenUrls.has(urlKey)) continue
        const scopedId = profile === 'Default' ? entry.id : `${profile}:${entry.id}`
        const uniqueKey = `${browser.name}:${scopedId}`
        if (seenKeys.has(uniqueKey)) continue
        seenUrls.add(urlKey)
        seenKeys.add(uniqueKey)
        found.push(scopedId === entry.id ? entry : { ...entry, id: scopedId })
      }
    }
  }
  return found.slice(0, maxBookmarks)
}

/** Where browsing starts and the furthest up it goes. Empty when macOS will not say, which turns browsing off. */
export const homeDirectory = (): Promise<string> => fs.homeDir().then(path => path || '').catch(() => '')

/** Lists a folder. One that cannot be read gives an empty listing rather than throwing, as a search would. */
export async function readDirectory(path: string): Promise<BrowseEntry[]> {
  const entries = await fs.readDir(path).catch(() => [])
  return browseEntries(entries.map(entry => ({ name: entry.name, path: entry.path, isDirectory: entry.isDirectory })))
}

/** Settings and visibility state that change how a launch behaves. The launcher view keeps this in step. */
export const behavior = { paste: false, paletteVisible: false }

/**
 * Offload `.app` launches to the local backend's detached `/usr/bin/open` handler so heavy cold launches
 * never stall the Craft UI thread under system load, falling back to `shell.openPath` in sandboxed builds
 * or when the endpoint is unavailable.
 */
export async function launchApplication(
  path: string,
  fallback: (target: string) => Promise<void> = target => shell.openPath(target),
  fetcher: typeof fetch = fetch,
): Promise<void> {
  if (typeof fetcher === 'function') {
    let response: Response | null = null
    try {
      response = await fetcher('/api/applications/launch', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path }),
      })
    }
    catch { response = null }
    if (response) {
      const data = await response.json().catch(() => null) as { launched?: boolean, error?: string } | null
      if (response.ok && data?.launched === true) return
      if (data && data.launched === false) throw new Error(data.error || 'Application could not be opened.')
    }
  }
  await fallback(path)
}

const runScript = (source: string) => appleScript.execute(source)
/** `app` is the application the script talks to, so a refusal names the Automation switch that has to be on. */
async function script(source: string | null, app: string, refusal: string) {
  if (!source) throw new Error(refusal)
  const outcome = await runScript(source)
  if (!outcome.ok) {
    const { message, permission } = describeScriptFailure(app, outcome)
    throw new PermissionError(`${refusal} ${message}`, permission)
  }
}

/** Type Command V into the app that regains focus when the palette hides. Needs the Accessibility permission. */
export async function pasteIntoFrontmost(): Promise<void> {
  if (await permissions.check('accessibility') !== 'granted') {
    await permissions.request('accessibility').catch(() => {})
    throw new Error('Allow Scout under System Settings > Privacy & Security > Accessibility to paste snippets into other apps.')
  }
  // The palette is hiding; wait for macOS to hand focus back before sending the keystroke.
  await new Promise(resolve => setTimeout(resolve, 180))
  await script('tell application "System Events" to keystroke "v" using command down', 'System Events', 'Scout could not paste.')
}

/**
 * A System Settings address goes through the shell bridge like any other link. Craft 0.0.499 opens the scheme and
 * rejects a link it refuses or cannot open, so a pane that fails to open is reported instead of doing nothing.
 */
const openSettings = (url: string) => shell.openExternal(url)

/** Restore an image or file clipboard entry onto the macOS pasteboard as its original type. */
export async function restoreClipboardMedia(id: number, fetcher: typeof fetch = fetch): Promise<void> {
  const response = await fetcher('/api/clipboard-media/restore', {
    method: 'POST',
    cache: 'no-store',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id }),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null
    throw new Error(data?.error || 'Could not restore clipboard item.')
  }
}

export const execute = createExecutor({
  openApplication: path => launchApplication(path), openLink: url => shell.openExternal(url), copyText: text => clipboard.writeText(text), restoreClipboardEntry: id => restoreClipboardMedia(id), dismiss: () => nativeWindow.hide(),
  afterDismiss: () => new Promise<void>(resolve => setTimeout(resolve, 0)),
  restore: async () => {
    if (behavior.paletteVisible) return
    await nativeWindow.show()
    await nativeWindow.focus()
  },
  openPath: path => shell.openPath(path),
  runSystem: command => runSystemPlan(command, {
    appleScript: runScript,
    spawn: (program, args) => shell.spawn(`system-${command.id}-${Date.now()}`, program, [...args]),
    openUrl: openSettings,
    openPath: path => shell.openPath(path),
  }),
  focusWindow: token => script(windowFocusScript(token), 'System Events', 'Scout could not switch to that window.'),
  openContact: id => script(contactOpenScript(id), 'Contacts', 'Scout could not open that contact.'),
  openEvent: uid => script(eventOpenScript(uid), 'Calendar', 'Scout could not open that event.'),
  playTrack: id => script(playTrackScript(id), 'Music', 'Scout could not play that track.'),
  expandText: text => expandSnippet(text, { now: new Date(), uuid: () => crypto.randomUUID(), clipboard: () => clipboard.readText().then(value => value ?? '') }),
  pasteText: async () => { if (behavior.paste) await pasteIntoFrontmost() },
})

export const sources = createSources({
  appleScript: runScript,
  accessibility: () => permissions.check('accessibility'),
  requestAccessibility: () => permissions.request('accessibility'),
})

export const revealInFinder = (path: string) => shell.showInFinder(path)

/** Preview a file using macOS Quick Look without leaving the palette. */
export function previewWithQuickLook(path: string, title?: string): boolean {
  if (!quickLook.available) throw new Error('Quick Look preview is unavailable in this build.')
  return quickLook.toggle([{ id: path, path, title }])
}

export async function chooseDestinationFolder(title = 'Choose Destination Folder'): Promise<string> {
  const result = await showOpenDialog({ title, buttonLabel: 'Choose', canChooseFiles: false, canChooseDirectories: true, canCreateDirectories: true })
  return result.canceled ? '' : result.filePaths[0] ?? ''
}

export async function exportWorkflowToFile(name: string, jsonText: string): Promise<string> {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'workflow'
  const result = await showSaveDialog({ title: 'Export Scout Workflow', defaultPath: `${slug}.scout-workflow.json`, buttonLabel: 'Export', filters: [{ name: 'Scout Workflow', extensions: ['json'] }], canCreateDirectories: true })
  if (result.canceled || !result.filePath) return ''
  await fs.writeFile(result.filePath, jsonText)
  return result.filePath
}

export async function importWorkflowFromFile(): Promise<string> {
  const result = await showOpenDialog({ title: 'Import Scout Workflow', buttonLabel: 'Import', filters: [{ name: 'Scout Workflow', extensions: ['json'] }], canChooseFiles: true, canChooseDirectories: false })
  if (result.canceled || !result.filePaths[0]) return ''
  return await fs.readFile(result.filePaths[0])
}

export async function notifyUser(title: string, body: string): Promise<void> {
  await notifications.show({ title, body }).catch(() => {})
}

/**
 * Asking for a file or a folder through the system's own dialog.
 *
 * Scout never picks a path on someone's behalf: the place a settings file is written to, or read from, is chosen
 * in the dialog macOS puts up, and a cancelled dialog returns nothing rather than a guess. In the sandboxed build
 * this is also what grants access to the place they picked.
 */
export async function chooseSaveFile(name: string): Promise<string> {
  const result = await showSaveDialog({ title: 'Export Scout Settings', defaultPath: name, buttonLabel: 'Export', filters: [{ name: 'Scout Settings', extensions: ['json'] }], canCreateDirectories: true })
  return result.canceled ? '' : result.filePath ?? ''
}

export async function chooseSavePngFile(name: string): Promise<string> {
  const result = await showSaveDialog({ title: 'Export Year in Review', defaultPath: name, buttonLabel: 'Export PNG', filters: [{ name: 'PNG Image', extensions: ['png'] }], canCreateDirectories: true })
  return result.canceled ? '' : result.filePath ?? ''
}

export async function chooseOpenFile(): Promise<string> {
  const result = await showOpenDialog({ title: 'Import Scout Settings', buttonLabel: 'Open', filters: [{ name: 'Scout Settings', extensions: ['json'] }], canChooseFiles: true, canChooseDirectories: false })
  return result.canceled ? '' : result.filePaths[0] ?? ''
}

export async function chooseFolder(): Promise<string> {
  const result = await showOpenDialog({ title: 'Choose a Folder for Scout Settings', buttonLabel: 'Choose', canChooseFiles: false, canChooseDirectories: true, canCreateDirectories: true })
  return result.canceled ? '' : result.filePaths[0] ?? ''
}

/**
 * Request persistent security-scoped folder access (macOS App Sandbox) for file search,
 * falling back cleanly to `showOpenDialog` in non-sandboxed or dev environments.
 */
export async function grantSearchFolder(defaultPath?: string): Promise<string> {
  try {
    const reply = await requestFolderAccess({
      title: 'Add Search Folder',
      message: 'Choose a folder for Scout to index and search locally.',
      buttonLabel: 'Allow Folder',
      ...(defaultPath ? { defaultPath } : {}),
    })
    if (!reply.canceled) {
      const picked = reply.path || reply.paths?.[0] || ''
      if (picked) return picked
    }
    if (reply.canceled && !reply.backendError) return ''
  }
  catch { /* Fall back to standard native folder picker below. */ }
  const result = await showOpenDialog({
    title: 'Add Search Folder',
    buttonLabel: 'Allow Folder',
    ...(defaultPath ? { defaultPath } : {}),
    canChooseFiles: false,
    canChooseDirectories: true,
    canCreateDirectories: false,
  })
  return result.canceled ? '' : result.filePaths[0] ?? ''
}

export async function revokeSearchFolder(path: string): Promise<void> {
  await revokeFolderAccess(path).catch(() => {})
}
export const openPrivacySettings = (name: 'accessibility' | 'automation') => name === 'accessibility' ? permissions.openSettings('accessibility') : openSettings('x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_Automation')

/** Check macOS Accessibility permission status without throwing outside a native Craft runtime. */
export async function checkAccessibilityPermission(): Promise<PermissionCheckState> {
  try {
    return normalizePermissionState(await permissions.check('accessibility'))
  }
  catch {
    return 'not-supported'
  }
}

/** Prompt macOS for Accessibility trust if supported by the current build. */
export async function requestAccessibilityPermission(): Promise<void> {
  await permissions.request('accessibility').catch(() => {})
}

export async function captureClipboard(): Promise<string> {
  const content = await clipboard.readText()
  const decision = clipboardDecision(content)
  if (decision === 'empty') throw new Error('There is no text on the clipboard, or macOS has denied access.')
  if (decision === 'too-large') throw new Error('Clipboard text is too large to save.')
  return content
}

/** Connect the opt-in Craft native CGEventTap bridge when present in a direct-download runtime. */
export function createInlineKeystrokeBridge(
  dispatch: (payload: KeystrokeForwardPayload) => Promise<{ expanded?: boolean } | void>,
  reportState?: (state: KeystrokeBridgeStatus) => Promise<void> | void,
) {
  return createKeystrokeBridgeController({
    adapter: detectCraftKeystrokeTap(),
    dispatch,
    reportState,
  })
}

/** Query StoreKit 2 availability, products, and active subscriptions in Mac App Store builds. */
export const inspectNativeBilling = () => inspectStoreKitBilling(iap)

/** Trigger StoreKit 2 purchase restoration safely without throwing in non-Store environments. */
export async function restoreNativePurchases(): Promise<{ ok: boolean, activeSubscriptions: Array<{ productId: string, status: string, expiresAt?: string }> }> {
  try {
    const available = await iap.isAvailable()
    if (!available) return { ok: false, activeSubscriptions: [] }
    const result = await iap.restorePurchases()
    const activeSubscriptions = await iap.getActiveSubscriptions().catch(() => [])
    return { ok: Boolean(result?.ok), activeSubscriptions }
  }
  catch {
    return { ok: false, activeSubscriptions: [] }
  }
}
