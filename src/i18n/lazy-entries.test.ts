import { describe, expect, it, vi } from 'vitest'
import {
  LAZY_DYNAMIC_RULES,
  collectKeysForFiles,
  collectLazyEntryScope,
  collectStaticGraph,
  dynamicKeyProblem,
  findNonLiteralDynamicImportsInSource,
  getLazyEntries,
  matchDynamicRule,
} from './keys-analyzer'

// Для каждой ленивой точки входа проверяем её собственные модули (доступные только через неё):
// стража импортирует страницу в чистом реестре модулей, поэтому забытый статический импорт
// словаря в странице (или в её модуле) роняет тест. Область точки входа включает и модули,
// достижимые динамическими import() (например, GrammarSheet из Session), с их статическим графом.
const LOADERS: Record<string, () => Promise<unknown>> = {
  'pages/Session.tsx': () => import('@/pages/Session'),
  'pages/LevelTest.tsx': () => import('@/pages/LevelTest'),
  'pages/GamePlay.tsx': () => import('@/pages/GamePlay'),
  'pages/Games.tsx': () => import('@/pages/Games'),
  'pages/Practice.tsx': () => import('@/pages/Practice'),
  'pages/Levels.tsx': () => import('@/pages/Levels'),
  'pages/Cheatsheets.tsx': () => import('@/pages/Cheatsheets'),
  'pages/Dictionary.tsx': () => import('@/pages/Dictionary'),
  'pages/Grammar.tsx': () => import('@/pages/Grammar'),
  'pages/Progress.tsx': () => import('@/pages/Progress'),
  'pages/Settings.tsx': () => import('@/pages/Settings'),
  'pages/Achievements.tsx': () => import('@/pages/Achievements'),
  'pages/NotFound.tsx': () => import('@/pages/NotFound'),
  'components/ReminderWatcher.tsx': () => import('@/components/ReminderWatcher'),
  'components/shell/HeaderMenuContent.tsx': () => import('@/components/shell/HeaderMenuContent'),
  'components/shell/MoreSheet.tsx': () => import('@/components/shell/MoreSheet'),
  'components/ui/dialog-runtime.tsx': () => import('@/components/ui/dialog-runtime'),
  'lib/draft.ts': () => import('@/lib/draft'),
  'lib/draft-routing.ts': () => import('@/lib/draft-routing'),
}

const mainGraph = collectStaticGraph('main.tsx')
const entries = getLazyEntries()

describe('словари ленивых точек входа', () => {
  it('список ленивых точек входа совпадает с загрузчиками стражи', () => {
    expect(entries).toEqual(Object.keys(LOADERS).sort())
  })

  for (const entry of entries) {
    it(`${entry}: ключи модулей, доступных только через эту точку входа, зарегистрированы`, async () => {
      vi.resetModules()
      const loader = LOADERS[entry]
      expect(loader, `нет загрузчика для ${entry}`).toBeDefined()
      await (loader as () => Promise<unknown>)()
      const i18n = (await import('@/i18n')) as { messages: Record<string, unknown> }
      const registry = i18n.messages

      const graph = collectLazyEntryScope(entry, mainGraph)
      const { literals, dynamics } = collectKeysForFiles(graph)
      const missing: string[] = []
      for (const literal of literals) {
        const where = `${literal.file}:${literal.line}`
        if (literal.plural) {
          for (const form of ['one', 'few', 'many']) {
            if (!registry[`${literal.key}.${form}`]) missing.push(`${literal.key}.${form} (${where})`)
          }
        } else if (!registry[literal.key]) {
          missing.push(`${literal.key} (${where})`)
        }
      }
      expect([...new Set(missing)].sort()).toEqual([])

      const problems: string[] = []
      for (const key of dynamics) {
        const rule = matchDynamicRule(LAZY_DYNAMIC_RULES, key)
        const where = `${key.file}:${key.line} (${key.expr})`
        if (!rule) {
          problems.push(`неизвестный динамический ключ ${where}`)
          continue
        }
        const prefixProblem = dynamicKeyProblem(rule, key, registry)
        if (prefixProblem) problems.push(`${prefixProblem} для ${where}`)
      }
      expect(problems.sort()).toEqual([])
    }, 30_000)
  }
})

describe('анализатор стражей: нелитеральные импорты и префиксы динамических ключей', () => {
  it('нелитеральный динамический импорт не проходит молча: распознаётся с файлом, строкой и выражением', () => {
    const source = [
      "const target = './GrammarHint'",
      'export async function load() {',
      '  return import(target)',
      '}',
      "export const literal = () => import('@/components/GrammarSheet')",
      'export const staticTemplate = () => import(`./GrammarHint`)',
      '',
    ].join('\n')
    const found = findNonLiteralDynamicImportsInSource(source, 'fixture/nonlit.ts')
    expect(found).toEqual([{ file: 'fixture/nonlit.ts', line: 3, expr: 'import(target)' }])
  })

  it('чужой префикс динамического ключа ловится: выражение не сходится с правилом', () => {
    const rule = {
      file: 'pages/Demo.tsx',
      expr: '`practice.mode.${id}`',
      prefix: 'practice.mode.',
      note: 'demo',
    }
    const key = {
      kind: 't' as const,
      file: 'pages/Demo.tsx',
      line: 1,
      dynamic: 'template',
      prefix: 'settings.backup.',
      expr: '`settings.backup.${id}`',
    }
    const problem = dynamicKeyProblem(rule, key, {
      'practice.mode.cards': 'Карточки',
      'settings.backup.title': 'Резервная копия',
    })
    expect(problem).toContain('не соответствует префиксу правила')
  })

  it('префикс правила без ключей в реестре страницы — ошибка (чужой словарь)', () => {
    const rule = {
      file: 'pages/Demo.tsx',
      expr: '`practice.mode.${id}`',
      prefix: 'practice.mode.',
      note: 'demo',
    }
    const key = {
      kind: 't' as const,
      file: 'pages/Demo.tsx',
      line: 1,
      dynamic: 'template',
      prefix: 'practice.mode.',
      expr: '`practice.mode.${id}`',
    }
    expect(dynamicKeyProblem(rule, key, { 'settings.backup.title': 'Резервная копия' })).toContain(
      'нет ключей с префиксом practice.mode.',
    )
    expect(dynamicKeyProblem(rule, key, { 'practice.mode.cards': 'Карточки' })).toBeNull()
  })
})
