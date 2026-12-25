import {
  defaultGitHubOAuthScopes,
  pollGitHubDeviceTokenOnce,
  refreshGitHubOAuthToken,
  startGitHubDeviceFlow,
  validateGitHubClientId,
} from '../../resources/functions/github-oauth'

const noStore = { 'cache-control': 'private, no-store' }

export interface GitHubOAuthApiPorts {
  defaultClientId?: () => string
  sandboxed?: () => boolean
  fetcher?: typeof fetch
  now?: () => number
}

function readConfiguredClientId(): string {
  const candidate = (process.env.SCOUT_GITHUB_OAUTH_CLIENT_ID ?? process.env.LAUNCHPAD_GITHUB_OAUTH_CLIENT_ID ?? '').trim()
  if (!candidate) return ''
  try {
    return validateGitHubClientId(candidate)
  }
  catch {
    return ''
  }
}

/**
 * Local loopback proxy for secretless GitHub Device Flow OAuth.
 *
 * Why a local backend proxy:
 * - `github.com/login/device/code` and `github.com/login/oauth/access_token` do not send browser CORS headers.
 * - Proxying through Scout's authenticated loopback helper uses standard outbound HTTPS only, which works identically
 *   in both Mac App Store (sandboxed) and Developer ID direct-download builds with zero embedded client secret.
 * - Tokens are returned only over loopback with `private, no-store` and stored exclusively in macOS Keychain by the app.
 */
export function createGitHubOAuthApi(ports: GitHubOAuthApiPorts = {}) {
  const getDefaultClientId = ports.defaultClientId ?? readConfiguredClientId
  const isSandboxed = ports.sandboxed ?? (() => Boolean(process.env.APP_SANDBOX_CONTAINER_ID))
  const fetcher = ports.fetcher ?? fetch
  const now = ports.now ?? (() => Date.now())

  return async (request: Request): Promise<Response | null> => {
    const { pathname } = new URL(request.url)

    if (pathname === '/api/github-oauth/config' && request.method === 'GET') {
      const clientId = getDefaultClientId()
      return Response.json({
        data: {
          configured: Boolean(clientId),
          clientId,
          flow: 'device',
          scopes: [...defaultGitHubOAuthScopes],
          sandboxCompatible: true,
          sandboxed: isSandboxed(),
          patFallbackAvailable: true,
        },
      }, { headers: noStore })
    }

    if (pathname === '/api/github-oauth/device-code' && request.method === 'POST') {
      let body: Record<string, unknown> = {}
      try {
        body = await request.json() as Record<string, unknown>
      }
      catch {
        return Response.json({ error: 'Expected a JSON object.' }, { status: 400, headers: noStore })
      }
      const clientId = typeof body.clientId === 'string' && body.clientId.trim()
        ? body.clientId.trim()
        : getDefaultClientId()
      if (!clientId) {
        return Response.json({ error: 'No GitHub OAuth client ID is configured. Enter a client ID or use a personal access token.' }, { status: 400, headers: noStore })
      }
      try {
        const scopes = Array.isArray(body.scopes)
          ? body.scopes.filter((s): s is string => typeof s === 'string')
          : typeof body.scope === 'string'
            ? body.scope
            : defaultGitHubOAuthScopes
        const auth = await startGitHubDeviceFlow({
          clientId,
          scopes,
          fetcher,
          now,
          signal: request.signal,
        })
        return Response.json({ data: auth }, { headers: noStore })
      }
      catch (reason) {
        return Response.json({ error: reason instanceof Error ? reason.message : 'Could not start GitHub sign-in.' }, { status: 400, headers: noStore })
      }
    }

    if (pathname === '/api/github-oauth/poll' && request.method === 'POST') {
      let body: Record<string, unknown>
      try {
        body = await request.json() as Record<string, unknown>
      }
      catch {
        return Response.json({ error: 'Expected a JSON object.' }, { status: 400, headers: noStore })
      }
      const clientId = typeof body.clientId === 'string' && body.clientId.trim()
        ? body.clientId.trim()
        : getDefaultClientId()
      const deviceCode = typeof body.deviceCode === 'string' ? body.deviceCode.trim() : ''
      const expiresAt = Number(body.expiresAt)
      const intervalSeconds = Number(body.intervalSeconds || 5)
      const scope = typeof body.scope === 'string' ? body.scope : defaultGitHubOAuthScopes.join(' ')
      if (!clientId || !deviceCode || !Number.isFinite(expiresAt)) {
        return Response.json({ error: 'Missing required GitHub device poll fields.' }, { status: 400, headers: noStore })
      }
      try {
        const outcome = await pollGitHubDeviceTokenOnce(
          { clientId, deviceCode, expiresAt, intervalSeconds, scope },
          { fetcher, now, signal: request.signal },
        )
        return Response.json({ data: outcome }, { headers: noStore })
      }
      catch (reason) {
        return Response.json({ error: reason instanceof Error ? reason.message : 'Could not poll GitHub sign-in.' }, { status: 502, headers: noStore })
      }
    }

    if (pathname === '/api/github-oauth/refresh' && request.method === 'POST') {
      let body: Record<string, unknown>
      try {
        body = await request.json() as Record<string, unknown>
      }
      catch {
        return Response.json({ error: 'Expected a JSON object.' }, { status: 400, headers: noStore })
      }
      const clientId = typeof body.clientId === 'string' && body.clientId.trim()
        ? body.clientId.trim()
        : getDefaultClientId()
      const refreshToken = typeof body.refreshToken === 'string' ? body.refreshToken.trim() : ''
      if (!clientId || !refreshToken) {
        return Response.json({ error: 'Missing client ID or refresh token.' }, { status: 400, headers: noStore })
      }
      try {
        const token = await refreshGitHubOAuthToken({
          clientId,
          refreshToken,
          scope: typeof body.scope === 'string' ? body.scope : '',
          fetcher,
          now,
          signal: request.signal,
        })
        return Response.json({ data: token }, { headers: noStore })
      }
      catch (reason) {
        return Response.json({ error: reason instanceof Error ? reason.message : 'Could not refresh GitHub session.' }, { status: 401, headers: noStore })
      }
    }

    return null
  }
}
