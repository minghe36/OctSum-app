import test from 'node:test'
import assert from 'node:assert/strict'
import {
  netscapeCookies,
  platformForUrl,
  saveCookies,
  exportCurrentCookies,
  cookieExportPermissions,
  connectYoutubeCookies,
  refreshYoutubeCookies,
  youtubeLoginCookie,
} from '../src/cookies.js'
const cookie = {
  domain: '.youtube.com',
  storeId: '0',
  path: '/',
  name: 'SID',
  value: 'private',
  secure: true,
  httpOnly: true,
  session: true,
  hostOnly: false,
}

test('YouTube connection uses browser permission and native messaging without a file download', async () => {
  const calls = []
  const api = {
    runtime: {},
    permissions: {
      request: async permission => {
        assert.deepEqual(permission, {
          permissions: ['cookies'],
          origins: ['https://*.youtube.com/*'],
        })
        return true
      },
    },
    tabs: {
      get: async () => ({ url: 'https://www.youtube.com/', incognito: false }),
    },
    cookies: {
      getAllCookieStores: async () => [{ id: '0', tabIds: [1] }],
      getAll: async args => {
        if (args.partitionKey) {
          assert.deepEqual(args, {
            domain: 'youtube.com',
            storeId: '0',
            partitionKey: { topLevelSite: 'https://youtube.com' },
          })
          return [
            {
              ...cookie,
              name: 'SIDPART',
              partitionKey: { topLevelSite: 'https://youtube.com' },
            },
          ]
        }
        assert.deepEqual(args, { domain: 'youtube.com', storeId: '0' })
        return [
          cookie,
          { ...cookie, domain: '.google.com' },
          { ...cookie, storeId: 'other' },
        ]
      },
    },
  }
  const connection = {
    call: async (method, params) => {
      calls.push({ method, params })
      return method === 'hello'
        ? { capabilities: ['youtube.cookies.import'] }
        : { connected: true }
    },
  }
  await connectYoutubeCookies(api, 1, connection, 'Chrome/157.0')
  assert.equal(calls[1].method, 'youtube.cookies.import')
  assert.deepEqual(calls[1].params, {
    browser: 'chrome',
    text: '# Netscape HTTP Cookie File\n#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tprivate\n#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t0\tSIDPART\tprivate\n',
  })
  api.permissions.request = async () => false
  await assert.rejects(
    connectYoutubeCookies(api, 1, connection),
    /permissionDenied/
  )
  assert.equal(calls.length, 2)
  api.permissions.request = async () => true
  api.tabs.get = async () => ({
    url: 'https://www.youtube.com/',
    incognito: true,
  })
  await assert.rejects(connectYoutubeCookies(api, 1, connection), /unsupported/)
  assert.equal(calls.length, 2)
})

test('YouTube connection requests a host upgrade before accessing Cookie values', async () => {
  const api = {
    runtime: {},
    permissions: { request: async () => true },
    tabs: { get: async () => ({ url: 'https://www.youtube.com/' }) },
    cookies: {
      getAll: () => assert.fail('must not read cookies with an old host'),
    },
  }
  await assert.rejects(
    connectYoutubeCookies(api, 1, {
      call: async () => ({ capabilities: ['video.inspect'] }),
    }),
    /upgrade/
  )
})

test('same-site partitioned login cookies are merged without duplicating unpartitioned names', async () => {
  const imported = []
  const api = {
    runtime: {},
    permissions: { request: async () => true },
    tabs: { get: async () => ({ url: 'https://www.youtube.com/' }) },
    cookies: {
      getAllCookieStores: async () => [{ id: '0', tabIds: [1] }],
      getAll: async query =>
        query.partitionKey
          ? [
              { ...cookie, name: 'SID', value: 'partitioned-live' },
              {
                ...cookie,
                name: 'SAPISID',
                partitionKey: { topLevelSite: 'https://youtube.com' },
              },
            ]
          : [cookie],
    },
  }
  await connectYoutubeCookies(api, 1, {
    call: async (method, params) => {
      if (method === 'hello')
        return { capabilities: ['youtube.cookies.import'] }
      imported.push(params.text)
      return { connected: true }
    },
  })
  assert.equal(
    imported[0],
    '# Netscape HTTP Cookie File\n#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tprivate\n#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\tprivate\n'
  )
})

test('Cookie permission requests add Firefox consent without changing Chromium permissions', () => {
  const common = {
    permissions: ['cookies', 'downloads'],
    origins: ['https://*.youtube.com/*'],
  }
  assert.deepEqual(
    cookieExportPermissions({ runtime: {} }, 'youtube.com'),
    common
  )
  assert.deepEqual(
    cookieExportPermissions(
      { runtime: { getBrowserInfo: () => undefined } },
      'youtube.com'
    ),
    { ...common, data_collection: ['authenticationInfo'] }
  )
})

