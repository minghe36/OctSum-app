import { cmd } from 'web-ext'
import { ProxyAgent } from 'undici'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  lstatSync,
  readFileSync,
  readdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { recoverSignedFirefox } from './recover-firefox.js'
import { firefoxExtensionVersion } from '../../../scripts/browser-extension-version.js'

const project = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

const signingKeys = [
  'WEB_EXT_API_KEY',
  'WEB_EXT_API_SECRET',
  'WEB_EXT_AMO_METADATA',
  'WEB_EXT_UPLOAD_SOURCE_CODE',
  'WEB_EXT_API_PROXY',
]

function localSigningConfiguration(root) {
  const path = join(root, 'crates/env/.env.local')
  try {
    return parseEnv(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  } catch (error) {
    if (error.code !== 'ENOENT')
      throw new Error('Could not read local Firefox signing configuration')
    return {}
  }
}

function signingCredentialValues(...configurations) {
  return [
    ...new Set(
      configurations.flatMap(configuration =>
        signingKeys
          .slice(0, 2)
          .map(key => configuration[key])
          .filter(value => value?.trim())
      )
    ),
  ]
}

export function signingEnvironment(root, environment) {
  const local = localSigningConfiguration(root)
  const secrets = signingCredentialValues(local, environment)
  const result = {}
  for (const key of signingKeys) {
    const value = environment[key] ?? local[key]
    if (value !== undefined) result[key] = value
  }
  result.WEB_EXT_API_PROXY ??=
    environment.HTTPS_PROXY ||
    environment.https_proxy ||
    environment.HTTP_PROXY ||
    environment.http_proxy
  if (!result.WEB_EXT_API_PROXY) delete result.WEB_EXT_API_PROXY
  // These files are embedded in native binaries. Signing credentials belong only
  // in the runtime-only local file or the build process environment.
  for (const name of ['.env.development', '.env.production']) {
    const embedded = join(root, 'crates/env', name)
    if (!existsSync(embedded)) continue
    const envText = readFileSync(embedded, 'utf8')
    const values = parseEnv(envText.replace(/^\uFEFF/, ''))
    if (
      signingKeys.slice(0, 2).some(key => values[key]?.trim()) ||
      secrets.some(secret => envText.includes(secret))
    )
      throw new Error(
        'Firefox signing credentials must not be in embedded environment files'
      )
  }
  return result
}

export function signingProxyEnvironment(
  root,
  environment,
  execArgs = process.execArgv,
  supported = process.allowedNodeEnvironmentFlags.has('--use-env-proxy')
) {
  const proxy = signingEnvironment(root, environment).WEB_EXT_API_PROXY
  if (
    !proxy ||
    !supported ||
    execArgs.includes('--use-env-proxy') ||
    environment.NODE_USE_ENV_PROXY === '1'
  )
    return null
  return {
    ...environment,
    HTTPS_PROXY: proxy,
    HTTP_PROXY: proxy,
    NODE_USE_ENV_PROXY: '1',
  }
}

export async function withSigningTransport(
  environment,
  operation,
  {
    runtime = globalThis,
    createDispatcher = proxy =>
      new ProxyAgent({
        uri: proxy,
        headersTimeout: 30000,
        bodyTimeout: 30000,
        connect: { timeout: 30000 },
      }),
  } = {}
) {
  const originalFetch = runtime.fetch
  const dispatcher = environment.WEB_EXT_API_PROXY
    ? createDispatcher(environment.WEB_EXT_API_PROXY)
    : undefined
  runtime.fetch = (url, options = {}) =>
    originalFetch(url, {
      ...options,
      ...(dispatcher ? { dispatcher } : {}),
      signal: options.signal
        ? AbortSignal.any([options.signal, AbortSignal.timeout(120000)])
        : AbortSignal.timeout(120000),
    })
  try {
    return await operation()
  } finally {
    runtime.fetch = originalFetch
    await dispatcher?.destroy()
  }
}

function assertNoSigningCredentials(directory, secrets) {
  const visit = folder => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name)
      const stat = lstatSync(path)
      if (stat.isSymbolicLink())
        throw new Error(
          'Extension build assets must not contain symbolic links'
        )
      if (stat.isDirectory()) visit(path)
      else if (stat.isFile() && secrets.length) {
        const data = readFileSync(path)
        if (secrets.some(secret => data.includes(Buffer.from(secret))))
          throw new Error(
            'Signing credentials detected in extension assets; packaging stopped'
          )
      }
    }
  }
  visit(directory)
}

