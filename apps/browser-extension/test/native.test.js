import { Buffer } from 'node:buffer'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { connectNative } from '../src/native.js'
test('host allowlist and unpacked extension identity match the public key', () => {
  const identity = JSON.parse(
    readFileSync(new URL('../identity.json', import.meta.url))
  )
  const hash = createHash('sha256')
    .update(Buffer.from(identity.key, 'base64'))
    .digest('hex')
    .slice(0, 32)
  const id = [...hash]
    .map(n => String.fromCharCode(97 + parseInt(n, 16)))
    .join('')
  assert.equal(identity.id, id)
  assert.equal(
    readFileSync(
      new URL('../../../crates/cli/extension_id.txt', import.meta.url),
      'utf8'
    ),
    id
  )
})
test('rejects incompatible replies and does not replay on disconnect', async () => {
  let receive,
    disconnect,
    sent = []
  const runtime = {
    connectNative: () => ({
      onMessage: {
        addListener(fn) {
          receive = fn
        },
      },
      onDisconnect: {
        addListener(fn) {
          disconnect = fn
        },
      },
      postMessage(m) {
        sent.push(m)
      },
      disconnect() {
        disconnect()
      },
    }),
  }
  const connection = connectNative({ runtime })
  const first = connection.call('hello')
  receive({ id: sent[0].id, schemaVersion: 2, ok: true })
  await assert.rejects(
    first,
    error => error.message === 'upgrade' && error.code === 'PROTOCOL_VERSION'
  )
  const second = connection.call('task.submit', {
    url: 'https://youtu.be/q2jhmQy599k',
  })
  runtime.lastError = {
    message: 'Specified native messaging host not found.',
  }
  disconnect()
  await assert.rejects(
    second,
    error =>
      error.message === 'nativeFailed' && error.diagnostic === 'host_not_found'
  )
  assert.equal(sent.length, 2)
  const missing = connection.call('task.info')
  receive({
    id: sent[2].id,
    schemaVersion: 1,
    ok: false,
    error: { code: 'TASK_NOT_FOUND', message: 'Task not found' },
  })
  await assert.rejects(missing, error => error.code === 'TASK_NOT_FOUND')
})

test('records a native handshake timeout without shortening the normal deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const postMessage = t.mock.fn()
  const trace = t.mock.fn()
  const connection = connectNative({
    runtime: {
      connectNative: () => ({
        onMessage: { addListener() {} },
        onDisconnect: { addListener() {} },
        postMessage,
      }),
    },
  })
  const pending = connection.call('hello', {}, trace)
  assert.equal(postMessage.mock.calls[0].arguments[0].method, 'hello')
  const rejected = assert.rejects(pending, { message: 'nativeTimeout' })
  t.mock.timers.tick(29999)
  assert.equal(trace.mock.callCount(), 1)
  t.mock.timers.tick(1)
  await rejected
  assert.deepEqual(
    trace.mock.calls.map(call => call.arguments),
    [
      ['native.send.hello', 'posted'],
      ['native.receive.hello', 'timeout'],
    ]
  )
})