test('Firefox Cookie export stays in the active container and requests only unisolated cookies', async () => {
  const api = {
    runtime: { getBrowserInfo: async () => ({ name: 'Firefox' }) },
    tabs: {
      get: async () => ({
        url: 'https://www.douyin.com/video/7690150023492832512',
      }),
    },
    cookies: {
      getAllCookieStores: async () => [
        { id: 'firefox-default', tabIds: [9] },
        { id: 'firefox-container-2', tabIds: [3] },
      ],
      getAll: async query => {
        if (query.partitionKey) return []
        assert.deepEqual(query, {
          domain: 'douyin.com',
          storeId: 'firefox-container-2',
          firstPartyDomain: '',
        })
        return [
          { ...cookie, domain: '.douyin.com', storeId: 'firefox-container-2' },
        ]
      },
    },
    downloads: {
      onChanged: {
        addListener() {
          return undefined
        },
        removeListener() {
          return undefined
        },
      },
      download: async options => {
        assert.equal(options.filename, 'octsum-douyin-cookies.txt')
        assert.equal(options.saveAs, true)
        return undefined
      },
    },
  }
  assert.equal(await exportCurrentCookies(api, 3), 'cancelled')
})
test('Netscape flags, expiry and platform/store/partition boundaries', () => {
  const cookies = [
    cookie,
    {
      ...cookie,
      domain: 'youtube.com',
      hostOnly: true,
      name: 'host',
      session: false,
      expirationDate: 2000,
    },
    { ...cookie, storeId: '1' },
    { ...cookie, domain: '.google.com' },
    { ...cookie, domain: '.evilyoutube.com' },
    { ...cookie, name: 'PART', partitionKey: { topLevelSite: 'https://youtube.com' } },
    { ...cookie, name: 'SUBPART', partitionKey: { topLevelSite: 'https://www.youtube.com' } },
    { ...cookie, partitionKey: { topLevelSite: 'https://example.com' } },
    { ...cookie, partitionKey: { topLevelSite: 'not a url' } },
    { ...cookie, partitionKey: {} },
    { ...cookie, firstPartyDomain: 'example.com' },
    { ...cookie, session: false, expirationDate: 900 },
  ]
  const text = netscapeCookies(cookies, 'youtube.com', '0', 1000)
  assert.equal(
    text,
    '# Netscape HTTP Cookie File\n#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tprivate\n#HttpOnly_youtube.com\tFALSE\t/\tTRUE\t2000\thost\tprivate\n#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t0\tPART\tprivate\n#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t0\tSUBPART\tprivate\n'
  )
  assert.equal(netscapeCookies([], 'youtube.com', '0'), null)
  assert.throws(() =>
    netscapeCookies([{ ...cookie, value: 'a\nb' }], 'youtube.com', '0')
  )
  assert.equal(
    platformForUrl('https://youtube.com.evil.com'),
    'youtube.com.evil.com'.endsWith('.youtube.com') ? 'youtube.com' : null
  )
  assert.equal(
    platformForUrl('https://www.bilibili.com/video/BV123'),
    'bilibili.com'
  )
  assert.equal(
    platformForUrl('https://www.douyin.com/video/7681417975366274314'),
    'douyin.com'
  )
  assert.equal(
    platformForUrl(
      'https://www.iesdouyin.com/share/video/7690150023492832512/'
    ),
    'douyin.com'
  )
  assert.equal(platformForUrl('https://douyin.com.evil.test/video/123'), null)
  assert.equal(
    netscapeCookies(
      [
        { ...cookie, domain: '.douyin.com' },
        { ...cookie, domain: '.iesdouyin.com' },
      ],
      'douyin.com',
      '0',
      1000
    ),
    '# Netscape HTTP Cookie File\n#HttpOnly_.douyin.com\tTRUE\t/\tTRUE\t0\tSID\tprivate\n'
  )
})
test('Blob survives until completion, including an early completion event', async () => {
  let listener,
    revoked = false
  const api = {
    downloads: {
      onChanged: {
        addListener(fn) {
          listener = fn
        },
        removeListener() {
          return undefined
        },
      },
      async download(options) {
        assert.equal(options.saveAs, true)
        assert.equal(revoked, false)
        listener({ id: 5, state: { current: 'complete' } })
        return 5
      },
      async search() {
        return [{ state: 'complete' }]
      },
    },
  }
  assert.equal(
    await saveCookies(api, 'secret', 'cookies.txt', {
      createObjectURL: () => 'blob:local',
      revokeObjectURL() {
        revoked = true
      },
    }),
    'saved'
  )
  assert.equal(revoked, true)
})
test('cancel and inaccessible store do not claim success', async () => {
  let revoked = false
  const api = {
    downloads: {
      onChanged: {
        addListener() {
          return undefined
        },
        removeListener() {
          return undefined
        },
      },
      download: async () => {
        throw new Error('User cancelled')
      },
    },
  }
  assert.equal(
    await saveCookies(api, 'secret', 'cookies.txt', {
      createObjectURL: () => '',
      revokeObjectURL() {
        revoked = true
      },
    }),
    'cancelled'
  )
  assert.ok(revoked)
  await assert.rejects(
    exportCurrentCookies(
      {
        tabs: { get: async () => ({ url: 'https://youtube.com/watch?v=123' }) },
        cookies: { getAllCookieStores: async () => [{ id: '1', tabIds: [9] }] },
      },
      1
    ),
    /storeDenied/
  )
})

