# DESIGN.md — дизайн-система «Тренажёра казахского языка»

Единые стандарты интерфейса для learn.qazaqstan.world. Перед любой правкой страницы прочитай этот файл и [SKILL.md](SKILL.md) — процесс работы и чек-лист. Точка входа для агентов — [AGENTS.md](AGENTS.md). Все значения ниже существуют в коде: `src/index.css` (токены) и компоненты-эталоны из таблиц. Если значение не выведено из первоисточника, оно помечено **п.с.** — «практика системы»: согласовано с текущей вёрсткой и держится консервативно.

## 1. Продукт и аудитория

- **Что это.** Бесплатный веб-тренажёр казахского языка для взрослых: 2700 слов, 108 уроков (27 тем × 4), уровни КАЗТЕСТ A1–C1 (+ C2 справочно), тест уровня, игры, словарь, грамматика, шпаргалки, прогресс. Интерфейс ru/en, светлая/тёмная тема, прогресс в `localStorage`, без регистрации и сервера.
- **Аудитория.** Русско- и англоговорящие взрослые, которые учат язык сами: новички, живущие в Казахстане или за его пределами; готовящиеся к КАЗТЕСТ. Сессия короткая (5–15 минут), чаще всего с телефона одной рукой.
- **Устройства.** Основной трафик — телефоны 360–390 px; планшеты (768×1024) и десктоп (1440×900) — чтение грамматики, шпаргалок, разбор прогресса.
- **Бренд сохраняем.** Бирюзовый акцент, шрифт Onest, мягкие «глиняные» поверхности (`.clay`), объёмные кнопки (`.clay-primary`). Редизайн — про иерархию, пространство, согласованность и мобильную эргономику, а не про смену стиля.

## 2. Пять принципов дизайна

| № | Принцип | Что это значит на практике |
|---|---|---|
| 1 | **Одно главное действие** | На экране/в секции одна главная кнопка (`<Button>` → `.clay-primary`): «Продолжить урок», «Проверить», «Начать тренировку». Остальное — `outline`/`ghost`. |
| 2 | **Сначала мобильный 360 px** | Любая вёрстка проверяется на 360×740 и растёт вверх: 1 колонка, поля 16 px, тач-цели 44 px, нижняя панель вкладок. |
| 3 | **Воздух как структура** | Группы разделяются расстоянием (8/12/16/24/32 px), а не рамками. Чем важнее блок, тем больше пространства вокруг (Apple HIG, Fluent 2: «spacing and proximity»). |
| 4 | **Цвет — только роли** | Компонент берёт `bg-card`, `text-muted-foreground`, `border-input`, а не hex/oklch. Одна система в светлой и тёмной темах. |
| 5 | **Предсказуемость и спокойствие** | Состояния и движение единообразны; анимируются только `transform` и `opacity`; ошибка объясняет, что делать; `prefers-reduced-motion` уважается. |

## 3. Выбор системы и что берём из каждой

База — **Material Design 3**: адаптивная вёрстка, цветовые роли, размеры компонентов, тач-цели, состояния. Слой принципов — **Apple HIG**: ясность, иерархия, пустое пространство, одно главное действие, прогрессивное раскрытие. Для плотных данных (Прогресс, Уровни, таблицы грамматики и шпаргалок, Словарь) — **IBM Carbon** (таблицы, списки, плотность) и **Fluent 2** (шаг 4 px, состояния).

