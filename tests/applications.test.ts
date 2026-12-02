import { expect, test } from 'bun:test'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApplicationDiscovery, createApplicationLaunchApi, isValidApplicationPath } from '../app/Desktop/applications'
import { createApplicationRefresh } from '../resources/functions/applications'
import { createApplicationIconLoader, iconPrefetchPaths } from '../resources/functions/application-icons'
import type { Result } from '../resources/functions/search'
import { rankResults } from '../resources/functions/search'

test.skipIf(process.platform !== 'darwin')('localized app names display correctly while filenames remain searchable', async () => {
  const root = await mkdtemp(join(tmpdir(), 'launchpad-localized-app-'))
  try {
    const path = join(root, 'Things3.app')
    await mkdir(join(path, 'Contents/Resources/en.lproj'), { recursive: true })
    await writeFile(join(path, 'Contents/Info.plist'), '<plist version="1.0"><dict><key>CFBundleName</key><string>Things3</string><key>CFBundleDisplayName</key><string>Things3</string><key>CFBundleIdentifier</key><string>com.example.things</string><key>CFBundleDevelopmentRegion</key><string>en</string></dict></plist>')
    await writeFile(join(path, 'Contents/Resources/en.lproj/InfoPlist.strings'), '"CFBundleDisplayName" = "Things"; "CFBundleName" = "Things";')
    const apps = await createApplicationDiscovery([root])()
    expect(apps[0]?.title).toBe('Things')
    expect(apps[0]?.bundleId).toBe('com.example.things')
    expect(apps[0]?.key).toBe(path)
    expect(apps[0]?.content).toBe(path)
    expect(rankResults(apps, 'Things3')[0]?.title).toBe('Things')
    expect(rankResults(apps, 'com.example.things')[0]?.title).toBe('Things')
  }
  finally { await rm(root, { recursive: true, force: true }) }
})

test('discovery picks up installations after startup, nested apps and removals', async () => {
  const root = await mkdtemp(join(tmpdir(), 'launchpad-apps-'))
  try {
    const discovery = createApplicationDiscovery([root])
    expect(await discovery()).toEqual([])
    await mkdir(join(root, 'Things3.app'))
    expect((await discovery()).map(app => app.title)).toContain('Things3')
    await mkdir(join(root, 'Design/Example.app/Contents/Hidden.app'), { recursive: true })
    const apps = await discovery()
    expect(apps.map(app => app.title)).toEqual(['Example', 'Things3'])
    await rm(join(root, 'Things3.app'), { recursive: true })
    expect((await discovery()).some(app => app.title === 'Things3')).toBe(false)
  }
  finally { await rm(root, { recursive: true, force: true }) }
})

test('concurrent discovery shares one scan and missing roots do not discard valid apps', async () => {
  const root = await mkdtemp(join(tmpdir(), 'launchpad-apps-'))
  try {
    await mkdir(join(root, 'Things3.app'))
    const discovery = createApplicationDiscovery([root, join(root, 'absent')])
    const [first, second] = await Promise.all([discovery(), discovery()])
    expect(first).toBe(second)
    expect(first[0]?.content).toBe(join(root, 'Things3.app'))
  }
  finally { await rm(root, { recursive: true, force: true }) }
})

test('watched discovery reuses snapshots and reconciles installs and removals even if a notification is missed', async () => {
  const root = await mkdtemp(join(tmpdir(), 'launchpad-watched-apps-'))
  const later = join(root, 'later')
  const discovery = createApplicationDiscovery([root, later], { watch: true, maxAgeMs: 200 })
  async function titles() { return (await discovery()).map(app => app.title) }
  async function eventually(expected: string[]) {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (JSON.stringify(await titles()) === JSON.stringify(expected)) return
      await Bun.sleep(20)
    }
    expect(await titles()).toEqual(expected)
  }
  try {
    const first = await discovery()
    expect(await discovery()).toBe(first)
    await mkdir(join(root, 'Tools/New.app'), { recursive: true })
    await eventually(['New'])
    await mkdir(join(later, 'Later.app'), { recursive: true })
    await eventually(['Later', 'New'])
    await rm(join(root, 'Tools/New.app'), { recursive: true })
    await eventually(['Later'])
    const current = await discovery()
    // Wait for any coalesced filesystem notifications before checking reuse.
    await Bun.sleep(100)
    const settled = await discovery()
    expect(settled).toEqual(current)
    expect(await discovery()).toBe(settled)
  }
  finally { discovery.close(); await rm(root, { recursive: true, force: true }) }
})

