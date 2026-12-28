import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Разбор исходников для стражей словарей: статический граф импортов, литералы и
 * динамические ключи в вызовах t / translate / plural и ключи достижений.
 * AST даёт rolldown/parseAst (парсер уже установлен как зависимость Vite); TypeScript 7
 * в этом проекте native-сборка без публичного JS-API createSourceFile.
 *
 * Парсер подключается динамически с понятной диагностикой: rolldown — транзитивная
 * зависимость vite, и после обновления vite/vitest путь или API parseAst может измениться.
 * Тогда падает это сообщение, а не ERR_MODULE_NOT_FOUND на старте vitest.
 */
type ParseAstFn = (source: string, options?: { lang?: 'ts' | 'tsx' }, filename?: string) => unknown

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function loadParseAst(): Promise<ParseAstFn> {
  let mod: Record<string, unknown>
  try {
    mod = (await import('rolldown/parseAst')) as Record<string, unknown>
  } catch (error) {
    throw new Error(
      'Стражи словарей (src/i18n/keys-analyzer.ts): не удалось загрузить парсер rolldown/parseAst — ' +
        'это транзитивная зависимость vite, а не отдельная зависимость проекта. ' +
        'Проверьте версии vite/rolldown в package-lock.json и выполните npm ci. Причина: ' +
        errorText(error),
      { cause: error },
    )
  }
  const nested = (mod.default as { parseAst?: unknown } | undefined)?.parseAst
  const candidate: unknown = mod.parseAst ?? nested ?? mod.default
  if (typeof candidate !== 'function') {
    throw new Error(
      'Стражи словарей (src/i18n/keys-analyzer.ts): модуль rolldown/parseAst загружен, но экспорт parseAst ' +
        'не найден или не является функцией (доступные экспорты: ' +
        Object.keys(mod).join(', ') +
        '). Обновление vite/rolldown изменило API — адаптируйте src/i18n/keys-analyzer.ts.',
    )
  }
  const parseAst = candidate as ParseAstFn
  let probe: unknown
  try {
    probe = parseAst('export const probe = 1\n', { lang: 'ts' }, 'probe.ts')
  } catch (error) {
    throw new Error(
      'Стражи словарей (src/i18n/keys-analyzer.ts): rolldown/parseAst не смог разобрать пробный модуль — ' +
        'вероятно, изменились сигнатура или формат опций parseAst(source, { lang }, filename). Причина: ' +
        errorText(error),
      { cause: error },
    )
  }
  const ast = probe as { type?: unknown; body?: unknown } | null
  if (!ast || typeof ast !== 'object' || ast.type !== 'Program' || !Array.isArray(ast.body)) {
    throw new Error(
      'Стражи словарей (src/i18n/keys-analyzer.ts): rolldown/parseAst вернул неожиданный результат ' +
        '(ожидалось AST с type="Program" и массивом body). Обновление vite/rolldown изменило API — ' +
        'адаптируйте src/i18n/keys-analyzer.ts.',
    )
  }
  return parseAst
}

const parseAst = await loadParseAst()

const SRC_DIR = fileURLToPath(new URL('..', import.meta.url))

interface AstNode {
  type?: string
  start?: number
  end?: number
  [key: string]: any
}

interface ParsedFile {
  text: string
  ast: AstNode
  lineOf: (pos: number) => number
}

const parseCache = new Map<string, ParsedFile>()

function absPath(rel: string): string {
  return path.join(SRC_DIR, rel)
}

function lineLocator(text: string): (pos: number) => number {
  const lineStarts = [0]
  for (let i = 0; i < text.length; i += 1) if (text.charCodeAt(i) === 10) lineStarts.push(i + 1)
  return (pos: number): number => {
    let lo = 0
    let hi = lineStarts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (lineStarts[mid] <= pos) lo = mid
      else hi = mid - 1
    }
    return lo + 1
  }
}

/** Разбор текста модуля парсером rolldown/parseAst; ошибка разбора объясняет, какой файл не разобран. */
function parseText(text: string, rel: string): AstNode {
  try {
    return parseAst(text, { lang: rel.endsWith('.tsx') ? 'tsx' : 'ts' }, rel) as unknown as AstNode
  } catch (error) {
    throw new Error(
      'Стражи словарей (src/i18n/keys-analyzer.ts): не удалось разобрать ' +
        rel +
        ' парсером rolldown/parseAst: ' +
        errorText(error),
      { cause: error },
    )
  }
}

