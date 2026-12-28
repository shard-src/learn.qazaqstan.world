// Проверка ответов и разбор ошибок для заданий с выбором и вводом.
// Чистые функции без DOM и React; UI подключает их позже.
//
// checkAnswer — флаги layout (ответ набран в неверной раскладке) и close (опечатка в одну букву)
// поверх normalizeAnswer. explainAnswer — структурированная причина ошибки для cloze, translate,
// listen и type со ссылкой на раздел грамматики, если окончание удалось опознать.

import { normalizeAnswer } from './tasks'
import type { ClozeTask, ListenTask, TranslateTask, TypeTask } from './tasks'
import type { Endings, Lang } from './types'

/** Расстояние Левенштейна: вставка, удаление и замена символа стоят 1. */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  const x = Array.from(a)
  const y = Array.from(b)
  if (!x.length) return y.length
  if (!y.length) return x.length
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i)
  let cur = new Array<number>(y.length + 1)
  for (let i = 1; i <= x.length; i++) {
    cur[0] = i
    for (let j = 1; j <= y.length; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1
      cur[j] = Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost)
    }
    const swap = prev
    prev = cur
    cur = swap
  }
  return prev[y.length] ?? 0
}

/** Латинские клавиши QWERTY → русская раскладка ЙЦУКЕН. */
const RU_FROM_LATIN: Record<string, string> = {
  q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з',
  '[': 'х', ']': 'ъ', a: 'ф', s: 'ы', d: 'в', f: 'а', g: 'п', h: 'р', j: 'о', k: 'л',
  l: 'д', ';': 'ж', "'": 'э', z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и', n: 'т', m: 'ь',
  ',': 'б', '.': 'ю', '`': 'ё',
}

/** Казахская раскладка Windows: буквенные ряды как в ЙЦУКЕН, цифровой ряд — ә і ң ғ , . ү ұ қ ө һ. */
const KZ_FROM_LATIN: Record<string, string> = {
  ...RU_FROM_LATIN,
  '1': '"', '2': 'ә', '3': 'і', '4': 'ң', '5': 'ғ', '6': ',', '7': '.', '8': 'ү', '9': 'ұ', '0': 'қ', '-': 'ө', '=': 'һ',
}

function mapLayout(text: string, map: Record<string, string>): string {
  return Array.from(text.toLowerCase(), (ch) => map[ch] ?? ch).join('')
}

/** Результат проверки ответа: совпадение и флаги для подсказок UI. */
export interface AnswerCheckResult {
  ok: boolean
  /** Нормализованный ожидаемый ответ. */
  expected: string
  /** Нормализованный ответ ученика. */
  actual: string
  /** Ответ набран в неверной раскладке: после перевода из латиницы совпадает с ожидаемым. */
  layout: boolean
  /** Опечатка в одну букву: неверный ответ с расстоянием Левенштейна ≤ 1 (без layout и без расхождения только в пробелах), длина эталона ≥ 4. */
  close: boolean
  /** Расстояние Левенштейна между нормализованными строками. */
  distance: number
}

/**
 * Проверка введённого ответа. Равенство нормализованных строк по-прежнему решает, верен ли ответ;
 * для эталона из одного дефисного слова («аты-жөні») принимается и слитная форма («атыжөні»).
 * Флаги layout и close — дополнительные сведения: close только для эталона длины ≥ 4, потому что
 * у коротких слов разница в одну букву — это уже другое слово («ит» ≠ «ет»), и не при чистом
 * расхождении в пробелах (пропущен, лишний или переставлен пробел).
 */
export function checkAnswer(expected: string, answer: string): AnswerCheckResult {
  const exp = normalizeAnswer(expected)
  const act = normalizeAnswer(answer)
  // Эталон — одно слово с дефисом без пробелов: дефис можно не ставить («атыжөні»), как раньше,
  // когда normalizeAnswer отбрасывал дефис. Для обычных фраз разделитель обязателен.
  const bareHyphen = /[-‐‑‒–—−]/.test(expected) && !/\s/.test(expected.trim())
  const glued = (s: string): string => s.replace(/ /g, '')
  const ok = exp.length > 0 && (exp === act || (bareHyphen && glued(exp) === glued(act)))
  const distance = levenshtein(exp, act)
  // Чистое расхождение в пробелах (пропущен, лишний или переставлен) — не опечатка в букве.
  const spaceOnly = exp.length > 0 && glued(exp) === glued(act)
  const layout =
    !ok &&
    exp.length > 0 &&
    [KZ_FROM_LATIN, RU_FROM_LATIN].some((map) => {
      const mapped = normalizeAnswer(mapLayout(answer, map))
      return mapped.length > 0 && mapped === exp
    })
  const close = !ok && !layout && !spaceOnly && distance <= 1 && exp.length >= 4
  return { ok, expected: exp, actual: act, layout, close, distance }
}

