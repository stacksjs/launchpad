import { toAttrs } from '@stacksjs/orm/define-model'
import ClipboardEntry from '../Models/ClipboardEntry'
import AppPreference from '../Models/AppPreference'
import LaunchRecord from '../Models/LaunchRecord'
import { clipboardCapturedAt } from '../../resources/functions/clipboard'
import { gcClipboardMedia } from './clipboard-media'

/** Keep a bounded local clipboard history (text, images, files). Credential material never belongs here. */
export async function pruneClipboardHistory(days?: number, now = Date.now(), mediaDir = '') {
  if (days === undefined) {
    const preference = await AppPreference.where('key', 'history').first()
    try {
      const configured = JSON.parse(preference?.value || '{}').days
      days = [1, 7, 30].includes(configured) ? configured : 7
    }
    catch { days = 7 }
  }
  const page = 1000
  const expired: number[] = []
  const seen = new Set<string>()
  let kept = 0
  const rows = await ClipboardEntry.select('id', 'content', 'captured_at', 'created_at', 'entry_type', 'media_path').orderBy('id', 'desc').limit(page).get()
  for (const model of rows) {
    const row = toAttrs<Record<string, unknown>>(model)
    const id = Number(row.id)
    const captured = clipboardCapturedAt(row)
    const entryType = String(row.entryType ?? row.entry_type ?? 'text')
    const mediaPath = String(row.mediaPath ?? row.media_path ?? '')
    const content = typeof row.content === 'string' ? row.content : ''
    const dedupeKey = entryType === 'image' && mediaPath ? `image:${mediaPath}` : `${entryType}:${content}`
    const duplicate = Boolean(dedupeKey) && seen.has(dedupeKey)
    const old = captured > 0 && captured < now - days! * 86400000
    if (duplicate || old || kept >= 200) expired.push(id)
    else {
      seen.add(dedupeKey)
      kept++
    }
  }
  // Anything older than the newest page is past the 200 entry cap, however it got there.
  let tailId = rows.length === page ? Number(toAttrs<Record<string, unknown>>(rows.at(-1)!).id) : 0
  while (tailId > 0) {
    const overflow = await ClipboardEntry.select('id').where('id', '<', tailId).orderBy('id', 'desc').limit(page).get()
    for (const model of overflow) expired.push(Number(toAttrs<Record<string, unknown>>(model).id))
    tailId = overflow.length === page ? Number(toAttrs<Record<string, unknown>>(overflow.at(-1)!).id) : 0
  }
  for (let offset = 0; offset < expired.length; offset += 200) {
    const chunk = expired.slice(offset, offset + 200)
    await ClipboardEntry.whereIn('id', chunk).delete()
    await LaunchRecord.whereIn('key', chunk.map(id => `clipboard:${id}`)).delete()
  }
  if (mediaDir) await gcClipboardMedia(mediaDir).catch(() => {})
}

export async function clearClipboardHistory(mediaDir = '') {
  await ClipboardEntry.where('id', '>', 0).delete()
  await LaunchRecord.where('key', 'like', 'clipboard:%').delete()
  if (mediaDir) await gcClipboardMedia(mediaDir).catch(() => {})
}
