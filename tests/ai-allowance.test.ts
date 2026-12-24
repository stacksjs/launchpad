import { expect, test } from 'bun:test'
import { AllowanceLedger, computeMicroCreditCost, MICRO_CREDITS_PER_CREDIT, subscriptionPlans } from '../resources/functions/ai-allowance'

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
