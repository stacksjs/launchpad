import { existsSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const defaultOrigin = 'https://scout.stacksjs.com'
const defaultSiteDir = 'dist/site'
const cloudflareBatchLimit = 30
const purgeableExtensions = new Set(['.html', '.css', '.xml', '.json', '.txt'])
const hashedPathPattern = /^_stx\/|\.stx-[a-f0-9]{8,}\./i

function walkFiles(dir: string, root: string, out: string[]): void {
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      walkFiles(full, root, out)
      continue
    }
    if (!entry.isFile()) continue
    const rel = relative(root, full).split(sep).join('/')
    if (hashedPathPattern.test(rel)) continue
    out.push(rel)
  }
}

/**
 * Collect every unhashed public URL from `dist/site` (HTML pages, directory routes,
 * stylesheets, feeds, sitemaps, and robots.txt) for surgical Cloudflare edge purging.
 */
export function collectPurgeUrls(siteDir = defaultSiteDir, origin = defaultOrigin): string[] {
  const base = origin.replace(/\/+$/, '')
  const urls = new Set<string>([
    `${base}/`,
    `${base}/index.html`,
    `${base}/blog`,
    `${base}/blog/`,
    `${base}/assets/styles/home.css`,
    `${base}/assets/styles/marketing.css`,
    `${base}/assets/styles/blog.css`,
    `${base}/robots.txt`,
    `${base}/sitemap.xml`,
    `${base}/blog/feed.xml`,
    `${base}/blog/feed.json`,
    `${base}/blog/sitemap.xml`,
  ])

  const files: string[] = []
  walkFiles(siteDir, siteDir, files)
  for (const rel of files) {
    const dot = rel.lastIndexOf('.')
    const ext = dot >= 0 ? rel.slice(dot).toLowerCase() : ''
    if (!purgeableExtensions.has(ext) && rel !== 'social/og.jpg') continue

    urls.add(`${base}/${rel}`)
    if (rel === 'index.html') {
      urls.add(`${base}/`)
    }
    else if (rel.endsWith('/index.html')) {
      const dirPath = rel.slice(0, -'/index.html'.length)
      urls.add(`${base}/${dirPath}`)
      urls.add(`${base}/${dirPath}/`)
    }
  }

  return [...urls].sort()
}

export interface PurgeCacheOptions {
  apiToken: string
  domain?: string
  origin?: string
  siteDir?: string
  zoneId?: string
  fetcher?: typeof fetch
}

export interface PurgeCacheResult {
  zoneId: string
  purgedCount: number
  batches: number
}

function candidateZoneNames(hostname: string): string[] {
  const parts = hostname.replace(/\.$/, '').split('.').filter(Boolean)
  const names: string[] = []
  for (let i = 0; i <= parts.length - 2; i++) {
    names.push(parts.slice(i).join('.'))
  }
  return names
}

async function resolveZoneId(domain: string, apiToken: string, fetcher: typeof fetch): Promise<string> {
  const headers = {
    authorization: `Bearer ${apiToken}`,
    'content-type': 'application/json',
  }
  for (const candidate of candidateZoneNames(domain)) {
    const response = await fetcher(`https://api.cloudflare.com/client/v4/zones?name=${encodeURIComponent(candidate)}`, { headers })
    const payload = await response.json().catch(() => null) as { success?: boolean, result?: Array<{ id?: string }> } | null
    const id = payload?.success && Array.isArray(payload.result) ? payload.result[0]?.id : ''
    if (id) return id
  }
  throw new Error(`Could not resolve Cloudflare zone ID for ${domain}.`)
}

/**
 * Surgically purge `scout.stacksjs.com` URLs in Cloudflare using the `files` API
 * (works on all Cloudflare plans without flushing unrelated sibling subdomains).
 */
export async function purgeCloudflareCache(options: PurgeCacheOptions): Promise<PurgeCacheResult> {
  const token = (options.apiToken ?? '').trim()
  if (!token) throw new Error('CLOUDFLARE_API_TOKEN is required to purge edge cache.')

  const origin = (options.origin ?? defaultOrigin).replace(/\/+$/, '')
  const domain = options.domain ?? new URL(origin).hostname
  const fetcher = options.fetcher ?? fetch
  const urls = collectPurgeUrls(options.siteDir ?? defaultSiteDir, origin)
  const zoneId = options.zoneId?.trim() || await resolveZoneId(domain, token, fetcher)

  let batches = 0
  for (let i = 0; i < urls.length; i += cloudflareBatchLimit) {
    const chunk = urls.slice(i, i + cloudflareBatchLimit)
    const response = await fetcher(`https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zoneId)}/purge_cache`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ files: chunk }),
    })
    const payload = await response.json().catch(() => null) as { success?: boolean, errors?: Array<{ message?: string }> } | null
    if (!response.ok || !payload?.success) {
      const detail = payload?.errors?.map(err => err.message).filter(Boolean).join('; ') || `HTTP ${response.status}`
      throw new Error(`Cloudflare cache purge failed: ${detail}`)
    }
    batches++
  }

  return { zoneId, purgedCount: urls.length, batches }
}

if (import.meta.main) {
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN ?? '').trim()
  if (!apiToken) {
    console.error('CLOUDFLARE_API_TOKEN is not set; cannot purge Cloudflare cache.')
    process.exit(1)
  }
  const result = await purgeCloudflareCache({
    apiToken,
    zoneId: process.env.CLOUDFLARE_ZONE_ID,
    origin: process.env.SCOUT_SITE_ORIGIN || defaultOrigin,
    siteDir: process.argv[2] || defaultSiteDir,
  })
  console.log(`Purged ${result.purgedCount} URLs for scout.stacksjs.com across ${result.batches} batch(es) (zone ${result.zoneId}).`)
}
