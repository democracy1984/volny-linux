const crypto = require('node:crypto');
const {
  HttpError,
  githubErrorMessage,
  githubHeaders,
  readJsonResponse,
} = require('./common');

const META_REPO = process.env.META_REPO || 'democracy1984/volny-linux-meta';
const META_BRANCH = process.env.META_BRANCH || 'main';
const META_FILE = 'rate.json';
const META_URL = `https://api.github.com/repos/${META_REPO}/contents/${META_FILE}`;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const LIMITS = {
  ipHour: 3,
  ipDay: 8,
  clientDay: 5,
  globalHour: 25,
};
const POW_DIFFICULTY_BITS = 14;
const POW_TTL = 10 * 60 * 1000;

function getSecret() {
  const secret = process.env.ANTI_ABUSE_SECRET;
  if (!secret) throw new HttpError(500, 'Сервер не настроен: отсутствует ANTI_ABUSE_SECRET.');
  return secret;
}

function hmac(value) {
  return crypto.createHmac('sha256', getSecret()).update(String(value)).digest('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function newClientId() {
  return crypto.randomBytes(16).toString('hex');
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim();
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) return realIp.trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

async function readRate() {
  const response = await fetch(`${META_URL}?ref=${encodeURIComponent(META_BRANCH)}&t=${Date.now()}`, {
    headers: githubHeaders(true),
    cache: 'no-store',
  });
  if (response.status === 404) return { events: [], sha: null };
  const data = await readJsonResponse(response);
  if (!response.ok) {
    if (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0') {
      throw new HttpError(503, 'Превышен лимит запросов GitHub. Попробуйте позже.');
    }
    throw new HttpError(502, githubErrorMessage(response.status, data));
  }
  if (!data || typeof data.content !== 'string') {
    throw new HttpError(502, 'GitHub вернул неожиданный ответ при чтении rate.json.');
  }
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(data.content.replace(/\s/g, ''), 'base64').toString('utf8'));
  } catch {
    throw new HttpError(500, 'Файл rate.json повреждён.');
  }
  const events = parsed && Array.isArray(parsed.events) ? parsed.events : [];
  return { events, sha: data.sha };
}

async function writeRate(events, sha) {
  const content = `${JSON.stringify({ events }, null, 2)}\n`;
  const payload = {
    message: 'rate: record submission',
    content: Buffer.from(content, 'utf8').toString('base64'),
    branch: META_BRANCH,
  };
  if (sha) payload.sha = sha;

  const response = await fetch(META_URL, {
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

async function consumeSubmissionRate(req, clientId) {
  const now = Date.now();
  const ipKey = `ip:${hmac(getClientIp(req))}`;
  const cidKey = `cid:${hmac(clientId)}`;

  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { events, sha } = await readRate();
    const recent = events.filter((event) => event && typeof event.k === 'string' && typeof event.t === 'number' && now - event.t < DAY);
    const count = (key, windowMs) => recent.filter((event) => event.k === key && now - event.t < windowMs).length;

    if (count(ipKey, HOUR) >= LIMITS.ipHour) {
      throw new HttpError(429, 'Слишком много предложений с этого адреса. Попробуйте позже.');
    }
    if (count(ipKey, DAY) >= LIMITS.ipDay) {
      throw new HttpError(429, 'Дневной лимит предложений с этого адреса исчерпан.');
    }
    if (count(cidKey, DAY) >= LIMITS.clientDay) {
      throw new HttpError(429, 'Дневной лимит предложений из этого браузера исчерпан.');
    }
    if (count('global', HOUR) >= LIMITS.globalHour) {
      throw new HttpError(429, 'Приём предложений временно перегружен. Попробуйте через час.');
    }

    const next = [...recent, { k: ipKey, t: now }, { k: cidKey, t: now }, { k: 'global', t: now }];
    try {
      await writeRate(next, sha);
      return;
    } catch (err) {
      if (err instanceof HttpError && err.status === 409 && attempt < 2) {
        lastError = err;
        continue;
      }
      throw err;
    }
  }
  throw lastError || new HttpError(409, 'Не удалось учесть лимит. Повторите ещё раз.');
}

function issueChallenge() {
  const challenge = crypto.randomBytes(16).toString('hex');
  const iat = Date.now();
  const exp = iat + POW_TTL;
  const payload = Buffer.from(JSON.stringify({ c: challenge, iat, exp })).toString('base64url');
  const signature = crypto.createHmac('sha256', getSecret()).update(payload).digest('base64url');
  return {
    token: `${payload}.${signature}`,
    challenge,
    difficulty: POW_DIFFICULTY_BITS,
    expiresAt: exp,
  };
}

function leadingZeroBits(buffer) {
  let bits = 0;
  for (const byte of buffer) {
    if (byte === 0) {
      bits += 8;
      continue;
    }
    bits += Math.clz32(byte) - 24;
    break;
  }
  return bits;
}

function verifyPow(pow) {
  if (!pow || typeof pow.token !== 'string') return false;
  if (typeof pow.nonce !== 'string' || !/^\d{1,20}$/.test(pow.nonce)) return false;

  const parts = pow.token.split('.');
  if (parts.length !== 2) return false;

  const expected = crypto.createHmac('sha256', getSecret()).update(parts[0]).digest();
  let given;
  try {
    given = Buffer.from(parts[1], 'base64url');
  } catch {
    return false;
  }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return false;

  let data;
  try {
    data = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  } catch {
    return false;
  }
  const now = Date.now();
  if (typeof data.c !== 'string' || typeof data.iat !== 'number' || typeof data.exp !== 'number') return false;
  if (now > data.exp || now < data.iat - 5000) return false;

  const digest = crypto.createHash('sha256').update(`${data.c}:${pow.nonce}`).digest();
  return leadingZeroBits(digest) >= POW_DIFFICULTY_BITS;
}

module.exports = {
  LIMITS,
  POW_DIFFICULTY_BITS,
  consumeSubmissionRate,
  getClientIp,
  hashToken,
  issueChallenge,
  newClientId,
  verifyPow,
};
