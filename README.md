# Вольный Linux — голос сообщества

Сайт сообщества «Вольный Linux»: любой пользователь предлагает идею, она попадает в главу
«Вынесено на рассмотрение», глава парламента (админка) переносит её в «Утверждено и взято в работу»,
затем в «Выполненные».

- `index.html`, `assets/style.css`, `assets/app.js`, `assets/bg.jpg` — публичная страница с главами,
  формой предложения и редактированием своего обращения в течение часа.
- `admin.html`, `assets/admin.js` — админка, закрыта HTTP Basic Auth (`middleware.js`).
- `proposals.json` — все предложения (публичные данные).
- `api/proposals.js` — публичный API: `GET` список, `POST` создание, `PATCH` правка по `editToken`.
- `api/challenge.js` — выдача задания proof-of-work для отправки.
- `api/admin/proposals.js` — админский API: `GET` всё, `PATCH` смена статуса, `DELETE` удаление.
- `lib/common.js`, `lib/rate.js` — GitHub-хранилище, валидация, PoW, лимиты.

## Как это работает

1. Публичная страница читает `GET /api/proposals` (только `pending`, `approved`, `done`).
2. Перед отправкой браузер получает challenge в `/api/challenge` и решает SHA-256 proof-of-work.
3. `POST /api/proposals` проверяет поля, PoW, honeypot и лимиты, затем коммитит `proposals.json`
   в `main` через GitHub Contents API. В ответе один раз возвращается `editToken` (в браузере
   хранится в `localStorage`; на сервере — только SHA-256 в `editTokenHash`).
4. В течение часа автор может изменить обращение через `PATCH /api/proposals`
   (пока статус `pending`). Затем редактирование закрывается.
5. Админка через `/api/admin/proposals` меняет статус (`pending` → `approved` → `done`),
   отклоняет (`rejected`) или удаляет. Каждое действие — коммит в `main`.
6. GitHub Actions (`.github/workflows/deploy.yml`) запускает `vercel deploy --prod`.

## Анти-абуз

- **Один IP:** 3 предложения в час и 8 в сутки.
- **Один браузер (HttpOnly-cookie `vl_cid`):** 5 предложений в сутки.
- **Глобально:** не более 25 предложений в час (защита от распределённого флуда с многих IP).
- **Proof-of-work:** SHA-256 с 14 нулевыми битами (подписанный HMAC challenge, TTL 10 минут).
- **Honeypot-поле** и лимиты длины полей (автор 60, заголовок 120, текст 2000, URL 500).
- Учёт лимитов хранится в приватном репозитории `democracy1984/volny-linux-meta` (`rate.json`):
  только HMAC-хеши IP/браузера и метки времени, без сырых IP. Сырые IP не логируются.
- Админ может отклонить или удалить спам; публично показываются только `pending`, `approved`, `done`.

## Переменные окружения Vercel

Проект `volny-linux` (Production / Preview / Development):

- `ADMIN_USER` — логин Basic Auth;
- `ADMIN_PASSWORD` — пароль Basic Auth;
- `GITHUB_TOKEN` — токен GitHub с доступом к `contents: write` в `democracy1984/volny-linux`
  и `democracy1984/volny-linux-meta` (fine-grained PAT: выдать доступ к обоим репозиториям,
  Contents: Read and write);
- `ANTI_ABUSE_SECRET` — секрет для HMAC (IP/браузер/challenge), `sensitive`;
- `GITHUB_REPO` — необязательно, по умолчанию `democracy1984/volny-linux`;
- `GITHUB_BRANCH` — необязательно, по умолчанию `main`;
- `META_REPO` — необязательно, по умолчанию `democracy1984/volny-linux-meta`.

## Деплой

Сайт: **https://volny-linux-democracy-1984.vercel.app**  
Админка: **https://volny-linux-democracy-1984.vercel.app/admin.html** (Basic Auth).

Проект Vercel `volny-linux` (команда `DEMOCRACY`, `team_8ItIStkkC3TXgJ1mjuuh2aiG`).
GitHub-интеграция Vercel не установлена, автодеплой — через GitHub Actions:
push в `main` → `vercel@69.10.0 deploy --prod`. Секреты репозитория:
`VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`.

Локальный запуск: `npx vercel@69.10.0 dev` (нужны переменные окружения выше).

## Статусы

| Статус | Глава на сайте | Где виден |
|---|---|---|
| `pending` | Вынесено на рассмотрение | публично и в админке |
| `approved` | Утверждено и взято в работу | публично и в админке |
| `done` | Выполненные | публично и в админке |
| `rejected` | — | только в админке |
