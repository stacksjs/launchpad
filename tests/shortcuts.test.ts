import { expect, test } from 'bun:test'
import {
  commandIdFromShortcut, formatShortcut, launcherShortcut, normalizeShortcut,
  reservedShortcuts, shortcutError, shortcutFromEvent, shortcutId, shortcutPlan,
} from '../resources/functions/shortcuts'

test('a shortcut is stored in one spelling however it was written', () => {
  expect(normalizeShortcut('cmd+shift+k')).toBe('Cmd+Shift+K')
  expect(normalizeShortcut('Shift+Cmd+K')).toBe('Cmd+Shift+K')
  expect(normalizeShortcut('⌘⇧+K'.replace('⌘⇧', '⌘+⇧'))).toBe('Cmd+Shift+K')
  expect(normalizeShortcut('Command + Option + J')).toBe('Cmd+Alt+J')
  expect(normalizeShortcut('control+enter')).toBe('Ctrl+Return')
  expect(normalizeShortcut('cmd+backspace')).toBe('Cmd+Delete')
  expect(normalizeShortcut('cmd+arrowup')).toBe('Cmd+Up')
  expect(normalizeShortcut('cmd+f12')).toBe('Cmd+F12')
  expect(normalizeShortcut('cmd+,')).toBe('Cmd+,')
  // Modifiers are a set, so repeating one does not change the result.
  expect(normalizeShortcut('cmd+cmd+k')).toBe('Cmd+K')
})

test('anything unreadable is refused rather than half understood', () => {
  for (const bad of ['', '   ', '+', 'cmd+', 'cmd', 'shift', 'cmd+k+j', 'cmd+f13', 'cmd+€', 'cmd+ab', null, 7, {}])
    expect(normalizeShortcut(bad)).toBeNull()
})

test('a shortcut is shown the way a Mac shows it', () => {
  expect(formatShortcut('cmd+shift+k')).toBe('⌘⇧K')
  expect(formatShortcut('Ctrl+Alt+Return')).toBe('⌃⌥↩')
  expect(formatShortcut('cmd+delete')).toBe('⌘⌫')
  expect(formatShortcut('Cmd+Space')).toBe('⌘Space')
  expect(formatShortcut('nonsense')).toBe('')
})

test('a key press becomes a shortcut, and a lone modifier does not', () => {
  expect(shortcutFromEvent({ key: 'k', metaKey: true, shiftKey: true })).toBe('Cmd+Shift+K')
  expect(shortcutFromEvent({ key: 'Enter', ctrlKey: true })).toBe('Ctrl+Return')
  // Still reaching for the shortcut, not the shortcut.
  for (const key of ['Meta', 'Shift', 'Alt', 'Control']) expect(shortcutFromEvent({ key, metaKey: true })).toBeNull()
  expect(shortcutFromEvent({ key: 'k' })).toBe('K')
})

test('a global shortcut has to carry a modifier that is not Shift alone', () => {
  expect(shortcutError('Cmd+Shift+K')).toBeNull()
  expect(shortcutError('Ctrl+J')).toBeNull()
  expect(shortcutError('Alt+Space')).toBeNull()
  // Without one it would swallow an ordinary keystroke in every other app.
  expect(shortcutError('K')).toContain('Add Command, Control or Option')
  expect(shortcutError('Shift+K')).toContain('Shift on its own')
  expect(shortcutError('nope')).toBe('That is not a shortcut Scout can use.')
})

test('the app\'s own keys cannot be taken', () => {
  expect(shortcutError(launcherShortcut)).toContain("Scout's own")
  for (const reserved of reservedShortcuts) expect(shortcutError(reserved)).toContain("Scout's own")
  // The same key written differently is still the same key.
  expect(shortcutError('shift+cmd+v')).toContain("Scout's own")
  // Large type is one of them, so a command shortcut cannot shadow it.
  expect(shortcutError('Cmd+L')).toContain("Scout's own")
  expect(shortcutError('Cmd+/')).toContain("Scout's own")
  expect(shortcutError('Cmd+1')).toContain("Scout's own")
  expect(shortcutError('Alt+Return')).toContain("Scout's own")
})

