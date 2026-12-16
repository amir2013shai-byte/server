'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');

for (const dir of [DATA_DIR, UPLOAD_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const defaultSite = () => ({
  title: 'Мой сайт',
  theme: {
    bg: '#ffffff',
    text: '#111111',
    accent: '#111111',
    accentText: '#ffffff',
    font: 'system',
    radius: 14,
    align: 'left',
    maxWidth: 720,
    padding: 24
  },
  // Пустой сайт = чистый белый лист
  blocks: [],
  rules: []
});

const defaultDb = () => ({
  site: defaultSite(),
  sessions: {},
  messages: [],
  tokens: [],
  downloads: {},
  auth: null,
  subscriptions: [],
  meta: { createdAt: new Date().toISOString(), lastSubmit: null }
});

let db = null;
let saveTimer = null;
let saveChain = Promise.resolve();

function load() {
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    db = JSON.parse(raw);
  } catch (e) {
    db = defaultDb();
  }
  // нормализация на случай старых/битых данных
  const d = defaultDb();
  db.site = Object.assign({}, d.site, db.site || {});
  db.site.theme = Object.assign({}, d.site.theme, (db.site && db.site.theme) || {});
  if (!Array.isArray(db.site.blocks)) db.site.blocks = [];
  if (!Array.isArray(db.site.rules)) db.site.rules = [];
  if (!db.sessions || typeof db.sessions !== 'object') db.sessions = {};
  if (!Array.isArray(db.messages)) db.messages = [];
  if (!Array.isArray(db.tokens)) db.tokens = [];
  if (!db.downloads || typeof db.downloads !== 'object') db.downloads = {};
  if (!Array.isArray(db.subscriptions)) db.subscriptions = [];
  if (!db.meta) db.meta = d.meta;
  return db;
}

function get() {
  if (!db) load();
  return db;
}

function writeNow() {
  const json = JSON.stringify(db, null, 2);
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, json, 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

function save() {
  if (!db) return Promise.resolve();
  if (saveTimer) return saveChain;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveChain = saveChain.then(() => {
      try { writeNow(); } catch (e) { console.error('[store] save failed', e); }
    });
  }, 120);
  return saveChain;
}

function saveSync() {
  if (!db) return;
  try { writeNow(); } catch (e) { console.error('[store] saveSync failed', e); }
}

process.on('SIGINT', () => { saveSync(); process.exit(0); });
process.on('SIGTERM', () => { saveSync(); process.exit(0); });

function id(prefix) {
  return (prefix ? prefix + '_' : '') + crypto.randomBytes(8).toString('hex');
}

function pruneSessions(max = 800) {
  const ids = Object.keys(db.sessions);
  if (ids.length <= max) return;
  ids
    .sort((a, b) => (db.sessions[a].lastSeen || '').localeCompare(db.sessions[b].lastSeen || ''))
    .slice(0, ids.length - max)
    .forEach((sid) => delete db.sessions[sid]);
}

module.exports = {
  ROOT, DATA_DIR, UPLOAD_DIR, DB_FILE,
  get, save, saveSync, load,
  defaultSite, defaultDb,
  id, pruneSessions,
  store: {
    get db() { return get(); }
  }
};
