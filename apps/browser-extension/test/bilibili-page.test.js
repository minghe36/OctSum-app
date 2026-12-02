import { setupPage as setup } from './page-fixture.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { shadowThemeCss } from '../src/bilibili-page.js'
import { PAGE_CHANNEL, pageFailureKey } from '../src/page-task.js'
import { extensionText } from '../src/messages.js'

test('mounts once outside the share popover, keeps styles isolated and blocks synthetic clicks', async t => {
  const f = setup(t)
  await f.flush()
  const host = f.document.querySelector('octsum-bilibili-action')
  assert.ok(host)
  assert.equal(host.parentElement, f.document.body)
  assert.equal(host.closest('.video-share-wrap'), null)
  assert.equal(host.shadowRoot, null)
  assert.equal(host.style.marginInlineStart, '0px')
  const button = f.roots[0].querySelector('button')
  assert.ok(button.classList.contains('bg-transparent'))
  assert.ok(button.classList.contains('text-inherit'))
  assert.equal(button.style.height, '32px')
  assert.equal(button.style.fontSize, '12px')
  assert.equal(button.title, 'pageButtonTip')
  assert.equal(extensionText('zh-CN', 'pageButtonTip'), '用章鱼总结一键总结')
  f.roots[0].querySelector('button').click()
  await f.flush()
  assert.equal(
    f.messages.some(m => m.method === 'start'),
    false
  )
  await f.control.refresh()
  await f.control.refresh()
  assert.equal(f.document.querySelectorAll('octsum-bilibili-action').length, 1)
  assert.equal(f.document.head.querySelectorAll('style').length, 0)
})

test('position follows the share control, avoids adjacent actions and hides when scrolled away', async t => {
  const { window, document, control, roots } = setup(t)
  const host = document.querySelector('octsum-bilibili-action')
  const note = roots[0].querySelector('[role="status"]')
  const anchor = document.querySelector('.toolbar-left-item-wrap')
  const next = document.createElement('button')
  anchor.after(next)
  Object.defineProperty(host, 'offsetWidth', { value: 90 })
  Object.defineProperty(host, 'offsetHeight', { value: 32 })
  let top = 120
  let space = 100
  const rect = (left, width) => ({
    left,
    right: left + width,
    top,
    bottom: top + 32,
    width,
    height: 32,
  })
  anchor.getBoundingClientRect = () => rect(40, 60)
  next.getBoundingClientRect = () => rect(100 + space, 48)
  document.querySelector('#arc_toolbar_report').getBoundingClientRect = () =>
    rect(0, 800)
  const frame = () =>
    new Promise(resolve => window.requestAnimationFrame(resolve))
  await control.refresh()
  await frame()
  assert.equal(host.style.left, '104px')
  assert.equal(host.style.top, '120px')
  assert.equal(host.style.zIndex, '1')
  assert.equal(note.style.top, '100%')
  assert.equal(note.style.bottom, 'auto')
  space = 12
  window.dispatchEvent(new window.Event('resize'))
  await frame()
  assert.equal(host.style.left, window.innerWidth - 90 - 12 + 'px')
  assert.equal(host.style.top, window.innerHeight - 32 - 12 + 'px')
  assert.equal(host.style.zIndex, '10000')
  assert.equal(note.style.top, 'auto')
  assert.equal(note.style.bottom, '100%')
  assert.equal(note.style.insetInlineEnd, '0px')
  top = -60
  window.dispatchEvent(new window.Event('scroll'))
  await frame()
  assert.equal(host.style.visibility, 'hidden')
})

test('trusted button actions capture the current part and SPA navigation does not reuse the prior URL', async t => {
  const f = setup(t)
  await f.flush()
  await f.clicks[0].handler({ isTrusted: true })
  assert.equal(
    f.messages.filter(m => m.method === 'start')[0].url,
    'https://www.bilibili.com/video/BV1bu411n7c7'
  )
  f.window.history.pushState({}, '', '?p=2')
  await f.control.refresh()
  await f.flush()
  assert.equal(f.roots.length, 2)
  await f.clicks[1].handler({ isTrusted: true })
  assert.equal(
    f.messages.filter(m => m.method === 'start')[1].url,
    'https://www.bilibili.com/video/BV1bu411n7c7?p=2'
  )
  assert.equal(f.document.querySelectorAll('octsum-bilibili-action').length, 1)
})

test('a delayed reply from the prior part cannot change the newly selected part button', async t => {
  const f = setup(t)
  await f.flush()
  let finish
  f.api.runtime.sendMessage = message =>
    message.method === 'start'
      ? new Promise(resolve => {
          finish = resolve
        })
      : Promise.resolve({ ok: true, data: { enabled: true, task: null } })
  const pending = f.clicks[0].handler({ isTrusted: true })
  f.window.history.pushState({}, '', '?p=3')
  await f.control.refresh()
  await f.flush()
  const current = f.roots[1].querySelector('button')
  assert.equal(current.disabled, false)
  finish({
    ok: true,
    data: {
      enabled: true,
      task: { status: 'completed', completed: true, resultAvailable: true },
    },
  })
  await pending
  assert.equal(current.textContent, 'pageButton')
})

