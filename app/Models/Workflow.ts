import { defineModel } from '@stacksjs/orm/define-model'
import { schema } from '@stacksjs/validation/runtime'

export default defineModel({
  name: 'Workflow',
  table: 'workflows',
  traits: {
    useTimestamps: true,
    useApi: { uri: 'workflows', middleware: [], routes: ['index', 'show', 'store', 'update', 'destroy'] },
  },
  attributes: {
    name: { fillable: true, required: true, validation: { rule: schema.string().min(1).max(120).required() } },
    description: { fillable: true, default: '', validation: { rule: schema.string().max(300) } },
    triggerKind: { fillable: true, required: true, validation: { rule: schema.enum(['keyword', 'hotkey', 'selection']).required() } },
    triggerValue: { fillable: true, default: '', validation: { rule: schema.string().max(60) } },
    steps: { fillable: true, required: true, validation: { rule: schema.string().min(2).max(20000).required() } },
    enabled: { fillable: true, default: true, validation: { rule: schema.boolean() } },
  },
} as const)
