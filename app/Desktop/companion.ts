import { hostname, networkInterfaces } from 'node:os'
import { toAttrs } from '@stacksjs/orm/define-model'
import AppPreference from '../Models/AppPreference'
import Command from '../Models/Command'
import CompanionDevice from '../Models/CompanionDevice'
import {
  decryptEnvelope,
  derivePairingKey,
  encryptEnvelope,
  generatePairingCode,
  generateSharedSecret,
  importDeviceKey,
  maxPairingAttempts,
  pairingCodeTtlMs,
  readCompanionSettings,
  toBase64,
} from '../../resources/functions/companion'
import type { CompanionGridItem, CompanionSettings } from '../../resources/functions/companion'
import { quicklinkUrl } from '../../resources/functions/search'
import { expandSnippet } from '../../resources/functions/snippets'
import pkg from '../../package.json'

const noStore = { 'cache-control': 'private, no-store' }

/** Enumerate non-internal IPv4 LAN addresses so the Mac displays its local Wi-Fi URL. */
export function localNetworkAddresses(): string[] {
  const result: string[] = []
  const nets = networkInterfaces()
  for (const entries of Object.values(nets)) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal && entry.address) result.push(entry.address)
    }
  }
  return result
}

async function runPinnedCommandOnMac(row: { kind: string, content: string, title: string }): Promise<{ ok: boolean, message: string }> {
  if (row.kind === 'quicklink') {
    const url = quicklinkUrl(row.content, '')
    if (process.platform === 'darwin') {
      const proc = Bun.spawn(['/usr/bin/open', url], { stdout: 'ignore', stderr: 'ignore', stdin: 'ignore' })
      const code = await proc.exited
      if (code !== 0) throw new Error('Could not open quicklink on Mac.')
    }
    return { ok: true, message: `Opened ${row.title}` }
  }
  if (row.kind === 'snippet') {
    const expanded = await expandSnippet(row.content, { now: new Date(), uuid: () => crypto.randomUUID(), clipboard: async () => '' })
    if (process.platform === 'darwin') {
      const proc = Bun.spawn(['/usr/bin/pbcopy'], { stdin: new TextEncoder().encode(expanded), stdout: 'ignore', stderr: 'ignore' })
      await proc.exited
    }
    return { ok: true, message: `Copied ${row.title} on Mac` }
  }
  throw new Error('Only pinned quicklinks and snippets can be triggered from the companion.')
}

