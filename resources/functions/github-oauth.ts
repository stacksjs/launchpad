export const defaultGitHubOAuthScopes = ['read:user', 'repo', 'notifications'] as const

const githubDeviceCodeEndpoint = 'https://github.com/login/device/code'
const githubAccessTokenEndpoint = 'https://github.com/login/oauth/access_token'
const validClientId = /^[A-Za-z0-9._-]{8,128}$/
const validScopeToken = /^[a-z0-9:._-]+$/i
const minimumPollIntervalSeconds = 5
const defaultExpirySkewMs = 60_000

export type GitHubAuthMethod = 'pat' | 'oauth-device'

export interface GitHubDeviceAuthorization {
  deviceCode: string
  userCode: string
  verificationUri: string
  expiresIn: number
  expiresAt: number
  intervalSeconds: number
  scope: string
  clientId: string
}

export interface GitHubOAuthToken {
  accessToken: string
  tokenType: string
  scope: string
  authMethod: 'oauth-device'
  clientId: string
  issuedAt: number
  expiresAt: number | null
  refreshToken: string | null
  refreshTokenExpiresAt: number | null
}

export interface GitHubKeychainMetadata {
  authMethod: GitHubAuthMethod
  scope: string
  clientId: string
  issuedAt: number
  expiresAt: number | null
  refreshToken: string | null
  refreshTokenExpiresAt: number | null
}

export type GitHubDevicePollResult =
  | { status: 'authorized', token: GitHubOAuthToken }
  | { status: 'pending', intervalSeconds: number }
  | { status: 'slow_down', intervalSeconds: number }
  | { status: 'expired', message: string }
  | { status: 'denied', message: string }
  | { status: 'error', code: string, message: string }

export interface GitHubPkcePair {
  codeVerifier: string
  codeChallenge: string
  codeChallengeMethod: 'S256'
}

export interface GitHubOAuthFetchPorts {
  fetcher?: typeof fetch
  now?: () => number
  signal?: AbortSignal
}

/** Validate a public GitHub OAuth App or GitHub App client ID (never accepts a client secret). */
export function validateGitHubClientId(raw: string): string {
  const clean = (raw ?? '').trim()
  if (!validClientId.test(clean)) {
    throw new Error('Enter a valid GitHub OAuth client ID.')
  }
  return clean
}

/** Normalize space-separated OAuth scopes with safe defaults. */
export function normalizeGitHubScopes(scopes: readonly string[] | string = defaultGitHubOAuthScopes): string {
  const parts = Array.isArray(scopes) ? scopes : String(scopes ?? '').split(/[\s,]+/)
  const unique: string[] = []
  for (const part of parts) {
    const clean = part.trim()
    if (!clean || !validScopeToken.test(clean) || unique.includes(clean)) continue
    unique.push(clean)
  }
  return unique.length > 0 ? unique.join(' ') : defaultGitHubOAuthScopes.join(' ')
}

/** Only allow official HTTPS github.com verification links to prevent phishing redirects. */
export function validateGitHubVerificationUri(raw: string): string {
  let parsed: URL
  try {
    parsed = new URL(raw)
  }
  catch {
    throw new Error('GitHub returned an invalid verification URL.')
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com' || !parsed.pathname.startsWith('/login')) {
    throw new Error('GitHub returned an unsupported verification destination.')
  }
  return parsed.href
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

/** Generate an RFC 7636 S256 PKCE verifier/challenge pair using Web Crypto (zero client secret). */
export async function createPkcePair(): Promise<GitHubPkcePair> {
  const random = new Uint8Array(32)
  crypto.getRandomValues(random)
  const codeVerifier = encodeBase64Url(random)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier))
  const codeChallenge = encodeBase64Url(new Uint8Array(digest))
  return { codeVerifier, codeChallenge, codeChallengeMethod: 'S256' }
}

/** Build a GitHub PKCE authorize URL without any client secret. */
export function buildGitHubPkceAuthorizeUrl(options: {
  clientId: string
  redirectUri: string
  codeChallenge: string
  state: string
  scopes?: readonly string[] | string
}): string {
  const clientId = validateGitHubClientId(options.clientId)
  const redirect = new URL(options.redirectUri)
  if (!['https:', 'http:', 'scout:'].includes(redirect.protocol)) {
    throw new Error('Unsupported OAuth redirect URI.')
  }
  const url = new URL('https://github.com/login/oauth/authorize')
  url.searchParams.set('client_id', clientId)
  url.searchParams.set('redirect_uri', redirect.href)
  url.searchParams.set('scope', normalizeGitHubScopes(options.scopes))
  url.searchParams.set('state', options.state)
  url.searchParams.set('code_challenge', options.codeChallenge)
  url.searchParams.set('code_challenge_method', 'S256')
  return url.href
}

