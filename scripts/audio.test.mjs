// Целостность предзаписанной озвучки: public/audio/** и public/audio/manifest.json,
// а также проверки scripts/build-audio.py (внутренние паузы, тихие края, очистка сирот).
// Базовые проверки файлов не требуют Python; тесты скрипта пропускаются, если python3/python нет.
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BUILD_AUDIO = path.join(ROOT, 'scripts', 'build-audio.py')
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
  // Обход 5401 файла (5400 mp3 + manifest.json) на медленных ФС (WSL /mnt/c, сетевые диски) занимает десятки секунд — тайм-аут с запасом.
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

// ---------------------------------------------------------------------------
// Проверки scripts/build-audio.py (Python): S1 — внутренние паузы, тихие края и громкость,
// S2 — очистка сирот при --only/--clip и пересобранном манифесте, разбор --clip.
// Тесты пропускаются, если в системе нет python3/python; numpy-тест — если нет numpy.
// ---------------------------------------------------------------------------

function findPython() {
  const candidates = process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python']
  for (const cmd of candidates) {
    const probe = spawnSync(cmd, ['-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8' })
    if (probe.status === 0 && probe.stdout.trim() === '3') return cmd
  }
  return null
}

const PYTHON = findPython()
const HAS_PYTHON = Boolean(PYTHON)
const HAS_NUMPY = HAS_PYTHON && spawnSync(PYTHON, ['-c', 'import numpy'], { encoding: 'utf8' }).status === 0

/** Запускает код с загруженным scripts/build-audio.py как модулем `ba`; последняя строка stdout — JSON. */
function runPy(code) {
  const preamble = [
    'import importlib.util, json, sys',
    'sys.stdout.reconfigure(encoding="utf-8")',
    'spec = importlib.util.spec_from_file_location("build_audio", sys.argv[1])',
    'ba = importlib.util.module_from_spec(spec); spec.loader.exec_module(ba)',
    '',
  ].join('\n')
  const res = spawnSync(PYTHON, ['-c', preamble + code, BUILD_AUDIO], { encoding: 'utf8', timeout: 60000 })
  if (res.status !== 0) throw new Error(`python завершился с кодом ${res.status}: ${res.stderr}`)
  const lines = res.stdout.trim().split('\n')
  return JSON.parse(lines[lines.length - 1])
}

