import test from 'node:test'
import assert from 'node:assert/strict'
import { createTaskTracker } from '../src/task-tracker.js'
import { taskStopped, taskSucceeded } from '../src/page-task.js'

import { memoryStorage } from './helpers.js'

const params = {
  workspace: 'C:\\Users\\测试用户\\总结 空间',
  url: 'https://www.bilibili.com/video/BV1bu411n7c7/',
  action: 'summarize',
  transcription: 'local',
  allowPaid: true,
}
const complete = {
  taskId: '1',
  status: 'completed',
  completed: true,
  resultAvailable: true,
  stages: [
    { stage: 'video_download', status: 'completed' },
    { stage: 'video_summary', status: 'completed' },
  ],
}

test('recovers a lost paid submission using the original request ID, waits for every stage and notifies once', async () => {
  const storage = memoryStorage(),
    ids = [],
    notices = []
  let lost = true,
    state = { status: 'running', completed: false }
  const call = async (method, p) => {
    if (method === 'task.submit') {
      ids.push(p.requestId)
      if (lost) {
        lost = false
        throw new Error('nativeFailed')
      }
      return { taskId: '1' }
    }
    return state
  }
  const options = {
    storage,
    call,
    notify: async (r, success) =>
      notices.push({ id: r.params.requestId, success }),
    uuid: () => 'stable-id',
  }
  await assert.rejects(
    createTaskTracker(options).submit(params, { notify: true })
  )
  assert.equal(storage.data.octsumTrackedTasks[0].params.requestId, 'stable-id')
  const restarted = createTaskTracker(options)
  await restarted.poll()
  assert.deepEqual(ids, ['stable-id', 'stable-id'])
  state = {
    ...complete,
    stages: [{ stage: 'video_summary', status: 'running' }],
  }
  assert.equal(await restarted.poll(), true)
  assert.equal(notices.length, 0)
  state = {
    ...complete,
    result: { summary: 'private transcript must not be stored' },
  }
  assert.equal(await restarted.poll(), false)
  assert.deepEqual(notices, [{ id: 'stable-id', success: true }])
  await createTaskTracker(options).poll()
  assert.equal(notices.length, 1)
  assert.equal(
    JSON.stringify(storage.data).includes('private transcript'),
    false
  )
})

test('serializes competing tabs and keeps distinct parts or workspaces separate', async () => {
  const storage = memoryStorage()
  let count = 0
  const tracker = createTaskTracker({
    storage,
    call: async () => ({ taskId: String(++count) }),
    notify: async () => undefined,
    uuid: () => String(count + 1),
  })
  const [a, b] = await Promise.all([
    tracker.submit({ ...params, requestId: 'a' }, { identity: 'part:1' }),
    tracker.submit({ ...params, requestId: 'b' }, { identity: 'part:1' }),
  ])
  assert.equal(a.taskId, b.taskId)
  await tracker.submit(
    { ...params, requestId: 'c', url: params.url + '?p=2' },
    { identity: 'part:2' }
  )
  await tracker.submit(
    { ...params, requestId: 'd', workspace: '/空间 二' },
    { identity: 'part:1' }
  )
  assert.equal(count, 3)
})

test('storage failures happen before submission or recover a reply without creating another request', async () => {
  const storage = memoryStorage()
  let calls = 0,
    writes = 0
  const original = storage.set
  storage.set = async value => {
    if (++writes === 1) throw new Error('disk full')
    await original(value)
  }
  const call = async method => {
    if (method === 'task.submit') {
      calls++
      return { taskId: '1' }
    }
    return complete
  }
  const options = {
    storage,
    call,
    notify: async () => undefined,
    uuid: () => 'same',
  }
  await assert.rejects(createTaskTracker(options).submit(params))
  assert.equal(calls, 0)
  writes = 0
  storage.set = async value => {
    if (++writes === 2) throw new Error('lost acknowledgement')
    await original(value)
  }
  await assert.rejects(createTaskTracker(options).submit(params))
  assert.equal(storage.data.octsumTrackedTasks[0].taskId, undefined)
  storage.set = original
  await createTaskTracker(options).poll()
  assert.equal(storage.data.octsumTrackedTasks[0].params.requestId, 'same')
  assert.equal(storage.data.octsumTrackedTasks[0].taskId, '1')
})

test('failures, cancellation and missing results do not report success or retry the task', async () => {
  for (const status of ['failed', 'aborted', 'paused', 'completed']) {
    const storage = memoryStorage(),
      methods = [],
      notices = []
    const tracker = createTaskTracker({
      storage,
      uuid: () => status,
      notify: async (_r, success) => notices.push(success),
      call: async method => {
        methods.push(method)
        return method === 'task.submit'
          ? { taskId: '1' }
          : {
              status,
              completed: status === 'completed',
              failed: status === 'failed',
              resultAvailable: false,
            }
      },
    })
    await tracker.submit(params, { notify: true })
    await tracker.poll()
    await tracker.poll()
    assert.equal(methods.filter(m => m === 'task.submit').length, 1)
    assert.equal(methods.includes('task.retry'), false)
    assert.deepEqual(
      notices,
      ['failed', 'completed'].includes(status) ? [false] : []
    )
  }
})

