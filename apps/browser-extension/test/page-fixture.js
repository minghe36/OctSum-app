import { setImmediate } from 'node:timers'
import { JSDOM } from 'jsdom'
import { mountBilibiliButton } from '../src/bilibili-page.js'
export function setupPage(
  t,
  {
    enabled = true,
    mount = mountBilibiliButton,
    siteSettled = true,
    html = '<div id="arc_toolbar_report"><div class="video-toolbar-left"><div class="video-toolbar-left-main"><div class="toolbar-left-item-wrap"><div class="video-share-wrap"><span><div class="video-share">Share</div></span></div></div></div></div></div>',
    url = 'https://www.bilibili.com/video/BV1bu411n7c7/',
  } = {}
) {
  const dom = new JSDOM(html, { url, pretendToBeVisual: true })
  const { window } = dom,
    { document } = window
  window.matchMedia = () => ({ matches: false })
  const site = { settled: siteSettled }
  window.performance.getEntriesByType = type =>
    type === 'resource' && site.settled
      ? [
          {
            name: 'https://s1.hdslb.com/bfs/seed/laputa-header/bili-header.umd.js',
            responseEnd: -5000,
          },
        ]
      : []
  const roots = [],
    clicks = [],
    messages = [],
    listeners = []
  const attach = window.HTMLElement.prototype.attachShadow
  window.HTMLElement.prototype.attachShadow = function (options) {
    const root = attach.call(this, options)
    roots.push(root)
    return root
  }
  const listen = window.HTMLButtonElement.prototype.addEventListener
  window.HTMLButtonElement.prototype.addEventListener = function (
    type,
    handler,
    ...rest
  ) {
    if (type === 'click') clicks.push({ button: this, handler })
    return listen.call(this, type, handler, ...rest)
  }
  const api = {
    runtime: {
      onMessage: {
        addListener: fn => listeners.push(fn),
        removeListener: fn => {
          const i = listeners.indexOf(fn)
          if (i !== -1) listeners.splice(i, 1)
        },
      },
      sendMessage: async message => {
        messages.push(message)
        return {
          ok: true,
          data: {
            enabled,
            task: message.method === 'start' ? { status: 'running' } : null,
          },
        }
      },
    },
  }
  const control = mount({
    api,
    window,
    document,
    css: ':host {--primary: inherit}',
    logo: 'data:image/png;base64,b2N0c3Vt',
    t: key => key,
    interval: 100000,
  })
  t.after(() => {
    control.stop()
    window.close()
  })
  const flush = () => new Promise(resolve => setImmediate(resolve))
  return {
    window,
    document,
    api,
    control,
    roots,
    clicks,
    messages,
    listeners,
    site,
    flush,
  }
}
