# AI Subscription Plan and Usage Allowance Design

Status: **Architecture and unit-economics specification complete; live billing remains gated on Apple Paid Applications agreement, tax/banking setup, and provider API provisioning.**

## Product Principles

1. **Free local launcher forever.** Applications, files, calculator, conversions, quicklinks, snippets, clipboard history, dictionary, workflows, GitHub, Pantry, themes, and local Year Review remain 100% free and functional offline without any account or subscription.
2. **Explicit consent before any data leaves this Mac.** No command text, snippet, clipboard entry, or file excerpt is ever sent to an AI provider unless the user explicitly invokes an AI command and has accepted the per-provider privacy disclosure. Context attachments (e.g. selected text or clipboard) are previewed before sending.
3. **Transparent usage allowances.** Users see exact remaining credits/requests, current period reset date, per-request token cost, and soft warnings at 80% and 100% before hitting a hard cap. No surprise overage charges.
4. **Strict separation from local analytics.** Local activity (`LauncherActivity`, `LauncherUsageDay`, `PantryInstallation`, `UsageRecordingPeriod`) remains local-only and strictly separate from subscription billing meters (`UsageEvent` / allowance ledger).

## Tier & Unit Economics Model

Target gross margin >= 60% after Apple's 15% Small Business Program commission (or 30% standard StoreKit commission) and inference provider costs.

| Plan | Monthly Price (USD) | Net After 15% StoreKit | Net After 30% StoreKit | Included Monthly Allowance (Credits) | Max Blended Provider Cost Budget | Effective Margin (15% / 30%) |
| --- | --- | --- | --- | --- | --- | --- |
| **Free (Local)** | \$0 | \$0 | \$0 | 0 hosted credits (unlimited local features + BYOK optional) | \$0.00 | N/A |
| **Scout Pro** | \$8.00 / mo (\$79 / yr) | \$6.80 | \$5.60 | 1,000 standard credits (~2M fast tokens or ~350k frontier tokens) | <= \$2.00 / mo | 70.6% / 64.3% |
| **Scout Pro+** | \$18.00 / mo (\$179 / yr) | \$15.30 | \$12.60 | 3,000 standard credits (~6M fast tokens or ~1.05M frontier tokens) | <= \$5.50 / mo | 64.1% / 56.3% |

### Credit Weighting by Model Class

Using normalized integer **micro-credits** (1 credit = 1,000 micro-credits) avoids floating-point drift in billing ledgers:

- **Fast tier** (e.g. Gemini Flash / Claude Haiku class, ~$0.30–$1.00 / 1M blended tokens): `1 credit` per 2,000 weighted tokens (input 1x, output 3x).
- **Balanced tier** (e.g. Gemini Pro / Claude Sonnet class, ~$3–$15 / 1M tokens): `1 credit` per 400 weighted tokens.
- **Frontier / Reasoning tier** (e.g. high-reasoning models): `1 credit` per 150 weighted tokens.

## Reset Period, Limits, and Upgrade Behavior

- **Reset cadence**: Anchored to the active billing period (`periodStart` → `periodEnd`, aligned with StoreKit `expiresAt` or Stacks Commerce subscription cycle). Unused monthly credits do not roll over, keeping liability bounded.
- **Pre-flight reservation**: Before forwarding a prompt, the billing gateway reserves an estimated credit hold keyed by a client-generated `requestId` (UUIDv4).
- **Idempotent settlement**:
  - Retrying a request with the same `requestId` returns the existing settlement record and **never charges or deducts credits twice** (enforced by `resources/functions/ai-allowance.ts` and database unique index on `requestId`).
  - Failed upstream provider calls (5xx, timeout before generation) release the reservation (`consumed = 0`).
  - Partial/completed calls settle to exact actual token usage (`<= reserved` or capped at remaining balance).
- **Limit behavior**:
  - At **80%**: subtle banner in the AI prompt bar showing remaining credits and reset date.
  - At **100%**: clear inline state showing reset date, Upgrade button (Pro → Pro+), or option to switch to local-only commands without interrupting the launcher.
- **Upgrade / Downgrade / Cancel / Restore**:
  - **Upgrade**: immediate proration via StoreKit 2 (`iap.purchase`) / Stacks Commerce; new allowance activates immediately with credit delta applied.
  - **Cancel**: remains active through `periodEnd`; reverts cleanly to Free (Local) upon expiration without losing any local commands, themes, or history.
  - **Restore**: `iap.restorePurchases()` + `iap.getActiveSubscriptions()` syncs entitlements on new Macs.

## Platform Billing & Compliance

- **Mac App Store builds**: Use StoreKit 2 via `@stacksjs/desktop/browser` (`iap.getProducts`, `iap.purchase`, `iap.restorePurchases`, `iap.getReceiptData`, `iap.onSubscriptionStatusChanged`), complying with App Review Guideline 3.1.1. Receipts are verified server-side via Apple App Store Server API v2 before granting hosted credits.
- **Direct-download builds**: Support Stacks Commerce / Stripe checkout with the same server-side allowance ledger and `requestId` idempotency contract.
- **Prerequisites before enabling live purchases**:
  - [ ] Apple Paid Applications Agreement signed in App Store Connect.
  - [ ] Tax and banking forms verified in App Store Connect.
  - [ ] Auto-renewable subscription group and product IDs (`com.stacksjs.launchpad.pro.monthly`, `com.stacksjs.launchpad.pro.yearly`, `com.stacksjs.launchpad.proplus.monthly`) created in App Store Connect.
  - [ ] Hosted inference proxy deployed with rate limits, provider keys, and App Store Server API receipt verification.
  - [ ] Sandbox StoreKit purchase, restore, renewal, grace-period, refund, and cancellation verification completed on signed build.

## Reference Implementation

`resources/functions/ai-allowance.ts` implements the pure, deterministic allowance ledger, cost calculation, 80%/100% status thresholds, period rollover, and idempotent `requestId` reservation/settlement/refund guarantees, verified by `tests/ai-allowance.test.ts`.
