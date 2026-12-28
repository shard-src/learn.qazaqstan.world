import { describe, expect, it } from 'vitest'
// Все словари импортируются явно: базовые собираются в index, маршрутные регистрируются
// при вычислении своего модуля — паритет должен проверять полный набор, а не только базу.
import { base } from './base'
import { cheats } from './cheats'
import { common } from './common'
import { course } from './course'
import { dictionary } from './dictionary'
import { games } from './games'
import { grammar } from './grammar'
import { lesson } from './lesson'
import { levels } from './levels'
import { notFound } from './notFound'
import { practice } from './practice'
import { progress } from './progress'
import { pwa } from './pwa'
import { settings } from './settings'
import { share } from './share'
import { shell } from './shell'
import { test } from './test'
import { messages } from './index'

const PLACEHOLDER = /\{(\w+)\}/g

function placeholders(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[1]).sort()
}

const dictionaries: Record<string, Record<string, { ru: string; en: string }>> = {
  base,
  cheats,
  common,
  course,
  dictionary,
  games,
  grammar,
  lesson,
  levels,
  notFound,
  practice,
  progress,
  pwa,
  settings,
  share,
  shell,
  test,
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

  it('каждый словарь зарегистрирован в общем реестре messages', () => {
    for (const [name, dict] of Object.entries(dictionaries)) {
      for (const [key, value] of Object.entries(dict)) {
        expect(messages[key], `${name}: ключ ${key} не зарегистрирован`).toEqual(value)
      }
    }
  })

  it('словари не дублируют ключи между собой', () => {
    const seen = new Map<string, string>()
    const duplicates: string[] = []
    for (const [name, dict] of Object.entries(dictionaries)) {
      for (const key of Object.keys(dict)) {
        const prev = seen.get(key)
        if (prev) duplicates.push(`${key}: ${prev} и ${name}`)
        else seen.set(key, name)
      }
    }
    expect(duplicates.sort()).toEqual([])
  })
})
