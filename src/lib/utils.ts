import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/**
 * twMerge не знает токены шкалы типографики (--text-display … --text-micro из @theme)
 * и принимает text-micro / text-caption за цвет: рядом с text-primary или text-muted-foreground
 * размер шрифта пропадал бы. Регистрируем токены как группу font-size.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['display', 'title', 'heading', 'body', 'label', 'caption', 'micro'] }],
    },
  },
})

/** Склеивает классы и убирает конфликтующие утилиты Tailwind. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
