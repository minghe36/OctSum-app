import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Button } from '@app/ui'
import { i18n } from './common'
import {
  cookieExportPermissions,
  exportCurrentCookies,
  platformForUrl,
} from './cookies'
import { browserApi } from './browser-api'
const t = k => i18n.t(`extension.${k}`)
function ExportPage() {
  const [state, setState] = useState(''),
    [busy, setBusy] = useState(false),
    [domain, setDomain] = useState(null)
  const tabId = Number(new URL(location.href).searchParams.get('tab'))
  useEffect(() => {
    browserApi.tabs
      .get(tabId)
      .then(tab => setDomain(platformForUrl(tab.url)))
      .catch(() => setState('storeDenied'))
  }, [tabId])
  async function save() {
    setBusy(true)
    try {
      if (!domain) throw new Error('unsupported')
      const allowed = await browserApi.permissions.request(
        cookieExportPermissions(browserApi, domain)
      )
      if (!allowed) throw new Error('permissionDenied')
      setState(await exportCurrentCookies(browserApi, tabId))
    } catch (e) {
      setState(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="mx-auto max-w-lg p-6 space-y-5 bg-background text-foreground">
      <h1>{t('exportCookies')}</h1>
      <p>{t('cookieWarning')}</p>
      <Button disabled={busy || !domain} onClick={save}>
        {t(busy ? 'saving' : 'chooseLocation')}
      </Button>
      <p role="status">
        {state
          ? t(i18n.exists(`extension.${state}`) ? state : 'saveFailed')
          : ''}
      </p>
    </main>
  )
}
createRoot(document.getElementById('root')).render(<ExportPage />)