test('watch safety scans refresh the snapshot even without a filesystem notification', async () => {
  const root = await mkdtemp(join(tmpdir(), 'launchpad-watch-fallback-'))
  const discovery = createApplicationDiscovery([root], { watch: true, maxAgeMs: 0 })
  try {
    const first = await discovery()
    expect(await discovery()).not.toBe(first)
    await mkdir(join(root, 'Added.app'))
    expect((await discovery()).map(app => app.title)).toEqual(['Added'])
  }
  finally { discovery.close(); await rm(root, { recursive: true, force: true }) }
})

test('same-name apps have stable ordering regardless of directory scan completion', async () => {
  const root = await mkdtemp(join(tmpdir(), 'launchpad-apps-'))
  try {
    const first = join(root, 'A')
    const second = join(root, 'B')
    await Promise.all([first, second].map(path => mkdir(join(path, 'Example.app'), { recursive: true })))
    for (let run = 0; run < 20; run++) {
      const apps = await createApplicationDiscovery(run % 2 ? [first, second] : [second, first])()
      expect(apps.map(app => app.content)).toEqual([join(first, 'Example.app'), join(second, 'Example.app')])
    }
  }
  finally { await rm(root, { recursive: true, force: true }) }
})

test('activation refresh shares requests, retains commands and avoids replacing unchanged results', async () => {
  let rows: Result[] = [{ key: 'snippet', title: 'Saved', kind: 'snippet', content: 'text', subtitle: '' }]
  let reads = 0
  let replacements = 0
  let count = 0
  let apps: Result[] = [{ key: '/Things3.app', title: 'Things3', kind: 'application', content: '/Things3.app', subtitle: 'Application' }]
  const refresh = createApplicationRefresh({ load: async () => { reads++; return apps }, current: () => rows, replace: value => { replacements++; rows = value }, count: value => { count = value } })
  await Promise.all([refresh(), refresh()])
  expect(reads).toBe(1)
  expect(rows.map(item => item.title)).toEqual(['Things3', 'Saved'])
  expect(count).toBe(1)
  await refresh()
  expect(replacements).toBe(1)
  apps = apps.map(app => ({ ...app, searchAliases: ['Original filename'] }))
  await refresh()
  expect(rows[0]?.searchAliases).toEqual(['Original filename'])
  apps = apps.map(app => ({ ...app, searchAliases: ['New filename alias'] }))
  await refresh()
  expect(rows[0]?.searchAliases).toEqual(['New filename alias'])
  apps = []
  await refresh()
  expect(rows.map(item => item.title)).toEqual(['Saved'])
  expect(count).toBe(0)
})

test('icon reads share a global concurrency bound, cache misses and survive one broken icon', async () => {
  let active = 0
  let peak = 0
  const reads: string[] = []
  const icons = createApplicationIconLoader(async (path) => {
    reads.push(path)
    peak = Math.max(peak, ++active)
    await Bun.sleep(1)
    active--
    if (path === 'broken') throw new Error('unreadable icon')
    return path === 'missing' ? null : 'data:' + path
  }, 2)
  const [first, second] = await Promise.all([icons(['a', 'b', 'missing', 'broken']), icons(['a', 'c', 'missing'])])
  expect(first).toEqual({ a: 'data:a', b: 'data:b' })
  expect(second).toEqual({ a: 'data:a', c: 'data:c' })
  await icons(['a', 'missing', 'broken'])
  expect(reads.sort()).toEqual(['a', 'b', 'broken', 'c', 'missing'])
  expect(peak).toBe(2)
})

test('icon prefetch leads with the viewport and warms upcoming rows before the remaining list', () => {
  const apps = Array.from({ length: 100 }, (_, index) => ({ key: String(index), title: String(index), kind: 'application', content: '/app' + index, subtitle: '' }))
  expect(iconPrefetchPaths(apps, 0, 260).slice(0, 20)).toEqual(apps.slice(0, 20).map(item => item.content))
  expect(iconPrefetchPaths(apps, 0, 260)).toHaveLength(100)
  expect(iconPrefetchPaths(apps, 520, 260).slice(0, 20)).toEqual(apps.slice(10, 30).map(item => item.content))
  expect(iconPrefetchPaths(apps, 520, 260, -1).slice(0, 7)).toEqual([...apps.slice(10, 15), apps[9]!, apps[8]!].map(item => item.content))
  expect(iconPrefetchPaths([{ ...apps[0]!, icon: 'data:icon' }, { ...apps[1]!, kind: 'snippet' }], 0, 260)).toEqual([])
})

