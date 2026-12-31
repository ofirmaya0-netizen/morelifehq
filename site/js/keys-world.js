// One trip with The Keys, on /members-club: the phone opens until it fills the screen, and a day follows. The departures board
// (pick a city), the plane (drag to steer to another one), the back seat (let the window down), the room (open the curtains)
// and the boat (drag it, the sun goes down). The city stays with you to the end; the clock runs on through all of it.
// Chrome objects: scripts/club-chrome.py. MLWorld.start(section, lang, cities) · MLWorld.at(section, progress 0..1)
window.MLWorld = (function () {
  var el, L, C = [], cv, g, W = 0, H = 0, run = 0, near = false, p = 0, calm = matchMedia('(prefers-reduced-motion: reduce)'), IM = {}, last = 0, T = 0, act = 0;
  var N = 5, city = 0, sea = { off: 0, v: .1, yaw: 0, food: false, music: false }, port = { yaw: 0, aim: .1 }, car = { open: 0, aim: 0, x: 0 }, room = { open: 0, aim: 0 }, sky = { off: 0, v: 0, roll: 0 }, drag = null;
  var S = function (en, tr) { return L === 'tr' ? tr : en; }, cl = function (x, a, b) { return Math.max(a, Math.min(b, x)); }, sm = function (x) { x = cl(x, 0, 1); return x * x * (3 - 2 * x); }, $ = function (s) { return el.querySelector(s); }, all = function (s) { return [].slice.call(el.querySelectorAll(s)); };
  var rgb = function (a, k) { return 'rgba(' + a.map(Math.round).join(',') + ',' + (k == null ? 1 : k) + ')'; };
  var ramp = function (st, v, k) { var i = 0; while (i < st.length - 2 && v > st[i + 1][0]) i++; var a = st[i], b = st[i + 1], t = cl((v - a[0]) / (b[0] - a[0]), 0, 1); return a[k].map(function (x, n) { return x + (b[k][n] - x) * t; }); };
  var OPEN = .06, PART = (1 - OPEN) / N; // the opening, then equal parts
  var local = function (i) { return cl((p - OPEN - i * PART) / PART, 0, 1); };

  function img(k) { var i = new Image(); i.onload = function () { IM[k] = i; if (calm.matches) paint(0); }; i.src = '/img/world/' + k + '.webp'; }
  function vert(a, b, y0, y1) { var q = g.createLinearGradient(0, y0, 0, y1); q.addColorStop(0, rgb(a)); q.addColorStop(1, rgb(b)); return q; }
  function glow(x, y, r, c, k) { var q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, rgb(c, k)); q.addColorStop(1, rgb(c, 0)); g.fillStyle = q; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
  function frame(im, a) { var n = Math.round(im.width / im.height); return cl(Math.round((a * .5 + .5) * (n - 1)), 0, n - 1) * im.height; } // a: -1..1

  var hill = function (u, k) { return .58 + .26 * Math.sin(u * .9 + k * 2) + .16 * Math.sin(u * 2.3 + k); }, some = function (i, k) { var v = Math.sin(i * 127.1 + k * 311.7) * 43758.5; return v - Math.floor(v); };
  // what stands on the horizon of this city: hills, a skyline or snow. x0..x1 on screen, foot at y, h high, moved along by off
  function land(kind, x0, x1, y, h, off, col, k) {
    var x, i, w; g.fillStyle = rgb(col); g.beginPath(); g.moveTo(x0, y + 1);
    if (kind === 'city') { w = h * .46; i = Math.floor((x0 + off) / w); for (x = i * w - off; x < x1; x += w, i++) { var t = h * (.22 + .78 * Math.pow(some(i, k), 2.2)); g.lineTo(x, y - t); g.lineTo(x + w * .86, y - t); g.lineTo(x + w * .86, y - h * .16); g.lineTo(x + w, y - h * .16); } }
    else if (kind === 'snow') { w = h * 1.1; i = Math.floor((x0 + off) / w) - 1; for (x = i * w - off; x < x1 + w; x += w, i++) { g.lineTo(x, y - h * (.35 + .2 * some(i, k))); g.lineTo(x + w * .5, y - h * (.75 + .5 * some(i, k + 3))); } }
    else for (x = x0; x <= x1 + 10; x += 10) g.lineTo(x, y - h * .75 * hill((x + off) / (h * 1.7), k));
    g.lineTo(x1, y + 1); g.fill();
    if (kind === 'snow') { w = h * 1.1; i = Math.floor((x0 + off) / w) - 1; g.fillStyle = 'rgba(255,250,240,.82)'; for (x = i * w - off; x < x1 + w; x += w, i++) { var ty = y - h * (.75 + .5 * some(i, k + 3)), a = h * .34, cx = x + w * .5; g.beginPath(); g.moveTo(cx, ty); g.lineTo(cx + a * .62, ty + a * .72); g.lineTo(cx + a * .2, ty + a * .52); g.lineTo(cx - a * .1, ty + a * .86); g.lineTo(cx - a * .3, ty + a * .5); g.lineTo(cx - a * .62, ty + a * .78); g.fill(); } }
  }
  function spot(x, y, c) { g.fillStyle = 'rgba(255,196,120,' + c + ')'; g.fillRect(x, y, 2, 2); }

  /* ---------- the departures hall ---------- */
  function drawPort(dt) {
    var tall = W < H, fy = H * (tall ? .80 : .80), i, v = local(0), z = tall ? H * .30 : H * .56; port.yaw += ((drag ? port.aim : Math.sin(T * .5) * .35) - port.yaw) * Math.min(1, dt * 4);
    g.fillStyle = vert([236, 214, 184], [250, 232, 204], 0, fy); g.fillRect(0, 0, W, fy); glow(W * .78, fy * .66, H * .55, [255, 206, 140], .7); g.fillStyle = 'rgba(255,244,222,.95)'; g.beginPath(); g.arc(W * .78, fy * (.70 - v * .12), H * .05, 0, 7); g.fill();
    land('hills', 0, W, fy, H * .13, 300, [206, 172, 134], 1); g.fillStyle = 'rgba(150,118,88,.5)'; g.fillRect(0, fy - H * .035, W, H * .035);
    g.fillStyle = 'rgb(172,138,106)'; for (i = 0; i <= 5; i++) g.fillRect(W * i / 5 - 3, 0, 6, fy); g.fillRect(0, fy * .285, W, 5); // the tall glass of the hall
    g.fillStyle = vert([206, 180, 150], [150, 122, 98], fy, H); g.fillRect(0, fy, W, H - fy); for (i = 0; i < 6; i++) { g.fillStyle = 'rgba(255,240,214,.13)'; g.beginPath(); g.moveTo(W * (i + .1) / 5, fy); g.lineTo(W * (i + .9) / 5, fy); g.lineTo(W * (i + .5) / 5, H); g.lineTo(W * (i - .5) / 5, H); g.fill(); }
    var im = IM.case; if (!im) return; var F = im.height, in0 = calm.matches ? 1 : sm((p / OPEN - .35) / .65), x = W * (.5 + (tall ? .34 : .385) * in0) + sm((v - .78) / .22) * W * .5, foot = H * (tall ? .905 : .93), f = frame(im, cl(port.yaw, -1, 1)); g.fillStyle = 'rgba(40,26,16,.28)'; g.beginPath(); g.ellipse(x, foot, z * .27, z * .035, 0, 0, 7); g.fill();
    g.save(); g.globalAlpha = .16; g.translate(0, 2 * foot); g.scale(1, -1); g.drawImage(im, f, 0, F, F, x - z / 2, foot - z * .93, z, z); g.restore(); g.drawImage(im, f, 0, F, F, x - z / 2, foot - z * .93, z, z);
  }

  /* ---------- the back seat ---------- */
  function drawCar(dt) {
    var tall = W < H, c = C[city], k = c.kind, i, x, v = local(2); car.open += (car.aim - car.open) * Math.min(1, dt * (drag ? 12 : 2.6)); car.x += dt * W * (tall ? .5 : .34);
    var L0 = W * (tall ? -.10 : .07), R0 = W * (tall ? 1.06 : .83), top = H * (tall ? .215 : .085), bot = H * (tall ? .56 : .60), hy = top + (bot - top) * .62, path = function (d) { g.beginPath(); g.moveTo(L0 + W * .10 - d, top - d); g.lineTo(R0 - W * .13, top - d); g.quadraticCurveTo(R0 - W * .045 + d, top - d, R0 - W * .02 + d, top + H * .09); g.lineTo(R0 + d, bot - H * .06); g.quadraticCurveTo(R0 + d, bot + d, R0 - W * .05, bot + d); g.lineTo(L0 + W * .05, bot + d); g.quadraticCurveTo(L0 - d, bot + d, L0 + W * .005 - d, bot - H * .07); g.lineTo(L0 + W * .045 - d, top + H * .07); g.quadraticCurveTo(L0 + W * .06 - d, top - d, L0 + W * .10, top - d); g.closePath(); };
    g.fillStyle = vert([30, 21, 16], [15, 11, 9], 0, H); g.fillRect(0, 0, W, H); g.save(); path(0); g.clip(); // outside
    g.fillStyle = vert([224, 186, 142], [252, 228, 190], top, hy); g.fillRect(0, top, W, bot - top); glow(W * .66, top + (hy - top) * .42, H * .42, [255, 220, 160], .85); g.fillStyle = 'rgba(255,246,226,.95)'; g.beginPath(); g.arc(W * .66, top + (hy - top) * .42, H * .038, 0, 7); g.fill();
    land(k, 0, W, hy, H * .20, car.x * .05, k === 'snow' ? [176, 152, 130] : [196, 156, 116], 2); if (k !== 'city') { g.fillStyle = vert([204, 164, 122], [170, 126, 88], hy, bot); g.fillRect(0, hy, W, bot - hy); for (i = 0; i < 12; i++) { x = W * .66 + Math.sin(i * 2 + T) * 14; g.fillStyle = 'rgba(255,236,200,' + (.5 - i * .035) + ')'; g.fillRect(x - 30 - i * 4, hy + 3 + i * i * .5, 60 + i * 8, 2); } }
    land(k === 'city' ? 'city' : 'hills', 0, W, hy + (bot - hy) * .55, H * (k === 'city' ? .30 : .10), car.x * .28, [134, 92, 62], 5); g.fillStyle = 'rgb(110,74,50)'; g.fillRect(0, hy + (bot - hy) * .55, W, bot);
    var gp = W * (tall ? .42 : .21), n = Math.ceil(W / gp) + 3; for (i = 0; i < n; i++) { x = ((i * gp - car.x) % (n * gp) + n * gp) % (n * gp) - gp; g.fillStyle = 'rgba(58,38,26,.94)'; if (k === 'city') { g.fillRect(x, top - 20, W * .008, bot); g.beginPath(); g.arc(x, top + H * .08, H * .016, 0, 7); g.fill(); } else if (k === 'snow') { for (var q = 0; q < 3; q++) { g.beginPath(); g.moveTo(x, bot - H * (.34 - q * .09)); g.lineTo(x - H * (.045 + q * .018), bot - H * (.20 - q * .085)); g.lineTo(x + H * (.045 + q * .018), bot - H * (.20 - q * .085)); g.fill(); } } else { g.beginPath(); g.ellipse(x, bot - H * .12, H * .030, H * (.20 + .05 * some(i, 9)), 0, 0, 7); g.fill(); } }
    g.fillStyle = 'rgba(80,54,38,.9)'; g.fillRect(0, bot - H * .040, W, H * .013); x = W * .13; for (i = -(car.x * 1.5 % x); i < W; i += x) g.fillRect(i, bot - H * .04, W * .006, H * .05);
    var gl = top + (bot - top + 6) * car.open; g.save(); g.beginPath(); g.rect(0, gl, W, bot - gl + 4); g.clip(); g.fillStyle = 'rgba(38,26,20,.34)'; g.fillRect(0, gl, W, bot); [[.18, .10], [.33, .03], [.74, .13]].forEach(function (l) { g.fillStyle = 'rgba(255,246,230,.12)'; g.beginPath(); g.moveTo(W * l[0], bot); g.lineTo(W * (l[0] + l[1]), bot); g.lineTo(W * (l[0] + l[1] + .16), top); g.lineTo(W * (l[0] + .16), top); g.fill(); }); g.restore(); if (car.open > .01) { g.fillStyle = 'rgba(255,250,240,.9)'; g.fillRect(0, gl - 2, W, 3); }
    g.restore(); var ch = g.createLinearGradient(0, top, W * .5, bot); [[0, '#fffaf2'], [.25, '#8d7f73'], [.42, '#fff'], [.6, '#6e6057'], [.8, '#efe6da'], [1, '#93857a']].forEach(function (q) { ch.addColorStop(q[0], q[1]); }); path(H * .006); g.strokeStyle = ch; g.lineWidth = Math.max(4, H * .011); g.stroke();
    var lit = .20 + .5 * car.open; g.save(); g.scale(1, .3); glow(W * .5, (bot + H * .05) / .3, W * .5, [255, 206, 146], lit * .5); g.restore(); g.strokeStyle = 'rgba(255,190,110,.55)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, bot + H * .075); g.quadraticCurveTo(W * .5, bot + H * .055, W, bot + H * .085); g.stroke(); // the door, with its line of light
    g.strokeStyle = ch; g.lineCap = 'round'; g.lineWidth = H * .017; g.beginPath(); g.moveTo(W * (tall ? .62 : .66), bot + H * .125); g.lineTo(W * (tall ? .86 : .78), bot + H * .118); g.stroke(); g.lineCap = 'butt';
    g.save(); if (!tall) g.translate(-W * .085, H * .03); g.fillStyle = '#0d0908'; g.beginPath(); g.moveTo(W * 1.1, H * .20); g.lineTo(W, H * .20); g.quadraticCurveTo(W * (tall ? .90 : .905), H * .20, W * (tall ? .885 : .90), H * .34); g.quadraticCurveTo(W * (tall ? .88 : .895), H * .46, W * .95, H * .47); g.quadraticCurveTo(W * (tall ? .84 : .86), H * .56, W * (tall ? .88 : .87), H); g.lineTo(W * 1.1, H); g.fill(); g.restore(); // the seat in front
    var b = $('.wdown'), t = car.aim > .5 ? S('Window up', 'Camı kapat') : S('Window down', 'Camı indir'); if (b.textContent !== t) b.textContent = t;
  }

  /* ---------- the room ---------- */
  function drawRoom(dt) {
    var tall = W < H, c = C[city], k = c.kind, i; room.open += (room.aim - room.open) * Math.min(1, dt * (drag ? 12 : 2.2)); var o = room.open, fy = H * (tall ? .62 : .615), hy = H * (tall ? .38 : .37), x0 = W * (tall ? -.02 : .05), x1 = W * (tall ? 1.02 : .95), top = H * .035;
    g.fillStyle = vert([64, 44, 32], [92, 66, 48], 0, fy); g.fillRect(0, 0, W, fy); g.save(); g.beginPath(); g.rect(x0, top, x1 - x0, fy - top); g.clip(); // the view
    g.fillStyle = vert([232, 180, 126], [253, 226, 180], top, hy); g.fillRect(0, 0, W, hy); var sx = W * .60; glow(sx, hy - H * .16, H * .5, [255, 220, 156], .9); g.fillStyle = '#fff4dc'; g.beginPath(); g.arc(sx, hy - H * .16, H * .05, 0, 7); g.fill(); land(k, 0, W, hy, H * .17, 900, [196, 144, 100], 4);
    g.fillStyle = vert([214, 156, 106], [150, 100, 66], hy, fy); g.fillRect(0, hy, W, fy - hy); for (i = 0; i < 20; i++) { var q = i / 20; g.fillStyle = 'rgba(255,236,200,' + (.55 - q * .4) + ')'; g.fillRect(sx + Math.sin(i * 1.9 + T) * (6 + q * 40) - 20 - q * 50, hy + 3 + q * q * (fy - hy), 40 + q * 100, 1.5 + q * 2); }
    var im = IM.boat; if (im) { var z = H * (tall ? .15 : .20), bx = W * .42 + Math.sin(T * .12) * W * .03, wl = hy + H * .055; room.bx = bx; room.by = wl - z * .3; g.globalAlpha = .3; g.save(); g.translate(0, 2 * wl); g.scale(1, -1); g.drawImage(im, frame(im, .1), 0, im.height, im.height, bx - z / 2, wl - z * .81, z, z); g.restore(); g.globalAlpha = 1; g.drawImage(im, frame(im, .1), 0, im.height, im.height * .82, bx - z / 2, wl - z * .81, z, z * .82); }
    g.fillStyle = 'rgba(70,46,32,.95)'; g.fillRect(0, fy - H * .105, W, H * .008); for (i = 0; i < W; i += W / (tall ? 14 : 34)) g.fillRect(i, fy - H * .10, 2, H * .1); g.fillStyle = '#4a3324'; [.0, .5, 1].forEach(function (q) { g.fillRect(x0 + (x1 - x0) * q - 4, 0, 8, fy); }); g.restore();
    g.fillStyle = vert([116, 84, 60], [58, 40, 29], fy, H); g.fillRect(0, fy, W, H - fy); g.fillStyle = 'rgba(255,200,136,' + .20 * o + ')'; var hw = (x1 - x0) / 2 * o * .86, mx = (x0 + x1) / 2; g.beginPath(); g.moveTo(mx - hw, fy); g.lineTo(mx + hw, fy); g.lineTo(mx + hw * 1.25 - W * .08, H); g.lineTo(mx - hw * 1.25 - W * .08, H); g.fill();
    var cw = (x1 - x0) / 2, w = cw * (1 - o * .84), nf = 15; [0, 1].forEach(function (side) { for (i = 0; i < nf; i++) { var fw = w / nf, sway = Math.sin(T * 1.1 + i * .7) * 2 * (.3 + o), x = side ? x1 - (i + 1) * fw : x0 + i * fw, gr = g.createLinearGradient(x, 0, x + fw, 0), l = side ? 1 - i / nf : i / nf, br = .74 + .12 * (1 - o) * Math.abs(l); gr.addColorStop(0, rgb([188 * br, 166 * br, 138 * br])); gr.addColorStop(.45, rgb([252 * br + 16, 238 * br + 12, 214 * br + 8])); gr.addColorStop(1, rgb([164 * br, 140 * br, 114 * br])); g.fillStyle = gr; g.beginPath(); g.moveTo(x, top); g.lineTo(x + fw + .6, top); g.lineTo(x + fw + .6 + sway, fy + H * .012); g.quadraticCurveTo(x + fw / 2 + sway, fy + H * .022, x + sway, fy + H * .012); g.fill(); } });
    var rod = g.createLinearGradient(0, top - 6, 0, top + 6); rod.addColorStop(0, '#fff'); rod.addColorStop(.5, '#8d8075'); rod.addColorStop(1, '#e8ddd0'); g.fillStyle = rod; g.fillRect(0, top - 5, W, 9); glow(mx, fy * .6, H * .8, [255, 206, 140], .12 * (1 - o));
    var b = $('.wopen'), t = room.aim > .5 ? S('Close the curtains', 'Perdeyi kapat') : S('Open the curtains', 'Perdeyi aç'); if (b.textContent !== t) b.textContent = t;
  }

  /* ---------- the sea ---------- */
  var SKY = [[0, [226, 208, 182], [250, 232, 204], [172, 146, 118], [120, 96, 74]], [.38, [196, 134, 82], [250, 206, 146], [176, 116, 70], [92, 56, 34]], [.68, [84, 44, 22], [222, 126, 54], [122, 62, 28], [40, 23, 15]], [1, [14, 11, 10], [58, 32, 18], [34, 20, 14], [11, 9, 8]]];
  function drawSea(dt) {
    var v = cl(local(4) * .92 + sea.off, 0, 1), dv = v - sea.v; sea.v += dv * (calm.matches ? 1 : Math.min(1, dt * 4)); var turn = cl(dv * 9, -1, 1); sea.yaw += (turn - sea.yaw) * Math.min(1, dt * 3); v = sea.v;
    var tall = W < H, hy = H * (tall ? .53 : .57), sx0 = W * (.70 - .16 * v), sy = hy - H * .40 * (1 - v / .74), i;
    g.fillStyle = vert(ramp(SKY, v, 1), ramp(SKY, v, 2), 0, hy); g.fillRect(0, 0, W, hy);
    if (v > .7) { g.fillStyle = 'rgba(246,239,228,' + (v - .7) * 2.4 + ')'; for (i = 0; i < 70; i++) { var a = i * 137.5 % 1000 / 1000, b = i * 71.3 % 1000 / 1000; g.fillRect(a * W, b * hy * .8, i % 5 ? 1.2 : 2, i % 5 ? 1.2 : 2); } }
    glow(sx0, sy, H * .62, [255, 196, 120], .55 * (1 - sm((v - .72) / .28))); g.save(); g.beginPath(); g.rect(0, 0, W, hy); g.clip(); g.fillStyle = rgb([255, 240 - v * 60, 214 - v * 130]); g.beginPath(); g.arc(sx0, sy, H * .075, 0, 7); g.fill(); g.restore();
    land(C[city].kind, 0, W, hy, H * .11, 500, ramp(SKY, v, 3).map(function (q) { return q * .82; }), 3); if (v > .62) for (i = 0; i < 46; i++) spot(some(i, 1) * W, hy - some(i, 2) * H * .035 - 2, (v - .62) * 2 * some(i, 4));
    g.fillStyle = vert(ramp(SKY, v, 3), ramp(SKY, v, 4), hy, H); g.fillRect(0, hy, W, H - hy);
    for (i = 0; i < 34; i++) { var k = i / 34, y = hy + 3 + k * k * (H - hy), wd = (18 + k * 150) * (.6 + .4 * Math.sin(i * 2.1 + T * 1.3)), x = sx0 + Math.sin(i * 1.7 + T * .8) * (8 + k * 60); g.fillStyle = rgb([255, 214, 160], (.42 - k * .3) * (1 - sm((v - .74) / .26))); g.fillRect(x - wd / 2, y, wd, 1 + k * 3); }
    for (i = 0; i < 26; i++) { var k2 = i / 26, y2 = hy + 8 + k2 * k2 * (H - hy), x2 = ((i * 263 + T * (12 + k2 * 40)) % (W + 300)) - 150; g.fillStyle = 'rgba(246,239,228,' + (.05 + .06 * k2) + ')'; g.fillRect(x2, y2, 60 + k2 * 170, 1 + k2 * 1.5); }
    var im = IM.boat; if (!im) return; var F = im.height, big = 1, z = Math.min(W * (tall ? 1.06 : .54), H * .82) * (tall ? .62 + .38 * big : .50 + .50 * big), bx = W * .5 + (tall ? (v - .5) * W * .34 : (.02 + (v - .1) * .24) * W) * big, wl = hy + H * (tall ? .085 : .12), bob = Math.sin(T * 1.1) * z * .006, f = frame(im, sea.yaw), top = wl - z * .81 + bob, j;
    if (sea.music) for (i = 0; i < 5; i++) { var q = (T * .35 + i / 5) % 1; g.strokeStyle = 'rgba(255,214,160,' + (1 - q) * .55 + ')'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(bx, wl, z * (.24 + q * .75), z * (.035 + q * .13), 0, 0, 7); g.stroke(); }
    for (j = 0; j < 54; j++) { var s = j / 54, sh = Math.sin(j * .55 + T * 2.2) * (1 + s * 11); g.globalAlpha = (1 - s) * .46; g.drawImage(im, f, F * .81 - s * F * .70, F, F * .70 / 54, bx - z / 2 + sh, wl + s * z * .42, z, z * .42 / 54 + 1); } g.globalAlpha = 1;
    g.save(); g.translate(bx, wl); g.rotate(Math.sin(T * .9) * .012 + sea.yaw * .03); g.beginPath(); g.rect(-z, -z * 2, 2 * z, z * 2 + z * .012); g.clip(); g.drawImage(im, f, 0, F, F, -z / 2, top - wl, z, z);
    if (sea.food) { var cs = Math.cos(sea.yaw * .75); [[.53, .165, .80, .70], [.53, .165, .25, .665]].forEach(function (l) { for (var n = 1; n < 11; n++) { var u = n / 11, lx = (l[0] + (l[2] - l[0]) * u - .5) * cs * z + .02 * z, ly = (l[1] + (l[3] - l[1]) * u + Math.sin(u * 3.14) * .035 - .81) * z; glow(lx, ly, z * .035, [255, 190, 100], .7); g.fillStyle = '#fff3dc'; g.beginPath(); g.arc(lx, ly, z * .0042, 0, 7); g.fill(); } }); } g.restore();
    g.strokeStyle = 'rgba(255,240,220,.35)'; g.lineWidth = 1.4; for (i = 0; i < 3; i++) { g.beginPath(); g.ellipse(bx, wl + 2 + i * 5, z * (.27 + i * .05), z * (.012 + i * .007), 0, .2, 2.95); g.stroke(); }
    hour(1020 + v * 270, v < .5);
  }

  /* ---------- the sky ---------- */
  var AIR = [[0, [232, 206, 170], [246, 230, 206]], [.5, [214, 150, 96], [250, 218, 172]], [1, [92, 50, 26], [214, 128, 62]]], PUFF;
  function puff() { if (PUFF) return PUFF; PUFF = document.createElement('canvas'); PUFF.width = 640; PUFF.height = 300; var c = PUFF.getContext('2d'); for (var i = 0; i < 26; i++) { var a = i * 137.5 % 100 / 100, b = i * 61.8 % 100 / 100, x = 110 + a * 420, y = 150 + (b - .5) * 110 * (1 - Math.abs(a - .5)), r = 50 + 60 * (1 - Math.abs(a - .5) * 1.6) * (.6 + b * .5), q = c.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, 'rgba(255,250,242,.34)'); q.addColorStop(1, 'rgba(255,250,242,0)'); c.fillStyle = q; c.fillRect(0, 0, 640, 300); } return PUFF; }
  function drawSky(dt) {
    var tall = W < H, n = C.length, goal = drag ? cl(city + sky.off, 0, n - 1) : city, dv = goal - sky.v; if (Math.abs(dv) > 3) sky.v = goal - 3 * Math.sign(dv); sky.v += (goal - sky.v) * (calm.matches ? 1 : Math.min(1, dt * 3.4)); sky.roll += (cl(dv * 1.5, -1, 1) - sky.roll) * Math.min(1, dt * 4);
    var v = .1 + local(1) * .34, i; g.fillStyle = vert(ramp(AIR, v, 1), ramp(AIR, v, 2), 0, H); g.fillRect(0, 0, W, H); glow(W * .82, H * .2, H * .8, [255, 226, 170], .5);
    var cloud = function (k, s, al) { var w0 = s * Math.max(W, H * .9), sp = T * (18 + k * 9) * (W / 1200 + .4), x = ((k * 397 - sp - sky.v * W * .55 * (1 + k % 3 * .3)) % (W + w0 * 1.2) + (W + w0 * 1.2)) % (W + w0 * 1.2) - w0, y = ((k * 233 + sp * .55) % (H + w0 * .5)) - w0 * .45; g.globalAlpha = al * (1 - sm((y + w0 * .3 - H * .52) / (H * .22))); g.drawImage(puff(), x, y, w0, w0 * .47); g.globalAlpha = 1; };
    for (i = 0; i < 5; i++) cloud(i * 2 + 1, .55, .75); g.textAlign = 'center'; g.textBaseline = 'middle';
    var fs = Math.min(W * (W < H ? .235 : .19), H * .34); g.font = '400 ' + fs + 'px "Instrument Serif", Georgia, serif'; try { g.letterSpacing = -fs * .035 + 'px'; } catch (e) {}
    C.forEach(function (c, k) { var d = k - sky.v; if (Math.abs(d) > 1.2) return; g.globalAlpha = cl(1 - Math.abs(d) * 1.1, 0, 1); g.fillStyle = '#fff'; g.fillText(c.name, W * .5 + d * W * .86, H * (tall ? .27 : .30)); }); g.globalAlpha = 1; try { g.letterSpacing = '0px'; } catch (e) {}
    var im = IM.plane; if (im) { var F = im.height, z = Math.min(W * (W < H ? 1.0 : .50), H * .66), x = W * .5 + sky.roll * W * .06, y = H * (tall ? .47 : .55) + Math.sin(T * .8) * H * .012, f = frame(im, -sky.roll); g.save(); g.globalAlpha = .13; g.translate(x + z * (tall ? -.30 : .12), y + z * (tall ? .40 : .46)); g.scale(-.62, .62); g.filter = 'brightness(0)'; g.drawImage(im, f, 0, F, F, -z / 2, -z / 2, z, z); g.restore(); g.save(); g.translate(x, y); g.rotate(sky.roll * .20); g.scale(-1, 1); g.drawImage(im, f, 0, F, F, -z / 2, -z / 2, z, z); g.restore(); }
    for (i = 0; i < 3; i++) cloud(i * 3 + 2, .95, .42); var near1 = cl(Math.round(sky.v), 0, n - 1); if (drag && near1 !== city) { sky.off -= near1 - city; choose(near1); }
  }

  var DRAW = [drawPort, drawSky, drawCar, drawRoom, drawSea], DAY = [[550, 590], [630, 710], [760, 800], [930, 990]], DARK = [1, 1, 0, 1];
  function hour(m, ink) { m = Math.round(m); text('.wclock', ('0' + Math.floor(m / 60)).slice(-2) + S(':', '.') + ('0' + m % 60).slice(-2)); el.style.setProperty('--ink0', '#eef4f7'); }
  // the city chosen on the board or from the plane; its name goes over the flaps, its lines into every part of the day
  var flips = []; function flap(t) {
    var up = t.toLocaleUpperCase(L === 'tr' ? 'tr' : 'en'), AZ = 'ABCÇDEFGIİKLMNOÖPRSŞTUVYZ', cells = all('.wflap i'); flips.forEach(clearInterval); flips = [];
    cells.forEach(function (c, i) { var to = up[i] || '\u00a0', n = 0, end = 4 + i; if (calm.matches || c.textContent === to) { c.textContent = to; return; } flips.push(setInterval(function () { n++; c.textContent = n >= end ? to : AZ[(n * 7 + i * 5) % AZ.length]; c.classList.toggle('fl', n < end); if (n >= end) clearInterval(flips[i]); }, 46)); if (flips.length <= i) flips.push(0); });
  }
  function choose(i) {
    city = i; var c = C[i]; all('[data-city]').forEach(function (b, k) { b.setAttribute('aria-pressed', k === i); }); flap(c.name); text('.wtime', c.at);
    text('.w0 .wline', c.soon ? S(c.name + ' opens soon. Have a look already.', c.name + ' yakında açılıyor. Sen şimdiden bir bak.') : S('Your concierge in ' + c.name + ' is ready.', c.name + ' concierge’in hazır.'));
    text('.w1 .wline', S('While you fly, your room in ' + c.name + ' is being prepared.', 'Sen uçarken ' + c.name + '’' + c.in0 + ' odan hazırlanıyor.')); text('.w3 .wline', c.room); text('.w4 .wline', c.boat);
  }
  function text(s, t) { var n = $(s); if (n && n.textContent !== t) n.textContent = t; }
  function paint(dt) {
    if (!W) return; var o = sm(p / OPEN), k = act, edge = (p - OPEN) / PART, fr = edge - Math.floor(edge); g.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
    if (!calm.matches) { k = cl(Math.floor(edge), 0, N - 1); el.style.setProperty('--o', o); }
    if (k !== act || !el.hasAttribute('data-on')) { act = k; el.setAttribute('data-on', k); all('.hud').forEach(function (h, i) { h.classList.toggle('on', i === k); h.inert = i !== k; }); all('[data-world]').forEach(function (b, i) { b.setAttribute('aria-pressed', i === k); }); }
    if (k < 4) hour(DAY[k][0] + (DAY[k][1] - DAY[k][0]) * local(k), k === 3 ? true : DARK[k]);
    DRAW[k](dt); var nx = !calm.matches && k < N - 1 ? sm((fr - .90) / .10) : 0; // the next place rises over this one
    if (nx > 0) { g.save(); g.beginPath(); var r = Math.hypot(W, H) * nx, ox = k === 3 && room.bx ? room.bx : W / 2, oy = k === 3 && room.bx ? room.by : k === 1 ? H * .5 : H; g.arc(ox, oy, r, 0, 7); g.clip(); DRAW[k + 1](dt); g.restore(); }
    // everything is seen in the light of the icon: one cold colour, and darker the brighter it was
    [['color', '#7d9bb0'], ['multiply', 'rgb(74,94,110)']].forEach(function (x) { g.globalCompositeOperation = x[0]; g.fillStyle = x[1]; g.fillRect(0, 0, W, H); }); g.globalCompositeOperation = 'source-over';
    el.style.setProperty('--hud', calm.matches ? 1 : sm((o - .8) / .2) * (k < N - 1 ? 1 - sm((fr - .84) / .08) : 1));
  }
  function loop(now) { run = 0; if (!near || !el.isConnected) return; var dt = Math.min(.05, (now - last) / 1000 || 0); last = now; T += dt; paint(dt); run = requestAnimationFrame(loop); }
  function size() { var b = cv.getBoundingClientRect ? $('.win') : null; if (!b) return; W = b.clientWidth; H = b.clientHeight; var k = Math.min(devicePixelRatio || 1, 2, 1700 / Math.max(W, H)); cv.width = Math.round(W * k); cv.height = Math.round(H * k); if (calm.matches) paint(0); }
  addEventListener('resize', function () { if (el && el.isConnected) size(); });

  return {
    at: function (x) { p = cl(x, 0, 1); var was = near; near = x > -.12 && x < 1.12; if (near && !was) { ['case', 'plane', 'boat'].forEach(function (k) { if (!IM[k]) img(k); }); size(); } if (calm.matches) return; if (near && !run) { last = performance.now(); run = requestAnimationFrame(loop); } },
    start: function (section, lang, cities) {
      el = section; L = lang; C = cities; cv = $('canvas'); g = cv.getContext('2d'); near = false; act = 0; choose(Math.min(city, C.length - 1));
      var win = $('.win'); win.onpointerdown = function (e) { if (e.target.closest('button,a')) return; drag = { x: e.clientX, y: e.clientY }; };
      var move = function (e) {
        if (!drag) return; var dx = (e.clientX - drag.x) / W, dy = (e.clientY - drag.y) / H; drag.x = e.clientX; drag.y = e.clientY;
        if (act === 0) port.aim = cl(port.aim + dx * 3, -1, 1); if (act === 1) sky.off = cl(sky.off - dx * 2.2, -1.4, 1.4); if (act === 2) car.aim = cl(car.aim + dy * 2.4, 0, 1); if (act === 3) room.aim = cl(room.aim + dx * 1.9 * (e.clientX > W / 2 ? 1 : -1), 0, 1); if (act === 4) sea.off = cl(sea.off + dx * 1.1, -1, 1); if (calm.matches) paint(.016);
      }, up = function () { if (drag) { if (act === 2) car.aim = Math.round(car.aim); if (act === 3) room.aim = room.aim > .35 ? 1 : 0; sky.off = 0; } drag = null; if (calm.matches) { car.open = car.aim; room.open = room.aim; paint(.016); } };
      win.onpointermove = move; win.onpointerup = up; win.onpointercancel = up; win.onpointerleave = up;
      var quick = function () { if (calm.matches) { car.open = car.aim; room.open = room.aim; paint(.016); } };
      $('.wdown').onclick = function () { car.aim = car.aim > .5 ? 0 : 1; quick(); }; $('.wopen').onclick = function () { room.aim = room.aim > .5 ? 0 : 1; quick(); };
      all('[data-city]').forEach(function (b, i) { b.onclick = function () { choose(i); quick(); }; }); $('.wagain').onclick = function () { el.querySelector('[data-world]').click(); };
      all('[data-add]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-add'); sea[k] = !sea[k]; b.setAttribute('aria-pressed', sea[k]); if (calm.matches) paint(.016); }; });
      $('.wsun').oninput = function () { sea.off = this.value / 100 - local(4) * .92; if (calm.matches) paint(.016); };
      all('[data-fly]').forEach(function (b) { b.onclick = function () { choose((city + +b.getAttribute('data-fly') + C.length) % C.length); quick(); }; });
      all('[data-world]').forEach(function (b, i) { b.onclick = function () { if (calm.matches) { act = i; el.removeAttribute('data-on'); return paint(.016); } scrollTo({ top: el.getBoundingClientRect().top + scrollY + (OPEN + (i + .16) * PART) * (el.offsetHeight - innerHeight), behavior: 'smooth' }); }; });
    }
  };
})();
