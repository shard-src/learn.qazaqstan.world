import { fileURLToPath } from 'node:url'
import { cpSync, existsSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Копирует data/ в dist/data/, чтобы сайт читал JSON и Markdown как обычные файлы.
 * В режиме разработки Vite и так отдаёт файлы из корня проекта.
 */
function copyData(): Plugin {
  return {
    name: 'copy-data',
    closeBundle() {
      const from = fileURLToPath(new URL('./data', import.meta.url))
      const to = fileURLToPath(new URL('./dist/data', import.meta.url))
      if (existsSync(from)) cpSync(from, to, { recursive: true })
    },
  }
}

export default defineConfig({
  // Относительные пути: сборка работает в любой подпапке, в том числе на GitHub Pages.
  base: './',
  plugins: [react(), tailwindcss(), copyData()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: { target: 'es2020', chunkSizeWarningLimit: 900 },
})