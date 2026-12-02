import { browserApi } from './browser-api.js'
import { connectNative } from './native.js'
import { createBackgroundService } from './background-service.js'
import { extensionText } from './messages.js'
import {
  PAGE_CHANNEL,
  NATIVE_CHANNEL,
  CONNECTION_TRACE_CHANNEL,
  CONNECTION_PROBE_METHODS,
} from './page-task.js'

const t = key => extensionText(browserApi.i18n.getUILanguage(), key)
const service = createBackgroundService({ api: browserApi, connectNative, t })
browserApi.runtime.onMessage.addListener((message, sender, respond) => {
  if (![PAGE_CHANNEL, NATIVE_CHANNEL].includes(message?.channel)) return false
  const trace =
    message.channel === NATIVE_CHANNEL &&
    CONNECTION_PROBE_METHODS.has(message.method) &&
    typeof message.traceId === 'string' &&
    /^[a-f0-9-]{36}$/.test(message.traceId)
      ? async (step, result) => {
          try {
            await browserApi.runtime.sendMessage({
              channel: CONNECTION_TRACE_CHANNEL,
              traceId: message.traceId,
              step,
              result,
            })
          } catch {
            // Closing the popup must not affect a native request.
          }
        }
      : undefined
  void service.handle(message, sender, trace).then(
    data => respond({ ok: true, data }),
    error =>
      respond({
        ok: false,
        error: {
          message: String(error.message || 'nativeFailed').slice(0, 500),
          code: error.code,
          diagnostic: error.diagnostic,
        },
      })
  )
  return true
})
browserApi.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === 'octsum-task-check') void service.recover()
})
let notificationsBound = false
function bindNotifications() {
  if (!notificationsBound && browserApi.notifications?.onClicked) {
    browserApi.notifications.onClicked.addListener(id => {
      void service.notificationClicked(id)
    })
    notificationsBound = true
  }
}
bindNotifications()
browserApi.permissions.onAdded.addListener(() => {
  service.bindCookieChanges()
  bindNotifications()
  void service.synchronizeScripts().catch(() => {
    /* Permissions may change while tabs are closing. */
  })
})
browserApi.permissions.onRemoved.addListener(() => {
  service.bindCookieChanges()
  void service.synchronizeScripts().catch(() => {
    /* Permissions may change while tabs are closing. */
  })
})
const initialize = () => {
  void service.synchronizeScripts().catch(() => {
    /* Permissions may change while tabs are closing. */
  })
  void service.recover()
}
browserApi.runtime.onStartup.addListener(initialize)
browserApi.runtime.onInstalled.addListener(initialize)
initialize()
