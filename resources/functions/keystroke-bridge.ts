export interface KeystrokeModifiers {
  cmd?: boolean
  ctrl?: boolean
  alt?: boolean
  shift?: boolean
}

export interface NativeKeystrokeEvent {
  key: string
  keyCode?: number
  modifiers?: KeystrokeModifiers
  synthetic?: boolean
  secureInput?: boolean
  timestamp?: number
}

export interface KeystrokeForwardPayload {
  key?: string
  keyCode?: number
  modifiers?: KeystrokeModifiers
  synthetic?: boolean
  secureInput?: boolean
  reset?: boolean
  timestamp?: number
}

export type KeystrokeBridgeMode = 'craft-cgeventtap' | 'unavailable'

export interface KeystrokeBridgeStatus {
  available: boolean
  active: boolean
  mode: KeystrokeBridgeMode
  reason: string
}

export interface KeystrokeTapStartResult {
  ok: boolean
  reason?: string
}

export interface KeystrokeTapAdapter {
  readonly mode: KeystrokeBridgeMode
  readonly available: boolean
  start: (onEvent: (event: NativeKeystrokeEvent) => void) => Promise<KeystrokeTapStartResult> | KeystrokeTapStartResult
  stop: () => Promise<void> | void
}

export interface CraftKeystrokeTapNative {
  start?: () => Promise<{ ok?: boolean, active?: boolean, reason?: string } | boolean | void> | { ok?: boolean, active?: boolean, reason?: string } | boolean | void
  stop?: () => Promise<void> | void
  status?: () => Promise<{ active?: boolean, accessibilityGranted?: boolean, inputMonitoringGranted?: boolean, secureInput?: boolean } | null>
  onKeystroke?: (cb: (event: unknown) => void) => (() => void) | void
}

export interface CraftKeystrokeHost {
  craft?: {
    keystrokeTap?: CraftKeystrokeTapNative
    eventTap?: CraftKeystrokeTapNative
  }
  addEventListener?: (type: string, listener: (event: unknown) => void) => void
  removeEventListener?: (type: string, listener: (event: unknown) => void) => void
}

const allowedSpecialKeys = new Set([
  'Backspace',
  'Enter',
  'Tab',
  'Escape',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
])

const unavailableBridgeReason = 'Craft native CGEventTap bridge is not present in this runtime.'
const maxPendingEvents = 64

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function readModifiers(value: unknown): KeystrokeModifiers | undefined {
  if (!isRecord(value)) return undefined
  const modifiers: KeystrokeModifiers = {}
  if (typeof value.cmd === 'boolean') modifiers.cmd = value.cmd
  if (typeof value.ctrl === 'boolean') modifiers.ctrl = value.ctrl
  if (typeof value.alt === 'boolean') modifiers.alt = value.alt
  if (typeof value.shift === 'boolean') modifiers.shift = value.shift
  return Object.keys(modifiers).length > 0 ? modifiers : undefined
}

/**
 * Validate and normalize one volatile in-memory keystroke payload from Craft's CGEventTap bridge.
 * Never logs or persists input.
 */
export function normalizeKeystrokeEvent(raw: unknown): NativeKeystrokeEvent | null {
  if (!isRecord(raw)) return null
  const payload = isRecord(raw.detail) ? raw.detail : raw
  const secureInput = payload.secureInput === true
  const synthetic = payload.synthetic === true
  const timestamp = typeof payload.timestamp === 'number' && Number.isFinite(payload.timestamp)
    ? payload.timestamp
    : undefined
  const keyCode = typeof payload.keyCode === 'number' && Number.isFinite(payload.keyCode)
    ? payload.keyCode
    : undefined
  const modifiers = readModifiers(payload.modifiers)

  if (secureInput) {
    return { key: '', secureInput: true, synthetic, ...(keyCode !== undefined ? { keyCode } : {}), ...(modifiers ? { modifiers } : {}), ...(timestamp !== undefined ? { timestamp } : {}) }
  }

  if (typeof payload.key !== 'string') return null
  const key = payload.key
  if (key.length !== 1 && !allowedSpecialKeys.has(key)) return null

  return {
    key,
    synthetic,
    secureInput: false,
    ...(keyCode !== undefined ? { keyCode } : {}),
    ...(modifiers ? { modifiers } : {}),
    ...(timestamp !== undefined ? { timestamp } : {}),
  }
}

export type KeystrokeAction =
  | { action: 'ignore', reason: 'synthetic' | 'unsupported' }
  | { action: 'reset', reason: 'secure-input' | 'modifier' | 'boundary-key' }
  | { action: 'feed', key: string }

/** Classify a normalized keystroke strictly in memory before touching `InlineSnippetMatcher`. */
export function classifyKeystrokeForMatcher(event: NativeKeystrokeEvent): KeystrokeAction {
  if (event.synthetic) return { action: 'ignore', reason: 'synthetic' }
  if (event.secureInput) return { action: 'reset', reason: 'secure-input' }
  if (event.modifiers?.cmd || event.modifiers?.ctrl) return { action: 'reset', reason: 'modifier' }
  if (event.key === 'Escape' || event.key === 'Enter' || event.key === 'Tab' || event.key.startsWith('Arrow')) {
    return { action: 'reset', reason: 'boundary-key' }
  }
  if (event.key === 'Backspace' || event.key.length === 1) return { action: 'feed', key: event.key }
  return { action: 'ignore', reason: 'unsupported' }
}

/**
 * Detect the opt-in Craft native `CGEventTap` bridge (`window.craft.keystrokeTap` or `window.craft.eventTap`).
 * Returns a safe no-op unavailable adapter when running in browsers, tests, or Craft runtimes without the tap.
 */
