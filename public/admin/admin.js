/* Студия сайта — мобильное приложение управления */
(function () {
  'use strict';

  const app = document.getElementById('app');
  const toastEl = document.getElementById('toast');
  const modalRoot = document.getElementById('modal-root');

  const state = {
    token: null,
    me: null,
    tab: 'site',
    site: null,
    sessions: [],
    online: 0,
    messages: [],
    unread: 0,
    stats: {},
    selectedBlock: null,
    dirty: false,
    saving: false,
    savedAt: null,
    autoSaveTimer: null,
    previewTimer: null,
    stream: null,
    installPrompt: null,
    pushDevices: 0,
    lastSessionRefresh: 0
  };

  /* ============================ утилиты ============================ */
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const uid = (p) => (p || 'id') + '_' + Math.random().toString(36).slice(2, 9);

  function isNativeApp() {
    try { return !!(window.AndroidApp && window.AndroidApp.isNative && window.AndroidApp.isNative()); }
    catch (e) { return false; }
  }

  function toast(message, kind) {
    if (!message) return;
    toastEl.textContent = message;
    toastEl.className = 'toast show' + (kind === 'err' ? ' err' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { toastEl.className = 'toast'; }, 2600);
  }

  function relTime(iso) {
    if (!iso) return '—';
    const diff = Date.now() - new Date(iso).getTime();
    const s = Math.round(diff / 1000);
    if (s < 45) return 'только что';
    const m = Math.round(s / 60);
    if (m < 60) return m + ' мин назад';
    const h = Math.round(m / 60);
    if (h < 24) return h + ' ч назад';
    const d = Math.round(h / 24);
    if (d < 8) return d + ' дн назад';
    return new Date(iso).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' });
  }

  function clockTime(iso) {
    if (!iso) return '';
    return new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }

  function fmtSize(bytes) {
    if (!bytes && bytes !== 0) return '';
    if (bytes < 1024) return bytes + ' Б';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' КБ';
    return (bytes / 1024 / 1024).toFixed(1) + ' МБ';
  }

  function fileIcon(name, mime) {
    const m = (mime || '') + ' ' + (name || '');
    if (/image/i.test(m)) return '🖼';
    if (/video/i.test(m)) return '🎬';
    if (/audio/i.test(m)) return '🎵';
    if (/pdf/i.test(m)) return '📕';
    if (/zip|rar|7z/i.test(m)) return '🗜';
    if (/sheet|excel|csv/i.test(m)) return '📊';
    if (/word|document/i.test(m)) return '📄';
    return '📎';
  }

  function deviceIcon(device) {
    return device === 'mobile' ? '📱' : device === 'tablet' ? '📲' : device === 'desktop' ? '💻' : '🌐';
  }

  async function api(path, opts) {
    const options = opts || {};
    options.headers = Object.assign(
      { 'Content-Type': 'application/json' },
      options.headers || {},
      state.token ? { Authorization: 'Bearer ' + state.token } : {}
    );
    if (options.body && typeof options.body !== 'string' && !(options.body instanceof FormData)) {
      options.body = JSON.stringify(options.body);
    }
    if (options.body instanceof FormData) delete options.headers['Content-Type'];

    const res = await fetch(path, options);
    if (res.status === 401) {
      logoutLocal();
      throw new Error('Нужно войти заново');
    }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) throw new Error((data && data.error) || 'Ошибка ' + res.status);
    return data;
  }

  /* ============================ модальные окна ============================ */
  function modal(title, bodyHtml, opts) {
    const options = opts || {};
    closeModal();
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-head">
          <h2>${esc(title)}</h2>
          <button class="btn btn-icon-only" data-act="modal-close" aria-label="Закрыть">✕</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
      </div>`;
    wrap.addEventListener('click', (e) => { if (e.target === wrap) closeModal(); });
    modalRoot.appendChild(wrap);
    return wrap;
  }

  function closeModal() {
    modalRoot.innerHTML = '';
  }

  /* ============================ вход ============================ */
  function renderLogin() {
    document.body.classList.add('no-nav');
    app.innerHTML = `
      <div class="login-screen">
        <div class="login-logo">🎛</div>
        <h1>Студия сайта</h1>
        <p>Введите пароль, чтобы управлять сайтом.</p>
        <div class="field">
          <label for="pw">Пароль</label>
          <input id="pw" class="input pin-input" type="password" autocomplete="current-password" placeholder="••••••">
        </div>
        <button class="btn btn-primary btn-block" data-act="login">Войти</button>
        <p class="small muted" style="text-align:center">Доступ только у владельца сайта</p>
      </div>`;
    const input = document.getElementById('pw');
    input.focus();
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
  }

  async function doLogin() {
    const input = document.getElementById('pw');
    const password = input ? input.value : '';
    if (!password) return toast('Введите пароль', 'err');
    try {
      const data = await api('/api/admin/login', { method: 'POST', body: { password } });
      state.token = data.token;
      state.me = { changed: data.changed };
      localStorage.setItem('studio_token', data.token);
      await boot();
    } catch (err) {
      toast(err.message || 'Неверный пароль', 'err');
      if (input) { input.value = ''; input.focus(); }
    }
  }

  function logoutLocal() {
    state.token = null;
    localStorage.removeItem('studio_token');
    if (state.stream) { state.stream.close(); state.stream = null; }
    renderLogin();
  }

  async function logout() {
    try { await api('/api/admin/logout', { method: 'POST', body: {} }); } catch (e) {}
    logoutLocal();
  }

  /* ============================ оболочка ============================ */
  const TABS = [
    { id: 'site', icon: '🌐', label: 'Сайт' },
    { id: 'sessions', icon: '👁', label: 'Сессии' },
    { id: 'rules', icon: '⚡', label: 'Реакции' },
    { id: 'messages', icon: '💬', label: 'Сообщения' },
    { id: 'settings', icon: '⚙️', label: 'Ещё' }
  ];

  function renderShell() {
    document.body.classList.remove('no-nav');
    app.innerHTML = `
      <header class="app-header">
        <h1>Студия <span class="online-pill"><i class="dot on" id="onlineDot"></i><span id="onlineCount">0</span> онлайн</span></h1>
        <div class="header-spacer"></div>
        <button class="btn btn-icon-only" data-act="open-site" title="Открыть сайт">↗</button>
      </header>
      <main class="view" id="view"></main>
      <nav class="tabbar" id="tabbar">
        ${TABS.map((t) => `
          <button data-act="tab" data-tab="${t.id}" class="${t.id === state.tab ? 'active' : ''}" id="tab-${t.id}">
            <span class="ico">${t.icon}</span>${t.label}
            ${t.id === 'messages' ? '<span class="tab-badge" id="msgBadge" hidden>0</span>' : ''}
          </button>`).join('')}
      </nav>`;
  }

  function updateHeader() {
    const c = document.getElementById('onlineCount');
    if (c) c.textContent = state.online || 0;
    const badge = document.getElementById('msgBadge');
    if (badge) {
      badge.hidden = !state.unread;
      badge.textContent = state.unread > 99 ? '99+' : state.unread;
    }
    document.querySelectorAll('#tabbar button').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === state.tab);
    });
  }

  /* ============================ загрузка данных ============================ */
  async function loadSite() {
    state.site = await api('/api/admin/site');
    if (!state.selectedBlock && state.site.blocks.length) {
      state.selectedBlock = state.site.blocks[0].id;
    }
  }

  async function loadMessages() {
    const data = await api('/api/admin/messages');
    state.messages = data.messages || [];
    state.unread = data.unread || 0;
    updateHeader();
    if ('setAppBadge' in navigator) {
      try { state.unread ? await navigator.setAppBadge(state.unread) : await navigator.clearAppBadge(); } catch (e) {}
    }
  }

  async function loadSessions() {
    const data = await api('/api/admin/sessions');
    state.sessions = data.sessions || [];
    state.online = data.online || 0;
    updateHeader();
  }

  async function loadStats() {
    state.stats = await api('/api/admin/stats');
    state.online = state.stats.online || 0;
    state.pushDevices = state.stats.pushDevices || 0;
    updateHeader();
  }

  async function boot() {
    try {
      state.me = await api('/api/admin/me');
    } catch (e) {
      renderLogin();
      return;
    }
    renderShell();
    await Promise.all([loadSite(), loadMessages(), loadStats(), loadSessions()]).catch((e) => {
      console.error(e);
      toast(e.message, 'err');
    });
    renderTab();
    connectStream();
    setupServiceWorker();
    if (!state.me.changed) {
      setTimeout(() => {
        if (state.tab !== 'settings') toast('Смените пароль по умолчанию в настройках');
      }, 1400);
    }
  }

  /* ============================ описания блоков ============================ */
  const BLOCK_DEFS = {
    heading: {
      label: 'Заголовок', icon: '🅷',
      fields: [
        { key: 'text', type: 'textarea', label: 'Текст', rows: 2, def: 'Заголовок' },
        { key: 'level', type: 'select', label: 'Размер', options: [[1, 'Большой'], [2, 'Средний'], [3, 'Маленький']] }
      ],
      defaults: { text: 'Заголовок', level: 1 }
    },
    text: {
      label: 'Текст', icon: '¶',
      fields: [
        { key: 'text', type: 'textarea', label: 'Текст', rows: 4, def: 'Ваш текст' },
        { key: 'subtle', type: 'switch', label: 'Приглушённый цвет' }
      ],
      defaults: { text: 'Ваш текст', subtle: false }
    },
    button: {
      label: 'Кнопка', icon: '🔘',
      fields: [
        { key: 'label', type: 'text', label: 'Надпись', def: 'Кнопка' },
        { key: 'action', type: 'select', label: 'Действие', options: [['none', 'Ничего (только реакции)'], ['submit', 'Отправить мне данные'], ['link', 'Открыть ссылку']] },
        { key: 'url', type: 'text', label: 'Ссылка', ph: 'https://…' },
        { key: 'newTab', type: 'switch', label: 'Ссылка в новой вкладке', def: true },
        { key: 'successText', type: 'text', label: 'Сообщение после отправки', ph: 'Отправлено. Спасибо!', onlyAction: 'submit' },
        { key: 'fullWidth', type: 'switch', label: 'На всю ширину' },
        { key: 'variant', type: 'select', label: 'Стиль', options: [['primary', 'Основная'], ['ghost', 'Прозрачная']] }
      ],
      defaults: { label: 'Кнопка', action: 'none', variant: 'primary', fullWidth: false, newTab: true }
    },
    input: {
      label: 'Поле ввода', icon: '⌨️',
      fields: [
        { key: 'label', type: 'text', label: 'Подпись', def: 'Имя' },
        { key: 'placeholder', type: 'text', label: 'Подсказка', ph: 'Введите текст' },
        { key: 'inputType', type: 'select', label: 'Тип', options: [['text', 'Текст'], ['email', 'Email'], ['tel', 'Телефон'], ['number', 'Число']] }
      ],
      defaults: { label: 'Имя', placeholder: '', inputType: 'text' }
    },
    textarea: {
      label: 'Многострочное поле', icon: '📝',
      fields: [
        { key: 'label', type: 'text', label: 'Подпись', def: 'Сообщение' },
        { key: 'placeholder', type: 'text', label: 'Подсказка' },
        { key: 'rows', type: 'number', label: 'Высота (строк)', min: 2, max: 12, def: 4 }
      ],
      defaults: { label: 'Сообщение', placeholder: 'Напишите здесь…', rows: 4 }
    },
    file: {
      label: 'Прикрепить файл', icon: '📎',
      fields: [
        { key: 'label', type: 'text', label: 'Подпись', def: 'Файл' },
        { key: 'accept', type: 'text', label: 'Разрешённые типы', ph: 'image/*, application/pdf (пусто = любые)' }
      ],
      defaults: { label: 'Файл', accept: '' }
    },
    download: {
      label: 'Файл для скачивания', icon: '⬇️',
      fields: [
        { key: 'fileId', type: 'downloadFile', label: 'Файл' },
        { key: 'url', type: 'text', label: 'Или ссылка на файл', ph: 'https://… (не пропадёт при обновлении)' },
        { key: 'label', type: 'text', label: 'Надпись на кнопке', ph: 'Скачать прайс' },
        { key: 'description', type: 'text', label: 'Описание', ph: 'Необязательно' },
        { key: 'variant', type: 'select', label: 'Стиль', options: [['primary', 'Основная'], ['ghost', 'Прозрачная']] }
      ],
      defaults: { fileId: '', fileName: '', fileSize: 0, url: '', label: '', description: '', variant: 'primary' }
    },
    image: {
      label: 'Картинка', icon: '🖼',
      fields: [
        { key: 'src', type: 'image', label: 'Изображение' },
        { key: 'alt', type: 'text', label: 'Описание' },
        { key: 'width', type: 'range', label: 'Ширина, %', min: 20, max: 100, def: 100 }
      ],
      defaults: { src: '', alt: '', width: 100 }
    },
    divider: { label: 'Линия', icon: '➖', fields: [], defaults: {} },
    spacer: {
      label: 'Отступ', icon: '↕️',
      fields: [{ key: 'size', type: 'range', label: 'Высота, px', min: 4, max: 160, def: 24 }],
      defaults: { size: 24 }
    },
    html: {
      label: 'HTML', icon: '</>',
      fields: [{ key: 'html', type: 'textarea', label: 'Код', rows: 5, def: '<b>Привет</b>' }],
      defaults: { html: '' }
    },
    submit: {
      label: 'Кнопка «Отправить»', icon: '📮',
      fields: [
        { key: 'label', type: 'text', label: 'Надпись', def: 'Отправить' },
        { key: 'successText', type: 'text', label: 'Сообщение после отправки', ph: 'Отправлено. Спасибо!' },
        { key: 'variant', type: 'select', label: 'Стиль', options: [['primary', 'Основная'], ['ghost', 'Прозрачная']] },
        { key: 'fullWidth', type: 'switch', label: 'На всю ширину' }
      ],
      defaults: { label: 'Отправить', successText: 'Отправлено. Спасибо!', variant: 'primary', fullWidth: true }
    },
    list: {
      label: 'Список', icon: '📋',
      fields: [
        { key: 'items', type: 'textarea', label: 'Пункты (по одному в строке)', rows: 4, def: 'Первый пункт\nВторой пункт' },
        { key: 'ordered', type: 'switch', label: 'Нумерованный' }
      ],
      defaults: { items: 'Первый пункт\nВторой пункт', ordered: false }
    },
    quote: {
      label: 'Цитата', icon: '❝',
      fields: [
        { key: 'text', type: 'textarea', label: 'Текст', rows: 3, def: 'Короткая мысль, которую хочется выделить' },
        { key: 'author', type: 'text', label: 'Автор', ph: 'Необязательно' }
      ],
      defaults: { text: 'Короткая мысль, которую хочется выделить', author: '' }
    },
    badge: {
      label: 'Плашка', icon: '🏷',
      fields: [
        { key: 'text', type: 'text', label: 'Текст', def: 'Новинка' },
        { key: 'tone', type: 'select', label: 'Цвет', options: [['accent', 'Акцент'], ['green', 'Зелёный'], ['red', 'Красный'], ['neutral', 'Нейтральный']] }
      ],
      defaults: { text: 'Новинка', tone: 'accent' }
    },
    note: {
      label: 'Заметка', icon: '💡',
      fields: [
        { key: 'text', type: 'textarea', label: 'Текст', rows: 3, def: 'Важное сообщение в рамке' },
        { key: 'tone', type: 'select', label: 'Цвет', options: [['accent', 'Акцент'], ['green', 'Зелёный'], ['red', 'Красный'], ['neutral', 'Нейтральный']] }
      ],
      defaults: { text: 'Важное сообщение в рамке', tone: 'accent' }
    },
    video: {
      label: 'Видео', icon: '🎬',
      fields: [{ key: 'url', type: 'text', label: 'Ссылка', ph: 'https://youtu.be/… или .mp4' }],
      defaults: { url: '' }
    },
    gallery: {
      label: 'Галерея', icon: '🌄',
      fields: [
        { key: 'images', type: 'images', label: 'Фотографии' },
        { key: 'columns', type: 'select', label: 'Колонки', options: [['1', '1'], ['2', '2'], ['3', '3']] }
      ],
      defaults: { images: [], columns: '2' }
    },
    contacts: {
      label: 'Контакты', icon: '📇',
      fields: [
        { key: 'telegram', type: 'text', label: 'Telegram', ph: '@username' },
        { key: 'whatsapp', type: 'text', label: 'WhatsApp', ph: '+7 900 000-00-00' },
        { key: 'phone', type: 'text', label: 'Телефон', ph: '+7 900 000-00-00' },
        { key: 'email', type: 'text', label: 'E-mail', ph: 'mail@example.com' }
      ],
      defaults: { telegram: '', whatsapp: '', phone: '', email: '' }
    },
    faq: {
      label: 'Вопрос-ответ', icon: '❓',
      fields: [{ key: 'items', type: 'textarea', label: 'Строки «Вопрос | Ответ»', rows: 5, def: 'Как с вами связаться? | Напишите в Telegram\nСколько стоит? | Обсудим в личке' }],
      defaults: { items: 'Как с вами связаться? | Напишите в Telegram' }
    },
    choices: {
      label: 'Выбор варианта', icon: '☑️',
      fields: [
        { key: 'label', type: 'text', label: 'Подпись', def: 'Что вам нужно?' },
        { key: 'options', type: 'textarea', label: 'Варианты (по одному в строке)', rows: 4, def: 'Сайт\nБот\nПриложение' },
        { key: 'multiple', type: 'switch', label: 'Можно выбрать несколько' }
      ],
      defaults: { label: 'Что вам нужно?', options: 'Сайт\nБот\nПриложение', multiple: false }
    },
    map: {
      label: 'Карта', icon: '🗺',
      fields: [
        { key: 'query', type: 'text', label: 'Адрес или место', ph: 'Мадрид, Пуэрта-дель-Соль' },
        { key: 'provider', type: 'select', label: 'Карта', options: [['yandex', 'Яндекс'], ['google', 'Google']] },
        { key: 'height', type: 'range', label: 'Высота, px', min: 180, max: 480, def: 300 }
      ],
      defaults: { query: '', provider: 'yandex', height: 300 }
    }
  };

  const ACTION_DEFS = {
    bg: { label: 'Сменить фон страницы', fields: [{ key: 'color', type: 'color', label: 'Цвет', def: '#e8f0ff' }] },
    textColor: { label: 'Сменить цвет текста', fields: [{ key: 'color', type: 'color', label: 'Цвет', def: '#0b0d12' }] },
    accent: { label: 'Сменить цвет акцента', fields: [{ key: 'color', type: 'color', label: 'Цвет', def: '#4c7dff' }] },
    setText: {
      label: 'Изменить текст блока',
      fields: [{ key: 'target', type: 'blockTarget', label: 'Блок' }, { key: 'text', type: 'text', label: 'Новый текст' }]
    },
    show: { label: 'Показать блок', fields: [{ key: 'target', type: 'blockTarget', label: 'Блок' }] },
    hide: { label: 'Скрыть блок', fields: [{ key: 'target', type: 'blockTarget', label: 'Блок' }] },
    toggle: { label: 'Показать/скрыть блок', fields: [{ key: 'target', type: 'blockTarget', label: 'Блок' }] },
    toast: { label: 'Показать уведомление', fields: [{ key: 'text', type: 'text', label: 'Текст', def: 'Готово!' }] },
    navigate: { label: 'Перейти по ссылке', fields: [{ key: 'url', type: 'text', label: 'Ссылка', ph: 'https://…' }, { key: 'newTab', type: 'switch', label: 'В новой вкладке' }] },
    animate: {
      label: 'Анимация блока',
      fields: [
        { key: 'target', type: 'blockTarget', label: 'Блок' },
        { key: 'kind', type: 'select', label: 'Эффект', options: [['pulse', 'Пульс'], ['shake', 'Тряска'], ['bounce', 'Прыжок']] }
      ],
      defKind: 'pulse'
    },
    notify: { label: 'Отправить уведомление мне', fields: [{ key: 'text', type: 'text', label: 'Текст', def: 'Нажали на кнопку' }] }
  };

  const TRIGGER_DEFS = {
    click: { label: 'Клик по блоку', needTarget: true },
    hover: { label: 'Наведение на блок', needTarget: true },
    load: { label: 'Открытие страницы', needTarget: false },
    submit: { label: 'Отправка формы', needTarget: true }
  };

  function blockTitle(block) {
    const p = block.props || {};
    return p.text || p.label || p.fileName || p.alt || p.placeholder || p.query || p.url
      || (p.items ? String(p.items).split('\n')[0] : '')
      || BLOCK_DEFS[block.type]?.label || block.type;
  }

  function blockSummary(block) {
    const text = String(blockTitle(block)).replace(/\s+/g, ' ').slice(0, 48);
    return text.length > 44 ? text.slice(0, 44) + '…' : text;
  }

  /* ============================ аккордеон блоков ============================ */
  function blockFieldHtml(block, f) {
    const value = block.props[f.key] !== undefined ? block.props[f.key] : (f.def !== undefined ? f.def : '');
    const bind = `data-bind="block" data-id="${block.id}" data-key="${f.key}"`;
    if (f.onlyAction && block.props.action !== f.onlyAction) return '';

    switch (f.type) {
      case 'textarea':
        return `<div class="field"><label>${esc(f.label)}</label>
          <textarea class="input" rows="${f.rows || 3}" ${bind} placeholder="${esc(f.ph || '')}">${esc(value)}</textarea></div>`;
      case 'text':
        return `<div class="field"><label>${esc(f.label)}</label>
          <input class="input" type="text" ${bind} value="${esc(value)}" placeholder="${esc(f.ph || '')}"></div>`;
      case 'number':
        return `<div class="field"><label>${esc(f.label)}</label>
          <input class="input" type="number" ${bind} value="${esc(value)}" min="${f.min || 1}" max="${f.max || 99}"></div>`;
      case 'range':
        return `<div class="field"><label>${esc(f.label)}: <b>${esc(value)}</b></label>
          <input class="input" type="range" ${bind} value="${esc(value)}" min="${f.min || 0}" max="${f.max || 100}"></div>`;
      case 'select':
        return `<div class="field"><label>${esc(f.label)}</label>
          <select class="input" ${bind}>${f.options.map(([v, l]) =>
            `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(l)}</option>`).join('')}
          </select></div>`;
      case 'switch':
        return `<label class="row between" style="cursor:pointer">
          <span class="small">${esc(f.label)}</span>
          <span class="switch"><input type="checkbox" ${bind} ${value ? 'checked' : ''}><span></span></span>
        </label>`;
      case 'color':
        return `<div class="field"><label>${esc(f.label)}</label>
          <div class="row"><input class="input" type="color" ${bind} value="${esc(value)}" style="width:54px;flex:0 0 54px">
          <span class="mono muted">${esc(value)}</span></div></div>`;
      case 'image':
        return `<div class="field"><label>${esc(f.label)}</label>
          ${value ? `<img src="${esc(value)}" alt="" style="max-width:100%;border-radius:10px;max-height:140px;object-fit:cover">` : ''}
          <div class="row">
            <input class="input" type="text" ${bind} value="${esc(value)}" placeholder="Ссылка или загрузите файл">
            <button class="btn btn-sm" data-act="upload-image" data-id="${block.id}">Загрузить</button>
          </div></div>`;
      case 'downloadFile': {
        const hasFile = !!block.props.fileId;
        return `<div class="field"><label>${esc(f.label)}</label>
          ${!hasFile ? '<div class="hint" style="margin-bottom:8px">Можно загрузить файл сюда или указать внешнюю ссылку. Файлы, загруженные на сайт, пропадают при обновлении на бесплатном тарифе — ссылка (Google Drive, Яндекс.Диск) не пропадёт.</div>' : ''}
          ${hasFile ? `<div class="download-file">
            <span class="ico">📄</span>
            <span class="grow ellipsis small">${esc(block.props.fileName || 'Файл')}</span>
            <span class="small muted">${block.props.fileSize ? fmtSize(block.props.fileSize) : ''}</span>
            <button class="btn btn-icon-only" data-act="download-remove" data-id="${block.id}" title="Убрать файл">✕</button>
          </div>` : '<div class="hint" style="margin-bottom:8px">Файл ещё не выбран</div>'}
          <button class="btn btn-sm" data-act="download-upload" data-id="${block.id}">${hasFile ? 'Заменить файл' : 'Загрузить файл (до 50 МБ)'}</button>
        </div>`;
      }
      case 'images': {
        const list = Array.isArray(value) ? value : [];
        return `<div class="field"><label>${esc(f.label)}</label>
          <div class="img-grid">
            ${list.map((src, i) => `<div class="img-thumb">
              <img src="${esc(src)}" alt="">
              <button class="img-del" data-act="gallery-remove" data-id="${block.id}" data-key="${f.key}" data-index="${i}" title="Удалить">×</button>
            </div>`).join('')}
            <button class="img-add" data-act="gallery-add" data-id="${block.id}" data-key="${f.key}">+ Фото</button>
          </div></div>`;
      }
      default:
        return '';
    }
  }

  function renderBlockCard(block) {
    const def = BLOCK_DEFS[block.type] || { label: block.type, icon: '❓', fields: [] };
    const selected = state.selectedBlock === block.id;
    return `<div class="block-card ${selected ? 'selected' : ''}" data-block-card="${block.id}">
      <div class="block-head" data-act="select-block" data-id="${block.id}">
        <span>${def.icon}</span>
        <div class="grow">
          <div class="block-type">${esc(def.label)}</div>
          <div class="block-preview-text">${esc(blockSummary(block))}</div>
        </div>
        <div class="block-actions">
          <button class="btn btn-icon-only" data-act="block-up" data-id="${block.id}" title="Выше">↑</button>
          <button class="btn btn-icon-only" data-act="block-down" data-id="${block.id}" title="Ниже">↓</button>
          <button class="btn btn-icon-only" data-act="block-more" data-id="${block.id}" title="Ещё">⋯</button>
        </div>
      </div>
      ${selected ? `<div class="block-body">
        ${def.fields.map((f) => blockFieldHtml(block, f)).join('')}
        ${block.type === 'heading' || block.type === 'text' || block.type === 'button' ? '' : ''}
      </div>` : ''}
    </div>`;
  }

  /* ============================ вкладка «Сайт» ============================ */
  function renderSiteTab(view) {
    const site = state.site;
    if (!site) { view.innerHTML = '<div class="empty">Загрузка…</div>'; return; }

    const status = state.dirty
      ? '<span class="badge accent" id="saveStatus">Черновик</span>'
      : state.savedAt ? `<span class="badge green" id="saveStatus">Сохранено ${clockTime(state.savedAt)}</span>`
      : '<span class="badge" id="saveStatus">Без изменений</span>';

    view.innerHTML = `
      <div class="preview-wrap">
        <iframe id="previewFrame" src="/preview" title="Предпросмотр"></iframe>
        <div class="preview-toolbar">
          <span class="dot on"></span> Живой предпросмотр
          <div class="grow"></div>
          ${status}
          <button class="btn btn-sm" data-act="refresh-preview">↻</button>
        </div>
      </div>

      ${site.blocks.length ? `
      <div class="card-title">Блоки страницы <span class="muted">(${site.blocks.length})</span></div>
      <div id="blockList">${site.blocks.map(renderBlockCard).join('')}</div>
      ` : `
      <div class="card">
        <div class="empty" style="padding:16px 6px">
          <span class="big">📄</span>
          Пока это чистый белый лист.<br>Добавьте первый блок или готовый шаблон.
        </div>
        <button class="btn btn-primary btn-block" data-act="add-form">📮 Собрать форму «Отправить»</button>
        <div class="row" style="gap:8px;margin-top:8px">
          <button class="btn grow" data-act="add-block-open">+ Добавить блок</button>
          <button class="btn grow" data-act="templates">Шаблоны</button>
        </div>
      </div>
      `}

      <div class="card-title">Оформление</div>
      <div class="card">
        <div class="field" style="margin-bottom:10px"><label>Название сайта (вкладка браузера)</label>
          <input class="input" type="text" data-bind="site-title" value="${esc(site.title || '')}" placeholder="Мой сайт"></div>
        <div class="grid-2">
          <div class="field"><label>Фон</label><input class="input" type="color" data-bind="theme" data-key="bg" value="${esc(site.theme.bg)}" style="height:44px"></div>
          <div class="field"><label>Цвет текста</label><input class="input" type="color" data-bind="theme" data-key="text" value="${esc(site.theme.text)}" style="height:44px"></div>
          <div class="field"><label>Акцент (кнопки)</label><input class="input" type="color" data-bind="theme" data-key="accent" value="${esc(site.theme.accent)}" style="height:44px"></div>
          <div class="field"><label>Текст на акценте</label><input class="input" type="color" data-bind="theme" data-key="accentText" value="${esc(site.theme.accentText)}" style="height:44px"></div>
        </div>
        <hr class="hr">
        <div class="grid-2">
          <div class="field"><label>Шрифт</label>
            <select class="input" data-bind="theme" data-key="font">
              ${[['system', 'Системный'], ['serif', 'Serif'], ['mono', 'Моно'], ['rounded', 'Округлый']].map(([v, l]) =>
                `<option value="${v}" ${site.theme.font === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select></div>
          <div class="field"><label>Выравнивание</label>
            <select class="input" data-bind="theme" data-key="align">
              ${[['left', 'Слева'], ['center', 'По центру'], ['right', 'Справа']].map(([v, l]) =>
                `<option value="${v}" ${site.theme.align === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select></div>
        </div>
        <div class="field" style="margin-top:10px"><label>Скругление блоков: <b>${site.theme.radius}px</b></label>
          <input class="input" type="range" min="0" max="32" data-bind="theme" data-key="radius" value="${site.theme.radius}"></div>
        <div class="field"><label>Ширина контента: <b>${site.theme.maxWidth}px</b></label>
          <input class="input" type="range" min="360" max="1100" step="20" data-bind="theme" data-key="maxWidth" value="${site.theme.maxWidth}"></div>
        <div class="field"><label>Отступы: <b>${site.theme.padding}px</b></label>
          <input class="input" type="range" min="8" max="64" data-bind="theme" data-key="padding" value="${site.theme.padding}"></div>
      </div>

      ${site.blocks.length ? `<button class="btn btn-block" data-act="add-block-open">+ Добавить блок</button>` : ''}
      ${site.blocks.length ? `<button class="btn btn-block btn-ghost" style="margin-top:8px" data-act="templates">Шаблоны страницы</button>` : ''}

      <div class="save-bar">
        <button class="btn btn-primary grow" data-act="save-site" ${state.saving ? 'disabled' : ''}>${state.saving ? 'Сохраняем…' : 'Сохранить'}</button>
        <button class="btn" data-act="open-site">Открыть ↗</button>
      </div>`;

    const frame = document.getElementById('previewFrame');
    if (frame) {
      frame.addEventListener('load', () => sendPreview());
    }
  }

  function renderBlocksOnly() {
    const list = document.getElementById('blockList');
    if (!list || !state.site) return;
    list.innerHTML = state.site.blocks.map(renderBlockCard).join('');
  }

  function sendPreview() {
    const frame = document.getElementById('previewFrame');
    if (!frame || !frame.contentWindow || !state.site) return;
    frame.contentWindow.postMessage({ type: 'site:preview', site: state.site }, '*');
    if (state.selectedBlock) frame.contentWindow.postMessage({ type: 'site:select', id: state.selectedBlock }, '*');
  }

  function schedulePreview() {
    clearTimeout(state.previewTimer);
    state.previewTimer = setTimeout(sendPreview, 180);
  }

  function markDirty() {
    state.dirty = true;
    clearTimeout(state.autoSaveTimer);
    state.autoSaveTimer = setTimeout(() => { saveSite(true); }, 2200);
    const badge = document.getElementById('saveStatus');
    if (badge) { badge.className = 'badge accent'; badge.textContent = 'Черновик'; }
  }

  async function saveSite(silent) {
    if (!state.site) return;
    state.saving = true;
    try {
      const data = await api('/api/admin/site', { method: 'PUT', body: state.site });
      state.site = data.site;
      state.savedAt = data.savedAt;
      state.dirty = false;
      clearTimeout(state.autoSaveTimer);
      if (!silent) toast('Сайт сохранён');
      const statusEl = document.getElementById('saveStatus');
      if (statusEl) {
        statusEl.className = 'badge green';
        statusEl.textContent = 'Сохранено ' + clockTime(state.savedAt);
      }
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      state.saving = false;
    }
  }

  function addBlock(type) {
    const def = BLOCK_DEFS[type];
    if (!def) return;
    const block = { id: uid('b'), type, props: Object.assign({}, def.defaults) };
    state.site.blocks.push(block);
    state.selectedBlock = block.id;
    markDirty();
    schedulePreview();
    renderTab();
    setTimeout(() => {
      const card = document.querySelector(`[data-block-card="${block.id}"]`);
      if (card && typeof card.scrollIntoView === 'function') {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
  }

  function moveBlock(id, dir) {
    const blocks = state.site.blocks;
    const i = blocks.findIndex((b) => b.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= blocks.length) return;
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
    markDirty();
    schedulePreview();
    renderTab();
  }

  function addFormPreset() {
    if (!state.site) return;
    const make = (type, props) => ({
      id: uid('b'),
      type,
      props: Object.assign({}, BLOCK_DEFS[type].defaults, props || {})
    });
    const blocks = [
      make('input', { label: 'Ваше имя', placeholder: 'Как вас зовут' }),
      make('input', { label: 'Контакт', placeholder: 'Телефон, e-mail или @telegram' }),
      make('textarea', { label: 'Сообщение', placeholder: 'Что нужно?' }),
      make('file', { label: 'Файл (необязательно)' }),
      make('submit', {})
    ];
    state.site.blocks.push(...blocks);
    state.selectedBlock = blocks[blocks.length - 1].id;
    closeModal();
    markDirty();
    schedulePreview();
    renderTab();
    toast('Форма готова: кнопка «Отправить» уже настроена');
  }

  function uploadDownload(blockId) {
    const block = state.site.blocks.find((b) => b.id === blockId);
    if (!block) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const fd = new FormData();
      fd.append('file', file);
      try {
        toast('Загружаем файл…');
        const data = await api('/api/admin/upload-download', { method: 'POST', body: fd, headers: {} });
        block.props.fileId = data.id;
        block.props.fileName = data.name;
        block.props.fileSize = data.size;
        if (!block.props.label) block.props.label = 'Скачать ' + String(data.name || '').replace(/\.[^.]+$/, '');
        markDirty();
        schedulePreview();
        renderBlocksOnly();
        toast('Файл прикреплён — его можно скачать с сайта');
      } catch (err) {
        toast(err.message, 'err');
      }
    };
    input.click();
  }

  function galleryAdd(blockId, key) {
    const block = state.site.blocks.find((b) => b.id === blockId);
    if (!block) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;
    input.onchange = async () => {
      const files = Array.from(input.files || []);
      if (!files.length) return;
      if (!Array.isArray(block.props[key])) block.props[key] = [];
      toast('Загружаем…');
      for (const file of files) {
        const fd = new FormData();
        fd.append('file', file);
        try {
          const data = await api('/api/admin/upload', { method: 'POST', body: fd, headers: {} });
          block.props[key].push(data.url);
        } catch (err) {
          toast(err.message, 'err');
        }
      }
      markDirty();
      schedulePreview();
      renderBlocksOnly();
      toast('Фотографии добавлены');
    };
    input.click();
  }

  function galleryRemove(blockId, key, index) {
    const block = state.site.blocks.find((b) => b.id === blockId);
    if (!block || !Array.isArray(block.props[key])) return;
    block.props[key].splice(index, 1);
    markDirty();
    schedulePreview();
    renderBlocksOnly();
  }

  function openBlockMenu(id) {
    const block = state.site.blocks.find((b) => b.id === id);
    if (!block) return;
    modal('Блок: ' + (BLOCK_DEFS[block.type]?.label || block.type), `
      <div class="stack">
        <button class="btn btn-block" data-act="block-hidden" data-id="${id}">${block.props.hidden ? '👁 Показать блок' : '🙈 Скрыть блок'}</button>
        <button class="btn btn-block" data-act="block-dup" data-id="${id}">⧉ Дублировать</button>
        <button class="btn btn-block btn-danger" data-act="block-del" data-id="${id}">🗑 Удалить блок</button>
      </div>`, {});
  }

  function uploadImage(blockId) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const fd = new FormData();
      fd.append('file', file);
      try {
        toast('Загружаем…');
        const data = await api('/api/admin/upload', { method: 'POST', body: fd, headers: {} });
        const block = state.site.blocks.find((b) => b.id === blockId);
        if (block) {
          block.props.src = data.url;
          markDirty();
          schedulePreview();
          renderTab();
          toast('Картинка добавлена');
        }
      } catch (err) {
        toast(err.message, 'err');
      }
    };
    input.click();
  }

  /* ============================ вкладка «Сессии» ============================ */
  function renderSessionsTab(view) {
    const s = state.stats;
    view.innerHTML = `
      <div class="stats">
        <div class="stat"><b>${s.online || 0}</b><span>онлайн</span></div>
        <div class="stat"><b>${s.sessions || 0}</b><span>сессий</span></div>
        <div class="stat"><b>${s.viewsToday || 0}</b><span>просмотров</span></div>
        <div class="stat"><b>${s.unread || 0}</b><span>новых</span></div>
      </div>
      <div class="row between" style="margin:2px 2px 8px">
        <div class="card-title" style="margin:0">Активность посетителей</div>
        <div class="row" style="gap:4px">
          <button class="btn btn-sm" data-act="refresh-sessions">↻</button>
          ${state.sessions.length ? '<button class="btn btn-sm btn-danger" data-act="clear-sessions">Очистить</button>' : ''}
        </div>
      </div>
      <div id="sessionsList">${sessionsListHtml()}</div>`;
  }

  function sessionsListHtml() {
    if (!state.sessions.length) {
      return `<div class="card"><div class="empty"><span class="big">👀</span>Пока никто не заходил.<br>Откройте сайт — сессия появится здесь.</div></div>`;
    }
    return state.sessions.map((s) => `
      <div class="list-item" data-act="session-open" data-id="${s.id}">
        <div class="avatar">${deviceIcon(s.device)}</div>
        <div class="grow">
          <div class="row between">
            <b style="font-size:14px">${esc(s.os || 'Устройство')} · ${esc(s.browser || '')}</b>
            ${s.online ? '<span class="badge green">онлайн</span>' : `<span class="badge">${esc(relTime(s.lastSeen))}</span>`}
          </div>
          <div class="small muted ellipsis">${esc(s.ip || '')} ${s.pageviews ? '· ' + s.pageviews + ' просм.' : ''} ${s.events ? '· ' + s.events + ' событий' : ''}</div>
          ${s.unread ? `<div class="small" style="color:var(--accent-2);font-weight:600">✉ ${s.unread} сообщ. в этой сессии</div>` : ''}
        </div>
      </div>`).join('');
  }

  async function openSession(id) {
    try {
      const data = await api('/api/admin/sessions/' + encodeURIComponent(id));
      const s = data.session;
      const msgs = data.messages || [];
      const events = (s.events || []).slice(-40).reverse();
      modal('Сессия', `
        <div class="stack">
          <div class="card tight">
            <div class="row between"><b>${esc(s.os)} · ${esc(s.browser)}</b>${s.online ? '<span class="badge green">онлайн</span>' : ''}</div>
            <div class="small muted" style="margin-top:4px">IP ${esc(s.ip || '—')} · ${esc(s.device || '')} ${s.screen ? '· ' + esc(s.screen) : ''}</div>
            <div class="small muted">Первый визит: ${esc(relTime(s.firstSeen))} · последний: ${esc(relTime(s.lastSeen))}</div>
            <div class="small muted">Просмотров: ${s.pageviews} · Язык: ${esc(s.lang || '—')}</div>
          </div>
          ${msgs.length ? `<div>
            <div class="card-title" style="margin-top:4px">Сообщения этой сессии</div>
            ${msgs.map((m) => `<div class="card tight"><div class="small">${esc(m.text || '(без текста)')}</div>
              <div class="small muted">${esc(relTime(m.createdAt))}${m.files.length ? ' · 📎 ' + m.files.length : ''}</div></div>`).join('')}
          </div>` : ''}
          <div>
            <div class="card-title" style="margin-top:4px">Журнал событий</div>
            <div class="timeline">
              ${events.length ? events.map((e) => `<div class="tl-item">
                <span class="tl-time">${clockTime(e.t)}</span>
                <span><b>${esc(eventName(e.type))}</b>${e.detail ? ' — ' + esc(e.detail) : ''}</span>
              </div>`).join('') : '<div class="small muted">Событий нет</div>'}
            </div>
          </div>
          <button class="btn btn-block btn-danger" data-act="session-del" data-id="${esc(s.id)}">Удалить сессию</button>
        </div>`, {});
    } catch (err) {
      toast(err.message, 'err');
    }
  }

  function eventName(type) {
    const map = { view: 'Открыл страницу', click: 'Клик', submit: 'Отправил форму', heartbeat: 'Активность', event: 'Событие' };
    return map[type] || type;
  }

  /* ============================ вкладка «Реакции» ============================ */
  function ruleSummary(rule) {
    const trig = TRIGGER_DEFS[rule.trigger?.type]?.label || rule.trigger?.type || '—';
    const targetBlock = state.site.blocks.find((b) => b.id === rule.trigger?.target);
    const action = ACTION_DEFS[rule.action?.type]?.label || rule.action?.type || '—';
    return {
      trigger: trig + (targetBlock ? ': ' + blockSummary(targetBlock) : ''),
      action: action + describeActionParams(rule.action)
    };
  }

  function describeActionParams(action) {
    if (!action) return '';
    const p = action.params || {};
    const block = (id) => {
      const b = state.site.blocks.find((x) => x.id === id);
      return b ? ' «' + blockSummary(b) + '»' : '';
    };
    switch (action.type) {
      case 'bg': case 'textColor': case 'accent': return p.color ? ' → ' + p.color : '';
      case 'setText': return (p.target ? block(p.target) : '') + (p.text ? ': «' + String(p.text).slice(0, 24) + '»' : '');
      case 'show': case 'hide': case 'toggle': return block(p.target);
      case 'toast': return p.text ? ': «' + String(p.text).slice(0, 28) + '»' : '';
      case 'navigate': return p.url ? ': ' + String(p.url).slice(0, 30) : '';
      case 'animate': return block(p.target);
      case 'notify': return p.text ? ': «' + String(p.text).slice(0, 28) + '»' : '';
      default: return '';
    }
  }

  function renderRulesTab(view) {
    const rules = state.site.rules || [];
    view.innerHTML = `
      <div class="card-title">Реакции сайта <span class="muted">(${rules.length})</span></div>
      <div class="hint" style="margin-bottom:10px">
        Реакция = <b>событие</b> → <b>действие</b>. Например: клик по кнопке меняет фон страницы или присылает вам уведомление.
      </div>
      ${rules.length ? rules.map((r) => {
        const sum = ruleSummary(r);
        return `<div class="rule-card">
          <div class="row between" style="margin-bottom:6px">
            <div class="rule-flow">
              <span class="rule-step">${esc(sum.trigger)}</span>
              <span class="rule-arrow">→</span>
              <span class="rule-step">${esc(sum.action)}</span>
            </div>
            <label class="switch"><input type="checkbox" data-bind="rule-enabled" data-id="${r.id}" ${r.enabled !== false ? 'checked' : ''}><span></span></label>
          </div>
          <div class="row" style="gap:6px">
            <button class="btn btn-sm" data-act="rule-edit" data-id="${r.id}">Изменить</button>
            <button class="btn btn-sm btn-danger" data-act="rule-del" data-id="${r.id}">Удалить</button>
          </div>
        </div>`;
      }).join('') : `<div class="card"><div class="empty"><span class="big">⚡</span>Реакций пока нет</div></div>`}
      <button class="btn btn-primary btn-block" data-act="rule-new" style="margin-top:6px">+ Новая реакция</button>`;
  }

  function targetOptions(selected) {
    return `<option value="*" ${!selected || selected === '*' ? 'selected' : ''}>Любой блок</option>` +
      state.site.blocks.map((b) => `<option value="${esc(b.id)}" ${selected === b.id ? 'selected' : ''}>${esc(blockSummary(b))} (${esc(BLOCK_DEFS[b.type]?.label || b.type)})</option>`).join('');
  }

  function actionFieldsHtml(type, params) {
    const def = ACTION_DEFS[type];
    if (!def) return '';
    const p = params || {};
    return def.fields.map((f) => {
      const value = p[f.key] !== undefined ? p[f.key] : (f.def !== undefined ? f.def : '');
      const bind = `data-rule-field="${f.key}"`;
      switch (f.type) {
        case 'color':
          return `<div class="field"><label>${esc(f.label)}</label><input class="input" type="color" ${bind} value="${esc(value)}" style="height:44px"></div>`;
        case 'blockTarget':
          return `<div class="field"><label>${esc(f.label)}</label><select class="input" ${bind}>${targetOptions(p[f.key])}</select></div>`;
        case 'select':
          return `<div class="field"><label>${esc(f.label)}</label><select class="input" ${bind}>${f.options.map(([v, l]) =>
            `<option value="${esc(v)}" ${String(value) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
        case 'switch':
          return `<label class="row between"><span class="small">${esc(f.label)}</span>
            <span class="switch"><input type="checkbox" ${bind} ${value ? 'checked' : ''}><span></span></span></label>`;
        default:
          return `<div class="field"><label>${esc(f.label)}</label><input class="input" type="text" ${bind} value="${esc(value)}" placeholder="${esc(f.ph || '')}"></div>`;
      }
    }).join('');
  }

  function openRuleEditor(ruleId) {
    const existing = ruleId ? state.site.rules.find((r) => r.id === ruleId) : null;
    const rule = existing || { id: uid('r'), enabled: true, trigger: { type: 'click', target: '*' }, action: { type: 'bg', params: { color: '#e8f0ff' } } };

    modal(existing ? 'Изменить реакцию' : 'Новая реакция', `
      <div class="stack">
        <div class="field"><label>Событие</label>
          <select class="input" id="ruleTriggerType">
            ${Object.entries(TRIGGER_DEFS).map(([k, v]) =>
              `<option value="${k}" ${rule.trigger.type === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
          </select>
        </div>
        <div class="field" id="ruleTriggerTargetWrap" ${TRIGGER_DEFS[rule.trigger.type]?.needTarget ? '' : 'hidden'}>
          <label>По какому блоку</label>
          <select class="input" id="ruleTriggerTarget">${targetOptions(rule.trigger.target)}</select>
        </div>
        <div class="field"><label>Действие</label>
          <select class="input" id="ruleActionType">
            ${Object.entries(ACTION_DEFS).map(([k, v]) =>
              `<option value="${k}" ${rule.action.type === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
          </select>
        </div>
        <div id="ruleActionFields" class="stack">${actionFieldsHtml(rule.action.type, rule.action.params)}</div>
        <button class="btn btn-primary btn-block" data-act="rule-save" data-id="${rule.id}">${existing ? 'Сохранить реакцию' : 'Добавить реакцию'}</button>
      </div>`);

    const triggerSelect = document.getElementById('ruleTriggerType');
    const targetWrap = document.getElementById('ruleTriggerTargetWrap');
    triggerSelect.addEventListener('change', () => {
      targetWrap.hidden = !TRIGGER_DEFS[triggerSelect.value].needTarget;
    });
    const actionSelect = document.getElementById('ruleActionType');
    actionSelect.addEventListener('change', () => {
      document.getElementById('ruleActionFields').innerHTML = actionFieldsHtml(actionSelect.value, {});
    });
    // сохраняем черновик для редактирования
    state.ruleDraftId = rule.id;
  }

  function saveRuleFromModal(ruleId) {
    const triggerType = document.getElementById('ruleTriggerType').value;
    const actionType = document.getElementById('ruleActionType').value;
    const triggerTarget = TRIGGER_DEFS[triggerType].needTarget
      ? document.getElementById('ruleTriggerTarget').value
      : null;
    const params = {};
    document.querySelectorAll('[data-rule-field]').forEach((input) => {
      const key = input.dataset.ruleField;
      params[key] = input.type === 'checkbox' ? input.checked : input.value;
    });

    const rule = {
      id: ruleId,
      enabled: true,
      trigger: { type: triggerType, target: triggerTarget },
      action: { type: actionType, params }
    };

    const idx = state.site.rules.findIndex((r) => r.id === ruleId);
    if (idx >= 0) {
      rule.enabled = state.site.rules[idx].enabled;
      state.site.rules[idx] = rule;
    } else {
      state.site.rules.push(rule);
    }
    closeModal();
    markDirty();
    schedulePreview();
    if (state.tab === 'rules') renderTab();
    toast('Реакция добавлена');
  }

  /* ============================ вкладка «Сообщения» ============================ */
  function renderMessagesTab(view) {
    const list = state.messages;
    view.innerHTML = `
      <div class="row between" style="margin:2px 2px 10px">
        <div class="card-title" style="margin:0">Входящие ${state.unread ? `<span class="badge red">${state.unread}</span>` : ''}</div>
        <button class="btn btn-sm" data-act="refresh-messages">↻</button>
      </div>
      ${list.length ? list.map(msgCard).join('') : `
        <div class="card"><div class="empty"><span class="big">📭</span>Сообщений пока нет.<br>
        Добавьте на сайт поля и кнопку «Отправить» — всё придёт сюда.</div></div>`}
      <div class="hint" style="margin-top:12px">
        💡 Включите уведомления в «Ещё», чтобы сообщение приходило на телефон, даже когда приложение закрыто.
      </div>`;
  }

  function msgCard(m) {
    const files = m.files || [];
    return `<div class="card ${m.read ? '' : 'unread'}">
      <div class="row between" style="margin-bottom:5px">
        <b style="font-size:13.5px">${m.name ? esc(m.name) : 'Посетитель сайта'}</b>
        <span class="small muted">${esc(relTime(m.createdAt))}</span>
      </div>
      ${m.text ? `<div class="pre" style="font-size:14.5px">${esc(m.text)}</div>` : ''}
      ${files.map((f) => `
        <a class="file-pill" href="/api/admin/files/${encodeURIComponent(m.id)}/${encodeURIComponent(f.id)}?download=1&token=${encodeURIComponent(state.token)}">
          <span class="ico">${fileIcon(f.name, f.mime)}</span>
          <span class="grow ellipsis">${esc(f.name)}</span>
          <span class="small muted">${fmtSize(f.size)}</span>
        </a>`).join('')}
      <div class="row" style="gap:6px;margin-top:9px">
        <button class="btn btn-sm" data-act="msg-read" data-id="${esc(m.id)}" data-read="${m.read ? '0' : '1'}">${m.read ? 'Вернуть в новые' : 'Прочитано'}</button>
        <button class="btn btn-sm" data-act="msg-open-session" data-sid="${esc(m.sessionId || '')}">Сессия</button>
        <div class="grow"></div>
        <button class="btn btn-sm btn-danger" data-act="msg-del" data-id="${esc(m.id)}">Удалить</button>
      </div>
    </div>`;
  }

  /* ============================ вкладка «Ещё» ============================ */
  function renderSettingsTab(view) {
    const changed = state.me && state.me.changed;
    view.innerHTML = `
      <div class="card-title">Уведомления на телефон</div>
      <div class="card">
        <div class="row between">
          <div class="grow">
            <b style="font-size:14px">Push-уведомления</b>
            <div class="small muted">Приходят при новом сообщении с сайта. Устройств: ${state.pushDevices}</div>
          </div>
          <span class="badge ${state.pushDevices ? 'green' : ''}">${state.pushDevices ? 'вкл' : 'выкл'}</span>
        </div>
        <div class="row" style="gap:8px;margin-top:10px">
          <button class="btn btn-primary grow" data-act="push-enable">Включить на этом телефоне</button>
          <button class="btn" data-act="push-test">Тест</button>
        </div>
        <div class="hint" style="margin-top:10px">
          В приложении для Android уведомления работают через системный канал. В браузере — через уведомления Chrome (нужен HTTPS).
        </div>
      </div>

      <div class="card-title">Доступ</div>
      <div class="card">
        ${changed ? '' : '<div class="hint" style="margin-bottom:10px;border-color:rgba(255,176,32,.4)">⚠ Вы используете пароль по умолчанию. Смените его.</div>'}
        <div class="field"><label>Текущий пароль</label><input class="input" type="password" id="pwCurrent" autocomplete="current-password" placeholder="••••••"></div>
        <div class="field" style="margin-top:8px"><label>Новый пароль</label><input class="input" type="password" id="pwNew" autocomplete="new-password" placeholder="минимум 4 символа"></div>
        <button class="btn btn-block" data-act="password-save" style="margin-top:10px">Сменить пароль</button>
        <hr class="hr">
        <button class="btn btn-block btn-ghost" data-act="logout">Выйти на этом устройстве</button>
      </div>

      <div class="card-title">Приложение</div>
      <div class="card">
        ${isNativeApp() ? `
        <div class="row between">
          <div class="grow">
            <b style="font-size:14px">Приложение Android</b>
            <div class="small muted">Сервер: ${esc(location.origin)}</div>
          </div>
          <span class="badge green">APK</span>
        </div>
        <div class="row" style="gap:8px;margin-top:10px">
          <button class="btn grow" data-act="native-settings">Сменить адрес сервера</button>
          <button class="btn grow" data-act="native-permission">Разрешить уведомления</button>
        </div>
        ` : `
        <div class="small muted">Установите студию на главный экран — она откроется как обычное приложение.</div>
        <div class="row" style="gap:8px;margin-top:10px">
          <button class="btn btn-primary grow" data-act="install">Установить приложение</button>
          <button class="btn" data-act="open-site">Открыть сайт</button>
        </div>`}
        <hr class="hr">
        <div class="row between small">
          <span class="muted">Адрес сайта</span>
          <a href="/" class="mono">${esc(location.origin)}</a>
        </div>
        <div class="row" style="gap:8px;margin-top:10px">
          <button class="btn btn-sm grow" data-act="copy-url">Скопировать ссылку сайта</button>
          <button class="btn btn-sm grow" data-act="copy-admin">Скопировать ссылку студии</button>
        </div>
      </div>

      <div class="card-title">Данные сайта</div>
      <div class="card">
        <div class="small muted">Резервная копия блоков и реакций в виде текста. Пригодится перед деплоем: на бесплатном тарифе данные сбрасываются.</div>
        <div class="row" style="gap:8px;margin-top:10px">
          <button class="btn grow" data-act="export-site">Сохранить копию</button>
          <button class="btn grow" data-act="import-site">Загрузить копию</button>
        </div>
      </div>

      <div class="card-title">Сводка</div>
      <div class="card tight">
        <div class="row between small"><span class="muted">Блоков на сайте</span><b>${state.stats.blocks || 0}</b></div>
        <div class="row between small" style="margin-top:6px"><span class="muted">Реакций</span><b>${state.stats.rules || 0}</b></div>
        <div class="row between small" style="margin-top:6px"><span class="muted">Сессий</span><b>${state.stats.sessions || 0}</b></div>
        <div class="row between small" style="margin-top:6px"><span class="muted">Сообщений</span><b>${state.stats.messages || 0}</b></div>
      </div>

      <p class="small muted" style="text-align:center;margin-top:18px">Студия сайта · работает на вашем сервере</p>`;
  }

  /* ============================ резервная копия ============================ */
  function openExportModal() {
    api('/api/admin/site').then((site) => {
      const json = JSON.stringify({ title: site.title, theme: site.theme, blocks: site.blocks, rules: site.rules }, null, 2);
      modal('Резервная копия', `
        <div class="stack">
          <div class="hint">Скопируйте текст и сохраните в заметках. После деплоя его можно вставить в «Загрузить копию».</div>
          <textarea class="input" id="exportJson" rows="10" readonly>${esc(json)}</textarea>
          <button class="btn btn-primary btn-block" data-act="copy-export">Скопировать копию</button>
        </div>`, {});
    }).catch((err) => toast(err.message, 'err'));
  }

  function openImportModal() {
    modal('Загрузить копию', `
      <div class="stack">
        <div class="hint">Вставьте текст копии — блоки и реакции заменятся.</div>
        <textarea class="input" id="importJson" rows="10" placeholder='{"title":"Мой сайт","blocks":[…],"rules":[]}'></textarea>
        <button class="btn btn-primary btn-block" data-act="import-apply">Применить</button>
      </div>`, {});
  }

  async function applyImport() {
    const field = document.getElementById('importJson');
    if (!field || !field.value.trim()) return toast('Вставьте текст копии', 'err');
    let data;
    try {
      data = JSON.parse(field.value);
    } catch (err) {
      return toast('Не получилось прочитать копию: неверный JSON', 'err');
    }
    if (!data || !Array.isArray(data.blocks)) return toast('В копии нет блоков', 'err');
    try {
      const res = await api('/api/admin/site', {
        method: 'PUT',
        body: {
          title: data.title || state.site.title,
          theme: Object.assign({}, state.site.theme, data.theme || {}),
          blocks: data.blocks,
          rules: Array.isArray(data.rules) ? data.rules : []
        }
      });
      state.site = res.site || Object.assign({}, state.site, { blocks: data.blocks, rules: data.rules || [] });
      state.selectedBlock = state.site.blocks[0] ? state.site.blocks[0].id : null;
      state.dirty = false;
      closeModal();
      await loadStats().catch(() => {});
      if (state.tab === 'site') {
        renderTab();
        setTimeout(sendPreview, 60);
      }
      toast('Копия загружена');
    } catch (err) {
      toast(err.message, 'err');
    }
  }

  /* ============================ шаблоны ============================ */
  const TEMPLATES = {
    contact: {
      title: 'Форма обратной связи',
      build: () => {
        const b = (type, props) => ({ id: uid('b'), type, props });
        const button = b('submit', { label: 'Отправить', variant: 'primary', fullWidth: true, successText: 'Отправлено. Спасибо!' });
        return {
          blocks: [
            b('heading', { text: 'Напишите мне', level: 1 }),
            b('text', { text: 'Заполните форму — сообщение придёт мне на телефон.', subtle: true }),
            b('spacer', { size: 8 }),
            b('input', { label: 'Ваше имя', placeholder: 'Как вас зовут', inputType: 'text' }),
            b('input', { label: 'Контакт', placeholder: 'Телефон или email', inputType: 'text' }),
            b('textarea', { label: 'Сообщение', placeholder: 'Что нужно?', rows: 4 }),
            b('file', { label: 'Файл (необязательно)' }),
            b('spacer', { size: 6 }),
            button
          ],
          rules: [
            { id: uid('r'), enabled: true, trigger: { type: 'submit', target: button.id }, action: { type: 'toast', params: { text: 'Спасибо! Я отвечу скоро.' } } }
          ]
        };
      }
    },
    landing: {
      title: 'Визитка',
      build: () => {
        const b = (type, props) => ({ id: uid('b'), type, props });
        const btn = b('button', { label: 'Связаться', action: 'link', url: 'https://t.me/', variant: 'primary', fullWidth: false, newTab: true });
        return {
          blocks: [
            b('heading', { text: 'Привет 👋', level: 1 }),
            b('text', { text: 'Это мой сайт. Скоро здесь будет больше.', subtle: false }),
            b('spacer', { size: 12 }),
            btn,
            b('divider', {}),
            b('text', { text: '© ' + new Date().getFullYear(), subtle: true })
          ],
          rules: [
            { id: uid('r'), enabled: true, trigger: { type: 'click', target: btn.id }, action: { type: 'bg', params: { color: '#eef3ff' } } }
          ]
        };
      }
    },
    magic: {
      title: 'Кнопка-сюрприз',
      build: () => {
        const b = (type, props) => ({ id: uid('b'), type, props });
        const btn = b('button', { label: 'Нажми меня', action: 'none', variant: 'primary', fullWidth: false });
        const secret = b('text', { text: 'Ты нашёл секрет ✨', subtle: false, hidden: true });
        return {
          blocks: [
            b('heading', { text: 'Нажми на кнопку', level: 2 }),
            btn,
            secret
          ],
          rules: [
            { id: uid('r'), enabled: true, trigger: { type: 'click', target: btn.id }, action: { type: 'bg', params: { color: '#ffe9f3' } } },
            { id: uid('r'), enabled: true, trigger: { type: 'click', target: btn.id }, action: { type: 'show', params: { target: secret.id } } },
            { id: uid('r'), enabled: true, trigger: { type: 'click', target: btn.id }, action: { type: 'animate', params: { target: btn.id, kind: 'bounce' } } }
          ]
        };
      }
    }
  };

  function openTemplates() {
    modal('Шаблоны страницы', `
      <div class="stack">
        ${Object.entries(TEMPLATES).map(([key, t]) => `
          <button class="btn btn-block" style="justify-content:flex-start;padding:14px" data-act="apply-template" data-key="${key}">
            <b>${esc(t.title)}</b>
          </button>`).join('')}
        <div class="hint">Текущие блоки и реакции заменятся. Оформление (цвета) останется.</div>
      </div>`);
  }

  function applyTemplate(key) {
    const tpl = TEMPLATES[key];
    if (!tpl) return;
    const built = tpl.build();
    state.site.blocks = built.blocks;
    state.site.rules = built.rules;
    state.selectedBlock = built.blocks[0].id;
    closeModal();
    markDirty();
    schedulePreview();
    renderTab();
    toast('Шаблон добавлен');
  }

  /* ============================ push ============================ */
  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(base64);
    const arr = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
    return arr;
  }

  async function enablePush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      return toast('Этот браузер не поддерживает push. Установите приложение (APK).', 'err');
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') return toast('Разрешение на уведомления не выдано', 'err');
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const { publicKey } = await api('/api/admin/push/key');
      const existing = await reg.pushManager.getSubscription();
      const sub = existing || await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey)
      });
      await api('/api/admin/push/subscribe', {
        method: 'POST',
        body: { subscription: sub.toJSON(), device: { ua: navigator.userAgent } }
      });
      state.pushDevices++;
      toast('Уведомления включены 🔔');
      if (state.tab === 'settings') renderTab();
    } catch (err) {
      console.error(err);
      toast('Не удалось включить: ' + err.message, 'err');
    }
  }

  async function setupServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      navigator.serviceWorker.addEventListener('message', (e) => {
        if (e.data && e.data.type === 'open-messages') switchTab('messages');
      });
      const sub = await reg.pushManager.getSubscription();
      if (sub) state.pushEnabled = true;
    } catch (e) {
      console.warn('sw', e.message);
    }
  }

  function nativeNotify(title, body) {
    try {
      if (window.AndroidApp && typeof window.AndroidApp.notify === 'function') {
        window.AndroidApp.notify(String(title), String(body));
        return true;
      }
    } catch (e) {}
    return false;
  }

  /* ============================ live-события ============================ */
  function connectStream() {
    if (typeof EventSource === 'undefined') return;
    if (state.stream) state.stream.close();
    if (!state.token) return;
    const es = new EventSource('/api/admin/stream?token=' + encodeURIComponent(state.token));
    state.stream = es;

    es.addEventListener('message', async (e) => {
      let data = {};
      try { data = JSON.parse(e.data); } catch (err) {}
      const preview = data.text ? String(data.text).slice(0, 120) : (data.files ? '📎 Файл' : 'Новое сообщение');
      nativeNotify('📨 Новое сообщение на сайте', preview);
      if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
        try {
          new Notification('📨 Новое сообщение на сайте', { body: preview, icon: '/icons/icon-192.png', tag: data.id });
        } catch (err) {}
      }
      toast('📨 ' + preview);
      await loadMessages();
      await loadStats();
      if (state.tab === 'messages') renderTab();
    });

    es.addEventListener('session', () => {
      if (Date.now() - state.lastSessionRefresh < 2500) return;
      state.lastSessionRefresh = Date.now();
      loadSessions().then(() => {
        if (state.tab === 'sessions') {
          const list = document.getElementById('sessionsList');
          if (list) list.innerHTML = sessionsListHtml();
        }
      }).catch(() => {});
    });

    es.addEventListener('notify', (e) => {
      let data = {};
      try { data = JSON.parse(e.data); } catch (err) {}
      nativeNotify('🔔 Событие на сайте', data.text || '');
      toast('🔔 ' + (data.text || 'Событие на сайте'));
    });

    es.onerror = () => {
      // EventSource сам переподключается; на всякий случай пересоздаём через минуту
      setTimeout(() => {
        if (state.token && (!state.stream || state.stream.readyState === EventSource.CLOSED)) connectStream();
      }, 5000);
    };
  }

  /* ============================ навигация ============================ */
  function switchTab(tab) {
    state.tab = tab;
    renderTab();
    window.scrollTo({ top: 0 });
  }

  function renderTab() {
    if (!document.getElementById('view')) { renderShell(); }
    const view = document.getElementById('view');
    if (!view) return;
    updateHeader();
    if (state.tab === 'site') renderSiteTab(view);
    else if (state.tab === 'sessions') renderSessionsTab(view);
    else if (state.tab === 'rules') renderRulesTab(view);
    else if (state.tab === 'messages') renderMessagesTab(view);
    else renderSettingsTab(view);
  }

  /* ============================ события ============================ */
  // обработчик на document: кнопки внутри модалок лежат вне #app,
  // поэтому раньше крестик, удаление блока, сохранение реакции и шаблоны не нажимались
  document.addEventListener('click', async (e) => {
    const target = e.target.closest('[data-act]');
    if (!target) return;
    const act = target.dataset.act;
    const id = target.dataset.id;

    switch (act) {
      case 'login': doLogin(); break;
      case 'tab': switchTab(target.dataset.tab); break;
      case 'open-site':
        if (isNativeApp()) {
          try { window.AndroidApp.openUrl(location.origin); } catch (err) { window.open('/', '_blank'); }
        } else {
          window.open('/', '_blank');
        }
        break;
      case 'save-site': saveSite(false); break;
      case 'refresh-preview': sendPreview(); break;
      case 'add-block-open': openAddBlock(); break;
      case 'add-form': addFormPreset(); break;
      case 'download-upload': uploadDownload(id); break;
      case 'download-remove': {
        const fileBlock = state.site.blocks.find((x) => x.id === id);
        if (fileBlock) {
          fileBlock.props.fileId = '';
          fileBlock.props.fileName = '';
          fileBlock.props.fileSize = 0;
          markDirty();
          schedulePreview();
          renderBlocksOnly();
        }
        break;
      }
      case 'gallery-add': galleryAdd(id, target.dataset.key); break;
      case 'gallery-remove': galleryRemove(id, target.dataset.key, Number(target.dataset.index)); break;
      case 'templates': openTemplates(); break;
      case 'apply-template': applyTemplate(target.dataset.key); break;
      case 'select-block':
        state.selectedBlock = id;
        schedulePreview();
        renderTab();
        break;
      case 'block-up': moveBlock(id, -1); break;
      case 'block-down': moveBlock(id, 1); break;
      case 'block-more': openBlockMenu(id); break;
      case 'block-hidden': {
        const b = state.site.blocks.find((x) => x.id === id);
        if (b) { b.props.hidden = !b.props.hidden; markDirty(); schedulePreview(); closeModal(); renderTab(); }
        break;
      }
      case 'block-dup': {
        const b = state.site.blocks.find((x) => x.id === id);
        if (b) {
          const copy = JSON.parse(JSON.stringify(b));
          copy.id = uid('b');
          state.site.blocks.splice(state.site.blocks.indexOf(b) + 1, 0, copy);
          state.selectedBlock = copy.id;
          markDirty(); schedulePreview(); closeModal(); renderTab();
        }
        break;
      }
      case 'block-del': {
        state.site.blocks = state.site.blocks.filter((x) => x.id !== id);
        state.site.rules = state.site.rules.filter((r) => r.trigger.target !== id && r.action.params?.target !== id);
        state.selectedBlock = state.site.blocks[0]?.id || null;
        markDirty(); schedulePreview(); closeModal(); renderTab();
        break;
      }
      case 'upload-image': uploadImage(id); break;
      case 'refresh-sessions': await Promise.all([loadSessions(), loadStats()]); renderTab(); break;
      case 'clear-sessions':
        if (confirm('Удалить все сессии?')) { await api('/api/admin/sessions', { method: 'DELETE' }); await loadSessions(); renderTab(); }
        break;
      case 'session-open': openSession(id); break;
      case 'session-del':
        await api('/api/admin/sessions/' + encodeURIComponent(id), { method: 'DELETE' });
        closeModal(); await loadSessions(); renderTab();
        toast('Сессия удалена');
        break;
      case 'rule-new': openRuleEditor(null); break;
      case 'rule-edit': openRuleEditor(id); break;
      case 'rule-del':
        state.site.rules = state.site.rules.filter((r) => r.id !== id);
        markDirty(); schedulePreview(); renderTab();
        break;
      case 'rule-save': saveRuleFromModal(id); break;
      case 'refresh-messages': await loadMessages(); renderTab(); break;
      case 'msg-read':
        await api('/api/admin/messages/' + encodeURIComponent(id) + '/read', { method: 'POST', body: { read: target.dataset.read === '1' } });
        await loadMessages(); renderTab();
        break;
      case 'msg-del':
        if (confirm('Удалить сообщение?')) {
          await api('/api/admin/messages/' + encodeURIComponent(id), { method: 'DELETE' });
          await loadMessages(); renderTab();
          toast('Удалено');
        }
        break;
      case 'msg-open-session':
        if (target.dataset.sid) openSession(target.dataset.sid);
        else toast('Сессия не определена', 'err');
        break;
      case 'push-enable':
        if (isNativeApp()) {
          try { window.AndroidApp.requestNotifyPermission(); toast('Разрешите уведомления в системном окне'); }
          catch (err) { toast('Не удалось запросить разрешение', 'err'); }
        } else {
          enablePush();
        }
        break;
      case 'native-settings': try { window.AndroidApp.openSettings(); } catch (err) { toast('Недоступно', 'err'); } break;
      case 'native-permission':
        try { window.AndroidApp.requestNotifyPermission(); toast('Разрешите уведомления в системном окне'); }
        catch (err) { toast('Недоступно', 'err'); }
        break;
      case 'push-test':
        try {
          const r = await api('/api/admin/push/test', { method: 'POST', body: {} });
          toast(r.total ? `Отправлено на ${r.sent} из ${r.total} устройств` : 'Нет подключённых устройств', r.sent ? undefined : 'err');
        } catch (err) { toast(err.message, 'err'); }
        break;
      case 'password-save': {
        const current = document.getElementById('pwCurrent').value;
        const next = document.getElementById('pwNew').value;
        try {
          const data = await api('/api/admin/password', { method: 'POST', body: { current, next } });
          state.token = data.token;
          localStorage.setItem('studio_token', data.token);
          state.me.changed = true;
          toast('Пароль изменён');
          renderTab();
        } catch (err) { toast(err.message, 'err'); }
        break;
      }
      case 'logout': logout(); break;
      case 'install':
        if (state.installPrompt) {
          state.installPrompt.prompt();
          state.installPrompt = null;
        } else {
          toast('Откройте меню браузера → «Добавить на главный экран»');
        }
        break;
      case 'export-site': openExportModal(); break;
      case 'import-site': openImportModal(); break;
      case 'copy-export': {
        const field = document.getElementById('exportJson');
        if (field) copy(field.value);
        break;
      }
      case 'import-apply': applyImport(); break;
      case 'copy-url': copy(location.origin); break;
      case 'copy-admin': copy(location.origin + '/admin/'); break;
      case 'modal-close': closeModal(); break;
      default: break;
    }
  });

  function copy(text) {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => toast('Скопировано'), () => toast(text));
    } else {
      toast(text);
    }
  }

  function openAddBlock() {
    modal('Добавить блок', `
      <button class="sheet-item" style="width:100%;margin-bottom:8px;border-color:var(--accent)" data-act="add-preset">
        <span class="ico">📮</span><b>Форма «Отправить»</b> — поля + кнопка сразу
      </button>
      <div class="sheet-grid">
        ${Object.entries(BLOCK_DEFS).map(([type, def]) => `
          <div class="sheet-item" data-act="add-block" data-type="${type}">
            <span class="ico">${def.icon}</span>${esc(def.label)}
          </div>`).join('')}
      </div>`, {});
  }

  modalRoot.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="add-preset"]')) {
      addFormPreset();
      return;
    }
    const item = e.target.closest('[data-act="add-block"]');
    if (!item) return;
    closeModal();
    addBlock(item.dataset.type);
  });

  // ввод в поля редактора
  app.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.bind === 'block') {
      const block = state.site.blocks.find((b) => b.id === el.dataset.id);
      if (!block) return;
      const key = el.dataset.key;
      let value = el.type === 'checkbox' ? el.checked : el.value;
      if (el.type === 'range' || el.type === 'number') value = Number(value);
      block.props[key] = value;
      markDirty();
      schedulePreview();
      // обновляем заголовок блока без полной перерисовки
      const card = document.querySelector(`[data-block-card="${block.id}"]`);
      if (card) {
        const pv = card.querySelector('.block-preview-text');
        if (pv) pv.textContent = blockSummary(block);
      }
      if (el.type === 'range') {
        const label = el.closest('.field')?.querySelector('label');
        if (label) label.innerHTML = label.innerHTML.replace(/: <b>.*?<\/b>/, ': <b>' + value + '</b>');
      }
      if (key === 'action') {
        // перерисовываем только карточку блока, чтобы не прыгала прокрутка
        const card = document.querySelector(`[data-block-card="${block.id}"]`);
        if (card) card.outerHTML = renderBlockCard(block);
      }
    } else if (el.dataset.bind === 'theme') {
      const key = el.dataset.key;
      let value = el.value;
      if (['radius', 'maxWidth', 'padding'].includes(key)) value = Number(value);
      state.site.theme[key] = value;
      markDirty();
      schedulePreview();
      if (el.type === 'range') {
        const label = el.closest('.field')?.querySelector('label');
        if (label) label.innerHTML = label.innerHTML.replace(/: <b>.*?<\/b>/, ': <b>' + value + (key === 'radius' ? 'px' : 'px') + '</b>');
      }
    } else if (el.dataset.bind === 'site-title') {
      state.site.title = el.value;
      markDirty();
      schedulePreview();
    }
  });

  app.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.bind === 'rule-enabled') {
      const rule = state.site.rules.find((r) => r.id === el.dataset.id);
      if (rule) {
        rule.enabled = el.checked;
        markDirty();
        schedulePreview();
      }
    }
    if (el.dataset.bind === 'theme' || el.dataset.bind === 'block') {
      // change для select/checkbox тоже должен обновлять состояние (input уже сработал, но для select дублируем безопасно)
      if (el.tagName === 'SELECT' || el.type === 'color') {
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  });

  // закрытие модалки по Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });

  window.addEventListener('message', (e) => {
    const data = e.data || {};
    if (data.type === 'site:selected' && data.id && data.id !== state.selectedBlock) {
      state.selectedBlock = data.id;
      renderBlocksOnly();
    }
    if (data.type === 'site:rendered' && typeof data.height === 'number') {
      const frame = document.getElementById('previewFrame');
      if (frame) frame.style.height = Math.max(220, Math.min(560, data.height)) + 'px';
    }
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.installPrompt = e;
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.token) {
      loadSessions().then(() => { if (state.tab === 'sessions') renderTab(); }).catch(() => {});
      loadMessages().catch(() => {});
    }
  });

  /* ============================ старт ============================ */
  state.token = localStorage.getItem('studio_token');
  if (state.token) boot();
  else renderLogin();

  window.__studio = { state, saveSite };
})();
