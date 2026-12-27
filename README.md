# Қазақ тілі — тренажёр казахского языка

Интерактивный курс-тренажёр казахского языка в одном веб-приложении: 2700 слов с примерами, сборка предложений и морфем, справочник грамматики, уровни КАЗТЕСТ, тесты уровня, игры и шпаргалки. Интерфейс на русском и английском. Чистый фронтенд без сервера: прогресс хранится в браузере.

[English version](#english)

## Что внутри

- **Курс:** 27 тем × 4 урока × 25 слов — 108 уроков, 2700 слов с примерами.
- **Уроки (59–68 заданий в каждом):** вступление с планом, словами и теорией, затем шесть этапов — карточки, слова в контексте (пропуск в предложении, перевод предложения, аудирование, пары), сборка предложения из блоков, сборка слова из морфем, вопросы по грамматике, проверка (выбор ответа и ввод слова). В шапке — кнопка «Грамматика», в итоге — точность по этапам и список слов для повторения. В тренажёре есть отдельный режим «Слова в контексте».
- **Уровни:** пять уровней КАЗТЕСТ (A1–C1) и C2 как справочный — что умеет ученик, сколько слов нужно, как изучать, темы и грамматика уровня.
- **Тест уровня:** 20 вопросов, порог 70 %. Банк из 40–45 вопросов на уровень плюс словарные вопросы по темам уровня; варианты и порядок вопросов перемешиваются, показанные вопросы запоминаются, чтобы не повторяться.
- **Игры:** «Пары», «Скорость», «Собери слово», «Окончания», «Сортировка», «Найди слова», «Открой слово». Число раундов выбирается прямо в игре (например, 4–10 пар или 30–120 секунд), рекорд хранится отдельно для каждого варианта. Когда лимит достигнут, игра спрашивает, покинуть её или продолжить в бесконечном режиме: счёт растёт без ограничений, а рекорд бесконечного режима сохраняется отдельно.
- **Шпаргалки:** 20 листов по уровням — таблицы, списки и тренажёр «вставь пропуск».
- **Скрытые знаки препинания:** в сборке предложений точки и запятые не показаны среди блоков, их не нужно выбирать; после проверки они появляются в ответе. Переключается в настройках.
- **Подробные объяснения ошибок:** что не так, как правильно и почему, со ссылкой на раздел грамматики.
- **Словарь:** поиск по казахскому слову, переводу и примеру, фильтры по теме и статусу. Адрес с фильтрами можно сохранить в закладки.
- **Грамматика:** 28 разделов с таблицами и примерами, связанный с темами курса.
- **Прогресс:** интервальное повторение, серия дней, цель дня, следующий шаг (повторить слова, открыть урок, выбрать уровень), активность за 14 дней с линией цели, выученное по уровням и темам, прогноз повторений на неделю, слова с ошибками, результаты тестов и игр, экспорт и импорт прогресса в файл.
- **Оформление:** светлая, тёмная и системная темы, поддержка `prefers-reduced-motion`, управление с клавиатуры.

## Как хранится прогресс

Прогресс хранится в `localStorage` этого браузера — регистрация и сервер не нужны. Чтобы перенести прогресс на другое устройство или сохранить копию, откройте «Прогресс» → «Скачать прогресс», а на другом устройстве — «Загрузить прогресс». Сбросить прогресс можно там же, через подтверждение.

## Запуск локально

Нужен Node.js 22.12 или новее (`engines` в `package.json`: Vite 8 требует Node ≥ 22.12, а зависимость `cn@0.5.2` — ≥ 22).

```bash
npm install
npm run dev        # режим разработки
npm test           # запуск тестов
npm run typecheck  # проверка типов
npm run build      # проверка типов и сборка в dist/
npm run preview    # посмотреть собранную версию
```

## Публикация на GitHub Pages

Сайт работает на своём домене: **https://learn.qazaqstan.world** (GitHub Pages).

В репозитории лежит `.github/workflows/pages.yml`: при каждом push в `main` он проверяет типы, запускает тесты, собирает проект и только после этого публикует `dist/` (падение тестов останавливает деплой). Один раз включите публикацию: **Settings → Pages → Build and deployment → Source: GitHub Actions**, а свой домен укажите в **Settings → Pages → Custom domain**.

Каждый pull request и push в `main` также проверяет `.github/workflows/ci.yml`: `npm ci`, проверка типов, тесты и сборка.

## Данные

Весь материал лежит в `data/` и читается как обычные файлы:

- `data/course.json` — темы и параметры курса;
- `data/levels.json` — описание уровней;
- `data/words/<тема>.json` — слова с примерами и переводами (ru, en);
- `data/morph/<грамматика>.json`, `data/quiz/<грамматика>.json` — задания на морфемы и вопросы;
- `data/grammar/<раздел>.<язык>.md` — тексты грамматики;
- `data/leveltest/<уровень>.json` — банки вопросов теста уровня;
- `data/cheatsheets/` — шпаргалки и их индекс;
- `data/games/endings.json` — данные игры «Окончания»;
- `data/endings.json`, `data/stems.json` — словари окончаний и основ для объяснений.

Тексты интерфейса — в `src/i18n/`.

## Статические страницы

После `vite build` скрипт `scripts/build-seo.mjs` собирает из `data/` статические страницы разделов грамматики и шпаргалок на русском и английском: `/grammar/<id>/`, `/cheats/<id>/`, списки `/grammar/` и `/cheats/` и их английские версии под `/en/`. Там же генерируется `dist/sitemap.xml` с языковыми вариантами (`hreflang`). Страницы открываются без JavaScript и внешних запросов, стили — один общий `dist/seo.css`, ссылки относительные, поэтому сборка работает в подпапке. Тесты генератора — `scripts/build-seo.test.mjs`.

## Стек

React 19, TypeScript 7, Vite 8, Tailwind CSS 4, shadcn/ui (Radix), шрифт Onest (самохостинг). Маршрутизация по хэшу и относительные пути — сборка работает в любой подпапке.

## Важно

Казахские тексты, примеры и переводы подготовлены с помощью ИИ и не проверены носителем языка. Привязка тем и разделов грамматики к уровням — методическое решение проекта, а не официальная разметка КАЗТЕСТ; порог 70 % в тесте — тоже правило тренажёра. Озвучка слов и примеров — предзаписанные клипы (голос ИИ), поэтому кнопки работают в любом браузере; если клипов нет, остаётся запасной вариант — казахский голос браузера (`kk-KZ`), который есть не во всех браузерах.

---

## English

Kazakh language trainer as a single-page app: 2700 words with examples, sentence and morpheme building, a grammar reference, КАЗТЕСТ levels, level tests, games and cheat sheets. Russian and English interface. Frontend only — your progress is stored in the browser.

- Course: 27 topics × 4 lessons × 25 words (108 lessons, 2700 words).
- Lessons (59–68 tasks each): an intro with the plan, the words and the theory, then six stages — flashcards, words in context (fill the gap, sentence translation, listening, matching), sentence building from blocks, word building from morphemes, grammar questions, check (multiple choice and typing). A “Grammar” button in the header; the summary shows accuracy by stage and a list of words to review. Practice also has a separate “Words in context” mode.
- Levels: five КАЗТЕСТ levels (A1–C1) plus C2 for reference — what a learner can do, how many words are needed, how to study, topics and grammar of the level.
- Level test: 20 questions, 70 % pass mark, a bank of 40–45 questions per level plus vocabulary questions from the level's topics; options and question order are shuffled, shown questions are remembered so they do not repeat.
- Games: Pairs, Speed, Assemble the word, Endings, Sorting, Word search, Reveal the word. You pick the number of rounds in the game itself (for example, 4–10 pairs or 30–120 seconds), and the best score is stored separately for each option. When the limit is reached, the game asks whether to leave or continue in endless mode: the score keeps growing and the endless best is stored separately.
- Cheat sheets: 20 sheets by level — tables, lists and a fill-in-the-gap drill.
- Punctuation is hidden among the blocks until you check your answer (can be switched off in Settings).
- Detailed explanations for mistakes with a link to the relevant grammar section.
- Dictionary with search and filters, grammar reference with 28 sections, progress page with analytics (next step, 14-day activity with the daily goal, words by level and topic, review forecast, words with mistakes, test and game results) and export/import.
- Light, dark and system themes, reduced-motion support, keyboard navigation.

Run locally: `npm install`, `npm run dev`, `npm test`, `npm run build` (Node.js 22.12+).

The site is published at **https://learn.qazaqstan.world** (custom domain, GitHub Pages).

Deployment: the included GitHub Actions workflow runs the type check and tests, builds, and only then publishes `dist/` on every push to `main` (failing tests stop the deploy). Enable it once: **Settings → Pages → Build and deployment → Source: GitHub Actions**, and set the custom domain in **Settings → Pages → Custom domain**. Every pull request and push to `main` is also checked by `.github/workflows/ci.yml` (`npm ci`, type check, tests and build).

The build also generates static SEO pages for grammar sections and cheat sheets (`/grammar/<id>/`, `/cheats/<id>/`, `/grammar/`, `/cheats/` and their `/en/` versions) plus `dist/sitemap.xml`; see `scripts/build-seo.mjs`.

Note: Kazakh texts and translations were prepared with AI and have not been verified by a native speaker. Mapping topics and grammar sections to levels is a methodological decision of the project, not an official КАЗТЕСТ classification; the 70 % pass mark is a trainer rule as well. Word and example audio comes from pre-recorded clips (an AI voice), so the buttons work in any browser; if the clips are unavailable, the browser Kazakh voice (`kk-KZ`) is used as a fallback, and it is not available in every browser.