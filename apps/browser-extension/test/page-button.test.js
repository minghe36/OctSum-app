import test from 'node:test'
import assert from 'node:assert/strict'
import { setupPage } from './page-fixture.js'
import { mountYoutubeButton } from '../src/youtube-page.js'

test('delayed, absent and re-mounted Bilibili headers always see the original toolbar', async t => {
  const f = setupPage(t, { siteSettled: false })
  Object.defineProperty(f.window.performance, 'now', { value: () => 10000 })
  const row = f.document.querySelector('.video-toolbar-left-main')
  const header = f.document.createElement('header')
  f.document.body.prepend(header)
  const original = row.firstElementChild
  const hydrate = () => {
    assert.deepEqual([...row.children], [original])
    header.textContent = '首页  动态  收藏'
  }
  for (const settled of [false, true, false]) {
    f.site.settled = settled
    await f.control.refresh()
    hydrate()
    assert.ok(header.textContent.includes('首页'))
    assert.equal(
      f.document.querySelector('octsum-bilibili-action').parentElement,
      f.document.body
    )
  }
})

const cases = [
  {
    name: 'Bilibili',
    options: {},
    tag: 'octsum-bilibili-action',
    next: 'https://www.bilibili.com/video/BV1bu411n7c7/?p=2',
  },
  {
    name: 'YouTube',
    options: {
      mount: mountYoutubeButton,
      html: '<ytd-watch-metadata><div id="top-level-buttons-computed"><segmented-like-dislike-button-view-model><button>Like</button></segmented-like-dislike-button-view-model></div></ytd-watch-metadata>',
      url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
    },
    tag: 'octsum-youtube-action',
    next: 'https://www.youtube.com/watch?v=Y-rmzh0PI3c',
  },
]

for (const scenario of cases) {
  test(
    scenario.name + ' ignores an old status reply after A-to-B-to-A remounting',
    async t => {
      const f = setupPage(t, scenario.options)
      await f.flush()
      const first = f.window.location.href
      const original = f.api.runtime.sendMessage
      let finish
      f.api.runtime.sendMessage = () =>
        new Promise(resolve => {
          finish = resolve
        })
      const pending = f.control.refresh()
      f.window.history.pushState({}, '', scenario.next)
      await f.control.refresh()
      f.window.history.pushState({}, '', first)
      await f.control.refresh()
      const current = f.document.querySelector(scenario.tag)
      assert.ok(current)
      f.api.runtime.sendMessage = original
      finish({ ok: true, data: { enabled: false } })
      await pending
      assert.equal(current.isConnected, true)
      await f.control.refresh()
      assert.equal(f.document.querySelector(scenario.tag), current)
      assert.equal(
        f.roots.at(-1).querySelector('button').textContent,
        'pageButton'
      )
    }
  )

  test(
    scenario.name + ' ignores an old submit reply after A-to-B-to-A remounting',
    async t => {
      const f = setupPage(t, scenario.options)
      await f.flush()
      const first = f.window.location.href
      const original = f.api.runtime.sendMessage
      let finish
      f.api.runtime.sendMessage = message =>
        message.method === 'start'
          ? new Promise(resolve => {
              finish = resolve
            })
          : original(message)
      const pending = f.clicks[0].handler({ isTrusted: true })
      f.window.history.pushState({}, '', scenario.next)
      await f.control.refresh()
      f.window.history.pushState({}, '', first)
      await f.control.refresh()
      const current = f.document.querySelector(scenario.tag)
      finish({ ok: true, data: { enabled: false } })
      await pending
      assert.equal(current.isConnected, true)
      assert.equal(f.roots.at(-1).querySelector('button').disabled, false)
      await f.control.refresh()
      assert.equal(f.document.querySelector(scenario.tag), current)
    }
  )
}
