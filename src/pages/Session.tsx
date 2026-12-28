import '@/i18n/lesson'
import '@/i18n/practice'
import '@/i18n/share'
import '@/i18n/grammar'
import { ArrowLeft, Bell, BookOpen, Check, ChevronDown, Flame, ListOrdered, Trophy, Volume2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type RefObject } from 'react'
import { ACHIEVEMENTS, collectNewAchievements, unlockedAchievements, type AchievementId } from '@/lib/achievements'
import { answerHintText, explanationReason } from '@/lib/answer-reason'
import { explainAnswer, type AnswerExplanation } from '@/lib/answer-check'
import { hasAudioClips, loadAudioManifest, playAudioClip, resolveClipUrl, useAudioManifest, useSoundPrefs } from '@/lib/audio'
import { createExplainer } from '@/lib/explain.js'
import { useAsync, useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { Link, navigate, useRoute } from '@/app/router'
import { useStore } from '@/app/store'
import { SUMMARY_OPEN_EVENT } from '@/components/AchievementsToast'
import { Blocks, type BlockItem } from '@/components/Blocks'
import { AnswerHint, ExplainPanel, FeedbackPanel, explainPanelSummary, type Explanation } from '@/components/ExplainPanel'
import { intentWarm } from '@/components/ui/intent-warm'
import { LazyGrammarSheet, preloadGrammarSheet } from '@/components/ui/lazy-grammar-sheet'
import { grammarRefsOf } from '@/components/grammar/list'
import { KazakhKeyboard } from '@/components/KazakhKeyboard'
import { Ring } from '@/components/Ring'
import { SaveImageButton } from '@/components/share/SaveImageButton'
import { ShareButton } from '@/components/share/ShareButton'
import { LessonIntro } from '@/components/LessonIntro'
import { SpeakButton, speak, useKazakhVoice } from '@/components/SpeakButton'
import { StatTile } from '@/components/StatTile'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  preloadDialog,
} from '@/components/ui/lazy-dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  mayReplaceDraft,
  sameSpec,
  type DraftSpec,
  type SessionDraft,
} from '@/lib/draft'
import { clearDraftFor, clearFinishedDraftFor, readDraftFor, saveDraftFor } from '@/lib/draft-routing'
import { follow, useLoop } from '@/lib/living-ui'
import { readSkipIntro } from '@/lib/prefs'
import { lessonShare, practiceShare, sessionCard, siteUrl, topicShareUrl } from '@/lib/share'
import { completeLesson, currentStreak, gradeNoWord, gradeWord, nextLesson, todayCount } from '@/lib/store'
import {
  estimateMinutes,
  lessonTasks,
  planOf,
  practiceTasks,
  QUICK_MAX_TASKS,
  quizOptions,
  sentenceItem,
  shuffle,
  type PracticeMode,
  type Task,
} from '@/lib/tasks'
import type { CategoryData, Course, Endings, GrammarRef, Pool, Word } from '@/lib/types'
import { cn } from '@/lib/utils'
import { sessionXp } from '@/lib/xp'
import { REPEAT_ATTEMPTS, addSeenTasks, draftForSave, freshTasks, orderByStages, restoreSeenInto } from './session/repeat'
import { levelMixPool } from './session/level'
import { loadSessionData } from './session/data'
import { hashQuery, specFromRoute, type Spec } from './session/spec'

export { specFromRoute } from './session/spec'
export type { Spec } from './session/spec'
import { reviewCounts, reviewLines, summaryActions } from './session-summary'

type Explainer = ReturnType<typeof createExplainer>
type EndingsDict = Pick<Endings, 'groups'>

/**
 * Что просит адрес занятия: показать вступление урока (?intro=1) или сразу первое задание (?start=1).
 * Так онбординг ведёт к первому заданию в один клик, а вступление остаётся отдельной кнопкой.
 */
function startIntent(): 'intro' | 'start' | null {
  const params = new URLSearchParams(hashQuery())
  if (params.get('intro') === '1') return 'intro'
  if (params.get('start') === '1') return 'start'
  return null
}

interface Session {
  title: string
  tasks: Task[]
  index: number
  ok: number
  bad: number
  mistakes: Task[]
  /** Ответы по ключу задания: нужны для разбивки итога по этапам. */
  results: Record<string, boolean>
  /** Текущее задание уже отвечено: черновик пишется только между заданиями. */
  answered: boolean
  startedAt: number
  xp0: number
  /** Бонус за первое прохождение урока: входит в XP итога, но не в ответы. */
  bonus: number
  /** Идёт повтор ошибок: запись урока при этом не обновляется. */
  retry: boolean
  /** Показывается вступление к уроку: план, слова и теория. */
  intro: boolean
  finished: boolean
  pct: number
}

/** Описание занятия для черновика; признак «Повторить» с главной отличает его от обычных «Карточек». */
export function toDraftSpec(spec: Spec): DraftSpec {
  const draft: DraftSpec = { kind: spec.kind, catId: spec.catId, lessonIndex: spec.lessonIndex, mode: spec.mode }
  return spec.due === true ? { ...draft, due: true } : draft
}

/**
 * Строить ли задания «на слух» при сборке занятия. Системный голос доступен всегда и от настройки
 * звука не зависит; клипы — если они уже в манифесте или озвучка включена, а манифест ещё в пути
 * (не settled): задания строятся сразу, не дожидаясь сети, и догоняют клип. Завершившийся отказом
 * манифест (settled без клипов) и выключенная озвучка заданий «на слух» не добавляют.
 */
export function listenForLesson(
  voice: boolean,
  hasClips: boolean,
  soundEnabled: boolean,
  manifestSettled: boolean,
): boolean {
  return voice || hasClips || (soundEnabled && !manifestSettled)
}

