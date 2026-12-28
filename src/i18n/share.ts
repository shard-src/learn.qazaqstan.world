import type { Lang } from '@/lib/types'
import { registerMessages } from './registry'

/** Шаринг результатов: кнопка, карточка-картинка и тексты для итогов урока, теста и игры. */
export const share = {
  // Шаринг результата: кнопка, подтверждение и запасное поле для копирования.
  'share.button': { ru: 'Поделиться', en: 'Share' },
  'share.copied': { ru: 'Скопировано', en: 'Copied' },
  'share.manualLabel': { ru: 'Текст для отправки', en: 'Text to share' },
  'share.copyFailed': {
    ru: 'Не удалось скопировать автоматически — текст выделен, скопируйте его вручную.',
    en: 'Could not copy automatically — the text is selected, copy it manually.',
  },

  // Карточка результата картинкой: кнопка, подтверждение, ошибка и тексты на самой картинке.
  'share.card.button': { ru: 'Сохранить картинку', en: 'Save image' },
  'share.card.buttonShort': { ru: 'Картинка', en: 'Save image' },
  'share.card.buttonHint': { ru: ' — сохранить картинку результата', en: ' — save the result card' },
  'share.card.savedShort': { ru: 'Сохранено', en: 'Saved' },
  'share.card.saved': { ru: 'Картинка сохранена', en: 'Image saved' },
  'share.card.failed': {
    ru: 'Не удалось создать картинку. Попробуйте ещё раз.',
    en: 'Could not create the image. Please try again.',
  },
  'share.card.tagline': { ru: 'Тренажёр казахского языка', en: 'Kazakh language trainer' },
  'share.card.lesson': { ru: 'Урок {n} · {topic}', en: 'Lesson {n} · {topic}' },
  'share.card.practice': { ru: '{mode} · {topic}', en: '{mode} · {topic}' },
  'share.card.pct': { ru: '{pct} %', en: '{pct}%' },
// Текст для шаринга итога игры: без адреса — для системного окна, адрес передаётся полем url.
  'games.share.text': {
    ru: 'Игра «{game}»: {score} {unit} (рекорд {best}).',
    en: 'Game “{game}”: {score} {unit} (best {best}).',
  },
  'games.share.title': {
    ru: 'Игра «{game}»',
    en: 'Game “{game}”',
  },
// Текст для шаринга итога теста уровня: без адреса — для системного окна,
  // ссылка с подписью — отдельным ключом для буфера обмена и ручного поля.
  'levels.share.text': {
    ru: 'Мой уровень казахского по КАЗТЕСТ: {level} ({pct} %).',
    en: 'My Kazakh level on KAZTEST: {level} ({pct}%).',
  },
  'levels.share.failed': {
    ru: 'Казахский язык: тест КАЗТЕСТ {level} — {pct} %.',
    en: 'Kazakh language: KAZTEST {level} test — {pct}%.',
  },
  'levels.share.link': {
    ru: 'Проверь свой: {url}',
    en: 'Check yours: {url}',
  },
  'levels.share.title': {
    ru: 'Мой уровень казахского: {level}',
    en: 'My Kazakh level: {level}',
  },
} satisfies Record<string, Record<Lang, string>>

registerMessages(share)
