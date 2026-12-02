import platforms from '../../../packages/shared/src/video-platforms.json' with { type: 'json' }
import process from 'node:process'
import { firefoxExtensionVersion } from '../../../scripts/browser-extension-version.js'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export function createManifest(browser, version, identity, firefoxId) {
  const icons = { 128: 'icons/app.png' }
  return {
    manifest_version: 3,
    name: 'OctSum',
    version,
    icons,
    action: { default_popup: 'popup.html', default_icon: icons },
    permissions: [
      'nativeMessaging',
      'activeTab',
      'storage',
      'scripting',
      'alarms',
    ],
    optional_permissions: ['cookies', 'downloads', 'notifications'],
    optional_host_permissions: platforms
      .filter(p => p.cookieDomain)
      .map(p => `https://*.${p.cookieDomain}/*`),
    ...(browser === 'firefox'
      ? {
          background: { scripts: ['background.js'], type: 'module' },
          incognito: 'spanning',
          browser_specific_settings: {
            gecko: {
              id: firefoxId,
              strict_min_version: '140.0',
              data_collection_permissions: {
                required: ['browsingActivity', 'websiteContent'],
                optional: ['authenticationInfo'],
              },
            },
          },
        }
      : {
          key: identity.key,
          incognito: 'split',
          background: { service_worker: 'background.js', type: 'module' },
        }),
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self'",
    },
  }
}

export function synchronizeExtensionVersion(directory = root) {
  const project = resolve(directory, '../..')
  const version = JSON.parse(
    readFileSync(join(project, 'package.json'), 'utf8')
  ).version
  if (!/^\d+\.\d+\.\d+$/.test(version))
    throw new Error('App version must be a stable three-part version')
  const file = join(directory, 'package.json')
  const extension = JSON.parse(readFileSync(file, 'utf8'))
  let changed = false
  if (extension.version !== version) {
    extension.version = version
    changed = true
  }
  if (
    extension.firefoxVersion &&
    extension.firefoxVersion !== version &&
    !extension.firefoxVersion.startsWith(`${version}.`)
  ) {
    delete extension.firefoxVersion
    changed = true
  }
  if (changed) {
    writeFileSync(file, JSON.stringify(extension, null, 2) + '\n')
  }
  const lockFile = join(project, 'package-lock.json')
  if (existsSync(lockFile)) {
    const lock = JSON.parse(readFileSync(lockFile, 'utf8'))
    const workspace = lock.packages?.['apps/browser-extension']
    if (workspace && workspace.version !== version) {
      workspace.version = version
      writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n')
    }
  }
  return version
}

export function buildManifests(directory = root) {
  const version = synchronizeExtensionVersion(directory)
  const firefoxVersion = firefoxExtensionVersion(
    version,
    JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))
      .firefoxVersion
  )
  const identity = JSON.parse(
    readFileSync(join(directory, 'identity.json'), 'utf8')
  )
  const firefoxId = readFileSync(
    join(directory, '../../crates/cli/firefox_extension_id.txt'),
    'utf8'
  ).trim()
  const chrome = join(directory, 'dist')
  mkdirSync(join(chrome, 'icons'), { recursive: true })
  copyFileSync(
    join(directory, '../../crates/icons/128x128.png'),
    join(chrome, 'icons/app.png')
  )
  writeFileSync(
    join(chrome, 'manifest.json'),
    JSON.stringify(
      createManifest('chromium', version, identity, firefoxId),
      null,
      2
    )
  )
  // Identical compiled assets; only the manifest differs between browsers.
  const firefox = join(directory, 'dist-firefox')
  rmSync(firefox, { recursive: true, force: true })
  if (process.argv.includes('--chromium-only')) return
  cpSync(chrome, firefox, { recursive: true })
  writeFileSync(
    join(firefox, 'manifest.json'),
    JSON.stringify(
      createManifest('firefox', firefoxVersion, identity, firefoxId),
      null,
      2
    )
  )
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  buildManifests()
