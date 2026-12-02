import platforms from '../../../packages/shared/src/video-platforms.json' with { type: 'json' }

// Chrome getAll omits CHIPS cookies unless partitionKey is given; YouTube keeps
// its primary login suite partitioned under the same site.
async function storeCookies(api, domain, storeId) {
  const base = {
    domain,
    storeId,
    ...(api.runtime?.getBrowserInfo ? { firstPartyDomain: '' } : {}),
  }
  const unpartitioned = await api.cookies.getAll(base)
  let partitioned = []
  try {
    partitioned = await api.cookies.getAll({
      ...base,
      partitionKey: { topLevelSite: `https://${domain}` },
    })
  } catch {
    partitioned = []
  }
  const key = c => `${c.domain}\t${c.path}\t${c.name}`
  const seen = new Set(unpartitioned.map(key))
  return [
    ...unpartitioned,
    ...partitioned.filter(c => !seen.has(key(c))),
  ]
}

export async function connectYoutubeCookies(
  api,
  tabId,
  connection,
  userAgent = globalThis.navigator?.userAgent ?? ''
) {
  const allowed = await api.permissions.request({
    permissions: ['cookies'],
    origins: ['https://*.youtube.com/*'],
    ...(api.runtime?.getBrowserInfo
      ? { data_collection: ['authenticationInfo'] }
      : {}),
  })
  if (!allowed) throw new Error('permissionDenied')
  const tab = await api.tabs.get(tabId)
  if (tab.incognito || platformForUrl(tab.url) !== 'youtube.com')
    throw new Error('unsupported')
  const hello = await connection.call('hello')
  if (!hello?.capabilities?.includes('youtube.cookies.import'))
    throw new Error('upgrade')
  const stores = await api.cookies.getAllCookieStores()
  const store = stores.find(s => s.tabIds.includes(tabId))
  if (!store) throw new Error('storeDenied')
  const cookies = await storeCookies(api, 'youtube.com', store.id)
  const text = netscapeCookies(cookies, 'youtube.com', store.id)
  if (!text) throw new Error('emptyCookies')
  const result = await connection.call('youtube.cookies.import', {
    browser: browserKind(api, userAgent),
    text,
  })
  if (!result?.connected) throw new Error('nativeFailed')
}

function browserKind(api, userAgent) {
  return api.runtime?.getBrowserInfo
    ? 'firefox'
    : /Edg\//.test(userAgent)
      ? 'edge'
      : 'chrome'
}

const LOGIN_COOKIES = new Set([
  'LOGIN_INFO',
  'SID',
  'SSID',
  'HSID',
  'SAPISID',
  'APISID',
  'SIDCC',
  '__Secure-1PAPISID',
  '__Secure-3PAPISID',
  '__Secure-1PSID',
  '__Secure-3PSID',
  '__Secure-1PSIDTS',
  '__Secure-3PSIDTS',
  '__Secure-1PSIDCC',
  '__Secure-3PSIDCC',
])

export function youtubeLoginCookie(cookie) {
  if (!LOGIN_COOKIES.has(cookie.name)) return false
  const host = cookie.domain.replace(/^\./, '')
  if (host !== 'youtube.com' && !host.endsWith('.youtube.com')) return false
  return partitionAllowed(cookie, 'youtube.com')
}

// YouTube rotates login cookies while the browser keeps browsing; refresh the
// saved snapshot silently so later syncs do not present a stale session.
export async function refreshYoutubeCookies(
  api,
  connection,
  userAgent = globalThis.navigator?.userAgent ?? ''
) {
  const allowed = await api.permissions.contains({
    permissions: ['cookies'],
    origins: ['https://*.youtube.com/*'],
  })
  if (!allowed) return false
  const stores = await api.cookies.getAllCookieStores()
  const store = stores.find(s => s.id === '0') || stores[0]
  if (!store) return false
  const cookies = await storeCookies(api, 'youtube.com', store.id)
  const text = netscapeCookies(cookies, 'youtube.com', store.id)
  if (!text) return false
  const result = await connection.call('youtube.cookies.import', {
    browser: browserKind(api, userAgent),
    text,
  })
  return result?.connected === true
}

export function cookieExportPermissions(api, domain) {
  return {
    permissions: ['cookies', 'downloads'],
    origins: [`https://*.${domain}/*`],
    ...(api.runtime?.getBrowserInfo
      ? { data_collection: ['authenticationInfo'] }
      : {}),
  }
}

