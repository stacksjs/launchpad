import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { releaseOrm } from '@stacksjs/query-builder'
import { openNativeDatabase } from '@stacksjs/orm/native'
import { models } from '../app/Desktop/models'
import { createFilesApi } from '../app/Desktop/files'
import { createFolderIndexer, createSearchFoldersApi } from '../app/Desktop/search-folders'
import { describeFolderStatus, shouldSkipFolderEntry, validateSearchFolderPath } from '../resources/functions/search-folders'

test('folder path validation and exclusion rules reject system roots and build/hidden directories', () => {
  expect(validateSearchFolderPath('/Users/chris/Documents')).toBe('/Users/chris/Documents')
  expect(validateSearchFolderPath('/Users/chris/Documents/')).toBe('/Users/chris/Documents')
  expect(validateSearchFolderPath('/')).toBeNull()
  expect(validateSearchFolderPath('/System')).toBeNull()
  expect(validateSearchFolderPath('/Users/chris/../etc')).toBeNull()
  expect(validateSearchFolderPath('relative/path')).toBeNull()

  expect(shouldSkipFolderEntry('.git')).toBe(true)
  expect(shouldSkipFolderEntry('.DS_Store')).toBe(true)
  expect(shouldSkipFolderEntry('node_modules')).toBe(true)
  expect(shouldSkipFolderEntry('Pods')).toBe(true)
  expect(shouldSkipFolderEntry('zig-cache')).toBe(true)
  expect(shouldSkipFolderEntry('Safari.app')).toBe(true)
  expect(shouldSkipFolderEntry('Quarterly Report.pdf')).toBe(false)

  expect(describeFolderStatus('revoked', 0)).toContain('Access revoked')
  expect(describeFolderStatus('missing', 0)).toContain('not found')
  expect(describeFolderStatus('active', 12)).toContain('12 items')
})

test('bounded folder indexer indexes granted folders, enforces exclusions/caps, supports cancellation, and persists across restart', async () => {
  const root = mkdtempSync(join(tmpdir(), 'scout-folders-'))
  const docs = join(root, 'Documents')
  const hidden = join(docs, '.hidden')
  const deps = join(docs, 'node_modules')
  const nested = join(docs, 'Projects')
  mkdirSync(hidden, { recursive: true })
  mkdirSync(deps, { recursive: true })
  mkdirSync(nested, { recursive: true })
  writeFileSync(join(docs, 'Budget 2026.pdf'), 'pdf')
  writeFileSync(join(nested, 'Architecture Notes.md'), 'md')
  writeFileSync(join(hidden, 'secret.txt'), 'hidden')
  writeFileSync(join(deps, 'lodash.js'), 'dep')

  const dbPath = join(root, 'scout.sqlite')
  try {
    const db1 = openNativeDatabase({ path: dbPath, models })
    try {
      const indexer = createFolderIndexer({ home: root, maxEntriesPerFolder: 100 })
      const folderApi = createSearchFoldersApi(indexer, root)

      const added = await folderApi(new Request('http://localhost/api/search-folders/add', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: docs }),
      }))
      expect(added?.status).toBe(201)
      const list = (await added!.json()).data
      expect(list).toHaveLength(1)
      expect(list[0].accessStatus).toBe('active')
      expect(list[0].indexedCount).toBe(3) // Budget 2026.pdf, Projects dir, Architecture Notes.md

      // Excluded directories never appear.
      expect(indexer.search('secret')).toHaveLength(0)
      expect(indexer.search('lodash')).toHaveLength(0)
      expect(indexer.search('budget').map(entry => entry.name)).toEqual(['Budget 2026.pdf'])
      expect(indexer.search('architecture').map(entry => entry.name)).toEqual(['Architecture Notes.md'])

      // Even when Spotlight is unavailable (App Sandbox), granted folders answer /api/files.
      const filesApi = createFilesApi(
        async () => ({ files: [], available: false }),
        { indexedSearch: (q, limit) => indexer.search(q, limit), folderStats: () => indexer.stats() },
      )
      const res = await filesApi(new Request('http://localhost/api/files?q=budget'))
      const body = await res!.json()
      expect(body.available).toBe(true)
      expect(body.data.map((f: { name: string }) => f.name)).toEqual(['Budget 2026.pdf'])

      // Cancellation stops scanning immediately.
      const abort = new AbortController()
      abort.abort()
      const cancelled = await indexer.scanFolder(docs, 100, abort.signal)
      expect(cancelled.aborted).toBe(true)

      // Entry cap strictly bounds memory/work.
      const capped = createFolderIndexer({ home: root, maxEntriesPerFolder: 1 })
      const capScan = await capped.scanFolder(docs, 1)
      expect(capScan.entries).toHaveLength(1)
    }
    finally {
      releaseOrm()
      db1.close()
    }

    // Reopen database after simulated restart: SearchFolder survives and re-indexes.
    const db2 = openNativeDatabase({ path: dbPath, models })
    try {
      const indexer2 = createFolderIndexer({ home: root })
      const restored = await indexer2.reindex()
      expect(restored).toHaveLength(1)
      expect(restored[0]!.path).toBe(docs)
      expect(restored[0]!.accessStatus).toBe('active')
      expect(indexer2.search('budget')).toHaveLength(1)

      // Removing the directory surfaces recoverable 'missing' status instead of crashing.
      rmSync(docs, { recursive: true, force: true })
      const afterMissing = await indexer2.reindex()
      expect(afterMissing[0]!.accessStatus).toBe('missing')
      expect(indexer2.search('budget')).toHaveLength(0)
    }
    finally {
      releaseOrm()
      db2.close()
    }
  }
  finally {
    rmSync(root, { recursive: true, force: true })
  }
})
