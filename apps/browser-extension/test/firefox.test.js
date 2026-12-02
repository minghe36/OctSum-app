import test from 'node:test'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { URL } from 'node:url'
import { dirname, join } from 'node:path'
import { getBrowserApi } from '../src/browser-api.js'
import {
  createManifest,
  buildManifests,
  synchronizeExtensionVersion,
} from '../scripts/manifest.js'
import { firefoxExtensionVersion } from '../../../scripts/browser-extension-version.js'
import {
  packageExtensions,
  packageChromium,
  signingEnvironment,
  signingProxyEnvironment,
  withSigningTransport,
} from '../scripts/package.js'
import {
  extensionArtifacts,
  verifyBundledExtensions,
} from '../../../scripts/extension-artifacts.js'

const identity = JSON.parse(
  readFileSync(new URL('../identity.json', import.meta.url), 'utf8')
)
const firefoxId = readFileSync(
  new URL('../../../crates/cli/firefox_extension_id.txt', import.meta.url),
  'utf8'
).trim()

test('Firefox uses the Promise API and Chromium keeps its existing API', () => {
  const firefox = {
      runtime: {
        getBrowserInfo() {
          return undefined
        },
      },
    },
    chrome = { runtime: {} }
  assert.equal(getBrowserApi({ browser: firefox, chrome }), firefox)
  assert.equal(getBrowserApi({ chrome }), chrome)
})

test('the two manifests retain shared features and fixed native host identities', () => {
  const chrome = createManifest('chromium', '1.2.3', identity, firefoxId)
  const firefox = createManifest('firefox', '1.2.3', identity, firefoxId)
  for (const key of [
    'version',
    'permissions',
    'optional_permissions',
    'optional_host_permissions',
    'action',
    'icons',
  ])
    assert.deepEqual(chrome[key], firefox[key])
  assert.deepEqual(chrome.background, {
    service_worker: 'background.js',
    type: 'module',
  })
  assert.deepEqual(firefox.background, {
    scripts: ['background.js'],
    type: 'module',
  })
  assert.ok(chrome.permissions.includes('scripting'))
  assert.ok(chrome.permissions.includes('alarms'))
  assert.ok(chrome.optional_permissions.includes('notifications'))
  assert.equal(chrome.content_scripts, undefined)
  assert.equal(chrome.host_permissions, undefined)
  assert.equal(chrome.key, identity.key)
  assert.equal(firefox.key, undefined)
  assert.equal(chrome.incognito, 'split')
  assert.equal(firefox.incognito, 'spanning')
  assert.equal(firefox.browser_specific_settings.gecko.id, firefoxId)
  assert.equal(
    firefox.browser_specific_settings.gecko.strict_min_version,
    '140.0'
  )
  assert.deepEqual(
    firefox.browser_specific_settings.gecko.data_collection_permissions,
    {
      required: ['browsingActivity', 'websiteContent'],
      optional: ['authenticationInfo'],
    }
  )
})

function fixture(prefix = 'octsum 扩展 packages ') {
  const root = mkdtempSync(join(tmpdir(), prefix))
  const write = (file, value) => {
    const path = join(root, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, value)
  }
  write('package.json', '{"version":"0.3.4"}')
  write('apps/browser-extension/package.json', '{"version":"0.3.4"}')
  for (const [folder, browser] of [
    ['dist', 'chromium'],
    ['dist-firefox', 'firefox'],
  ]) {
    write(
      `apps/browser-extension/${folder}/manifest.json`,
      JSON.stringify(createManifest(browser, '0.3.4', identity, firefoxId))
    )
    write(
      `apps/browser-extension/${folder}/popup.html`,
      '<!doctype html><title>OctSum</title>'
    )
    write(
      `apps/browser-extension/${folder}/cookies.html`,
      '<!doctype html><title>Cookies</title>'
    )
    write(`apps/browser-extension/${folder}/background.js`, '/* background */')
    write(
      `apps/browser-extension/${folder}/bilibili-content.js`,
      '/* content */'
    )
    write(
      `apps/browser-extension/${folder}/youtube-content.js`,
      '/* YouTube content */'
    )
    write(`apps/browser-extension/${folder}/icons/app.png`, '')
    copyFileSync(
      new URL('../../../crates/icons/128x128.png', import.meta.url),
      join(root, `apps/browser-extension/${folder}/icons/app.png`)
    )
  }
  return {
    root,
    write,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  }
}

