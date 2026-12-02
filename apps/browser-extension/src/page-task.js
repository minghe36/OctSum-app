import { PAGE_BUTTON_PLATFORMS } from '../../../packages/shared/src/browser-page-platforms.js'
export { PAGE_BUTTON_PLATFORMS }
export const PAGE_CHANNEL = 'octsum.page.v1'
export const NATIVE_CHANNEL = 'octsum.native.v1'
export const CONNECTION_TRACE_CHANNEL = 'octsum.connection-trace.v1'
export const CONNECTION_PROBE_METHODS = new Set([
  'hello',
  'extension.settings',
  'video.inspect',
  'youtube.cookies.status',
])
export const PAGE_SCRIPT_ID = PAGE_BUTTON_PLATFORMS[0].scriptId
export const PAGE_MATCHES = PAGE_BUTTON_PLATFORMS[0].matches
export const PAGE_ORIGINS = PAGE_BUTTON_PLATFORMS[0].origins

export function bilibiliPage(value) {
  try {
    const url = new URL(value)
    if (
      url.protocol !== 'https:' ||
      !['www.bilibili.com', 'bilibili.com'].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.port
    )
      return null
    const match = url.pathname.match(
      /^\/video\/(BV[a-zA-Z0-9]{10}|av[0-9]+)\/?$/
    )
    if (!match || url.searchParams.getAll('p').length > 1) return null
    if (
      url.searchParams.has('p') &&
      !/^[0-9]+$/.test(url.searchParams.get('p'))
    )
      return null
    const part = url.searchParams.has('p')
      ? Number(url.searchParams.get('p'))
      : 1
    if (!Number.isSafeInteger(part) || part < 1 || part > 100000) return null
    return {
      identity: 'bilibili:' + match[1] + ':' + part,
      url:
        'https://www.bilibili.com/video/' +
        match[1] +
        (part === 1 ? '' : '?p=' + part),
    }
  } catch {
    return null
  }
}

export function youtubePage(value) {
  try {
    const url = new URL(value)
    const ids = url.searchParams.getAll('v')
    if (
      url.protocol !== 'https:' ||
      !['www.youtube.com', 'youtube.com'].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname !== '/watch' ||
      ids.length !== 1 ||
      !/^[a-zA-Z0-9_-]{11}$/.test(ids[0])
    )
      return null
    return {
      platform: 'youtube',
      identity: 'youtube:' + ids[0],
      url: 'https://www.youtube.com/watch?v=' + ids[0],
    }
  } catch {
    return null
  }
}

export function pagePlatform(value) {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port)
      return null
    return (
      PAGE_BUTTON_PLATFORMS.find(platform =>
        platform.origins.includes(url.origin + '/*')
      ) || null
    )
  } catch {
    return null
  }
}

export function videoPage(value) {
  const bili = bilibiliPage(value)
  return bili ? { ...bili, platform: 'bilibili' } : youtubePage(value)
}

export function taskStopped(task) {
  if (
    task?.stages?.some(
      stage =>
        !['completed', 'failed', 'aborted', 'paused'].includes(stage.status)
    )
  )
    return false
  return Boolean(
    task?.completed ||
    task?.failed ||
    ['completed', 'failed', 'aborted', 'paused'].includes(task?.status)
  )
}
export function taskSucceeded(task) {
  return Boolean(
    (task?.completed || task?.status === 'completed') &&
    !task.failed &&
    task.resultAvailable === true &&
    !task.stages?.some(s => s.status !== 'completed')
  )
}
export function safeTaskState(task) {
  const value = {}
  for (const key of [
    'taskId',
    'status',
    'completed',
    'failed',
    'stage',
    'progress',
    'resultAvailable',
    'canRetry',
  ])
    if (task[key] !== undefined) value[key] = task[key]
  if (Array.isArray(task.stages))
    value.stages = task.stages.map(s => ({ stage: s.stage, status: s.status }))
  return value
}

export function connectBackground(api, { onDisconnect, onTrace } = {}) {
  let closed = false
  const traceId = onTrace ? crypto.randomUUID() : undefined
  const receiveTrace = (message, sender) => {
    if (
      !closed &&
      sender.id === api.runtime.id &&
      message?.channel === CONNECTION_TRACE_CHANNEL &&
      message.traceId === traceId
    )
      onTrace(message.step, message.result)
  }
  if (onTrace) api.runtime.onMessage.addListener(receiveTrace)
  return {
    close() {
      if (!closed && onTrace) api.runtime.onMessage.removeListener(receiveTrace)
      closed = true
    },
    async call(method, params = {}) {
      if (closed) throw new Error('nativeFailed')
      let response
      const diagnose = onTrace && CONNECTION_PROBE_METHODS.has(method)
      try {
        if (diagnose) onTrace(`popup.send.${method}`, 'started')
        response = await api.runtime.sendMessage({
          channel: NATIVE_CHANNEL,
          method,
          params,
          ...(diagnose ? { traceId } : {}),
        })
        if (diagnose)
          onTrace(`popup.receive.${method}`, response?.ok ? 'ok' : 'failed')
      } catch {
        if (diagnose) onTrace(`popup.receive.${method}`, 'failed')
        onDisconnect?.()
        throw new Error('nativeFailed')
      }
      if (!response?.ok) {
        const error = new Error(response?.error?.message || 'nativeFailed')
        error.code = response?.error?.code
        error.diagnostic = response?.error?.diagnostic
        throw error
      }
      return response.data
    },
  }
}

export function pageFailureKey(error) {
  const codes = {
    ACTIVATION_REQUIRED: 'pageActivationRequired',
    MODEL_REQUIRED: 'pageModelRequired',
    WORKSPACE_REQUIRED: 'pageWorkspaceRequired',
    PAID_AUTHORIZATION_REQUIRED: 'pageSetupRequired',
    REQUEST_CONFLICT: 'pageRequestConflict',
    PROTOCOL_VERSION: 'upgrade',
  }
  const messages = {
    chooseWorkspace: 'pageWorkspaceRequired',
    pageSetupRequired: 'pageSetupRequired',
    pageUnavailable: 'pageOpenExtension',
    pageQueueFull: 'pageQueueFull',
    pageRequestConflict: 'pageRequestConflict',
    nativeFailed: 'pageNativeUnavailable',
    nativeTimeout: 'pageNativeTimeout',
    upgrade: 'upgrade',
  }
  return codes[error?.code] || messages[error?.message] || 'pageSubmitFailed'
}
