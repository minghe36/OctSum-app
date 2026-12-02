import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createBrowserExtensionStore,
  isExtensionTaskActive,
} from '../../../packages/shared/src/stores/browser-extension/index.js'
import {
  localizedTaskError,
  shouldShowTask,
  hasCompletedTask,
  needsDownloadSignInHelp,
  youtubeAuthError,
} from '../src/presentation.js'
import { readFileSync } from 'node:fs'
import { URL } from 'node:url'
const hello = {
  protocolVersion: 1,
  capabilities: ['video.inspect', 'extension.settings'],
}
// Fixture responses stand in for native inspection. Recognition itself is tested in Rust.
function inspected({ url }) {
  if (!url) return null
  const parsed = new URL(url)
  const id =
    parsed.searchParams.get('v') ||
    parsed.pathname.split('/').filter(Boolean).at(-1)
  return { platform: 'youtube', identity: `fixture:${id}`, url }
}
function setup({
  spaces = [{ localPath: '/videos', name: 'Videos' }],
  settings = {
    workspace: spaces[0]?.localPath || '',
    transcription: 'local',
    pageButtonEnabled: true,
    notifications: true,
    allowPaid: true,
  },
  saved = {},
  call,
  logger,
  submitTask = async () => ({ taskId: '42', workspace: '/videos' }),
  connectYoutubeCookies,
  youtubeStatus = null,
} = {}) {
  const opened = []
  const api = {
    tabs: {
      query: async () => [
        {
          id: 3,
          url: 'https://www.youtube.com/watch?v=q2jhmQy599k',
          title: 'Video',
        },
      ],
      create: async value => opened.push(value),
    },
    storage: { local: { get: async () => saved, set: async () => undefined } },
    runtime: { getURL: path => `extension://${path}` },
    permissions: {
      contains: async () => true,
      request: async () => true,
    },
  }
  const connection = {
    close() {
      return undefined
    },
    call:
      call ||
      (async (method, params) =>
        method === 'hello'
          ? youtubeStatus
            ? {
                ...hello,
                capabilities: [...hello.capabilities, 'youtube.cookies.status'],
              }
            : hello
          : method === 'extension.settings'
            ? settings
            : method === 'video.inspect'
              ? inspected(params)
              : method === 'youtube.cookies.status'
                ? youtubeStatus
                : method === 'task.info'
                  ? {}
                  : spaces),
  }
  const store = createBrowserExtensionStore({
    api,
    connectNative: () => connection,
    submitTask,
    logger,
    connectYoutubeCookies,
  })
  return { store, opened, connection, api }
}

test('YouTube connect does not duplicate imports or retain success after reconnecting', async () => {
  let finish
  let imports = 0
  const { store } = setup({
    connectYoutubeCookies: async () => {
      imports++
      await new Promise(resolve => {
        finish = resolve
      })
    },
  })
  await store.getState().initialize()
  const pending = store.getState().connectYoutube()
  assert.equal(store.getState().youtubeConnecting, true)
  await store.getState().connectYoutube()
  assert.equal(imports, 1)
  finish()
  await pending
  assert.equal(store.getState().youtubeConnected, true)
  assert.equal(store.getState().youtubeConnecting, false)
  await store.getState().initialize()
  assert.equal(store.getState().youtubeConnected, false)
})

test('reopening restores the YouTube connection state reported by the client', async () => {
  const { store } = setup({ youtubeStatus: { connected: true } })
  await store.getState().initialize()
  assert.equal(store.getState().youtubeConnected, true)
  await store.getState().initialize()
  assert.equal(store.getState().youtubeConnected, true)
})

test('absent, negative or failing connection status keeps the connect button available', async () => {
  const absent = setup()
  await absent.store.getState().initialize()
  assert.equal(absent.store.getState().youtubeConnected, false)
  const negative = setup({ youtubeStatus: { connected: false } })
  await negative.store.getState().initialize()
  assert.equal(negative.store.getState().youtubeConnected, false)
  const failing = setup({
    call: async (method, params) => {
      if (method === 'youtube.cookies.status') throw new Error('nativeFailed')
      if (method === 'hello')
        return {
          ...hello,
          capabilities: [...hello.capabilities, 'youtube.cookies.status'],
        }
      if (method === 'extension.settings')
        return {
          workspace: '/videos',
          transcription: 'local',
          pageButtonEnabled: true,
          notifications: true,
          allowPaid: true,
        }
      if (method === 'video.inspect') return inspected(params)
      return {}
    },
  })
  await failing.store.getState().initialize()
  assert.equal(failing.store.getState().status, 'ready')
  assert.equal(failing.store.getState().youtubeConnected, false)
})