test('a completed signing request can be recovered and bundled without a second upload', async () => {
  const f = fixture()
  try {
    const result = await packageExtensions({
      root: f.root,
      environment: {
        WEB_EXT_API_KEY: 'test-key',
        WEB_EXT_API_SECRET: 'test-secret',
      },
      build: async ({ artifactsDir, filename }) =>
        writeFileSync(join(artifactsDir, filename), 'chromium'),
      sign: async ({ artifactsDir }) => {
        writeFileSync(join(artifactsDir, 'partial.xpi'), 'interrupted download')
        throw new TypeError('fetch failed')
      },
      recover: async ({ sourceDir }) => {
        assert.equal(
          sourceDir,
          join(f.root, 'apps/browser-extension/dist-firefox')
        )
        return Buffer.from('verified signed recovery')
      },
      requireSigned: true,
    })
    assert.equal(result.firefoxSigned, true)
    assert.equal(
      readFileSync(
        join(
          f.root,
          'apps/desktop/src-tauri/resources/octsum-browser-extension-firefox.xpi'
        ),
        'utf8'
      ),
      'verified signed recovery'
    )
    assert.ok(existsSync(join(f.root, 'dist/extensions/build.json')))
  } finally {
    f.cleanup()
  }
})

test('Firefox revision remains tied to the App without changing Chromium or output names', async () => {
  const f = fixture('octsum-revision-')
  try {
    f.write(
      'apps/browser-extension/package.json',
      JSON.stringify({ version: '0.3.4', firefoxVersion: '0.3.4.1' })
    )
    f.write('apps/browser-extension/identity.json', JSON.stringify(identity))
    f.write('crates/cli/firefox_extension_id.txt', firefoxId)
    f.write(
      'crates/icons/128x128.png',
      readFileSync(
        new URL('../../../crates/icons/128x128.png', import.meta.url)
      )
    )
    buildManifests(join(f.root, 'apps/browser-extension'))
    assert.equal(
      JSON.parse(
        readFileSync(join(f.root, 'apps/browser-extension/dist/manifest.json'))
      ).version,
      '0.3.4'
    )
    assert.equal(
      JSON.parse(
        readFileSync(
          join(f.root, 'apps/browser-extension/dist-firefox/manifest.json')
        )
      ).version,
      '0.3.4.1'
    )
    const result = await packageExtensions({
      root: f.root,
      environment: {
        WEB_EXT_API_KEY: 'revision-test-key',
        WEB_EXT_API_SECRET: 'revision-test-secret',
      },
      requireSigned: true,
      build: async ({ artifactsDir, filename }) =>
        writeFileSync(join(artifactsDir, filename), 'archive'),
      sign: async ({ artifactsDir }) =>
        writeFileSync(join(artifactsDir, 'signed.xpi'), 'signed'),
    })
    assert.equal(result.extensionVersion, '0.3.4')
    assert.equal(result.firefoxVersion, '0.3.4.1')
    assert.equal(verifyBundledExtensions(f.root, '0.3.4').length, 2)
    f.write('package.json', '{"version":"0.3.5"}')
    // Release tooling may have synchronized the package version already.
    f.write(
      'apps/browser-extension/package.json',
      '{"version":"0.3.5","firefoxVersion":"0.3.4.1"}'
    )
    synchronizeExtensionVersion(join(f.root, 'apps/browser-extension'))
    assert.equal(
      JSON.parse(
        readFileSync(join(f.root, 'apps/browser-extension/package.json'))
      ).firefoxVersion,
      undefined
    )
    for (const version of ['0.3.5.1', '0.3.4.0', '0.3.4.1.1', '0.3.4.65536'])
      assert.throws(() => firefoxExtensionVersion('0.3.4', version))
  } finally {
    f.cleanup()
  }
})

