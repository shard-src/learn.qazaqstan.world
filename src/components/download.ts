import { exportFileName } from '@/components/progress/model'
import { todayKey } from '@/lib/store'

/** Имя файла резервной копии с локальной датой. */
export function backupFileName(now: number = Date.now()): string {
  return `kazakh-trainer-backup-${todayKey(now)}.json`
}

export { exportFileName }

/** Скачивает текст как файл через временную ссылку Blob. */
export function downloadText(text: string, fileName: string, mime = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  // Ссылку освобождаем после того, как браузер начал скачивание.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
