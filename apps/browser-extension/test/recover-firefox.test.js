import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  recoverSignedFirefox,
  verifyFirefoxContents,
} from '../scripts/recover-firefox.js'

async function fixture(t) {
  const sourceDir = mkdtempSync(join(tmpdir(), 'firefox-recovery-'))
  t.after(() => rmSync(sourceDir, { recursive: true, force: true }))
  const manifest = {
    version: '0.5.0',
    browser_specific_settings: { gecko: { id: 'octsum@octsum.com' } },
  }
  writeFileSync(
    join(sourceDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2)
  )
  writeFileSync(join(sourceDir, 'background.js'), 'current build')
  writeFileSync(join(sourceDir, 'debug.map'), 'excluded')
  const archive = new JSZip()
  archive.file('manifest.json', JSON.stringify(manifest))
  archive.file('background.js', 'current build')
  for (const name of ['mozilla.rsa', 'mozilla.sf', 'manifest.mf'])
    archive.file(`META-INF/${name}`, 'signature fixture')
  const bytes = await archive.generateAsync({ type: 'nodebuffer' })
  const version = {
    version: '0.5.0',
    channel: 'unlisted',
    is_disabled: false,
    file: {
      status: 'public',
      url: 'https://addons.mozilla.org/firefox/downloads/file/123/signed.xpi',
      hash: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
    },
  }
  return {
    sourceDir,
    archive,
    bytes,
    version,
    environment: {
      WEB_EXT_API_KEY: 'test-key',
      WEB_EXT_API_SECRET: 'test-secret',
    },
  }
}

test('recovery verifies the signed source and retries read-only network failures', async t => {
  const f = await fixture(t)
  const calls = []
  const bytes = await recoverSignedFirefox({
    ...f,
    pause: async () => undefined,
    request: async (url, options) => {
      calls.push(url)
      assert.equal(options.method, undefined)
      if (calls.length === 1) throw new TypeError('fetch failed')
      return url.endsWith('.xpi')
        ? new globalThis.Response(f.bytes)
        : globalThis.Response.json({ results: [f.version] })
    },
  })
  assert.deepEqual(bytes, f.bytes)
  assert.equal(calls.length, 3)
})

test('same-version signed code cannot be reused after a local source change', async t => {
  const f = await fixture(t)
  writeFileSync(join(f.sourceDir, 'background.js'), 'changed locally')
  await assert.rejects(
    verifyFirefoxContents(f.bytes, f.sourceDir),
    /differs from current assets/
  )
})

test('recovery rejects missing files, extra files and unsigned archives', async t => {
  const f = await fixture(t)
  for (const mutation of ['missing', 'extra', 'unsigned']) {
    const zip = await JSZip.loadAsync(f.bytes)
    if (mutation === 'missing') zip.remove('background.js')
    if (mutation === 'extra') zip.file('extra.js', 'unexpected')
    if (mutation === 'unsigned') zip.remove('META-INF/mozilla.rsa')
    await assert.rejects(
      verifyFirefoxContents(
        await zip.generateAsync({ type: 'nodebuffer' }),
        f.sourceDir
      )
    )
  }
})

test('recovery rejects mismatched download hashes and unpublished versions', async t => {
  const f = await fixture(t)
  for (const status of ['unreviewed', 'public']) {
    const version = globalThis.structuredClone(f.version)
    version.file.status = status
    version.file.hash = 'sha256:wrong'
    await assert.rejects(
      recoverSignedFirefox({
        ...f,
        request: async url =>
          url.endsWith('.xpi')
            ? new globalThis.Response(f.bytes)
            : globalThis.Response.json({ results: [version] }),
      }),
      status === 'public' ? /checksum mismatch/ : /not ready/
    )
  }
})

test('recovery never sends signing authorization to a non-Mozilla download URL', async t => {
  const f = await fixture(t)
  f.version.file.url = 'https://example.com/signed.xpi'
  let calls = 0
  await assert.rejects(
    recoverSignedFirefox({
      ...f,
      request: async () => {
        calls++
        return globalThis.Response.json({ results: [f.version] })
      },
    }),
    /Unexpected Mozilla/
  )
  assert.equal(calls, 1)
})
