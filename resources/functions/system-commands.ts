import { PermissionError, describeScriptFailure } from './applescript'
import type { ScriptOutcome } from './applescript'
import type { Result } from './search'

/** Commands are fixed here. Nothing a user types, and nothing from a result's content, is ever run as code. */
export type SystemPlan =
  /** `app` is the application the event is addressed to, so a refusal can name the switch that has to be on. */
  | { type: 'applescript', source: string, app: string }
  | { type: 'spawn', command: string, args: readonly string[] }
  | { type: 'url', url: string }
  | { type: 'path', path: string }

export interface SystemCommand {
  id: string
  title: string
  subtitle: string
  aliases: readonly string[]
  /** Asked before running, because the action ends work in progress or cannot be undone. */
  confirm?: string
  plan: SystemPlan
}

const script = (source: string, app: string): SystemPlan => ({ type: 'applescript', source, app })
const pane = (id: string): SystemPlan => ({ type: 'url', url: `x-apple.systempreferences:${id}` })

const actions: readonly SystemCommand[] = [
  { id: 'sleep', title: 'Sleep', subtitle: 'System · Put this Mac to sleep', aliases: ['suspend', 'nap'], plan: { type: 'spawn', command: '/usr/bin/pmset', args: ['sleepnow'] } },
  { id: 'lock-screen', title: 'Lock Screen', subtitle: 'System · Turn off the display; a password is asked if Lock Screen settings require one', aliases: ['lock', 'lock mac', 'secure'], plan: { type: 'spawn', command: '/usr/bin/pmset', args: ['displaysleepnow'] } },
  { id: 'screen-saver', title: 'Start Screen Saver', subtitle: 'System · Start the screen saver now', aliases: ['screensaver'], plan: { type: 'path', path: '/System/Library/CoreServices/ScreenSaverEngine.app' } },
  { id: 'restart', title: 'Restart', subtitle: 'System · Restart this Mac', aliases: ['reboot'], confirm: 'Restart this Mac now? Apps with unsaved work will ask to save.', plan: script('tell application "System Events" to restart', 'System Events') },
  { id: 'shut-down', title: 'Shut Down', subtitle: 'System · Turn off this Mac', aliases: ['power off', 'turn off', 'shutdown'], confirm: 'Shut down this Mac now? Apps with unsaved work will ask to save.', plan: script('tell application "System Events" to shut down', 'System Events') },
  { id: 'log-out', title: 'Log Out', subtitle: 'System · Sign out of this account', aliases: ['logout', 'sign out'], confirm: 'Log out of this account now? Apps with unsaved work will ask to save.', plan: script('tell application "System Events" to log out', 'System Events') },
  { id: 'empty-trash', title: 'Empty Trash', subtitle: 'System · Permanently delete everything in the Trash', aliases: ['trash', 'clear trash', 'bin'], confirm: 'Permanently delete everything in the Trash? This cannot be undone.', plan: script('tell application "Finder" to empty trash', 'Finder') },
  { id: 'eject-disks', title: 'Eject All Disks', subtitle: 'System · Eject every removable disk', aliases: ['eject', 'unmount'], plan: script('tell application "Finder" to eject (every disk whose ejectable is true)', 'Finder') },
  { id: 'toggle-dark-mode', title: 'Toggle Dark Mode', subtitle: 'System · Switch macOS between light and dark', aliases: ['dark mode', 'light mode', 'appearance'], plan: script('tell application "System Events" to tell appearance preferences to set dark mode to not dark mode', 'System Events') },
  { id: 'toggle-mute', title: 'Toggle Mute', subtitle: 'System · Mute or unmute sound output', aliases: ['mute', 'unmute', 'silence', 'volume off'], plan: script('set volume output muted (not (output muted of (get volume settings)))', 'macOS') },
  // Output volume runs 0 to 100. The step is clamped here rather than left to the system, which errors on a value outside that range.
  { id: 'volume-up', title: 'Volume Up', subtitle: 'System · Raise the output volume', aliases: ['louder', 'increase volume', 'turn it up'], plan: script(`set target to (output volume of (get volume settings)) + 10
if target > 100 then set target to 100
set volume output volume target`, 'macOS') },
  { id: 'volume-down', title: 'Volume Down', subtitle: 'System · Lower the output volume', aliases: ['quieter', 'decrease volume', 'turn it down'], plan: script(`set target to (output volume of (get volume settings)) - 10
if target < 0 then set target to 0
set volume output volume target`, 'macOS') },
  { id: 'volume-50', title: 'Set Volume to 50%', subtitle: 'System · Set output volume to half', aliases: ['half volume', 'volume 50', 'medium volume'], plan: script('set volume output volume 50', 'macOS') },
  { id: 'volume-100', title: 'Set Volume to 100%', subtitle: 'System · Set output volume to maximum', aliases: ['max volume', 'full volume', 'volume 100'], plan: script('set volume output volume 100', 'macOS') },
  { id: 'toggle-dock-autohide', title: 'Toggle Dock Auto-Hide', subtitle: 'System · Show or automatically hide the Dock', aliases: ['dock autohide', 'hide dock', 'show dock'], plan: script('tell application "System Events" to tell dock preferences to set autohide to not autohide', 'System Events') },
  { id: 'open-home', title: 'Open Home Folder', subtitle: 'System · Open your Home folder in Finder', aliases: ['home folder', 'finder home'], plan: script('tell application "Finder"\nopen home\nactivate\nend tell', 'Finder') },
  { id: 'open-documents', title: 'Open Documents', subtitle: 'System · Open your Documents folder in Finder', aliases: ['documents folder', 'finder documents'], plan: script('tell application "Finder"\nopen (path to documents folder)\nactivate\nend tell', 'Finder') },
  { id: 'open-downloads', title: 'Open Downloads', subtitle: 'System · Open your Downloads folder in Finder', aliases: ['downloads folder', 'finder downloads'], plan: script('tell application "Finder"\nopen (path to downloads folder)\nactivate\nend tell', 'Finder') },
  { id: 'open-desktop', title: 'Open Desktop', subtitle: 'System · Open your Desktop folder in Finder', aliases: ['desktop folder', 'finder desktop'], plan: script('tell application "Finder"\nopen (path to desktop folder)\nactivate\nend tell', 'Finder') },
  { id: 'open-applications', title: 'Open Applications Folder', subtitle: 'System · Open the Applications folder in Finder', aliases: ['apps folder', 'applications folder'], plan: script('tell application "Finder"\nopen (path to applications folder)\nactivate\nend tell', 'Finder') },
  { id: 'open-utilities', title: 'Open Utilities Folder', subtitle: 'System · Open the Utilities folder in Finder', aliases: ['utilities folder', 'finder utilities'], plan: script('tell application "Finder"\nopen (path to utilities folder)\nactivate\nend tell', 'Finder') },
  { id: 'open-trash', title: 'Open Trash', subtitle: 'System · View items in the Trash', aliases: ['show trash', 'view trash', 'open bin'], plan: script('tell application "Finder"\nopen trash\nactivate\nend tell', 'Finder') },
  { id: 'close-finder-windows', title: 'Close All Finder Windows', subtitle: 'System · Close every open Finder window', aliases: ['close finder', 'tidy finder'], plan: script('tell application "Finder" to close every window', 'Finder') },
  { id: 'restart-finder', title: 'Restart Finder', subtitle: 'System · Relaunch Finder windows', aliases: ['relaunch finder', 'kill finder'], plan: { type: 'spawn', command: '/usr/bin/killall', args: ['Finder'] } },
  { id: 'restart-dock', title: 'Restart Dock', subtitle: 'System · Relaunch the macOS Dock', aliases: ['relaunch dock', 'kill dock'], plan: { type: 'spawn', command: '/usr/bin/killall', args: ['Dock'] } },
]

