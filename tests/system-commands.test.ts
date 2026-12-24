import { expect, test } from 'bun:test'
import { systemCommand, systemCommandResults, systemCommands } from '../resources/functions/system-commands'
import { createResultSearch } from '../resources/functions/search'

test('every system command is unique, fixed, and described', () => {
  const ids = systemCommands.map(command => command.id)
  expect(new Set(ids).size).toBe(ids.length)
  for (const command of systemCommands) {
    expect(command.title.length).toBeGreaterThan(0)
    expect(command.subtitle).toMatch(/^(System|System Settings|Music) · /)
    if (command.plan.type === 'url') expect(command.plan.url).toMatch(/^x-apple\.systempreferences:com\.apple\.[\w.-]+(\?\w+)?$/)
    if (command.plan.type === 'spawn') expect(command.plan.command).toStartWith('/usr/bin/')
    if (command.plan.type === 'path') expect(command.plan.path).toMatch(/^\/System\/.+\.app$/)
    if (command.plan.type === 'applescript') expect(command.plan.source).not.toContain('${')
  }
})

test('actions that end work or delete data ask first, and harmless ones do not', () => {
  for (const id of ['restart', 'shut-down', 'log-out', 'empty-trash']) expect(systemCommand(id)?.confirm).toBeTruthy()
  // Playback and volume are trivially reversible, so asking first would only be in the way.
  for (const id of ['sleep', 'lock-screen', 'toggle-dark-mode', 'toggle-mute', 'settings-network', 'volume-up', 'volume-down', 'music-play-pause', 'music-next', 'music-previous']) expect(systemCommand(id)?.confirm).toBeUndefined()
})

test('unknown identifiers never resolve to a plan', () => {
  for (const id of ['', 'rm -rf', '__proto__', 'constructor', 'restart; reboot', 'SETTINGS-NETWORK']) expect(systemCommand(id)).toBeNull()
})

test('familiar phrases find the right command', () => {
  const search = createResultSearch(systemCommandResults())
  const first = (query: string) => search(query)[0]?.content
  expect(first('reboot')).toBe('restart')
  expect(first('dark mode')).toBe('toggle-dark-mode')
  expect(first('wifi')).toBe('settings-wifi')
  expect(first('ethernet')).toBe('settings-network')
  expect(first('full disk access')).toBe('privacy-full-disk-access')
  expect(first('screen recording')).toBe('privacy-screen-recording')
  expect(first('storage')).toBe('settings-storage')
  expect(first('privacy')).toBe('settings-privacy')
  expect(first('accessibility')).toBe('settings-accessibility')
  expect(first('camera')).toBe('privacy-camera')
  expect(first('empty trash')).toBe('empty-trash')
  expect(first('lock')).toBe('lock-screen')
  expect(first('backup')).toBe('settings-time-machine')
  expect(first('shutdown')).toBe('shut-down')
  expect(first('permissions')).toBe('settings-privacy')
  expect(first('skip')).toBe('music-next')
  expect(first('louder')).toBe('volume-up')
  expect(first('quieter')).toBe('volume-down')
  // 'play' and 'pause' are the words people reach for, and both mean the one command.
  expect(first('play')).toBe('music-play-pause')
  expect(first('pause')).toBe('music-play-pause')
  expect(first('downloads folder')).toBe('open-downloads')
  expect(first('documents folder')).toBe('open-documents')
  expect(first('home folder')).toBe('open-home')
  expect(first('dock autohide')).toBe('toggle-dock-autohide')
  expect(first('half volume')).toBe('volume-50')
  expect(first('relaunch finder')).toBe('restart-finder')
  expect(first('relaunch dock')).toBe('restart-dock')
  expect(systemCommandResults().every(item => item.kind === 'system' && item.key === `system:${item.content}`)).toBe(true)
})

test('settings panes that macOS no longer ships are not offered', () => {
  // Passwords became its own app in macOS 15, and its pane identifier now opens nothing.
  expect(systemCommand('settings-passwords')).toBeNull()
  const targets = systemCommands.flatMap(command => command.plan.type === 'url' ? [command.plan.url] : [])
  expect(new Set(targets).size).toBe(targets.length)
})
