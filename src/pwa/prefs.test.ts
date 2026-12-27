import { describe, expect, it } from 'vitest'
import { PWA_STORAGE_KEY, readPwaPrefs, shouldOfferInstall, writePwaPrefs } from './prefs'

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
  }
}

describe('настройки PWA в localStorage', () => {
  it('хранит выбор в отдельном ключе и не трогает прогресс kazakh-trainer-v1', () => {
    const storage = memoryStorage({ 'kazakh-trainer-v1': '{"xp":1}' })
    writePwaPrefs(storage, { install: 'dismissed' })
    expect(PWA_STORAGE_KEY).not.toBe('kazakh-trainer-v1')
    expect(storage.getItem(PWA_STORAGE_KEY)).toBe('{"install":"dismissed"}')
    expect(storage.getItem('kazakh-trainer-v1')).toBe('{"xp":1}')
  })

  it('читает сохранённый выбор и переживает мусор', () => {
    expect(readPwaPrefs(memoryStorage({ [PWA_STORAGE_KEY]: '{"install":"installed"}' }))).toEqual({
      install: 'installed',
    })
    expect(readPwaPrefs(memoryStorage({ [PWA_STORAGE_KEY]: 'не json' }))).toEqual({})
    expect(readPwaPrefs(memoryStorage({ [PWA_STORAGE_KEY]: '{"install":"что-то"}' }))).toEqual({})
    expect(readPwaPrefs(memoryStorage())).toEqual({})
    expect(readPwaPrefs(null)).toEqual({})
  })

  it('закрытое предложение установки больше не показывается', () => {
    expect(shouldOfferInstall({})).toBe(true)
    expect(shouldOfferInstall({ install: 'dismissed' })).toBe(false)
    // после установки приложение могут удалить и предложить установить заново
    expect(shouldOfferInstall({ install: 'installed' })).toBe(true)
  })

  it('запись не падает без хранилища и с ошибкой хранилища', () => {
    expect(() => writePwaPrefs(null, { install: 'dismissed' })).not.toThrow()
    const broken = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    }
    expect(() => writePwaPrefs(broken, { install: 'dismissed' })).not.toThrow()
  })
})
