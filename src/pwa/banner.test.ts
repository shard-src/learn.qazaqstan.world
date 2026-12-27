import { describe, expect, it } from 'vitest'
import { bannerContent, isSettingsRoute } from './banner'

const route = (path: string) => ({ segments: path.split('/').filter(Boolean) })
const state = (patch: Partial<{ updateReady: boolean; installVisible: boolean }> = {}) => ({
  updateReady: false,
  installVisible: false,
  ...patch,
})

describe('видимость PWA-плашки', () => {
  it('на #/settings предложение установки скрыто, даже если браузер его прислал', () => {
    expect(bannerContent(state({ installVisible: true }), route('/settings'))).toEqual({
      update: false,
      install: false,
    })
  })

  it('на остальных маршрутах предложение установки видно', () => {
    for (const path of ['/', '/lesson/greetings/1', '/progress', '/dict', '/settings2']) {
      expect(bannerContent(state({ installVisible: true }), route(path))).toEqual({
        update: false,
        install: true,
      })
    }
  })

  it('обновление service worker видно на всех маршрутах, включая настройки', () => {
    for (const path of ['/', '/settings', '/lesson/greetings/1']) {
      expect(bannerContent(state({ updateReady: true }), route(path))).toEqual({
        update: true,
        install: false,
      })
    }
  })

  it('в настройках при обоих событиях остаётся только обновление', () => {
    expect(
      bannerContent(state({ updateReady: true, installVisible: true }), route('/settings')),
    ).toEqual({ update: true, install: false })
  })

  it('вне настроек обе плашки показываются вместе', () => {
    expect(
      bannerContent(state({ updateReady: true, installVisible: true }), route('/')),
    ).toEqual({ update: true, install: true })
  })

  it('без обновления и предложения установки показывать нечего', () => {
    expect(bannerContent(state(), route('/'))).toEqual({ update: false, install: false })
  })

  it('isSettingsRoute узнаёт настройки и не путает их с похожими путями', () => {
    expect(isSettingsRoute(route('/settings'))).toBe(true)
    expect(isSettingsRoute(route('/settings/reminders'))).toBe(true)
    expect(isSettingsRoute(route('/'))).toBe(false)
    expect(isSettingsRoute(route('/settings2'))).toBe(false)
  })
})
