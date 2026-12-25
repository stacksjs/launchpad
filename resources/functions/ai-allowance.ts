import { zonedCalendarDate } from '@stacksjs/commerce/cadence'

/**
 * Pure, deterministic AI subscription allowance, reset period calculations, and idempotent usage accounting.
 *
 * Kept strictly separate from local launcher activity (`LauncherActivity`) so
 * StoreKit / Stacks Commerce billing meters never mix with on-device usage stats.
 */

export type SubscriptionPlanId = 'free' | 'pro' | 'pro_plus'
export type ModelTier = 'fast' | 'balanced' | 'frontier'
export type BillingInterval = 'monthly' | 'yearly'
export type BillingChannel = 'none' | 'storekit' | 'stacks_commerce'
export type SubscriptionStatus = 'free' | 'active' | 'canceled' | 'grace_period' | 'expired' | 'revoked'

export interface SubscriptionPlan {
  id: SubscriptionPlanId
  name: string
  monthlyPriceUsd: number
  yearlyPriceUsd: number
  /** Included allowance per monthly cycle in integer micro-credits (1 credit = 1,000 micro-credits). */
  includedMicroCredits: number
  maxProviderCostUsd: number
}

export interface SubscriptionProduct {
  productId: string
  planId: Exclude<SubscriptionPlanId, 'free'>
  interval: BillingInterval
  priceUsd: number
  displayPrice: string
}

export const MICRO_CREDITS_PER_CREDIT = 1000

export const subscriptionPlans: Record<SubscriptionPlanId, SubscriptionPlan> = {
  free: { id: 'free', name: 'Free (Local)', monthlyPriceUsd: 0, yearlyPriceUsd: 0, includedMicroCredits: 0, maxProviderCostUsd: 0 },
  pro: { id: 'pro', name: 'Scout Pro', monthlyPriceUsd: 8, yearlyPriceUsd: 79, includedMicroCredits: 1_000 * MICRO_CREDITS_PER_CREDIT, maxProviderCostUsd: 2.0 },
  pro_plus: { id: 'pro_plus', name: 'Scout Pro+', monthlyPriceUsd: 18, yearlyPriceUsd: 179, includedMicroCredits: 3_000 * MICRO_CREDITS_PER_CREDIT, maxProviderCostUsd: 5.5 },
}

export const subscriptionProducts: readonly SubscriptionProduct[] = [
  { productId: 'com.stacksjs.launchpad.pro.monthly', planId: 'pro', interval: 'monthly', priceUsd: 8, displayPrice: '$8 / month' },
  { productId: 'com.stacksjs.launchpad.pro.yearly', planId: 'pro', interval: 'yearly', priceUsd: 79, displayPrice: '$79 / year' },
  { productId: 'com.stacksjs.launchpad.proplus.monthly', planId: 'pro_plus', interval: 'monthly', priceUsd: 18, displayPrice: '$18 / month' },
  { productId: 'com.stacksjs.launchpad.proplus.yearly', planId: 'pro_plus', interval: 'yearly', priceUsd: 179, displayPrice: '$179 / year' },
]

export function planForProductId(productId: string): SubscriptionProduct | null {
  const clean = (productId ?? '').trim()
  return subscriptionProducts.find(item => item.productId === clean) ?? null
}

export function productIdForPlan(planId: SubscriptionPlanId, interval: BillingInterval = 'monthly'): string {
  if (planId === 'free') return ''
  return subscriptionProducts.find(item => item.planId === planId && item.interval === interval)?.productId ?? ''
}

