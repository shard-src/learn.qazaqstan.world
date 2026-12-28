import type { Lang } from '@/lib/types'
import { registerMessages } from './registry'

/** Раздел «Настройки»: напоминания, резервная копия и восстановление прогресса. */
export const settings = {
  'settings.lead': {
    ru: 'Оформление, звук, напоминания, данные.',
    en: 'Appearance, sound, reminders and data.',
  },
  'settings.general.title': { ru: 'Основное', en: 'General' },

  'settings.sound.title': { ru: 'Звук', en: 'Sound' },
  'settings.sound.lead': {
    ru: 'Озвучка слов и примеров записана заранее, поэтому работает в любом браузере. Если звук выключить, кнопки озвучки скрываются.',
    en: 'Word and example audio is pre-recorded, so it works in any browser. When sound is off, the audio buttons are hidden.',
  },
  'settings.sound.enabled': { ru: 'Озвучка', en: 'Audio playback' },
  'settings.sound.enabledHint': {
    ru: 'Кнопки озвучки у слов, примеров и заданий.',
    en: 'Audio buttons next to words, examples and tasks.',
  },
  'settings.sound.rate': { ru: 'Скорость озвучки', en: 'Playback speed' },
  'settings.sound.rate.normal': { ru: '1×', en: '1×' },
  'settings.sound.rate.slow': { ru: '0,8×', en: '0.8×' },

  'settings.reminders.title': { ru: 'Напоминания', en: 'Reminders' },
  'settings.reminders.lead': {
    ru: 'Напоминание в выбранное время: календарь работает всегда, уведомление в браузере — пока приложение открыто.',
    en: 'Reminder at your chosen time: the calendar works any time, the browser notification only while the app is open.',
  },
  'settings.reminders.time': { ru: 'Время напоминания', en: 'Reminder time' },
  'settings.reminders.days': { ru: 'Дни', en: 'Days' },
  'settings.reminders.days.daily': { ru: 'Каждый день', en: 'Every day' },
  'settings.reminders.days.weekdays': { ru: 'По будням', en: 'Weekdays' },
  'settings.reminders.days.weekends': { ru: 'По выходным', en: 'Weekends' },
  'settings.reminders.quiet': {
    ru: 'Ночью, с 22:00 до 8:00, напоминания не приходят — выберите время днём.',
    en: 'No reminders at night, from 22:00 to 08:00 — pick a daytime hour.',
  },
  'settings.reminders.browser.title': { ru: 'Уведомление в браузере', en: 'Browser notification' },
  'settings.reminders.browser.label': { ru: 'Показывать уведомление', en: 'Show a notification' },
  'settings.reminders.browser.hint': {
    ru: 'Уведомление придёт, только если приложение открыто — во вкладке или в установленном приложении. Закрытое приложение браузер не разбудит.',
    en: 'The notification arrives only while the app is open — in a tab or as the installed app. The browser cannot wake a closed app.',
  },
  'settings.reminders.browser.denied': {
    ru: 'Браузер запретил уведомления для этого сайта. Разрешите их в настройках сайта (значок замка в адресной строке → «Уведомления») и включите переключатель снова.',
    en: 'The browser has blocked notifications for this site. Allow them in the site settings (the lock icon in the address bar → Notifications) and turn the switch on again.',
  },
  'settings.reminders.browser.dismissed': {
    ru: 'Уведомление не включено: без разрешения браузер его не покажет. Разрешите уведомления в запросе браузера и включите переключатель снова.',
    en: 'The notification is off: without permission the browser will not show it. Allow notifications in the browser prompt and turn the switch on again.',
  },
  'settings.reminders.browser.next': {
    ru: 'Следующее напоминание — {when}.',
    en: 'Next reminder: {when}.',
  },
  'settings.reminders.notification.title': {
    ru: 'Пора позаниматься казахским',
    en: 'Time to practise Kazakh',
  },
  'settings.reminders.notification.body': {
    ru: 'Сегодняшняя цель дня ещё не выполнена. Загляните в тренажёр — пара минут сейчас поддержат темп.',
    en: 'Today’s goal is not reached yet. Open the trainer — a couple of minutes now will keep your pace.',
  },
  'settings.reminders.calendar.title': { ru: 'Напоминание в календаре', en: 'Calendar reminder' },
  'settings.reminders.calendar.hint': {
    ru: 'Файл .ics: повторяющееся событие и напоминание за 10 минут. Работает при закрытом сайте.',
    en: 'An .ics file: a repeating event and a reminder 10 minutes before. Works even when the site is closed.',
  },
  'settings.reminders.calendar.add': { ru: 'Добавить в календарь', en: 'Add to calendar' },
  'settings.reminders.calendar.eventTitle': { ru: 'Казахский: позаниматься', en: 'Kazakh: practise' },
  'settings.reminders.calendar.eventDescription': {
    ru: 'Напоминание от тренажёра казахского языка: не забудьте позаниматься сегодня.',
    en: 'A reminder from the Kazakh trainer: remember to practise today.',
  },
  'settings.reminders.calendar.downloaded': {
    ru: 'Файл напоминания скачан — откройте его, чтобы добавить событие в календарь.',
    en: 'Reminder file downloaded — open it to add the event to your calendar.',
  },
  'settings.reminders.calendar.failed': {
    ru: 'Не удалось собрать файл напоминания: проверьте время и дни.',
    en: 'Could not build the reminder file: check the time and days.',
  },

  'settings.install.title': { ru: 'Приложение на устройстве', en: 'App on your device' },
  'settings.install.lead': {
    ru: 'Установите тренажёр на устройство: он открывается с домашнего экрана и работает как обычное приложение, без адресной строки.',
    en: 'Install the trainer on your device: it opens from your home screen and works like a regular app, without the address bar.',
  },
  'settings.install.action': { ru: 'Установить приложение', en: 'Install the app' },
  'settings.install.iosHint': {
    ru: 'Чтобы установить приложение, нажмите «Поделиться» в Safari и выберите «На экран „Домой“».',
    en: 'To install the app, tap Share in Safari and choose “Add to Home Screen”.',
  },

  'settings.backup.title': { ru: 'Восстановление из резервной копии', en: 'Restore from backup' },
  'settings.backup.lead': {
    ru: 'Перед загрузкой прогресса из файла и перед сбросом тренажёр сам сохраняет резервную копию. Её можно вернуть.',
    en: 'Before uploading progress from a file and before a reset, the trainer saves a backup automatically. You can bring it back.',
  },
  'settings.backup.restore': { ru: 'Восстановить из резервной копии', en: 'Restore from backup' },
  'settings.backup.none': {
    ru: 'Резервной копии пока нет: она появится после загрузки прогресса из файла или сброса.',
    en: 'No backup yet: one appears after uploading progress from a file or after a reset.',
  },
  'settings.backup.dialogTitle': { ru: 'Восстановить прогресс из копии?', en: 'Restore progress from the backup?' },
  'settings.backup.dialogTextWithDate': {
    ru: 'Копия от {date}. Текущий прогресс будет заменён данными из копии — сначала скачайте его файлом, если он ещё нужен. Отменить восстановление будет нельзя.',
    en: 'Backup from {date}. Your current progress will be replaced with the backup data — download it as a file first if you still need it. The restore cannot be undone.',
  },
  'settings.backup.dialogTextNoDate': {
    ru: 'Текущий прогресс будет заменён данными из резервной копии — сначала скачайте его файлом, если он ещё нужен. Отменить восстановление будет нельзя.',
    en: 'Your current progress will be replaced with the backup data — download it as a file first if you still need it. The restore cannot be undone.',
  },
  'settings.backup.savedAt': { ru: 'Копия от {date}', en: 'Backup from {date}' },
  'settings.backup.note': {
    ru: 'Перед восстановлением текущий прогресс сохраняется запасной копией, но хранится только состояние перед последним восстановлением. Если текущий прогресс может понадобиться, скачайте его файлом.',
    en: 'Before restoring, the current progress is saved as a spare copy, but only the state before the latest restore is kept. If you may need the current progress, download it as a file.',
  },
  'settings.backup.downloadCurrent': { ru: 'Скачать текущий прогресс', en: 'Download current progress' },
  'settings.backup.cancel': { ru: 'Отмена', en: 'Cancel' },
  'settings.backup.confirm': { ru: 'Восстановить', en: 'Restore' },
  'settings.backup.restored': {
    ru: 'Прогресс восстановлен из резервной копии.',
    en: 'Progress restored from the backup.',
  },
  'settings.backup.empty': {
    ru: 'Резервная копия пропала или пуста — восстанавливать нечего.',
    en: 'The backup is gone or empty — nothing to restore.',
  },
  'settings.backup.invalid': {
    ru: 'Резервная копия повреждена или в неизвестном формате — прогресс не изменён.',
    en: 'The backup is damaged or in an unknown format — progress was not changed.',
  },
  'settings.backup.saveFailed': {
    ru: 'Не удалось записать прогресс в браузер — прогресс не изменён.',
    en: 'Could not write progress to the browser — progress was not changed.',
  },
  'settings.backup.backupFailed': {
    ru: 'Не удалось сохранить текущий прогресс перед восстановлением — восстановление отменено, прогресс не изменён.',
    en: 'Could not keep the current progress before restoring — the restore was cancelled and progress was not changed.',
  },
  'settings.backup.currentDownloaded': {
    ru: 'Текущий прогресс скачан файлом.',
    en: 'Current progress downloaded as a file.',
  },
} satisfies Record<string, Record<Lang, string>>

registerMessages(settings)
