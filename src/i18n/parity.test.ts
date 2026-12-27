import { describe, expect, it } from 'vitest'
import { messages } from './index'

const PLACEHOLDER = /\{(\w+)\}/g

function placeholders(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[1]).sort()
}

describe('словари i18n', () => {
  const entries = Object.entries(messages)

  it('ключи сообщений не пустые', () => {
    expect(entries.length).toBeGreaterThan(0)
    for (const [key, value] of entries) {
      expect(key.trim().length, `пустой ключ: ${JSON.stringify(key)}`).toBeGreaterThan(0)
      expect(value, `нет перевода для ключа "${key}"`).toBeDefined()
    }
  })

  it('у каждого ключа есть непустые строки ru и en', () => {
    for (const [key, value] of entries) {
      expect(typeof value.ru, `${key}: ru должен быть строкой`).toBe('string')
      expect(typeof value.en, `${key}: en должен быть строкой`).toBe('string')
      expect(value.ru.trim().length, `${key}: пустой перевод ru`).toBeGreaterThan(0)
      expect(value.en.trim().length, `${key}: пустой перевод en`).toBeGreaterThan(0)
    }
  })

  it('наборы плейсхолдеров в ru и en совпадают', () => {
    for (const [key, value] of entries) {
      expect(placeholders(value.en), `${key}: плейсхолдеры ru и en расходятся`).toEqual(placeholders(value.ru))
    }
  })
})
