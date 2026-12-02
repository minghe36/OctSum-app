import {
  PAGE_CHANNEL,
  pageFailureKey,
  taskStopped,
  taskSucceeded,
} from './page-task.js'

export function shadowThemeCss(css) {
  return css
    .replaceAll(':root', ':host')
    .replace(/\.dark(?![\\\w-])/g, ':host([data-theme="dark"])')
}

export function mountPageButton({
  adapter,
  api,
  document,
  window,
  css,
  logo,
  t,
  interval = 5000,
}) {
  let anchor, locationSeen
  let disposed = false,
    polling = false,
    revision = '',
    host,
    button,
    note,
    timer,
    refreshTimer
  let layout
  const pending = new Set()
  const removeHost = () => {
    layout?.remove()
    layout = undefined
    host?.remove()
    host = button = note = undefined
  }
  const setButtonLabel = (target, text) => {
    target.querySelector('[data-octsum-label]').textContent = text
  }
  const label = task =>
    !task
      ? t('pageButton')
      : taskStopped(task)
        ? t(taskSucceeded(task) ? 'pageViewSummary' : 'pageViewTask')
        : t('pageProcessing')
  const request = async (method, extra = {}) => {
    const response = await api.runtime.sendMessage({
      channel: PAGE_CHANNEL,
      method,
      ...extra,
    })
    if (!response?.ok) {
      const error = new Error(response?.error?.message || 'nativeFailed')
      error.code = response?.error?.code
      throw error
    }
    return response.data
  }
  function reconcile() {
    if (disposed) return
    locationSeen = window.location.href
    const video = adapter.parse(locationSeen)
    if (!video) {
      revision = ''
      removeHost()
      return
    }
    if (revision !== video.identity) {
      revision = video.identity
      removeHost()
    }
    const placement = adapter.findAnchor(document)
    if (!placement) {
      removeHost()
      return
    }
    const { element: share, colorElement: shareControl } = placement
    if (host) {
      host.style.color = window.getComputedStyle(shareControl).color
      host.dataset.theme = window.matchMedia('(prefers-color-scheme: dark)')
        .matches
        ? 'dark'
        : 'light'
    }
    if (anchor === share && isPlaced()) {
      layout?.update()
      return
    }
    removeHost()
    anchor = share
    host = document.createElement(adapter.tag)
    host.dataset.theme = window.matchMedia('(prefers-color-scheme: dark)')
      .matches
      ? 'dark'
      : 'light'
    host.style.display = 'inline-flex'
    host.style.alignSelf = 'center'
    host.style.flexShrink = '0'
    host.style.position = 'relative'
    host.style.marginInlineStart = '0px'
    if (adapter.before) host.style.marginInlineEnd = '8px'
    host.style.color = window.getComputedStyle(shareControl).color
    const root = host.attachShadow({ mode: 'closed' })
    const style = document.createElement('style')
    style.textContent = css
    button = document.createElement('button')
    button.type = 'button'
    button.className =
      'inline-flex shrink-0 whitespace-nowrap cursor-pointer items-center justify-center rounded-md border-0 bg-transparent font-normal text-inherit shadow-none transition-colors hover:text-primary disabled:cursor-default'
    // Host sites can set html to 10px; rem-based utilities would shrink the control.
    button.style.height = adapter.height + 'px'
    button.style.fontSize = '12px'
    button.style.lineHeight = '16px'
    button.style.gap = '8px'
    button.style.paddingInline = '8px'
    const icon = document.createElement('img')
    icon.src = logo
    icon.alt = ''
    icon.width = icon.height = adapter.logoSize
    icon.draggable = false
    icon.setAttribute('aria-hidden', 'true')
    icon.className = 'pointer-events-none shrink-0 object-contain'
    icon.style.width = icon.style.height = adapter.logoSize + 'px'
    const text = document.createElement('span')
    text.dataset.octsumLabel = ''
    text.textContent = t('pageButton')
    button.append(icon, text)
    button.title = t('pageButtonTip')
    button.setAttribute('aria-label', t('pageButtonTip'))
    note = document.createElement('span')
    note.setAttribute('role', 'status')
    note.hidden = true
    note.className =
      'absolute start-0 top-full z-50 mt-2 w-max max-w-64 rounded-md bg-popover px-3 py-2 text-xs leading-relaxed text-popover-foreground shadow-md'
    note.style.fontSize = '12px'
    note.style.lineHeight = '18px'
    note.style.maxWidth = '256px'
    note.style.paddingBlock = '8px'
    note.style.paddingInline = '12px'
    root.append(style, button, note)
    button.addEventListener('click', async event => {
      if (!event.isTrusted || disposed) return
      const current = adapter.parse(window.location.href)
      if (
        !current ||
        current.identity !== revision ||
        pending.has(current.identity)
      )
        return
      pending.add(current.identity)
      const clicked = button,
        clickedNote = note
      clicked.disabled = true
      setButtonLabel(clicked, t('submitting'))
      clickedNote.textContent = ''
      clickedNote.hidden = true
      try {
        const result = await request('start', { url: current.url })
        if (
          disposed ||
          revision !== current.identity ||
          clicked !== button ||
          !clicked.isConnected
        )
          return
        if (!result.enabled) {
          stop()
          return
        }
        setButtonLabel(clicked, label(result.task))
      } catch (error) {
        if (
          !disposed &&
          revision === current.identity &&
          clicked === button &&
          clicked.isConnected
        ) {
          setButtonLabel(clicked, t('pageButton'))
          clickedNote.textContent = t(pageFailureKey(error))
          clickedNote.hidden = false
        }
      } finally {
        pending.delete(current.identity)
        if (clicked.isConnected) clicked.disabled = false
      }
    })
    if (adapter.placeOutsideToolbar)
      layout = adapter.placeOutsideToolbar(host, share, window, note)
    else if (adapter.before) share.before(host)
    else share.after(host)
    void refresh()
  }
  async function refresh() {
    if (disposed || polling) return
    const video = adapter.parse(window.location.href)
    if (!video || !button) return
    const currentButton = button
    polling = true
    try {
      const result = await request('status')
      if (
        disposed ||
        currentButton !== button ||
        !currentButton.isConnected ||
        adapter.parse(window.location.href)?.identity !== video.identity
      )
        return
      if (!result.enabled) {
        stop()
        return
      }
      if (!pending.has(video.identity) && currentButton.isConnected) {
        setButtonLabel(currentButton, label(result.task))
        currentButton.title = t('pageButtonTip')
        if (result.task?.taskId) {
          note.textContent = ''
          note.hidden = true
        }
      }
    } catch {
      if (!pending.has(video.identity) && currentButton.isConnected)
        currentButton.title = t('pageOpenExtension')
    } finally {
      polling = false
    }
  }
  const isPlaced = () =>
    host?.isConnected &&
    anchor?.isConnected &&
    (adapter.placeOutsideToolbar
      ? host.parentElement === document.body
      : adapter.before
        ? host.nextElementSibling === anchor
        : anchor.nextElementSibling === host)
  const observer = new window.MutationObserver(() => {
    if (isPlaced() && locationSeen === window.location.href) {
      layout?.update()
      return
    }
    if (!refreshTimer)
      refreshTimer = window.setTimeout(() => {
        refreshTimer = undefined
        reconcile()
      }, 150)
  })
  const onMessage = message => {
    if (message?.channel === PAGE_CHANNEL && message.method === 'remove') stop()
  }
  const onPageHide = event => {
    // BFCache freezes this document; retain the button and resume on return.
    if (!event.persisted) stop()
  }
  function stop() {
    if (disposed) return
    disposed = true
    observer.disconnect()
    window.clearInterval(timer)
    window.clearTimeout(refreshTimer)
    window.removeEventListener('popstate', reconcile)
    window.removeEventListener('pagehide', onPageHide)
    api.runtime.onMessage.removeListener(onMessage)
    removeHost()
    if (window[adapter.guard] === control)
      Reflect.deleteProperty(window, adapter.guard)
  }
  const control = {
    stop,
    refresh: async () => {
      reconcile()
      await refresh()
    },
  }
  api.runtime.onMessage.addListener(onMessage)
  observer.observe(document.documentElement, { subtree: true, childList: true })
  window.addEventListener('popstate', reconcile)
  window.addEventListener('pagehide', onPageHide)
  timer = window.setInterval(() => {
    reconcile()
    void refresh()
  }, interval)
  reconcile()
  return control
}