test('pending and running tasks prevent new submissions until the task ends', async () => {
  let submissions = 0
  const { store, connection } = setup({
    submitTask: async () => {
      submissions++
      return { taskId: 'new', workspace: '/videos' }
    },
  })
  await store.getState().initialize()
  for (const status of [undefined, 'pending', 'running']) {
    const task = { taskId: 'active', workspace: '/videos', status }
    store.setState({ task })
    assert.equal(isExtensionTaskActive(task), true)
    await store.getState().submit({ action: 'download' })
  }
  assert.equal(submissions, 0)
  // Cancellation is still available while submission controls are locked.
  const methods = []
  connection.call = async method => {
    methods.push(method)
    return { status: 'aborted' }
  }
  await store.getState().operate('task.cancel')
  assert.ok(methods.includes('task.cancel'))
  for (const status of ['completed', 'failed', 'aborted', 'paused']) {
    store.setState({ task: { taskId: 'ended', status } })
    assert.equal(isExtensionTaskActive(store.getState().task), false)
    await store.getState().submit({ action: 'download' })
  }
  assert.equal(submissions, 4)
})

test('opening in the desktop sends the task identity without refreshing the task card', async () => {
  const { store, connection } = setup()
  await store.getState().initialize()
  store.setState({
    task: { taskId: 'finished', workspace: '/videos', status: 'completed' },
  })
  const calls = []
  connection.call = async (method, params) => {
    calls.push({ method, params })
    assert.equal(store.getState().opening, true)
    assert.equal(store.getState().busy, false)
    return { opened: true }
  }
  await store.getState().operate('app.open')
  assert.deepEqual(calls, [
    {
      method: 'app.open',
      params: { workspace: '/videos', taskId: 'finished' },
    },
  ])
  assert.equal(store.getState().busy, false)
  assert.equal(store.getState().opening, false)
  assert.equal(store.getState().task.status, 'completed')
})

test('the workspace follows the client on every open without saving an extension preference', async () => {
  const logs = []
  const fixture = setup({
    logger: { info: (...args) => logs.push(args) },
  })
  const writes = []
  fixture.api.storage.local.set = async value => writes.push(value)
  await fixture.store.getState().initialize()
  assert.equal(fixture.store.getState().workspace, '/videos')
  assert.deepEqual(writes, [])
  fixture.store.getState().dispose()
  const reopened = setup({
    settings: {
      workspace: '/new-current',
      transcription: 'remote',
      pageButtonEnabled: true,
      notifications: true,
      allowPaid: true,
    },
  })
  await reopened.store.getState().initialize()
  assert.equal(reopened.store.getState().workspace, '/new-current')
  assert.ok(!JSON.stringify(logs).includes('/videos'))
})

test('submission mirrors the client workspace, transcription and paid authorization', async () => {
  const submitted = []
  const { store } = setup({
    settings: {
      workspace: '/client-space',
      transcription: 'remote',
      pageButtonEnabled: true,
      notifications: true,
      allowPaid: true,
    },
    submitTask: async (_storage, _connection, options) => {
      submitted.push(options)
      return { taskId: '42', workspace: '/client-space' }
    },
  })
  await store.getState().initialize()
  await store.getState().submit({ action: 'summarize' })
  assert.deepEqual(submitted, [
    {
      workspace: '/client-space',
      url: 'https://www.youtube.com/watch?v=q2jhmQy599k',
      transcription: 'remote',
      allowPaid: true,
      action: 'summarize',
    },
  ])
})

test('an empty client workspace stays unselected and cannot submit', async () => {
  const { store } = setup({ spaces: [], saved: {} })
  await store.getState().initialize()
  assert.equal(store.getState().workspace, '')
  await store.getState().submit({ action: 'download' })
  assert.equal(store.getState().task, null)
})

