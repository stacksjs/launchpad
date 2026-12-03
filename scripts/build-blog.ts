import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { blogSitemapPaths, buildBlog } from '@stacksjs/actions/blog'
import appConfig from '../config/app'
import blogConfig from '../config/blog'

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

async function main(): Promise<void> {
  const baseUrl = blogConfig.url || appConfig.url || 'https://scout.stacksjs.com'
  await buildBlog({ outDir: 'dist/site/blog', baseUrl })
  mergeBlogIntoSiteSitemap('dist/site', baseUrl)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
