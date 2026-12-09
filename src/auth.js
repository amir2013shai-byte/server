'use strict';
const crypto = require('crypto');
const store = require('./store');

const TOKEN_TTL_DAYS = 90;

function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), s, 64).toString('hex');
  return `${s}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored) return false;
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (expected.length !== candidate.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function initAuth() {
  const db = store.get();
  if (!db.auth) {
    const initial = process.env.ADMIN_PASSWORD || 'admin';
    db.auth = { hash: hashPassword(initial), changed: false, updatedAt: new Date().toISOString() };
    store.save();
    if (!process.env.ADMIN_PASSWORD) {
      console.log('\n  ⚠  Пароль администратора по умолчанию: admin  (смените его в приложении: Настройки → Пароль)\n');
    }
  }
  return db.auth;
}

function issueToken() {
  const db = store.get();
  const token = crypto.randomBytes(24).toString('hex');
  db.tokens.push({ token, createdAt: new Date().toISOString() });
  // держим не больше 20 активных устройств
  if (db.tokens.length > 20) db.tokens.splice(0, db.tokens.length - 20);
  store.save();
  return token;
}

function revokeToken(token) {
  const db = store.get();
  const i = db.tokens.findIndex((t) => t.token === token);
  if (i >= 0) {
    db.tokens.splice(i, 1);
    store.save();
    return true;
  }
  return false;
}

function tokenValid(token) {
  if (!token) return false;
  const db = store.get();
  const rec = db.tokens.find((t) => t.token === token);
  if (!rec) return false;
  const age = Date.now() - new Date(rec.createdAt).getTime();
  return age < TOKEN_TTL_DAYS * 24 * 3600 * 1000;
}

function tokenFromRequest(req) {
  const h = req.headers.authorization || '';
  if (h.toLowerCase().startsWith('bearer ')) return h.slice(7).trim();
  if (req.query && typeof req.query.token === 'string') return req.query.token;
  return null;
}

function requireAdmin(req, res, next) {
  const token = tokenFromRequest(req);
  if (!tokenValid(token)) return res.status(401).json({ error: 'unauthorized' });
  req.adminToken = token;
  next();
}

function changePassword(current, nextPassword) {
  const db = store.get();
  if (!verifyPassword(current, db.auth && db.auth.hash)) {
    return { ok: false, error: 'Текущий пароль неверный' };
  }
  if (!nextPassword || String(nextPassword).length < 4) {
    return { ok: false, error: 'Новый пароль слишком короткий (минимум 4 символа)' };
  }
  db.auth = { hash: hashPassword(nextPassword), changed: true, updatedAt: new Date().toISOString() };
  // все прочие устройства разлогиниваем
  db.tokens = db.tokens.slice(-1);
  store.save();
  return { ok: true };
}

module.exports = {
  initAuth, issueToken, revokeToken, tokenValid, tokenFromRequest,
  requireAdmin, verifyPassword, changePassword, hashPassword
};
