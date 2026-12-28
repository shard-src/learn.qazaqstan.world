import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const src = readFileSync(fileURLToPath(new URL('./Session.tsx', import.meta.url)), 'utf8')

/** Исходник без привязки к форматированию: переводы строк и повторные пробелы схлопываются. */
function flat(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
}

/** Отрезок нормализованного исходника между маркерами. */
function between(text: string, from: string, to: string): string {
  const a = text.indexOf(from)
  const b = text.indexOf(to, a + from.length)
  expect(a, 'не найден маркер: ' + from).toBeGreaterThanOrEqual(0)
  expect(b, 'не найден маркер: ' + to).toBeGreaterThan(a)
  return text.slice(a, b)
}

/** Открывающие теги <name …> с учётом вложенных фигурных скобок (стрелки и объекты в атрибутах). */
function tagsOf(text: string, name: string): string[] {
  const tags: string[] = []
  const re = new RegExp('<' + name + '\\b', 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    let depth = 0
    let i = m.index + m[0].length
    for (; i < text.length; i++) {
      const ch = text[i]
      if (ch === '{') depth += 1
      else if (ch === '}' && depth > 0) depth -= 1
      else if (ch === '>' && depth === 0) break
    }
    tags.push(text.slice(m.index, i + 1))
  }
  return tags
}

/** Начала вызовов name(...) в нормализованном исходнике, с учётом вложенных скобок. */
function callsOf(text: string, name: string): { start: number; args: string }[] {
  const calls: { start: number; args: string }[] = []
  const re = new RegExp('\\b' + name + '\\(', 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    let depth = 0
    let i = m.index + m[0].length - 1
    for (; i < text.length; i++) {
      const ch = text[i]
      if (ch === '(') depth += 1
      else if (ch === ')' && --depth === 0) break
    }
    calls.push({ start: m.index, args: text.slice(m.index + m[0].length, i) })
  }
  return calls
}

/** Аргументы каждого вызова name(...) в нормализованном исходнике. */
function callArgs(text: string, name: string): string[] {
  return callsOf(text, name).map((call) => call.args)
}

/** Аргументы верхнего уровня строки вызова: запятые внутри скобок, объектов и строк не считаются. */
function topArgs(inner: string): string[] {
  const args: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      i += 1
      while (i < inner.length) {
        if (inner[i] === '\\') {
          i += 2
          continue
        }
        if (inner[i] === quote) break
        i += 1
      }
      continue
    }
    if (ch === '(' || ch === '[' || ch === '{') depth += 1
    else if (ch === ')' || ch === ']' || ch === '}') depth -= 1
    else if (ch === ',' && depth === 0) {
      args.push(inner.slice(start, i))
      start = i + 1
    }
  }
  args.push(inner.slice(start))
  // висячая запятая перед ) не создаёт аргумент
  return args.map((arg) => arg.trim()).filter((arg) => arg.length > 0)
}

/** Исходник без комментариев: строки и шаблонные литералы сохраняются как есть. */
function stripComments(text: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    const next = text[i + 1]
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1
      i += 2
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      out += ch
      i += 1
      while (i < text.length) {
        const c = text[i]
        out += c
        i += 1
        if (c === '\\' && i < text.length) {
          out += text[i]
          i += 1
          continue
        }
        if (c === quote) break
      }
      continue
    }
    out += ch
    i += 1
  }
  return out
}

/** Ближайший охватывающий блок { … } для позиции в нормализованном исходнике без комментариев. */
function blockAround(text: string, pos: number): string {
  const skipString = (from: number): number => {
    const quote = text[from]
    let j = from + 1
    while (j < text.length) {
      if (text[j] === '\\') {
        j += 2
        continue
      }
      if (text[j] === quote) return j + 1
      j += 1
    }
    return j
  }
  const stack: number[] = []
  let i = 0
  while (i < pos) {
    const ch = text[i]
    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipString(i)
      continue
    }
    if (ch === '{') stack.push(i)
    else if (ch === '}' && stack.length > 0) stack.pop()
    i += 1
  }
  const open = stack[stack.length - 1]
  if (open === undefined) return ''
  let depth = 0
  i = open
  while (i < text.length) {
    const ch = text[i]
    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipString(i)
      continue
    }
    if (ch === '{') depth += 1
    else if (ch === '}' && --depth === 0) return text.slice(open + 1, i)
    i += 1
  }
  return text.slice(open + 1)
}