test('local signing configuration is allowlisted, process overrides win, and embedded secrets are rejected', () => {
  const f = fixture()
  try {
    f.write(
      'crates/env/.env.local',
      '\uFEFFWEB_EXT_API_KEY=local-key\r\nWEB_EXT_API_SECRET="local-secret"\r\nBUNNY_STORAGE_SECRET_KEY=unrelated-secret\r\n'
    )
    assert.equal(signingEnvironment(f.root, {}).WEB_EXT_API_KEY, 'local-key')
    assert.deepEqual(
      signingEnvironment(f.root, {
        WEB_EXT_API_KEY: 'ci-key',
        VITE_SECRET: 'not-forwarded',
      }),
      {
        WEB_EXT_API_KEY: 'ci-key',
        WEB_EXT_API_SECRET: 'local-secret',
      }
    )
    f.write('crates/env/.env.production', 'WEB_EXT_API_SECRET=do-not-embed\n')
    assert.throws(
      () => signingEnvironment(f.root, {}),
      /must not be in embedded/
    )
    f.write(
      'crates/env/.env.production',
      '# accidentally copied local-secret\n'
    )
    assert.throws(
      () => signingEnvironment(f.root, { WEB_EXT_API_SECRET: 'ci-secret' }),
      /must not be in embedded/
    )
    f.write('crates/env/.env.production', '')
    f.write('crates/env/.env.development', 'PUBLIC_WRONG_NAME=ci-secret\n')
    assert.throws(
      () => signingEnvironment(f.root, { WEB_EXT_API_SECRET: 'ci-secret' }),
      /must not be in embedded/
    )
  } finally {
    f.cleanup()
  }
})

test('local credentials trigger signing without entering assets, metadata or the bundled ZIP', async () => {
  const f = fixture()
  try {
    f.write(
      'crates/env/.env.local',
      'WEB_EXT_API_KEY=local-key\nWEB_EXT_API_SECRET=local-secret\n'
    )
    let calls = 0
    const result = await packageExtensions({
      root: f.root,
      environment: {},
      build: async ({ artifactsDir, filename }) =>
        writeFileSync(join(artifactsDir, filename), 'archive fixture'),
      sign: async ({ apiKey, apiSecret, artifactsDir }) => {
        calls++
        assert.equal(apiKey, 'local-key')
        assert.equal(apiSecret, 'local-secret')
        writeFileSync(join(artifactsDir, 'signed.xpi'), 'signed fixture')
      },
    })
    assert.equal(calls, 1)
    assert.equal(result.firefoxSigned, true)
    for (const path of [
      'dist/extensions/build.json',
      'apps/desktop/src-tauri/resources/octsum-browser-extension.zip',
    ])
      assert.equal(
        readFileSync(join(f.root, path), 'utf8').includes('local-secret'),
        false
      )
    f.write('apps/browser-extension/dist/popup.html', 'local-secret')
    await assert.rejects(
      packageExtensions({
        root: f.root,
        environment: {
          WEB_EXT_API_KEY: 'ci-key',
          WEB_EXT_API_SECRET: 'ci-secret',
        },
      }),
      /credentials detected/
    )
  } finally {
    f.cleanup()
  }
})

test('real cross-platform packaging creates Chromium ZIP and clearly unsigned Firefox XPI without credentials', async () => {
  const f = fixture()
  try {
    f.write(
      'apps/desktop/src-tauri/resources/octsum-browser-extension-firefox.xpi',
      'stale signed package'
    )
    const result = await packageExtensions({ root: f.root, environment: {} })
    assert.equal(
      existsSync(
        join(
          f.root,
          'apps/desktop/src-tauri/resources/octsum-browser-extension-firefox.xpi'
        )
      ),
      false
    )
    assert.deepEqual(
      readFileSync(
        join(
          f.root,
          'apps/desktop/src-tauri/resources/octsum-browser-extension.zip'
        )
      ),
      readFileSync(join(f.root, 'dist/extensions', result.files[0]))
    )
    assert.equal(result.firefoxSigned, false)
    assert.deepEqual(result.files, [
      'octsum-extension-0.3.4-chromium.zip',
      'octsum-extension-0.3.4-firefox-unsigned.xpi',
    ])
    assert.equal(extensionArtifacts(f.root, '0.3.4').length, 2)
    assert.throws(() => extensionArtifacts(f.root, '0.3.3'), /do not match/)
    f.write(`dist/extensions/${result.files[0]}`, 'tampered')
    assert.throws(
      () => extensionArtifacts(f.root, '0.3.4'),
      /changed or is missing/
    )
  } finally {
    f.cleanup()
  }
})