/** Занятие: урок темы или тренировка в выбранном режиме. */
export function SessionPage({ kind }: { kind: 'lesson' | 'practice' }) {
  const route = useRoute()
  const course = useCourse()
  const { state, update } = useStore()
  const { lang, t } = useI18n()
  const voice = useKazakhVoice()
  const [session, setSession] = useState<Session | null>(null)
  const [grammarId, setGrammarId] = useState<string | null>(null)
  const [confirmExit, setConfirmExit] = useState(false)
  const [confirmRestart, setConfirmRestart] = useState(false)
  const [cheer, setCheer] = useState(false)
  const exitOpenerRef = useRef<HTMLElement | null>(null)
  const restartOpenerRef = useRef<HTMLElement | null>(null)
  const restartConfirmedRef = useRef(false)
  const mainRef = useRef<HTMLElement>(null)
  /** В «Пройти ещё раз» новых заданий нет: показываем сообщение вместо повтора тех же. */
  const [repeatEmpty, setRepeatEmpty] = useState(false)
  /** Подписи заданий, уже пройденных в этом сеансе страницы: повтор их не берёт. */
  const seenTasksRef = useRef<Set<string>>(new Set())
  /**
   * Длина полного занятия этого вида — лимит для «Пройти ещё раз». Длину текущей сессии брать нельзя:
   * после «Работы над ошибками» в session.tasks только ошибки.
   */
  const fullSizeRef = useRef(0)
  /**
   * Достижения, открытые к началу попытки: итог показывает только открытые за неё,
   * в том числе те, что плашка уже объявила в фазе вопроса.
   */
  const attemptStartRef = useRef<Set<AchievementId>>(unlockedAchievements(state))

  const today = todayCount(state)
  const goal = state.goal
  const streak = currentStreak(state)
  const met = today >= goal
  const prevMetRef = useRef(met)
  useEffect(() => {
    const was = prevMetRef.current
    prevMetRef.current = met
    if (was || !met) return
    setCheer(true)
    const timer = window.setTimeout(() => setCheer(false), 4500)
    return () => window.clearTimeout(timer)
  }, [met])

  const spec = useMemo<Spec | null>(
    () => specFromRoute(kind, route.segments, course, kind === 'practice' ? hashQuery() : ''),
    [kind, route.segments, course],
  )

  const { data, loading, error, retry } = useAsync(async (signal) => {
    if (!spec) return null
    // Манифест озвучки стартует параллельно с данными занятия, но первое задание его не ждёт:
    // медленная или зависшая сеть не задерживает старт. Когда манифест придёт, состояние
    // useAudioManifest обновится, и кнопки озвучки появятся; задания «на слух» без манифеста
    // не строятся, а уже открытые ждут клип или системный голос. При выключенной озвучке
    // loadAudioManifest не делает запрос.
    void loadAudioManifest().catch(() => {})
    // Ранняя загрузка при разрешении маршрута уже запросила те же данные по тем же ключам —
    // этот вызов присоединится к ней.
    return loadSessionData(course, spec, state.level, signal)
  }, [spec?.kind, spec?.catId, spec?.lessonIndex, spec?.mode])

  const explainer = useMemo<Explainer | null>(
    () => (data ? createExplainer({ endings: data.endings, stems: data.stems, grammar: course.grammar }) : null),
    [data, course],
  )

  const title = useMemo(() => {
    if (!spec) return t('lesson.notFound')
    if (spec.kind === 'lesson') {
      const cat = course.categories.find((c) => c.id === spec.catId)
      return `${t('course.lesson', { n: spec.number })} · ${cat ? cat.name[lang] : ''}`
    }
    return t(`practice.mode.${spec.mode}`)
  }, [spec, course, lang, t])

  // Аудирование доступно, если есть системный голос, клипы уже в манифесте или озвучка включена,
  // а манифест ещё в пути (не settled): задания «на слух» строятся сразу, не дожидаясь сети.
  const { manifest: audioManifest, settled: manifestSettled } = useAudioManifest()
  const hasClips = hasAudioClips(audioManifest)
  const { enabled: soundEnabled } = useSoundPrefs()
  const listenTasks = listenForLesson(!!voice, hasClips, soundEnabled, manifestSettled)
  // Свежие значения читаем из ref, чтобы смена языка, прогресса или голоса не пересоздавала занятие.
  const latest = useRef({ state, title, listen: listenTasks })
  useEffect(() => {
    latest.current = { state, title, listen: listenTasks }
  })

  // Восстановить занятие из черновика: задания, позиция, счётчики и результаты возвращаются как были.
  // Возврат к незавершённому занятию открывает сразу задание, на котором остановились, без вступления.
  // showIntro — явный ?intro=1: вступление показывается и при черновике, «Продолжить» вернёт на задание;
  // завершённый черновик (все задания отвечены) сразу даёт итог.
  const restore = useCallback(
    (saved: SessionDraft, currentTitle: string, showIntro = false) => {
      if (!spec) return
      const byKey = new Map(saved.tasks.map((task) => [task.key, task] as const))
      const mistakes = saved.mistakes.map((key) => byKey.get(key)).filter((task): task is Task => !!task)
      const now = Date.now()
      // Время закрытой вкладки в длительность занятия не входит.
      const elapsed = Math.max(0, saved.savedAt - saved.startedAt)
      // Последнее задание уже отвечено до перезагрузки: показываем итог, не открывая его заново.
      const finished = saved.index >= saved.tasks.length
      const pct = finished ? Math.round((saved.ok / saved.tasks.length) * 100) : 0
      let bonus = 0
      if (finished && spec.kind === 'lesson' && !saved.retry) {
        update((s) => {
          const nextState = completeLesson(s, spec.catId, spec.lessonIndex, pct)
          bonus = Math.max(0, nextState.xp - s.xp)
          return nextState
        })
      }
      // Черновик обычного занятия — это полное занятие; у повтора ошибок в черновике только ошибки,
      // поэтому его длину длиной полного занятия не считаем.
      if (!saved.retry) fullSizeRef.current = saved.tasks.length
      // Восстановленное занятие тоже считается пройденным в этом сеансе страницы: его задания не повторяем.
      // Подписи берём из черновика (seen — в том числе задания до «Работы над ошибками») и из его заданий.
      restoreSeenInto(seenTasksRef, saved)
      setSession({
        title: currentTitle,
        tasks: saved.tasks,
        index: finished ? saved.tasks.length - 1 : saved.index,
        ok: saved.ok,
        bad: saved.bad,
        mistakes,
        results: saved.results,
        answered: false,
        startedAt: now - elapsed,
        xp0: saved.xp0,
        bonus,
        retry: saved.retry,
        intro: showIntro && spec.kind === 'lesson' && !finished,
        finished,
        pct,
      })
    },
    [spec, update],
  )

  // Сборка заданий из пула урока или темы: общая для старта и для «Пройти ещё раз».
  const buildPoolTasks = useCallback(
    (rng: () => number): Task[] => {
      if (!data || !spec) return []
      const { state: now, listen } = latest.current
      const content = data.content
      const pool: Pool = Array.isArray(content)
        ? {
            words: content.flatMap((c) => c.words),
            // «Микс» по всем темам: морфемы и вопросы только из тем не выше выбранного уровня,
            // как слова в practiceTasks; в остальных режимах пул не меняется.
            ...levelMixPool(spec.mode, content, now.level),
          }
        : { words: content.words, morph: content.morph, quiz: content.quiz }
      // «Тренировка дня» добирает новые слова из ближайшего урока, если он есть среди загруженных тем.
      let nextLessonWords: readonly Word[] | undefined
      if (spec.kind === 'practice' && spec.mode === 'quick') {
        const next = nextLesson(now, course)
        const categories = Array.isArray(content) ? content : [content]
        const cat = next ? categories.find((c) => c.id === next.catId) : undefined
        if (next && cat) {
          nextLessonWords = cat.words.slice(next.lessonIndex * course.lessonSize, (next.lessonIndex + 1) * course.lessonSize)
        }
      }
      return spec.kind === 'lesson'
        ? lessonTasks(course, content as CategoryData, spec.lessonIndex, rng, { listen })
        : practiceTasks(spec.mode as PracticeMode, pool, now, rng, { listen, nextLessonWords, due: spec.due === true })
    },
    [data, spec, course],
  )

  const start = useCallback(() => {
    if (!data || !spec) return
    const { state: now, title: currentTitle } = latest.current
    // Новая попытка (в том числе восстановленная из черновика): снимок — состояние на её старте.
    attemptStartRef.current = unlockedAchievements(now)
    const draftSpec = toDraftSpec(spec)
    // Явный ?intro=1 — просьба показать вступление: открываем его даже при незавершённом занятии.
    const intent = spec.kind === 'lesson' ? startIntent() : null
    const saved = readDraftFor(draftSpec)
    if (saved && sameSpec(saved.spec, draftSpec)) {
      // Незавершённое занятие открывается сразу на задании из черновика, вступление не переспрашиваем.
      restore(saved, currentTitle, intent === 'intro')
      return
    }
    const tasks = buildPoolTasks(Math.random)
    // Вступление показываем, только когда его просит адрес (?intro=1) или пользователь выбрал его в настройках.
    const intro = spec.kind === 'lesson' && tasks.length > 0 && (intent === 'intro' || (intent !== 'start' && !readSkipIntro()))
    setRepeatEmpty(false)
    // Копим подписи заданий за весь сеанс страницы: сброс забывал первое занятие после «Работы над ошибками».
    seenTasksRef.current = addSeenTasks(seenTasksRef.current, tasks)
    fullSizeRef.current = tasks.length
    setSession({
      title: currentTitle,
      tasks,
      index: 0,
      ok: 0,
      bad: 0,
      mistakes: [],
      results: {},
      answered: false,
      startedAt: Date.now(),
      xp0: now.xp,
      bonus: 0,
      retry: false,
      intro,
      finished: tasks.length === 0,
      pct: 0,
    })
  }, [data, spec, buildPoolTasks, restore])

  useEffect(() => {
    start()
  }, [start])

  useEffect(() => {
    setSession((s) => (s ? { ...s, title } : s))
  }, [title])

  // Начать заново: черновик этого занятия удаляется, занятие идёт с первого задания.
  // Чужой черновик не трогаем: он сохранится до первого ответа в новом занятии.
  const restart = useCallback(() => {
    if (!spec) return
    attemptStartRef.current = unlockedAchievements(latest.current.state)
    const draftSpec = toDraftSpec(spec)
    const saved = readDraftFor(draftSpec)
    if (!saved || sameSpec(saved.spec, draftSpec)) clearDraftFor(draftSpec)
    setSession((s) =>
      s
        ? {
            ...s,
            index: 0,
            ok: 0,
            bad: 0,
            mistakes: [],
            results: {},
            answered: false,
            startedAt: Date.now(),
            xp0: latest.current.state.xp,
            bonus: 0,
            retry: false,
            intro: false,
            finished: false,
            pct: 0,
          }
        : s,
    )
  }, [spec])

  // «Начать заново» при уже данных ответах спрашивает подтверждение: сброс черновика необратим.
  const requestRestart = useCallback(() => {
    if (session && session.ok + session.bad > 0) {
      const active = document.activeElement
      restartOpenerRef.current = active instanceof HTMLElement ? active : null
      setConfirmRestart(true)
      return
    }
    restart()
  }, [session, restart])

  // Вступление урока, открытое кнопкой посреди задания, и возврат из него к тому же заданию.
  const closeIntro = useCallback(() => setSession((s) => (s ? { ...s, intro: false } : s)), [])
  const openIntro = useCallback(() => setSession((s) => (s ? { ...s, intro: true } : s)), [])

  // Черновик пишется между заданиями: пока текущее задание отвечено, не перезаписываем его.
  useEffect(() => {
    if (!spec || !session) return
    if (session.finished) {
      // Завершённое занятие убирает черновик только этого занятия в его ключе независимо от того,
      // какая вкладка его записала: иначе на главной осталось бы «Продолжить урок» с готовыми ответами.
      clearFinishedDraftFor(toDraftSpec(spec))
      return
    }
    if (session.intro || session.answered || session.tasks.length === 0) return
    const currentSpec = toDraftSpec(spec)
    if (!mayReplaceDraft(readDraftFor(currentSpec), currentSpec, session.ok + session.bad)) return
    const keys = new Set(session.tasks.map((task) => task.key))
    const results: Record<string, boolean> = {}
    for (const [key, value] of Object.entries(session.results)) {
      if (keys.has(key)) results[key] = value
    }
    saveDraftFor(
      draftForSave(
        {
          spec: currentSpec,
          tasks: session.tasks,
          index: session.index,
          ok: session.ok,
          bad: session.bad,
          mistakes: session.mistakes.map((task) => task.key),
          results,
          startedAt: session.startedAt,
          xp0: session.xp0,
          retry: session.retry,
        },
        seenTasksRef.current,
        Date.now(),
      ),
    )
  }, [spec, session])

  const exit = useCallback(() => navigate(kind === 'lesson' ? '/' : '/practice'), [kind])
  // Выход из задания подтверждается всегда, из вступления — только когда ответы уже есть:
  // без ответов терять нечего.
  const needsExitConfirm = !!session && !session.finished && (!session.intro || session.ok + session.bad > 0)
  const requestExit = useCallback(() => {
    if (needsExitConfirm) {
      const active = document.activeElement
      exitOpenerRef.current = active instanceof HTMLElement ? active : null
      setConfirmExit(true)
      return
    }
    exit()
  }, [needsExitConfirm, exit])

  const record = (ok: boolean) => {
    if (!session || !spec) return
    const task = session.tasks[session.index]
    const nextMistakes = ok || !task ? session.mistakes : [...session.mistakes, task]
    const nextResults = task ? { ...session.results, [task.key]: ok } : session.results
    setSession({
      ...session,
      ok: session.ok + (ok ? 1 : 0),
      bad: session.bad + (ok ? 0 : 1),
      mistakes: nextMistakes,
      results: nextResults,
      answered: true,
    })
    if (!task) return
    // Сразу сохраняем черновик уже со следующим заданием: перезагрузка до «Дальше»
    // не должна открыть оплаченное задание заново и начислить XP и статистику ещё раз.
    saveDraftFor(
      draftForSave(
        {
          spec: toDraftSpec(spec),
          tasks: session.tasks,
          index: session.index,
          ok: session.ok,
          bad: session.bad,
          mistakes: session.mistakes.map((item) => item.key),
          results: session.results,
          startedAt: session.startedAt,
          xp0: session.xp0,
          retry: session.retry,
        },
        seenTasksRef.current,
        Date.now(),
        { taskKey: task.key, good: ok },
      ),
    )
  }

  const next = () => {
    if (!session) return
    if (session.index + 1 < session.tasks.length) {
      setSession({ ...session, index: session.index + 1, answered: false })
      return
    }
    const pct = Math.round((session.ok / session.tasks.length) * 100)
    // Повтор ошибок не трогает запись урока: в ней остаётся лучший результат первой попытки.
    // Бонус за первое прохождение урока берём из фактической дельты XP этого обновления.
    let bonus = 0
    if (spec?.kind === 'lesson' && !session.retry) {
      update((s) => {
        const nextState = completeLesson(s, spec.catId, spec.lessonIndex, pct)
        bonus = Math.max(0, nextState.xp - s.xp)
        return nextState
      })
    }
    setSession({ ...session, finished: true, pct, bonus: session.bonus + bonus })
  }

  const retryMistakes = () => {
    if (!session) return
    attemptStartRef.current = unlockedAchievements(latest.current.state)
    // Ошибки тоже пройдены в этом сеансе: «Пройти ещё раз» после них не вернёт задания первого занятия.
    seenTasksRef.current = addSeenTasks(seenTasksRef.current, session.mistakes)
    setSession({
      ...session,
      tasks: session.mistakes,
      index: 0,
      ok: 0,
      bad: 0,
      mistakes: [],
      answered: false,
      startedAt: Date.now(),
      xp0: state.xp,
      bonus: 0,
      retry: true,
      intro: false,
      finished: false,
      pct: 0,
    })
  }

  // «Пройти ещё раз»: новые задания из пула урока или темы. Если новых нет —
  // не повторяем те же, а показываем понятное сообщение в итоге.
  const again = useCallback(() => {
    if (!data || !spec || !session) return
    const seen = addSeenTasks(seenTasksRef.current, session.tasks)
    // Повтор не длиннее полного занятия этого вида: свежие задания первой сборки, затем добор из следующих.
    // Лимит — длина полного занятия, а не текущей сессии: после «Работы над ошибками» в session.tasks
    // только ошибки. Если полного занятия в этом сеансе ещё не было (перезагрузка посреди повтора ошибок),
    // длину даёт одна полная сборка пула.
    const limit = fullSizeRef.current > 0 ? fullSizeRef.current : buildPoolTasks(Math.random).length
    const fresh = freshTasks(() => buildPoolTasks(Math.random), seen, REPEAT_ATTEMPTS, limit)
    if (fresh.length === 0) {
      setRepeatEmpty(true)
      return
    }
    // Повтор — новая попытка: достижения прошлой в её итог уже не попадут.
    attemptStartRef.current = unlockedAchievements(latest.current.state)
    const tasks = spec.kind === 'lesson' ? orderByStages(fresh) : fresh
    seenTasksRef.current = addSeenTasks(seen, tasks)
    fullSizeRef.current = tasks.length
    setRepeatEmpty(false)
    setSession({
      ...session,
      tasks,
      index: 0,
      ok: 0,
      bad: 0,
      mistakes: [],
      results: {},
      answered: false,
      startedAt: Date.now(),
      xp0: latest.current.state.xp,
      bonus: 0,
      retry: false,
      intro: false,
      finished: false,
      pct: 0,
    })
  }, [data, spec, session, buildPoolTasks])

  if (!spec) {
    return (
      <main id="main" className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
        <div className="clay flex flex-col items-start gap-4 p-6">
          <h1 className="text-title">{t('lesson.notFound')}</h1>
          <Button onClick={exit}>{kind === 'lesson' ? t('lesson.summary.toCourse') : t('lesson.summary.toPractice')}</Button>
        </div>
      </main>
    )
  }

  const busy = loading || (!error && (!data || !session || !explainer))
  const category = course.categories.find((c) => c.id === spec.catId)
  const grammarSections = spec.kind === 'lesson' && category ? grammarRefsOf(course.grammar, category) : []
  const size = course.lessonSize
  const lessonWords =
    spec.kind === 'lesson' && data && !Array.isArray(data.content)
      ? data.content.words.slice(spec.lessonIndex * size, (spec.lessonIndex + 1) * size)
      : []
  // Заголовок шапки — единственный h1 страницы, когда в содержимом своего h1 нет
  // (интро, итог и ошибка загрузки рисуют h1 сами).
  const contentHasH1 = !!error || (!!session && (session.finished || (session.intro && !!category)))
  // У тренировки, «Тренировки дня» и повтора ошибок урок не зачитывается заново — текст выхода нейтральный.
  const exitConfirmText =
    spec?.kind === 'practice' || session?.retry ? t('lesson.exitConfirm.neutralText') : t('lesson.exitConfirm.text')

  return (
    <div className="flex min-h-dvh flex-col">
      <SessionHeader
        title={title}
        heading={!contentHasH1}
        done={session && !session.finished ? session.index : 0}
        total={session?.tasks.length ?? 0}
        today={today}
        goal={goal}
        streak={streak}
        onExit={requestExit}
        exitConfirms={needsExitConfirm}
        grammar={grammarSections}
        onGrammar={setGrammarId}
      />

      {/* Постоянный слот под тост цели дня: тост живёт в потоке под шапкой и не перекрывает
          варианты, «Дальше» и текст задания. Слот зарезервирован всегда (h-12), поэтому
          появление и исчезновение тоста не меняет высоту страницы и не сдвигает содержимое. */}
      <div className="pointer-events-none mx-auto flex h-12 w-full max-w-3xl shrink-0 items-center justify-center px-4 sm:px-6">
        {cheer ? (
          <div role="status" aria-live="polite" className="flex justify-center">
            <p className="clay flex items-center gap-2 rounded-full px-4 py-2 text-sm motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2">
              <Flame className="size-4 text-gold" aria-hidden="true" />
              {t('lesson.daily.cheer')}
            </p>
          </div>
        ) : null}
      </div>

      <main id="main" ref={mainRef} tabIndex={-1} className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-6 outline-hidden sm:px-6">
        {error ? (
          <div className="clay flex flex-col items-start gap-4 p-6">
            <h1 className="text-title">{t('lesson.loadError')}</h1>
            <Button onClick={retry}>{t('common.retry')}</Button>
          </div>
        ) : busy || !session || !explainer ? (
          <div role="status">
            <span className="sr-only">{t('common.loading')}</span>
            <Skeleton className="h-72 w-full rounded-xl" aria-hidden="true" />
          </div>
        ) : session.finished ? (
          <Summary
            session={session}
            baseline={attemptStartRef.current}
            course={course}
            spec={spec}
            onRetryMistakes={retryMistakes}
            onAgain={again}
            noNewTasks={repeatEmpty}
            onExit={exit}
          />
        ) : session.intro && category ? (
          <LessonIntro
            category={category}
            number={spec.number}
            words={lessonWords}
            tasks={session.tasks}
            draft={
              session.index > 0 || session.ok + session.bad > 0
                ? { index: session.index, total: session.tasks.length }
                : null
            }
            onStart={requestRestart}
            onResume={closeIntro}
            onExit={requestExit}
            startConfirms={!!session && session.ok + session.bad > 0}
            exitConfirms={needsExitConfirm}
          />
        ) : (
          <Stage
            session={session}
            course={course}
            explainer={explainer}
            endings={data?.endings}
            showStages={spec.kind === 'lesson'}
            onResult={record}
            onNext={next}
            onExit={requestExit}
            onOpenGrammar={setGrammarId}
            onIntro={spec.kind === 'lesson' && category ? openIntro : undefined}
          />
        )}
      </main>

      <Dialog open={confirmRestart} onOpenChange={(open) => { if (!open) setConfirmRestart(false) }}>
        <DialogContent
          showCloseButton={false}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            if (restartConfirmedRef.current) {
              restartConfirmedRef.current = false
              // «Начать заново»: фокус — в начало нового занятия, а не на body.
              window.requestAnimationFrame(() => {
                const target = mainRef.current?.querySelector<HTMLElement>('[data-autofocus]') ?? mainRef.current
                target?.focus({ preventScroll: true })
              })
              return
            }
            restartOpenerRef.current?.focus({ preventScroll: true })
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('lesson.restartConfirm.title')}</DialogTitle>
            <DialogDescription>{t('lesson.restartConfirm.text')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmRestart(false)}>
              {t('lesson.restartConfirm.cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                restartConfirmedRef.current = true
                setConfirmRestart(false)
                restart()
              }}
            >
              {t('lesson.restartConfirm.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmExit} onOpenChange={(open) => { if (!open) setConfirmExit(false) }}>
        <DialogContent
          showCloseButton={false}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            exitOpenerRef.current?.focus({ preventScroll: true })
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('lesson.exitConfirm.title')}</DialogTitle>
            <DialogDescription>{exitConfirmText}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmExit(false)}>
              {t('lesson.exitConfirm.stay')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                exitOpenerRef.current = null
                setConfirmExit(false)
                exit()
              }}
            >
              {t('lesson.exitConfirm.leave')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <LazyGrammarSheet grammarId={grammarId} onClose={() => setGrammarId(null)} />
    </div>
  )
}

