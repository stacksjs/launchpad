import type { NativeTrayMenuItem } from '@stacksjs/desktop/browser'

export const supportLinks: Record<string, string> = {
  feedback: 'https://github.com/stacksjs/scout/issues/new',
  manual: 'https://github.com/stacksjs/scout#readme',
  troubleshooting: 'https://github.com/stacksjs/scout/blob/main/docs/troubleshooting.md',
  subscribe: 'https://scout.stacksjs.com/#updates',
  community: 'https://stacksjs.com/discord',
  follow: 'https://bsky.app/profile/stacksjs.com',
  releases: 'https://github.com/stacksjs/scout/releases',
}

export const launcherTrayMenu: NativeTrayMenuItem[] = [
  { label: 'Open Scout', action: 'scout.open', shortcut: 'cmd+space' },
  { type: 'separator' },
  { label: 'Send Feedback…', action: 'scout.feedback' },
  { label: 'Manual', action: 'scout.manual' },
  { label: 'Troubleshooting', action: 'scout.troubleshooting' },
  { type: 'separator' },
  { label: 'Subscribe for Updates', action: 'scout.subscribe' },
  { label: 'Join our Community', action: 'scout.community' },
  { label: 'Follow Us', action: 'scout.follow' },
  { type: 'separator' },
  { label: 'About Scout', action: 'scout.about' },
  { label: 'Release Notes', action: 'scout.releases' },
  { label: 'Check for Updates…', action: 'scout.updates' },
  { label: 'Settings…', action: 'scout.settings', shortcut: 'cmd+,' },
  { type: 'separator' },
  { label: 'Open Console', action: 'scout.console' },
  { label: 'Copy Diagnostics', action: 'scout.diagnostics' },
  { type: 'separator' },
  { label: 'Quit Scout', action: 'quit', shortcut: 'cmd+q' },
]

/** Diagnostics describe capabilities only. No paths, clipboard, tokens or usage history. */
export function launcherDiagnostics(info: { version: string, bundleId?: string, sandboxed?: boolean }): string {
  return ['Scout diagnostics', `Version: ${info.version}`, `Bundle: ${info.bundleId || 'com.stacksjs.launchpad'}`, `Sandboxed: ${info.sandboxed ? 'yes' : 'no'}`].join('\n')
}
