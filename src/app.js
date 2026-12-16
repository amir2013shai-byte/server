'use strict';
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const store = require('./store');
const auth = require('./auth');
const push = require('./push');
const { parseUA } = require('./ua');

const app = express();
const PUBLIC_DIR = path.join(store.ROOT, 'public');

app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// ---------- SSE: живые события для приложения ----------
const sseClients = new Set();
function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try { res.write(payload); } catch (e) { sseClients.delete(res); }
  }
}
setInterval(() => {
  for (const res of sseClients) {
    try { res.write(': ping\n\n'); } catch (e) { sseClients.delete(res); }
  }
}, 25000).unref();

function clientIp(req) {
  return (req.headers['x-forwarded-for'] || '').toString().split(',')[0].trim() || req.ip || '';
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// ---------- Статика ----------
app.use('/admin', express.static(path.join(PUBLIC_DIR, 'admin'), { extensions: ['html'] }));
app.use(express.static(PUBLIC_DIR, { extensions: ['html'], maxAge: '1m' }));

// ---------- Публичный API ----------
app.get('/api/site', (req, res) => {
  const db = store.get();
  res.set('Cache-Control', 'no-store');
  res.json({
    title: db.site.title,
    theme: db.site.theme,
    blocks: db.site.blocks,
    rules: db.site.rules
  });
});

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

function upsertSession(body, req) {
  const db = store.get();
  const sid = String(body.sid || '').slice(0, 64);
  if (!sid) return null;
  const now = new Date().toISOString();
  let session = db.sessions[sid];
  if (!session) {
    session = db.sessions[sid] = {
      id: sid,
      firstSeen: now,
      lastSeen: now,
      pageviews: 0,
      ip: clientIp(req),
      ua: (req.headers['user-agent'] || '').slice(0, 400),
      referrer: String(body.referrer || '').slice(0, 300),
      lang: String(body.lang || '').slice(0, 20),
      screen: String(body.screen || '').slice(0, 30),
      events: [],
      unread: 0
    };
    Object.assign(session, parseUA(session.ua));
  }
  session.lastSeen = now;
  if (body.lang) session.lang = String(body.lang).slice(0, 20);
  if (body.screen) session.screen = String(body.screen).slice(0, 30);
  return session;
}

app.post('/api/track', (req, res) => {
  const body = req.body || {};
  const session = upsertSession(body, req);
  if (!session) return res.status(400).json({ error: 'no sid' });
  const type = String(body.type || 'event').slice(0, 30);
  if (type === 'view') session.pageviews += 1;
  if (type !== 'heartbeat') {
    session.events.push({
      t: new Date().toISOString(),
      type,
      detail: String(body.detail || '').slice(0, 200)
    });
    if (session.events.length > 200) session.events.splice(0, session.events.length - 200);
  }
  store.save();
  store.pruneSessions();
  broadcast('session', { id: session.id, lastSeen: session.lastSeen, type });
  res.json({ ok: true });
});

// ---------- Приём заявок с сайта ----------
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, store.UPLOAD_DIR),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').slice(0, 12).replace(/[^\w.]/g, '');
      cb(null, Date.now() + '_' + crypto.randomBytes(6).toString('hex') + ext);
    }
  }),
  limits: { fileSize: 30 * 1024 * 1024, files: 6 }
});

function makeMessage({ text, files, sid, name, req }) {
  const db = store.get();
  const msg = {
    id: store.id('msg'),
    text: String(text || '').slice(0, 20000),
    name: String(name || '').slice(0, 120),
    sessionId: String(sid || '').slice(0, 64),
    files: (files || []).map((f) => ({
      id: store.id('f'),
      name: f.originalname || 'file',
      size: f.size,
      mime: f.mimetype || 'application/octet-stream',
      stored: f.filename
    })),
    createdAt: new Date().toISOString(),
    read: false,
    ip: clientIp(req)
  };
  db.messages.unshift(msg);
  if (db.messages.length > 2000) db.messages.length = 2000;
  db.meta.lastSubmit = msg.createdAt;
  const session = db.sessions[msg.sessionId];
  if (session) {
    session.unread = (session.unread || 0) + 1;
    session.events.push({ t: msg.createdAt, type: 'submit', detail: msg.text.slice(0, 80) });
  }
  store.save();
  return msg;
}