/** Имена констант блока, в которые вынесен текущий seen (seenTasksRef.current или new Set(...)). */
function seenAliasesOf(block: string): Set<string> {
  const names = new Set<string>()
  const patterns = [
    /\bconst\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=;]+)?=\s*seenTasksRef\.current(?![\w$.])/g,
    /\bconst\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=;]+)?=\s*new\s+Set(?:<[^>]*>)?\(\s*seenTasksRef\.current\s*\)/g,
  ]
  for (const re of patterns) {
    let m: RegExpExecArray | null
    while ((m = re.exec(block))) names.add(m[1])
  }
  return names
}

/** Аргумент — текущий seenTasksRef.current, его new Set(...) или константа того же блока. */
function isSeenArg(arg: string, block: string): boolean {
  if (/^seenTasksRef\.current$/.test(arg)) return true
  if (/^new\s+Set(?:<[^>]*>)?\(\s*seenTasksRef\.current\s*\)$/.test(arg)) return true
  return seenAliasesOf(block).has(arg)
}

/** Имя параметра черновика у restore(): второй аргумент restoreSeenInto — это он или его алиас. */
function savedParamOf(restore: string): string {
  const m = /const restore = useCallback\(\s*\(\s*([A-Za-z_$][\w$]*)/.exec(restore)
  return m ? m[1] : 'saved'
}

/** Аргумент — весь черновик (параметр restore или const <имя> = <параметр>), а не saved.tasks и не объект. */
function isDraftArg(arg: string, param: string, block: string): boolean {
  if (arg === param) return true
  if (!/^[A-Za-z_$][\w$]*$/.test(arg)) return false
  const re = /\bconst\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=;]+)?=\s*([A-Za-z_$][\w$]*)(?![\w$.])/g
  let m: RegExpExecArray | null
  while ((m = re.exec(block))) {
    if (m[1] === arg && m[2] === param) return true
  }
  return false
}

/** Имена ссылки на ref seenTasksRef: сам ref или const <имя> = seenTasksRef в том же блоке. */
function refAliasesOf(block: string): Set<string> {
  const names = new Set<string>(['seenTasksRef'])
  const re = /\bconst\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=;]+)?=\s*seenTasksRef(?![\w$.])/g
  let m: RegExpExecArray | null
  while ((m = re.exec(block))) names.add(m[1])
  return names
}

const flatSrc = flat(src)
/** Нормализованный исходник без комментариев: для проверок вызовов в коде. */
const codeSrc = flat(stripComments(src))