function parseFile(rel: string): ParsedFile {
  const cached = parseCache.get(rel)
  if (cached) return cached
  const text = fs.readFileSync(absPath(rel), 'utf8')
  const ast = parseText(text, rel)
  const lineOf = lineLocator(text)
  const parsed = { text, ast, lineOf }
  parseCache.set(rel, parsed)
  return parsed
}

function resolveImport(spec: string, fromRel: string): string | null {
  let base: string
  if (spec.startsWith('@/')) base = path.join(SRC_DIR, spec.slice(2))
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(absPath(fromRel)), spec)
  else return null
  const candidates = [
    base,
    base + '.ts',
    base + '.tsx',
    base + '.mjs',
    base + '.js',
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ]
  for (const candidate of candidates) {
    if (!/\.(ts|tsx|mjs|js)$/.test(candidate)) continue
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return path.relative(SRC_DIR, candidate).split(path.sep).join('/')
    }
  }
  return null
}

function walkAst(node: unknown, visit: (node: AstNode) => void): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const item of node) walkAst(item, visit)
    return
  }
  const n = node as AstNode
  if (typeof n.type === 'string') visit(n)
  for (const key of Object.keys(n)) {
    if (key === 'start' || key === 'end') continue
    const value = n[key]
    if (value && typeof value === 'object') walkAst(value, visit)
  }
}

/** Статические импорты и реэкспорты модуля: import type и export type пропускаются, побочные импорты учитываются. */
function staticImports(rel: string): string[] {
  const { ast } = parseFile(rel)
  const out: string[] = []
  for (const node of ast.body as AstNode[]) {
    if (node.type === 'ImportDeclaration') {
      if (node.importKind === 'type') continue
      const specifiers: AstNode[] = node.specifiers ?? []
      if (specifiers.length > 0 && specifiers.every((s) => s.importKind === 'type')) continue
      const target = typeof node.source?.value === 'string' ? resolveImport(node.source.value, rel) : null
      if (target) out.push(target)
    } else if ((node.type === 'ExportNamedDeclaration' || node.type === 'ExportAllDeclaration') && node.source) {
      if (node.exportKind === 'type') continue
      const target = typeof node.source.value === 'string' ? resolveImport(node.source.value, rel) : null
      if (target) out.push(target)
    }
  }
  return out
}

/** Строковое значение узла: литерал или шаблон без подстановок; иначе null. */
function staticStringOf(node: AstNode | undefined): string | null {
  if (!node) return null
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value
  if (node.type === 'TemplateLiteral' && (node.expressions?.length ?? 0) === 0) {
    return node.quasis?.[0]?.value?.cooked ?? node.quasis?.[0]?.value?.raw ?? ''
  }
  return null
}

export interface NonLiteralDynamicImport {
  file: string
  line: number
  expr: string
}

function dynamicImportSource(node: AstNode): AstNode | undefined {
  if (node.type === 'ImportExpression') return node.source
  if (node.type === 'CallExpression' && node.callee?.type === 'Import') return node.arguments?.[0]
  return undefined
}

function nonLiteralSitesFromAst(
  ast: AstNode,
  text: string,
  rel: string,
  lineOf: (pos: number) => number,
): NonLiteralDynamicImport[] {
  const out: NonLiteralDynamicImport[] = []
  walkAst(ast, (node) => {
    if (node.type !== 'ImportExpression' && !(node.type === 'CallExpression' && node.callee?.type === 'Import')) return
    if (staticStringOf(dynamicImportSource(node)) !== null) return
    const start = node.start ?? 0
    const end = node.end ?? start
    out.push({ file: rel, line: lineOf(start), expr: text.slice(start, end).replace(/\s+/g, ' ').trim() })
  })
  return out
}

/** Распознаёт нелитеральные динамические import(...) в исходнике (самопроверка и тесты анализатора). */
export function findNonLiteralDynamicImportsInSource(text: string, rel: string): NonLiteralDynamicImport[] {
  const ast = parseText(text, rel)
  return nonLiteralSitesFromAst(ast, text, rel, lineLocator(text))
}

