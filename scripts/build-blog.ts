import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { blogSitemapPaths, buildBlog } from '@stacksjs/actions/blog'
import { loadPosts } from '@stacksjs/cms/blog'
import appConfig from '../config/app'
import blogConfig from '../config/blog'

interface NormalizedPost {
  slug: string
  url: string
  path: string
  title: string
  description: string
  author: string
  authorBio: string
  tags: string[]
  featured: boolean
  image: string | null
  imagePath: string | null
  dateFormatted: string
  rssDate: string | null
  isoDate: string | undefined
  readingMinutes: number
  bodyHtml: string
  contentHtml: string
  contentText: string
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

function minifyCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,>~])\s*/g, (_, ch: string) => ch)
    .replace(/;}/g, '}')
    .trim()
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

function formatDate(dateObj: Date | null): string {
  if (!dateObj) return ''
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dateObj)
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'SC'
  return parts.slice(0, 2).map(p => p[0]?.toUpperCase() || '').join('')
}

function enhanceArticleHtml(rawHtml: string): string {
  return rawHtml
    .replace(/<p><img src="([^"]+)" alt="([^"]*)"(?:\s*\/)?>\s*<\/p>/g, (_, src: string, alt: string) => {
      const caption = alt ? `<figcaption>${alt}</figcaption>` : ''
      return `<figure><img src="${src}" alt="${alt}" width="1440" height="900" loading="lazy" decoding="async">${caption}</figure>`
    })
    .replaceAll('https://github.com/stacksjs/launchpad', 'https://github.com/stacksjs/scout')
}

function loadNormalizedPosts(origin: string): NormalizedPost[] {
  const contentDir = join(process.cwd(), 'content/blog')
  return loadPosts({ dir: contentDir }).slice(0, 50).map((post) => {
    const file = join(contentDir, `${post.slug}.md`)
    const parsed = existsSync(file) ? splitFrontmatter(readFileSync(file, 'utf8')) : { frontmatter: {}, body: '' }
    const fm = { ...post.frontmatter, ...parsed.frontmatter }
    const path = `/blog/${post.slug}`
    const url = `${origin}${path}`
    const rawHtml = Bun.markdown.html(parsed.body)
    const bodyHtml = enhanceArticleHtml(rawHtml)
    const contentHtml = absolutizeRelativeUrls(rawHtml, origin)
    const contentText = stripTags(contentHtml)
    const wordCount = contentText.split(/\s+/).filter(Boolean).length
    const readingMinutes = Math.max(1, Math.round(wordCount / 220))
    const rawImage = typeof fm.image === 'string' ? fm.image.trim() : ''
    const imagePath = rawImage ? (rawImage.startsWith('http') ? rawImage : `${rawImage.startsWith('/') ? '' : '/'}${rawImage}`) : null
    const image = imagePath ? (imagePath.startsWith('http') ? imagePath : `${origin}${imagePath}`) : null
    const dateObj = fm.date ? new Date(String(fm.date)) : null
    const validDate = dateObj && !Number.isNaN(dateObj.getTime()) ? dateObj : null
    return {
      slug: post.slug,
      url,
      path,
      title: String(fm.title || post.title || post.slug),
      description: String(fm.description || post.description || contentText.slice(0, 240)),
      author: String(fm.author || blogConfig.author || 'Chris Breuer'),
      authorBio: String(fm.authorBio || 'Creator of Stacks and Scout. Building native Mac tools and TypeScript software in the open.'),
      tags: normalizeTags(fm),
      featured: Boolean(fm.featured),
      image,
      imagePath,
      dateFormatted: formatDate(validDate),
      rssDate: validDate ? validDate.toUTCString() : null,
      isoDate: validDate ? validDate.toISOString() : undefined,
      readingMinutes,
      bodyHtml,
      contentHtml,
      contentText,
    }
  })
}