/** Результат проверки по списку эталонов: к обычным полям добавлен подошедший эталон. */
export interface AnyAnswerCheckResult extends AnswerCheckResult {
  /** Эталон, который подошёл, в исходном написании; при неверном ответе — самый близкий. */
  matched: string
}

/** Насколько неверный ответ близок к эталону: раскладка важнее опечатки, опечатка — расстояния. */
function rankOf(res: AnswerCheckResult): number {
  return (res.layout ? 2 : res.close ? 1 : 0) * 1000 - res.distance
}

/**
 * Проверка ответа по списку допустимых эталонов: основной ответ и его синонимы. Ответ верен,
 * если совпал с любым из них; из неверных берётся самый близкий, чтобы подсказки «почти верно»
 * и «не та раскладка» не терялись. Пустые эталоны отбрасываются.
 */
export function checkAnswerAny(expected: readonly string[], answer: string): AnyAnswerCheckResult {
  const list = expected.filter((e) => e.trim().length > 0)
  const first = list[0] ?? ''
  let best: AnyAnswerCheckResult = { ...checkAnswer(first, answer), matched: first }
  if (best.ok || list.length < 2) return best
  for (let i = 1; i < list.length; i++) {
    const candidate = list[i] as string
    const res: AnyAnswerCheckResult = { ...checkAnswer(candidate, answer), matched: candidate }
    if (res.ok) return res
    if (rankOf(res) > rankOf(best)) best = res
  }
  return best
}

export type AnswerIssueKind =
  | 'empty'
  | 'layout'
  | 'space'
  | 'ending'
  | 'typo'
  | 'form'
  | 'word'
  | 'translation'
  | 'choice'

/** Чем окончание ответа отличается от нужного. Пустая строка — окончания нет. */
export interface EndingDiff {
  right: string
  wrong: string
}

/** Структурированное объяснение ошибки; UI и тексты подсказок строятся по kind. */
export interface AnswerExplanation {
  ok: boolean
  /** Причина ошибки; null у верного ответа. */
  kind: AnswerIssueKind | null
  /** Нормализованный ожидаемый ответ (для ввода — normalizeAnswer, для выбора — текст варианта). */
  expected: string
  /** Нормализованный ответ ученика. */
  actual: string
  /** Ожидаемый ответ в исходном написании. */
  right: string
  /** Ответ ученика в исходном написании. */
  given: string
  /** Неверное окончание, если причина в нём. */
  ending?: EndingDiff
  /** Пробел: пропущен, лишний или стоит не там. */
  space?: 'missing' | 'extra' | 'misplaced'
  /** Раздел грамматики для ссылки, если его удалось определить. */
  grammar?: string
  /** Ответ набран в неверной раскладке. */
  layout: boolean
  /** Опечатка в одну букву. */
  close: boolean
  /** Расстояние Левенштейна между сравниваемыми строками. */
  distance: number
  /** Индекс верного варианта (для заданий с выбором). */
  correct?: number
  /** Индекс выбранного варианта. */
  picked?: number
}

export interface ExplainAnswerOptions {
  /** Язык интерфейса для вариантов translate и listen. */
  lang?: Lang
  /** Словарь окончаний из data/endings.json; без него используется встроенная таблица. */
  endings?: Pick<Endings, 'groups'>
}

/** Грамматические разделы словообразовательных групп: это новые слова, а не формы. */
const DERIVATIONAL_GRAMMAR = new Set(['profession', 'degree', 'adverb', 'numbers', 'wordformation'])