function nonLiteralSites(rel: string): NonLiteralDynamicImport[] {
  const { text, ast, lineOf } = parseFile(rel)
  return nonLiteralSitesFromAst(ast, text, rel, lineOf)
}

/** Нелитеральный динамический импорт в области стража нельзя молча пропустить: его цель неизвестна. */
function assertLiteralDynamicImports(files: Iterable<string>, context: string): void {
  const problems: NonLiteralDynamicImport[] = []
  for (const rel of files) problems.push(...nonLiteralSites(rel))
  if (problems.length === 0) return
  const list = problems.map((site) => `${site.file}:${site.line} (${site.expr})`).join('; ')
  throw new Error(
    `${context}: нелитеральный динамический импорт нельзя проверить стражем словарей — цель импорта не известна статически: ${list}. ` +
      "Используйте строковый литерал import('@/…') или явно опишите исключение в src/i18n/keys-analyzer.ts.",
  )
}

function dynamicImports(rel: string): string[] {
  const { ast } = parseFile(rel)
  const out: string[] = []
  walkAst(ast, (node) => {
    if (node.type !== 'ImportExpression' && !(node.type === 'CallExpression' && node.callee?.type === 'Import')) return
    const spec = staticStringOf(dynamicImportSource(node))
    if (spec === null) return
    const target = resolveImport(spec, rel)
    if (target) out.push(target)
  })
  return out
}

/** Статический граф импортов от точки входа; stopAt — модули, которые не обходятся и не входят в граф. */
export function collectStaticGraph(entryRel: string, stopAt: Iterable<string> = []): Set<string> {
  const stop = new Set(stopAt)
  const seen = new Set<string>()
  const stack = [entryRel]
  while (stack.length > 0) {
    const rel = stack.pop() as string
    if (seen.has(rel) || stop.has(rel)) continue
    seen.add(rel)
    for (const target of staticImports(rel)) if (!seen.has(target) && !stop.has(target)) stack.push(target)
  }
  return seen
}

/** Все ленивые точки входа, которые достижимы динамическими import() из главного графа. */
export function getLazyEntries(): string[] {
  const main = collectStaticGraph('main.tsx')
  assertLiteralDynamicImports(main, 'getLazyEntries')
  const entries = new Set<string>()
  for (const rel of main) for (const target of dynamicImports(rel)) entries.add(target)
  return [...entries].sort()
}

/**
 * Предел глубины обхода динамических import() от ленивой точки входа:
 * шаг 1 — модуль, который статический граф точки входа грузит динамически.
 * Если на пределе остаются неразобранные динамические импорты, обход падает,
 * а не пропускает модули молча.
 */
export const MAX_NESTED_DYNAMIC_DEPTH = 4

/**
 * Область проверки ленивой точки входа: её статический граф (collectStaticGraph(entryRel, stopAt))
 * плюс модули, достижимые из него динамическими import(), рекурсивно до maxDepth шагов, вместе
 * с их эксклюзивным статическим графом. stopAt (граф главного чанка) не обходится: его модули
 * проверяет main-chunk.test.ts. Циклы отсекаются множеством уже посещённых модулей.
 */
export function collectLazyEntryScope(
  entryRel: string,
  stopAt: Iterable<string> = [],
  maxDepth: number = MAX_NESTED_DYNAMIC_DEPTH,
): Set<string> {
  const stop = new Set(stopAt)
  const scope = collectStaticGraph(entryRel, stop)
  const visited = new Set(scope)
  let frontier = new Set(scope)
  for (let depth = 1; depth <= maxDepth && frontier.size > 0; depth += 1) {
    const added = new Set<string>()
    for (const rel of frontier) {
      for (const target of dynamicImports(rel)) {
        if (stop.has(target) || visited.has(target)) continue
        const sub = collectStaticGraph(target, new Set([...stop, ...visited]))
        for (const moduleRel of sub) {
          if (visited.has(moduleRel)) continue
          visited.add(moduleRel)
          scope.add(moduleRel)
          added.add(moduleRel)
        }
      }
    }
    frontier = added
  }
  for (const rel of frontier) {
    for (const target of dynamicImports(rel)) {
      if (stop.has(target) || visited.has(target)) continue
      throw new Error(
        `collectLazyEntryScope: динамический импорт ${rel} → ${target} превышает лимит глубины ${maxDepth} от ${entryRel}; увеличьте MAX_NESTED_DYNAMIC_DEPTH`,
      )
    }
  }
  assertLiteralDynamicImports(scope, `collectLazyEntryScope от ${entryRel}`)
  return scope
}

