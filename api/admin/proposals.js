const {
  HttpError,
  STATUSES,
  cleanString,
  isAuthorizedAdmin,
  mutateProposals,
  readBody,
  readProposals,
  sanitizeProposal,
  send,
  sortNewestFirst,
} = require('../../lib/common');

function requireAdmin(req, res) {
  if (process.env.ADMIN_USER && process.env.ADMIN_PASSWORD && isAuthorizedAdmin(req)) return true;
  res.setHeader('WWW-Authenticate', 'Basic realm="Volny Linux Admin", charset="UTF-8"');
  send(res, 401, { error: 'Требуется авторизация.' });
  return false;
}

function listForAdmin(proposals) {
  return sortNewestFirst(proposals.map(sanitizeProposal).filter(Boolean));
}

module.exports = async function handler(req, res) {
  if (!requireAdmin(req, res)) return;

  try {
    if (req.method === 'GET') {
      const { proposals } = await readProposals();
      return send(res, 200, { proposals: listForAdmin(proposals) });
    }

    if (req.method === 'PATCH') {
      let body;
      try {
        body = await readBody(req);
      } catch {
        throw new HttpError(400, 'Некорректный JSON в теле запроса.');
      }
      const id = cleanString(body.id, 100);
      const status = cleanString(body.status, 20);
      if (!id) throw new HttpError(400, 'Не указан id предложения.');
      if (!STATUSES.includes(status)) throw new HttpError(400, 'Неизвестный статус предложения.');

      const next = await mutateProposals((list) => {
        const index = list.findIndex((proposal) => proposal && proposal.id === id);
        if (index < 0) throw new HttpError(404, 'Предложение не найдено.');
        const current = list[index];
        const nowIso = new Date().toISOString();
        const nextRecord = {
          ...current,
          status,
          updatedAt: nowIso,
          decidedAt: status === 'pending' ? '' : nowIso,
        };
        const result = list.slice();
        result[index] = nextRecord;
        const title = typeof current.title === 'string' ? current.title : 'без названия';
        return {
          list: result,
          message: `proposal: ${current.status || 'pending'} → ${status} «${title}»`,
          value: result,
        };
      });

      return send(res, 200, { proposals: listForAdmin(next) });
    }

    if (req.method === 'DELETE') {
      const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
      if (!id) throw new HttpError(400, 'Не указан id предложения.');

      const next = await mutateProposals((list) => {
        const removed = list.find((proposal) => proposal && proposal.id === id);
        if (!removed) throw new HttpError(404, 'Предложение не найдено.');
        const title = typeof removed.title === 'string' ? removed.title : 'без названия';
        const result = list.filter((proposal) => !proposal || proposal.id !== id);
        return { list: result, message: `proposal: delete «${title}»`, value: result };
      });

      return send(res, 200, { proposals: listForAdmin(next) });
    }

    res.setHeader('Allow', 'GET, PATCH, DELETE');
    return send(res, 405, { error: 'Метод не поддерживается.' });
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    console.error('Admin proposals API error:', err);
    return send(res, 500, { error: 'Внутренняя ошибка сервера.' });
  }
};
