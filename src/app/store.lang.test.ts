import { describe, expect, it } from 'vitest'
import { langFromSearch } from './store'

describe('langFromSearch', () => {
  it('берёт язык из ?lang=en и ?lang=ru', () => {
    expect(langFromSearch('?lang=en')).toBe('en')
    expect(langFromSearch('?lang=ru')).toBe('ru')
  })

  it('игнорирует неизвестные значения и пустой параметр', () => {
    expect(langFromSearch('?lang=xx')).toBeNull()
    expect(langFromSearch('?lang=')).toBeNull()
    expect(langFromSearch('?lang')).toBeNull()
    expect(langFromSearch('')).toBeNull()
    expect(langFromSearch('?foo=1')).toBeNull()
  })

  it('не зависит от соседних параметров', () => {
    expect(langFromSearch('?lang=en&foo=1')).toBe('en')
    expect(langFromSearch('?foo=1&lang=ru&bar=2')).toBe('ru')
  })

  it('регистр значения важен: EN и Ru игнорируются', () => {
    expect(langFromSearch('?lang=EN')).toBeNull()
    expect(langFromSearch('?lang=Ru')).toBeNull()
    expect(langFromSearch('?lang=eN')).toBeNull()
    expect(langFromSearch('?LANG=en')).toBeNull()
  })
})