app.post('/api/submit', upload.array('files', 6), async (req, res) => {
  try {
    const text = (req.body && req.body.text) || '';
    const files = req.files || [];
    if (!String(text).trim() && files.length === 0) {
      return res.status(400).json({ error: 'Пустое сообщение' });
    }
    const msg = makeMessage({
      text, files,
      sid: req.body.sid,
      name: req.body.name,
      req
    });
    broadcast('message', {
      id: msg.id,
      text: msg.text.slice(0, 200),
      files: msg.files.length,
      createdAt: msg.createdAt
    });

    const preview = msg.text.trim()
      ? msg.text.trim().slice(0, 160)
      : (msg.files.length ? '📎 Файл: ' + msg.files.map((f) => f.name).join(', ') : 'Новое сообщение');

    push.sendToAll({
      type: 'message',
      title: '📨 Новое сообщение на сайте',
      body: preview,
      messageId: msg.id,
      unread: store.get().messages.filter((m) => !m.read).length,
      url: '/admin/#messages'
    }).catch((e) => console.error('[push]', e.message));

    res.json({ ok: true, id: msg.id });
  } catch (err) {
    console.error('[submit]', err);
    res.status(500).json({ error: 'Не удалось отправить' });
  }
});

// уведомление владельцу из правил сайта (реакция «сообщить мне»)
app.post('/api/notify', async (req, res) => {
  const text = String((req.body && req.body.text) || 'Событие на сайте').slice(0, 500);
  push.sendToAll({
    type: 'notify',
    title: '🔔 Событие на сайте',
    body: text,
    url: '/admin/#sessions'
  }).catch(() => {});
  broadcast('notify', { text, createdAt: new Date().toISOString() });
  res.json({ ok: true });
});

// ---------- Авторизация ----------
app.post('/api/admin/login', (req, res) => {
  const db = store.get();
  const password = String((req.body && req.body.password) || '');
  if (!password) return res.status(400).json({ error: 'Введите пароль' });
  const ok = auth.verifyPassword(password, db.auth && db.auth.hash);
  if (!ok) {
    return setTimeout(() => res.status(401).json({ error: 'Неверный пароль' }), 400);
  }
  const token = auth.issueToken();
  res.json({ ok: true, token, changed: !!(db.auth && db.auth.changed) });
});

app.post('/api/admin/logout', (req, res) => {
  const token = auth.tokenFromRequest(req);
  if (token) auth.revokeToken(token);
  res.json({ ok: true });
});

app.get('/api/admin/me', auth.requireAdmin, (req, res) => {
  const db = store.get();
  res.json({
    ok: true,
    changed: !!(db.auth && db.auth.changed),
    siteTitle: db.site.title,
    pushDevices: db.subscriptions.length
  });
});

app.post('/api/admin/password', auth.requireAdmin, (req, res) => {
  const { current, next } = req.body || {};
  const result = auth.changePassword(current, next);
  if (!result.ok) return res.status(400).json(result);
  const token = auth.issueToken();
  res.json({ ok: true, token });
});

// ---------- Сайт ----------
app.get('/api/admin/site', auth.requireAdmin, (req, res) => {
  res.json(store.get().site);
});

app.put('/api/admin/site', auth.requireAdmin, (req, res) => {
  const db = store.get();
  const incoming = req.body || {};
  if (!incoming || typeof incoming !== 'object') return res.status(400).json({ error: 'bad' });
  db.site = {
    title: String(incoming.title || 'Мой сайт').slice(0, 120),
    theme: Object.assign({}, store.defaultSite().theme, incoming.theme || {}),
    blocks: Array.isArray(incoming.blocks) ? incoming.blocks.slice(0, 100) : [],
    rules: Array.isArray(incoming.rules) ? incoming.rules.slice(0, 100) : []
  };
  store.save();
  broadcast('site', { at: new Date().toISOString() });
  res.json({ ok: true, site: db.site, savedAt: new Date().toISOString() });
});