test('the client workspace does not restore a task from another workspace', async () => {
  const { store } = setup({
    saved: {
      task: {
        taskId: 'other',
        workspace: '/other',
        sourceUrl: 'https://www.youtube.com/watch?v=q2jhmQy599k',
      },
    },
  })
  await store.getState().initialize()
  assert.equal(store.getState().workspace, '/videos')
  assert.equal(store.getState().task, null)
})
test('missing desktop host leaves Cookie export usable and reconnect can recover', async () => {
  const { store, opened, connection } = setup({
    call: async () => {
      throw new Error('nativeFailed')
    },
  })
  await store.getState().initialize()
  assert.equal(store.getState().status, 'disconnected')
  await store.getState().exportCookies()
  assert.equal(opened[0].url, 'extension://cookies.html?tab=3')
  connection.call = async (method, params) =>
    method === 'hello'
      ? hello
      : method === 'extension.settings'
        ? {
            workspace: '/videos',
            transcription: 'local',
            pageButtonEnabled: true,
            notifications: true,
            allowPaid: true,
          }
        : method === 'video.inspect'
          ? inspected(params)
          : [{ localPath: '/videos', name: 'Videos' }]
  await store.getState().initialize()
  assert.equal(store.getState().status, 'ready')
  assert.equal(store.getState().workspace, '/videos')
})
test('times out a stalled browser-context check and allows a fresh connection', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let finishTabQuery
  const warn = t.mock.fn()
  const { store, api } = setup({
    logger: { info: t.mock.fn(), warn, error: t.mock.fn() },
  })
  const query = api.tabs.query
  api.tabs.query = () =>
    new Promise(resolve => {
      finishTabQuery = resolve
    })

  const first = store.getState().initialize()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(store.getState().status, 'connecting')
  t.mock.timers.tick(30_000)
  assert.equal(store.getState().status, 'disconnected')
  assert.equal(store.getState().connectionError, 'nativeTimeout')
  assert.equal(store.getState().connectionStage, 'browser context')
  assert.deepEqual(warn.mock.calls[0].arguments, [
    'Extension connection timed out',
    { stage: 'browser context' },
  ])

  finishTabQuery([])
  await first
  assert.equal(store.getState().status, 'disconnected')
  api.tabs.query = query
  await store.getState().initialize()
  assert.equal(store.getState().status, 'ready')
  assert.equal(store.getState().connectionError, '')
})

test('an empty client workspace cannot be submitted', async () => {
  const { store } = setup({
    settings: {
      workspace: '',
      transcription: 'local',
      pageButtonEnabled: true,
      notifications: true,
      allowPaid: true,
    },
  })
  await store.getState().initialize()
  assert.equal(store.getState().workspace, '')
  await store.getState().submit({ action: 'download' })
  assert.equal(store.getState().task, null)
})

test('a deleted task is cleared so submission is usable again', async () => {
  let removed
  const { store, connection, api } = setup({
    saved: {
      workspace: '/videos',
      task: {
        taskId: 'deleted',
        workspace: '/videos',
        completed: false,
        sourceUrl: 'https://www.youtube.com/watch?v=q2jhmQy599k',
      },
    },
  })
  api.storage.local.remove = async key => {
    removed = key
  }
  await store.getState().initialize()
  connection.call = async () => {
    const error = new Error('Task not found')
    error.code = 'TASK_NOT_FOUND'
    throw error
  }
  await store.getState().refreshTask()
  assert.equal(store.getState().task, null)
  assert.equal(removed, 'task')
  await store.getState().submit({ action: 'download' })
  assert.equal(store.getState().task.taskId, '42')
})