describe('занятие: пустое состояние итога', () => {
  const start = flatSrc.indexOf('if (total === 0) {')
  const end = flatSrc.indexOf('</section>', start)
  const branch = flatSrc.slice(start, end)

  it('не дублирует заголовок занятия: h1 карточки — текст пустого состояния', () => {
    expect(start).toBeGreaterThanOrEqual(0)
    expect(end).toBeGreaterThan(start)
    expect(branch).not.toContain('{session.title}')
    expect(branch).toMatch(/<h1 className="max-w-\[55ch\] text-title">\{heading\}<\/h1>/)
    expect(branch).toContain("t('practice.weak.empty'")
    expect(branch).toContain("t('practice.quick.empty'")
    expect(branch).toContain("t('practice.empty'")
    expect(branch).toContain("t('lesson.empty'")
  })

  it('в карточке пустого состояния ровно один h1 и один поясняющий абзац', () => {
    expect(branch.match(/<h1\b/g) ?? []).toHaveLength(1)
    expect(branch.match(/<p\b/g) ?? []).toHaveLength(1)
  })

  it('заголовок занятия в шапке показывается один раз', () => {
    expect(flatSrc.match(/\{session\.title\}/g) ?? []).toHaveLength(0)
    expect(flatSrc).toMatch(/heading\s*\?\s*\(\s*<h1[^>]*>\{title\}<\/h1>\s*\)\s*:\s*\(\s*<span[^>]*>\{title\}<\/span>/)
  })

  it('пустые «Слабые слова» и «Тренировка дня» объясняют причину и предлагают действие', () => {
    expect(branch).toContain("t('practice.weak.emptyHint', { n: quickMinutes })")
    expect(branch).toContain("t('practice.quick.emptyHint')")
    expect(branch).toContain("t('practice.weak.tryQuick')")
    expect(branch).toContain("navigate('/practice/quick/all')")
  })

  it('кнопки возврата остаются в пустом состоянии', () => {
    expect(branch).toContain("t('lesson.summary.toCourse')")
    expect(branch).toContain("t('lesson.summary.toPractice')")
  })

  it('кнопки пустого состояния — тач-цели не меньше 44 px', () => {
    const tags = tagsOf(branch, 'Button')
    expect(tags.length).toBeGreaterThanOrEqual(3)
    // 44 px на сенсорных даёт глобальное правило @media (pointer: coarse); кнопки пустого состояния
    // не должны его отключать (data-touch="exempt") и не должны быть компактного размера.
    for (const tag of tags) {
      expect(tag, 'тач-цель: ' + tag.slice(0, 100)).not.toContain('data-touch="exempt"')
      expect(tag, 'компактный размер: ' + tag.slice(0, 100)).not.toMatch(/size="(xs|sm|icon-xs|icon-sm)"/)
    }
  })
})

describe('занятие: возврат к черновику сразу с задания', () => {
  const start = between(flatSrc, 'const start = useCallback(() => {', 'useEffect(() => { start() }, [start])')
  const restore = between(flatSrc, 'const restore = useCallback(', 'const start = useCallback(() => {')

  it('start читает черновик своего занятия до сборки заданий', () => {
    expect(start).toContain('const draftSpec = toDraftSpec(spec)')
    expect(start).toContain('const saved = readDraftFor(draftSpec)')
    // черновик проверяется раньше, чем пул собирает новые задания
    expect(start.indexOf('readDraftFor(draftSpec)')).toBeLessThan(start.indexOf('buildPoolTasks(Math.random)'))
    expect(flatSrc).toContain('? lessonTasks(course, content as CategoryData, spec.lessonIndex, rng, { listen })')
    // Вызов practiceTasks ровно один; в его опциях есть признак «Повторить» с главной (due),
    // иначе сессия повторения возьмёт обычные «Карточки» с добором новых слов.
    const practiceCalls = callsOf(codeSrc, 'practiceTasks')
    expect(practiceCalls).toHaveLength(1)
    const practiceArgs = topArgs(practiceCalls[0].args)
    expect(practiceArgs).toHaveLength(5)
    expect(practiceArgs[0]).toBe('spec.mode as PracticeMode')
    expect(practiceArgs[1]).toBe('pool')
    expect(practiceArgs[2]).toBe('now')
    expect(practiceArgs[3]).toBe('rng')
    const options = practiceArgs[4]
    expect(options).toMatch(/^\{.*\}$/)
    expect(options).toContain('listen')
    expect(options).toContain('nextLessonWords')
    expect(options).toMatch(/\bdue\s*:\s*spec\.due\s*===\s*true\b/)
    // Вызов находится в теле buildPoolTasks (ближайший блок — ветка сборки пула занятия).
    const buildBlock = blockAround(codeSrc, practiceCalls[0].start)
    expect(buildBlock).toContain('return spec.kind === \'lesson\' ? lessonTasks(')
    expect(buildBlock).toContain('const { state: now, listen } = latest.current')
  })

  it('незавершённое занятие восстанавливается сразу на задании, а явный ?intro=1 открывает вступление', () => {
    expect(start).toMatch(/if \(saved && sameSpec\(saved\.spec, draftSpec\)\) \{.*?restore\(saved, currentTitle, intent === 'intro'\).*?return/)
    expect(start).toContain("const intent = spec.kind === 'lesson' ? startIntent() : null")
    expect(restore).toContain("intro: showIntro && spec.kind === 'lesson' && !finished")
    expect(restore).toContain('index: finished ? saved.tasks.length - 1 : saved.index')
  })

  it('черновик пишется и очищается в ключе своего занятия', () => {
    expect(codeSrc).toContain('if (!saved || sameSpec(saved.spec, draftSpec)) clearDraftFor(draftSpec)')
    expect(codeSrc).toContain('mayReplaceDraft(readDraftFor(currentSpec), currentSpec')
    // Оба сохранения (между заданиями и сразу после ответа) собирают черновик общей функцией
    // draftForSave и передают ей текущий seenTasksRef.current — напрямую, в new Set(...) или
    // через константу того же блока. Поведение сборщика — в repeat.test.ts.
    const saves = callsOf(codeSrc, 'saveDraftFor')
    expect(saves).toHaveLength(2)
    for (const save of saves) {
      const outer = topArgs(save.args)
      expect(outer, 'saveDraftFor: ' + save.args.slice(0, 140)).toHaveLength(1)
      expect(outer[0]).toMatch(/^draftForSave\(/)
      const draft = callArgs(outer[0], 'draftForSave')[0] ?? ''
      const block = blockAround(codeSrc, save.start)
      const args = topArgs(draft)
      expect(
        args.some((arg) => isSeenArg(arg, block)),
        'draftForSave без seenTasksRef.current: ' + outer[0].slice(0, 160),
      ).toBe(true)
    }
    expect(codeSrc).toContain('clearFinishedDraftFor(toDraftSpec(spec))')
    // Мимо маршрутизации занятие общий ключ не читает и не чистит.
    expect(codeSrc).not.toMatch(/\breadDraft\(\)/)
    expect(codeSrc).not.toMatch(/\bsaveDraft\(/)
    expect(codeSrc).not.toMatch(/\bclearDraft\(\)/)
    expect(codeSrc).not.toMatch(/\bclearDraftForSpec\(/)
  })

  it('отдельного экрана черновика больше нет, а вступление открывается кнопкой посреди урока', () => {
    expect(src).not.toContain('draftScreen')
    expect(src).not.toContain("t('lesson.draft.title')")
    expect(flatSrc).toContain("t('lesson.intro.open')")
    expect(flatSrc).toContain("onIntro={spec.kind === 'lesson' && category ? openIntro : undefined}")
    expect(flatSrc).toContain('onResume={closeIntro}')
  })
})

describe('занятие: XP в итогах по дельте сессии', () => {
  const summary = flatSrc.slice(flatSrc.indexOf('function Summary('))
  const nextFn = between(flatSrc, 'const next = () => {', 'const retryMistakes = () => {')

  it('итог считает XP только из ответов и бонуса этого занятия, а не из общего state.xp', () => {
    expect(summary).not.toContain('state.xp - session.xp0')
    expect(summary).toContain('sessionXp(session.ok, session.bad, session.bonus)')
  })

  it('стоимость ответа одна на всё приложение: в занятии нет своих XP-констант', () => {
    expect(flatSrc).not.toContain('const XP_OK = 10')
    expect(flatSrc).not.toContain('const XP_BAD = 2')
    expect(flatSrc).toContain("import { sessionXp } from '@/lib/xp'")
  })

  it('бонус за урок берётся из фактической дельты completeLesson', () => {
    expect(nextFn).toContain('const nextState = completeLesson(s, spec.catId, spec.lessonIndex, pct)')
    expect(nextFn).toContain('bonus = Math.max(0, nextState.xp - s.xp)')
    expect(nextFn).toContain('bonus: session.bonus + bonus')
  })

  it('итог тренировки не показывает разбивку по этапам урока', () => {
    expect(summary).toContain("const stages = (spec.kind === 'lesson' ? planOf(session.tasks) : []).map(")
    expect(summary).toContain('{stages.length > 1 ? (')
  })
})

describe('занятие: загрузка данных и язык казахских текстов', () => {
  it('useAsync зависит от номера урока и режима тренировки, а не только от темы', () => {
    expect(flatSrc).toContain('[spec?.kind, spec?.catId, spec?.lessonIndex, spec?.mode]')
  })

  it('каждый элемент с классом kk помечен lang="kk"', () => {
    const kkTags = ['span', 'p', 'Input', 'button']
      .flatMap((name) => tagsOf(flatSrc, name))
      .filter((tag) => /class(Name)?=(?:"[^"]*\bkk\b[^"]*"|\{[^}]*\bkk\b[^}]*\})/.test(tag))
    expect(kkTags.length).toBeGreaterThanOrEqual(10)
    for (const tag of kkTags) {
      expect(tag, 'нет lang: ' + tag.slice(0, 140)).toMatch(/lang=("kk"|\{[^}]*'kk'[^}]*\})/)
    }
  })

  it('казахские промпты и варианты заданий помечены lang="kk" по условию', () => {
    expect(flatSrc).toContain("className={cn('min-w-0 break-words text-title', promptKk && 'kk')} lang={promptKk ? 'kk' : undefined}")
    // Класс kk — на весь казахский набор (один вес шрифта), lang="kk" — по казахским буквам варианта.
    expect(flatSrc).toContain("const kkLang = typeof optionKk === 'function' ? optionKk(option) : !!optionKk")
    expect(flatSrc).toContain('const kkClass = optionKkSet ?? kkLang')
    expect(flatSrc).toContain("className={cn('option', kkClass && 'kk')}")
    expect(flatSrc).toContain("lang={kkLang ? 'kk' : undefined}")
    expect(flatSrc).toContain('<p className="break-words text-title">{prompt}</p>')
    expect(flatSrc).not.toContain("lang={sentence ? 'kk' : undefined}")
    expect(flatSrc).toContain('<span className="kk" lang="kk">{line.kk}</span> — {line.text}')
    expect(flatSrc).not.toContain('<span className="kk">')
  })
})

describe('занятие: объявление панели объяснений в live-области', () => {
  const grade = between(flatSrc, 'const grade = (wordId', 'const view: ViewProps')
  const check = between(
    flatSrc,
    'const check = () => {',
    '<p className="break-words text-title">{prompt}</p>',
  )

  it('сборка блоков передаёт сводку панели только при ошибке', () => {
    expect(check.match(/explainPanelSummary\(/g) ?? []).toHaveLength(1)
    expect(check).toContain('r.ok ? undefined : explainPanelSummary(r, course.grammar, lang, t)')
  })

  it('live-область обновляется один раз за ответ: текст и сводка склеиваются в одно сообщение', () => {
    // Два присваивания — взаимоисключающие ветви if/else, за вызов выполняется одно.
    expect(grade.match(/liveRef\.current\.textContent =/g) ?? []).toHaveLength(2)
    expect(grade).toContain('if (!panel) { liveRef.current.textContent = base } else {')
    expect(grade).toContain("liveRef.current.textContent = `${text}${/[.!?…:]$/.test(text) ? ' ' : '. '}${panel}`")
  })

  it('тексты верного ответа, карточки и message без панели не меняются', () => {
    expect(grade).toContain("t('lesson.card.knewTitle')")
    expect(grade).toContain("`${t('lesson.card.didntKnowTitle')}. ${t('lesson.card.didntKnowHint')}`")
    expect(grade).toContain("t('lesson.correct')")
    expect(grade).toContain("t('lesson.wrong')")
    expect(grade).toContain('message ??')
  })
})

describe('занятие: компактная шапка', () => {
  it('шапка в одну строку высотой 56 px плюс полоса хода — не выше 64 px', () => {
    expect(flatSrc).toMatch(/<div className="relative mx-auto flex h-14 max-w-3xl items-center gap-1\.5 px-4 sm:gap-3 sm:px-6">/)
    const row = flatSrc.match(/<div className="relative mx-auto flex h-14[^"]*">/)?.[0] ?? ''
    expect(row).not.toContain('flex-wrap')
    expect(flatSrc).toContain('<SessionBar value={done} max={total} />')
  })

  it('заголовок в одну строку с обрезкой многоточием', () => {
    for (const name of ['h1', 'span']) {
      const m = flatSrc.match(new RegExp('<' + name + '\\b[^>]*>\\{title\\}</' + name + '>'))
      expect(m, 'заголовок ' + name).not.toBeNull()
      const cls = (((m as RegExpMatchArray)[0].match(/className="([^"]*)"/) ?? ['', ''])[1] || '').split(/\s+/)
      expect(cls, 'заголовок ' + name).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'truncate']))
    }
    expect(flatSrc).not.toContain('min-w-[8rem]')
  })

  it('кнопка выхода и грамматика — иконочные с aria-label, цель и серия на месте', () => {
    expect(flatSrc).toContain("aria-label={t('lesson.exit')}")
    expect(flatSrc).toContain("aria-label={t('lesson.grammar')}")
    expect(flatSrc).toContain('title={goalTitle}')
    expect(flatSrc).toContain("t('lesson.daily.streak'")
  })

  it('меню грамматики размечено как menu: aria-haspopup, role=menu и пункты меню', () => {
    expect(flatSrc).toContain('aria-haspopup="menu"')
    expect(flatSrc).toContain('role="menu"')
    expect(flatSrc).toContain('role="menuitem"')
    expect(flatSrc).toContain('aria-expanded={menu}')
    expect(flatSrc).toContain('menuButtonRef.current?.focus()')
  })

  it('«Пройти ещё раз» собирает новые задания и показывает сообщение, если новых нет', () => {
    const repeatImport = flatSrc.match(/import \{([^}]*)\} from '\.\/session\/repeat'/)
    expect(repeatImport, 'нет импорта из ./session/repeat').not.toBeNull()
    const imported = (repeatImport as RegExpMatchArray)[1] ?? ''
    for (const name of ['REPEAT_ATTEMPTS', 'addSeenTasks', 'draftForSave', 'freshTasks', 'orderByStages', 'restoreSeenInto']) {
      expect(imported, 'нет импорта ' + name).toMatch(new RegExp('\\b' + name + '\\b'))
    }
    expect(flatSrc).toContain('freshTasks(() => buildPoolTasks(Math.random), seen, REPEAT_ATTEMPTS, limit)')
    expect(flatSrc).toContain("t('lesson.summary.noNewTasks')")
    expect(flatSrc).toContain('noNewTasks={repeatEmpty}')
  })
})

