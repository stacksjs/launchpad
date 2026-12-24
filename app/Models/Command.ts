import { defineModel } from '@stacksjs/orm/define-model'
import { schema } from '@stacksjs/validation/runtime'

export default defineModel({
  name: 'Command', table: 'commands',
  traits: { useTimestamps: true, useApi: { uri: 'commands', middleware: [], routes: ['index', 'show', 'store', 'update', 'destroy'] } },
  attributes: {
    title: { fillable: true, required: true, validation: { rule: schema.string().min(1).max(120).required() } },
    kind: { fillable: true, required: true, validation: { rule: schema.enum(['quicklink', 'snippet', 'shell']).required() } },
    content: { fillable: true, required: true, validation: { rule: schema.string().min(1).max(20000).required() } },
    alias: { fillable: true, default: '', validation: { rule: schema.string().max(40) } },
    // A global shortcut that runs this command from anywhere, stored in the one spelling `normalizeShortcut` produces.
    shortcut: { fillable: true, default: '', validation: { rule: schema.string().max(60) } },
    // Shell-command options: require confirmation before execution and choose how output is presented.
    confirm: { fillable: true, default: false, validation: { rule: schema.boolean() } },
    outputMode: { fillable: true, default: 'show', validation: { rule: schema.enum(['show', 'copy', 'silent']) } },
    // Inline snippet expansion (opt-in per snippet + opt-in globally).
    expandKeyword: { fillable: true, default: '', validation: { rule: schema.string().max(40) } },
    autoExpand: { fillable: true, default: false, validation: { rule: schema.boolean() } },
  },
} as const)