test('temporary task query errors preserve the running task and submission lock', async () => {
  const { store, connection } = setup()
  await store.getState().initialize()
  store.setState({ task: { taskId: 'running', workspace: '/videos' } })
  connection.call = async () => {
    throw new Error('nativeTimeout')
  }
  await store.getState().refreshTask()
  await store.getState().submit({ action: 'download' })
  assert.equal(store.getState().task.taskId, 'running')
  assert.equal(isExtensionTaskActive(store.getState().task), true)
})
test('late task responses cannot overwrite a newly submitted task', async () => {
  let finish
  const { store, connection } = setup()
  await store.getState().initialize()
  store.setState({ task: { taskId: 'old', workspace: '/videos' } })
  connection.call = () =>
    new Promise(resolve => {
      finish = resolve
    })
  const poll = store.getState().refreshTask()
  store.setState({ task: { taskId: 'new', workspace: '/videos' } })
  finish({ taskId: 'old', status: 'completed' })
  await poll
  assert.equal(store.getState().task.taskId, 'new')
})
test('disposing a popup ignores late connection responses', async () => {
  let finish
  const { store } = setup({
    call: () =>
      new Promise(resolve => {
        finish = resolve
      }),
  })
  const pending = store.getState().initialize()
  store.getState().dispose()
  finish({})
  // The obsolete initialization must not issue further host requests.
  await pending
  assert.notEqual(store.getState().status, 'ready')
})
test('disconnect during initialization cannot be overwritten by a ready response', async () => {
  let disconnect
  const store = createBrowserExtensionStore({
    api: {
      tabs: { query: async () => [] },
      storage: { local: { get: async () => ({}) } },
      permissions: { contains: async () => true },
    },
    connectNative: (_api, options) => {
      disconnect = options.onDisconnect
      return {
        close() {
          return undefined
        },
        async call(method) {
          if (method === 'extension.settings') {
            disconnect()
            return {}
          }
          return hello
        },
      }
    },
    submitTask: async () => assert.fail('must not submit'),
  })
  await store.getState().initialize()
  assert.equal(store.getState().status, 'disconnected')
})

test('restores only the current video task, ignoring unrelated or legacy saved tasks', async () => {
  for (const sourceUrl of [
    undefined,
    'https://www.bilibili.com/video/BV1bu411n7c7/',
    'https://youtu.be/abcdefghijk',
    'https://youtu.be/q2jhmQy599k?t=30',
  ]) {
    const task = {
      taskId: 'saved',
      workspace: '/videos',
      status: 'completed',
      sourceUrl,
    }
    const { store } = setup({ saved: { workspace: '/videos', task } })
    await store.getState().initialize()
    assert.deepEqual(
      store.getState().task,
      sourceUrl?.includes('q2jhmQy599k') ? task : null
    )
  }
})
test('concurrent submissions keep every video task restorable from the tracker', async () => {
  const currentUrl = 'https://www.youtube.com/watch?v=q2jhmQy599k'
  const otherUrl = 'https://www.youtube.com/watch?v=otherVideo'
  const tracked = [
    {
      key: JSON.stringify(['/videos', 'fixture:q2jhmQy599k', 'summarize']),
      params: {
        workspace: '/videos',
        url: currentUrl,
        action: 'summarize',
        requestId: 'r1',
      },
      taskId: '5',
      latest: { taskId: '5', status: 'running', completed: false },
      updated: 100,
    },
    {
      key: JSON.stringify(['/videos', 'fixture:otherVideo', 'summarize']),
      params: {
        workspace: '/videos',
        url: otherUrl,
        action: 'summarize',
        requestId: 'r2',
      },
      taskId: '9',
      latest: { taskId: '9', status: 'pending', completed: false },
      updated: 200,
    },
  ]
  const { store } = setup({
    saved: {
      workspace: '/videos',
      task: {
        taskId: '9',
        workspace: '/videos',
        status: 'pending',
        sourceUrl: otherUrl,
      },
      octsumTrackedTasks: tracked,
    },
  })
  await store.getState().initialize()
  assert.equal(store.getState().task.taskId, '5')
  assert.equal(store.getState().task.workspace, '/videos')
  assert.equal(store.getState().task.sourceUrl, currentUrl)
  assert.equal(store.getState().task.status, 'running')
})

test('the tracker fallback respects workspace and never restores an unsubmitted record', async () => {
  const currentUrl = 'https://www.youtube.com/watch?v=q2jhmQy599k'
  const record = {
    key: JSON.stringify(['/videos', 'fixture:q2jhmQy599k', 'summarize']),
    params: {
      workspace: '/videos',
      url: currentUrl,
      action: 'summarize',
      requestId: 'r1',
    },
    latest: { status: 'pending' },
    updated: 100,
  }
  const otherWorkspace = setup({
    saved: {
      octsumTrackedTasks: [
        {
          ...record,
          taskId: '5',
          params: { ...record.params, workspace: '/other' },
          key: JSON.stringify(['/other', 'fixture:q2jhmQy599k', 'summarize']),
        },
      ],
    },
  })
  await otherWorkspace.store.getState().initialize()
  assert.equal(otherWorkspace.store.getState().task, null)
  const unsubmitted = setup({ saved: { octsumTrackedTasks: [record] } })
  await unsubmitted.store.getState().initialize()
  assert.equal(unsubmitted.store.getState().task, null)
})

