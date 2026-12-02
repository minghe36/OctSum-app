import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useStore } from 'zustand'
import {
  ArrowDownToLine,
  ArrowUpRight,
  Check,
  FileText,
  Folder,
  LoaderCircle,
  Monitor,
  RefreshCw,
  Sparkles,
  Video,
} from 'lucide-react'
import { Button } from '@app/ui'
import { i18n } from './common'
import { browserApi } from './browser-api'
import { platformForUrl } from './cookies'
import platforms from '../../../packages/shared/src/video-platforms.json' with { type: 'json' }
import { popupStore, isExtensionTaskActive } from './store/popup-store'
import {
  localizedTaskError,
  shouldShowTask,
  hasCompletedTask,
  needsDownloadSignInHelp,
  youtubeAuthError,
} from './presentation'
const t = k => i18n.t(`extension.${k}`)
const message = value => (i18n.exists(`extension.${value}`) ? t(value) : value)
function ConnectionReport({ message, trace }) {
  const [copyResult, setCopyResult] = useState('')
  const { version, name } = browserApi.runtime.getManifest()
  const browser = navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] ?? 'Chromium'
  const report = [
    `${name} · ${version} · ${browser} · ${navigator.platform}`,
    message,
    ...trace.map(({ ms, step, result }) => `+${ms} ms  ${step}  ${result}`),
  ].join('\n')
  return (
    <section className="space-y-2 rounded-md bg-muted p-3">
      <p className="text-xs text-muted-foreground">
        {t('connectionDebugHelp')}
      </p>
      <Button
        variant="outline"
        size="sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(report)
            setCopyResult('connectionDebugCopied')
          } catch {
            setCopyResult('connectionDebugCopyFailed')
          }
        }}
      >
        {t('connectionDebugCopy')}
      </Button>
      {copyResult && (
        <p role="status" className="text-xs">
          {t(copyResult)}
        </p>
      )}
    </section>
  )
}
function Connection({ status, reason }) {
  const connecting = status === 'connecting'
  return (
    <section className="rounded-md bg-muted p-5 space-y-4" aria-live="polite">
      <div className="flex size-10 items-center justify-center rounded-md bg-background text-primary">
        {connecting ? (
          <LoaderCircle className="size-5 animate-spin" />
        ) : (
          <Monitor className="size-5" />
        )}
      </div>
      <div className="space-y-2">
        <h2 className="font-semibold">
          {t(connecting ? 'connectingTitle' : 'connectTitle')}
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t(
            connecting
              ? 'connectingDescription'
              : reason === 'upgrade'
                ? 'upgrade'
                : reason === 'nativeTimeout'
                  ? 'connectionTimedOut'
                  : 'connectDescription'
          )}
        </p>
      </div>
      {!connecting && (
        <div className="flex gap-2">
          <Button
            className="flex-1"
            onClick={() => popupStore.getState().openClient()}
          >
            <Monitor />
            {t('openClient')}
          </Button>
          <Button
            variant="outline"
            onClick={() => popupStore.getState().initialize()}
          >
            <RefreshCw />
            {t('reconnect')}
          </Button>
        </div>
      )}
    </section>
  )
}
function Task({ task, busy, opening }) {
  if (!task) return null
  const status = task.status || 'pending'
  const completed = task.completed || status === 'completed'
  const terminal = completed || ['failed', 'aborted', 'paused'].includes(status)
  const progress =
    typeof task.progress === 'number'
      ? Math.round(Math.min(1, Math.max(0, task.progress)) * 100)
      : null
  return (
    <section className="rounded-md bg-muted p-4 space-y-3" aria-live="polite">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-medium text-muted-foreground">
          {t('recentTask')}
        </h2>
        <span className="text-xs">{message(status)}</span>
      </div>
      <div className="flex items-center gap-2 text-sm font-medium">
        {completed ? (
          <Check className="size-4 text-success" />
        ) : !terminal ? (
          <LoaderCircle className="size-4 animate-spin text-primary" />
        ) : (
          <FileText className="size-4" />
        )}
        <span>
          {completed ? t('taskReady') : message(task.stage || 'pending')}
        </span>
        {!terminal && progress !== null && (
          <span className="ms-auto text-xs tabular-nums">{progress}%</span>
        )}
      </div>
      {!terminal &&
        task.progressDetail?.completed != null &&
        ['generating', 'translating'].includes(task.progressDetail.stage) && (
          <p className="text-xs text-muted-foreground">
            {i18n.t('taskQueue.progress.received', {
              count: task.progressDetail.completed,
            })}
          </p>
        )}
      {!terminal && progress !== null && (
        <div
          role="progressbar"
          aria-label={t('taskProgress')}
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-1.5 overflow-hidden rounded-md bg-background"
        >
          <div
            className="h-full bg-primary transition-all"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
      {task.result?.relativePath && (
        <p
          className="truncate text-xs text-muted-foreground"
          title={task.result.relativePath}
        >
          {task.result.relativePath.split('/').at(-1)}
        </p>
      )}
      {task.error && (
        <p className="break-words text-xs text-destructive">
          {localizedTaskError(task.error, key => i18n.t(key))}
        </p>
      )}
      {needsDownloadSignInHelp(task) && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer text-primary">
            {i18n.t('downloadAuthHelp.action')}
          </summary>
          <p className="mt-2 leading-relaxed">
            {t(
              youtubeAuthError(task.error)
                ? 'downloadAuthHelpYoutube'
                : 'downloadAuthHelp'
            )}
          </p>
        </details>
      )}
      <div className="flex gap-2">
        {(task.result?.relativePath ||
          task.error === 'XIAOYUZHOU_LOGIN_REQUIRED') && (
          <Button
            className="flex-1"
            size="sm"
            variant={completed ? 'default' : 'outline'}
            disabled={busy || opening}
            onClick={() => popupStore.getState().operate('app.open')}
          >
            {task.error === 'XIAOYUZHOU_LOGIN_REQUIRED'
              ? i18n.t('xiaoyuzhouLogin.openSettings')
              : t('open')}
            {opening ? (
              <LoaderCircle className="animate-spin" />
            ) : (
              <ArrowUpRight />
            )}
          </Button>
        )}
        {task.canRetry === true ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => popupStore.getState().operate('task.retry')}
          >
            <RefreshCw />
            {t('retry')}
          </Button>
        ) : (
          !terminal && (
            <Button
              className="ms-auto"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => popupStore.getState().operate('task.cancel')}
            >
              {t('cancel')}
            </Button>
          )
        )}
      </div>
    </section>
  )
}
export function Popup() {
  const status = useStore(popupStore, s => s.status),
    workspace = useStore(popupStore, s => s.workspace)
  const tab = useStore(popupStore, s => s.tab),
    task = useStore(popupStore, s => s.task),
    busy = useStore(popupStore, s => s.busy)
  const authorized = useStore(popupStore, s => s.authorized)
  const authorizing = useStore(popupStore, s => s.authorizing)
  const permissionsChecked = useStore(popupStore, s => s.permissionsChecked)
  const permissionError = useStore(popupStore, s => s.permissionError)
  const opening = useStore(popupStore, s => s.opening)
  const youtubeConnecting = useStore(popupStore, s => s.youtubeConnecting)
  const youtubeConnected = useStore(popupStore, s => s.youtubeConnected)
  const error = useStore(popupStore, s => s.error),
    connectionError = useStore(popupStore, s => s.connectionError)
  const connectionStage = useStore(popupStore, s => s.connectionStage)
  const connectionDiagnostic = useStore(popupStore, s => s.connectionDiagnostic)
  const connectionTrace = useStore(popupStore, s => s.connectionTrace)
  const debugMessage =
    status === 'disconnected' && connectionStage
      ? [
          t('connectionDebugTitle'),
          `${t('connectionDebugStage')} · ${connectionStage}`,
          `${t('connectionDebugResult')} · ${
            connectionDiagnostic ||
            ([
              'nativeFailed',
              'nativeTimeout',
              'upgrade',
              'pageUnavailable',
            ].includes(connectionError)
              ? connectionError
              : 'request_failed')
          }`,
        ].join('\n')
      : ''
  const video = useStore(popupStore, s => s.video)
  const platform = platformForUrl(tab?.url),
    supported = Boolean(video)
  const taskActive = isExtensionTaskActive(task)
  const controlsDisabled = busy || taskActive
  useEffect(() => {
    void popupStore.getState().initialize()
    return () => popupStore.getState().dispose()
  }, [])
  useEffect(() => {
    if (!taskActive || status !== 'ready') return
    let stopped = false
    let timer
    async function poll() {
      await popupStore.getState().refreshTask()
      if (!stopped) timer = setTimeout(poll, 2000)
    }
    void poll()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [task?.taskId, status, taskActive])
  return (
    <main className="w-full p-4 space-y-4 text-foreground">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <img src="icons/app.png" alt="" className="size-9 shrink-0" />
          <div>
            <h1 className="text-sm font-semibold">
              {i18n.t('cli.productName')}
            </h1>
            <p className="text-[11px] text-muted-foreground">OctSum</p>
          </div>
        </div>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {status === 'ready' ? (
            <Check className="size-3.5 text-success" />
          ) : status === 'connecting' ? (
            <LoaderCircle className="size-3.5 animate-spin" />
          ) : (
            <Monitor className="size-3.5" />
          )}
          {t(
            status === 'ready'
              ? 'connected'
              : status === 'connecting'
                ? 'connecting'
                : 'notConnected'
          )}
        </span>
      </header>
      {permissionsChecked && !authorized && (
        <Button
          variant="outline"
          className="w-full"
          disabled={authorizing}
          onClick={() => popupStore.getState().authorize()}
        >
          {authorizing && <LoaderCircle className="animate-spin" />}
          {t('authorizeAndContinue')}
        </Button>
      )}
      {permissionError && (
        <p role="alert" className="text-xs text-destructive">
          {t(permissionError)}
        </p>
      )}
      <section className="flex items-start gap-3 rounded-md bg-muted p-3.5">
        <Video className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] text-muted-foreground">
            {supported
              ? `${i18n.t(platforms.find(p => p.id === video.platform)?.labelKey ?? video.platform)} · ${t('currentVideo')}`
              : t('currentPage')}
          </p>
          <h2 className="line-clamp-2 break-words text-xs font-medium leading-relaxed">
            {supported ? tab?.title || t('untitledVideo') : t('chooseVideo')}
          </h2>
        </div>
      </section>
      {status === 'ready' && shouldShowTask(task, workspace) && (
        <Task task={task} busy={busy} opening={opening} />
      )}
      {debugMessage && (
        <ConnectionReport message={debugMessage} trace={connectionTrace} />
      )}
      {status !== 'ready' ? (
        <Connection status={status} reason={connectionError} />
      ) : !workspace ? (
        <section className="rounded-md bg-muted p-5 space-y-3">
          <Folder className="size-6 text-primary" />
          <h2 className="font-semibold">{t('noWorkspace')}</h2>
          <p className="text-sm text-muted-foreground">
            {t('createWorkspace')}
          </p>
          <div className="flex gap-2">
            <Button onClick={() => popupStore.getState().openClient()}>
              {t('openClient')}
            </Button>
            <Button
              variant="outline"
              onClick={() => popupStore.getState().initialize()}
            >
              {t('reconnect')}
            </Button>
          </div>
        </section>
      ) : (
        supported &&
        !hasCompletedTask(task, workspace) && (
          <Button
            className="h-10 w-full"
            disabled={controlsDisabled || !workspace}
            onClick={() =>
              popupStore.getState().submit({ action: 'summarize' })
            }
          >
            {busy ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
            {t(busy ? 'submitting' : 'start_summarize')}
          </Button>
        )
      )}
      {error && (
        <p
          role="alert"
          className="break-words text-xs leading-relaxed text-destructive"
        >
          {message(error)}
        </p>
      )}
      {platform === 'youtube.com' &&
        status === 'ready' &&
        (!youtubeConnected || youtubeAuthError(task?.error)) && (
          <div className="flex justify-center">
            <Button
              className="text-xs"
              disabled={youtubeConnecting}
              onClick={() => popupStore.getState().connectYoutube()}
            >
              {t(
                youtubeConnecting
                  ? 'connecting'
                  : youtubeConnected && !youtubeAuthError(task?.error)
                    ? 'youtubeConnected'
                    : 'connectYoutube'
              )}
            </Button>
          </div>
        )}
      <footer className="flex items-center justify-between border-t pt-3">
        <Button
          className="h-8 px-0 text-xs text-muted-foreground"
          variant="link"
          disabled={!platform}
          onClick={() => popupStore.getState().exportCookies()}
        >
          <ArrowDownToLine className="size-3.5" />
          {t('exportCookies')}
        </Button>
        <a
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
          href="https://www.octsum.com"
          target="_blank"
          rel="noreferrer"
        >
          {t('website')}
          <ArrowUpRight className="size-3" />
        </a>
      </footer>
    </main>
  )
}
createRoot(document.getElementById('root')).render(<Popup />)