describe('scripts/build-audio.py: паузы, тихие края, громкость (S1, Python)', () => {
  it.skipIf(!HAS_PYTHON)('S1: внутренняя пауза 5,2 с находится и сжимается до 150 мс; 150 мс — не пауза', () => {
    const r = runPy(`
sr = 24000
def tone(ms, amp=0.2):
    n = int(sr * ms / 1000)
    return [amp if i % 2 else -amp for i in range(n)]
clip = tone(500) + [0.0] * int(sr * 5.2) + tone(500)
short = tone(500) + [0.0] * int(sr * 0.15) + tone(500)
before = ba.inner_pauses(clip, sr)
out, repaired = ba.suppress_inner_pauses(clip, sr)
print(json.dumps({
    "before": [p["durMs"] for p in before],
    "short": ba.inner_pauses(short, sr),
    "cut": [p["cutMs"] for p in repaired],
    "after": ba.inner_pauses(out, sr),
    "dur_before": round(len(clip) / sr, 3),
    "dur_after": round(len(out) / sr, 3),
    "edge_tail": list(ba.edge_quiet_ms(tone(300) + [0.0] * int(sr * 1.5), sr)),
    "peak_out": round(max(abs(v) for v in out), 3),
}))
`)
    expect(r.before).toEqual([5200])
    expect(r.short).toEqual([])
    expect(r.cut).toEqual([5050])
    expect(r.after).toEqual([])
    expect(r.dur_before - r.dur_after).toBeCloseTo(5.05, 3)
    expect(r.edge_tail).toEqual([0, 1500])
    expect(r.peak_out).toBeLessThanOrEqual(0.2)
  }, 60000)

  it.skipIf(!HAS_PYTHON)('S1: порог --verify 400 мс, а конвейер сжимает паузы от 350 мс (запас на MP3-кодек)', () => {
    const r = runPy(`
sr = 24000
def tone(ms, amp=0.2):
    n = int(sr * ms / 1000)
    return [amp if i % 2 else -amp for i in range(n)]
clip = tone(400) + [0.0] * int(sr * 0.38) + tone(400)
print(json.dumps({
    "verify_ms": ba.MAX_INNER_PAUSE_MS,
    "detect_ms": ba.INNER_PAUSE_DETECT_MS,
    "repair_ms": ba.INNER_PAUSE_REPAIR_MS,
    "at_verify": ba.inner_pauses(clip, sr),
    "at_detect": [p["durMs"] for p in ba.inner_pauses(clip, sr, min_ms=ba.INNER_PAUSE_DETECT_MS)],
}))
`)
    expect(r.verify_ms).toBe(400)
    expect(r.detect_ms).toBe(350)
    expect(r.repair_ms).toBe(150)
    expect(r.at_verify).toEqual([])
    expect(r.at_detect).toEqual([380])
  }, 60000)

  it.skipIf(!HAS_PYTHON)('S1: громкость меряется по активной речи, а не по одиночному пику', () => {
    const r = runPy(`
sr = 24000
n = int(sr * 0.5)
quiet = [0.05 if i % 2 else -0.05 for i in range(n)]
spiky = list(quiet)
spiky[100] = 0.9
rms_q, peak_q = ba.active_rms_db(quiet, sr)
rms_s, peak_s = ba.active_rms_db(spiky, sr)
print(json.dumps({
    "rms_q": round(rms_q, 4), "peak_q": round(peak_q, 4),
    "rms_s": round(rms_s, 4), "peak_s": round(peak_s, 4),
    "floor": ba.ACTIVE_RMS_FLOOR_DBFS, "target": ba.ACTIVE_RMS_TARGET_DBFS,
    "empty": list(ba.active_rms_db([], sr)),
}))
`)
    expect(r.rms_q).toBeCloseTo(0.05, 3)
    expect(r.peak_q).toBeCloseTo(0.05, 3)
    expect(r.peak_s).toBeCloseTo(0.9, 3)
    expect(r.rms_s).toBeLessThan(0.2)
    expect(r.rms_s).toBeGreaterThan(0.04)
    expect(r.floor).toBe(-22)
    expect(r.target).toBe(-20)
    expect(r.empty).toEqual([0, 0])
  }, 60000)

  it.skipIf(!HAS_PYTHON || !HAS_NUMPY)('S1: postprocess_audio сжимает паузу 5,2 с, срезает мёртвый хвост, поднимает тихую речь', () => {
    const r = runPy(`
import numpy as np
sr = 24000
rng = np.random.default_rng(7)
def speech(sec, amp):
    n = int(sec * sr); t = np.arange(n) / sr
    sig = amp * np.sin(2 * np.pi * (160 + 30 * np.sin(2 * np.pi * 3 * t)) * t) * (0.6 + 0.4 * np.abs(np.sin(2 * np.pi * 4 * t)))
    return (sig + 0.002 * rng.standard_normal(n)).astype("float32")
tail = np.zeros(int(1.5 * sr), "float32")
tail[int(0.5 * sr)] = 0.005
tail[int(1.4 * sr)] = 0.005
clip = np.concatenate([speech(0.9, 0.1), np.zeros(int(5.2 * sr), "float32"), speech(0.9, 0.1), tail])
out, st = ba.postprocess_audio(clip, sr)
out_q, st_q = ba.postprocess_audio(speech(0.5, 0.03), sr)
out_l, st_l = ba.postprocess_audio(speech(0.5, 0.3), sr)
print(json.dumps({
    "pauses_before": st["inner_pauses_before_ms"],
    "pauses_after": [p["durMs"] for p in ba.inner_pauses(out, sr)],
    "duration": st["duration_sec"],
    "tail_after": ba.edge_quiet_ms(out, sr)[1],
    "tail_trimmed": st["tail_quiet_trimmed_ms"],
    "gain_quiet": st_q["gain"], "peak_quiet": st_q["peak"],
    "gain_loud": st_l["gain"],
    "ceiling": ba.PEAK_CEILING, "max_gain": ba.MAX_GAIN,
}))
`)
    expect(r.pauses_before).toContain(5200)
    expect(r.pauses_after).toEqual([])
    expect(r.duration).toBeLessThan(3.0)
    expect(r.tail_after).toBeLessThan(400)
    expect(r.tail_trimmed).toBeGreaterThan(1000)
    expect(r.gain_quiet).toBeGreaterThan(1)
    expect(r.gain_quiet).toBeLessThanOrEqual(r.max_gain)
    expect(r.peak_quiet).toBeLessThanOrEqual(r.ceiling)
    expect(r.gain_loud).toBe(1)
  }, 60000)
})