export function platformForUrl(raw) {
  try {
    const u = new globalThis.URL(raw)
    if (!['https:', 'http:'].includes(u.protocol)) return null
    return (
      platforms.find(
        p =>
          p.cookieDomain &&
          p.domains.some(
            domain => u.hostname === domain || u.hostname.endsWith(`.${domain}`)
          )
      )?.cookieDomain ?? null
    )
  } catch {
    return null
  }
}
// CHIPS partitions scoped to the export domain stay in scope; cross-site ones must not leak.
export function partitionAllowed(c, domain) {
  if (!c.partitionKey) return true
  const site = c.partitionKey.topLevelSite
  if (typeof site !== 'string') return false
  try {
    const host = new globalThis.URL(site).hostname
    return host === domain || host.endsWith(`.${domain}`)
  } catch {
    return false
  }
}
export function netscapeCookies(
  cookies,
  domain,
  storeId,
  now = Date.now() / 1000
) {
  const lines = []
  for (const c of cookies) {
    const host = c.domain.replace(/^\./, '')
    if (
      c.storeId !== storeId ||
      !partitionAllowed(c, domain) ||
      c.firstPartyDomain ||
      !(host === domain || host.endsWith(`.${domain}`)) ||
      (!c.session &&
        (!Number.isFinite(c.expirationDate) || c.expirationDate <= now))
    )
      continue
    if (
      [c.domain, c.path, c.name, c.value].some(
        v => typeof v !== 'string' || /[\r\n\t\0]/.test(v)
      )
    )
      throw new Error('invalidCookie')
    const cookieDomain = c.hostOnly ? host : `.${host}`
    lines.push(
      [
        `${c.httpOnly ? '#HttpOnly_' : ''}${cookieDomain}`,
        c.hostOnly ? 'FALSE' : 'TRUE',
        c.path,
        c.secure ? 'TRUE' : 'FALSE',
        c.session ? 0 : Math.floor(c.expirationDate),
        c.name,
        c.value,
      ].join('\t')
    )
  }
  return lines.length
    ? `# Netscape HTTP Cookie File\n${lines.join('\n')}\n`
    : null
}
// Subscribe before initiating the save; completion may race the download promise.
export async function saveCookies(api, text, filename, urls = globalThis.URL) {
  const blob = urls.createObjectURL(
    new globalThis.Blob([text], { type: 'text/plain;charset=utf-8' })
  )
  let id, resolveDone
  const early = new Map()
  const done = new Promise(resolve => {
    resolveDone = resolve
  })
  const listener = delta => {
    const state = delta.state?.current
    if (!['complete', 'interrupted'].includes(state)) return
    if (id === delta.id) resolveDone(state)
    else early.set(delta.id, state)
  }
  api.downloads.onChanged.addListener(listener)
  try {
    try {
      id = await api.downloads.download({
        url: blob,
        filename,
        saveAs: true,
        conflictAction: 'uniquify',
      })
    } catch (error) {
      if (/cancel/i.test(String(error))) return 'cancelled'
      throw new Error('saveFailed')
    }
    if (!Number.isInteger(id) || id < 0) return 'cancelled'
    if (early.has(id)) resolveDone(early.get(id))
    const [item] = await api.downloads.search({ id })
    if (['complete', 'interrupted'].includes(item?.state))
      resolveDone(item.state)
    if ((await done) === 'complete') return 'saved'
    const [failed] = await api.downloads.search({ id })
    if (failed?.error === 'USER_CANCELED') return 'cancelled'
    throw new Error('saveFailed')
  } finally {
    api.downloads.onChanged.removeListener(listener)
    urls.revokeObjectURL(blob)
  }
}
export async function exportCurrentCookies(api, tabId) {
  const tab = await api.tabs.get(tabId),
    domain = platformForUrl(tab.url)
  if (!domain) throw new Error('unsupported')
  const stores = await api.cookies.getAllCookieStores()
  const store = stores.find(s => s.tabIds.includes(tabId))
  if (!store) throw new Error('storeDenied')
  const cookies = await storeCookies(api, domain, store.id)
  const text = netscapeCookies(cookies, domain, store.id)
  if (!text) throw new Error('emptyCookies')
  return saveCookies(api, text, `octsum-${domain.split('.')[0]}-cookies.txt`)
}
