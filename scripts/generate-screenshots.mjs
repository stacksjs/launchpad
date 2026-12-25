import { existsSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { chromium } from 'playwright'

const CHROME_PATH = '/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'

const scoutSvg = `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect width="64" height="64" rx="16" fill="url(#sg)"/>
  <path d="M18 33.5L46 19L34.5 47L30.2 35.8L18 33.5Z" fill="#fff"/>
  <circle cx="21" cy="21" r="3" fill="#93C5FD"/>
  <defs>
    <linearGradient id="sg" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
      <stop stop-color="#2B6CE8"/>
      <stop offset="1" stop-color="#112A66"/>
    </linearGradient>
  </defs>
</svg>`

const appIcons = {
  calendar: `<svg viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#fff"/><rect width="40" height="12" rx="10" fill="#EF4444"/><rect y="6" width="40" height="6" fill="#EF4444"/><text x="20" y="31" text-anchor="middle" font-family="-apple-system,sans-serif" font-size="18" font-weight="700" fill="#1E293B">24</text></svg>`,
  ghostty: `<svg viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="url(#ghg)"/><path d="M12 16l6 4.5-6 4.5M21 25h8" stroke="#93C5FD" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/><defs><linearGradient id="ghg" x1="0" y1="0" x2="40" y2="40"><stop stop-color="#1E293B"/><stop offset="1" stop-color="#090D16"/></linearGradient></defs></svg>`,
  xcode: `<svg viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="url(#xcg)"/><path d="M12 28L26 14M22 11l7 7-3 3-7-7 3-3z" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/><defs><linearGradient id="xcg" x1="0" y1="0" x2="40" y2="40"><stop stop-color="#38BDF8"/><stop offset="1" stop-color="#1D4ED8"/></linearGradient></defs></svg>`,
  figma: `<svg viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#18181B"/><circle cx="17" cy="14" r="4" fill="#F24E1E"/><circle cx="23" cy="14" r="4" fill="#FF7262"/><circle cx="23" cy="20" r="4" fill="#1ABCFE"/><circle cx="17" cy="20" r="4" fill="#A259FF"/><circle cx="17" cy="26" r="4" fill="#0ACF83"/></svg>`,
  linear: `<svg viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="url(#lng)"/><path d="M11 23l6 6M11 18l11 11M13 13l14 14" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><defs><linearGradient id="lng" x1="0" y1="0" x2="40" y2="40"><stop stop-color="#6366F1"/><stop offset="1" stop-color="#312E81"/></linearGradient></defs></svg>`,
  mail: `<svg viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="url(#mlg)"/><rect x="9" y="13" width="22" height="15" rx="3" fill="#fff"/><path d="M10 14l10 8 10-8" stroke="#2563EB" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><defs><linearGradient id="mlg" x1="0" y1="0" x2="40" y2="40"><stop stop-color="#60A5FA"/><stop offset="1" stop-color="#2563EB"/></linearGradient></defs></svg>`,
  bun: `<svg viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#1C1917"/><ellipse cx="20" cy="21" rx="12" ry="10" fill="#FBF0DF"/><circle cx="16" cy="20" r="1.6" fill="#1C1917"/><circle cx="24" cy="20" r="1.6" fill="#1C1917"/><path d="M18 24c1.2 1 2.8 1 4 0" stroke="#F472B6" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>`,
  ripgrep: `<svg viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#0F172A"/><circle cx="18" cy="18" r="7" stroke="#38BDF8" stroke-width="2.6" fill="none"/><path d="M23.5 23.5L29 29" stroke="#38BDF8" stroke-width="2.8" stroke-linecap="round"/></svg>`,
  gh: `<svg viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#161B22"/><path d="M20 10a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.15-1.11-1.46-1.11-1.46-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.89 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.56 9.56 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.85v2.75c0 .27.18.58.69.48A10 10 0 0 0 20 10z" fill="#F0F6FC"/></svg>`,
  zig: `<svg viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#18181B"/><path d="M11 14h18l-11 12h11" stroke="#F59E0B" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
  sqlite: `<svg viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#0C4A6E"/><ellipse cx="20" cy="14" rx="9" ry="3.5" stroke="#7DD3FC" stroke-width="2" fill="none"/><path d="M11 14v12c0 2 4 3.5 9 3.5s9-1.5 9-3.5V14M11 20c0 2 4 3.5 9 3.5s9-1.5 9-3.5" stroke="#7DD3FC" stroke-width="2" fill="none"/></svg>`,
}

function baseCss(theme) {
  const isLight = theme === 'light'
  return `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%; height: 100%;
    font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }
  .stage {
    position: relative;
    width: 100%; height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: ${isLight
      ? `radial-gradient(900px 620px at 18% 12%, rgba(96, 165, 250, 0.52), transparent 62%),
         radial-gradient(840px 580px at 84% 82%, rgba(99, 102, 241, 0.36), transparent 62%),
         radial-gradient(700px 500px at 78% 16%, rgba(56, 189, 248, 0.36), transparent 60%),
         linear-gradient(145deg, #dce8f8 0%, #c8dcf7 46%, #d9e6fa 100%)`
      : `radial-gradient(960px 640px at 16% 12%, rgba(37, 99, 235, 0.44), transparent 60%),
         radial-gradient(860px 620px at 86% 84%, rgba(79, 70, 229, 0.34), transparent 62%),
         radial-gradient(640px 460px at 78% 16%, rgba(14, 165, 233, 0.24), transparent 60%),
         linear-gradient(155deg, #070d1c 0%, #0d1832 50%, #091022 100%)`};
  }
  .menubar {
    position: absolute; top: 0; left: 0; right: 0; height: 34px;
    padding: 0 18px;
    display: flex; align-items: center; justify-content: space-between;
    background: ${isLight ? 'rgba(255,255,255,0.46)' : 'rgba(9,14,28,0.48)'};
    border-bottom: 1px solid ${isLight ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.08)'};
    backdrop-filter: blur(22px);
    font-size: 13px; font-weight: 550;
    color: ${isLight ? '#0f172a' : 'rgba(241,245,255,0.92)'};
  }
  .menubar-left, .menubar-right { display: flex; align-items: center; gap: 16px; }
  .menubar-bold { font-weight: 700; }
  .menubar-pill {
    padding: 2px 9px; border-radius: 999px;
    background: ${isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.12)'};
    font-size: 11.5px; font-weight: 600;
  }
  .palette {
    width: 1120px;
    border-radius: 26px;
    background: ${isLight ? 'rgba(250, 252, 255, 0.86)' : 'rgba(14, 21, 36, 0.84)'};
    border: 1px solid ${isLight ? 'rgba(255, 255, 255, 0.92)' : 'rgba(255, 255, 255, 0.16)'};
    box-shadow:
      ${isLight
        ? '0 44px 100px -24px rgba(15, 34, 74, 0.36), 0 0 0 1px rgba(20, 34, 56, 0.08), inset 0 1px 0 rgba(255,255,255,0.95)'
        : '0 52px 120px -20px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(59, 130, 246, 0.14), inset 0 1px 0 rgba(255,255,255,0.22)'};
    backdrop-filter: blur(36px) saturate(1.8);
    overflow: hidden;
    color: ${isLight ? '#0f1d35' : '#f1f5ff'};
    margin-top: 18px;
  }
  .search-bar {
    display: flex; align-items: center; gap: 16px;
    padding: 22px 26px;
    border-bottom: 1px solid ${isLight ? 'rgba(15,29,53,0.08)' : 'rgba(255,255,255,0.08)'};
  }
  .search-icon {
    width: 40px; height: 40px; border-radius: 12px;
    display: grid; place-items: center;
    background: ${isLight ? 'rgba(33,92,207,0.1)' : 'rgba(96,165,250,0.16)'};
    color: ${isLight ? '#215ccf' : '#8bb6ff'};
    flex-shrink: 0;
  }
  .search-input {
    flex: 1; font-size: 25px; font-weight: 450; letter-spacing: -0.02em;
    color: ${isLight ? '#0f1d35' : '#f8fafc'};
    display: flex; align-items: center; gap: 2px;
  }
  .search-placeholder { color: ${isLight ? 'rgba(15,29,53,0.42)' : 'rgba(226,235,249,0.44)'}; }
  .caret { display: inline-block; width: 2.5px; height: 28px; border-radius: 2px; background: ${isLight ? '#215ccf' : '#60a5fa'}; }
  .mode-chip {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 7px 14px; border-radius: 10px;
    background: ${isLight ? 'rgba(33,92,207,0.1)' : 'rgba(96,165,250,0.16)'};
    border: 1px solid ${isLight ? 'rgba(33,92,207,0.22)' : 'rgba(139,182,255,0.28)'};
    color: ${isLight ? '#174698' : '#bfdbfe'};
    font-size: 14px; font-weight: 600;
  }
  .esc-key {
    padding: 6px 12px; border-radius: 9px;
    border: 1px solid ${isLight ? 'rgba(15,29,53,0.12)' : 'rgba(255,255,255,0.14)'};
    background: ${isLight ? 'rgba(15,29,53,0.04)' : 'rgba(255,255,255,0.05)'};
    color: ${isLight ? '#475569' : '#94a3b8'};
    font-size: 13px; font-weight: 600;
  }
  .section-head {
    display: flex; align-items: center; justify-content: space-between;
    padding: 13px 26px 9px;
    font-size: 13px; font-weight: 620; letter-spacing: 0.01em;
    color: ${isLight ? '#64748b' : '#94a3b8'};
  }
  .list { padding: 0 16px 14px; display: flex; flex-direction: column; gap: 4px; }
  .row {
    display: flex; align-items: center; gap: 15px;
    padding: 11px 14px; border-radius: 14px;
    border: 1px solid transparent;
  }
  .row.selected {
    background: ${isLight ? 'rgba(33, 92, 207, 0.11)' : 'rgba(59, 130, 246, 0.19)'};
    border-color: ${isLight ? 'rgba(33, 92, 207, 0.28)' : 'rgba(147, 197, 253, 0.34)'};
    box-shadow: ${isLight ? '0 4px 16px -8px rgba(33,92,207,0.24)' : '0 8px 22px -10px rgba(37,99,235,0.45)'};
  }
  .row-icon { width: 40px; height: 40px; flex-shrink: 0; border-radius: 10px; overflow: hidden; display: grid; place-items: center; }
  .row-icon svg { width: 40px; height: 40px; display: block; }
  .row-body { flex: 1; min-width: 0; }
  .row-title { font-size: 16.5px; font-weight: 610; letter-spacing: -0.01em; color: ${isLight ? '#0f1d35' : '#f8fafc'}; display: flex; align-items: center; gap: 8px; }
  .row-sub { font-size: 13.5px; color: ${isLight ? '#526580' : '#94a3b8'}; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tag {
    display: inline-flex; align-items: center; padding: 3px 9px; border-radius: 7px;
    font-size: 12px; font-weight: 600;
    background: ${isLight ? 'rgba(15,29,53,0.06)' : 'rgba(255,255,255,0.08)'};
    color: ${isLight ? '#334155' : '#cbd5e1'};
  }
  .tag.green { background: rgba(34, 197, 94, 0.16); color: ${isLight ? '#15803d' : '#86efac'}; border: 1px solid rgba(34,197,94,0.28); }
  .tag.blue { background: rgba(59, 130, 246, 0.18); color: ${isLight ? '#1d4ed8' : '#93c5fd'}; border: 1px solid rgba(96,165,250,0.3); }
  .tag.purple { background: rgba(168, 85, 247, 0.18); color: ${isLight ? '#7e22ce' : '#d8b4fe'}; border: 1px solid rgba(192,132,252,0.3); }
  .kbd {
    padding: 4px 9px; border-radius: 7px;
    border: 1px solid ${isLight ? 'rgba(15,29,53,0.12)' : 'rgba(255,255,255,0.14)'};
    background: ${isLight ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.06)'};
    font-size: 12.5px; font-weight: 600; color: ${isLight ? '#475569' : '#cbd5e1'};
    font-family: ui-monospace, 'SF Mono', monospace;
  }
  .footer {
    display: flex; align-items: center; justify-content: space-between;
    padding: 13px 22px;
    border-top: 1px solid ${isLight ? 'rgba(15,29,53,0.08)' : 'rgba(255,255,255,0.08)'};
    background: ${isLight ? 'rgba(241,245,252,0.72)' : 'rgba(9,14,26,0.56)'};
    font-size: 13.5px; color: ${isLight ? '#475569' : '#94a3b8'};
  }
  .footer-left, .footer-right { display: flex; align-items: center; gap: 12px; }
  .brand-mini { display: inline-flex; align-items: center; gap: 8px; font-weight: 660; color: ${isLight ? '#0f1d35' : '#f8fafc'}; }
  .brand-mini svg { width: 22px; height: 22px; border-radius: 6px; }
  .primary-btn {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 7px 15px; border-radius: 10px;
    background: #2563eb; color: #fff; font-weight: 640; font-size: 13.5px;
    box-shadow: 0 6px 16px -6px rgba(37,99,235,0.65);
  }
  .split { display: grid; grid-template-columns: 1.05fr 0.95fr; min-height: 440px; }
  .split-left { border-right: 1px solid ${isLight ? 'rgba(15,29,53,0.08)' : 'rgba(255,255,255,0.08)'}; padding: 14px 16px; display: flex; flex-direction: column; gap: 6px; }
  .split-right { padding: 20px 24px; display: flex; flex-direction: column; justify-content: space-between; background: ${isLight ? 'rgba(241,246,254,0.45)' : 'rgba(8,13,24,0.42)'}; }
  .panel-card {
    border-radius: 16px; padding: 16px 18px;
    border: 1px solid ${isLight ? 'rgba(15,29,53,0.08)' : 'rgba(255,255,255,0.1)'};
    background: ${isLight ? '#fff' : 'rgba(17,26,44,0.75)'};
  }
  .mono { font-family: ui-monospace, 'SF Mono', Menlo, monospace; }
  `
}

function wrapDoc(theme, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${baseCss(theme)}</style></head><body>
  <div class="stage">
    <div class="menubar">
      <div class="menubar-left">
        <span class="menubar-bold"></span>
        <span class="menubar-bold">Scout</span>
        <span>Applications</span>
        <span>Instant</span>
        <span>Pantry</span>
        <span>Clipboard</span>
        <span>Workflows</span>
      </div>
      <div class="menubar-right">
        <span class="menubar-pill">⌘ Space</span>
        <span>Thu 9:41 AM</span>
      </div>
    </div>
    ${body}
  </div>
  </body></html>`
}

const searchIconSvg = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`

function appsBody(theme, query = '', showInstantStrip = false) {
  const rows = [
    { icon: appIcons.calendar, title: 'Calendar', sub: 'Application · Suggested · Frequent', kbd: '⌘ 1', selected: true },
    { icon: appIcons.ghostty, title: 'Ghostty', sub: 'Application · Alias: term · ~/Code/Apps/scout', kbd: '⌘ 2' },
    { icon: appIcons.xcode, title: 'Xcode', sub: 'Application · macOS 26 SDK · Swift 6', kbd: '⌘ 3' },
    { icon: appIcons.figma, title: 'Figma', sub: 'Application · Design Systems', kbd: '⌘ 4' },
    { icon: appIcons.linear, title: 'Linear', sub: 'Application · Issue Tracking', kbd: '⌘ 5' },
    { icon: appIcons.mail, title: 'Mail', sub: 'Application · Apple Mail', kbd: '⌘ 6' },
  ]
  const instantBanner = showInstantStrip
    ? `<div style="margin:12px 16px 2px;padding:12px 16px;border-radius:14px;display:flex;align-items:center;justify-content:space-between;background:${theme === 'light' ? 'rgba(33,92,207,0.07)' : 'rgba(59,130,246,0.12)'};border:1px solid ${theme === 'light' ? 'rgba(33,92,207,0.18)' : 'rgba(139,182,255,0.22)'};">
        <div style="display:flex;align-items:center;gap:12px;">
          <span style="width:28px;height:28px;border-radius:8px;background:#215ccf;box-shadow:0 4px 12px rgba(33,92,207,0.45);display:inline-block;"></span>
          <div>
            <div style="font-size:14px;font-weight:640;">Instant Tools ready · 40+ offline utilities</div>
            <div class="mono" style="font-size:12.5px;opacity:0.75;">#215ccf → hsl(220, 72%, 47%) · 24% off 189 = 143.64 · cron 0 9 * * 1</div>
          </div>
        </div>
        <span class="tag blue">Liquid Glass · v1.3</span>
      </div>`
    : ''
  return `<div class="palette">
    <div class="search-bar">
      <div class="search-icon">${searchIconSvg}</div>
      <div class="search-input">${query ? `<span>${query}</span><span class="caret"></span>` : `<span class="search-placeholder">Search apps, files, instant tools, and commands...</span>`}</div>
      <span class="mode-chip">All · Liquid Glass</span>
      <span class="esc-key">esc</span>
    </div>
    ${instantBanner}
    <div class="section-head"><span>Applications &amp; Aliases</span><span>48 indexed · local SQLite</span></div>
    <div class="list">
      ${rows.map(r => `<div class="row${r.selected ? ' selected' : ''}">
        <div class="row-icon">${r.icon}</div>
        <div class="row-body">
          <div class="row-title">${r.title}</div>
          <div class="row-sub">${r.sub}</div>
        </div>
        <span class="kbd">${r.kbd}</span>
      </div>`).join('')}
    </div>
    <div class="footer">
      <div class="footer-left">
        <span class="brand-mini">${scoutSvg} Scout 1.3</span>
        <span>Aliases <span class="kbd">⌘ E</span></span>
        <span>Inspector <span class="kbd">⌘ Y</span></span>
      </div>
      <div class="footer-right">
        <span>Favorite <span class="kbd">⌘ D</span></span>
        <span class="primary-btn">Open ↵</span>
      </div>
    </div>
  </div>`
}

function githubBody() {
  const rows = [
    { kind: 'PR', badge: 'green', num: '#41', title: 'feat(github): secretless Device Flow OAuth + Keychain session', sub: 'stacksjs/scout · open · 2 approvals · checks passing', kbd: '⌘ 1', selected: true },
    { kind: 'PR', badge: 'purple', num: '#40', title: 'feat(companion): encrypted local-network iOS Companion bridge', sub: 'stacksjs/scout · merged · SwiftUI package', kbd: '⌘ 2' },
    { kind: 'PR', badge: 'green', num: '#39', title: 'feat(snippets): CGEventTap global inline snippet expansion', sub: 'stacksjs/scout · open · ready for review', kbd: '⌘ 3' },
    { kind: 'Issue', badge: 'blue', num: '#38', title: 'Declarative multi-step workflow chains with visual debugger', sub: 'stacksjs/scout · enhancement · 4 comments', kbd: '⌘ 4' },
    { kind: 'Issue', badge: 'blue', num: '#37', title: 'Clipboard history image & file pasteboard media store', sub: 'stacksjs/scout · shipped in v1.3.1', kbd: '⌘ 5' },
  ]
  return `<div class="palette">
    <div class="search-bar">
      <div class="search-icon">${searchIconSvg}</div>
      <div class="search-input"><span>stacksjs/scout</span><span class="caret"></span></div>
      <span class="mode-chip">GitHub · @chrisbbreuer</span>
      <span class="esc-key">esc</span>
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 26px;border-bottom:1px solid rgba(255,255,255,0.07);font-size:13px;">
      <div style="display:flex;gap:8px;">
        <span class="tag blue">Pull Requests &amp; Issues</span>
        <span class="tag">Review Requests (2)</span>
        <span class="tag">Notifications (3)</span>
      </div>
      <span class="tag green">Device Flow OAuth · Keychain</span>
    </div>
    <div class="section-head"><span>stacksjs/scout</span><span>5 matching items</span></div>
    <div class="list">
      ${rows.map(r => `<div class="row${r.selected ? ' selected' : ''}">
        <div class="row-icon">${appIcons.gh}</div>
        <div class="row-body">
          <div class="row-title"><span class="tag ${r.badge}">${r.kind} ${r.num}</span> ${r.title}</div>
          <div class="row-sub">${r.sub}</div>
        </div>
        <span class="kbd">${r.kbd}</span>
      </div>`).join('')}
    </div>
    <div class="footer">
      <div class="footer-left">
        <span class="brand-mini">${scoutSvg} GitHub</span>
        <span>Copy URL <span class="kbd">⌘ C</span></span>
        <span>Inspect <span class="kbd">⌘ Y</span></span>
      </div>
      <div class="footer-right">
        <span class="primary-btn">Open in Browser ↵</span>
      </div>
    </div>
  </div>`
}

function clipboardBody() {
  const items = [
    { badge: 'Image', badgeCls: 'blue', title: 'scout-liquid-glass-hero.png', sub: 'Today · 2:14 PM · CleanShot X · 1440×900 · 92 KB', selected: true },
    { badge: 'Color', badgeCls: 'purple', title: '#215ccf', sub: 'Today · 2:11 PM · Figma · hsl(220, 72%, 47%)' },
    { badge: 'Code', badgeCls: 'green', title: './buddy lint && ./buddy typecheck && ./buddy test', sub: 'Today · 1:58 PM · Ghostty · 49 chars' },
    { badge: 'Link', badgeCls: '', title: 'https://scout.stacksjs.com/blog/introducing-scout', sub: 'Today · 1:42 PM · Safari' },
    { badge: 'File', badgeCls: '', title: 'Scout-1.3.1.dmg.zip', sub: 'Today · 1:30 PM · Finder · 30.2 MB' },
  ]
  return `<div class="palette">
    <div class="search-bar">
      <div class="search-icon">${searchIconSvg}</div>
      <div class="search-input"><span class="search-placeholder">Filter clipboard text, images, colors, or source app...</span></div>
      <span class="mode-chip">Clipboard History</span>
      <span class="esc-key">esc</span>
    </div>
    <div class="split">
      <div class="split-left">
        <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 8px 8px;font-size:12.5px;color:#94a3b8;">
          <span>Local SQLite + Disk Media Store</span>
          <span class="tag">All apps ▾</span>
        </div>
        ${items.map(it => `<div class="row${it.selected ? ' selected' : ''}" style="padding:10px 12px;">
          <div class="row-body">
            <div class="row-title" style="font-size:15px;"><span class="tag ${it.badgeCls}">${it.badge}</span> ${it.title}</div>
            <div class="row-sub" style="font-size:12.5px;">${it.sub}</div>
          </div>
        </div>`).join('')}
      </div>
      <div class="split-right">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <span style="font-size:13px;font-weight:640;color:#93c5fd;">IMAGE PREVIEW · LOCAL DISK</span>
            <span class="mono" style="font-size:12px;color:#94a3b8;">1440 × 900 PNG</span>
          </div>
          <div class="panel-card" style="padding:14px;background:linear-gradient(145deg,#1d4ed8 0%,#1e3a8a 48%,#0f172a 100%);border-color:rgba(147,197,253,0.28);">
            <div style="border-radius:11px;padding:16px;background:rgba(12,19,34,0.82);border:1px solid rgba(255,255,255,0.16);backdrop-filter:blur(12px);">
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
                <span style="width:26px;height:26px;display:inline-block;">${scoutSvg}</span>
                <span style="font-weight:650;font-size:14.5px;color:#fff;">Scout 1.3 · Liquid Glass</span>
                <span class="tag green" style="margin-left:auto;">Saved locally</span>
              </div>
              <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;">
                <div style="height:36px;border-radius:8px;background:#215ccf;"></div>
                <div style="height:36px;border-radius:8px;background:#3b82f6;"></div>
                <div style="height:36px;border-radius:8px;background:#8bb6ff;"></div>
                <div style="height:36px;border-radius:8px;background:#111927;border:1px solid rgba(255,255,255,0.14);"></div>
              </div>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px;font-size:12.5px;color:#94a3b8;">
            <div class="panel-card" style="padding:10px 12px;"><div style="color:#cbd5e1;font-weight:600;">Source App</div>CleanShot X</div>
            <div class="panel-card" style="padding:10px 12px;"><div style="color:#cbd5e1;font-weight:600;">Retention</div>30 days · Never synced</div>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding-top:14px;border-top:1px solid rgba(255,255,255,0.08);font-size:13px;">
          <span style="color:#86efac;">● Opt-in recording active</span>
          <span style="color:#93c5fd;font-weight:600;">Save as snippet <span class="kbd">⌘ S</span></span>
        </div>
      </div>
    </div>
    <div class="footer">
      <div class="footer-left">
        <span class="brand-mini">${scoutSvg} Clipboard</span>
        <span>Quick Look <span class="kbd">⌘ Y</span></span>
        <span>Clear history</span>
      </div>
      <div class="footer-right">
        <span class="primary-btn">Paste to Front App ↵</span>
      </div>
    </div>
  </div>`
}

function pantryBody() {
  const pkgs = [
    { icon: appIcons.ripgrep, name: 'ripgrep', version: '14.1.1', type: 'cli', status: 'Installed', statusCls: 'green', desc: 'Fast recursive line-oriented regex search', selected: true },
    { icon: appIcons.bun, name: 'Bun', version: '1.4.4', type: 'cli', status: 'Installed', statusCls: 'green', desc: 'All-in-one JavaScript & TypeScript runtime' },
    { icon: appIcons.ghostty, name: 'Ghostty', version: '1.2.0', type: 'app', status: 'Installed', statusCls: 'green', desc: 'GPU-accelerated native macOS terminal' },
    { icon: appIcons.gh, name: 'GitHub CLI', version: '2.68.1', type: 'cli', status: 'Available', statusCls: 'blue', desc: 'Pull requests, issues, and Actions from terminal' },
    { icon: appIcons.zig, name: 'Zig', version: '0.15.0', type: 'cli', status: 'Available', statusCls: 'blue', desc: 'Systems programming language and toolchain' },
  ]
  return `<div class="palette">
    <div class="search-bar">
      <div class="search-icon">${searchIconSvg}</div>
      <div class="search-input"><span>ripgrep</span><span class="caret"></span></div>
      <span class="mode-chip">Pantry · Connected</span>
      <span class="esc-key">esc</span>
    </div>
    <div class="split">
      <div class="split-left">
        <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 8px 8px;font-size:12.5px;color:#94a3b8;">
          <span>Pantry Catalog · Apps, CLIs, Fonts</span>
          <span class="tag green">Keychain Paired</span>
        </div>
        ${pkgs.map(p => `<div class="row${p.selected ? ' selected' : ''}" style="padding:10px 12px;">
          <div class="row-icon">${p.icon}</div>
          <div class="row-body">
            <div class="row-title" style="font-size:15px;">${p.name} <span class="mono" style="font-size:12px;color:#94a3b8;font-weight:500;">${p.version}</span></div>
            <div class="row-sub" style="font-size:12.5px;">${p.desc}</div>
          </div>
          <span class="tag ${p.statusCls}">${p.status}</span>
        </div>`).join('')}
      </div>
      <div class="split-right">
        <div>
          <div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;">
            <div class="row-icon" style="width:46px;height:46px;">${appIcons.ripgrep}</div>
            <div>
              <div style="font-size:18px;font-weight:680;">ripgrep <span class="tag green" style="margin-left:6px;">v14.1.1</span></div>
              <div style="font-size:13px;color:#94a3b8;margin-top:2px;">CLI Tool · arm64-darwin · MIT License</div>
            </div>
          </div>
          <div class="panel-card mono" style="font-size:12.5px;line-height:1.72;background:#090f1d;border-color:rgba(147,197,253,0.18);">
            <div style="color:#94a3b8;">$ pantry install ripgrep</div>
            <div style="color:#93c5fd;">→ Resolving ripgrep@14.1.1 (darwin-arm64)</div>
            <div style="color:#86efac;">✓ Verified sha256 digest (0.42s)</div>
            <div style="color:#86efac;">✓ Linked ~/.pantry/bin/rg</div>
            <div style="color:#e2e8f0;margin-top:6px;">Ready in PATH &amp; Scout All search.</div>
          </div>
          <div style="display:flex;gap:8px;margin-top:14px;">
            <span class="tag">Managed by Pantry</span>
            <span class="tag">Trash-safe uninstall</span>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding-top:14px;border-top:1px solid rgba(255,255,255,0.08);font-size:13px;">
          <span style="color:#94a3b8;">~/.pantry/bin/rg</span>
          <span style="color:#86efac;font-weight:620;">✓ Up to date</span>
        </div>
      </div>
    </div>
    <div class="footer">
      <div class="footer-left">
        <span class="brand-mini">${scoutSvg} Pantry</span>
        <span>Reinstall <span class="kbd">⌘ R</span></span>
        <span>Logs <span class="kbd">⌘ L</span></span>
      </div>
      <div class="footer-right">
        <span class="primary-btn">Open Details ↵</span>
      </div>
    </div>
  </div>`
}

function instantBody() {
  const shades = ['#eff6ff', '#dbeafe', '#bfdbfe', '#93c5fd', '#60a5fa', '#3b82f6', '#215ccf', '#1d4ed8', '#1e3a8a']
  const items = [
    { badge: 'Color', badgeCls: 'blue', title: '#215ccf · Scout Royal Blue', sub: 'hsl(220, 72%, 47%) · oklch(0.49 0.19 261) · WCAG AA 6.4:1', selected: true },
    { badge: 'Math', badgeCls: 'green', title: '24% off 189  →  143.64', sub: 'Press Tab to chain output into next calculation' },
    { badge: 'Cron', badgeCls: 'purple', title: 'cron 0 9 * * 1  →  Every Monday at 09:00', sub: 'Next run: Mon Dec 28, 2026 at 09:00 PST' },
    { badge: 'CIDR', badgeCls: '', title: '10.0.0.0/24  →  254 usable hosts', sub: '10.0.0.1 – 10.0.0.254 · Netmask 255.255.255.0' },
    { badge: 'Snippet', badgeCls: 'green', title: ';release  →  ./buddy lint && ./buddy typecheck && ./buddy test', sub: 'Inline CGEventTap auto-expansion enabled globally' },
  ]
  return `<div class="palette">
    <div class="search-bar">
      <div class="search-icon">${searchIconSvg}</div>
      <div class="search-input"><span>#215ccf</span><span class="caret"></span></div>
      <span class="mode-chip">Instant · 40+ Offline Tools</span>
      <span class="esc-key">esc</span>
    </div>
    <div class="split">
      <div class="split-left">
        <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 8px 8px;font-size:12.5px;color:#94a3b8;">
          <span>Zero network calls · 0ms latency</span>
          <span class="tag blue">Detail Inspector ⌘Y</span>
        </div>
        ${items.map(it => `<div class="row${it.selected ? ' selected' : ''}" style="padding:10px 12px;">
          <div class="row-body">
            <div class="row-title" style="font-size:15px;"><span class="tag ${it.badgeCls}">${it.badge}</span> ${it.title}</div>
            <div class="row-sub" style="font-size:12.5px;">${it.sub}</div>
          </div>
        </div>`).join('')}
      </div>
      <div class="split-right">
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
            <span style="font-size:13px;font-weight:640;color:#93c5fd;">DETAIL INSPECTOR · COLOR</span>
            <span class="tag green">WCAG AA 6.4:1 Pass</span>
          </div>
          <div style="height:84px;border-radius:16px;background:linear-gradient(135deg,#3b82f6 0%,#215ccf 55%,#174698 100%);box-shadow:0 16px 32px -12px rgba(33,92,207,0.65);display:flex;align-items:flex-end;justify-content:space-between;padding:14px 16px;color:#fff;">
            <span class="mono" style="font-size:20px;font-weight:700;">#215ccf</span>
            <span style="font-size:12.5px;opacity:0.9;">Click any token to copy</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(9,1fr);gap:5px;margin-top:12px;">
            ${shades.map(hex => `<div style="height:26px;border-radius:6px;background:${hex};border:1px solid rgba(255,255,255,0.12);"></div>`).join('')}
          </div>
          <div class="panel-card mono" style="margin-top:14px;padding:12px 14px;font-size:12.5px;line-height:1.85;display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;">
            <div><span style="color:#94a3b8;">RGB</span> 33, 92, 207</div>
            <div><span style="color:#94a3b8;">HSL</span> 220°, 72%, 47%</div>
            <div><span style="color:#94a3b8;">OKLCH</span> 0.49 0.19 261</div>
            <div><span style="color:#94a3b8;">Swift</span> Color(hex: 0x215ccf)</div>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding-top:14px;border-top:1px solid rgba(255,255,255,0.08);font-size:13px;">
          <span style="color:#94a3b8;">Large Type <span class="kbd">⌘ L</span></span>
          <span style="color:#93c5fd;font-weight:600;">Copy Hex <span class="kbd">↵</span></span>
        </div>
      </div>
    </div>
    <div class="footer">
      <div class="footer-left">
        <span class="brand-mini">${scoutSvg} Instant Tools</span>
        <span>Chain Math <span class="kbd">Tab</span></span>
        <span>All Shortcuts <span class="kbd">⌘ /</span></span>
      </div>
      <div class="footer-right">
        <span class="primary-btn">Copy Result ↵</span>
      </div>
    </div>
  </div>`
}

const shots = [
  { file: 'public/images/blog/introducing-scout-cover.jpg', width: 1440, height: 810, html: wrapDoc('light', appsBody('light', '', true)), quality: 84 },
  { file: 'public/images/applications.jpg', width: 1440, height: 900, html: wrapDoc('dark', appsBody('dark', '', false)), quality: 84 },
  { file: 'public/images/applications-light.jpg', width: 1440, height: 900, html: wrapDoc('light', appsBody('light', '', false)), quality: 84 },
  { file: 'public/images/github.jpg', width: 1440, height: 900, html: wrapDoc('dark', githubBody()), quality: 84 },
  { file: 'public/images/clipboard.jpg', width: 1440, height: 900, html: wrapDoc('dark', clipboardBody()), quality: 84 },
  { file: 'public/images/pantry.jpg', width: 1440, height: 900, html: wrapDoc('dark', pantryBody()), quality: 84 },
  { file: 'public/images/workflows-instant.jpg', width: 1440, height: 900, html: wrapDoc('dark', instantBody()), quality: 84 },
]

const executablePath = existsSync(CHROME_PATH) ? CHROME_PATH : undefined
const browser = await chromium.launch({ executablePath, headless: true })
try {
  for (const shot of shots) {
    const outPath = resolve(shot.file)
    mkdirSync(dirname(outPath), { recursive: true })
    const page = await browser.newPage({ viewport: { width: shot.width, height: shot.height }, deviceScaleFactor: 1 })
    await page.setContent(shot.html, { waitUntil: 'load' })
    await page.screenshot({ path: outPath, type: 'jpeg', quality: shot.quality })
    await page.close()
    console.log(`✓ Generated ${shot.file} (${shot.width}x${shot.height})`)
  }
}
finally {
  await browser.close()
}
