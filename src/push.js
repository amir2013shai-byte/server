'use strict';
const fs = require('fs');
const path = require('path');
const webpush = require('web-push');
const store = require('./store');

const VAPID_FILE = path.join(store.DATA_DIR, 'vapid.json');
let keys = null;

function ensureKeys() {
  if (keys) return keys;
  try {
    keys = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8'));
  } catch (e) {
    keys = null;
  }
  if (!keys || !keys.publicKey || !keys.privateKey) {
    keys = webpush.generateVAPIDKeys();
    try {
      fs.writeFileSync(VAPID_FILE, JSON.stringify(keys, null, 2));
    } catch (err) {
      console.error('[push] cannot write vapid keys', err.message);
    }
  }
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:owner@example.com',
    keys.publicKey,
    keys.privateKey
  );
  return keys;
}

function publicKey() {
  return ensureKeys().publicKey;
}

function subscribe(subscription, device) {
  if (!subscription || !subscription.endpoint) return { ok: false, error: 'bad subscription' };
  const db = store.get();
  const existing = db.subscriptions.find((s) => s.endpoint === subscription.endpoint);
  const record = {
    endpoint: subscription.endpoint,
    keys: subscription.keys || {},
    device: device || {},
    createdAt: new Date().toISOString()
  };
  if (existing) Object.assign(existing, record);
  else db.subscriptions.push(record);
  store.save();
  return { ok: true, count: db.subscriptions.length };
}

function unsubscribe(endpoint) {
  const db = store.get();
  const before = db.subscriptions.length;
  db.subscriptions = db.subscriptions.filter((s) => s.endpoint !== endpoint);
  store.save();
  return { ok: true, removed: before - db.subscriptions.length };
}

async function sendToAll(payload) {
  ensureKeys();
  const db = store.get();
  const subs = db.subscriptions.slice();
  const results = [];
  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: sub.keys },
        JSON.stringify(payload)
      );
      results.push({ ok: true });
    } catch (err) {
      results.push({ ok: false, status: err.statusCode, message: err.message });
      if (err.statusCode === 404 || err.statusCode === 410) {
        db.subscriptions = db.subscriptions.filter((s) => s.endpoint !== sub.endpoint);
      }
    }
  }
  store.save();
  const okCount = results.filter((r) => r.ok).length;
  console.log(`[push] sent=${okCount}/${subs.length}`);
  return { sent: okCount, total: subs.length, results };
}

module.exports = { ensureKeys, publicKey, subscribe, unsubscribe, sendToAll };