// ---------- Сессии ----------
app.get('/api/admin/sessions', auth.requireAdmin, (req, res) => {
  const db = store.get();
  const now = Date.now();
  const list = Object.values(db.sessions)
    .map((s) => ({
      id: s.id,
      firstSeen: s.firstSeen,
      lastSeen: s.lastSeen,
      online: now - new Date(s.lastSeen).getTime() < 60000,
      pageviews: s.pageviews,
      device: s.device,
      os: s.os,
      browser: s.browser,
      ip: s.ip,
      lang: s.lang,
      screen: s.screen,
      events: s.events.length,
      unread: s.unread || 0
    }))
    .sort((a, b) => new Date(b.lastSeen) - new Date(a.lastSeen));
  res.json({ sessions: list, online: list.filter((s) => s.online).length });
});

app.get('/api/admin/sessions/:id', auth.requireAdmin, (req, res) => {
  const s = store.get().sessions[req.params.id];
  if (!s) return res.status(404).json({ error: 'not found' });
  s.unread = 0;
  store.save();
  res.json({ session: s, messages: store.get().messages.filter((m) => m.sessionId === s.id) });
});

app.delete('/api/admin/sessions/:id', auth.requireAdmin, (req, res) => {
  const db = store.get();
  delete db.sessions[req.params.id];
  store.save();
  res.json({ ok: true });
});

app.delete('/api/admin/sessions', auth.requireAdmin, (req, res) => {
  store.get().sessions = {};
  store.save();
  res.json({ ok: true });
});

// ---------- Сообщения ----------
app.get('/api/admin/messages', auth.requireAdmin, (req, res) => {
  const db = store.get();
  res.json({
    messages: db.messages,
    unread: db.messages.filter((m) => !m.read).length
  });
});

app.post('/api/admin/messages/:id/read', auth.requireAdmin, (req, res) => {
  const db = store.get();
  const m = db.messages.find((x) => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: 'not found' });
  m.read = req.body && req.body.read === false ? false : true;
  store.save();
  res.json({ ok: true, unread: db.messages.filter((x) => !x.read).length });
});

app.delete('/api/admin/messages/:id', auth.requireAdmin, (req, res) => {
  const db = store.get();
  const idx = db.messages.findIndex((x) => x.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'not found' });
  const [msg] = db.messages.splice(idx, 1);
  for (const f of msg.files || []) {
    try { fs.unlinkSync(path.join(store.UPLOAD_DIR, f.stored)); } catch (e) {}
  }
  store.save();
  res.json({ ok: true });
});

app.get('/api/admin/files/:messageId/:fileId', auth.requireAdmin, (req, res) => {
  const db = store.get();
  const msg = db.messages.find((m) => m.id === req.params.messageId);
  const file = msg && (msg.files || []).find((f) => f.id === req.params.fileId);
  if (!file) return res.status(404).send('not found');
  const p = path.join(store.UPLOAD_DIR, file.stored);
  if (!p.startsWith(store.UPLOAD_DIR) || !fs.existsSync(p)) return res.status(404).send('not found');
  if (req.query.download === '1') return res.download(p, file.name);
  res.type(file.mime || 'application/octet-stream');
  res.set('Content-Disposition', `inline; filename="${encodeURIComponent(file.name)}"`);
  res.sendFile(p);
});

// ---------- Загрузка картинок владельцем ----------
const imageUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, store.UPLOAD_DIR),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^.a-z0-9]/g, '') || '.png';
      cb(null, 'img_' + Date.now() + '_' + crypto.randomBytes(4).toString('hex') + ext);
    }
  }),
  limits: { fileSize: 12 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!/^image\//.test(file.mimetype || '')) return cb(new Error('Только изображения'));
    cb(null, true);
  }
});

app.post('/api/admin/upload', auth.requireAdmin, imageUpload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Файл не получен' });
  res.json({ ok: true, url: '/media/' + req.file.filename, name: req.file.originalname });
});

// ---------- Файлы владельца для скачивания посетителями ----------
const fileUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, store.UPLOAD_DIR),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').slice(0, 12).replace(/[^.\w]/g, '');
      cb(null, 'dl_' + Date.now() + '_' + crypto.randomBytes(4).toString('hex') + ext);
    }
  }),
  limits: { fileSize: 50 * 1024 * 1024, files: 1 }
});

