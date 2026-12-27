import { useLayoutEffect, useState, type RefObject } from 'react'
import { cn } from '@/lib/utils'

/** Казахские буквы, которых нет на стандартной клавиатуре. */
export const KAZAKH_LETTERS = ['ә', 'і', 'ң', 'ғ', 'ү', 'ұ', 'қ', 'ө', 'һ'] as const

export interface CaretInsert {
  /** Новое значение поля. */
  value: string
  /** Позиция курсора после вставки. */
  caret: number
}

/**
 * Вставляет символ в позицию курсора, заменяя выделенный фрагмент.
 * Чистая функция: позиции за границами строки обрезаются по её длине.
 */
export function insertAtCaret(value: string, start: number, end: number, char: string): CaretInsert {
  const length = value.length
  const from = Math.max(0, Math.min(start, length))
  const to = Math.max(from, Math.min(end, length))
  return {
    value: value.slice(0, from) + char + value.slice(to),
    caret: from + char.length,
  }
}

interface KazakhKeyboardProps {
  /** Поле ввода, в которое вставляются буквы. */
  inputRef: RefObject<HTMLInputElement | null>
  /** Новое значение поля: родитель обновляет состояние, а курсор компонент возвращает сам. */
  onInsert: (value: string) => void
  /** Подпись группы кнопок для скринридера. */
  label: string
  className?: string
}

/**
 * Панель казахских букв ә і ң ғ ү ұ қ ө һ для полей ввода.
 * Видна на всех устройствах: на стандартной раскладке этих букв нет.
 * Кнопки не забирают фокус и не отправляют форму, поэтому обычная
 * клавиатура и позиция курсора сохраняются.
 */
export function KazakhKeyboard({ inputRef, onInsert, label, className }: KazakhKeyboardProps) {
  // Позиция курсора, которую нужно вернуть после того, как родитель обновит value.
  const [caret, setCaret] = useState<number | null>(null)

  useLayoutEffect(() => {
    if (caret === null) return
    const input = inputRef.current
    if (input) {
      input.focus()
      input.setSelectionRange(caret, caret)
    }
    setCaret(null)
  }, [caret, inputRef])

  const insert = (char: string) => {
    const input = inputRef.current
    if (!input || input.disabled) return
    // У неактивного поля позиция курсора недостоверна — дописываем в конец.
    const focused = document.activeElement === input
    const start = focused ? (input.selectionStart ?? input.value.length) : input.value.length
    const end = focused ? (input.selectionEnd ?? start) : input.value.length
    const next = insertAtCaret(input.value, start, end, char)
    onInsert(next.value)
    setCaret(next.caret)
  }

  return (
    <div role="group" aria-label={label} className={cn('flex flex-wrap gap-1.5', className)}>
      {KAZAKH_LETTERS.map((char) => (
        <button
          key={char}
          type="button"
          lang="kk"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => insert(char)}
          className="kk h-11 min-w-11 rounded-lg border bg-card px-2 text-base font-medium hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {char}
        </button>
      ))}
    </div>
  )
}
