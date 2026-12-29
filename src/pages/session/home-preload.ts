import { loadAudioManifest } from '@/lib/audio'
import { readSoundEnabled } from '@/lib/prefs'
import type { Course, LevelId } from '@/lib/types'
import { sessionPreloadKey, startSessionPreload, type SessionPreload } from './preload'
import { specFromRoute, type Spec } from './spec'

/** Главное действие первого экрана главной (как TodayPrimary в Course.tsx). */
export type HomePrimaryAction = 'lesson' | 'quick' | 'restart' | 'allDone'

/** Состояние главной, из которого вычисляется цель предзагрузки. */
export interface HomePreloadState {
  /** Черновики прочитаны: пока нет — цель главной кнопки неизвестна. */
  draftsReady: boolean
  /** Первый запуск: hero заменён онбордингом с кнопкой старта первого урока. */
  onboardingOpen: boolean
  /** Главное действие hero. */
  primaryAction: HomePrimaryAction
  /** Маршрут продолжения (урок или практика), если он есть. */
  continueTo: string | null
  /** Уровень ученика из store. */
  level: LevelId | null | undefined
}

/** Цель ранней загрузки занятия с главной. */
export interface HomePreloadTarget {
  /** Путь, по которому пойдёт главная кнопка. */
  path: string
  /** Описание занятия, разобранное тем же specFromRoute, что в SessionPrefetch. */
  spec: Spec
  /** Уровень, с которым откроется занятие (новичку онбординг ставит A1 до перехода). */
  level: LevelId | null | undefined
  /** Ключ ранней загрузки: обязан совпасть с sessionPreloadKey в SessionPrefetch. */
  key: string
  /**
   * Spec данных для фоновой загрузки в простое. Обычно совпадает с spec; для целей
   * «все темы» (тренировка дня, повтор/практика по всем темам) ограничен темой
   * следующего урока — один файл слов вместо всех тем уровня (S-4).
   */
  dataSpec?: Spec
  /** Уровень для dataSpec: тот же, что у цели, с которым откроется занятие. */
  dataLevel?: LevelId | null | undefined
}

const FIRST_LEVEL: LevelId = 'a1'

/** Первый урок A1 — цель кнопки онбординга (как firstLessonPath в Onboarding.tsx). */
function firstLessonPath(course: Pick<Course, 'categories'>): string | null {
  const first = course.categories.find((c) => c.level === FIRST_LEVEL) ?? course.categories[0]
  return first ? '/lesson/' + first.id + '/1' : null
}

/**
 * Путь, по которому пойдёт главная кнопка первого экрана.
 * null — кнопки ещё нет (черновики читаются) или кнопка не ведёт в занятие.
 */
export function homePrimaryPath(state: HomePreloadState, course: Pick<Course, 'categories'>): string | null {
  if (!state.draftsReady) return null
  if (state.onboardingOpen) return firstLessonPath(course)
  if (state.primaryAction === 'quick' || state.primaryAction === 'restart') return '/practice/quick/all'
  if (state.continueTo) return state.continueTo
  return '/practice'
}

function parsePath(path: string): { segments: string[]; query: string } {
  const raw = path.split('?')[0]
  const query = path.split('?').slice(1).join('?')
  const segments = raw
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment)
      } catch {
        return segment
      }
    })
  return { segments, query }
}

/**
 * Цель предзагрузки по пути главной кнопки. Spec строится только через specFromRoute —
 * с тем же разбором маршрута и параметров, что у SessionPrefetch, поэтому
 * sessionPreloadKey(spec, level) после клика совпадает и повторных запросов нет.
 * Путь не в занятие (например, /practice — список режимов) цели не даёт.
 */
export function pathPreloadTarget(
  course: Pick<Course, 'categories' | 'lessonsPerCategory'>,
  path: string | null,
  level: LevelId | null | undefined,
): HomePreloadTarget | null {
  if (!path) return null
  const { segments, query } = parsePath(path)
  const first = segments[0]
  if (first === 'lesson') {
    const spec = specFromRoute('lesson', segments, course, '')
    return spec ? { path, spec, level, key: sessionPreloadKey(spec, level) } : null
  }
  // Занятие практики — как в App.tsx: /practice/<режим>/<тема>; /practice без темы — список режимов.
  if (first === 'practice' && segments.length >= 3) {
    const spec = specFromRoute('practice', segments, course, query)
    return spec ? { path, spec, level, key: sessionPreloadKey(spec, level) } : null
  }
  return null
}

/** Уровень, с которым откроется занятие: онбординг новичка перед переходом ставит A1. */
export function homePreloadLevel(
  level: LevelId | null | undefined,
  onboardingOpen: boolean,
): LevelId | null | undefined {
  return onboardingOpen && !level ? FIRST_LEVEL : level
}

/**
 * Путь темы для фоновой загрузки данных, когда кнопка ведёт на «все темы»: тема
 * следующего урока (или практики по одной теме), а без него — первая тема курса.
 * Так главная в простое грузит один файл слов вместо всех тем уровня (S-4).
 */
