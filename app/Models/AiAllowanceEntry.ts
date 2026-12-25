import { defineModel } from '@stacksjs/orm/define-model'
import { schema } from '@stacksjs/validation/runtime'

/**
 * Idempotent per-request AI allowance reservation and settlement ledger row.
 * Unique `requestId` prevents double-charging or double-consuming credits on retries or restarts.
 * Never stores prompt, snippet, command, or clipboard content.
 */
export default defineModel({
  name: 'AiAllowanceEntry',
  table: 'ai_allowance_entries',
  traits: {
    useTimestamps: true,
    useApi: { uri: 'ai-allowance-entries', middleware: [], routes: ['index', 'show'] },
  },
  attributes: {
    requestId: { fillable: true, required: true, unique: true, validation: { rule: schema.string().min(4).max(128).required() } },
    periodStart: { fillable: true, required: true, validation: { rule: schema.number().min(0).required() } },
    periodEnd: { fillable: true, required: true, validation: { rule: schema.number().min(0).required() } },
    planId: { fillable: true, required: true, validation: { rule: schema.enum(['free', 'pro', 'pro_plus']).required() } },
    modelTier: { fillable: true, default: 'fast', validation: { rule: schema.enum(['fast', 'balanced', 'frontier']) } },
    status: { fillable: true, required: true, default: 'reserved', validation: { rule: schema.enum(['reserved', 'settled', 'released']).required() } },
    reservedMicroCredits: { fillable: true, default: 0, validation: { rule: schema.number().min(0) } },
    settledMicroCredits: { fillable: true, default: 0, validation: { rule: schema.number().min(0) } },
    inputTokens: { fillable: true, default: 0, validation: { rule: schema.number().min(0) } },
    outputTokens: { fillable: true, default: 0, validation: { rule: schema.number().min(0) } },
    createdAtMs: { fillable: true, default: 0, validation: { rule: schema.number().min(0) } },
    settledAtMs: { fillable: true, default: 0, validation: { rule: schema.number().min(0) } },
  },
} as const)
