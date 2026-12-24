import { expect, test } from 'bun:test'
import { releaseOrm } from '@stacksjs/query-builder'
import { openNativeDatabase } from '@stacksjs/orm/native'
import AppPreference from '../app/Models/AppPreference'
import Command from '../app/Models/Command'
import CompanionDevice from '../app/Models/CompanionDevice'
import { createCompanionBridge } from '../app/Desktop/companion'
import {
  decryptEnvelope,
  derivePairingKey,
  encryptEnvelope,
  generatePairingCode,
  generateSharedSecret,
  importDeviceKey,
} from '../resources/functions/companion'

test('AES-256-GCM companion envelopes reject tampered ciphertext, wrong keys, expired timestamps, and replayed nonces', async () => {
  const secret1 = generateSharedSecret()
  const secret2 = generateSharedSecret()
  const key1 = await importDeviceKey(secret1)
  const key2 = await importDeviceKey(secret2)

  const code = generatePairingCode()
  expect(code).toMatch(/^\d{6}$/)

  const now = Date.now()
  const env = await encryptEnvelope(key1, { commandId: 42 }, now)
  const seen = new Set<string>()
  const ok = await decryptEnvelope<{ commandId: number }>(key1, env, { now, seenNonces: seen })
  expect(ok.data).toEqual({ commandId: 42 })

  // Replay with the same nonce is rejected.
  await expect(decryptEnvelope(key1, env, { now, seenNonces: seen })).rejects.toThrow('Replayed')

  // Expired envelope (> 60s skew) is rejected.
  await expect(decryptEnvelope(key1, env, { now: now + 120_000 })).rejects.toThrow('expired')

  // Wrong key is rejected.
  await expect(decryptEnvelope(key2, env, { now })).rejects.toThrow()

  // Tampered ciphertext byte fails GCM authentication.
  const tampered = { ...env, ct: `${env.ct.slice(0, -2)}AA` }
  await expect(decryptEnvelope(key1, tampered, { now })).rejects.toThrow()
})

test('local Companion server enforces pairing code, end-to-end encryption, command allowlist, revocation, and sandbox gate', async () => {
  const db = openNativeDatabase({ path: ':memory:', models: { AppPreference, Command, CompanionDevice } })
  const executed: number[] = []
  const bridge = createCompanionBridge({
    sandboxed: () => false,
    portOverride: 0,
    advertiseBonjour: () => () => {},
    hostname: 'TestMac',
    executeCommand: async (row) => {
      executed.push(row.id)
      return { ok: true, message: `Ran ${row.title}` }
    },
  })

  try {
    const pinned = await Command.create({ title: 'Open Docs', kind: 'quicklink', content: 'https://scout.stacksjs.com', alias: 'docs' })
    const unpinned = await Command.create({ title: 'Private Note', kind: 'snippet', content: 'secret text', alias: 'priv' })

    // Enable server and pin only the first command.
    const enableRes = await bridge.handleApi(new Request('http://localhost/api/companion/settings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true, allowedCommandIds: [pinned.id] }),
    }))
    expect(enableRes?.status).toBe(200)
    const statusData = (await enableRes!.json()).data
    expect(statusData.running).toBe(true)
    expect(bridge.port).toBeGreaterThan(0)
    const baseUrl = `http://127.0.0.1:${bridge.port}`

    // Generate explicit 6-digit pairing code on the Mac.
    const codeRes = await bridge.handleApi(new Request('http://localhost/api/companion/pairing-code', { method: 'POST' }))
    expect(codeRes?.status).toBe(200)
    const { code } = (await codeRes!.json()).data as { code: string }
    expect(code).toMatch(/^\d{6}$/)

    // Wrong pairing code is rejected (401).
    const salt = bridge.generateSalt()
    const wrongKey = await derivePairingKey(code === '000000' ? '111111' : '000000', salt)
    const badPair = await fetch(`${baseUrl}/companion/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ salt, envelope: await encryptEnvelope(wrongKey, { deviceName: 'Attacker' }) }),
    })
    expect(badPair.status).toBe(401)

    // Correct pairing code succeeds and returns encrypted device credentials.
    const pairKey = await derivePairingKey(code, salt)
    const goodPair = await fetch(`${baseUrl}/companion/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ salt, envelope: await encryptEnvelope(pairKey, { deviceName: 'Chris iPhone' }) }),
    })
    expect(goodPair.status).toBe(201)
    const pairWrapped = await goodPair.json() as { envelope: unknown }
    const paired = (await decryptEnvelope<{ deviceId: string, sharedSecret: string, macName: string }>(pairKey, pairWrapped.envelope)).data
    expect(paired.macName).toBe('TestMac')
    const devKey = await importDeviceKey(paired.sharedSecret)

    // Fetch encrypted command grid: returns ONLY the pinned command.
    const listRes = await fetch(`${baseUrl}/companion/commands`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ deviceId: paired.deviceId, envelope: await encryptEnvelope(devKey, { action: 'list' }) }),
    })
    expect(listRes.status).toBe(200)
    const grid = (await decryptEnvelope<{ id: number, title: string }[]>(devKey, (await listRes.json()).envelope)).data
    expect(grid.map(g => g.id)).toEqual([pinned.id])

    // Run pinned command -> executes on Mac and returns encrypted confirmation.
    const runOk = await fetch(`${baseUrl}/companion/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ deviceId: paired.deviceId, envelope: await encryptEnvelope(devKey, { commandId: pinned.id }) }),
    })
    expect(runOk.status).toBe(200)
    const runReply = (await decryptEnvelope<{ ok: boolean, message: string }>(devKey, (await runOk.json()).envelope)).data
    expect(runReply).toEqual({ ok: true, message: 'Ran Open Docs' })
    expect(executed).toEqual([pinned.id])

    // Attempting to run an unpinned command is refused (403).
    const runForbidden = await fetch(`${baseUrl}/companion/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ deviceId: paired.deviceId, envelope: await encryptEnvelope(devKey, { commandId: unpinned.id }) }),
    })
    expect(runForbidden.status).toBe(403)
    expect(executed).toEqual([pinned.id])

    // Revoking the device immediately rejects further requests (401).
    const currentStatus = await bridge.status()
    expect(currentStatus.devices).toHaveLength(1)
    const delRes = await bridge.handleApi(new Request(`http://localhost/api/companion/devices/${currentStatus.devices[0]!.id}`, { method: 'DELETE' }))
    expect(delRes?.status).toBe(200)

    const afterRevoke = await fetch(`${baseUrl}/companion/commands`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ deviceId: paired.deviceId, envelope: await encryptEnvelope(devKey, { action: 'list' }) }),
    })
    expect(afterRevoke.status).toBe(401)

    // Sandboxed build refuses enabling LAN companion.
    const sandboxed = createCompanionBridge({ sandboxed: () => true })
    const sbRes = await sandboxed.handleApi(new Request('http://localhost/api/companion/settings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    }))
    expect(sbRes?.status).toBe(403)
  }
  finally {
    bridge.stop()
    releaseOrm()
    db.close()
  }
})
