/* Общая защита форм от ботов, сторона браузера (только подсказки; решает сервер, antibot.php).
   Источник — D:\Work\Сайты — общее\antibot\antibot.js; сборка сайта копирует файл в assets без правок.
   Что делает:
   - каждой форме с полем телефона (input[type=tel] или name="phone") добавляет скрытую ловушку name="website"
     и запоминает время открытия формы (первый показ или первый фокус);
   - маска телефона +375 (__) ___-__-__ (80… и 0… переводит в +375);
   - AVAntibot.fields(form) → {website, ab_ms}: добавить к данным заявки перед отправкой;
   - AVAntibot.phoneBy(value) → '+375XXXXXXXXX' или '' (те же правила, что на сервере);
   - AVAntibot.phoneHint(form, show) показывает или прячет подсказку «Укажите белорусский номер… или напишите в Telegram / Viber».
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

  function scan(root) {
    Array.prototype.forEach.call((root || document).querySelectorAll('form'), attach);
  }

  window.AVAntibot = { attach: attach, fields: fields, phoneBy: phoneBy, phoneHint: phoneHint, format: format, scan: scan };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { scan(); });
  else scan();
  // формы, которые сайт дорисовывает позже (окна заявки, корзина)
  document.addEventListener('focusin', function (e) { var f = e.target && e.target.closest && e.target.closest('form'); if (f) attach(f); }, true);
})();
