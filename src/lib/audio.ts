import { useCallback, useEffect, useSyncExternalStore } from 'react'
import {
  SOUND_CHANGED_EVENT,
  SOUND_KEY,
  SOUND_RATE_KEY,
  readSoundEnabled,
  readSoundRate,
  saveSoundEnabled,
  saveSoundRate,
  type SoundRate,
} from './prefs'

/** Вид клипа: w — слово, e — пример. */
export type AudioClipKind = 'w' | 'e'

/** Клипы одного слова в манифесте: имена файлов-хешей текста. */
export interface AudioClips {
  w: string
  e: string
}

/** Манифест предзаписанной озвучки: ключ — id слова (catId:kk в нижнем регистре). */
export interface AudioManifest {
  version: 1
  voice?: string
  words: Record<string, AudioClips>
}

/** Состояние манифеста для хуков: manifest — загруженный манифест, settled — попытка завершена. */
export interface AudioManifestState {
  manifest: AudioManifest | null
  settled: boolean
}

/**
 * Сколько загрузчик занятия ждёт манифест, прежде чем начать занятие без заданий «на слух».
 * Манифест — 267 КБ, поэтому медленная или зависшая сеть не должна задерживать старт:
 * не больше 2 с, а с запасом — 0,9 с, чтобы первое задание появлялось в пределах ~1 с после
 * готовности данных. Запрос не отменяется: кнопки озвучки появятся, когда манифест придёт.
 */
export const AUDIO_MANIFEST_WAIT_MS = 900

/** Путь манифеста относительно базового URL приложения (base: './' работает и в подпапке). */
export function audioManifestUrl(): string {
  return (import.meta.env.BASE_URL || '/') + 'audio/manifest.json'
}

function isClipName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    !value.includes('/') &&
    !value.includes('\\') &&
    value !== '.' &&
    value !== '..'
  )
}

/**
 * Проверяет форму манифеста: version === 1 и words — объект строк { w, e } с именами файлов.
 * Любая ошибка формы — null: приложение продолжает работать без предзаписанной озвучки.
 */
export function parseAudioManifest(data: unknown): AudioManifest | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const raw = data as { version?: unknown; voice?: unknown; words?: unknown }
  if (raw.version !== 1) return null
  if (!raw.words || typeof raw.words !== 'object' || Array.isArray(raw.words)) return null
  const words: Record<string, AudioClips> = {}
  for (const [id, value] of Object.entries(raw.words as Record<string, unknown>)) {
    if (!id || !value || typeof value !== 'object' || Array.isArray(value)) return null
    const clip = value as { w?: unknown; e?: unknown }
    if (!isClipName(clip.w) || !isClipName(clip.e)) return null
    words[id] = { w: clip.w, e: clip.e }
  }
  return { version: 1, voice: typeof raw.voice === 'string' ? raw.voice : undefined, words }
}

/** catId слова — часть id до первого «:». */
function catIdOf(wordId: string): string | null {
  const cut = wordId.indexOf(':')
  if (cut <= 0) return null
  return wordId.slice(0, cut)
}

/**
 * URL клипа по манифесту: `audio/<catId>/<имя>.mp3` относительно базового URL.
 * null — манифеста или слова нет, либо kind указан неверно.
 */
export function resolveClipUrl(
  manifest: AudioManifest | null,
  wordId: string | null | undefined,
  kind: AudioClipKind,
): string | null {
  if (!manifest || !wordId) return null
  const clips = manifest.words[wordId]
  if (!clips) return null
  const catId = catIdOf(wordId)
  if (!catId) return null
  const file = kind === 'w' ? clips.w : kind === 'e' ? clips.e : null
  if (!file) return null
  return (import.meta.env.BASE_URL || '/') + 'audio/' + catId + '/' + file
}

let manifestState: AudioManifestState = { manifest: null, settled: false }
let manifestRequest: Promise<AudioManifest | null> | null = null
const manifestListeners = new Set<() => void>()

function emitManifest(): void {
  for (const listener of [...manifestListeners]) listener()
}

function subscribeManifest(listener: () => void): () => void {
  manifestListeners.add(listener)
  return () => {
    manifestListeners.delete(listener)
  }
}

function getManifestState(): AudioManifestState {
  return manifestState
}

