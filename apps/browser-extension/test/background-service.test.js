import test from 'node:test'
import assert from 'node:assert/strict'
import { createBackgroundService } from '../src/background-service.js'
import {
  bilibiliPage,
  youtubePage,
  videoPage,
  PAGE_CHANNEL,
  NATIVE_CHANNEL,
  connectBackground,
} from '../src/page-task.js'
import { memoryStorage } from './helpers.js'

function fixture(
  t,
  {
    workspace = '/测试 空间',
    firefox = false,
    platform = 'bilibili',
    cookiePermission = true,
  } = {}
) {
  let settingsValue = {
    workspace,
    transcription: 'local',
    pageButtonEnabled: true,
    notifications: true,
    allowPaid: true,
  }
  let settingsAvailable = true
  let clock = 0
  const storage = memoryStorage()
  const calls = [],
    notices = [],
    scripts = [],
    alarms = [],
    timers = new Map()
  let serial = 0,
    granted = true,
    noticePermission = true,
    result = { status: 'running', completed: false }
  const tab = {
    id: 4,
    url:
      platform === 'youtube'
        ? 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
        : 'https://www.bilibili.com/video/BV1bu411n7c7/?p=2',
    title: 'Test video',
  }
  const runtime = {
    id: 'ext',
    getURL: path =>
      (firefox ? 'moz-extension://test/' : 'chrome-extension://ext/') + path,
  }
  if (firefox) runtime.getBrowserInfo = async () => ({ name: 'Firefox' })
  const cookieListeners = []
  const api = {
    runtime,
    storage: { local: storage },
    permissions: {
      contains: async value =>
        value.origins
          ? granted &&
            value.origins.every(origin =>
              platform === 'youtube'
                ? origin.includes('youtube.com')
                : origin.includes('bilibili.com')
            )
          : noticePermission,
    },
    scripting: {
      getRegisteredContentScripts: async () => [...scripts],
      registerContentScripts: async value => scripts.push(...value),
      unregisterContentScripts: async ({ ids }) => {
        for (let i = scripts.length - 1; i >= 0; i--)
          if (ids.includes(scripts[i].id)) scripts.splice(i, 1)
      },
      executeScript: async () => undefined,
    },
    tabs: {
      get: async () => ({ ...tab }),
      query: async ({ url }) =>
        url.some(pattern => tab.url.startsWith(pattern.slice(0, -1)))
          ? [{ ...tab }]
          : [],
      sendMessage: async () => undefined,
      create: async value => calls.push(['tabs.create', value]),
    },
    alarms: {
      create: async (name, value) => alarms.push([name, value]),
      clear: async () => true,
    },
    notifications: {
      create: async (id, value) => notices.push({ id, ...value }),
    },
    cookies: {
      onChanged: {
        addListener: fn => cookieListeners.push(fn),
        removeListener: fn => {
          const index = cookieListeners.indexOf(fn)
          if (index !== -1) cookieListeners.splice(index, 1)
        },
      },
      getAllCookieStores: async () => [{ id: '0', tabIds: [4] }],
      getAll: async () => [],
    },
  }
  const cookies = api.cookies
  if (!cookiePermission) delete api.cookies
  const native = {
    close() {
      return undefined
    },
    async call(method, p) {
      calls.push([method, p])
      if (method === 'extension.settings') {
        if (!settingsAvailable) throw new Error('host unavailable')
        return { ...settingsValue }
      }
      if (method === 'video.inspect') {
        const page = videoPage(p.url)
        return page
      }
      if (method === 'workspace.list') return [{ localPath: workspace }]
      if (method === 'youtube.cookies.import') return { connected: true }
      if (method === 'task.submit') return { taskId: String(++serial) }
      if (method === 'task.info') return { taskId: '1', ...result }
      return { opened: true }
    },
  }
  const service = createBackgroundService({
    api,
    connectNative: () => native,
    t: key => key,
    schedule: fn => {
      const id = {}
      timers.set(id, fn)
      return id
    },
    unschedule: id => timers.delete(id),
    now: () => clock,
  })
  t.after(() => service.stop())
  const sender = { id: 'ext', url: tab.url, frameId: 0, tab: { ...tab } }
  const popup = { id: 'ext', url: runtime.getURL('popup.html') }
  return {
    api,
    native,
    storage,
    service,
    sender,
    popup,
    tab,
    calls,
    notices,
    scripts,
    alarms,
    timers,
    cookieListeners,
    grantCookies: () => {
      api.cookies = cookies
      service.bindCookieChanges()
    },
    setResult: value => {
      result = value
    },
    setSettings: patch => {
      settingsValue = { ...settingsValue, ...patch }
      clock += 5000
    },
    setSettingsAvailable: value => {
      settingsAvailable = value
      clock += 5000
    },
    revoke: () => {
      granted = false
    },
    fireCookieChange: cookie =>
      cookieListeners.forEach(fn => fn({ cookie, removed: false })),
    revokeNotices: () => {
      noticePermission = false
    },
  }
}

