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
    { id: 'b6', type: 'submit', props: { label: 'Отправить', successText: 'Готово' } },
    { id: 'b7', type: 'list', props: { items: 'Один\nДва', ordered: false } },
    { id: 'b8', type: 'quote', props: { text: 'Цитата', author: 'Автор' } },
    { id: 'b9', type: 'badge', props: { text: 'Новинка', tone: 'accent' } },
    { id: 'b10', type: 'note', props: { text: 'Заметка', tone: 'green' } },
    { id: 'b11', type: 'video', props: { url: 'https://youtu.be/dQw4w9WgXcQ' } },
    { id: 'b12', type: 'gallery', props: { images: ['/media/a.png', '/media/b.png'], columns: '2' } },
    { id: 'b13', type: 'contacts', props: { telegram: '@durov', phone: '+7 900 000-00-00' } },
    { id: 'b14', type: 'faq', props: { items: 'Вопрос? | Ответ' } },
    { id: 'b15', type: 'choices', props: { label: 'Что нужно?', options: 'Сайт\nБот', multiple: true } },
    { id: 'b16', type: 'map', props: { query: 'Мадрид', provider: 'google', height: 260 } },
    { id: 'b17', type: 'download', props: { fileId: 'abc123', fileName: 'price.pdf', fileSize: 20480, label: 'Скачать прайс', variant: 'primary' } },
    { id: 'b18', type: 'download', props: { fileId: '', url: 'https://example.com/doc.pdf', label: 'Внешний файл', variant: 'ghost' } }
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
  const dom = new JSDOM('<body><main id="root"></main><div id="toast"></div></body>', {
    url: 'http://localhost:3000/',
    runScripts: 'outside-only',
    pretendToBeVisual: true
  });
  const { window } = dom;
  trackErrors(window, 'site');
  window.fetch = async (url, opts) => {
    if (String(url).includes('/api/submit') && opts && opts.body && typeof opts.body.get === 'function') {
      window.__lastSubmit = {
        name: opts.body.get('name'),
        text: opts.body.get('text'),
        sid: opts.body.get('sid')
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => (String(url).includes('/api/site') ? siteFixture : { ok: true })
    };
  };
  if (!window.crypto.randomUUID) window.crypto.randomUUID = () => 'uuid-test';
  window.eval(read('public/site.js'));
  await new Promise((r) => setTimeout(r, 120));

  const root = window.document.getElementById('root');
  const buttons = root.querySelectorAll('button.btn');
  const inputs = root.querySelectorAll('[data-field]');
  const heading = root.querySelector('h1');

  if (!heading || heading.textContent !== 'Привет') errors.push('site: заголовок не отрисован');
  if (buttons.length !== 1) errors.push('site: кнопка «Отправить» не отрисована');
  if (buttons.length && buttons[0].dataset.action !== 'submit') errors.push('site: у кнопки неверное действие');
  if (!root.querySelector('[data-field="b3"]') || !root.querySelector('[data-field="b4"]') || !root.querySelector('[data-field="b5"]')) {
    errors.push('site: не отрисованы поля формы');
  }
  if (root.querySelectorAll('input[type="radio"][data-field], input[type="checkbox"][data-field]').length !== 2) {
    errors.push('site: варианты выбора отрисованы неверно');
  }
  if (root.querySelectorAll('.block').length !== siteFixture.blocks.length) {
    errors.push('site: блоков ' + root.querySelectorAll('.block').length + ' из ' + siteFixture.blocks.length);
  }
  const required = ['.blk-list', '.blk-quote', '.blk-badge', '.blk-note', '.blk-video', '.blk-gallery', '.blk-contacts', '.blk-faq', '.blk-choices', '.blk-map', '.download-meta'];
  required.forEach((sel) => { if (!root.querySelector(sel)) errors.push('site: не отрисован ' + sel); });
  const downloadLink = root.querySelector('a[href="/download/abc123"]');
  if (!downloadLink) errors.push('site: нет ссылки на файл для скачивания');
  else if (!/Скачать прайс/.test(downloadLink.textContent)) errors.push('site: неверная надпись у файла');
  if (!root.querySelector('a[href="https://example.com/doc.pdf"]')) errors.push('site: нет ссылки на внешний файл');
  if (!root.querySelector('.download-meta') || !/price\.pdf/.test(root.querySelector('.download-meta').textContent)) {
    errors.push('site: не показано имя файла');
  }
  if (window.document.getElementById('owner-badge')) errors.push('site: значок управления всё ещё на странице');
  if (window.document.body.classList.contains('preview')) errors.push('site: preview-режим включён без запроса');

  // клик по кнопке-отправке: пустая форма → тост «заполните»
  buttons[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 30));
  const toast = window.document.getElementById('toast');
  if (!toast.textContent) errors.push('site: нет реакции на пустую отправку');

  // заполняем форму: имя должно уйти отдельным полем
  const nameInput = root.querySelector('[data-field="b3"]');
  const textArea = root.querySelector('[data-field="b4"]');
  nameInput.value = 'Иван';
  textArea.value = 'Привет из теста';
  buttons[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));

  const sent = window.__lastSubmit;
  if (!sent) {
    errors.push('site: форма не отправилась');
  } else {
    if (sent.name !== 'Иван') errors.push('site: имя не ушло отдельным полем (name=' + sent.name + ')');
    if (!/Привет из теста/.test(sent.text || '')) errors.push('site: текст сообщения не ушёл');
    if (!/Сайт/.test(sent.text || '') && !sent.choiceTested) { /* выбор варианта проверяем отдельно ниже */ }
  }
  // выбор варианта
  const choice = root.querySelector('[data-field="b15"]');
  if (choice) {
    choice.checked = true;
    textArea.value = 'Хочу сайт';
    buttons[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
    const sent2 = window.__lastSubmit;
    if (!sent2 || !/Что нужно\?: Сайт/.test(sent2.text || '')) errors.push('site: выбранный вариант не попал в сообщение');
  }

  console.log('  site: блоков', root.querySelectorAll('.block').length, '| имя:', JSON.stringify(sent && sent.name), '| тост:', JSON.stringify(toast.textContent));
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
  if (root.querySelectorAll('.block').length !== siteFixture.blocks.length) errors.push('preview: блоки не отрисованы по сообщению');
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
    const method = (opts && opts.method) || 'GET';
    let body = { ok: true };
    if (u.endsWith('/api/admin/site') && method === 'PUT') {
      const parsed = JSON.parse(opts.body);
      body = { ok: true, site: parsed, savedAt: new Date().toISOString() };
    }
    else if (u.endsWith('/api/admin/site')) body = siteFixture;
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
  if (app.querySelectorAll('.block-card').length !== siteFixture.blocks.length) errors.push('admin: карточек блоков ' + app.querySelectorAll('.block-card').length);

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
  const sheetItems = modalRoot.querySelectorAll('[data-act="add-block"]');
  if (sheetItems.length < 20) errors.push('admin: в палитре мало блоков (' + sheetItems.length + ')');
  ['submit', 'gallery', 'choices', 'map', 'faq', 'contacts', 'video', 'download'].forEach((type) => {
    if (!modalRoot.querySelector('[data-act="add-block"][data-type="' + type + '"]')) {
      errors.push('admin: нет блока ' + type);
    }
  });
  if (!modalRoot.querySelector('[data-act="add-preset"]')) errors.push('admin: нет пресета формы');

  const item = modalRoot.querySelector('[data-act="add-block"][data-type="heading"]');
  if (!item) errors.push('admin: нет меню добавления блока');
  else {
    const before = app.querySelectorAll('.block-card').length;
    click(item);
    await new Promise((r) => setTimeout(r, 80));
    const after = app.querySelectorAll('.block-card').length;
    if (after !== before + 1) errors.push('admin: блок не добавился (' + before + ' → ' + after + ')');
  }

  // пресет «Форма» добавляет 5 блоков, включая кнопку отправки
  click(app.querySelector('[data-act="add-block-open"]'));
  await new Promise((r) => setTimeout(r, 40));
  const preset = modalRoot.querySelector('[data-act="add-preset"]');
  if (!preset) {
    errors.push('admin: нет кнопки пресета формы');
  } else {
    const beforePreset = app.querySelectorAll('.block-card').length;
    click(preset);
    await new Promise((r) => setTimeout(r, 80));
    const added = app.querySelectorAll('.block-card').length - beforePreset;
    if (added !== 5) errors.push('admin: пресет добавил ' + added + ' блоков вместо 5');
    const hasSubmit = window.__studio.state.site.blocks.some((b) => b.type === 'submit');
    if (!hasSubmit) errors.push('admin: в пресете нет блока «Отправить»');
    const submitBlock = window.__studio.state.site.blocks.find((b) => b.type === 'submit');
    if (!submitBlock || !submitBlock.props.label) errors.push('admin: у кнопки пресета нет надписи');
  }

  // крестик закрывает модалку
  click(app.querySelector('[data-act="add-block-open"]'));
  await new Promise((r) => setTimeout(r, 40));
  const closeX = modalRoot.querySelector('[data-act="modal-close"]');
  if (!closeX) errors.push('admin: нет крестика в модалке');
  else {
    click(closeX);
    await new Promise((r) => setTimeout(r, 40));
    if (modalRoot.querySelector('.modal')) errors.push('admin: крестик не закрывает модалку');
  }

  // меню блока: удаление работает
  const beforeDel = app.querySelectorAll('.block-card').length;
  const moreBtn = app.querySelector('[data-act="block-more"]');
  if (!moreBtn) {
    errors.push('admin: нет меню блока');
  } else {
    click(moreBtn);
    await new Promise((r) => setTimeout(r, 40));
    const delBtn = modalRoot.querySelector('[data-act="block-del"]');
    if (!delBtn) errors.push('admin: в меню блока нет удаления');
    else {
      click(delBtn);
      await new Promise((r) => setTimeout(r, 60));
      if (app.querySelectorAll('.block-card').length !== beforeDel - 1) errors.push('admin: блок не удалился');
      if (modalRoot.querySelector('.modal')) errors.push('admin: меню блока не закрылось');
    }
  }

  // шаблон формы применяется
  const tplBtn = app.querySelector('[data-act="templates"]');
  if (!tplBtn) {
    errors.push('admin: нет кнопки шаблонов');
  } else {
    click(tplBtn);
    await new Promise((r) => setTimeout(r, 40));
    const tpl = modalRoot.querySelector('[data-act="apply-template"][data-key="contact"]');
    if (!tpl) errors.push('admin: нет шаблона формы');
    else {
      click(tpl);
      await new Promise((r) => setTimeout(r, 80));
      const tplBlocks = window.__studio.state.site.blocks;
      if (!tplBlocks.some((b) => b.type === 'submit')) errors.push('admin: в шаблоне нет кнопки отправки');
      if (!tplBlocks.some((b) => b.type === 'input')) errors.push('admin: в шаблоне нет поля');
    }
  }

  // сохранение реакции работает
  click(tab('rules'));
  await new Promise((r) => setTimeout(r, 40));
  const beforeRules = window.__studio.state.site.rules.length;
  click(app.querySelector('[data-act="rule-new"]'));
  await new Promise((r) => setTimeout(r, 40));
  const saveRuleBtn = modalRoot.querySelector('[data-act="rule-save"]');
  if (!saveRuleBtn) {
    errors.push('admin: нет кнопки сохранения реакции');
  } else {
    click(saveRuleBtn);
    await new Promise((r) => setTimeout(r, 80));
    if (window.__studio.state.site.rules.length !== beforeRules + 1) errors.push('admin: реакция не добавилась');
    if (modalRoot.querySelector('.modal')) errors.push('admin: окно реакции не закрылось');
  }

  // резервная копия: импорт заменяет блоки
  click(tab('settings'));
  await new Promise((r) => setTimeout(r, 40));
  const importBtn = app.querySelector('[data-act="import-site"]');
  if (!importBtn) {
    errors.push('admin: нет кнопки загрузки копии');
  } else {
    click(importBtn);
    await new Promise((r) => setTimeout(r, 40));
    const importField = window.document.getElementById('importJson');
    const apply = modalRoot.querySelector('[data-act="import-apply"]');
    if (!importField || !apply) {
      errors.push('admin: не открылось окно импорта');
    } else {
      importField.value = JSON.stringify({
        title: 'Из копии',
        blocks: [
          { id: 'nb1', type: 'heading', props: { text: 'Копия' } },
          { id: 'nb2', type: 'submit', props: { label: 'Отправить' } }
        ],
        rules: []
      });
      click(apply);
      await new Promise((r) => setTimeout(r, 120));
      if (window.__studio.state.site.blocks.length !== 2) {
        errors.push('admin: импорт не применился (' + window.__studio.state.site.blocks.length + ' блоков)');
      }
      if (modalRoot.querySelector('.modal')) errors.push('admin: окно импорта не закрылось');
    }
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
