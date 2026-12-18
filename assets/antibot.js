/* Общая защита форм от ботов, сторона браузера (только подсказки; решает сервер, antibot.php).
   Источник — D:\Work\Сайты — общее\antibot\antibot.js; сборка сайта копирует файл в assets без правок.
   Что делает:
   - каждой форме с полем телефона (input[type=tel] или name="phone") добавляет скрытую ловушку name="website"
     и запоминает время открытия формы (первый показ или первый фокус);
   - маска телефона: +375 (__) ___-__-__, для +7 — +7 (___) ___-__-__, другие страны — как ввели (17.12.2026: принимаем любые номера);
   - AVAntibot.fields(form) → {website, ab_ms}: добавить к данным заявки перед отправкой;
   - AVAntibot.phoneBy(value) → номер в виде '+цифры' (любая страна) или '' если это не номер (те же правила, что на сервере);
   - AVAntibot.phoneHint(form, show) показывает или прячет подсказку «Проверьте номер: нужен полный, с кодом страны…».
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

  // Любой номер (владелец 17.12.2026: «любые номера, российские в обязательном порядке»). Возвращает номер в виде +цифры или '' если это не номер.
  // Беларусь: +375 и 9 цифр (также 80…, 0… и 9 цифр без кода). Россия и Казахстан: +7 и 10 цифр (также 8… и 9… без кода). Остальные страны: от 8 до 15 цифр.
  function phoneBy(v) {
    var d = digits(v), n = '';
    if (d.length === 12 && d.slice(0, 3) === '375') n = d.slice(3);
    else if (d.length === 11 && d.slice(0, 2) === '80') n = d.slice(2);
    else if (d.length === 10 && d.charAt(0) === '0') n = d.slice(1);
    else if (d.length === 9) n = d;
    if (n && CODES.test(n)) return '+375' + n;
    if (d.slice(0, 3) === '375') return d.length === 12 ? '+' + d : '';
    if (d.length === 11 && (d.charAt(0) === '7' || d.charAt(0) === '8')) return '+7' + d.slice(1);
    if (d.length === 10 && d.charAt(0) === '9') return '+7' + d;
    if (d.charAt(0) === '7' && String(v).replace(/^\s+/, '').charAt(0) === '+') return '';   // +7 и не 10 цифр — номер не дописан
    return d.length >= 8 && d.length <= 15 && d.charAt(0) !== '0' ? '+' + d : '';
  }

  function ru(n, deleting) {   // +7 (916) 123-45-67
    n = n.slice(0, 10);
    if (!n) return deleting ? '+7' : '+7 (';
    var s = '+7 (' + n.slice(0, 3);
    if (n.length > 3) s += ') ' + n.slice(3, 6);
    if (n.length > 6) s += '-' + n.slice(6, 8);
    if (n.length > 8) s += '-' + n.slice(8, 10);
    return s;
  }

  function by(n, d, deleting) {   // +375 (29) 123-45-67
    n = n.slice(0, 9);
    if (!n) return d && !deleting ? '+375 (' : '';
    var s = '+375 (' + n.slice(0, 2);
    if (n.length > 2) s += ') ' + n.slice(2, 5);  // «) » только когда есть следующая цифра, иначе Backspace не стирает код
    if (n.length > 5) s += '-' + n.slice(5, 7);
    if (n.length > 7) s += '-' + n.slice(7, 9);
    return s;
  }

  // Маска по тому, что набирают: +375… и 80… — белорусская, +7…, 8 9… и 9… — российская, другой код страны — как ввели (только + и цифры с пробелами).
  // В пустом поле стоит «+375 (»: если поверх него набирают 7…, 8 9… или 9… — это российский номер, код меняем на +7.
  function format(v, deleting) {
    var raw = String(v || '').replace(/^\s+/, ''), d = digits(raw), plus = raw.charAt(0) === '+';
    if (!d) return plus ? '+' : '';
    if (plus && '375'.indexOf(d) === 0 && d.length < 3) return '+' + d;          // набирают +3, +37
    if (plus && d.slice(0, 3) === '375' || !plus && /^(375|80|0|[1-4])/.test(d)) {
      var n = national(d);
      if (/^[79]/.test(n) || /^8[1-9]/.test(n)) return ru(n.charAt(0) === '9' ? n : n.slice(1), deleting);
      if (/^[56]/.test(n)) return '+' + n.slice(0, 15);
      return by(n, d, deleting);
    }
    if (d.charAt(0) === '7') return ru(d.slice(1), deleting);
    if (!plus && d.charAt(0) === '8') return d.length === 1 ? '8' : ru(d.slice(1), deleting);
    if (!plus && d.charAt(0) === '9') return ru(d, deleting);
    return '+' + d.slice(0, 15);                                                  // другая страна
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
      box.innerHTML = 'Проверьте номер: нужен полный, с кодом страны. Например, <span style="white-space:nowrap">+375 (29) 123-45-67</span> или <span style="white-space:nowrap">+7 (916) 123-45-67</span>' +
        (links.length ? '. Или напишите нам в ' + links.join(' / ') : '') + '.';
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
