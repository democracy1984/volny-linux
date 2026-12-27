const crypto = require('node:crypto');

const REPO = process.env.GITHUB_REPO || 'democracy1984/volny-linux';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const FILE = 'cards.json';
const API_URL = `https://api.github.com/repos/${REPO}/contents/${FILE}`;
const MAX_CARDS = 500;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

function safeEqual(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function isAuthorized(req) {
  const user = process.env.ADMIN_USER;
  const password = process.env.ADMIN_PASSWORD;
  if (!user || !password) return false;
  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) return false;
  try {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    return safeEqual(decoded, `${user}:${password}`);
  } catch {
    return false;
  }
}

function githubHeaders(requireToken = false) {
  const token = process.env.GITHUB_TOKEN;
  if (requireToken && !token) {
    throw new HttpError(500, 'Сервер не настроен: отсутствует GITHUB_TOKEN.');
  }
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function githubErrorMessage(status, data) {
  const detail = data && typeof data.message === 'string' ? data.message : '';
  if (status === 401) return 'GitHub отклонил серверный токен.';
  if (status === 403) return 'У серверного токена недостаточно прав или превышен лимит GitHub.';
  if (status === 404) return 'Файл cards.json или репозиторий не найдены.';
  if (status === 409 || status === 422) return 'Конфликт версий: файл изменился во время сохранения. Повторите ещё раз.';
  return `Ошибка GitHub (${status})${detail ? `: ${detail}` : ''}`;
}

async function readJsonResponse(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function readCards() {
  const response = await fetch(`${API_URL}?ref=${encodeURIComponent(BRANCH)}&t=${Date.now()}`, {
    headers: githubHeaders(),
    cache: 'no-store',
  });

  if (response.status === 404) return { cards: [], sha: null };

  const data = await readJsonResponse(response);
  if (!response.ok) {
    if (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0') {
      throw new HttpError(503, 'Превышен лимит запросов GitHub. Попробуйте позже.');
    }
    throw new HttpError(502, githubErrorMessage(response.status, data));
  }
  if (!data || typeof data.content !== 'string') {
    throw new HttpError(502, 'GitHub вернул неожиданный ответ при чтении cards.json.');
  }

  let cards;
  try {
    const decoded = Buffer.from(data.content.replace(/\s/g, ''), 'base64').toString('utf8');
    cards = JSON.parse(decoded);
  } catch {
    throw new HttpError(500, 'Файл cards.json повреждён.');
  }
  if (!Array.isArray(cards)) {
    throw new HttpError(500, 'Файл cards.json должен содержать массив карточек.');
  }
  return { cards, sha: data.sha };
}

async function putCards(cards, message, sha) {
  const content = `${JSON.stringify(cards, null, 2)}\n`;
  const payload = {
    message,
    content: Buffer.from(content, 'utf8').toString('base64'),
    branch: BRANCH,
  };
  if (sha) payload.sha = sha;

  const response = await fetch(API_URL, {
    method: 'PUT',
    headers: {
      ...githubHeaders(true),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await readJsonResponse(response);
  if (!response.ok) {
    throw new HttpError(502, githubErrorMessage(response.status, data));
  }
}

function cleanString(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function isHttpUrl(value) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    return req.body.trim() ? JSON.parse(req.body) : {};
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw.trim() ? JSON.parse(raw) : {};
}

module.exports = async function handler(req, res) {
  if (!process.env.ADMIN_USER || !process.env.ADMIN_PASSWORD) {
    return send(res, 503, { error: 'Админка не настроена.' });
  }
  if (!isAuthorized(req)) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Volny Linux Admin", charset="UTF-8"');
    return send(res, 401, { error: 'Требуется авторизация.' });
  }

  try {
    if (req.method === 'GET') {
      const { cards } = await readCards();
      return send(res, 200, { cards });
    }

    if (req.method === 'POST') {
      let body;
      try {
        body = await readBody(req);
      } catch {
        throw new HttpError(400, 'Некорректный JSON в теле запроса.');
      }

      const title = cleanString(body.title, 80);
      const text = cleanString(body.text, 600);
      const tag = cleanString(body.tag, 30);
      const link = cleanString(body.link, 500);
      const image = cleanString(body.image, 500);

      if (!title) throw new HttpError(400, 'Укажите заголовок.');
      if (!text) throw new HttpError(400, 'Добавьте текст карточки.');
      if (!isHttpUrl(link)) throw new HttpError(400, 'Ссылка должна начинаться с http:// или https://.');
      if (!isHttpUrl(image)) throw new HttpError(400, 'Ссылка на изображение должна начинаться с http:// или https://.');

      const { cards, sha } = await readCards();
      if (cards.length >= MAX_CARDS) {
        throw new HttpError(400, `Достигнут лимит в ${MAX_CARDS} карточек.`);
      }

      const card = {
        id: crypto.randomUUID(),
        title,
        text,
        link,
        image,
        tag,
        createdAt: new Date().toISOString(),
      };
      const next = [card, ...cards];
      await putCards(next, `card: add «${title}»`, sha);
      return send(res, 201, { card, cards: next });
    }

    if (req.method === 'DELETE') {
      const id = typeof req.query.id === 'string' ? req.query.id : '';
      if (!id) throw new HttpError(400, 'Не указан id карточки.');

      const { cards, sha } = await readCards();
      const removed = cards.find((card) => card && card.id === id);
      if (!removed) throw new HttpError(404, 'Карточка не найдена.');
      const next = cards.filter((card) => !card || card.id !== id);
      const label = typeof removed.title === 'string' ? removed.title : 'без названия';
      await putCards(next, `card: remove «${label}»`, sha);
      return send(res, 200, { cards: next });
    }

    res.setHeader('Allow', 'GET, POST, DELETE');
    return send(res, 405, { error: 'Метод не поддерживается.' });
  } catch (err) {
    if (err instanceof HttpError) {
      return send(res, err.status, { error: err.message });
    }
    console.error('Cards API error:', err);
    return send(res, 500, { error: 'Внутренняя ошибка сервера.' });
  }
};
