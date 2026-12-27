import { fileURLToPath } from 'node:url'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { Resvg } from '@resvg/resvg-js'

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

/**
 * Рендерит PNG-картинки для шаринга и иконок из SVG-исходников в src/assets/
 * и кладёт их в dist/: og-image.png (1200×630), icon-192.png, icon-512.png,
 * apple-touch-icon.png (180×180). Бинарные файлы в репозитории не хранятся.
 */
function socialImages(): Plugin {
  return {
    name: 'social-images',
    apply: 'build',
    closeBundle() {
      const root = fileURLToPath(new URL('.', import.meta.url))
      const outDir = path.join(root, 'dist')
      mkdirSync(outDir, { recursive: true })

      // Шрифт Onest из node_modules через fontFiles. В @resvg/resvg-js 2.6.2 файлы woff2 из fontFiles
      // не загружаются (проверено: рендер с ними и без них совпадает), поэтому реально берётся
      // системный шрифт из списка font-family в SVG: Segoe UI на Windows, DejaVu Sans на Linux.
      // Казахские буквы есть в обоих; если resvg научится читать woff2, Onest подхватится сам.
      const fontDir = path.join(root, 'node_modules', '@fontsource-variable', 'onest', 'files')
      const fontFiles = [
        'onest-cyrillic-wght-normal.woff2',
        'onest-cyrillic-ext-wght-normal.woff2',
        'onest-latin-wght-normal.woff2',
      ]
        .map((name) => path.join(fontDir, name))
        .filter((file) => existsSync(file))

      const render = (svg: string, png: string, width: number) => {
        const image = new Resvg(readFileSync(path.join(root, 'src', 'assets', svg)), {
          fitTo: { mode: 'width', value: width },
          font: {
            fontFiles,
            loadSystemFonts: true,
            defaultFontFamily: 'Onest',
          },
        }).render()
        writeFileSync(path.join(outDir, png), image.asPng())
      }

      render('og.svg', 'og-image.png', 1200)
      render('icon.svg', 'icon-192.png', 192)
      render('icon.svg', 'icon-512.png', 512)
      render('icon.svg', 'apple-touch-icon.png', 180)
    },
  }
}

export default defineConfig({
  // Относительные пути: сборка работает в любой подпапке, в том числе на GitHub Pages.
  base: './',
  plugins: [react(), tailwindcss(), copyData(), socialImages()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: { target: 'es2020', chunkSizeWarningLimit: 900 },
})
