import { expect, test } from 'bun:test'
import { releaseOrm } from '@stacksjs/query-builder'
import { openNativeDatabase } from '@stacksjs/orm/native'
import AiAllowanceEntry from '../app/Models/AiAllowanceEntry'
import AiSubscription from '../app/Models/AiSubscription'
import Command from '../app/Models/Command'
import LauncherActivity from '../app/Models/LauncherActivity'
import { createAiSubscriptionApi } from '../app/Desktop/ai-subscription'
import {
  AllowanceLedger,
  computeAllowanceCycle,
  computeBillingPeriod,
  computeMicroCreditCost,
  evaluateLimitDecision,
  formatRemainingAllowance,
  formatResetCountdown,
  MICRO_CREDITS_PER_CREDIT,
  planForProductId,
  productIdForPlan,
  resolveBillingChannel,
  subscriptionPlans,
} from '../resources/functions/ai-allowance'

const periodStart = Date.UTC(2026, 11, 1)
const periodEnd = Date.UTC(2027, 0, 1)
const midPeriod = Date.UTC(2026, 11, 15)

test('explicit consent is required before reserving any hosted AI allowance', () => {
  const ledger = new AllowanceLedger({ planId: 'pro', periodStart, periodEnd })
  const denied = ledger.reserve('req-1', 1000, midPeriod)
  expect(denied).toEqual({ ok: false, idempotent: false, reason: 'no-consent' })

  ledger.setConsent(true)
  const allowed = ledger.reserve('req-1', 1000, midPeriod)
  expect(allowed.ok).toBe(true)
  expect(allowed.idempotent).toBe(false)
})

test('retries with the same requestId never charge or consume allowance twice', () => {
  const ledger = new AllowanceLedger({ planId: 'pro', periodStart, periodEnd, consentGranted: true })
  const first = ledger.reserve('req-retry', 5000, midPeriod)
  const retry = ledger.reserve('req-retry', 5000, midPeriod)
  expect(first.ok).toBe(true)
  expect(retry.ok).toBe(true)
  expect(retry.idempotent).toBe(true)
  expect(ledger.snapshot().reservedMicroCredits).toBe(5000)

  const settled = ledger.settle('req-retry', { inputTokens: 1000, outputTokens: 500, tier: 'fast' }, midPeriod + 500)
  const expectedCost = computeMicroCreditCost({ inputTokens: 1000, outputTokens: 500, tier: 'fast' })
  expect(settled?.settledMicroCredits).toBe(expectedCost)

  // Duplicate settlement or late release cannot alter the committed charge.
  const duplicateSettle = ledger.settle('req-retry', { inputTokens: 99999, outputTokens: 99999, tier: 'frontier' }, midPeriod + 1000)
  const lateRelease = ledger.release('req-retry', midPeriod + 1500)
  expect(duplicateSettle?.settledMicroCredits).toBe(expectedCost)
  expect(lateRelease?.status).toBe('settled')
  expect(ledger.snapshot().usedMicroCredits).toBe(expectedCost)
  expect(ledger.snapshot().reservedMicroCredits).toBe(0)
})

test('failed upstream requests release reserved credits cleanly', () => {
  const ledger = new AllowanceLedger({ planId: 'pro', periodStart, periodEnd, consentGranted: true })
  expect(ledger.reserve('req-fail', 10_000, midPeriod).ok).toBe(true)
  expect(ledger.snapshot().reservedMicroCredits).toBe(10_000)

  ledger.release('req-fail', midPeriod + 200)
  expect(ledger.snapshot().reservedMicroCredits).toBe(0)
  expect(ledger.snapshot().usedMicroCredits).toBe(0)
  expect(ledger.snapshot().remainingMicroCredits).toBe(subscriptionPlans.pro.includedMicroCredits)
})

test('approaching and exhausted thresholds reflect remaining balance and upgrades increase allowance', () => {
  const ledger = new AllowanceLedger({ planId: 'pro', periodStart, periodEnd, consentGranted: true })
  const proTotal = subscriptionPlans.pro.includedMicroCredits

  expect(ledger.reserve('req-big', Math.floor(proTotal * 0.85), midPeriod).ok).toBe(true)
  expect(ledger.snapshot().warningLevel).toBe('approaching')

  // Request exceeding remaining balance is refused cleanly.
  const overflow = ledger.reserve('req-overflow', Math.floor(proTotal * 0.2), midPeriod)
  expect(overflow).toEqual({ ok: false, idempotent: false, reason: 'insufficient-allowance' })

  // Upgrading to Pro+ within the same period unlocks additional capacity while keeping existing usage.
  ledger.changePlan('pro_plus')
  expect(ledger.snapshot().warningLevel).toBe('none')
  expect(ledger.snapshot().remainingCredits).toBeGreaterThan(2000)
  expect(ledger.reserve('req-after-upgrade', 10 * MICRO_CREDITS_PER_CREDIT, midPeriod).ok).toBe(true)
})

