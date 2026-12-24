import { defineModel } from '@stacksjs/orm/define-model'
import { schema } from '@stacksjs/validation/runtime'

export default defineModel({
  name: 'SearchFolder',
  table: 'search_folders',
  traits: {
    useTimestamps: true,
    useApi: { uri: 'search-folders', middleware: [], routes: ['index', 'show', 'store', 'update', 'destroy'] },
  },
  attributes: {
    path: { fillable: true, required: true, unique: true, validation: { rule: schema.string().min(1).max(1024).required() } },
    label: { fillable: true, default: '', validation: { rule: schema.string().max(160) } },
    enabled: { fillable: true, default: true, validation: { rule: schema.boolean() } },
    accessStatus: { fillable: true, default: 'active', validation: { rule: schema.enum(['active', 'revoked', 'missing']) } },
    indexedCount: { fillable: true, default: 0, validation: { rule: schema.number().min(0) } },
    lastIndexedAt: { fillable: true, default: 0, validation: { rule: schema.number().min(0) } },
  },
} as const)