const blogThemeScript = `<script>(function(){var m=["light","dark"],r=document.documentElement,g=function(f){try{return f()||""}catch(e){return""}},q=g(function(){return new URLSearchParams(location.search).get("theme")}),s=g(function(){return localStorage.getItem("scout-theme")||localStorage.getItem("stacks-theme")||localStorage.getItem("stacks-blog-theme")}),d=g(function(){return matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}),t=[q,s,d].find(function(x){return m.indexOf(x)!==-1})||"light";function apply(next){if(m.indexOf(next)===-1)return;r.setAttribute("data-theme",next);r.classList.toggle("dark",next==="dark");var meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.setAttribute("content",next==="dark"?"#080c14":"#e8eef6");var btns=document.querySelectorAll(".blog-theme-switch button[data-t]");for(var i=0;i<btns.length;i++)btns[i].setAttribute("aria-pressed",String(btns[i].getAttribute("data-t")===next))}apply(t);window.scoutTheme=window.stxTheme=window.stxBlogTheme=function(next){try{localStorage.setItem("scout-theme",next);localStorage.setItem("stacks-theme",next)}catch(e){}apply(next)};document.addEventListener("DOMContentLoaded",function(){apply(r.getAttribute("data-theme")||t)},{once:true});document.addEventListener("click",function(e){var b=e.target&&e.target.closest?e.target.closest(".blog-theme-switch button[data-t]"):null;if(b)window.scoutTheme(b.getAttribute("data-t"))})})()</script>`

function renderHeader(active: 'index' | 'post'): string {
  return `<header class="blog-nav">
  <div class="blog-nav-inner">
    <a href="/" class="BPNavBarTitle" aria-label="Scout home"><img src="/images/scout.svg" width="32" height="32" alt="" class="BPNavBarTitle-logo"><span class="BPNavBarTitle-text">Scout</span></a>
    <div class="blog-nav-end">
      <nav class="blog-nav-links" aria-label="Primary navigation">
        <a href="/">Home</a>
        <a href="/blog" class="${active === 'index' || active === 'post' ? 'is-active' : ''}">Blog</a>
        <a href="https://github.com/stacksjs/scout">GitHub</a>
        <a href="/blog/feed.xml">RSS</a>
      </nav>
      <div class="blog-theme-switch" role="group" aria-label="Color theme">
        <button type="button" data-t="light" aria-pressed="true" aria-label="Light theme"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg><span>Light</span></button>
        <button type="button" data-t="dark" aria-pressed="false" aria-label="Dark theme"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg><span>Dark</span></button>
      </div>
      <a class="blog-nav-cta" href="https://github.com/stacksjs/scout/releases/latest">Download for Mac</a>
      <details class="blog-nav-menu">
        <summary aria-label="Open navigation menu"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></summary>
        <div class="blog-nav-drawer">
          <a href="/">Home</a>
          <a href="/blog">Blog</a>
          <a href="/blog/feed.xml">RSS Feed</a>
          <a href="https://github.com/stacksjs/scout">GitHub</a>
          <a href="https://github.com/stacksjs/scout/releases/latest">Download for Mac</a>
        </div>
      </details>
    </div>
  </div>
</header>`
}

function renderFooter(): string {
  return `<footer class="blog-footer">
  <div class="blog-footer-id">
    <a href="/" class="blog-footer-brand"><img src="/images/scout.svg" width="22" height="22" alt="" loading="lazy"><span>Scout</span></a>
    <span>Built with <a href="https://stacksjs.com">Stacks</a></span>
  </div>
  <nav class="blog-footer-links" aria-label="Footer navigation">
    <a href="/">Home</a>
    <a href="/blog">Blog</a>
    <a href="/blog/feed.xml">RSS</a>
    <a href="/blog/feed.json">JSON Feed</a>
    <a href="https://github.com/stacksjs/scout">GitHub</a>
    <a href="https://github.com/stacksjs/scout/blob/main/PRIVACY.md">Privacy</a>
    <a href="https://github.com/stacksjs/scout/issues">Issues</a>
  </nav>
</footer>`
}

