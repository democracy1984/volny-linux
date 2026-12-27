const crypto = require('node:crypto');

const REPO = process.env.GITHUB_REPO || 'democracy1984/volny-linux';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const PROPOSALS_FILE = 'proposals.json';
const PROPOSALS_URL = `https://api.github.com/repos/${REPO}/contents/${PROPOSALS_FILE}`;
const STATUSES = ['pending', 'approved', 'done', 'rejected'];
const PUBLIC_STATUSES = ['pending', 'approved', 'done'];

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

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const result = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const key = part.slice(0, index).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      result[key] = part.slice(index + 1).trim();
    }
  }
  return result;
}

function setCookie(res, name, value, options = {}) {
  let cookie = `${name}=${encodeURIComponent(value)}; Path=/`;
  if (options.maxAge) cookie += `; Max-Age=${options.maxAge}`;
  if (options.httpOnly !== false) cookie += '; HttpOnly';
  cookie += '; SameSite=Lax';
  if (options.secure !== false) cookie += '; Secure';
  res.setHeader('Set-Cookie', cookie);
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length || left.length === 0) return false;
  return crypto.timingSafeEqual(left, right);
}

function isAuthorizedAdmin(req) {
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

async function readJsonResponse(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function githubErrorMessage(status, data) {
  const detail = data && typeof data.message === 'string' ? data.message : '';
  if (status === 401) return 'GitHub отклонил серверный токен.';
  if (status === 403) return 'У серверного токена недостаточно прав или превышен лимит GitHub.';
  if (status === 404) return 'Файл данных или репозиторий не найдены.';
  if (status === 409 || status === 422) return 'Конфликт версий: файл изменился во время сохранения. Повторите ещё раз.';
  return `Ошибка GitHub (${status})${detail ? `: ${detail}` : ''}`;
}

async function readProposals() {
  const response = await fetch(`${PROPOSALS_URL}?ref=${encodeURIComponent(BRANCH)}&t=${Date.now()}`, {
    headers: githubHeaders(),
    cache: 'no-store',
  });

  if (response.status === 404) return { proposals: [], sha: null };

  const data = await readJsonResponse(response);
  if (!response.ok) {
    if (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0') {
      throw new HttpError(503, 'Превышен лимит запросов GitHub. Попробуйте позже.');
    }
    throw new HttpError(502, githubErrorMessage(response.status, data));
  }
  if (!data || typeof data.content !== 'string') {
    throw new HttpError(502, 'GitHub вернул неожиданный ответ при чтении proposals.json.');
  }

  let proposals;
  try {
    const decoded = Buffer.from(data.content.replace(/\s/g, ''), 'base64').toString('utf8');
    proposals = JSON.parse(decoded);
  } catch {
    throw new HttpError(500, 'Файл proposals.json повреждён.');
  }
  if (!Array.isArray(proposals)) {
    throw new HttpError(500, 'Файл proposals.json должен содержать массив предложений.');
  }
  return { proposals, sha: data.sha };
}

async function writeProposals(proposals, message, sha) {
  const content = `${JSON.stringify(proposals, null, 2)}\n`;
  const payload = {
    message,
    content: Buffer.from(content, 'utf8').toString('base64'),
    branch: BRANCH,
  };
  if (sha) payload.sha = sha;

  const response = await fetch(PROPOSALS_URL, {
    method: 'PUT',
    headers: {
      ...githubHeaders(true),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await readJsonResponse(response);
  if (!response.ok) {
    if (response.status === 409 || response.status === 422) {
      throw new HttpError(409, githubErrorMessage(response.status, data));
    }
    throw new HttpError(502, githubErrorMessage(response.status, data));
  }
}

async function mutateProposals(mutator) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { proposals, sha } = await readProposals();
    const outcome = mutator(proposals);
    try {
      await writeProposals(outcome.list, outcome.message, sha);
      return outcome.value !== undefined ? outcome.value : outcome.list;
    } catch (err) {
      if (err instanceof HttpError && err.status === 409 && attempt < 2) {
        lastError = err;
        continue;
      }
      throw err;
    }
  }
  throw lastError || new HttpError(409, 'Не удалось сохранить изменения. Повторите ещё раз.');
}

function sanitizeProposal(proposal) {
  if (!proposal || typeof proposal !== 'object') return null;
  return {
    id: typeof proposal.id === 'string' ? proposal.id : '',
    author: typeof proposal.author === 'string' && proposal.author.trim() ? proposal.author.trim() : 'Аноним',
    title: typeof proposal.title === 'string' ? proposal.title : '',
    text: typeof proposal.text === 'string' ? proposal.text : '',
    image: typeof proposal.image === 'string' ? proposal.image : '',
    status: STATUSES.includes(proposal.status) ? proposal.status : 'pending',
    createdAt: typeof proposal.createdAt === 'string' ? proposal.createdAt : '',
    updatedAt: typeof proposal.updatedAt === 'string' ? proposal.updatedAt : '',
    decidedAt: typeof proposal.decidedAt === 'string' ? proposal.decidedAt : '',
  };
}

function cleanString(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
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

function sortNewestFirst(proposals) {
  return [...proposals].sort((a, b) => {
    const ta = Date.parse(a && a.createdAt ? a.createdAt : '') || 0;
    const tb = Date.parse(b && b.createdAt ? b.createdAt : '') || 0;
    return tb - ta;
  });
}

module.exports = {
  HttpError,
  PUBLIC_STATUSES,
  STATUSES,
  cleanString,
  githubErrorMessage,
  githubHeaders,
  isAuthorizedAdmin,
  isHttpUrl,
  mutateProposals,
  parseCookies,
  readBody,
  readJsonResponse,
  readProposals,
  sanitizeProposal,
  send,
  setCookie,
  sortNewestFirst,
  writeProposals,
};
