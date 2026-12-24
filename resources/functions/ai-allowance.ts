/**
 * Pure, deterministic AI subscription allowance and idempotent usage accounting.
 *
 * Kept strictly separate from local launcher activity (`LauncherActivity`) so future
 * StoreKit / Stacks Commerce billing meters never mix with on-device usage stats.
 */

export type SubscriptionPlanId = 'free' | 'pro' | 'pro_plus'
export type ModelTier = 'fast' | 'balanced' | 'frontier'

export interface SubscriptionPlan {
  id: SubscriptionPlanId
  name: string
  monthlyPriceUsd: number
  /** Included allowance per billing cycle in integer micro-credits (1 credit = 1,000 micro-credits). */
  includedMicroCredits: number
  maxProviderCostUsd: number
}

export const MICRO_CREDITS_PER_CREDIT = 1000

export const subscriptionPlans: Record<SubscriptionPlanId, SubscriptionPlan> = {
  free: { id: 'free', name: 'Free (Local)', monthlyPriceUsd: 0, includedMicroCredits: 0, maxProviderCostUsd: 0 },
  pro: { id: 'pro', name: 'Scout Pro', monthlyPriceUsd: 8, includedMicroCredits: 1_000 * MICRO_CREDITS_PER_CREDIT, maxProviderCostUsd: 2.0 },
  pro_plus: { id: 'pro_plus', name: 'Scout Pro+', monthlyPriceUsd: 18, includedMicroCredits: 3_000 * MICRO_CREDITS_PER_CREDIT, maxProviderCostUsd: 5.5 },
}

/** Weighted token rates: output tokens cost 3x input tokens; expressed in micro-credits per 1,000 weighted tokens. */
const microCreditsPerThousandWeightedTokens: Record<ModelTier, number> = {
  fast: 500,
  balanced: 2500,
  frontier: 6667,
}

export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  tier: ModelTier
}

/** Compute deterministic integer micro-credit cost for a single AI request. */
export function computeMicroCreditCost(usage: TokenUsage): number {
  const input = Math.max(0, Math.floor(usage.inputTokens))
  const output = Math.max(0, Math.floor(usage.outputTokens))
  const weighted = input + output * 3
  if (weighted === 0) return 0
  const rate = microCreditsPerThousandWeightedTokens[usage.tier]
  return Math.max(1, Math.ceil((weighted * rate) / 1000))
}

export type ReservationStatus = 'reserved' | 'settled' | 'released'

export interface AllowanceEntry {
  requestId: string
  reservedMicroCredits: number
  settledMicroCredits: number
  status: ReservationStatus
  createdAt: number
  settledAt?: number
}

export interface AllowanceSnapshot {
  planId: SubscriptionPlanId
  periodStart: number
  periodEnd: number
  includedMicroCredits: number
  usedMicroCredits: number
  reservedMicroCredits: number
  remainingMicroCredits: number
  remainingCredits: number
  percentUsed: number
  warningLevel: 'none' | 'approaching' | 'exhausted'
  consentGranted: boolean
}

export interface ReserveResult {
  ok: boolean
  idempotent: boolean
  reason?: 'no-consent' | 'period-expired' | 'insufficient-allowance' | 'invalid-request-id'
  entry?: AllowanceEntry
}

/**
 * Idempotent per-period allowance ledger.
 *
 * Guarantee: repeating `reserve`, `settle`, or `release` with the same `requestId`
 * never charges or consumes credits more than once.
 */
export class AllowanceLedger {
  private plan: SubscriptionPlan
  private periodStart: number
  private periodEnd: number
  private consentGranted: boolean
  private readonly entries = new Map<string, AllowanceEntry>()

  constructor(options: { planId: SubscriptionPlanId, periodStart: number, periodEnd: number, consentGranted?: boolean }) {
    this.plan = subscriptionPlans[options.planId]
    this.periodStart = options.periodStart
    this.periodEnd = options.periodEnd
    this.consentGranted = options.consentGranted === true
  }

