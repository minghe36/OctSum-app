export function connectNative(api, { onDisconnect } = {}) {
  const port = api.runtime.connectNative('com.octsum.client'),
    pending = new Map()
  port.onMessage.addListener(message => {
    const entry = pending.get(message.id)
    if (!entry) return
    pending.delete(message.id)
    clearTimeout(entry.timer)
    entry.trace?.(`native.receive.${entry.method}`, 'received')
    if (message.schemaVersion !== 1) {
      const error = new Error('upgrade')
      error.code = 'PROTOCOL_VERSION'
      entry.reject(error)
    } else if (message.ok) entry.resolve(message.data)
    else {
      const error = new Error(message.error?.message || 'nativeFailed')
      error.code = message.error?.code
      entry.reject(error)
    }
  })
  port.onDisconnect.addListener(() => {
    const message = api.runtime.lastError?.message ?? port.error?.message ?? ''
    const diagnostic = [
      [/native messaging host not found/i, 'host_not_found'],
      [/native messaging host is forbidden/i, 'host_forbidden'],
      [/failed to start native messaging host/i, 'host_start_failed'],
      [/native host has exited/i, 'host_exited'],
      [
        /error when communicating with the native messaging host/i,
        'host_protocol_error',
      ],
    ].find(([pattern]) => pattern.test(message))?.[1]
    for (const p of pending.values()) {
      clearTimeout(p.timer)
      p.trace?.(`native.receive.${p.method}`, diagnostic || 'disconnected')
      p.reject(Object.assign(new Error('nativeFailed'), { diagnostic }))
    }
    pending.clear()
    onDisconnect?.()
  })
  return {
    close: () => port.disconnect(),
    call(method, params = {}, trace) {
      return new Promise((resolve, reject) => {
        const id = crypto.randomUUID()
        const timer = setTimeout(() => {
          pending.delete(id)
          trace?.(`native.receive.${method}`, 'timeout')
          reject(new Error('nativeTimeout'))
        }, 30000)
        pending.set(id, { resolve, reject, timer, trace, method })
        try {
          port.postMessage({ schemaVersion: 1, id, method, params })
          trace?.(`native.send.${method}`, 'posted')
        } catch {
          clearTimeout(timer)
          pending.delete(id)
          trace?.(`native.send.${method}`, 'failed')
          reject(new Error('nativeFailed'))
        }
      })
    },
  }
}
