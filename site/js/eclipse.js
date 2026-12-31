// The light behind the logo, on the door of the club (/club, /members-club): the app icon, alive. The logo turns slowly like a planet in
// front of a cold light, as in an eclipse; the light wanders a little and follows the pointer. With reduced motion it stands still. One WebGL quad, no library.
// MLLight.mount(el) lays the canvas over el's .door with the logo where el stands (again after every redraw). MLLight.near(0..1) goes into
// the logo until only a few cells are left, as in the icon. Without WebGL the logo itself is shown.
window.MLLight = (function () {
  var N = 512, SPAN = .16, cv = null, gl, U = {}, host = null, door = null, ro, raf = 0, last = 0, mx = 0, my = 0, x = 0, y = 0, go = 0, ready = false, still = matchMedia('(prefers-reduced-motion: reduce)');
  // T: how far every point is from the edge of a cell, 16 bits in two channels, so it is read smoothly however near we stand
  var FS = 'precision highp float;uniform vec2 R,C;uniform float S,Z,A;uniform vec2 F,M;uniform sampler2D T;' +
    'float at(vec2 i){vec4 t=texture2D(T,(i+.5)/' + N + '.);return t.r*255./256.+t.g*255./65536.;}' +
    'float dist(vec2 p){vec2 q=clamp(p,0.,1.)*' + (N - 1) + '.,i=floor(q),f=fract(q);' +
    'float d=mix(mix(at(i),at(i+vec2(1,0)),f.x),mix(at(i+vec2(0,1)),at(i+vec2(1,1)),f.x),f.y);return (d-.5)*' + 2 * SPAN + '+length(p-clamp(p,0.,1.));}' +
    'float grain(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5)-.5;}' +
    // the logo lies on a ball that turns (Q: the turn). Facing us it is the logo itself; the far side wears it mirrored, so there is no seam
    'uniform mat3 Q;uniform float W;' +
    'void main(){vec2 u=(gl_FragCoord.xy-C)/S;vec2 e=vec2(u.x,-u.y);vec2 p=mix(vec2(0.),F,1.-1./Z)+e/Z;float r=length(p),b=r/.5,px=1.3/(S*Z);' +
    'vec2 l=p-M;float ll=dot(l,l),far=exp(-ll*mix(3.2,1.1,A)),core=exp(-ll*mix(16.,3.,A));vec3 c=vec3(0.);' +
    'if(b<1.){float z=sqrt(1.-b*b);vec3 q=Q*vec3(p/.5,z);float s=length(q.xy),an=atan(s,abs(q.z))/1.5708;vec2 t=s>1e-4?q.xy/s*mix(s,an,W):vec2(0.);' +
    'float d=dist(t*.5+.5);px/=max(z,.12);float gap=max(d,0.),rim=exp(-gap*mix(120.,190.,A)),soft=exp(-gap*mix(30.,24.,A));' +
    'c=vec3(.14,.195,.245)+vec3(.33,.42,.49)*soft+vec3(.62,.66,.67)*rim;c*=far*(.50+mix(.75,.22,A)*core)*mix(.55+.45*z,1.,A);c*=smoothstep(-px,px,d);}' +
    // the light that comes round the edge, strongest on the side it stands behind
    'float o=r-.5,side=.42+.58*smoothstep(-.9,1.,dot(normalize(p+1e-5),normalize(M+vec2(1e-4,-1e-4))));' +
    'float edge=o>0.?exp(-o*70.)*.95+exp(-o*13.)*.34+exp(-o*4.2)*.13:exp(o*150.)*.95;c+=vec3(.80,.93,1.)*edge*side*(1.-A)*smoothstep(0.,1.,1.-A);' +
    'c+=vec3(.027,.035,.047);c+=grain(gl_FragCoord.xy)*.012;gl_FragColor=vec4(c,1.);}';
  // the distances, from the logo itself (two passes over rows and columns, exact)
  function line(f, n, d, v, z) {
    var k = 0, q, s; v[0] = 0; z[0] = -1e20; z[1] = 1e20;
    for (q = 1; q < n; q++) { do { s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); } while (s <= z[k] && --k > -1); k++; v[k] = q; z[k] = s; z[k + 1] = 1e20; }
    for (k = 0, q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
  }
  function spread(a, n) {
    var f = new Float64Array(n), d = new Float64Array(n), v = new Int16Array(n), z = new Float64Array(n + 1), i, j;
    for (i = 0; i < n; i++) { for (j = 0; j < n; j++) f[j] = a[j * n + i]; line(f, n, d, v, z); for (j = 0; j < n; j++) a[j * n + i] = d[j]; }
    for (j = 0; j < n; j++) { for (i = 0; i < n; i++) f[i] = a[j * n + i]; line(f, n, d, v, z); for (i = 0; i < n; i++) a[j * n + i] = d[i]; }
  }
  function distances(img) {
    var c = document.createElement('canvas'), n = N * N, out = new Float64Array(n), inn = new Float64Array(n), px = new Uint8Array(n * 4), i; c.width = c.height = N;
    var g = c.getContext('2d'); g.drawImage(img, 0, 0, N, N); var a = g.getImageData(0, 0, N, N).data;
    for (i = 0; i < n; i++) { var k = a[i * 4 + 3] / 255; out[i] = k === 1 ? 0 : k === 0 ? 1e12 : Math.pow(Math.max(0, .5 - k), 2); inn[i] = k === 1 ? 1e12 : k === 0 ? 0 : Math.pow(Math.max(0, k - .5), 2); }
    spread(out, N); spread(inn, N);
    for (i = 0; i < n; i++) out[i] = Math.sqrt(out[i]) - Math.sqrt(inn[i]);
    [1, N, 1, N, 1, N].forEach(function (o) { inn.set(out); for (i = 2 * o; i < n - 2 * o; i++) out[i] = (inn[i - 2 * o] + 4 * inn[i - o] + 6 * inn[i] + 4 * inn[i + o] + inn[i + 2 * o]) / 16; }); // the steps of the pixels, smoothed out
    for (i = 0; i < n; i++) { var v = Math.round(Math.max(0, Math.min(1, out[i] / N / (2 * SPAN) + .5)) * 65535); px[i * 4] = v >> 8; px[i * 4 + 1] = v & 255; px[i * 4 + 3] = 255; }
    return px;
  }
  function make() {
    cv = document.createElement('canvas'); cv.className = 'light'; cv.setAttribute('aria-hidden', 'true');
    gl = cv.getContext('webgl', { alpha: false, antialias: false }); if (!gl) return false;
    var pr = gl.createProgram(), add = function (type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(pr, s); };
    add(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'); add(gl.FRAGMENT_SHADER, FS); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { gl = null; return false; }
    gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var a = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    ['R', 'C', 'S', 'Z', 'A', 'F', 'M', 'Q', 'W'].forEach(function (k) { U[k] = gl.getUniformLocation(pr, k); });
    var img = new Image(); img.onload = function () {
      if (!gl) return; gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, distances(img));
      [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(function (k) { gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); }); [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(function (k) { gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); });
      ready = true; cv.classList.add('on'); paint(last);
    }; img.src = '/img/logo.svg';
    cv.addEventListener('webglcontextlost', function () { cancelAnimationFrame(raf); cv.remove(); if (host) host.classList.add('plain'); gl = null; });
    addEventListener('pointermove', function (e) { mx = e.clientX / innerWidth * 2 - 1; my = e.clientY / innerHeight * 2 - 1; }, { passive: true });
    ro = new ResizeObserver(size); return true;
  }
  function size() {
    if (!gl || !door) return; var w = door.clientWidth, h = door.clientHeight, k = Math.min(devicePixelRatio || 1, 2, 1900 / Math.max(w, h));
    cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k)); gl.viewport(0, 0, cv.width, cv.height); paint(last);
  }
  function paint(now) {
    if (!gl || !ready || !host) return; x += (mx - x) * .05; y += (my - y) * .05;
    var k = cv.width / (door.clientWidth || 1), a = host.getBoundingClientRect(), b = door.getBoundingClientRect(), t = still.matches ? 0 : now / 1000, q = go * go * (3 - 2 * go);
    gl.uniform2f(U.R, cv.width, cv.height); gl.uniform2f(U.C, (a.left - b.left + a.width / 2) * k, cv.height - (a.top - b.top + a.height / 2) * k); gl.uniform1f(U.S, Math.min(a.width, a.height) * k);
    // one turn in 30 seconds about a leaning axis; coming near, it settles with the logo towards us
    var turn = t * Math.PI * 2 / 30, full = Math.PI * 2, w = turn % full; if (w > Math.PI) w -= full; w *= 1 - q; var cs = Math.cos(w), sn = Math.sin(w), ax = .26, ay = .9656, n = 1 - cs;
    gl.uniformMatrix3fv(U.Q, false, [cs + ax * ax * n, ax * ay * n, -ay * sn, ax * ay * n, cs + ay * ay * n, ax * sn, ay * sn, -ax * sn, cs]); gl.uniform1f(U.W, .6 * Math.min(1, Math.abs(sn) * 1.6));
    gl.uniform1f(U.Z, Math.exp(q * 1.75)); gl.uniform1f(U.A, q); gl.uniform2f(U.F, -.03, -.06);
    gl.uniform2f(U.M, .16 + .05 * Math.sin(t * .31) + (still.matches ? 0 : x * .12), -.2 + .04 * Math.cos(t * .23) + (still.matches ? 0 : y * .1)); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function loop(now) { if (!gl) return; if (!still.matches && now - last > 30 && cv.isConnected && door.getBoundingClientRect().bottom > 0) { last = now; paint(now); } raf = requestAnimationFrame(loop); }
  // Two words stand either side of the logo (.door h1). What the two words still differ by is shared out: a trace of letter-spacing in the shorter one, a small step outwards, the rest left.
  function even() {
    var w = [].slice.call(document.querySelectorAll('.door h1 span')); if (w.length < 2) return;
    w.forEach(function (x) { x.style.letterSpacing = x.style.translate = ''; }); if (innerWidth < 900) return;
    var n = w.map(function (x) { var q = document.createRange(); q.selectNodeContents(x); return q.getBoundingClientRect().width; }), k = n[0] < n[1] ? 0 : 1, c = getComputedStyle(w[k]), em = parseFloat(c.fontSize), t = w[k].textContent.length, gap = Math.abs(n[0] - n[1]), add = Math.min(gap / t, em * .02);
    w[k].style.letterSpacing = parseFloat(c.letterSpacing) + add + 'px'; w[k].style.translate = (k ? 1 : -1) * (gap - add * t) / 2 + 'px';
  }
  addEventListener('resize', even); if (document.fonts) document.fonts.addEventListener('loadingdone', even);
  return { even: even, near: function (v) { go = v; if (still.matches) paint(last); },
    mount: function (el) {
    if (!el) return; if ((cv && !gl) || (!cv && !make())) return el.classList.add('plain'); host = el; door = el.closest('.door'); door.insertBefore(cv, door.firstChild); ro.disconnect(); ro.observe(door); size(); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
  } };
})();