test('signing uses explicit credentials, discards stale index and never falls back to an unsigned release on failure', async () => {
  const f = fixture()
  const build = async ({ artifactsDir, filename }) => {
    mkdirSync(artifactsDir, { recursive: true })
    writeFileSync(join(artifactsDir, filename), 'zip')
  }
  try {
    let signs = 0
    f.write('amo.json', '{}')
    f.write('review-source.zip', 'explicit test source fixture')
    const sign = async ({
      artifactsDir,
      apiKey,
      apiSecret,
      channel,
      amoMetadata,
      uploadSourceCode,
    }) => {
      signs++
      assert.equal(apiKey, 'test-key')
      assert.equal(apiSecret, 'test-secret')
      assert.equal(channel, 'unlisted')
      assert.equal(amoMetadata, join(f.root, 'amo.json'))
      assert.equal(uploadSourceCode, join(f.root, 'review-source.zip'))
      writeFileSync(join(artifactsDir, 'signed.xpi'), 'signed test fixture')
    }
    const options = {
      root: f.root,
      environment: {
        WEB_EXT_API_KEY: 'test-key',
        WEB_EXT_API_SECRET: 'test-secret',
        WEB_EXT_AMO_METADATA: 'amo.json',
        WEB_EXT_UPLOAD_SOURCE_CODE: 'review-source.zip',
      },
      build,
      sign,
    }
    const result = await packageExtensions(options)
    assert.equal(signs, 1)
    assert.equal(result.firefoxSigned, true)
    assert.equal(result.files[1], 'octsum-extension-0.3.4-firefox.xpi')
    assert.deepEqual(
      readFileSync(
        join(
          f.root,
          'apps/desktop/src-tauri/resources/octsum-browser-extension-firefox.xpi'
        )
      ),
      readFileSync(join(f.root, 'dist/extensions', result.files[1]))
    )
    await packageExtensions(options)
    assert.equal(
      signs,
      1,
      'unchanged signed code must not be submitted again at the same AMO version'
    )
    const cached = await packageExtensions({ ...options, environment: {} })
    assert.equal(cached.firefoxSigned, true)
    assert.equal(signs, 1)
    f.write(
      'apps/browser-extension/dist-firefox/popup.html',
      '<!doctype html><title>Updated</title>'
    )
    await assert.rejects(
      packageExtensions({
        ...options,
        environment: {
          ...options.environment,
          WEB_EXT_API_PROXY: 'http://user:proxy-password@localhost:7890',
        },
        sign: async () => {
          throw new Error(
            'Version 0.3.4 already exists; test-secret; test-key; http://user:proxy-password@localhost:7890; JWT test.jwt.token'
          )
        },
      }),
      error =>
        error.message.includes('Mozilla signing failed') &&
        error.message.includes('Version 0.3.4 already exists') &&
        !error.message.includes('test-secret') &&
        !error.message.includes('test-key') &&
        !error.message.includes('proxy-password') &&
        !error.message.includes('test.jwt.token')
    )
    assert.equal(existsSync(join(f.root, 'dist/extensions/build.json')), false)
    await assert.rejects(
      packageExtensions({
        ...options,
        environment: { WEB_EXT_API_KEY: 'test-key' },
      }),
      /both/
    )
    f.write(
      'dist/extensions/build.json',
      JSON.stringify({
        appVersion: '0.3.4',
        extensionVersion: '0.3.4',
        firefoxSigned: false,
        files: ['../../secret'],
      })
    )
    assert.throws(() => extensionArtifacts(f.root, '0.3.4'), /Unexpected/)
  } finally {
    f.cleanup()
  }
})

