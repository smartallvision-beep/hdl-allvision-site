/* Общая защита форм от ботов, сторона браузера (только подсказки; решает сервер, antibot.php).
   Источник — D:\Work\Сайты — общее\antibot\antibot.js; сборка сайта копирует файл в assets без правок.
   Что делает:
   - каждой форме с полем телефона (input[type=tel] или name="phone") добавляет скрытую ловушку name="website"
     и запоминает время открытия формы (первый показ или первый фокус);
   - маска телефона +375 (__) ___-__-__ (80… и 0… переводит в +375);
   - AVAntibot.fields(form) → {website, ab_ms}: добавить к данным заявки перед отправкой;
   - AVAntibot.phoneBy(value) → '+375XXXXXXXXX' или '' (те же правила, что на сервере);
   - AVAntibot.phoneHint(form, show) показывает или прячет подсказку «Укажите белорусский номер… или напишите в Telegram / Viber».
   - AVAntibot.done(form, {box, title, text, phone}) после приёма заявки прячет форму (или весь блок box) и на её месте крупно пишет «Заявка принята»;
     кнопка «Отправить ещё одну заявку» возвращает форму. Вызывать только после ответа сервера ok.
   Ссылки на мессенджеры берутся из window.AV_MESSENGERS = {telegram: '…', viber: '…'} (задаёт сайт), иначе подсказка без них. */
