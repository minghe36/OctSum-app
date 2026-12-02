import JSZip from 'jszip'
import { JwtApiAuth } from 'web-ext/util/submit-addon'
import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { URL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { readFileSync, readdirSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'

/** Recover a completed signing request without resubmitting an immutable version. */
export async function recoverSignedFirefox({
  sourceDir,
  environment,
  request = globalThis.fetch,
  pause = () => setTimeout(1000),
}) {
  const manifest = JSON.parse(
    readFileSync(join(sourceDir, 'manifest.json'), 'utf8')
  )
  const id = manifest.browser_specific_settings?.gecko?.id
  if (!id) throw new Error('Firefox manifest is missing its add-on ID')
  const auth = new JwtApiAuth({
    apiKey: environment.WEB_EXT_API_KEY,
    apiSecret: environment.WEB_EXT_API_SECRET,
  })
  const get = async url => {
    const parsed = new URL(url)
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'addons.mozilla.org'
    )
      throw new Error('Unexpected Mozilla recovery URL')
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await request(url, {
          headers: { Authorization: await auth.getAuthHeader() },
          signal: globalThis.AbortSignal.timeout(30000),
        })
        if (
          attempt < 2 &&
          (response.status === 429 || response.status >= 500)
        ) {
          await response.body?.cancel()
          await pause()
          continue
        }
        return response
      } catch (error) {
        if (attempt >= 2) throw error
        await pause()
      }
    }
  }
  let version
  let page = `https://addons.mozilla.org/api/v5/addons/addon/${encodeURIComponent(id)}/versions/?filter=all_with_unlisted`
  for (let count = 0; page && count < 5; count++) {
    const response = await get(page)
    if (response.status === 404) return null
    if (!response.ok)
      throw new Error(`Mozilla recovery HTTP ${response.status}`)
    const data = await response.json()
    version = data.results?.find(item => item.version === manifest.version)
    if (version) break
    page = data.next
  }
  if (!version) return null
  if (
    version.channel !== 'unlisted' ||
    version.is_disabled ||
    version.file?.status !== 'public'
  )
    throw new Error(
      'Existing Firefox version is not ready for signed distribution'
    )
  const response = await get(version.file.url)
  if (!response.ok)
    throw new Error(`Mozilla XPI download HTTP ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  const hash = createHash('sha256').update(bytes).digest('hex')
  if (`sha256:${hash}` !== version.file.hash)
    throw new Error('Mozilla XPI checksum mismatch')
  await verifyFirefoxContents(bytes, sourceDir)
  return bytes
}

export async function verifyFirefoxContents(bytes, sourceDir) {
  const archive = await JSZip.loadAsync(bytes)
  for (const name of [
    'META-INF/mozilla.rsa',
    'META-INF/mozilla.sf',
    'META-INF/manifest.mf',
  ])
    if (!archive.file(name))
      throw new Error('Mozilla XPI signature files are missing')
  const expected = new Map()
  const visit = (directory, prefix = '') => {
    for (const name of readdirSync(directory)) {
      if (name.startsWith('.') || /\.(map|pem|key)$/.test(name)) continue
      const path = join(directory, name)
      const stat = lstatSync(path)
      if (stat.isSymbolicLink())
        throw new Error('Firefox source contains symbolic links')
      if (stat.isDirectory()) visit(path, `${prefix}${name}/`)
      else if (stat.isFile()) expected.set(prefix + name, readFileSync(path))
    }
  }
  visit(sourceDir)
  for (const [name, entry] of Object.entries(archive.files)) {
    if (entry.dir || name.startsWith('META-INF/')) continue
    const local = expected.get(name)
    if (
      !local ||
      (entry.unsafeOriginalName && entry.unsafeOriginalName !== name)
    )
      throw new Error(
        'Signed Firefox version differs from current assets; increment the App version'
      )
    const data = await entry.async('nodebuffer')
    // Mozilla normalizes JSON formatting when signing the manifest.
    const matches =
      name === 'manifest.json'
        ? isDeepStrictEqual(
            JSON.parse(local.toString()),
            JSON.parse(data.toString())
          )
        : local.equals(data)
    if (!matches)
      throw new Error(
        'Signed Firefox version differs from current assets; increment the App version'
      )
    expected.delete(name)
  }
  if (expected.size)
    throw new Error('Signed Firefox XPI is missing current assets')
}
