import {
  localizedTaskError,
  youtubeAuthError,
} from '../../desktop/src/lib/task-error.ts'

export { localizedTaskError, youtubeAuthError }

export function shouldShowTask(task, workspace) {
  return Boolean(task?.taskId && workspace && task.workspace === workspace)
}

export function hasCompletedTask(task, workspace) {
  return Boolean(
    shouldShowTask(task, workspace) &&
      (task.completed || task.status === 'completed')
  )
}

export function needsDownloadSignInHelp(task) {
  if (task?.status !== 'failed') return false
  return (
    task.stage === 'video_download' ||
    task.error?.startsWith('VIDEO_DOWNLOAD_') === true ||
    task.error === 'XIAOYUZHOU_LOGIN_REQUIRED' ||
    task.stages?.some(
      stage => stage.stage === 'video_download' && stage.status === 'failed'
    ) === true
  )
}
