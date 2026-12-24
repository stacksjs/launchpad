import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { blogSitemapPaths, buildBlog } from '@stacksjs/actions/blog'
import { loadPosts } from '@stacksjs/cms/blog'
import appConfig from '../config/app'
import blogConfig from '../config/blog'

function htmlFiles(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const info = statSync(full)
    if (info.isDirectory()) found.push(...htmlFiles(full))
    else if (entry.endsWith('.html')) found.push(full)
  }
  return found
}

function escapeHtml(value: string): string {
  return String(value).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
}

function escapeXml(value: string): string {
  return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&apos;' }[c]!))
}

function escapeCdata(value: string): string {
  return String(value).replaceAll(']]>', ']]]]><![CDATA[>')
}

function splitFrontmatter(raw: string): { frontmatter: Record<string, any>, body: string } {
  const normalized = raw.replace(/\r\n/g, '\n')
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized)
  if (!match) return { frontmatter: {}, body: normalized }
  let parsed: unknown
  try { parsed = Bun.YAML.parse(match[1] ?? '') }
  catch { parsed = null }
  return {
    frontmatter: parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, any> : {},
    body: normalized.slice(match[0].length),
  }
}

function absolutizeRelativeUrls(html: string, origin: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '')
  return html.replace(/\b(src|href)="(\/[^"]*)"/g, (_, attr: string, path: string) => `${attr}="${cleanOrigin}${path}"`)
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

function normalizeTags(fm: Record<string, any>): string[] {
  const seen = new Set<string>()
  const tags: string[] = []
  const add = (value: unknown) => {
    const clean = String(value ?? '').trim()
    if (!clean) return
    const key = clean.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    tags.push(clean)
  }
  if (Array.isArray(fm.tags)) fm.tags.forEach(add)
  else if (typeof fm.tags === 'string') fm.tags.split(',').forEach(add)
  if (typeof fm.category === 'string') add(fm.category)
  return tags
}

