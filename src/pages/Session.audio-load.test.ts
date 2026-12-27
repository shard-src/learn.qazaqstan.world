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
    expect(loader).toContain("const content = spec.catId === 'all' ? dataClient.allCategories(signal) : dataClient.category(spec.catId, signal)")
    expect(loader).toMatch(/const \[d, c\] = await Promise\.all\(\[dicts, content, waitForAudioManifest\(\)\]\)/)
    expect(loader).toContain('return { ...d, content: c }')
  })

  it('«на слух» включается по загруженному манифесту или голосу: без манифеста заданий нет', () => {
    expect(flatSrc).toContain('const { manifest: audioManifest } = useAudioManifest()')
    expect(flatSrc).toContain('const hasClips = hasAudioClips(audioManifest)')
    expect(flatSrc).toContain('listen: !!voice || hasClips')
  })
})
