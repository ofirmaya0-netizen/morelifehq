// What The Keys does outside the phone, on /members-club: the phone opens until it fills the screen and three places follow.
// The sea (drag the boat, the sun goes down), the road at night (hold to drive) and the sky (drag to another city).
// Chrome objects: scripts/club-chrome.py. MLWorld.start(section, lang, cities) · MLWorld.at(section, progress 0..1)
window.MLWorld = (function () {
  var el, L, C = [], cv, g, W = 0, H = 0, run = 0, near = false, p = 0, calm = matchMedia('(prefers-reduced-motion: reduce)'), IM = {}, last = 0, T = 0, act = 0, pick = -1;
  var sea = { off: 0, v: .1, yaw: 0, food: false, music: false }, road = { hold: false, sp: .12, d: 0, x: 0, done: false }, sky = { off: 0, v: 0, roll: 0, snap: false }, drag = null;
  var S = function (en, tr) { return L === 'tr' ? tr : en; }, cl = function (x, a, b) { return Math.max(a, Math.min(b, x)); }, sm = function (x) { x = cl(x, 0, 1); return x * x * (3 - 2 * x); }, $ = function (s) { return el.querySelector(s); }, all = function (s) { return [].slice.call(el.querySelectorAll(s)); };
  var rgb = function (a, k) { return 'rgba(' + a.map(Math.round).join(',') + ',' + (k == null ? 1 : k) + ')'; };
  var ramp = function (st, v, k) { var i = 0; while (i < st.length - 2 && v > st[i + 1][0]) i++; var a = st[i], b = st[i + 1], t = cl((v - a[0]) / (b[0] - a[0]), 0, 1); return a[k].map(function (x, n) { return x + (b[k][n] - x) * t; }); };
  var OPEN = .09, PART = (1 - OPEN) / 3; // the opening, then three equal parts
  var local = function (i) { return cl((p - OPEN - i * PART) / PART, 0, 1); };

  function img(k) { var i = new Image(); i.onload = function () { IM[k] = i; if (calm.matches) paint(0); }; i.src = '/img/world/' + k + '.webp'; }
  function vert(a, b, y0, y1) { var q = g.createLinearGradient(0, y0, 0, y1); q.addColorStop(0, rgb(a)); q.addColorStop(1, rgb(b)); return q; }
  function glow(x, y, r, c, k) { var q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, rgb(c, k)); q.addColorStop(1, rgb(c, 0)); g.fillStyle = q; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
  function frame(im, a) { var n = Math.round(im.width / im.height); return cl(Math.round((a * .5 + .5) * (n - 1)), 0, n - 1) * im.height; } // a: -1..1

  /* ---------- the sea ---------- */
  var SKY = [[0, [226, 208, 182], [250, 232, 204], [172, 146, 118], [120, 96, 74]], [.38, [196, 134, 82], [250, 206, 146], [176, 116, 70], [92, 56, 34]], [.68, [84, 44, 22], [222, 126, 54], [122, 62, 28], [40, 23, 15]], [1, [14, 11, 10], [58, 32, 18], [34, 20, 14], [11, 9, 8]]];
  function drawSea(dt) {
    var v = cl(local(0) * .92 + sea.off, 0, 1), dv = v - sea.v; sea.v += dv * (calm.matches ? 1 : Math.min(1, dt * 4)); var turn = cl(dv * 9, -1, 1); sea.yaw += (turn - sea.yaw) * Math.min(1, dt * 3); v = sea.v;
    var tall = W < H, hy = H * (tall ? .53 : .57), sx0 = W * (.70 - .16 * v), sy = hy - H * .40 * (1 - v / .74), i;
    g.fillStyle = vert(ramp(SKY, v, 1), ramp(SKY, v, 2), 0, hy); g.fillRect(0, 0, W, hy);
    if (v > .7) { g.fillStyle = 'rgba(246,239,228,' + (v - .7) * 2.4 + ')'; for (i = 0; i < 70; i++) { var a = i * 137.5 % 1000 / 1000, b = i * 71.3 % 1000 / 1000; g.fillRect(a * W, b * hy * .8, i % 5 ? 1.2 : 2, i % 5 ? 1.2 : 2); } }
    glow(sx0, sy, H * .62, [255, 196, 120], .55 * (1 - sm((v - .72) / .28))); g.save(); g.beginPath(); g.rect(0, 0, W, hy); g.clip(); g.fillStyle = rgb([255, 240 - v * 60, 214 - v * 130]); g.beginPath(); g.arc(sx0, sy, H * .075, 0, 7); g.fill(); g.restore();
    g.fillStyle = vert(ramp(SKY, v, 3), ramp(SKY, v, 4), hy, H); g.fillRect(0, hy, W, H - hy);
    for (i = 0; i < 34; i++) { var k = i / 34, y = hy + 3 + k * k * (H - hy), wd = (18 + k * 150) * (.6 + .4 * Math.sin(i * 2.1 + T * 1.3)), x = sx0 + Math.sin(i * 1.7 + T * .8) * (8 + k * 60); g.fillStyle = rgb([255, 214, 160], (.42 - k * .3) * (1 - sm((v - .74) / .26))); g.fillRect(x - wd / 2, y, wd, 1 + k * 3); }
    for (i = 0; i < 26; i++) { var k2 = i / 26, y2 = hy + 8 + k2 * k2 * (H - hy), x2 = ((i * 263 + T * (12 + k2 * 40)) % (W + 300)) - 150; g.fillStyle = 'rgba(246,239,228,' + (.05 + .06 * k2) + ')'; g.fillRect(x2, y2, 60 + k2 * 170, 1 + k2 * 1.5); }
    var im = IM.boat; if (!im) return; var F = im.height, big = calm.matches ? 1 : sm((p - OPEN * .1) / OPEN), z = Math.min(W * (tall ? 1.06 : .54), H * .82) * (tall ? .62 + .38 * big : .50 + .50 * big), bx = W * .5 + (tall ? (v - .5) * W * .34 : (.02 + (v - .1) * .24) * W) * big, wl = hy + H * (tall ? .085 : .12), bob = Math.sin(T * 1.1) * z * .006, f = frame(im, sea.yaw), top = wl - z * .81 + bob, j;
    if (sea.music) for (i = 0; i < 5; i++) { var q = (T * .35 + i / 5) % 1; g.strokeStyle = 'rgba(255,214,160,' + (1 - q) * .55 + ')'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(bx, wl, z * (.24 + q * .75), z * (.035 + q * .13), 0, 0, 7); g.stroke(); }
    for (j = 0; j < 54; j++) { var s = j / 54, sh = Math.sin(j * .55 + T * 2.2) * (1 + s * 11); g.globalAlpha = (1 - s) * .46; g.drawImage(im, f, F * .81 - s * F * .70, F, F * .70 / 54, bx - z / 2 + sh, wl + s * z * .42, z, z * .42 / 54 + 1); } g.globalAlpha = 1;
    g.save(); g.translate(bx, wl); g.rotate(Math.sin(T * .9) * .012 + sea.yaw * .03); g.beginPath(); g.rect(-z, -z * 2, 2 * z, z * 2 + z * .012); g.clip(); g.drawImage(im, f, 0, F, F, -z / 2, top - wl, z, z);
    if (sea.food) { var cs = Math.cos(sea.yaw * .75); [[.53, .165, .80, .70], [.53, .165, .25, .665]].forEach(function (l) { for (var n = 1; n < 11; n++) { var u = n / 11, lx = (l[0] + (l[2] - l[0]) * u - .5) * cs * z + .02 * z, ly = (l[1] + (l[3] - l[1]) * u + Math.sin(u * 3.14) * .035 - .81) * z; glow(lx, ly, z * .035, [255, 190, 100], .7); g.fillStyle = '#fff3dc'; g.beginPath(); g.arc(lx, ly, z * .0042, 0, 7); g.fill(); } }); } g.restore();
    g.strokeStyle = 'rgba(255,240,220,.35)'; g.lineWidth = 1.4; for (i = 0; i < 3; i++) { g.beginPath(); g.ellipse(bx, wl + 2 + i * 5, z * (.27 + i * .05), z * (.012 + i * .007), 0, .2, 2.95); g.stroke(); }
    var m = Math.round(1020 + v * 270); text('.w0 .wclock', ('0' + Math.floor(m / 60)).slice(-2) + S(':', '.') + ('0' + m % 60).slice(-2)); el.style.setProperty('--ink0', v < .5 ? '#131210' : '#f6efe4');
  }

  /* ---------- the road ---------- */
  function drawRoad(dt) {
    var go = road.done ? 0 : road.hold ? 1 : .12; road.sp += (go - road.sp) * Math.min(1, dt * (road.hold ? 1.4 : 2.2)); road.x += road.sp * dt * W * 1.25; if (!road.done) road.d += road.sp * dt * (road.hold ? .155 : .05); if (road.d >= 1 && !road.done) { road.done = true; road.d = 1; say(); }
    var tall = W < H, gy = H * (tall ? .50 : .59), pole = H * (tall ? .30 : .42), i, x, n; g.fillStyle = vert([28, 17, 12], [104, 54, 22], 0, gy); g.fillRect(0, 0, W, gy); glow(W * .5, gy, W * .62, [200, 104, 36], .34);
    [[.045, tall ? .13 : .20, [38, 22, 14], 7], [.11, tall ? .08 : .13, [22, 14, 11], 13]].forEach(function (l, k) { // two rows of hills with lit windows
      var st = Math.max(W, 900) / 9, o = road.x * l[0]; g.fillStyle = rgb(l[2]); g.beginPath(); g.moveTo(0, gy); for (x = 0; x <= W + 12; x += 12) { var u = (x + o) / st; g.lineTo(x, gy - H * l[1] * (.58 + .26 * Math.sin(u * .9 + k * 2) + .16 * Math.sin(u * 2.3 + k))); } g.lineTo(W, gy); g.fill();
      for (i = 0; i < 60; i++) { x = ((i * 197.3 * l[3] - o) % (W + 40) + W + 40) % (W + 40) - 20; var u2 = (x + o) / st, hh = H * l[1] * (.58 + .26 * Math.sin(u2 * .9 + k * 2) + .16 * Math.sin(u2 * 2.3 + k)); g.fillStyle = 'rgba(255,196,120,' + (.25 + .5 * (i * 37 % 10) / 10) + ')'; g.fillRect(x, gy - hh * (.12 + .74 * (i * 53 % 100) / 100), 2, 2); } });
    g.fillStyle = vert([30, 21, 17], [12, 10, 9], gy, H); g.fillRect(0, gy, W, H - gy); g.fillStyle = 'rgba(246,239,228,.20)'; g.fillRect(0, gy, W, 1.5);
    var z = Math.min(W * (W < H ? 1.16 : .66), H * 1.30), cx = W * (tall ? .5 : .54) + road.sp * W * .02, base = gy + H * .075, un = z / 1.12 / 7.2, im = IM.car, wh = IM.wheel, gap = W * .62, lamps = [];
    n = Math.ceil(W / gap) + 2; for (i = 0; i < n; i++) { x = ((i * gap - road.x) % (n * gap) + n * gap) % (n * gap) - gap; lamps.push(x); g.fillStyle = '#0f0b09'; g.fillRect(x, gy - pole, 3, pole); g.fillRect(x, gy - pole, H * .05, 3); glow(x + H * .05, gy - pole + 6, H * (tall ? .11 : .18) * (1 + road.sp * .3), [255, 186, 100], .75); g.save(); g.scale(1, .16); glow(x + H * .05, (gy + H * .08) / .16, H * .34, [255, 176, 90], .36); g.restore(); }
    g.fillStyle = 'rgba(246,239,228,.55)'; var ds = W * .16; for (x = -(road.x % ds); x < W + ds; x += ds) { g.globalAlpha = tall ? 1 : sm((x - W * .32) / (W * .10)); g.fillRect(x, gy + H * (tall ? .135 : .16), ds * (.42 + road.sp * .3), H * .006); } g.globalAlpha = 1;
    if (road.sp > .25) for (i = 0; i < 16; i++) { x = W - ((road.x * (1.6 + i % 4 * .3) + i * 331) % (W * 1.5)); g.fillStyle = 'rgba(255,214,160,' + (road.sp - .25) * .20 + ')'; g.fillRect(x, H * (.18 + .036 * i), W * .22 * road.sp, 1.3); }
    if (!im || !wh) return; if (!road.c) { road.c = document.createElement('canvas'); road.c.width = im.width; road.c.height = im.height; }
    var c = road.c.getContext('2d'), iw = im.width, ih = im.height, zh = z / 2; c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, iw, ih); c.drawImage(im, 0, 0); c.globalCompositeOperation = 'source-atop';
    c.fillStyle = 'rgba(30,15,8,.34)'; c.fillRect(0, 0, iw, ih); lamps.forEach(function (lx) { var q = (lx + H * .05 - (cx - z / 2)) / z * iw, r = iw * .17, gr = c.createLinearGradient(q - r, 0, q + r, 0); gr.addColorStop(0, 'rgba(255,220,170,0)'); gr.addColorStop(.5, 'rgba(255,226,184,.62)'); gr.addColorStop(1, 'rgba(255,220,170,0)'); c.fillStyle = gr; c.fillRect(q - r, 0, 2 * r, ih); });
    var U = z / (1.12 * .40 * 9 / 2 * 2), wr = .30 * U, wy = base - wr, ty = wy - (.5 * zh + .36 * U), shake = Math.sin(T * 31) * road.sp * .7;
    g.fillStyle = 'rgba(0,0,0,.5)'; g.beginPath(); g.ellipse(cx, base, z * .44, H * .012, 0, 0, 7); g.fill(); g.save(); g.globalAlpha = .20; g.translate(0, 2 * base); g.scale(1, -1); g.drawImage(road.c, cx - z / 2, ty, z, zh); g.restore();
    [-1.02, 1.06].forEach(function (k) { var x0 = cx + k * U, d = wr * 2 / .592; g.fillStyle = '#0c0908'; g.beginPath(); g.arc(x0, wy - U * .01, .335 * U, 0, 7); g.fill(); g.save(); g.translate(x0, wy); g.rotate(road.x / wr); g.drawImage(wh, -d / 2, -d / 2, d, d); g.restore(); }); g.drawImage(road.c, cx - z / 2, ty + shake, z, zh);
    var hx = cx + 1.60 * U, hy = wy + .24 * -U, be = g.createLinearGradient(hx, 0, hx + W * .5, 0); be.addColorStop(0, 'rgba(255,232,190,.50)'); be.addColorStop(1, 'rgba(255,232,190,0)'); g.fillStyle = be; g.beginPath(); g.moveTo(hx, hy - U * .05); g.lineTo(hx + W * .5, hy - U * .42); g.lineTo(hx + W * .5, base + U * .16); g.lineTo(hx, hy + U * .06); g.fill(); glow(hx, hy, U * .34, [255, 236, 200], .85); glow(cx - 1.62 * U, hy + U * .04, U * .22, [220, 70, 30], .65 + (road.hold ? 0 : .2));
    el.style.setProperty('--trip', road.d); all('.wroute li').forEach(function (x1, k) { x1.classList.toggle('on', road.d >= [0, .5, .995][k]); });
  }
  function say() { var b = $('.whold'); b.textContent = road.done ? S('Again', 'Bir daha') : S('Hold to drive', 'Basılı tut, gidelim'); text('.w1 .wline', road.done ? S('We are here. Somebody is waiting at the door.', 'Geldik. Kapıda seni bekleyen biri var.') : S('Your flight lands, the car is already there.', 'Uçağın indi, araç çoktan orada.')); }

  /* ---------- the sky ---------- */
  var AIR = [[0, [232, 206, 170], [246, 230, 206]], [.5, [214, 150, 96], [250, 218, 172]], [1, [92, 50, 26], [214, 128, 62]]], PUFF;
  function puff() { if (PUFF) return PUFF; PUFF = document.createElement('canvas'); PUFF.width = 640; PUFF.height = 300; var c = PUFF.getContext('2d'); for (var i = 0; i < 26; i++) { var a = i * 137.5 % 100 / 100, b = i * 61.8 % 100 / 100, x = 110 + a * 420, y = 150 + (b - .5) * 110 * (1 - Math.abs(a - .5)), r = 50 + 60 * (1 - Math.abs(a - .5) * 1.6) * (.6 + b * .5), q = c.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, 'rgba(255,250,242,.34)'); q.addColorStop(1, 'rgba(255,250,242,0)'); c.fillStyle = q; c.fillRect(0, 0, 640, 300); } return PUFF; }
  function drawSky(dt) {
    var tall = W < H, n = C.length, goal = cl(local(2) * 1.12 * (n - 1) + sky.off, 0, n - 1); if (!drag) goal = Math.round(goal); var dv = goal - sky.v; sky.v += dv * (calm.matches ? 1 : Math.min(1, dt * 3.4)); sky.roll += (cl(dv * 1.5, -1, 1) - sky.roll) * Math.min(1, dt * 4);
    var v = n > 1 ? sky.v / (n - 1) : 0, i; g.fillStyle = vert(ramp(AIR, v, 1), ramp(AIR, v, 2), 0, H); g.fillRect(0, 0, W, H); glow(W * .82, H * .2, H * .8, [255, 226, 170], .5);
    var cloud = function (k, s, al) { var w0 = s * Math.max(W, H * .9), sp = T * (18 + k * 9) * (W / 1200 + .4), x = ((k * 397 - sp - sky.v * W * .55 * (1 + k % 3 * .3)) % (W + w0 * 1.2) + (W + w0 * 1.2)) % (W + w0 * 1.2) - w0, y = ((k * 233 + sp * .55) % (H + w0 * .5)) - w0 * .45; g.globalAlpha = al * (1 - sm((y + w0 * .3 - H * .52) / (H * .22))); g.drawImage(puff(), x, y, w0, w0 * .47); g.globalAlpha = 1; };
    for (i = 0; i < 5; i++) cloud(i * 2 + 1, .55, .75); g.textAlign = 'center'; g.textBaseline = 'middle';
    var fs = Math.min(W * (W < H ? .235 : .19), H * .34); g.font = '400 ' + fs + 'px "Instrument Serif", Georgia, serif'; try { g.letterSpacing = -fs * .035 + 'px'; } catch (e) {}
    C.forEach(function (c, k) { var d = k - sky.v; if (Math.abs(d) > 1.2) return; g.globalAlpha = cl(1 - Math.abs(d) * 1.1, 0, 1); g.fillStyle = v > .62 ? '#fff6e8' : '#131210'; g.fillText(c.name, W * .5 + d * W * .86, H * (tall ? .27 : .30)); }); g.globalAlpha = 1; try { g.letterSpacing = '0px'; } catch (e) {}
    var im = IM.plane; if (im) { var F = im.height, z = Math.min(W * (W < H ? 1.0 : .50), H * .66), x = W * .5 + sky.roll * W * .06, y = H * (tall ? .47 : .55) + Math.sin(T * .8) * H * .012, f = frame(im, -sky.roll); g.save(); g.globalAlpha = .13; g.translate(x + z * (tall ? -.30 : .12), y + z * (tall ? .40 : .46)); g.scale(-.62, .62); g.filter = 'brightness(0)'; g.drawImage(im, f, 0, F, F, -z / 2, -z / 2, z, z); g.restore(); g.save(); g.translate(x, y); g.rotate(sky.roll * .20); g.scale(-1, 1); g.drawImage(im, f, 0, F, F, -z / 2, -z / 2, z, z); g.restore(); }
    for (i = 0; i < 3; i++) cloud(i * 3 + 2, .95, .62); el.style.setProperty('--ink2', v > .62 ? '#fff6e8' : '#131210');
    var now = cl(Math.round(sky.v), 0, n - 1); if (now !== pick) { pick = now; text('.w2 .wline', C[now].line); text('.wtime', C[now].at); all('.wcity i').forEach(function (d, k) { d.classList.toggle('on', k === now); }); }
  }

  var DRAW = [drawSea, drawRoad, drawSky];
  function text(s, t) { var n = $(s); if (n && n.textContent !== t) n.textContent = t; }
  function paint(dt) {
    if (!W) return; var o = sm(p / OPEN), k = act, edge = (p - OPEN) / PART, fr = edge - Math.floor(edge); g.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
    if (!calm.matches) { k = cl(Math.floor(edge), 0, 2); el.style.setProperty('--o', o); }
    if (k !== act || !el.hasAttribute('data-on')) { act = k; el.setAttribute('data-on', k); all('.hud').forEach(function (h, i) { h.classList.toggle('on', i === k); h.inert = i !== k; }); all('[data-world]').forEach(function (b, i) { b.setAttribute('aria-pressed', i === k); }); if (k !== 1) road.hold = false; }
    DRAW[k](dt); var nx = !calm.matches && k < 2 ? sm((fr - .90) / .10) : 0; // the next place rises over this one
    if (nx > 0) { g.save(); g.beginPath(); var r = Math.hypot(W, H) * nx; g.arc(W / 2, H, r, 0, 7); g.clip(); DRAW[k + 1](dt); g.restore(); }
    el.style.setProperty('--hud', calm.matches ? 1 : sm((o - .8) / .2) * (k < 2 ? 1 - sm((fr - .84) / .08) : 1));
  }
  function loop(now) { run = 0; if (!near || !el.isConnected) return; var dt = Math.min(.05, (now - last) / 1000 || 0); last = now; T += dt; paint(dt); run = requestAnimationFrame(loop); }
  function size() { var b = cv.getBoundingClientRect ? $('.win') : null; if (!b) return; W = b.clientWidth; H = b.clientHeight; var k = Math.min(devicePixelRatio || 1, 2, 1700 / Math.max(W, H)); cv.width = Math.round(W * k); cv.height = Math.round(H * k); if (calm.matches) paint(0); }
  addEventListener('resize', function () { if (el && el.isConnected) size(); });

  return {
    at: function (x) { p = cl(x, 0, 1); var was = near; near = x > -.12 && x < 1.12; if (near && !was) { ['boat', 'car', 'wheel', 'plane'].forEach(function (k) { if (!IM[k]) img(k); }); size(); } if (calm.matches) return; if (near && !run) { last = performance.now(); run = requestAnimationFrame(loop); } },
    start: function (section, lang, cities) {
      el = section; L = lang; C = cities; cv = $('canvas'); g = cv.getContext('2d'); near = false; act = 0; pick = -1; say();
      var win = $('.win'); win.onpointerdown = function (e) { if (e.target.closest('button,a')) return; drag = { x: e.clientX, y: e.clientY }; if (act === 1 && !road.done) road.hold = true; };
      var move = function (e) { if (!drag) return; var dx = (e.clientX - drag.x) / W; drag.x = e.clientX; if (act === 0) sea.off = cl(sea.off + dx * 1.1, -1, 1); if (act === 2) sky.off = cl(sky.off - dx * 2.2, 1 - C.length, C.length - 1); if (calm.matches) paint(.016); }, up = function () { if (drag && act === 2) sky.off = Math.round(cl(local(2) * 1.12 * (C.length - 1) + sky.off, 0, C.length - 1)) - cl(local(2) * 1.12 * (C.length - 1), 0, C.length - 1); drag = null; road.hold = false; if (calm.matches) paint(.016); };
      win.onpointermove = move; win.onpointerup = up; win.onpointercancel = up; win.onpointerleave = up;
      var h = $('.whold'), dn = function (e) { if (road.done) { road.done = false; road.d = 0; say(); return; } road.hold = true; if (e.pointerId != null) try { h.setPointerCapture(e.pointerId); } catch (x) {} if (calm.matches) { road.d = 1; road.done = true; say(); paint(.016); } };
      h.onpointerdown = dn; h.onpointerup = h.onpointercancel = h.onblur = function () { road.hold = false; }; h.oncontextmenu = function (e) { e.preventDefault(); }; h.onkeydown = function (e) { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); dn(e); } }; h.onkeyup = function () { road.hold = false; };
      all('[data-add]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-add'); sea[k] = !sea[k]; b.setAttribute('aria-pressed', sea[k]); if (calm.matches) paint(.016); }; });
      $('.wsun').oninput = function () { sea.off = this.value / 100 - local(0) * .92; if (calm.matches) paint(.016); };
      all('[data-fly]').forEach(function (b) { b.onclick = function () { var base = cl(local(2) * 1.12 * (C.length - 1), 0, C.length - 1); sky.off = cl(Math.round(sky.v) + +b.getAttribute('data-fly'), 0, C.length - 1) - base; if (calm.matches) paint(.016); }; });
      all('[data-world]').forEach(function (b, i) { b.onclick = function () { if (calm.matches) { act = i; el.removeAttribute('data-on'); return paint(.016); } scrollTo({ top: el.getBoundingClientRect().top + scrollY + (OPEN + (i + .22) * PART) * (el.offsetHeight - innerHeight), behavior: 'smooth' }); }; });
    }
  };
})();