test('ordinary Bilibili URLs and parts normalize safely and stay distinct', () => {
  const base = 'https://www.bilibili.com/video/BV1bu411n7c7/'
  assert.equal(
    bilibiliPage(base + '?p=1').identity,
    bilibiliPage(base).identity
  )
  assert.notEqual(
    bilibiliPage(base + '?p=2').identity,
    bilibiliPage(base).identity
  )
  assert.equal(
    bilibiliPage(base + '?p=2&share_source=x').url,
    base.slice(0, -1) + '?p=2'
  )
  for (const value of [
    'https://www.bilibili.com.evil.test/video/BV1bu411n7c7/',
    'https://www.bilibili.com/bangumi/play/ss1',
    'https://live.bilibili.com/1',
    base + '?p=0',
    base + '?p=1e2',
    base + '?p=1.0',
    base + '?p=',
    base + '?p=2&p=3',
    'https://user:secret@www.bilibili.com/video/BV1bu411n7c7/',
  ])
    assert.equal(bilibiliPage(value), null)
})

test('the popup can query the YouTube connection status but pages cannot', async t => {
  const f = fixture(t)
  const value = await f.service.handle(
    { channel: NATIVE_CHANNEL, method: 'youtube.cookies.status' },
    f.popup
  )
  assert.deepEqual(value, { opened: true })
  assert.deepEqual(f.calls.at(-1), ['youtube.cookies.status', {}])
  await assert.rejects(
    f.service.handle(
      { channel: NATIVE_CHANNEL, method: 'youtube.cookies.status' },
      f.sender
    )
  )
})

test('a page cannot invoke generic native RPC, read or change settings, submit another URL or use subframes', async t => {
  const f = fixture(t)
  await assert.rejects(
    f.service.handle(
      { channel: NATIVE_CHANNEL, method: 'task.submit', params: {} },
      f.sender
    )
  )
  await assert.rejects(
    f.service.handle(
      { channel: NATIVE_CHANNEL, method: 'extension.settings' },
      f.sender
    )
  )
  await assert.rejects(
    f.service.handle(
      { channel: PAGE_CHANNEL, method: 'configure', settings: {} },
      f.sender
    )
  )
  await assert.rejects(
    f.service.handle({ channel: PAGE_CHANNEL, method: 'settings' }, f.sender)
  )
  await assert.rejects(
    f.service.handle(
      { channel: PAGE_CHANNEL, method: 'start', url: f.tab.url },
      { ...f.sender, frameId: 1 }
    )
  )
  await assert.rejects(
    f.service.handle(
      {
        channel: PAGE_CHANNEL,
        method: 'start',
        url: f.tab.url.replace('p=2', 'p=3'),
      },
      f.sender
    )
  )
  assert.equal(f.calls.filter(([m]) => m === 'task.submit').length, 0)
  await f.service.handle(
    {
      channel: PAGE_CHANNEL,
      method: 'start',
      url: f.tab.url,
      workspace: '/evil',
      allowPaid: false,
      transcription: 'remote',
    },
    f.sender
  )
  await f.service.recover()
  const submitted = f.calls.find(([m]) => m === 'task.submit')[1]
  assert.equal(submitted.workspace, '/测试 空间')
  assert.equal(submitted.transcription, 'local')
  assert.equal(submitted.allowPaid, true)
  assert.equal(submitted.url, 'https://www.bilibili.com/video/BV1bu411n7c7?p=2')
  assert.equal(f.storage.data.task.taskId, '1')
  assert.equal(f.alarms.length > 0, true)
})