test('opening popup discards completed tasks whose local video was deleted', async () => {
  let removed
  const { store, api } = setup({
    saved: {
      workspace: '/videos',
      task: {
        taskId: 'deleted-video',
        workspace: '/videos',
        status: 'completed',
        sourceUrl: 'https://youtu.be/q2jhmQy599k',
      },
    },
    call: async (method, params) =>
      method === 'hello'
        ? hello
        : method === 'extension.settings'
          ? {
              workspace: '/videos',
              transcription: 'local',
              pageButtonEnabled: true,
              notifications: true,
              allowPaid: true,
            }
          : method === 'video.inspect'
            ? inspected(params)
            : method === 'workspace.list'
              ? [{ localPath: '/videos', name: 'Videos' }]
              : {
                  completed: true,
                  status: 'completed',
                  resultAvailable: false,
                },
  })
  api.storage.local.remove = async key => {
    removed = key
  }
  await store.getState().initialize()
  assert.equal(store.getState().task, null)
  assert.equal(removed, 'task')
  await store.getState().submit({ action: 'download' })
  assert.equal(store.getState().task.taskId, '42')
})

test('missing media during an unfinished workflow does not unlock duplicate submission', async () => {
  const { store, connection } = setup()
  await store.getState().initialize()
  store.setState({
    task: { taskId: 'running', workspace: '/videos', status: 'running' },
  })
  connection.call = async () => ({ status: 'running', resultAvailable: false })
  await store.getState().refreshTask()
  assert.equal(isExtensionTaskActive(store.getState().task), true)
})

test('download errors use shared readable translations in both languages', () => {
  for (const lang of ['zh', 'en']) {
    const locale = JSON.parse(
      readFileSync(
        new URL(`../../../packages/i18n/locales/${lang}.json`, import.meta.url)
      )
    )
    for (const code of [
      'VIDEO_DOWNLOAD_AUTH_REQUIRED',
      'VIDEO_DOWNLOAD_YOUTUBE_AUTH_REQUIRED',
      'XIAOYUZHOU_LOGIN_REQUIRED',
      'VIDEO_DOWNLOAD_FAILED',
      'VIDEO_DOWNLOAD_COOKIE_CONFIG_INVALID',
    ]) {
      const message = localizedTaskError(code, key => locale[key])
      assert.ok(message)
      assert.notEqual(message, code)
    }
    assert.ok(locale['extension.downloadAuthHelp'])
    assert.ok(locale['extension.downloadAuthHelpYoutube'])
    assert.ok(locale['taskQueue.error.videoDownloadAuthYoutube'])
  }
  assert.equal(
    localizedTaskError('Detailed upstream error', () => ''),
    'Detailed upstream error'
  )
})

test('submitting a video with an existing workflow surfaces the reused task result', async () => {
  const submitted = []
  const { store } = setup({
    submitTask: async (storage, connection, params) => {
      submitted.push(params)
      return {
        taskId: '7',
        workspace: '/videos',
        submitted: true,
        reused: true,
      }
    },
    call: async (method, params) => {
      if (method === 'hello') return hello
      if (method === 'extension.settings')
        return {
          workspace: '/videos',
          transcription: 'local',
          pageButtonEnabled: true,
          notifications: true,
          allowPaid: true,
        }
      if (method === 'video.inspect') return inspected(params)
      if (method === 'task.info')
        return {
          taskId: '7',
          status: 'completed',
          completed: true,
          failed: false,
          result: { relativePath: '默认/video.mp4' },
          resultAvailable: true,
          canRetry: false,
          stages: [],
        }
      return []
    },
  })
  await store.getState().initialize()
  await store.getState().submit({ action: 'summarize' })
  assert.equal(submitted.length, 1)
  assert.equal(store.getState().task.taskId, '7')
  await store.getState().refreshTask()
  assert.equal(store.getState().task.completed, true)
  assert.equal(store.getState().task.result.relativePath, '默认/video.mp4')
  assert.equal(store.getState().busy, false)
})

test('task card requires a real task and a matching selected workspace', () => {
  for (const workspace of [undefined, null, '', '/videos']) {
    assert.equal(shouldShowTask(null, workspace), false)
    assert.equal(shouldShowTask(undefined, workspace), false)
  }
  assert.equal(shouldShowTask({ taskId: '1' }, undefined), false)
  assert.equal(
    shouldShowTask({ taskId: '1', workspace: '/other' }, '/videos'),
    false
  )
  assert.equal(
    shouldShowTask({ taskId: '1', workspace: '/videos' }, '/videos'),
    true
  )
})