function parseOptionalSeconds(value: unknown): number | null {
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : null
}

function mapDeviceError(code: string, description?: string): GitHubDevicePollResult {
  const detail = description?.trim()
  switch (code) {
    case 'expired_token':
      return { status: 'expired', message: 'The GitHub sign-in code expired. Start sign-in again to get a new code.' }
    case 'access_denied':
      return { status: 'denied', message: 'GitHub sign-in was cancelled before authorization completed.' }
    case 'device_flow_disabled':
      return { status: 'error', code, message: 'Device Flow is not enabled for this GitHub OAuth app.' }
    case 'incorrect_client_credentials':
      return { status: 'error', code, message: 'The configured GitHub OAuth client ID was rejected by GitHub.' }
    case 'incorrect_device_code':
      return { status: 'error', code, message: 'The GitHub device code is no longer valid. Start sign-in again.' }
    case 'unsupported_grant_type':
      return { status: 'error', code, message: 'GitHub rejected the device grant type for this app.' }
    default:
      return { status: 'error', code: code || 'oauth_error', message: detail || 'GitHub authorization failed.' }
  }
}

/**
 * Start RFC 8628 GitHub Device Flow directly against GitHub using only a public `client_id`.
 * Never transmits or embeds a `client_secret`.
 */
export async function startGitHubDeviceFlow(
  options: { clientId: string, scopes?: readonly string[] | string } & GitHubOAuthFetchPorts,
): Promise<GitHubDeviceAuthorization> {
  const clientId = validateGitHubClientId(options.clientId)
  const scope = normalizeGitHubScopes(options.scopes)
  const fetcher = options.fetcher ?? fetch
  const now = options.now ?? (() => Date.now())

  const body = new URLSearchParams({ client_id: clientId, scope })
  const response = await fetcher(githubDeviceCodeEndpoint, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    signal: options.signal ?? AbortSignal.timeout(12_000),
  })

  const payload = await response.json().catch(() => null) as Record<string, unknown> | null
  if (!response.ok || !payload) {
    const errCode = typeof payload?.error === 'string' ? payload.error : ''
    const errDesc = typeof payload?.error_description === 'string' ? payload.error_description : ''
    if (errCode) throw new Error(mapDeviceError(errCode, errDesc).status === 'error' ? (mapDeviceError(errCode, errDesc) as { message: string }).message : errDesc || 'Could not start GitHub sign-in.')
    throw new Error(`GitHub could not start sign-in (HTTP ${response.status}).`)
  }
  if (typeof payload.error === 'string') {
    const mapped = mapDeviceError(payload.error, typeof payload.error_description === 'string' ? payload.error_description : undefined)
    throw new Error('message' in mapped ? mapped.message : 'GitHub could not start sign-in.')
  }

  const deviceCode = typeof payload.device_code === 'string' ? payload.device_code.trim() : ''
  const userCode = typeof payload.user_code === 'string' ? payload.user_code.trim() : ''
  const verificationUri = validateGitHubVerificationUri(String(payload.verification_uri ?? ''))
  const expiresIn = parseOptionalSeconds(payload.expires_in)
  const intervalRaw = parseOptionalSeconds(payload.interval) ?? minimumPollIntervalSeconds

  if (!deviceCode || !userCode || !expiresIn) {
    throw new Error('GitHub returned an incomplete device sign-in response.')
  }

  const issuedAt = now()
  return {
    deviceCode,
    userCode,
    verificationUri,
    expiresIn,
    expiresAt: issuedAt + expiresIn * 1000,
    intervalSeconds: Math.max(minimumPollIntervalSeconds, intervalRaw),
    scope,
    clientId,
  }
}