function nextTopicPath(course: Pick<Course, 'categories'>, state: HomePreloadState): string | null {
  const continuePath = state.continueTo
  if (continuePath) {
    const { segments } = parsePath(continuePath)
    if (segments[0] === 'lesson') return continuePath
    if (segments[0] === 'practice' && segments.length >= 3 && segments[2] !== 'all') return continuePath
  }
  return firstLessonPath(course)
}

/** Цель предзагрузки главной: состояние главной → путь кнопки → Spec и ключ. */
export function homePreloadTarget(
  course: Pick<Course, 'categories' | 'lessonsPerCategory'>,
  state: HomePreloadState,
): HomePreloadTarget | null {
  const path = homePrimaryPath(state, course)
  if (!path) return null
  const level = homePreloadLevel(state.level, state.onboardingOpen)
  const target = pathPreloadTarget(course, path, level)
  if (!target) return null
  // Цели «все темы» (тренировка дня, повтор, практика без темы) в простое греют только
  // тему следующего урока: один файл слов вместо всех тем уровня (S-4). Spec, путь и ключ
  // самой кнопки не меняются — SessionPrefetch после клика возьмёт остальные темы по требованию.
  if (target.spec.catId !== 'all') return target
  const topicPath = nextTopicPath(course, state)
  let topic = topicPath ? pathPreloadTarget(course, topicPath, level) : null
  if (!topic) {
    const first = firstLessonPath(course)
    topic = first ? pathPreloadTarget(course, first, level) : null
  }
  return topic ? { ...target, dataSpec: topic.spec, dataLevel: topic.level } : target
}

/**
 * Можно ли начинать раннюю загрузку: есть сеть, не включена экономия трафика и не 2G
 * (те же сетевые условия, что у фоновой догрузки данных в sw-core.js, W8-02).
 */
export function canStartHomePreload(
  nav: Navigator | undefined = typeof navigator !== 'undefined' ? navigator : undefined,
): boolean {
  if (!nav) return true
  if (nav.onLine === false) return false
  const connection = (
    nav as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  ).connection
  if (connection?.saveData === true) return false
  if (connection?.effectiveType === 'slow-2g' || connection?.effectiveType === '2g') return false
  return true
}

const IDLE_TIMEOUT_MS = 1500
const IDLE_FALLBACK_MS = 200

export interface HomePreloadDeps {
  /** Планировщик простоя: вызывает run, когда основной поток свободен; возвращает отмену. */
  idle?: (run: () => void) => () => void
  /** Загрузка чанка Session; по умолчанию — динамический импорт '@/pages/Session'. */
  loadChunk?: () => Promise<unknown>
  /** Запуск ранней загрузки данных; по умолчанию startSessionPreload. */
  startData?: (course: Course, target: HomePreloadTarget) => SessionPreload
}

/** requestIdleCallback, а где его нет — запасной setTimeout. */
function defaultIdle(run: () => void): () => void {
  const win =
    typeof window !== 'undefined'
      ? (window as Window & {
          requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
          cancelIdleCallback?: (id: number) => void
        })
      : undefined
  if (win && typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback(() => run(), { timeout: IDLE_TIMEOUT_MS })
    return () => win.cancelIdleCallback?.(id)
  }
  const timer = setTimeout(run, IDLE_FALLBACK_MS)
  return () => clearTimeout(timer)
}

function loadSessionChunk(): Promise<unknown> {
  // Чанк Session — только динамическим импортом: статический утянул бы его в главный чанк.
  return import('@/pages/Session')
}

/**
 * Откладывает run до завершения загрузки страницы (событие load, если readyState ещё не
 * complete), видимой вкладки, доступной сети (canStartHomePreload) и свободного основного
 * потока (idle). run вызывается один раз; если в момент простоя вкладка скрыта — ждёт
 * visibilitychange и следующего простоя. Возвращает отмену ожидания.
 */
