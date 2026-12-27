# Вольный Linux

Статический сайт сообщества «Вольный Linux»: карточки проектов, ссылок и заметок.

- Сайт — `index.html`, стили и скрипты в `assets/`.
- Карточки — в `cards.json` в корне репозитория.
- Создание и удаление карточек — через страницу `/admin.html`.

## Как работает

1. На `/admin.html` заполняете форму и нажимаете «Опубликовать».
2. Страница через GitHub API коммитит изменения в `cards.json` этого репозитория.
3. Vercel видит новый коммит в `main` и автоматически пересобирает сайт.
4. Карточка появляется на главной. Вся история хранится в git.

Бэкенда и базы данных нет: сайт полностью статический, а «вечное» хранилище — сам репозиторий.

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

## Доступ к админке

Для сохранения карточек нужен GitHub fine-grained token:

1. GitHub → Settings → Developer settings → Fine-grained tokens → **Generate new token**.
2. Repository access: **Only select repositories** → `democracy1984/volny-linux`.
3. Repository permissions → **Contents: Read and write**.
4. Скопируйте токен, откройте `/admin.html` на сайте, вставьте в поле «GitHub token» и нажмите «Сохранить токен».

Токен хранится в `localStorage` вашего браузера и отправляется только на `api.github.com`. Не вставляйте его на чужих устройствах; при необходимости нажмите «Забыть токен».

## Локальный просмотр

```bash
python3 -m http.server 8000
```

Откройте `http://localhost:8000`. Админка на `http://localhost:8000/admin.html` тоже работает (нужен токен).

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

Поля `link`, `image` и `tag` необязательны. Карточки можно также править вручную прямо в `cards.json` через веб-интерфейс GitHub.
