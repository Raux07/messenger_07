# AGENTS.md

Instructions for coding agents working in **Rachel Motion Messenger**.

This file is for agents. Keep human-facing docs in `README.md`.

## Absolute consent (hard rule)

Перед **любым** изменением файлов агент обязан запросить **абсолютное согласие** Factory и ждать явного «да» / «согласен».

Без этого согласия: не создавать, не править, не удалять файлы.

## Scope (hard rule)

В рамках данного проекта агент может создавать **только UI** — визуальную часть приложения.

**Агент НЕ ТРОГАЕТ:**

- JavaScript-код (логика, обработчики, скрипты)
- серверные функции
- бизнес-логику

Разрешено: разметка, стили, визуальная структура, layout, цвета, типографика, статичный UI в `Client/` и шаблоны в `Template/`.

Запрещено: `.js` с логикой, API, сервер, данные, авторизация, шифрование, обработка сообщений. Если задача требует этого — остановиться и сказать, что это вне зоны агента.

Исключение: пустой каркас `server.js` / `package.json` без логики — только если Factory явно согласовал план.

## Project

Educational messenger under `EYE_CODE`. Factory writes all business logic.

Monolith:

- `Client/` — HTML/CSS UI
- `Template/` — UI references (do not overwrite unless asked)
- Root — Node backend (`server.js`, `package.json`); team writes the server

Stack: HTML, CSS, JS. Agents write HTML/CSS only. UI copy is **English**. Font is **Geist**.

Colors:

- Deep night blue: `#020A2F`
- Dark ocean blue: `#122C4D`
- Muted mint: `#689691`
- Silver gray: `#A2A7B5`

Treat messages, contacts, media, tokens, and session data as sensitive. Use placeholder copy only.

## Working style

- Prefer small, focused diffs. Do not rewrite unrelated files.
- Match existing code style once files exist.
- Do not commit unless Factory explicitly asks.
- Do not add secrets, API keys, or real user data to the repo.

## Messenger rules

- Do not open or edit JS, server, or business-logic files to “make the UI work.”
- Never log or display real message bodies, tokens, or session data in the UI.
- Do not weaken encryption, auth, or permission checks in files you must not touch.

## Quality bar

- After changing UI, verify appearance and layout the way a user would. If a browser is unavailable, say what was not verified.
- Fix visual/style issues you introduce before finishing. Do not “fix” them by changing JavaScript or server code.

## Commands

Open the UI with `Client/index.html`. Server is written by the team.

## Git

- Commit only when asked.
- Never change git config, skip hooks, or force-push to main.
- Do not commit `.env`, credentials, or generated secrets.
