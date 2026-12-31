// The opening of /members-club: the dots of the logo. Scattered at first; with the scroll they turn round the middle, come closer, melt
// into one another and become the logo, and then the light comes up behind it as in an eclipse (the app icon). Scrolling back opens it again.
// MLDots.mount(door) lays the canvas into the door, MLDots.to(0..1) says how far. The cells are read from /img/logo.svg. One small WebGL
// program, no library. Without WebGL the logo itself is shown; with reduced motion it stands there finished.
window.MLDots = (function () {
  var N = 128, COLS = 8, GLOW = .13, cv = null, gl, PR, BG, U = {}, V = {}, buf, door = null, ro, raf = 0, last = 0, goal = 0, p = 0, mx = 0, my = 0, x = 0, y = 0, P = null, data, still = matchMedia('(prefers-reduced-motion: reduce)');
  var cl = function (v) { return Math.max(0, Math.min(1, v)); }, ease = function (v) { v = cl(v); return v * v * (3 - 2 * v); }, part = function (v, a, b) { return ease((v - a) / (b - a)); }, rnd = function (i, k) { var v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };

  /* the light behind: nothing at first, then a cold glow with its strongest point off the middle */
  var BGF = 'precision highp float;uniform vec2 C;uniform float S,A;uniform vec2 M;float grain(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5)-.5;}' +
    'void main(){vec2 p=(gl_FragCoord.xy-C)/S;p.y=-p.y;float r=length(p),q=length(p-M);vec3 g=vec3(.043,.067,.094)+vec3(.045,.066,.084)*exp(-r*r*.9);' +
    'float disc=1.-smoothstep(.36,.60,r);vec3 l=vec3(.20,.27,.33)*exp(-q*q*4.5)*(.35+.65*disc)+vec3(.13,.165,.185)*exp(-q*q*20.)+vec3(.11,.15,.185)*exp(-r*1.8);' +
    'gl_FragColor=vec4(g+l*A+grain(gl_FragCoord.xy)*.012,1.);}';
  /* a cell: first its light (the brightest one wins, so neighbours melt together), then its dark body over all the light */
  var VS = 'attribute vec2 a;attribute vec2 l;attribute vec4 t;attribute vec4 m;varying vec2 p;varying vec4 T;varying vec4 K;void main(){p=l;T=t;K=m;gl_Position=vec4(a,0.,1.);}';
  var FS = 'precision highp float;varying vec2 p;varying vec4 T;varying vec4 K;uniform sampler2D X;uniform float S,B;uniform vec2 Z;' + // T: tile x, y, half of its side, round radius. K: shape, thinner by, size, light
    'float at(vec2 i){vec4 c=texture2D(X,(T.xy*' + N + '.+i+.5)/Z);return c.r*255./256.+c.g*255./65536.;}' +
    'float cell(vec2 u){vec2 c=clamp(u,-T.z,T.z),q=(c/T.z*.5+.5)*' + (N - 1) + '.,i=min(floor(q),' + (N - 2) + '.),f=q-i;float d=mix(mix(at(i),at(i+vec2(1,0)),f.x),mix(at(i+vec2(0,1)),at(i+vec2(1,1)),f.x),f.y);return (d-.5)*2.*T.z+length(u-c);}' +
    'void main(){float d=length(p)-T.w;if(K.x>.001)d=mix(d,cell(p)+K.y,K.x);d*=K.z;float px=1./S;if(B>.5){float k=smoothstep(px,-px,d);if(k<=0.)discard;gl_FragColor=vec4(vec3(.022,.034,.048),k);return;}' +
    'float g=max(d,0.),e=1.-smoothstep(.6,1.,g/' + GLOW + ');gl_FragColor=vec4((vec3(.82,.93,1.)*exp(-g*130.)+vec3(.30,.41,.49)*exp(-g*27.))*K.w*e,1.);}';

  // exact distances over rows and columns
  function line(f, n, d, v, z) {
    var k = 0, q, s; v[0] = 0; z[0] = -1e20; z[1] = 1e20;
    for (q = 1; q < n; q++) { do { s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); } while (s <= z[k] && --k > -1); k++; v[k] = q; z[k] = s; z[k + 1] = 1e20; }
    for (k = 0, q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
  }
  function spread(a) {
    var f = new Float64Array(N), d = new Float64Array(N), v = new Int16Array(N), z = new Float64Array(N + 1), i, j;
    for (i = 0; i < N; i++) { for (j = 0; j < N; j++) f[j] = a[j * N + i]; line(f, N, d, v, z); for (j = 0; j < N; j++) a[j * N + i] = d[j]; }
    for (j = 0; j < N; j++) { for (i = 0; i < N; i++) f[i] = a[j * N + i]; line(f, N, d, v, z); for (i = 0; i < N; i++) a[j * N + i] = d[i]; }
  }
  // every cell of the logo on its own square of the texture; a large cell also gets the dots it is melted from
  function read(txt) {
    var doc = new DOMParser().parseFromString(txt, 'image/svg+xml').documentElement, vb = doc.getAttribute('viewBox').split(/[\s,]+/).map(Number), box = document.createElement('div'); box.style.cssText = 'position:absolute;visibility:hidden;width:' + vb[2] + 'px;height:' + vb[3] + 'px;left:0;top:0';
    doc = document.importNode(doc, true); doc.setAttribute('width', vb[2]); doc.setAttribute('height', vb[3]); box.appendChild(doc); document.body.appendChild(box);
    var o = doc.getBoundingClientRect(), all = [].slice.call(doc.querySelectorAll('path')), rows = Math.ceil(all.length / COLS), W = COLS * N, H = rows * N, px = new Uint8Array(W * H * 4), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), out = []; c.width = c.height = N;
    all.forEach(function (el, n) {
      var r = el.getBoundingClientRect(), m = el.getScreenCTM(), h = Math.max(r.width, r.height) * .5 * 1.3, cx = r.left + r.width / 2, cy = r.top + r.height / 2, k = N / 2 / h, i, j;
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, N, N); g.setTransform(m.a * k, m.b * k, m.c * k, m.d * k, (m.e - cx) * k + N / 2, (m.f - cy) * k + N / 2); g.fill(new Path2D(el.getAttribute('d')));
      var a = g.getImageData(0, 0, N, N).data, far = new Float64Array(N * N), inn = new Float64Array(N * N); for (i = 0; i < N * N; i++) { var al = a[i * 4 + 3] / 255; far[i] = al === 1 ? 0 : al === 0 ? 1e12 : Math.pow(Math.max(0, .5 - al), 2); inn[i] = al === 1 ? 1e12 : al === 0 ? 0 : Math.pow(Math.max(0, al - .5), 2); }
      spread(far); spread(inn); for (i = 0; i < N * N; i++) far[i] = Math.sqrt(far[i]) - Math.sqrt(inn[i]);
      [1, N, 1, N].forEach(function (s) { inn.set(far); for (i = 2 * s; i < N * N - 2 * s; i++) far[i] = (inn[i - 2 * s] + 4 * inn[i - s] + 6 * inn[i] + 4 * inn[i + s] + inn[i + 2 * s]) / 16; }); // the steps of the pixels, smoothed out
      var tx = n % COLS, ty = Math.floor(n / COLS), deep = 0; for (j = 0; j < N; j++) for (i = 0; i < N; i++) { var v = Math.round(cl(far[j * N + i] / N + .5) * 65535), at = ((ty * N + j) * W + tx * N + i) * 4; px[at] = v >> 8; px[at + 1] = v & 255; px[at + 3] = 255; deep = Math.min(deep, far[j * N + i]); }
      var u = 1 / vb[2], big = Math.max(r.width, r.height) * u > .13, q = { x: (cx - o.left - vb[2] / 2) * u, y: (cy - o.top - vb[3] / 2) * u, h: h * u, r: -deep / k * u, tx: tx, ty: ty, big: big }; out.push(q);
      if (big) for (var z = 0; z < 14; z++) { // the largest circle that still fits, again and again
        var best = 0, bi = 0; for (i = 0; i < N * N; i++) if (far[i] < best) { best = far[i]; bi = i; } var R = -best; if (R / k * u < .012) break; var bx = bi % N, by = Math.floor(bi / N);
        out.push({ x: q.x + (bx + .5 - N / 2) / k * u, y: q.y + (by + .5 - N / 2) / k * u, r: R / k * u, dot: true }); for (j = 0; j < N; j++) for (i = 0; i < N; i++) { var dd = R - Math.hypot(i - bx, j - by); if (dd > -R * .35) far[j * N + i] = Math.max(far[j * N + i], 0); else far[j * N + i] = Math.max(far[j * N + i], dd); }
      }
    });
    box.remove();
    out.forEach(function (q, i) { q.a = Math.atan2(q.y, q.x); q.d = Math.hypot(q.x, q.y); q.lag = q.big ? 0 : .30 * q.d / .5 + .16 * rnd(i, 1); q.r0 = .16 + .92 * Math.sqrt((i + .5) / out.length); q.j = ((i * 2.39996 - q.a + 3.9) % 6.2832 + 6.2832) % 6.2832;  q.z = rnd(i, 4) * 6.283; q.sz = .75 + 1.1 * rnd(i, 5); });
    return { px: px, w: W, h: H, list: out };
  }

  function program(vs, fs) { var pr = gl.createProgram(); [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (x) { var s = gl.createShader(x[0]); gl.shaderSource(s, x[1]); gl.compileShader(s); gl.attachShader(pr, s); }); gl.linkProgram(pr); return gl.getProgramParameter(pr, gl.LINK_STATUS) ? pr : null; }
  function plain() { if (gl) cancelAnimationFrame(raf); gl = null; if (cv) cv.remove(); if (door) door.classList.add('plain'); }
  function make() {
    cv = document.createElement('canvas'); cv.className = 'light'; cv.setAttribute('aria-hidden', 'true');
    var o = { alpha: false, antialias: false }, ext; gl = cv.getContext('webgl2', o); if (gl) ext = { MAX_EXT: gl.MAX }; else { gl = cv.getContext('webgl', o); ext = gl && gl.getExtension('EXT_blend_minmax'); } if (!gl || !ext) return false; U.max = ext.MAX_EXT;
    BG = program('attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}', BGF); PR = program(VS, FS); if (!BG || !PR) return false;
    ['C', 'S', 'A', 'M'].forEach(function (k) { U['b' + k] = gl.getUniformLocation(BG, k); }); ['S', 'B', 'Z', 'X'].forEach(function (k) { U[k] = gl.getUniformLocation(PR, k); }); ['a', 'l', 't', 'm'].forEach(function (k) { V[k] = gl.getAttribLocation(PR, k); }); V.b = gl.getAttribLocation(BG, 'a');
    buf = gl.createBuffer(); U.full = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, U.full); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    fetch('/img/logo.svg').then(function (r) { return r.text(); }).then(function (t) {
      if (!gl) return; var k = read(t); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, k.w, k.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, k.px);
      [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(function (f) { gl.texParameteri(gl.TEXTURE_2D, f, gl.NEAREST); }); [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(function (f) { gl.texParameteri(gl.TEXTURE_2D, f, gl.CLAMP_TO_EDGE); });
      P = k.list; U.w = k.w; U.h = k.h; data = new Float32Array(P.length * 6 * 12); p = goal; paint(last); cv.classList.add('on');
    }).catch(plain);
    cv.addEventListener('webglcontextlost', plain);
    addEventListener('pointermove', function (e) { if (e.pointerType === 'touch') return; mx = e.clientX / innerWidth * 2 - 1; my = e.clientY / innerHeight * 2 - 1; }, { passive: true });
    ro = new ResizeObserver(size); return true;
  }
  function size() {
    if (!gl || !door) return; var w = door.clientWidth, h = door.clientHeight, k = Math.min(devicePixelRatio || 1, w < 700 ? 2 : 1.6, 1900 / Math.max(w, h)); cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k)); gl.viewport(0, 0, cv.width, cv.height); paint(last);
  }
  function paint(now) {
    if (!gl || !P) return; var W = cv.width, H = cv.height, tall = W < H, S = Math.min(W * (tall ? .86 : .42), H * (tall ? .48 : .64)), cx = W / 2, cy = H * (tall ? .42 : .41), q = part(p, .02, .66) * .35 + cl((p - .02) / .64) * .65, A = part(p, .56, .82), t = still.matches ? 0 : now / 1000, o = 0, n = 0; x += (mx - x) * .05; y += (my - y) * .05;
    var ex = W / S * .60, ey = H / S * .56, off = (H / 2 - cy) / S;
    P.forEach(function (c, i) {
      var e = ease((q * 1.46 - c.lag) / 1), f = 1 - e, a = c.a + f * (c.j - 3.9 - 2.3832) - f * t * .035, r = c.r0 + (c.d - c.r0) * e, sx = ex + (1 - ex) * e, sy = ey + (1 - ey) * e, z = Math.sin(a + c.z) * f, big = 1 + f * z * .45, m, er = 0, s, lum;
      if (c.big) { m = 1; var g = part(q, .60, .97); if (g <= 0) return; er = (1 - g) * c.r * 1.02; s = 1; e = 1; f = 0; r = c.d; sx = sy = 1; a = c.a; z = 0; lum = g; big = 1; }
      else { m = c.dot ? 0 : part(e, .45, 1); s = (1 + f * (c.sz - 1.05)) * big; lum = (.62 + .30 * z) * f + e * (.68 + .52 * A); }
      if (c.big) lum *= .68 + .52 * A;
      var px = cx + (Math.cos(a) * r * sx + x * f * (.05 + .05 * z)) * S, py = cy + (Math.sin(a) * r * sy + off * f + y * f * (.05 + .05 * z)) * S, body = c.dot ? c.r : Math.max(c.h, c.r), R = body + GLOW / s, w = (c.dot ? 0 : f * (2 + c.j * .3)), cs = Math.cos(w), sn = Math.sin(w);
      lum *= 1 - .45 * A * cl(Math.hypot((px - cx) / S - .1, (py - cy) / S + .13) * 1.7); // the far side of the logo gets less of the light
      if (px < -R * s * S || px > W + R * s * S || py < -R * s * S || py > H + R * s * S) return;
      [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].forEach(function (k) {
        var lx = k[0] * R, ly = k[1] * R; data[o++] = (px + (lx * cs - ly * sn) * s * S) / W * 2 - 1; data[o++] = 1 - (py + (lx * sn + ly * cs) * s * S) / H * 2; data[o++] = lx; data[o++] = ly;
        data[o++] = c.tx || 0; data[o++] = c.ty || 0; data[o++] = c.h || 1; data[o++] = c.r; data[o++] = m; data[o++] = er; data[o++] = s; data[o++] = lum;
      }); n += 6;
    });
    gl.disable(gl.BLEND); gl.useProgram(BG); gl.bindBuffer(gl.ARRAY_BUFFER, U.full); [V.a, V.l, V.t, V.m].forEach(function (v) { gl.disableVertexAttribArray(v); }); gl.enableVertexAttribArray(V.b); gl.vertexAttribPointer(V.b, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(U.bC, cx, H - cy); gl.uniform1f(U.bS, S); gl.uniform1f(U.bA, A * (1 + .06 * Math.sin(t * .8))); gl.uniform2f(U.bM, .10 + .03 * Math.sin(t * .31) + x * .1, -.13 + .03 * Math.cos(t * .23) + y * .08); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!n) return; gl.useProgram(PR); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, o), gl.DYNAMIC_DRAW);
    [['a', 2, 0], ['l', 2, 2], ['t', 4, 4], ['m', 4, 8]].forEach(function (v) { gl.enableVertexAttribArray(V[v[0]]); gl.vertexAttribPointer(V[v[0]], v[1], gl.FLOAT, false, 48, v[2] * 4); });
    gl.uniform1f(U.S, S); gl.uniform2f(U.Z, U.w, U.h); gl.uniform1i(U.X, 0); gl.enable(gl.BLEND);
    gl.uniform1f(U.B, 0); gl.blendEquation(U.max); gl.blendFunc(gl.ONE, gl.ONE); gl.drawArrays(gl.TRIANGLES, 0, n);
    gl.uniform1f(U.B, 1); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.drawArrays(gl.TRIANGLES, 0, n);
  }
  function loop(now) {
    if (!gl) return; raf = requestAnimationFrame(loop); if (still.matches || !cv.isConnected || door.getBoundingClientRect().bottom <= 0) { last = now; return; }
    var dt = Math.min(.1, (now - last) / 1000 || 0); last = now; p += (goal - p) * (1 - Math.exp(-dt * 11)); paint(now); // it follows the finger closely, without the steps of a mouse wheel
  }
  return {
    to: function (v) { goal = still.matches ? 1 : v; if (still.matches) { p = 1; paint(last); } },
    mount: function (el) {
      if (!el) return; door = el; if ((cv && !gl) || (!cv && !make())) return plain(); if (still.matches) goal = p = 1; door.insertBefore(cv, door.firstChild); ro.disconnect(); ro.observe(door); size(); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
    } };
})();
