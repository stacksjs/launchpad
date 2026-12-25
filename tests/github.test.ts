import { expect, test } from 'bun:test'
import {
  connectGitHub,
  connectGitHubOAuth,
  disconnectGitHub,
  filterNotifications,
  githubAuthState,
  githubResults,
  githubWebUrl,
  issueSearchQuery,
  restoreGitHub,
} from '../resources/functions/github'
import type { GitHubKeychainLike } from '../resources/functions/github'

test('GitHub notification API links open the matching issue or pull request on GitHub', () => {
  expect(githubWebUrl('https://api.github.com/repos/stacksjs/launchpad/pulls/12', '')).toBe('https://github.com/stacksjs/launchpad/pull/12')
  expect(githubWebUrl('', 'https://github.com/stacksjs/launchpad')).toBe('https://github.com/stacksjs/launchpad')
  expect(() => githubWebUrl('https://example.com/private', '')).toThrow('unsupported destination')
  expect(() => githubWebUrl('http://github.com/stacksjs/launchpad', '')).toThrow('unsupported destination')
})

test('superseded GitHub searches cancel the underlying HTTP request', async () => {
  const fetcher = globalThis.fetch
  const controller = new AbortController()
  let received: AbortSignal | undefined
  let started: () => void = () => {}
  const requested = new Promise<void>((resolve) => { started = resolve })
  globalThis.fetch = (async (_input, init) => {
    received = init?.signal as AbortSignal
    started()
    return await new Promise<Response>((_resolve, reject) => {
      if (received!.aborted) { reject(received!.reason); return }
      received!.addEventListener('abort', () => reject(received!.reason), { once: true })
    })
  }) as typeof fetch
  try {
    const pending = githubResults('repositories', 'launchpad', '', '', controller.signal)
    const failure = pending.catch(error => error)
    await requested
    controller.abort()
    expect((await failure).name).toBe('AbortError')
    expect(received?.aborted).toBe(true)
  }
  finally { globalThis.fetch = fetcher }
})

test('API links only map known resources and never rewrite a repository that is named pulls', () => {
  expect(githubWebUrl('https://api.github.com/repos/stacksjs/pulls/pulls/3', '')).toBe('https://github.com/stacksjs/pulls/pull/3')
  expect(githubWebUrl('https://api.github.com/repos/stacksjs/launchpad/issues/7', '')).toBe('https://github.com/stacksjs/launchpad/issues/7')
  expect(githubWebUrl('https://api.github.com/repos/stacksjs/launchpad/commits/abc123', '')).toBe('https://github.com/stacksjs/launchpad/commit/abc123')
  expect(githubWebUrl('https://api.github.com/repos/stacksjs/launchpad/releases/9', 'https://github.com/stacksjs/launchpad')).toBe('https://github.com/stacksjs/launchpad')
  expect(() => githubWebUrl('https://api.github.com/repos/stacksjs/launchpad/releases/9', '')).toThrow('unsupported destination')
})

test('notification search ignores surrounding whitespace and case', () => {
  const notification = (title: string, repository: string) => ({ subject: { title }, repository: { full_name: repository } })
  const items = [notification('Fix search', 'stacksjs/launchpad'), notification('Add docs', 'stacksjs/other')]
  expect(filterNotifications(items, ' FIX ')).toEqual([items[0]!])
  expect(filterNotifications(items, 'stacksjs/other')).toEqual([items[1]!])
  expect(filterNotifications(items, '')).toHaveLength(2)
})

test('issue searches never contain empty qualifiers or stray spaces', () => {
  expect(issueSearchQuery('', '', '')).toBe('is:open')
  expect(issueSearchQuery('stacksjs/launchpad', 'assignee:chris', ' bug ')).toBe('repo:stacksjs/launchpad is:open assignee:chris bug')
  expect(issueSearchQuery('', '', 'is:closed bug')).toBe('is:closed bug')
  expect(issueSearchQuery('stacksjs/launchpad', '', 'state:closed crash')).toBe('repo:stacksjs/launchpad state:closed crash')
})

