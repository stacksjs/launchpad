import { defineModel } from '@stacksjs/orm/define-model'
import { schema } from '@stacksjs/validation/runtime'

export default defineModel({
  name: 'CompanionDevice',
  table: 'companion_devices',
  traits: {
    useTimestamps: true,
    useApi: { uri: 'companion-devices', middleware: [], routes: ['index', 'destroy'] },
  },
  attributes: {
    deviceId: { fillable: true, required: true, unique: true, validation: { rule: schema.string().min(8).max(64).required() } },
    name: { fillable: true, required: true, validation: { rule: schema.string().min(1).max(120).required() } },
    sharedSecret: { fillable: true, required: true, personal: true, validation: { rule: schema.string().min(32).max(128).required() } },
    lastSeenAt: { fillable: true, default: 0, validation: { rule: schema.number().min(0) } },
    revoked: { fillable: true, default: false, validation: { rule: schema.boolean() } },
  },
} as const)