export interface KeyLiteral {
  key: string
  plural: boolean
  kind: 't' | 'translate' | 'plural'
  file: string
  line: number
}

export interface DynamicKey {
  kind: 't' | 'translate' | 'plural'
  file: string
  line: number
  dynamic: string
  prefix: string | null
  expr: string
}

interface Classified {
  literal?: string
  literals?: string[]
  dynamic?: string
  prefix?: string | null
  expr?: string
}

function isLangExpr(node: AstNode | undefined): boolean {
  if (!node) return false
  if (node.type === 'Identifier') return node.name === 'lang' || node.name === 'en' || node.name === 'ru'
  if (node.type === 'MemberExpression' && !node.computed && node.property?.type === 'Identifier') {
    return node.property.name === 'lang'
  }
  if (node.type === 'Literal') return node.value === 'ru' || node.value === 'en'
  return false
}

function classifyArg(node: AstNode | undefined, text: string): Classified {
  if (!node) return { dynamic: 'empty', expr: '' }
  if (node.type === 'Literal' && typeof node.value === 'string') return { literal: node.value }
  if (node.type === 'TemplateLiteral') {
    const quasis: AstNode[] = node.quasis ?? []
    const first = quasis[0]?.value?.cooked ?? quasis[0]?.value?.raw ?? ''
    if (!node.expressions || node.expressions.length === 0) return { literal: first }
    return { dynamic: 'template', prefix: first, expr: text.slice(node.start, node.end).trim() }
  }
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    const flat: AstNode[] = []
    const flatten = (n: AstNode): void => {
      if (n.type === 'BinaryExpression' && n.operator === '+') {
        flatten(n.left)
        flatten(n.right)
      } else flat.push(n)
    }
    flatten(node)
    if (flat.every((n) => n.type === 'Literal' && typeof n.value === 'string')) {
      return { literal: flat.map((n) => String(n.value)).join('') }
    }
    let prefix = ''
    for (const part of flat) {
      if (part.type === 'Literal' && typeof part.value === 'string') prefix += part.value
      else break
    }
    return { dynamic: 'concat', prefix: prefix || null, expr: text.slice(node.start, node.end).trim() }
  }
  if (node.type === 'ConditionalExpression') {
    const a = classifyArg(node.consequent, text)
    const b = classifyArg(node.alternate, text)
    const lits: string[] = []
    if (a.literal !== undefined) lits.push(a.literal)
    if (b.literal !== undefined) lits.push(b.literal)
    if (lits.length === 2) return { literals: lits }
    return { dynamic: 'conditional', prefix: null, expr: text.slice(node.start, node.end).trim() }
  }
  return { dynamic: 'expr', prefix: null, expr: text.slice(node.start, node.end).trim() }
}

function isDictionaryOrI18nImpl(rel: string): boolean {
  return rel === 'app/i18n.tsx' || rel.startsWith('i18n/')
}

export interface ExtractedKeys {
  literals: KeyLiteral[]
  dynamics: DynamicKey[]
}