function imageMimeType(url: string): string {
  const clean = url.split(/[?#]/)[0]?.toLowerCase() || ''
  if (clean.endsWith('.png')) return 'image/png'
  if (clean.endsWith('.webp')) return 'image/webp'
  if (clean.endsWith('.svg')) return 'image/svg+xml'
  return 'image/jpeg'
}

/**
 * Older published BunPress builds put the current page title into `.BPNavBarTitle`
 * and render docs-only search and theme buttons. Normalize the emitted blog HTML so
 * local and CI builds share the exact Scout navbar, a single theme switcher, and
 * RSS + JSON Feed auto-discovery links in `<head>`.
 */
function polishBlogHtml(outDir: string, baseUrl: string): void {
  const origin = baseUrl.replace(/\/+$/, '')
  const brand = '<a href="/" class="BPNavBarTitle" aria-label="Scout home"><img src="/images/scout.svg" width="34" height="34" alt="" class="BPNavBarTitle-logo"><span class="BPNavBarTitle-text">Scout</span></a>'
  const iconLinks = [
    '  <link rel="icon" href="/images/scout.svg" type="image/svg+xml" sizes="any">',
    '  <link rel="icon" href="/images/scout.png" type="image/png">',
  ].join('\n')
  const rssLink = `  <link rel="alternate" type="application/rss+xml" title="${escapeHtml(blogConfig.title)}" href="${escapeHtml(`${origin}/blog/feed.xml`)}">`
  const jsonLink = `  <link rel="alternate" type="application/feed+json" title="${escapeHtml(blogConfig.title)} (JSON)" href="${escapeHtml(`${origin}/blog/feed.json`)}">`
  for (const file of htmlFiles(outDir)) {
    const source = readFileSync(file, 'utf8')
    let seenViewport = false
    let updated = source
      .replace(/<a href="\/" class="BPNavBarTitle">[\s\S]*?<\/a>/, brand)
      .replace(/<button class="BPNavBarSearch"[\s\S]*?<\/button>/, '')
      .replace(/<div class="BPSocialLinks">[\s\S]*?<\/div>\s*(?=<button class="BPNavToggle")/, '')
      .replace(/<!-- Search overlay -->[\s\S]*?<div class="BPSearch"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/, '')
      .replace(/[ \t]*<link rel="preconnect" href="https:\/\/fonts\.(?:googleapis|gstatic)\.com"[^>]*>\n?/g, '')
      .replace(/[ \t]*<link href="https:\/\/fonts\.googleapis\.com\/css2\?[^"]*" rel="stylesheet">\n?/g, '')
      .replace(/[ \t]*<meta name="viewport"[^>]*>\n?/g, (match) => {
        if (seenViewport) return ''
        seenViewport = true
        return match
      })
    const missingLinks = [
      updated.includes('rel="icon"') ? '' : iconLinks,
      updated.includes('application/rss+xml') ? '' : rssLink,
      updated.includes('application/feed+json') ? '' : jsonLink,
    ].filter(Boolean).join('\n')
    if (missingLinks && updated.includes('</head>')) {
      updated = updated.replace('</head>', `${missingLinks}\n</head>`)
    }
    if (updated !== source) writeFileSync(file, updated, 'utf8')
  }
}

function writeRichFeeds(outDir: string, baseUrl: string): void {
  const origin = baseUrl.replace(/\/+$/, '')
  const contentDir = join(process.cwd(), 'content/blog')
  const posts = loadPosts({ dir: contentDir }).slice(0, 50).map((post) => {
    const file = join(contentDir, `${post.slug}.md`)
    const parsed = existsSync(file) ? splitFrontmatter(readFileSync(file, 'utf8')) : { frontmatter: {}, body: '' }
    const fm = { ...post.frontmatter, ...parsed.frontmatter }
    const url = `${origin}/blog/${post.slug}`
    const contentHtml = absolutizeRelativeUrls(Bun.markdown.html(parsed.body), origin)
    const contentText = stripTags(contentHtml)
    const rawImage = typeof fm.image === 'string' ? fm.image.trim() : ''
    const image = rawImage ? (rawImage.startsWith('http') ? rawImage : `${origin}${rawImage.startsWith('/') ? '' : '/'}${rawImage}`) : null
    const dateObj = fm.date ? new Date(String(fm.date)) : null
    const validDate = dateObj && !Number.isNaN(dateObj.getTime()) ? dateObj : null
    return {
      url,
      title: String(fm.title || post.title || post.slug),
      description: String(fm.description || post.description || contentText.slice(0, 240)),
      author: String(fm.author || blogConfig.author || 'Chris Breuer'),
      tags: normalizeTags(fm),
      image,
      rssDate: validDate ? validDate.toUTCString() : null,
      isoDate: validDate ? validDate.toISOString() : undefined,
      contentHtml,
      contentText,
    }
  })

  const newest = posts.map(p => p.rssDate).find(Boolean)
  const xmlItems = posts.map(p => [
    '    <item>',
    `      <title>${escapeXml(p.title)}</title>`,
    `      <link>${escapeXml(p.url)}</link>`,
    `      <guid isPermaLink="true">${escapeXml(p.url)}</guid>`,
    ...(p.rssDate ? [`      <pubDate>${escapeXml(p.rssDate)}</pubDate>`] : []),
    `      <description>${escapeXml(p.description)}</description>`,
    `      <dc:creator>${escapeXml(p.author)}</dc:creator>`,
    ...p.tags.map(tag => `      <category>${escapeXml(tag)}</category>`),
    ...(p.image ? [`      <enclosure url="${escapeXml(p.image)}" length="0" type="${imageMimeType(p.image)}"/>`] : []),
    `      <content:encoded><![CDATA[${escapeCdata(p.contentHtml)}]]></content:encoded>`,
    '    </item>',
  ].join('\n')).join('\n')

  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${escapeXml(blogConfig.title)}</title>
    <link>${escapeXml(`${origin}/blog`)}</link>
    <description>${escapeXml(blogConfig.description)}</description>
    <atom:link href="${escapeXml(`${origin}/blog/feed.xml`)}" rel="self" type="application/rss+xml"/>
${newest ? `    <lastBuildDate>${escapeXml(newest)}</lastBuildDate>\n` : ''}${xmlItems}
  </channel>
</rss>
`
  writeFileSync(join(outDir, 'feed.xml'), rssXml, 'utf8')

  const jsonFeed = {
    version: 'https://jsonfeed.org/version/1.1',
    title: blogConfig.title,
    home_page_url: `${origin}/blog`,
    feed_url: `${origin}/blog/feed.json`,
    description: blogConfig.description,
    icon: `${origin}${blogConfig.theme.logo || '/images/scout.svg'}`,
    authors: [{ name: blogConfig.author || 'Chris Breuer' }],
    items: posts.map(p => ({
      id: p.url,
      url: p.url,
      title: p.title,
      summary: p.description,
      content_html: p.contentHtml,
      content_text: p.contentText,
      ...(p.isoDate ? { date_published: p.isoDate } : {}),
      authors: [{ name: p.author }],
      ...(p.tags.length ? { tags: p.tags } : {}),
      ...(p.image ? { image: p.image } : {}),
    })),
  }
  writeFileSync(join(outDir, 'feed.json'), `${JSON.stringify(jsonFeed, null, 2)}\n`, 'utf8')
}

function mergeBlogIntoSiteSitemap(siteDir: string, baseUrl: string): void {
  const sitemapPath = join(siteDir, 'sitemap.xml')
  if (!existsSync(sitemapPath)) return
  const origin = baseUrl.replace(/\/+$/, '')
  const existing = readFileSync(sitemapPath, 'utf8')
  const missing = blogSitemapPaths()
    .map(path => `${origin}${path}`)
    .filter(loc => !existing.includes(`<loc>${loc}</loc>`))
  if (!missing.length || !existing.includes('</urlset>')) return
  const entries = missing.map(loc => `  <url>\n    <loc>${loc}</loc>\n  </url>`).join('\n')
  writeFileSync(sitemapPath, existing.replace('</urlset>', `${entries}\n</urlset>`), 'utf8')
}

export async function buildScoutBlog(outDir = 'dist/site/blog', siteDir = 'dist/site'): Promise<void> {
  const baseUrl = blogConfig.url || appConfig.url || 'https://scout.stacksjs.com'
  await buildBlog({ outDir, baseUrl })
  polishBlogHtml(outDir, baseUrl)
  writeRichFeeds(outDir, baseUrl)
  mergeBlogIntoSiteSitemap(siteDir, baseUrl)
}

if (import.meta.main) {
  buildScoutBlog().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