/** Контейнер service worker, если браузер его поддерживает; иначе null. */
function serviceWorkerContainer(): ServiceWorkerContainer | null {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null
    return navigator.serviceWorker || null
  } catch {
    return null
  }
}

let manifestSwRefreshStarted = false

/**
 * Манифест загружен без контроллера service worker (первый визит): запрос прошёл мимо него
 * и не попал в AUDIO_CACHE. Когда страница оказывается под управлением (controllerchange),
 * один раз повторяем запрос — handleAudio положит манифест в кэш, и офлайн-перезагрузка
 * покажет кнопки озвучки. Результат повтора не разбираем: манифест уже загружен.
 */
function refreshManifestThroughServiceWorker(container: ServiceWorkerContainer): void {
  const refresh = () => {
    if (manifestSwRefreshStarted) return
    manifestSwRefreshStarted = true
    try {
      void fetch(audioManifestUrl()).catch(() => {})
    } catch {
      // сеть недоступна — манифест уже в памяти, повтор не критичен
    }
  }
  // Контроллер появился, пока шёл запрос (controllerchange уже прошёл) — повторяем сразу.
  if (container.controller) {
    refresh()
    return
  }
  container.addEventListener('controllerchange', refresh, { once: true })
}

/**
 * Загружает манифест один раз за сессию (без повторов): сеть, 404, неверный JSON или форма —
 * null, приложение продолжает работать со звуком браузера. При выключенной озвучке манифест
 * не запрашивается вовсе (включение звука запустит загрузку при следующем обращении).
 */
export function loadAudioManifest(): Promise<AudioManifest | null> {
  if (manifestRequest) return manifestRequest
  if (!readSoundEnabled()) return Promise.resolve(null)
  manifestRequest = (async () => {
    const container = serviceWorkerContainer()
    const controlledAtStart = Boolean(container && container.controller)
    let parsed: AudioManifest | null = null
    try {
      const response = await fetch(audioManifestUrl())
      if (response && response.ok) parsed = parseAudioManifest(await response.json())
    } catch {
      parsed = null
    }
    manifestState = { manifest: parsed, settled: true }
    emitManifest()
    if (parsed && container && !controlledAtStart) refreshManifestThroughServiceWorker(container)
    return parsed
  })()
  return manifestRequest
}

/**
 * Ограниченное ожидание манифеста для загрузчика занятия: не дольше timeoutMs (по умолчанию
 * AUDIO_MANIFEST_WAIT_MS). Не успел — null, но запрос не отменяется и синглтон не запоминает
 * null из-за таймаута: когда манифест придёт, состояние обновится и кнопки озвучки появятся.
 * При выключенной озвучке манифест не запрашивается вовсе.
 */
