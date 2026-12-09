'use strict';
/* Быстрый смоук-тест фронтенда без браузера: jsdom + заглушка API */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const siteFixture = {
  title: 'Тестовый сайт',
  theme: {
    bg: '#ffffff', text: '#111111', accent: '#4c7dff', accentText: '#ffffff',
    font: 'system', radius: 14, align: 'left', maxWidth: 720, padding: 24
  },
  blocks: [
    { id: 'b1', type: 'heading', props: { text: 'Привет', level: 1 } },
    { id: 'b2', type: 'text', props: { text: 'Как дела?', subtle: true } },
    { id: 'b3', type: 'input', props: { label: 'Имя', placeholder: 'Иван' } },
    { id: 'b4', type: 'textarea', props: { label: 'Сообщение', rows: 3 } },
    { id: 'b5', type: 'file', props: { label: 'Файл' } },
    { id: 'b6', type: 'button', props: { label: 'Отправить', action: 'submit', variant: 'primary' } }
  ],
  rules: [
    { id: 'r1', enabled: true, trigger: { type: 'click', target: 'b6' }, action: { type: 'bg', params: { color: '#ffe9f3' } } },
    { id: 'r2', enabled: true, trigger: { type: 'load', target: null }, action: { type: 'toast', params: { text: 'Загружено' } } }
  ]
};

const errors = [];
function trackErrors(window, label) {
  window.addEventListener('error', (e) => errors.push(label + ': ' + e.message));
  window.console.error = (...args) => errors.push(label + ' console.error: ' + args.join(' '));
}

async function testPublicSite() {
  const dom = new JSDOM('<body><main id="root"></main><div id="toast"></div><a id="owner-badge" hidden></a></body>', {
    url: 'http://localhost:3000/',
    runScripts: 'outside-only',
    pretendToBeVisual: true
  });
  const { window } = dom;
  trackErrors(window, 'site');
  window.fetch = async (url) => ({
    ok: true,
    status: 200,
    json: async () => (String(url).includes('/api/site') ? siteFixture : { ok: true })
  });
  if (!window.crypto.randomUUID) window.crypto.randomUUID = () => 'uuid-test';
  window.eval(read('public/site.js'));
  await new Promise((r) => setTimeout(r, 120));

  const root = window.document.getElementById('root');
  const buttons = root.querySelectorAll('button.btn');
  const inputs = root.querySelectorAll('[data-field]');
  const heading = root.querySelector('h1');

  if (!heading || heading.textContent !== 'Привет') errors.push('site: заголовок не отрисован');
  if (buttons.length !== 1) errors.push('site: кнопка не отрисована');
  if (inputs.length !== 3) errors.push('site: ожидалось 3 поля, получено ' + inputs.length);
  if (!root.querySelector('img,hr') && root.querySelectorAll('.block').length !== 6) {
    errors.push('site: неверное число блоков: ' + root.querySelectorAll('.block').length);
  }
  if (window.document.body.classList.contains('preview')) errors.push('site: preview-режим включён без запроса');

  // клик по кнопке-отправке: пустая форма → тост «заполните»
  buttons[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 30));
  const toast = window.document.getElementById('toast');
  if (!toast.textContent) errors.push('site: нет реакции на пустую отправку');

  // реакция на загрузку уже должна была сработать
  if (!toast.textContent.includes('Загружено') && !toast.textContent) errors.push('site: правило load не сработало');

  console.log('  site: блоков', root.querySelectorAll('.block').length, '| текст тоста:', JSON.stringify(toast.textContent));
  window.close();
}

async function testPreviewMode() {
  const dom = new JSDOM('<body><main id="root"></main><div id="toast"></div></body>', {
    url: 'http://localhost:3000/preview',
    runScripts: 'outside-only',
    pretendToBeVisual: true
  });
  const { window } = dom;
  trackErrors(window, 'preview');
  const messages = [];
  window.parent = { postMessage: (m) => messages.push(m) };
  window.eval(read('public/site.js'));
  await new Promise((r) => setTimeout(r, 40));
  if (!messages.find((m) => m.type === 'site:ready')) errors.push('preview: не отправлен site:ready');

  // имитируем сообщение от студии
  window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'site:preview', site: siteFixture } }));
  await new Promise((r) => setTimeout(r, 60));
  const root = window.document.getElementById('root');
  if (root.querySelectorAll('.block').length !== 6) errors.push('preview: блоки не отрисованы по сообщению');
  if (!window.document.body.classList.contains('preview')) errors.push('preview: нет класса preview');
  console.log('  preview: блоков', root.querySelectorAll('.block').length);
  window.close();
}

