import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildBlog } from '@stacksjs/actions/blog'
import { loadPost, loadPosts } from '@stacksjs/cms/blog'
import blogConfig from '../config/blog'

test('Scout blog builds via native Stacks BunPress pipeline with listing, launch post, RSS, and sitemap', async () => {
  expect(blogConfig.url).toBe('https://scout.stacksjs.com')
  expect(blogConfig.title).toBe('Scout Blog')

  const posts = loadPosts()
  expect(posts.some(post => post.slug === 'introducing-scout')).toBe(true)

  const launchPost = loadPost('introducing-scout')
  expect(launchPost?.title).toBe('Scout 1.0: Opening up our Mac launcher')
  expect(launchPost?.date).toBe('2026-12-03')
  expect(launchPost?.featured).toBe(true)

  const outDir = mkdtempSync(join(tmpdir(), 'scout-blog-test-'))
  try {
    await buildBlog({ outDir, baseUrl: 'https://scout.stacksjs.com' })

    const indexHtml = readFileSync(join(outDir, 'index.html'), 'utf8')
    expect(indexHtml).toContain('Scout Blog')
    expect(indexHtml).toContain('/blog/introducing-scout')
    expect(indexHtml).toContain('Scout 1.0: Opening up our Mac launcher')

    const postHtml = readFileSync(join(outDir, 'introducing-scout', 'index.html'), 'utf8')
    expect(postHtml).toContain('Scout 1.0: Opening up our Mac launcher')
    expect(postHtml).toContain('v1.2.0')
    expect(postHtml).toContain('Chris Breuer')
    expect(postHtml).toContain('/images/applications-light.jpg')

    const feedXml = readFileSync(join(outDir, 'feed.xml'), 'utf8')
    expect(feedXml).toContain('<title>Scout Blog</title>')
    expect(feedXml).toContain('https://scout.stacksjs.com/blog/introducing-scout')

    const sitemapXml = readFileSync(join(outDir, 'sitemap.xml'), 'utf8')
    expect(sitemapXml).toContain('https://scout.stacksjs.com/blog')
    expect(sitemapXml).toContain('https://scout.stacksjs.com/blog/introducing-scout')
  }
  finally {
    rmSync(outDir, { recursive: true, force: true })
  }
})

test('Scout marketing page links to the blog, launch post, and RSS feed', () => {
  const marketingHtml = readFileSync(new URL('../resources/views/site/index.stx', import.meta.url), 'utf8')
  expect(marketingHtml).toContain('href="/blog"')
  expect(marketingHtml).toContain('href="/blog/introducing-scout"')
  expect(marketingHtml).toContain('href="/blog/feed.xml"')
})
