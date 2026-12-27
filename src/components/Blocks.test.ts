import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const src = readFileSync(fileURLToPath(new URL('./Blocks.tsx', import.meta.url)), 'utf8')
const css = readFileSync(fileURLToPath(new URL('../index.css', import.meta.url)), 'utf8')

/** Открывающие теги <name …> с учётом фигурных скобок в атрибутах (стрелки, объекты). */
function tagsOf(text: string, name: string): string[] {
  const tags: string[] = []
  const re = new RegExp('<' + name + '\\b', 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    let depth = 0
    let i = m.index + m[0].length
    for (; i < text.length; i++) {
      const ch = text[i]
      if (ch === '{') depth += 1
      else if (ch === '}' && depth > 0) depth -= 1
      else if (ch === '>' && depth === 0) break
    }
    tags.push(text.slice(m.index, i + 1))
  }
  return tags
}

function classesOf(tag: string): string[] {
  const m = tag.match(/className="([^"]*)"/)
  return m ? m[1].split(/\s+/).filter(Boolean) : []
}

describe('блоки слов: тач-цель не меньше 44×44 px', () => {
  const blocks = tagsOf(src, 'button').filter((tag) => classesOf(tag).includes('word-block'))

  it('в банке и в строке ответа оба блока — кнопки .word-block', () => {
    expect(blocks).toHaveLength(2)
  })

  it('каждый блок получает минимальную ширину из токена --size-touch (44 px)', () => {
    for (const tag of blocks) {
      expect(classesOf(tag), 'нет min-w-touch: ' + tag.slice(0, 120)).toContain('min-w-touch')
      expect(tag, 'исключение из тач-целей: ' + tag.slice(0, 120)).not.toContain('data-touch="exempt"')
    }
  })

  it('токены задают 44 px по обеим сторонам: --size-touch и --size-word-block', () => {
    expect(css).toMatch(/--size-touch:\s*2\.75rem/)
    expect(css).toMatch(/--size-word-block:\s*2\.75rem/)
    expect(css).toMatch(/--spacing-touch:\s*var\(--size-touch\)/)
    const block = css.match(/\.word-block \{([^}]*)\}/)
    expect(block, 'не найдено правило .word-block').not.toBeNull()
    expect((block as RegExpMatchArray)[1]).toMatch(/min-height:\s*var\(--size-word-block\)/)
  })

  it('между блоками банка и строки ответа зазор не меньше 8 px (gap-2)', () => {
    const bank = src.match(/aria-label=\{labels\.bank\}\s+className="([^"]+)"/)
    expect(bank, 'не найдена группа банка').not.toBeNull()
    expect(((bank as RegExpMatchArray)[1] ?? '').split(/\s+/)).toEqual(
      expect.arrayContaining(['flex', 'flex-wrap', 'gap-2']),
    )
    expect(src).toMatch(/answer-line[^']*\bgap-2\b/)
  })
})