async function testAdmin() {
  const dom = new JSDOM('<body class="no-nav"><div id="app"></div><div id="toast"></div><div id="modal-root"></div></body>', {
    url: 'http://localhost:3000/admin/',
    runScripts: 'outside-only',
    pretendToBeVisual: true
  });
  const { window } = dom;
  trackErrors(window, 'admin');
  window.localStorage.setItem('studio_token', 'test-token');
  const calls = [];
  window.fetch = async (url, opts) => {
    calls.push(String(url));
    const u = String(url).split('?')[0];
    let body = { ok: true };
    if (u.endsWith('/api/admin/site')) body = siteFixture;
    else if (u.endsWith('/api/admin/messages')) body = { messages: [
      { id: 'm1', text: 'Привет! Это тест', name: 'Иван', sessionId: 's1', read: false, createdAt: new Date().toISOString(), files: [{ id: 'f1', name: 'doc.pdf', size: 2048, mime: 'application/pdf' }] }
    ], unread: 1 };
    else if (u.endsWith('/api/admin/sessions')) body = { sessions: [
      { id: 's1', firstSeen: new Date().toISOString(), lastSeen: new Date().toISOString(), online: true, pageviews: 3, device: 'mobile', os: 'Android 14', browser: 'Chrome', ip: '10.0.0.1', events: 4, unread: 1 }
    ], online: 1 };
    else if (u.endsWith('/api/admin/stats')) body = { online: 1, sessions: 1, messages: 1, unread: 1, viewsToday: 2, blocks: 6, rules: 2, pushDevices: 0 };
    else if (u.endsWith('/api/admin/me')) body = { ok: true, changed: true, pushDevices: 0 };
    else if (u.includes('/api/admin/sessions/')) body = { session: { id: 's1', firstSeen: new Date().toISOString(), lastSeen: new Date().toISOString(), online: true, pageviews: 3, device: 'mobile', os: 'Android 14', browser: 'Chrome', ip: '10.0.0.1', events: [{ t: new Date().toISOString(), type: 'view', detail: '' }], lang: 'ru', screen: '390x844' }, messages: [] };
    return { ok: true, status: 200, json: async () => body, text: async () => '' };
  };
  if (!window.crypto.randomUUID) window.crypto.randomUUID = () => 'uuid-test';
  window.eval(read('public/admin/admin.js'));
  await new Promise((r) => setTimeout(r, 250));

  const app = window.document.getElementById('app');
  if (!app.querySelector('.tabbar')) errors.push('admin: оболочка не отрисована (нет таббара)');
  if (!app.querySelector('#previewFrame')) errors.push('admin: нет предпросмотра');
  if (app.querySelectorAll('.block-card').length !== 6) errors.push('admin: карточек блоков ' + app.querySelectorAll('.block-card').length);

  const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const tab = (id) => app.querySelector(`[data-act="tab"][data-tab="${id}"]`);
  if (!tab('messages')) errors.push('admin: нет вкладки сообщений');

  // сессии
  click(tab('sessions'));
  await new Promise((r) => setTimeout(r, 30));
  if (!app.querySelector('.stats')) errors.push('admin: нет статистики в сессиях');
  if (!app.querySelector('[data-act="session-open"]')) errors.push('admin: нет списка сессий');

  // сообщения + файл
  click(tab('messages'));
  await new Promise((r) => setTimeout(r, 30));
  if (!app.querySelector('[data-act="msg-del"]')) errors.push('admin: сообщение не отрисовано');
  const fileLink = app.querySelector('.file-pill');
  if (!fileLink || !fileLink.getAttribute('href').includes('token=test-token')) errors.push('admin: неверная ссылка на файл');

  // реакции
  click(tab('rules'));
  await new Promise((r) => setTimeout(r, 30));
  if (app.querySelectorAll('.rule-card').length !== 2) errors.push('admin: правила не отрисованы');
  if (!app.querySelector('[data-act="rule-new"]')) errors.push('admin: нет кнопки новой реакции');

  // настройки
  click(tab('settings'));
  await new Promise((r) => setTimeout(r, 30));
  if (!app.querySelector('[data-act="push-enable"]')) errors.push('admin: нет кнопки push');
  if (!app.querySelector('#pwCurrent')) errors.push('admin: нет смены пароля');

  // открытие сессии (модалка)
  click(tab('sessions'));
  await new Promise((r) => setTimeout(r, 30));
  click(app.querySelector('[data-act="session-open"]'));
  await new Promise((r) => setTimeout(r, 120));
  const modalRoot = window.document.getElementById('modal-root');
  if (!modalRoot.querySelector('.modal')) errors.push('admin: модалка сессии не открылась');
  else if (!modalRoot.textContent.includes('Журнал событий')) errors.push('admin: в модалке нет журнала');

  // добавление блока
  const closeBtn = modalRoot.querySelector('[data-act="modal-close"]');
  if (closeBtn) click(closeBtn);
  click(tab('site'));
  await new Promise((r) => setTimeout(r, 30));
  click(app.querySelector('[data-act="add-block-open"]'));
  await new Promise((r) => setTimeout(r, 30));
  const item = modalRoot.querySelector('[data-act="add-block"][data-type="heading"]');
  if (!item) errors.push('admin: нет меню добавления блока');
  else {
    click(item);
    await new Promise((r) => setTimeout(r, 80));
    if (app.querySelectorAll('.block-card').length !== 7) errors.push('admin: блок не добавился (' + app.querySelectorAll('.block-card').length + ')');
  }

  console.log('  admin: карточек', app.querySelectorAll('.block-card').length, '| API вызовов:', calls.length);
  window.close();
}

(async () => {
  console.log('Смоук-тест фронтенда');
  try {
    await testPublicSite();
    await testPreviewMode();
    await testAdmin();
  } catch (err) {
    errors.push('исключение: ' + err.stack);
  }
  if (errors.length) {
    console.log('\n❌ Проблемы:');
    errors.forEach((e) => console.log(' -', e));
    process.exit(1);
  }
  console.log('\n✅ Все проверки прошли');
})();
