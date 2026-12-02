import process from 'node:process'
import { build } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
export async function buildContent(
  root = resolve(fileURLToPath(new URL('..', import.meta.url))),
  outDir = resolve(root, 'dist')
) {
  for (const name of ['bilibili', 'youtube'])
    await build({
      configFile: false,
      root,
      plugins: [tailwindcss()],
      build: {
        outDir,
        emptyOutDir: false,
        rolldownOptions: {
          input: resolve(root, `src/${name}-content.js`),
          output: {
            format: 'iife',
            codeSplitting: false,
            entryFileNames: `${name}-content.js`,
          },
        },
      },
    })
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await buildContent()
