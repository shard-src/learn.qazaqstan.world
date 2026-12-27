import { Volume2 } from 'lucide-react'
import { useEffect, useState, type MouseEvent } from 'react'
import { useI18n } from '@/app/i18n'
import { playAudioClip, useAudioClip, useSoundPrefs, type AudioClipKind } from '@/lib/audio'
import { cn } from '@/lib/utils'

function findVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  const voices = window.speechSynthesis.getVoices() || []
  return voices.find((v) => /^kk([-_]|$)/i.test(v.lang)) ?? null
}

/** Казахский голос в системе: запасной вариант, если нет предзаписанного клипа. */
export function useKazakhVoice(): SpeechSynthesisVoice | null {
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(findVoice)
  useEffect(() => {
    if (!('speechSynthesis' in window)) return
    const update = () => setVoice(findVoice())
    update()
    window.speechSynthesis.addEventListener('voiceschanged', update)
    return () => window.speechSynthesis.removeEventListener('voiceschanged', update)
  }, [])
  return voice
}

export function speak(text: string, voice: SpeechSynthesisVoice): void {
  try {
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.voice = voice
    utterance.lang = voice.lang
    utterance.rate = 0.9
    window.speechSynthesis.speak(utterance)
  } catch {
    /* озвучка недоступна */
  }
}

/**
 * Кнопка озвучки: играет предзаписанный клип из манифеста (wordId + kind), а если клипа нет —
 * системным казахским голосом. При выключенной озвучке в настройках или без клипа и голоса
 * кнопки нет.
 */
export function SpeakButton({
  text,
  wordId,
  kind = 'w',
  className,
}: {
  /** Казахский текст: доступное имя кнопки и запасной вариант через системный голос. */
  text: string
  /** id слова (catId:kk): по нему берётся предзаписанный клип. */
  wordId?: string
  /** w — слово, e — пример. */
  kind?: AudioClipKind
  className?: string
}) {
  const { t } = useI18n()
  const { enabled } = useSoundPrefs()
  const voice = useKazakhVoice()
  // При выключенной озвучке манифест не запрашиваем: без wordId хук не запускает загрузку.
  const clip = useAudioClip(enabled ? wordId : null, kind)
  if (!enabled || (!clip && !voice)) return null
  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    if (clip) playAudioClip(clip)
    else if (voice) speak(text, voice)
  }
  return (
    <button
      type="button"
      className={cn(
        'inline-grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground pointer-coarse:min-w-touch',
        className,
      )}
      title={t('common.speak')}
      onClick={handleClick}
    >
      <Volume2 className="size-4" aria-hidden="true" />
      <span className="sr-only">
        {t('common.speak')}: <span lang="kk">{text}</span>
      </span>
    </button>
  )
}