| Источник | Что берём | Что не берём |
|---|---|---|
| [Apple HIG · Layout](https://developer.apple.com/design/human-interface-guidelines/layout) и [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) | Адаптация через классы размера compact/regular; уважение safe area и полей; «keep functionality the same as size classes change»; готовность к смене размера текста; размер контрола по умолчанию 44×44 pt (iOS/iPadOS) и запас ~12 pt между контролами | Нативные паттерны iOS (tab bar, sheet-хром), динамические шрифты платформы |
| [Material 3 · Canonical layouts](https://m3.material.io/foundations/layout/canonical-layouts), [Breakpoints](https://m3.material.io/m3/pages/breakpoints) | Цветовые роли (primary/secondary/surface/error…), три канонические раскладки (feed, list-detail, supporting pane) и их конфигурации для compact/medium/expanded; пять брейкпоинтов и переход от одной панели к 2–3; supporting pane: основная область ≈ 2/3, вторичная — остаток; состояния и размеры компонентов; тач-цель ≥ 48×48 dp как ориентир (iOS — 44×44) | FAB, ripple, elevation-тонирование, крупные радиусы M3 — чужой характер |
| [Fluent 2 · Layout](https://fluent2.microsoft.design/layout) | Базовая единица **4 px**, «4x system»; шкала от 2 до 56 px (0, 2, 4, 6, 8, 10, 12, 16, 20, 24, 28, 32, 36, 40, 48, 52, 56); близость = связь, иерархия пустым пространством; поля/гаттеры/регионы | Токены и визуальный стиль Fluent |
| [Carbon · Spacing](https://carbondesignsystem.com/building-blocks/foundations/spacing/overview) | Шкала кратна 2, 4, 8: 2, 4, 8, 12, 16, 24, 32, 40, 48, 64, 80, 96, 160 px; spacing-токены для плотности таблиц и списков; равные интервалы между элементами группы (stacking) | Обязательную 2x-колоночную сетку и типографику Carbon |

**Брейкпоинты проекта — п.с.**, совпадают со значениями Tailwind по умолчанию (sm 640, md 768, lg 1024, xl 1280 px), чтобы не менять существующую вёрстку; шкала M3 (compact/medium/expanded/large/extra-large) используется как ориентир классов устройств: base ≈ compact, sm/md ≈ medium, lg ≈ expanded, xl ≈ large.

## 4. Типографика

Шрифт: **Onest Variable** (самохостинг, `@fontsource-variable/onest` в `src/main.tsx`), `--font-sans`; моноширинный — `--font-mono` (код в грамматике). Числа в счётчиках — класс `.num` (`tabular-nums`). Казахский текст — `.kk` (без курсива, 600). **п.с.**

| Токен | Размер / интерлиньяж / начертание / трекинг | Класс | Где применять |
|---|---|---|---|
| `--text-display` | 36 px / 1.1 / 600 / −0.02em | `text-display` | Заголовок-герой главной (`h1`), крупное казахское слово в шпаргалках; не больше одного на экран |
| `--text-title` | 24 px / 1.2 / 600 / −0.015em | `text-title` | `h1` страницы, самостоятельный `h2` раздела, значение кольца прогресса |
| `--text-heading` | 18 px / 1.3 / 600 / 0 | `text-heading` | `h2` внутри карточки, заголовок группы, значение плитки на десктопе, заголовок диалога и шторки (`DialogTitle`, `SheetTitle`) |
| `--text-body` | 16 px / 1.5 / 400 / 0 | `text-body` (и базовый `body`) | Основной текст, поля ввода, формулировки заданий, варианты ответа |
| `--text-label` | 14 px / 1.4 / 500 / 0 | `text-label` | Подписи полей, пункты навигации, вторичные кнопки |
| `--text-caption` | 13 px / 1.4 / 400 / 0 | `text-caption` | Подписи под числами, лиды-подсказки, метаданные, бейджи |
| `--text-micro` | 12 px / 1.35 / вес наследуется / 0 | `text-micro` | Подписи нижней панели вкладок, оси и метки графиков (Прогресс), служебные метки; минимальный кегль системы. Начертание не задаёт — берётся из контекста (`font-medium`, `font-semibold` или базовый 400) |

`cn()` в `src/lib/utils.ts` через `extendTailwindMerge` знает кегли шкалы (`text-display` … `text-micro`) как группу `font-size`: рядом с `text-primary`/`text-muted-foreground` размер больше не теряется.

Правила: не больше одного `h1` на страницу; уровни заголовков не пропускать; длинные строки — `h1/h2/h3` с `text-wrap: balance` (в базе), абзацы — `text-wrap: pretty`; ширина читаемого текста — `.prose` 72ch (исключение — статья «Грамматики»: текст, таблицы и заметки на всю ширину карточки, см. раздел 7), лиды — `max-w-[70ch]`; `text-sm`, `text-xs`, `text-lg` — унаследованные размеры: в новых правках не использовать, заменять на токены шкалы (см. раздел 13).

## 5. Цвет

Примитивы (`--n-*`, `--a-*`, `--ok-*`, `--bad-*`, `--warn-*`, `--g-*` в OKLCH) лежат в первом `:root` файла `src/index.css`. **Компоненты обращаются только к ролям** — они определены в `:root` (светлая тема) и `.dark` (тёмная, класс на `<html>`), мост в Tailwind — `@theme inline { --color-* }`. Тёмная тема — не инверсия: свой фон, свои акценты, без чистого чёрного.

| Роль | Токен (Tailwind) | Светлая | Тёмная | Назначение |
|---|---|---|---|---|
| Фон страницы | `--background` / `bg-background` | `oklch(0.975 0.004 240)` | `oklch(0.17 0.016 245)` | `body`, шапка и нижняя панель (с прозрачностью) |
| Основной текст | `--foreground` / `text-foreground` | `oklch(0.225 0.02 245)` | `oklch(0.95 0.006 240)` | Заголовки, значения, основной текст |
| Карточка | `--card` / `--card-foreground` | `oklch(0.995 0.002 240)` / foreground | `oklch(0.225 0.02 245)` / foreground | `.clay`, плитки, инпуты, `.word-block` |
| Всплывающие слои | `--popover` / `--popover-foreground` | `oklch(0.995 0.002 240)` / foreground | `oklch(0.255 0.02 245)` / foreground | `SelectContent`, меню |
| Акцент | `--primary` / `bg-primary`, `text-primary` | `oklch(0.495 0.08 205)` | `oklch(0.7 0.11 205)` | Главная кнопка, активная вкладка, ссылки, focus |
| Текст на акценте | `--primary-foreground` | `oklch(0.995 0.002 240)` | `oklch(0.17 0.016 245)` | Подпись главной кнопки |
| Грань объёмной кнопки | `--primary-top`, `--primary-deep`, `--primary-highlight` | `oklch(0.54 0.088 205)`, `oklch(0.36 0.058 205)`, `oklch(1 0 0 / 0.28)` | `oklch(0.78 0.095 205)`, `oklch(0.45 0.072 205)`, `oklch(1 0 0 / 0.22)` | `.clay-primary`: градиент, нижняя грань, блик |
| Вторичная поверхность | `--secondary` / `--secondary-foreground` | `oklch(0.95 0.006 240)` / `oklch(0.3 0.022 245)` | `oklch(0.3 0.022 245)` / `oklch(0.95 0.006 240)` | Выбранный сегмент, вложенные блоки |
| Приглушённый фон | `--muted` / `bg-muted` | `oklch(0.95 0.006 240)` | `oklch(0.3 0.022 245)` | Шапки таблиц, `code`, заглушки |
| Второстепенный текст | `--muted-foreground` / `text-muted-foreground` | `oklch(0.45 0.02 240)` | `oklch(0.69 0.016 240)` | Лиды, подписи, placeholder, неактивные вкладки |
| Мягкий акцент | `--accent` / `--accent-foreground` | `oklch(0.97 0.02 205)` / `oklch(0.36 0.058 205)` | `oklch(0.28 0.045 205)` / `oklch(0.86 0.07 205)` | Hover/active пунктов, выбранный вариант, цитата |
| Опасность | `--destructive` / `--destructive-foreground` | `oklch(0.5 0.185 25)` / `oklch(0.995 0.002 240)` | `oklch(0.72 0.16 25)` / `oklch(0.17 0.016 245)` | Ошибки, кнопка подтверждения сброса |
| Подложка ошибки | `--danger-soft` / `bg-danger-soft` | `oklch(0.945 0.025 25)` | `oklch(0.3 0.07 25)` | Неверный ответ `.option[data-state=wrong]` |
| Успех | `--success` / `--success-soft` | `oklch(0.45 0.11 150)` / `oklch(0.94 0.04 150)` | `oklch(0.8 0.12 150)` / `oklch(0.3 0.06 150)` | Верный ответ, прогресс |
| Внимание | `--warning` / `--warning-soft` | `oklch(0.53 0.14 55)` / `oklch(0.955 0.035 75)` | `oklch(0.82 0.12 75)` / `oklch(0.32 0.06 60)` | Слова к повторению, низкая точность; текст на `warning-soft` — 4.84:1 в светлой теме |
| Достижения | `--gold` / `--gold-soft` | `oklch(0.5 0.1 72)` / `oklch(0.95 0.05 85)` | `oklch(0.86 0.12 85)` / `oklch(0.32 0.06 80)` | Серия, XP, награды — и только они |
| Граница | `--border` / `border-border` | `oklch(0.855 0.011 240)` | `oklch(0.345 0.022 245)` | Декоративные разделители и обводки (контраст < 3:1) |
| Граница полей | `--input` / `border-input` | `oklch(0.58 0.018 240)` | `oklch(0.58 0.018 240)` | Рамки инпутов, outline-кнопок (в обеих темах), `.option`, `.word-block` (≥ 3:1) |
| Фокус | `--ring` / `outline-ring` | `oklch(0.495 0.08 205)` | `oklch(0.7 0.11 205)` | Контур `:focus-visible` 2 px |
| Утопленная поверхность | `--surface-sunken` / `bg-sunken` | `oklch(0.95 0.006 240)` | `oklch(0.17 0.016 245)` | Чётные строки таблиц `.prose` |
| Блик и тени | `--highlight`, `--shade`, `--shadow-color` | `oklch(1 0 0 / 0.7)`, `oklch(0.5 0.02 240 / 0.05)`, `oklch(0.25 0.03 245 / 0.1)` | `oklch(1 0 0 / 0.06)`, `oklch(0 0 0 / 0.25)`, `oklch(0 0 0 / 0.4)` | Объём `.clay*`, все тени |
| Затемнение подложки | `--scrim` | `oklch(0.2 0.02 245 / 0.45)` | `oklch(0.05 0 0 / 0.6)` | Фон `Dialog` и `Sheet` |

### Контраст (WCAG 2.x, посчитан из OKLCH; норма — ≥ 4.5:1 для обычного текста, ≥ 3:1 для крупного и элементов управления)

| Пара «текст → фон» | Светлая | Тёмная | | Пара «текст → фон» | Светлая | Тёмная |
|---|---|---|---|---|---|---|
| `foreground` → `background` | 15.9 | 16.5 | | `primary-foreground` → `primary` | 5.8 | 7.5 |
| `foreground` → `card` | 16.8 | 14.8 | | `primary` → `background` (ссылки) | 5.5 | 7.5 |
| `muted-foreground` → `background` | 6.9 | 6.9 | | `primary` → `card` / `accent` | 5.8 / 5.5 | 6.7 / 5.6 |
| `muted-foreground` → `card` | 7.3 | 6.2 | | `destructive` → `card` / `danger-soft` | 6.5 / 5.6 | 6.4 / 5.3 |
| `muted-foreground` → `muted`/`secondary` | 6.4 | 4.9 | | `success` → `success-soft` | 6.0 | 7.5 |
| `muted-foreground` → `accent` | 6.8 | 5.2 | | `gold` → `gold-soft` | 5.3 | 8.3 |
| `secondary-foreground` → `secondary` | 11.8 | 11.8 | | `warning` → `warning-soft` / `card` / `background` | 4.8 / 5.5 / 5.2 | 7.3 / 9.6 / 10.8 |
| `accent-foreground` → `accent` | 9.8 | 9.6 | | `input` → `card` / `background` (3:1) | 4.2 / 4.0 | 4.0 / 4.5 |

Правило: новые пары «текст на фоне» вводить только из этой таблицы. `warning` (`--warn-700: oklch(0.53 0.14 55)`) проверен на `warning-soft`, `card` и `background` — все пары ≥ 4.5:1 в обеих темах. `border` — декоративный (1.5:1), для границ интерактивных элементов только `--input`.

## 6. Отступы

Шкала с шагом **4 px**, половинный шаг 2 px — только для плотных пар «иконка + текст» (Carbon: шкала кратна 2, 4, 8; Fluent 2: базовая единица 4 px). Токены `--space-*` в `src/index.css` (блок 1b) и те же шаги в Tailwind (`p-1`…`p-24`, `gap-*`, `m-*`) через `--spacing: 0.25rem`. **п.с.** — назначения ниже.

| Токен | px (rem) | Tailwind | Назначение |
|---|---|---|---|
| `--space-half` | 2 (0.125) | `*-0.5` | Зазор в плотной паре иконка+текст, бейджи |
| `--space-1` | 4 (0.25) | `*-1` | Минимальный шаг: между иконкой и текстом в навигации |
| `--space-2` | 8 (0.5) | `*-2` | Между связанными элементами: label и полем, кнопками в ряд |
| `--space-3` | 12 (0.75) | `*-3` | Гаттер мобильной сетки; между плитками и чипами |
| `--space-4` | 16 (1) | `*-4` | Поля экрана на мобильном (< 640), padding карточек `p-4`, стек полей формы |
| `--space-5` | 20 (1.25) | `*-5` | Карточка `p-5` (плотные секции) |
| `--space-6` | 24 (1.5) | `*-6` | Поля экрана от 640 px, карточка `p-6`, стек страницы `gap-6` |
| `--space-8` | 32 (2) | `*-8` | Стек крупной страницы `gap-8`, hero-карточка `p-8` |
| `--space-10` | 40 (2.5) | `*-10` | Крупные разрывы между независимыми блоками |
| `--space-12` | 48 (3) | `*-12` | Нижний отступ `main` на десктопе (`md:pb-12`), пустые состояния |
| `--space-16` | 64 (4) | `*-16` | Резерв для крупных экранов |
| `--space-20` / `--space-24` | 80 / 96 (5 / 6) | `*-20` / `*-24` | Резерв; `pb-24` — место под нижнюю панель на мобильном |

Правила: внутри компонента 2/4/8/12; между компонентами в карточке 8/12/16; между секциями страницы 24 (`gap-6`) или 32 (`gap-8`) — на одной странице одно значение; произвольные значения (`p-[13px]`) запрещены, кроме `env(safe-area-inset-*)`, `dvh` и расчётов на их основе.

## 7. Сетка, контейнеры, брейкпоинты

Контейнер — `--content-max: 72rem` (1152 px; `max-w-content` или текущий `max-w-6xl`), центрируется. Поля — `--gutter`: 16 px до 640 px, 24 px от 640 px. `main`: `pt-6` (24 px), нижний отступ `6rem + env(safe-area-inset-bottom)` до 768 px (над нижней панелью) и `pb-12` (48 px) от 768 px. Брейкпоинты — `--breakpoint-sm/md/lg/xl` = 40/48/64/80 rem в `@theme` (Tailwind встраивает их в `@media`, отдельных CSS-переменных в сборке нет). Сетка и поведение — **п.с.**

| Брейкпоинт | Ширина | Tailwind | Поля | Колонки / гаттер | Поведение раскладки |
|---|---|---|---|---|---|
| base (compact) | < 640 (минимум 360) | — | 16 | 1 колонка (плитки 2–3) / 12 | Шапка 64 px: знак, статистика, язык, тема. Нижняя панель: 5 вкладок (56 px + safe area). Стек страницы 24. Все действия — в одну колонку |
| sm (medium) | 640–767 | `sm:` | 24 | 2 колонки / 16 | Карточки и плитки 2 в ряд, `p-6`; навигация ещё нижняя |
| md | 768–1023 | `md:` | 24 | 2–3 колонки / 16–24 | В шапке появляется горизонтальная навигация (иконки); нижняя панель скрывается; `main` `pb-12`; hero-карточки `md:grid-cols-[auto_1fr]` |
| lg (expanded) | 1024–1279 | `lg:` | 24 | 3 колонки / 24 | Боковые колонки-списки (например, Уровни: `15rem + 1fr`); сетки 3–4 колонки |
| xl (large) | ≥ 1280 | `xl:` | 24 | 3–4 колонки / 24 | В навигации шапки появляются текстовые подписи; контейнер остаётся 1152 px, текст не растягивается (`.prose` 72ch, лиды 70ch); исключение — статья «Грамматики»: текст, таблицы и заметки на всю ширину карточки (решение ПМ по просьбе пользователя) |

## 8. Скругления

| Токен | Значение | Класс | Где применять |
|---|---|---|---|
| — (Tailwind) | 2 px | `rounded-xs` | Вне шкалы; в компонентах не используется, для новых элементов не применять |
| `--radius-sm` | 8 px | `rounded-sm` | Сегмент переключателя языка, `SelectItem`, `code` |
| `--radius-md` | 12 px | `rounded-md` | Кнопки, поля ввода, селекты, пункты навигации, `.option`, `.word-block` |
| `--radius-lg` | 16 px | `rounded-lg` | Dialog, крупные блоки, обёртки таблиц |
| `--radius-xl` | 16 px | `rounded-xl` | «Глиняная» поверхность `.clay` (синоним `lg`, оставлен для совместимости) |
| — | 9999 px | `rounded-full` | Чипы, бейджи, пилюли шапки, переключатели, кольца, полосы прогресса |

## 9. Тени и высота

Все тени строятся из `--shadow-color` (разный в темах). Объём «глины» добавляют внутренние `--highlight` (блик сверху) и `--shade` (тень снизу).

| Уровень | Токен / класс | Где |
|---|---|---|
| 0 — плоско | без тени, `border-border` | Разделители, ячейки таблиц, фон страницы |
| 1 — карточка | `.clay`: `--shadow-sm` + inset highlight/shade | Карточки, плитки, `.clay`-секции |
| 2 — приподнятая карточка | `.clay-raised`: `--shadow-md` + inset | Hero-карточка главной и Прогресса, стартовая карточка |
| 3 — выпадающий слой | `--shadow-md` (`shadow-md`) | `SelectContent`, тост достижений |
| 4 — модальный слой | `--shadow-lg` (`shadow-lg`) | `DialogContent`, `SheetContent` |
| — лёгкая тень | `--shadow-xs`, `--shadow-2xs` | Outline-кнопки, инпуты, `.option`, `.word-block` |
| — резерв | `--shadow-xl` | Не используется; оставлен для будущих слоёв |
| — подложка | `--scrim` | `DialogOverlay`, `SheetOverlay` |

Правило: тень — признак слоя, а не украшение. Вложенные карточки не используются (вложенность — фон `bg-muted` или разделитель).

## 10. Размеры компонентов

| Токен | Значение | Утилита | Компонент / где применяется |
|---|---|---|---|
| `--size-touch` | 44 px | `min-h-touch`, `size-touch` | Минимальная тач-цель (iOS 44×44 pt; M3 ориентир 48 dp). В `@media (pointer: coarse)` — `min-height` для button/a/[role]/input/select и `min-width` для иконочных кнопок; селекторы исключают элементы с `data-touch="exempt"` |
| `--size-control-sm` | 36 px | `h-control-sm` | Компактная кнопка на десктопе (`Button size="sm"` → `h-9`); на сенсорных поднимается до 44 |
| `--size-control` | 40 px | `h-control` | Стандартная кнопка (`Button` default), поле ввода (`Input`), селект (`SelectTrigger` default) |
| `--size-control-lg` | 44 px | `h-control-lg` | Крупная кнопка (`Button size="lg"` → `h-11 min-h-11`): не меньше 44 px на всех устройствах |
| `--size-option` | 52 px | `min-h-option` | Вариант ответа `.option` (`min-height`), padding 12×16, радиус 12 |
| `--size-word-block` | 44 px | `min-h-word-block` | Блок-слово `.word-block` (`min-height`), padding 8×14, кегль 17, радиус 12 |
| `--size-header` | 64 px | `h-header` (`min-h-header`) | Шапка (`h-16`), sticky сверху |
| `--size-bottom-nav` | 56 px | `h-bottom-nav`, `min-h-bottom-nav` | Строка нижней панели вкладок без safe-area (`min-h-14`); + `env(safe-area-inset-bottom)` |
| `--size-row` | 48 px | `min-h-row` | Строка списка/навигации (пункты шторки «Ещё», меню) |
| `--size-row-compact` | 40 px | `min-h-row-compact` | Плотная строка таблиц и списков на десктопе (Carbon-плотность) |
| `--size-chip` | 32 px | `min-h-chip` | Чип/пилюля в шапке и фильтрах на десктопе; на сенсорных — 44 (`--size-touch`) |

Иконки: 16 px (`size-4`) в кнопках и навигации десктопа, 20 px (`size-5`) в нижней панели и списках, 24 px (`size-6`) в шапках листов шпаргалок и крупных блоках (`Cheatsheets.tsx:171`). Кнопки (`ui/button.tsx`): `sm` 36 (`h-9`), `default` 40 (`h-control`), `lg` 44 (`h-11 min-h-11`; `h-auto` у вызывающего кода не отменяет минимум), `icon` 36 (`size-9`); `xs`/`icon-xs` — служебные, не для основных действий. На `pointer: coarse` любая кнопка без `data-touch="exempt"` получает ≥ 44 px.

`Switch` (`ui/switch.tsx`): зона нажатия 44×44 px (`size-11`) на всех устройствах, внутри визуальная дорожка 40×24 px (`h-6 w-10`), у `size="sm"` — 28×16 px. `SelectItem` (`ui/select.tsx`): `min-h-9` (36 px) на десктопе и `pointer-coarse:min-h-touch` (44 px) на сенсорных. `SelectTrigger` по умолчанию — `h-control` (40 px), `size="sm"` — `h-control-sm` (36 px).

## 11. Движение

| Токен | Значение | Где |
|---|---|---|
| `--dur-fast` | 150 ms | Отклик на нажатие: `.clay-primary`, `.option`, `.word-block` (сдвиг на 1 px) |
| `--dur-base` | 200 ms | Стандартные переходы: `.punct`, смена состояний, появление точек; закрытие шторки и диалога, анимация overlay и `SelectContent` |
| `--dur-slow` | 300 ms | Крупное движение: переворот карточки `.flip-inner` (300 ms), появление панелей `.rise`, открытие шторки |
| `--ease-out` | `cubic-bezier(0.2, 0, 0, 1)` | Всё движение по умолчанию (UI-кривая) |
| `--ease-spring` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | Только награды/достижения; не для навигации |

Правила: анимируются только `transform` и `opacity` (никогда `width/height/top/left`, не `transition-all`); hover — подъём на 1 px, active — вдавливание на 1 px; длительность не больше `--dur-slow` (300 ms); при `prefers-reduced-motion: reduce` все анимации и переходы — 0.01 ms, `scroll-behavior: auto` (реализовано в `src/index.css`, раздел 6; JS-анимации `Ring`/`useLoop` тоже учитывают настройку).

## 12. Доступность

- **Фокус.** `:focus-visible` — `outline: var(--focus-width) solid var(--ring)` (2 px) с `outline-offset: var(--focus-offset)` (2 px); `--focus-width` / `--focus-offset` — в блоке 1b `:root`, правило — в `@layer base`. Снимать фокус без видимой замены запрещено.
- **Тач-цели.** Минимум 44×44 px (`--size-touch`): `Switch` держит зону 44×44 px на всех устройствах; на `pointer: coarse` минимум гарантируется глобальным правилом (`src/index.css`, раздел 5); между контролами ≥ 8 px (`gap-2`/`gap-3`; Apple рекомендует ~12 pt запаса). Инлайновые ссылки внутри текста — исключение (WCAG 2.5.8).
- **Исключение `data-touch="exempt"`.** Атрибут на элементе выводит его из-под глобального `min-height`/`min-width` 44 px и из проверки тач-целей `visual-check`. Ставят только осознанно: инлайновая ссылка в тексте, контрол со своей зоной нажатия ≥ 44×44 px (обёртка/метка) или компромисс, где WCAG 2.5.8 (≥ 24×24) выполняется, — например, переключатели языка RU/EN 32×44 px в шапке ради 360 px. Компоненту `Switch` атрибут не нужен: его зона нажатия 44×44 px задана внутри. Тест-стражи — `AppShell.test.ts`.
- **Контраст.** Текст ≥ 4.5:1, крупный текст (≥ 24 px или ≥ 18.66 px bold) ≥ 3:1, границы полей и фокус ≥ 3:1 — см. таблицу раздела 5.
- **Кегль.** Ниже 12 px текста нет: `text-micro` (12 px / 1.35) — подписи нижней навигации, оси и метки графиков, служебные метки; смысловой текст — не меньше 13 px (`text-caption`).
- **Семантика.** Один `h1` на страницу; ориентиры `header`/`nav`/`main`; `aria-current="page"` у активного пункта; ссылка «к содержимому» (skip-link в `AppShell`); `role="status"`/`aria-live="polite"` для неблокирующих сообщений; у иконочных кнопок `aria-label`; модальные окна — Radix `Dialog`/`Sheet` с `Title`.
- **Клавиатура и масштаб.** Все действия достижимы с клавиатуры; `viewport-fit=cover` и `text-size-adjust: 100%`; размеры в rem, чтобы интерфейс следовал системному кеглю.
- **Язык.** `<html lang>` переключается вместе с языком интерфейса (ru/en); казахские фрагменты — с классом `.kk`.

## 13. Паттерны компонентов

Эталоны — существующие страницы и компоненты; новый код повторяет их структуру и заменяет только значения на токены.

| Паттерн | Анатомия и правила | Эталон в коде |
|---|---|---|
| Каркас страницы | `main#main`: контейнер `max-w-6xl`, `px-4 sm:px-6`, `pt-6`, `pb-24 md:pb-12`; контент — `div.flex.flex-col.gap-6` (24) или `gap-8` (32) | `AppShell.tsx:227`, `Dictionary.tsx:143` |
| Заголовок страницы | `<header>`: `h1.text-title` + лид `p.mt-1.text-muted-foreground` (до 70ch); действие — `Button variant="outline"` справа (на мобильном переносится под заголовок) | `Dictionary.tsx:144`, `Progress.tsx:295` |
| Заголовок раздела | `h2.text-heading` внутри карточки; самостоятельный раздел — `h2.text-title` у `<section aria-labelledby>` | `Course.tsx:199`, `Progress.tsx:348` |
| Карточка | `section.clay.p-4.sm:p-6` (16 → 24); hero — `.clay.clay-raised.p-6.md:p-8`; вложенных карточек нет | `Dictionary.tsx:152`, `Course.tsx:139` |
| Плитка показателя | `StatTile`: `.clay px-2.5 py-3 sm:px-4`, значение `text-heading sm:text-title` + `.num`, подпись `text-caption text-muted-foreground`; сетка `grid-cols-2 lg:grid-cols-4` или `grid-cols-3` | `StatTile.tsx:7` |
| Кнопка: главная | `<Button>` (default) → `.clay-primary`, радиус 12, на сенсорных ≥ 44 px; одна на экран/секцию; текст — глагол результата | `ui/button.tsx:11`, `Course.tsx:178` |
| Кнопка: вторичная / третичная | `variant="outline"` — обычное второе действие, граница `border-input` в обеих темах (ручной `border-input` в разметке не нужен); `variant="ghost"` — в плотных рядах и шапке; `variant="link"` — ссылка внутри текста; `variant="destructive"` — только подтверждение необратимого | `Progress.tsx:300`, `ExplainPanel.tsx:100` |
| Иконка-кнопка | `Button size="icon"` или `button.size-11` с иконкой 16–20 px, обязательный `aria-label`, на сенсорных 44×44 | `AppShell.tsx:214` (переключатель темы) |
| Пустое состояние | `.clay p-6`: `h2.text-heading` + `p.text-muted-foreground` с объяснением + одно действие `Button` | `Dictionary.tsx:290` |
| Загрузка | `div[role="status"]` + `sr-only` «Загрузка» + `<Skeleton>` (`animate-pulse rounded-md bg-accent`); только для первой загрузки данных | `Levels.tsx:39` |
| Ошибка | Встроенная: `.clay p-6`, `h2.text-title` «Ошибка», `common.errorHint`, `Button` «Повторить». Падение: `ErrorBoundary` — `role="alert"`, центр экрана, перезагрузка / скачать прогресс / сброс через `Dialog` | `Levels.tsx:44`, `ErrorBoundary.tsx:37` |
| Тост | `AchievementsToast`: `fixed` под шапкой (`top = высота шапки + 16`), `right-4 left-4 sm:left-auto sm:max-w-xs`, `.clay rounded-xl p-3 shadow-md`, `role="status" aria-live="polite"`, 5000 мс, `pointer-events-none`, фокус не забирает | `AchievementsToast.tsx:61` |
| Диалог | Radix `Dialog`: центр, `max-w-lg` (512 px), `p-6`, `rounded-lg` (16), `gap-4`, overlay `--scrim`, крестик с `aria-label`; заголовок `DialogTitle` (`text-heading`, 18 px) обязателен; анимация `--dur-base` (200 ms); действия: отмена `outline` + подтверждение `destructive` | `ui/dialog.tsx:61`, `ErrorBoundary.tsx:48` |
| Нижняя шторка | `Sheet side="bottom"`: `max-h-[80dvh]`, прокрутка внутри, `pb-[env(safe-area-inset-bottom)]`, строки `min-h-12` (48), `SheetTitle` (`text-heading`, 18 px) + описание (можно `sr-only`); открытие `--dur-slow` (300 ms), закрытие `--dur-base` (200 ms); для «Ещё» и листа грамматики | `AppShell.tsx:287`, `GrammarSheet.tsx` |
| Таблица | Обёртка `overflow-x-auto rounded-lg border`, `table.w-full.border-collapse.text-sm`; в markdown — `.prose .table-wrap`; ячейки 8×12, нижняя граница `--border`, `overflow-wrap: anywhere`, `th` — `bg-muted font-semibold`, чётные строки — `bg-sunken`; числа — `.num` по правому краю; на ≤ 480 px кегль 13.6 px | `Cheatsheets.tsx:310`, `index.css` `.prose table` |
| Форма | `Label` (14/500) → контрол `h-control` (40; на сенсорных 44) → подсказка `text-caption text-muted-foreground`; ошибка — `text-caption text-destructive` + `aria-invalid`; между label и полем 8, между полями 16; 1 колонка на мобильном, 2 с `md`; одна главная кнопка отправки | `Dictionary.tsx:152`, `Practice.tsx:42` |
| Навигация | Шапка: sticky 64 px, `bg-background/85 backdrop-blur-md`; с `md` — горизонтальная навигация-иконки, с `xl` — с подписями; до `md` — нижняя панель: 5 вкладок, `min-h-14` + safe-area, активная — `text-primary` и полоска 32×2 сверху | `AppShell.tsx:170`, `AppShell.tsx:234` |

### Известные отклонения текущей вёрстки (не норма; исправлять в фазах редизайна, не копировать)

| Что | Где | Чем заменить по системе |
|---|---|---|
| Унаследованные кегли `text-sm`/`text-xs`/`text-lg` | `Cheatsheets`, `Course`, `Session`, `GamePlay`, `LevelTest`, `Dictionary`, `Practice` и др. | `text-label`, `text-caption`, `text-heading`, `text-micro` |
| Поля и селекты вручную дублируют `h-10` (40 px) | `Dictionary.tsx`, `GrammarList.tsx` | `h-control` (то же значение, но из компонента) |
| Переключатели языка RU/EN в шапке — 32×44 px (ширина < 44) | `AppShell.tsx` (`LangSwitch`), помечены `data-touch="exempt"` | компромисс ради шапки на 360 px; WCAG 2.5.8 (24×24) выполняется, `visual-check` элемент пропускает |
| Название приложения в шапке видно только на 1024–1279 px | `AppShell.tsx:183` | показывать на `lg` и шире либо только на `xl` вместе с подписями |
| `--radius-xl` дублирует `--radius-lg` (16 px) | `src/index.css` | оставить алиас до миграции `.clay` |

## 14. Можно / нельзя

| Можно | Нельзя |
|---|---|
| Брать цвет из роли: `bg-card`, `text-muted-foreground`, `border-input` | Хардкодить hex/oklch/`text-[#…]`/`bg-white`/`text-black` в компонентах |
| Отступы из шкалы 4 px: `gap-3`, `p-4 sm:p-6`, `mt-1` | Произвольные `p-[13px]`, `mt-[18px]` (кроме `env(safe-area-inset-*)` и `dvh`) |
| Одна главная `Button` на экран/секцию; остальные `outline`/`ghost` | Две `.clay-primary` рядом; `destructive` для обычного действия |
| `h1.text-title` (или `text-display` в герое) один на страницу | Второй `h1`, заголовок через `div`, пропуск уровня `h1 → h3` |
| Подпись `text-caption text-muted-foreground`; метки — `text-micro` (12 px) | Текст мельче 12 px; смысловой текст мельче 13 px (`text-caption`) |
| Тач-цель ≥ 44 px: `min-h-touch`, `size-11`; иконочная кнопка с `aria-label`; `data-touch="exempt"` — только для инлайновой ссылки или готовой зоны нажатия ≥ 44 px | Иконочная кнопка без подписи для скринридера или меньше 44 px на сенсорном; `data-touch="exempt"` на обычной кнопке ради «зелёного» `visual-check` |
| В flex/grid: `min-w-0`, `break-words`, `overflow-wrap: anywhere` для казахских слов и переводов | `whitespace-nowrap` на пользовательском тексте и заголовках |
| Анимация `transform`/`opacity` с `--dur-fast/base/slow` | Анимация `width`/`height`/`top`/`left`, `transition-all`, длительность > 300 мс |
| Состояние фокуса из базы (`:focus-visible`, `outline-ring`, 2 px) | `outline-none`/`outline-hidden` без видимой замены |
| Проверять светлую и тёмную темы парой; контраст ≥ 4.5:1 | `dark:text-gray-*` и прочие обходные цвета вне токенов |
| Тексты через `src/i18n/` на ru и en одновременно | Русская строка в JSX, правка только одного языка, правка `data/` |

## 15. Токен → где реализован в коде

| Группа | Токены | Реализация |
|---|---|---|
| Шрифт | `--font-sans`, `--font-mono` | `src/index.css` → `@theme inline` (`font-sans`, `font-mono`); Onest импортируется в `src/main.tsx:1` |
| Типографика | `--text-display`, `--text-title`, `--text-heading`, `--text-body`, `--text-label`, `--text-caption`, `--text-micro` | `src/index.css` → `@theme` (блок «3. Мост в Tailwind»); классы `text-display` … `text-micro`; базовый `body` 16/1.5 — `@layer base` |
| Цвета-роли | `--background` … `--scrim` (роли из таблицы раздела 5) | `src/index.css` → `:root` (светлая), `.dark` (тёмная); мост `@theme inline` → `--color-*` (`bg-background`, `text-foreground`, `bg-card`, `bg-sunken`, `border-input`, `outline-ring` …) |
| Примитивы | `--n-*`, `--a-*`, `--ok-*`, `--bad-*`, `--warn-*`, `--g-*` | `src/index.css` → первый `:root` (блок «1. Примитивы»); компоненты используют только роли |
| Отступы | `--space-half`, `--space-1` … `--space-24` | `src/index.css` → `:root` (блок «1b»); утилиты `p-1`…`p-24`, `m-*`, `gap-*` — из `@theme --spacing: 0.25rem` |
| Размеры компонентов | `--size-touch`, `--size-control-sm`, `--size-control`, `--size-control-lg`, `--size-option`, `--size-word-block`, `--size-header`, `--size-bottom-nav`, `--size-row`, `--size-row-compact`, `--size-chip` | `src/index.css` → `:root` (блок «1b»); утилиты `min-h-touch`, `size-touch`, `h-control`, `h-control-lg`, `min-h-row`, `min-h-option`, `h-bottom-nav`, `min-h-chip` … — через `@theme inline --spacing-*`; переменные используются в `.option`, `.word-block`, `@media (pointer: coarse)`; `Button`/`Input`/`SelectTrigger` default — `h-control`, `Switch` — `size-11`, `SelectItem` — `min-h-9` + `pointer-coarse:min-h-touch` |
| Контейнер | `--content-max` (72rem) | `src/index.css` → `:root` (блок «1b»); `max-w-content` через `--container-content`; текущие страницы — `max-w-6xl` в `AppShell.tsx` (72rem) |
| Поля | `--gutter` (16 → 24 px) | `src/index.css` → `:root` и `@media (min-width: 40rem)`; в вёрстке — `px-4 sm:px-6` |
| Брейкпоинты | `--breakpoint-sm/md/lg/xl` = 40/48/64/80 rem | `src/index.css` → `@theme`; утилиты `sm:`, `md:`, `lg:`, `xl:` (значения встраиваются в `@media`) |
| Скругления | `--radius-sm` 8, `--radius-md` 12, `--radius-lg` 16, `--radius-xl` 16 | `src/index.css` → `@theme inline` (`rounded-sm/md/lg/xl`); `rounded-xs` (2 px) и `rounded-full` — из Tailwind |
| Тени и высота | `--shadow-2xs` … `--shadow-xl`, `--shadow-color`, `--highlight`, `--shade` | `src/index.css` → `@theme inline` (тени) и `:root`/`.dark` (цвета); классы `.clay`, `.clay-raised`, `.clay-primary` — `@layer components` |
| Затемнение | `--scrim` | `src/index.css` → `:root`/`.dark`; `ui/dialog.tsx`, `ui/sheet.tsx` → `bg-(--scrim)` |
| Движение | `--dur-fast`, `--dur-base`, `--dur-slow`, `--ease-out`, `--ease-spring` | `src/index.css` → `:root` (длительности) и `@theme inline` (`ease-out`, `ease-spring`); применяются в `.clay-primary`, `.option`, `.word-block`, `.flip-inner`, `.rise`, `@keyframes punct-in`/`rise` и в `ui/dialog.tsx`, `ui/sheet.tsx`, `ui/select.tsx` (анимации слоёв) |
| Reduced motion | — | `src/index.css`, раздел 6: `@media (prefers-reduced-motion: reduce)` |
| Фокус | `--focus-width`, `--focus-offset`, `--ring` | `src/index.css` → `:root` (блок «1b») и `@layer base :focus-visible`; shadcn-компоненты — `focus-visible:outline-2 outline-offset-2 outline-ring` |
| Тач-цели | `--size-touch`, `data-touch="exempt"` | `src/index.css` → `@media (pointer: coarse)`: `min-height: var(--size-touch)` для button/a/[role]/input/select и `min-width: var(--size-touch)` для иконочных кнопок; все селекторы с `:not([data-touch='exempt'])`; `scripts/visual-check.mjs` пропускает `[data-touch="exempt"]`; `Switch` задаёт зону 44×44 в компоненте (`size-11`) |

Проверка «токен существует»: `npm run build` + поиск класса/переменной в `dist/assets/*.css`; значения цветов и контраст — скриптом из `src/index.css` (см. раздел 5). Процесс правки страницы — [SKILL.md](SKILL.md).
