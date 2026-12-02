import { safeTaskState, taskStopped, taskSucceeded } from './page-task.js'

const STORAGE_KEY = 'octsumTrackedTasks'
const REJECTED = new Set([
  'INVALID_ARGUMENT',
  'PROTOCOL_VERSION',
  'METHOD_NOT_ALLOWED',
  'TRANSCRIPTION_REQUIRED',
  'INVALID_URL',
  'PAID_AUTHORIZATION_REQUIRED',
  'ACTIVATION_REQUIRED',
  'REQUEST_CONFLICT',
  'WORKSPACE_REQUIRED',
  'MODEL_REQUIRED',
  'VIDEO_DOWNLOAD_DIRECTORY_UNAVAILABLE',
  'VIDEO_DOWNLOAD_DESTINATION_OUTSIDE_WORKSPACE',
])

// One background owner serializes durable changes. A pending request is saved
// before invoking the native queue; a lost reply is recovered with the same ID.
export function createTaskTracker({
  storage,
  call,
  notify,
  uuid = () => crypto.randomUUID(),
  now = () => Date.now(),
}) {
  let queue = Promise.resolve()
  const serial = work => {
    const result = queue.then(async () => {
      const saved = (await storage.get(STORAGE_KEY))[STORAGE_KEY]
      const records = Array.isArray(saved) ? saved : []
      const persist = async () => {
        const active = records.filter(r => !taskStopped(r.latest))
        const ended = records
          .filter(r => !active.includes(r))
          .sort((a, b) => b.updated - a.updated)
          .slice(0, 100)
        await storage.set({ [STORAGE_KEY]: [...active, ...ended] })
      }
      return work(records, persist)
    })
    queue = result.catch(() => {
      /* Keep the durable queue available after a rejected operation. */
    })
    return result
  }
  const attempt = async (record, persist) => {
    try {
      const result = await call('task.submit', record.params)
      if (!result?.taskId) throw new Error('nativeFailed')
      record.taskId = result.taskId
      record.latest = {
        taskId: result.taskId,
        status: 'pending',
        completed: false,
      }
      record.updated = now()
      await persist()
      return { ...result, taskId: record.taskId }
    } catch (error) {
      if (REJECTED.has(error.code)) {
        record.latest = { status: 'failed', failed: true }
        record.notified = true
        record.updated = now()
        await persist()
      }
      throw error
    }
  }
  return {
    submit(
      params,
      { identity = params.url, title = '', notify: shouldNotify = false } = {}
    ) {
      return serial(async (records, persist) => {
        const key = JSON.stringify([params.workspace, identity, params.action])
        const requested =
          params.requestId &&
          records.find(
            r =>
              r.params.requestId === params.requestId &&
              r.params.workspace === params.workspace
          )
        if (
          requested &&
          ['url', 'action', 'transcription', 'allowPaid'].some(
            field => requested.params[field] !== params[field]
          )
        ) {
          const error = new Error('pageRequestConflict')
          error.code = 'REQUEST_CONFLICT'
          throw error
        }
        let record =
          requested ||
          records.find(r => r.key === key && !taskStopped(r.latest))
        if (record?.taskId)
          return { taskId: record.taskId, submitted: true, reused: true }
        if (!record) {
          if (records.filter(r => !taskStopped(r.latest)).length >= 100)
            throw new Error('pageQueueFull')
          record = {
            key,
            params: { ...params, requestId: params.requestId || uuid() },
            title: String(title).slice(0, 160),
            notify: shouldNotify,
            notified: false,
            updated: now(),
            latest: { status: 'pending' },
            attempt: 0,
          }
          records.push(record)
          await persist()
        }
        return attempt(record, persist)
      })
    },
    pageState(workspace, identity) {
      return serial(async records => {
        const key = JSON.stringify([workspace, identity, 'summarize'])
        return (
          records
            .filter(r => r.key === key)
            .sort((a, b) => b.updated - a.updated)[0] || null
        )
      })
    },
    resume(workspace, taskId) {
      return serial(async (records, persist) => {
        for (const record of records.filter(
          r => r.taskId === taskId && r.params.workspace === workspace
        )) {
          record.latest = { taskId, status: 'pending', completed: false }
          record.notified = false
          record.notificationStatus = 'pending'
          record.attempt++
          record.updated = now()
        }
        await persist()
      })
    },
    poll() {
      return serial(async (records, persist) => {
        let hostUnavailable = false
        for (const record of records) {
          try {
            if (
              !hostUnavailable &&
              !record.taskId &&
              !taskStopped(record.latest)
            )
              await attempt(record, persist)
            if (
              !hostUnavailable &&
              record.taskId &&
              !taskStopped(record.latest)
            ) {
              const result = await call('task.info', {
                workspace: record.params.workspace,
                taskId: record.taskId,
              })
              record.latest = safeTaskState(result)
              record.updated = now()
              await persist()
            }
          } catch (error) {
            if (['TASK_NOT_FOUND', 'WORKSPACE_REQUIRED'].includes(error.code)) {
              record.latest = { status: 'failed', failed: true }
              record.updated = now()
              await persist()
            }
            // One unavailable host must not cause a separate timeout per task.
            // Leave all original identities intact for the next recovery round.
            if (!error.code) hostUnavailable = true
            // Other failures keep the original request and task identity.
          }
          if (taskStopped(record.latest) && record.notify && !record.notified) {
            if (
              record.latest.status === 'paused' ||
              record.latest.status === 'aborted'
            ) {
              record.notified = true
              record.notificationStatus = 'cancelled'
            } else {
              try {
                const created = await notify(
                  record,
                  taskSucceeded(record.latest)
                )
                record.notificationStatus =
                  created === false ? 'permission_denied' : 'created'
                record.notified = true
              } catch {
                record.notificationStatus = 'retrying'
                /* Notification failures do not change task results. */
              }
            }
            await persist()
          }
        }
        return records.some(
          r => !taskStopped(r.latest) || (r.notify && !r.notified)
        )
      })
    },
  }
}
