import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { blogSitemapPaths, buildBlog } from '@stacksjs/actions/blog'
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

/**
 * Older published BunPress builds put the current page title into `.BPNavBarTitle`
 * and render docs-only search and theme buttons. Normalize the emitted blog HTML so
 * local and CI builds share the exact Scout navbar and a single theme switcher.
 */
function polishBlogHtml(outDir: string): void {
  const brand = '<a href="/" class="BPNavBarTitle" aria-label="Scout home"><img src="/images/scout.svg" width="34" height="34" alt="" class="BPNavBarTitle-logo"><span class="BPNavBarTitle-text">Scout</span></a>'
  for (const file of htmlFiles(outDir)) {
    const source = readFileSync(file, 'utf8')
    const updated = source
      .replace(/<a href="\/" class="BPNavBarTitle">[\s\S]*?<\/a>/, brand)
      .replace(/<button class="BPNavBarSearch"[\s\S]*?<\/button>/, '')
      .replace(/<div class="BPSocialLinks">[\s\S]*?<\/div>\s*(?=<button class="BPNavToggle")/, '')
      .replace(/<!-- Search overlay -->[\s\S]*?<div class="BPSearch"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/, '')
    if (updated !== source) writeFileSync(file, updated, 'utf8')
  }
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
  polishBlogHtml(outDir)
  mergeBlogIntoSiteSitemap(siteDir, baseUrl)
}

if (import.meta.main) {
  buildScoutBlog().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