test('multiple tabs deduplicate, completion notifications survive page closure, and clicks open the original task', async t => {
  const f = fixture(t)
  const request = { channel: PAGE_CHANNEL, method: 'start', url: f.tab.url }
  await Promise.all([
    f.service.handle(request, f.sender),
    f.service.handle(request, f.sender),
  ])
  await f.service.recover()
  assert.equal(f.calls.filter(([m]) => m === 'task.submit').length, 1)
  f.setResult({
    status: 'completed',
    completed: true,
    resultAvailable: true,
    stages: [{ status: 'completed', stage: 'video_summary' }],
  })
  await f.service.recover()
  await f.service.recover()
  assert.equal(f.notices.length, 1)
  assert.equal(f.notices[0].title, 'pageCompleted')
  await f.service.notificationClicked(f.notices[0].id)
  assert.deepEqual(f.calls.find(([m]) => m === 'app.open')[1], {
    taskId: '1',
    workspace: '/测试 空间',
  })
  const state = await f.service.handle(
    { channel: PAGE_CHANNEL, method: 'status' },
    f.sender
  )
  assert.equal(state.task.completed, true)
  assert.equal(state.task.result, undefined)
})

test('revoked site permission disables the button without submitting; incognito is rejected', async t => {
  const f = fixture(t)
  f.revoke()
  const response = await f.service.handle(
    { channel: PAGE_CHANNEL, method: 'start', url: f.tab.url },
    f.sender
  )
  assert.deepEqual(response, { enabled: false })
  await assert.rejects(
    f.service.handle(
      { channel: PAGE_CHANNEL, method: 'status' },
      { ...f.sender, tab: { ...f.tab, incognito: true } }
    )
  )
  assert.equal(f.calls.filter(([m]) => m === 'task.submit').length, 0)
})

test('client configuration registers or removes only the Bilibili script; the popup cannot configure', async t => {
  const f = fixture(t)
  await assert.rejects(
    f.service.handle(
      {
        channel: PAGE_CHANNEL,
        method: 'configure',
        settings: {
          enabled: true,
          workspace: '/测试 空间',
          transcription: 'local',
          allowPaid: true,
          notifications: true,
        },
      },
      f.popup
    )
  )
  await f.service.synchronizeScripts()
  assert.equal(f.scripts.length, 1)
  assert.deepEqual(f.scripts[0].js, ['bilibili-content.js'])
  f.setSettings({ pageButtonEnabled: false })
  await f.service.synchronizeScripts()
  assert.equal(f.scripts.length, 0)
})

test('Firefox and Windows workspace paths use the same native flow; notification denial does not fail tasks', async t => {
  const f = fixture(t, {
    workspace: 'C:\\Users\\测试\\OctSum 工作区',
    firefox: true,
  })
  f.revokeNotices()
  await f.service.handle(
    { channel: PAGE_CHANNEL, method: 'start', url: f.tab.url },
    f.sender
  )
  await f.service.recover()
  f.setResult({ status: 'completed', completed: true, resultAvailable: true })
  await f.service.recover()
  assert.equal(f.notices.length, 0)
  assert.equal(
    f.storage.data.octsumTrackedTasks[0].notificationStatus,
    'permission_denied'
  )
  assert.equal(f.storage.data.octsumTrackedTasks[0].latest.status, 'completed')
})

test('popup proxy preserves protocol errors and does not disconnect the background native host on disposal', async () => {
  const messages = []
  const api = {
    runtime: {
      sendMessage: async message => {
        messages.push(message)
        return {
          ok: false,
          error: { message: 'Denied', code: 'PAID_AUTHORIZATION_REQUIRED' },
        }
      },
    },
  }
  const connection = connectBackground(api)
  await assert.rejects(
    connection.call('task.submit', {}),
    error => error.code === 'PAID_AUTHORIZATION_REQUIRED'
  )
  assert.equal(messages[0].channel, NATIVE_CHANNEL)
  connection.close()
  await assert.rejects(connection.call('hello'))
  assert.equal(messages.length, 1)
})

