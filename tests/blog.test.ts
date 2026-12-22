import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadPost, loadPosts } from '@stacksjs/cms/blog'
import blogConfig from '../config/blog'
import { buildScoutBlog } from '../scripts/build-blog'

test('Scout blog builds via native Stacks BunPress pipeline with clean navbar, launch post, RSS, and sitemap', async () => {
  expect(blogConfig.url).toBe('https://scout.stacksjs.com')
  expect(blogConfig.title).toBe('Scout Blog')

  const posts = loadPosts()
  expect(posts.some(post => post.slug === 'introducing-scout')).toBe(true)

  const launchPost = loadPost('introducing-scout')
  expect(launchPost?.title).toBe('Scout 1.0: Opening up our Mac launcher')
  expect(launchPost?.date).toBe('2026-12-03')
  expect(launchPost?.featured).toBe(true)
  expect(launchPost?.body).toContain('Raycast')
  expect(launchPost?.body).toContain('Pantry')
  expect(launchPost?.body).not.toContain('—')

  const outDir = mkdtempSync(join(tmpdir(), 'scout-blog-test-'))
  try {
    await buildScoutBlog(outDir, outDir)

    const indexHtml = readFileSync(join(outDir, 'index.html'), 'utf8')
    const indexBody = indexHtml.slice(indexHtml.indexOf('<body'))
    expect(indexBody.match(/Scout Blog/g)?.length).toBe(1)
    expect(indexBody).toContain('<span class="BPNavBarTitle-text">Scout</span>')
    expect(indexBody).not.toContain('<button class="BPNavBarSearch"')
    expect(indexBody).toContain('/blog/introducing-scout')

    const postHtml = readFileSync(join(outDir, 'introducing-scout', 'index.html'), 'utf8')
    const postBody = postHtml.slice(postHtml.indexOf('<body'))
    expect(postBody).toContain('<span class="BPNavBarTitle-text">Scout</span>')
    expect(postBody).toContain('<h1>Scout 1.0: Opening up our Mac launcher</h1>')
    expect(postBody).toContain('Raycast')
    expect(postBody).toContain('v1.2.0')
    expect(postBody).toContain('/images/applications-light.jpg')
    expect(postBody).toContain('/images/pantry.jpg')

    const feedXml = readFileSync(join(outDir, 'feed.xml'), 'utf8')
    expect(feedXml).toContain('<title>Scout Blog</title>')
    expect(feedXml).toContain('https://scout.stacksjs.com/blog/introducing-scout')
    expect(feedXml).toContain('<category>macOS</category>')
    expect(feedXml).toContain('<content:encoded><![CDATA[')
    expect(feedXml).toContain('https://scout.stacksjs.com/images/applications-light.jpg')

    const feedJson = JSON.parse(readFileSync(join(outDir, 'feed.json'), 'utf8'))
    expect(feedJson.version).toBe('https://jsonfeed.org/version/1.1')
    expect(feedJson.feed_url).toBe('https://scout.stacksjs.com/blog/feed.json')
    expect(feedJson.items[0].tags).toContain('Pantry')
    expect(feedJson.items[0].image).toBe('https://scout.stacksjs.com/images/blog/introducing-scout-cover.jpg')
    expect(feedJson.items[0].content_html).toContain('Raycast')

    expect(indexHtml).toContain('application/rss+xml')
    expect(indexHtml).toContain('application/feed+json')
    expect(postHtml).toContain('application/rss+xml')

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
