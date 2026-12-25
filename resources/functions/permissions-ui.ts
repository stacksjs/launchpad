/**
 * Rex-style in-app macOS permission cards for Scout.
 *
 * Only covers macOS permissions Scout actually uses (Accessibility and Automation).
 * Each card explains why Scout needs the permission, points directly to the right
 * System Settings pane ("Open Privacy & Security"), lets the user verify immediately
 * ("Recheck"), or dismiss quietly for now ("Later").
 */

export type ScoutPermissionKind = 'accessibility' | 'automation'

export type PermissionCheckState =
  | 'granted'
  | 'denied'
  | 'undetermined'
  | 'restricted'
  | 'not-supported'
  | 'needs-action'

export type PermissionCardFeature =
  | 'windows'
  | 'contacts'
  | 'calendar'
  | 'music'
  | 'paste'
  | 'snippets'
  | 'system'
  | 'settings'

export interface PermissionCardContext {
  id: string
  kind: ScoutPermissionKind
  feature: PermissionCardFeature
  title: string
  panePath: string
  reason: string
  detail: string
  targetApp: string
  status: PermissionCheckState
  primaryLabel: string
  recheckLabel: string
  dismissLabel: string
}

export interface PermissionCardInput {
  kind: ScoutPermissionKind
  feature?: PermissionCardFeature
  targetApp?: string
  message?: string
  status?: PermissionCheckState
}

export const rexPermissionLabels = {
  open: 'Open Privacy & Security',
  recheck: 'Recheck',
  later: 'Later',
} as const

export function normalizePermissionState(raw: string | undefined | null): PermissionCheckState {
  switch (raw) {
    case 'granted':
    case 'denied':
    case 'undetermined':
    case 'restricted':
    case 'not-supported':
    case 'needs-action':
      return raw
    default:
      return 'needs-action'
  }
}

export function isPermissionGranted(status: string | undefined | null): boolean {
  return status === 'granted'
}

export function permissionStatusLabel(status: PermissionCheckState, sandboxed = false): string {
  if (sandboxed) return 'Unavailable in App Store build'
  switch (status) {
    case 'granted':
      return 'Granted'
    case 'denied':
      return 'Not granted'
    case 'restricted':
      return 'Restricted by macOS'
    case 'undetermined':
      return 'Not requested yet'
    case 'not-supported':
      return 'Unavailable'
    default:
      return 'Required'
  }
}

function defaultFeatureFor(kind: ScoutPermissionKind, targetApp: string): PermissionCardFeature {
  if (kind === 'accessibility') return 'windows'
  const app = targetApp.toLocaleLowerCase()
  if (app.includes('contact')) return 'contacts'
  if (app.includes('calendar')) return 'calendar'
  if (app.includes('music')) return 'music'
  return 'system'
}

function defaultTitleFor(kind: ScoutPermissionKind, targetApp: string): string {
  if (kind === 'accessibility') return 'Allow Accessibility for Scout'
  if (targetApp) return `Allow Automation for ${targetApp}`
  return 'Allow Automation for Scout'
}

function defaultReasonFor(kind: ScoutPermissionKind, feature: PermissionCardFeature, targetApp: string): string {
  if (kind === 'accessibility') {
    if (feature === 'snippets') {
      return 'Inline snippet expansion uses macOS Accessibility to detect your enabled snippet triggers in memory without recording or storing what you type.'
    }
    if (feature === 'paste') {
      return 'Pasting snippets directly into your previous app uses macOS Accessibility to send Command V after Scout hides. Your snippet is still copied to the clipboard.'
    }
    if (feature === 'windows') {
      return 'Window switching uses macOS Accessibility to list and focus open windows. Window titles stay in memory and are never stored.'
    }
    return 'Scout uses macOS Accessibility for window switching, snippet pasting, and optional inline snippet expansion. Nothing is logged or sent off this Mac.'
  }

  const appName = targetApp || (feature === 'contacts' ? 'Contacts' : feature === 'calendar' ? 'Calendar' : feature === 'music' ? 'Music' : 'System Events')
  if (feature === 'contacts') {
    return 'Searching People asks macOS Contacts through Automation so you can open or copy contact details. Contact records stay in memory and are never stored.'
  }
  if (feature === 'calendar') {
    return 'Upcoming events asks macOS Calendar through Automation so you can view and open events from the palette. Event details stay in memory and are never stored.'
  }
  if (feature === 'music') {
    return 'Music controls and library search ask the Music app through Automation. Track metadata stays in memory and is never stored.'
  }
  return `Scout needs macOS Automation permission to talk to ${appName}. Switch ${appName} on under Scout in Privacy & Security, then click Recheck.`
}