test('billing period rollover resets usage and rejects out-of-period requests', () => {
  const ledger = new AllowanceLedger({ planId: 'pro', periodStart, periodEnd, consentGranted: true })
  expect(ledger.reserve('req-expired', 1000, periodEnd + 1)).toEqual({ ok: false, idempotent: false, reason: 'period-expired' })

  expect(ledger.reserve('req-old', 50_000, midPeriod).ok).toBe(true)
  const nextEnd = Date.UTC(2027, 1, 1)
  ledger.changePlan('pro', periodEnd, nextEnd)
  expect(ledger.snapshot().usedMicroCredits).toBe(0)
  expect(ledger.snapshot().reservedMicroCredits).toBe(0)
  expect(ledger.reserve('req-new', 1000, periodEnd + 1000).ok).toBe(true)
})

test('reset period calculations clamp end-of-month dates, map StoreKit products, and format limit guidance', () => {
  const jan31 = Date.UTC(2026, 0, 31, 12, 0, 0)
  const feb15 = Date.UTC(2026, 1, 15, 12, 0, 0)
  const mar02 = Date.UTC(2026, 2, 2, 12, 0, 0)

  const cycle1 = computeAllowanceCycle(jan31, feb15)
  expect(new Date(cycle1.periodStart).toISOString()).toBe('2026-01-31T12:00:00.000Z')
  expect(new Date(cycle1.periodEnd).toISOString()).toBe('2026-02-28T12:00:00.000Z')

  const cycle2 = computeAllowanceCycle(jan31, mar02)
  expect(new Date(cycle2.periodStart).toISOString()).toBe('2026-02-28T12:00:00.000Z')
  expect(new Date(cycle2.periodEnd).toISOString()).toBe('2026-03-31T12:00:00.000Z')
  expect(cycle2.cyclesElapsed).toBe(1)

  const yearly = computeBillingPeriod(jan31, feb15, 'yearly')
  expect(new Date(yearly.periodEnd).toISOString()).toBe('2027-01-31T12:00:00.000Z')

  expect(formatResetCountdown(Date.UTC(2027, 0, 10, 12), Date.UTC(2027, 0, 1, 12), 'UTC')).toBe('Resets in 9 days (Jan 10)')
  expect(planForProductId('com.stacksjs.launchpad.proplus.yearly')?.planId).toBe('pro_plus')
  expect(productIdForPlan('pro', 'monthly')).toBe('com.stacksjs.launchpad.pro.monthly')
  expect(resolveBillingChannel(true)).toBe('storekit')
  expect(resolveBillingChannel(false)).toBe('stacks_commerce')

  const freeLedger = new AllowanceLedger({ planId: 'free', periodStart, periodEnd })
  expect(evaluateLimitDecision(freeLedger.snapshot(), 1000, midPeriod)).toMatchObject({ allowed: false, code: 'free-plan', recommendedPlan: 'pro' })
  expect(formatRemainingAllowance(freeLedger.snapshot())).toContain('All local launcher features stay free')
})

