import { cp, readdir, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { copyTargetPath, duplicateFileName, isAllowedFilePath, validateFileName } from '../../resources/functions/file-actions'
import type { FileActionKind } from '../../resources/functions/file-actions'
import { normalizePath } from '../../resources/functions/browse'

const noStore = { 'cache-control': 'private, no-store' }

const trashScript = `
ObjC.import("Foundation");
function run(argv) {
  var target = String(argv[0] || "");
  if (!target) return JSON.stringify({ ok: false, error: "Missing path" });
  var url = $.NSURL.fileURLWithPath(target);
  var fm = $.NSFileManager.defaultManager;
  var ok = fm.trashItemAtURLResultingItemURLError(url, null, null);
  return JSON.stringify({ ok: Boolean(ok) });
}
`

/** Move a file or folder to the macOS Trash safely via NSFileManager (never permanent delete). */
export async function moveFileToTrash(path: string): Promise<void> {
  if (process.platform !== 'darwin') throw new Error('Moving files to Trash is supported on macOS.')
  const proc = Bun.spawn(['/usr/bin/osascript', '-l', 'JavaScript', '-e', trashScript, path], {
    stdout: 'pipe',
    stderr: 'ignore',
    stdin: 'ignore',
  })
  const output = (await new Response(proc.stdout as ReadableStream<Uint8Array>).text()).trim()
  const code = await proc.exited
  if (code !== 0) throw new Error('Could not move that file to Trash.')
  const parsed = JSON.parse(output || '{}') as { ok?: boolean }
  if (!parsed.ok) throw new Error('macOS refused to move that file to Trash.')
}

/** Open a file with a chosen macOS .app bundle via `/usr/bin/open -a`. */
export async function openFileWithApp(filePath: string, appPath: string): Promise<void> {
  if (!appPath.startsWith('/') || !appPath.endsWith('.app') || appPath.includes('\0') || appPath.split('/').includes('..'))
    throw new Error('Choose a valid macOS application.')
  const info = await stat(appPath).catch(() => null)
  if (!info?.isDirectory()) throw new Error('That application could not be found.')
  const proc = Bun.spawn(['/usr/bin/open', '-a', appPath, filePath], {
    stdout: 'ignore',
    stderr: 'pipe',
    stdin: 'ignore',
  })
  const code = await proc.exited
  if (code !== 0) {
    const errText = (await new Response(proc.stderr as ReadableStream<Uint8Array>).text()).trim()
    throw new Error(errText || 'Could not open that file with the selected application.')
  }
}

export interface FileActionsPorts {
  home?: string
  allowedRoots?: () => Promise<string[]> | string[]
  trash?: (path: string) => Promise<void>
  openWith?: (filePath: string, appPath: string) => Promise<void>
}

export function createFileActionsApi(ports: FileActionsPorts = {}) {
  const home = ports.home ?? homedir()
  const trash = ports.trash ?? moveFileToTrash
  const openWith = ports.openWith ?? openFileWithApp
  const getRoots = async () => {
    const extra = ports.allowedRoots ? await ports.allowedRoots() : []
    return [home, ...extra].filter(Boolean)
  }

  return async (request: Request): Promise<Response | null> => {
    const { pathname } = new URL(request.url)
    if (pathname !== '/api/file-actions') return null
    if (request.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405, headers: noStore })

    let body: Record<string, unknown>
    try {
      const parsed = await request.json()
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid')
      body = parsed as Record<string, unknown>
    }
    catch {
      return Response.json({ error: 'Expected a JSON object.' }, { status: 400, headers: noStore })
    }

    const action = String(body.action ?? '') as FileActionKind
    const rawPath = String(body.path ?? '')
    const roots = await getRoots()

    if (!isAllowedFilePath(rawPath, roots, false))
      return Response.json({ error: 'Scout can only act on files inside your home folder or granted search folders.' }, { status: 403, headers: noStore })

    const target = normalizePath(rawPath)
    const exists = await stat(target).catch(() => null)
    if (!exists) return Response.json({ error: 'That file or folder no longer exists.' }, { status: 404, headers: noStore })

    try {
      if (action === 'rename') {
        const nextName = validateFileName(String(body.newName ?? ''))
        if (!nextName) return Response.json({ error: 'Enter a valid file name without slashes.' }, { status: 422, headers: noStore })
        const nextPath = join(dirname(target), nextName)
        if (nextPath === target) return Response.json({ data: { action, path: target, resultPath: target } }, { headers: noStore })
        if (await stat(nextPath).catch(() => null))
          return Response.json({ error: `An item named "${nextName}" already exists in this folder.` }, { status: 409, headers: noStore })
        await rename(target, nextPath)
        return Response.json({ data: { action, path: target, resultPath: nextPath } }, { headers: noStore })
      }

      if (action === 'duplicate') {
        const parent = dirname(target)
        const siblings = new Set(await readdir(parent))
        const copyName = duplicateFileName(basename(target), siblings)
        const copyPath = join(parent, copyName)
        await cp(target, copyPath, { recursive: true, errorOnExist: true })
        return Response.json({ data: { action, path: target, resultPath: copyPath } }, { headers: noStore })
      }

      if (action === 'move' || action === 'copy') {
        const rawDest = String(body.destinationDir ?? '')
        if (!isAllowedFilePath(rawDest, roots, true))
          return Response.json({ error: 'Choose a destination folder inside your home folder or granted search folders.' }, { status: 403, headers: noStore })
        const destDir = normalizePath(rawDest)
        const destInfo = await stat(destDir).catch(() => null)
        if (!destInfo?.isDirectory()) return Response.json({ error: 'The destination must be an existing folder.' }, { status: 422, headers: noStore })
        if (destDir === target || destDir.startsWith(`${target}/`))
          return Response.json({ error: 'A folder cannot be moved or copied inside itself.' }, { status: 422, headers: noStore })

        if (action === 'move') {
          const destPath = join(destDir, basename(target))
          if (destPath === target) return Response.json({ data: { action, path: target, resultPath: target } }, { headers: noStore })
          if (await stat(destPath).catch(() => null))
            return Response.json({ error: `An item named "${basename(target)}" already exists in the destination folder.` }, { status: 409, headers: noStore })
          try {
            await rename(target, destPath)
          }
          catch (err) {
            if ((err as { code?: string })?.code !== 'EXDEV') throw err
            await cp(target, destPath, { recursive: true, errorOnExist: true })
            await rm(target, { recursive: true })
          }
          return Response.json({ data: { action, path: target, resultPath: destPath } }, { headers: noStore })
        }

        const existingNames = new Set(await readdir(destDir))
        const destPath = copyTargetPath(target, destDir, existingNames)
        await cp(target, destPath, { recursive: true, errorOnExist: true })
        return Response.json({ data: { action, path: target, resultPath: destPath } }, { headers: noStore })
      }

      if (action === 'trash') {
        if (body.confirmed !== true)
          return Response.json({ error: 'Moving a file to Trash requires explicit confirmation.' }, { status: 400, headers: noStore })
        await trash(target)
        return Response.json({ data: { action, path: target, trashed: true } }, { headers: noStore })
      }

      if (action === 'open-with') {
        const appPath = String(body.applicationPath ?? '').trim()
        await openWith(target, appPath)
        return Response.json({ data: { action, path: target, applicationPath: appPath } }, { headers: noStore })
      }

      return Response.json({ error: 'Unsupported file action.' }, { status: 400, headers: noStore })
    }
    catch (reason) {
      return Response.json({ error: reason instanceof Error ? reason.message : 'File action failed.' }, { status: 400, headers: noStore })
    }
  }
}
