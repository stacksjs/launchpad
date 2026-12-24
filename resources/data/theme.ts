/**
 * Minimal standalone boot script for Scout's static marketing page.
 *
 * Emitted as plain inline `<script>` text via `{!! themeBootScript !!}` so STX
 * never pulls in its 250 KB client hydration runtime on static marketing pages.
 * Handles theme selection before first paint, the scroll-triggered frosted nav
 * observer, delegated copy buttons, Escape menu dismissal, and progressive
 * enhancement for the native Stacks newsletter subscription form.
 */

declare global {
  interface Window {
    scoutTheme?: (next: string) => void
    stxTheme?: (next: string) => void
  }
}

function bootTheme(): void {
  const modes = ['light', 'dark']
  const root = document.documentElement

  const attempt = (read: () => string | null): string => {
    try { return read() || '' }
    catch { return '' }
  }

  const requested = attempt(() => new URLSearchParams(location.search).get('theme'))
  const saved = attempt(() => localStorage.getItem('scout-theme') || localStorage.getItem('stacks-theme'))
  const system = attempt(() => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))
  const theme = [requested, saved, system].find(mode => modes.includes(mode)) || 'light'

  const mark = (current: string | null): void => {
    for (const button of document.querySelectorAll('.theme-toggle button'))
      button.setAttribute('aria-pressed', String(button.getAttribute('data-t') === current))
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', current === 'dark' ? '#080c14' : '#e8eef6')
  }

  root.setAttribute('data-theme', theme)

  const applyTheme = (next: string): void => {
    if (!modes.includes(next)) return
    try {
      localStorage.setItem('scout-theme', next)
      localStorage.setItem('stacks-theme', next)
    }
    catch {}
    root.setAttribute('data-theme', next)
    mark(next)
  }

  window.scoutTheme = applyTheme
  window.stxTheme = applyTheme

  const initHomeNav = (): void => {
    if (typeof IntersectionObserver === 'undefined' || typeof document.querySelector !== 'function')
      return
    const body = document.body
    if (!body || body.getAttribute('data-home-bento') !== 'true')
      return
    const hero = document.querySelector('.home-hero')
    if (!hero)
      return

    root.setAttribute('data-home-nav', 'ready')
    root.setAttribute('data-home-nav-visible', 'false')

    const observer = new IntersectionObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      root.setAttribute('data-home-nav-visible', entry.isIntersecting ? 'false' : 'true')
    }, { threshold: 0.08 })
    observer.observe(hero)
  }

  const onReady = (): void => {
    mark(root.getAttribute('data-theme'))
    initHomeNav()
  }

  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', onReady, { once: true })
  else
    onReady()

  let liveRegion: HTMLElement | null = null
  const announce = (message: string): void => {
    if (!document.body) return
    if (!liveRegion) {
      liveRegion = document.createElement('div')
      liveRegion.setAttribute('aria-live', 'polite')
      liveRegion.setAttribute('aria-atomic', 'true')
      liveRegion.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap'
      document.body.appendChild(liveRegion)
    }
    liveRegion.textContent = ''
    setTimeout(() => {
      if (liveRegion) liveRegion.textContent = message
    }, 20)
  }

  document.addEventListener('click', (event: Event) => {
    const target = event.target as HTMLElement | null
    if (!target || typeof target.closest !== 'function') return

    const themeBtn = target.closest('.theme-toggle button[data-t]') as HTMLElement | null
    if (themeBtn) {
      const next = themeBtn.getAttribute('data-t') || ''
      if (next) applyTheme(next)
      return
    }

    const trigger = target.closest('[data-copy]') as HTMLElement | null
    if (!trigger) return

    const text = trigger.getAttribute('data-copy') || ''
    if (!text || typeof navigator === 'undefined' || !navigator.clipboard) return

    navigator.clipboard.writeText(text).then(() => {
      trigger.setAttribute('data-copied', 'true')
      announce(`Copied ${text}`)
      setTimeout(() => trigger.removeAttribute('data-copied'), 1600)
    }).catch(() => {})
  })

  document.addEventListener('keydown', (event: Event) => {
    if ((event as KeyboardEvent).key !== 'Escape') return
    for (const menu of document.querySelectorAll('.nav-menu[open]'))
      menu.removeAttribute('open')
    const active = document.activeElement as HTMLElement | null
    if (active && typeof active.closest === 'function' && active.closest('.site-nav') && typeof active.blur === 'function')
      active.blur()
  })

  // Progressive enhancement for Scout's native Stacks /api/subscribe form.
  document.addEventListener('submit', (event: Event) => {
    const form = event.target as HTMLFormElement | null
    if (!form || typeof form.getAttribute !== 'function' || form.getAttribute('data-subscribe-form') !== 'true')
      return
    event.preventDefault()

    const input = form.querySelector('#subscriber-email') as HTMLInputElement | null
    const button = form.querySelector('button[type="submit"]') as HTMLButtonElement | null
    const errorBox = form.querySelector('#subscription-error') as HTMLElement | null
    const container = form.parentElement
    if (!input || !button || input.disabled) return

    const email = input.value.trim()
    if (!email) return

    const idleLabel = button.getAttribute('data-idle-label') || 'Subscribe for updates'
    const busyLabel = button.getAttribute('data-busy-label') || 'Subscribing…'
    const successText = form.getAttribute('data-success-text') || 'You’re subscribed to Scout updates. Thanks for being here.'
    const endpoint = form.getAttribute('action') || '/api/subscribe'

    const setBusy = (busy: boolean): void => {
      input.disabled = busy
      button.disabled = busy
      button.textContent = busy ? busyLabel : idleLabel
    }

    const setError = (message: string): void => {
      if (!errorBox) return
      if (message) {
        errorBox.textContent = message
        errorBox.hidden = false
        input.setAttribute('aria-invalid', 'true')
        input.setAttribute('aria-describedby', 'subscription-error subscription-privacy')
      }
      else {
        errorBox.textContent = ''
        errorBox.hidden = true
        input.setAttribute('aria-invalid', 'false')
        input.setAttribute('aria-describedby', 'subscription-privacy')
      }
    }

    setBusy(true)
    setError('')

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), 15000) : null

    fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email }),
      ...(controller ? { signal: controller.signal } : {}),
    })
      .then(async (response) => {
        let result: { success?: boolean, message?: string }
        try { result = await response.json() }
        catch { throw new Error('Subscriptions are temporarily unavailable. Please try again.') }
        if (!response.ok || result.success !== true) {
          throw new Error(result.message || (response.status === 429 ? 'Please wait a moment before trying again.' : 'Could not subscribe. Please try again.'))
        }
        if (container) {
          const notice = document.createElement('p')
          notice.className = 'subscription-success'
          notice.setAttribute('role', 'status')
          notice.setAttribute('aria-live', 'polite')
          notice.textContent = successText
          form.remove()
          container.appendChild(notice)
        }
      })
      .catch((reason: unknown) => {
        const message = reason instanceof Error && reason.message ? reason.message : 'Could not subscribe. Please try again.'
        setBusy(false)
        setError(message)
      })
      .finally(() => {
        if (timer) clearTimeout(timer)
      })
  })
}

export const themeBootScript = `<script>(${bootTheme.toString()})()</script>`