test('Stacks ORM AI subscription API persists consent, prevents double-charging across retries/restarts, and runs upgrade/cancel/restore/refund cleanly', async () => {
  const db = openNativeDatabase({ path: ':memory:', models: { AiSubscription, AiAllowanceEntry, Command, LauncherActivity } })
  let clock = Date.UTC(2026, 11, 1, 10, 0, 0)
  try {
    await Command.create({ title: 'Local Docs', kind: 'quicklink', content: 'https://stacksjs.com' })

    const post = (api: ReturnType<typeof createAiSubscriptionApi>, path: string, body: Record<string, unknown>) =>
      api(new Request(`http://localhost/api/ai-subscription/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }))

    const api = createAiSubscriptionApi({
      sandboxed: () => true,
      liveBillingEnabled: () => false,
      now: () => clock,
      timezone: () => 'UTC',
    })

    // 1. Default status is Free (Local), StoreKit channel in sandboxed build, live billing gated off.
    const initialRes = await api(new Request('http://localhost/api/ai-subscription/status'))
    expect(initialRes?.status).toBe(200)
    const initial = (await initialRes!.json()).data
    expect(initial.subscription.planId).toBe('free')
    expect(initial.billingChannel).toBe('storekit')
    expect(initial.liveBillingEnabled).toBe(false)
    expect(initial.limitDecision.code).toBe('free-plan')

    // 2. Unverified live purchase is refused when Apple Paid Applications / proxy prerequisites are gated.
    const blockedBuy = await post(api, 'subscription', { action: 'activate', planId: 'pro' })
    expect(blockedBuy?.status).toBe(409)

    // 3. Verified StoreKit entitlement activates Scout Pro without touching LauncherActivity.
    const activatedRes = await post(api, 'subscription', {
      action: 'activate',
      productId: 'com.stacksjs.launchpad.pro.monthly',
      externalSubscriptionId: 'storekit-tx-1001',
    })
    expect(activatedRes?.status).toBe(200)
    const activated = (await activatedRes!.json()).data
    expect(activated.subscription).toMatchObject({ planId: 'pro', status: 'active', billingChannel: 'storekit' })
    expect(activated.snapshot.remainingCredits).toBe(1000)

    // 4. Explicit consent is required before any reservation.
    const noConsent = await post(api, 'reserve', { requestId: 'req-0001', estimatedMicroCredits: 5000, modelTier: 'fast' })
    expect(noConsent?.status).toBe(402)
    expect((await noConsent!.json()).data.reason).toBe('no-consent')

    await post(api, 'consent', { granted: true, provider: 'scout-hosted' })

    // 5. Concurrent retries with the same requestId never double-reserve; persists across API restart.
    const [r1, r2] = await Promise.all([
      post(api, 'reserve', { requestId: 'req-0001', estimatedMicroCredits: 5000, modelTier: 'fast' }),
      post(api, 'reserve', { requestId: 'req-0001', estimatedMicroCredits: 5000, modelTier: 'fast' }),
    ])
    const d1 = (await r1!.json()).data
    const d2 = (await r2!.json()).data
    expect(d1.ok && d2.ok).toBe(true)
    expect(d1.idempotent !== d2.idempotent).toBe(true)
    expect(await AiAllowanceEntry.count()).toBe(1)

    // Simulate backend restart by constructing a new API instance against the same SQLite database.
    const restartedApi = createAiSubscriptionApi({
      sandboxed: () => true,
      liveBillingEnabled: () => false,
      now: () => clock,
      timezone: () => 'UTC',
    })
    const settle1 = await post(restartedApi, 'settle', { requestId: 'req-0001', inputTokens: 1000, outputTokens: 500, tier: 'fast' })
    const settle2 = await post(restartedApi, 'settle', { requestId: 'req-0001', inputTokens: 99_000, outputTokens: 99_000, tier: 'frontier' })
    const lateRelease = await post(restartedApi, 'release', { requestId: 'req-0001' })
    const expectedCost = computeMicroCreditCost({ inputTokens: 1000, outputTokens: 500, tier: 'fast' })
    expect((await settle1!.json()).data.entry.settledMicroCredits).toBe(expectedCost)
    expect((await settle2!.json()).data.idempotent).toBe(true)
    expect((await lateRelease!.json()).data.entry.status).toBe('settled')

    // 6. Failed call releases reservation cleanly.
    await post(restartedApi, 'reserve', { requestId: 'req-fail-1', estimatedMicroCredits: 50_000, modelTier: 'balanced' })
    const released = await post(restartedApi, 'release', { requestId: 'req-fail-1' })
    expect((await released!.json()).data.status.snapshot.reservedMicroCredits).toBe(0)

    // 7. Upgrade Pro -> Pro+ unlocks 3,000 credits while preserving already-settled usage in the same period.
    const upgradedRes = await post(restartedApi, 'subscription', {
      action: 'upgrade',
      productId: 'com.stacksjs.launchpad.proplus.monthly',
      externalSubscriptionId: 'storekit-tx-1002',
    })
    const upgraded = (await upgradedRes!.json()).data
    expect(upgraded.subscription.planId).toBe('pro_plus')
    expect(upgraded.snapshot.usedMicroCredits).toBe(expectedCost)
    expect(upgraded.snapshot.includedMicroCredits).toBe(subscriptionPlans.pro_plus.includedMicroCredits)

    // 8. Cancel keeps access until periodEnd, then cleanly reverts to Free at rollover without touching local commands.
    const canceledRes = await post(restartedApi, 'subscription', { action: 'cancel' })
    expect((await canceledRes!.json()).data.subscription).toMatchObject({ status: 'canceled', cancelAtPeriodEnd: true, planId: 'pro_plus' })

    clock = Date.UTC(2027, 0, 2, 10, 0, 0)
    const afterRolloverRes = await restartedApi(new Request('http://localhost/api/ai-subscription/status'))
    const afterRollover = (await afterRolloverRes!.json()).data
    expect(afterRollover.subscription).toMatchObject({ planId: 'free', status: 'free', cancelAtPeriodEnd: false })
    expect(await Command.count()).toBe(1)

    // 9. Restore and refund transitions behave cleanly, and LauncherActivity remains untouched.
    const restoredRes = await post(restartedApi, 'subscription', {
      action: 'restore',
      productId: 'com.stacksjs.launchpad.pro.yearly',
      externalSubscriptionId: 'storekit-tx-1003',
    })
    expect((await restoredRes!.json()).data.subscription).toMatchObject({ planId: 'pro', billingInterval: 'yearly', status: 'active' })

    const refundedRes = await post(restartedApi, 'subscription', { action: 'refund' })
    expect((await refundedRes!.json()).data.subscription).toMatchObject({ planId: 'free', status: 'revoked' })
    expect(await LauncherActivity.count()).toBe(0)
  }
  finally {
    releaseOrm()
    db.close()
  }
})