export function detectCraftKeystrokeTap(host: CraftKeystrokeHost | undefined = globalThis as unknown as CraftKeystrokeHost): KeystrokeTapAdapter {
  const nativeTap = host?.craft?.keystrokeTap ?? host?.craft?.eventTap
  if (!nativeTap || typeof nativeTap.start !== 'function') {
    return {
      mode: 'unavailable',
      available: false,
      start: () => ({ ok: false, reason: unavailableBridgeReason }),
      stop: () => {},
    }
  }

  let detachListener: (() => void) | null = null

  const detach = () => {
    if (!detachListener) return
    try { detachListener() }
    catch { /* listener already detached */ }
    detachListener = null
  }

  return {
    mode: 'craft-cgeventtap',
    available: true,
    async start(onEvent) {
      detach()
      const handleRaw = (raw: unknown) => {
        const normalized = normalizeKeystrokeEvent(raw)
        if (normalized) onEvent(normalized)
      }

      if (typeof nativeTap.onKeystroke === 'function') {
        const stopDirect = nativeTap.onKeystroke(handleRaw)
        if (typeof stopDirect === 'function') detachListener = stopDirect
      }
      if (!detachListener && typeof host?.addEventListener === 'function') {
        host.addEventListener('craft:keystroke', handleRaw)
        detachListener = () => { host.removeEventListener?.('craft:keystroke', handleRaw) }
      }

      try {
        const result = await nativeTap.start?.()
        if (result === false) {
          detach()
          return { ok: false, reason: 'Craft declined to start the global CGEventTap.' }
        }
        if (isRecord(result) && result.ok === false) {
          detach()
          return {
            ok: false,
            reason: typeof result.reason === 'string' && result.reason.trim()
              ? result.reason.trim()
              : 'Craft declined to start the global CGEventTap.',
          }
        }
        return { ok: true }
      }
      catch (reason) {
        detach()
        return {
          ok: false,
          reason: reason instanceof Error ? reason.message : 'Craft CGEventTap failed to start.',
        }
      }
    },
    async stop() {
      detach()
      try { await nativeTap.stop?.() }
      catch { /* already stopped */ }
    },
  }
}

export interface KeystrokeBridgeControllerOptions {
  adapter?: KeystrokeTapAdapter
  dispatch: (payload: KeystrokeForwardPayload) => Promise<{ expanded?: boolean } | void>
  reportState?: (state: KeystrokeBridgeStatus) => Promise<void> | void
  suppressMs?: number
  now?: () => number
}

/**
 * Coordinates the Craft native CGEventTap lifecycle from the renderer and forwards volatile
 * keystrokes in FIFO order with post-expansion synthetic suppression and clean fallback.
 */
export function createKeystrokeBridgeController(options: KeystrokeBridgeControllerOptions) {
  const adapter = options.adapter ?? detectCraftKeystrokeTap()
  const suppressMs = Math.max(0, options.suppressMs ?? 180)
  const now = options.now ?? (() => Date.now())

  let active = false
  let disposed = false
  let reason = adapter.available ? '' : unavailableBridgeReason
  let suppressUntil = 0
  let draining = false
  let queue: KeystrokeForwardPayload[] = []

  function state(): KeystrokeBridgeStatus {
    return {
      available: adapter.available,
      active,
      mode: adapter.mode,
      reason,
    }
  }

  async function publishState() {
    if (!options.reportState) return
    try { await options.reportState(state()) }
    catch { /* backend state sync is best effort */ }
  }

  async function drain() {
    if (draining) return
    draining = true
    try {
      while (queue.length > 0 && active && !disposed) {
        const next = queue.shift()!
        if (now() < suppressUntil && !next.reset) continue
        try {
          const outcome = await options.dispatch(next)
          if (outcome && outcome.expanded) {
            suppressUntil = now() + suppressMs
            queue = []
          }
        }
        catch {
          // Drop failed volatile keystroke without logging or stalling subsequent input.
        }
      }
    }
    finally {
      draining = false
    }
  }

  function handleNativeEvent(event: NativeKeystrokeEvent) {
    if (!active || disposed) return
    const action = classifyKeystrokeForMatcher(event)
    if (action.action === 'ignore') return
    if (now() < suppressUntil && action.action !== 'reset') return

    const payload: KeystrokeForwardPayload = action.action === 'reset'
      ? { reset: true, secureInput: event.secureInput, modifiers: event.modifiers, timestamp: event.timestamp }
      : { key: action.key, keyCode: event.keyCode, modifiers: event.modifiers, timestamp: event.timestamp }

    if (queue.length >= maxPendingEvents) queue.shift()
    queue.push(payload)
    void drain()
  }

  async function sync(shouldRun: boolean): Promise<KeystrokeBridgeStatus> {
    if (disposed) return state()
    if (!adapter.available) {
      active = false
      reason = unavailableBridgeReason
      await publishState()
      return state()
    }

    if (shouldRun && !active) {
      const outcome = await adapter.start(handleNativeEvent)
      active = outcome.ok
      reason = outcome.ok ? '' : (outcome.reason || 'Craft CGEventTap could not be started.')
      await publishState()
      return state()
    }

    if (!shouldRun && active) {
      active = false
      queue = []
      suppressUntil = 0
      reason = ''
      await adapter.stop()
      await publishState()
      return state()
    }

    await publishState()
    return state()
  }

  async function stop(): Promise<void> {
    disposed = true
    queue = []
    suppressUntil = 0
    if (active) {
      active = false
      await adapter.stop()
    }
    await publishState()
  }

  return { sync, stop, state }
}