test('interrupted writes are errors unless cancelled by the user', async () => {
  for (const error of ['FILE_ACCESS_DENIED', 'USER_CANCELED']) {
    const api = {
      downloads: {
        onChanged: {
          addListener() {
            return undefined
          },
          removeListener() {
            return undefined
          },
        },
        download: async () => 5,
        search: async () => [{ state: 'interrupted', error }],
      },
    }
    const saving = saveCookies(api, 'secret', 'cookies.txt', {
      createObjectURL: () => 'blob:local',
      revokeObjectURL() {
        return undefined
      },
    })
    if (error === 'USER_CANCELED') assert.equal(await saving, 'cancelled')
    else await assert.rejects(saving, /saveFailed/)
  }
})

test('a cancelled save without a download ID cannot match an unrelated completed download', async () => {
  let searched = false,
    revoked = false
  const api = {
    downloads: {
      onChanged: {
        addListener() {
          return undefined
        },
        removeListener() {
          return undefined
        },
      },
      download: async () => undefined,
      search: async () => {
        searched = true
        return [{ state: 'complete' }]
      },
    },
  }
  assert.equal(
    await saveCookies(api, 'secret', 'cookies.txt', {
      createObjectURL: () => 'blob:local',
      revokeObjectURL() {
        revoked = true
      },
    }),
    'cancelled'
  )
  assert.equal(searched, false)
  assert.equal(revoked, true)
})

test('silent snapshot refresh reuses granted permissions and merges partitions', async () => {
  const calls = []
  const api = {
    runtime: {},
    permissions: {
      contains: async value => {
        assert.deepEqual(value, {
          permissions: ['cookies'],
          origins: ['https://*.youtube.com/*'],
        })
        return true
      },
      request: async () => {
        throw new Error('refresh must not prompt')
      },
    },
    cookies: {
      getAllCookieStores: async () => [{ id: '0', tabIds: [1] }],
      getAll: async args =>
        args.partitionKey
          ? [
              {
                ...cookie,
                name: '__Secure-3PAPISID',
                partitionKey: { topLevelSite: 'https://youtube.com' },
              },
            ]
          : [{ ...cookie, name: 'LOGIN_INFO' }],
    },
  }
  const connection = {
    call: async (method, params) => {
      calls.push({ method, params })
      return { connected: true }
    },
  }
  assert.equal(await refreshYoutubeCookies(api, connection, 'Chrome/157.0'), true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].method, 'youtube.cookies.import')
  assert.equal(calls[0].params.browser, 'chrome')
  assert.match(calls[0].params.text, /LOGIN_INFO/)
  assert.match(calls[0].params.text, /__Secure-3PAPISID/)
})

test('refresh stays silent without permission, cookies or host acceptance', async () => {
  const base = {
    runtime: {},
    cookies: {
      getAllCookieStores: async () => [{ id: '0', tabIds: [1] }],
      getAll: async () => [{ ...cookie, name: 'LOGIN_INFO' }],
    },
  }
  const connection = {
    call: async () => {
      throw new Error('must not import')
    },
  }
  assert.equal(
    await refreshYoutubeCookies(
      { ...base, permissions: { contains: async () => false } },
      connection
    ),
    false
  )
  assert.equal(
    await refreshYoutubeCookies(
      {
        ...base,
        permissions: { contains: async () => true },
        cookies: { ...base.cookies, getAll: async () => [] },
      },
      connection
    ),
    false
  )
  assert.equal(
    await refreshYoutubeCookies(
      { ...base, permissions: { contains: async () => true } },
      { call: async () => ({ connected: false }) }
    ),
    false
  )
})

test('only same-site YouTube login cookies trigger a refresh', () => {
  assert.equal(youtubeLoginCookie({ ...cookie, name: '__Secure-3PSIDTS' }), true)
  assert.equal(youtubeLoginCookie({ ...cookie, name: 'PREF' }), false)
  assert.equal(
    youtubeLoginCookie({ ...cookie, name: 'SID', domain: '.google.com' }),
    false
  )
  assert.equal(
    youtubeLoginCookie({
      ...cookie,
      name: 'SID',
      partitionKey: { topLevelSite: 'https://evil.test' },
    }),
    false
  )
  assert.equal(
    youtubeLoginCookie({
      ...cookie,
      name: 'SID',
      partitionKey: { topLevelSite: 'https://youtube.com' },
    }),
    true
  )
})