/** Mobile-ready local web companion page served directly on LAN (uses Web Crypto AES-256-GCM, zero external hosts). */
const companionWebHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<title>Scout Companion</title>
<style>
  :root { color-scheme: dark; --bg: #0c0c0e; --card: #18181d; --border: #2c2c34; --ink: #fafafa; --muted: #9393a0; --accent: #ffffff; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 15px/1.4 -apple-system, BlinkMacSystemFont, sans-serif; background: var(--bg); color: var(--ink); padding: 20px; }
  h1 { font-size: 22px; margin: 0 0 6px; }
  p { color: var(--muted); margin: 0 0 16px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 16px; padding: 16px; margin-bottom: 16px; }
  input, button { font: inherit; border-radius: 12px; padding: 12px 14px; border: 1px solid var(--border); }
  input { width: 100%; background: #101014; color: var(--ink); margin-bottom: 10px; }
  button { background: var(--accent); color: #0c0c0e; font-weight: 600; border: 0; cursor: pointer; }
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .tile { background: var(--card); color: var(--ink); border: 1px solid var(--border); border-radius: 16px; padding: 18px 14px; text-align: left; min-height: 92px; display: flex; flex-direction: column; justify-content: space-between; }
  .tile small { color: var(--muted); text-transform: uppercase; font-size: 11px; letter-spacing: .04em; }
  .tile strong { font-size: 16px; }
  .status { font-size: 13px; color: var(--muted); min-height: 20px; }
</style>
</head>
<body>
  <h1>Scout Companion</h1>
  <p>Encrypted local-network remote. Works only on the same Wi-Fi network as your Mac.</p>
  <div id="pair-card" class="card">
    <input id="dev-name" placeholder="Device name (e.g. iPhone)" value="iPhone">
    <input id="pair-code" inputmode="numeric" maxlength="6" placeholder="6-digit pairing code shown on Mac">
    <button id="pair-btn" type="button">Pair with Mac</button>
  </div>
  <div id="grid-wrap" style="display:none">
    <div id="grid" class="grid"></div>
    <p style="margin-top:16px"><button id="unpair-btn" type="button" style="background:#26262e;color:#fafafa">Forget pairing</button></p>
  </div>
  <p id="status" class="status"></p>
<script>
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function deriveKey(code, saltB64) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code.trim()), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: unb64(saltB64), iterations: 100000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function importKey(secretB64) {
  return crypto.subtle.importKey('raw', unb64(secretB64), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function enc(key, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const nonce = b64(crypto.getRandomValues(new Uint8Array(12)));
  const pt = new TextEncoder().encode(JSON.stringify({ ts: Date.now(), nonce, data }));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, pt));
  return { v: 1, iv: b64(iv), ct: b64(ct) };
}
async function dec(key, env) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(env.iv) }, key, unb64(env.ct));
  return JSON.parse(new TextDecoder().decode(pt)).data;
}
const statusEl = document.getElementById('status');
const setStatus = (m) => { statusEl.textContent = m; };
async function loadGrid() {
  const saved = JSON.parse(localStorage.getItem('scout_companion') || 'null');
  if (!saved) { document.getElementById('pair-card').style.display = 'block'; document.getElementById('grid-wrap').style.display = 'none'; return; }
  document.getElementById('pair-card').style.display = 'none'; document.getElementById('grid-wrap').style.display = 'block';
  try {
    const key = await importKey(saved.sharedSecret);
    const res = await fetch('/companion/commands', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ deviceId: saved.deviceId, envelope: await enc(key, { action: 'list' }) }) });
    if (!res.ok) throw new Error('Pairing expired or revoked');
    const body = await res.json();
    const list = await dec(key, body.envelope);
    const grid = document.getElementById('grid');
    grid.innerHTML = '';
    if (!list.length) { setStatus('Pin commands in Scout Settings > Companion on your Mac.'); return; }
    for (const item of list) {
      const btn = document.createElement('button');
      btn.className = 'tile';
      btn.innerHTML = '<small></small><strong></strong>';
      btn.querySelector('small').textContent = item.kind;
      btn.querySelector('strong').textContent = item.title;
      btn.onclick = async () => {
        setStatus('Running ' + item.title + '…');
        const r = await fetch('/companion/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ deviceId: saved.deviceId, envelope: await enc(key, { commandId: item.id }) }) });
        if (!r.ok) { setStatus('Command failed'); return; }
        const out = await dec(key, (await r.json()).envelope);
        setStatus(out.message || 'Done');
      };
      grid.appendChild(btn);
    }
    setStatus('Connected to ' + (saved.macName || 'Mac') + ' (AES-256-GCM)');
  }
  catch (e) { setStatus(e.message || 'Could not reach Mac'); }
}
document.getElementById('pair-btn').onclick = async () => {
  const code = document.getElementById('pair-code').value.trim();
  const deviceName = document.getElementById('dev-name').value.trim() || 'iPhone';
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  try {
    const pKey = await deriveKey(code, salt);
    const res = await fetch('/companion/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ salt, envelope: await enc(pKey, { deviceName }) }) });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || 'Pairing failed');
    const paired = await dec(pKey, body.envelope);
    localStorage.setItem('scout_companion', JSON.stringify(paired));
    await loadGrid();
  }
  catch (e) { setStatus(e.message || 'Pairing failed'); }
};
document.getElementById('unpair-btn').onclick = () => { localStorage.removeItem('scout_companion'); loadGrid(); };
loadGrid();
</script>
</body>
</html>`

export interface CompanionBridgePorts {
  sandboxed?: () => boolean
  executeCommand?: (row: { id: number, kind: string, content: string, title: string }) => Promise<{ ok: boolean, message: string }>
  advertiseBonjour?: (port: number) => () => void
  hostname?: string
  portOverride?: number
  now?: () => number
}

function startMacBonjour(port: number, name: string): () => void {
  if (process.platform !== 'darwin') return () => {}
  try {
    const proc = Bun.spawn(['/usr/bin/dns-sd', '-R', name, '_scout-remote._tcp', 'local', String(port)], {
      stdout: 'ignore',
      stderr: 'ignore',
      stdin: 'ignore',
    })
    return () => {
      try { proc.kill() }
      catch { /* already stopped */ }
    }
  }
  catch {
    return () => {}
  }
}

export function createCompanionBridge(ports: CompanionBridgePorts = {}) {
  const isSandboxed = ports.sandboxed ?? (() => Boolean(process.env.APP_SANDBOX_CONTAINER_ID))
  const executeCommand = ports.executeCommand ?? (row => runPinnedCommandOnMac(row))
  const now = ports.now ?? Date.now
  const macName = ports.hostname ?? hostname()

  let server: ReturnType<typeof Bun.serve> | null = null
  let stopBonjour: (() => void) | null = null
  let activeSettings: CompanionSettings = readCompanionSettings(undefined)
  let pairing: { code: string, expiresAt: number, attempts: number } | null = null
  const seenNonces = new Set<string>()

  async function loadSettings(): Promise<CompanionSettings> {
    const pref = await AppPreference.where('key', 'companion').first()
    activeSettings = readCompanionSettings(pref?.value)
    return activeSettings
  }

  async function listDevices() {
    const rows = await CompanionDevice.where('revoked', false).orderBy('id', 'desc').limit(50).get()
    return rows.map(model => {
      const row = toAttrs<Record<string, unknown>>(model)
      return {
        id: Number(row.id),
        deviceId: String(row.deviceId ?? row.device_id ?? ''),
        name: String(row.name ?? ''),
        lastSeenAt: Number(row.lastSeenAt ?? row.last_seen_at ?? 0),
      }
    })
  }

  async function allowedGrid(): Promise<CompanionGridItem[]> {
    const allowed = new Set(activeSettings.allowedCommandIds)
    if (!allowed.size) return []
    const rows = await Command.orderBy('id', 'asc').limit(500).get()
    const items: CompanionGridItem[] = []
    for (const model of rows) {
      const row = toAttrs<Record<string, unknown>>(model)
      const id = Number(row.id)
      const kind = String(row.kind ?? '')
      if (!allowed.has(id) || (kind !== 'quicklink' && kind !== 'snippet')) continue
      items.push({ id, title: String(row.title ?? ''), kind, alias: String(row.alias ?? '') })
    }
    return items
  }

  async function handleLanRequest(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url)

    if (pathname === '/' && request.method === 'GET') {
      return new Response(companionWebHtml, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
    }

    if (pathname === '/companion/info' && request.method === 'GET') {
      const pairingOpen = Boolean(pairing && pairing.expiresAt > now() && pairing.attempts < maxPairingAttempts)
      return Response.json({ macName, version: pkg.version, pairingOpen }, { headers: noStore })
    }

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

    if (pathname === '/companion/pair') {
      if (!pairing || pairing.expiresAt <= now()) {
        pairing = null
        return Response.json({ error: 'No active pairing code on this Mac. Generate one in Scout Settings > Companion.' }, { status: 403, headers: noStore })
      }
      if (pairing.attempts >= maxPairingAttempts) {
        pairing = null
        return Response.json({ error: 'Too many invalid pairing attempts. Generate a new code on the Mac.' }, { status: 429, headers: noStore })
      }
      const salt = typeof body.salt === 'string' && body.salt.length >= 16 && body.salt.length <= 64 ? body.salt : ''
      if (!salt) return Response.json({ error: 'Missing pairing salt.' }, { status: 400, headers: noStore })

      const activePairing = pairing
      try {
        const pairingKey = await derivePairingKey(activePairing.code, salt)
        const payload = await decryptEnvelope<{ deviceName?: string }>(pairingKey, body.envelope, { now: now(), seenNonces })
        const deviceName = String(payload.data?.deviceName || 'iOS Companion').trim().slice(0, 120) || 'iOS Companion'
        const deviceId = crypto.randomUUID()
        const sharedSecret = generateSharedSecret()
        await CompanionDevice.create({ deviceId, name: deviceName, sharedSecret, lastSeenAt: now(), revoked: false })
        // Consume the single-use pairing code immediately after successful pairing.
        pairing = null
        const replyEnvelope = await encryptEnvelope(pairingKey, { deviceId, sharedSecret, macName }, now())
        return Response.json({ envelope: replyEnvelope }, { status: 201, headers: noStore })
      }
      catch {
        activePairing.attempts++
        if (activePairing.attempts >= maxPairingAttempts) pairing = null
        return Response.json({ error: 'Invalid pairing code or encrypted handshake.' }, { status: 401, headers: noStore })
      }
    }

    // All post-pairing endpoints require a valid, non-revoked CompanionDevice + AES-256-GCM envelope.
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : ''
    if (!deviceId) return Response.json({ error: 'Device ID required.' }, { status: 401, headers: noStore })
    const model = await CompanionDevice.where('device_id', deviceId).first()
    if (!model) return Response.json({ error: 'Unknown companion device.' }, { status: 401, headers: noStore })
    const devRow = toAttrs<Record<string, unknown>>(model)
    if (Boolean(devRow.revoked)) return Response.json({ error: 'This device has been revoked.' }, { status: 401, headers: noStore })

    let deviceKey: CryptoKey
    try {
      deviceKey = await importDeviceKey(String(devRow.sharedSecret ?? devRow.shared_secret ?? ''))
    }
    catch {
      return Response.json({ error: 'Invalid device key.' }, { status: 401, headers: noStore })
    }

    let decrypted: { data: Record<string, unknown> }
    try {
      decrypted = await decryptEnvelope<Record<string, unknown>>(deviceKey, body.envelope, { now: now(), seenNonces })
    }
    catch (reason) {
      return Response.json({ error: reason instanceof Error ? reason.message : 'Decryption failed.' }, { status: 401, headers: noStore })
    }

    await CompanionDevice.update(Number(devRow.id), { lastSeenAt: now() })

    if (pathname === '/companion/commands') {
      const grid = await allowedGrid()
      const replyEnvelope = await encryptEnvelope(deviceKey, grid, now())
      return Response.json({ envelope: replyEnvelope }, { headers: noStore })
    }

    if (pathname === '/companion/run') {
      const commandId = Number(decrypted.data?.commandId ?? 0)
      if (!Number.isInteger(commandId) || !activeSettings.allowedCommandIds.includes(commandId)) {
        return Response.json({ error: 'That command is not enabled for the iOS companion.' }, { status: 403, headers: noStore })
      }
      const cmdModel = await Command.find(commandId)
      if (!cmdModel) return Response.json({ error: 'Command not found.' }, { status: 404, headers: noStore })
      const cmdRow = toAttrs<Record<string, unknown>>(cmdModel)
      try {
        const outcome = await executeCommand({
          id: commandId,
          kind: String(cmdRow.kind ?? ''),
          content: String(cmdRow.content ?? ''),
          title: String(cmdRow.title ?? ''),
        })
        const replyEnvelope = await encryptEnvelope(deviceKey, outcome, now())
        return Response.json({ envelope: replyEnvelope }, { headers: noStore })
      }
      catch (reason) {
        return Response.json({ error: reason instanceof Error ? reason.message : 'Command execution failed.' }, { status: 400, headers: noStore })
      }
    }

    return Response.json({ error: 'Not found' }, { status: 404, headers: noStore })
  }

  function stopServer() {
    if (stopBonjour) {
      stopBonjour()
      stopBonjour = null
    }
    if (server) {
      server.stop(true)
      server = null
    }
  }

  async function syncServer(): Promise<void> {
    await loadSettings()
    if (isSandboxed() || !activeSettings.enabled) {
      stopServer()
      return
    }
    const desiredPort = ports.portOverride !== undefined ? ports.portOverride : activeSettings.port
    if (server && (desiredPort === 0 || server.port === desiredPort)) return
    stopServer()
    server = Bun.serve({
      hostname: '0.0.0.0',
      port: desiredPort,
      fetch: handleLanRequest,
    })
    const actualPort = server.port ?? desiredPort
    stopBonjour = ports.advertiseBonjour ? ports.advertiseBonjour(actualPort) : startMacBonjour(actualPort, `Scout on ${macName}`)
  }

  function startPairing(): { code: string, expiresAt: number } {
    const code = generatePairingCode()
    const expiresAt = now() + pairingCodeTtlMs
    pairing = { code, expiresAt, attempts: 0 }
    return { code, expiresAt }
  }

  async function status() {
    await loadSettings()
    const sandboxed = isSandboxed()
    const activePairing = pairing && pairing.expiresAt > now() && pairing.attempts < maxPairingAttempts ? pairing : null
    return {
      available: !sandboxed,
      sandboxed,
      enabled: sandboxed ? false : activeSettings.enabled,
      running: Boolean(server),
      port: server?.port ?? activeSettings.port,
      localAddresses: localNetworkAddresses(),
      macName,
      pairingCode: activePairing?.code ?? '',
      pairingExpiresAt: activePairing?.expiresAt ?? 0,
      allowedCommandIds: activeSettings.allowedCommandIds,
      devices: await listDevices(),
    }
  }

  async function handleApi(request: Request): Promise<Response | null> {
    const { pathname } = new URL(request.url)
    if (!pathname.startsWith('/api/companion')) return null

    if (pathname === '/api/companion/status' && request.method === 'GET') {
      return Response.json({ data: await status() }, { headers: noStore })
    }

    if (pathname === '/api/companion/settings' && request.method === 'POST') {
      if (isSandboxed()) return Response.json({ error: 'Local network companion is only available in direct-download builds.' }, { status: 403, headers: noStore })
      let body: Record<string, unknown>
      try { body = await request.json() as Record<string, unknown> }
      catch { return Response.json({ error: 'Expected a JSON object.' }, { status: 400, headers: noStore }) }
      await loadSettings()
      const next = readCompanionSettings(JSON.stringify({ ...activeSettings, ...body }))
      await AppPreference.updateOrCreate({ key: 'companion' }, { key: 'companion', value: JSON.stringify(next) })
      await syncServer()
      return Response.json({ data: await status() }, { headers: noStore })
    }

    if (pathname === '/api/companion/pairing-code' && request.method === 'POST') {
      if (isSandboxed()) return Response.json({ error: 'Local network companion is only available in direct-download builds.' }, { status: 403, headers: noStore })
      await syncServer()
      if (!server) return Response.json({ error: 'Enable the Companion server before generating a pairing code.' }, { status: 400, headers: noStore })
      const generated = startPairing()
      return Response.json({ data: { ...generated, status: await status() } }, { headers: noStore })
    }

    const revokeMatch = request.method === 'DELETE' ? /^\/api\/companion\/devices\/(\d+)$/.exec(pathname) : null
    if (revokeMatch) {
      const id = Number(revokeMatch[1])
      const existing = await CompanionDevice.find(id)
      if (!existing) return Response.json({ error: 'Device not found.' }, { status: 404, headers: noStore })
      await CompanionDevice.update(id, { revoked: true })
      return Response.json({ data: await status() }, { headers: noStore })
    }

    return null
  }

  return {
    syncServer,
    stop: stopServer,
    startPairing,
    status,
    handleApi,
    get port() { return server?.port ?? 0 },
    generateSalt: () => {
      const s = new Uint8Array(16)
      crypto.getRandomValues(s)
      return toBase64(s)
    },
  }
}