test('activation rejection is exposed to the popup, never auto-retried, and cleared after a successful user submission', async t => {
  const f = fixture(t)
  const original = f.native.call
  let submissions = 0
  f.native.call = async (method, params) => {
    if (method === 'task.submit') {
      submissions++
      const error = new Error('Activate the App first')
      error.code = 'ACTIVATION_REQUIRED'
      throw error
    }
    return original(method, params)
  }
  const request = { channel: PAGE_CHANNEL, method: 'start', url: f.tab.url }
  await assert.rejects(f.service.handle(request, f.sender), {
    code: 'ACTIVATION_REQUIRED',
  })
  assert.equal(f.storage.data.octsumPageError, 'pageActivationRequired')
  const rejectedState = await f.service.handle(
    { channel: PAGE_CHANNEL, method: 'status' },
    f.sender
  )
  assert.equal(rejectedState.task, null)
  await f.service.recover()
  assert.equal(submissions, 1)
  f.native.call = original
  await f.service.handle(request, f.sender)
  assert.equal(f.storage.data.octsumPageError, '')
})

test('YouTube watch URLs retain the native video identity and reject other pages or ambiguous IDs', () => {
  assert.deepEqual(
    youtubePage(
      'https://www.youtube.com/watch?v=aqz-KE-bpKQ&list=playlist&t=30'
    ),
    {
      platform: 'youtube',
      identity: 'youtube:aqz-KE-bpKQ',
      url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
    }
  )
  for (const input of [
    'https://www.youtube.com/',
    'https://www.youtube.com/shorts/aqz-KE-bpKQ',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/watch?v=aqz-KE-bpKQ&v=Y-rmzh0PI3c',
    'https://www.youtube.com.evil.test/watch?v=aqz-KE-bpKQ',
    'https://user:password@www.youtube.com/watch?v=aqz-KE-bpKQ',
  ])
    assert.equal(youtubePage(input), null)
})

test('YouTube submits, deduplicates, notifies and opens the same native task on Firefox with a Windows workspace', async t => {
  const f = fixture(t, {
    platform: 'youtube',
    firefox: true,
    workspace: 'C:\\Users\\测试\\视频 空间',
  })
  await f.service.synchronizeScripts()
  assert.deepEqual(
    f.scripts.map(script => script.id),
    ['octsum-youtube-page']
  )
  assert.deepEqual(f.scripts[0].js, ['youtube-content.js'])
  assert.ok(f.scripts[0].matches.includes('https://www.youtube.com/*'))
  const request = { channel: PAGE_CHANNEL, method: 'start', url: f.tab.url }
  await Promise.all([
    f.service.handle(request, f.sender),
    f.service.handle(request, f.sender),
  ])
  await f.service.recover()
  const submissions = f.calls.filter(([method]) => method === 'task.submit')
  assert.equal(submissions.length, 1)
  assert.equal(submissions[0][1].workspace, 'C:\\Users\\测试\\视频 空间')
  assert.equal(submissions[0][1].action, 'summarize')
  assert.equal(submissions[0][1].transcription, 'local')
  assert.equal(submissions[0][1].allowPaid, true)
  assert.equal(f.storage.data.task.sourceUrl, f.tab.url)
  f.setResult({
    status: 'completed',
    completed: true,
    resultAvailable: true,
    stages: [{ stage: 'video_summary', status: 'completed' }],
  })
  await f.service.recover()
  await f.service.recover()
  assert.equal(f.notices.length, 1)
  await f.service.notificationClicked(f.notices[0].id)
  assert.deepEqual(f.calls.find(([method]) => method === 'app.open')[1], {
    workspace: 'C:\\Users\\测试\\视频 空间',
    taskId: '1',
  })
})

