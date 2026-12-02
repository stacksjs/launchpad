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
  let rows = await ClipboardEntry.select('id', 'captured_at', 'created_at').orderBy('id', 'desc').limit(page).get()
  for (const [index, row] of rows.entries()) {
    const captured = clipboardCapturedAt(row)
    if (index >= 200 || (captured > 0 && captured < now - days! * 86400000)) expired.push(row.id)
  }
  // Anything older than the newest page is past the 200 entry cap, however it got there.
  while (rows.length === page) {
    rows = await ClipboardEntry.select('id', 'captured_at', 'created_at').where('id', '<', rows.at(-1)!.id).orderBy('id', 'desc').limit(page).get()
    for (const row of rows) expired.push(row.id)
  }
  for (const id of expired) await remove(id)
}

async function remove(id: number) {
  await ClipboardEntry.destroy(id)
  await LaunchRecord.where('key', `clipboard:${id}`).delete()
}

export async function clearClipboardHistory() {
  await ClipboardEntry.where('id', '>', 0).delete()
  await LaunchRecord.where('key', 'like', 'clipboard:%').delete()
}
