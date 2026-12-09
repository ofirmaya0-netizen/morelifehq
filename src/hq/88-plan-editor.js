/* Floor plan editor: a venue draws its own room — tables, bar, DJ, entrance — and HQ uses it everywhere a plan is shown.
   A photo or drawing of the real plan can be laid underneath to trace over; it stays on this device and is not saved. */
(function () {
  var H = HQ, e = H.esc;
  var KIND = { round: { k: 'table', s: 'e', w: 44, h: 44, name: 'Yuvarlak masa' }, box: { k: 'table', s: 'r', w: 70, h: 44, name: 'Kare masa' }, bar: { k: 'fix', s: 'r', c: 'bar', w: 220, h: 44, label: 'BAR', name: 'Bar' }, dj: { k: 'fix', s: 'b', c: 'bar', w: 70, h: 110, label: 'DJ', name: 'DJ' }, sofa: { k: 'fix', s: 'b', c: 'sofa', w: 160, h: 22, label: '', name: 'Koltuk' }, door: { k: 'fix', s: 'b', c: 'door', w: 110, h: 16, label: 'Giriş', name: 'Giriş' }, other: { k: 'fix', s: 'b', c: 'dark', w: 90, h: 60, label: '', name: 'Diğer' } };
  var FILL = { room: 'rgba(243,238,230,.03)', carpet: 'rgba(243,238,230,.04)', sofa: 'rgba(243,238,230,.16)', dark: 'rgba(243,238,230,.1)', bar: 'rgba(243,238,230,.2)', door: 'rgba(127,209,160,.35)', wood: 'rgba(243,238,230,.12)', bistro: 'rgba(243,238,230,.14)' };
  H.planEditor = async function (venue, done) {
    var d; try { d = await H.api('venue-links/plan-edit?venue=' + encodeURIComponent(venue)); } catch (err) { H.toast(err.message, 'bad'); return; }
    var W = d.plan ? d.plan.w : 800, HH = d.plan ? d.plan.h : 500, shapes = d.plan ? JSON.parse(JSON.stringify(d.plan.shapes)) : [{ x: 8, y: 8, w: 784, h: 484, s: 'b', k: 'fix', c: 'room', label: '' }], sel = -1, bg = '', dirty = false, n = shapes.filter(function (s) { return s.k === 'table'; }).length;
    var root = document.createElement('div'); root.className = 'pe'; document.body.appendChild(root); document.body.style.overflow = 'hidden';
    root.innerHTML = '<header><div><b>' + e(venue) + '</b> · kat planı' + (d.builtin ? ' <span class="pill plain">hazır plan · düzenlersen kendi kopyan olur</span>' : '') + '</div><div class="row"><button class="btn sm ghost" type="button" data-x>Kapat</button><button class="btn pri sm" type="button" id="pe-save">Kaydet</button></div></header>' +
      '<div class="pe-b"><aside><p class="eye">Ekle</p><div class="pe-add">' + Object.keys(KIND).map(function (k) { return '<button class="btn sm" type="button" data-add="' + k + '">' + KIND[k].name + '</button>'; }).join('') + '</div>' +
      '<p class="eye" style="margin-top:20px">Seçili şekil</p><div id="pe-sel"><p class="small dim">Bir şekle tıklayın; sürükleyerek taşıyın.</p></div>' +
      '<p class="eye" style="margin-top:20px">Altlık</p><input type="file" id="pe-bg" accept="image/*" hidden><button class="btn sm" type="button" id="pe-bgb">Plan görseli yükle</button><p class="small dim" style="margin-top:6px">Gerçek planın fotoğrafını altına koyup üzerinden çizin. Görsel kaydedilmez.</p>' +
      '<p class="small dim" style="margin-top:18px" id="pe-count"></p></aside><div class="pe-c"><svg id="pe-svg" viewBox="0 0 ' + W + ' ' + HH + '"></svg></div></div>';
    var svg = root.querySelector('#pe-svg'), panel = root.querySelector('#pe-sel');
    function draw() {
      svg.innerHTML = (bg ? '<image href="' + bg + '" x="0" y="0" width="' + W + '" height="' + HH + '" opacity=".45" preserveAspectRatio="xMidYMid meet"/>' : '') + shapes.map(function (s, i) {
        var t = s.k === 'table', fill = t ? 'rgba(243,238,230,.92)' : FILL[s.c] || FILL.dark, stroke = i === sel ? 'var(--acc)' : t ? 'none' : 'rgba(243,238,230,.25)', a = ' data-i="' + i + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + (i === sel ? 3 : 1) + '" style="cursor:' + (s.c === 'room' ? 'default' : 'move') + '"';
        var el = s.s === 'e' ? '<ellipse cx="' + (s.x + s.w / 2) + '" cy="' + (s.y + s.h / 2) + '" rx="' + s.w / 2 + '" ry="' + s.h / 2 + '"' + a + '/>' : '<rect x="' + s.x + '" y="' + s.y + '" width="' + s.w + '" height="' + s.h + '" rx="' + (s.s === 'r' ? 10 : 2) + '"' + a + '/>';
        return el + (s.label ? '<text x="' + (s.x + s.w / 2) + '" y="' + (s.y + s.h / 2 + 4) + '" text-anchor="middle" font-size="' + (t ? 11 : 12) + '" font-weight="600" fill="' + (t ? '#0E0B0A' : 'rgba(243,238,230,.8)') + '" pointer-events="none">' + e(s.label) + '</text>' : '');
      }).join('');
      root.querySelector('#pe-count').textContent = shapes.filter(function (s) { return s.k === 'table'; }).length + ' masa · ' + (dirty ? 'kaydedilmemiş değişiklik var' : 'kayıtlı');
    }
    function side() {
      var s = shapes[sel];
      if (!s) { panel.innerHTML = '<p class="small dim">Bir şekle tıklayın; sürükleyerek taşıyın.</p>'; return; }
      panel.innerHTML = '<div class="form" style="grid-template-columns:1fr 1fr">' + H.field({ name: 'label', label: s.k === 'table' ? 'Masa adı' : 'Yazı', value: s.label, full: 1, max: 30 }) + H.field({ name: 'w', label: 'Genişlik', type: 'number', value: Math.round(s.w) }) + H.field({ name: 'h', label: 'Yükseklik', type: 'number', value: Math.round(s.h) }) + '</div>' + (s.c === 'room' ? '' : '<div class="row" style="margin-top:10px"><button class="btn sm" type="button" id="pe-dup">Kopyala</button><button class="btn sm bad" type="button" id="pe-del">Sil</button></div>');
      panel.oninput = function (x) { var v = x.target.value; if (x.target.name === 'label') s.label = v.slice(0, 30); else s[x.target.name] = Math.max(8, Math.min(x.target.name === 'w' ? W : HH, parseFloat(v) || 8)); dirty = true; draw(); };
      var del = panel.querySelector('#pe-del'), dup = panel.querySelector('#pe-dup');
      if (del) del.onclick = function () { shapes.splice(sel, 1); sel = -1; dirty = true; draw(); side(); };
      if (dup) dup.onclick = function () { var c = JSON.parse(JSON.stringify(s)); c.x = Math.min(W - c.w, s.x + 20); c.y = Math.min(HH - c.h, s.y + 20); if (c.k === 'table') { n += 1; c.id = 't' + Date.now().toString(36) + n; c.label = 'Masa ' + n; } shapes.push(c); sel = shapes.length - 1; dirty = true; draw(); side(); };
    }
    function pt(ev) { var r = svg.getBoundingClientRect(), k = Math.max(W / r.width, HH / r.height), ox = (r.width - W / k) / 2, oy = (r.height - HH / k) / 2; return { x: (ev.clientX - r.left - ox) * k, y: (ev.clientY - r.top - oy) * k }; }
    var drag = null;
    svg.onpointerdown = function (ev) { var t = ev.target.closest('[data-i]'), i = t ? +t.getAttribute('data-i') : -1; if (i > -1 && shapes[i].c === 'room') i = -1; sel = i; if (i > -1) { var p = pt(ev); drag = { dx: p.x - shapes[i].x, dy: p.y - shapes[i].y }; svg.setPointerCapture(ev.pointerId); } draw(); side(); };
    svg.onpointermove = function (ev) { if (!drag || sel < 0) return; var p = pt(ev), s = shapes[sel]; s.x = Math.max(0, Math.min(W - s.w, Math.round((p.x - drag.dx) / 5) * 5)); s.y = Math.max(0, Math.min(HH - s.h, Math.round((p.y - drag.dy) / 5) * 5)); dirty = true; draw(); };
    svg.onpointerup = svg.onpointercancel = function () { drag = null; };
    root.querySelector('.pe-add').onclick = function (x) {
      var b = x.target.closest('[data-add]'); if (!b) return; var k = KIND[b.getAttribute('data-add')], off = (shapes.length % 8) * 30 - 105, s = { x: Math.round(W / 2 - k.w / 2 + off), y: Math.round(HH / 2 - k.h / 2 + off * 0.6), w: k.w, h: k.h, s: k.s, k: k.k, label: k.label || '' };
      if (k.c) s.c = k.c; if (k.k === 'table') { n += 1; s.id = 't' + Date.now().toString(36) + n; s.label = 'Masa ' + n; }
      shapes.push(s); sel = shapes.length - 1; dirty = true; draw(); side();
    };
    root.querySelector('#pe-bgb').onclick = function () { root.querySelector('#pe-bg').click(); };
    root.querySelector('#pe-bg').onchange = async function () { if (this.files[0]) { bg = await H.readFile(this.files[0]); draw(); } };
    function close() { root.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', keys); }
    function keys(ev) { if (ev.target.closest('input')) return; if ((ev.key === 'Delete' || ev.key === 'Backspace') && sel > -1 && shapes[sel].c !== 'room') { shapes.splice(sel, 1); sel = -1; dirty = true; draw(); side(); } }
    document.addEventListener('keydown', keys);
    root.querySelector('[data-x]').onclick = async function () { if (dirty && !(await H.modal({ title: 'Kaydetmeden kapatılsın mı?', text: 'Yaptığınız değişiklikler kaybolur.', ok: 'Kapat', danger: 1, cancel: 'Düzenlemeye dön' }))) return; close(); };
    root.querySelector('#pe-save').onclick = async function () { var b = this; H.busy(b, 1); try { var r = await H.api('venue-links/plan-edit', 'PUT', { venue: venue, plan: { name: venue, w: W, h: HH, shapes: shapes } }); dirty = false; H.toast('Plan kaydedildi · ' + r.tables + ' masa', 'ok'); close(); if (done) done(); } catch (err) { H.toast(err.message, 'bad'); H.busy(b, 0); } };
    draw();
  };
  // Event → Masalar: when the venue has no plan yet, offer to draw one; when it has, a way to edit it.
  var tables = H.parts.tables;
  H.parts.tables = async function (root, eventId, title) {
    var out = await tables(root, eventId, title);
    if (H.me.role !== 'owner' && H.me.role !== 'manager') return out;
    try {
      var d = await H.api('venue-links/plan?event=' + eventId), venue = d.venue || (H.me.workspace && H.me.workspace.name) || '';
      if (!venue) return out;
      var bar = document.createElement('div'); bar.className = 'row between'; bar.style.margin = '0 0 14px';
      bar.innerHTML = d.plan ? '<span class="small dim">Kat planı: ' + e(venue) + '</span><button class="btn sm" type="button">Planı düzenle</button>' : '<span class="mute">' + e(venue) + ' için kat planı yok. Çizerseniz masaları plan üzerinde dağıtır, misafire masa seçtirirsiniz.</span><button class="btn pri sm" type="button">Kat planı çiz</button>';
      bar.querySelector('button').onclick = function () { H.planEditor(venue, function () { H.go(H.q().toString(), true); }); };
      root.insertBefore(bar, root.firstChild);
    } catch (x) {}
    return out;
  };
})();
