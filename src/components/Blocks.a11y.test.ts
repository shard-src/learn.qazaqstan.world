import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { lesson } from '@/i18n/lesson'
import { Blocks, type BlockItem, type BlocksProps } from './Blocks'

// Оценки — из i18n занятия: так же их передают Session.tsx и AssembleGame.tsx.
const labels = {
  answer: 'Ваш ответ',
  bank: 'Доступные блоки',
  empty: 'Нажимайте на блоки, чтобы собрать ответ',
  keys: '← → переставляют блок, Backspace возвращает последний',
  right: lesson['lesson.right'].ru,
  wrong: lesson['lesson.wrong'].ru,
}

const bank: BlockItem[] = [
  { text: 'Сәлем', punct: ',' },
  { text: 'әлем', punct: '!' },
]

function render(props: Partial<BlocksProps> = {}): string {
  return renderToStaticMarkup(h(Blocks, { bank, answer: [], onChange: () => {}, labels, ...props }))
}

interface Button {
  attrs: string
  inner: string
}

function buttonsOf(html: string): Button[] {
  const out: Button[] = []
  const re = /<button\b([^>]*)>([\s\S]*?)<\/button>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) out.push({ attrs: m[1] ?? '', inner: m[2] ?? '' })
  return out
}

/** Текст кнопки без разметки: то, что скринридер читает как доступное имя (без aria-label). */
function nameOf(button: Button): string {
  return button.inner.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '')
}

/** Видимая часть кнопки — без sr-only-фрагмента. */
function visibleOf(button: Button): string {
  return nameOf({ attrs: button.attrs, inner: button.inner.replace(/<span class="sr-only">[\s\S]*?<\/span>/g, '') })
}

describe('блоки слов: доступное имя из содержимого, а не из aria-label', () => {
  it('ни у одной кнопки блока нет aria-label — ни в банке, ни в строке ответа', () => {
    const html = render({ answer: [0, 1], marks: ['right', 'wrong'], checked: true })
    const buttons = buttonsOf(html)
    expect(buttons).toHaveLength(4)
    for (const button of buttons) {
      expect(button.attrs, button.inner.slice(0, 80)).not.toMatch(/\baria-label=/)
    }
  })

  it('в банке имя даёт казахское слово в узле lang="kk" и знак препинания', () => {
    const buttons = buttonsOf(render())
    expect(buttons).toHaveLength(2)
    expect(buttons.map(nameOf)).toEqual(['Сәлем,', 'әлем!'])
    for (const [i, button] of buttons.entries()) {
      const item = bank[i] as BlockItem
      expect(button.inner).toContain('<span lang="kk">' + item.text + '</span>')
      expect(button.inner).toContain('<span>' + item.punct + '</span>')
      expect(button.inner).not.toContain('sr-only')
    }
  })

  it('при hidePunct знак препинания в банке не рендерится и в имя не попадает', () => {
    const buttons = buttonsOf(render({ hidePunct: true }))
    expect(buttons).toHaveLength(2)
    expect(buttons.map(nameOf)).toEqual(['Сәлем', 'әлем'])
    for (const [i, button] of buttons.entries()) {
      const item = bank[i] as BlockItem
      expect(button.inner).toContain('<span lang="kk">' + item.text + '</span>')
      expect(button.inner).not.toContain(item.punct as string)
    }
  })

  it('в строке ответа оценка добавляется sr-only-фрагментом, видимый текст и иконки не меняются', () => {
    const html = render({ answer: [0, 1], marks: ['right', 'wrong'], checked: true })
    const placed = buttonsOf(html).filter((button) => /\bdata-placed="true"/.test(button.attrs))
    expect(placed).toHaveLength(2)

    const [right, wrong] = placed as [Button, Button]
    expect(right.attrs).toContain('data-state="right"')
    expect(right.inner).toContain('<span lang="kk">Сәлем</span>')
    expect(right.inner).toContain('<span class="sr-only"> — ' + labels.right + '</span>')
    expect(right.inner).toMatch(/<svg[^>]*aria-hidden="true"/)
    expect(nameOf(right)).toBe('Сәлем, — ' + labels.right)
    expect(visibleOf(right)).toBe('Сәлем,')

    expect(wrong.attrs).toContain('data-state="wrong"')
    expect(wrong.inner).toContain('<span lang="kk">әлем</span>')
    expect(wrong.inner).toContain('<span class="sr-only"> — ' + labels.wrong + '</span>')
    expect(wrong.inner).toMatch(/<svg[^>]*aria-hidden="true"/)
    expect(nameOf(wrong)).toBe('әлем! — ' + labels.wrong)
    expect(visibleOf(wrong)).toBe('әлем!')
  })

  it('без оценки sr-only-фрагмента нет — имя равно слову и знаку', () => {
    const html = render({ answer: [0], checked: true })
    const placed = buttonsOf(html).filter((button) => /\bdata-placed="true"/.test(button.attrs))
    expect(placed).toHaveLength(1)
    expect((placed[0] as Button).inner).not.toContain('sr-only')
    expect(nameOf(placed[0] as Button)).toBe('Сәлем,')
  })

  it('разметка sr-only не меняет классы и атрибуты кнопок блоков', () => {
    const html = render({ answer: [0], marks: ['right'], checked: true })
    const placed = buttonsOf(html).filter((button) => /\bdata-placed="true"/.test(button.attrs))
    expect((placed[0] as Button).attrs).toContain('class="word-block min-w-touch"')
    expect((placed[0] as Button).attrs).toContain('disabled=""')
    const bankButtons = buttonsOf(html).filter((button) => !/\bdata-placed="true"/.test(button.attrs))
    expect(bankButtons).toHaveLength(2)
    expect(bankButtons[0]?.attrs).toContain('class="word-block min-w-touch"')
    expect(bankButtons[0]?.attrs).toContain('data-used="true"')
    expect(bankButtons[0]?.attrs).toContain('aria-hidden="true"')
  })
})