describe('занятие: лимит повтора — длина полного занятия, а не текущей сессии', () => {
  const again = between(flatSrc, 'const again = useCallback(() => {', 'if (!spec) {')
  const retry = between(flatSrc, 'const retryMistakes = () => {', 'const again = useCallback')
  const start = between(flatSrc, 'const start = useCallback(() => {', 'useEffect(() => { start() }, [start])')
  const restore = between(flatSrc, 'const restore = useCallback(', 'const start = useCallback(() => {')

  it('«Пройти ещё раз» не берёт лимит из длины текущей сессии: после «Работы над ошибками» там только ошибки', () => {
    expect(again).not.toContain('session.tasks.length')
    expect(flatSrc).not.toContain('REPEAT_ATTEMPTS, session.tasks.length)')
    expect(again).toContain('const limit = fullSizeRef.current > 0 ? fullSizeRef.current : buildPoolTasks(Math.random).length')
    expect(again).toContain('freshTasks(() => buildPoolTasks(Math.random), seen, REPEAT_ATTEMPTS, limit)')
    expect(again).toContain('fullSizeRef.current = tasks.length')
  })

  it('длина полного занятия запоминается при старте и при повторе, но не при «Работе над ошибками»', () => {
    expect(start).toContain('fullSizeRef.current = tasks.length')
    expect(retry).not.toContain('fullSizeRef')
    // Повтор ошибок пересобирает session.tasks из одних ошибок — длину полного занятия не трогает.
    expect(retry).toContain('tasks: session.mistakes')
  })

  it('черновик повтора ошибок не подменяет длину полного занятия', () => {
    expect(restore).toContain('if (!saved.retry) fullSizeRef.current = saved.tasks.length')
  })
})

