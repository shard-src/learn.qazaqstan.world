import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  readSoundEnabled,
  readSoundRate,
  saveSoundEnabled,
  saveSoundRate,
  SOUND_KEY,
  SOUND_RATE_KEY,
} from './prefs'

const VALID = {
  version: 1,
  voice: 'edge:kk-KZ-AigulNeural',
  words: {
    'animals:акула': { w: 'b0dc8829a7.mp3', e: 'd7cb8fcf04.mp3' },
    'greetings:сәлем': { w: '0e1f2a3b4c.mp3', e: '9a8b7c6d5e.mp3' },
  },
}

/** Свежий экземпляр модуля: манифест и плеер — синглтоны на сессию. */
async function freshAudio() {
  vi.resetModules()
  return await import('./audio')
}

function stubFetch(impl: (url: string) => Promise<unknown>) {
  const fn = vi.fn((input: unknown) => impl(String(input)))
  vi.stubGlobal('fetch', fn)
  return fn
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial))
  return {
    data,
    getItem: (key: string) => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('audio: разбор и валидация манифеста', () => {
  it('принимает манифест version 1 с объектом строк { w, e }', async () => {
    const { parseAudioManifest } = await freshAudio()
    const parsed = parseAudioManifest(VALID)
    expect(parsed).not.toBeNull()
    expect(parsed?.version).toBe(1)
    expect(parsed?.voice).toBe('edge:kk-KZ-AigulNeural')
    expect(parsed?.words['animals:акула']).toEqual({ w: 'b0dc8829a7.mp3', e: 'd7cb8fcf04.mp3' })
    expect(parsed?.words['greetings:сәлем']).toEqual({ w: '0e1f2a3b4c.mp3', e: '9a8b7c6d5e.mp3' })
  })

  it('лишние поля верхнего уровня не мешают, пустой words — валидный манифест', async () => {
    const { parseAudioManifest } = await freshAudio()
    expect(parseAudioManifest({ ...VALID, generated: '2026-01-01' })).not.toBeNull()
    expect(parseAudioManifest({ version: 1, words: {} })).toEqual({ version: 1, voice: undefined, words: {} })
  })

  it.each([
    ['null', null],
    ['строка', 'manifest'],
    ['массив', []],
    ['пустой объект', {}],
    ['version 2', { ...VALID, version: 2 }],
    ['version строкой', { ...VALID, version: '1' }],
    ['words отсутствует', { version: 1 }],
    ['words — массив', { version: 1, words: [] }],
    ['words — строка', { version: 1, words: 'нет' }],
    ['запись не объект', { version: 1, words: { 'animals:акула': 'b0dc.mp3' } }],
    ['нет клипа e', { version: 1, words: { 'animals:акула': { w: 'a.mp3' } } }],
    ['клип не строка', { version: 1, words: { 'animals:акула': { w: 'a.mp3', e: 42 } } }],
    ['пустое имя клипа', { version: 1, words: { 'animals:акула': { w: '', e: 'b.mp3' } } }],
    ['путь в имени клипа', { version: 1, words: { 'animals:акула': { w: 'a/b.mp3', e: 'b.mp3' } } }],
    ['выход из каталога в имени клипа', { version: 1, words: { 'animals:акула': { w: '..', e: 'b.mp3' } } }],
  ])('отклоняет манифест (%s) → null', async (_name, data) => {
    const { parseAudioManifest } = await freshAudio()
    expect(parseAudioManifest(data)).toBeNull()
  })
})

describe('audio: id слова → URL клипа', () => {
  it('строит audio/<catId>/<имя>.mp3 относительно базового URL для w и e', async () => {
    const { parseAudioManifest, resolveClipUrl } = await freshAudio()
    const manifest = parseAudioManifest(VALID)
    const base = import.meta.env.BASE_URL || '/'
    expect(resolveClipUrl(manifest, 'animals:акула', 'w')).toBe(base + 'audio/animals/b0dc8829a7.mp3')
    expect(resolveClipUrl(manifest, 'animals:акула', 'e')).toBe(base + 'audio/animals/d7cb8fcf04.mp3')
    expect(resolveClipUrl(manifest, 'greetings:сәлем', 'w')).toBe(base + 'audio/greetings/0e1f2a3b4c.mp3')
  })

  it('catId — часть id до первого «:»', async () => {
    const { parseAudioManifest, resolveClipUrl } = await freshAudio()
    const manifest = parseAudioManifest({ version: 1, words: { 'a:b:c': { w: 'x.mp3', e: 'y.mp3' } } })
    const base = import.meta.env.BASE_URL || '/'
    expect(resolveClipUrl(manifest, 'a:b:c', 'w')).toBe(base + 'audio/a/x.mp3')
    expect(resolveClipUrl(manifest, 'a:b:c', 'e')).toBe(base + 'audio/a/y.mp3')
  })

  it('неизвестное слово, отсутствие манифеста или id без catId → null', async () => {
    const { parseAudioManifest, resolveClipUrl } = await freshAudio()
    const manifest = parseAudioManifest(VALID)
    expect(resolveClipUrl(manifest, 'animals:нет', 'w')).toBeNull()
    expect(resolveClipUrl(manifest, null, 'w')).toBeNull()
    expect(resolveClipUrl(manifest, undefined, 'e')).toBeNull()
    expect(resolveClipUrl(manifest, '', 'w')).toBeNull()
    expect(resolveClipUrl(null, 'animals:акула', 'w')).toBeNull()
    const noCat = parseAudioManifest({ version: 1, words: { бездвоеточия: { w: 'x.mp3', e: 'y.mp3' } } })
    expect(resolveClipUrl(noCat, 'бездвоеточия', 'w')).toBeNull()
  })

  it('hasAudioClips: true только когда в манифесте есть хотя бы один клип', async () => {
    const { parseAudioManifest, hasAudioClips } = await freshAudio()
    expect(hasAudioClips(null)).toBe(false)
    expect(hasAudioClips(parseAudioManifest({ version: 1, words: {} }))).toBe(false)
    expect(hasAudioClips(parseAudioManifest(VALID))).toBe(true)
  })
})

describe('audio: загрузка манифеста (fetch подменяется заглушкой)', () => {
  it('успешная загрузка: clipUrl даёт URL, запрос один на сессию', async () => {
    const { loadAudioManifest, clipUrl, audioManifestUrl, getAudioManifestState } = await freshAudio()
    const fetchMock = stubFetch(async () => ({ ok: true, status: 200, json: async () => VALID }))
    expect(clipUrl('animals:акула', 'w')).toBeNull()
    expect(getAudioManifestState()).toEqual({ manifest: null, settled: false })

    const first = loadAudioManifest()
    const second = loadAudioManifest()
    expect(second).toBe(first)
    const manifest = await first
    expect(manifest?.version).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(audioManifestUrl()).toMatch(/audio\/manifest\.json$/)
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(audioManifestUrl())
    expect(getAudioManifestState().settled).toBe(true)
    expect(clipUrl('animals:акула', 'w')).toMatch(/audio\/animals\/b0dc8829a7\.mp3$/)
    expect(clipUrl('animals:акула', 'e')).toMatch(/audio\/animals\/d7cb8fcf04\.mp3$/)
    expect(clipUrl('animals:нет', 'w')).toBeNull()

    await loadAudioManifest()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('манифест 404 → null, клипов нет, повтора запроса нет', async () => {
    const { loadAudioManifest, clipUrl, getAudioManifestState } = await freshAudio()
    const fetchMock = stubFetch(async () => ({ ok: false, status: 404, json: async () => ({}) }))
    expect(await loadAudioManifest()).toBeNull()
    expect(clipUrl('animals:акула', 'w')).toBeNull()
    expect(getAudioManifestState()).toEqual({ manifest: null, settled: true })
    await loadAudioManifest()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('сеть недоступна (fetch отклонён) → null без исключения', async () => {
    const { loadAudioManifest, clipUrl } = await freshAudio()
    const fetchMock = stubFetch(async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(await loadAudioManifest()).toBeNull()
    expect(clipUrl('animals:акула', 'w')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('неверный JSON → null', async () => {
    const { loadAudioManifest, clipUrl } = await freshAudio()
    stubFetch(async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected token')
      },
    }))
    expect(await loadAudioManifest()).toBeNull()
    expect(clipUrl('animals:акула', 'w')).toBeNull()
  })

  it('неверная форма манифеста (version 2) → null', async () => {
    const { loadAudioManifest, getAudioManifestState } = await freshAudio()
    stubFetch(async () => ({ ok: true, status: 200, json: async () => ({ ...VALID, version: 2 }) }))
    expect(await loadAudioManifest()).toBeNull()
    expect(getAudioManifestState().manifest).toBeNull()
  })
})

describe('audio: настройки звука', () => {
  it('по умолчанию озвучка включена и скорость 1×', () => {
    expect(readSoundEnabled(memoryStorage())).toBe(true)
    expect(readSoundEnabled(null)).toBe(true)
    expect(readSoundRate(memoryStorage())).toBe(1)
    expect(readSoundRate(null)).toBe(1)
  })

  it('запись и чтение: «1»/«0» и «0.8»/«1»', () => {
    const storage = memoryStorage()
    saveSoundEnabled(false, storage)
    expect(storage.data.get(SOUND_KEY)).toBe('0')
    expect(readSoundEnabled(storage)).toBe(false)
    saveSoundEnabled(true, storage)
    expect(readSoundEnabled(storage)).toBe(true)
    saveSoundRate(0.8, storage)
    expect(storage.data.get(SOUND_RATE_KEY)).toBe('0.8')
    expect(readSoundRate(storage)).toBe(0.8)
    saveSoundRate(1, storage)
    expect(readSoundRate(storage)).toBe(1)
  })

  it('неверные значения и недоступное хранилище дают значения по умолчанию без исключений', () => {
    expect(readSoundEnabled(memoryStorage({ [SOUND_KEY]: 'да' }))).toBe(true)
    expect(readSoundRate(memoryStorage({ [SOUND_RATE_KEY]: '2' }))).toBe(1)
    expect(readSoundRate(memoryStorage({ [SOUND_RATE_KEY]: '0.5' }))).toBe(1)
    const broken = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
    }
    expect(readSoundEnabled(broken)).toBe(true)
    expect(readSoundRate(broken)).toBe(1)
    expect(() => saveSoundEnabled(false, broken)).not.toThrow()
    expect(() => saveSoundRate(0.8, broken)).not.toThrow()
  })
})

describe('audio: общий плеер', () => {
  class FakeAudio {
    static created: FakeAudio[] = []
    preload = ''
    src = ''
    playbackRate = 1
    currentTime = 0
    paused = true
    listeners: Record<string, Array<() => void>> = {}
    playCalls = 0
    constructor() {
      FakeAudio.created.push(this)
    }
    addEventListener(type: string, fn: () => void) {
      ;(this.listeners[type] ??= []).push(fn)
    }
    play() {
      this.playCalls += 1
      this.paused = false
      // Как блокировка автозапуска в браузере: обещание отклоняется без unhandledrejection.
      return Promise.reject(new Error('NotAllowedError'))
    }
    pause() {
      this.paused = true
    }
    emit(type: string) {
      for (const fn of this.listeners[type] ?? []) fn()
    }
  }

  it('один общий HTMLAudioElement: новый клик меняет источник, скорость — из настроек', async () => {
    FakeAudio.created = []
    vi.stubGlobal('Audio', FakeAudio)
    vi.stubGlobal('localStorage', memoryStorage({ [SOUND_RATE_KEY]: '0.8' }))
    const { playAudioClip } = await freshAudio()

    playAudioClip('audio/animals/b0dc8829a7.mp3')
    expect(FakeAudio.created).toHaveLength(1)
    const player = FakeAudio.created[0] as FakeAudio
    expect(player.src).toBe('audio/animals/b0dc8829a7.mp3')
    expect(player.playbackRate).toBe(0.8)
    expect(player.playCalls).toBe(1)

    playAudioClip('audio/animals/d7cb8fcf04.mp3')
    expect(FakeAudio.created).toHaveLength(1)
    expect(player.src).toBe('audio/animals/d7cb8fcf04.mp3')
    expect(player.playCalls).toBe(2)
    // отклонённый play() не всплывает
    await Promise.resolve()
  })

  it('по умолчанию скорость 1×, ошибка события error и пустой URL не бросают', async () => {
    FakeAudio.created = []
    vi.stubGlobal('Audio', FakeAudio)
    vi.stubGlobal('localStorage', memoryStorage())
    const { playAudioClip } = await freshAudio()
    playAudioClip('audio/greetings/0e1f2a3b4c.mp3')
    const player = FakeAudio.created[0] as FakeAudio
    expect(player.playbackRate).toBe(1)
    expect(() => player.emit('error')).not.toThrow()
    expect(() => playAudioClip('')).not.toThrow()
  })

  it('ошибка декодирования / неверный Content-Type: событие error и NotSupportedError не бросают, следующий клик перезагружает источник', async () => {
    FakeAudio.created = []
    vi.stubGlobal('Audio', FakeAudio)
    vi.stubGlobal('localStorage', memoryStorage())
    const { playAudioClip } = await freshAudio()
    const brokenUrl = 'audio/animals/b0dc8829a7.mp3'
    playAudioClip(brokenUrl)
    const player = FakeAudio.created[0] as FakeAudio
    expect(player.src).toBe(brokenUrl)
    // 200 text/html вместо mp3 или битый mp3: плеер получает error и отклонённый play()
    player.emit('error')
    await Promise.resolve()
    // следующий клик тем же URL снова назначает src (клип перезагружается)
    player.src = ''
    playAudioClip(brokenUrl)
    expect(player.src).toBe(brokenUrl)
    expect(player.playCalls).toBe(2)
    // NotSupportedError от play() сбрасывает источник для повтора, не всплывая наружу
    const rejecting = class extends FakeAudio {
      play() {
        this.playCalls += 1
        return Promise.reject(Object.assign(new Error('unsupported'), { name: 'NotSupportedError' }))
      }
    }
    const { playAudioClip: play2 } = await freshAudio()
    vi.stubGlobal('Audio', rejecting)
    play2('audio/animals/next.mp3')
    await Promise.resolve()
  })

  it('без Audio в окружении воспроизведение молча пропускается', async () => {
    vi.stubGlobal('Audio', undefined)
    const { playAudioClip } = await freshAudio()
    expect(() => playAudioClip('audio/animals/b0dc8829a7.mp3')).not.toThrow()
  })
})

/** Заглушка ServiceWorkerContainer: слушатели и ручной вызов controllerchange. */
function fakeServiceWorker(controller: unknown = null) {
  const listeners: Record<string, Array<() => void>> = {}
  const container = {
    controller,
    addEventListener: (type: string, fn: () => void) => {
      ;(listeners[type] ??= []).push(fn)
    },
    removeEventListener: (type: string, fn: () => void) => {
      listeners[type] = (listeners[type] ?? []).filter((item) => item !== fn)
    },
  }
  return {
    container,
    fire: (type: string) => {
      for (const fn of [...(listeners[type] ?? [])]) fn()
    },
  }
}

describe('audio: загрузчик занятия не ждёт манифест дольше порога (фейковые таймеры)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('порог ожидания — именованная константа не больше 2000 мс', async () => {
    const { AUDIO_MANIFEST_WAIT_MS } = await freshAudio()
    expect(AUDIO_MANIFEST_WAIT_MS).toBeGreaterThan(0)
    expect(AUDIO_MANIFEST_WAIT_MS).toBeLessThanOrEqual(2000)
  })

  it('задержка дольше порога: загрузчик завершается без манифеста, синглтон резолвится позже и клипы появляются', async () => {
    vi.useFakeTimers()
    const audio = await freshAudio()
    let resolveFetch: (value: unknown) => void = () => {}
    const fetchMock = stubFetch(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve
        }),
    )
    let waited: unknown = 'pending'
    const waiting = audio.waitForAudioManifest().then((value) => {
      waited = value
      return value
    })
    await vi.advanceTimersByTimeAsync(audio.AUDIO_MANIFEST_WAIT_MS - 1)
    expect(waited).toBe('pending')
    await vi.advanceTimersByTimeAsync(1)
    expect(await waiting).toBeNull()
    // Таймаут — не ошибка: состояние не «settled», клипов пока нет, «на слух» не появится.
    expect(audio.getAudioManifestState()).toEqual({ manifest: null, settled: false })
    expect(audio.hasAudioClips(audio.getAudioManifestState().manifest)).toBe(false)
    expect(audio.clipUrl('animals:акула', 'w')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Запрос не отменён: манифест приходит позже, синглтон не запомнил null из-за таймаута.
    resolveFetch({ ok: true, status: 200, json: async () => VALID })
    const manifest = await audio.loadAudioManifest()
    expect(manifest?.version).toBe(1)
    expect(audio.getAudioManifestState().settled).toBe(true)
    expect(audio.hasAudioClips(audio.getAudioManifestState().manifest)).toBe(true)
    expect(audio.clipUrl('animals:акула', 'w')).toMatch(/audio\/animals\/b0dc8829a7\.mp3$/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('зависший манифест: загрузчик завершается по порогу, запрос остаётся один', async () => {
    vi.useFakeTimers()
    const audio = await freshAudio()
    const fetchMock = stubFetch(() => new Promise(() => {}))
    const waiting = audio.waitForAudioManifest()
    await vi.advanceTimersByTimeAsync(audio.AUDIO_MANIFEST_WAIT_MS)
    expect(await waiting).toBeNull()
    // Повторное ожидание использует тот же зависший запрос, второй не создаётся.
    const again = audio.waitForAudioManifest()
    await vi.advanceTimersByTimeAsync(audio.AUDIO_MANIFEST_WAIT_MS)
    expect(await again).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('манифест пришёл раньше порога: ожидание возвращает его сразу', async () => {
    vi.useFakeTimers()
    const { waitForAudioManifest } = await freshAudio()
    stubFetch(async () => ({ ok: true, status: 200, json: async () => VALID }))
    const manifest = await waitForAudioManifest()
    expect(manifest?.version).toBe(1)
  })

  it('звук выключен: манифест не запрашивается ни ожиданием, ни синглтоном; после включения — загружается', async () => {
    const storage = memoryStorage({ [SOUND_KEY]: '0' })
    vi.stubGlobal('localStorage', storage)
    const audio = await freshAudio()
    const fetchMock = stubFetch(async () => ({ ok: true, status: 200, json: async () => VALID }))
    expect(await audio.waitForAudioManifest()).toBeNull()
    expect(await audio.loadAudioManifest()).toBeNull()
    expect(audio.getAudioManifestState()).toEqual({ manifest: null, settled: false })
    expect(fetchMock).not.toHaveBeenCalled()
    storage.setItem(SOUND_KEY, '1')
    const manifest = await audio.loadAudioManifest()
    expect(manifest?.version).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('audio: первый визит без контроллера SW — манифест кэшируется после controllerchange', () => {
  it('успешный манифест без контроллера → при controllerchange один повтор запроса (через SW)', async () => {
    const sw = fakeServiceWorker(null)
    vi.stubGlobal('navigator', { serviceWorker: sw.container })
    vi.stubGlobal('localStorage', memoryStorage())
    const audio = await freshAudio()
    const fetchMock = stubFetch(async () => ({ ok: true, status: 200, json: async () => VALID }))
    const manifest = await audio.loadAudioManifest()
    expect(manifest?.version).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // controllerchange пришёл после загрузки манифеста — один повторный запрос.
    sw.fire('controllerchange')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    // Повторный controllerchange и повторные вызовы загрузки новых запросов не дают.
    sw.fire('controllerchange')
    await audio.loadAudioManifest()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('SW уже управлял страницей в момент загрузки — повтора нет', async () => {
    const sw = fakeServiceWorker({})
    vi.stubGlobal('navigator', { serviceWorker: sw.container })
    vi.stubGlobal('localStorage', memoryStorage())
    const audio = await freshAudio()
    const fetchMock = stubFetch(async () => ({ ok: true, status: 200, json: async () => VALID }))
    await audio.loadAudioManifest()
    sw.fire('controllerchange')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('манифест 404 — один запрос на сеанс страницы, controllerchange его не повторяет', async () => {
    const sw = fakeServiceWorker(null)
    vi.stubGlobal('navigator', { serviceWorker: sw.container })
    vi.stubGlobal('localStorage', memoryStorage())
    const audio = await freshAudio()
    const fetchMock = stubFetch(async () => ({ ok: false, status: 404, json: async () => ({}) }))
    expect(await audio.loadAudioManifest()).toBeNull()
    sw.fire('controllerchange')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('контроллер появился, пока шёл запрос: повтор выполняется сразу, без controllerchange', async () => {
    const sw = fakeServiceWorker(null)
    vi.stubGlobal('navigator', { serviceWorker: sw.container })
    vi.stubGlobal('localStorage', memoryStorage())
    const audio = await freshAudio()
    let resolveFetch: (value: unknown) => void = () => {}
    const fetchMock = stubFetch(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve
        }),
    )
    const loading = audio.loadAudioManifest()
    // Страница получила контроллер, пока манифест ещё грузился.
    sw.container.controller = {}
    resolveFetch({ ok: true, status: 200, json: async () => VALID })
    expect((await loading)?.version).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    sw.fire('controllerchange')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