/** Встроенная таблица окончаний (из data/endings.json, порядок как там: побеждает первое совпадение). */
const BUILTIN_ENDING_GRAMMAR: ReadonlyArray<readonly [readonly string[], string]> = [
  [['лар', 'лер', 'дар', 'дер', 'тар', 'тер'], 'plural'],
  [['ым', 'ім', 'м', 'ам', 'ем'], 'possessive'],
  [['ың', 'ің', 'ң'], 'possessive'],
  [['ыңыз', 'іңіз'], 'possessive'],
  [['ы', 'і', 'сы', 'сі'], 'possessive'],
  [['ымыз', 'іміз', 'мыз', 'міз'], 'possessive'],
  [['да', 'де', 'та', 'те'], 'locative'],
  [['ға', 'ге', 'қа', 'ке'], 'dative'],
  [['дан', 'ден', 'тан', 'тен', 'нан'], 'ablative'],
  [['ны', 'ні', 'ды', 'ді', 'ты', 'ті'], 'accusative'],
  [['ның', 'нің', 'дың', 'дің', 'тың', 'тің'], 'genitive'],
  [['мен', 'бен', 'пен'], 'instrumental'],
  [['мын', 'мін', 'пын', 'пін', 'бын', 'бін', 'амын', 'емін', 'ймын', 'ймін'], 'tenses'],
  [['сың', 'сің', 'асың', 'есің', 'йсың', 'йсің'], 'tenses'],
  [['ады', 'еді', 'йды', 'йді', 'седі'], 'tenses'],
  [['мыз', 'міз', 'пыз', 'піз', 'быз', 'біз', 'амыз', 'еміз', 'ймыз', 'йміз'], 'tenses'],
  [['дым', 'дім', 'тым', 'тім', 'дыңыз', 'діңіз', 'дық', 'дік', 'тық', 'тік', 'дың', 'дің', 'тың', 'тің'], 'tenses'],
  [['ма', 'ме', 'майды', 'мейді', 'мадым', 'медім', 'мадың', 'медің', 'мады', 'меді'], 'negative'],
  [['ып', 'іп', 'п', 'у'], 'converb'],
  [['ған', 'ген', 'қан', 'кен', 'атын', 'етін', 'ар', 'ер', 'р'], 'participle'],
  [['мақ', 'мек'], 'future'],
  [['ғы', 'ғым'], 'future'],
  [['ын', 'ін'], 'accusative'],
]

function endingGrammarMap(endings?: Pick<Endings, 'groups'>): Map<string, string> {
  const map = new Map<string, string>()
  for (const g of endings?.groups ?? []) {
    if (!g.grammar || DERIVATIONAL_GRAMMAR.has(g.grammar)) continue
    for (const form of g.forms ?? []) {
      const key = form.replace(/^-/, '').toLowerCase()
      if (key && !map.has(key)) map.set(key, g.grammar)
    }
  }
  for (const [forms, grammar] of BUILTIN_ENDING_GRAMMAR) {
    for (const form of forms) if (!map.has(form)) map.set(form, grammar)
  }
  return map
}

/** Грамматика окончания: точное совпадение или самый длинный известный суффикс хвоста. */
function grammarOfEnding(tail: string, map: Map<string, string>): string | undefined {
  if (!tail) return undefined
  const direct = map.get(tail)
  if (direct) return direct
  for (let i = 0; i < tail.length - 1; i++) {
    const rest = tail.slice(i)
    const found = map.get(rest)
    if (found) return found
  }
  return undefined
}

function normalizeText(s: string): string {
  return s.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ')
}

/** Озвончение конечной согласной основы перед гласной: п → б, к → г, қ → ғ. */
const STEM_VOICING: Record<string, string> = { п: 'б', к: 'г', қ: 'ғ' }

function isVoicingPair(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false
  return STEM_VOICING[a] === b || STEM_VOICING[b] === a
}

interface EndingSplit {
  /** Длина основы до окончаний (озвончённая согласная входит в основу). */
  start: number
  /** Сколько букв совпало до первого расхождения. */
  prefix: number
  /** Первое расхождение — озвончение конечной согласной основы (п/б, к/г, қ/ғ). */
  voiced: boolean
  /** Окончание эталона. */
  right: string
  /** Окончание ответа. */
  wrong: string
}

/**
 * Делит пару на основу и расходящиеся окончания. Если первое расхождение — озвончение
 * конечной согласной основы (сұрақ → сұрағы, кітап → кітабы), согласная остаётся в основе
 * и в окончание не попадает.
 */
function endingSplit(expected: string, actual: string): EndingSplit {
  let p = 0
  while (p < expected.length && p < actual.length && expected[p] === actual[p]) p++
  const voiced = isVoicingPair(expected[p], actual[p])
  const start = voiced ? p + 1 : p
  return { start, prefix: p, voiced, right: expected.slice(start), wrong: actual.slice(start) }
}

// Начальные гласные окончаний — тот же набор, что VOWEL_START в tasks.ts (без «у»).
const VOWEL_START = /^[аәеёиоөұүыіэюя]/

/**
 * Хвост после озвончённой согласной основы: пустой или известное окончание, начинающееся
 * с гласной — озвончение происходит только перед гласным окончанием.
 */
