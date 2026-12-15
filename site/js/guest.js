// Public event / invite page: RSVP form, campaign attribution, privacy-safe counters.
(function () {
  'use strict';
  var C = window.ML || {}, qs = new URLSearchParams(location.search), utm = {};
  var ref = (qs.get('ref') || '').slice(0, 20);
  try { if (ref) sessionStorage.setItem('ml-ref-' + C.e, ref); else ref = sessionStorage.getItem('ml-ref-' + C.e) || ''; } catch (e) {}
  ['source', 'medium', 'campaign', 'content'].forEach(function (k) { var v = qs.get('utm_' + k); if (v) utm[k] = v.slice(0, 80); });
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
  var msg = document.getElementById('g-msg'), btn = form.querySelector('button[type=submit]');
  // The number always leaves the form in international form: the chosen country code is put in front unless one was typed.
  function mlPhone(cc, raw) { var d = String(raw || '').replace(/[^0-9+]/g, ''); if (!d) return ''; if (/^00/.test(d)) d = '+' + d.slice(2); if (d.charAt(0) !== '+') d = (cc || '+') + d.replace(/^0+/, ''); return /^\+[1-9][0-9]{7,14}$/.test(d) ? d : null; }
  // Bringing people: one required full-name field per guest, shown as soon as a number is chosen.
  var plusSel = form.elements.plus, namesBox = document.getElementById('g-names');
  function nameInputs() { return namesBox ? [].slice.call(namesBox.querySelectorAll('input[name=guestName]')) : []; }
  function phoneInputs() { return namesBox ? [].slice.call(namesBox.querySelectorAll('input[name=guestPhone]')) : []; }
  function drawNames() {
    if (!plusSel || !namesBox) return;
    var n = parseInt(plusSel.value, 10) || 0, old = nameInputs().map(function (x) { return x.value; }), oldP = phoneInputs().map(function (x) { return x.value; }), h = '';
    for (var k = 0; k < n; k++) h += '<div class="field"><label for="g-gn' + k + '">Guest ' + (k + 1) + ' · full name</label><input id="g-gn' + k + '" name="guestName" type="text" autocomplete="off" maxlength="80" required></div>' + (!C.plusPass ? '' :
      '<div class="field"><label for="g-gp' + k + '">Guest ' + (k + 1) + ' · phone / WhatsApp</label><input id="g-gp' + k + '" name="guestPhone" type="tel" autocomplete="off" inputmode="tel" maxlength="40" placeholder="532 123 45 67" required></div>');
    if (n && C.plusPass) h += '<p class="g-plusnote">Each guest gets an entry pass of their own on WhatsApp once your request is confirmed.</p>';
    namesBox.innerHTML = h; namesBox.hidden = !n;
    nameInputs().forEach(function (x, k) { if (old[k]) x.value = old[k]; });
    phoneInputs().forEach(function (x, k) { if (oldP[k]) x.value = oldP[k]; });
  }
  if (plusSel) { plusSel.addEventListener('change', drawNames); drawNames(); }
  form.addEventListener('submit', function (ev) {
    ev.preventDefault(); msg.className = 'g-msg'; msg.textContent = '';
    var gn = nameInputs(), miss = gn.filter(function (x) { var bad = !x.value.trim(); if (bad) x.setAttribute('aria-invalid', 'true'); else x.removeAttribute('aria-invalid'); return bad; });
    var el = form.elements, gp = phoneInputs().map(function (x) { var v = mlPhone(el.cc ? el.cc.value : '', x.value); if (!v) x.setAttribute('aria-invalid', 'true'); else x.removeAttribute('aria-invalid'); return v; }), data = { guestNames: gn.map(function (x) { return x.value.trim(); }), guestPhones: gp, t: C.t, slug: C.slug, name: el.name.value, email: el.email.value, phone: el.phone ? mlPhone(el.cc ? el.cc.value : '', el.phone.value) : '', plus: el.plus ? el.plus.value : 0, note: el.note ? el.note.value : '', website: el.website.value, consent: el.consent.checked, marketing: !!(el.marketing && el.marketing.checked), showName: !!(el.showName && el.showName.checked), ref: ref, utm: utm };
    if (!data.name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.email.trim())) { msg.className = 'g-msg bad'; msg.textContent = 'Please enter your name and a valid email.'; return; }
    if (data.phone === null) { msg.className = 'g-msg bad'; msg.textContent = 'Please enter your phone number with its country code, for example +90 532 123 45 67.'; return; }
    if (el.phone && el.phone.required && !data.phone) { msg.className = 'g-msg bad'; msg.textContent = 'Please enter your phone number.'; return; }
    if (miss.length) { msg.className = 'g-msg bad'; msg.textContent = 'Please enter the full name of each guest you are bringing.'; miss[0].focus(); return; }
    if (gp.some(function (v) { return !v; })) { msg.className = 'g-msg bad'; msg.textContent = 'Please enter a phone number for each guest you are bringing, for example 532 123 45 67 or +44 7700 900123.'; phoneInputs()[gp.findIndex(function (v) { return !v; })].focus(); return; }
    if (!data.consent) { msg.className = 'g-msg bad'; msg.textContent = 'Please confirm that you have read the privacy notice.'; return; }
    btn.disabled = true; btn.textContent = 'Sending…';
    fetch('/api/public/rsvp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.j.error || 'Something went wrong.');
        // Measured only after the server saved the request, and once per saved request.
        if (r.j.created && typeof window.gtag === 'function') window.gtag('event', 'rsvp_submitted', { event_slug: C.slug || 'private', transaction_id: r.j.ref });
        if (cta) cta.remove();
        form.outerHTML = '<div role="status" class="g-done"><div class="g-tick" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg></div><h2 class="g-title" style="font-size:clamp(28px,6vw,40px)">Request <span class="serif accent" style="display:inline">received.</span></h2><p style="color:var(--mute)">Thank you. This is not a confirmation yet: the More Life team reviews every request, and you will get your entry pass once your place is confirmed.</p>' +
          (r.j.share ? '<div class="g-share-own"><p style="font-weight:500;margin-bottom:8px">Bringing someone?</p><div class="sh-code"><label class="sr-only" for="g-own">Your personal link</label><input id="g-own" readonly value="' + location.origin + r.j.share + '" style="text-transform:none" onfocus="this.select()"><button class="btn quiet" type="button" id="g-own-c">Copy</button></div><p class="sh-note" style="margin-top:8px">This is your personal link. Send it to the friends you would like to bring, so their requests arrive under your name. Every request is still reviewed.</p></div>' : '') + '</div>';
        var oc = document.getElementById('g-own-c'); if (oc) oc.onclick = function () { var u = document.getElementById('g-own').value; if (navigator.share) navigator.share({ url: u }).catch(function () {}); else if (navigator.clipboard) navigator.clipboard.writeText(u).then(function () { oc.textContent = 'Copied'; }); };
      })
      .catch(function (e) { msg.className = 'g-msg bad'; msg.textContent = e.message === 'Failed to fetch' ? 'Connection error. Your details are still here: please try again.' : e.message; btn.disabled = false; btn.textContent = 'Send request'; });
  });
})();
