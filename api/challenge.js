const { issueChallenge } = require('../lib/rate');

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.statusCode = 405;
    return res.end(JSON.stringify({ error: 'Метод не поддерживается.' }));
  }
  try {
    res.statusCode = 200;
    return res.end(JSON.stringify(issueChallenge()));
  } catch (err) {
    console.error('Challenge API error:', err);
    res.statusCode = err && err.status ? err.status : 500;
    return res.end(JSON.stringify({ error: (err && err.message) || 'Внутренняя ошибка сервера.' }));
  }
};