function renderDocument(opts: {
  title: string
  description: string
  canonical: string
  origin: string
  ogType: 'website' | 'article'
  ogImage?: string | null
  preloadImage?: string | null
  css: string
  active: 'index' | 'post'
  body: string
}): string {
  const imageUrl = opts.ogImage || `${opts.origin}/social/og.jpg`
  const preloadTag = opts.preloadImage
    ? `\n  <link rel="preload" as="image" href="${escapeHtml(opts.preloadImage)}" fetchpriority="high">`
    : ''
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(opts.title)}</title>
  <meta name="description" content="${escapeHtml(opts.description)}">
  <meta name="theme-color" content="#e8eef6">
  <link rel="canonical" href="${escapeHtml(opts.canonical)}">
  <meta property="og:site_name" content="Scout">
  <meta property="og:type" content="${opts.ogType}">
  <meta property="og:title" content="${escapeHtml(opts.title)}">
  <meta property="og:description" content="${escapeHtml(opts.description)}">
  <meta property="og:url" content="${escapeHtml(opts.canonical)}">
  <meta property="og:image" content="${escapeHtml(imageUrl)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(opts.title)}">
  <meta name="twitter:description" content="${escapeHtml(opts.description)}">
  <meta name="twitter:image" content="${escapeHtml(imageUrl)}">
  <link rel="icon" href="/images/scout.svg" type="image/svg+xml" sizes="any">
  <link rel="icon" href="/images/scout.png" type="image/png">
  <link rel="apple-touch-icon" href="/images/scout.png">
  <link rel="alternate" type="application/rss+xml" title="${escapeHtml(blogConfig.title)}" href="${escapeHtml(`${opts.origin}/blog/feed.xml`)}">
  <link rel="alternate" type="application/feed+json" title="${escapeHtml(blogConfig.title)} (JSON)" href="${escapeHtml(`${opts.origin}/blog/feed.json`)}">${preloadTag}
  ${blogThemeScript}
  <style>${opts.css}</style>
</head>
<body>
  <a class="skip-link" href="#main">Skip to content</a>
  ${renderHeader(opts.active)}
  ${opts.body}
  ${renderFooter()}