test('development packaging bundles Chromium without calling Mozilla even when signing credentials exist', async () => {
  const f = fixture()
  try {
    const result = await packageExtensions({
      root: f.root,
      environment: {
        WEB_EXT_API_KEY: 'test-key',
        WEB_EXT_API_SECRET: 'test-secret',
      },
      signing: false,
      build: async ({ artifactsDir, filename }) => {
        mkdirSync(artifactsDir, { recursive: true })
        writeFileSync(join(artifactsDir, filename), 'zip fixture')
      },
      sign: async () =>
        assert.fail('Development must not submit a signing request'),
    })
    assert.equal(result.firefoxSigned, false)
    assert.equal(
      readFileSync(
        join(
          f.root,
          'apps/desktop/src-tauri/resources/octsum-browser-extension.zip'
        ),
        'utf8'
      ),
      'zip fixture'
    )
    assert.equal(
      existsSync(
        join(
          f.root,
          'apps/desktop/src-tauri/resources/octsum-browser-extension-firefox.xpi'
        )
      ),
      false
    )
  } finally {
    f.cleanup()
  }
})

test('production packaging rejects unsigned extensions and verifies both App resource copies', async () => {
  const f = fixture()
  const build = async ({ artifactsDir, filename }) =>
    writeFileSync(join(artifactsDir, filename), 'archive')
  try {
    await assert.rejects(
      packageExtensions({
        root: f.root,
        environment: {},
        requireSigned: true,
        build,
      }),
      /requires a signed Firefox/
    )
    await packageExtensions({
      root: f.root,
      environment: {},
      signing: false,
      build,
    })
    assert.throws(
      () => verifyBundledExtensions(f.root, '0.3.4'),
      /requires a signed Firefox/
    )
    await packageExtensions({
      root: f.root,
      requireSigned: true,
      environment: {
        WEB_EXT_API_KEY: 'fixture-key',
        WEB_EXT_API_SECRET: 'fixture-secret',
      },
      build,
      sign: async ({ artifactsDir }) =>
        writeFileSync(join(artifactsDir, 'signed.xpi'), 'signed fixture'),
    })
    assert.equal(verifyBundledExtensions(f.root, '0.3.4').length, 2)
    const appResources = join(f.root, 'OctSum.app/Contents/Resources')
    f.write(
      'OctSum.app/Contents/Resources/resources/octsum-browser-extension.zip',
      'archive'
    )
    assert.throws(
      () => verifyBundledExtensions(f.root, '0.3.4', appResources),
      /missing or differs/
    )
    f.write(
      'OctSum.app/Contents/Resources/resources/octsum-browser-extension-firefox.xpi',
      'signed fixture'
    )
    assert.equal(
      verifyBundledExtensions(f.root, '0.3.4', appResources).length,
      2
    )
    f.write(
      'OctSum.app/Contents/Resources/resources/octsum-browser-extension.zip',
      'tampered'
    )
    assert.throws(
      () => verifyBundledExtensions(f.root, '0.3.4', appResources),
      /missing or differs/
    )
  } finally {
    f.cleanup()
  }
})