/** Литералы и динамические выражения ключей во всех переданных модулях. */
export function collectKeysForFiles(files: Iterable<string>): ExtractedKeys {
  const literals: KeyLiteral[] = []
  const dynamics: DynamicKey[] = []
  for (const rel of files) {
    if (isDictionaryOrI18nImpl(rel)) continue
    const { text, ast, lineOf } = parseFile(rel)
    walkAst(ast, (node) => {
      if (node.type !== 'CallExpression') return
      const callee = node.callee as AstNode
      let name: string | null = null
      if (callee.type === 'Identifier') name = callee.name
      else if (callee.type === 'MemberExpression' && !callee.computed && callee.property?.type === 'Identifier') {
        name = callee.property.name
      }
      if (name !== 't' && name !== 'translate' && name !== 'plural') return
      const args: AstNode[] = node.arguments ?? []
      let index = 0
      if (name === 'translate') index = 1
      else if (name === 'plural') index = args.length >= 3 && isLangExpr(args[0]) ? 2 : 1
      const info = classifyArg(args[index], text)
      const base = { kind: name as KeyLiteral['kind'], file: rel, line: lineOf(node.start ?? 0) }
      const plural = name === 'plural'
      if (info.literal !== undefined) literals.push({ ...base, key: info.literal, plural })
      else if (info.literals) for (const key of info.literals) literals.push({ ...base, key, plural })
      else {
        dynamics.push({
          ...base,
          dynamic: info.dynamic ?? 'expr',
          prefix: info.prefix ?? null,
          expr: info.expr ?? '',
        })
      }
    })
  }
  return { literals, dynamics }
}

export interface AchievementKeys {
  exact: Set<string>
  plural: Set<string>
}

/** Ключи достижений из src/lib/achievements.ts: titleKey/textKey, unit (плюральные) и уровни XP. */
export function collectAchievementKeys(): AchievementKeys {
  const rel = 'lib/achievements.ts'
  const { ast } = parseFile(rel)
  const exact = new Set<string>()
  const plural = new Set<string>()
  let xpLevels = 0
  const xpPrefixes = new Set<string>()
  walkAst(ast, (node) => {
    if (node.type === 'VariableDeclarator' && node.id?.type === 'Identifier' && node.id.name === 'XP_THRESHOLDS') {
      if (node.init?.type === 'ArrayExpression') xpLevels = (node.init.elements as unknown[]).length
    }
    if (node.type === 'Property' && node.key?.type === 'Identifier') {
      const keyName = node.key.name as string
      const value = node.value as AstNode | undefined
      if (value?.type === 'Literal' && typeof value.value === 'string') {
        if (keyName === 'titleKey' || keyName === 'textKey') exact.add(value.value)
        else if (keyName === 'unit' && /^(achievements|common)\./.test(value.value)) plural.add(value.value)
      }
    }
    if (node.type === 'TemplateLiteral' && node.expressions?.length > 0) {
      const head: string = node.quasis?.[0]?.value?.cooked ?? node.quasis?.[0]?.value?.raw ?? ''
      if (head.startsWith('achievements.xp.level.')) xpPrefixes.add(head)
    }
  })
  if (xpLevels <= 0) throw new Error('collectAchievementKeys: не найден массив XP_THRESHOLDS')
  for (const prefix of xpPrefixes) for (let i = 1; i <= xpLevels; i += 1) exact.add(prefix + i)
  return { exact, plural }
}

export interface DynamicRule {
  file: string
  expr: string
  prefix?: string
  /** Проверять наличие ключей с префиксом в реестре (по умолчанию да, если префикс задан). */
  checkPrefix?: boolean
  note: string
}

function normalizeExpr(expr: string): string {
  return expr.replace(/\s+/g, ' ').trim()
}

export function matchDynamicRule(rules: readonly DynamicRule[], key: DynamicKey): DynamicRule | undefined {
  const expr = normalizeExpr(key.expr)
  return rules.find((rule) => rule.file === key.file && normalizeExpr(rule.expr) === expr)
}

/**
 * Проверка динамического ключа по правилу: литеральный префикс выражения должен
 * соответствовать префиксу правила (чужой префикс — ошибка), а в реестре страницы должны
 * быть ключи с этим префиксом (если правило не отключает проверку через checkPrefix: false).
 */
export function dynamicKeyProblem(
  rule: DynamicRule,
  key: DynamicKey,
  registry: Record<string, unknown>,
): string | null {
  if (!rule.prefix) return null
  const exprPrefix = key.prefix && key.prefix.length > 0 ? key.prefix : null
  if (exprPrefix && !(exprPrefix.startsWith(rule.prefix) || rule.prefix.startsWith(exprPrefix))) {
    return `префикс выражения "${exprPrefix}" не соответствует префиксу правила "${rule.prefix}"`
  }
  if (rule.checkPrefix === false) return null
  const keys = Object.keys(registry)
  if (!keys.some((messageKey) => messageKey.startsWith(rule.prefix as string))) {
    return `нет ключей с префиксом ${rule.prefix}`
  }
  if (exprPrefix && exprPrefix !== rule.prefix && !keys.some((messageKey) => messageKey.startsWith(exprPrefix))) {
    return `нет ключей с префиксом выражения ${exprPrefix}`
  }
  return null
}