</body>
</html>
`
}

function renderBlogPages(outDir: string, baseUrl: string, posts: NormalizedPost[]): void {
  const origin = baseUrl.replace(/\/+$/, '')
  const css = minifyCss(readFileSync(join(process.cwd(), 'public/assets/styles/blog.css'), 'utf8'))

  const featured = posts.find(p => p.featured) || posts[0]
  const rest = posts.filter(p => p !== featured)
  const postLabel = posts.length === 1 ? '1 post' : `${posts.length} posts`

  const featuredHtml = featured
    ? `<a class="blog-featured-card" href="${escapeHtml(featured.path)}">
        ${featured.imagePath ? `<div class="blog-featured-media"><img src="${escapeHtml(featured.imagePath)}" alt="${escapeHtml(featured.title)}" width="1440" height="810" fetchpriority="high" decoding="async"></div>` : ''}
        <div class="blog-featured-body">
          <div>
            <div class="blog-meta-row">
              <span class="blog-badge">Featured</span>
              ${featured.dateFormatted ? `<time datetime="${escapeHtml(featured.isoDate || '')}">${escapeHtml(featured.dateFormatted)}</time>` : ''}
              <span>${featured.readingMinutes} min read</span>
            </div>
            <h2>${escapeHtml(featured.title)}</h2>
            <p class="blog-featured-excerpt">${escapeHtml(featured.description)}</p>
            ${featured.tags.length ? `<div class="blog-tags">${featured.tags.map(t => `<span class="blog-tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
          </div>
          <div class="blog-featured-foot">
            <span class="blog-author-inline"><span class="blog-author-dot" aria-hidden="true">${escapeHtml(initials(featured.author))}</span><span>${escapeHtml(featured.author)}</span></span>
            <span class="blog-read-cta">Read article <span aria-hidden="true">→</span></span>
          </div>
        </div>
      </a>`
    : ''

  const restHtml = rest.length
    ? `<div class="blog-grid">${rest.map(post => `<a class="blog-card" href="${escapeHtml(post.path)}">
        <div>
          <div class="blog-meta-row">
            ${post.dateFormatted ? `<time datetime="${escapeHtml(post.isoDate || '')}">${escapeHtml(post.dateFormatted)}</time>` : ''}
            <span>· ${post.readingMinutes} min read</span>
          </div>
          <h2>${escapeHtml(post.title)}</h2>
          <p class="blog-featured-excerpt">${escapeHtml(post.description)}</p>
        </div>
        <span class="blog-read-cta">Read article <span aria-hidden="true">→</span></span>
      </a>`).join('')}</div>`
    : ''

  const indexBody = `<main id="main" class="blog-main" tabindex="-1">
    <section class="blog-hero" aria-labelledby="blog-title">
      <div class="blog-eyebrow">
        <span class="blog-eyebrow-dot" aria-hidden="true"></span>
        <span>Engineering &amp; releases</span>
        <span aria-hidden="true">·</span>
        <span>${postLabel}</span>
      </div>
      <h1 id="blog-title">${escapeHtml(blogConfig.title)}</h1>
      <p class="blog-hero-lead">${escapeHtml(blogConfig.description)}</p>
      <div class="blog-hero-actions">
        <a class="blog-pill-link" href="/blog/feed.xml">RSS Feed</a>
        <a class="blog-pill-link" href="/blog/feed.json">JSON Feed</a>
        <a class="blog-pill-link" href="/#updates">Subscribe for release notes →</a>
      </div>
    </section>
    ${featuredHtml}
    ${restHtml}
    <section class="blog-cta-banner" aria-label="Download Scout">
      <div>
        <h2>Ready for Command + Space?</h2>
        <p>Free, open source, signed and notarized for Apple Silicon Macs running macOS 15+ with native Liquid Glass on macOS 26.</p>
      </div>
      <div class="blog-cta-actions">
        <a class="blog-cta-primary" href="https://github.com/stacksjs/scout/releases/latest">Download for Mac</a>
        <a class="blog-cta-secondary" href="/">Explore Scout</a>
      </div>
    </section>
  </main>`

  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'index.html'), renderDocument({
    title: blogConfig.title,
    description: blogConfig.description,
    canonical: `${origin}/blog`,
    origin,
    ogType: 'website',
    ogImage: featured?.image,
    preloadImage: featured?.imagePath,
    css,
    active: 'index',
    body: indexBody,
  }), 'utf8')

  for (const post of posts) {
    const postDir = join(outDir, post.slug)
    mkdirSync(postDir, { recursive: true })
    const postBody = `<main id="main" class="blog-main blog-main--article" tabindex="-1">
      <a class="blog-back-link" href="/blog"><span aria-hidden="true">←</span> All posts</a>
      <article>
        <header class="blog-post-header">
          <div class="blog-meta-row">
            ${post.featured ? '<span class="blog-badge">Featured</span>' : ''}
            ${post.dateFormatted ? `<time datetime="${escapeHtml(post.isoDate || '')}">${escapeHtml(post.dateFormatted)}</time>` : ''}
            <span>· ${post.readingMinutes} min read</span>
            <span>· ${escapeHtml(post.author)}</span>
          </div>
          <h1>${escapeHtml(post.title)}</h1>
          <p class="blog-post-deck">${escapeHtml(post.description)}</p>
          ${post.tags.length ? `<div class="blog-tags">${post.tags.map(t => `<span class="blog-tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
          ${post.imagePath ? `<figure class="blog-post-cover"><img src="${escapeHtml(post.imagePath)}" alt="${escapeHtml(post.title)}" width="1440" height="810" fetchpriority="high" decoding="async"></figure>` : ''}
        </header>
        <div class="blog-article-surface">
          <div class="blog-prose">${post.bodyHtml}</div>
        </div>
        <aside class="blog-author-card" aria-label="Author">
          <span class="blog-author-avatar" aria-hidden="true">${escapeHtml(initials(post.author))}</span>
          <div>
            <strong>${escapeHtml(post.author)}</strong>
            <p>${escapeHtml(post.authorBio)}</p>
          </div>
        </aside>
        <section class="blog-cta-banner" aria-label="Download Scout">
          <div>
            <h2>Try Scout on your Mac</h2>
            <p>Install via Pantry with <code>pantry install launchpad</code> or grab the latest notarized disk image from GitHub.</p>
          </div>
          <div class="blog-cta-actions">
            <a class="blog-cta-primary" href="https://github.com/stacksjs/scout/releases/latest">Download for Mac</a>
            <a class="blog-cta-secondary" href="/#updates">Subscribe for updates</a>
          </div>
        </section>
      </article>
    </main>`

    writeFileSync(join(postDir, 'index.html'), renderDocument({
      title: `${post.title} | ${blogConfig.title}`,
      description: post.description,
      canonical: post.url,
      origin,
      ogType: 'article',
      ogImage: post.image,
      preloadImage: post.imagePath,
      css,
      active: 'post',
      body: postBody,
    }), 'utf8')
  }
}

function writeRichFeeds(outDir: string, baseUrl: string, posts: NormalizedPost[]): void {
  const origin = baseUrl.replace(/\/+$/, '')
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
  const origin = baseUrl.replace(/\/+$/, '')
  await buildBlog({ outDir, baseUrl })
  const posts = loadNormalizedPosts(origin)
  renderBlogPages(outDir, baseUrl, posts)
  writeRichFeeds(outDir, baseUrl, posts)
  mergeBlogIntoSiteSitemap(siteDir, baseUrl)
}

if (import.meta.main) {
  buildScoutBlog().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
