'use strict';

function parseUA(ua = '') {
  const s = String(ua);
  let os = 'Неизвестно';
  if (/Android/i.test(s)) {
    const m = s.match(/Android\s+([\d.]+)/i);
    os = 'Android' + (m ? ' ' + m[1] : '');
  } else if (/iPhone|iPad|iPod/i.test(s)) {
    os = /iPad/i.test(s) ? 'iPadOS' : 'iOS';
  } else if (/Windows NT 10/i.test(s)) os = 'Windows 10/11';
  else if (/Windows/i.test(s)) os = 'Windows';
  else if (/Mac OS X/i.test(s)) os = 'macOS';
  else if (/CrOS/i.test(s)) os = 'ChromeOS';
  else if (/Linux/i.test(s)) os = 'Linux';

  let browser = 'Неизвестно';
  if (/YaBrowser/i.test(s)) browser = 'Yandex';
  else if (/Edg\//i.test(s)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(s)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(s)) browser = 'Samsung Internet';
  else if (/Firefox|FxiOS/i.test(s)) browser = 'Firefox';
  else if (/CriOS/i.test(s)) browser = 'Chrome iOS';
  else if (/Chrome\//i.test(s)) browser = 'Chrome';
  else if (/Safari\//i.test(s)) browser = 'Safari';

  let device = 'desktop';
  if (/iPad|Tablet/i.test(s)) device = 'tablet';
  else if (/Mobi|iPhone|Android.*Mobile/i.test(s)) device = 'mobile';
  else if (!/Windows|Macintosh|Linux|X11/i.test(s) && s) device = 'other';

  return { os, browser, device };
}

function shortUA(ua = '') {
  return String(ua).slice(0, 300);
}

module.exports = { parseUA, shortUA };
