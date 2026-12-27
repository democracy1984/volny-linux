# Вольный Linux

Статический сайт сообщества «Вольный Linux»: карточки проектов, ссылок и заметок.

- Сайт — `index.html`, стили и скрипты в `assets/`.
- Карточки — в `cards.json` в корне репозитория.
- Админка — `/admin.html`, закрыта HTTP Basic Auth (`middleware.js`).
- API — `/api/cards` (`api/cards.js`), читает и коммитит `cards.json` через GitHub Contents API.

## Как работает

1. Админка запрашивает логин/пароль (Basic Auth), проверка — в `middleware.js` и в API.
2. Форма отправляет карточку в `POST /api/cards`.
3. Функция `api/cards.js` использует серверный токен `GITHUB_TOKEN` и коммитит `cards.json` в `main`.
4. GitHub Actions (`.github/workflows/deploy.yml`) запускает `vercel deploy --prod`.
5. Карточка появляется на сайте. Вся история хранится в git.

Токен GitHub не попадает в браузер и в код: он хранится только в переменных окружения Vercel.

## Переменные окружения Vercel

Заданы в проекте `volny-linux` (Production / Preview / Development):

- `ADMIN_USER` — логин для Basic Auth;
- `ADMIN_PASSWORD` — пароль для Basic Auth;
- `GITHUB_TOKEN` — токен с доступом к `contents: write` репозитория `democracy1984/volny-linux`
  (лучше fine-grained PAT: Repository access → Only select repositories → `volny-linux`,
  Permissions → Contents: Read and write);
- `GITHUB_REPO` — необязательно, по умолчанию `democracy1984/volny-linux`;
- `GITHUB_BRANCH` — необязательно, по умолчанию `main`.

## Деплой на Vercel

Сайт задеплоен в проекте Vercel `volny-linux` (команда `DEMOCRACY`):
**https://volny-linux-democracy-1984.vercel.app**

Автодеплой устроен через GitHub Actions (`.github/workflows/deploy.yml`): каждый push в `main`
запускает `vercel deploy --prod`. В настройках репозитория должны быть секреты:

- `VERCEL_TOKEN` — токен Vercel;
- `VERCEL_ORG_ID` — `team_8ItIStkkC3TXgJ1mjuuh2aiG`;
- `VERCEL_PROJECT_ID` — `prj_ikI3LCkqrJDr3R3VG6uabPjWpgr7`.

Альтернатива — установить GitHub-интеграцию Vercel и подключить репозиторий в настройках проекта:
тогда Vercel будет деплоить напрямую по push, а workflow можно удалить.

## Локальный запуск

```bash
npx vercel@69.10.0 dev
```

Функции `middleware.js` и `api/cards.js` требуют переменных окружения из раздела выше.
Обычный `python3 -m http.server` покажет только статику, без админки.

## Формат карточки

```json
{
  "id": "уникальный-id",
  "title": "Заголовок",
  "text": "Текст карточки",
  "link": "https://example.com",
  "image": "",
  "tag": "Код",
  "createdAt": "2026-12-27T12:00:00.000Z"
}
```

Поля `link`, `image` и `tag` необязательны. Карточки можно также править вручную прямо в `cards.json`
через веб-интерфейс GitHub.
