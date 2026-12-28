import '@/i18n/settings'
import '@/i18n/progress'
import { CalendarPlus, CircleCheck, CircleX, Download, Info, RotateCcw, Trash, Upload } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react'
import { useI18n, type I18n } from '@/app/i18n'
import { useStore } from '@/app/store'
import { backupFileName, downloadText, exportFileName } from '@/components/download'
import { goalChoices } from '@/components/progress/model'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  preloadDialog,
} from '@/components/ui/lazy-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Switch } from '@/components/ui/switch'
import { useSoundPrefs } from '@/lib/audio'
import {
  REMINDERS_CHANGED_EVENT,
  readLastNotified,
  readReminders,
  writeReminders,
  type ReminderDays,
  type ReminderSettings,
} from '@/lib/reminders'
import { IMPORT_LIMIT, exportState, readBackupInfo, todayCount, todayKey, type BackupInfo } from '@/lib/store'
import type { SoundRate } from '@/lib/prefs'
import { getPwaState, isIosSafari, isStandaloneApp, promptInstall, subscribePwaState } from '@/pwa/controller'
import type { Lang, ThemeMode } from '@/lib/types'
import { cn } from '@/lib/utils'
import {
  calendarReminderNotice,
  installBlockState,
  nextReminderHint,
  reminderTimeChange,
  remindersView,
  resolveNotificationToggle,
  type InstallBlockState,
  type Notice,
  type RemindersView,
} from './settings-state'

const THEMES: readonly ThemeMode[] = ['auto', 'light', 'dark']
const LANGS: readonly Lang[] = ['ru', 'en']
const DAYS: readonly ReminderDays[] = ['daily', 'weekdays', 'weekends']
const SOUND_RATES: readonly SoundRate[] = [0.8, 1]

type Translate = I18n['t']

/**
 * Общий вид варианта в группах выбора (радио). Зона нажатия — вся строка (min-h-11 ≥ 44 px),
 * поэтому сам кружок RadioGroupItem 16 px помечен data-touch="exempt" (DESIGN.md, раздел 12).
 * Фокус с клавиатуры виден на всей строке, а не только на кружке.
 */
function optionClass(active: boolean): string {
  return cn(
    'flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-input px-4 py-3 has-[:focus-visible]:border-ring has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
    active ? 'border-primary bg-accent text-accent-foreground' : 'bg-card hover:bg-accent/60',
  )
}

/** Ошибки localStorage (приватный режим) не должны ронять страницу настроек. */
function storageOrNull(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** Поддерживает ли браузер Notification API. */
function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

function permissionNow(): NotificationPermission | 'unsupported' {
  return notificationsSupported() ? Notification.permission : 'unsupported'
}

function formatMoment(lang: Lang, ms: number): string {
  return new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms))
}

function formatNext(lang: Lang, ms: number): string {
  return new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms))
}

/** Строка результата действия: успех или ошибка с понятным текстом. */
function NoticeLine({ notice }: { notice: Notice | null }) {
  if (!notice) return null
  return (
    <p
      className={cn(
        'rise flex items-start gap-2 rounded-md border px-4 py-3 text-caption',
        notice.kind === 'error' ? 'border-destructive/40 bg-danger-soft' : 'border-success/40 bg-success-soft',
      )}
    >
      {notice.kind === 'error' ? (
        <CircleX className="mt-1 size-4 shrink-0 text-destructive" aria-hidden="true" />
      ) : (
        <CircleCheck className="mt-1 size-4 shrink-0 text-success" aria-hidden="true" />
      )}
      <span>{notice.text}</span>
    </p>
  )
}

export interface RemindersSectionProps {
  t: Translate
  reminders: ReminderSettings
  view: RemindersView
  nextText: string | null
  notice: Notice | null
  onTimeChange: (event: ChangeEvent<HTMLInputElement>) => void
  onDaysChange: (days: ReminderDays) => void
  onCalendar: () => void
  onToggle: (checked: boolean) => void
}