test('notification failures preserve terminal results and explicit retries have a new notification attempt', async () => {
  const storage = memoryStorage()
  let attempts = 0,
    submits = 0
  const tracker = createTaskTracker({
    storage,
    uuid: () => 'id',
    call: async method => {
      if (method === 'task.submit') {
        submits++
        return { taskId: '1' }
      }
      return complete
    },
    notify: async () => {
      if (++attempts === 1) throw new Error('notifications unavailable')
    },
  })
  await tracker.submit(params, { notify: true })
  assert.equal(await tracker.poll(), true)
  assert.equal(storage.data.octsumTrackedTasks[0].latest.status, 'completed')
  await tracker.poll()
  await tracker.poll()
  assert.equal(attempts, 2)
  await tracker.resume(params.workspace, '1')
  await tracker.poll()
  assert.equal(submits, 1)
  assert.equal(attempts, 3)
  assert.equal(storage.data.octsumTrackedTasks[0].attempt, 1)
})

test('a deleted native task is terminal and cannot be automatically resubmitted', async () => {
  const storage = memoryStorage()
  let submitted = 0
  const tracker = createTaskTracker({
    storage,
    call: async method => {
      if (method === 'task.submit') {
        submitted++
        return { taskId: '1' }
      }
      const e = new Error('removed')
      e.code = 'TASK_NOT_FOUND'
      throw e
    },
    notify: async () => undefined,
  })
  await tracker.submit(params)
  assert.equal(await tracker.poll(), false)
  await tracker.poll()
  assert.equal(submitted, 1)
})

test('terminal decisions reject unfinished descendants and unavailable files', () => {
  assert.equal(
    taskStopped({ ...complete, stages: [{ status: 'pending' }] }),
    false
  )
  assert.equal(taskSucceeded({ ...complete, resultAvailable: false }), false)
  assert.equal(taskSucceeded({ ...complete, failed: true }), false)
  assert.equal(taskSucceeded(complete), true)
})

test('an explicit request ID with changed processing parameters is rejected before reuse', async () => {
  let submitted = 0
  const tracker = createTaskTracker({
    storage: memoryStorage(),
    call: async () => ({ taskId: String(++submitted) }),
    notify: async () => undefined,
  })
  await tracker.submit({ ...params, requestId: 'same' })
  for (const changed of [
    { transcription: 'remote' },
    { allowPaid: false },
    { action: 'download' },
    { url: params.url + '?p=2' },
  ])
    await assert.rejects(
      tracker.submit({ ...params, ...changed, requestId: 'same' }),
      { code: 'REQUEST_CONFLICT' }
    )
  assert.equal(submitted, 1)
})

test('protocol and validation rejections stop recovery without resubmitting or charging again', async () => {
  for (const code of [
    'PROTOCOL_VERSION',
    'METHOD_NOT_ALLOWED',
    'TRANSCRIPTION_REQUIRED',
    'VIDEO_DOWNLOAD_DIRECTORY_UNAVAILABLE',
    'VIDEO_DOWNLOAD_DESTINATION_OUTSIDE_WORKSPACE',
  ]) {
    const storage = memoryStorage()
    let attempts = 0
    const tracker = createTaskTracker({
      storage,
      notify: async () => undefined,
      call: async () => {
        attempts++
        const error = new Error('rejected')
        error.code = code
        throw error
      },
    })
    await assert.rejects(tracker.submit(params), { code })
    assert.equal(await tracker.poll(), false)
    assert.equal(await tracker.poll(), false)
    assert.equal(attempts, 1)
  }
})

test('one disconnected host does not cause one timeout per pending task or block ready notifications', async () => {
  const storage = memoryStorage()
  let fail = false,
    queries = 0,
    notifications = 0,
    id = 0
  const tracker = createTaskTracker({
    storage,
    notify: async () => {
      notifications++
    },
    call: async method => {
      if (method === 'task.submit') return { taskId: String(++id) }
      queries++
      if (fail) throw new Error('nativeTimeout')
      return { status: 'running' }
    },
  })
  for (const identity of ['first', 'second', 'finished'])
    await tracker.submit(params, { identity, notify: true })
  storage.data.octsumTrackedTasks[2].latest = complete
  fail = true
  assert.equal(await tracker.poll(), true)
  assert.equal(queries, 1)
  assert.equal(notifications, 1)
  assert.equal(
    storage.data.octsumTrackedTasks.filter(r => r.latest.status === 'pending')
      .length,
    2
  )
  fail = false
  await tracker.poll()
  assert.equal(queries, 3)
  assert.equal(id, 3)
})

test('notification retries cannot grow terminal history without bound or evict running tasks', async () => {
  const terminal = Array.from({ length: 105 }, (_, index) => ({
    params: { ...params, requestId: 'request-' + index },
    taskId: String(index),
    latest: complete,
    updated: index,
    notify: true,
    notified: false,
  }))
  const active = {
    params: { ...params, requestId: 'running' },
    taskId: 'running',
    latest: { status: 'running' },
    updated: -1,
  }
  const storage = memoryStorage({ octsumTrackedTasks: [active, ...terminal] })
  const tracker = createTaskTracker({
    storage,
    call: async () => ({ status: 'running' }),
    notify: async () => {
      throw new Error('unavailable')
    },
  })
  await tracker.poll()
  assert.equal(storage.data.octsumTrackedTasks.length, 101)
  assert.ok(
    storage.data.octsumTrackedTasks.some(record => record.taskId === 'running')
  )
  assert.ok(
    !storage.data.octsumTrackedTasks.some(
      record => record.params.requestId === 'request-0'
    )
  )
  assert.equal(
    storage.data.octsumTrackedTasks.find(
      record => record.params.requestId === 'request-104'
    ).notificationStatus,
    'retrying'
  )
})
