import { RotateCw } from 'lucide-react'
import { useState } from 'react'
import { useI18n } from '@/app/i18n'
import { Button } from '@/components/ui/button'

/**
 * Живой пример карточки-перевёртыша на первом экране: «сәлем» ⇄ «Привет».
 * Слова статичные, от данных курса не зависят. Переворачивают и сама карточка, и кнопка
 * «Перевернуть» — это настоящие кнопки, поэтому работают мышь, тач, Enter и пробел.
 * Анимацию переворота при prefers-reduced-motion отключает index.css (раздел 6).
 * На мобильном — компактная строка рядом с кнопкой, на десктопе — карточка в правой колонке.
 */
export function DemoCard() {
  const { t } = useI18n()
  const [flipped, setFlipped] = useState(false)
  const toggle = () => setFlipped((f) => !f)

  return (
    <div
      className="flex min-w-0 items-center gap-2 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:flex-col lg:items-stretch lg:gap-3 lg:self-center lg:pt-12"
      data-onboarding="demo"
    >
      <p className="hidden text-caption text-muted-foreground lg:block">{t('onboarding.demo.label')}</p>
      <div id="onboarding-demo-card" className="flip relative min-w-0 flex-1" data-flipped={flipped ? 'true' : 'false'}>
        <button type="button" className="flip-inner min-h-touch w-full text-left" aria-pressed={flipped} onClick={toggle}>
          <span className="sr-only">
            {flipped ? (
              t('onboarding.demo.translation')
            ) : (
              <>
                <span lang="kk">{t('onboarding.demo.word')}</span>. {t('onboarding.demo.tap')}
              </>
            )}
          </span>
          <span
            className="flip-face flex min-h-touch items-center justify-center rounded-md border border-input bg-card px-3 py-2 shadow-xs lg:min-h-56 lg:flex-col lg:gap-3 lg:p-6 lg:text-center"
            aria-hidden="true"
          >
            <span className="kk min-w-0 break-words text-heading sm:text-title lg:text-display" lang="kk">
              {t('onboarding.demo.word')}
            </span>
            <span className="hidden text-caption text-muted-foreground lg:block">{t('onboarding.demo.tap')}</span>
          </span>
          <span
            className="flip-face flip-back flex min-h-touch items-center justify-center rounded-md border border-input bg-card px-3 py-2 shadow-xs lg:min-h-56 lg:flex-col lg:gap-3 lg:p-6 lg:text-center"
            aria-hidden="true"
          >
            <span className="min-w-0 break-words text-heading sm:text-title lg:text-display">
              {t('onboarding.demo.translation')}
            </span>
            <span className="hidden text-caption text-muted-foreground lg:block">{t('onboarding.demo.meaning')}</span>
          </span>
        </button>
      </div>
      <Button
        variant="outline"
        size="lg"
        className="shrink-0 lg:self-start"
        aria-pressed={flipped}
        aria-controls="onboarding-demo-card"
        data-onboarding="demo-flip"
        onClick={toggle}
      >
        <RotateCw className="size-4" aria-hidden="true" />
        {t('onboarding.demo.flip')}
      </Button>
    </div>
  )
}
