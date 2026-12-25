import { defineModel } from '@stacksjs/orm/define-model'
import { schema } from '@stacksjs/validation/runtime'

/**
 * Local AI subscription entitlement and explicit privacy consent record.
 * Strictly separate from local launcher activity (`LauncherActivity`).
 */
export default defineModel({
  name: 'AiSubscription',
  table: 'ai_subscriptions',
  traits: {
    useTimestamps: true,
    useApi: { uri: 'ai-subscriptions', middleware: [], routes: ['index', 'show'] },
  },
  attributes: {
    accountKey: { fillable: true, required: true, unique: true, default: 'local', validation: { rule: schema.string().min(1).max(64).required() } },
    planId: { fillable: true, required: true, default: 'free', validation: { rule: schema.enum(['free', 'pro', 'pro_plus']).required() } },
    billingInterval: { fillable: true, default: 'monthly', validation: { rule: schema.enum(['monthly', 'yearly']) } },
    billingChannel: { fillable: true, default: 'none', validation: { rule: schema.enum(['none', 'storekit', 'stacks_commerce']) } },
    status: { fillable: true, default: 'free', validation: { rule: schema.enum(['free', 'active', 'canceled', 'grace_period', 'expired', 'revoked']) } },
    productId: { fillable: true, default: '', validation: { rule: schema.string().max(128) } },
    externalSubscriptionId: { fillable: true, default: '', validation: { rule: schema.string().max(160) } },
    periodStart: { fillable: true, default: 0, validation: { rule: schema.number().min(0) } },
    periodEnd: { fillable: true, default: 0, validation: { rule: schema.number().min(0) } },
    cancelAtPeriodEnd: { fillable: true, default: false, validation: { rule: schema.boolean() } },
    consentGranted: { fillable: true, default: false, validation: { rule: schema.boolean() } },
    consentGrantedAt: { fillable: true, default: 0, validation: { rule: schema.number().min(0) } },
    consentProvider: { fillable: true, default: '', validation: { rule: schema.string().max(64) } },
    lastSyncedAt: { fillable: true, default: 0, validation: { rule: schema.number().min(0) } },
  },
} as const)