test('YouTube site access is independent of Bilibili, and iframe or different-video requests cannot submit', async t => {
  const f = fixture(t, { platform: 'youtube' })
  const request = { channel: PAGE_CHANNEL, method: 'start', url: f.tab.url }
  await assert.rejects(
    f.service.handle(
      { ...request, url: 'https://www.youtube.com/watch?v=Y-rmzh0PI3c' },
      f.sender
    )
  )
  await assert.rejects(f.service.handle(request, { ...f.sender, frameId: 1 }))
  f.revoke()
  assert.deepEqual(await f.service.handle(request, f.sender), {
    enabled: false,
  })
  assert.equal(f.calls.filter(([method]) => method === 'task.submit').length, 0)
})

test('YouTube SPA senders may originate at home but cannot cross platform or origin boundaries', async t => {
  const f = fixture(t, { platform: 'youtube' })
  const request = { channel: PAGE_CHANNEL, method: 'start', url: f.tab.url }
  await f.service.handle(request, {
    ...f.sender,
    url: 'https://www.youtube.com/',
  })
  assert.equal(f.calls.filter(([method]) => method === 'task.submit').length, 1)
  for (const url of [
    'https://www.bilibili.com/video/BV1bu411n7c7/',
    'https://www.youtube.com.evil.test/watch?v=aqz-KE-bpKQ',
  ])
    await assert.rejects(f.service.handle(request, { ...f.sender, url }))
  assert.equal(f.calls.filter(([method]) => method === 'task.submit').length, 1)
})

test('granting YouTube access adds only its script and revoking it preserves Bilibili registration', async t => {
  const f = fixture(t)
  const previous = f.api.permissions.contains
  let youtube = false
  f.api.permissions.contains = async value =>
    value.origins?.some(origin => origin.includes('youtube.com'))
      ? youtube
      : previous(value)
  await f.service.synchronizeScripts()
  assert.deepEqual(
    f.scripts.map(s => s.id),
    ['octsum-bilibili-page']
  )
  youtube = true
  await f.service.synchronizeScripts()
  assert.deepEqual(
    f.scripts.map(s => s.id),
    ['octsum-bilibili-page', 'octsum-youtube-page']
  )
  youtube = false
  await f.service.synchronizeScripts()
  assert.deepEqual(
    f.scripts.map(s => s.id),
    ['octsum-bilibili-page']
  )
})

test('a registration failure for one platform does not prevent the other from being synchronized', async t => {
  const f = fixture(t, { platform: 'youtube' })
  f.api.permissions.contains = async () => true
  const register = f.api.scripting.registerContentScripts
  f.api.scripting.registerContentScripts = async scripts => {
    if (scripts.some(script => script.id === 'octsum-bilibili-page'))
      throw new Error('Bilibili registration unavailable')
    return register(scripts)
  }
  await assert.rejects(
    f.service.synchronizeScripts(),
    /Bilibili registration unavailable/
  )
  assert.deepEqual(
    f.scripts.map(script => script.id),
    ['octsum-youtube-page']
  )
  assert.equal(f.calls.filter(([method]) => method === 'task.submit').length, 0)
})

test('an unreachable or invalid client configuration disables injection and page actions, then recovers', async t => {
  const f = fixture(t)
  f.api.permissions.contains = async () => true
  await f.service.synchronizeScripts()
  assert.equal(f.scripts.length, 2)
  f.setSettingsAvailable(false)
  await f.service.synchronizeScripts()
  assert.equal(f.scripts.length, 0)
  assert.deepEqual(
    await f.service.handle(
      { channel: PAGE_CHANNEL, method: 'status' },
      f.sender
    ),
    { enabled: false }
  )
  assert.equal(f.calls.filter(([call]) => call === 'task.submit').length, 0)
  f.setSettingsAvailable(true)
  f.setSettings({ pageButtonEnabled: 'yes' })
  await f.service.synchronizeScripts()
  assert.equal(f.scripts.length, 0)
  f.setSettings({ pageButtonEnabled: true })
  await f.service.synchronizeScripts()
  assert.equal(f.scripts.length, 2)
})