test('two commands cannot share a shortcut, but a command keeps its own', () => {
  const taken = [{ id: 1, title: 'Open inbox', shortcut: 'Cmd+Shift+I' }, { id: 2, title: 'Notes', shortcut: 'cmd+alt+n' }]
  expect(shortcutError('Cmd+Shift+I', taken)).toBe('⌘⇧I already runs "Open inbox".')
  // Written another way, it is still taken.
  expect(shortcutError('shift+cmd+i', taken)).toContain('already runs')
  expect(shortcutError('Cmd+Alt+N', taken)).toContain('"Notes"')
  // Editing a command does not report it conflicting with itself.
  expect(shortcutError('Cmd+Shift+I', taken, 1)).toBeNull()
  expect(shortcutError('Cmd+Shift+Y', taken)).toBeNull()
  // A command with no shortcut is never a conflict.
  expect(shortcutError('Cmd+Shift+Y', [{ id: 3, title: 'Empty', shortcut: '' }])).toBeNull()
})

test('a registration id maps back to the command it belongs to', () => {
  expect(shortcutId(42)).toBe('launchpad.command.42')
  expect(commandIdFromShortcut(shortcutId(42))).toBe('42')
  expect(commandIdFromShortcut('launchpad.toggle')).toBeNull()
})

test('a shortcut already in place is left alone', () => {
  const commands = [{ id: 1, title: 'Inbox', shortcut: 'Cmd+Shift+I' }, { id: 2, title: 'Notes', shortcut: 'Cmd+Alt+N' }]
  const registered = [
    { id: 'launchpad.toggle', accelerator: 'Cmd+Space', enabled: true },
    { id: shortcutId(1), accelerator: 'Cmd+Shift+I', enabled: true },
  ]
  const plan = shortcutPlan(commands, registered)
  // Saving an unrelated command must not drop and re-take a shortcut that is already working.
  expect(plan.drop).toEqual([])
  expect(plan.add).toEqual([{ id: shortcutId(2), accelerator: 'Cmd+Alt+N' }])
  // The launcher's own registration is never touched.
  expect(plan.drop).not.toContain('launchpad.toggle')
})

test('a changed, removed or refused shortcut is put back in order', () => {
  const registered = [
    { id: shortcutId(1), accelerator: 'Cmd+Shift+I', enabled: true },
    { id: shortcutId(2), accelerator: 'Cmd+Alt+N', enabled: true },
    { id: shortcutId(3), accelerator: 'Cmd+Alt+J', enabled: false },
  ]
  const plan = shortcutPlan([
    { id: 1, title: 'Inbox', shortcut: 'Cmd+Shift+O' },
    { id: 2, title: 'Notes', shortcut: '' },
    { id: 3, title: 'Jump', shortcut: 'Cmd+Alt+J' },
  ], registered)
  expect(plan.drop).toEqual([shortcutId(1), shortcutId(2)])
  expect(plan.add).toContainEqual({ id: shortcutId(1), accelerator: 'Cmd+Shift+O' })
  // One macOS refused is retried rather than treated as settled.
  expect(plan.add).toContainEqual({ id: shortcutId(3), accelerator: 'Cmd+Alt+J' })
  expect(plan.add.some(entry => entry.id === shortcutId(2))).toBe(false)
})

test('a shortcut written another way is recognised as the one already registered', () => {
  const plan = shortcutPlan([{ id: 1, title: 'Inbox', shortcut: 'shift+cmd+i' }], [{ id: shortcutId(1), accelerator: 'Cmd+Shift+I', enabled: true }])
  expect(plan).toEqual({ drop: [], add: [] })
})

test('prototype names are rejected, Space/Plus/Option+Key record cleanly, and shortcutPlan refuses unsafe global keys', () => {
  expect(normalizeShortcut('Cmd+toString')).toBeNull()
  expect(normalizeShortcut('constructor+A')).toBeNull()
  expect(formatShortcut('Cmd+Plus')).toBe('⌘+')
  expect(shortcutFromEvent({ key: ' ', ctrlKey: true, altKey: true })).toBe('Ctrl+Alt+Space')
  expect(shortcutFromEvent({ key: '+', metaKey: true })).toBe('Cmd+Plus')
  expect(shortcutFromEvent({ key: 'å', code: 'KeyA', altKey: true, metaKey: true })).toBe('Cmd+Alt+A')
  expect(shortcutError('Cmd+Y')).toContain("Scout's own")
  expect(shortcutError('Cmd+Up')).toContain("Scout's own")
  expect(shortcutError('Cmd+Shift+Delete')).toContain("Scout's own")
  const plan = shortcutPlan([
    { id: 1, title: 'Bare', shortcut: 'A' },
    { id: 2, title: 'Reserved', shortcut: 'Cmd+Space' },
    { id: 3, title: 'First', shortcut: 'Cmd+Alt+K' },
    { id: 4, title: 'Duplicate', shortcut: 'alt+cmd+k' },
  ], [])
  expect(plan.add).toEqual([{ id: shortcutId(3), accelerator: 'Cmd+Alt+K' }])
})
