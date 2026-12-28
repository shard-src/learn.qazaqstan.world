import '@/i18n/notFound'
import { ArrowLeft, BookOpen } from 'lucide-react'
import { useI18n } from '@/app/i18n'
import { Link, navigate } from '@/app/router'
import { Button } from '@/components/ui/button'

/** Неизвестный маршрут: объясняет, что адреса нет, и даёт ссылку на курс и шаг назад. */
export function NotFoundPage() {
  const { t } = useI18n()

  const goBack = () => {
    if (window.history.length > 1) window.history.back()
    else navigate('/')
  }

  return (
    <section className="clay mx-auto flex max-w-lg flex-col items-center gap-4 p-6 text-center sm:p-8">
      <span className="num text-display" aria-hidden="true">
        404
      </span>
      <h1 className="text-title">{t('common.notFound.title')}</h1>
      <p className="max-w-[50ch] text-muted-foreground">{t('common.notFound.lead')}</p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button asChild>
          <Link to="/">
            <BookOpen className="size-4" aria-hidden="true" />
            {t('common.notFound.course')}
          </Link>
        </Button>
        <Button variant="outline" onClick={goBack}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t('common.back')}
        </Button>
      </div>
    </section>
  )
}
