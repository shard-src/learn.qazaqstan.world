# CLAUDE.md

Инструкции для Claude/агентов — в [AGENTS.md](AGENTS.md) (главный файл). Прочитай его, затем [DESIGN.md](DESIGN.md) (стандарты, токены, паттерны) и [SKILL.md](SKILL.md) (процесс правки страницы, проверки, PR).

Коротко:
- Перед любой правкой интерфейса — DESIGN.md и SKILL.md; значения только из токенов.
- Команды: `npm run typecheck`, `npm test`, `npm run build`, `npm run visual-check -- --base <preview> --routes /,…`.
- Мобильный 360 px первичен; тач-цели ≥ 44 px; ru/en паритет; `data/` и логику прогресса не трогать; зависимости не добавлять.
- Артефакты (`.visual-check/`, `dist/`) не коммитить; PR не сливать.
