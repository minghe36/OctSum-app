import { createNotification } from './browser-api.js'
import { createTaskTracker } from './task-tracker.js'
import { refreshYoutubeCookies, youtubeLoginCookie } from './cookies.js'
import {
  videoPage,
  pagePlatform,
  PAGE_BUTTON_PLATFORMS,
  PAGE_CHANNEL,
  NATIVE_CHANNEL,
  taskStopped,
  pageFailureKey,
} from './page-task.js'

const ALARM = 'octsum-task-check'
const SETTINGS_TTL = 5000
const METHODS = new Set([
  'hello',
  'workspace.list',
  'video.inspect',
  'extension.settings',
  'task.submit',
  'task.info',
  'task.result',
  'app.open',
  'task.cancel',
  'task.retry',
  'youtube.cookies.import',
  'youtube.cookies.status',
])
const absolute = value =>
  typeof value === 'string' &&
  value.length <= 4096 &&
  !value.includes('\0') &&
  (/^\//.test(value) ||
    /^[a-z]:[\\/]/i.test(value) ||
    /^\\\\[^\\]+\\[^\\]+/.test(value))

export function createBackgroundService({
  api,
  connectNative,
  t,
  schedule = setTimeout,
  unschedule = clearTimeout,
  now = Date.now,
}) {
  let idleTimer,
    nativeCalls = 0,
    failures = 0,
    scriptQueue = Promise.resolve()
  let connection,
    timer,
    refreshTimer,
    checking,
    stopped = false
  let settingsCache = { value: null, at: 0 }
  // The client owns every setting; the extension only mirrors them.
  const normalizeSettings = value => {
    if (
      !value ||
      typeof value.workspace !== 'string' ||
      typeof value.pageButtonEnabled !== 'boolean' ||
      typeof value.notifications !== 'boolean' ||
      typeof value.allowPaid !== 'boolean' ||
      !['auto', 'local', 'remote'].includes(value.transcription)
    )
      return null
    return {
      workspace: value.workspace,
      transcription: value.transcription,
      pageButtonEnabled: value.pageButtonEnabled,
      notifications: value.notifications,
      allowPaid: value.allowPaid,
    }
  }
  const settings = async () => {
    if (settingsCache.value && now() - settingsCache.at < SETTINGS_TTL)
      return settingsCache.value
    let value = null
    try {
      value = normalizeSettings(await call('extension.settings'))
    } catch {
      value = null
    }
    settingsCache = { value, at: now() }
    return value
  }
  const call = async (method, params, trace) => {
    if (idleTimer) unschedule(idleTimer)
    idleTimer = undefined
    if (!connection) {
      trace?.('background.native_port', 'opening')
      let next
      next = connectNative(api, {
        onDisconnect: () => {
          if (connection === next) connection = undefined
        },
      })
      connection = next
      trace?.('background.native_port', 'opened')
    } else {
      trace?.('background.native_port', 'reused')
    }
    nativeCalls++
    try {
      const value = await connection.call(method, params, trace)
      failures = 0
      return value
    } catch (error) {
      if (!error.code) failures++
      throw error
    } finally {
      nativeCalls--
    }
  }
  const release = () => {
    const previous = connection
    connection = undefined
    previous?.close()
  }
  const releaseWhenIdle = () => {
    if (idleTimer) unschedule(idleTimer)
    idleTimer = schedule(() => {
      idleTimer = undefined
      if (nativeCalls) releaseWhenIdle()
      else release()
    }, 2000)
  }
  const tracker = createTaskTracker({
    storage: api.storage.local,
    call,
    notify: async (record, success) => {
      if (!(await api.permissions.contains({ permissions: ['notifications'] })))
        return false
      await createNotification(
        api,
        'octsum-task:' + record.params.requestId + ':' + record.attempt,
        {
          type: 'basic',
          iconUrl: api.runtime.getURL('icons/app.png'),
          title: t(
            success
              ? 'pageCompleted'
              : record.latest.completed
                ? 'pageResultCheck'
                : 'pageFailed'
          ),
          message: record.title || t('pageNotificationBody'),
        }
      )
      return true
    },
  })
  let cookieChanges
  const cookieChanged = ({ cookie }) => {
    if (stopped || !youtubeLoginCookie(cookie)) return
    if (refreshTimer) unschedule(refreshTimer)
    refreshTimer = schedule(() => {
      refreshTimer = undefined
      refreshYoutubeCookies(api, { call }).catch(() => {
        /* An absent host must not disturb task tracking. */
      })
    }, 5000)
  }
  // Optional APIs can be absent before consent. Keep native RPC available and
  // bind synchronously on startup or when the permission becomes available.
  function bindCookieChanges() {
    const event = api.cookies?.onChanged
    if (stopped || event === cookieChanges) return
    cookieChanges?.removeListener(cookieChanged)
    cookieChanges = event
    cookieChanges?.addListener(cookieChanged)
  }
  bindCookieChanges()
  async function recover() {
    if (stopped) return
    if (checking) return checking
    checking = (async () => {
      try {
        const active = await tracker.poll()
        if (active) {
          await api.alarms.create(ALARM, { periodInMinutes: 1 })
          if (!timer)
            timer = schedule(
              () => {
                timer = undefined
                void recover()
              },
              Math.min(60000, 5000 * 2 ** Math.min(failures, 4))
            )
        } else {
          if (timer) unschedule(timer)
          timer = undefined
          await api.alarms.clear(ALARM)
          releaseWhenIdle()
        }
      } catch {
        // Storage/host failures are recoverable. Never discard pending identities.
        await Promise.resolve(
          api.alarms.create(ALARM, { periodInMinutes: 1 })
        ).catch(() => {
          /* Keep later settings and permission synchronizations available. */
        })
        releaseWhenIdle()
      } finally {
        checking = undefined
      }
    })()
    return checking
  }
  async function trackSubmit(params, title) {
    if (!absolute(params.workspace)) throw new Error('chooseWorkspace')
    const video = await call('video.inspect', { url: params.url })
    if (!video?.url) throw new Error('unsupported')
    const config = await settings()
    const canonical = { ...params, url: video.url }
    await api.alarms.create(ALARM, { periodInMinutes: 1 })
    try {
      return await tracker.submit(canonical, {
        identity: video.identity || videoPage(video.url)?.identity || video.url,
        title,
        notify: config?.notifications === true,
      })
    } finally {
      void recover()
    }
  }
  function synchronizeScripts() {
    const result = scriptQueue.then(syncScripts)
    scriptQueue = result.catch(() => {
      /* Keep later settings and permission synchronizations available. */
    })
    return result
  }
  async function syncScripts() {
    const config = await settings()
    const registered = await api.scripting.getRegisteredContentScripts({
      ids: PAGE_BUTTON_PLATFORMS.map(platform => platform.scriptId),
    })
    let failure
    for (const platform of PAGE_BUTTON_PLATFORMS) {
      try {
        const enabled =
          config?.pageButtonEnabled === true &&
          (await api.permissions.contains({ origins: platform.origins }))
        const exists = registered.some(
          script => script.id === platform.scriptId
        )
        if (enabled && !exists)
          await api.scripting.registerContentScripts([
            {
              id: platform.scriptId,
              matches: platform.matches,
              js: [platform.script],
              runAt: 'document_idle',
              allFrames: false,
            },
          ])
        if (!enabled && exists)
          await api.scripting.unregisterContentScripts({
            ids: [platform.scriptId],
          })
        const tabs = await api.tabs
          .query({ url: platform.matches })
          .catch(() => [])
        for (const tab of tabs)
          if (tab.id && !tab.incognito) {
            if (enabled)
              await api.scripting
                .executeScript({
                  target: { tabId: tab.id },
                  files: [platform.script],
                })
                .catch(() => undefined)
            else
              await api.tabs
                .sendMessage(tab.id, {
                  channel: PAGE_CHANNEL,
                  method: 'remove',
                })
                .catch(() => undefined)
          }
      } catch (error) {
        failure ??= error
      }
    }
    if (failure) throw failure
  }

  const privileged = sender => {
    if (sender.id !== api.runtime.id || !sender.url) return false
    try {
      const url = new URL(sender.url)
      url.search = ''
      url.hash = ''
      return ['popup.html', 'cookies.html'].some(
        name => url.href === api.runtime.getURL(name)
      )
    } catch {
      return false
    }
  }
  async function handle(message, sender, trace) {
    if (sender.id !== api.runtime.id) throw new Error('pageUnavailable')
    if (message.channel === NATIVE_CHANNEL) {
      if (!privileged(sender) || !METHODS.has(message.method))
        throw new Error('pageUnavailable')
      trace?.(`background.receive.${message.method}`, 'ok')
      const params = message.params || {}
      if (message.method === 'task.submit') return trackSubmit(params)
      const result = await call(message.method, params, trace)
      if (message.method === 'task.retry') {
        await tracker.resume(params.workspace, params.taskId)
        void recover()
      }
      void recover()
      return result
    }
    if (message.channel !== PAGE_CHANNEL) throw new Error('pageUnavailable')
    const sourcePlatform = pagePlatform(sender.url)
    if (
      !sender.tab?.id ||
      sender.frameId !== 0 ||
      sender.tab.incognito ||
      !sourcePlatform
    )
      throw new Error('pageUnavailable')
    const tab = await api.tabs.get(sender.tab.id)
    const video = videoPage(tab.url)
    if (!video || tab.incognito || sourcePlatform.id !== video.platform)
      throw new Error('pageUnavailable')
    const config = await settings()
    if (
      config?.pageButtonEnabled !== true ||
      !(await api.permissions.contains({
        origins: sourcePlatform.origins,
      }))
    )
      return { enabled: false }
    const record = await tracker.pageState(config.workspace, video.identity)
    if (message.method === 'status')
      return {
        enabled: true,
        task:
          record && (record.taskId || !taskStopped(record.latest))
            ? record.latest
            : null,
      }
    if (
      message.method !== 'start' ||
      videoPage(message.url)?.identity !== video.identity
    )
      throw new Error('pageUnavailable')
    if (!config.allowPaid || !absolute(config.workspace))
      throw new Error('pageSetupRequired')
    if (record?.taskId && taskStopped(record.latest)) {
      try {
        await call('app.open', {
          workspace: record.params.workspace,
          taskId: record.taskId,
        })
      } catch {
        await api.tabs.create({ url: 'octsum://open' })
      }
      return { enabled: true, task: record.latest, opened: true }
    }
    try {
      const spaces = await call('workspace.list')
      if (!spaces.some(space => space.localPath === config.workspace))
        throw new Error('chooseWorkspace')
      await trackSubmit(
        {
          workspace: config.workspace,
          url: video.url,
          action: 'summarize',
          transcription: config.transcription,
          allowPaid: true,
        },
        tab.title
      )
      const current = await tracker.pageState(config.workspace, video.identity)
      if (current?.taskId)
        await api.storage.local
          .set({
            task: {
              taskId: current.taskId,
              workspace: config.workspace,
              sourceUrl: video.url,
              ...current.latest,
            },
            workspace: config.workspace,
          })
          .catch(() => {
            /* Keep later settings and permission synchronizations available. */
          })
      await api.storage.local
        .set({ octsumPageError: '' })
        .catch(() => undefined)
      return { enabled: true, task: current?.latest || null }
    } catch (error) {
      await api.storage.local
        .set({ octsumPageError: pageFailureKey(error) })
        .catch(() => undefined)
      throw error
    }
  }
  return {
    handle,
    bindCookieChanges,
    recover,
    synchronizeScripts,
    async notificationClicked(id) {
      if (!id.startsWith('octsum-task:')) return
      const requestId = id.split(':')[1]
      const saved =
        (await api.storage.local.get('octsumTrackedTasks'))
          .octsumTrackedTasks || []
      const record = saved.find(
        r => r.params.requestId === requestId && r.taskId
      )
      if (!record) return
      try {
        await call('app.open', {
          workspace: record.params.workspace,
          taskId: record.taskId,
        })
      } catch {
        await api.tabs.create({ url: 'octsum://open' })
      } finally {
        void recover()
      }
    },
    stop() {
      stopped = true
      cookieChanges?.removeListener(cookieChanged)
      cookieChanges = undefined
      if (timer) unschedule(timer)
      if (idleTimer) unschedule(idleTimer)
      if (refreshTimer) unschedule(refreshTimer)
      release()
    },
  }
}