function scheduleAfterPageReady(idle: (run: () => void) => () => void, run: () => void): () => void {
  const doc = typeof document !== 'undefined' ? document : undefined
  const win = typeof window !== 'undefined' ? window : undefined
  let cancelled = false
  let done = false
  let cancelIdle: (() => void) | null = null
  let removeVisibility: (() => void) | null = null
  let removeLoad: (() => void) | null = null

  const hidden = () => !!doc && typeof doc.visibilityState === 'string' && doc.visibilityState !== 'visible'

  function armIdle(): void {
    if (cancelled || done || cancelIdle) return
    if (!canStartHomePreload()) return
    if (hidden()) {
      waitVisible()
      return
    }
    cancelIdle = idle(() => {
      cancelIdle = null
      if (cancelled || done) return
      if (!canStartHomePreload()) return
      if (hidden()) {
        waitVisible()
        return
      }
      done = true
      run()
    })
  }

  function waitSettled(): void {
    if (cancelled || done) return
    if (!canStartHomePreload()) return
    if (hidden()) {
      waitVisible()
      return
    }
    if (doc && typeof doc.readyState === 'string' && doc.readyState !== 'complete') {
      if (win && typeof win.addEventListener === 'function' && !removeLoad) {
        const onLoad = () => {
          removeLoad?.()
          removeLoad = null
          armIdle()
        }
        win.addEventListener('load', onLoad, { once: true })
        removeLoad = () => win.removeEventListener('load', onLoad)
      } else {
        armIdle()
      }
      return
    }
    armIdle()
  }

  function waitVisible(): void {
    if (cancelled || done || removeVisibility) return
    if (!doc || typeof doc.addEventListener !== 'function') return
    const onVisibility = () => {
      if (hidden()) return
      removeVisibility?.()
      removeVisibility = null
      waitSettled()
    }
    doc.addEventListener('visibilitychange', onVisibility)
    removeVisibility = () => doc.removeEventListener('visibilitychange', onVisibility)
  }

  waitSettled()

  return () => {
    if (cancelled) return
    cancelled = true
    if (cancelIdle) {
      cancelIdle()
      cancelIdle = null
    }
    removeLoad?.()
    removeLoad = null
    removeVisibility?.()
    removeVisibility = null
  }
}

/**
 * Планирует раннюю загрузку занятия с главной: ждёт завершения загрузки страницы
 * (собственные запросы главной), видимую вкладку, наличие сети и свободный основной поток
 * (requestIdleCallback с запасным setTimeout), затем запускает данные и чанк Session.
 * Возвращает отмену: снимает ожидание и release() идущей загрузки — запросы данных
 * прерываются, записи уходят из кэша dataClient, ошибка не всплывает.
 */
export function scheduleHomePreload(
  course: Course,
  target: HomePreloadTarget,
  deps: HomePreloadDeps = {},
): () => void {
  const idle = deps.idle ?? defaultIdle
  const loadChunk = deps.loadChunk ?? loadSessionChunk
  const startData =
    deps.startData ??
    ((c: Course, t: HomePreloadTarget) =>
      startSessionPreload(c, t.dataSpec ?? t.spec, t.dataSpec ? (t.dataLevel ?? t.level) : t.level))

  let cancelled = false
  let started = false
  let releaseData: (() => void) | null = null

  const start = () => {
    if (cancelled || started) return
    if (!canStartHomePreload()) return
    const doc = typeof document !== 'undefined' ? document : undefined
    if (doc && typeof doc.visibilityState === 'string' && doc.visibilityState !== 'visible') return
    started = true
    releaseData = startData(course, target).release
    void Promise.resolve()
      .then(() => loadChunk())
      .catch(() => {
        // Сбой чанка не даёт unhandled rejection: загрузчик Session повторит импорт при клике.
      })
  }

  const cancelWait = scheduleAfterPageReady(idle, start)

  return () => {
    if (cancelled) return
    cancelled = true
    cancelWait()
    const release = releaseData
    releaseData = null
    release?.()
  }
}

export interface AudioManifestPrefetchDeps {
  /** Планировщик простоя: вызывает run, когда основной поток свободен; возвращает отмену. */
  idle?: (run: () => void) => () => void
  /** Загрузка манифеста; по умолчанию loadAudioManifest (один запрос на страницу). */
  loadManifest?: () => Promise<unknown>
  /** Включена ли озвучка; при выключенной манифест не запрашивается. */
  enabled?: () => boolean
}

/**
 * Ранняя загрузка манифеста озвучки с главной: когда главная готова (данные курса и
 * черновики загружены, первый экран отрисован) и основной поток свободен — после загрузки
 * страницы, в видимой вкладке, при доступной сети, — запускает loadAudioManifest. Манифест
 * нужен заданиям «на слух» и кнопкам озвучки уже к первому заданию; сама загрузка не
 * блокирует главную, ошибка сети/JSON/формы гасится внутри loadAudioManifest. При
 * выключенной озвучке запрос не планируется; singleton loadAudioManifest не даёт дублей при
 * повторном запуске эффекта или возврате на главную. Возвращает отмену ожидания: до запуска
 * запрос не уходит.
 */
export function scheduleAudioManifestPrefetch(deps: AudioManifestPrefetchDeps = {}): () => void {
  const idle = deps.idle ?? defaultIdle
  const loadManifest = deps.loadManifest ?? (() => loadAudioManifest())
  const enabled = deps.enabled ?? readSoundEnabled
  if (!enabled()) return () => {}

  let cancelled = false
  const cancelWait = scheduleAfterPageReady(idle, () => {
    if (!enabled()) return
    void Promise.resolve()
      .then(() => {
        if (cancelled) return null
        return loadManifest()
      })
      .catch(() => {
        // Сбой манифеста не даёт unhandled rejection: приложение работает со звуком браузера.
      })
  })

  return () => {
    cancelled = true
    cancelWait()
  }
}