describe('занятие: «Пройти ещё раз» помнит задания всего сеанса страницы', () => {
  const start = between(flatSrc, 'const start = useCallback(() => {', 'useEffect(() => { start() }, [start])')
  const restore = between(codeSrc, 'const restore = useCallback(', 'const start = useCallback(() => {')
  const retry = between(flatSrc, 'const retryMistakes = () => {', 'const again = useCallback')
  const again = between(flatSrc, 'const again = useCallback(() => {', 'if (!spec) {')

  it('старт, восстановление из черновика и повтор ошибок пополняют seenTasksRef, а не сбрасывают его', () => {
    expect(start).toContain('seenTasksRef.current = addSeenTasks(seenTasksRef.current, tasks)')
    expect(start).not.toContain('seenTasksRef.current = new Set()')
    // Восстановление из черновика отдано restoreSeenInto: она сама присваивает набор в ref,
    // поэтому «вызвал, но не присвоил» невозможно; поведение — в repeat.test.ts.
    const calls = callArgs(restore, 'restoreSeenInto')
    expect(calls).toHaveLength(1)
    const callArgsList = topArgs(calls[0])
    expect(callArgsList).toHaveLength(2)
    const [refArg, draftArg] = callArgsList
    const draftParam = savedParamOf(restore)
    // Второй аргумент — весь черновик (saved или его алиас), а не saved.tasks и не объект.
    expect(isDraftArg(draftArg, draftParam, restore), 'черновик restoreSeenInto: ' + draftArg).toBe(true)
    // Первый аргумент — seenTasksRef или его алиас в том же блоке.
    expect(refAliasesOf(restore).has(refArg), 'ref restoreSeenInto: ' + refArg).toBe(true)
    expect(restore).not.toContain('seenTasksRef.current = new Set()')
    // Повтор ошибок подменяет session.tasks ошибками — их подписи тоже остаются в seen.
    expect(retry).toContain('seenTasksRef.current = addSeenTasks(seenTasksRef.current, session.mistakes)')
    expect(again).toContain('const seen = addSeenTasks(seenTasksRef.current, session.tasks)')
    expect(again).toContain('seenTasksRef.current = addSeenTasks(seen, tasks)')
  })
})

