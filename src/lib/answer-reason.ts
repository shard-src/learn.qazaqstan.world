import type { AnswerExplanation } from '@/lib/answer-check'

/** Переводчик интерфейса: ключ строки → текст на текущем языке. */
export type Translate = (key: string) => string

/** Склеивает части реплики в одну фразу, не удваивая знак в конце. */
function joinSentences(parts: readonly string[]): string {
  return parts.reduce((acc, part) => {
    const next = part.trim()
    if (!next) return acc
    if (!acc) return next
    return /[.!?…:]$/.test(acc) ? `${acc} ${next}` : `${acc}. ${next}`
  }, '')
}

/** Короткая причина ошибки из answer-check: подсказка в панели и озвучка скринридером. */
export function answerReason(result: AnswerExplanation, t: Translate): string {
  switch (result.kind) {
    case 'layout':
      return t('lesson.issue.layout')
    case 'typo':
      return t('lesson.issue.typo')
    case 'space':
      return t('lesson.issue.space.' + (result.space ?? 'missing'))
    case 'ending':
      return t('lesson.issue.ending')
    case 'form':
      return t('lesson.issue.form')
    case 'word':
      return t('lesson.issue.word')
    case 'translation':
      return t('lesson.issue.translation')
    case 'choice':
      return t('lesson.issue.choice')
    case 'empty':
      return t('lesson.issue.empty')
    default:
      return t('lesson.why')
  }
}

/**
 * Полный текст причины для скринридера по ответу answer-check: причина и, для окончания,
 * чипы «ваше окончание → нужное окончание» — то же, что видно в AnswerHint.
 */
export function answerHintText(result: AnswerExplanation, t: Translate): string {
  if (result.ok) return ''
  const parts = [answerReason(result, t)]
  const ending = result.kind === 'ending' ? result.ending : undefined
  if (ending) {
    const yours = ending.wrong || t('lesson.issue.noEnding')
    const right = ending.right || t('lesson.issue.noEnding')
    parts.push(`${t('lesson.issue.endingYours')}: ${yours} → ${t('lesson.issue.endingRight')}: ${right}`)
  }
  return joinSentences(parts)
}

/** Замечание разбора сборки блоков (структурно совместимо с Issue из explain.js). */
export interface ExplanationIssueText {
  title?: string | null
  rule?: string | null
  wrong?: string | null
  right?: string | null
  reason?: string | null
}

/** Разбор сборки блоков (структурно совместимо с Explanation из explain.js). */
export interface ExplanationText {
  issues: readonly ExplanationIssueText[]
  hint?: string | null
}

/**
 * Озвучка разбора сборки блоков: все замечания (заголовок, правило, «было → нужно», причина)
 * и видимая подсказка задания.
 */
export function explanationReason(result: ExplanationText, t: Translate): string {
  const parts: string[] = []
  for (const issue of result.issues) {
    parts.push(issue.title || t('lesson.why'))
    if (issue.rule) parts.push(issue.rule)
    const wrong = issue.wrong?.trim() ?? ''
    const right = issue.right?.trim() ?? ''
    if (wrong || right) parts.push(wrong && right ? `${wrong} → ${right}` : wrong || right)
    if (issue.reason) parts.push(issue.reason)
  }
  if (result.hint) parts.push(`${t('lesson.hint')}: ${result.hint}`)
  return joinSentences(parts)
}
