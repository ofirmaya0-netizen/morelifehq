/* The application to the members club, one question to a screen. club.html opens it with MLApply.draw(app, ctx).
   ctx: { L, d (club info), i (invitation key), bar(), wire(), post(path, data) }. What was typed survives a language change
   and a reload (sessionStorage), except the contact details. The answers are kept by lib/club.mjs (answersIn). */
window.MLApply = (function () {
  var P = window.MLPerson, KEY = 'ml-club-apply', c, app, at = 0, sent = false, busy = false, duel = 0, dir = 1, timer = 0;
  var A = { first: '', last: '', work: '', leave: '', spot: '', role: '', pairs: [], track: '', guest: '', place: '' };
  try { var old = JSON.parse(sessionStorage.getItem(KEY) || '{}'); Object.keys(A).forEach(function (k) { if (typeof old[k] === typeof A[k] && Array.isArray(old[k]) === Array.isArray(A[k])) A[k] = old[k]; }); var nm = (sessionStorage.getItem('ml-club-name') || '').trim().split(/\s+/); if (!A.first && nm[0]) { A.first = nm.shift(); A.last = nm.join(' '); } } catch (e) {} // the name written on the sample card of /members-club
  var keep = function () { try { sessionStorage.setItem(KEY, JSON.stringify(A)); } catch (e) {} };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (x) { return '&#' + x.charCodeAt(0) + ';'; }); }, S = function (en, tr) { return c.L === 'tr' ? tr : en; };
  var money = function (n) { return '₺' + new Intl.NumberFormat(S('en-GB', 'tr-TR')).format(n); };

  var SPOT = [['booth', 'Right by the booth', 'Kabinin dibinde'], ['bar', 'At the bar, with someone new', 'Barda, yeni tanıştığım biriyle'], ['table', 'At the table, hosting', 'Masada, ev sahibi gibi'], ['out', 'Outside, deep in a conversation', 'Dışarıda, uzun bir sohbette'], ['back', 'Backstage. Nobody knows how', 'Kuliste. Nasıl girdiğimi kimse bilmiyor']];
  var ROLE = [['plan', 'I make the plan', 'Planı ben yaparım'], ['gather', 'I get everyone out of the house', 'Herkesi evden ben çıkarırım'], ['late', 'I arrive late and save the night', 'Geç gelir, geceyi kurtarırım'], ['last', 'I am the one who says “one more”', '“Bir tane daha” diyen benim'], ['quiet', 'I say little and remember everything', 'Az konuşur, her şeyi hatırlarım']];
  var PAIR = [['Sunset', 'Sunrise', 'Gün batımı', 'Gün doğumu'], ['Floor', 'Table', 'Pist', 'Masa'], ['Tequila', 'Martini', 'Tekila', 'Martini'], ['Bodrum', 'Mykonos', 'Bodrum', 'Mykonos'], ['Planned', 'Last minute', 'Planlı', 'Son dakika']];
  // half hours from 23.00 to 09.00
  var clock = function (n) { var m = (23 * 60 + n * 30) % 1440; return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + m % 60).slice(-2); }, LAST = 20, slot = function () { for (var n = 0; n <= LAST; n++) if (clock(n) === A.leave) return n; return 9; };
  var said = function (n) {
    return n < 2 ? S('We had only just arrived.', 'Biz daha yeni gelmiştik.') : n < 5 ? S('An early meeting. Understood.', 'Sabah toplantın var, anlaşıldı.') : n < 8 ? S('You leave while it is still good.', 'Tadında bırakıyorsun.') : n < 11 ? S('You stay for the last track.', 'Son parçayı bekliyorsun.') : n < 14 ? S('The lights are on. You are still dancing.', 'Işıklar açıldı, sen hâlâ pisttesin.') : n < 18 ? S('Breakfast, then.', 'O zaman kahvaltıya geçelim.') : S('You have the keys, don’t you?', 'Anahtarlar sende, değil mi?');
  };
  var one = function (k, max, hint) { return function () { return '<textarea class="ap-in" id="ap-' + k + '" rows="1" maxlength="' + max + '" aria-labelledby="ap-q" enterkeyhint="next" placeholder="' + esc(hint()) + '">' + esc(A[k]) + '</textarea>'; }; };
  var many = function (k, list) { return function () { return '<div class="ap-list" role="radiogroup" aria-labelledby="ap-q">' + list.map(function (x) { return '<button type="button" role="radio" aria-checked="' + (A[k] === x[0]) + '" data-k="' + k + '" data-v="' + x[0] + '">' + S(x[1], x[2]) + '</button>'; }).join('') + '</div>'; }; };
  // light: where the warm light of the page stands (x, y in %, strength)
  var Q = [
    { k: 'name', light: [50, -6, 1], q: function () { return c.d.first ? S('This one is for you. What name goes on the door?', 'Bu davet senin. Kapıda hangi isim yazsın?') : S('What name goes on the door?', 'Kapıda hangi isim yazsın?'); }, sub: function () { return ''; },
      body: function () { return '<div class="ap-two"><div><label for="ap-first">' + P.T[c.L].first + '</label><input class="ap-in" id="ap-first" autocomplete="given-name" autocapitalize="words" maxlength="60" value="' + esc(A.first) + '"></div><div><label for="ap-last">' + P.T[c.L].last + '</label><input class="ap-in" id="ap-last" autocomplete="family-name" autocapitalize="words" maxlength="60" value="' + esc(A.last) + '"></div></div>'; },
      miss: function () { return A.first.trim() && A.last.trim() ? '' : S('First and last name, please.', 'Adını ve soyadını yaz.'); } },
    { k: 'work', light: [96, 8, .9], q: function () { return S('What keeps you busy by day?', 'Gündüzleri neyle meşgulsün?'); }, sub: function () { return S('Not your title. What you actually do.', 'Unvanını değil, gerçekten ne yaptığını yaz.'); }, body: one('work', 200, function () { return S('I design chairs nobody sits on', 'Kimsenin oturmadığı sandalyeler tasarlıyorum'); }), miss: function () { return A.work.trim() ? '' : S('One line is enough.', 'Tek satır yeter.'); } },
    { k: 'leave', q: function () { return S('What time do you usually leave?', 'Genelde kaçta çıkarsın?'); }, sub: function () { return S('Be honest.', 'Dürüst ol.'); },
      body: function () { var n = slot(); return '<div class="ap-clock"><output id="ap-time" for="ap-leave">' + clock(n) + '</output><p id="ap-said" aria-live="polite">' + said(n) + '</p><input id="ap-leave" type="range" min="0" max="' + LAST + '" step="1" value="' + n + '" aria-labelledby="ap-q" aria-valuetext="' + clock(n) + '"><div class="ap-ends" aria-hidden="true"><span>23:00</span><span>09:00</span></div></div>'; } },
    { k: 'spot', light: [4, 30, .8], q: function () { return S('If we lose you, where do we look?', 'Seni kaybedersek nerede arayalım?'); }, sub: function () { return ''; }, body: many('spot', SPOT) },
    { k: 'pairs', light: [50, 50, .55], q: function () { return S('Don’t think. Pick.', 'Düşünme, seç.'); }, sub: function () { return ''; },
      body: function () { var p = PAIR[duel], t = c.L === 'tr' ? 2 : 0; return '<div class="ap-duel" role="group" aria-labelledby="ap-q">' + ['a', 'b'].map(function (v, n) { return '<button type="button" data-d="' + v + '" aria-pressed="' + (A.pairs[duel] === v) + '">' + p[t + n] + '</button>'; }).join('') + '</div><div class="ap-dots" aria-label="' + (duel + 1) + ' / ' + PAIR.length + '">' + PAIR.map(function (x, n) { return '<i class="' + (n < duel ? 'was' : n === duel ? 'on' : '') + '"></i>'; }).join('') + '</div>'; } },
    { k: 'track', light: [82, 96, .8], q: function () { return S('The booth is yours for five minutes. What do you play?', 'Kabin beş dakikalığına senin. Ne çalarsın?'); }, sub: function () { return ''; }, body: one('track', 160, function () { return S('Artist, track', 'Sanatçı, parça'); }) },
    { k: 'role', light: [2, -4, .85], q: function () { return S('And in your group, who are you?', 'Peki grupta sen kimsin?'); }, sub: function () { return ''; }, body: many('role', ROLE) },
    { k: 'guest', light: [50, -10, .7], q: function () { return S('One empty chair at your table. Who gets it?', 'Masanda bir sandalye boş. Kimi oturtursun?'); }, sub: function () { return S('Alive, dead, famous or your mother.', 'Yaşayan, ölmüş, ünlü ya da annen.'); }, body: one('guest', 160, function () { return S('A name, and why', 'Bir isim, bir de nedeni'); }) },
    { k: 'place', light: [100, 60, .8], q: function () { return S('Tell us a place few people know.', 'Az kişinin bildiği bir yer söyle.'); }, sub: function () { return S('A bar, a cove, a kitchen, any city. Only our team reads it.', 'Bar, koy, lokanta, hangi şehir olursa. Yalnızca ekibimiz okur.'); }, body: one('place', 240, function () { return S('The one you don’t post', 'Paylaşmadığın o yer'); }) },
    { k: 'you', light: [50, -14, .9], q: function () { return S('Last one. Where do we find you?', 'Son soru. Seni nerede bulalım?'); }, sub: function () { return ''; }, body: you }
  ];
  function you() {
    var d = c.d, f = function (id, label, ctl) { return '<div class="field"><label for="' + id + '">' + label + '</label>' + ctl + '</div>'; }, pr = function (l, p) { return '<li><span>' + l + '</span><span>' + S('a year ' + money(p.m12) + ' · 3 months ' + money(p.m3), 'yıllık ' + money(p.m12) + ' · 3 ay ' + money(p.m3)) + '</span></li>'; };
    return '<form id="f" class="ap-form" novalidate><input type="hidden" name="firstName" value="' + esc(A.first) + '"><input type="hidden" name="lastName" value="' + esc(A.last) + '">' +
      f('a-em', S('Email', 'E-posta'), '<input id="a-em" name="email" type="email" autocomplete="email">') + f('a-ph', S('Phone / WhatsApp', 'Telefon / WhatsApp'), '<input id="a-ph" name="phone" type="tel" autocomplete="tel" placeholder="+90 532 123 45 67">') +
      P.moreFields({ L: c.L, pre: 'a', wrap: f }) + f('a-ig', S('Instagram (optional)', 'Instagram (isteğe bağlı)'), '<input id="a-ig" name="ig" type="text" autocapitalize="none" autocomplete="off" spellcheck="false" maxlength="80">') +
      '<input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><div class="ap-full"><label class="check"><input type="checkbox" name="consent"><span>' + S('I have read the <a href="/kvkk" target="_blank" rel="noopener">privacy notice</a>.', '<a href="/kvkk" target="_blank" rel="noopener">Aydınlatma metnini</a> okudum.') + '</span></label><label class="check"><input type="checkbox" name="news"><span>' + S('Send me the monthly letter, event announcements and invitations by email. I can leave at any time. (optional)', 'Aylık bülten, etkinlik duyuruları ve davetler e-postama gelsin. İstediğim an çıkabilirim. (isteğe bağlı)') + '</span></label></div>' +
      (d.prices ? '<div class="ap-full ap-price"><p>' + S('Applying is free. You pay only if you are approved:', 'Başvuru ücretsiz. Yalnızca onaylanırsan ödersin:') + '</p><ul>' + pr(S('Under ' + d.age, d.age + ' yaş altı'), d.prices.u25) + pr(S(d.age + ' and over', d.age + ' yaş ve üzeri'), d.prices.std) + '</ul></div>' : '') + '</form>';
  }
  // the time slider moves the light: it sets above, the page goes dark, and it comes up again from below
  function dawn(n) { var u = n / LAST; return u < .5 ? [50, -6 - u * 70, 1 - u * 1.7] : [50, 150 - u * 58, .2 + (u - .5) * 2.2]; }
  function light(v) { var s = app.querySelector('.ap-sun'); if (s) { s.style.left = v[0] + '%'; s.style.top = v[1] + '%'; s.style.opacity = Math.max(.12, v[2]); } }
  function empty(q) { return q.k === 'pairs' ? !A.pairs.length : q.k === 'leave' || q.k === 'name' || q.k === 'you' || q.miss ? false : !String(A[q.k]).trim(); }
  function label(q) { return q.k === 'you' ? S('Knock', 'Kapıyı çal') : empty(q) ? S('Skip', 'Geç') : S('Continue', 'Devam'); }
  function draw(a, ctx) {
    if (a) { app = a; c = ctx; } if (sent) return end();
    var q = Q[at];
    if (!app.querySelector('.ap-stage')) app.innerHTML = '<div class="ap"><i class="ap-sun" aria-hidden="true"></i><div class="ap-top"></div><i class="glass" aria-hidden="true"></i><div class="ap-line" role="progressbar" aria-valuemin="0" aria-valuemax="' + Q.length + '"><i></i></div><div class="ap-stage"></div><div class="ap-foot"></div></div>';
    app.querySelector('.ap-top').innerHTML = c.bar(); var ln = app.querySelector('.ap-line'); ln.setAttribute('aria-label', S('Progress', 'İlerleme')); ln.setAttribute('aria-valuenow', at); ln.firstChild.style.transform = 'scaleX(' + (at + 1) / Q.length + ')';
    app.querySelector('.ap-stage').innerHTML = '<section class="ap-q ' + (dir < 0 ? 'back' : '') + ' is-' + q.k + '"><h1 id="ap-q" tabindex="-1">' + q.q() + '</h1>' + (q.sub() ? '<p class="ap-sub">' + q.sub() + '</p>' : '') + q.body() + '</section>';
    app.querySelector('.ap-foot').innerHTML = (at ? '<button class="way" type="button" id="ap-back">' + S('Back', 'Geri') + '</button>' : c.i ? '<span></span>' : '<a class="way" href="/club">' + S('Back', 'Geri') + '</a>') + '<p class="msg" role="alert"></p><button class="ask" type="button" id="ap-next">' + label(q) + '</button>';
    light(q.k === 'leave' ? dawn(slot()) : q.light); if (window.MLGlass) { MLGlass.mount(app.querySelector('.glass')); MLGlass.turn(at * .7); } P.css(); c.wire(); wire(q);
  }
  function grow(x) { x.style.height = 'auto'; x.style.height = x.scrollHeight + 'px'; }
  function wire(q) {
    var $ = function (s) { return app.querySelector(s); }, nx = $('#ap-next'), msg = $('.ap-foot .msg'); nx.onclick = next; if ($('#ap-back')) $('#ap-back').onclick = function () { if (q.k === 'pairs' && duel) { duel -= 1; dir = -1; return draw(); } go(-1); };
    [['#ap-first', 'first'], ['#ap-last', 'last'], ['#ap-' + q.k, q.k]].forEach(function (z) {
      var x = $(z[0]); if (!x || x.type === 'range') return; if (x.tagName === 'TEXTAREA') grow(x);
      x.oninput = function () { A[z[1]] = x.value.replace(/\n/g, ' '); keep(); msg.textContent = ''; if (x.tagName === 'TEXTAREA') grow(x); nx.textContent = label(q); };
      x.onkeydown = function (e) { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); if (z[1] === 'first') $('#ap-last').focus(); else next(); };
    });
    var r = $('#ap-leave'); if (r) r.oninput = function () { var n = +r.value; A.leave = clock(n); keep(); $('#ap-time').textContent = A.leave; if ($('#ap-said').textContent !== said(n)) $('#ap-said').textContent = said(n); r.setAttribute('aria-valuetext', A.leave); light(dawn(n)); };
    var rb = [].slice.call(app.querySelectorAll('[data-v]')); rb.forEach(function (b, n) {
      b.tabIndex = A[q.k] ? (A[q.k] === b.dataset.v ? 0 : -1) : n ? -1 : 0;
      b.onclick = function () { A[q.k] = b.dataset.v; keep(); rb.forEach(function (y) { y.setAttribute('aria-checked', y === b); y.tabIndex = y === b ? 0 : -1; }); nx.textContent = label(q); };
      b.onkeydown = function (e) { var s = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (!s) return; e.preventDefault(); var y = rb[(n + s + rb.length) % rb.length]; y.focus(); y.click(); };
    });
    [].forEach.call(app.querySelectorAll('[data-d]'), function (b) { b.onclick = function () { if (timer) return; A.pairs[duel] = b.dataset.d; keep(); b.parentNode.classList.add('done'); b.setAttribute('aria-pressed', 'true'); timer = setTimeout(function () { timer = 0; dir = 1; if (duel < PAIR.length - 1) { duel += 1; draw(); focus(); } else go(1); }, 380); }; });
    var f = $('#f'); if (f) f.onsubmit = function (e) { e.preventDefault(); next(); };
  }
  function focus() { var x = app.querySelector('.ap-in'), h = app.querySelector('#ap-q'); if (x && matchMedia('(hover:hover) and (pointer:fine)').matches) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } else if (h) h.focus({ preventScroll: true }); }
  function go(n) { clearTimeout(timer); timer = 0; dir = n; at = Math.max(0, Math.min(Q.length - 1, at + n)); if (Q[at].k === 'pairs') duel = n < 0 ? PAIR.length - 1 : 0; draw(); scrollTo(0, 0); focus(); }
  function next() {
    var q = Q[at], msg = app.querySelector('.ap-foot .msg'), bad = q.miss && q.miss(); if (bad) { msg.textContent = bad; var x = app.querySelector('.ap-in'); if (q.k === 'name' && A.first.trim()) x = app.querySelector('#ap-last'); x.focus(); return; }
    if (q.k === 'leave' && !A.leave) { A.leave = clock(slot()); keep(); } if (q.k !== 'you') return go(1);
    if (busy) return; var f = app.querySelector('#f'), b = app.querySelector('#ap-next'), r = P.read(f, { L: c.L, limit: 18 }), el = f.elements;
    if (r.error) { msg.textContent = r.error; if (r.el && r.el.type !== 'hidden') r.el.focus(); return; }
    msg.textContent = ''; busy = true; b.disabled = true;
    c.post('apply', Object.assign(r.data, { i: c.i, email: el.email.value, phone: el.phone.value, website: el.website.value, consent: el.consent.checked, news: el.news.checked, answers: { work: A.work, leave: A.leave, spot: A.spot, role: A.role, pairs: PAIR.map(function (x, n) { return A.pairs[n] || ''; }), track: A.track, guest: A.guest, place: A.place, ig: el.ig.value } }))
      .then(function () { sent = true; try { sessionStorage.removeItem(KEY); } catch (e) {} end(); scrollTo(0, 0); }).catch(function (err) { msg.textContent = err.message; b.disabled = false; }).then(function () { busy = false; });
  }
  // after the knock: the evening they have just described, as a note at the door
  function end() {
    var of = function (list, k) { var x = list.filter(function (y) { return y[0] === A[k]; })[0]; return x ? S(x[1], x[2]) : ''; }, t = c.L === 'tr' ? 2 : 0, picks = PAIR.map(function (p, n) { return A.pairs[n] ? p[t + (A.pairs[n] === 'b' ? 1 : 0)] : ''; }).filter(Boolean).join(', ');
    var rows = [[S('By day', 'Gündüz'), A.work], [S('Leaves at', 'Çıkış'), A.leave], [S('Look here first', 'İlk bakılacak yer'), of(SPOT, 'spot')], [S('In the group', 'Grupta'), of(ROLE, 'role')], [S('Picks', 'Seçimi'), picks], [S('Plays', 'Çalar'), A.track], [S('Saves a chair for', 'Sandalye ayırdığı'), A.guest]].filter(function (x) { return x[1].trim(); });
    app.innerHTML = '<div class="ap ap-end"><i class="ap-sun" aria-hidden="true" style="left:50%;top:-8%"></i><div class="ap-top">' + c.bar() + '</div><div class="ap-done"><div><h1 id="sent" tabindex="-1">' + S('We heard you knock.', 'Kapıyı duyduk.') + '</h1><p>' + S('We read every application ourselves. If there is a place for you, your page arrives by email.', 'Her başvuruyu kendimiz okuyoruz. Yerin hazır olduğunda sayfan e-postana gelecek.') + '</p><a class="way" href="/events">' + S('See the next nights', 'Sıradaki geceler') + '</a></div><dl class="ap-note"><div class="who">' + esc((A.first + ' ' + A.last).trim()) + '</div>' + rows.map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd></div>'; }).join('') + '</dl></div></div>';
    c.wire(); app.querySelector('#sent').focus({ preventScroll: true });
  }
  return { draw: draw, sent: function () { return sent; } };
})();
