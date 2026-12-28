import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { translate } from '@/app/i18n'
import { pwa as pwaMessages } from '@/i18n/pwa'
import { Boot } from './Boot'
import { StoreProvider } from './store'

// Состояние PWA подменяется в тесте: проверяем связку Boot → RouterProvider → PwaBanner,
// не поднимая service worker и системный диалог установки.
const mocks = vi.hoisted(() => ({
  pwa: { updateReady: false, updating: false, installVisible: false, installAvailable: false },
}))

vi.mock('@/pwa/controller', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/pwa/controller')>()
  return {
    ...actual,
    subscribePwaState: () => () => {},
    getPwaState: () => mocks.pwa,
  }
})

const dict = pwaMessages as Record<string, { ru: string; en: string }>
const t = (key: string) => dict[key]?.ru ?? key

function memoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
  }
}

/** Композиция Boot под StoreProvider при заданном хеше и состоянии PWA. */
function renderBoot(hash: string, pwa: Partial<typeof mocks.pwa> = {}): string {
  Object.assign(
    mocks.pwa,
    { updateReady: false, updating: false, installVisible: false, installAvailable: false },
    pwa,
  )
  vi.stubGlobal('window', {
    location: { hash, search: '' },
    localStorage: memoryStorage(),
  })
  // Язык страницы: в Node есть глобальный navigator с английской локалью — фиксируем русскую.
  vi.stubGlobal('navigator', { language: 'ru' })
  return renderToStaticMarkup(
    h(StoreProvider, null, h(Boot, null, h('main', null, 'содержимое страницы'))),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Boot: плашка установки PWA зависит от маршрута', () => {
  it('на #/settings предложение установки скрыто, хотя браузер его прислал', () => {
    const html = renderBoot('#/settings', { installVisible: true, installAvailable: true })
    // Boot отрисовал экран загрузки данных (SSR), но не плашку установки.
    expect(html).toContain(translate('ru', 'common.loading'))
    expect(html).not.toContain(t('pwa.install.availableShort'))
    expect(html).not.toContain(t('pwa.install.available'))
    expect(html).not.toContain(t('pwa.install.action'))
  })

  it('на главной предложение установки показывается плашкой', () => {
    const html = renderBoot('#/', { installVisible: true, installAvailable: true })
    expect(html).toContain(t('pwa.install.availableShort'))
    expect(html).toContain(t('pwa.install.action'))
  })

  it('на #/settings уведомление об обновлении остаётся видимым', () => {
    const html = renderBoot('#/settings', { updateReady: true })
    expect(html).toContain(t('pwa.update.availableShort'))
    expect(html).toContain(t('pwa.update.action'))
  })
})