test('old hosts prompt upgrade without running a fallback URL recognizer', async () => {
  for (const capabilities of [undefined, ['video.inspect']]) {
    const calls = []
    const { store } = setup({
      call: async method => {
        calls.push(method)
        return { protocolVersion: 1, capabilities }
      },
    })
    await store.getState().initialize()
    assert.equal(store.getState().connectionError, 'upgrade')
    assert.equal(store.getState().video, null)
    assert.deepEqual(calls, ['hello'])
  }
})

test('native rejection of a video prevents submission', async () => {
  const { store } = setup({
    call: async method =>
      method === 'hello'
        ? hello
        : method === 'workspace.list'
          ? [{ localPath: '/videos' }]
          : null,
  })
  await store.getState().initialize()
  await store.getState().submit({ action: 'download' })
  assert.equal(store.getState().video, null)
  assert.equal(store.getState().task, null)
})

test('Platform links use native inspection and the same submission and task controls', async () => {
  for (const url of [
    'https://www.douyin.com/video/7690150023492832512',
    'https://www.douyin.com/jingxuan?modal_id=7690150023492832512',
    'https://www.iesdouyin.com/share/video/7690150023492832512/',
    'https://v.douyin.com/7QC6x43L7J4/',
    'https://v.kuaishou.com/nY23U5ZP',
    'https://www.xiaoyuzhoufm.com/episode/6adeccd5c96c8942ec124085',
    'https://www.kuaishou.com/short-video/3xsq89kuh2t9kgg',
  ]) {
    const platform = url.includes('xiaoyuzhoufm.com')
      ? 'xiaoyuzhou'
      : url.includes('kuaishou.com')
        ? 'kuaishou'
        : 'douyin'
    const submitted = []
    const fixture = setup({
      submitTask: async (_storage, _connection, options) => {
        submitted.push(options)
        return { taskId: 'douyin-task', workspace: '/videos', sourceUrl: url }
      },
      call: async (method, params) => {
        if (method === 'hello') return hello
        if (method === 'extension.settings')
          return {
            workspace: '/videos',
            transcription: 'local',
            pageButtonEnabled: true,
            notifications: true,
            allowPaid: true,
          }
        if (method === 'workspace.list') return [{ localPath: '/videos' }]
        if (method === 'video.inspect') {
          assert.equal(params.url, url)
          return {
            platform,
            url,
            identity:
              url.includes('v.douyin.com') || url.includes('v.kuaishou.com')
                ? null
                : platform === 'kuaishou'
                  ? 'kuaishou:3xsq89kuh2t9kgg'
                  : platform === 'xiaoyuzhou'
                    ? 'xiaoyuzhou:6adeccd5c96c8942ec124085'
                    : 'douyin:7690150023492832512',
          }
        }
        return { status: 'completed', completed: true, resultAvailable: true }
      },
    })
    fixture.api.tabs.query = async () => [{ id: 3, url, title: 'Video' }]
    await fixture.store.getState().initialize()
    assert.equal(fixture.store.getState().video.platform, platform)
    await fixture.store.getState().submit({ action: 'download' })
    await fixture.store.getState().submit({ action: 'download' })
    assert.deepEqual(submitted, [
      {
        workspace: '/videos',
        url,
        transcription: 'local',
        allowPaid: true,
        action: 'download',
      },
    ])
    await fixture.store.getState().refreshTask()
    assert.equal(fixture.store.getState().task.completed, true)
    fixture.store.getState().dispose()
  }
})

test('host-provided identity associates aliases without trusting titles or paths', async () => {
  const task = {
    taskId: 'saved',
    sourceUrl: 'https://b23.tv/Short',
    workspace: '/videos',
    status: 'completed',
  }
  const { store } = setup({
    saved: { workspace: '/videos', task },
    call: async method => {
      if (method === 'hello') return hello
      if (method === 'extension.settings')
        return {
          workspace: '/videos',
          transcription: 'local',
          pageButtonEnabled: true,
          notifications: true,
          allowPaid: true,
        }
      if (method === 'workspace.list') return [{ localPath: '/videos' }]
      if (method === 'video.inspect')
        return {
          platform: 'bilibili',
          identity: 'bilibili:BV1bu411n7c7:2',
          url: 'canonical',
        }
      return {}
    },
  })
  await store.getState().initialize()
  assert.equal(store.getState().task.taskId, 'saved')
})

