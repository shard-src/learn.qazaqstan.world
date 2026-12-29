import { fileURLToPath } from 'node:url'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { Resvg } from '@resvg/resvg-js'
import { SEO_CSS } from './scripts/build-seo.mjs'
import {
  SEO_CSS_FILE,
  buildServiceWorkerScript,
  planCacheLists,
  serviceWorkerVersionHash,
} from './src/pwa/sw-core.js'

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
 * apple-touch-icon.png (180×180), icon-maskable-512.png (512×512). Бинарные файлы
 * в репозитории не хранятся.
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
      render('icon-maskable.svg', 'icon-maskable-512.png', 512)
    },
  }
}

/** Все файлы каталога рекурсивно, пути через «/» относительно dist. */
function listFiles(dir: string, prefix = ''): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...listFiles(path.join(dir, entry.name), rel))
    else if (entry.isFile()) files.push(rel)
  }
  return files
}

/**
 * Версия кэша оболочки: текст логики service worker (sw-core.js и sw-template.js),
 * содержимое файлов оболочки (кроме PNG-иконок: они рендерятся шрифтами ОС и различаются
 * между машинами), список данных для фоновой догрузки и содержимое seo.css (он отдаётся
 * cache-first из SHELL_CACHE, но генерируется после vite build, поэтому берём его исходник
 * SEO_CSS из scripts/build-seo.mjs). Изменение логики SW, оболочки или стилей SEO-страниц
 * меняет версию; сборка из одного и того же исходника даёт одну и ту же версию.
 */
function serviceWorkerVersion(
  outDir: string,
  precache: string[],
  warm: string[],
  core: string,
  template: string,
): string {
  const contents: Record<string, Uint8Array> = {}
  for (const file of precache) {
    if (!/\.(png|jpe?g|webp|ico)$/i.test(file)) {
      contents[file] = readFileSync(path.join(outDir, file))
    }
  }
  return serviceWorkerVersionHash({
    core,
    template,
    precache,
    warm,
    contents,
    extra: { [SEO_CSS_FILE]: SEO_CSS },
  })
}

/**
 * CSS-бандл не блокирует первую отрисовку: заставка из index.html рисуется сразу по получении HTML,
 * а стили приложения подключаются, как только догрузятся (preload as=style → stylesheet).
 * CSS (≈21 kB gzip) в разы меньше главного JS-чанка, поэтому к отрисовке приложения он уже готов.
 * onerror ставит ссылке data-error='': src/lib/boot-splash.ts по ней понимает, что стили не
 * загрузились, и не снимает заставку (приложение не показывается без стилей), а показывает
 * сообщение с перезагрузкой.
 */
function asyncCss(): Plugin {
  return {
    name: 'async-css',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return html.replace(
          /<link rel="stylesheet"([^>]*?)href="([^"]+)"([^>]*)>/g,
          (_match, before: string, href: string, after: string) =>
            `<link rel="preload" as="style"${before}href="${href}"${after} onload="this.onload=null;this.rel='stylesheet'" onerror="this.setAttribute('data-error','')"><noscript><link rel="stylesheet"${before}href="${href}"${after}></noscript>`,
        )
      },
    },
  }
}

/** Сабсеты Onest первого экрана (ru/en): cyrillic, cyrillic-ext и latin. */
export const PRELOAD_FONT_SUBSETS = ['cyrillic', 'cyrillic-ext', 'latin'] as const

/** Ссылки предзагрузки шрифтов по файлам сборки: ровно одна на сабсет, с CORS-режимом. */
export function fontPreloadLinks(assetFiles: Iterable<string>): string[] {
  const files = [...assetFiles]
  const links: string[] = []
  for (const subset of PRELOAD_FONT_SUBSETS) {
    const pattern = new RegExp(`^assets/onest-${subset}-wght-normal-[A-Za-z0-9_-]+\.woff2$`)
    const matches = files.filter((file) => pattern.test(file))
    if (matches.length !== 1) {
      throw new Error(
        `preload-fonts: ожидается ровно один файл шрифта «${subset}» в сборке, найдено ${matches.length}`,
      )
    }
    links.push(
      `<link rel="preload" href="./${matches[0]}" as="font" type="font/woff2" crossorigin />`,
    )
  }
  return links
}

/** Вставляет ссылки предзагрузки шрифтов в конец <body> собранного index.html. */
export function injectFontPreloads(html: string, assetFiles: Iterable<string>): string {
  const links = fontPreloadLinks(assetFiles)
  const match = /([ \t]*)<\/body>/.exec(html)
  if (!match) throw new Error('preload-fonts: в index.html нет </body>')
  const indent = match[1] as string
  const block = links.map((link) => `${indent}  ${link}`).join('\n')
  return html.slice(0, match.index) + `${block}\n${indent}</body>` + html.slice(match.index + match[0].length)
}

/**
 * Предзагружает шрифты первого экрана одновременно с CSS, чтобы текст приложения не
 * показывался системным шрифтом и не давал CLS при подмене. Только три сабсета главной
 * (ru/en); math, symbols, vietnamese и latin-ext докачиваются по unicode-range, когда в них
 * есть глифы. crossorigin обязателен: шрифты запрашиваются в CORS-режиме, без него браузер
 * скачал бы файл дважды (preload и @font-face с разными режимами).
 * Ссылки ставятся в конец <body>: preload as="font" в <head> в Chromium откладывает первую
 * отрисовку (FCP) примерно на 100 мс, а из конца <body> preload-сканер всё равно стартует
 * запросы шрифтов одновременно с CSS. Имена файлов хэшированные — берём их из бандла сборки
 * на этапе transformIndexHtml.
 */
function preloadFonts(): Plugin {
  return {
    name: 'preload-fonts',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        return injectFontPreloads(html, Object.keys(ctx.bundle ?? {}))
      },
    },
  }
}

/**
 * Генерирует dist/sw.js из src/pwa/sw-template.js и src/pwa/sw-core.js: подставляет
 * версию, precache оболочки и список фоновой догрузки данных. Должен идти последним:
 * порядок closeBundle совпадает с порядком плагинов — после copyData и socialImages.
 */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    closeBundle() {
      const root = fileURLToPath(new URL('.', import.meta.url))
      const outDir = path.join(root, 'dist')
      if (!existsSync(outDir)) return
      const { precache, warm } = planCacheLists(listFiles(outDir))
      const core = readFileSync(path.join(root, 'src', 'pwa', 'sw-core.js'), 'utf8')
      const template = readFileSync(path.join(root, 'src', 'pwa', 'sw-template.js'), 'utf8')
      const version = serviceWorkerVersion(outDir, precache, warm, core, template)
      writeFileSync(
        path.join(outDir, 'sw.js'),
        buildServiceWorkerScript({ version, precache, warm, core, template, seo: SEO_CSS }),
      )
    },
  }
}

export default defineConfig({
  // Относительные пути: сборка работает в любой подпапке, в том числе на GitHub Pages.
  base: './',
  plugins: [react(), tailwindcss(), copyData(), socialImages(), serviceWorker(), preloadFonts(), asyncCss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: { target: 'es2020', chunkSizeWarningLimit: 900 },
})