/** Poll GitHub's token endpoint once for a pending Device Flow authorization. */
export async function pollGitHubDeviceTokenOnce(
  auth: Pick<GitHubDeviceAuthorization, 'clientId' | 'deviceCode' | 'expiresAt' | 'intervalSeconds' | 'scope'>,
  ports: GitHubOAuthFetchPorts = {},
): Promise<GitHubDevicePollResult> {
  const fetcher = ports.fetcher ?? fetch
  const now = ports.now ?? (() => Date.now())
  if (now() >= auth.expiresAt) {
    return { status: 'expired', message: 'The GitHub sign-in code expired. Start sign-in again to get a new code.' }
  }

  const body = new URLSearchParams({
    client_id: validateGitHubClientId(auth.clientId),
    device_code: auth.deviceCode,
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
  })

  const response = await fetcher(githubAccessTokenEndpoint, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    signal: ports.signal ?? AbortSignal.timeout(12_000),
  })

  const payload = await response.json().catch(() => null) as Record<string, unknown> | null
  if (!payload) {
    return { status: 'error', code: `http_${response.status}`, message: `GitHub returned an unreadable sign-in response (HTTP ${response.status}).` }
  }

  const accessToken = typeof payload.access_token === 'string' ? payload.access_token.trim() : ''
  if (accessToken) {
    const issuedAt = now()
    const expiresIn = parseOptionalSeconds(payload.expires_in)
    const refreshExpiresIn = parseOptionalSeconds(payload.refresh_token_expires_in)
    const refreshToken = typeof payload.refresh_token === 'string' && payload.refresh_token.trim()
      ? payload.refresh_token.trim()
      : null
    return {
      status: 'authorized',
      token: {
        accessToken,
        tokenType: typeof payload.token_type === 'string' && payload.token_type.trim() ? payload.token_type.trim() : 'bearer',
        scope: typeof payload.scope === 'string' ? payload.scope.trim() : auth.scope,
        authMethod: 'oauth-device',
        clientId: auth.clientId,
        issuedAt,
        expiresAt: expiresIn ? issuedAt + expiresIn * 1000 : null,
        refreshToken,
        refreshTokenExpiresAt: refreshToken && refreshExpiresIn ? issuedAt + refreshExpiresIn * 1000 : null,
      },
    }
  }

  const errorCode = typeof payload.error === 'string' ? payload.error : ''
  const errorDesc = typeof payload.error_description === 'string' ? payload.error_description : undefined
  if (errorCode === 'authorization_pending') {
    return { status: 'pending', intervalSeconds: Math.max(minimumPollIntervalSeconds, auth.intervalSeconds) }
  }
  if (errorCode === 'slow_down') {
    const suggested = parseOptionalSeconds(payload.interval)
    const nextInterval = Math.max(minimumPollIntervalSeconds, suggested ?? (auth.intervalSeconds + 5))
    return { status: 'slow_down', intervalSeconds: nextInterval }
  }
  if (errorCode) return mapDeviceError(errorCode, errorDesc)
  return { status: 'error', code: `http_${response.status}`, message: `GitHub authorization did not complete (HTTP ${response.status}).` }
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Poll GitHub Device Flow until authorized, expired, denied, errored, or cancelled via `AbortSignal`.
 * Honors RFC 8628 `interval` and `slow_down` backoff strictly.
 */
export async function awaitGitHubDeviceToken(
  auth: GitHubDeviceAuthorization,
  options: GitHubOAuthFetchPorts & {
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
    onPoll?: (result: GitHubDevicePollResult) => void
  } = {},
): Promise<GitHubOAuthToken> {
  const now = options.now ?? (() => Date.now())
  const sleep = options.sleep ?? sleepWithAbort
  let intervalSeconds = Math.max(minimumPollIntervalSeconds, auth.intervalSeconds)

  while (true) {
    if (options.signal?.aborted) {
      throw options.signal.reason ?? new DOMException('GitHub sign-in was cancelled.', 'AbortError')
    }
    const remainingMs = auth.expiresAt - now()
    if (remainingMs <= 0) {
      throw new Error('The GitHub sign-in code expired. Start sign-in again to get a new code.')
    }
    await sleep(Math.min(intervalSeconds * 1000, remainingMs), options.signal)
    if (options.signal?.aborted) {
      throw options.signal.reason ?? new DOMException('GitHub sign-in was cancelled.', 'AbortError')
    }

    const result = await pollGitHubDeviceTokenOnce({ ...auth, intervalSeconds }, options)
    options.onPoll?.(result)

    if (result.status === 'authorized') return result.token
    if (result.status === 'pending') continue
    if (result.status === 'slow_down') {
      intervalSeconds = result.intervalSeconds
      continue
    }
    throw new Error(result.message)
  }
}

/**
 * Refresh an expiring GitHub App user access token using a refresh token (secretless flow).
 * Returns a fresh `GitHubOAuthToken` or throws a clear re-sign-in error when expired/revoked.
 */