/** App Review Guideline 3.1.1: Mac App Store builds bill via StoreKit 2; direct builds use Stacks Commerce. */
export function resolveBillingChannel(sandboxed: boolean): BillingChannel {
  return sandboxed ? 'storekit' : 'stacks_commerce'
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

function addMonthsClampedUtc(anchorMs: number, monthsToAdd: number): number {
  const base = new Date(anchorMs)
  const year = base.getUTCFullYear()
  const month = base.getUTCMonth() + monthsToAdd
  const targetYear = year + Math.floor(month / 12)
  const targetMonth = ((month % 12) + 12) % 12
  const maxDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()
  const day = Math.min(base.getUTCDate(), maxDay)
  return Date.UTC(
    targetYear,
    targetMonth,
    day,
    base.getUTCHours(),
    base.getUTCMinutes(),
    base.getUTCSeconds(),
    base.getUTCMilliseconds(),
  )
}

export interface BillingPeriodWindow {
  periodStart: number
  periodEnd: number
  cyclesElapsed: number
}

/**
 * Compute the active monthly allowance cycle anchored to `anchorMs`, clamping end-of-month dates
 * (e.g. Jan 31 -> Feb 28/29 -> Mar 31) and stepping cleanly past multiple elapsed periods.
 */
export function computeAllowanceCycle(anchorMs: number, nowMs: number): BillingPeriodWindow {
  const safeAnchor = Number.isFinite(anchorMs) && anchorMs > 0 ? anchorMs : nowMs
  if (nowMs <= safeAnchor) {
    return {
      periodStart: safeAnchor,
      periodEnd: addMonthsClampedUtc(safeAnchor, 1),
      cyclesElapsed: 0,
    }
  }
  const anchorDate = new Date(safeAnchor)
  const nowDate = new Date(nowMs)
  let step = Math.max(0, (nowDate.getUTCFullYear() - anchorDate.getUTCFullYear()) * 12 + (nowDate.getUTCMonth() - anchorDate.getUTCMonth()))
  while (addMonthsClampedUtc(safeAnchor, step) > nowMs && step > 0) step--
  while (addMonthsClampedUtc(safeAnchor, step + 1) <= nowMs) step++
  return {
    periodStart: addMonthsClampedUtc(safeAnchor, step),
    periodEnd: addMonthsClampedUtc(safeAnchor, step + 1),
    cyclesElapsed: step,
  }
}

/** Compute a monthly or yearly subscription renewal window anchored to `anchorMs`. */
export function computeBillingPeriod(anchorMs: number, nowMs: number, interval: BillingInterval = 'monthly'): BillingPeriodWindow {
  if (interval === 'monthly') return computeAllowanceCycle(anchorMs, nowMs)
  const safeAnchor = Number.isFinite(anchorMs) && anchorMs > 0 ? anchorMs : nowMs
  if (nowMs <= safeAnchor) {
    return {
      periodStart: safeAnchor,
      periodEnd: addMonthsClampedUtc(safeAnchor, 12),
      cyclesElapsed: 0,
    }
  }
  let years = Math.max(0, new Date(nowMs).getUTCFullYear() - new Date(safeAnchor).getUTCFullYear())
  while (addMonthsClampedUtc(safeAnchor, years * 12) > nowMs && years > 0) years--
  while (addMonthsClampedUtc(safeAnchor, (years + 1) * 12) <= nowMs) years++
  return {
    periodStart: addMonthsClampedUtc(safeAnchor, years * 12),
    periodEnd: addMonthsClampedUtc(safeAnchor, (years + 1) * 12),
    cyclesElapsed: years,
  }
}

const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

/** Format a transparent reset countdown using Stacks Commerce calendar date resolution. */
export function formatResetCountdown(periodEnd: number, nowMs = Date.now(), timezone = 'UTC'): string {
  if (!Number.isFinite(periodEnd) || periodEnd <= 0) return 'No active billing cycle'
  const { date } = zonedCalendarDate(new Date(periodEnd), timezone)
  const [, monthStr, dayStr] = date.split('-')
  const monthIdx = Math.max(0, Math.min(11, Number(monthStr) - 1))
  const dayNum = Number(dayStr)
  const dateLabel = `${monthLabels[monthIdx]} ${dayNum}`
  const remainingMs = periodEnd - nowMs
  if (remainingMs <= 0) return `Reset due (${dateLabel})`
  const days = Math.ceil(remainingMs / 86_400_000)
  if (days <= 1) return `Resets within 24 hours (${dateLabel})`
  return `Resets in ${days} days (${dateLabel})`
}

export type ReservationStatus = 'reserved' | 'settled' | 'released'

export interface AllowanceEntry {
  requestId: string
  reservedMicroCredits: number
  settledMicroCredits: number
  status: ReservationStatus
  modelTier?: ModelTier
  inputTokens?: number
  outputTokens?: number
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

export interface LimitDecision {
  allowed: boolean
  code: 'ok' | 'approaching-limit' | 'require-consent' | 'free-plan' | 'limit-reached' | 'period-expired'
  recommendedPlan: SubscriptionPlanId | null
  message: string
}

/** Format remaining monthly allowance clearly for Settings and prompt banners. */
export function formatRemainingAllowance(snapshot: AllowanceSnapshot): string {
  if (snapshot.planId === 'free' || snapshot.includedMicroCredits === 0) {
    return 'Free (Local) · All local launcher features stay free without a subscription'
  }
  const includedCredits = Math.floor(snapshot.includedMicroCredits / MICRO_CREDITS_PER_CREDIT)
  const remaining = snapshot.remainingCredits.toLocaleString('en-US')
  const total = includedCredits.toLocaleString('en-US')
  return `${remaining} of ${total} credits remaining (${snapshot.percentUsed}% used)`
}

/** Evaluate whether an AI request can proceed, or surface consent/limit/upgrade guidance. */
export function evaluateLimitDecision(
  snapshot: AllowanceSnapshot,
  estimatedMicroCredits = MICRO_CREDITS_PER_CREDIT,
  nowMs = Date.now(),
): LimitDecision {
  if (snapshot.planId === 'free' || snapshot.includedMicroCredits === 0) {
    return {
      allowed: false,
      code: 'free-plan',
      recommendedPlan: 'pro',
      message: 'Hosted AI commands require Scout Pro or Pro+. Local launcher commands always stay free.',
    }
  }
  if (!snapshot.consentGranted) {
    return {
      allowed: false,
      code: 'require-consent',
      recommendedPlan: null,
      message: 'Grant explicit AI privacy consent before sending any command, snippet, or clipboard text.',
    }
  }
  if (nowMs < snapshot.periodStart || nowMs >= snapshot.periodEnd) {
    return {
      allowed: false,
      code: 'period-expired',
      recommendedPlan: null,
      message: 'This allowance cycle has ended and is refreshing for the next billing period.',
    }
  }
  const estimate = Math.max(1, Math.ceil(estimatedMicroCredits))
  if (snapshot.remainingMicroCredits < estimate || snapshot.warningLevel === 'exhausted') {
    const recommendedPlan: SubscriptionPlanId | null = snapshot.planId === 'pro' ? 'pro_plus' : null
    return {
      allowed: false,
      code: 'limit-reached',
      recommendedPlan,
      message: recommendedPlan
        ? 'Monthly AI allowance reached. Upgrade to Scout Pro+ for 3,000 monthly credits, or wait for your reset date.'
        : 'Monthly AI allowance reached. Local launcher commands remain available until your allowance resets.',
    }
  }
  if (snapshot.warningLevel === 'approaching') {
    const recommendedPlan: SubscriptionPlanId | null = snapshot.planId === 'pro' ? 'pro_plus' : null
    return {
      allowed: true,
      code: 'approaching-limit',
      recommendedPlan,
      message: `${snapshot.remainingCredits.toLocaleString('en-US')} credits remaining in this billing cycle.`,
    }
  }
  return {
    allowed: true,
    code: 'ok',
    recommendedPlan: null,
    message: formatRemainingAllowance(snapshot),
  }
}

export interface StoreKitIapLike {
  isAvailable: () => Promise<boolean>
  getProducts: (ids: string[] | string) => Promise<Array<{ id: string, title: string, price: string, localizedPrice?: string }>>
  purchase: (productId: string) => Promise<{ queued: boolean, productId?: string, reason?: string }>
  restorePurchases: () => Promise<{ ok: boolean }>
  getActiveSubscriptions: () => Promise<Array<{ productId: string, status: string, expiresAt?: string }>>
}

/** Query StoreKit 2 subscriptions safely via `@stacksjs/desktop/browser` `iap` without failing in non-Store environments. */
export async function inspectStoreKitBilling(iapApi: StoreKitIapLike | null | undefined) {
  if (!iapApi) return { available: false, products: [], activeSubscriptions: [] }
  try {
    const available = await iapApi.isAvailable()
    if (!available) return { available: false, products: [], activeSubscriptions: [] }
    const [products, activeSubscriptions] = await Promise.all([
      iapApi.getProducts(subscriptionProducts.map(item => item.productId)).catch(() => []),
      iapApi.getActiveSubscriptions().catch(() => []),
    ])
    return { available: true, products, activeSubscriptions }
  }
  catch {
    return { available: false, products: [], activeSubscriptions: [] }
  }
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
