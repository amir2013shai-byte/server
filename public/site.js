/* Рендерер публичного сайта + движок реакций */
(function () {
  'use strict';

  const params = new URLSearchParams(location.search);
  const PREVIEW = params.has('preview') || location.pathname === '/preview';
  const root = document.getElementById('root');
  const toastEl = document.getElementById('toast');

  let site = null;
  let blocksById = {};
  let sid = null;
  let selectedId = null;

  /* ------------------------------ утилиты ------------------------------ */
  function toast(message, kind) {
    if (!message) return;
    toastEl.textContent = message;
    toastEl.className = 'toast show' + (kind === 'error' ? ' error' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
      toastEl.className = 'toast';
    }, 3200);
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function newSid() {
    let id = null;
    try { id = localStorage.getItem('site_sid'); } catch (e) {}
    if (!id) {
      id = (crypto.randomUUID ? crypto.randomUUID() : 's_' + Math.random().toString(36).slice(2) + Date.now().toString(36));
      try { localStorage.setItem('site_sid', id); } catch (e) {}
    }
    return id;
  }

  function track(type, detail) {
    if (PREVIEW || !sid) return;
    const payload = {
      sid, type,
      detail: detail || '',
      referrer: document.referrer ? document.referrer.slice(0, 200) : '',
      lang: navigator.language || '',
      screen: screen.width + 'x' + screen.height
    };
    try {
      const body = JSON.stringify(payload);
      if (!navigator.sendBeacon || type !== 'view') {
        fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
      } else {
        navigator.sendBeacon('/api/track', new Blob([body], { type: 'application/json' }));
      }
    } catch (e) {}
  }

  /* ------------------------------ тема ------------------------------ */
  function applyTheme(theme) {
    const t = theme || {};
    const s = document.documentElement.style;
    s.setProperty('--bg', t.bg || '#ffffff');
    s.setProperty('--text', t.text || '#111111');
    s.setProperty('--accent', t.accent || '#111111');
    s.setProperty('--accent-text', t.accentText || '#ffffff');
    s.setProperty('--radius', (t.radius != null ? t.radius : 14) + 'px');
    s.setProperty('--align', t.align || 'left');
    s.setProperty('--max-width', (t.maxWidth || 720) + 'px');
    s.setProperty('--pad', (t.padding != null ? t.padding : 24) + 'px');
    s.setProperty('--font', fontStack(t.font));
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t.bg || '#ffffff');
    document.body.style.background = t.bg || '#ffffff';
  }

  function fontStack(name) {
    switch (name) {
      case 'serif': return 'Georgia, "Times New Roman", serif';
      case 'mono': return 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      case 'rounded': return '"SF Pro Rounded", ui-rounded, "Nunito", -apple-system, system-ui, sans-serif';
      default: return '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, "Helvetica Neue", Arial, sans-serif';
    }
  }

  /* ------------------------------ рендер ------------------------------ */
  function blockShell(block) {
    const wrap = el('div', 'block');
    wrap.dataset.blockId = block.id;
    wrap.dataset.blockType = block.type;
    if (PREVIEW) wrap.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      selectBlock(block.id);
    });
    return wrap;
  }

  function renderBlock(block) {
    const p = block.props || {};
    const wrap = blockShell(block);

    switch (block.type) {
      case 'heading': {
        const level = Math.min(3, Math.max(1, Number(p.level) || 1));
        const h = el('h' + level, 'blk', p.text || 'Заголовок');
        wrap.appendChild(h);
        break;
      }
      case 'text': {
        const para = el('p', 'blk' + (p.subtle ? ' blk-subtle' : ''), p.text || '');
        wrap.appendChild(para);
        break;
      }
      case 'button': {
        const isLink = p.action === 'link' && p.url;
        const btn = el(isLink ? 'a' : 'button', 'btn' + (p.variant === 'ghost' ? ' btn-ghost' : '') + (p.fullWidth ? ' btn-block' : ''));
        btn.textContent = p.label || 'Кнопка';
        if (isLink) {
          btn.href = p.url;
          if (p.newTab !== false) { btn.target = '_blank'; btn.rel = 'noopener'; }
        } else {
          btn.type = 'button';
          btn.dataset.action = p.action || 'none';
        }
        btn.dataset.label = p.label || '';
        wrap.appendChild(btn);
        break;
      }
      case 'input':
      case 'textarea': {
        const field = el('div', 'field');
        if (p.label) {
          const label = el('label', null, p.label);
          label.setAttribute('for', 'f_' + block.id);
          field.appendChild(label);
        }
        const input = document.createElement(block.type === 'textarea' ? 'textarea' : 'input');
        if (block.type === 'input') input.type = p.inputType || 'text';
        input.id = 'f_' + block.id;
        input.placeholder = p.placeholder || '';
        input.dataset.field = block.id;
        input.className = 'blk-input';
        if (block.type === 'textarea') input.rows = Number(p.rows) || 4;
        field.appendChild(input);
        wrap.appendChild(field);
        break;
      }
      case 'file': {
        const field = el('div', 'field');
        if (p.label) field.appendChild(el('label', null, p.label));
        const drop = el('label', 'file-drop');
        drop.innerHTML = '<span>📎</span><span class="file-drop-text">Нажмите, чтобы прикрепить файл</span>';
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        input.dataset.field = block.id;
        if (p.accept) input.accept = p.accept;
        drop.appendChild(input);
        const list = el('div', 'file-list');
        input.addEventListener('change', () => {
          const names = Array.from(input.files || []).map((f) => f.name);
          list.textContent = names.join(', ');
          drop.classList.toggle('has-files', names.length > 0);
          drop.querySelector('.file-drop-text').textContent = names.length
            ? 'Выбрано файлов: ' + names.length
            : 'Нажмите, чтобы прикрепить файл';
        });
        field.appendChild(drop);
        field.appendChild(list);
        wrap.appendChild(field);
        break;
      }
      case 'image': {
        if (!p.src) break;
        const img = el('img', 'blk-img');
        img.src = p.src;
        img.alt = p.alt || '';
        if (p.width) img.style.maxWidth = Math.min(100, Number(p.width)) + '%';
        img.loading = 'lazy';
        wrap.appendChild(img);
        break;
      }
      case 'submit': {
        const btn = el('button', 'btn' + (p.variant === 'ghost' ? ' btn-ghost' : '') + (p.fullWidth === false ? '' : ' btn-block'));
        btn.type = 'button';
        btn.dataset.action = 'submit';
        btn.dataset.label = p.label || 'Отправить';
        btn.textContent = p.label || 'Отправить';
        wrap.appendChild(btn);
        break;
      }
      case 'list': {
        const items = String(p.items || '').split('\n').map((s) => s.trim()).filter(Boolean);
        if (!items.length) break;
        const list = el(p.ordered ? 'ol' : 'ul', 'blk-list');
        items.forEach((item) => list.appendChild(el('li', null, item)));
        wrap.appendChild(list);
        break;
      }
      case 'quote': {
        const q = el('blockquote', 'blk-quote');
        q.appendChild(el('p', null, p.text || ''));
        if (p.author) q.appendChild(el('cite', null, '— ' + p.author));
        wrap.appendChild(q);
        break;
      }
      case 'badge': {
        wrap.appendChild(el('span', 'blk-badge tone-' + (p.tone || 'accent'), p.text || 'Плашка'));
        break;
      }
      case 'note': {
        const note = el('div', 'blk-note tone-' + (p.tone || 'accent'));
        note.textContent = p.text || '';
        wrap.appendChild(note);
        break;
      }
      case 'video': {
        const src = String(p.url || '').trim();
        if (!src) break;
        const yt = src.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/))([\w-]{11})/);
        const vm = src.match(/vimeo\.com\/(\d+)/);
        const box = el('div', 'blk-video');
        if (yt) {
          const frame = document.createElement('iframe');
          frame.src = 'https://www.youtube.com/embed/' + yt[1];
          frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture';
          frame.allowFullscreen = true;
          frame.loading = 'lazy';
          box.appendChild(frame);
        } else if (vm) {
          const frame = document.createElement('iframe');
          frame.src = 'https://player.vimeo.com/video/' + vm[1];
          frame.allowFullscreen = true;
          frame.loading = 'lazy';
          box.appendChild(frame);
        } else if (/\.(mp4|webm|mov)(\?|$)/i.test(src)) {
          const vid = document.createElement('video');
          vid.src = src;
          vid.controls = true;
          vid.playsInline = true;
          box.appendChild(vid);
        } else {
          const frame = document.createElement('iframe');
          frame.src = src;
          frame.loading = 'lazy';
          box.appendChild(frame);
        }
        wrap.appendChild(box);
        break;
      }
      case 'gallery': {
        const images = (Array.isArray(p.images) ? p.images : []).filter(Boolean);
        if (!images.length) break;
        const cols = Math.min(3, Math.max(1, Number(p.columns) || 2));
        const grid = el('div', 'blk-gallery cols-' + cols);
        images.forEach((src) => {
          const img = el('img', 'blk-gallery-img');
          img.src = src;
          img.alt = '';
          img.loading = 'lazy';
          grid.appendChild(img);
        });
        wrap.appendChild(grid);
        break;
      }
      case 'contacts': {
        const links = [];
        if (p.telegram) links.push(['✈️', 'Telegram', 'https://t.me/' + String(p.telegram).replace(/^@/, '')]);
        if (p.whatsapp) links.push(['💬', 'WhatsApp', 'https://wa.me/' + String(p.whatsapp).replace(/\D/g, '')]);
        if (p.phone) links.push(['📞', 'Позвонить', 'tel:' + String(p.phone).replace(/[^\d+]/g, '')]);
        if (p.email) links.push(['✉️', 'Почта', 'mailto:' + p.email]);
        if (!links.length) break;
        const row = el('div', 'blk-contacts');
        links.forEach(([icon, label, href]) => {
          const link = el('a', 'btn btn-ghost', icon + ' ' + label);
          link.href = href;
          if (href.indexOf('http') === 0) { link.target = '_blank'; link.rel = 'noopener'; }
          row.appendChild(link);
        });
        wrap.appendChild(row);
        break;
      }
      case 'faq': {
        const rows = String(p.items || '').split('\n').map((line) => line.trim()).filter(Boolean);
        if (!rows.length) break;
        const box = el('div', 'blk-faq');
        rows.forEach((line) => {
          const parts = line.split('|');
          const question = (parts[0] || '').trim();
          const answer = parts.slice(1).join('|').trim();
          if (!question) return;
          const details = document.createElement('details');
          const summary = document.createElement('summary');
          summary.textContent = question;
          details.appendChild(summary);
          if (answer) details.appendChild(el('div', 'blk-faq-answer', answer));
          box.appendChild(details);
        });
        wrap.appendChild(box);
        break;
      }
      case 'choices': {
        const options = String(p.options || '').split('\n').map((s) => s.trim()).filter(Boolean);
        if (!options.length) break;
        const field = el('div', 'field');
        if (p.label) field.appendChild(el('label', null, p.label));
        const list = el('div', 'blk-choices');
        options.forEach((option) => {
          const row = el('label', 'blk-choice');
          const input = document.createElement('input');
          input.type = p.multiple ? 'checkbox' : 'radio';
          input.name = 'choice_' + block.id;
          input.value = option;
          input.dataset.field = block.id;
          input.dataset.choiceLabel = option;
          row.appendChild(input);
          row.appendChild(el('span', null, option));
          list.appendChild(row);
        });
        field.appendChild(list);
        wrap.appendChild(field);
        break;
      }
      case 'map': {
        const query = String(p.query || '').trim();
        if (!query) break;
        const src = (p.provider === 'google')
          ? 'https://www.google.com/maps?q=' + encodeURIComponent(query) + '&output=embed'
          : 'https://yandex.ru/map-widget/v1/?text=' + encodeURIComponent(query) + '&z=' + (Number(p.zoom) || 15);
        const frame = document.createElement('iframe');
        frame.className = 'blk-map';
        frame.src = src;
        frame.loading = 'lazy';
        frame.allowFullscreen = true;
        frame.style.height = (Number(p.height) || 300) + 'px';
        wrap.appendChild(frame);
        break;
      }
      case 'download': {
        const href = p.fileId ? '/download/' + p.fileId : (p.url || '');
        if (!href) break;
        const link = el('a', 'btn' + (p.variant === 'ghost' ? ' btn-ghost' : ''));
        link.href = href;
        if (p.fileName) link.setAttribute('download', p.fileName);
        link.textContent = '⬇ ' + (p.label || p.fileName || 'Скачать файл');
        link.dataset.label = 'скачивание файла';
        wrap.appendChild(link);
        const meta = [];
        if (p.fileName) meta.push(p.fileName);
        if (p.fileSize) meta.push(Math.round(p.fileSize / 1024) + ' КБ');
        if (meta.length) wrap.appendChild(el('div', 'download-meta', meta.join(' · ')));
        if (p.description) wrap.appendChild(el('p', 'blk download-desc', p.description));
        break;
      }
      case 'divider':
        wrap.appendChild(el('hr', 'blk-line'));
        break;
      case 'spacer': {
        const sp = el('div', 'spacer');
        sp.style.height = (Number(p.size) || 24) + 'px';
        wrap.appendChild(sp);
        break;
      }
      case 'html': {
        const div = el('div', 'blk-html');
        div.innerHTML = p.html || '';
        wrap.appendChild(div);
        break;
      }
      default:
        return null;
    }
    if (p.hidden) wrap.classList.add('hidden-block');
    return wrap;
  }

  function render(s) {
    site = s;
    blocksById = {};
    (s.blocks || []).forEach((b) => { blocksById[b.id] = b; });
    applyTheme(s.theme);
    document.title = s.title || 'Сайт';
    root.innerHTML = '';
    root.classList.toggle('is-empty', !(s.blocks || []).length);

    (s.blocks || []).forEach((block) => {
      const node = renderBlock(block);
      if (node) root.appendChild(node);
    });

    if (PREVIEW) {
      document.body.classList.add('preview');
      if (selectedId) selectBlock(selectedId);
    }
    runRules('load', null);
    notifyParentRendered();
  }

  function selectBlock(id) {
    selectedId = id;
    root.querySelectorAll('.block.selected').forEach((n) => n.classList.remove('selected'));
    const node = root.querySelector('[data-block-id="' + id + '"]');
    if (node) node.classList.add('selected');
    notifyParent({ type: 'site:selected', id });
  }

  function notifyParent(msg) {
    if (!PREVIEW || window.parent === window) return;
    try { window.parent.postMessage(msg, '*'); } catch (e) {}
  }

  function notifyParentRendered() {
    notifyParent({ type: 'site:rendered', height: document.body.scrollHeight });
  }

  /* ------------------------------ движок правил ------------------------------ */
  function findActionTarget(action) {
    if (!action || !action.target) return null;
    const id = action.target === 'self' ? action._self : action.target;
    return root.querySelector('[data-block-id="' + id + '"]');
  }

  function runRules(type, blockId) {
    if (!site || !Array.isArray(site.rules)) return;
    site.rules.forEach((rule) => {
      if (!rule || rule.enabled === false) return;
      const trig = rule.trigger || {};
      if (trig.type !== type) return;
      if (trig.target && trig.target !== '*' && trig.target !== blockId) return;
      applyAction(rule.action || {});
    });
  }

  function applyAction(action) {
    const p = action.params || action;
    switch (action.type) {
      case 'bg':
        if (p.color) document.documentElement.style.setProperty('--bg', p.color);
        break;
      case 'textColor':
        if (p.color) document.documentElement.style.setProperty('--text', p.color);
        break;
      case 'accent':
        if (p.color) document.documentElement.style.setProperty('--accent', p.color);
        break;
      case 'setText': {
        const target = root.querySelector('[data-block-id="' + p.target + '"]');
        if (target) {
          const inner = target.querySelector('h1,h2,h3,p') || target;
          inner.textContent = p.text || '';
        }
        break;
      }
      case 'show':
      case 'hide':
      case 'toggle': {
        const target = root.querySelector('[data-block-id="' + p.target + '"]');
        if (target) {
          if (action.type === 'toggle') target.classList.toggle('hidden-block');
          else target.classList.toggle('hidden-block', action.type === 'hide');
        }
        break;
      }
      case 'toast':
        toast(p.text || '');
        break;
      case 'navigate':
        if (p.url) {
          if (p.newTab) window.open(p.url, '_blank', 'noopener');
          else location.href = p.url;
        }
        break;
      case 'animate': {
        const target = p.target === '*' || !p.target ? root : root.querySelector('[data-block-id="' + p.target + '"]');
        if (target) {
          const cls = 'anim-' + (p.kind || 'pulse');
          target.classList.remove(cls);
          void target.offsetWidth;
          target.classList.add(cls);
          setTimeout(() => target.classList.remove(cls), 900);
        }
        break;
      }
      case 'notify':
        fetch('/api/notify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: p.text || 'Событие на сайте' })
        }).catch(() => {});
        break;
      default:
        break;
    }
  }

  /* ------------------------------ события ------------------------------ */
  root.addEventListener('click', (e) => {
    if (PREVIEW) return;
    const btn = e.target.closest('button.btn');
    const blockNode = e.target.closest('[data-block-id]');
    const blockId = blockNode ? blockNode.dataset.blockId : null;
    const block = blockId ? blocksById[blockId] : null;

    if (btn) {
      const action = btn.dataset.action;
      if (action === 'submit') {
        handleSubmit(btn, block);
        return;
      }
      track('click', (btn.dataset.label || 'кнопка'));
    } else if (block) {
      const label = block.props && (block.props.label || block.props.text);
      track('click', (label ? String(label).slice(0, 60) : block.type));
    }
    runRules('click', blockId);
  });

  root.addEventListener('mouseover', (e) => {
    if (PREVIEW) return;
    const blockNode = e.target.closest('[data-block-id]');
    if (blockNode) runRules('hover', blockNode.dataset.blockId);
  });

  /* ------------------------------ отправка ------------------------------ */
  async function handleSubmit(btn, block) {
    const fields = root.querySelectorAll('[data-field]');
    const fd = new FormData();
    const lines = [];
    let hasFiles = false;

    let visitorName = '';

    fields.forEach((input) => {
      const fieldBlock = blocksById[input.dataset.field];
      if (!fieldBlock) return;
      const label = (fieldBlock.props && fieldBlock.props.label) || '';

      if (input.type === 'file') {
        Array.from(input.files || []).forEach((f) => {
          fd.append('files', f, f.name);
          hasFiles = true;
        });
        return;
      }

      if (input.type === 'radio' || input.type === 'checkbox') {
        if (!input.checked) return;
        const choice = input.dataset.choiceLabel || input.value;
        if (label) {
          const existing = lines.findIndex((line) => line.indexOf(label + ': ') === 0);
          if (existing >= 0) lines[existing] += ', ' + choice;
          else lines.push(label + ': ' + choice);
        } else {
          lines.push(choice);
        }
        return;
      }

      const value = (input.value || '').trim();
      if (!value) return;

      // «Имя» уходит отдельным полем — в карточке сообщения подставится имя посетителя
      if (input.type === 'text' && /имя|name|зовут/i.test(label)) {
        if (!visitorName) visitorName = value;
        return;
      }

      lines.push(label ? label + ': ' + value : value);
    });

    if (!lines.length && !hasFiles) {
      toast('Заполните поле или прикрепите файл', 'error');
      return;
    }

    const text = lines.join('\n');
    fd.append('text', text);
    fd.append('sid', sid || '');
    if (visitorName) fd.append('name', visitorName);

    const original = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Отправляем…';

    try {
      const res = await fetch('/api/submit', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Ошибка отправки');
      const successText = (block && block.props && block.props.successText) || 'Отправлено. Спасибо!';
      toast(successText);
      root.querySelectorAll('[data-field]').forEach((input) => {
        if (input.type === 'radio' || input.type === 'checkbox') {
          input.checked = false;
        } else if (input.type === 'file') {
          input.value = '';
          const drop = input.closest('.file-drop');
          if (drop) {
            drop.classList.remove('has-files');
            const t = drop.querySelector('.file-drop-text');
            if (t) t.textContent = 'Нажмите, чтобы прикрепить файл';
            const list = drop.parentElement.querySelector('.file-list');
            if (list) list.textContent = '';
          }
        } else {
          input.value = '';
        }
      });
      track('submit', text.slice(0, 120));
      runRules('submit-success', block ? block.id : null);
      runRules('submit', block ? block.id : null);
      notifyParent({ type: 'site:submit', ok: true });
    } catch (err) {
      toast(err.message || 'Не удалось отправить', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = original;
    }
  }

  /* ------------------------------ предпросмотр ------------------------------ */
  window.addEventListener('message', (e) => {
    const data = e.data || {};
    if (data.type === 'site:preview' && data.site) render(data.site);
    if (data.type === 'site:select' && data.id) selectBlock(data.id);
  });

  /* ------------------------------ запуск ------------------------------ */
  if (PREVIEW) {
    document.body.classList.add('preview');
    render({ title: 'Предпросмотр', theme: {}, blocks: [], rules: [] });
    notifyParent({ type: 'site:ready' });
  } else {
    sid = newSid();
    fetch('/api/site', { cache: 'no-store' })
      .then((r) => r.json())
      .then((s) => {
        render(s);
        track('view');
        setInterval(() => {
          if (document.visibilityState === 'visible') track('heartbeat');
        }, 25000);
      })
      .catch(() => {
        root.innerHTML = '<p class="blk blk-subtle">Не удалось загрузить сайт</p>';
      });
  }

  // heartbeat при возврате на вкладку
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !PREVIEW) track('heartbeat');
  });

  window.__site = { get site() { return site; }, toast };
})();