test('client notification settings are mirrored after the cache expires', async t => {
  const f = fixture(t)
  f.setSettings({ notifications: false })
  await f.service.handle(
    { channel: PAGE_CHANNEL, method: 'start', url: f.tab.url },
    f.sender
  )
  await f.service.recover()
  f.setResult({ status: 'completed', completed: true, resultAvailable: true })
  await f.service.recover()
  await f.service.recover()
  assert.equal(f.notices.length, 0)
  assert.equal(f.storage.data.octsumTrackedTasks[0].latest.status, 'completed')
})

test('native hello works before optional Cookie permission is granted', async t => {
  const f = fixture(t, { cookiePermission: false })
  const trace = t.mock.fn()
  assert.equal(f.api.cookies, undefined)
  await f.service.handle(
    { channel: NATIVE_CHANNEL, method: 'hello' },
    f.popup,
    trace
  )
  assert.deepEqual(f.calls, [['hello', {}]])
  assert.deepEqual(trace.mock.calls[0].arguments, [
    'background.receive.hello',
    'ok',
  ])
})

test('Cookie permission granted after startup binds once and cleans up on revoke and stop', t => {
  const f = fixture(t, { cookiePermission: false })
  assert.equal(f.cookieListeners.length, 0)
  f.grantCookies()
  f.grantCookies()
  assert.equal(f.cookieListeners.length, 1)
  f.fireCookieChange({ domain: '.youtube.com', name: 'SID' })
  assert.equal(f.timers.size, 1)
  delete f.api.cookies
  f.service.bindCookieChanges()
  assert.equal(f.cookieListeners.length, 0)
  f.grantCookies()
  assert.equal(f.cookieListeners.length, 1)
  f.service.stop()
  assert.equal(f.cookieListeners.length, 0)
  f.grantCookies()
  assert.equal(f.cookieListeners.length, 0)
})

test('login cookie rotation refreshes the YouTube snapshot after a debounce', async t => {
  const f = fixture(t, { platform: 'youtube' })
  const login = name => ({
    domain: '.youtube.com',
    storeId: '0',
    path: '/',
    name,
    value: 'private',
    secure: true,
    httpOnly: true,
    session: true,
    hostOnly: false,
  })
  f.api.cookies.getAll = async args =>
    args.partitionKey ? [] : [login('LOGIN_INFO'), login('__Secure-3PAPISID')]
  f.fireCookieChange({ domain: '.youtube.com', name: 'PREF' })
  f.fireCookieChange({
    domain: '.youtube.com',
    name: 'SID',
    partitionKey: { topLevelSite: 'https://evil.test' },
  })
  assert.equal(f.timers.size, 0)
  f.fireCookieChange({ domain: '.youtube.com', name: '__Secure-3PSIDTS' })
  f.fireCookieChange({ domain: '.youtube.com', name: '__Secure-3PSIDCC' })
  assert.equal(f.timers.size, 1)
  assert.equal(f.calls.length, 0)
  for (const fn of [...f.timers.values()]) fn()
  await new Promise(setImmediate)
  await new Promise(setImmediate)
  const imports = f.calls.filter(
    ([method]) => method === 'youtube.cookies.import'
  )
  assert.equal(imports.length, 1)
  assert.match(imports[0][1].text, /LOGIN_INFO/)
  assert.match(imports[0][1].text, /__Secure-3PAPISID/)
})

test('rotation refresh stays silent without permission and after stop', async t => {
  const f = fixture(t, { platform: 'youtube' })
  f.api.cookies.getAll = async () => [
    {
      domain: '.youtube.com',
      storeId: '0',
      path: '/',
      name: 'LOGIN_INFO',
      value: 'private',
      secure: true,
      httpOnly: true,
      session: true,
      hostOnly: false,
    },
  ]
  const imports = () =>
    f.calls.filter(([method]) => method === 'youtube.cookies.import').length
  f.revoke()
  f.fireCookieChange({ domain: '.youtube.com', name: 'SID' })
  for (const fn of [...f.timers.values()]) fn()
  await new Promise(setImmediate)
  await new Promise(setImmediate)
  assert.equal(imports(), 0)
  f.fireCookieChange({ domain: '.youtube.com', name: 'SID' })
  f.service.stop()
  for (const fn of [...f.timers.values()]) fn()
  await new Promise(setImmediate)
  assert.equal(imports(), 0)
})
