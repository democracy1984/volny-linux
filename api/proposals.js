const crypto = require('node:crypto');
const {
  HttpError,
  PUBLIC_STATUSES,
  cleanString,
  isHttpUrl,
  mutateProposals,
  parseCookies,
  readBody,
  readProposals,
  sanitizeProposal,
  send,
  setCookie,
  sortNewestFirst,
} = require('../lib/common');
const {
  consumeSubmissionRate,
  hashToken,
  newClientId,
  verifyPow,
} = require('../lib/rate');

const EDIT_WINDOW_MS = 60 * 60 * 1000;

function ensureClientId(req, res) {
  const cookies = parseCookies(req);
  let clientId = cookies.vl_cid;
  if (!clientId || !/^[a-f0-9]{32}$/.test(clientId)) {
    clientId = newClientId();
    setCookie(res, 'vl_cid', clientId, { maxAge: 365 * 24 * 60 * 60 });
  }
  return clientId;
}

function parseProposalFields(body) {
  const author = cleanString(body.author, 60) || 'Аноним';
  const title = cleanString(body.title, 120);
  const text = cleanString(body.text, 2000);
  const image = cleanString(body.image, 500);

  if (title.length < 3) throw new HttpError(400, 'Заголовок слишком короткий (минимум 3 символа).');
  if (text.length < 10) throw new HttpError(400, 'Опишите предложение подробнее (минимум 10 символов).');
  if (!isHttpUrl(image)) throw new HttpError(400, 'Ссылка на изображение должна начинаться с http:// или https://.');
  return { author, title, text, image };
}

module.exports = async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      ensureClientId(req, res);
      const { proposals } = await readProposals();
      const publicProposals = proposals
        .filter((proposal) => proposal && PUBLIC_STATUSES.includes(proposal.status))
        .map(sanitizeProposal)
        .filter(Boolean);
      return send(res, 200, { proposals: sortNewestFirst(publicProposals) });
    }

    if (req.method === 'POST') {
      const clientId = ensureClientId(req, res);
      let body;
      try {
        body = await readBody(req);
      } catch {
        throw new HttpError(400, 'Некорректный JSON в теле запроса.');
      }

      if (typeof body.hp === 'string' && body.hp.trim()) {
        throw new HttpError(400, 'Не удалось отправить предложение.');
      }

      const fields = parseProposalFields(body);
      if (!verifyPow(body.pow)) {
        throw new HttpError(400, 'Не пройдена проверка на робота. Попробуйте отправить ещё раз.');
      }

      await consumeSubmissionRate(req, clientId);

      const editToken = crypto.randomBytes(24).toString('base64url');
      const nowIso = new Date().toISOString();
      const record = {
        id: crypto.randomUUID(),
        ...fields,
        status: 'pending',
        createdAt: nowIso,
        updatedAt: nowIso,
        decidedAt: '',
        editTokenHash: hashToken(editToken),
      };

      const saved = await mutateProposals((list) => ({
        list: [record, ...list],
        message: `proposal: add «${fields.title}»`,
        value: record,
      }));

      return send(res, 201, {
        proposal: sanitizeProposal(saved),
        editToken,
        editExpiresAt: new Date(Date.parse(nowIso) + EDIT_WINDOW_MS).toISOString(),
      });
    }

    if (req.method === 'PATCH') {
      let body;
      try {
        body = await readBody(req);
      } catch {
        throw new HttpError(400, 'Некорректный JSON в теле запроса.');
      }

      const id = cleanString(body.id, 100);
      const editToken = cleanString(body.editToken, 200);
      if (!id || !editToken) throw new HttpError(400, 'Не хватает данных для редактирования.');
      const fields = parseProposalFields(body);

      const now = Date.now();
      const updated = await mutateProposals((list) => {
        const index = list.findIndex((proposal) => proposal && proposal.id === id);
        if (index < 0) throw new HttpError(404, 'Предложение не найдено.');
        const current = list[index];
        if (current.status !== 'pending') {
          throw new HttpError(409, 'Предложение уже рассмотрено — редактирование недоступно.');
        }
        const createdAt = Date.parse(current.createdAt);
        if (!Number.isFinite(createdAt) || now - createdAt > EDIT_WINDOW_MS) {
          throw new HttpError(403, 'Срок редактирования (1 час) истёк.');
        }
        if (typeof current.editTokenHash !== 'string' || !current.editTokenHash) {
          throw new HttpError(403, 'Нет доступа к редактированию этого предложения.');
        }
        const actualHash = hashToken(editToken);
        const expected = Buffer.from(current.editTokenHash);
        const actual = Buffer.from(actualHash);
        if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
          throw new HttpError(403, 'Нет доступа к редактированию этого предложения.');
        }

        const nextRecord = {
          ...current,
          ...fields,
          updatedAt: new Date().toISOString(),
        };
        const next = list.slice();
        next[index] = nextRecord;
        return { list: next, message: `proposal: edit «${fields.title}»`, value: nextRecord };
      });

      return send(res, 200, { proposal: sanitizeProposal(updated) });
    }

    res.setHeader('Allow', 'GET, POST, PATCH');
    return send(res, 405, { error: 'Метод не поддерживается.' });
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    console.error('Proposals API error:', err);
    return send(res, 500, { error: 'Внутренняя ошибка сервера.' });
  }
};
