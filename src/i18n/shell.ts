import type { Lang } from '@/lib/types'

/** Оболочка приложения: нижняя навигация и шторка «Ещё». */
export const shell = {
  'cheats.title': { ru: 'Шпаргалки', en: 'Cheat sheets' },
  'games.title': { ru: 'Игры', en: 'Games' },
  'games.name.pairs': { ru: 'Пары', en: 'Pairs' },
  'games.name.speed': { ru: 'Скорость', en: 'Speed' },
  'games.name.assemble': { ru: 'Собери слово', en: 'Build the word' },
  'games.name.endings': { ru: 'Окончания', en: 'Endings' },
  'games.name.sort': { ru: 'Сортировка', en: 'Sorting' },
  'games.name.find': { ru: 'Найди слова', en: 'Word search' },
  'games.name.reveal': { ru: 'Открой слово', en: 'Reveal the word' },
  'levels.title': { ru: 'Уровни', en: 'Levels' },
  'level.name.a1': { ru: 'Начальный', en: 'Beginner' },
  'level.name.a2': { ru: 'Базовый', en: 'Elementary' },
  'level.name.b1': { ru: 'Средний', en: 'Intermediate' },
  'level.name.b2': { ru: 'Выше среднего', en: 'Upper-intermediate' },
  'level.name.c1': { ru: 'Высокий', en: 'Advanced' },
  'levels.current': { ru: 'Ваш уровень', en: 'Your level' },
  'practice.title': { ru: 'Тренажёр', en: 'Practice' },
  'test.title': { ru: 'Тест уровня', en: 'Level test' },
  'nav.more': { ru: 'Ещё', en: 'More' },
  'nav.moreTitle': { ru: 'Все разделы', en: 'All sections' },
  'nav.moreLead': { ru: 'Дополнительные разделы тренажёра', en: 'More sections of the trainer' },
} satisfies Record<string, Record<Lang, string>>