function SessionHeader({
  title,
  heading,
  done,
  total,
  today,
  goal,
  streak,
  onExit,
  exitConfirms,
  grammar,
  onGrammar,
}: {
  title: string
  /** Заголовок занятия — h1 страницы, если в содержимом нет своего h1. */
  heading: boolean
  done: number
  total: number
  today: number
  goal: number
  streak: number
  onExit: () => void
  /** Клик по выходу откроет диалог подтверждения (есть что терять): греем чанк по намерению. */
  exitConfirms: boolean
  /** Разделы грамматики темы; у тренировки их нет. */
  grammar: readonly GrammarRef[]
  onGrammar: (id: string) => void
}) {
  const { lang, t, plural } = useI18n()
  const [menu, setMenu] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const menuWrapRef = useRef<HTMLDivElement>(null)
  const menuId = 'session-grammar-menu'
  const over = today > goal
  const goalTitle = over ? t('lesson.daily.goalAriaOver', { today }) : t('lesson.daily.goal', { today, goal })
  const goalLabel = over ? t('lesson.daily.goalAriaOver', { today }) : t('lesson.daily.goalLabel')
  const only = grammar.length === 1 ? grammar[0] : null

  // Меню разделов: фокус на первом пункте при открытии, стрелки — по пунктам,
  // клик мимо и Escape закрывают меню; после Escape фокус возвращается на кнопку.
  useEffect(() => {
    if (!menu) return
    menuWrapRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true })
    const onDown = (e: MouseEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) setMenu(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Escape закрывает только меню и не должен открывать подтверждение выхода из занятия.
      e.preventDefault()
      e.stopPropagation()
      setMenu(false)
      menuButtonRef.current?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menu])

  return (
    <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur-md">
      {/* Компактная шапка в одну строку: h-14 + полоса хода = 63 px, заголовок обрезается многоточием. */}
      <div className="relative mx-auto flex h-14 max-w-3xl items-center gap-1.5 px-4 sm:gap-3 sm:px-6">
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0"
          onClick={onExit}
          aria-label={t('lesson.exit')}
          title={t('lesson.exit')}
          {...intentWarm(exitConfirms, preloadDialog)}
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
        </Button>
        {heading ? (
          <h1 className="min-w-0 flex-1 truncate text-label font-medium" title={title}>{title}</h1>
        ) : (
          <span className="min-w-0 flex-1 truncate text-label font-medium" title={title}>{title}</span>
        )}
        <span
          className="flex shrink-0 items-center gap-1 rounded-full border bg-card px-1.5 py-1 text-caption"
          title={goalTitle}
        >
          <Ring
            value={Math.min(today, goal)}
            max={goal}
            size={20}
            stroke={4}
            label={goalLabel}
            showValue={false}
          />
          <span className="num font-medium">
            {over ? today : `${today}/${goal}`}
          </span>
        </span>
        <span
          className="flex shrink-0 items-center gap-1 rounded-full border bg-card px-1.5 py-1 text-caption"
          title={t('lesson.daily.streak', { value: plural(streak, 'stats.days') })}
          role="img"
          aria-label={t('lesson.daily.streak', { value: plural(streak, 'stats.days') })}
        >
          <Flame className="size-4 text-gold" aria-hidden="true" />
          <span className="num font-medium">{streak}</span>
        </span>
        {only ? (
          <Button
            variant="ghost"
            size="icon"
            className="min-w-11 shrink-0 sm:w-auto sm:px-3"
            onClick={() => onGrammar(only.id)}
            aria-label={t('lesson.grammar')}
            title={t('lesson.grammar')}
            {...intentWarm(true, preloadGrammarSheet)}
          >
            <BookOpen className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">{t('lesson.grammar')}</span>
          </Button>
        ) : grammar.length > 1 ? (
          <div ref={menuWrapRef} className="shrink-0">
            <Button
              ref={menuButtonRef}
              variant="ghost"
              size="icon"
              className="min-w-11 shrink-0 sm:w-auto sm:px-3"
              aria-label={t('lesson.grammar')}
              title={t('lesson.grammar')}
              aria-haspopup="menu"
              aria-expanded={menu}
              aria-controls={menuId}
              onClick={() => setMenu((v) => !v)}
            >
              <BookOpen className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">{t('lesson.grammar')}</span>
              <ChevronDown className="hidden size-4 sm:block" aria-hidden="true" />
            </Button>
            <ul
              id={menuId}
              role="menu"
              aria-label={t('grammar.listLabel')}
              hidden={!menu}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
                const items = Array.from(
                  menuWrapRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
                )
                if (items.length === 0) return
                e.preventDefault()
                const at = items.indexOf(document.activeElement as HTMLElement)
                const step = e.key === 'ArrowDown' ? 1 : -1
                items[(at + step + items.length) % items.length]?.focus()
              }}
              className="absolute right-4 z-30 mt-1 w-60 rounded-md border bg-card p-1 shadow-md sm:right-6"
            >
              {grammar.map((section) => (
                <li key={section.id} role="none">
                  <Link
                    to={'/grammar/' + section.id}
                    role="menuitem"
                    onClick={() => setMenu(false)}
                    className="flex min-h-11 items-center rounded-sm px-2 py-1.5 text-label hover:bg-accent focus-visible:bg-accent"
                  >
                    {section.title[lang]}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      <SessionBar value={done} max={total} />
    </header>
  )
}

/** Полоса хода занятия: идёт к цели через follow и засыпает. */
function SessionBar({ value, max }: { value: number; max: number }) {
  const { t } = useI18n()
  const fillRef = useRef<HTMLElement>(null)
  const model = useRef({ v: 0, target: 0 })

  const { kick } = useLoop((dt, calm) => {
    const m = model.current
    if (m.v === m.target) return false
    m.v = follow(m.v, m.target, dt, 0.25, calm)
    if (fillRef.current) fillRef.current.style.transform = `scaleX(${m.v.toFixed(4)})`
    return m.v !== m.target
  })

  useEffect(() => {
    model.current.target = max > 0 ? Math.min(1, value / max) : 0
    kick()
  }, [value, max, kick])

  return (
    <div
      role="progressbar"
      aria-label={t('lesson.progress')}
      aria-valuemin={0}
      aria-valuemax={Math.max(1, max)}
      aria-valuenow={value}
      className="h-1.5 w-full overflow-hidden bg-muted"
    >
      <i ref={fillRef} className="block h-full origin-left bg-primary" style={{ transform: 'scaleX(0)' }} />
    </div>
  )
}

function Stage({
  session,
  course,
  explainer,
  endings,
  showStages,
  onResult,
  onNext,
  onExit,
  onOpenGrammar,
  onIntro,
}: {
  session: Session
  course: Course
  explainer: Explainer
  /** Словарь окончаний для объяснения ошибок ввода и выбора. */
  endings?: EndingsDict
  /** Показывать этап урока рядом с типом задания. */
  showStages: boolean
  onResult: (ok: boolean) => void
  onNext: () => void
  onExit: () => void
  onOpenGrammar: (id: string) => void
  /** Открыть вступление урока; у тренировки его нет. */
  onIntro?: () => void
}) {
  const { t } = useI18n()
  const stageRef = useRef<HTMLDivElement>(null)
  const primaryRef = useRef<HTMLButtonElement>(null)
  const liveRef = useRef<HTMLDivElement>(null)
  const task = session.tasks[session.index] as Task
  const total = session.tasks.length
  const isLast = session.index + 1 >= total
  const plan = planOf(session.tasks)
  const stageIndex = plan.findIndex((item) => item.stage === task.stage)

  // Смена задания очищает область объявления: иначе следующий неверный ответ с тем же текстом не озвучится.
  useEffect(() => {
    if (liveRef.current) liveRef.current.textContent = ''
  }, [session.index, task.key])

  // Клавиши: Ctrl+Enter — главное действие, 1–4 — вариант, ←/→ — оценка карточки, Esc — выход.
// В режиме «на казахском» озвучка не показывается: иначе она выдавала бы ответ.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const stage = stageRef.current
      // Удержание клавиши не должно повторять действие.
      if (!stage || e.repeat) return
      // Пока открыта панель грамматики или диалог выхода, клавиши принадлежат им: Esc закрывает диалог.
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return
      if (e.key === 'Escape') {
        onExit()
        return
      }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        primaryRef.current?.click()
        return
      }
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.key >= '1' && e.key <= '4') {
        stage.querySelector<HTMLElement>(`[data-option="${e.key}"]`)?.click()
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        stage.querySelector<HTMLElement>(`[data-card-grade="${e.key === 'ArrowLeft' ? 'bad' : 'ok'}"]`)?.click()
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [onExit])

  return (
    <>
      <div
        ref={stageRef}
        tabIndex={-1}
        role="group"
        aria-label={t('lesson.stage')}
        className="clay flex flex-1 flex-col gap-4 p-4 outline-none sm:gap-6 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{t(`lesson.kind.${task.kind}`)}</Badge>
            {showStages && stageIndex >= 0 ? (
              <span className="text-caption text-muted-foreground">
                {t('lesson.stageOf', { i: stageIndex + 1, n: plan.length })} · {t('lesson.stageName.' + task.stage)}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* «Вступление» — вторичная кнопка урока: видимая рамка outline и тач-цель 44 px. */}
            {onIntro ? (
              <Button
                variant="outline"
                size="sm"
                className="min-h-11"
                onClick={onIntro}
                {...intentWarm(session.ok + session.bad > 0, preloadDialog)}
              >
                <ListOrdered className="size-4" aria-hidden="true" />
                {t('lesson.intro.open')}
              </Button>
            ) : null}
            <span className="num text-caption text-muted-foreground">
              {t('lesson.count', { i: session.index + 1, n: total })}
            </span>
          </div>
        </div>

        {/* Тело задания занимает всю оставшуюся высоту карточки: вопрос сверху, ответы и действие — внизу. */}
        <div className="flex flex-1 flex-col">
          <TaskView
            key={`${session.index}:${task.key}`}
            task={task}
            course={course}
            explainer={explainer}
            endings={endings}
            primaryRef={primaryRef}
            liveRef={liveRef}
            stageRef={stageRef}
            isLast={isLast}
            onResult={onResult}
            onNext={onNext}
            onOpenGrammar={onOpenGrammar}
          />
        </div>
      </div>
      <div ref={liveRef} className="sr-only" role="status" aria-live="polite" aria-atomic="true" />
    </>
  )
}

interface ViewProps {
  checked: boolean
  ok: boolean
  /** message — текст результата, panel — сводка панели разбора для live-области. */
  grade: (wordId: string | null, good: boolean, message?: string, panel?: string) => void
  onNext: () => void
  nextLabel: string
  primaryRef: RefObject<HTMLButtonElement | null>
}

/** Общие данные для разбора неверного ответа в заданиях на ввод и выбор. */
interface AnswerProps {
  endings?: EndingsDict
  grammar: Course['grammar']
  onOpenGrammar: (id: string) => void
}

function TaskView({
  task,
  course,
  explainer,
  endings,
  primaryRef,
  liveRef,
  stageRef,
  isLast,
  onResult,
  onNext,
  onOpenGrammar,
}: {
  task: Task
  course: Course
  explainer: Explainer
  endings?: EndingsDict
  primaryRef: RefObject<HTMLButtonElement | null>
  liveRef: RefObject<HTMLDivElement | null>
  stageRef: RefObject<HTMLDivElement | null>
  isLast: boolean
  onResult: (ok: boolean) => void
  onNext: () => void
  onOpenGrammar: (id: string) => void
}) {
  const { t } = useI18n()
  const { update } = useStore()
  const [checked, setChecked] = useState(false)
  const [ok, setOk] = useState(false)
  // Задание оценивается один раз: второй клик до перерисовки не должен дать второй ответ.
  const answered = useRef(false)

  const focusFirst = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return
    const target =
      stage.querySelector<HTMLElement>('[data-autofocus]') ??
      stage.querySelector<HTMLElement>('button.word-block:not(:disabled)') ??
      stage
    target.focus({ preventScroll: true })
  }, [stageRef])

  useEffect(() => {
    focusFirst()
  }, [focusFirst])

  useEffect(() => {
    if (checked) primaryRef.current?.focus({ preventScroll: true })
  }, [checked, primaryRef])

  // Причина ошибки приходит одним сообщением: live-область обновляется один раз за ответ.
  // В сборке блоков к причине добавляется сводка панели разбора: заголовок и доступные действия.
  const grade = (wordId: string | null, good: boolean, message?: string, panel?: string) => {
    if (checked || answered.current) return
    answered.current = true
    setChecked(true)
    setOk(good)
    update((s) => (wordId ? gradeWord(s, wordId, good) : gradeNoWord(s, good)))
    onResult(good)
    if (liveRef.current) {
      // В карточке это самооценка, а не проверка ответа: сообщаем, что выбрал ученик.
      const base =
        message ??
        (task.kind === 'card'
          ? good
            ? t('lesson.card.knewTitle')
            : `${t('lesson.card.didntKnowTitle')}. ${t('lesson.card.didntKnowHint')}`
          : good
            ? t('lesson.correct')
            : t('lesson.wrong'))
      if (!panel) {
        liveRef.current.textContent = base
      } else {
        const text = base.trim()
        liveRef.current.textContent = `${text}${/[.!?…:]$/.test(text) ? ' ' : '. '}${panel}`
      }
    }
  }

  const view: ViewProps = { checked, ok, grade, onNext, nextLabel: isLast ? t('lesson.finish') : t('lesson.next'), primaryRef }

  switch (task.kind) {
    case 'card':
      return <CardView task={task} {...view} />
    case 'choice':
      return <ChoiceView task={task} {...view} />
    case 'type':
      return (
        <TypeView
          task={task}
          endings={endings}
          grammar={course.grammar}
          onOpenGrammar={onOpenGrammar}
          {...view}
        />
      )
    case 'sentence':
    case 'morph':
      return (
        <BlocksView
          task={task}
          course={course}
          explainer={explainer}
          onOpenGrammar={onOpenGrammar}
          {...view}
        />
      )
    case 'quiz':
      return <QuizView task={task} {...view} />
    case 'cloze':
      return (
        <ClozeView
          task={task}
          endings={endings}
          grammar={course.grammar}
          onOpenGrammar={onOpenGrammar}
          {...view}
        />
      )
    case 'translate':
      return (
        <TranslateView
          task={task}
          endings={endings}
          grammar={course.grammar}
          onOpenGrammar={onOpenGrammar}
          {...view}
        />
      )
    case 'listen':
      return (
        <ListenView
          task={task}
          endings={endings}
          grammar={course.grammar}
          onOpenGrammar={onOpenGrammar}
          {...view}
        />
      )
    case 'match':
      return <MatchView task={task} {...view} />
  }
}