  setConsent(granted: boolean): void {
    this.consentGranted = granted
  }

  /** Upgrade or change plan within the active period while preserving settled usage. */
  changePlan(planId: SubscriptionPlanId, periodStart = this.periodStart, periodEnd = this.periodEnd): void {
    const newPeriod = periodStart !== this.periodStart || periodEnd !== this.periodEnd
    this.plan = subscriptionPlans[planId]
    this.periodStart = periodStart
    this.periodEnd = periodEnd
    if (newPeriod) this.entries.clear()
  }

  /** Current snapshot of committed + in-flight usage and threshold state. */
  snapshot(): AllowanceSnapshot {
    let used = 0
    let reserved = 0
    for (const entry of this.entries.values()) {
      if (entry.status === 'settled') used += entry.settledMicroCredits
      else if (entry.status === 'reserved') reserved += entry.reservedMicroCredits
    }
    const included = this.plan.includedMicroCredits
    const committed = used + reserved
    const remaining = Math.max(0, included - committed)
    const percentUsed = included > 0 ? Math.min(100, Math.round((committed / included) * 100)) : 100
    const warningLevel: AllowanceSnapshot['warningLevel'] = included === 0 || remaining === 0
      ? 'exhausted'
      : percentUsed >= 80
        ? 'approaching'
        : 'none'
    return {
      planId: this.plan.id,
      periodStart: this.periodStart,
      periodEnd: this.periodEnd,
      includedMicroCredits: included,
      usedMicroCredits: used,
      reservedMicroCredits: reserved,
      remainingMicroCredits: remaining,
      remainingCredits: Math.floor(remaining / MICRO_CREDITS_PER_CREDIT),
      percentUsed,
      warningLevel,
      consentGranted: this.consentGranted,
    }
  }

  /** Reserve estimated micro-credits before sending a request. Idempotent on `requestId`. */
  reserve(requestId: string, estimatedMicroCredits: number, now = Date.now()): ReserveResult {
    const id = requestId.trim()
    if (!id) return { ok: false, idempotent: false, reason: 'invalid-request-id' }
    const existing = this.entries.get(id)
    if (existing) return { ok: true, idempotent: true, entry: { ...existing } }
    if (!this.consentGranted) return { ok: false, idempotent: false, reason: 'no-consent' }
    if (now < this.periodStart || now >= this.periodEnd) return { ok: false, idempotent: false, reason: 'period-expired' }
    const estimate = Math.max(1, Math.ceil(estimatedMicroCredits))
    if (this.snapshot().remainingMicroCredits < estimate) return { ok: false, idempotent: false, reason: 'insufficient-allowance' }
    const entry: AllowanceEntry = { requestId: id, reservedMicroCredits: estimate, settledMicroCredits: 0, status: 'reserved', createdAt: now }
    this.entries.set(id, entry)
    return { ok: true, idempotent: false, entry: { ...entry } }
  }

  /** Settle a reserved request with actual usage. Repeated calls for the same `requestId` are no-ops. */
  settle(requestId: string, actualUsage: TokenUsage, now = Date.now()): AllowanceEntry | null {
    const entry = this.entries.get(requestId.trim())
    if (!entry) return null
    if (entry.status !== 'reserved') return { ...entry }
    entry.settledMicroCredits = computeMicroCreditCost(actualUsage)
    entry.status = 'settled'
    entry.settledAt = now
    return { ...entry }
  }

  /** Release a reservation when an upstream call fails before consuming tokens. Idempotent. */
  release(requestId: string, now = Date.now()): AllowanceEntry | null {
    const entry = this.entries.get(requestId.trim())
    if (!entry) return null
    if (entry.status !== 'reserved') return { ...entry }
    entry.settledMicroCredits = 0
    entry.status = 'released'
    entry.settledAt = now
    return { ...entry }
  }
}
