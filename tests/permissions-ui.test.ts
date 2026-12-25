import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'bun:test'
import { PermissionError, describeScriptFailure } from '../resources/functions/applescript'
import { SourceError } from '../resources/functions/sources'
import {
  buildPermissionCard,
  describePermissionRecheck,
  isPermissionGranted,
  normalizePermissionState,
  permissionCardFromError,
  permissionDeferralKey,
  permissionStatusLabel,
  rexPermissionLabels,
} from '../resources/functions/permissions-ui'

test('builds Rex-style permission cards with Open Privacy & Security, Recheck, and Later labels', () => {
  const axWindows = buildPermissionCard({ kind: 'accessibility', feature: 'windows', status: 'denied' })
  expect(axWindows.title).toBe('Allow Accessibility for Scout')
  expect(axWindows.panePath).toBe('System Settings > Privacy & Security > Accessibility')
  expect(axWindows.primaryLabel).toBe('Open Privacy & Security')
  expect(axWindows.recheckLabel).toBe('Recheck')
  expect(axWindows.dismissLabel).toBe('Later')
  expect(axWindows.reason).toContain('Window switching')

  const snippets = buildPermissionCard({ kind: 'accessibility', feature: 'snippets', status: 'undetermined' })
  expect(snippets.reason).toContain('Inline snippet expansion')

  const contacts = buildPermissionCard({ kind: 'automation', feature: 'contacts', targetApp: 'Contacts', status: 'denied' })
  expect(contacts.title).toBe('Allow Automation for Contacts')
  expect(contacts.panePath).toBe('System Settings > Privacy & Security > Automation')
  expect(contacts.reason).toContain('Contacts')
  expect(contacts.detail).toContain('Contacts')
})

test('extracts Rex permission cards from PermissionError and SourceError, ignoring non-permission errors', () => {
  const autoFailure = describeScriptFailure('Calendar', { ok: false, error: { code: -1743 } })
  expect(autoFailure.permission).toBe('automation')
  expect(autoFailure.targetApp).toBe('Calendar')

  const autoCard = permissionCardFromError(new SourceError(autoFailure.message, autoFailure.permission, autoFailure.targetApp), 'calendar')
  expect(autoCard).not.toBeNull()
  expect(autoCard?.kind).toBe('automation')
  expect(autoCard?.targetApp).toBe('Calendar')
  expect(autoCard?.title).toBe('Allow Automation for Calendar')
  expect(autoCard?.primaryLabel).toBe(rexPermissionLabels.open)

  const axFailure = describeScriptFailure('System Events', { ok: false, error: { code: -25211 } })
  const axCard = permissionCardFromError(new PermissionError(axFailure.message, axFailure.permission, axFailure.targetApp), 'windows')
  expect(axCard?.kind).toBe('accessibility')
  expect(axCard?.panePath).toBe('System Settings > Privacy & Security > Accessibility')

  // Regular operational errors must never open a permission card.
  const notRunning = describeScriptFailure('Music', { ok: false, error: { code: -600 } })
  expect(permissionCardFromError(new SourceError(notRunning.message, notRunning.permission, notRunning.targetApp), 'music')).toBeNull()
  expect(permissionCardFromError(new Error('Network offline'))).toBeNull()
  expect(permissionCardFromError(null)).toBeNull()
})

test('status normalization, labels, deferral keys, and recheck feedback handle granted, denied, restricted, and sandbox states', () => {
  expect(isPermissionGranted('granted')).toBe(true)
  expect(isPermissionGranted('denied')).toBe(false)
  expect(normalizePermissionState('granted')).toBe('granted')
  expect(normalizePermissionState('weird-state')).toBe('needs-action')

  expect(permissionStatusLabel('granted')).toBe('Granted')
  expect(permissionStatusLabel('denied')).toBe('Not granted')
  expect(permissionStatusLabel('restricted')).toBe('Restricted by macOS')
  expect(permissionStatusLabel('denied', true)).toBe('Unavailable in App Store build')

  expect(permissionDeferralKey({ kind: 'accessibility', targetApp: '' })).toBe('accessibility')
  expect(permissionDeferralKey({ kind: 'automation', targetApp: 'Contacts' })).toBe('automation:contacts')

  expect(describePermissionRecheck('accessibility', 'granted')).toEqual({
    granted: true,
    status: 'granted',
    feedback: 'Accessibility permission is enabled.',
  })
  expect(describePermissionRecheck('accessibility', 'denied').granted).toBe(false)
  expect(describePermissionRecheck('automation', 'denied', 'Music').feedback).toContain('Music')
  expect(describePermissionRecheck('accessibility', 'restricted').feedback).toContain('restricted')
})

test('Rex permission card copy and launcher.stx permission markup contain zero em-dashes or en-dashes', () => {
  const features = ['windows', 'contacts', 'calendar', 'music', 'paste', 'snippets', 'system', 'settings'] as const
  for (const feature of features) {
    for (const kind of ['accessibility', 'automation'] as const) {
      const card = buildPermissionCard({ kind, feature, targetApp: kind === 'automation' ? 'Contacts' : '' })
      const text = [card.title, card.panePath, card.reason, card.detail, card.primaryLabel, card.recheckLabel, card.dismissLabel].join(' ')
      expect(text).not.toMatch(/[—–]/)
    }
  }

  const view = readFileSync(join(import.meta.dir, '..', 'resources', 'views', 'launcher.stx'), 'utf8')
  expect(view).toContain('rex-permission-card')
  expect(view).toContain('recheckPermissionCard()')
  expect(view).toContain('dismissPermissionCardLater()')
  expect(view).toContain('recheckSettingsPermission(')
})
