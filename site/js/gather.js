// The opening of /members-club: the dots of the logo as planets. At first they circle a hidden sun on a leaning disc, among stars and dust;
// with the scroll the disc turns to face you, they come closer and settle into the logo, and the light comes up behind it as in an eclipse.
// Scrolling back opens it again. MLDots.mount(door) lays the canvas into the door, MLDots.to(0..1) says how far. The cells are read from
// /img/logo.svg. Three small WebGL programs, no library. Without WebGL the logo itself is shown; with reduced motion it stands there finished.
window.MLDots = (function () {
  var N = 128, COLS = 8, GLOW = .13, cv = null, gl, PR, BG, DU, U = {}, V = {}, buf, door = null, ro, raf = 0, last = 0, goal = 0, p = 0, mx = 0, my = 0, x = 0, y = 0, P = null, data, still = matchMedia('(prefers-reduced-motion: reduce)');
  var cl = function (v) { return Math.max(0, Math.min(1, v)); }, ease = function (v) { v = cl(v); return v * v * (3 - 2 * v); }, part = function (v, a, b) { return ease((v - a) / (b - a)); }, rnd = function (i, k) { var v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };

  /* black space with stars; the sun is a small glow at first and comes up behind the finished logo, strongest off the middle */
  var BGF = 'precision highp float;uniform vec2 C;uniform float S,A,Q,T;uniform vec2 M;float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}' +
    'float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}' +
    'vec3 stars(vec2 p,float n,float few){vec2 g=p*n,i=floor(g),f=fract(g)-.5;float a=h(i+3.),b=h(i+17.),c=h(i+41.);if(a<few)return vec3(0.);float d=length(f-(vec2(b,c)-.5)*.7)/n*S,m=pow((a-few)/(1.-few),5.);' +
    'float k=exp(-d*d/(.7+2.4*m)*(900./S))*(.22+.78*m)*(.8+.2*sin(T*(.6+b*2.)+c*40.));return mix(vec3(1.,.93,.84),vec3(.82,.91,1.),c)*k;}' +
    'void main(){vec2 p=(gl_FragCoord.xy-C)/S;p.y=-p.y;float r=length(p),q=length(p-M),w=Q*.5+T*.004;vec2 s=mat2(cos(w),-sin(w),sin(w),cos(w))*p;vec3 c=vec3(.020,.022,.026);' +
    'float n=ns(s*2.3+4.)*.55+ns(s*5.1)*.3+ns(s*11.)*.15;c+=vec3(.040,.044,.052)*pow(n,2.6)*exp(-pow(abs(s.x*.5+s.y*.85)*1.9,2.));' + // a trace of the Milky Way
    'c+=(stars(s*(1.-.10*Q),16.,.62)+stars(s*(1.-.22*Q)+7.,8.,.70)*1.15+stars(s+3.,34.,.72)*.5)*(1.-.75*A*exp(-r*r*2.5));' +
    'float disc=1.-smoothstep(.36,.60,r);vec3 l=vec3(.23,.27,.31)*exp(-q*q*4.5)*(.35+.65*disc)+vec3(.15,.168,.18)*exp(-q*q*20.)+vec3(.12,.142,.165)*exp(-r*2.1);' +
    'gl_FragColor=vec4(c+l*A+(1.-A)*(vec3(1.,.96,.90)*exp(-r*r*1500.)+vec3(.30,.27,.24)*exp(-r*22.)+vec3(.09,.09,.095)*exp(-r*4.5))+(h(gl_FragCoord.xy)-.5)*.010,1.);}';
  /* dust: on the same disc as the planets, drawn into the cells of the logo and gone once it is there */
  var DV = 'attribute vec4 o;attribute vec3 g;uniform vec2 C,Z,E;uniform float S,Q,T,I;varying float k;void main(){float e=smoothstep(0.,1.,clamp((Q*1.5-g.z*.5),0.,1.)),f=1.-e,r=o.y*f,a=o.x+f*(3.4+1.2/(.3+o.y))+f*T*.05/(.3+o.y),i=I*f;' +
    'vec3 P=vec3(cos(a)*r,sin(a)*r,o.z*f);P=vec3(P.x,P.y*cos(i)-P.z*sin(i),P.y*sin(i)+P.z*cos(i));float w=E.y*f,z=1./(1.-clamp(P.z,-1.5,1.3)*.5);vec2 s=vec2(P.x*cos(w)-P.y*sin(w),P.x*sin(w)+P.y*cos(w))*z*mix(1.,E.x,f)+g.xy*e;' +
    'gl_Position=vec4((C.x+s.x*S)/Z.x*2.-1.,1.-(C.y+s.y*S)/Z.y*2.,0.,1.);gl_PointSize=max(1.,S/420.*(1.+1.6*o.w)*z);k=(.10+.42*o.w*o.w)*min(z,1.5)*(1.-smoothstep(.9,1.,e));}';
  var DF = 'precision mediump float;varying float k;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(vec3(.90,.94,1.)*k*(1.-smoothstep(.3,1.,d)),1.);}';
  /* a cell: a round planet lit by the sun in the middle, which takes the shape of its place in the logo and goes dark in front of the light */
  var VS = 'attribute vec2 a;attribute vec2 l;attribute vec4 t;attribute vec4 m;attribute vec4 n;varying vec2 p;varying vec4 T;varying vec4 K;varying vec4 L;void main(){p=l;T=t;K=m;L=n;gl_Position=vec4(a,0.,1.);}';
  var FS = 'precision highp float;varying vec2 p;varying vec4 T;varying vec4 K;varying vec4 L;uniform sampler2D X;uniform float S,B,H;uniform vec2 Z;' + // T: tile x, y, half of its side, round radius. K: shape, planet left, size, light. L: where the sun is, which planet
    'float at(vec2 i){vec4 c=texture2D(X,(T.xy*' + N + '.+i+.5)/Z);return c.r*255./256.+c.g*255./65536.;}' +
    'float cell(vec2 u){vec2 c=clamp(u,-T.z,T.z),q=(c/T.z*.5+.5)*' + (N - 1) + '.,i=min(floor(q),' + (N - 2) + '.),f=q-i;float d=mix(mix(at(i),at(i+vec2(1,0)),f.x),mix(at(i+vec2(0,1)),at(i+vec2(1,1)),f.x),f.y);return (d-.5)*2.*T.z+length(u-c);}' +
    'float h(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}float ns(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}' +
    'vec3 planet(){vec2 u=p/T.w;float q=min(dot(u,u),1.);vec3 n=vec3(u,sqrt(1.-q)),s=n;float k=L.w,w=H*.12+k*9.;s.xy=mat2(cos(k),-sin(k),sin(k),cos(k))*s.xy;s.xz=mat2(cos(w),-sin(w),sin(w),cos(w))*s.xz;' +
    'float rock=ns(s*2.6+k*7.)*.55+ns(s*6.+k)*.3+ns(s*13.)*.15,gas=.5+.5*sin(s.y*11.+ns(s*vec3(2.,5.,2.)+k)*3.2),v=mix(smoothstep(.25,.75,rock),gas*.5+rock*.5,step(.6,fract(k*3.7)));' +
    'vec3 c=mix(vec3(.80,.84,.90),vec3(.92,.86,.78),fract(k*5.3))*(.46+.50*v);float d=dot(n,L.xyz),lit=smoothstep(-.06,.75,d),rim=pow(1.-n.z,3.);return c*lit*1.15+vec3(.62,.76,.90)*rim*smoothstep(-.35,.6,d)*.55+vec3(.012,.014,.017);}' +
    'void main(){float d=length(p)-T.w;if(K.x>.001){float c=cell(p)+(1.-K.x)*T.w*1.05,k=.001+.08*K.x*(1.-K.x),j=max(k-abs(d-c),0.)/k;d=min(d,c)-j*j*k*.25;}d*=K.z;float px=1./S;if(B>.5){float k=smoothstep(px,-px,d);if(k<=0.)discard;vec3 c=vec3(.020,.024,.029);if(K.y>.001)c=mix(c,planet(),K.y*(1.-smoothstep(1.,1.12,length(p)/T.w)));gl_FragColor=vec4(c,k);return;}' +
    'float g=max(d,0.),e=1.-smoothstep(.6,1.,g/' + GLOW + ');gl_FragColor=vec4((vec3(.88,.95,1.)*exp(-g*130.)+vec3(.33,.40,.46)*exp(-g*27.))*K.w*e,1.);}';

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
  // every cell of the logo on its own square of the texture
  function read(txt) {
    var doc = new DOMParser().parseFromString(txt, 'image/svg+xml').documentElement, vb = doc.getAttribute('viewBox').split(/[\s,]+/).map(Number), box = document.createElement('div'); box.style.cssText = 'position:absolute;visibility:hidden;width:' + vb[2] + 'px;height:' + vb[3] + 'px;left:0;top:0';
    doc = document.importNode(doc, true); doc.setAttribute('width', vb[2]); doc.setAttribute('height', vb[3]); box.appendChild(doc); document.body.appendChild(box);
    var o = doc.getBoundingClientRect(), all = [].slice.call(doc.querySelectorAll('path')), rows = Math.ceil(all.length / COLS), W = COLS * N, H = rows * N, px = new Uint8Array(W * H * 4), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), out = []; c.width = c.height = N;
    all.forEach(function (el, n) {
      var r = el.getBoundingClientRect(), m = el.getScreenCTM(), h = Math.max(r.width, r.height) * .5 * 1.3, cx = r.left + r.width / 2, cy = r.top + r.height / 2, k, i, j, far, inn, again = 0;
      for (; again < 2; again++) { k = N / 2 / h; // the second time round its deepest point, where the planet sits that it grows out of
     
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, N, N); g.setTransform(m.a * k, m.b * k, m.c * k, m.d * k, (m.e - cx) * k + N / 2, (m.f - cy) * k + N / 2); g.fill(new Path2D(el.getAttribute('d')));
      var a = g.getImageData(0, 0, N, N).data, deepest = 0; far = new Float64Array(N * N); inn = new Float64Array(N * N); for (i = 0; i < N * N; i++) { var al = a[i * 4 + 3] / 255; far[i] = al === 1 ? 0 : al === 0 ? 1e12 : Math.pow(Math.max(0, .5 - al), 2); inn[i] = al === 1 ? 1e12 : al === 0 ? 0 : Math.pow(Math.max(0, al - .5), 2); }
      spread(far); spread(inn); for (i = 0; i < N * N; i++) far[i] = Math.sqrt(far[i]) - Math.sqrt(inn[i]);
      [1, N, 1, N].forEach(function (s) { inn.set(far); for (i = 2 * s; i < N * N - 2 * s; i++) far[i] = (inn[i - 2 * s] + 4 * inn[i - s] + 6 * inn[i] + 4 * inn[i + s] + inn[i + 2 * s]) / 16; }); // the steps of the pixels, smoothed out
      if (!again) { for (i = 0; i < N * N; i++) if (far[i] < far[deepest]) deepest = i; var X = cx + (deepest % N + .5 - N / 2) / k, Y = cy + (Math.floor(deepest / N) + .5 - N / 2) / k; h = Math.max(X - r.left, r.right - X, Y - r.top, r.bottom - Y) * 1.15; cx = X; cy = Y; } }
      var tx = n % COLS, ty = Math.floor(n / COLS), deep = 0; for (j = 0; j < N; j++) for (i = 0; i < N; i++) { var v = Math.round(cl(far[j * N + i] / N + .5) * 65535), at = ((ty * N + j) * W + tx * N + i) * 4; px[at] = v >> 8; px[at + 1] = v & 255; px[at + 3] = 255; deep = Math.min(deep, far[j * N + i]); }
      var u = 1 / vb[2], q = { x: (cx - o.left - vb[2] / 2) * u, y: (cy - o.top - vb[3] / 2) * u, h: h * u, r: -deep / k * u, tx: tx, ty: ty }; out.push(q);
    });
    box.remove();
    // sizes and places on the disc: a few large planets, many small ones, none behind another at the start
    out.forEach(function (q, i) { q.a = Math.atan2(q.y, q.x); q.d = Math.hypot(q.x, q.y); q.lag = .10 + .26 * rnd(i, 1); q.r0 = .26 + .86 * Math.sqrt((((i * 7) % out.length) + .5) / out.length); q.j = ((i * 2.39996 - q.a) % 6.2832 + 6.2832) % 6.2832; q.k = rnd(i, 4) * 6.283; q.up = (rnd(i, 6) - .5) * .30; q.s0 = (.011 + .070 * Math.pow(rnd(i, 5), 2.7)) / q.r; });
    return { px: px, w: W, h: H, list: out };
  }

  function program(vs, fs) { var pr = gl.createProgram(); [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (x) { var s = gl.createShader(x[0]); gl.shaderSource(s, x[1]); gl.compileShader(s); gl.attachShader(pr, s); }); gl.linkProgram(pr); return gl.getProgramParameter(pr, gl.LINK_STATUS) ? pr : null; }
  function plain() { if (gl) cancelAnimationFrame(raf); gl = null; if (cv) cv.remove(); if (door) door.classList.add('plain'); }
  function make() {
    cv = document.createElement('canvas'); cv.className = 'light'; cv.setAttribute('aria-hidden', 'true');
    var o = { alpha: false, antialias: false }, ext; gl = cv.getContext('webgl2', o); if (gl) ext = { MAX_EXT: gl.MAX }; else { gl = cv.getContext('webgl', o); ext = gl && gl.getExtension('EXT_blend_minmax'); } if (!gl || !ext) return false; U.max = ext.MAX_EXT;
    BG = program('attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}', BGF); PR = program(VS, FS); DU = program(DV, DF); if (!BG || !PR || !DU) return false;
    ['C', 'S', 'A', 'M', 'Q', 'T'].forEach(function (k) { U['b' + k] = gl.getUniformLocation(BG, k); }); ['C', 'Z', 'E', 'S', 'Q', 'T', 'I'].forEach(function (k) { U['d' + k] = gl.getUniformLocation(DU, k); }); V.o = gl.getAttribLocation(DU, 'o'); V.g = gl.getAttribLocation(DU, 'g'); ['S', 'B', 'Z', 'X', 'H'].forEach(function (k) { U[k] = gl.getUniformLocation(PR, k); }); ['a', 'l', 't', 'm', 'n'].forEach(function (k) { V[k] = gl.getAttribLocation(PR, k); }); V.b = gl.getAttribLocation(BG, 'a');
    buf = gl.createBuffer(); U.full = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, U.full); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    fetch('/img/logo.svg').then(function (r) { return r.text(); }).then(function (t) {
      if (!gl) return; var k = read(t); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, k.w, k.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, k.px);
      [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(function (f) { gl.texParameteri(gl.TEXTURE_2D, f, gl.NEAREST); }); [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(function (f) { gl.texParameteri(gl.TEXTURE_2D, f, gl.CLAMP_TO_EDGE); });
      P = k.list; U.w = k.w; U.h = k.h; data = new Float32Array(P.length * 6 * 16); dust(); p = goal; paint(last); cv.classList.add('on');
    }).catch(plain);
    cv.addEventListener('webglcontextlost', plain);
    addEventListener('pointermove', function (e) { if (e.pointerType === 'touch') return; mx = e.clientX / innerWidth * 2 - 1; my = e.clientY / innerHeight * 2 - 1; }, { passive: true });
    ro = new ResizeObserver(size); return true;
  }
  function size() {
    if (!gl || !door) return; var w = door.clientWidth, h = door.clientHeight, k = Math.min(devicePixelRatio || 1, w < 700 ? 2 : 1.6, 1900 / Math.max(w, h)); cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k)); gl.viewport(0, 0, cv.width, cv.height); paint(last);
  }
  function dust() {
    var n = 700, d = new Float32Array(n * 7), i, c; for (i = 0; i < n; i++) { c = P[Math.floor(rnd(i, 11) * P.length)]; d.set([rnd(i, 12) * 6.283, .16 + 1.15 * Math.sqrt(rnd(i, 13)), (rnd(i, 14) + rnd(i, 15) - 1) * .16, rnd(i, 16), c.x + (rnd(i, 17) - .5) * c.r, c.y + (rnd(i, 18) - .5) * c.r, rnd(i, 19)], i * 7); }
    U.dust = gl.createBuffer(); U.n = n; gl.bindBuffer(gl.ARRAY_BUFFER, U.dust); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
  }
  function feed(b, list, wide) { [V.b, V.a, V.l, V.t, V.m, V.n, V.o, V.g].forEach(function (v) { gl.disableVertexAttribArray(v); }); gl.bindBuffer(gl.ARRAY_BUFFER, b); list.forEach(function (v) { gl.enableVertexAttribArray(V[v[0]]); gl.vertexAttribPointer(V[v[0]], v[1], gl.FLOAT, false, wide * 4, v[2] * 4); }); }
  function paint(now) {
    if (!gl || !P) return; var W = cv.width, H = cv.height, tall = W < H, S = Math.min(W * (tall ? .86 : .42), H * (tall ? .48 : .64)), cx = W / 2, cy = H * (tall ? .42 : .41), q = part(p, .02, .70) * .35 + cl((p - .02) / .68) * .65, A = part(p, .58, .84), t = still.matches ? 0 : now / 1000, o = 0, n = 0; x += (mx - x) * .05; y += (my - y) * .05;
    var far = tall ? H / S * .50 : W / S * .50, turn = part(q, .72, .97), lean = 1.16, roll = tall ? -1.02 : -.30, all = P.map(function (c) { // how far each one is on its way, and where that is
      var e = ease(q * 1.36 - c.lag), f = 1 - e, a = c.a + f * (c.j + 3.2 + 1.1 / (.3 + c.r0)) + f * t * .05 / (.3 + c.r0), r = c.r0 * f + c.d * e, i = f * (lean + y * .10), w = f * (roll + x * .06), X = Math.cos(a) * r, y0 = Math.sin(a) * r, z0 = c.up * f, Y = y0 * Math.cos(i) - z0 * Math.sin(i), Z = y0 * Math.sin(i) + z0 * Math.cos(i), k = 1 / (1 - Math.max(-1.5, Math.min(1.2, Z)) * .5), g = k * (f * far + e);
      return { c: c, e: e, f: f, z: Z, k: k, x: (X * Math.cos(w) - Y * Math.sin(w)) * g, y: (X * Math.sin(w) + Y * Math.cos(w)) * g };
    }).sort(function (a, b) { return a.z - b.z; });
    all.forEach(function (b) {
      var c = b.c, e = b.e, f = b.f, m = part(e, .80, .98) * turn, ball = 1 - part(e, .80, .98) * part(q, .76, .94), s = Math.exp(Math.log(c.s0) * (1 - part(e, .45, 1))) * (1 + (b.k - 1) * f), lum = part(e, .80, .98) * turn * (.50 + .70 * A), px = cx + b.x * S, py = cy + b.y * S, R = Math.max(c.h * (m > 0 ? 1 : 0), c.r) + GLOW / s, w = f * (2 + c.j * .3), cs = Math.cos(w), sn = Math.sin(w);
      lum = Math.max(lum * (1 - .45 * A * cl(Math.hypot(b.x - .1, b.y + .13) * 1.7)), .10 * ball); // the far side of the logo gets less of the light
      if (px < -R * s * S || px > W + R * s * S || py < -R * s * S || py > H + R * s * S) return;
      var lx = -b.x, ly = -b.y, lz = .16 - b.z * 1.1, ll = Math.hypot(lx, ly, lz) || 1; lx /= ll; ly /= ll; lz /= ll; var ux = lx * cs + ly * sn, uy = -lx * sn + ly * cs;
      [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].forEach(function (k) {
        var vx = k[0] * R, vy = k[1] * R; data.set([(px + (vx * cs - vy * sn) * s * S) / W * 2 - 1, 1 - (py + (vx * sn + vy * cs) * s * S) / H * 2, vx, vy, c.tx, c.ty, c.h, c.r, m, ball, s, lum, ux, uy, lz, c.k], o); o += 16;
      }); n += 6;
    });
    gl.disable(gl.BLEND); gl.useProgram(BG); feed(U.full, [['b', 2, 0]], 2);
    gl.uniform2f(U.bC, cx, H - cy); gl.uniform1f(U.bS, S); gl.uniform1f(U.bQ, q); gl.uniform1f(U.bT, t % 3600); gl.uniform1f(U.bA, A * (1 + .06 * Math.sin(t * .8))); gl.uniform2f(U.bM, .10 + .03 * Math.sin(t * .31) + x * .1, -.13 + .03 * Math.cos(t * .23) + y * .08); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.blendEquation(gl.FUNC_ADD);
    if (q < 1) { gl.useProgram(DU); feed(U.dust, [['o', 4, 0], ['g', 3, 4]], 7); gl.uniform2f(U.dC, cx, cy); gl.uniform2f(U.dZ, W, H); gl.uniform2f(U.dE, far, roll + x * .06); gl.uniform1f(U.dS, S); gl.uniform1f(U.dQ, q); gl.uniform1f(U.dT, t); gl.uniform1f(U.dI, lean + y * .10); gl.drawArrays(gl.POINTS, 0, U.n); }
    if (!n) return; gl.useProgram(PR); feed(buf, [['a', 2, 0], ['l', 2, 2], ['t', 4, 4], ['m', 4, 8], ['n', 4, 12]], 16); gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, o), gl.DYNAMIC_DRAW);
    gl.uniform1f(U.S, S); gl.uniform1f(U.H, t % 3600); gl.uniform2f(U.Z, U.w, U.h); gl.uniform1i(U.X, 0);
    gl.uniform1f(U.B, 0); gl.blendEquation(U.max); gl.drawArrays(gl.TRIANGLES, 0, n);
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
