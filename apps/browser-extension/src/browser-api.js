// Firefox's chrome compatibility namespace does not promise Promise return values.
export function getBrowserApi(environment = globalThis) {
  return environment.browser ?? environment.chrome
}

export const browserApi = getBrowserApi()

// Firefox and Chrome's browser namespace are Promise-only. Older Chromium's
// chrome.notifications.create needs a callback even when other APIs use Promises.
export function createNotification(api, id, options) {
  if (api === globalThis.browser || api.runtime.getBrowserInfo)
    return api.notifications.create(id, options)
  return new Promise((resolve, reject) => {
    const result = api.notifications.create(id, options, notificationId => {
      if (api.runtime.lastError) reject(new Error('notificationFailed'))
      else resolve(notificationId)
    })
    result?.then(resolve, reject)
  })
}
