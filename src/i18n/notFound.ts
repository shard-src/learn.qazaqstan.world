import type { Lang } from '@/lib/types'
import { registerMessages } from './registry'

/** Страница 404: тексты неизвестного маршрута. */
export const notFound = {
  'common.back': { ru: 'Назад', en: 'Back' },
  'common.notFound.lead': {
    ru: 'Такого адреса нет или он устарел. Откройте курс или вернитесь назад.',
    en: 'This address does not exist or is out of date. Open the course or go back.',
  },
  'common.notFound.course': { ru: 'К курсу', en: 'Go to course' },
} satisfies Record<string, Record<Lang, string>>

registerMessages(notFound)