/**
 * Playback in the system music app. `playpause` is a single AppleScript command, the same thing the key on the keyboard
 * does, so one row covers starting and stopping. Addressing Music launches it if it is not already open, which is what
 * someone asking to play something means.
 */
const music: readonly SystemCommand[] = [
  { id: 'music-play-pause', title: 'Play or Pause', subtitle: 'Music · Start or stop what is playing', aliases: ['play', 'pause', 'music', 'resume', 'stop'], plan: script('tell application "Music" to playpause', 'Music') },
  { id: 'music-next', title: 'Next Track', subtitle: 'Music · Skip to the next track', aliases: ['skip', 'next song', 'forward'], plan: script('tell application "Music" to next track', 'Music') },
  { id: 'music-previous', title: 'Previous Track', subtitle: 'Music · Go back to the previous track', aliases: ['previous song', 'back a track', 'rewind'], plan: script('tell application "Music" to previous track', 'Music') },
]

/**
 * Each target is the identifier of a System Settings extension, optionally followed by `?` and one of its anchors.
 * They are checked against the extensions macOS ships, because an identifier that no longer exists opens nothing.
 */
const panes: readonly [id: string, title: string, aliases: readonly string[], pane: string][] = [
  ['general', 'General Settings', ['about this mac'], 'com.apple.systempreferences.GeneralSettings'],
  ['apple-account', 'Apple Account Settings', ['apple id', 'icloud', 'subscriptions'], 'com.apple.systempreferences.AppleIDSettings'],
  ['family', 'Family Settings', ['family sharing', 'parental controls'], 'com.apple.Family-Settings.extension'],
  ['storage', 'Storage Settings', ['disk space', 'free space'], 'com.apple.settings.Storage'],
  ['appearance', 'Appearance Settings', ['theme', 'accent color'], 'com.apple.Appearance-Settings.extension'],
  ['accessibility', 'Accessibility Settings', ['accessibility', 'voiceover', 'zoom', 'a11y'], 'com.apple.Accessibility-Settings.extension'],
  ['control-center', 'Control Center Settings', ['menu bar'], 'com.apple.ControlCenter-Settings.extension'],
  ['siri', 'Siri Settings', ['dictation'], 'com.apple.Siri-Settings.extension'],
  ['spotlight', 'Spotlight Settings', ['search settings'], 'com.apple.Spotlight-Settings.extension'],
  ['privacy', 'Privacy & Security Settings', ['permissions', 'security'], 'com.apple.settings.PrivacySecurity.extension'],
  ['desktop-dock', 'Desktop & Dock Settings', ['dock', 'stage manager', 'mission control'], 'com.apple.Desktop-Settings.extension'],
  ['displays', 'Displays Settings', ['monitor', 'resolution', 'night shift', 'brightness'], 'com.apple.Displays-Settings.extension'],
  ['wallpaper', 'Wallpaper Settings', ['background', 'desktop picture'], 'com.apple.Wallpaper-Settings.extension'],
  ['screen-time', 'Screen Time Settings', ['downtime', 'app limits'], 'com.apple.Screen-Time-Settings.extension'],
  ['lock-screen-settings', 'Lock Screen Settings', ['password', 'require password'], 'com.apple.Lock-Screen-Settings.extension'],
  ['touch-id', 'Touch ID & Password Settings', ['fingerprint', 'biometrics'], 'com.apple.Touch-ID-Settings.extension'],
  ['users-groups', 'Users & Groups Settings', ['accounts', 'login options'], 'com.apple.Users-Groups-Settings.extension'],
  ['internet-accounts', 'Internet Accounts Settings', ['email accounts'], 'com.apple.Internet-Accounts-Settings.extension'],
  ['wifi', 'Wi-Fi Settings', ['wifi', 'wireless', 'internet'], 'com.apple.wifi-settings-extension'],
  ['network', 'Network Settings', ['ethernet', 'dns', 'proxy', 'firewall'], 'com.apple.Network-Settings.extension'],
  ['vpn', 'VPN Settings', ['virtual private network'], 'com.apple.NetworkExtensionSettingsUI.NESettingsUIExtension'],
  ['bluetooth', 'Bluetooth Settings', ['pair', 'headphones'], 'com.apple.BluetoothSettings'],
  ['sound', 'Sound Settings', ['volume', 'audio', 'microphone', 'output'], 'com.apple.Sound-Settings.extension'],
  ['notifications', 'Notifications Settings', ['alerts', 'banners'], 'com.apple.Notifications-Settings.extension'],
  ['focus', 'Focus Settings', ['do not disturb', 'dnd'], 'com.apple.Focus-Settings.extension'],
  ['battery', 'Battery Settings', ['power', 'low power mode', 'energy'], 'com.apple.Battery-Settings.extension'],
  ['keyboard', 'Keyboard Settings', ['shortcuts', 'text replacement', 'input sources'], 'com.apple.Keyboard-Settings.extension'],
  ['mouse', 'Mouse Settings', ['scroll', 'pointer'], 'com.apple.Mouse-Settings.extension'],
  ['trackpad', 'Trackpad Settings', ['gestures', 'tap to click'], 'com.apple.Trackpad-Settings.extension'],
  ['game-center', 'Game Center Settings', ['games'], 'com.apple.Game-Center-Settings.extension'],
  ['printers', 'Printers & Scanners Settings', ['printing', 'scanner'], 'com.apple.Print-Scan-Settings.extension'],
  ['sharing', 'Sharing Settings', ['file sharing', 'remote login', 'hostname'], 'com.apple.Sharing-Settings.extension'],
  ['airdrop-handoff', 'AirDrop & Handoff Settings', ['airplay', 'continuity'], 'com.apple.AirDrop-Handoff-Settings.extension'],
  ['date-time', 'Date & Time Settings', ['clock', 'timezone', 'time zone'], 'com.apple.Date-Time-Settings.extension'],
  ['language-region', 'Language & Region Settings', ['locale', 'language'], 'com.apple.Localization-Settings.extension'],
  ['login-items', 'Login Items Settings', ['startup', 'launch at login', 'background items'], 'com.apple.LoginItems-Settings.extension'],
  ['software-update', 'Software Update Settings', ['upgrade', 'macos update', 'updates'], 'com.apple.Software-Update-Settings.extension'],
  ['time-machine', 'Time Machine Settings', ['backup'], 'com.apple.Time-Machine-Settings.extension'],
  ['startup-disk', 'Startup Disk Settings', ['boot'], 'com.apple.Startup-Disk-Settings.extension'],
  ['transfer-reset', 'Transfer or Reset Settings', ['erase all content', 'migration assistant', 'factory reset'], 'com.apple.Transfer-Reset-Settings.extension'],
]

