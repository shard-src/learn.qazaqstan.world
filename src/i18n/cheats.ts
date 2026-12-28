import type { Lang } from '@/lib/types'
import { registerMessages } from './registry'

/** Раздел «Шпаргалки». */
export const cheats = {
  'cheats.lead': {
    ru: 'Короткие памятки: таблицы, списки и тренажёр с пропусками. Переводы можно скрыть и проверить себя.',
    en: 'Short reference sheets: tables, lists and a fill-in drill. Hide the translations to test yourself.',
  },
  'cheats.list': { ru: 'Список шпаргалок', en: 'Cheat sheet list' },
  'cheats.filter': { ru: 'Уровень', en: 'Level' },
  'cheats.all': { ru: 'Все', en: 'All' },
  'cheats.empty': { ru: 'Для этого уровня шпаргалок пока нет', en: 'No cheat sheets for this level yet' },
  'cheats.emptyHint': {
    ru: 'Выберите другой уровень или сбросьте фильтры.',
    en: 'Pick another level or reset the filters.',
  },
  'cheats.resetFilter': { ru: 'Сбросить фильтры', en: 'Reset filters' },
  'cheats.back': { ru: 'К шпаргалкам', en: 'Back to cheat sheets' },
  'cheats.selfCheck': { ru: 'Скрыть переводы', en: 'Hide translations' },
  'cheats.selfCheckHint': {
    ru: 'Нажмите на ячейку, чтобы показать её перевод',
    en: 'Select a cell to reveal its translation',
  },
  'cheats.reveal': { ru: 'Показать перевод', en: 'Show translation' },
  'cheats.revealed': { ru: 'Перевод показан', en: 'Translation shown' },
  'cheats.drill': { ru: 'Тренажёр: вставьте пропуск', en: 'Drill: fill in the gap' },
  'cheats.drillHint': {
    ru: 'Введите недостающие буквы и нажмите Enter.',
    en: 'Type the missing letters and press Enter.',
  },
  'cheats.keyboard.label': { ru: 'Казахские буквы', en: 'Kazakh letters' },
  'cheats.drillCheck': { ru: 'Проверить', en: 'Check' },
  'cheats.drillNext': { ru: 'Следующее слово', en: 'Next word' },
  'cheats.drillFinish': { ru: 'Завершить', en: 'Finish' },
  'cheats.drillDone': { ru: 'Тренажёр пройден', en: 'Drill complete' },
  'cheats.drillRestart': { ru: 'Пройти ещё раз', en: 'Restart the drill' },
  'cheats.drillCorrect': { ru: 'Верно', en: 'Correct' },
  'cheats.drillWrong': { ru: 'Неверно', en: 'Wrong' },
  'cheats.drillAnswer': { ru: 'Ответ', en: 'Answer' },
  'cheats.drillLayout': {
    ru: 'Похоже, не та раскладка клавиатуры. Переключитесь на казахскую и попробуйте снова.',
    en: 'Looks like the wrong keyboard layout. Switch to Kazakh and try again.',
  },
  'cheats.drillClose': {
    ru: 'Почти верно: опечатка в одну букву.',
    en: 'Almost right: a one-letter typo.',
  },
  'cheats.drillCount': { ru: '{i} из {n}', en: '{i} of {n}' },
  'cheats.next': { ru: 'Следующая шпаргалка', en: 'Next cheat sheet' },
  'cheats.prev': { ru: 'Предыдущая шпаргалка', en: 'Previous cheat sheet' },
  'cheats.notFound': { ru: 'Шпаргалка не найдена', en: 'Cheat sheet not found' },
  'cheats.count.one': { ru: '{n} шпаргалка', en: '{n} cheat sheet' },
  'cheats.count.few': { ru: '{n} шпаргалки', en: '{n} cheat sheets' },
  'cheats.count.many': { ru: '{n} шпаргалок', en: '{n} cheat sheets' },
  'cheats.print': { ru: 'Печать', en: 'Print' },
  'cheats.drillPrint': { ru: 'Тренажёр: ответы', en: 'Drill: answers' },
} satisfies Record<string, Record<Lang, string>>

registerMessages(cheats)