(function () {
  'use strict';
  var CODES = /^(25|29|33|44|1[5-7]|2[1-3])\d{7}$/;

  function digits(v) { return String(v || '').replace(/\D+/g, ''); }

  // номер без кода страны; поле уже начинается с «+375 (», поэтому набранные по цифрам 80…, 0…, 375… тоже снимаем
  function national(d) {
    if (d.slice(0, 3) === '375') d = d.slice(3);
    else if (d.slice(0, 2) === '80') d = d.slice(2);
    else if (d.charAt(0) === '0') d = d.slice(1);
    if (d.slice(0, 3) === '375') d = d.slice(3);
    else if (d.slice(0, 2) === '80') d = d.slice(2);
    else if (d.charAt(0) === '0') d = d.slice(1);
    else if (d === '8') d = '';
    return d;
  }

  function phoneBy(v) {
    var d = digits(v), n;
    if (d.length === 12 && d.slice(0, 3) === '375') n = d.slice(3);
    else if (d.length === 11 && d.slice(0, 2) === '80') n = d.slice(2);
    else if (d.length === 10 && d.charAt(0) === '0') n = d.slice(1);
    else if (d.length === 9) n = d;
    else return '';
    return CODES.test(n) ? '+375' + n : '';
  }

  // чужой номер (+7…, 7…, 9…) не переписываем под +375: человек видит, что ввёл, и подсказку
  function foreign(v) {
    var raw = String(v || '').replace(/^\s+/, ''), d = digits(raw);
    if (!d) return false;
    if (raw.charAt(0) === '+') return d.length >= 3 ? d.slice(0, 3) !== '375' : '375'.indexOf(d) !== 0;
    return /^[5679]/.test(d);
  }

  function format(v, deleting) {
    if (/^\s*\+\s*$/.test(String(v || ''))) return '+';
    if (foreign(v)) return String(v);
    var d = digits(v), n = national(d).slice(0, 9);
    if (!n) return d && !deleting ? '+375 (' : '';
    var s = '+375 (' + n.slice(0, 2);
    if (n.length > 2) s += ') ' + n.slice(2, 5);  // «) » только когда есть следующая цифра, иначе Backspace не стирает код
    if (n.length > 5) s += '-' + n.slice(5, 7);
    if (n.length > 7) s += '-' + n.slice(7, 9);
    return s;
  }

  function phoneInputs(form) {
    return form.querySelectorAll('input[type="tel"], input[name="phone"]');
  }

  function start(form) { if (!form.__abT) form.__abT = Date.now(); }

  function attach(form) {
    if (!form || form.__ab || !phoneInputs(form).length) return;
    form.__ab = true;
    if (!form.querySelector('input[name="website"]')) {
      var w = document.createElement('div');
      w.setAttribute('aria-hidden', 'true');
      w.style.cssText = 'position:absolute!important;left:-10000px!important;top:auto!important;width:1px!important;height:1px!important;overflow:hidden!important';
      w.innerHTML = '<label>Сайт<input type="text" name="website" tabindex="-1" autocomplete="off" value=""></label>';
      form.appendChild(w);
    }
    form.addEventListener('focusin', function () { start(form); });
    form.addEventListener('pointerdown', function () { start(form); });
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { start(form); io.disconnect(); } });
      });
      io.observe(form);
    } else start(form);
    Array.prototype.forEach.call(phoneInputs(form), function (inp) {
      if (!inp.placeholder || /\d/.test(inp.placeholder) === false) inp.placeholder = '+375 (__) ___-__-__';
      inp.setAttribute('inputmode', 'tel');
      inp.addEventListener('focus', function () {
        if (!inp.value) inp.value = '+375 (';
        setTimeout(function () { try { var L = inp.value.length; inp.setSelectionRange(L, L); } catch (x) {} }, 0);
      });
      inp.addEventListener('blur', function () { if (digits(inp.value).length <= 3) inp.value = ''; });
      inp.addEventListener('input', function (e) {
        var f = format(inp.value, e && e.inputType && e.inputType.indexOf('delete') === 0);
        if (inp.value !== f) inp.value = f;
        if (phoneBy(inp.value)) phoneHint(form, false);
      });
    });
  }

  function fields(form) {
    attach(form);
    var w = form.querySelector('input[name="website"]');
    return { website: w ? w.value : '', ab_ms: form.__abT ? Date.now() - form.__abT : '' };
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function phoneHint(form, show) {
    var box = form.querySelector('.av-phone-hint');
    if (!show) { if (box) box.hidden = true; return; }
    if (!box) {
      box = document.createElement('p');
      box.className = 'av-phone-hint';
      box.setAttribute('role', 'alert');
      box.style.cssText = 'margin:8px 0 0;font-size:14px;line-height:1.4;color:#b42318';
      var m = window.AV_MESSENGERS || {}, links = [];
      if (m.telegram) links.push('<a href="' + esc(m.telegram) + '" target="_blank" rel="noopener">Telegram</a>');
      if (m.viber) links.push('<a href="' + esc(m.viber) + '">Viber</a>');
      box.innerHTML = 'Укажите белорусский номер <span style="white-space:nowrap">+375 (__) ___-__-__</span>' +
        (links.length ? ' или напишите нам в ' + links.join(' / ') : '') + '.';
      var inp = phoneInputs(form)[0];
      var lab = inp && inp.closest ? inp.closest('label') : null, at = lab || inp;
      if (at && at.parentNode) at.parentNode.insertBefore(box, at.nextSibling); else form.appendChild(box);
    }
    box.hidden = false;
    var i = phoneInputs(form)[0];
    if (i) i.focus();
  }

  // крупное «Заявка принята» на месте формы (владелец 12.12.2026: мелкую строку внизу формы не видно)
  function done(form, o) {
    o = o || {};
    var box = o.box || form;
    // номер телефона в тексте не рвётся на строки: целиком в nowrap
    function nobr(h) { return h.replace(/\+?\d[\d ()\-]{6,}\d/g, function (m) { return '<span style="white-space:nowrap">' + m + '</span>'; }); }
    var old = box.querySelector(':scope > .av-done'); if (old) old.remove();
    var cs = getComputedStyle(box);
    var h = box.clientHeight - parseFloat(cs.paddingTop || 0) - parseFloat(cs.paddingBottom || 0);
    // цвет заголовка формы, иначе ближайшего видимого заголовка выше по странице: у некоторых форм обычный текст серый
    var hd = null, e = box;
    while (e && !hd) {
      hd = Array.prototype.filter.call(e.querySelectorAll('h1, h2, h3'), function (x) { return x.offsetParent; })[0] || null;
      e = e.parentElement;
    }
    var ink = hd ? getComputedStyle(hd).color : '';
    var kids = Array.prototype.slice.call(box.children), was = kids.map(function (k) { return k.style.display; });
    kids.forEach(function (k) { k.style.display = 'none'; });   // не hidden: стили сайта с display его перебивают
    var p = document.createElement('div');
    p.className = 'av-done';
    p.setAttribute('role', 'status');
    p.tabIndex = -1;
    p.style.cssText = 'display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:14px;padding:28px 8px;outline:none;' +
      'min-height:' + Math.max(260, Math.min(h || 0, 480)) + 'px';
    var tel = o.phone ? String(o.phone) : '';
    p.innerHTML =
      '<svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true" style="flex:none"><circle cx="36" cy="36" r="34" fill="#1f7a3d"/>' +
      '<path d="M22 37l10 10 19-21" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      '<p class="av-done-t" style="' + (ink ? 'color:' + ink + ';' : '') + 'margin:6px 0 0;font-size:clamp(30px,5vw,42px);line-height:1.12;font-weight:700;letter-spacing:-.01em">' + esc(o.title || 'Заявка принята') + '</p>' +
      '<p class="av-done-x" style="' + (ink ? 'color:' + ink + ';' : '') + 'margin:0;font-size:19px;line-height:1.45;max-width:30em">' + nobr(esc(o.text || 'Спасибо! Перезвоним в рабочее время.')) + '</p>' +
      (tel ? '<p class="av-done-p" style="margin:0;font-size:16px;line-height:1.45;opacity:.75">Если срочно — позвоните: <a href="tel:+' + digits(tel) + '" style="color:inherit;white-space:nowrap">' + esc(tel) + '</a></p>' : '') +
      '<button type="button" class="av-done-again" style="margin-top:10px;padding:10px 20px;border:1px solid currentColor;border-radius:999px;background:transparent;color:inherit;font:inherit;font-size:15px;opacity:.7;cursor:pointer">Отправить ещё одну заявку</button>';
    box.appendChild(p);
    p.querySelector('.av-done-again').addEventListener('click', function () {
      p.remove();
      kids.forEach(function (k, i) { k.style.display = was[i]; });
      form.__abT = Date.now();
      var f = form.querySelector('input:not([type=hidden]):not([name=website]), textarea');
      if (f) f.focus();
    });
    try { p.focus({ preventScroll: true }); } catch (x) {}
    var r = p.getBoundingClientRect();
    if (r.top < 70 || r.bottom > innerHeight) p.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return p;
  }

  function scan(root) {
    Array.prototype.forEach.call((root || document).querySelectorAll('form'), attach);
  }

  window.AVAntibot = { attach: attach, fields: fields, phoneBy: phoneBy, phoneHint: phoneHint, done: done, format: format, scan: scan };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { scan(); });
  else scan();
  // формы, которые сайт дорисовывает позже (окна заявки, корзина)
  document.addEventListener('focusin', function (e) { var f = e.target && e.target.closest && e.target.closest('form'); if (f) attach(f); }, true);
})();
