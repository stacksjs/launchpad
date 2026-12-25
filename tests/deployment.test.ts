import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { tsCloud } from '../config/cloud'
import { collectPurgeUrls, purgeCloudflareCache } from '../scripts/purge-site-cache'

test('Scout owns both public routes and attaches to the shared host', () => {
  expect(tsCloud.project.slug).toBe('launchpad')
  expect(tsCloud.cloud?.attachTo).toBe('stacks')
  expect(tsCloud.sites?.website?.domain).toBe('scout.stacksjs.com')
  expect(tsCloud.sites?.website?.path).toBe('/')
  expect(tsCloud.sites?.api?.domain).toBe('scout.stacksjs.com')
  expect(tsCloud.sites?.api?.path).toBe('/api')
  expect(tsCloud.sites?.api?.root).toBe('.')
  expect(tsCloud.sites?.legacy).toEqual({ domain: 'launchpad.stacksjs.com', redirect: { to: 'https://scout.stacksjs.com', status: 308 } })
})

test('Scout deploys from its own main workflow with a dedicated web key and Cloudflare cache purge', () => {
  const workflow = Bun.YAML.parse(readFileSync(new URL('../.github/workflows/native.yml', import.meta.url), 'utf8')) as any
  const job = workflow.jobs['deploy-website']
  expect(job.needs).toEqual(['website', 'subscriptions', 'browser'])
  expect(job.environment.name).toBe('website-production')
  expect(job.environment.url).toBe('https://scout.stacksjs.com')
  expect(job.if).toContain("github.ref == 'refs/heads/main'")
  const deploy = job.steps.find((step: any) => step.name === 'Attach and deploy Scout with native Stacks')
  expect(deploy.run).toBe('bun run deploy:website')
  expect(deploy.env.DOTENV_PRIVATE_KEY_WEB).toBe('${{ secrets.DOTENV_PRIVATE_KEY_WEB }}')
  const purge = job.steps.find((step: any) => step.name === 'Purge Cloudflare edge cache for scout.stacksjs.com')
  expect(purge.run).toBe('bun scripts/purge-site-cache.ts dist/site')
  expect(purge.env.CLOUDFLARE_API_TOKEN).toBe('${{ secrets.CLOUDFLARE_API_TOKEN }}')
  const verify = job.steps.find((step: any) => step.name === 'Verify the owned website and service')
  expect(verify.run).toContain('data-home-bento=\\"true\\"')
})

test('Cloudflare purge script collects unhashed routes, skips hashed _stx assets, resolves parent zone, and chunks batches at 30 URLs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'scout-site-purge-'))
  try {
    mkdirSync(join(dir, '_stx'), { recursive: true })
    mkdirSync(join(dir, 'blog', 'introducing-scout'), { recursive: true })
    mkdirSync(join(dir, 'assets', 'styles'), { recursive: true })
    writeFileSync(join(dir, 'index.html'), '<html></html>')
    writeFileSync(join(dir, '_stx', 'css.abcdef12.css'), 'body{}')
    writeFileSync(join(dir, 'assets', 'styles', 'home.css'), 'body{}')
    writeFileSync(join(dir, 'blog', 'index.html'), '<html></html>')
    writeFileSync(join(dir, 'blog', 'introducing-scout', 'index.html'), '<html></html>')
    for (let i = 0; i < 25; i++) {
      mkdirSync(join(dir, 'blog', `post-${i}`), { recursive: true })
      writeFileSync(join(dir, 'blog', `post-${i}`, 'index.html'), '<html></html>')
    }

    const urls = collectPurgeUrls(dir, 'https://scout.stacksjs.com')
    expect(urls).toContain('https://scout.stacksjs.com/')
    expect(urls).toContain('https://scout.stacksjs.com/blog/introducing-scout')
    expect(urls).toContain('https://scout.stacksjs.com/blog/introducing-scout/')
    expect(urls).toContain('https://scout.stacksjs.com/assets/styles/home.css')
    expect(urls.some(url => url.includes('/_stx/'))).toBe(false)
    expect(urls.length).toBeGreaterThan(30)

    const lookedUpZones: string[] = []
    const purgedBatches: string[][] = []
    const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/zones?name=')) {
        const name = new URL(url).searchParams.get('name') || ''
        lookedUpZones.push(name)
        return new Response(JSON.stringify({
          success: true,
          result: name === 'stacksjs.com' ? [{ id: 'zone_stacks_123' }] : [],
        }), { headers: { 'content-type': 'application/json' } })
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as { files: string[] }
      purgedBatches.push(body.files)
      return new Response(JSON.stringify({ success: true, result: { id: 'zone_stacks_123' } }), {
        headers: { 'content-type': 'application/json' },
      })
    }) as unknown as typeof fetch

    const result = await purgeCloudflareCache({
      apiToken: 'cf_test_token',
      siteDir: dir,
      origin: 'https://scout.stacksjs.com',
      fetcher,
    })

    expect(lookedUpZones).toEqual(['scout.stacksjs.com', 'stacksjs.com'])
    expect(result.zoneId).toBe('zone_stacks_123')
    expect(result.purgedCount).toBe(urls.length)
    expect(result.batches).toBe(Math.ceil(urls.length / 30))
    for (const batch of purgedBatches) expect(batch.length).toBeLessThanOrEqual(30)
  }
  finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
