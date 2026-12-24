export type FolderAccessStatus = 'active' | 'revoked' | 'missing'

export interface SearchFolderRecord {
  id: number
  path: string
  label: string
  enabled: boolean
  accessStatus: FolderAccessStatus
  indexedCount: number
  lastIndexedAt: number
}

const excludedNames = new Set([
  'node_modules',
  '__pycache__',
  'Pods',
  'zig-cache',
  'Library',
  'DerivedData',
  'target',
  '.git',
  '.hg',
  '.svn',
  '.venv',
  'venv',
  'vendor',
])

const packageSuffixes = [
  '.app',
  '.photoslibrary',
  '.framework',
  '.bundle',
  '.xcodeproj',
  '.xcworkspace',
  '.fcpbundle',
  '.imovielibrary',
  '.logicx',
  '.band',
  '.musiclibrary',
  '.sparsebundle',
  '.rtfd',
]

const forbiddenRoots = new Set(['/', '/System', '/Library', '/private', '/usr', '/bin', '/sbin', '/var', '/etc', '/dev'])

/** True when a directory or file entry should be excluded from bounded user-folder indexing. */
export function shouldSkipFolderEntry(name: string): boolean {
  if (!name || name.startsWith('.')) return true
  if (excludedNames.has(name)) return true
  const lower = name.toLocaleLowerCase()
  return packageSuffixes.some(suffix => lower.endsWith(suffix))
}

/** Validate a user-selected folder path before storing or indexing it. */
export function validateSearchFolderPath(raw: string): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim().replace(/\/+$/, '') || '/'
  if (!trimmed.startsWith('/') || trimmed.includes('\0') || trimmed.split('/').includes('..')) return null
  if (trimmed.length > 1024) return null
  if (forbiddenRoots.has(trimmed)) return null
  return trimmed
}

/** Short display label for a granted folder path. */
export function searchFolderLabel(path: string, home = ''): string {
  const normalized = path.replace(/\/+$/, '')
  if (home && normalized === home.replace(/\/+$/, '')) return 'Home (~)'
  const parts = normalized.split('/').filter(Boolean)
  return parts.at(-1) || normalized || '/'
}

/** Human-readable status line for Settings > Search folders. */
export function describeFolderStatus(status: FolderAccessStatus, indexedCount: number): string {
  if (status === 'revoked') return 'Access revoked — re-grant access to resume searching this folder'
  if (status === 'missing') return 'Folder not found on disk'
  return indexedCount > 0 ? `Active · ${indexedCount.toLocaleString()} ${indexedCount === 1 ? 'item' : 'items'} indexed` : 'Active · Ready to index'
}

/** Normalize raw ORM/API rows (handling snake_case or camelCase attributes). */
export function normalizeSearchFolder(row: Record<string, unknown>): SearchFolderRecord {
  const path = String(row.path ?? '')
  const rawStatus = String(row.accessStatus ?? row.access_status ?? 'active')
  const accessStatus: FolderAccessStatus = rawStatus === 'revoked' || rawStatus === 'missing' ? rawStatus : 'active'
  return {
    id: Number(row.id ?? 0),
    path,
    label: String(row.label ?? '') || searchFolderLabel(path),
    enabled: Boolean(row.enabled ?? true),
    accessStatus,
    indexedCount: Math.max(0, Number(row.indexedCount ?? row.indexed_count ?? 0) || 0),
    lastIndexedAt: Math.max(0, Number(row.lastIndexedAt ?? row.last_indexed_at ?? 0) || 0),
  }
}
