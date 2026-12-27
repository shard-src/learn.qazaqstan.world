import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const bootSplashSrc = read('./boot-splash.ts')
const htmlSrc = read('../../index.html')
const mainSrc = read('../main.tsx')
const viteSrc = read('../../vite.config.ts')

describe('заставка: ожидание CSS и ошибка загрузки', () => {
  it('removeBootSplash не снимает заставку по таймауту — только после применения CSS', () => {
    expect(bootSplashSrc).not.toContain('STYLE_WAIT_MS')
    expect(bootSplashSrc).not.toContain('setTimeout')
    expect(bootSplashSrc).toContain('requestAnimationFrame(tick)')
    expect(bootSplashSrc).toContain('links.every(isApplied)')
  })

  it('ошибка загрузки CSS оставляет заставку с сообщением, а не приложение без стилей', () => {
    expect(viteSrc).toContain("onerror=\"this.setAttribute('data-error','')\"")
    expect(bootSplashSrc).toContain('hasFailed(links)')
    expect(bootSplashSrc).toContain('showSplashError(splash)')
    expect(htmlSrc).toContain('role="alert"')
  })
})

describe('заставка: без JS виден noscript', () => {
  it('заставка включается только классом js, текст noscript — видимый блок', () => {
    expect(htmlSrc).toContain('html.js #boot-splash')
    expect(htmlSrc).toContain("root.classList.add('js')")
    expect(htmlSrc).toContain('class="bs-noscript"')
    expect(htmlSrc).toContain('Для работы тренажёра нужен JavaScript')
    expect(htmlSrc).toMatch(/#boot-splash \{[^}]*display: none;/)
  })
})

describe('заставка: таймер 12 с страхует и зависший запрос данных (повторная проверка на 30 с)', () => {
  it('main.tsx ставит метку data-app-boot, таймер её проверяет', () => {
    expect(mainSrc).toContain("document.documentElement.dataset.appBoot = '1'")
    expect(htmlSrc).toContain("hasAttribute('data-app-boot')")
  })

  it('если бандл стартовал и React отрисовал экран, ошибка на 12 с откладывается до 30 с', () => {
    expect(htmlSrc).toContain("document.documentElement.hasAttribute('data-app-boot') && root && root.childElementCount > 0")
    expect(htmlSrc).toContain('setTimeout(bootSplashError, 18000)')
    expect(htmlSrc).toContain('}, 12000);')
    expect(htmlSrc).toContain('function bootSplashError()')
    expect(htmlSrc).toContain('bootSplashError();')
    // Повторная проверка не перетирает уже показанную ошибку и не трогает снятую заставку.
    expect(htmlSrc).toContain("if (!splash || splash.getAttribute('data-state') === 'error') return;")
  })

  it('ErrorBoundary при ошибке рендера снимает заставку (иначе ErrorFallback скрыт)', () => {
    const ebSrc = read('../components/ErrorBoundary.tsx')
    expect(ebSrc).toContain("import { removeBootSplash } from '@/lib/boot-splash'")
    expect(ebSrc).toContain('removeBootSplash()')
  })
})

describe('заставка: токены синхронизированы с src/index.css', () => {
  it('в index.html указан источник истины и совпадают значения --bs-highlight', () => {
    expect(htmlSrc).toContain('Источник истины — src/index.css')
    expect(htmlSrc).toContain('--bs-highlight: oklch(1 0 0 / 0.7);')
    expect(htmlSrc).toContain('--bs-highlight: oklch(1 0 0 / 0.06);')
  })
})
