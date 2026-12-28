import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const src = readFileSync(fileURLToPath(new URL('./SaveImageButton.tsx', import.meta.url)), 'utf8')

describe('SaveImageButton: доступное имя из содержимого кнопки (WCAG 2.5.3)', () => {
  it('у кнопки нет отдельного доступного имени, которое могло бы разойтись с видимой подписью', () => {
    expect(src).not.toMatch(/\baria-label\b/)
  })

  it('подписи и подсказка берутся из saveImageLabels и выводятся в кнопку', () => {
    expect(src).toMatch(/import\s*\{[^}]*\bsaveImageLabels\b[^}]*\}\s*from\s*'@\/lib\/share'/)
    expect(src).toMatch(/saveImageLabels\(lang,\s*state\)/)
    expect(src).toMatch(/labels\.short/)
    expect(src).toMatch(/labels\.long/)
    expect(src).toMatch(/labels\.hint/)
    expect(src).toMatch(/className="sm:hidden"/)
    expect(src).toMatch(/className="hidden sm:inline"/)
    expect(src).toMatch(/sr-only/)
  })

  it('состояние «сохранено» показывает короткую подпись без отдельного доступного имени', () => {
    expect(src).toMatch(/state === 'saved' \? \(\s*<span>\{labels\.short\}<\/span>\s*\)/)
  })
})
