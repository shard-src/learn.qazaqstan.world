import type { Lang } from '@/lib/types'

/** Оболочка приложения: нижняя навигация и шторка «Ещё». */
export const shell = {
  'nav.more': { ru: 'Ещё', en: 'More' },
  'nav.moreTitle': { ru: 'Все разделы', en: 'All sections' },
  'nav.moreLead': { ru: 'Дополнительные разделы тренажёра', en: 'More sections of the trainer' },
} satisfies Record<string, Record<Lang, string>>
