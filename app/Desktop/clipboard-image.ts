import { rename, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'

const maxPngBytes = 6 * 1024 * 1024
const pngMagic = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
const noStore = { 'cache-control': 'private, no-store' }

/** Decode and verify a base64 PNG payload with a strict size limit and PNG magic header check. */
export function decodePngBase64(raw: unknown): Uint8Array | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const cleaned = raw.replace(/^data:image\/png;base64,/, '').replace(/\s+/g, '')
  if (cleaned.length > Math.ceil((maxPngBytes * 4) / 3) + 16) return null
  let bytes: Uint8Array
  try {
    bytes = Buffer.from(cleaned, 'base64')
  }
  catch {
    return null
  }
  if (bytes.length < pngMagic.length || bytes.length > maxPngBytes) return null
  for (let i = 0; i < pngMagic.length; i++) {
    if (bytes[i] !== pngMagic[i]) return null
  }
  return bytes
}

export function validateExportPngPath(value: unknown): string | null {
  if (typeof value !== 'string' || !value || value !== value.trim() || value.length > 1024) return null
  if (!isAbsolute(value) || value.includes('\0') || value.split('/').includes('..')) return null
  if (!value.toLowerCase().endsWith('.png')) return null
  return value
}

const copyPngScript = `
ObjC.import("AppKit");
function run(argv) {
  var filePath = String(argv[0] || "");
  if (!filePath) return "missing";
  var data = $.NSData.dataWithContentsOfFile(filePath);
  if (!data || data.length === 0) return "unreadable";
  var pb = $.NSPasteboard.generalPasteboard;
  pb.clearContents;
  var ok = pb.setDataForType(data, $.NSPasteboardTypePNG);
  return ok ? "ok" : "failed";
}
`

/** Write PNG bytes to macOS general pasteboard as native `NSPasteboardTypePNG`. */
export async function copyPngToPasteboard(bytes: Uint8Array): Promise<void> {
  if (process.platform !== 'darwin') throw new Error('Copying images to the clipboard requires macOS.')
  const tempPath = join(tmpdir(), `scout-copy-${crypto.randomUUID()}.png`)
  await Bun.write(tempPath, bytes)
  try {
    const proc = Bun.spawn(['/usr/bin/osascript', '-l', 'JavaScript', '-e', copyPngScript, tempPath], {
      stdout: 'pipe',
      stderr: 'ignore',
      stdin: 'ignore',
    })
    const output = (await new Response(proc.stdout as ReadableStream<Uint8Array>).text()).trim()
    const code = await proc.exited
    if (code !== 0 || output !== 'ok') throw new Error('Could not copy the image to the macOS clipboard.')
  }
  finally {
    await unlink(tempPath).catch(() => {})
  }
}

export interface YearReviewImagePorts {
  copyPng?: (bytes: Uint8Array) => Promise<void>
  writePng?: (path: string, bytes: Uint8Array) => Promise<number>
}

export function createYearReviewImageApi(ports: YearReviewImagePorts = {}) {
  const copyPng = ports.copyPng ?? copyPngToPasteboard
  const writePng = ports.writePng ?? (async (path: string, bytes: Uint8Array) => {
    const temp = `${path}.${crypto.randomUUID()}.tmp`
    try {
      await Bun.write(temp, bytes)
      await rename(temp, path)
      return bytes.length
    }
    catch (reason) {
      await unlink(temp).catch(() => {})
      throw reason
    }
  })

  return async (request: Request): Promise<Response | null> => {
    const { pathname } = new URL(request.url)
    if (pathname !== '/api/clipboard/image' && pathname !== '/api/year-review/export') return null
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

    const bytes = decodePngBase64(body.pngBase64)
    if (!bytes) return Response.json({ error: 'Expected a valid PNG image under 6 MB.' }, { status: 422, headers: noStore })

    if (pathname === '/api/clipboard/image') {
      try {
        await copyPng(bytes)
        return Response.json({ data: { copied: true, bytes: bytes.length } }, { headers: noStore })
      }
      catch (reason) {
        return Response.json({ error: reason instanceof Error ? reason.message : 'Could not copy image.' }, { status: 500, headers: noStore })
      }
    }

    const path = validateExportPngPath(body.path)
    if (!path) return Response.json({ error: 'Choose a valid .png file path to export.' }, { status: 422, headers: noStore })
    try {
      const written = await writePng(path, bytes)
      return Response.json({ data: { path, bytes: written } }, { headers: noStore })
    }
    catch {
      return Response.json({ error: 'That PNG image could not be saved. Choose another folder.' }, { status: 400, headers: noStore })
    }
  }
}
