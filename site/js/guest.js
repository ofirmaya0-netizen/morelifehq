// Public event / invite page: RSVP form, campaign attribution, privacy-safe counters.
(function () {
  'use strict';
  var C = window.ML || {}, qs = new URLSearchParams(location.search), utm = {};
  var ref = (qs.get('ref') || '').slice(0, 20);
  try { if (ref) sessionStorage.setItem('ml-ref-' + C.e, ref); else ref = sessionStorage.getItem('ml-ref-' + C.e) || ''; } catch (e) {}
  // a promoter's link (?p=CODE) is kept for this visit too, so the request is theirs even after browsing around
  var promo = (qs.get('p') || '').slice(0, 20);
  try { if (promo) sessionStorage.setItem('ml-p-' + C.e, promo); else promo = sessionStorage.getItem('ml-p-' + C.e) || ''; } catch (e) {}
  ['source', 'medium', 'campaign', 'content'].forEach(function (k) { var v = qs.get('utm_' + k); if (v) utm[k] = v.slice(0, 80); });
  // what a friend who comes in through the guest's own link earns them (Getir & kazan), in the event's currency
  function earnAmount(x) { try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency: x.currency || 'TRY', currencyDisplay: 'narrowSymbol', maximumFractionDigits: x.fixed % 1 ? 2 : 0 }).format(x.fixed); } catch (e) { return x.fixed + ' ' + (x.currency || ''); } }
  try { // keep the campaign for this visit only, so a later RSVP on the same tab is still attributed
    var key = 'ml-utm-' + C.e;
    if (Object.keys(utm).length) sessionStorage.setItem(key, JSON.stringify(utm)); else utm = JSON.parse(sessionStorage.getItem(key) || '{}');
  } catch (e) {}
  // Counters carry the event id and campaign tags only: never the invite key, a name or an address.
  function hit(kind) { if (!C.track) return; try { navigator.sendBeacon('/api/public/hit', new Blob([JSON.stringify({ e: C.e, k: kind, utm: utm })], { type: 'application/json' })); } catch (e) {} }
  hit('view');
  var gl = document.getElementById('g-guests'); if (gl && window.MLGuests) window.MLGuests(gl, C.e, { invite: C.t });
  var wh = document.getElementById('g-when');
  if (wh && C.d) { // days left, counted on Istanbul's calendar
    var today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' }), n = Math.round((Date.parse(C.d) - Date.parse(today)) / 864e5);
    var txt = n === 0 ? 'Tonight' : n === 1 ? 'Tomorrow' : n > 1 && n <= 60 ? 'In ' + n + ' days' : '';
    if (txt) { wh.textContent = txt; wh.hidden = false; if (n <= 1) wh.classList.add('hot'); }
  }
  var cta = document.getElementById('g-cta'), fm = document.getElementById('g-form');
  // Standing or a table: the first step. Standing opens the request form here; a table goes on to the table page.
  var way = document.getElementById('g-way'), back = document.getElementById('g-way-back');
  var steps = document.getElementById('g-steps');
  function step(standing) { fm.hidden = !standing; way.hidden = standing; if (back) back.hidden = !standing; if (steps) steps.lastChild.classList.toggle('on', standing); }
  if (way && fm) {
    step(false);
    // the cards in the panel and the dock at the foot of a phone screen do the same thing
    document.querySelectorAll('[data-way=standing]').forEach(function (b) {
      b.addEventListener('click', function (ev) { ev.preventDefault(); if (fm.hidden) step(true); (steps || fm).scrollIntoView({ behavior: 'smooth', block: 'start' }); var f = fm.querySelector('input'); if (f) setTimeout(function () { f.focus({ preventScroll: true }); }, 450); });
    });
    if (back) back.addEventListener('click', function () { step(false); way.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
    // when the venue has a plan, the table card says so; when tables are running out, it says how many are left
    var tw = way.querySelector('[data-way=table] small');
    if (tw && C.e && C.track) fetch('/api/public/table-plan?e=' + encodeURIComponent(C.e)).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.plan) return;
      var ts = j.plan.shapes.filter(function (s) { return s.k === 'table'; }), off = {}; (j.taken || []).forEach(function (t) { off[t] = 1; });
      var free = ts.filter(function (s) { return !off[s.id]; }).length; if (!free) return;
      tw.textContent = free === 1 ? 'One table left.' : free * 2 <= ts.length ? 'Only ' + free + ' tables left.' : 'Choose yours on the floor plan.';
      if (free * 2 <= ts.length) tw.classList.add('hot');
    }).catch(function () {});
  }
  var panel = fm && (fm.closest('.g-panel') || fm);
  if (cta && fm && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (en) { cta.classList.toggle('off', en[0].isIntersecting); }, { threshold: 0.15 }).observe(panel);
  }
  if (fm) document.querySelectorAll('[data-rsvp]').forEach(function (b) {
    b.addEventListener('click', function (ev) {
      ev.preventDefault();
      if (way && !way.hidden) { way.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; } // the choice comes first
      fm.scrollIntoView({ behavior: 'smooth', block: 'start' }); var f = fm.querySelector('input'); if (f) setTimeout(function () { f.focus({ preventScroll: true }); }, 500);
    });
  });
  var sh = document.getElementById('g-share');
  if (sh) sh.addEventListener('click', function () { // the public address only: no campaign tags, never an invite key
    var u = location.origin + location.pathname, lab = sh.querySelector('span');
    if (navigator.share) navigator.share({ title: document.title, url: u }).catch(function () {});
    else if (navigator.clipboard) navigator.clipboard.writeText(u).then(function () { lab.textContent = 'Link copied'; sh.classList.add('said'); setTimeout(function () { lab.textContent = 'Share'; sh.classList.remove('said'); }, 2000); });
  });
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches, img = document.querySelector('.g-poster .g-img');
  if (img && !still && matchMedia('(hover: hover)').matches) { // the poster leans toward the pointer
    var po = img.parentNode;
    po.addEventListener('pointermove', function (ev) { var r = po.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width - .5, y = (ev.clientY - r.top) / r.height - .5; img.classList.add('live'); img.style.transform = 'rotateY(' + (x * 9).toFixed(2) + 'deg) rotateX(' + (-y * 9).toFixed(2) + 'deg) scale(1.015)'; });
    po.addEventListener('pointerleave', function () { img.classList.remove('live'); img.style.transform = ''; });
  }
  if (!still && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (en) { en.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }); }, { threshold: 0.08 });
    document.querySelectorAll('.g-desc').forEach(function (n) { if (n.getBoundingClientRect().top > innerHeight) { n.classList.add('rv'); io.observe(n); } });
  }
  var tix = document.getElementById('g-tix'); if (tix) tix.addEventListener('click', function () { hit('ticket'); });
  var form = document.getElementById('g-form'); if (!form) return;
  var el = form.elements, msg = document.getElementById('g-msg'), btn = form.querySelector('button[type=submit]'), label0 = btn.textContent;
  var crew = document.getElementById('g-names'), add = document.getElementById('g-add'), left = document.getElementById('g-left'), full = document.getElementById('g-full');
  var MAX = C.plusOnes || 0, PP = C.plusPass === true, CC = C.cc || [['TR', '+90']], seq = 0;
  var QR = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="3" y="15" width="6" height="6" rx="1"/><path d="M15 15h2.5v2.5H15zM19 19h2M19 15.5h2M15 20h2.5"/></svg>';
  var WARN = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5"/><path d="M8 4.8v3.7M8 10.9v.2"/></svg>';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // The number always leaves the form in international form: the chosen country code is put in front unless one was typed.
  function mlPhone(cc, raw) { var d = String(raw || '').replace(/[^0-9+]/g, ''); if (!d) return ''; if (/^00/.test(d)) d = '+' + d.slice(2); if (d.charAt(0) !== '+') d = (cc || '+') + d.replace(/^0+/, ''); return /^\+[1-9][0-9]{7,14}$/.test(d) ? d : null; }
  // What is wrong with a number, in words ('' when it is fine). A Turkish number is ten digits after +90.
  function phoneProblem(cc, raw, whose, required) {
    if (!String(raw || '').replace(/[^0-9]/g, '')) return required ? 'Enter ' + (whose === 'Your' ? 'your' : whose) + ' WhatsApp number.' : '';
    var v = mlPhone(cc, raw);
    if (v && v.indexOf('+90') === 0 && v.length !== 13) return whose + ' number looks too ' + (v.length < 13 ? 'short' : 'long') + '. Enter 10 digits after +90.';
    return v ? '' : whose + ' number needs its country code, for example +44 7700 900123.';
  }
  function whose(k, name) { var f = String(name || '').trim().split(/\s+/)[0]; return (f || 'Guest ' + (k + 1)) + '’s'; }
  function cards() { return crew ? [].slice.call(crew.querySelectorAll('.g-pass')) : []; }
  function ccOptions(sel) { return CC.map(function (c) { return '<option value="' + esc(c[1]) + '"' + (c[1] === sel ? ' selected' : '') + '>' + esc(c[1] ? c[0] + ' ' + c[1] : c[0]) + '</option>'; }).join(''); }
  // The code box shows the code; the list behind it names the country.
  function showCode(s) { var v = s.parentNode.querySelector('.g-ccv'); if (v) v.textContent = s.value || '+'; }
  [].slice.call(form.querySelectorAll('.g-cc select')).forEach(showCode); // a browser that restored the form keeps its choice
  // One pass card per guest. Each starts with the host's country code; with plusPass each gets a number and a pass of their own.
  // One pass card per guest: first and last name, a WhatsApp number of their own and gender (every guest form asks for them).
  // Each starts with the host's country code; with plusPass each guest also gets a pass of their own.
  function guestCard() {
    var id = ++seq, cc = el.cc ? el.cc.value : '+90';
    return '<div class="g-pass' + (PP ? '' : ' plain') + '"><div class="g-pass-top"><b></b><span class="g-pt-r"><button class="g-rm" type="button">Remove</button>' + (PP ? QR : '') + '</span></div><div class="g-pass-body">' +
      '<div class="g-two"><label class="g-box" for="g-gf' + id + '"><span class="g-k">First name</span><input id="g-gf' + id + '" name="guestFirst" type="text" autocomplete="off" autocapitalize="words" maxlength="60" required></label>' +
      '<label class="g-box" for="g-gl' + id + '"><span class="g-k">Last name</span><input id="g-gl' + id + '" name="guestLast" type="text" autocomplete="off" autocapitalize="words" maxlength="60" required></label></div>' +
      '<div class="g-box g-tel2"><label class="g-cc"><span class="g-k">Code</span><span class="g-ccv" aria-hidden="true">' + esc(cc || '+') + '</span><select name="guestCc">' + ccOptions(cc) + '</select></label><label class="g-num" for="g-gp' + id + '"><span class="g-k">WhatsApp number</span><input id="g-gp' + id + '" name="guestPhone" type="tel" autocomplete="off" inputmode="tel" maxlength="40" placeholder="532 123 45 67" required></label></div>' +
      '<label class="g-box g-sel" for="g-gg' + id + '"><span class="g-k">Gender</span><select id="g-gg' + id + '" name="guestGender" required><option value="">Select</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></select></label>' +
      '</div>' + (PP ? '<div class="g-stub" aria-hidden="true">' + QR + '</div>' : '') + '</div>';
  }
  // The button says what will be asked for: one pass each when guests get their own.
  function label(n) { return PP ? (n ? 'Request ' + (n + 1) + ' passes' : 'Request my pass') : label0; }
  // Numbers, labels, the count sent to the server and the add button follow the cards on the page.
  function sync() {
    var cs = cards(), n = cs.length;
    cs.forEach(function (c, k) {
      var t = 'Guest ' + (k + 1), s = c.querySelector('select[name=guestCc]');
      c.querySelector('.g-pass-top b').textContent = t; c.querySelector('.g-rm').setAttribute('aria-label', 'Remove guest ' + (k + 1));
      if (s) s.setAttribute('aria-label', t + ' country code');
    });
    if (el.plus) el.plus.value = n;
    if (add) add.hidden = n >= MAX;
    if (full) full.hidden = !MAX || n < MAX;
    if (left) left.textContent = n ? (MAX - n) + ' more allowed' : MAX === 1 ? 'One allowed' : 'Up to ' + MAX;
    if (!btn.disabled) btn.textContent = label(n);
  }
  if (add && crew) add.addEventListener('click', function () {
    if (cards().length >= MAX) return;
    crew.insertAdjacentHTML('beforeend', guestCard()); sync();
    var cs = cards(), f = cs[cs.length - 1].querySelector('input'); if (f) f.focus();
  });
  if (crew) crew.addEventListener('click', function (ev) {
    var rm = ev.target.closest ? ev.target.closest('.g-rm') : null; if (!rm) return;
    var c = rm.closest('.g-pass'), k = cards().indexOf(c); c.remove(); sync();
    var cs = cards(), nx = cs[k] || cs[k - 1]; (nx ? nx.querySelector('input') : add).focus();
  });
  sync();
  // A wrong answer is said under its own box; the box drops the warning as soon as it is changed.
  function clearBad(box) {
    box.removeAttribute('data-bad'); var n = box.nextElementSibling; if (n && n.classList.contains('g-err')) n.parentNode.removeChild(n);
    [].slice.call(box.querySelectorAll('input,textarea,select')).forEach(function (i) { i.removeAttribute('aria-invalid'); i.removeAttribute('aria-describedby'); });
  }
  function markBad(inp, text) {
    var box = inp.closest('.g-box'), p = document.createElement('p'); clearBad(box);
    box.setAttribute('data-bad', ''); p.className = 'g-err'; p.id = inp.id + '-err'; p.innerHTML = WARN; p.appendChild(document.createTextNode(text));
    box.parentNode.insertBefore(p, box.nextSibling); inp.setAttribute('aria-invalid', 'true'); inp.setAttribute('aria-describedby', p.id);
  }
  form.addEventListener('input', function (ev) {
    var b = ev.target.closest ? ev.target.closest('.g-box[data-bad]') : null; if (b) clearBad(b);
    if (ev.target.matches && ev.target.matches('.g-cc select')) showCode(ev.target);
  });
  form.addEventListener('change', function (ev) {
    if (ev.target.matches && ev.target.matches('.g-cc select')) showCode(ev.target);
    if (ev.target === el.consent && el.consent.checked && /privacy notice/.test(msg.textContent)) { msg.className = 'g-msg'; msg.textContent = ''; }
  });
  // The event stopped taking requests while the page was open: the form gives way to a short card that says so.
  function closed(text) {
    var sale = /ticketed/i.test(text);
    if (cta) cta.remove();
    form.outerHTML = '<div class="g-closed" role="status"><h2>' + (sale ? 'Tickets are on sale' : 'Guest list closed') + '</h2><p>' + esc(sale ? 'Requests are closed now that tickets are on sale.' : text) + '</p>' + (sale ? '<a class="btn" href="' + esc(location.pathname + location.search) + '">See tickets</a>' : '') + '</div>';
  }
  // The date of birth from its three lists: 'YYYY-MM-DD', '' when a part is missing, null for a day that does not exist.
  function dobOf() {
    var d = +el.dobDay.value, m = +el.dobMonth.value, y = +el.dobYear.value; if (!d || !m || !y) return '';
    var t = new Date(Date.UTC(y, m - 1, d)); if (t.getUTCDate() !== d || t.getUTCMonth() !== m - 1) return null;
    return y + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
  }
  // full years on the night (the event's date; today when it has none)
  function ageOn(bd, day) {
    var b = bd.split('-').map(Number), o = /^\d{4}-\d{2}-\d{2}$/.test(day || '') ? day.split('-').map(Number) : [new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate()];
    return o[0] - b[0] - (o[1] < b[1] || (o[1] === b[1] && o[2] < b[2]) ? 1 : 0);
  }
  form.addEventListener('submit', function (ev) {
    ev.preventDefault(); msg.className = 'g-msg'; msg.textContent = '';
    [].slice.call(form.querySelectorAll('.g-box[data-bad]')).forEach(clearBad);
    var bad = [], need = function (inp, text) { if (inp && text) { markBad(inp, text); bad.push(inp); } };
    var first = el.firstName.value.trim(), last = el.lastName.value.trim(), name = (first + ' ' + last).trim(), email = el.email.value.trim(), cc = el.cc ? el.cc.value : '', phone = '';
    need(el.firstName, first ? '' : 'Enter your first name.');
    need(el.lastName, last ? '' : 'Enter your last name.');
    need(el.email, !email ? 'Enter your email.' : /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? '' : 'Check your email, for example name@example.com.');
    var pr0 = phoneProblem(cc, el.phone.value, 'Your', true); need(el.phone, pr0); if (!pr0) phone = mlPhone(cc, el.phone.value) || '';
    var bd = dobOf();
    need(el.dobDay, bd === '' ? 'Enter your date of birth.' : bd === null ? 'Check your date of birth: that day does not exist.' : C.age && ageOn(bd, C.d) < C.age ? 'Sorry, this event is for guests aged ' + C.age + ' and over.' : '');
    need(el.gender, el.gender.value ? '' : 'Choose your gender.');
    var seen = {}, gn = [], gp = [], people = []; if (phone) seen[phone] = 1;
    cards().forEach(function (c, k) {
      var q = function (n) { return c.querySelector('[name=' + n + ']'); }, fi = q('guestFirst'), li = q('guestLast'), pi = q('guestPhone'), cs = q('guestCc'), gi = q('guestGender');
      var f = fi.value.trim(), l = li.value.trim(), G = 'Guest ' + (k + 1) + '’s';
      need(fi, f ? '' : 'Enter ' + G + ' first name.');
      need(li, l ? '' : 'Enter ' + G + ' last name.');
      var pc = cs ? cs.value : '', pr = phoneProblem(pc, pi.value, whose(k, f), true), v = pr ? '' : mlPhone(pc, pi.value);
      if (!pr && seen[v]) pr = 'Each guest needs a number of their own.';
      need(pi, pr); if (v) seen[v] = 1;
      need(gi, gi.value ? '' : 'Choose ' + G + ' gender.');
      gn.push((f + ' ' + l).trim()); gp.push(v || ''); people.push({ firstName: f, lastName: l, phone: v || '', gender: gi.value });
    });
    if (!el.consent.checked) { msg.className = 'g-msg bad'; msg.textContent = 'Please confirm that you have read the privacy notice.'; }
    if (bad.length) { bad[0].focus(); return; }
    if (!el.consent.checked) { el.consent.focus(); return; }
    var data = { guestPeople: people, guestNames: gn, guestPhones: gp, t: C.t, slug: C.slug, firstName: first, lastName: last, name: name, birthDate: bd, gender: el.gender.value, email: email, phone: phone, plus: gn.length, note: el.note ? el.note.value : '', website: el.website.value, consent: true, marketing: !!(el.marketing && el.marketing.checked), showName: !!(el.showName && el.showName.checked), ref: ref, p: promo, utm: utm };
    btn.disabled = true; btn.textContent = 'Sending…';
    fetch('/api/public/rsvp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, st: r.status, j: j || {} }; }); })
      .then(function (r) {
        if (!r.ok) { var er = new Error(r.j.error || 'Something went wrong. Please try again.'); er.st = r.st; throw er; }
        // Measured only after the server saved the request, and once per saved request.
        if (r.j.created && typeof window.gtag === 'function') window.gtag('event', 'rsvp_submitted', { event_slug: C.slug || 'private', transaction_id: r.j.ref });
        if (cta) cta.remove();
        var people = PP && gn.length ? [[name, 'You']].concat(gn.map(function (g) { return [g, 'Guest']; })) : [];
        form.outerHTML = '<div role="status" class="g-done"><div class="g-tick" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg></div><h2 class="g-title" style="font-size:clamp(28px,6vw,40px)">Request <span class="serif" style="display:inline">sent.</span></h2>' +
          '<p style="color:var(--mute)">This is not a confirmation yet. The More Life team reviews every request' + (people.length ? '; once you’re confirmed, each pass goes to its own WhatsApp.' : ', and you will get your entry pass once your place is confirmed.') + '</p>' +
          (people.length ? '<div class="g-plist">' + people.map(function (p) { return '<div class="g-prow"><div><b>' + esc(p[0]) + '</b><small>' + p[1] + '</small></div><em><span>Pending</span></em></div>'; }).join('') + '</div>' : '') +
          (r.j.share ? '<div class="g-share-own"><p style="font-weight:500;margin-bottom:8px">Bringing someone?</p><div class="sh-code"><label class="sr-only" for="g-own">Your personal link</label><input id="g-own" readonly value="' + esc(location.origin + r.j.share) + '" style="text-transform:none" onfocus="this.select()"><button class="btn quiet" type="button" id="g-own-c">Copy</button></div><p class="sh-note" style="margin-top:8px">This is your personal link. Send it to the friends you would like to bring, so their requests arrive under your name. Every request is still reviewed.</p>' + (r.j.earn ? '<p class="sh-note" style="margin-top:6px">You earn <b data-i18n="off" style="color:var(--ink)">' + esc(earnAmount(r.j.earn)) + '</b> for every friend who comes in through it.</p>' : '') + '</div>' : '') + '</div>';
        var oc = document.getElementById('g-own-c'); if (oc) oc.onclick = function () { var u = document.getElementById('g-own').value; if (navigator.share) navigator.share({ url: u }).catch(function () {}); else if (navigator.clipboard) navigator.clipboard.writeText(u).then(function () { oc.textContent = 'Copied'; }); };
      })
      .catch(function (e) {
        if (e.st === 404 || e.st === 409) { closed(e.message); return; }
        msg.className = 'g-msg bad'; msg.textContent = e instanceof TypeError ? 'Connection error. Your details are still here: please try again.' : e.message;
        btn.disabled = false; btn.textContent = label(cards().length);
      });
  });
})();