function defaultDetailFor(kind: ScoutPermissionKind, targetApp: string): string {
  if (kind === 'accessibility') {
    return 'Turn Scout on under System Settings > Privacy & Security > Accessibility, then click Recheck.'
  }
  if (targetApp) {
    return `Turn ${targetApp} on under Scout in System Settings > Privacy & Security > Automation, then click Recheck.`
  }
  return 'Enable the app switches under Scout in System Settings > Privacy & Security > Automation, then click Recheck.'
}

/** Build a Rex-style permission card descriptor for a given macOS permission and feature context. */
export function buildPermissionCard(input: PermissionCardInput): PermissionCardContext {
  const targetApp = (input.targetApp ?? '').trim()
  const feature = input.feature ?? defaultFeatureFor(input.kind, targetApp)
  const status = input.status ?? 'needs-action'
  const panePath = input.kind === 'accessibility'
    ? 'System Settings > Privacy & Security > Accessibility'
    : 'System Settings > Privacy & Security > Automation'
  const cleanMessage = (input.message ?? '').trim()
  return {
    id: `${input.kind}:${feature}:${targetApp.toLocaleLowerCase()}`,
    kind: input.kind,
    feature,
    title: defaultTitleFor(input.kind, targetApp),
    panePath,
    reason: defaultReasonFor(input.kind, feature, targetApp),
    detail: cleanMessage || defaultDetailFor(input.kind, targetApp),
    targetApp,
    status,
    primaryLabel: rexPermissionLabels.open,
    recheckLabel: rexPermissionLabels.recheck,
    dismissLabel: rexPermissionLabels.later,
  }
}

/** Extract a Rex permission card from any thrown PermissionError / SourceError, or null for regular errors. */
export function permissionCardFromError(reason: unknown, feature?: PermissionCardFeature): PermissionCardContext | null {
  if (!reason || typeof reason !== 'object') return null
  const err = reason as { permission?: unknown, targetApp?: unknown, message?: unknown }
  if (err.permission !== 'accessibility' && err.permission !== 'automation') return null
  const targetApp = typeof err.targetApp === 'string' ? err.targetApp : ''
  const message = typeof err.message === 'string' ? err.message : ''
  return buildPermissionCard({
    kind: err.permission,
    feature,
    targetApp,
    message,
    status: 'denied',
  })
}

/** Compute the deferral key used when the user clicks "Later" on a permission card. */
export function permissionDeferralKey(card: Pick<PermissionCardContext, 'kind' | 'targetApp'>): string {
  return card.targetApp ? `${card.kind}:${card.targetApp.toLocaleLowerCase()}` : card.kind
}

export interface PermissionRecheckOutcome {
  granted: boolean
  status: PermissionCheckState
  feedback: string
}

/** Produce user-facing inline feedback after a user clicks "Recheck" on a permission card. */
export function describePermissionRecheck(
  kind: ScoutPermissionKind,
  status: PermissionCheckState,
  targetApp = '',
): PermissionRecheckOutcome {
  if (status === 'granted') {
    return {
      granted: true,
      status,
      feedback: kind === 'accessibility'
        ? 'Accessibility permission is enabled.'
        : `${targetApp || 'Automation'} permission is enabled.`,
    }
  }
  if (status === 'restricted') {
    return {
      granted: false,
      status,
      feedback: 'This permission is restricted by a macOS profile or administrator policy.',
    }
  }
  return {
    granted: false,
    status,
    feedback: kind === 'accessibility'
      ? 'Still not granted. Turn Scout on under Privacy & Security > Accessibility, then click Recheck.'
      : `Still not granted. Turn ${targetApp || 'the target app'} on under Scout in Privacy & Security > Automation, then click Recheck.`,
  }
}
