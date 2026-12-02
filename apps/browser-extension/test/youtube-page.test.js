import test from 'node:test'
import assert from 'node:assert/strict'
import { mountYoutubeButton } from '../src/youtube-page.js'
import { setupPage } from './page-fixture.js'

const html =
  '<ytd-watch-metadata><div id="top-level-buttons-computed"><segmented-like-dislike-button-view-model><button>Like</button><button>Dislike</button></segmented-like-dislike-button-view-model><yt-button-view-model><button>Share</button></yt-button-view-model></div></ytd-watch-metadata>'
const url = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
const setup = (t, options = {}) =>
  setupPage(t, { mount: mountYoutubeButton, html, url, ...options })

test('YouTube mounts once before the native like group, with an isolated 28px logo and no synthetic submission', async t => {
  const f = setup(t)
  await f.flush()
  const host = f.document.querySelector('octsum-youtube-action')
  assert.equal(
    host.nextElementSibling.tagName,
    'SEGMENTED-LIKE-DISLIKE-BUTTON-VIEW-MODEL'
  )
  assert.equal(host.parentElement.id, 'top-level-buttons-computed')
  assert.equal(host.shadowRoot, null)
  const button = f.roots[0].querySelector('button')
  assert.equal(button.style.height, '40px')
  assert.ok(button.classList.contains('bg-transparent'))
  assert.ok(button.classList.contains('whitespace-nowrap'))
  assert.equal(button.querySelector('img').width, 28)
  assert.equal(button.title, 'pageButtonTip')
  button.click()
  await f.flush()
  assert.equal(f.messages.filter(m => m.method === 'start').length, 0)
  await f.control.refresh()
  assert.equal(f.document.querySelectorAll('octsum-youtube-action').length, 1)
  assert.equal(f.document.head.querySelector('style'), null)
})

test('YouTube home-to-watch navigation and subsequent video changes use the current video identity', async t => {
  const f = setup(t, { url: 'https://www.youtube.com/' })
  assert.equal(f.document.querySelector('octsum-youtube-action'), null)
  f.window.history.pushState(
    {},
    '',
    '/watch?v=aqz-KE-bpKQ&list=private-list&index=2&t=20'
  )
  await f.control.refresh()
  await f.flush()
  await f.clicks[0].handler({ isTrusted: true })
  assert.equal(f.messages.find(m => m.method === 'start').url, url)
  const old = f.document.querySelector('octsum-youtube-action')
  f.window.history.pushState({}, '', '/watch?v=Y-rmzh0PI3c')
  await f.control.refresh()
  await f.flush()
  assert.equal(old.isConnected, false)
  await f.clicks[1].handler({ isTrusted: true })
  assert.equal(
    f.messages.filter(m => m.method === 'start')[1].url,
    'https://www.youtube.com/watch?v=Y-rmzh0PI3c'
  )
  f.window.history.pushState({}, '', '/shorts/aqz-KE-bpKQ')
  await f.control.refresh()
  assert.equal(f.document.querySelector('octsum-youtube-action'), null)
})

test('YouTube tolerates old nested like renderers and toolbar replacement without touching native buttons', async t => {
  const f = setup(t)
  await f.flush()
  const group = f.document.querySelector('#top-level-buttons-computed')
  group.innerHTML =
    '<div class="native-wrapper"><ytd-segmented-like-dislike-button-renderer><button>Like</button></ytd-segmented-like-dislike-button-renderer></div><button>Share</button>'
  await f.control.refresh()
  await f.flush()
  assert.equal(group.firstElementChild.tagName, 'OCTSUM-YOUTUBE-ACTION')
  assert.equal(
    group.firstElementChild.nextElementSibling.className,
    'native-wrapper'
  )
  assert.equal(
    group.querySelector('.native-wrapper').querySelectorAll('button').length,
    1
  )
  group.querySelector('.native-wrapper').remove()
  await f.control.refresh()
  assert.equal(f.document.querySelector('octsum-youtube-action'), null)
})

test('a late YouTube submit response cannot overwrite the next video button', async t => {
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
  f.window.history.pushState({}, '', '/watch?v=Y-rmzh0PI3c')
  await f.control.refresh()
  await f.flush()
  finish({
    ok: true,
    data: {
      enabled: true,
      task: { completed: true, status: 'completed', resultAvailable: true },
    },
  })
  await pending
  const button = f.roots[1].querySelector('button')
  assert.equal(button.textContent, 'pageButton')
  assert.equal(button.disabled, false)
  assert.ok(button.querySelector('img'))
})

test('YouTube ignores hidden watch metadata and removes its button when disabled', async t => {
  const f = setup(t, { html: '<div hidden>' + html + '</div>' + html })
  await f.flush()
  assert.equal(f.document.querySelectorAll('octsum-youtube-action').length, 1)
  assert.equal(
    f.document.querySelector('octsum-youtube-action').closest('[hidden]'),
    null
  )
  f.listeners[0]({ channel: 'octsum.page.v1', method: 'remove' })
  assert.equal(f.document.querySelector('octsum-youtube-action'), null)
  assert.equal(f.listeners.length, 0)
})

test('YouTube root font size does not shrink the label, spacing or button height', async t => {
  const f = setup(t)
  f.document.documentElement.style.fontSize = '10px'
  await f.flush()
  const button = f.roots[0].querySelector('button')
  assert.equal(f.window.getComputedStyle(button).fontSize, '12px')
  assert.equal(button.style.lineHeight, '16px')
  assert.equal(button.style.height, '40px')
  assert.equal(button.style.gap, '8px')
  assert.equal(button.style.paddingInline, '8px')
  const note = f.roots[0].querySelector('[role="status"]')
  assert.equal(note.style.fontSize, '12px')
  assert.equal(note.style.lineHeight, '18px')
  assert.equal(note.style.maxWidth, '256px')
  assert.equal(button.querySelector('img').width, 28)
})

test('YouTube clears an old uncertain-submission message once the original task is confirmed', async t => {
  const f = setup(t)
  await f.flush()
  f.api.runtime.sendMessage = async () => ({
    ok: false,
    error: { message: 'nativeTimeout' },
  })
  await f.clicks[0].handler({ isTrusted: true })
  const note = f.roots[0].querySelector('[role="status"]')
  assert.equal(note.hidden, false)
  f.api.runtime.sendMessage = async () => ({
    ok: true,
    data: { enabled: true, task: { taskId: 'original', status: 'running' } },
  })
  await f.control.refresh()
  assert.equal(note.hidden, true)
  assert.equal(note.textContent, '')
  assert.equal(f.roots[0].querySelector('button').textContent, 'pageProcessing')
})