test('shows sign-in guidance for download failures without confusing later processing failures', () => {
  for (const task of [
    { stage: 'video_download', error: 'Network error' },
    { stage: 'url_processing', error: 'VIDEO_DOWNLOAD_FAILED' },
    { stage: 'url_processing', error: 'XIAOYUZHOU_LOGIN_REQUIRED' },
    {
      stage: 'url_processing',
      error: 'VIDEO_DOWNLOAD_YOUTUBE_AUTH_REQUIRED',
    },
    {
      stage: 'url_processing',
      stages: [{ stage: 'video_download', status: 'failed' }],
    },
  ])
    assert.equal(needsDownloadSignInHelp({ ...task, status: 'failed' }), true)
  for (const task of [
    null,
    { status: 'running', stage: 'video_download' },
    { status: 'completed', stage: 'video_download' },
    {
      status: 'failed',
      stage: 'video_summary',
      error: 'INSUFFICIENT_BALANCE',
      stages: [{ stage: 'video_download', status: 'completed' }],
    },
  ])
    assert.equal(needsDownloadSignInHelp(task), false)
})

test('YouTube auth failures are distinguished from generic platform login failures', () => {
  assert.equal(youtubeAuthError('VIDEO_DOWNLOAD_YOUTUBE_AUTH_REQUIRED'), true)
  assert.equal(youtubeAuthError('VIDEO_DOWNLOAD_AUTH_REQUIRED'), false)
  assert.equal(youtubeAuthError(undefined), false)
})

test('authorization requests Cookie, page and notification permissions only on click', async () => {
  const { store, api } = setup()
  const requested = [],
    messages = []
  api.permissions = {
    contains: async () => false,
    request: async value => {
      requested.push(value)
      return true
    },
  }
  api.runtime.sendMessage = async message => {
    messages.push(message)
    return { ok: true }
  }
  await store.getState().initialize()
  assert.equal(store.getState().authorized, false)
  assert.equal(requested.length, 0)
  assert.equal(messages.length, 0)
  api.permissions.contains = async () => true
  await store.getState().authorize()
  assert.equal(requested.length, 1)
  assert.deepEqual(requested[0].origins, [
    'https://www.bilibili.com/*',
    'https://bilibili.com/*',
    'https://www.youtube.com/*',
    'https://youtube.com/*',
  ])
  assert.deepEqual(requested[0].permissions, ['cookies', 'notifications'])
  assert.equal(store.getState().authorized, true)
  assert.equal(store.getState().authorizing, false)
  assert.equal(
    messages.some(m => m.method === 'task.submit' || m.method === 'configure'),
    false
  )
  await store.getState().authorize()
  assert.equal(requested.length, 1)
})

test('denied authorization keeps the button available and reports the failure without submitting', async () => {
  const { store, api } = setup()
  api.permissions = {
    contains: async () => false,
    request: async () => false,
  }
  await store.getState().initialize()
  await store.getState().authorize()
  assert.equal(store.getState().authorized, false)
  assert.equal(store.getState().authorizing, false)
  assert.equal(store.getState().permissionError, 'pagePermissionDenied')
  assert.equal(store.getState().status, 'ready')
  assert.equal(store.getState().connectionError, '')
  assert.equal(store.getState().task, null)
})

test('permissions are checked before hello finishes and denial does not interrupt connection', async () => {
  const { store, api, connection } = setup()
  const call = connection.call
  let finishHello
  connection.call = (method, params) =>
    method === 'hello'
      ? new Promise(resolve => {
          finishHello = resolve
        })
      : call(method, params)
  let requested = 0
  api.permissions.contains = async () => false
  api.permissions.request = async () => {
    requested++
    return false
  }
  const pending = store.getState().initialize()
  await new Promise(setImmediate)
  assert.equal(store.getState().status, 'connecting')
  assert.equal(store.getState().permissionsChecked, true)
  assert.equal(store.getState().authorized, false)
  assert.equal(requested, 0)
  await store.getState().authorize()
  assert.equal(requested, 1)
  assert.equal(store.getState().status, 'connecting')
  finishHello(hello)
  await pending
  assert.equal(store.getState().status, 'ready')
  assert.equal(store.getState().permissionError, 'pagePermissionDenied')
  assert.equal(store.getState().connectionError, '')
})

