import { toAttrs } from '@stacksjs/orm/define-model'
import AiAllowanceEntry from '../Models/AiAllowanceEntry'
import AiSubscription from '../Models/AiSubscription'
import {
  computeAllowanceCycle,
  computeMicroCreditCost,
  evaluateLimitDecision,
  formatRemainingAllowance,
  formatResetCountdown,
  MICRO_CREDITS_PER_CREDIT,
  planForProductId,
  productIdForPlan,
  resolveBillingChannel,
  subscriptionPlans,
  subscriptionProducts,
} from '../../resources/functions/ai-allowance'
import type {
  AllowanceEntry,
  AllowanceSnapshot,
  BillingChannel,
  BillingInterval,
  ModelTier,
  ReservationStatus,
  SubscriptionPlanId,
  SubscriptionStatus,
  TokenUsage,
} from '../../resources/functions/ai-allowance'

const noStore = { 'cache-control': 'private, no-store' }
const localAccountKey = 'local'
const validPlanIds = new Set<SubscriptionPlanId>(['free', 'pro', 'pro_plus'])
const validTiers = new Set<ModelTier>(['fast', 'balanced', 'frontier'])

export interface AiSubscriptionPorts {
  sandboxed?: () => boolean
  liveBillingEnabled?: () => boolean
  now?: () => number
  timezone?: () => string
}

interface SubscriptionRow {
  id: number
  accountKey: string
  planId: SubscriptionPlanId
  billingInterval: BillingInterval
  billingChannel: BillingChannel
  status: SubscriptionStatus
  productId: string
  externalSubscriptionId: string
  periodStart: number
  periodEnd: number
  cancelAtPeriodEnd: boolean
  consentGranted: boolean
  consentGrantedAt: number
  consentProvider: string
  lastSyncedAt: number
}

function readSubscriptionRow(model: unknown): SubscriptionRow {
  const row = toAttrs<Record<string, unknown>>(model)
  const rawPlan = String(row.planId ?? row.plan_id ?? 'free') as SubscriptionPlanId
  const rawInterval = String(row.billingInterval ?? row.billing_interval ?? 'monthly') as BillingInterval
  const rawChannel = String(row.billingChannel ?? row.billing_channel ?? 'none') as BillingChannel
  const rawStatus = String(row.status ?? 'free') as SubscriptionStatus
  return {
    id: Number(row.id),
    accountKey: String(row.accountKey ?? row.account_key ?? localAccountKey),
    planId: validPlanIds.has(rawPlan) ? rawPlan : 'free',
    billingInterval: rawInterval === 'yearly' ? 'yearly' : 'monthly',
    billingChannel: ['none', 'storekit', 'stacks_commerce'].includes(rawChannel) ? rawChannel : 'none',
    status: ['free', 'active', 'canceled', 'grace_period', 'expired', 'revoked'].includes(rawStatus) ? rawStatus : 'free',
    productId: String(row.productId ?? row.product_id ?? ''),
    externalSubscriptionId: String(row.externalSubscriptionId ?? row.external_subscription_id ?? ''),
    periodStart: Number(row.periodStart ?? row.period_start ?? 0),
    periodEnd: Number(row.periodEnd ?? row.period_end ?? 0),
    cancelAtPeriodEnd: Boolean(row.cancelAtPeriodEnd ?? row.cancel_at_period_end),
    consentGranted: Boolean(row.consentGranted ?? row.consent_granted),
    consentGrantedAt: Number(row.consentGrantedAt ?? row.consent_granted_at ?? 0),
    consentProvider: String(row.consentProvider ?? row.consent_provider ?? ''),
    lastSyncedAt: Number(row.lastSyncedAt ?? row.last_synced_at ?? 0),
  }
}

function readAllowanceRow(model: unknown): AllowanceEntry & { id: number, periodStart: number, periodEnd: number } {
  const row = toAttrs<Record<string, unknown>>(model)
  const rawStatus = String(row.status ?? 'reserved') as ReservationStatus
  const rawTier = String(row.modelTier ?? row.model_tier ?? 'fast') as ModelTier
  return {
    id: Number(row.id),
    requestId: String(row.requestId ?? row.request_id ?? ''),
    periodStart: Number(row.periodStart ?? row.period_start ?? 0),
    periodEnd: Number(row.periodEnd ?? row.period_end ?? 0),
    status: ['reserved', 'settled', 'released'].includes(rawStatus) ? rawStatus : 'reserved',
    modelTier: validTiers.has(rawTier) ? rawTier : 'fast',
    reservedMicroCredits: Number(row.reservedMicroCredits ?? row.reserved_micro_credits ?? 0),
    settledMicroCredits: Number(row.settledMicroCredits ?? row.settled_micro_credits ?? 0),
    inputTokens: Number(row.inputTokens ?? row.input_tokens ?? 0),
    outputTokens: Number(row.outputTokens ?? row.output_tokens ?? 0),
    createdAt: Number(row.createdAtMs ?? row.created_at_ms ?? 0),
    settledAt: Number(row.settledAtMs ?? row.settled_at_ms ?? 0) || undefined,
  }
}