export async function refreshGitHubOAuthToken(
  options: { clientId: string, refreshToken: string, scope?: string } & GitHubOAuthFetchPorts,
): Promise<GitHubOAuthToken> {
  const clientId = validateGitHubClientId(options.clientId)
  const refreshToken = (options.refreshToken ?? '').trim()
  if (!refreshToken) throw new Error('GitHub session expired. Sign in again to reconnect.')
  const fetcher = options.fetcher ?? fetch
  const now = options.now ?? (() => Date.now())

  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  })
  const response = await fetcher(githubAccessTokenEndpoint, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    signal: options.signal ?? AbortSignal.timeout(12_000),
  })
  const payload = await response.json().catch(() => null) as Record<string, unknown> | null
  const accessToken = typeof payload?.access_token === 'string' ? payload.access_token.trim() : ''
  if (!response.ok || !accessToken) {
    throw new Error('Your GitHub sign-in session expired. Sign in again in Settings.')
  }
  const issuedAt = now()
  const expiresIn = parseOptionalSeconds(payload?.expires_in)
  const refreshExpiresIn = parseOptionalSeconds(payload?.refresh_token_expires_in)
  const nextRefresh = typeof payload?.refresh_token === 'string' && payload.refresh_token.trim()
    ? payload.refresh_token.trim()
    : refreshToken
  return {
    accessToken,
    tokenType: typeof payload?.token_type === 'string' && payload.token_type.trim() ? payload.token_type.trim() : 'bearer',
    scope: typeof payload?.scope === 'string' ? payload.scope.trim() : (options.scope ?? ''),
    authMethod: 'oauth-device',
    clientId,
    issuedAt,
    expiresAt: expiresIn ? issuedAt + expiresIn * 1000 : null,
    refreshToken: nextRefresh,
    refreshTokenExpiresAt: refreshExpiresIn ? issuedAt + refreshExpiresIn * 1000 : null,
  }
}

/** Check whether an OAuth access token is expired (with a conservative 60s skew window). */
export function isGitHubTokenExpired(meta: Pick<GitHubKeychainMetadata, 'expiresAt'> | null | undefined, now = Date.now(), skewMs = defaultExpirySkewMs): boolean {
  if (!meta || meta.expiresAt === null || !Number.isFinite(meta.expiresAt)) return false
  return now + skewMs >= meta.expiresAt
}

/** Check whether a stored refresh token is still usable. */
export function canRefreshGitHubToken(meta: GitHubKeychainMetadata | null | undefined, now = Date.now(), skewMs = defaultExpirySkewMs): boolean {
  if (!meta || meta.authMethod !== 'oauth-device' || !meta.refreshToken || !meta.clientId) return false
  if (meta.refreshTokenExpiresAt !== null && now + skewMs >= meta.refreshTokenExpiresAt) return false
  return true
}

/** Serialize non-token metadata + optional refresh token strictly for macOS Keychain storage (never SQLite). */
export function serializeGitHubKeychainMetadata(meta: GitHubKeychainMetadata): string {
  return JSON.stringify({
    authMethod: meta.authMethod,
    scope: meta.scope,
    clientId: meta.clientId,
    issuedAt: meta.issuedAt,
    expiresAt: meta.expiresAt,
    refreshToken: meta.refreshToken,
    refreshTokenExpiresAt: meta.refreshTokenExpiresAt,
  })
}

/** Parse Keychain-stored OAuth metadata safely; falls back to null for legacy PAT-only entries. */
export function parseGitHubKeychainMetadata(raw: string | null | undefined): GitHubKeychainMetadata | null {
  if (!raw || !raw.trim()) return null
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const authMethod: GitHubAuthMethod = parsed.authMethod === 'oauth-device' ? 'oauth-device' : 'pat'
    return {
      authMethod,
      scope: typeof parsed.scope === 'string' ? parsed.scope : '',
      clientId: typeof parsed.clientId === 'string' ? parsed.clientId : '',
      issuedAt: typeof parsed.issuedAt === 'number' && Number.isFinite(parsed.issuedAt) ? parsed.issuedAt : 0,
      expiresAt: typeof parsed.expiresAt === 'number' && Number.isFinite(parsed.expiresAt) ? parsed.expiresAt : null,
      refreshToken: typeof parsed.refreshToken === 'string' && parsed.refreshToken.trim() ? parsed.refreshToken.trim() : null,
      refreshTokenExpiresAt: typeof parsed.refreshTokenExpiresAt === 'number' && Number.isFinite(parsed.refreshTokenExpiresAt) ? parsed.refreshTokenExpiresAt : null,
    }
  }
  catch {
    return null
  }
}
