// Целостность предзаписанной озвучки: public/audio/** и public/audio/manifest.json.
// Тест не требует Python: проверяет только то, что лежит в репозитории.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const AUDIO_DIR = path.join(ROOT, 'public', 'audio')
const WORDS_DIR = path.join(ROOT, 'data', 'words')
const MANIFEST_PATH = path.join(AUDIO_DIR, 'manifest.json')
const CLIP_NAME_RE = /^[0-9a-f]{10}\.mp3$/
const HARD_LIMIT_BYTES = 80 * 1024 * 1024
const TARGET_BYTES = 60 * 1024 * 1024

/** Ожидаемые слова: id = catId + ':' + kk.toLowerCase() (как в src/lib/data.ts). */
let expectedCache = null

function readExpectedWords() {
  if (expectedCache) return expectedCache
  const files = fs.readdirSync(WORDS_DIR).filter((name) => name.endsWith('.json')).sort()
  const expected = new Map()
  const duplicates = []
  for (const file of files) {
    const data = JSON.parse(fs.readFileSync(path.join(WORDS_DIR, file), 'utf8'))
    const catId = data.id ?? file.replace(/\.json$/, '')
    for (const word of data.words) {
      const id = `${catId}:${word.kk.toLowerCase()}`
      if (expected.has(id)) duplicates.push(id)
      expected.set(id, { catId, kk: word.kk, ex: word.ex })
    }
  }
  expectedCache = { files, expected, duplicates }
  return expectedCache
}

/** Один обход public/audio: относительный путь -> размер в байтах (кэшируется). */
let audioScanCache = null

function scanAudioDir() {
  if (audioScanCache) return audioScanCache
  const files = new Map()
  const walk = (dir, prefix) => {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(full, rel)
      else if (entry.isFile()) files.set(rel, fs.statSync(full).size)
    }
  }
  walk(AUDIO_DIR, '')
  audioScanCache = files
  return files
}

let manifestCache = null

function readManifest() {
  if (!manifestCache) manifestCache = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'))
  return manifestCache
}

describe('public/audio: манифест', () => {
  it('manifest.json существует, version === 1, voice — строка', () => {
    expect(fs.existsSync(MANIFEST_PATH), 'нет public/audio/manifest.json').toBe(true)
    const manifest = readManifest()
    expect(manifest.version).toBe(1)
    expect(typeof manifest.voice).toBe('string')
    expect(manifest.voice.length).toBeGreaterThan(0)
    expect(manifest.words && typeof manifest.words === 'object' && !Array.isArray(manifest.words)).toBe(true)
  })

  it('покрывает все слова из data/words/*.json (w и e), лишних ключей нет', () => {
    const manifest = readManifest()
    const { files, expected, duplicates } = readExpectedWords()
    expect(files.length).toBeGreaterThan(0)
    expect(duplicates, 'id слов не уникальны в data').toEqual([])
    expect(expected.size).toBe(2700)

    const manifestKeys = Object.keys(manifest.words)
    const missing = [...expected.keys()].filter((id) => !(id in manifest.words))
    const extra = manifestKeys.filter((id) => !expected.has(id))
    expect(missing, 'нет записей в манифесте').toEqual([])
    expect(extra, 'лишние ключи в манифесте').toEqual([])

    const badShape = []
    for (const [id, entry] of Object.entries(manifest.words)) {
      if (!entry || typeof entry !== 'object') badShape.push(`${id}: не объект`)
      else if (typeof entry.w !== 'string' || typeof entry.e !== 'string') badShape.push(`${id}: нет w/e`)
      else if (Object.keys(entry).sort().join(',') !== 'e,w') badShape.push(`${id}: лишние поля`)
    }
    expect(badShape).toEqual([])
    expect(manifestKeys.length).toBe(expected.size)
  })
})

describe('public/audio: клипы', () => {
  // Обход 5404 файлов на медленных ФС (WSL /mnt/c, сетевые диски) занимает десятки секунд — тайм-аут с запасом.
  it('каждый файл из манифеста существует в public/audio/<catId>/, не пуст и назван хешем', () => {
    const manifest = readManifest()
    const { expected } = readExpectedWords()
    const files = scanAudioDir()
    const missing = []
    const empty = []
    const badName = []
    const noEntry = []
    for (const [id, { catId }] of expected) {
      const entry = manifest.words[id]
      if (!entry) {
        noEntry.push(id)
        continue
      }
      for (const kind of ['w', 'e']) {
        const name = entry[kind]
        if (typeof name !== 'string' || !CLIP_NAME_RE.test(name)) {
          badName.push(`${id}.${kind}: ${String(name)}`)
          continue
        }
        const rel = `${catId}/${name}`
        if (!files.has(rel)) missing.push(rel)
        else if (files.get(rel) === 0) empty.push(rel)
      }
    }
    expect(noEntry).toEqual([])
    expect(badName).toEqual([])
    expect(missing, 'нет файлов клипов').toEqual([])
    expect(empty, 'пустые файлы клипов').toEqual([])
  }, 60000)

  it('в public/audio/** нет файлов, кроме перечисленных в манифесте и manifest.json', () => {
    const manifest = readManifest()
    const { expected } = readExpectedWords()
    const files = scanAudioDir()
    const allowed = new Set(['manifest.json'])
    for (const [id, { catId }] of expected) {
      const entry = manifest.words[id]
      if (!entry) continue
      for (const kind of ['w', 'e']) {
        if (typeof entry[kind] === 'string') allowed.add(`${catId}/${entry[kind]}`)
      }
    }
    const extra = [...files.keys()].filter((rel) => !allowed.has(rel))
    expect(extra, 'сиротские файлы в public/audio').toEqual([])
    expect(files.size).toBe(2 * expected.size + 1)
  }, 60000)

  it('суммарный размер public/audio/** не больше 80 МБ (цель — не больше 60 МБ)', () => {
    const files = scanAudioDir()
    let total = 0
    for (const size of files.values()) total += size
    expect(files.size).toBeGreaterThan(0)
    expect(total, 'жёсткий предел 80 МБ').toBeLessThanOrEqual(HARD_LIMIT_BYTES)
    expect(total, 'цель — не больше 60 МБ').toBeLessThanOrEqual(TARGET_BYTES)
  }, 60000)
})