function voicedTailOk(tail: string, known: (s: string) => boolean): boolean {
  return tail.length === 0 || (VOWEL_START.test(tail) && known(tail))
}

/**
 * Неверное окончание: общий префикс — основа, расходящиеся хвосты — окончания.
 * Окончанием считается только известная форма из словаря окончаний. При расстоянии 1
 * односимвольный хвост — заменённая буква (опечатка), а не окончание: иначе «кітап → кітаб»
 * превращалось бы в «-п». Словообразовательные суффиксы в таблицу не входят, поэтому
 * «қақпа → қақпашы» и «дәрігер → дәріхана» — «не то слово», а не «не то окончание».
 */
function splitEnding(expected: string, actual: string, known: (s: string) => boolean, distance: number): EndingDiff | null {
  const { prefix, right, wrong, voiced } = endingSplit(expected, actual)
  // До согласной (в том числе озвончённой) должно совпасть не меньше двух букв: иначе основа
  // слишком короткая и пары разных слов («апта → абырой», «ақын → ағаш») уходили бы в окончания.
  if (prefix < 2) return null
  if (!right && !wrong) return null
  if (right.length > 6 || wrong.length > 6) return null
  // Удвоенная последняя буква (сәлем → сәлемм) — опечатка, а не притяжательное -м.
  if (!right && wrong.length === 1 && actual[actual.length - 2] === wrong) return null
  if (!wrong && right.length === 1 && expected[expected.length - 2] === right) return null
  // При расстоянии 1 односимвольный хвост — заменённая буква, а не окончание.
  if (distance <= 1 && (right.length === 1 || wrong.length === 1)) return null
  if (voiced) {
    // При озвончении основы в окончания попадают только известные окончания с гласной,
    // иначе хвостом становится кусок самого слова («қақпа → қағу»: right = «па»). Пустой хвост допустим.
    if (!voicedTailOk(right, known) || !voicedTailOk(wrong, known)) return null
    return { right, wrong }
  }
  if (known(right) || known(wrong)) return { right, wrong }
  return null
}

interface Cause {
  ok: boolean
  kind: AnswerIssueKind | null
  expected: string
  actual: string
  ending?: EndingDiff
  space?: 'missing' | 'extra' | 'misplaced'
  grammar?: string
  layout: boolean
  close: boolean
  distance: number
}

/**
 * Причина расхождения двух казахских строк: раскладка, пробел, опечатка (расстояние ≤ 1 у слова
 * длины ≥ 4), окончание, форма (разница — известное окончание) или другое слово.
 * Опечатка проверяется до splitEnding, чтобы замена последней буквы не уходила в окончание.
 */
function classify(expectedRaw: string, actualRaw: string, endingsMap: Map<string, string>): Cause {
  const chk = checkAnswer(expectedRaw, actualRaw)
  const base: Cause = {
    ok: chk.ok,
    kind: null,
    expected: chk.expected,
    actual: chk.actual,
    layout: false,
    close: false,
    distance: chk.distance,
  }
  if (chk.ok) return base
  if (chk.layout) return { ...base, kind: 'layout', layout: true }
  if (!chk.actual) {
    return { ...base, kind: actualRaw.trim() ? 'word' : 'empty' }
  }
  const noSpace = (s: string): string => s.replace(/ /g, '')
  if (chk.expected && noSpace(chk.expected) === noSpace(chk.actual)) {
    const space: Cause['space'] =
      chk.expected.includes(' ') && !chk.actual.includes(' ')
        ? 'missing'
        : chk.actual.includes(' ') && !chk.expected.includes(' ')
          ? 'extra'
          : 'misplaced'
    return { ...base, kind: 'space', space }
  }
  if (chk.close) return { ...base, kind: 'typo', close: true }
  const diff = splitEnding(chk.expected, chk.actual, (s) => endingsMap.has(s), chk.distance)
  if (diff) {
    const grammar = grammarOfEnding(diff.right, endingsMap) ?? grammarOfEnding(diff.wrong, endingsMap)
    return { ...base, kind: 'ending', ending: diff, ...(grammar ? { grammar } : {}) }
  }
  // «Другая форма» — только если расхождение после общей основы является известным окончанием
  // (такие пары уже разобраны выше). Словообразовательные суффиксы и прочие слова — «не то слово».
  const { prefix, right, wrong, voiced } = endingSplit(chk.expected, chk.actual)
  const isEnding = (s: string): boolean => s.length > 0 && s.length <= 6 && endingsMap.has(s)
  const singleChar = chk.distance <= 1 && (right.length === 1 || wrong.length === 1)
  // При озвончении — те же ограничения, что и в splitEnding: каждый непустой хвост является
  // известным окончанием с гласной, иначе это просто другое слово, а не форма.
  const voicedTails =
    (right.length === 0 || (right.length <= 6 && VOWEL_START.test(right) && isEnding(right))) &&
    (wrong.length === 0 || (wrong.length <= 6 && VOWEL_START.test(wrong) && isEnding(wrong))) &&
    (right.length > 0 || wrong.length > 0)
  const form = prefix >= 2 && !singleChar && (voiced ? voicedTails : isEnding(right) || isEnding(wrong))
  return { ...base, kind: form ? 'form' : 'word' }
}

