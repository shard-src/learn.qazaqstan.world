import { createElement as h } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider, translate } from '@/app/i18n'
import { exportFileName } from '@/components/download'
import { cleanupTestClients, mountClient } from '@/components/ui/test-dom'
import { messages } from '@/i18n'
import { blankState, exportState } from '@/lib/store'
import type { AppState, Course } from '@/lib/types'
import { ProgressPage } from './Progress'

// Страница монтируется в DOM-шиммер test-dom: проверяем настоящее нажатие кнопки,
// вызов downloadText с тем же файлом, что в «Настройках», и уведомление в role="status".
const course: Course = {
  version: 1,
  lessonSize: 2,
  lessonsPerCategory: 1,
  categories: [
    {
      id: 'greetings',
      icon: 'Hand',
      grammar: 'greetings',
      kk: 'Сәлемдесу',
      name: { ru: 'Знакомство', en: 'Greetings' },
      level: 'a1',
    },
  ],
  grammar: [],
}

const mocks = vi.hoisted(() => ({
  downloadText: vi.fn(),
  state: null as AppState | null,
}))

vi.mock('@/app/data', () => ({
  useCourse: () => course,
  useAsync: () => ({ data: [], loading: false, error: null, retry: () => {} }),
  dataClient: { words: async () => [] },
}))

vi.mock('@/app/store', async () => {
  const { blankState } = await import('@/lib/store')
  return {
    useStore: () => ({
      state: mocks.state ?? blankState(),
      update: () => {},
      setLang: () => {},
      setTheme: () => {},
      reset: () => 'ok',
      importState: () => 'ok',
      restoreBackup: () => 'ok',
    }),
  }
})

vi.mock('@/components/download', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/download')>()
  return { ...actual, downloadText: mocks.downloadText }
})

interface FakeEl {
  nodeName: string
  childNodes: FakeEl[]
  textContent: string
  getAttribute?(name: string): string | null
}

const body = () => (globalThis as unknown as { document: { body: FakeEl } }).document.body
const attr = (el: FakeEl, name: string) => (el.getAttribute ? el.getAttribute(name) : null)

function all(root: FakeEl, predicate: (el: FakeEl) => boolean): FakeEl[] {
  const found: FakeEl[] = []
  const visit = (node: FakeEl) => {
    if (predicate(node)) found.push(node)
    for (const child of node.childNodes) visit(child)
  }
  visit(root)
  return found
}

async function mount(lang: 'ru' | 'en', state: AppState) {
  mocks.state = state
  const client = await mountClient()
  await client.render(h(I18nProvider, { lang, children: h(ProgressPage) }))
  return client
}

const storageSection = () =>
  all(body(), (el) => el.nodeName === 'SECTION' && attr(el, 'aria-labelledby') === 'progress-storage-title')

// Элемент role="status" внутри карточки «Данные» — тот, куда пишется уведомление об экспорте.
function exportStatus(): FakeEl[] {
  const [section] = storageSection()
  return all(section, (el) => attr(el, 'role') === 'status')
}

beforeEach(() => {
  // Цикл анимации Ring (living-ui) берёт requestAnimationFrame из глобальной области.
  vi.stubGlobal('requestAnimationFrame', (callback: (time: number) => void) =>
    setTimeout(() => callback(Date.now()), 0),
  )
  vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id))
})

afterEach(async () => {
  await cleanupTestClients()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  mocks.state = null
})

describe('прогресс: «Скачать прогресс» в карточке «Данные»', () => {
  it('нажатие отдаёт downloadText(exportState(state), exportFileName()) и объявляет уведомление в role="status"', async () => {
    const state = blankState({ xp: 520, streak: 3, goal: 30, lang: 'ru', theme: 'dark', c: 180, w: 40 })
    const client = await mount('ru', state)
    const label = translate('ru', 'progress.data.export')
    expect(client.hasButton(label)).toBe(true)

    // До клика уведомления нет: элемент role="status" в карточке пуст.
    const notice = translate('ru', 'progress.data.exported')
    const statusBefore = exportStatus()
    expect(statusBefore, 'в карточке «Данные» должен быть элемент role="status"').toHaveLength(1)
    expect(statusBefore[0].textContent.trim(), 'до клика уведомление не показано').toBe('')

    await client.clickButton(label)

    expect(mocks.downloadText).toHaveBeenCalledTimes(1)
    expect(mocks.downloadText).toHaveBeenCalledWith(exportState(state), exportFileName())
    const statusAfter = exportStatus()
    expect(statusAfter, 'уведомление должно быть внутри элемента role="status"').toHaveLength(1)
    expect(statusAfter[0].textContent).toContain(notice)
  })

  it('кнопка и «Открыть настройки» — в карточке секции «Данные»; импорта на странице нет', async () => {
    const client = await mount('ru', blankState())
    const sections = storageSection()
    expect(sections).toHaveLength(1)
    const text = sections[0].textContent
    expect(text).toContain(translate('ru', 'progress.data.export'))
    expect(text).toContain(translate('ru', 'progress.data.open'))
    expect(text).not.toContain(translate('ru', 'progress.data.import'))
    const links = all(sections[0], (el) => el.nodeName === 'A')
    expect(links).toHaveLength(1)
    expect(links[0].textContent).toContain(translate('ru', 'progress.data.open'))
    expect(attr(links[0], 'href')).toBe('#/settings')
    expect(client.hasButton(translate('ru', 'progress.data.import'))).toBe(false)
  })

  it('английская версия: Download progress и Progress file downloaded. в role="status"', async () => {
    const state = blankState({ xp: 10, lang: 'en' })
    const client = await mount('en', state)
    const notice = translate('en', 'progress.data.exported')
    expect(exportStatus(), 'в карточке «Данные» должен быть элемент role="status"').toHaveLength(1)
    expect(exportStatus()[0].textContent.trim(), 'до клика уведомление не показано').toBe('')

    await client.clickButton(translate('en', 'progress.data.export'))

    expect(mocks.downloadText).toHaveBeenCalledWith(exportState(state), exportFileName())
    expect(exportStatus()[0].textContent).toContain(notice)
  })
})

describe('i18n: ключи экспорта и диалога сброса', () => {
  it('ключи есть в ru и en', () => {
    for (const key of ['progress.data.export', 'progress.data.exported', 'progress.reset.description']) {
      expect(messages[key]?.ru?.trim().length ?? 0, key + ': ru').toBeGreaterThan(0)
      expect(messages[key]?.en?.trim().length ?? 0, key + ': en').toBeGreaterThan(0)
    }
  })
})