app.post('/api/admin/upload-download', auth.requireAdmin, fileUpload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Файл не получен' });
  const db = store.get();
  const id = crypto.randomBytes(6).toString('hex');
  db.downloads[id] = {
    name: req.file.originalname || 'file',
    size: req.file.size,
    mime: req.file.mimetype || 'application/octet-stream',
    stored: req.file.filename,
    createdAt: new Date().toISOString()
  };
  store.save();
  res.json({
    ok: true,
    id,
    url: '/download/' + id,
    name: db.downloads[id].name,
    size: db.downloads[id].size
  });
});

// публичное скачивание: отдаём только файлы, загруженные владельцем под скачивание
app.get('/download/:id', (req, res) => {
  const item = store.get().downloads[String(req.params.id)];
  if (!item) return res.status(404).send('Файл не найден');
  const filePath = path.join(store.UPLOAD_DIR, path.basename(item.stored));
  if (!filePath.startsWith(store.UPLOAD_DIR) || !fs.existsSync(filePath)) {
    return res.status(404).send('Файл не найден');
  }
  res.set('Cache-Control', 'public, max-age=3600');
  res.download(filePath, item.name);
});

// публичная отдача картинок (только безопасные расширения)
const MEDIA_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.svg']);
app.get('/media/:file', (req, res) => {
  const name = path.basename(req.params.file);
  const ext = path.extname(name).toLowerCase();
  if (!MEDIA_EXT.has(ext)) return res.status(404).send('not found');
  const p = path.join(store.UPLOAD_DIR, name);
  if (!fs.existsSync(p)) return res.status(404).send('not found');
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(p);
});

// ---------- Метрики ----------
app.get('/api/admin/stats', auth.requireAdmin, (req, res) => {
  const db = store.get();
  const now = Date.now();
  const sessions = Object.values(db.sessions);
  const online = sessions.filter((s) => now - new Date(s.lastSeen).getTime() < 60000).length;
  const today = new Date().toISOString().slice(0, 10);
  const viewsToday = sessions.reduce((acc, s) => acc + (s.events || [])
    .filter((e) => e.type === 'view' && e.t.startsWith(today)).length, 0);
  res.json({
    online,
    sessions: sessions.length,
    messages: db.messages.length,
    unread: db.messages.filter((m) => !m.read).length,
    viewsToday,
    blocks: db.site.blocks.length,
    rules: db.site.rules.length,
    pushDevices: db.subscriptions.length
  });
});

// ---------- Push ----------
app.get('/api/admin/push/key', auth.requireAdmin, (req, res) => {
  res.json({ publicKey: push.publicKey() });
});

app.post('/api/admin/push/subscribe', auth.requireAdmin, (req, res) => {
  const result = push.subscribe(req.body && req.body.subscription, req.body && req.body.device);
  res.json(result);
});

app.post('/api/admin/push/unsubscribe', auth.requireAdmin, (req, res) => {
  const endpoint = req.body && req.body.endpoint;
  if (!endpoint) return res.status(400).json({ error: 'no endpoint' });
  res.json(push.unsubscribe(endpoint));
});

app.post('/api/admin/push/test', auth.requireAdmin, async (req, res) => {
  const result = await push.sendToAll({
    type: 'test',
    title: '✅ Уведомления работают',
    body: 'Это тестовое уведомление с вашего сайта.',
    url: '/admin/'
  });
  res.json(result);
});

// ---------- SSE ----------
app.get('/api/admin/stream', auth.requireAdmin, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write('retry: 5000\n\n');
  res.write(`event: hello\ndata: ${JSON.stringify({ at: new Date().toISOString() })}\n\n`);
  sseClients.add(res);
  req.on('close', () => sseClients.delete(res));
});

// ---------- Админ-страница ----------
app.get(['/admin', '/admin/'], (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'admin', 'index.html'));
});

app.get('/preview', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

// ---------- 404/ошибки ----------
app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'not found' });
  res.status(404).sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use((err, req, res, next) => {
  console.error('[error]', err.message);
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Файл слишком большой (макс. 30 МБ)' });
  res.status(500).json({ error: 'server error' });
});

module.exports = { app, broadcast, sseClients };