test('Firefox signing forwards the configured proxy and enables native fetch proxy support once', async () => {
  const f = fixture()
  try {
    f.write(
      'crates/env/.env.local',
      'WEB_EXT_API_KEY=local-key\nWEB_EXT_API_SECRET=local-secret\n'
    )
    const proxy = 'http://127.0.0.1:7890'
    const environment = { HTTPS_PROXY: proxy }
    const configured = signingProxyEnvironment(f.root, environment, [], true)
    assert.equal(configured.NODE_USE_ENV_PROXY, '1')
    assert.equal(configured.HTTPS_PROXY, proxy)
    assert.equal(signingProxyEnvironment(f.root, configured, [], true), null)
    assert.equal(
      signingProxyEnvironment(f.root, environment, ['--use-env-proxy'], true),
      null
    )
    assert.equal(signingProxyEnvironment(f.root, environment, [], false), null)
    assert.equal(signingProxyEnvironment(f.root, {}, [], true), null)
    assert.equal(
      signingEnvironment(f.root, {
        ...environment,
        WEB_EXT_API_PROXY: 'http://localhost:9000',
      }).WEB_EXT_API_PROXY,
      'http://localhost:9000'
    )
    await packageExtensions({
      root: f.root,
      environment,
      build: async ({ artifactsDir, filename }) =>
        writeFileSync(join(artifactsDir, filename), 'archive'),
      sign: async ({ apiProxy, apiKey, apiSecret, artifactsDir }) => {
        assert.equal(apiProxy, proxy)
        assert.equal(apiKey, 'local-key')
        assert.equal(apiSecret, 'local-secret')
        writeFileSync(join(artifactsDir, 'signed.xpi'), 'signed fixture')
      },
    })
  } finally {
    f.cleanup()
  }
})

test('extension builds synchronize App version and lock metadata and reject mismatched artifacts', async () => {
  const f = fixture()
  try {
    f.write('apps/browser-extension/package.json', '{"version":"0.0.1"}')
    f.write(
      'package-lock.json',
      JSON.stringify({
        packages: {
          'apps/browser-extension': { version: '0.0.1' },
          'node_modules/example': { version: '9.0.0' },
        },
      })
    )
    assert.equal(
      synchronizeExtensionVersion(join(f.root, 'apps/browser-extension')),
      '0.3.4'
    )
    assert.equal(
      JSON.parse(
        readFileSync(join(f.root, 'apps/browser-extension/package.json'))
      ).version,
      '0.3.4'
    )
    const lock = JSON.parse(readFileSync(join(f.root, 'package-lock.json')))
    assert.equal(lock.packages['apps/browser-extension'].version, '0.3.4')
    assert.equal(lock.packages['node_modules/example'].version, '9.0.0')
    f.write(
      'dist/extensions/build.json',
      JSON.stringify({
        appVersion: '0.3.4',
        extensionVersion: '0.0.1',
        firefoxSigned: false,
      })
    )
    assert.throws(() => extensionArtifacts(f.root, '0.3.4'), /do not match/)
    f.write('apps/browser-extension/package.json', '{"version":"0.0.1"}')
    await assert.rejects(
      packageExtensions({ root: f.root, environment: {} }),
      /must match the App/
    )
  } finally {
    f.cleanup()
  }
})

test('notifications await Chromium callbacks and Firefox Promises without accepting failed delivery', async () => {
  const { createNotification } = await import('../src/browser-api.js')
  const chrome = { runtime: {}, notifications: {} }
  let callback,
    settled = false
  chrome.notifications.create = (_id, _options, done) => {
    callback = done
  }
  const pending = createNotification(chrome, 'stable', { type: 'basic' }).then(
    () => {
      settled = true
    }
  )
  await Promise.resolve()
  assert.equal(settled, false)
  callback('stable')
  await pending
  const rejected = createNotification(chrome, 'stable', {})
  chrome.runtime.lastError = { message: 'system failure' }
  callback()
  await assert.rejects(rejected, /notificationFailed/)
  const firefox = {
    runtime: {
      getBrowserInfo() {
        return undefined
      },
    },
    notifications: {
      create(...args) {
        assert.equal(args.length, 2)
        return Promise.resolve(args[0])
      },
    },
  }
  assert.equal(
    await createNotification(firefox, 'firefox-notice', {}),
    'firefox-notice'
  )
})

test('Chromium Promise APIs and the browser namespace do not require a Firefox-only API', async () => {
  const { createNotification } = await import('../src/browser-api.js')
  const chrome = {
    runtime: {},
    notifications: {
      create: async () => {
        throw new Error('creation failed')
      },
    },
  }
  await assert.rejects(
    createNotification(chrome, 'chrome', {}),
    /creation failed/
  )
  const before = globalThis.browser
  const browser = {
    runtime: {},
    notifications: {
      create(...args) {
        assert.equal(args.length, 2)
        return Promise.resolve(args[0])
      },
    },
  }
  try {
    globalThis.browser = browser
    assert.equal(
      await createNotification(browser, 'browser-namespace', {}),
      'browser-namespace'
    )
  } finally {
    if (before === undefined) delete globalThis.browser
    else globalThis.browser = before
  }
})

