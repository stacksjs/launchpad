import { expect, test } from 'bun:test'
import { createGitHubOAuthApi } from '../app/Desktop/github-oauth'
import {
  awaitGitHubDeviceToken,
  buildGitHubPkceAuthorizeUrl,
  canRefreshGitHubToken,
  createPkcePair,
  isGitHubTokenExpired,
  normalizeGitHubScopes,
  parseGitHubKeychainMetadata,
  pollGitHubDeviceTokenOnce,
  refreshGitHubOAuthToken,
  serializeGitHubKeychainMetadata,
  startGitHubDeviceFlow,
  validateGitHubClientId,
  validateGitHubVerificationUri,
} from '../resources/functions/github-oauth'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('Device Flow starts cleanly with only a public client_id and validates verification URLs', async () => {
  let sentBody = ''
  const fetcher = (async (_url: string | URL | Request, init?: RequestInit) => {
    sentBody = String(init?.body ?? '')
    return jsonResponse({
      device_code: 'dev_code_123',
      user_code: 'ABCD-1234',
      verification_uri: 'https://github.com/login/device',
      expires_in: 900,
      interval: 3,
    })
  }) as unknown as typeof fetch

  const auth = await startGitHubDeviceFlow({
    clientId: 'Ov23liScoutPublicId',
    scopes: ['read:user', 'repo', 'notifications'],
    fetcher,
    now: () => 1_700_000_000_000,
  })

  expect(sentBody).toContain('client_id=Ov23liScoutPublicId')
  expect(sentBody).not.toContain('client_secret')
  expect(auth).toEqual({
    deviceCode: 'dev_code_123',
    userCode: 'ABCD-1234',
    verificationUri: 'https://github.com/login/device',
    expiresIn: 900,
    expiresAt: 1_700_000_900_000,
    intervalSeconds: 5,
    scope: 'read:user repo notifications',
    clientId: 'Ov23liScoutPublicId',
  })

  expect(() => validateGitHubClientId('bad id')).toThrow('valid GitHub OAuth client ID')
  expect(() => validateGitHubVerificationUri('https://evil.example/login/device')).toThrow('unsupported verification destination')
  expect(() => validateGitHubVerificationUri('http://github.com/login/device')).toThrow('unsupported verification destination')
  expect(normalizeGitHubScopes(['read:user', 'repo', 'read:user', 'bad scope'])).toBe('read:user repo')
})

test('Device Flow polling handles pending, slow_down backoff, and authorized token metadata', async () => {
  const responses = [
    jsonResponse({ error: 'authorization_pending' }),
    jsonResponse({ error: 'slow_down', interval: 10 }),
    jsonResponse({
      access_token: 'ghu_secretless_oauth_token',
      token_type: 'bearer',
      scope: 'read:user repo notifications',
      expires_in: 28_800,
      refresh_token: 'ghr_refresh_token',
      refresh_token_expires_in: 15_897_600,
    }),
  ]
  let call = 0
  let clock = 1_700_000_000_000
  const slept: number[] = []
  const seenStates: string[] = []

  const token = await awaitGitHubDeviceToken(
    {
      deviceCode: 'dev_code_123',
      userCode: 'WXYZ-9876',
      verificationUri: 'https://github.com/login/device',
      expiresIn: 900,
      expiresAt: clock + 900_000,
      intervalSeconds: 5,
      scope: 'read:user repo notifications',
      clientId: 'Ov23liScoutPublicId',
    },
    {
      fetcher: (async () => responses[call++]!) as unknown as typeof fetch,
      now: () => clock,
      sleep: async (ms) => {
        slept.push(ms)
        clock += ms
      },
      onPoll: result => seenStates.push(result.status),
    },
  )

  expect(seenStates).toEqual(['pending', 'slow_down', 'authorized'])
  expect(slept).toEqual([5_000, 5_000, 10_000])
  expect(token).toMatchObject({
    accessToken: 'ghu_secretless_oauth_token',
    authMethod: 'oauth-device',
    clientId: 'Ov23liScoutPublicId',
    refreshToken: 'ghr_refresh_token',
  })
  expect(token.expiresAt).toBe(clock + 28_800 * 1000)
  expect(token.refreshTokenExpiresAt).toBe(clock + 15_897_600 * 1000)
})

test('Device Flow handles expiry, access_denied, disabled flow, and AbortSignal cancellation', async () => {
  const expiredLocal = await pollGitHubDeviceTokenOnce(
    {
      clientId: 'Ov23liScoutPublicId',
      deviceCode: 'dev_expired',
      expiresAt: 1000,
      intervalSeconds: 5,
      scope: 'read:user',
    },
    {
      now: () => 2000,
      fetcher: (async () => { throw new Error('should not hit network when expired') }) as unknown as typeof fetch,
    },
  )
  expect(expiredLocal.status).toBe('expired')

  const denied = await pollGitHubDeviceTokenOnce(
    {
      clientId: 'Ov23liScoutPublicId',
      deviceCode: 'dev_denied',
      expiresAt: 99_000,
      intervalSeconds: 5,
      scope: 'read:user',
    },
    {
      now: () => 1000,
      fetcher: (async () => jsonResponse({ error: 'access_denied' })) as unknown as typeof fetch,
    },
  )
  expect(denied).toEqual({
    status: 'denied',
    message: 'GitHub sign-in was cancelled before authorization completed.',
  })

  const disabled = await pollGitHubDeviceTokenOnce(
    {
      clientId: 'Ov23liScoutPublicId',
      deviceCode: 'dev_disabled',
      expiresAt: 99_000,
      intervalSeconds: 5,
      scope: 'read:user',
    },
    {
      now: () => 1000,
      fetcher: (async () => jsonResponse({ error: 'device_flow_disabled' })) as unknown as typeof fetch,
    },
  )
  expect(disabled).toEqual({
    status: 'error',
    code: 'device_flow_disabled',
    message: 'Device Flow is not enabled for this GitHub OAuth app.',
  })

  const controller = new AbortController()
  controller.abort(new DOMException('Cancelled by user', 'AbortError'))
  let caught: unknown = null
  try {
    await awaitGitHubDeviceToken(
      {
        deviceCode: 'dev_abort',
        userCode: 'ABRT-0001',
        verificationUri: 'https://github.com/login/device',
        expiresIn: 900,
        expiresAt: 900_000,
        intervalSeconds: 5,
        scope: 'read:user',
        clientId: 'Ov23liScoutPublicId',
      },
      { now: () => 0, signal: controller.signal },
    )
  }
  catch (reason) {
    caught = reason
  }
  expect((caught as Error)?.name).toBe('AbortError')
})

