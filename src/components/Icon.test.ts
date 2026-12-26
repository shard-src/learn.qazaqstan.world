import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ICONS } from './Icon'

const DATA_ROOT = fileURLToPath(new URL('../../data/', import.meta.url))

function readJson<T>(rel: string): T {
  return JSON.parse(readFileSync(path.join(DATA_ROOT, rel), 'utf8')) as T
}

describe('иконки тем и шпаргалок', () => {
  it('все имена иконок из данных есть в реестре', () => {
    const course = readJson<{ categories: { icon: string }[] }>('course.json')
    const index = readJson<{ items: { icon?: string }[] }>('cheatsheets/index.json')
    const sheets = readdirSync(path.join(DATA_ROOT, 'cheatsheets'))
      .filter((name) => name.endsWith('.json') && name !== 'index.json')
      .map((name) => readJson<{ icon?: string }>('cheatsheets/' + name))
    const names = [...course.categories, ...index.items, ...sheets].map((item) => item.icon)
    expect(names.filter((name) => !name || !(name in ICONS))).toEqual([])
  })
})
