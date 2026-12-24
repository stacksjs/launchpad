import { parsePreference } from './preferences'

export interface CompanionSettings {
  enabled: boolean
  port: number
  allowedCommandIds: number[]
}

export const defaultCompanionPort = 48621
export const pairingCodeTtlMs = 5 * 60 * 1000
export const maxPairingAttempts = 5
export const maxEnvelopeSkewMs = 60_000

export const defaultCompanionSettings: CompanionSettings = {
  enabled: false,
  port: defaultCompanionPort,
  allowedCommandIds: [],
}

/** Parse persisted JSON settings for the local iOS Companion bridge. Always off by default. */
export function readCompanionSettings(raw: string | undefined): CompanionSettings {
  const saved = parsePreference(raw)
  const portNum = Number(saved.port ?? defaultCompanionPort)
  const port = Number.isInteger(portNum) && portNum >= 1024 && portNum <= 65535 ? portNum : defaultCompanionPort
  const allowedCommandIds = Array.isArray(saved.allowedCommandIds)
    ? [...new Set(saved.allowedCommandIds.map(v => Number(v)).filter(n => Number.isInteger(n) && n > 0))].slice(0, 100)
    : []
  return {
    enabled: saved.enabled === true,
    port,
    allowedCommandIds,
  }
}

/** Cryptographically random 6-digit pairing code shown explicitly on the Mac. */
export function generatePairingCode(): string {
  const buf = new Uint32Array(1)
  crypto.getRandomValues(buf)
  return String(buf[0]! % 1_000_000).padStart(6, '0')
}

/** Cryptographically random 256-bit base64 secret shared between Mac and one paired iOS device. */
export function generateSharedSecret(): string {
  const raw = new Uint8Array(32)
  crypto.getRandomValues(raw)
  return toBase64(raw)
}

export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

export function fromBase64(encoded: string): Uint8Array {
  const binary = atob(encoded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

/** Derive a 256-bit AES-GCM key from the 6-digit pairing code and salt via PBKDF2-SHA256. */
export async function derivePairingKey(code: string, saltBase64: string): Promise<CryptoKey> {
  const enc = new TextEncoder()
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(code.trim()), 'PBKDF2', false, ['deriveKey'])
  const salt = fromBase64(saltBase64)
  return await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: 100_000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function importDeviceKey(sharedSecretBase64: string): Promise<CryptoKey> {
  const raw = fromBase64(sharedSecretBase64)
  if (raw.byteLength !== 32) throw new Error('Invalid companion key length.')
  return await crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export interface EncryptedEnvelope {
  v: 1
  iv: string
  ct: string
}

export interface CompanionPayload<T = unknown> {
  ts: number
  nonce: string
  data: T
}

/** Encrypt a JSON payload with AES-256-GCM, attaching a timestamp and per-message nonce. */
export async function encryptEnvelope<T>(key: CryptoKey, data: T, now = Date.now()): Promise<EncryptedEnvelope> {
  const iv = new Uint8Array(12)
  crypto.getRandomValues(iv)
  const nonceBytes = new Uint8Array(12)
  crypto.getRandomValues(nonceBytes)
  const payload: CompanionPayload<T> = { ts: now, nonce: toBase64(nonceBytes), data }
  const plaintext = new TextEncoder().encode(JSON.stringify(payload))
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext))
  return { v: 1, iv: toBase64(iv), ct: toBase64(ciphertext) }
}

/**
 * Decrypt and authenticate an AES-256-GCM envelope.
 * Verifies ciphertext integrity, enforces ±60s clock skew, and rejects replayed nonces.
 */
export async function decryptEnvelope<T = unknown>(
  key: CryptoKey,
  envelope: unknown,
  options: { now?: number, seenNonces?: Set<string> } = {},
): Promise<CompanionPayload<T>> {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope))
    throw new Error('Invalid encrypted envelope.')
  const env = envelope as Record<string, unknown>
  if (env.v !== 1 || typeof env.iv !== 'string' || typeof env.ct !== 'string')
    throw new Error('Unsupported encrypted envelope format.')
  const iv = fromBase64(env.iv)
  const ct = fromBase64(env.ct)
  if (iv.byteLength !== 12 || ct.byteLength < 17)
    throw new Error('Malformed AES-GCM envelope.')

  const plainBuffer = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, ct as BufferSource)
  const parsed = JSON.parse(new TextDecoder().decode(plainBuffer)) as CompanionPayload<T>
  if (typeof parsed.ts !== 'number' || typeof parsed.nonce !== 'string' || !parsed.nonce)
    throw new Error('Malformed companion payload.')

  const now = options.now ?? Date.now()
  if (Math.abs(now - parsed.ts) > maxEnvelopeSkewMs)
    throw new Error('Companion message expired or clock skew too large.')

  if (options.seenNonces) {
    if (options.seenNonces.has(parsed.nonce)) throw new Error('Replayed companion message rejected.')
    options.seenNonces.add(parsed.nonce)
    if (options.seenNonces.size > 512) {
      const oldest = options.seenNonces.values().next().value
      if (oldest) options.seenNonces.delete(oldest)
    }
  }
  return parsed
}

export interface CompanionGridItem {
  id: number
  title: string
  kind: string
  alias: string
}