/** The lists inside Privacy & Security that people are sent to by name, each opened directly instead of three clicks deep. */
const privacy: readonly [id: string, title: string, aliases: readonly string[], anchor: string][] = [
  ['accessibility', 'Accessibility Permissions', ['control your computer'], 'Privacy_Accessibility'],
  ['automation', 'Automation Permissions', ['apple events', 'applescript'], 'Privacy_Automation'],
  ['full-disk-access', 'Full Disk Access', ['disk access'], 'Privacy_AllFiles'],
  ['files-folders', 'Files & Folders Permissions', ['documents access', 'downloads access'], 'Privacy_FilesAndFolders'],
  ['screen-recording', 'Screen Recording Permissions', ['system audio recording', 'screen capture'], 'Privacy_ScreenCapture'],
  ['input-monitoring', 'Input Monitoring Permissions', ['keystrokes', 'keyboard monitoring'], 'Privacy_ListenEvent'],
  ['camera', 'Camera Permissions', ['webcam'], 'Privacy_Camera'],
  ['microphone', 'Microphone Permissions', ['mic'], 'Privacy_Microphone'],
  ['location', 'Location Services', ['gps', 'location access'], 'Privacy_LocationServices'],
  ['filevault', 'FileVault Settings', ['disk encryption', 'encrypt'], 'FileVault'],
]