test('signing fetch uses a dispatcher on older Node and restores transport after failure', async () => {
  const calls = []
  const originalFetch = async (url, options) => {
    calls.push(options)
    return 'ok'
  }
  const runtime = { fetch: originalFetch }
  let destroyed = false
  const dispatcher = {
    destroy: async () => {
      destroyed = true
    },
  }
  await assert.rejects(
    withSigningTransport(
      { WEB_EXT_API_PROXY: 'http://localhost:7890' },
      async () => {
        const controller = new AbortController()
        assert.equal(
          await runtime.fetch('https://addons.mozilla.org', {
            signal: controller.signal,
          }),
          'ok'
        )
        assert.equal(calls[0].dispatcher, dispatcher)
        controller.abort()
        assert.equal(calls[0].signal.aborted, true)
        throw new Error('signing failed')
      },
      { runtime, createDispatcher: () => dispatcher }
    ),
    /signing failed/
  )
  assert.equal(runtime.fetch, originalFetch)
  assert.equal(destroyed, true)
})

test('direct signing requests also receive a timeout without a proxy', async () => {
  const originalFetch = async (url, options) => {
    assert.ok(options.signal instanceof AbortSignal)
    assert.equal(options.dispatcher, undefined)
  }
  const runtime = { fetch: originalFetch }
  await withSigningTransport(
    {},
    () => runtime.fetch('https://addons.mozilla.org'),
    { runtime }
  )
  assert.equal(runtime.fetch, originalFetch)
})

test('Chromium-only packaging never signs Firefox and removes stale bundled XPI', async () => {
  const f = fixture()
  try {
    f.write(
      'apps/desktop/src-tauri/resources/octsum-browser-extension-firefox.xpi',
      'stale'
    )
    const old = 'dist/extensions/octsum-extension-0.0.1-chromium.zip'
    const other = 'dist/extensions/other.zip'
    const oldManifest = old.replace(/\.zip$/, '/manifest.json')
    const unrelatedManifest = 'dist/extensions/other/manifest.json'
    f.write(old, 'old')
    f.write(oldManifest, '{}')
    f.write(unrelatedManifest, '{}')
    f.write(other, 'unrelated')
    await assert.rejects(
      packageChromium({
        root: f.root,
        build: async () => {
          throw new Error('build failed')
        },
      }),
      /build failed/
    )
    assert.ok(existsSync(join(f.root, old)))
    assert.ok(existsSync(join(f.root, oldManifest)))
    const version = JSON.parse(
      readFileSync(join(f.root, 'package.json'), 'utf8')
    ).version
    const current = `dist/extensions/octsum-extension-${version}-chromium/manifest.json`
    f.write(current, '{}')
    const calls = []
    const result = await packageChromium({
      root: f.root,
      build: async options => {
        calls.push(options.sourceDir)
        writeFileSync(join(options.artifactsDir, options.filename), 'chromium')
      },
    })
    assert.equal(existsSync(join(f.root, old)), false)
    assert.equal(existsSync(join(f.root, oldManifest)), false)
    assert.ok(existsSync(join(f.root, current)))
    assert.ok(existsSync(join(f.root, unrelatedManifest)))
    assert.ok(existsSync(join(f.root, other)))
    assert.equal(calls.length, 1)
    assert.ok(calls[0].endsWith('/dist'))
    assert.equal(result.files.length, 1)
    assert.ok(result.files[0].endsWith('-chromium.zip'))
    assert.equal(result.firefoxSigned, undefined)
    assert.equal(
      existsSync(
        join(
          f.root,
          'apps/desktop/src-tauri/resources/octsum-browser-extension-firefox.xpi'
        )
      ),
      false
    )
    assert.equal(verifyBundledExtensions(f.root, result.appVersion).length, 1)
  } finally {
    f.cleanup()
  }
})
