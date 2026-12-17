/* Turkish for the public site. The site is written in English; with Turkish chosen (the TR button, ?lang=tr, or the
   choice kept from an earlier visit) every text this file knows is swapped for its Turkish version before the page's own
   scripts run, and whatever those scripts draw later is swapped as it is drawn (innerHTML, textContent, new nodes).
   The texts are in i18n-tr.js (window.ML_TR: { text: { english: turkish }, multi: { english: [part, part, …] } }).
   A "multi" entry is a sentence broken by inline markup (<span class="serif accent">, <b> …): its parts are swapped one
   by one, so the markup stays where it was. The choice is kept in localStorage 'ml-lang', the key the ticket shop reads.
   ?lang=collect is for whoever adds texts: nothing is swapped and every text the swap would look up is listed in
   window.MLI18N.seen. Load this file, after i18n-tr.js, without defer and before the page's scripts. */
(function () {
  'use strict';
  if (window.MLI18N) return;
  var KEY = 'ml-lang', lang = 'en', q = '', kept = '', root = document.documentElement;
  try { kept = localStorage.getItem(KEY) || ''; } catch (e) {}
  if (kept === 'tr' || kept === 'en') lang = kept;
  else if (/^(tr|en)$/.test(root.getAttribute('data-default-lang') || '')) lang = root.getAttribute('data-default-lang'); // a page in one person's language (their order)
  try { q = new URLSearchParams(location.search).get('lang') || ''; } catch (e) {}
  if (q === 'tr' || q === 'en') { lang = q; try { localStorage.setItem(KEY, q); } catch (e) {} }
  var collecting = q === 'collect';
  if (collecting) lang = 'tr';
  // data-ui-lang, not data-lang: the ticket shop finds its own EN / TR buttons with closest('[data-lang]'), and an attribute of that
  // name on <html> made every tap in the shop read as a language change.
  root.setAttribute('data-ui-lang', collecting ? 'en' : lang);
  var D = window.ML_TR || {}, TEXT = collecting ? {} : D.text || {}, MULTI = collecting ? {} : D.multi || {};
  var seen = collecting ? { text: {}, multi: {}, attr: {} } : null;
  var I = window.MLI18N = { lang: collecting ? 'en' : lang, seen: seen, t: function (s) { return lang === 'tr' ? (tr(norm(s)) || s) : s; } };

  /* ---------- the language switch ---------- */
  var CSS = '.ml-lang{display:inline-flex;align-items:center;gap:2px;padding:3px;border-radius:999px;background:rgba(243,238,230,.10);flex:none}' +
    '.ml-lang button{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-width:34px;height:28px;padding:0 9px;border-radius:999px;font:600 12px/1 "Inter Tight",system-ui,sans-serif;letter-spacing:.06em;color:rgba(243,238,230,.72);cursor:pointer;transition:background .2s,color .2s}' +
    '.ml-lang button:hover{color:#F3EEE6}.ml-lang button[aria-pressed="true"]{background:#F3EEE6;color:#0E0B0A}' +
    '.ml-lang button:focus-visible{outline:2px solid #F3EEE6;outline-offset:2px}' +
    '.nav .ml-lang{margin-left:6px}.nav .ml-lang button{height:30px;padding:0 9px;font-size:12px}' +
    '.menu .ml-lang{align-self:flex-start;margin-top:22px;background:rgba(243,238,230,.14)}.menu .ml-lang button{height:40px;min-width:52px;font-size:15px}' +
    '.ml-lang.ml-float{position:absolute;top:18px;right:18px;z-index:40;background:rgba(14,11,10,.55);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)}' +
    'html.ml-has-switch .sh-lang{display:none!important}' +
    '[data-l]{display:none!important}html[data-ui-lang="tr"] [data-l="tr"],html[data-ui-lang="en"] [data-l="en"]{display:revert!important}';
  function sw(extra) {
    var d = document.createElement('div');
    d.className = 'ml-lang' + (extra ? ' ' + extra : '');
    d.setAttribute('role', 'group'); d.setAttribute('aria-label', 'Dil · Language'); d.setAttribute('data-i18n', 'off');
    [['tr', 'TR', 'Türkçe'], ['en', 'EN', 'English']].forEach(function (x) {
      var b = document.createElement('button'); b.type = 'button'; b.setAttribute('data-ml-lang', x[0]); b.setAttribute('lang', x[0]);
      b.setAttribute('title', x[2]); b.setAttribute('aria-pressed', String(I.lang === x[0])); b.appendChild(document.createTextNode(x[1])); d.appendChild(b);
    });
    return d;
  }
  function mount() {
    if (!document.body || document.body.classList.contains('sh-embed') || root.classList.contains('ml-has-switch')) return;
    var st = document.createElement('style'); st.id = 'ml-lang-css'; st.appendChild(document.createTextNode(CSS)); (document.head || root).appendChild(st);
    var nav = document.querySelector('.nav'), menu = document.getElementById('menu');
    if (nav) nav.insertBefore(sw(), nav.querySelector('.nav-toggle'));
    if (menu) menu.appendChild(sw());
    if (!nav) { var w = document.querySelector('.g-wrap, .wrap, main') || document.body; if (getComputedStyle(w).position === 'static') w.style.position = 'relative'; w.appendChild(sw('ml-float')); }
    root.classList.add('ml-has-switch');
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target && ev.target.closest && ev.target.closest('[data-ml-lang]');
    if (!b) return;
    ev.preventDefault();
    var next = b.getAttribute('data-ml-lang'), u = new URL(location.href), keptOk = true;
    try { localStorage.setItem(KEY, next); } catch (e) { keptOk = false; }
    if (keptOk) u.searchParams.delete('lang'); else u.searchParams.set('lang', next);
    if (next === I.lang && u.href === location.href) return;
    if (u.href === location.href) location.reload(); else location.replace(u.href);
  });

  /* ---------- the swap ---------- */
  function norm(s) { return String(s).replace(/[\s\u00a0]+/g, ' ').trim(); }
  var MON = { January: 'Ocak', February: 'Şubat', March: 'Mart', April: 'Nisan', May: 'Mayıs', June: 'Haziran', July: 'Temmuz', August: 'Ağustos', September: 'Eylül', October: 'Ekim', November: 'Kasım', December: 'Aralık' };
  var MON3 = { Jan: 'Oca', Feb: 'Şub', Mar: 'Mar', Apr: 'Nis', May: 'May', Jun: 'Haz', Jul: 'Tem', Aug: 'Ağu', Sep: 'Eyl', Sept: 'Eyl', Oct: 'Eki', Nov: 'Kas', Dec: 'Ara' };
  var MONU = { JAN: 'OCA', FEB: 'ŞUB', MAR: 'MAR', APR: 'NİS', MAY: 'MAY', JUN: 'HAZ', JUL: 'TEM', AUG: 'AĞU', SEP: 'EYL', OCT: 'EKİ', NOV: 'KAS', DEC: 'ARA' };
  var DAY = { Monday: 'Pazartesi', Tuesday: 'Salı', Wednesday: 'Çarşamba', Thursday: 'Perşembe', Friday: 'Cuma', Saturday: 'Cumartesi', Sunday: 'Pazar' };
  var DAY3 = { Mon: 'Pzt', Tue: 'Sal', Wed: 'Çar', Thu: 'Per', Fri: 'Cum', Sat: 'Cmt', Sun: 'Paz' };
  var MONS = Object.keys(MON).join('|'), DAYS = Object.keys(DAY).join('|'), MON3S = Object.keys(MON3).join('|'), DAY3S = Object.keys(DAY3).join('|');
  var reDayMonth = new RegExp('^(' + DAYS + '|' + DAY3S + '),? (\\d{1,2}) (' + MONS + '|' + MON3S + ')(?: (\\d{4}))?$');
  var reAnyDate = new RegExp('\\b(' + MONS + '|' + MON3S + '|' + Object.keys(MONU).join('|') + ')\\b');
  function dates(s) { // English day and month names in a date, in Turkish order where it differs
    var m = s.match(reDayMonth);
    if (m) return m[2] + ' ' + (MON[m[3]] || MON3[m[3]]) + (m[4] ? ' ' + m[4] : '') + ' ' + (DAY[m[1]] || DAY3[m[1]]);
    if (!/\d/.test(s) || !reAnyDate.test(s)) return null;
    return s.replace(new RegExp('\\b(' + DAYS + ')\\b', 'g'), function (x) { return DAY[x]; })
      .replace(new RegExp('\\b(' + MONS + ')\\b', 'g'), function (x) { return MON[x]; })
      .replace(new RegExp('\\b(' + MON3S + ')\\b', 'g'), function (x) { return MON3[x]; })
      .replace(new RegExp('\\b(' + Object.keys(MONU).join('|') + ')\\b', 'g'), function (x) { return MONU[x]; })
      .replace(new RegExp('\\b(' + DAY3S + ')\\b', 'g'), function (x) { return DAY3[x]; })
      .replace(/(\d\d:\d\d) until /g, '$1 – ').replace(/^until /, '– ').replace(/ \(Istanbul time\)/, ' (İstanbul saatiyle)');
  }
  // Texts with a number or a name inside them, which a table of fixed texts cannot hold.
  var VENUES = '(?:Lucca Beach, Bodrum|Before Sunset, Çeşme|Lucca by the Sea[^.]*|Alice[^.]*|Indochine[^.]*|Frankhan[^.]*)';
  var RULES = [
    [/^Doors (\d\d:\d\d)$/, 'Kapı açılışı $1'], [/^Age (\d+\+?)$/, 'Yaş sınırı $1'], [/^Dress code: (.+)$/, 'Kıyafet kuralı: $1'],
    [/^with (.+)$/, 've $1'], [/^(\d+) events?$/, '$1 etkinlik'], [/^Up to (\d+)$/, 'En fazla $1'], [/^Guest (\d+)$/, 'Misafir $1'],
    [/^Remove guest (\d+)$/, '$1. misafiri çıkar'], [/^(.+) country code$/, '$1: ülke kodu'], [/^This invitation allows up to (\d+) guests\.$/, 'Bu davetiye en fazla $1 misafir içindir.'],
    [/^(\d+) more allowed$/, '$1 misafir daha ekleyebilirsiniz'], [/^and (\d+) more$/, 've $1 kişi daha'], [/^In (\d+) days$/, '$1 gün sonra'],
    [/^(.+) event photo$/, '$1 etkinlik fotoğrafı'], [/^More Life — archive (\d+)$/, 'More Life — arşiv $1'], [/^More at (.+)$/, 'Diğer etkinlikler · $1'],
    [new RegExp('^(.+) at (' + VENUES + ')$'), '$1 · $2'], [/^(\d\d\.\d\d\.\d{4})\. A completed show in the More Life event archive\.$/, '$1. More Life arşivinde tamamlanmış bir etkinlik.'],
    [/^from (\S+) · last few$/, 'Başlangıç $1 · son biletler'], [/^from (\S+)$/, 'Başlangıç $1'], [/^On sale (\d\d\.\d\d · \d\d:\d\d)$/, 'Satışa açılış: $1'], [/^On sale soon$/, 'Yakında satışta'],
    [/^(\d\d:\d\d) until (.+)$/, '$1 – $2'], [/^until (.+)$/, '– $1'], [/^(\d+) of (\d+) tables available$/, '$2 masadan $1 tanesi boş'], [/^Tables · (.+)$/, 'Masalar · $1'],
    [/^Only (\d+) tables left\.$/, 'Yalnızca $1 masa kaldı.'], [/^selected( · .+)?$/, 'seçildi$1'], [/^A ([₺€$£].+)$/, '$1'],
    [/^Request my table · pay (.+) deposit$/, 'Masamı iste · $1 depozito öde'], [/^Reserve my table · pay (.+)$/, 'Masamı ayırt · $1 öde'],
    [/^Request (.+) · pay (.+) deposit$/, '$1 için talep · $2 depozito öde'], [/^Reserve (.+) · pay (.+)$/, '$1 rezervasyonu · $2 öde'], [/^Request (.+)$/, '$1 için talep gönder'],
    [/^(.+) is on hold for you\. We will be in touch on WhatsApp or by email to confirm it\.$/, '$1 sizin için ayrıldı. Onaylamak için WhatsApp’tan ya da e-postayla size ulaşacağız.'],
    [/^Enter Guest (\d+)’s first name\.$/, '$1. misafirin adını girin.'], [/^Enter Guest (\d+)’s last name\.$/, '$1. misafirin soyadını girin.'], [/^Choose Guest (\d+)’s gender\.$/, '$1. misafirin cinsiyetini seçin.'],
    [/^Enter (.+)’s WhatsApp number\.$/, '$1 için WhatsApp numarası girin.'],
    [/^Your number looks too (short|long)\. Enter 10 digits after \+90\.$/, function (_, x) { return 'Numaranız çok ' + (x === 'short' ? 'kısa' : 'uzun') + '. +90’dan sonra 10 hane girin.'; }],
    [/^(.+)’s number looks too (short|long)\. Enter 10 digits after \+90\.$/, function (_, w, x) { return w + ' için numara çok ' + (x === 'short' ? 'kısa' : 'uzun') + '. +90’dan sonra 10 hane girin.'; }],
    [/^Your number needs its country code, for example (.+)$/, 'Numaranıza ülke kodunu ekleyin, örneğin $1'], [/^(.+)’s number needs its country code, for example (.+)$/, '$1 için numaraya ülke kodunu ekleyin, örneğin $2'],
    [/^(\d+) tickets?$/, '$1 bilet'], [/^(\d+) guests?$/, '$1 misafir'], [/^Table (.+) was just taken\. Please pick another\.$/, '$1 masası az önce alındı. Lütfen başka bir masa seçin.'],
    [/^Sorry, this event is for guests aged (\d+) and over\.$/, 'Bu etkinlik $1 yaş ve üzeri içindir.'], [/^Order no\. (\S+)$/, 'Sipariş no. $1']
  ];
  function money(s) { // '₺1,500' (English grouping) → '₺1.500'
    return /₺\d{1,3}(,\d{3})+/.test(s) ? s.replace(/₺(\d{1,3}(?:,\d{3})+)(\.\d+)?/g, function (_, a, b) { return '₺' + a.replace(/,/g, '.') + (b ? ',' + b.slice(1) : ''); }) : null;
  }
  var mixed = false; // the last text tr() gave back still carries English words (a name, a title)
  function tr(key) {
    mixed = false;
    if (!key || !/[A-Za-z€₺]/.test(key)) return null;
    if (collecting) { seen.text[key] = (seen.text[key] || 0) + 1; return null; }
    if (Object.prototype.hasOwnProperty.call(TEXT, key)) return TEXT[key];
    for (var i = 0; i < RULES.length; i++) {
      var m = key.match(RULES[i][0]); if (!m) continue;
      mixed = m.slice(1).some(function (g) { return g && /[A-Za-z]{2}/.test(g.replace(new RegExp('\\b(' + MONS + '|' + MON3S + '|' + DAYS + '|' + DAY3S + ')\\b', 'g'), '')); });
      var r = key.replace(RULES[i][0], RULES[i][1]); return dates(r) || money(r) || r;
    }
    var d = dates(key); if (d) { mixed = !reDayMonth.test(key); return d; }
    return money(key);
  }
  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1, CODE: 1, PRE: 1, SVG: 1, svg: 1, CANVAS: 1, IFRAME: 1, TEMPLATE: 1, INPUT: 1 };
  var BLOCK = {}; 'ADDRESS ARTICLE ASIDE BLOCKQUOTE BODY BUTTON CAPTION DD DETAILS DIALOG DIV DL DT FIELDSET FIGCAPTION FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR LABEL LEGEND LI MAIN NAV OL OPTION OPTGROUP P SECTION SELECT SUMMARY TABLE TBODY TD TFOOT TH THEAD TR UL'.split(' ').forEach(function (t) { BLOCK[t] = 1; });
  var ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
  var out = new WeakMap(), turkish = new WeakSet(); // text node → the text this file last wrote into it; nodes it made Turkish
  function skip(el) {
    if (SKIP[el.tagName]) return true;
    if (el.getAttribute('data-i18n') === 'off') return true;
    var l = el.getAttribute('lang'); return !!l && l.toLowerCase().indexOf('tr') === 0 && !el.hasAttribute('data-ml-tr'); // written in Turkish (legal texts)
  }
  // An element whose own text is all Turkish now gets lang="tr", so capitals follow Turkish rules (i → İ) there, while names
  // left in English elsewhere keep theirs (Indochine stays INDOCHINE in an upper-case line).
  function mark(el) {
    if (!el || el.nodeType !== 1 || el === root || el.hasAttribute('lang') || /more life/i.test(el.textContent)) return; // the name keeps its own capitals
    for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 3 && /[A-Za-z]/.test(n.nodeValue) && !turkish.has(n)) return;
    setAttr.call(el, 'lang', 'tr'); setAttr.call(el, 'data-ml-tr', '');
  }
  function put(node, text) {
    var v = node.nodeValue, lead = v.match(/^[\s\u00a0]*/)[0], trail = v.match(/[\s\u00a0]*$/)[0];
    var w = lead + text + (v.length > lead.length ? trail : '');
    out.set(node, w); if (w !== v) { node.nodeValue = w; if (!mixed) { turkish.add(node); mark(node.parentNode); } }
  }
  function one(node) { // a lone piece of text
    var v = node.nodeValue; if (out.get(node) === v) return;
    var t = tr(norm(v)); if (t != null) put(node, t); else out.set(node, v);
  }
  function pieces(el, list) {
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) { if (/\S/.test(n.nodeValue)) list.push(n); }
      else if (n.nodeType === 1 && !skip(n)) pieces(n, list);
    }
    return list;
  }
  function multi(el, list) {
    if (list.length < 2) return false;
    if (list.every(function (n) { return out.get(n) === n.nodeValue; })) return true; // done already
    var key = norm(list.map(function (n) { return norm(n.nodeValue); }).join(' '));
    if (collecting) { if (key.length <= 600 && /[A-Za-z]{2}/.test(key)) seen.multi[key] = list.map(function (n) { return norm(n.nodeValue); }); return false; }
    var v = MULTI[key]; if (!v || v.length !== list.length) return false;
    mixed = false; list.forEach(function (n, k) { put(n, v[k]); });
    return true;
  }
  function inline(el) { // a block of running text: whole sentence first, then smaller inline groups, then each piece
    if (multi(el, pieces(el, []))) return;
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) { if (/\S/.test(n.nodeValue)) one(n); }
      else if (n.nodeType === 1 && !skip(n)) inline(n);
    }
  }
  function attrs(el) {
    for (var i = 0; i < ATTRS.length; i++) {
      var a = el.getAttribute(ATTRS[i]); if (!a) continue;
      var k = norm(a); if (!/[A-Za-z]/.test(k)) continue;
      if (collecting) { seen.attr[k] = (seen.attr[k] || 0) + 1; continue; }
      var t = TEXT[k] != null ? TEXT[k] : tr(k); if (t != null && t !== a) setAttr.call(el, ATTRS[i], t);
    }
    if (el.tagName === 'INPUT' && /^(submit|button)$/i.test(el.type) && el.value) { var t2 = tr(norm(el.value)); if (t2 != null) el.value = t2; }
  }
  // Walks an element; returns its text pieces when it holds running text only, or null once it has dealt with its blocks.
  function walk(el) {
    if (skip(el)) return [];
    attrs(el);
    var mine = [], blocks = false;
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) { if (/\S/.test(n.nodeValue)) mine.push(n); }
      else if (n.nodeType === 1) {
        var r = walk(n);
        if (r === null) blocks = true;
        else if (BLOCK[n.tagName]) { blocks = true; if (r.length) inline(n); }
        else if (r.length) mine.push(n);
      }
    }
    if (!blocks) return mine.length ? [el] : [];
    mine.forEach(function (n) { if (n.nodeType === 3) one(n); else inline(n); });
    return null;
  }
  function swap(node) {
    if (!node) return;
    if (node.nodeType === 3) { var p = node.parentNode; if (p && p.nodeType === 1 && !inSkip(p)) one(node); return; }
    if (node.nodeType !== 1 && node.nodeType !== 11) return;
    if (node.nodeType === 1 && inSkip(node.parentNode)) return;
    if (node.nodeType === 11) { for (var c = node.firstChild; c; c = c.nextSibling) swap(c); return; }
    var r = walk(node); if (r && r.length) inline(node);
  }
  function inSkip(el) { for (; el && el.nodeType === 1; el = el.parentNode) if (skip(el)) return true; return false; }

  /* ---------- Turkish: swap the page as it stands, then whatever the scripts draw ---------- */
  var setAttr = Element.prototype.setAttribute;
  if (lang === 'tr') {
    var busy = false, wrap = function (proto, prop, after) {
      var d = Object.getOwnPropertyDescriptor(proto, prop); if (!d || !d.set) return;
      Object.defineProperty(proto, prop, { configurable: true, enumerable: d.enumerable, get: d.get, set: function (v) { d.set.call(this, v); if (!busy) { busy = true; try { after(this); } finally { busy = false; } } } });
    };
    wrap(Element.prototype, 'innerHTML', function (el) { swap(el); });
    wrap(Node.prototype, 'textContent', function (n) { swap(n); });
    wrap(HTMLElement.prototype, 'innerText', function (el) { swap(el); });
    var iah = Element.prototype.insertAdjacentHTML;
    Element.prototype.insertAdjacentHTML = function (pos, h) { iah.call(this, pos, h); var p = /^(beforebegin|afterend)$/i.test(pos) ? this.parentNode : this; if (!busy && p) { busy = true; try { swap(p); } finally { busy = false; } } };
    Element.prototype.setAttribute = function (name, value) {
      if (!busy && typeof value === 'string' && ATTRS.indexOf(String(name).toLowerCase()) >= 0 && /[A-Za-z]/.test(value)) {
        var k = norm(value); if (collecting) seen.attr[k] = (seen.attr[k] || 0) + 1; else { var t = tr(k); if (t != null) value = t; }
      }
      return setAttr.call(this, name, value);
    };
    var go = function () {
      busy = true; try { swap(document.body); } finally { busy = false; }
      new MutationObserver(function (recs) {
        if (busy) return; busy = true;
        try {
          recs.forEach(function (r) {
            if (r.type === 'characterData') { swap(r.target); return; }
            for (var i = 0; i < r.addedNodes.length; i++) swap(r.addedNodes[i]);
          });
        } finally { busy = false; }
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    };
    if (document.body) go(); else document.addEventListener('DOMContentLoaded', go);
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