/** Раздел «Напоминания»: время, дни, файл календаря и уведомление в браузере. Без хуков — проверяется рендером. */
export function RemindersSection({
  t,
  reminders,
  view,
  nextText,
  notice,
  onTimeChange,
  onDaysChange,
  onCalendar,
  onToggle,
}: RemindersSectionProps) {
  const { quiet, calendarDisabled, browserVisible, notificationOn, alert } = view
  return (
    <section aria-labelledby="settings-reminders-title">
      <h2 id="settings-reminders-title" className="text-title">
        {t('settings.reminders.title')}
      </h2>
      <p className="mt-1 max-w-prose text-muted-foreground">{t('settings.reminders.lead')}</p>
      <div className="clay mt-4 flex flex-col gap-3 p-4 sm:gap-6 sm:p-6">
        <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:gap-8">
          <div className="flex flex-col items-start gap-2">
            <label htmlFor="settings-reminders-time" className="text-heading">
              {t('settings.reminders.time')}
            </label>
            <Input
              id="settings-reminders-time"
              type="time"
              value={reminders.time}
              onChange={onTimeChange}
              aria-describedby={quiet ? 'settings-reminders-quiet' : undefined}
              className="h-control-lg w-36"
            />
          </div>
          <div className="flex min-w-0 flex-col gap-2 sm:gap-3">
            <h3 id="settings-reminders-days-label" className="text-heading">
              {t('settings.reminders.days')}
            </h3>
            <RadioGroup
              aria-labelledby="settings-reminders-days-label"
              value={reminders.days}
              onValueChange={(value) => onDaysChange(value as ReminderDays)}
              className="grid gap-2 sm:grid-cols-3"
            >
              {DAYS.map((day) => (
                <Label
                  key={day}
                  htmlFor={`settings-reminders-day-${day}`}
                  className={optionClass(reminders.days === day)}
                >
                  <RadioGroupItem id={`settings-reminders-day-${day}`} value={day} data-touch="exempt" />
                  <span className="font-medium">{t(`settings.reminders.days.${day}`)}</span>
                </Label>
              ))}
            </RadioGroup>
          </div>
        </div>

        {quiet ? (
          <p
            id="settings-reminders-quiet"
            className="rise flex items-start gap-2 rounded-md border border-warning/40 bg-warning-soft px-4 py-3 text-caption"
          >
            <Info className="mt-1 size-4 shrink-0 text-warning" aria-hidden="true" />
            <span>{t('settings.reminders.quiet')}</span>
          </p>
        ) : null}

        {/* Календарь — выше уведомлений в браузере: это единственный канал, который работает при закрытом приложении. */}
        <div className="flex flex-col gap-3 border-t pt-3 sm:pt-6">
          <h3 className="text-heading">{t('settings.reminders.calendar.title')}</h3>
          <div>
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              disabled={calendarDisabled}
              onClick={onCalendar}
            >
              <CalendarPlus className="size-4" aria-hidden="true" />
              {t('settings.reminders.calendar.add')}
            </Button>
          </div>
          <p className="max-w-prose text-caption text-muted-foreground">{t('settings.reminders.calendar.hint')}</p>
          <div aria-live="polite" role="status">
            <NoticeLine notice={notice} />
          </div>
        </div>

        {browserVisible ? (
          <div className="flex flex-col gap-3 border-t pt-3 sm:pt-6">
            <h3 className="text-heading">{t('settings.reminders.browser.title')}</h3>
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <label htmlFor="settings-reminders-enabled" className="cursor-pointer font-medium">
                  {t('settings.reminders.browser.label')}
                </label>
                <p id="settings-reminders-enabled-hint" className="mt-1 text-caption text-muted-foreground">
                  {t('settings.reminders.browser.hint')}
                </p>
              </div>
              <label
                htmlFor="settings-reminders-enabled"
                className="grid min-h-11 min-w-11 shrink-0 cursor-pointer place-items-center"
              >
                <Switch
                  id="settings-reminders-enabled"
                  checked={notificationOn}
                  aria-describedby="settings-reminders-enabled-hint"
                  onCheckedChange={onToggle}
                />
              </label>
            </div>
            {alert !== null ? (
              <p
                role="alert"
                className="rise flex items-start gap-2 rounded-md border border-destructive/40 bg-danger-soft px-4 py-3 text-caption"
              >
                <CircleX className="mt-1 size-4 shrink-0 text-destructive" aria-hidden="true" />
                <span>
                  {alert === 'denied'
                    ? t('settings.reminders.browser.denied')
                    : t('settings.reminders.browser.dismissed')}
                </span>
              </p>
            ) : null}
            <div aria-live="polite" role="status">
              {nextText !== null ? (
                <p className="text-caption text-muted-foreground">{nextText}</p>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  )
}

export interface InstallSectionProps {
  t: Translate
  state: InstallBlockState
}

/** Блок «Приложение на устройстве»: кнопка установки, подсказка iOS или скрыт. Без хуков — проверяется рендером. */
export function InstallSection({ t, state }: InstallSectionProps) {
  if (state === 'hidden') return null
  return (
    <section aria-labelledby="settings-install-title">
      <h2 id="settings-install-title" className="text-title">
        {t('settings.install.title')}
      </h2>
      <div className="clay mt-4 flex flex-col gap-4 p-4 sm:p-6">
        {state === 'button' ? (
          <>
            <p className="max-w-prose text-muted-foreground">{t('settings.install.lead')}</p>
            <div>
              <Button type="button" className="w-full sm:w-auto" onClick={() => void promptInstall()}>
                <Download className="size-4" aria-hidden="true" />
                {t('settings.install.action')}
              </Button>
            </div>
          </>
        ) : (
          <p className="max-w-prose text-muted-foreground">{t('settings.install.iosHint')}</p>
        )}
      </div>
    </section>
  )
}

/**
 * Страница «Настройки»: оформление, цель дня, пунктуация, напоминания и резервная копия.
 * Перенесена из блока настроек и данных на странице «Прогресс».
 */
export function SettingsPage() {
  const { state, update, setLang, setTheme, reset, importState, restoreBackup } = useStore()
  const { lang, t, plural } = useI18n()
  const sound = useSoundPrefs()
  const pwa = useSyncExternalStore(subscribePwaState, getPwaState, getPwaState)

  const [iosSafari] = useState(() =>
    typeof navigator === 'undefined' ? false : isIosSafari(navigator.userAgent, navigator.maxTouchPoints ?? 0),
  )
  const [standalone] = useState(() =>
    isStandaloneApp({
      matchMedia:
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? (query) => window.matchMedia(query)
          : undefined,
      standalone:
        typeof navigator !== 'undefined' &&
        (navigator as Navigator & { standalone?: boolean }).standalone === true,
    }),
  )
  const installState = installBlockState({
    installAvailable: pwa.installAvailable,
    standalone,
    iosSafari,
  })

  const [supported] = useState(notificationsSupported)
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(permissionNow)
  const [askResult, setAskResult] = useState<'denied' | 'dismissed' | null>(null)
  const [reminders, setReminders] = useState<ReminderSettings>(() => readReminders(storageOrNull()))
  const [reminderNotice, setReminderNotice] = useState<Notice | null>(null)
  const [dataNotice, setDataNotice] = useState<Notice | null>(null)
  const [backupNotice, setBackupNotice] = useState<Notice | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [backup, setBackup] = useState<BackupInfo>(() => readBackupInfo())
  const fileRef = useRef<HTMLInputElement>(null)
  const resetRef = useRef<HTMLButtonElement>(null)
  const restoreRef = useRef<HTMLButtonElement>(null)

  // Разрешение могли выдать или отозвать в настройках браузера, пока страница открыта.
  useEffect(() => {
    if (!supported) return
    const sync = () => setPermission(permissionNow())
    window.addEventListener('focus', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      window.removeEventListener('focus', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [supported])

  // Строка «Следующее напоминание» считается при рендере, поэтому перерисовываем страницу,
  // когда оболочка показала уведомление (событие) или вкладка вернулась на экран.
  const [, bumpHints] = useState(0)
  useEffect(() => {
    const refresh = () => bumpHints((n) => n + 1)
    window.addEventListener(REMINDERS_CHANGED_EVENT, refresh)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener(REMINDERS_CHANGED_EVENT, refresh)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  function refreshBackup() {
    setBackup(readBackupInfo())
  }

  function saveReminders(next: ReminderSettings) {
    setReminders(next)
    writeReminders(storageOrNull(), next)
    window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT))
  }

  /** Включение уведомлений спрашивает разрешение у браузера; без него напоминание не включаем. */
  async function handleEnabledChange(checked: boolean) {
    setReminderNotice(null)
    const outcome = await resolveNotificationToggle({
      supported,
      checked,
      readPermission: () => Notification.permission,
      requestPermission: () => Notification.requestPermission(),
    })
    if (!outcome) return
    if (outcome.permission !== undefined) setPermission(outcome.permission)
    setAskResult(outcome.askResult)
    saveReminders({ ...reminders, enabled: outcome.enabled })
  }

  function handleTimeChange(event: ChangeEvent<HTMLInputElement>) {
    const next = reminderTimeChange(reminders, event.target.value)
    if (!next) return
    saveReminders(next)
  }

  /** Скачивает файл календаря с повторяющимся напоминанием за 10 минут. */
  function handleCalendar() {
    setReminderNotice(null)
    setReminderNotice(
      calendarReminderNotice({
        reminders,
        now: Date.now(),
        title: t('settings.reminders.calendar.eventTitle'),
        description: t('settings.reminders.calendar.eventDescription'),
        failedText: t('settings.reminders.calendar.failed'),
        downloadedText: t('settings.reminders.calendar.downloaded'),
      }),
    )
  }

  const view = remindersView({ supported, permission, askResult, reminders })
  // Ближайшее уведомление для подсказки: учитывает цель дня и сегодняшнюю отметку.
  const now = Date.now()
  const nextAt = nextReminderHint({
    reminders,
    notificationOn: view.notificationOn,
    quiet: view.quiet,
    now,
    today: todayKey(now),
    lastNotified: readLastNotified(storageOrNull()),
    goalDone: todayCount(state, now) >= state.goal,
  })
  const nextText =
    nextAt !== null ? t('settings.reminders.browser.next', { when: formatNext(lang, nextAt) }) : null

  /** Скачивает текущий прогресс в JSON-файл с датой в имени. */
  function handleExport() {
    downloadText(exportState(state), exportFileName())
    setDataNotice({ kind: 'ok', text: t('progress.data.exported') })
  }

  /** Читает выбранный файл и заменяет им прогресс; ошибку показывает текстом. */
  async function importFile(file: File) {
    // Размер проверяем до чтения файла в память.
    if (file.size > IMPORT_LIMIT) {
      setDataNotice({ kind: 'error', text: t('progress.data.importTooLarge') })
      return
    }
    try {
      const text = await file.text()
      const status = importState(text)
      refreshBackup()
      if (status === 'ok') setDataNotice({ kind: 'ok', text: t('progress.data.imported') })
      else if (status === 'backup-failed') setDataNotice({ kind: 'error', text: t('progress.data.backupError') })
      else setDataNotice({ kind: 'error', text: t('progress.save.failedHint') })
    } catch {
      setDataNotice({ kind: 'error', text: t('progress.data.importError') })
    }
  }

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // Сбрасываем значение, чтобы тот же файл можно было выбрать повторно.
    event.target.value = ''
    if (file) void importFile(file)
  }

  function handleReset() {
    const status = reset()
    setConfirmOpen(false)
    refreshBackup()
    if (status === 'ok') setDataNotice({ kind: 'ok', text: t('progress.data.resetDone') })
    else if (status === 'backup-failed') setDataNotice({ kind: 'error', text: t('progress.data.backupError') })
    else setDataNotice({ kind: 'error', text: t('progress.save.failedHint') })
  }

  /** Скачивает текущий прогресс из диалога восстановления, чтобы его не потерять. */
  function handleDownloadCurrent() {
    downloadText(exportState(state), backupFileName())
    setBackupNotice({ kind: 'ok', text: t('settings.backup.currentDownloaded') })
  }

  function handleRestore() {
    const status = restoreBackup()
    setRestoreOpen(false)
    refreshBackup()
    if (status === 'ok') setBackupNotice({ kind: 'ok', text: t('settings.backup.restored') })
    else if (status === 'empty') setBackupNotice({ kind: 'error', text: t('settings.backup.empty') })
    else if (status === 'invalid') setBackupNotice({ kind: 'error', text: t('settings.backup.invalid') })
    else if (status === 'backup-failed') setBackupNotice({ kind: 'error', text: t('settings.backup.backupFailed') })
    else setBackupNotice({ kind: 'error', text: t('settings.backup.saveFailed') })
  }

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-title">{t('nav.settings')}</h1>
        <p className="mt-1 text-muted-foreground">{t('settings.lead')}</p>
      </header>

      {/* 1. Напоминания — первыми: файл .ics и уведомление в браузере видны с первого экрана. */}
      <RemindersSection
        t={t}
        reminders={reminders}
        view={view}
        nextText={nextText}
        notice={reminderNotice}
        onTimeChange={handleTimeChange}
        onDaysChange={(days) => saveReminders({ ...reminders, days })}
        onCalendar={handleCalendar}
        onToggle={(checked) => void handleEnabledChange(checked)}
      />

      {/* 2. Приложение на устройстве: кнопка при отложенном предложении браузера, подсказка в iOS Safari, иначе скрыто. */}
      <InstallSection t={t} state={installState} />

      {/* 3. Основное: тема, язык, цель дня и скрытие знаков препинания. */}
      <section aria-labelledby="settings-general-title">
        <h2 id="settings-general-title" className="text-title">
          {t('settings.general.title')}
        </h2>
        <div className="clay mt-4 flex flex-col gap-6 p-4 sm:p-6">
          <div className="flex flex-col gap-3">
            <h3 id="settings-theme-label" className="text-heading">
              {t('progress.settings.theme')}
            </h3>
            <RadioGroup
              aria-labelledby="settings-theme-label"
              value={state.theme}
              onValueChange={(value) => setTheme(value as ThemeMode)}
              className="grid gap-2 sm:grid-cols-3"
            >
              {THEMES.map((mode) => (
                <Label key={mode} htmlFor={`settings-theme-${mode}`} className={optionClass(state.theme === mode)}>
                  <RadioGroupItem id={`settings-theme-${mode}`} value={mode} data-touch="exempt" />
                  <span className="font-medium">{t(`theme.${mode}`)}</span>
                </Label>
              ))}
            </RadioGroup>
          </div>

          <div className="flex flex-col gap-3">
            <h3 id="settings-lang-label" className="text-heading">
              {t('lang.label')}
            </h3>
            <RadioGroup
              aria-labelledby="settings-lang-label"
              value={lang}
              onValueChange={(value) => setLang(value as Lang)}
              className="grid gap-2 sm:grid-cols-2"
            >
              {LANGS.map((code) => (
                <Label key={code} htmlFor={`settings-lang-${code}`} className={optionClass(lang === code)}>
                  <RadioGroupItem id={`settings-lang-${code}`} value={code} data-touch="exempt" />
                  <span className="font-medium">{t(`progress.lang.${code}`)}</span>
                </Label>
              ))}
            </RadioGroup>
          </div>

          <div className="flex flex-col gap-3">
            <div>
              <h3 id="settings-goal-label" className="text-heading">
                {t('progress.settings.goal')}
              </h3>
              <p className="mt-1 text-caption text-muted-foreground">{t('progress.settings.goalHint')}</p>
            </div>
            <RadioGroup
              aria-labelledby="settings-goal-label"
              value={String(state.goal)}
              onValueChange={(value) => update((s) => ({ ...s, goal: Number(value) || s.goal }))}
              className="grid grid-cols-2 gap-2 sm:grid-cols-4"
            >
              {goalChoices(state.goal).map((n) => (
                <Label key={n} htmlFor={`settings-goal-${n}`} className={optionClass(state.goal === n)}>
                  <RadioGroupItem id={`settings-goal-${n}`} value={String(n)} data-touch="exempt" />
                  <span className="num font-medium">{plural(n, 'common.answers')}</span>
                </Label>
              ))}
            </RadioGroup>
          </div>

          <div className="flex items-center justify-between gap-4 border-t pt-6">
            <div className="min-w-0">
              <Label htmlFor="settings-punct" className="text-body leading-snug">
                {t('progress.settings.punct')}
              </Label>
              <p id="settings-punct-hint" className="mt-1 text-caption text-muted-foreground">
                {t('progress.settings.punctHint')}
              </p>
            </div>
            <label htmlFor="settings-punct" className="grid min-h-11 min-w-11 shrink-0 cursor-pointer place-items-center">
              <Switch
                id="settings-punct"
                checked={state.hidePunct}
                aria-describedby="settings-punct-hint"
                onCheckedChange={(checked) => update((s) => ({ ...s, hidePunct: checked }))}
              />
            </label>
          </div>
        </div>
      </section>

      {/* 4. Звук: озвучка слов и примеров и скорость воспроизведения. */}
      <section aria-labelledby="settings-sound-title">
        <h2 id="settings-sound-title" className="text-title">
          {t('settings.sound.title')}
        </h2>
        <p className="mt-1 max-w-prose text-muted-foreground">{t('settings.sound.lead')}</p>
        <div className="clay mt-4 flex flex-col gap-6 p-4 sm:p-6">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <label htmlFor="settings-sound-enabled" className="cursor-pointer font-medium">
                {t('settings.sound.enabled')}
              </label>
              <p id="settings-sound-enabled-hint" className="mt-1 text-caption text-muted-foreground">
                {t('settings.sound.enabledHint')}
              </p>
            </div>
            <label
              htmlFor="settings-sound-enabled"
              className="grid min-h-11 min-w-11 shrink-0 cursor-pointer place-items-center"
            >
              <Switch
                id="settings-sound-enabled"
                checked={sound.enabled}
                aria-describedby="settings-sound-enabled-hint"
                onCheckedChange={sound.setEnabled}
              />
            </label>
          </div>

          <div className="flex flex-col gap-3 border-t pt-6">
            <h3 id="settings-sound-rate-label" className="text-heading">
              {t('settings.sound.rate')}
            </h3>
            <RadioGroup
              aria-labelledby="settings-sound-rate-label"
              value={sound.rate === 0.8 ? '0.8' : '1'}
              onValueChange={(value) => sound.setRate(value === '0.8' ? 0.8 : 1)}
              className="grid grid-cols-2 gap-2 sm:max-w-xs"
            >
              {SOUND_RATES.map((rate) => (
                <Label key={rate} htmlFor={`settings-sound-rate-${rate}`} className={optionClass(sound.rate === rate)}>
                  <RadioGroupItem id={`settings-sound-rate-${rate}`} value={String(rate)} data-touch="exempt" />
                  <span className="num font-medium">
                    {t(rate === 0.8 ? 'settings.sound.rate.slow' : 'settings.sound.rate.normal')}
                  </span>
                </Label>
              ))}
            </RadioGroup>
          </div>
        </div>
      </section>

      {/* 5. Сохранение прогресса: скачать, загрузить, сбросить через подтверждение. */}
      <section aria-labelledby="settings-data-title">
        <h2 id="settings-data-title" className="text-title">
          {t('progress.data.title')}
        </h2>
        <p className="mt-1 max-w-prose text-muted-foreground">{t('progress.data.lead')}</p>
        <div className="clay mt-4 flex flex-col gap-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={handleExport}>
              <Download className="size-4" aria-hidden="true" />
              {t('progress.data.export')}
            </Button>
            <Button variant="outline" onClick={() => fileRef.current?.click()}>
              <Upload className="size-4" aria-hidden="true" />
              {t('progress.data.import')}
            </Button>
            <Button
              ref={resetRef}
              variant="destructive"
              aria-haspopup="dialog"
              aria-expanded={confirmOpen}
              onClick={() => setConfirmOpen(true)}
              onPointerEnter={preloadDialog}
              onFocus={preloadDialog}
            >
              <Trash className="size-4" aria-hidden="true" />
              {t('progress.data.reset')}
            </Button>
            <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
              <DialogContent
                closeLabel={t('common.close')}
                onCloseAutoFocus={(event) => {
                  event.preventDefault()
                  resetRef.current?.focus({ preventScroll: true })
                }}
              >
                <DialogHeader>
                  <DialogTitle>{t('progress.reset.title')}</DialogTitle>
                  <DialogDescription>{t('progress.reset.description')}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline">
                      {t('progress.reset.cancel')}
                    </Button>
                  </DialogClose>
                  <Button variant="destructive" onClick={handleReset}>
                    {t('progress.data.reset')}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              tabIndex={-1}
              aria-label={t('progress.data.import')}
              onChange={handleFile}
            />
          </div>
          <div aria-live="polite" role="status">
            <NoticeLine notice={dataNotice} />
          </div>
        </div>
      </section>

      {/* 6. Восстановление из резервной копии: дата копии, предупреждение и скачивание текущего прогресса. */}
      <section aria-labelledby="settings-backup-title">
        <h2 id="settings-backup-title" className="text-title">
          {t('settings.backup.title')}
        </h2>
        <p className="mt-1 max-w-prose text-muted-foreground">{t('settings.backup.lead')}</p>
        <div className="clay mt-4 flex flex-col gap-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              ref={restoreRef}
              type="button"
              variant="outline"
              disabled={!backup.exists}
              aria-haspopup="dialog"
              aria-expanded={restoreOpen}
              onClick={() => {
                refreshBackup()
                setRestoreOpen(true)
              }}
              onPointerEnter={preloadDialog}
              onFocus={preloadDialog}
            >
              <RotateCcw className="size-4" aria-hidden="true" />
              {t('settings.backup.restore')}
            </Button>
            <Dialog
              open={restoreOpen}
              onOpenChange={(open) => {
                if (open) refreshBackup()
                setRestoreOpen(open)
              }}
            >
              <DialogContent
                closeLabel={t('common.close')}
                onCloseAutoFocus={(event) => {
                  event.preventDefault()
                  restoreRef.current?.focus({ preventScroll: true })
                }}
              >
                <DialogHeader>
                  <DialogTitle>{t('settings.backup.dialogTitle')}</DialogTitle>
                  <DialogDescription>
                    {backup.at !== null
                      ? t('settings.backup.dialogTextWithDate', { date: formatMoment(lang, backup.at) })
                      : t('settings.backup.dialogTextNoDate')}
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter className="sm:flex-wrap">
                  <Button type="button" variant="outline" onClick={handleDownloadCurrent}>
                    <Download className="size-4" aria-hidden="true" />
                    {t('settings.backup.downloadCurrent')}
                  </Button>
                  <DialogClose asChild>
                    <Button type="button" variant="outline">
                      {t('settings.backup.cancel')}
                    </Button>
                  </DialogClose>
                  <Button type="button" variant="destructive" onClick={handleRestore}>
                    {t('settings.backup.confirm')}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            {backup.exists && backup.at !== null ? (
              <p className="num text-caption text-muted-foreground">
                {t('settings.backup.savedAt', { date: formatMoment(lang, backup.at) })}
              </p>
            ) : null}
            {!backup.exists ? (
              <p className="text-caption text-muted-foreground">{t('settings.backup.none')}</p>
            ) : null}
          </div>
          <p className="text-caption text-muted-foreground">{t('settings.backup.note')}</p>
          <div aria-live="polite" role="status">
            <NoticeLine notice={backupNotice} />
          </div>
        </div>
      </section>
    </div>
  )
}