export const systemCommands: readonly SystemCommand[] = [
  ...actions,
  ...music,
  ...panes.map(([id, title, aliases, target]): SystemCommand => ({ id: `settings-${id}`, title, subtitle: 'System Settings · Open this pane', aliases: ['system settings', 'preferences', ...aliases], plan: pane(target) })),
  ...privacy.map(([id, title, aliases, anchor]): SystemCommand => ({ id: `privacy-${id}`, title, subtitle: 'System Settings · Privacy & Security', aliases: ['app permissions', ...aliases], plan: pane(`com.apple.settings.PrivacySecurity.extension?${anchor}`) })),
]

const byId = new Map(systemCommands.map(command => [command.id, command]))

/** Unknown identifiers return null, so a forged result can never reach the system. */
export function systemCommand(id: string): SystemCommand | null {
  return byId.get(id) ?? null
}

const results: readonly Result[] = systemCommands.map(command => ({ key: `system:${command.id}`, title: command.title, subtitle: command.subtitle, kind: 'system', content: command.id, searchAliases: command.aliases }))

/** Built once: the list never changes, and it is merged into the searchable set whenever rankings change. */
export function systemCommandResults(): readonly Result[] {
  return results
}

export interface SystemPorts {
  appleScript: (source: string) => Promise<ScriptOutcome>
  spawn: (command: string, args: readonly string[]) => Promise<void>
  openUrl: (url: string) => Promise<void>
  openPath: (path: string) => Promise<void>
}

/**
 * Run one fixed plan. A script that does not run is explained by its own error, so a cancelled confirmation, an app
 * that is waiting on a dialog and a refused permission each say what they are instead of all claiming Automation.
 */
export async function runSystemPlan(command: SystemCommand, ports: SystemPorts): Promise<void> {
  const { plan } = command
  if (plan.type === 'applescript') {
    const outcome = await ports.appleScript(plan.source)
    if (!outcome.ok) {
      const { message, permission } = describeScriptFailure(plan.app, outcome)
      throw new PermissionError(`Scout could not run "${command.title}". ${message}`, permission)
    }
  }
  else if (plan.type === 'spawn') await ports.spawn(plan.command, plan.args)
  else if (plan.type === 'url') await ports.openUrl(plan.url)
  else await ports.openPath(plan.path)
}
