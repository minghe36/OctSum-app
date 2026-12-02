import { mountPageButton } from './page-button.js'
import { bilibiliPage } from './page-task.js'
export { shadowThemeCss } from './page-button.js'

// Keep the extension outside Bilibili's hydrated DOM even when a late header
// bundle replaces the toolbar. Only the extension-owned host is positioned.
function placeOutsideToolbar(host, anchor, window, note) {
  const document = anchor.ownerDocument
  const toolbar = anchor.closest(
    '#arc_toolbar_report, .video-toolbar-container, .video-toolbar-left'
  )
  const row =
    toolbar?.closest('#arc_toolbar_report, .video-toolbar-container') ??
    toolbar ??
    anchor
  host.style.position = 'fixed'
  host.style.zIndex = '1'
  document.body.append(host)
  let frame
  const position = () => {
    frame = undefined
    const box = anchor.getBoundingClientRect()
    const width = host.offsetWidth
    const visible =
      anchor.isConnected &&
      anchor.checkVisibility?.({ visibilityProperty: true }) !== false &&
      box.width > 0 &&
      box.height > 0 &&
      box.bottom > 0 &&
      box.top < window.innerHeight &&
      box.right > 0 &&
      box.left < window.innerWidth
    host.style.visibility = visible ? 'visible' : 'hidden'
    if (!visible) return
    let right = Math.min(row.getBoundingClientRect().right, window.innerWidth)
    for (let el = anchor; el && el !== row; el = el.parentElement) {
      for (
        let next = el.nextElementSibling;
        next;
        next = next.nextElementSibling
      ) {
        const rect = next.getBoundingClientRect()
        if (rect.width && rect.top < box.bottom && rect.bottom > box.top)
          right = Math.min(right, rect.left)
      }
    }
    const inline = box.right + 4 + width <= right
    host.style.zIndex = inline ? '1' : '10000'
    host.style.left =
      (inline ? box.right + 4 : Math.max(0, window.innerWidth - width - 12)) +
      'px'
    host.style.top =
      (inline
        ? box.top + (box.height - host.offsetHeight) / 2
        : window.innerHeight - host.offsetHeight - 12) + 'px'
    if (note) {
      note.style.top = inline ? '100%' : 'auto'
      note.style.bottom = inline ? 'auto' : '100%'
      note.style.marginTop = inline ? '8px' : '0px'
      note.style.marginBottom = inline ? '0px' : '8px'
      note.style.insetInlineStart = inline ? '0px' : 'auto'
      note.style.insetInlineEnd = inline ? 'auto' : '0px'
    }
  }
  const schedule = () => {
    if (frame === undefined) frame = window.requestAnimationFrame(position)
  }
  const resize = window.ResizeObserver && new window.ResizeObserver(schedule)
  resize?.observe(row)
  resize?.observe(anchor)
  resize?.observe(host)
  window.addEventListener('scroll', schedule, { capture: true, passive: true })
  window.addEventListener('resize', schedule)
  position()
  return {
    update: schedule,
    remove() {
      resize?.disconnect()
      window.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
      if (frame !== undefined) window.cancelAnimationFrame(frame)
    },
  }
}

export function mountBilibiliButton(options) {
  return mountPageButton({
    ...options,
    adapter: {
      parse: bilibiliPage,
      tag: 'octsum-bilibili-action',
      guard: '__octsumBilibiliButton',
      before: false,
      height: 32,
      logoSize: 28,
      findAnchor(document) {
        const control = document.querySelector(
          '.video-toolbar-left .video-share, .video-toolbar-container .video-share, #arc_toolbar_report .video-share'
        )
        if (!control) return null
        return {
          element:
            control.closest('.toolbar-left-item-wrap') ||
            control.closest('.video-share-wrap') ||
            control,
          colorElement: control,
        }
      },
      placeOutsideToolbar,
    },
  })
}