test('a root that is a file does not discard apps from the other roots', async () => {
  const root = await mkdtemp(join(tmpdir(), 'launchpad-apps-'))
  try {
    await mkdir(join(root, 'Things3.app'))
    await writeFile(join(root, 'not-a-folder'), '')
    const apps = await createApplicationDiscovery([join(root, 'not-a-folder'), root])()
    expect(apps.map(app => app.title)).toEqual(['Things3'])
  }
  finally { await rm(root, { recursive: true, force: true }) }
})


test('clipboard source icons prefetch only verified source paths', () => {
  const rows = [
    { key: 'clipboard:1', title: 'One', subtitle: '', content: '/Untrusted.app', kind: 'clipboard' },
    { key: 'clipboard:2', title: 'Two', subtitle: '', content: 'Copied text', kind: 'clipboard', sourceAppPath: '/Trusted.app' },
    { key: 'clipboard:3', title: 'Three', subtitle: '', content: 'Text', kind: 'clipboard', sourceAppPath: '/Cached.app', icon: 'data:cached' },
  ]
  expect(iconPrefetchPaths(rows, 0, 260)).toEqual(['/Trusted.app'])
})

test('application launch validation rejects relative, non-app, null-byte and traversal paths', () => {
  expect(isValidApplicationPath('/Applications/GitHub Desktop.app')).toBe(true)
  expect(isValidApplicationPath('/Applications/GitHub Desktop.app/')).toBe(true)
  expect(isValidApplicationPath('Applications/GitHub Desktop.app')).toBe(false)
  expect(isValidApplicationPath('/Applications/../etc/passwd.app')).toBe(false)
  expect(isValidApplicationPath('/Applications/Script.sh')).toBe(false)
  expect(isValidApplicationPath('/Applications/Bad\0.app')).toBe(false)
})

test('background application launcher returns 202 under load, surfaces fast failures, and falls back in sandbox', async () => {
  let unrefCalled = 0
  let releaseLaunch!: (code: number) => void
  const slow = createApplicationLaunchApi({
    sandboxed: false,
    graceMs: 15,
    stat: async () => ({ isDirectory: () => true }),
    spawn: () => ({
      exited: new Promise<number>(resolve => { releaseLaunch = resolve }),
      unref: () => { unrefCalled++ },
    }),
  })
  const request = (path: string) => new Request('http://localhost/api/applications/launch', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path }),
  })
  const slowRes = await slow(request('/Applications/GitHub Desktop.app'))
  expect(slowRes?.status).toBe(202)
  expect(await slowRes?.json()).toEqual({ launched: true, background: true })
  expect(unrefCalled).toBe(1)
  releaseLaunch(0)

  const fastFail = createApplicationLaunchApi({
    sandboxed: false,
    graceMs: 100,
    stat: async () => ({ isDirectory: () => true }),
    spawn: () => ({
      exited: Promise.resolve(1),
      stderr: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('Unable to find application\n')); c.close() } }),
    }),
  })
  const failRes = await fastFail(request('/Applications/Broken.app'))
  expect(failRes?.status).toBe(422)
  expect(await failRes?.json()).toEqual({ launched: false, error: 'Unable to find application' })

  const missing = createApplicationLaunchApi({
    sandboxed: false,
    stat: async () => { throw new Error('ENOENT') },
    spawn: () => { throw new Error('should not spawn') },
  })
  const missingRes = await missing(request('/Applications/Missing.app'))
  expect(missingRes?.status).toBe(404)
  expect((await missingRes?.json()).launched).toBe(false)

  const sandbox = createApplicationLaunchApi({ sandboxed: true })
  const sandboxRes = await sandbox(request('/Applications/GitHub Desktop.app'))
  expect(sandboxRes?.status).toBe(501)
  expect((await sandboxRes?.json()).fallback).toBe(true)
})
