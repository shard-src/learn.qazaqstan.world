# AGENTS.md — точка входа для агентов

**Перед любой правкой интерфейса прочитай [DESIGN.md](DESIGN.md) и [SKILL.md](SKILL.md).** DESIGN.md — стандарты и токены, SKILL.md — процесс правки страницы и сдачи PR. README.md — продукт и данные.

## Проект
«Қазақ тілі» — бесплатный веб-тренажёр казахского языка (learn.qazaqstan.world): 2700 слов, 108 уроков, КАЗТЕСТ, тест уровня, игры, словарь, грамматика, шпаргалки, прогресс в `localStorage`, ru/en. React 19, TypeScript, Vite 8, Tailwind CSS 4, shadcn/ui (Radix), Onest. Без бэкенда.

## Команды (Node ≥ 22.12)
```bash
npm ci            # зависимости
npm run dev       # dev-сервер
npm run typecheck # tsc --noEmit
npm test          # vitest run (паритет ru/en, SEO-генератор)
npm run build     # tsc + vite build + scripts/build-seo.mjs → dist/
npx vite preview --port 4391 --strictPort
npm run visual-check -- --base http://localhost:4391/ --routes /,/levels,/progress   # без libnspr4 — см. SKILL.md
```

## Структура
- `src/pages/` — страницы-маршруты; `src/components/` — компоненты, `src/components/ui/` — примитивы shadcn/Radix.
- `src/index.css` — токены (`:root`, `.dark`, `@theme`) и классы (`.clay`, `.clay-primary`, `.option`, `.word-block`, `.flip`, `.prose`).
- `src/i18n/` — тексты ru/en; `src/lib/` — данные и прогресс; `data/` — учебный контент; `scripts/` — SEO и `visual-check.mjs`.
- `.visual-check/` — скриншоты и `report.json` (не коммитится).

## Ключевые правила
- Значения — только из токенов DESIGN.md; никаких hex/oklch и произвольных px в обход ролей.
- Мобильный 360 px первичен; тач-цели ≥ 44×44; один `h1` и одно главное действие на экран.
- Тексты — через `src/i18n/` в ru и en; `data/` и логику прогресса без задачи не менять; зависимости не добавлять.
- Системные файлы (`src/index.css`, `ui/*`, `AppShell.tsx`) — только по отдельной системной задаче.
- Перед PR: `typecheck`, `test`, `build` зелёные; `visual-check` (desktop/tablet/mobile, + 360 px и тёмная тема) без нарушений; артефакты не коммитить.
