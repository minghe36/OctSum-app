import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'node:path'
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@app/ui': resolve(import.meta.dirname, '../../packages/ui/src'),
      '@app/i18n': resolve(import.meta.dirname, '../../packages/i18n/src'),
    },
  },
  build: {
    rolldownOptions: {
      input: {
        popup: resolve(import.meta.dirname, 'popup.html'),
        cookies: resolve(import.meta.dirname, 'cookies.html'),
        background: resolve(import.meta.dirname, 'src/background.js'),
      },
      output: {
        entryFileNames: chunk =>
          chunk.name === 'background'
            ? 'background.js'
            : 'assets/[name]-[hash].js',
      },
    },
  },
})
