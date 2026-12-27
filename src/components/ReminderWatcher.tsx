import { useEffect, useRef } from 'react'
import { useI18n } from '@/app/i18n'
import { useStore } from '@/app/store'
import {
  REMINDERS_CHANGED_EVENT,
  REMINDERS_KEY,
  canNotifyAt,
  markNotified,
  nextReminderAt,
  readLastNotified,
  readReminders,
} from '@/lib/reminders'
import { completeReminderShow, showReminderNotification, type ReminderNotifyEnv } from '@/lib/notify-sw'
import { todayCount, todayKey } from '@/lib/store'

/** Наибольшая задержка setTimeout, которую браузеры принимают без переполнения (~24,8 суток). */
const MAX_TIMEOUT = 2_147_483_647

/** localStorage может бросать в приватном режиме — напоминания тогда просто не работают. */
function remindersStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * Напоминание, пока приложение открыто: таймер на ближайшее разрешённое время.
 * Не больше одного уведомления в день, не показывается при выполненной цели дня и ночью
 * (22:00–08:00). Таймер перезапускается при возвращении на вкладку, смене настроек
 * и после закрытия уведомления. Без разрешения браузера ничего не показывает.
 * Вынесено из App.tsx в отдельный ленивый компонент: reminders/notify-sw не нужны первому экрану.
 */
export function ReminderWatcher() {
  const { state } = useStore()
  const { lang, t } = useI18n()
  const stateRef = useRef(state)
  stateRef.current = state
  const langRef = useRef(lang)
  langRef.current = lang
  const tRef = useRef(t)
  tRef.current = t

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return
    let timer: number | undefined
    let stopped = false

    const schedule = () => {
      window.clearTimeout(timer)
      if (stopped) return
      const store = remindersStorage()
      const settings = readReminders(store)
      if (!settings.enabled || Notification.permission !== 'granted') return
      const now = Date.now()
      const today = todayKey(now)
      const current = stateRef.current
      const at = nextReminderAt(settings, now, {
        lastNotified: readLastNotified(store),
        goalMet: (key) => key === today && todayCount(current, now) >= current.goal,
      })
      if (at === null) return
      timer = window.setTimeout(() => {
        if (stopped) return
        const firedAt = Date.now()
        // Таймер мог сработать позже назначенного: после сна ноутбука, троттлинга фоновой
        // вкладки или пробуждения утром. В тихие часы и в чужие сутки уведомление не показываем,
        // а переназначаем напоминание: иначе оно разбудило бы ночью и «съело» дневное.
        if (!canNotifyAt(at, firedAt)) {
          schedule()
          return
        }
        const day = todayKey(firedAt)
        const fresh = readReminders(remindersStorage())
        const latest = stateRef.current
        // Перепроверяем перед показом: пользователь мог выключить напоминание,
        // выполнить цель дня или уже получить уведомление сегодня.
        if (
          !fresh.enabled ||
          Notification.permission !== 'granted' ||
          readLastNotified(remindersStorage()) === day ||
          todayCount(latest, firedAt) >= latest.goal
        ) {
          schedule()
          return
        }
        // Показ ограничен по времени (таймаут ожидания готовности service worker), а schedule()
        // в completeReminderShow вызывается всегда, в том числе при ошибке или таймауте показа:
        // цепочка таймеров не зависает. День отмечается только при успешном показе.
        const env: ReminderNotifyEnv = {
          createNotification: (text, opts) => new Notification(text, opts),
          serviceWorker: typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null,
          focusWindow: () => window.focus(),
        }
        void completeReminderShow(
          () =>
            showReminderNotification(
              tRef.current('settings.reminders.notification.title'),
              {
                body: tRef.current('settings.reminders.notification.body'),
                tag: 'kazakh-trainer-reminder',
                lang: langRef.current,
              },
              env,
              () => schedule(),
            ),
          {
            onShown: () => {
              // День отмечаем только если уведомление действительно показано.
              markNotified(remindersStorage(), day)
              // Подсказка «Следующее напоминание» на странице настроек пересчитывается после показа.
              window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT))
            },
            schedule,
          },
        )
      }, Math.min(Math.max(0, at - Date.now()), MAX_TIMEOUT))
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') schedule()
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === REMINDERS_KEY) schedule()
    }
    schedule()
    window.addEventListener(REMINDERS_CHANGED_EVENT, schedule)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('storage', onStorage)
    return () => {
      stopped = true
      window.clearTimeout(timer)
      window.removeEventListener(REMINDERS_CHANGED_EVENT, schedule)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('storage', onStorage)
    }
  }, [state, lang, t])

  return null
}
