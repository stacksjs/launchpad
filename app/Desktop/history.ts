import ClipboardEntry from '../Models/ClipboardEntry'
import AppPreference from '../Models/AppPreference'
import LaunchRecord from '../Models/LaunchRecord'
import { clipboardCapturedAt } from '../../resources/functions/clipboard'

/** Keep a bounded local text history. Credential material never belongs here. */
export async function pruneClipboardHistory(days?: number, now = Date.now()) {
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
  const rows = await ClipboardEntry.select('id', 'content', 'captured_at', 'created_at').orderBy('id', 'desc').limit(page).get()
  for (const row of rows) {
    const captured = clipboardCapturedAt(row)
    const duplicate = typeof row.content === 'string' && seen.has(row.content)
    const old = captured > 0 && captured < now - days! * 86400000
    if (duplicate || old || kept >= 200) expired.push(row.id)
    else {
      if (typeof row.content === 'string') seen.add(row.content)
      kept++
    }
  }
  // Anything older than the newest page is past the 200 entry cap, however it got there.
  let tailId = rows.length === page ? rows.at(-1)!.id : 0
  while (tailId > 0) {
    const overflow = await ClipboardEntry.select('id').where('id', '<', tailId).orderBy('id', 'desc').limit(page).get()
    for (const row of overflow) expired.push(row.id)
    tailId = overflow.length === page ? overflow.at(-1)!.id : 0
  }
  for (let offset = 0; offset < expired.length; offset += 200) {
    const chunk = expired.slice(offset, offset + 200)
    await ClipboardEntry.whereIn('id', chunk).delete()
    await LaunchRecord.whereIn('key', chunk.map(id => `clipboard:${id}`)).delete()
  }
}

export async function clearClipboardHistory() {
  await ClipboardEntry.where('id', '>', 0).delete()
  await LaunchRecord.where('key', 'like', 'clipboard:%').delete()
}
