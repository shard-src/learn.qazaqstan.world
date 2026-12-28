import '@fontsource-variable/onest'
import './index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { Boot } from './app/Boot'
import { StoreProvider } from './app/store'
import { ErrorBoundary } from './components/ErrorBoundary'
import { startChunkReload } from './lib/chunk-reload'
import { preloadDraftModules } from './lib/draft-loader'
import { startPwa } from './pwa/controller'

// Бандл загрузился и исполняется: 12-секундный таймер заставки в index.html больше не должен
// показывать ошибку «приложение не загрузилось» (например, при медленных данных) — за это
// отвечает BootScreen. Метку читает инлайн-скрипт таймера в index.html.
document.documentElement.dataset.appBoot = '1'

// Сбой загрузки ленивого чанка (например, страница открыта на старой сборке из кэша после
// деплоя, а старые чанки уже удалены с сервера): одна автоматическая перезагрузка страницы
// вместо экрана ошибки. Подключаем до первого динамического импорта; защита от цикла
// перезагрузок (окно 30 с, офлайн, недоступный sessionStorage) — в lib/chunk-reload.ts.
startChunkReload()

// Главной нужны черновики урока и «Тренировки дня»: грузим их параллельно с данными курса,
// чтобы герой сразу показал «Продолжить» без смены макета после загрузки чанка.
if (/^#?\/?$/.test(window.location.hash)) void preloadDraftModules().catch(() => null)

// Только продакшен-сборка: в dev service worker не регистрируется и плашка не появляется.
startPwa()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <StoreProvider>
        <Boot>
          <App />
        </Boot>
      </StoreProvider>
    </ErrorBoundary>
  </StrictMode>,
)