/**
 * Stacks-native AI subscription and idempotent allowance backend API.
 *
 * Uses `AiSubscription` and `AiAllowanceEntry` native ORM models directly.
 * Strictly separate from local usage (`LauncherActivity`, `LauncherUsageDay`).
 */
export function createAiSubscriptionApi(ports: AiSubscriptionPorts = {}) {
  const isSandboxed = ports.sandboxed ?? (() => Boolean(process.env.APP_SANDBOX_CONTAINER_ID))
  const isLiveBillingEnabled = ports.liveBillingEnabled ?? (() => process.env.SCOUT_AI_LIVE_BILLING === '1')
  const now = ports.now ?? (() => Date.now())
  const timezone = ports.timezone ?? (() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')

  // Serialize mutations so concurrent retries or simultaneous reservations cannot race.
  let mutex: Promise<void> = Promise.resolve()
  function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const task = mutex.then(fn, fn)
    mutex = task.then(() => {}, () => {})
    return task
  }

  async function ensureSubscription(nowMs: number): Promise<SubscriptionRow> {
    const existing = await AiSubscription.where('accountKey', localAccountKey).first()
    if (!existing) {
      const cycle = computeAllowanceCycle(nowMs, nowMs)
      const created = await AiSubscription.create({
        accountKey: localAccountKey,
        planId: 'free',
        billingInterval: 'monthly',
        billingChannel: 'none',
        status: 'free',
        productId: '',
        externalSubscriptionId: '',
        periodStart: cycle.periodStart,
        periodEnd: cycle.periodEnd,
        cancelAtPeriodEnd: false,
        consentGranted: false,
        consentGrantedAt: 0,
        consentProvider: '',
        lastSyncedAt: nowMs,
      })
      return readSubscriptionRow(created)
    }

    const row = readSubscriptionRow(existing)
    if (row.periodEnd > 0 && nowMs >= row.periodEnd) {
      if (row.cancelAtPeriodEnd || row.status === 'canceled' || row.status === 'revoked' || row.status === 'expired') {
        const fresh = computeAllowanceCycle(nowMs, nowMs)
        await AiSubscription.where('id', row.id).update({
          planId: 'free',
          billingInterval: 'monthly',
          billingChannel: 'none',
          status: 'free',
          productId: '',
          externalSubscriptionId: '',
          periodStart: fresh.periodStart,
          periodEnd: fresh.periodEnd,
          cancelAtPeriodEnd: false,
          lastSyncedAt: nowMs,
        })
        return readSubscriptionRow(await AiSubscription.where('id', row.id).first())
      }
      const nextCycle = computeAllowanceCycle(row.periodStart || nowMs, nowMs)
      await AiSubscription.where('id', row.id).update({
        periodStart: nextCycle.periodStart,
        periodEnd: nextCycle.periodEnd,
        lastSyncedAt: nowMs,
      })
      return readSubscriptionRow(await AiSubscription.where('id', row.id).first())
    }
    return row
  }

  async function loadPeriodEntries(periodStart: number): Promise<Array<AllowanceEntry & { id: number }>> {
    const models = await AiAllowanceEntry.where('periodStart', periodStart).limit(2000).get()
    return models.map(readAllowanceRow)
  }

  function computeSnapshot(sub: SubscriptionRow, entries: readonly AllowanceEntry[]): AllowanceSnapshot {
    let used = 0
    let reserved = 0
    for (const entry of entries) {
      if (entry.status === 'settled') used += entry.settledMicroCredits
      else if (entry.status === 'reserved') reserved += entry.reservedMicroCredits
    }
    const plan = subscriptionPlans[sub.planId]
    const included = sub.status === 'revoked' || sub.status === 'expired' ? 0 : plan.includedMicroCredits
    const committed = used + reserved
    const remaining = Math.max(0, included - committed)
    const percentUsed = included > 0 ? Math.min(100, Math.round((committed / included) * 100)) : 100
    const warningLevel: AllowanceSnapshot['warningLevel'] = included === 0 || remaining === 0
      ? 'exhausted'
      : percentUsed >= 80
        ? 'approaching'
        : 'none'
    return {
      planId: sub.planId,
      periodStart: sub.periodStart,
      periodEnd: sub.periodEnd,
      includedMicroCredits: included,
      usedMicroCredits: used,
      reservedMicroCredits: reserved,
      remainingMicroCredits: remaining,
      remainingCredits: Math.floor(remaining / MICRO_CREDITS_PER_CREDIT),
      percentUsed,
      warningLevel,
      consentGranted: sub.consentGranted,
    }
  }

  async function buildStatusPayload() {
    const nowMs = now()
    const sub = await ensureSubscription(nowMs)
    const entries = await loadPeriodEntries(sub.periodStart)
    const snapshot = computeSnapshot(sub, entries)
    const limitDecision = evaluateLimitDecision(snapshot, MICRO_CREDITS_PER_CREDIT, nowMs)
    const recentEntries = [...entries]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 10)
      .map(entry => ({
        requestId: entry.requestId,
        modelTier: entry.modelTier ?? 'fast',
        status: entry.status,
        reservedMicroCredits: entry.reservedMicroCredits,
        settledMicroCredits: entry.settledMicroCredits,
        inputTokens: entry.inputTokens ?? 0,
        outputTokens: entry.outputTokens ?? 0,
        createdAt: entry.createdAt,
        settledAt: entry.settledAt ?? null,
      }))

    return {
      subscription: {
        planId: sub.planId,
        planName: subscriptionPlans[sub.planId].name,
        billingInterval: sub.billingInterval,
        billingChannel: sub.billingChannel,
        status: sub.status,
        productId: sub.productId,
        cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
        consentGranted: sub.consentGranted,
        consentGrantedAt: sub.consentGrantedAt,
        consentProvider: sub.consentProvider,
        periodStart: sub.periodStart,
        periodEnd: sub.periodEnd,
      },
      snapshot,
      limitDecision,
      remainingLabel: formatRemainingAllowance(snapshot),
      resetLabel: sub.planId === 'free' ? 'Local features never reset or expire' : formatResetCountdown(sub.periodEnd, nowMs, timezone()),
      billingChannel: resolveBillingChannel(isSandboxed()),
      sandboxed: isSandboxed(),
      liveBillingEnabled: isLiveBillingEnabled(),
      plans: Object.values(subscriptionPlans),
      products: [...subscriptionProducts],
      recentEntries,
    }
  }

  return async (request: Request): Promise<Response | null> => {
    const { pathname } = new URL(request.url)
    if (!pathname.startsWith('/api/ai-subscription')) return null

    if (pathname === '/api/ai-subscription/status' && request.method === 'GET') {
      const payload = await runExclusive(() => buildStatusPayload())
      return Response.json({ data: payload }, { headers: noStore })
    }

    if (pathname === '/api/ai-subscription/consent' && request.method === 'POST') {
      let body: Record<string, unknown>
      try { body = await request.json() as Record<string, unknown> }
      catch { return Response.json({ error: 'Expected a JSON object.' }, { status: 400, headers: noStore }) }
      const granted = body.granted === true
      const provider = typeof body.provider === 'string' ? body.provider.trim().slice(0, 64) : ''
      const payload = await runExclusive(async () => {
        const nowMs = now()
        const sub = await ensureSubscription(nowMs)
        await AiSubscription.where('id', sub.id).update({
          consentGranted: granted,
          consentGrantedAt: granted ? nowMs : 0,
          consentProvider: granted ? (provider || 'scout-hosted') : '',
          lastSyncedAt: nowMs,
        })
        return await buildStatusPayload()
      })
      return Response.json({ data: payload }, { headers: noStore })
    }

    if (pathname === '/api/ai-subscription/reserve' && request.method === 'POST') {
      let body: Record<string, unknown>
      try { body = await request.json() as Record<string, unknown> }
      catch { return Response.json({ error: 'Expected a JSON object.' }, { status: 400, headers: noStore }) }
      const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : ''
      const estimatedMicroCredits = Math.max(1, Math.ceil(Number(body.estimatedMicroCredits || 0)))
      const rawTier = String(body.modelTier ?? 'fast') as ModelTier
      const modelTier: ModelTier = validTiers.has(rawTier) ? rawTier : 'fast'

      if (requestId.length < 4 || requestId.length > 128) {
        return Response.json({ data: { ok: false, idempotent: false, reason: 'invalid-request-id' } }, { status: 400, headers: noStore })
      }

      const outcome = await runExclusive(async () => {
        const existing = await AiAllowanceEntry.where('requestId', requestId).first()
        if (existing) {
          const entry = readAllowanceRow(existing)
          return { ok: true, idempotent: true, entry, status: await buildStatusPayload() }
        }
        const nowMs = now()
        const sub = await ensureSubscription(nowMs)
        const entries = await loadPeriodEntries(sub.periodStart)
        const snapshot = computeSnapshot(sub, entries)

        if (!sub.consentGranted) {
          return { ok: false, idempotent: false, reason: 'no-consent' as const, status: await buildStatusPayload() }
        }
        if (nowMs < sub.periodStart || nowMs >= sub.periodEnd) {
          return { ok: false, idempotent: false, reason: 'period-expired' as const, status: await buildStatusPayload() }
        }
        if (snapshot.remainingMicroCredits < estimatedMicroCredits) {
          return { ok: false, idempotent: false, reason: 'insufficient-allowance' as const, status: await buildStatusPayload() }
        }

        const created = await AiAllowanceEntry.create({
          requestId,
          periodStart: sub.periodStart,
          periodEnd: sub.periodEnd,
          planId: sub.planId,
          modelTier,
          status: 'reserved',
          reservedMicroCredits: estimatedMicroCredits,
          settledMicroCredits: 0,
          inputTokens: 0,
          outputTokens: 0,
          createdAtMs: nowMs,
          settledAtMs: 0,
        })
        return { ok: true, idempotent: false, entry: readAllowanceRow(created), status: await buildStatusPayload() }
      })
      return Response.json({ data: outcome }, { status: outcome.ok ? 200 : 402, headers: noStore })
    }

    if (pathname === '/api/ai-subscription/settle' && request.method === 'POST') {
      let body: Record<string, unknown>
      try { body = await request.json() as Record<string, unknown> }
      catch { return Response.json({ error: 'Expected a JSON object.' }, { status: 400, headers: noStore }) }
      const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : ''
      if (!requestId) return Response.json({ error: 'Missing requestId.' }, { status: 400, headers: noStore })
      const rawTier = String(body.tier ?? body.modelTier ?? 'fast') as ModelTier
      const usage: TokenUsage = {
        inputTokens: Math.max(0, Math.floor(Number(body.inputTokens || 0))),
        outputTokens: Math.max(0, Math.floor(Number(body.outputTokens || 0))),
        tier: validTiers.has(rawTier) ? rawTier : 'fast',
      }

      const outcome = await runExclusive(async () => {
        const existing = await AiAllowanceEntry.where('requestId', requestId).first()
        if (!existing) return null
        const row = readAllowanceRow(existing)
        if (row.status !== 'reserved') {
          return { idempotent: true, entry: row, status: await buildStatusPayload() }
        }
        const nowMs = now()
        const settledMicroCredits = computeMicroCreditCost(usage)
        await AiAllowanceEntry.where('id', row.id).update({
          status: 'settled',
          modelTier: usage.tier,
          settledMicroCredits,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          settledAtMs: nowMs,
        })
        const updated = readAllowanceRow(await AiAllowanceEntry.where('id', row.id).first())
        return { idempotent: false, entry: updated, status: await buildStatusPayload() }
      })
      if (!outcome) return Response.json({ error: 'Allowance reservation not found.' }, { status: 404, headers: noStore })
      return Response.json({ data: outcome }, { headers: noStore })
    }

    if (pathname === '/api/ai-subscription/release' && request.method === 'POST') {
      let body: Record<string, unknown>
      try { body = await request.json() as Record<string, unknown> }
      catch { return Response.json({ error: 'Expected a JSON object.' }, { status: 400, headers: noStore }) }
      const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : ''
      if (!requestId) return Response.json({ error: 'Missing requestId.' }, { status: 400, headers: noStore })

      const outcome = await runExclusive(async () => {
        const existing = await AiAllowanceEntry.where('requestId', requestId).first()
        if (!existing) return null
        const row = readAllowanceRow(existing)
        if (row.status !== 'reserved') {
          return { idempotent: true, entry: row, status: await buildStatusPayload() }
        }
        const nowMs = now()
        await AiAllowanceEntry.where('id', row.id).update({
          status: 'released',
          settledMicroCredits: 0,
          settledAtMs: nowMs,
        })
        const updated = readAllowanceRow(await AiAllowanceEntry.where('id', row.id).first())
        return { idempotent: false, entry: updated, status: await buildStatusPayload() }
      })
      if (!outcome) return Response.json({ error: 'Allowance reservation not found.' }, { status: 404, headers: noStore })
      return Response.json({ data: outcome }, { headers: noStore })
    }

    if (pathname === '/api/ai-subscription/subscription' && request.method === 'POST') {
      let body: Record<string, unknown>
      try { body = await request.json() as Record<string, unknown> }
      catch { return Response.json({ error: 'Expected a JSON object.' }, { status: 400, headers: noStore }) }
      const action = String(body.action ?? '').trim()
      if (!['activate', 'upgrade', 'downgrade', 'cancel', 'restore', 'refund'].includes(action)) {
        return Response.json({ error: 'Unsupported subscription action.' }, { status: 400, headers: noStore })
      }

      const result = await runExclusive(async (): Promise<{ status: number, body: Record<string, unknown> }> => {
        const nowMs = now()
        const sub = await ensureSubscription(nowMs)
        const channel = resolveBillingChannel(isSandboxed())

        if (action === 'cancel') {
          if (sub.planId === 'free') {
            return { status: 200, body: { data: await buildStatusPayload() } }
          }
          await AiSubscription.where('id', sub.id).update({
            status: 'canceled',
            cancelAtPeriodEnd: true,
            lastSyncedAt: nowMs,
          })
          return { status: 200, body: { data: await buildStatusPayload() } }
        }

        if (action === 'refund') {
          await AiSubscription.where('id', sub.id).update({
            planId: 'free',
            billingInterval: 'monthly',
            billingChannel: 'none',
            status: 'revoked',
            productId: '',
            cancelAtPeriodEnd: false,
            lastSyncedAt: nowMs,
          })
          return { status: 200, body: { data: await buildStatusPayload() } }
        }

        const requestedProduct = typeof body.productId === 'string' ? planForProductId(body.productId) : null
        const rawPlan = (requestedProduct?.planId ?? String(body.planId ?? '')) as SubscriptionPlanId
        const rawInterval: BillingInterval = requestedProduct?.interval ?? (body.billingInterval === 'yearly' ? 'yearly' : 'monthly')
        const verifiedTransactionId = typeof body.externalSubscriptionId === 'string' ? body.externalSubscriptionId.trim().slice(0, 160) : ''

        if (!validPlanIds.has(rawPlan) || rawPlan === 'free') {
          return { status: 400, body: { error: 'Choose Scout Pro or Scout Pro+.' } }
        }

        if (!isLiveBillingEnabled() && !verifiedTransactionId) {
          return {
            status: 409,
            body: {
              error: 'Live paid subscriptions are not yet enabled until Apple Paid Applications setup and the hosted billing proxy are provisioned.',
            },
          }
        }

        const productId = requestedProduct?.productId ?? productIdForPlan(rawPlan, rawInterval)
        const sameActiveCycle = sub.planId !== 'free' && sub.periodEnd > nowMs && (action === 'upgrade' || action === 'downgrade' || action === 'restore')
        const explicitPeriodStart = typeof body.periodStart === 'number' && Number.isFinite(body.periodStart) && body.periodStart > 0 ? body.periodStart : 0
        const explicitPeriodEnd = typeof body.periodEnd === 'number' && Number.isFinite(body.periodEnd) && body.periodEnd > explicitPeriodStart ? body.periodEnd : 0
        const cycle = explicitPeriodStart && explicitPeriodEnd
          ? { periodStart: explicitPeriodStart, periodEnd: explicitPeriodEnd }
          : sameActiveCycle
            ? { periodStart: sub.periodStart, periodEnd: sub.periodEnd }
            : computeAllowanceCycle(nowMs, nowMs)

        await AiSubscription.where('id', sub.id).update({
          planId: rawPlan,
          billingInterval: rawInterval,
          billingChannel: channel,
          status: 'active',
          productId,
          externalSubscriptionId: verifiedTransactionId || sub.externalSubscriptionId || `${channel}:${rawPlan}:${nowMs}`,
          periodStart: cycle.periodStart,
          periodEnd: cycle.periodEnd,
          cancelAtPeriodEnd: false,
          lastSyncedAt: nowMs,
        })
        return { status: 200, body: { data: await buildStatusPayload() } }
      })

      return Response.json(result.body, { status: result.status, headers: noStore })
    }

    return null
  }
}
