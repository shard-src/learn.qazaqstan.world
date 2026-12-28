import { describe, expect, it } from 'vitest'
import { messages } from '@/i18n'
import {
  BASE_DICTIONARY_MODULES,
  MAIN_DYNAMIC_RULES,
  collectAchievementKeys,
  collectKeysForFiles,
  collectStaticGraph,
  matchDynamicRule,
} from './keys-analyzer'

// Стража главного чанка: импортируем ТОЛЬКО базовый @/i18n (без маршрутных словарей)
// и проверяем ключи всех модулей, которые статически попадают в главный чанк от main.tsx.
const mainGraph = collectStaticGraph('main.tsx')
const { literals, dynamics } = collectKeysForFiles(mainGraph)

describe('словари главного чанка', () => {
  it('в статическом графе main.tsx только базовые словари', () => {
    const i18nModules = [...mainGraph].filter((rel) => rel.startsWith('i18n/')).sort()
    expect(i18nModules).toEqual([...BASE_DICTIONARY_MODULES].sort())
  })

  it('все литеральные ключи модулей главного чанка есть в базовых словарях', () => {
    const missing: string[] = []
    for (const literal of literals) {
      const where = `${literal.file}:${literal.line}`
      if (literal.plural) {
        for (const form of ['one', 'few', 'many']) {
          if (!messages[`${literal.key}.${form}`]) missing.push(`${literal.key}.${form} (${where})`)
        }
      } else if (!messages[literal.key]) {
        missing.push(`${literal.key} (${where})`)
      }
    }
    expect([...new Set(missing)].sort()).toEqual([])
  })

  it('ключи достижений из src/lib/achievements.ts есть в базовых словарях', () => {
    const { exact, plural } = collectAchievementKeys()
    const missing: string[] = []
    for (const key of exact) if (!messages[key]) missing.push(key)
    for (const key of plural) {
      for (const form of ['one', 'few', 'many']) {
        if (!messages[`${key}.${form}`]) missing.push(`${key}.${form}`)
      }
    }
    expect(missing.sort()).toEqual([])
  })

  it('все динамические ключи модулей главного чанка перечислены явными правилами', () => {
    const problems: string[] = []
    for (const key of dynamics) {
      const rule = matchDynamicRule(MAIN_DYNAMIC_RULES, key)
      const where = `${key.file}:${key.line} (${key.expr})`
      if (!rule) {
        problems.push(`неизвестный динамический ключ ${where}`)
        continue
      }
      if (rule.prefix && rule.checkPrefix !== false) {
        const hasKeys = Object.keys(messages).some((messageKey) => messageKey.startsWith(rule.prefix as string))
        if (!hasKeys) problems.push(`нет ключей с префиксом ${rule.prefix} для ${where}`)
      }
    }
    expect(problems.sort()).toEqual([])
  })

  it('заголовки страниц и названия игр/уровней перенесены в базовые словари', () => {
    for (const key of ['test.title', 'games.title', 'practice.title', 'levels.title', 'cheats.title', 'nav.achievements']) {
      expect(messages[key], key).toBeDefined()
    }
    for (const id of ['pairs', 'speed', 'assemble', 'endings', 'sort', 'find', 'reveal']) {
      expect(messages[`games.name.${id}`], `games.name.${id}`).toBeDefined()
    }
    for (const level of ['a1', 'a2', 'b1', 'b2', 'c1']) {
      expect(messages[`level.name.${level}`], `level.name.${level}`).toBeDefined()
    }
  })
})