function displayOf(task: ClozeTask | TranslateTask | ListenTask, word: ClozeTask['word'], lang: Lang): string {
  if (task.kind === 'cloze') return word.kk
  if (task.kind === 'translate') return word[lang].ex
  return word[lang].w
}

/**
 * Разбор ответа для заданий cloze, translate, listen и type.
 *
 * Для type answer — строка, которую ввёл ученик. Для cloze, translate и listen answer — индекс
 * выбранного варианта (или его текст, совпадающий с вариантом после нормализации).
 * Возвращает структурированную причину (ending, form, word, translation, space, layout, typo,
 * empty, choice) и раздел грамматики, если окончание опознано.
 */
export function explainAnswer(
  task: ClozeTask | TranslateTask | ListenTask | TypeTask,
  answer: number | string,
  opts: ExplainAnswerOptions = {},
): AnswerExplanation {
  const lang: Lang = opts.lang === 'en' ? 'en' : 'ru'
  const endingsMap = endingGrammarMap(opts.endings)

  if (task.kind === 'type') {
    const given = typeof answer === 'string' ? answer : String(answer ?? '')
    const cause = classify(task.word.kk, given, endingsMap)
    const result: AnswerExplanation = {
      ok: cause.ok,
      kind: cause.kind,
      expected: cause.expected,
      actual: cause.actual,
      right: task.word.kk,
      given,
      layout: cause.layout,
      close: cause.close,
      distance: cause.distance,
    }
    if (cause.ending) result.ending = cause.ending
    if (cause.space) result.space = cause.space
    if (cause.grammar) result.grammar = cause.grammar
    return result
  }

  const options = task.options
  const correctText = displayOf(task, task.word, lang)
  let picked: number
  if (typeof answer === 'number') {
    picked = Number.isInteger(answer) ? answer : -1
  } else {
    const text = normalizeText(answer)
    picked = options.findIndex((w) => normalizeText(displayOf(task, w, lang)) === text)
  }
  const right = correctText

  if (picked < 0 || picked >= options.length) {
    return {
      ok: false,
      kind: 'choice',
      expected: normalizeText(correctText),
      actual: typeof answer === 'string' ? normalizeText(answer) : '',
      right,
      given: typeof answer === 'string' ? answer : '',
      layout: false,
      close: false,
      distance: 0,
      correct: task.correct,
    }
  }

  const chosen = options[picked] as (typeof options)[number]
  const givenRaw = displayOf(task, chosen, lang)
  if (picked === task.correct) {
    return {
      ok: true,
      kind: null,
      expected: normalizeText(correctText),
      actual: normalizeText(givenRaw),
      right,
      given: givenRaw,
      layout: false,
      close: false,
      distance: 0,
      correct: task.correct,
      picked,
    }
  }

  if (task.kind === 'translate') {
    const expected = normalizeText(correctText)
    const actual = normalizeText(givenRaw)
    return {
      ok: false,
      kind: 'translation',
      expected,
      actual,
      right,
      given: givenRaw,
      layout: false,
      close: false,
      distance: levenshtein(expected, actual),
      correct: task.correct,
      picked,
    }
  }

  // cloze и listen: варианты — слова. Сравниваем леммы, чтобы отличить окончание от другого слова;
  // причина и флаг close сохраняются как есть, включая опечатку.
  const cause = classify(task.word.kk, chosen.kk, endingsMap)
  const result: AnswerExplanation = {
    ok: false,
    kind: cause.kind,
    expected: normalizeText(correctText),
    actual: normalizeText(givenRaw),
    right,
    given: givenRaw,
    layout: cause.layout,
    close: cause.close,
    distance: cause.distance,
    correct: task.correct,
    picked,
  }
  if (cause.ending) result.ending = cause.ending
  if (cause.space) result.space = cause.space
  if (cause.grammar) result.grammar = cause.grammar
  return result
}