function CardView({ task, checked, ok, grade, onNext, nextLabel, primaryRef }: { task: Extract<Task, { kind: 'card' }> } & ViewProps) {
  const { lang, t } = useI18n()
  const [flipped, setFlipped] = useState(false)
  const word = task.word
  const frontFit = { '--card-chars': longestPiece(word.kk), '--card-max': '2.25rem' } as CSSProperties
  const backFit = { '--card-chars': longestPiece(word[lang].w), '--card-max': '1.5rem' } as CSSProperties

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6">
      <div className="flip relative w-full" data-flipped={flipped ? 'true' : 'false'}>
        <button
          type="button"
          className="flip-inner w-full text-left"
          disabled={checked}
          onClick={() => setFlipped((f) => !f)}
        >
          <span className="sr-only">
            {flipped ? (
              word[lang].w
            ) : (
              <>
                <span lang="kk">{word.kk}</span>. {t('lesson.card.tapToFlip')}
              </>
            )}
          </span>
          <span
            className="flip-face card-fit clay clay-raised flex min-h-52 flex-col items-center justify-center gap-3 p-6 text-center"
            aria-hidden="true"
          >
            <span className="card-word kk" lang="kk" style={frontFit}>
              {word.kk}
            </span>
            <span className="kk text-muted-foreground" lang="kk">{word.ex}</span>
            <span className="text-caption text-muted-foreground">{t('lesson.card.tapToFlip')}</span>
          </span>
          <span
            className="flip-face flip-back card-fit clay clay-raised flex min-h-52 flex-col items-center justify-center gap-3 p-6 text-center"
            aria-hidden="true"
          >
            <span className="card-word" style={backFit}>
              {word[lang].w}
            </span>
            <span className="text-muted-foreground">{word[lang].ex}</span>
          </span>
        </button>
        {/* Озвучка слова и примера — над карточкой, вне кнопки переворота: клик не переворачивает карточку. */}
        <div className="absolute top-3 right-3 flex items-center gap-1">
          <SpeakButton text={word.kk} wordId={word.id} kind="w" />
          <SpeakButton text={word.ex} wordId={word.id} kind="e" />
        </div>
      </div>

      {checked ? (
        <FeedbackPanel
          tone={ok ? 'ok' : 'neutral'}
          title={ok ? t('lesson.card.knewTitle') : t('lesson.card.didntKnowTitle')}
        >
          {ok ? null : <p className="mt-1 text-muted-foreground">{t('lesson.card.didntKnowHint')}</p>}
          <p className="mt-1">
            <span className="kk" lang="kk">{word.kk}</span> — {word[lang].w}
          </p>
          <p className="text-muted-foreground">
            <span className="kk" lang="kk">{word.ex}</span> — {word[lang].ex}
          </p>
        </FeedbackPanel>
      ) : null}

      <div className="flex flex-wrap items-center justify-center gap-3">
        {checked ? (
          <Button ref={primaryRef} data-autofocus onClick={onNext}>
            {nextLabel}
          </Button>
        ) : !flipped ? (
          <Button ref={primaryRef} data-autofocus onClick={() => setFlipped(true)}>
            {t('lesson.card.flip')}
          </Button>
        ) : (
          <>
            <Button variant="outline" data-card-grade="bad" onClick={() => grade(word.id, false)}>
              {t('lesson.card.didntKnow')}
            </Button>
            <Button ref={primaryRef} data-autofocus data-card-grade="ok" onClick={() => grade(word.id, true)}>
              {t('lesson.card.knew')}
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

/** Длина самого длинного неразрывного куска слова: по ней подбирается размер шрифта на карточке. */
function longestPiece(text: string): number {
  return text.split(/[\s-–—]+/).reduce((max, part) => Math.max(max, part.length), 1)
}

/** Казахские буквы, которых нет в русском и английском алфавитах: по ним вариант помечается как казахский. */
const KAZAKH_LETTER = /[әіңғүұқөһӘІҢҒҮҰҚӨҺ]/

/** Есть ли в тексте казахские буквы: в казахском наборе вариантов `lang="kk"` ставится только таким вариантам. */
export function hasKazakhLetters(text: string): boolean {
  return KAZAKH_LETTER.test(text)
}

function Options({
  prompt,
  promptKk,
  options,
  optionKk,
  optionKkSet,
  correct,
  picked,
  checked,
  onPick,
  speak,
  speakId,
  speakKind = 'w',
}: {
  /** Вопрос над вариантами; без него остаются только варианты. */
  prompt?: string
  promptKk?: boolean
  options: string[]
  /** Варианты на казахском: флаг на весь набор или предикат по казахскому тексту варианта. */
  optionKk?: boolean | ((option: string) => boolean)
  /** Весь набор казахский: класс kk на всех вариантах, lang="kk" — по optionKk. */
  optionKkSet?: boolean
  correct: number
  picked: number | null
  checked: boolean
  onPick: (index: number) => void
  speak?: string
  /** id слова для предзаписанного клипа; без него — только системный голос. */
  speakId?: string
  /** w — слово, e — пример. */
  speakKind?: 'w' | 'e'
}) {
  return (
    <div className="flex flex-1 flex-col gap-4 sm:justify-center sm:gap-6">
      {prompt ? (
        <div className="flex items-start gap-2">
          <p className={cn('min-w-0 break-words text-title', promptKk && 'kk')} lang={promptKk ? 'kk' : undefined}>{prompt}</p>
          {speak ? <SpeakButton text={speak} wordId={speakId} kind={speakKind} /> : null}
        </div>
      ) : null}
      {/* На мобильном варианты ответа уходят к нижнему краю карточки — в зону большого пальца. */}
      <div className="mt-auto grid gap-3 sm:mt-0 sm:grid-cols-2">
        {options.map((option, i) => {
          const state = !checked ? undefined : i === correct ? 'right' : i === picked ? 'wrong' : undefined
          const kkLang = typeof optionKk === 'function' ? optionKk(option) : !!optionKk
          const kkClass = optionKkSet ?? kkLang
          return (
            <button
              key={i}
              type="button"
              className={cn('option', kkClass && 'kk')}
              lang={kkLang ? 'kk' : undefined}
              data-option={i + 1}
              data-state={state}
              data-autofocus={i === 0 ? true : undefined}
              disabled={checked}
              aria-pressed={picked === i}
              onClick={() => onPick(i)}
            >
              <span className="num grid size-6 shrink-0 place-items-center rounded-sm border text-caption" aria-hidden="true">
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">{option}</span>
              {state === 'right' ? <Check className="size-4 shrink-0 text-success" aria-hidden="true" /> : null}
              {state === 'wrong' ? <X className="size-4 shrink-0 text-destructive" aria-hidden="true" /> : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function ChoiceView({ task, checked, ok, grade, onNext, nextLabel, primaryRef }: { task: Extract<Task, { kind: 'choice' }> } & ViewProps) {
  const { lang, t } = useI18n()
  const [picked, setPicked] = useState<number | null>(null)
  const word = task.word
  const toKk = task.dir === 'toKk'
  const options = task.options.map((w) => (toKk ? w.kk : w[lang].w))

  const pick = (i: number) => {
    if (checked) return
    setPicked(i)
    grade(word.id, i === task.correct)
  }

  return (
    <div className="flex flex-1 flex-col gap-4 sm:gap-6">
      <p className="text-caption text-muted-foreground">{t(toKk ? 'lesson.choice.toKk' : 'lesson.choice.fromKk')}</p>
      <Options
        prompt={toKk ? word[lang].w : word.kk}
        promptKk={!toKk}
        options={options}
        optionKk={toKk}
        correct={task.correct}
        picked={picked}
        checked={checked}
        onPick={pick}
        speak={toKk ? undefined : word.kk}
        speakId={toKk ? undefined : word.id}
        speakKind="w"
      />
      {checked ? (
        <>
          <FeedbackPanel tone={ok ? 'ok' : 'bad'} title={ok ? t('lesson.correct') : t('lesson.wrong')}>
            <p className="mt-1">
              <span className="kk" lang="kk">{word.kk}</span> — {word[lang].w}
            </p>
            <p className="text-muted-foreground">
              <span className="kk" lang="kk">{word.ex}</span> — {word[lang].ex}
            </p>
          </FeedbackPanel>
          <div>
            <Button ref={primaryRef} onClick={onNext}>
              {nextLabel}
            </Button>
          </div>
        </>
      ) : null}
    </div>
  )
}

export function QuizView({ task, checked, ok, grade, onNext, nextLabel, primaryRef }: { task: Extract<Task, { kind: 'quiz' }> } & ViewProps) {
  const { lang, t } = useI18n()
  const [picked, setPicked] = useState<number | null>(null)
  const raw = quizOptions(task.item, lang)
  // Варианты перемешиваем один раз на экземпляр задания: порядок не должен меняться при перерисовке.
  const [order] = useState(() => shuffle(raw.map((_, i) => i)))
  const options = order.map((i) => raw[i] ?? '')
  const correct = order.indexOf(task.item.correct)
  // Набор options.kk казахский: класс kk на всех вариантах (один вес шрифта),
  // а lang="kk" — только у вариантов с казахскими буквами. Наборы options.ru/en не размечаются:
  // казахские буквы в цитатах («после «м», «н», «ң»») не делают вариант казахским.
  const kkSet = 'kk' in task.item.options

  const pick = (i: number) => {
    if (checked) return
    setPicked(i)
    grade(null, i === correct)
  }

  return (
    <div className="flex flex-1 flex-col gap-4 sm:gap-6">
      <Options
        prompt={task.item[lang].q}
        options={options}
        optionKk={kkSet ? hasKazakhLetters : false}
        optionKkSet={kkSet}
        correct={correct}
        picked={picked}
        checked={checked}
        onPick={pick}
      />
      {checked ? (
        <>
          <FeedbackPanel tone={ok ? 'ok' : 'bad'} title={ok ? t('lesson.correct') : t('lesson.wrong')}>
            {task.item[lang].why ? (
              <p className="mt-1">
                <strong className="font-medium">{t('lesson.quizWhy')}:</strong> {task.item[lang].why}
              </p>
            ) : null}
          </FeedbackPanel>
          <div>
            <Button ref={primaryRef} onClick={onNext}>
              {nextLabel}
            </Button>
          </div>
        </>
      ) : null}
    </div>
  )
}

function TypeView({
  task,
  checked,
  ok,
  grade,
  onNext,
  nextLabel,
  primaryRef,
  endings,
  grammar,
  onOpenGrammar,
}: { task: Extract<Task, { kind: 'type' }> } & ViewProps & AnswerProps) {
  const { lang, t } = useI18n()
  const [value, setValue] = useState('')
  const [result, setResult] = useState<AnswerExplanation | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const word = task.word

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (checked || !value.trim()) return
    const res = explainAnswer(task, value, { lang, endings })
    setResult(res)
    grade(word.id, res.ok, res.ok ? undefined : `${t('lesson.wrong')}. ${answerHintText(res, t)}`)
  }

  return (
    <form onSubmit={submit} className="flex flex-1 flex-col gap-4 sm:justify-center sm:gap-6">
      <div className="flex flex-col gap-2">
        <label htmlFor="type-answer" className="text-caption text-muted-foreground">
          {t('lesson.type.prompt')}
        </label>
        <p className="break-words text-title">{word[lang].w}</p>
      </div>

      {/* Поле, казахская клавиатура и «Проверить» — у нижнего края карточки: при открытой
          экранной клавиатуре и то и другое остаётся в видимой области. */}
      <div className="mt-auto flex flex-col gap-4 sm:mt-0 sm:gap-6">
        <div className="flex flex-col gap-2">
          <Input
            id="type-answer"
            ref={inputRef}
            data-autofocus
            className="kk h-12 text-heading"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={checked}
            lang="kk"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
            enterKeyHint="done"
            placeholder={t('lesson.type.placeholder')}
          />
          {checked ? null : (
            <KazakhKeyboard inputRef={inputRef} onInsert={setValue} label={t('lesson.keyboard.label')} />
          )}
        </div>

        {checked ? (
          <>
            <FeedbackPanel tone={ok ? 'ok' : 'bad'} title={ok ? t('lesson.correct') : t('lesson.wrong')}>
              {result && !result.ok ? (
                <AnswerHint result={result} grammar={grammar} onOpenGrammar={onOpenGrammar} />
              ) : null}
              <p className="mt-1">
                {t('lesson.answerIs')}: <span className="kk" lang="kk">{word.kk}</span>
              </p>
              <p className="text-muted-foreground">
                <span className="kk" lang="kk">{word.ex}</span> — {word[lang].ex}
              </p>
            </FeedbackPanel>
            <div>
              <Button type="button" ref={primaryRef} onClick={onNext}>
                {nextLabel}
              </Button>
            </div>
          </>
        ) : (
          <div>
            <Button type="submit" ref={primaryRef} disabled={!value.trim()}>
              {t('lesson.check')}
            </Button>
          </div>
        )}
      </div>
    </form>
  )
}

function BlocksView({
  task,
  course,
  explainer,
  checked,
  grade,
  onNext,
  nextLabel,
  primaryRef,
  onOpenGrammar,
}: { task: Extract<Task, { kind: 'sentence' | 'morph' }> } & ViewProps & {
  course: Course
  explainer: Explainer
  onOpenGrammar: (id: string) => void
}) {
  const { lang, t } = useI18n()
  const { state } = useStore()
  const [answer, setAnswer] = useState<number[]>([])
  const [result, setResult] = useState<Explanation | null>(null)
  const [showSolution, setShowSolution] = useState(false)

  const sentence = task.kind === 'sentence'
  const bank = useMemo<BlockItem[]>(
    () =>
      task.kind === 'sentence'
        ? task.bank.map((p) => ({ text: p.text, punct: p.punct }))
        : task.bank.map((b) => ({ text: b, affix: b.startsWith('-') })),
    [task],
  )
  const correct = task.kind === 'sentence' ? task.parts.map((p) => p.text) : task.item.blocks
  const chosen = answer.map((i) => bank[i]?.text ?? '')
  const marks = checked ? chosen.map((text, i) => (text === correct[i] ? ('right' as const) : ('wrong' as const))) : undefined
  const prompt = task.kind === 'sentence' ? task.word[lang].ex : task.item[lang].prompt

  const check = () => {
    if (checked || answer.length === 0) return
    const item = task.kind === 'sentence' ? sentenceItem(task) : task.item
    const r = explainer.explain(item, chosen, lang)
    setResult(r)
    grade(
      task.kind === 'sentence' ? task.word.id : null,
      r.ok,
      r.ok ? undefined : `${t('lesson.wrong')}. ${explanationReason(r, t)}`,
      r.ok ? undefined : explainPanelSummary(r, course.grammar, lang, t),
    )
  }

  return (
    <div className="flex flex-1 flex-col gap-4 sm:justify-center sm:gap-6">
      <p className="break-words text-title">{prompt}</p>

      {/* Строка ответа, банк блоков и «Проверить» — в нижней части карточки, под большим пальцем. */}
      <div className="mt-auto flex flex-col gap-4 sm:mt-0 sm:gap-6">
        <Blocks
          bank={bank}
          answer={answer}
          onChange={setAnswer}
          checked={checked}
          marks={marks}
          hidePunct={sentence && state.hidePunct}
          labels={{
            answer: t('lesson.blocks.answer'),
            bank: t('lesson.blocks.bank'),
            empty: t('lesson.blocks.empty'),
            keys: t('lesson.blocks.keys'),
            right: t('lesson.right'),
            wrong: t('lesson.wrong'),
          }}
        />

        <div>
          {checked ? (
            <Button ref={primaryRef} onClick={onNext}>
              {nextLabel}
            </Button>
          ) : (
            <Button ref={primaryRef} onClick={check} disabled={answer.length === 0}>
              {t('lesson.check')}
            </Button>
          )}
        </div>
      </div>

      {result ? (
        <ExplainPanel
          result={result}
          lang={lang}
          grammar={course.grammar}
          onOpenGrammar={onOpenGrammar}
          showSolution={showSolution}
          onToggleSolution={() => setShowSolution((v) => !v)}
        />
      ) : null}
    </div>
  )
}

function ClozeView({
  task,
  checked,
  ok,
  grade,
  onNext,
  nextLabel,
  primaryRef,
  endings,
  grammar,
  onOpenGrammar,
}: { task: Extract<Task, { kind: 'cloze' }> } & ViewProps & AnswerProps) {
  const { lang, t } = useI18n()
  const [picked, setPicked] = useState<number | null>(null)
  const [explanation, setExplanation] = useState<AnswerExplanation | null>(null)
  const word = task.word

  const pick = (i: number) => {
    if (checked) return
    const res = explainAnswer(task, i, { lang, endings })
    setPicked(i)
    setExplanation(res)
    grade(word.id, i === task.correct, res.ok ? undefined : `${t('lesson.wrong')}. ${answerHintText(res, t)}`)
  }

  return (
    <div className="flex flex-1 flex-col gap-4 sm:gap-6">
      <p className="text-caption text-muted-foreground">{t('lesson.cloze.prompt')}</p>
      <div>
        <p className="kk break-words text-title" lang="kk">
          {task.before ? task.before + ' ' : ''}
          <span
            className={cn(
              'inline-block min-w-20 border-b-2 border-dashed px-2 text-center',
              !checked && 'border-primary',
              checked && (ok ? 'border-success text-success' : 'border-destructive text-destructive'),
            )}
          >
            {checked ? task.form : '\u00A0'}
          </span>
          {task.after ? ' ' + task.after : ''}
        </p>
        <p className="mt-1 text-muted-foreground">{word[lang].ex}</p>
      </div>
      <Options
        options={task.options.map((w) => w.kk)}
        optionKk
        correct={task.correct}
        picked={picked}
        checked={checked}
        onPick={pick}
      />
      {checked ? (
        <>
          <FeedbackPanel tone={ok ? 'ok' : 'bad'} title={ok ? t('lesson.correct') : t('lesson.wrong')}>
            {checked && !ok && explanation ? (
              <AnswerHint result={explanation} grammar={grammar} onOpenGrammar={onOpenGrammar} />
            ) : null}
            <p className="mt-1">
              <span className="kk" lang="kk">{word.ex}</span> — {word[lang].ex}
            </p>
            <p className="text-muted-foreground">
              <span className="kk" lang="kk">{word.kk}</span> — {word[lang].w}
            </p>
          </FeedbackPanel>
          <div>
            <Button ref={primaryRef} onClick={onNext}>
              {nextLabel}
            </Button>
          </div>
        </>
      ) : null}
    </div>
  )
}

function TranslateView({
  task,
  checked,
  ok,
  grade,
  onNext,
  nextLabel,
  primaryRef,
  endings,
  grammar,
  onOpenGrammar,
}: { task: Extract<Task, { kind: 'translate' }> } & ViewProps & AnswerProps) {
  const { lang, t } = useI18n()
  const [picked, setPicked] = useState<number | null>(null)
  const [explanation, setExplanation] = useState<AnswerExplanation | null>(null)
  const word = task.word

  const pick = (i: number) => {
    if (checked) return
    const res = explainAnswer(task, i, { lang, endings })
    setPicked(i)
    setExplanation(res)
    grade(word.id, i === task.correct, res.ok ? undefined : `${t('lesson.wrong')}. ${answerHintText(res, t)}`)
  }

  return (
    <div className="flex flex-1 flex-col gap-4 sm:gap-6">
      <p className="text-caption text-muted-foreground">{t('lesson.translate.prompt')}</p>
      <div className="flex items-start gap-2">
        <p className="kk min-w-0 break-words text-title" lang="kk">{word.ex}</p>
        <SpeakButton text={word.ex} wordId={word.id} kind="e" />
      </div>
      <Options
        options={task.options.map((w) => w[lang].ex)}
        correct={task.correct}
        picked={picked}
        checked={checked}
        onPick={pick}
      />
      {checked ? (
        <>
          <FeedbackPanel tone={ok ? 'ok' : 'bad'} title={ok ? t('lesson.correct') : t('lesson.wrong')}>
            {checked && !ok && explanation ? (
              <AnswerHint result={explanation} grammar={grammar} onOpenGrammar={onOpenGrammar} />
            ) : null}
            <p className="mt-1">
              <span className="kk" lang="kk">{word.ex}</span> — {word[lang].ex}
            </p>
          </FeedbackPanel>
          <div>
            <Button ref={primaryRef} onClick={onNext}>
              {nextLabel}
            </Button>
          </div>
        </>
      ) : null}
    </div>
  )
}

/** Сколько ждём клип в открытом задании «на слух», прежде чем показать слово и подсказку (≤ 5 с). */
const LISTEN_CLIP_WAIT_MS = 4500

export function ListenView({
  task,
  checked,
  ok,
  grade,
  onNext,
  nextLabel,
  primaryRef,
  endings,
  grammar,
  onOpenGrammar,
}: { task: Extract<Task, { kind: 'listen' }> } & ViewProps & AnswerProps) {
  const { lang, t } = useI18n()
  const voice = useKazakhVoice()
  const [picked, setPicked] = useState<number | null>(null)
  const [explanation, setExplanation] = useState<AnswerExplanation | null>(null)
  const word = task.word
  const { manifest, settled } = useAudioManifest(word.id)
  const clip = resolveClipUrl(manifest, word.id, 'w')
  const canPlay = Boolean(clip || voice)
  // Клип мог не прийти (манифест висит или отказал уже после сборки), а голоса нет: не держим
  // пользователя перед неактивной кнопкой дольше LISTEN_CLIP_WAIT_MS — показываем слово и подсказку.
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    setWaited(false)
    if (canPlay) return
    const timer = window.setTimeout(() => setWaited(true), LISTEN_CLIP_WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [canPlay, word.id])
  const showNoVoice = !canPlay && (settled || waited)

  // Произносим слово при появлении задания: предзаписанный клип, а без него — системный голос.
  // Если браузер ждёт жеста, рядом есть кнопка; подсказка «голоса нет» — только без клипа и голоса.
  useEffect(() => {
    if (clip) playAudioClip(clip)
    else if (voice) speak(word.kk, voice)
  }, [clip, voice, word.kk])

  const pick = (i: number) => {
    if (checked) return
    const res = explainAnswer(task, i, { lang, endings })
    setPicked(i)
    setExplanation(res)
    grade(word.id, i === task.correct, res.ok ? undefined : `${t('lesson.wrong')}. ${answerHintText(res, t)}`)
  }

  const play = () => {
    if (clip) playAudioClip(clip)
    else if (voice) speak(word.kk, voice)
  }

  return (
    <div className="flex flex-1 flex-col gap-4 sm:gap-6">
      <p className="text-caption text-muted-foreground">{t('lesson.listen.prompt')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" data-autofocus disabled={!canPlay} onClick={play}>
          <Volume2 className="size-4" aria-hidden="true" />
          {checked ? t('lesson.listen.again') : t('lesson.listen.play')}
        </Button>
        {showNoVoice ? (
          <>
            <span className="kk text-title" lang="kk">{word.kk}</span>
            <span className="text-caption text-muted-foreground">{t('lesson.listen.noVoice')}</span>
          </>
        ) : null}
      </div>
      <Options
        options={task.options.map((w) => w[lang].w)}
        correct={task.correct}
        picked={picked}
        checked={checked}
        onPick={pick}
      />
      {checked ? (
        <>
          <FeedbackPanel tone={ok ? 'ok' : 'bad'} title={ok ? t('lesson.correct') : t('lesson.wrong')}>
            {checked && !ok && explanation ? (
              <AnswerHint result={explanation} grammar={grammar} onOpenGrammar={onOpenGrammar} />
            ) : null}
            <p className="mt-1">
              <span className="kk" lang="kk">{word.kk}</span> — {word[lang].w}
            </p>
            <p className="text-muted-foreground">
              <span className="kk" lang="kk">{word.ex}</span> — {word[lang].ex}
            </p>
          </FeedbackPanel>
          <div>
            <Button ref={primaryRef} onClick={onNext}>
              {nextLabel}
            </Button>
          </div>
        </>
      ) : null}
    </div>
  )
}

function MatchView({ task, checked, ok, grade, onNext, nextLabel, primaryRef }: { task: Extract<Task, { kind: 'match' }> } & ViewProps) {
  const { lang, t } = useI18n()
  // Переводы перемешиваем один раз на экземпляр задания; порядок должен отличаться от порядка слов.
  const [order] = useState(() => {
    const ids = task.words.map((w) => w.id)
    for (let i = 0; i < 8; i++) {
      const next = shuffle(ids)
      if (next.join('|') !== ids.join('|')) return next
    }
    return ids.slice().reverse()
  })
  const [left, setLeft] = useState<string | null>(null)
  const [right, setRight] = useState<string | null>(null)
  const [solved, setSolved] = useState<ReadonlySet<string>>(new Set())
  const [wrong, setWrong] = useState<readonly [string, string] | null>(null)
  const [mistakes, setMistakes] = useState(0)
  const byId = new Map(task.words.map((w) => [w.id, w] as const))

  // Неверная пара показывается полсекунды и снимается.
  useEffect(() => {
    if (!wrong) return
    const timer = window.setTimeout(() => setWrong(null), 600)
    return () => window.clearTimeout(timer)
  }, [wrong])

  const choose = (side: 'kk' | 'tr', id: string) => {
    if (checked || wrong || solved.has(id)) return
    const nextLeft = side === 'kk' ? (left === id ? null : id) : left
    const nextRight = side === 'tr' ? (right === id ? null : id) : right
    if (nextLeft === null || nextRight === null) {
      setLeft(nextLeft)
      setRight(nextRight)
      return
    }
    setLeft(null)
    setRight(null)
    if (nextLeft === nextRight) {
      const next = new Set(solved)
      next.add(nextLeft)
      setSolved(next)
      if (next.size >= task.words.length) grade(null, mistakes === 0)
      return
    }
    setMistakes((n) => n + 1)
    setWrong([nextLeft, nextRight])
  }

  const state = (side: 'kk' | 'tr', id: string): 'right' | 'wrong' | undefined => {
    if (solved.has(id)) return 'right'
    return wrong && (side === 'kk' ? wrong[0] : wrong[1]) === id ? 'wrong' : undefined
  }

  const mark = (side: 'kk' | 'tr', id: string) => {
    const value = state(side, id)
    if (value === 'right') return <Check className="size-4 shrink-0 text-success" aria-hidden="true" />
    if (value === 'wrong') return <X className="size-4 shrink-0 text-destructive" aria-hidden="true" />
    return null
  }

  return (
    <div className="flex flex-1 flex-col gap-4 sm:justify-center sm:gap-6">
      <p className="text-caption text-muted-foreground">{t('lesson.match.prompt')}</p>
      <div className="mt-auto grid gap-4 sm:mt-0 sm:grid-cols-2">
        <div role="group" aria-label={t('lesson.match.left')} className="flex flex-col gap-2">
          {task.words.map((w, i) => (
            <button
              key={w.id}
              type="button"
              className="option kk"
              lang="kk"
              data-state={state('kk', w.id)}
              data-selected={left === w.id ? 'true' : undefined}
              data-autofocus={i === 0 ? true : undefined}
              disabled={checked || solved.has(w.id)}
              aria-pressed={left === w.id}
              onClick={() => choose('kk', w.id)}
            >
              <span className="min-w-0 flex-1">{w.kk}</span>
              {mark('kk', w.id)}
            </button>
          ))}
        </div>
        <div role="group" aria-label={t('lesson.match.right')} className="flex flex-col gap-2">
          {order.map((id) => {
            const w = byId.get(id)
            if (!w) return null
            return (
              <button
                key={id}
                type="button"
                className="option"
                data-state={state('tr', id)}
                data-selected={right === id ? 'true' : undefined}
                disabled={checked || solved.has(id)}
                aria-pressed={right === id}
                onClick={() => choose('tr', id)}
              >
                <span className="min-w-0 flex-1">{w[lang].w}</span>
                {mark('tr', id)}
              </button>
            )
          })}
        </div>
      </div>
      {mistakes > 0 ? (
        <p className="num text-caption text-muted-foreground">{t('lesson.match.mistakes', { n: mistakes })}</p>
      ) : null}
      {checked ? (
        <>
          <FeedbackPanel tone={ok ? 'ok' : 'bad'} title={ok ? t('lesson.correct') : t('lesson.wrong')}>
            <ul className="mt-1 flex flex-col gap-1">
              {task.words.map((w) => (
                <li key={w.id}>
                  <span className="kk" lang="kk">{w.kk}</span> — {w[lang].w}
                </li>
              ))}
            </ul>
          </FeedbackPanel>
          <div>
            <Button ref={primaryRef} onClick={onNext}>
              {nextLabel}
            </Button>
          </div>
        </>
      ) : null}
    </div>
  )
}

/** Сколько строк со словами для повторения показываем в итоге. */
const REVIEW_LIMIT = 8

/** Сколько новых достижений показываем в карточке итога: остальные сворачиваются в «и ещё N». */
const SUMMARY_ACHIEVEMENTS_LIMIT = 3

export function Summary({
  session,
  baseline,
  course,
  spec,
  onRetryMistakes,
  onAgain,
  noNewTasks = false,
  onExit,
}: {
  session: Session
  /** Достижения, открытые к началу попытки: в итог попадает только разница с этим снимком. */
  baseline: ReadonlySet<AchievementId>
  course: Course
  spec: Spec
  onRetryMistakes: () => void
  onAgain: () => void
  /** В пуле не осталось новых заданий: вместо повтора тех же показываем сообщение. */
  noNewTasks?: boolean
  onExit: () => void
}) {
  const { lang, t, plural } = useI18n()
  const { state } = useStore()
  const [now] = useState(() => Date.now())
  // На итоге новые достижения показывает сама карточка: плашка поверх результата перекрывала бы
  // данные и кнопки, поэтому здесь же забираем их из журнала объявленных и гасим плашку.
  const [freshAchievements, setFreshAchievements] = useState<AchievementId[]>([])
  useEffect(() => {
    window.dispatchEvent(new Event(SUMMARY_OPEN_EVENT))
    // collectNewAchievements помечает новые id объявленными, чтобы плашка не повторила их позже.
    // Достижение, открытое последним ответом, плашка могла уже объявить в фазе вопроса —
    // тогда collect вернёт [], поэтому добавляем всё, что открылось в состоянии за попытку.
    const fresh = collectNewAchievements(state)
    const merged = new Set<AchievementId>(fresh)
    for (const id of unlockedAchievements(state)) if (!baseline.has(id)) merged.add(id)
    const order = (id: AchievementId): number => ACHIEVEMENTS.findIndex((item) => item.id === id)
    const nextIds = Array.from(merged).sort((a, b) => order(a) - order(b))
    if (nextIds.length > 0) setFreshAchievements(nextIds)
  }, [state, baseline])
  const total = session.tasks.length
  // XP итога — только этот сеанс: ответы по стоимости store.ts плюс бонус за первое прохождение урока.
  // Правки XP из другой вкладки (общий state.xp) на итог больше не влияют.
  const xp = sessionXp(session.ok, session.bad, session.bonus)
  const today = todayCount(state)
  const goal = state.goal
  const streak = currentStreak(state)
  const left = Math.max(0, goal - today)
  const met = today >= goal
  const over = today > goal
  const seconds = Math.max(0, Math.round((now - session.startedAt) / 1000))
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  const quickMinutes = estimateMinutes(QUICK_MAX_TASKS)
  // Разбивка по этапам — это план урока; у тренировки (в том числе «Тренировки дня») этапов урока нет.
  const stages = (spec.kind === 'lesson' ? planOf(session.tasks) : []).map((item) => {
    const list = session.tasks.filter((task) => task.stage === item.stage)
    const good = list.filter((task) => session.results[task.key] === true).length
    return { stage: item.stage, total: list.length, ok: good }
  })
  // «Слова для повторения» без дублей: одно слово из разных заданий — одна строка.
  const review = reviewLines(session.mistakes, lang)
  const counts = reviewCounts(review, REVIEW_LIMIT)
  const shownReview = review.slice(0, counts.shown)
  // Текст для шаринга: у урока — номер и тема, у тренировки — режим и тема.
  const category = course.categories.find((c) => c.id === spec.catId)
  const topic =
    spec.kind === 'lesson' || spec.catId !== 'all' ? (category?.name[lang] ?? '') : t('practice.allTopics')
  // Ссылка ведёт на SEO-страницу темы; у «Всех тем» и неизвестной категории — на главную.
  // Один и тот же адрес — в тексте, в ShareText.url и на PNG-карточке.
  const shareUrl = topicShareUrl(siteUrl(window.location.href), category?.id, lang)
  const share =
    total === 0
      ? null
      : spec.kind === 'lesson'
        ? lessonShare(lang, { number: spec.number, topic, pct: session.pct, url: shareUrl })
        : practiceShare(lang, {
            mode: t('practice.mode.' + (spec.mode ?? '')),
            topic,
            pct: session.pct,
            url: shareUrl,
          })
  // Карточка результата для PNG: тот же итог и адрес, что у текстового шеринга.
  const card =
    total === 0
      ? null
      : sessionCard(lang, {
          kind: spec.kind,
          number: spec.number,
          mode: spec.kind === 'practice' ? t('practice.mode.' + (spec.mode ?? '')) : '',
          modeId: spec.mode ?? '',
          topic,
          pct: session.pct,
          ok: session.ok,
          total,
          xp,
          time,
          url: shareUrl,
        })

  // Пустой набор заданий: у «Слабых слов», «Тренировки дня» и повторения по due свои текст и действие, у остальных — общий;
  // итог с 0 % и пустым кольцом не показываем. Заголовок занятия уже стоит в шапке,
  // поэтому единственный h1 карточки — текст пустого состояния, без дубля заголовка.
  if (total === 0) {
    const isWeak = spec.kind === 'practice' && spec.mode === 'weak'
    const isQuick = spec.kind === 'practice' && spec.mode === 'quick'
    // «Повторить» с главной: слов к повторению не осталось — это не пустая тема и не пустой урок.
    const isDue = spec.kind === 'practice' && spec.mode === 'cards' && spec.due === true
    const heading = isWeak
      ? t('practice.weak.empty')
      : isQuick
        ? t('practice.quick.empty')
        : isDue
          ? t('practice.due.empty')
          : spec.kind === 'practice'
            ? t('practice.empty')
            : t('lesson.empty')
    const hint = isWeak
      ? t('practice.weak.emptyHint', { n: quickMinutes })
      : isQuick
        ? t('practice.quick.emptyHint')
        : isDue
          ? t('practice.due.emptyHint')
          : null
    return (
      <section data-lesson-summary="" className="clay clay-raised my-auto flex flex-col items-center gap-4 p-6 text-center sm:p-10">
        <h1 className="max-w-[55ch] text-title">{heading}</h1>
        {hint ? <p className="max-w-[55ch] text-muted-foreground">{hint}</p> : null}
        <div className="flex flex-wrap items-center justify-center gap-3">
          {/* Слабых слов нет — предлагаем короткую «Тренировку дня». */}
          {isWeak ? (
            <Button onClick={() => navigate('/practice/quick/all')}>
              {t('practice.weak.tryQuick')}
            </Button>
          ) : null}
          {isQuick || isDue ? (
            <Button onClick={() => navigate('/')}>
              {t('lesson.summary.toCourse')}
            </Button>
          ) : null}
          <Button variant={isWeak || isQuick || isDue ? 'outline' : 'default'} onClick={onExit}>
            {spec.kind === 'lesson' ? t('lesson.summary.toCourse') : t('lesson.summary.toPractice')}
          </Button>
        </div>
      </section>
    )
  }

  // Главный шаг итога: следующий урок или тема, ещё один заход тренировки либо возврат.
  const actions = summaryActions(spec, course, { noNewTasks })
  const primary = actions.primary
  const freshItems = freshAchievements.flatMap((id) => ACHIEVEMENTS.filter((item) => item.id === id))
  const shownAchievements = freshItems.slice(0, SUMMARY_ACHIEVEMENTS_LIMIT)

  return (
    <section
      data-lesson-summary=""
      className="clay clay-raised my-auto flex w-full flex-col items-center gap-6 p-6 text-center sm:p-10"
    >
      <Ring
        value={session.pct}
        max={100}
        size={132}
        stroke={12}
        label={t('lesson.summary.accuracy')}
        valueClassName="text-title"
      />
      <div>
        <h1 className="text-title">
          {spec.kind === 'lesson' ? t('lesson.summary.lessonDone', { n: spec.number }) : t('lesson.summary.title')}
        </h1>
        <p className="mt-1 text-muted-foreground">
          {total === 0
            ? t('lesson.empty')
            : session.mistakes.length === 0
              ? t('lesson.summary.noMistakes')
              : t('lesson.summary.accuracy') + ': ' + session.pct + '%'}
        </p>
      </div>

      <div className="grid w-full max-w-md grid-cols-3 gap-3">
        <StatTile className="items-center text-center" value={`${session.ok} / ${total}`} label={t('lesson.summary.correct')} />
        <StatTile className="items-center text-center" value={`+${xp}`} label={t('lesson.summary.xp')} />
        <StatTile className="items-center text-center" value={time} label={t('lesson.summary.time')} />
      </div>

      {shownAchievements.length > 0 ? (
        <div
          data-summary-achievements=""
          role="status"
          className="flex w-full max-w-md flex-col items-center gap-1 rounded-md bg-gold-soft p-3"
        >
          <p className="flex items-center gap-1.5 text-caption font-medium text-gold">
            <Trophy className="size-4" aria-hidden="true" />
            {freshItems.length > 1 ? t('lesson.summary.achievements') : t('achievements.toast.title')}
          </p>
          <ul className="flex min-w-0 flex-col gap-0.5">
            {shownAchievements.map((item) => (
              <li key={item.id} className="break-words text-label font-semibold">
                {t(item.titleKey)}
              </li>
            ))}
          </ul>
          {freshItems.length > shownAchievements.length ? (
            <p className="text-caption text-gold">
              {t('achievements.toast.more', { n: freshItems.length - shownAchievements.length })}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex w-full max-w-md flex-col items-stretch gap-2">
        <Button
          size="lg"
          className="w-full"
          onClick={() => {
            if (primary.action === 'again') onAgain()
            else if (primary.action === 'exit') onExit()
            else navigate(primary.to)
          }}
        >
          {t(primary.labelKey)}
        </Button>
        {session.mistakes.length > 0 ? (
          <Button variant="outline" className="w-full" onClick={onRetryMistakes}>
            {t('lesson.summary.retryCount', { n: counts.total > 0 ? counts.total : session.mistakes.length })}
          </Button>
        ) : null}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {actions.noNewTasks ? (
            <p role="status" className="w-full break-words text-caption text-muted-foreground">
              {t('lesson.summary.noNewTasks')}
            </p>
          ) : actions.again ? (
            <Button variant="outline" onClick={onAgain}>
              {t('lesson.summary.again')}
            </Button>
          ) : null}
          {share ? <ShareButton share={share} /> : null}
          {card ? <SaveImageButton card={card} /> : null}
          {actions.exit ? (
            <Button variant="ghost" onClick={onExit}>
              {spec.kind === 'lesson' ? t('lesson.summary.toCourse') : t('lesson.summary.toPractice')}
            </Button>
          ) : null}
        </div>
        <Link
          to="/settings"
          className="inline-flex min-h-11 items-center justify-center gap-1.5 text-label text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          <Bell className="size-4" aria-hidden="true" />
          {t('lesson.summary.remind')}
        </Link>
      </div>

      <div className="flex w-full max-w-md flex-col gap-2 rounded-md border bg-card p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <Ring
              value={Math.min(today, goal)}
              max={goal}
              size={28}
              stroke={5}
              label={over ? t('lesson.daily.goalAriaOver', { today }) : t('lesson.daily.goalLabel')}
              showValue={false}
            />
            <span className="num">
              {over ? t('lesson.daily.progressOver', { today }) : t('lesson.daily.progress', { today, goal })}
            </span>
          </span>
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <Flame className="size-4 text-gold" aria-hidden="true" />
            <span className="num">{t('lesson.daily.streak', { value: plural(streak, 'stats.days') })}</span>
          </span>
        </div>
        <p className="text-caption text-muted-foreground">
          {met ? t('lesson.daily.met') : t('lesson.daily.left', { answers: plural(left, 'common.answers') })}
        </p>
      </div>

      {stages.length > 1 ? (
        <div className="w-full max-w-md text-left">
          <h2 className="text-heading">{t('lesson.summary.stages')}</h2>
          <ul className="mt-2 flex flex-col gap-2">
            {stages.map((item) => (
              <li key={item.stage} className="flex items-center gap-3 text-sm">
                <span className="min-w-0 flex-1 truncate">{t('lesson.stageName.' + item.stage)}</span>
                <span className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <i
                    className="block h-full origin-left rounded-full bg-primary"
                    style={{ transform: `scaleX(${item.ok / item.total})` }}
                  />
                </span>
                <span className="num w-14 shrink-0 text-right text-caption text-muted-foreground">
                  {item.ok} / {item.total}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {shownReview.length > 0 ? (
        <div className="w-full max-w-md text-left">
          <h2 className="text-heading">{t('lesson.summary.review')}</h2>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {shownReview.map((line, i) => (
              <li key={i} className="flex items-start gap-2">
                <SpeakButton text={line.kk} className="min-h-11 min-w-11" />
                <span className="min-w-0 break-words">
                  <span className="kk" lang="kk">{line.kk}</span> — {line.text}
                </span>
              </li>
            ))}
          </ul>
          {counts.hidden > 0 ? (
            <p className="mt-1 text-caption text-muted-foreground">
              {t('lesson.summary.more', { n: counts.hidden })}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}