describe('scripts/build-audio.py: очистка сирот, манифест и --clip (S2, Python)', () => {
  it.skipIf(!HAS_PYTHON)('S2: load_repo_manifest даёт ok=False для отсутствующего, битого и чужого манифеста', () => {
    const r = runPy(`
import tempfile, pathlib
d = pathlib.Path(tempfile.mkdtemp())
voice = "edge:kk-KZ-AigulNeural"
miss = ba.load_repo_manifest(d, voice)
(d / "manifest.json").write_text("{не json", encoding="utf-8")
broken = ba.load_repo_manifest(d, voice)
(d / "manifest.json").write_text(json.dumps({"version": 1, "voice": "kokoro:km_m1", "words": {"words:бірақ": {"w": "a.mp3", "e": "b.mp3"}}}), encoding="utf-8")
alien = ba.load_repo_manifest(d, voice)
good = {"words:бірақ": {"w": "a.mp3", "e": "b.mp3"}}
(d / "manifest.json").write_text(ba.render_manifest(voice, good), encoding="utf-8")
ok_words, ok = ba.load_repo_manifest(d, voice)
print(json.dumps({
    "miss": [miss[0], miss[1]], "broken": [broken[0], broken[1]], "alien": [alien[0], alien[1]],
    "ok": [ok_words, ok],
}))
`)
    expect(r.miss).toEqual([{}, false])
    expect(r.broken).toEqual([{}, false])
    expect(r.alien).toEqual([{}, false])
    expect(r.ok).toEqual([{ 'words:бірақ': { w: 'a.mp3', e: 'b.mp3' } }, true])
  }, 60000)

  it.skipIf(!HAS_PYTHON)('S2: cleanup_orphans с only_cat_ids не трогает другие темы; политика очистки', () => {
    const r = runPy(`
import tempfile, pathlib
d = pathlib.Path(tempfile.mkdtemp())
for rel in ("manifest.json", "catA/keep.mp3", "catA/orphan.mp3", "catB/other.mp3"):
    p = d / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(b"x")
words = {"catA:слово": {"w": "keep.mp3"}}
removed_scoped = ba.cleanup_orphans(d, words, only_cat_ids={"catA"})
left_scoped = sorted(p.relative_to(d).as_posix() for p in d.rglob("*") if p.is_file())
(d / "catB" / "orphanB.mp3").write_bytes(b"x")
removed_all = ba.cleanup_orphans(d, words)
left_all = sorted(p.relative_to(d).as_posix() for p in d.rglob("*") if p.is_file())
dirs_left = sorted(p.name for p in d.iterdir() if p.is_dir())
def pol(*args):
    enabled, scope = ba.orphan_cleanup_policy(*args)
    return [enabled, sorted(scope) if scope is not None else None]
print(json.dumps({
    "removed_scoped": removed_scoped, "left_scoped": left_scoped,
    "removed_all": removed_all, "left_all": left_all, "dirs_left": dirs_left,
    "policy_full": pol(True, [], False, set()),
    "policy_only": pol(True, ["food"], False, {"food"}),
    "policy_clip": pol(True, [], True, {"clothes", "time"}),
    "policy_no_manifest": pol(False, ["food"], False, {"food"}),
}))
`)
    expect(r.removed_scoped).toEqual(['catA/orphan.mp3'])
    expect(r.left_scoped).toEqual(['catA/keep.mp3', 'catB/other.mp3', 'manifest.json'])
    expect(r.removed_all).toEqual(['catB/orphanB.mp3', 'catB/other.mp3'])
    expect(r.left_all).toEqual(['catA/keep.mp3', 'manifest.json'])
    expect(r.dirs_left).toEqual(['catA'])
    expect(r.policy_full).toEqual([true, null])
    expect(r.policy_only).toEqual([true, ['food']])
    expect(r.policy_clip).toEqual([true, ['clothes', 'time']])
    expect(r.policy_no_manifest).toEqual([false, null])
  }, 60000)

  it.skipIf(!HAS_PYTHON)('S2: --clip фильтрует клипы по ID[.w|.e] и отвергает неизвестные', () => {
    const r = runPy(`
cats = [{"id": "words", "data": {"words": [{"kk": "Бірақ"}, {"kk": "Дом"}]}}]
clips = [("words", 0, "w", "Бірақ"), ("words", 0, "e", "Мен шаршадым."), ("words", 1, "w", "Дом")]
err = None
try:
    ba.filter_clips(clips, cats, ["words:нет"])
except ba.FatalError:
    err = "FatalError"
print(json.dumps({
    "w": ba.filter_clips(clips, cats, ["words:бірақ.w"]),
    "e": ba.filter_clips(clips, cats, ["words:бірақ.e"]),
    "all": ba.filter_clips(clips, cats, ["words:бірақ"]),
    "err": err,
}))
`)
    expect(r.w).toEqual([['words', 0, 'w', 'Бірақ']])
    expect(r.e).toEqual([['words', 0, 'e', 'Мен шаршадым.']])
    expect(r.all).toEqual([['words', 0, 'w', 'Бірақ'], ['words', 0, 'e', 'Мен шаршадым.']])
    expect(r.err).toBe('FatalError')
  }, 60000)
})
