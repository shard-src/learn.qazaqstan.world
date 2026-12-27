import { Volume2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useI18n } from '@/app/i18n'
import { cn } from '@/lib/utils'

function findVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  const voices = window.speechSynthesis.getVoices() || []
  return voices.find((v) => /^kk([-_]|$)/i.test(v.lang)) ?? null
}

/** Казахский голос в системе: если его нет, кнопки озвучки не показываются. */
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

export function SpeakButton({ text, className }: { text: string; className?: string }) {
  const { t } = useI18n()
  const voice = useKazakhVoice()
  if (!voice) return null
  return (
    <button
      type="button"
      className={cn(
        'inline-grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground',
        className,
      )}
      title={t('common.speak')}
      onClick={(e) => {
        e.stopPropagation()
        speak(text, voice)
      }}
    >
      <Volume2 className="size-4" aria-hidden="true" />
      <span className="sr-only">
        {t('common.speak')}: <span lang="kk">{text}</span>
      </span>
    </button>
  )
}