import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { cleanupTestClients, mountClient } from '@/components/ui/test-dom'
import type { ListenTask } from '@/lib/tasks'
import type { Course, Word } from '@/lib/types'

/*
 * Задание «на слух» без клипа и без системного голоса: слово и подсказка lesson.listen.noVoice
 * показываются не позднее 5 с после открытия задания, даже если манифест ещё в пути или отказал
 * уже после сборки занятия; при живом клипе/голосе подсказки нет.
 */

const mocks = vi.hoisted(() => ({
  manifest: null as unknown,
  settled: false,
  clip: null as string | null,
  voice: null as unknown,
  playAudioClip: vi.fn(),
  speak: vi.fn(),
}))

vi.mock('@/components/SpeakButton', () => ({
  SpeakButton: () => null,
  speak: (...args: unknown[]) => mocks.speak(...args),
  useKazakhVoice: () => mocks.voice,
}))

vi.mock('@/lib/audio', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/audio')>()
  return {
    ...actual,
    useAudioManifest: () => ({ manifest: mocks.manifest, settled: mocks.settled }),
    resolveClipUrl: () => mocks.clip,
    playAudioClip: (...args: unknown[]) => mocks.playAudioClip(...args),
  }
})

import { ListenView } from './Session'

const WORD: Word = {
  id: 'greetings:kk',
  catId: 'greetings',
  kk: 'сәлем',
  ex: 'Сәлем, досым!',
  ru: { w: 'привет', ex: 'Привет, друг!' },
  en: { w: 'hello', ex: 'Hello, friend!' },
}

const OPTIONS: Word[] = [
  WORD,
  { ...WORD, id: 'greetings:kk2', kk: 'рахмет', ru: { w: 'спасибо', ex: 'Рахмет!' }, en: { w: 'thanks', ex: 'Thanks!' } },
  { ...WORD, id: 'greetings:kk3', kk: 'сау бол', ru: { w: 'до свидания', ex: 'Сау бол!' }, en: { w: 'bye', ex: 'Bye!' } },
]

const TASK: ListenTask = {
  key: 'listen-test',
  kind: 'listen',
  stage: 'context',
  word: WORD,
  options: OPTIONS,
  correct: 0,
}

const GRAMMAR = [] as unknown as Course['grammar']
const HINT = 'Голос пропал — показываем слово'

const noop = () => {}

function view() {
  return h(ListenView, {
    task: TASK,
    checked: false,
    ok: false,
    grade: noop,
    onNext: noop,
    nextLabel: 'Дальше',
    primaryRef: { current: null },
    grammar: GRAMMAR,
    onOpenGrammar: noop,
  })
}

function tree() {
  return h(I18nProvider, { lang: 'ru', children: view() })
}

function resetMocks() {
  mocks.manifest = null
  mocks.settled = false
  mocks.clip = null
  mocks.voice = null
  mocks.playAudioClip.mockReset()
  mocks.speak.mockReset()
}

beforeEach(resetMocks)

afterEach(async () => {
  await cleanupTestClients()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('задание «на слух»: подсказка вместо неактивной кнопки', () => {
  it('манифест завершился отказом (settled, клипа нет, голоса нет): слово и подсказка сразу', () => {
    mocks.settled = true
    const html = renderToStaticMarkup(tree())
    expect(html).toContain(WORD.kk)
    expect(html).toContain(HINT)
    expect(html).toMatch(/<button[^>]*\bdisabled=""/)
  })

  it('клип есть: слово и подсказка не показываются, клип проигрывается', () => {
    mocks.clip = '/audio/greetings/clip.mp3'
    mocks.settled = true
    const html = renderToStaticMarkup(tree())
    expect(html).not.toContain(HINT)
    expect(html).not.toMatch(/<button[^>]*\bdisabled=""/)
  })

  it('манифест ещё в пути (settled=false, клипа и голоса нет): подсказка появляется не позднее 5 с и не раньше времени', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const client = await mountClient()
    await client.render(tree())
    expect(client.text()).not.toContain(HINT)

    await client.act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(client.text(), 'пока манифест в пути, слово не раскрывается').not.toContain(HINT)

    await client.act(async () => {
      await vi.advanceTimersByTimeAsync(4000)
    })
    expect(client.text()).toContain(WORD.kk)
    expect(client.text()).toContain(HINT)
    expect(mocks.playAudioClip).not.toHaveBeenCalled()
  })

  it('клип пришёл до истечения ожидания: подсказка не показывается и через 10 с', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const client = await mountClient()
    await client.render(tree())

    mocks.clip = '/audio/greetings/clip.mp3'
    await client.act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })
    await client.render(tree())
    await client.act(async () => {
      await vi.advanceTimersByTimeAsync(10000)
    })
    expect(client.text()).not.toContain(HINT)
    expect(mocks.playAudioClip).toHaveBeenCalledWith('/audio/greetings/clip.mp3')
  })

  it('системный голос есть: слово произносится голосом, подсказки нет даже без клипа', async () => {
    const voice = { name: 'kk-KZ' }
    mocks.voice = voice
    mocks.settled = true
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const client = await mountClient()
    await client.render(tree())
    await client.act(async () => {
      await vi.advanceTimersByTimeAsync(10000)
    })
    expect(client.text()).not.toContain(HINT)
    expect(mocks.speak).toHaveBeenCalledWith(WORD.kk, voice)
  })
})
