// «Пройти ещё раз»: новые задания из пула урока или темы.
// Каждая сборка выдаёт задания с новыми ключами, поэтому сравниваем их по смыслу —
// по подписи: вид задания и слово, предложение, морфема или вопрос, с которым оно работает.

import { DRAFT_VERSION, draftAfterAnswer, type DraftSpec, type SessionDraft } from '@/lib/draft'
import { STAGES, type Task } from '@/lib/tasks'

/** Сколько раз пересобирать пул, чтобы набрать новые задания. */
export const REPEAT_ATTEMPTS = 6

/** Подпись задания: одинаковые по смыслу задания разных сборок имеют одну подпись. */
export function taskSignature(task: Task): string {
  switch (task.kind) {
    case 'card':
      return 'card:' + task.word.id
    case 'type':
      return 'type:' + task.word.id
    case 'choice':
      return 'choice:' + task.word.id + ':' + task.dir
    case 'cloze':
      return 'cloze:' + task.word.id
    case 'translate':
      return 'translate:' + task.word.id
    case 'listen':
      return 'listen:' + task.word.id
    case 'sentence':
      return 'sentence:' + task.word.id
    case 'morph':
      return 'morph:' + task.item.blocks.join('|') + ':' + task.item.ru.prompt
    case 'quiz':
      return 'quiz:' + task.item.ru.q
    case 'match':
      return 'match:' + task.words.map((w) => w.id).sort().join('|')
  }
}

/** Подписи заданий занятия. */
export function taskSignatures(tasks: readonly Task[]): Set<string> {
  return new Set(tasks.map(taskSignature))
}

/**
 * Копит подписи пройденных заданий: возвращает новый набор из уже виденных и переданных заданий,
 * исходный набор не меняет. Нужна, чтобы «Пройти ещё раз» помнил все задания сеанса страницы —
 * и первого занятия, и «Работы над ошибками»: подмена session.tasks ошибками их не забывает.
 */
export function addSeenTasks(seen: ReadonlySet<string>, tasks: readonly Task[]): Set<string> {
  const next = new Set(seen)
  for (const task of tasks) next.add(taskSignature(task))
  return next
}

/**
 * Восстановление подписей пройденных заданий из черновика: сохранённые в черновике подписи
 * сеанса (включая задания первого занятия перед «Работой над ошибками») плюс подписи заданий
 * самого черновика. Возвращает новый набор, исходный не меняет.
 */
export function restoreSeen(
  prior: ReadonlySet<string>,
  saved: { seen?: readonly string[]; tasks: readonly Task[] },
): Set<string> {
  const next = new Set(prior)
  for (const signature of saved.seen ?? []) next.add(signature)
  for (const task of saved.tasks) next.add(taskSignature(task))
  return next
}

/**
 * Восстанавливает набор пройденных заданий из черновика прямо в ref: присваивание внутри
 * функции, поэтому «вызвал восстановление, но не присвоил результат» невозможно.
 */
export function restoreSeenInto(ref: { current: Set<string> }, saved: SessionDraft): void {
  ref.current = restoreSeen(ref.current, saved)
}

/** Поля текущего занятия, из которых собирается черновик. */
export interface DraftSource {
  spec: DraftSpec
  tasks: Task[]
  index: number
  ok: number
  bad: number
  /** Ключи уже ошибочных заданий. */
  mistakes: readonly string[]
  results: Record<string, boolean>
  startedAt: number
  xp0: number
  retry: boolean
}

/** Ответ на текущее задание: черновик после ответа сдвигает позицию на следующее. */
export interface DraftAnswer {
  taskKey: string
  good: boolean
}

/**
 * Черновик занятия для сохранения: снимок занятия и подписи пройденного сеанса (seen).
 * Одна функция на оба места сохранения — между заданиями (без ответа) и сразу после ответа:
 * так seen не может потеряться в одном из них. Возвращает черновик, готовый к saveDraftFor.
 */
export function draftForSave(
  source: DraftSource,
  seen: ReadonlySet<string>,
  savedAt: number,
  answer?: DraftAnswer,
): SessionDraft {
  const fields = {
    spec: source.spec,
    tasks: source.tasks,
    index: source.index,
    ok: source.ok,
    bad: source.bad,
    mistakes: [...source.mistakes],
    results: source.results,
    startedAt: source.startedAt,
    xp0: source.xp0,
    retry: source.retry,
    seen: Array.from(seen),
    savedAt,
  }
  if (answer) return draftAfterAnswer({ ...fields, taskKey: answer.taskKey, good: answer.good })
  return { v: DRAFT_VERSION, ...fields }
}

/**
 * Новые задания для повтора: несколько сборок из пула, из которых берутся только задания
 * без пройденных подписей (seen) и без повторов внутри набора. Сначала идут свежие задания
 * первой сборки, затем — добор из следующих, но всего не больше limit (длина исходного
 * занятия): повтор не длиннее того, что человек уже прошёл. Пустой массив — новых нет.
 */
export function freshTasks(
  build: (attempt: number) => readonly Task[],
  seen: ReadonlySet<string>,
  attempts: number = REPEAT_ATTEMPTS,
  limit: number = Infinity,
): Task[] {
  if (!(limit > 0)) return []
  const found = new Map<string, Task>()
  for (let i = 0; i < attempts && found.size < limit; i++) {
    for (const task of build(i)) {
      const signature = taskSignature(task)
      if (seen.has(signature) || found.has(signature)) continue
      found.set(signature, task)
      if (found.size >= limit) break
    }
  }
  return Array.from(found.values())
}

/** Порядок этапов урока: задания повтора идут по плану, как в обычном уроке. */
export function orderByStages(tasks: readonly Task[]): Task[] {
  return tasks
    .map((task, index) => ({ task, index, stage: STAGES.indexOf(task.stage) }))
    .sort((a, b) => a.stage - b.stage || a.index - b.index)
    .map((item) => item.task)
}