test('toolbar replacement remounts one button and disabling cleans up observers and listeners', async t => {
  const f = setup(t)
  await f.flush()
  f.document.querySelector('.video-toolbar-left-main').innerHTML =
    '<div class="toolbar-left-item-wrap"><div class="video-share">Share</div></div>'
  await f.control.refresh()
  await f.flush()
  assert.equal(f.document.querySelectorAll('octsum-bilibili-action').length, 1)
  f.listeners[0]({ channel: PAGE_CHANNEL, method: 'remove' })
  assert.equal(f.document.querySelector('octsum-bilibili-action'), null)
  assert.equal(f.listeners.length, 0)
  f.document
    .querySelector('.video-toolbar-left-main')
    .append(f.document.createElement('div'))
  await f.control.refresh()
  assert.equal(f.document.querySelector('octsum-bilibili-action'), null)
})

test('unsupported navigation removes the button and theme scoping preserves dark utility selectors', async t => {
  const f = setup(t)
  await f.flush()
  f.window.history.pushState({}, '', '/bangumi/play/ss1')
  await f.control.refresh()
  assert.equal(f.document.querySelector('octsum-bilibili-action'), null)
  const css = shadowThemeCss(
    ':root{--token:value}.dark{--token:other}.dark\\:text-primary{color:var(--primary)}'
  )
  assert.ok(css.includes(':host{'))
  assert.ok(css.includes(':host([data-theme="dark"]){'))
  assert.ok(css.includes('.dark\\:text-primary'))
})

test('back-forward cached pages retain their button while ordinary unload disposes it', async t => {
  const f = setup(t)
  await f.flush()
  f.window.dispatchEvent(
    new f.window.PageTransitionEvent('pagehide', { persisted: true })
  )
  assert.equal(f.document.querySelectorAll('octsum-bilibili-action').length, 1)
  await f.control.refresh()
  f.window.dispatchEvent(
    new f.window.PageTransitionEvent('pagehide', { persisted: false })
  )
  assert.equal(f.document.querySelector('octsum-bilibili-action'), null)
})

test('the 28px logo stays left of the label during submission, polling and failure', async t => {
  const f = setup(t)
  await f.flush()
  const button = f.roots[0].querySelector('button')
  const icon = button.querySelector('img')
  assert.equal(button.firstElementChild, icon)
  assert.equal(icon.width, 28)
  assert.equal(icon.height, 28)
  assert.equal(icon.alt, '')
  assert.equal(icon.getAttribute('aria-hidden'), 'true')
  assert.equal(icon.draggable, false)
  assert.equal(icon.src, 'data:image/png;base64,b2N0c3Vt')
  await f.clicks[0].handler({ isTrusted: true })
  assert.equal(button.querySelector('img'), icon)
  assert.equal(button.textContent, 'pageProcessing')
  await f.control.refresh()
  assert.equal(button.querySelector('img'), icon)
  f.api.runtime.sendMessage = async () => {
    throw new Error('Disconnected')
  }
  await f.clicks[0].handler({ isTrusted: true })
  assert.equal(button.querySelector('img'), icon)
  assert.equal(button.textContent, 'pageButton')
})

test('submission errors preserve native codes and float outside the single-line toolbar button', async t => {
  const f = setup(t)
  await f.flush()
  f.api.runtime.sendMessage = async () => ({
    ok: false,
    error: { code: 'ACTIVATION_REQUIRED', message: 'Activate first' },
  })
  await f.clicks[0].handler({ isTrusted: true })
  const button = f.roots[0].querySelector('button')
  const note = f.roots[0].querySelector('[role="status"]')
  assert.ok(button.classList.contains('whitespace-nowrap'))
  assert.ok(button.classList.contains('shrink-0'))
  assert.equal(
    f.document.querySelector('octsum-bilibili-action').style.flexShrink,
    '0'
  )
  assert.equal(note.hidden, false)
  assert.ok(note.classList.contains('absolute'))
  assert.equal(note.textContent, 'pageActivationRequired')
  assert.equal(button.textContent, 'pageButton')
  assert.equal(button.disabled, false)
})

test('failure messages are classified and localized without exposing raw native errors', () => {
  assert.equal(
    pageFailureKey({ code: 'ACTIVATION_REQUIRED' }),
    'pageActivationRequired'
  )
  assert.equal(
    pageFailureKey({ message: 'nativeFailed' }),
    'pageNativeUnavailable'
  )
  assert.equal(
    pageFailureKey({ message: 'chooseWorkspace' }),
    'pageWorkspaceRequired'
  )
  assert.equal(
    pageFailureKey({ message: 'sensitive local path or token' }),
    'pageSubmitFailed'
  )
  assert.notEqual(extensionText('zh-CN', 'nativeFailed'), 'nativeFailed')
  assert.notEqual(
    extensionText('en', 'pageWorkspaceRequired'),
    'pageWorkspaceRequired'
  )
})

test('toolbar color follows site theme changes and recovered polling restores the requested title', async t => {
  const f = setup(t)
  await f.flush()
  const host = f.document.querySelector('octsum-bilibili-action')
  const button = f.roots[0].querySelector('button')
  const share = f.document.querySelector('.video-share')
  share.style.color = 'rgb(20, 30, 40)'
  const original = f.api.runtime.sendMessage
  f.api.runtime.sendMessage = async () => {
    throw new Error('disconnected')
  }
  await f.control.refresh()
  assert.equal(button.title, 'pageOpenExtension')
  assert.equal(host.style.color, share.style.color)
  f.api.runtime.sendMessage = original
  await f.control.refresh()
  assert.equal(button.title, 'pageButtonTip')
})
