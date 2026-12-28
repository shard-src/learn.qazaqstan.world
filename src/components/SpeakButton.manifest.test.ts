import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

/*
 * Кнопка озвучки зависит от манифеста: пока манифест в пути или не пришёл, клипа нет и
 * без системного голоса кнопка не отрисовывается; когда манифест приходит позже, кнопка
 * появляется. Загрузчик занятия манифест не ждёт — эти сценарии проверяются здесь.
 */

const VALID = {
  version: 1,
  voice: 'edge:kk-KZ-AigulNeural',
  words: {
    'animals:акула': { w: 'b0dc8829a7.mp3', e: 'd7cb8fcf04.mp3' },
  },
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial))
  return {
    data,
    getItem: (key: string) => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
  }
}

const fakeWindow = {
  speechSynthesis: {
    getVoices: () => [],
    addEventListener: () => {},
    removeEventListener: () => {},
    cancel: () => {},
    speak: () => {},
  },
}

function stubFetch(impl: (url: string) => Promise<unknown>) {
  const fn = vi.fn((input: unknown) => impl(String(input)))
  vi.stubGlobal('fetch', fn)
  return fn
}

async function fresh() {
  vi.resetModules()
  const audio = await import('@/lib/audio')
  const { I18nProvider } = await import('@/app/i18n')
  const { SpeakButton } = await import('./SpeakButton')
  return { audio, I18nProvider, SpeakButton }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('кнопка озвучки: манифест приходит позже или не приходит', () => {
  it('до прихода манифеста кнопки нет, после позднего ответа — появляется', async () => {
    vi.stubGlobal('localStorage', memoryStorage())
    vi.stubGlobal('window', fakeWindow)
    const { audio, I18nProvider, SpeakButton } = await fresh()
    let resolveFetch: (value: unknown) => void = () => {}
    stubFetch(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve
        }),
    )
    const render = () =>
      renderToStaticMarkup(
        h(I18nProvider, { lang: 'ru', children: h(SpeakButton, { text: 'акула', wordId: 'animals:акула' }) }),
      )

    const loading = audio.loadAudioManifest()
    expect(render(), 'без манифеста и системного голоса кнопки быть не должно').toBe('')

    resolveFetch({ ok: true, status: 200, json: async () => VALID })
    await loading
    expect(audio.getAudioManifestState().settled).toBe(true)
    const html = render()
    expect(html).toContain('<button')
    expect(html).toContain('title="Прослушать"')
    expect(html).toContain('<span lang="kk">акула</span>')
  })

  it('манифест не пришёл: кнопки нет, состояние settled, исключений нет', async () => {
    vi.stubGlobal('localStorage', memoryStorage())
    vi.stubGlobal('window', fakeWindow)
    const { audio, I18nProvider, SpeakButton } = await fresh()
    stubFetch(async () => {
      throw new TypeError('Failed to fetch')
    })
    const render = () =>
      renderToStaticMarkup(
        h(I18nProvider, { lang: 'ru', children: h(SpeakButton, { text: 'акула', wordId: 'animals:акула' }) }),
      )

    await expect(audio.loadAudioManifest()).resolves.toBeNull()
    expect(audio.getAudioManifestState()).toEqual({ manifest: null, settled: true })
    expect(() => render()).not.toThrow()
    expect(render()).toBe('')
  })
})