export function waitForAudioManifest(timeoutMs: number = AUDIO_MANIFEST_WAIT_MS): Promise<AudioManifest | null> {
  if (!readSoundEnabled()) return Promise.resolve(null)
  const request = loadAudioManifest()
  return new Promise((resolve) => {
    let done = false
    const finish = (value: AudioManifest | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    request.then(
      (value) => finish(value),
      () => finish(null),
    )
  })
}

/** Текущее состояние манифеста (для тестов и хуков). */
export function getAudioManifestState(): AudioManifestState {
  return manifestState
}

/** Есть ли в манифесте хотя бы один клип: без клипов задания «на слух» доступны только по голосу. */
export function hasAudioClips(manifest: AudioManifest | null): boolean {
  if (!manifest) return false
  for (const id in manifest.words) {
    if (Object.prototype.hasOwnProperty.call(manifest.words, id)) return true
  }
  return false
}

/** URL клипа из загруженного манифеста или null. */
export function clipUrl(wordId: string | null | undefined, kind: AudioClipKind): string | null {
  return resolveClipUrl(manifestState.manifest, wordId, kind)
}

/** Состояние манифеста: первый вызов с id слова запускает загрузку. */
export function useAudioManifest(wordId?: string | null): AudioManifestState {
  const state = useSyncExternalStore(subscribeManifest, getManifestState, getManifestState)
  useEffect(() => {
    if (wordId) void loadAudioManifest()
  }, [wordId])
  return state
}

/** URL предзаписанного клипа слова/примера или null (например, пока манифест не загружен). */
export function useAudioClip(wordId: string | null | undefined, kind: AudioClipKind = 'w'): string | null {
  const { manifest } = useAudioManifest(wordId)
  return resolveClipUrl(manifest, wordId, kind)
}

// --- Плеер: один общий HTMLAudioElement на приложение ---

let player: HTMLAudioElement | null = null
let playerUrl: string | null = null

function getPlayer(): HTMLAudioElement | null {
  if (player) return player
  if (typeof Audio === 'undefined') return null
  try {
    const audio = new Audio()
    audio.preload = 'auto'
    // Ошибка декодирования или неверный Content-Type (например, SPA-фолбэк отвечает 200 text/html
    // на несуществующий mp3) — это событие error: не всплываем необработанным исключением, а
    // сбрасываем источник, чтобы следующий клик загрузил клип заново.
    audio.addEventListener('error', () => {
      playerUrl = null
    })
    player = audio
  } catch {
    player = null
  }
  return player
}

/**
 * Проигрывает клип: новый вызов прерывает предыдущий (один общий плеер). Скорость берётся из
 * настроек. Перехватываются все ошибки воспроизведения: 404 и сеть, блокировка автозапуска
 * (NotAllowedError), ошибка декодирования и неверный Content-Type (NotSupportedError, например
 * 200 text/html вместо mp3) — без unhandledrejection; после ошибки источника следующий клик
 * перезагружает клип.
 */
export function playAudioClip(url: string, rate: SoundRate = readSoundRate()): void {
  try {
    const audio = getPlayer()
    if (!audio || !url) return
    if (playerUrl !== url) {
      playerUrl = url
      audio.src = url
    }
    audio.playbackRate = rate
    try {
      audio.currentTime = 0
    } catch {
      // новый источник ещё не загружен — начнётся с начала
    }
    const started = audio.play()
    if (started && typeof started.catch === 'function') {
      started.catch((error: unknown) => {
        const name = error && typeof error === 'object' ? (error as { name?: unknown }).name : undefined
        if (name === 'NotSupportedError') playerUrl = null
      })
    }
  } catch {
    // звук недоступен — молча пропускаем
  }
}

// --- Настройки звука из prefs: подписка на эту вкладку (событие) и другие (storage) ---

interface SoundState {
  enabled: boolean
  rate: SoundRate
}

let soundState: SoundState | null = null
const soundListeners = new Set<() => void>()
let soundEventsBound = false

function readSoundState(): SoundState {
  return { enabled: readSoundEnabled(), rate: readSoundRate() }
}

function getSoundState(): SoundState {
  if (!soundState) soundState = readSoundState()
  return soundState
}

function emitSound(): void {
  soundState = readSoundState()
  if (player) {
    try {
      player.playbackRate = soundState.rate
      if (!soundState.enabled) player.pause()
    } catch {
      // плеер ещё не загрузил клип — настройка применится при следующем воспроизведении
    }
  }
  for (const listener of [...soundListeners]) listener()
}

function bindSoundEvents(): void {
  if (soundEventsBound || typeof window === 'undefined') return
  soundEventsBound = true
  window.addEventListener(SOUND_CHANGED_EVENT, emitSound)
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === SOUND_KEY || event.key === SOUND_RATE_KEY) emitSound()
  })
}

function subscribeSound(listener: () => void): () => void {
  soundListeners.add(listener)
  bindSoundEvents()
  return () => {
    soundListeners.delete(listener)
  }
}

/** Настройки звука: включена ли озвучка и её скорость, с записью в prefs. */
export function useSoundPrefs(): SoundState & {
  setEnabled: (enabled: boolean) => void
  setRate: (rate: SoundRate) => void
} {
  const state = useSyncExternalStore(subscribeSound, getSoundState, getSoundState)
  const setEnabled = useCallback((enabled: boolean) => {
    saveSoundEnabled(enabled)
    window.dispatchEvent(new Event(SOUND_CHANGED_EVENT))
  }, [])
  const setRate = useCallback((rate: SoundRate) => {
    saveSoundRate(rate)
    window.dispatchEvent(new Event(SOUND_CHANGED_EVENT))
  }, [])
  return { ...state, setEnabled, setRate }
}