describe('занятие: «Микс» берёт морфемы и вопросы по уровню', () => {
  const build = between(flatSrc, 'const buildPoolTasks = useCallback(', 'const start = useCallback(() => {')

  it('сборка пула отдаёт морфемы и вопросы через отбор по уровню выбранного направления', () => {
    expect(flatSrc).toContain("import { levelMixPool } from './session/level'")
    expect(build).toContain('...levelMixPool(spec.mode, content, now.level),')
  })
})

describe('занятие: подтверждения и поле ввода', () => {
  it('«Начать заново» спрашивает подтверждение, когда ответы уже есть', () => {
    expect(flatSrc).toContain('const requestRestart = useCallback(() => {')
    expect(flatSrc).toContain('if (session && session.ok + session.bad > 0) {')
    expect(flatSrc).toContain('setConfirmRestart(true)')
    expect(flatSrc).toContain("t('lesson.restartConfirm.title')")
    expect(flatSrc).toContain("t('lesson.restartConfirm.confirm')")
    expect(flatSrc).toContain('onStart={requestRestart}')
  })

  it('после подтверждения «Начать заново» фокус уходит в начало занятия, а не на body', () => {
    expect(flatSrc).toContain('restartConfirmedRef.current = true')
    expect(flatSrc).toContain("querySelector<HTMLElement>('[data-autofocus]')")
    expect(flatSrc).toContain('mainRef.current')
  })

  it('выход из вступления подтверждается, когда ответы уже есть', () => {
    expect(flatSrc).toContain(
      'const needsExitConfirm = !!session && !session.finished && (!session.intro || session.ok + session.bad > 0)',
    )
  })

  it('в тренировке и повторе ошибок диалог выхода — нейтральный текст про занятие', () => {
    expect(flatSrc).toMatch(/spec\?\.kind === 'practice' \|\| session\?\.retry/)
    expect(flatSrc).toContain("t('lesson.exitConfirm.neutralText')")
    expect(flatSrc).toContain("t('lesson.exitConfirm.text')")
    expect(flatSrc).toContain('<DialogDescription>{exitConfirmText}</DialogDescription>')
  })

  it('поле ввода просит текстовую клавиатуру и кнопку «Готово»', () => {
    const input = tagsOf(flatSrc, 'Input').find((tag) => tag.includes('id="type-answer"'))
    expect(input, 'нет поля #type-answer').toBeDefined()
    expect(input).toContain('inputMode="text"')
    expect(input).toContain('enterKeyHint="done"')
  })

  it('кнопки экрана итога и озвучка — тач-цели не меньше 44 px', () => {
    const summary = flatSrc.slice(flatSrc.indexOf('function Summary({'))
    const buttons = tagsOf(summary, 'Button')
    expect(buttons.length).toBeGreaterThanOrEqual(7)
    // 44 px на сенсорных даёт глобальное правило @media (pointer: coarse); кнопки итога
    // не должны его отключать (data-touch="exempt") и не должны быть компактного размера.
    for (const tag of buttons) {
      expect(tag, 'тач-цель: ' + tag.slice(0, 120)).not.toContain('data-touch="exempt"')
      expect(tag, 'компактный размер: ' + tag.slice(0, 120)).not.toMatch(/size="(xs|sm|icon-xs|icon-sm)"/)
    }
    // Кнопка озвучки в «Словах для повторения»: size-8 из SpeakButton перекрывается min-h/min-w.
    const speaks = tagsOf(summary, 'SpeakButton')
    expect(speaks.length).toBeGreaterThanOrEqual(1)
    for (const tag of speaks) {
      const cls = ((tag.match(/className="([^"]*)"/) ?? ['', ''])[1] || '').split(/\s+/)
      expect(cls, 'озвучка: ' + tag.slice(0, 120)).toEqual(expect.arrayContaining(['min-h-11', 'min-w-11']))
    }
  })
})
