import { expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { releaseOrm } from '@stacksjs/query-builder'
import { openNativeDatabase } from '@stacksjs/orm/native'
import ClipboardEntry from '../app/Models/ClipboardEntry'
import AppPreference from '../app/Models/AppPreference'
import LaunchRecord from '../app/Models/LaunchRecord'
import { clearClipboardHistory, pruneClipboardHistory } from '../app/Desktop/history'
import { createClipboardMediaApi, gcClipboardMedia, maxClipboardImageBytes } from '../app/Desktop/clipboard-media'
import { clipboardEntrySummary, clipboardResult, clipboardWithSources } from '../resources/functions/clipboard'
import { createExecutor } from '../resources/functions/execution'

// Minimal valid 1x1 PNG bytes.
const samplePng = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'))

test('captures images on disk and file lists in ClipboardEntry, serves thumbnails, restores native types, and GCs media on prune/clear', async () => {
  const root = mkdtempSync(join(tmpdir(), 'scout-cb-media-'))
  const mediaDir = join(root, 'clipboard-media')
  const sampleFile = join(root, 'Design Spec.pdf')
  writeFileSync(sampleFile, 'pdf-bytes')

  const db = openNativeDatabase({ path: join(root, 'cb.sqlite'), models: { ClipboardEntry, AppPreference, LaunchRecord } })
  try {
    let mode: 'image' | 'file' | 'blocked' | 'too-large' = 'image'
    const restoredImages: string[] = []
    const restoredFiles: string[][] = []

    const api = createClipboardMediaApi({
      mediaDir,
      capture: async () => {
        if (mode === 'blocked') return { kind: 'none', blocked: true }
        if (mode === 'too-large') return { kind: 'image', pngBytes: new Uint8Array(maxClipboardImageBytes + 1), width: 4000, height: 4000 }
        if (mode === 'file') return { kind: 'file', paths: [sampleFile], byteSize: 9 }
        return { kind: 'image', pngBytes: samplePng, width: 640, height: 480 }
      },
      restoreImage: async (filePath) => { restoredImages.push(filePath) },
      restoreFiles: async (paths) => { restoredFiles.push([...paths]) },
      prune: () => pruneClipboardHistory(7, Date.now(), mediaDir),
    })

    // 1. Capture PNG image -> stores on disk and creates ClipboardEntry.
    const imgRes = await api(new Request('http://localhost/api/clipboard-media/capture', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sourceApp: 'com.apple.Preview' }),
    }))
    expect(imgRes?.status).toBe(201)
    const imgBody = await imgRes!.json()
    expect(imgBody.data.captured).toBe(true)
    const imgEntry = imgBody.data.entry
    expect(imgEntry.entryType).toBe('image')
    expect(imgEntry.width).toBe(640)
    expect(imgEntry.height).toBe(480)
    expect(readdirSync(mediaDir)).toEqual([imgEntry.mediaPath])

    // 2. Serve thumbnail safely and block traversal.
    const served = await api(new Request(`http://localhost/api/clipboard-media/${imgEntry.mediaPath}`))
    expect(served?.status).toBe(200)
    expect(served?.headers.get('content-type')).toBe('image/png')
    const traversal = await api(new Request('http://localhost/api/clipboard-media/..%2F..%2Fetc%2Fpasswd'))
    expect(traversal?.status).toBe(400)
    const badName = await api(new Request('http://localhost/api/clipboard-media/not-a-hash.png'))
    expect(badName?.status).toBe(400)

    // 3. Format into Result + restore native image on execute().
    const imgResult = clipboardWithSources([clipboardResult(imgEntry)])[0]!
    expect(imgResult.clipboardType).toBe('image')
    expect(imgResult.icon).toBe(`/api/clipboard-media/${imgEntry.mediaPath}`)
    expect(clipboardEntrySummary(imgResult)).toContain('640×480')

    const restoredIds: number[] = []
    const exec = createExecutor({
      openApplication: async () => {},
      openLink: async () => {},
      copyText: async () => { throw new Error('Should not copy text for image entry') },
      restoreClipboardEntry: async (id) => {
        restoredIds.push(id)
        const r = await api(new Request('http://localhost/api/clipboard-media/restore', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id }),
        }))
        expect(r?.status).toBe(200)
      },
      dismiss: async () => {},
    })
    await exec(imgResult, '')
    expect(restoredIds).toEqual([imgEntry.id])
    expect(restoredImages).toEqual([join(mediaDir, imgEntry.mediaPath)])

    // 4. Capture file path entry -> restores native file URLs.
    mode = 'file'
    const fileRes = await api(new Request('http://localhost/api/clipboard-media/capture', { method: 'POST' }))
    expect(fileRes?.status).toBe(201)
    const fileEntry = (await fileRes!.json()).data.entry
    const fileResult = clipboardResult(fileEntry)
    expect(fileResult.clipboardType).toBe('file')
    expect(fileResult.title).toBe('Design Spec.pdf')
    expect(fileResult.detail).toBe(sampleFile)
    await exec(fileResult, '')
    expect(restoredFiles).toEqual([[sampleFile]])

    // 5. Blocked and oversized images are skipped without saving.
    mode = 'blocked'
    const blockedBody = await (await api(new Request('http://localhost/api/clipboard-media/capture', { method: 'POST' })))!.json()
    expect(blockedBody.data).toEqual({ captured: false, blocked: true, tooLarge: false })

    mode = 'too-large'
    const largeBody = await (await api(new Request('http://localhost/api/clipboard-media/capture', { method: 'POST' })))!.json()
    expect(largeBody.data).toEqual({ captured: false, blocked: false, tooLarge: true })

    // 6. Clearing history deletes entries and garbage-collects image files on disk.
    await clearClipboardHistory(mediaDir)
    expect(existsSync(join(mediaDir, imgEntry.mediaPath))).toBe(false)
    expect(await gcClipboardMedia(mediaDir)).toBe(0)
  }
  finally {
    releaseOrm()
    db.close()
    rmSync(root, { recursive: true, force: true })
  }
})