function sourceHash(directory) {
  const hash = createHash('sha256')
  const visit = (folder, prefix = '') => {
    for (const name of readdirSync(folder).sort()) {
      if (name.startsWith('.') || /\.(map|pem|key)$/.test(name)) continue
      const path = join(folder, name)
      const stat = lstatSync(path)
      if (stat.isSymbolicLink())
        throw new Error(
          'Extension build assets must not contain symbolic links'
        )
      if (stat.isDirectory()) visit(path, `${prefix}${name}/`)
      else if (stat.isFile())
        hash
          .update(`${prefix}${name}\0`)
          .update(readFileSync(path))
          .update('\0')
    }
  }
  visit(directory)
  return hash.digest('hex')
}

function removePackageFile(path) {
  try {
    unlinkSync(path)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

export async function packageExtensions({
  root = project,
  environment = process.env,
  build = cmd.build,
  sign = cmd.sign,
  recover = sign === cmd.sign ? recoverSignedFirefox : undefined,
  signing = true,
  requireSigned = false,
} = {}) {
  const secrets = signingCredentialValues(
    localSigningConfiguration(root),
    environment
  )
  environment = signingEnvironment(root, environment)
  const app = join(root, 'apps/browser-extension')
  const extension = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'))
  const version = extension.version
  const firefoxVersion = firefoxExtensionVersion(
    version,
    extension.firefoxVersion
  )
  const appVersion = JSON.parse(
    readFileSync(join(root, 'package.json'), 'utf8')
  ).version
  if (version !== appVersion)
    throw new Error(
      'Extension version must match the App; rebuild extension assets'
    )
  const output = join(root, 'dist/extensions')
  mkdirSync(output, { recursive: true })
  let previous
  try {
    previous = JSON.parse(readFileSync(join(output, 'build.json'), 'utf8'))
  } catch {
    /* no reusable build */
  }
  removePackageFile(join(output, 'build.json'))
  assertNoSigningCredentials(join(app, 'dist'), secrets)
  assertNoSigningCredentials(join(app, 'dist-firefox'), secrets)
  const hasKey = signing && Boolean(environment.WEB_EXT_API_KEY?.trim())
  const hasSecret = signing && Boolean(environment.WEB_EXT_API_SECRET?.trim())
  if (hasKey !== hasSecret)
    throw new Error(
      'Set both WEB_EXT_API_KEY and WEB_EXT_API_SECRET, or neither'
    )
  const signingFile = name => {
    if (!environment[name]?.trim()) return undefined
    const path = resolve(root, environment[name])
    if (!existsSync(path) || !lstatSync(path).isFile())
      throw new Error(`Signing input is not a regular file: ${name}`)
    return path
  }
  const staging = mkdtempSync(join(tmpdir(), 'octsum-extensions-'))
  try {
    const firefoxSourceHash = sourceHash(join(app, 'dist-firefox'))
    const signedName = `octsum-extension-${version}-firefox.xpi`
    const signedPath = join(output, signedName)
    const reusable =
      previous?.firefoxSigned === true &&
      previous.extensionVersion === version &&
      previous.firefoxSourceHash === firefoxSourceHash &&
      existsSync(signedPath) &&
      previous.hashes?.[signedName] ===
        createHash('sha256').update(readFileSync(signedPath)).digest('hex')
    const firefoxSigned = hasKey || reusable
    if (requireSigned && !firefoxSigned)
      throw new Error(
        'Production App packaging requires a signed Firefox extension; configure signing credentials or reuse a verified signed build'
      )
    const chromium = `octsum-extension-${version}-chromium.zip`
    const firefox = `octsum-extension-${version}-firefox${firefoxSigned ? '' : '-unsigned'}.xpi`
    for (const name of [
      chromium,
      `octsum-extension-${version}-firefox.xpi`,
      `octsum-extension-${version}-firefox-unsigned.xpi`,
    ])
      if (!(reusable && name === signedName))
        removePackageFile(join(output, name))
    const ignoreFiles = ['**/.*', '**/*.map', '**/*.pem', '**/*.key']
    for (const [source, filename] of [
      ['dist', chromium],
      ['dist-firefox', firefox],
    ]) {
      const manifest = JSON.parse(
        readFileSync(join(app, source, 'manifest.json'), 'utf8')
      )
      if (
        manifest.version !==
        (source === 'dist-firefox' ? firefoxVersion : version)
      )
        throw new Error('Rebuild extension assets before packaging')
      if (source === 'dist-firefox' && reusable) continue
      if (source === 'dist-firefox' && hasKey) {
        const amoMetadata = signingFile('WEB_EXT_AMO_METADATA')
        const uploadSourceCode = signingFile('WEB_EXT_UPLOAD_SOURCE_CODE')
        process.stdout.write(
          'Signing Firefox extension with Mozilla (network requests time out after 120s)\n'
        )
        try {
          await sign({
            sourceDir: join(app, source),
            artifactsDir: staging,
            channel: 'unlisted',
            apiKey: environment.WEB_EXT_API_KEY,
            apiSecret: environment.WEB_EXT_API_SECRET,
            apiProxy: environment.WEB_EXT_API_PROXY,
            ignoreFiles,
            amoMetadata,
            uploadSourceCode,
          })
        } catch (error) {
          let recovered
          let recoveryFailure = ''
          if (recover) {
            try {
              recovered = await recover({
                sourceDir: join(app, source),
                environment,
              })
            } catch (recoveryError) {
              recoveryFailure = `; recovery: ${recoveryError.message}`
            }
          }
          if (recovered) {
            for (const name of readdirSync(staging)) {
              if (name.endsWith('.xpi')) removePackageFile(join(staging, name))
            }
            writeFileSync(join(staging, 'recovered-signed.xpi'), recovered)
            process.stdout.write(
              'Recovered Mozilla-signed Firefox XPI; current assets verified\n'
            )
          } else {
            let reason =
              String(error?.message || 'Unknown signing error') +
              (error?.cause?.code ? ` (${error.cause.code})` : '') +
              recoveryFailure
            for (const secret of [...secrets, environment.WEB_EXT_API_PROXY]) {
              if (secret) reason = reason.split(secret).join('[redacted]')
            }
            reason = reason
              .replace(/JWT\s+[\w.-]+/gi, 'JWT [redacted]')
              .replace(/(https?:\/\/)[^\s/]*@/gi, '$1[redacted]@')
              .slice(0, 2000)
            throw new Error(
              `Mozilla signing failed; no extension build index was published: ${reason}`
            )
          }
        }
        const signed = readdirSync(staging).filter(name =>
          name.endsWith('.xpi')
        )
        if (signed.length !== 1)
          throw new Error('Mozilla did not return exactly one signed XPI')
        copyFileSync(join(staging, signed[0]), join(output, filename))
      } else {
        await build({
          sourceDir: join(app, source),
          artifactsDir: output,
          filename,
          overwriteDest: true,
          ignoreFiles,
          showReadyMessage: false,
        })
      }
      if (!existsSync(join(output, filename)))
        throw new Error('Missing extension archive after packaging')
    }
    // The desktop download guide exports the same verified build, without a CDN dependency.
    const bundled = join(root, 'apps/desktop/src-tauri/resources')
    mkdirSync(bundled, { recursive: true })
    copyFileSync(
      join(output, chromium),
      join(bundled, 'octsum-browser-extension.zip')
    )
    const bundledFirefox = join(bundled, 'octsum-browser-extension-firefox.xpi')
    if (firefoxSigned) copyFileSync(join(output, firefox), bundledFirefox)
    else removePackageFile(bundledFirefox)
    const files = [chromium, firefox]
    const result = {
      appVersion,
      extensionVersion: version,
      firefoxVersion,
      firefoxSigned,
      firefoxSourceHash,
      files,
      hashes: Object.fromEntries(
        files.map(name => [
          name,
          createHash('sha256')
            .update(readFileSync(join(output, name)))
            .digest('hex'),
        ])
      ),
    }
    writeFileSync(
      join(output, 'build.json'),
      JSON.stringify(result, null, 2) + '\n'
    )
    if (!firefoxSigned)
      process.stderr.write(
        'Firefox package is UNSIGNED: temporary testing only; configure WEB_EXT_API_KEY/WEB_EXT_API_SECRET for distribution.\n'
      )
    return result
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
}

export async function packageChromium({
  root = project,
  build = cmd.build,
} = {}) {
  const app = join(root, 'apps/browser-extension')
  const version = JSON.parse(
    readFileSync(join(root, 'package.json'), 'utf8')
  ).version
  const manifest = JSON.parse(
    readFileSync(join(app, 'dist/manifest.json'), 'utf8')
  )
  if (manifest.version !== version)
    throw new Error('Rebuild extension assets before packaging')
  const output = join(root, 'dist/extensions')
  mkdirSync(output, { recursive: true })
  removePackageFile(join(output, 'build.json'))
  const filename = `octsum-extension-${version}-chromium.zip`
  assertNoSigningCredentials(
    join(app, 'dist'),
    signingCredentialValues(localSigningConfiguration(root), process.env)
  )
  await build({
    sourceDir: join(app, 'dist'),
    artifactsDir: output,
    filename,
    overwriteDest: true,
    ignoreFiles: ['**/.*', '**/*.map', '**/*.pem', '**/*.key'],
    showReadyMessage: false,
  })
  const bundled = join(root, 'apps/desktop/src-tauri/resources')
  mkdirSync(bundled, { recursive: true })
  copyFileSync(
    join(output, filename),
    join(bundled, 'octsum-browser-extension.zip')
  )
  removePackageFile(join(bundled, 'octsum-browser-extension-firefox.xpi'))
  for (const name of readdirSync(output))
    if (name.endsWith('.xpi')) removePackageFile(join(output, name))
  const result = {
    appVersion: version,
    extensionVersion: version,
    files: [filename],
    hashes: {
      [filename]: createHash('sha256')
        .update(readFileSync(join(output, filename)))
        .digest('hex'),
    },
  }
  writeFileSync(
    join(output, 'build.json'),
    JSON.stringify(result, null, 2) + '\n'
  )
  const currentDirectory = filename.slice(0, -4)
  for (const entry of readdirSync(output, { withFileTypes: true })) {
    const name = entry.name
    if (name === filename || name === currentDirectory) continue

    if (/^octsum-extension-\d+\.\d+\.\d+-chromium\.zip$/.test(name)) {
      if (entry.isFile()) removePackageFile(join(output, name))
    } else if (
      entry.isDirectory() &&
      /^octsum-extension-\d+\.\d+\.\d+-chromium$/.test(name)
    ) {
      rmSync(join(output, name), { recursive: true, force: true })
    }
  }
  return result
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  packageChromium()
    .then(result =>
      process.stdout.write(JSON.stringify(result, null, 2) + '\n')
    )
    .catch(error => {
      process.stderr.write(error.message + '\n')
      process.exitCode = 1
    })
}