test('permission authorization remains available after native connection fails', async () => {
  const { store, api } = setup({
    call: async () => {
      throw new Error('nativeFailed')
    },
  })
  api.permissions.contains = async () => false
  await store.getState().initialize()
  assert.equal(store.getState().permissionsChecked, true)
  assert.equal(store.getState().status, 'disconnected')
  api.permissions.contains = async () => true
  await store.getState().authorize()
  assert.equal(store.getState().authorized, true)
  assert.equal(store.getState().status, 'disconnected')
  assert.equal(store.getState().connectionError, 'nativeFailed')
})

test('a stalled or failed permission check cannot block the native connection', async () => {
  for (const fails of [false, true]) {
    const { store, api } = setup()
    let finishCheck
    api.permissions.contains = () =>
      fails
        ? Promise.reject(new Error('browser unavailable'))
        : new Promise(resolve => {
            finishCheck = resolve
          })
    await store.getState().initialize()
    assert.equal(store.getState().status, 'ready')
    assert.equal(store.getState().permissionsChecked, fails)
    if (fails)
      assert.equal(store.getState().permissionError, 'permissionCheckFailed')
    else {
      finishCheck(true)
      await new Promise(setImmediate)
      assert.equal(store.getState().authorized, true)
    }
    store.getState().dispose()
  }
})

test('an old permission check cannot overwrite successful authorization', async () => {
  const { store, api } = setup()
  let finishCheck
  api.permissions.contains = () =>
    new Promise(resolve => {
      finishCheck = resolve
    })
  await store.getState().initialize()
  api.permissions.contains = async () => true
  await store.getState().authorize()
  finishCheck(false)
  await new Promise(setImmediate)
  assert.equal(store.getState().authorized, true)
  assert.equal(store.getState().permissionError, '')
})

test('reconnection preserves pending authorization and duplicate clicks do not request twice', async () => {
  const { store, api } = setup()
  api.permissions.contains = async () => false
  await store.getState().initialize()
  let finishRequest
  let requested = 0
  api.permissions.request = () => {
    requested++
    return new Promise(resolve => {
      finishRequest = resolve
    })
  }
  const pending = store.getState().authorize()
  await store.getState().initialize()
  assert.equal(store.getState().status, 'ready')
  assert.equal(store.getState().authorizing, true)
  await store.getState().authorize()
  assert.equal(requested, 1)
  api.permissions.contains = async () => true
  finishRequest(true)
  await pending
  assert.equal(store.getState().authorized, true)
  assert.equal(store.getState().authorizing, false)
})

test('late authorization replies cannot update a disposed popup', async () => {
  const { store, api } = setup()
  api.permissions.contains = async () => false
  await store.getState().initialize()
  let finishRequest
  api.permissions.request = () =>
    new Promise(resolve => {
      finishRequest = resolve
    })
  const pending = store.getState().authorize()
  store.getState().dispose()
  finishRequest(true)
  await pending
  assert.equal(store.getState().authorized, false)
  assert.equal(store.getState().authorizing, false)
})

test('the popup shows a page submission failure even when the native host remains connected', async () => {
  const { store } = setup({
    saved: { workspace: '/videos', octsumPageError: 'pageActivationRequired' },
  })
  await store.getState().initialize()
  assert.equal(store.getState().status, 'ready')
  assert.equal(store.getState().error, 'pageActivationRequired')
})

test('the submit button hides only for a completed task of the current video', () => {
  const completed = {
    taskId: '7',
    workspace: '/videos',
    status: 'completed',
    completed: true,
  }
  assert.equal(hasCompletedTask(completed, '/videos'), true)
  assert.equal(
    hasCompletedTask(
      { ...completed, status: 'running', completed: false },
      '/videos'
    ),
    false
  )
  assert.equal(
    hasCompletedTask(
      { ...completed, status: 'failed', completed: false },
      '/videos'
    ),
    false
  )
  assert.equal(
    hasCompletedTask({ ...completed, workspace: '/other' }, '/videos'),
    false
  )
  assert.equal(hasCompletedTask(null, '/videos'), false)
  assert.equal(hasCompletedTask(completed, ''), false)
})
