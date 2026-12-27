import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { settings as settingsMessages } from '@/i18n/settings'
import { installBlockState } from './Settings'

const src = readFileSync(fileURLToPath(new URL('./Settings.tsx', import.meta.url)), 'utf8')
const flat = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
const flatSrc = flat(src)

describe('настройки: блок установки приложения', () => {
  it('есть отложенное предложение браузера — кнопка установки', () => {
    expect(installBlockState({ installAvailable: true, standalone: false, iosSafari: false })).toBe('button')
  })

  it('предложения нет, это iOS Safari и приложение не установлено — короткая подсказка', () => {
    expect(installBlockState({ installAvailable: false, standalone: false, iosSafari: true })).toBe('ios-hint')
  })

  it('приложение уже установлено (standalone) — блок скрыт в любом состоянии', () => {
    expect(installBlockState({ installAvailable: false, standalone: true, iosSafari: false })).toBe('hidden')
    expect(installBlockState({ installAvailable: false, standalone: true, iosSafari: true })).toBe('hidden')
    expect(installBlockState({ installAvailable: true, standalone: true, iosSafari: false })).toBe('hidden')
  })

  it('нет предложения и это не iOS — блок скрыт, браузеру не обещаем лишнего', () => {
    expect(installBlockState({ installAvailable: false, standalone: false, iosSafari: false })).toBe('hidden')
  })

  it('кнопка вызывает promptInstall, подсказка iOS — отдельным текстом, ключи есть на ru и en', () => {
    expect(flatSrc).toContain('onClick={() => void promptInstall()}')
    expect(flatSrc).toContain("t('settings.install.iosHint')")
    expect(flatSrc).toContain('subscribePwaState')
    for (const key of [
      'settings.install.title',
      'settings.install.lead',
      'settings.install.action',
      'settings.install.iosHint',
    ] as const) {
      expect(settingsMessages[key].ru.length).toBeGreaterThan(0)
      expect(settingsMessages[key].en.length).toBeGreaterThan(0)
    }
  })
})

describe('настройки: порядок блоков и напоминания на первом экране', () => {
  it('«Напоминания» — первый блок страницы, «Установка» условно между ним и «Основным»', () => {
    const ids = [
      'settings-reminders-title',
      'settings-install-title',
      'settings-general-title',
      'settings-sound-title',
      'settings-data-title',
      'settings-backup-title',
    ]
    const positions = ids.map((id) => flatSrc.indexOf(id))
    expect(positions.every((pos) => pos >= 0), 'не найден заголовок раздела настроек').toBe(true)
    // Напоминания первыми, ниже по странице — установка, основное, звук, данные и копия.
    for (let i = 0; i < positions.length - 1; i++) {
      expect(positions[i], ids[i] + ' должен идти раньше ' + ids[i + 1]).toBeLessThan(positions[i + 1])
    }
  })

  it('кнопка календаря идёт до уведомления в браузере, возможности напоминаний сохранены', () => {
    const calendar = flatSrc.indexOf("t('settings.reminders.calendar.add')")
    const browser = flatSrc.indexOf("t('settings.reminders.browser.title')")
    expect(calendar).toBeGreaterThan(0)
    expect(browser).toBeGreaterThan(calendar)
    for (const marker of [
      'settings-reminders-time',
      'settings-reminders-day-',
      'Notification.requestPermission()',
      'buildReminderIcs(',
      'ICS_FILE_NAME',
      'isQuietTime(reminders.time)',
      'nextReminderAt(',
      'handleEnabledChange',
      'handleCalendar',
      'settings.reminders.calendar.downloaded',
      'settings.reminders.calendar.failed',
      'settings.reminders.browser.denied',
      'settings.reminders.browser.dismissed',
      'settings.reminders.browser.next',
      'settings.reminders.quiet',
    ]) {
      expect(flatSrc, 'в настройках пропал элемент напоминаний: ' + marker).toContain(marker)
    }
  })
})
