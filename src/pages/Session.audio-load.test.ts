import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const src = readFileSync(fileURLToPath(new URL('./Session.tsx', import.meta.url)), 'utf8')

/** Исходник без привязки к форматированию: переводы строк и повторные пробелы схлопываются. */
function flat(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
}

const flatSrc = flat(src)
const loader = flatSrc.slice(
  flatSrc.indexOf('const { data, loading, error, retry } = useAsync('),
  flatSrc.indexOf('const explainer = useMemo'),
)

describe('занятие: старт не зависит от сети манифеста озвучки', () => {
  it('манифест ожидается в загрузчике через ограниченное ожидание waitForAudioManifest, а не напрямую', () => {
    expect(flatSrc).toContain(
      "import { hasAudioClips, waitForAudioManifest, playAudioClip, resolveClipUrl, useAudioManifest } from '@/lib/audio'",
    )
    expect(loader).toMatch(/Promise\.all\(\[dicts, content, waitForAudioManifest\(\)\]\)/)
    expect(loader).not.toContain('loadAudioManifest')
  })

  it('ожидание манифеста идёт параллельно данным и не заменяет их', () => {
    expect(loader).toContain('const dicts = dataClient.explainDictionaries(signal)')
    // Виды данных и темы выбираются по режиму чистыми функциями dataKindsFor и dataTopicIdsFor:
    // одна тема, темы уровня ученика и все темы получают этот выбор.
    expect(loader).toContain('const kinds = dataKindsFor(spec.mode)')
    expect(loader).toContain("const topicIds = spec.catId === 'all' ? dataTopicIdsFor(course, spec.mode, state.level) : null")
    expect(loader).toMatch(/dataClient\.allCategories\(signal, kinds\)/)
    expect(loader).toMatch(/dataClient\.categories\(topicIds, signal, kinds\)/)
    expect(loader).toMatch(/dataClient\.category\(spec\.catId, signal, kinds\)/)
    expect(loader).toMatch(/const \[d, c\] = await Promise\.all\(\[dicts, content, waitForAudioManifest\(\)\]\)/)
    expect(loader).toContain('return { ...d, content: c }')
  })

  it('загрузчик берёт правила «режим → данные» из lib/data, а не перебирает режимы сам', () => {
    expect(flatSrc).toContain("import { dataKindsFor, dataTopicIdsFor } from '@/lib/data'")
    expect(loader).toContain('dataKindsFor(spec.mode)')
    expect(loader).toContain('dataTopicIdsFor(course, spec.mode, state.level)')
    // В загрузчике нет собственных веток по режимам: только вызовы правил.
    expect(loader).not.toMatch(/spec\.mode\s*===/)
  })

  it('«на слух» включается по загруженному манифесту или голосу: без манифеста заданий нет', () => {
    expect(flatSrc).toContain('const { manifest: audioManifest } = useAudioManifest()')
    expect(flatSrc).toContain('const hasClips = hasAudioClips(audioManifest)')
    expect(flatSrc).toContain('listen: !!voice || hasClips')
  })
})