/**
 * Явный список динамических ключей главного чанка: шаблонные строки и переменные.
 * Неизвестный динамический вызов в графе роняет страж, чтобы его нельзя было пропустить молча.
 */
export const MAIN_DYNAMIC_RULES: readonly DynamicRule[] = [
  {
    file: 'components/ErrorBoundary.tsx',
    expr: 'key',
    note: 'локальная обёртка const t = (key) => translate(lang, key); реальные ключи проверяются на вызовах t(...) в этом файле',
  },
  {
    file: 'App.tsx',
    expr: "'games.name.' + id",
    prefix: 'games.name.',
    note: 'id из GAMES (src/lib/games.ts); названия игр перенесены в базовый словарь',
  },
  {
    file: 'pages/Course.tsx',
    expr: "'level.name.' + state.level",
    prefix: 'level.name.',
    note: 'state.level — один из LEVEL_IDS; названия уровней перенесены в базовый словарь',
  },
  {
    file: 'pages/Course.tsx',
    expr: "'level.name.' + levelId",
    prefix: 'level.name.',
    note: 'levelId — один из LEVEL_IDS; названия уровней перенесены в базовый словарь',
  },
  {
    file: 'components/home/LevelSwitch.tsx',
    expr: "'level.name.' + tab",
    prefix: 'level.name.',
    note: 'tab — уровень из LEVEL_IDS; названия уровней перенесены в базовый словарь',
  },
  {
    file: 'components/Onboarding.tsx',
    expr: "'level.name.' + id",
    prefix: 'level.name.',
    note: 'id — уровень из LEVEL_IDS; названия уровней перенесены в базовый словарь',
  },
  {
    file: 'components/Onboarding.tsx',
    expr: "'level.name.' + level",
    prefix: 'level.name.',
    note: 'level — уровень из LEVEL_IDS; названия уровней перенесены в базовый словарь',
  },
  {
    file: 'components/AppShell.tsx',
    expr: 'item.key',
    prefix: 'nav.',
    note: 'ключи берутся из HEADER_NAV и PRIMARY_NAV (nav.* в базовом словаре common.ts)',
  },
  {
    file: 'components/AchievementsToast.tsx',
    expr: 'first.titleKey',
    prefix: 'achievements.',
    note: 'titleKey из ACHIEVEMENTS в src/lib/achievements.ts; ключи достижений проверяются отдельно',
  },
]

/**
 * Явный список динамических ключей ленивых точек входа. Правила для общих модулей
 * (lib/share.ts, lib/answer-reason.ts, components/progress/model.ts) действуют во всех
 * страницах, куда входит модуль.
 */
