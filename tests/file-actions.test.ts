import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFileActionsApi } from '../app/Desktop/file-actions'
import { duplicateFileName, isAllowedFilePath, validateFileName } from '../resources/functions/file-actions'

test('validates file names, duplicate suffixes, and allowed root boundaries', () => {
  expect(validateFileName('Notes.md')).toBe('Notes.md')
  expect(validateFileName('a/b.txt')).toBeNull()
  expect(validateFileName('..')).toBeNull()
  expect(validateFileName('   ')).toBeNull()

  const taken = new Set(['report.pdf', 'report copy.pdf'])
  expect(duplicateFileName('report.pdf', taken)).toBe('report copy 2.pdf')
  expect(duplicateFileName('notes.txt', new Set(['notes.txt']))).toBe('notes copy.txt')

  expect(isAllowedFilePath('/Users/chris/Documents/a.txt', ['/Users/chris'])).toBe(true)
  expect(isAllowedFilePath('/Users/chris', ['/Users/chris'], false)).toBe(false)
  expect(isAllowedFilePath('/Users/chris', ['/Users/chris'], true)).toBe(true)
  expect(isAllowedFilePath('/etc/passwd', ['/Users/chris'])).toBe(false)
  expect(isAllowedFilePath('/Volumes/Work/plan.md', ['/Users/chris', '/Volumes/Work'])).toBe(true)
})

test('rename, duplicate, copy, move, trash confirmation, and open-with work safely within allowed roots', async () => {
  const root = mkdtempSync(join(tmpdir(), 'scout-file-actions-'))
  const dest = join(root, 'Archive')
  mkdirSync(dest, { recursive: true })
  const original = join(root, 'draft.txt')
  writeFileSync(original, 'hello scout')

  const trashed: string[] = []
  const openedWith: { file: string, app: string }[] = []

  const api = createFileActionsApi({
    home: root,
    trash: async (path) => { trashed.push(path) },
    openWith: async (file, app) => { openedWith.push({ file, app }) },
  })
  const post = (body: object) => api(new Request('http://localhost/api/file-actions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))

  try {
    // Rejects paths outside allowed roots.
    expect((await post({ action: 'rename', path: '/etc/hosts', newName: 'x' }))?.status).toBe(403)

    // Rename succeeds and prevents collisions.
    const renamed = await post({ action: 'rename', path: original, newName: 'final.txt' })
    expect(renamed?.status).toBe(200)
    const finalPath = join(root, 'final.txt')
    expect(existsSync(finalPath)).toBe(true)
    expect(existsSync(original)).toBe(false)

    // Duplicate creates a non-clobbering copy.
    const dup = await post({ action: 'duplicate', path: finalPath })
    expect(dup?.status).toBe(200)
    const dupPath = (await dup!.json()).data.resultPath
    expect(dupPath).toBe(join(root, 'final copy.txt'))
    expect(readFileSync(dupPath, 'utf8')).toBe('hello scout')

    // Copy into Archive folder.
    const copied = await post({ action: 'copy', path: finalPath, destinationDir: dest })
    expect(copied?.status).toBe(200)
    expect(existsSync(join(dest, 'final.txt'))).toBe(true)

    // Move duplicate into Archive folder.
    const moved = await post({ action: 'move', path: dupPath, destinationDir: dest })
    expect(moved?.status).toBe(200)
    expect(existsSync(join(dest, 'final copy.txt'))).toBe(true)
    expect(existsSync(dupPath)).toBe(false)

    // Cannot move a folder into itself.
    const selfMove = await post({ action: 'move', path: dest, destinationDir: dest })
    expect(selfMove?.status).toBe(422)

    // Trash requires explicit confirmation.
    const unconfirmed = await post({ action: 'trash', path: finalPath })
    expect(unconfirmed?.status).toBe(400)
    expect(trashed).toHaveLength(0)

    const confirmed = await post({ action: 'trash', path: finalPath, confirmed: true })
    expect(confirmed?.status).toBe(200)
    expect(trashed).toEqual([finalPath])

    // Open With passes file and app cleanly.
    const opened = await post({ action: 'open-with', path: join(dest, 'final.txt'), applicationPath: '/System/Applications/TextEdit.app' })
    expect(opened?.status).toBe(200)
    expect(openedWith).toEqual([{ file: join(dest, 'final.txt'), app: '/System/Applications/TextEdit.app' }])
  }
  finally {
    rmSync(root, { recursive: true, force: true })
  }
})
