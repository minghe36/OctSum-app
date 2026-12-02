import test from 'node:test'
import assert from 'node:assert/strict'
import { submitTask } from '../src/submission.js'
test('reuses lost responses but gives a confirmed new operation a fresh request ID', async () => {
  const state = {}
  const storage = {
    get: async () => state,
    set: async v => Object.assign(state, v),
    remove: async k => {
      Reflect.deleteProperty(state, k)
    },
  }
  let number = 0
  const ids = []
  let fail = true
  const connection = {
    call: async (_method, params) => {
      ids.push(params.requestId)
      if (fail) throw new Error('disconnect')
      return { taskId: '12' }
    },
  }
  const params = {
    workspace: '/项目',
    url: 'https://youtube.com/watch?v=q2jhmQy599k',
    action: 'download',
  }
  await assert.rejects(
    submitTask(storage, connection, params, () => String(++number))
  )
  fail = false
  await submitTask(storage, connection, params, () => String(++number))
  assert.equal(state.task.taskId, '12')
  assert.equal(state.task.sourceUrl, params.url)
  await submitTask(storage, connection, params, () => String(++number))
  assert.deepEqual(ids, ['1', '1', '2'])
})