test('repository results format star counts alongside descriptions and skip invalid links safely', async () => {
  const fetcher = globalThis.fetch
  globalThis.fetch = (async () => new Response(JSON.stringify({
    items: [
      { id: 1, full_name: 'stacksjs/launchpad', description: 'Mac launcher', stargazers_count: 1250, html_url: 'https://github.com/stacksjs/launchpad' },
      { id: 2, full_name: 'evil/repo', description: 'Bad link', stargazers_count: 5, html_url: 'https://evil.example/repo' },
    ],
  }), { headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch
  try {
    const rows = await githubResults('repositories', 'launchpad', '')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ title: 'stacksjs/launchpad', subtitle: '1.3k ★ · Mac launcher', detail: 'https://github.com/stacksjs/launchpad' })
  }
  finally { globalThis.fetch = fetcher }
})

function memoryKeychain(): { store: GitHubKeychainLike, entries: Map<string, string> } {
  const entries = new Map<string, string>()
  return {
    entries,
    store: {
      get: async (svc, acct) => entries.get(`${svc}:${acct}`) ?? null,
      set: async (svc, acct, val) => { entries.set(`${svc}:${acct}`, val) },
      delete: async (svc, acct) => { entries.delete(`${svc}:${acct}`) },
    },
  }
}

test('OAuth onboarding stores secrets solely in Keychain, refreshes expired sessions, preserves PAT fallback, and clears both keys on disconnect', async () => {
  const { store, entries } = memoryKeychain()
  const now = 1_700_000_000_000
  const viewerFor = async (opts?: { token?: string }) => ({ login: opts?.token === 'ghu_refreshed' ? 'octocat-refreshed' : 'octocat' })

  // 1. Connect via Device Flow OAuth.
  const viewer = await connectGitHubOAuth(
    {
      accessToken: 'ghu_initial',
      tokenType: 'bearer',
      scope: 'read:user repo notifications',
      authMethod: 'oauth-device',
      clientId: 'Ov23liScoutId',
      issuedAt: now,
      expiresAt: now + 3600_000,
      refreshToken: 'ghr_initial',
      refreshTokenExpiresAt: now + 86_400_000,
    },
    { keychain: store, fetchViewer: viewerFor as never },
  )
  expect(viewer.login).toBe('octocat')
  expect(entries.get('com.stacksjs.launchpad.github:token')).toBe('ghu_initial')
  expect(entries.has('com.stacksjs.launchpad.github:oauth_meta')).toBe(true)
  expect(githubAuthState()).toMatchObject({ connected: true, authMethod: 'oauth-device', scope: 'read:user repo notifications' })

  // 2. Restore after expiry triggers refresh and atomically rotates Keychain token + metadata.
  let refreshCalls = 0
  const restored = await restoreGitHub({
    keychain: store,
    now: () => now + 3600_000,
    fetchViewer: viewerFor as never,
    refreshOAuth: async () => {
      refreshCalls++
      return {
        accessToken: 'ghu_refreshed',
        tokenType: 'bearer',
        scope: 'read:user repo notifications',
        authMethod: 'oauth-device',
        clientId: 'Ov23liScoutId',
        issuedAt: now + 3600_000,
        expiresAt: now + 7200_000,
        refreshToken: 'ghr_rotated',
        refreshTokenExpiresAt: now + 172_800_000,
      }
    },
  })
  expect(refreshCalls).toBe(1)
  expect(restored?.login).toBe('octocat-refreshed')
  expect(entries.get('com.stacksjs.launchpad.github:token')).toBe('ghu_refreshed')

  // 3. Expired OAuth session with expired refresh token fails cleanly without hanging.
  await expect(restoreGitHub({
    keychain: store,
    now: () => now + 200_000_000,
    fetchViewer: viewerFor as never,
  })).rejects.toThrow('GitHub OAuth session expired')

  // 4. PAT fallback still connects cleanly and replaces OAuth metadata in Keychain.
  const patViewer = await connectGitHub('ghp_manual_fallback', {
    keychain: store,
    now: () => now,
    fetchViewer: viewerFor as never,
  })
  expect(patViewer.login).toBe('octocat')
  expect(githubAuthState()).toMatchObject({ connected: true, authMethod: 'pat' })

  // 5. Disconnect deletes both token and oauth_meta from Keychain.
  await disconnectGitHub({ keychain: store })
  expect(entries.size).toBe(0)
  expect(githubAuthState()).toMatchObject({ connected: false, authMethod: null })
})