export const LAZY_DYNAMIC_RULES: readonly DynamicRule[] = [
  { file: 'pages/Session.tsx', expr: '`practice.mode.${spec.mode}`', prefix: 'practice.mode.', note: 'режим из PracticeMode; словарь practice' },
  { file: 'pages/Session.tsx', expr: '`lesson.kind.${task.kind}`', prefix: 'lesson.kind.', note: 'вид задания из tasks; словарь lesson' },
  { file: 'pages/Session.tsx', expr: "'lesson.stageName.' + task.stage", prefix: 'lesson.stageName.', note: 'этап занятия; словарь lesson' },
  { file: 'pages/Session.tsx', expr: "'lesson.stageName.' + item.stage", prefix: 'lesson.stageName.', note: 'этап занятия в итоге; словарь lesson' },
  { file: 'pages/Session.tsx', expr: "'practice.mode.' + (spec.mode ?? '')", prefix: 'practice.mode.', note: 'режим тренировки; словарь practice' },
  { file: 'pages/Session.tsx', expr: 'item.titleKey', prefix: 'achievements.', note: 'titleKey из ACHIEVEMENTS (src/lib/achievements.ts), базовый словарь' },
  { file: 'pages/Session.tsx', expr: 'primary.labelKey', prefix: 'lesson.summary.', note: 'labelKey из summaryActions (pages/session-summary.ts): lesson.summary.* в словаре lesson' },
  { file: 'components/LessonIntro.tsx', expr: "'lesson.stageName.' + item.stage", prefix: 'lesson.stageName.', note: 'этап занятия во вступлении; словарь lesson' },
  { file: 'components/LessonIntro.tsx', expr: "'lesson.stageDesc.' + item.stage", prefix: 'lesson.stageDesc.', note: 'описание этапа занятия во вступлении; словарь lesson' },
  { file: 'pages/LevelTest.tsx', expr: "'test.kind.' + question.kind", prefix: 'test.kind.', note: 'вид вопроса теста; словарь test' },
  { file: 'pages/LevelTest.tsx', expr: 'first.titleKey', prefix: 'achievements.', note: 'titleKey из ACHIEVEMENTS, базовый словарь' },
  { file: 'pages/LevelTest.tsx', expr: 'item.titleKey', prefix: 'achievements.', note: 'titleKey из ACHIEVEMENTS, базовый словарь' },
  { file: 'pages/GamePlay.tsx', expr: "'games.name.' + meta.id", prefix: 'games.name.', note: 'название игры перенесено в базовый словарь' },
  { file: 'pages/GamePlay.tsx', expr: 'meta.endlessUnit', prefix: 'games.unit.', note: 'единица счёта из gameMeta (games.unit.*); словарь games' },
  { file: 'pages/GamePlay.tsx', expr: 'meta.roundUnit', prefix: 'games.unit.', note: 'единица раундов из gameMeta (games.unit.*); словарь games' },
  { file: 'pages/GamePlay.tsx', expr: 'result.endless ? meta.endlessUnit : meta.unit', prefix: 'games.unit.', note: 'единица счёта из gameMeta; словарь games' },
  { file: 'components/games/SortGame.tsx', expr: "'games.sort.' + bucket.key", prefix: 'games.sort.', note: 'группа сортировки; словарь games' },
  { file: 'components/games/SortGame.tsx', expr: "'games.sort.mode.' + m", prefix: 'games.sort.mode.', note: 'режим сортировки; словарь games' },
  { file: 'pages/Games.tsx', expr: "'games.name.' + game.id", prefix: 'games.name.', note: 'название игры перенесено в базовый словарь' },
  { file: 'pages/Games.tsx', expr: "'games.desc.' + game.id", prefix: 'games.desc.', note: 'описание игры; словарь games' },
  { file: 'pages/Games.tsx', expr: 'game.endlessUnit', prefix: 'games.unit.', note: 'единица счёта из gameMeta; словарь games' },
  { file: 'pages/Practice.tsx', expr: '`practice.mode.${item.id}`', prefix: 'practice.mode.', note: 'режим из MODES; словарь practice' },
  { file: 'pages/Practice.tsx', expr: '`practice.mode.${item.id}.desc`', prefix: 'practice.mode.', note: 'описание режима из MODES; словарь practice' },
  { file: 'pages/Practice.tsx', expr: '`practice.mode.${mode}`', prefix: 'practice.mode.', note: 'выбранный режим; словарь practice' },
  { file: 'pages/Dictionary.tsx', expr: "'dict.status.' + status", prefix: 'dict.status.', note: 'статус слова; словарь dictionary' },
  { file: 'components/dict/WordItem.tsx', expr: 'meta.key', prefix: 'dict.status.', note: 'ключ из STATUS_META (dict.status.*); словарь dictionary' },
  { file: 'pages/Progress.tsx', expr: "'level.name.' + state.level", prefix: 'level.name.', note: 'название уровня перенесено в базовый словарь' },
  { file: 'pages/Progress.tsx', expr: "'level.name.' + item.level", prefix: 'level.name.', note: 'название уровня перенесено в базовый словарь' },
  { file: 'pages/Progress.tsx', expr: "'level.name.' + id", prefix: 'level.name.', note: 'название уровня перенесено в базовый словарь' },
  { file: 'pages/Progress.tsx', expr: "'games.name.' + game.id", prefix: 'games.name.', note: 'название игры перенесено в базовый словарь' },
  { file: 'pages/Progress.tsx', expr: 'item.labelKey', prefix: 'progress.', note: 'labelKey из SECTION_LINKS (Progress.tsx): progress.* в словаре progress' },
  { file: 'pages/Progress.tsx', expr: 'game.endlessUnit', prefix: 'games.unit.', note: 'единица счёта из gameMeta; словарь games' },
  { file: 'components/progress/LessonMatrix.tsx', expr: "'level.name.' + group.level", prefix: 'level.name.', note: 'название уровня перенесено в базовый словарь' },
  {
    file: 'components/progress/model.ts',
    expr: '`${key}.unit.${pluralForm(lang, value)}`',
    checkPrefix: false,
    note: 'key — одна из строк common.minutes | common.hours | common.days (базовый словарь) в intervalLabel',
  },
  { file: 'components/progress/model.ts', expr: 'key', checkPrefix: false, note: 'plural(lang, value, key): key — common.minutes | common.hours | common.days (базовый словарь)' },
  { file: 'pages/Settings.tsx', expr: '`settings.reminders.days.${day}`', prefix: 'settings.reminders.days.', note: 'день недели напоминаний; словарь settings' },
  { file: 'pages/Settings.tsx', expr: '`theme.${mode}`', prefix: 'theme.', note: 'тема оформления; theme.* в базовом словаре common' },
  { file: 'pages/Settings.tsx', expr: '`progress.lang.${code}`', prefix: 'progress.lang.', note: 'язык интерфейса; progress.lang.* в словаре progress' },
  { file: 'pages/Achievements.tsx', expr: 'item.titleKey', prefix: 'achievements.', note: 'titleKey из ACHIEVEMENTS (src/lib/achievements.ts), базовый словарь' },
  { file: 'pages/Achievements.tsx', expr: 'item.unit', prefix: 'achievements.', checkPrefix: false, note: 'unit из ACHIEVEMENTS: achievements.unit.* или common.* (базовый словарь), percent не переводится' },
  { file: 'pages/Achievements.tsx', expr: 'item.textKey', prefix: 'achievements.', note: 'textKey из ACHIEVEMENTS (src/lib/achievements.ts), базовый словарь' },
  { file: 'pages/Achievements.tsx', expr: 'xp.level.titleKey', prefix: 'achievements.xp.level.', note: 'titleKey из XP_LEVELS (src/lib/achievements.ts), базовый словарь' },
  { file: 'pages/Achievements.tsx', expr: 'xp.next.titleKey', prefix: 'achievements.xp.level.', note: 'titleKey из XP_LEVELS (src/lib/achievements.ts), базовый словарь' },
  { file: 'components/shell/HeaderMenuContent.tsx', expr: 'item.key', prefix: 'nav.', note: 'ключи пунктов меню (nav.* в базовом словаре common.ts)' },
  { file: 'components/shell/MoreSheet.tsx', expr: 'item.key', prefix: 'nav.', note: 'ключи пунктов шторки «Ещё» (nav.* в базовом словаре common.ts)' },
  {
    file: 'lib/share.ts',
    expr: 'input.unitKey',
    prefix: 'games.unit.',
    checkPrefix: false,
    note: 'unitKey передаёт вызывающий: gameShare получает games.unit.* из GamePlay (словарь games импортирован там); в Session и LevelTest gameShare не вызывается',
  },
  {
    file: 'lib/answer-reason.ts',
    expr: "'lesson.issue.space.' + (result.space ?? 'missing')",
    prefix: 'lesson.issue.space.',
    note: 'вид пробельной ошибки из answer-check; словарь lesson',
  },
]

/** Модули i18n, которые допустимо иметь в статическом графе главного чанка. */
export const BASE_DICTIONARY_MODULES: readonly string[] = [
  'i18n/base.ts',
  'i18n/common.ts',
  'i18n/course.ts',
  'i18n/index.ts',
  'i18n/pwa.ts',
  'i18n/registry.ts',
  'i18n/shell.ts',
]