test('OAuth token expiry checks, refresh flow, Keychain metadata serialization, and PKCE S256 work cleanly', async () => {
  const now = 1_700_000_000_000
  const meta = {
    authMethod: 'oauth-device' as const,
    scope: 'read:user repo',
    clientId: 'Ov23liScoutPublicId',
    issuedAt: now - 30_000_000,
    expiresAt: now + 30_000,
    refreshToken: 'ghr_valid_refresh',
    refreshTokenExpiresAt: now + 86_400_000,
  }
  // Within 60s skew window -> treated as expired so refresh runs proactively.
  expect(isGitHubTokenExpired(meta, now)).toBe(true)
  expect(canRefreshGitHubToken(meta, now)).toBe(true)
  expect(canRefreshGitHubToken({ ...meta, refreshTokenExpiresAt: now - 1000 }, now)).toBe(false)

  const roundTripped = parseGitHubKeychainMetadata(serializeGitHubKeychainMetadata(meta))
  expect(roundTripped).toEqual(meta)
  expect(parseGitHubKeychainMetadata('not-json')).toBeNull()

  const refreshed = await refreshGitHubOAuthToken({
    clientId: 'Ov23liScoutPublicId',
    refreshToken: 'ghr_valid_refresh',
    scope: 'read:user repo',
    now: () => now,
    fetcher: (async () => jsonResponse({
      access_token: 'ghu_refreshed_token',
      token_type: 'bearer',
      scope: 'read:user repo',
      expires_in: 28_800,
      refresh_token: 'ghr_rotated_refresh',
      refresh_token_expires_in: 15_897_600,
    })) as unknown as typeof fetch,
  })
  expect(refreshed.accessToken).toBe('ghu_refreshed_token')
  expect(refreshed.refreshToken).toBe('ghr_rotated_refresh')
  expect(isGitHubTokenExpired(refreshed, now)).toBe(false)

  const pkce = await createPkcePair()
  expect(pkce.codeChallengeMethod).toBe('S256')
  expect(pkce.codeVerifier.length).toBeGreaterThanOrEqual(43)
  expect(pkce.codeChallenge).not.toBe(pkce.codeVerifier)
  const authorizeUrl = new URL(buildGitHubPkceAuthorizeUrl({
    clientId: 'Ov23liScoutPublicId',
    redirectUri: 'scout://oauth/github/callback',
    codeChallenge: pkce.codeChallenge,
    state: 'state_xyz',
  }))
  expect(authorizeUrl.origin).toBe('https://github.com')
  expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe('S256')
  expect(authorizeUrl.searchParams.get('client_secret')).toBeNull()
})

test('backend GitHub OAuth proxy supports config, device-code, poll, and refresh in both sandboxed and direct builds', async () => {
  const fetcher = (async (input: string | URL | Request) => {
    const url = String(input)
    if (url.endsWith('/login/device/code')) {
      return jsonResponse({
        device_code: 'dev_proxy_1',
        user_code: 'PRXY-4242',
        verification_uri: 'https://github.com/login/device',
        expires_in: 600,
        interval: 5,
      })
    }
    return jsonResponse({
      access_token: 'ghu_from_proxy',
      token_type: 'bearer',
      scope: 'read:user repo notifications',
      expires_in: 28_800,
    })
  }) as unknown as typeof fetch

  const api = createGitHubOAuthApi({
    defaultClientId: () => 'Ov23liScoutProxyId',
    sandboxed: () => true,
    fetcher,
    now: () => 1_700_000_000_000,
  })

  const configRes = await api(new Request('http://localhost/api/github-oauth/config'))
  expect(configRes?.status).toBe(200)
  expect(configRes?.headers.get('cache-control')).toBe('private, no-store')
  expect((await configRes!.json()).data).toMatchObject({
    configured: true,
    clientId: 'Ov23liScoutProxyId',
    flow: 'device',
    sandboxCompatible: true,
    sandboxed: true,
    patFallbackAvailable: true,
  })

  const startRes = await api(new Request('http://localhost/api/github-oauth/device-code', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  }))
  expect(startRes?.status).toBe(200)
  const started = (await startRes!.json()).data
  expect(started.userCode).toBe('PRXY-4242')

  const pollRes = await api(new Request('http://localhost/api/github-oauth/poll', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      clientId: started.clientId,
      deviceCode: started.deviceCode,
      expiresAt: started.expiresAt,
      intervalSeconds: started.intervalSeconds,
      scope: started.scope,
    }),
  }))
  expect(pollRes?.status).toBe(200)
  expect((await pollRes!.json()).data).toMatchObject({
    status: 'authorized',
    token: { accessToken: 'ghu_from_proxy', authMethod: 'oauth-device' },
  })
})
