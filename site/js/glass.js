// The chrome cocktail glass on the door of the club (/club). One WebGL quad, ray-marched; no library, no image.
// MLGlass.mount(el) puts the one canvas into el (again after every redraw). Without WebGL the page stands without it.
window.MLGlass = (function () {
  var cv = null, gl, U = {}, host = null, ro, raf = 0, last = 0, mx = 0, my = 0, x = 0, y = 0, spin = 0, still = matchMedia('(prefers-reduced-motion: reduce)');
  var FS = 'precision highp float;uniform vec2 R;uniform float T;uniform vec2 M;' +
    'float seg(vec2 p,vec2 a,vec2 b){vec2 q=p-a,d=b-a;return length(q-d*clamp(dot(q,d)/dot(d,d),0.,1.));}' +
    'float sm(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}' +
    'float map(vec3 p){vec2 q=vec2(length(p.xz),p.y);' +
    'float foot=seg(q,vec2(0.,-1.16),vec2(.5,-1.2))-.018,stem=seg(q,vec2(0.,-1.16),vec2(0.,.12))-.03,bowl=seg(q,vec2(.02,.12),vec2(.8,.92))-.02;' +
    'float d=sm(sm(foot,stem,.22),bowl,.12);' +
    'vec3 a=vec3(-.10,.52,.0),b=vec3(.74,1.3,-.1),h=p-a,l=b-a;float pick=length(h-l*clamp(dot(h,l)/dot(l,l),0.,1.))-.012;' +
    'float ol=length((p-mix(a,b,.36))/vec3(1.,.94,1.))-.15;return min(d,min(pick,min(ol*.94,length(p-b)-.034)));}' +
    'mat3 ry(float a){float c=cos(a),s=sin(a);return mat3(c,0,s,0,1,0,-s,0,c);}mat3 rx(float a){float c=cos(a),s=sin(a);return mat3(1,0,0,0,c,-s,0,s,c);}' +
    // the room the chrome reflects: a dark studio with a warm floor with tall soft lights
    'vec3 env(vec3 d){float a=atan(d.x,d.z);vec3 c=mix(vec3(.10,.07,.05),vec3(.56,.42,.30),smoothstep(-.9,.7,d.y));' +
    'c+=vec3(1.,.96,.91)*1.25*smoothstep(.30,.20,abs(a-1.0))*smoothstep(-.75,-.45,d.y);' +
    'c+=vec3(1.,.95,.90)*.95*smoothstep(.17,.09,abs(a+1.25))*smoothstep(-.8,-.5,d.y);' +
    'c+=vec3(1.,.90,.86)*.55*smoothstep(.42,.32,abs(abs(a)-2.7));' +
    'c+=vec3(1.,.97,.94)*.9*smoothstep(.72,.86,d.y);' +
    // the lit floor: what the cone of the bowl shows, soft bright bands running down to the stem
    'float w=smoothstep(-.12,-.42,d.y),k=d.x/max(-d.y,.2)+d.z*.12;vec3 g=mix(vec3(.32,.26,.22),vec3(.82,.77,.72),smoothstep(-.75,.35,k));' +
    'g+=vec3(1.,.96,.92)*(1.05*smoothstep(.17,.05,abs(k+.36))+.75*smoothstep(.07,.02,abs(k+.02))+.95*smoothstep(.20,.08,abs(k-.52)));' +
    'g*=1.-.62*smoothstep(.10,.03,abs(k-.20))-.45*smoothstep(.09,.03,abs(k+.62));return mix(c,g,w);}' +
    'void main(){vec2 u=(gl_FragCoord.xy-.5*R)/R.y;mat3 m=ry(T*.22+M.x*.55)*rx(-.17-M.y*.14);' +
    'vec3 o=m*vec3(0.,.05,7.),r=m*normalize(vec3(u*.40,-1.));float t=5.,d=0.,near=9.;' +
    'for(int i=0;i<96;i++){d=map(o+r*t);near=min(near,d);if(d<.0008||t>9.)break;t+=d*.85;}' +
    'float px=2.8/R.y;if(t>9.||d>px){float e=smoothstep(px,0.,near)*.35;gl_FragColor=vec4(vec3(.55,.47,.40)*e,e);return;}' +
    'vec3 p=o+r*t;vec2 e=vec2(.0012,0.);vec3 n=normalize(vec3(map(p+e.xyy)-map(p-e.xyy),map(p+e.yxy)-map(p-e.yxy),map(p+e.yyx)-map(p-e.yyx)));' +
    'mat3 v=ry(-(T*.22+M.x*.55));vec3 q=v*reflect(r,n);float f=pow(1.-max(dot(n,-r),0.),4.);' +
    'float ao=clamp(map(p+n*.14)/.14,0.,1.);vec3 c=env(q)*mix(.45,1.,ao)*(.92+.5*f);c=c/(1.+c*.22);gl_FragColor=vec4(pow(c,vec3(.82)),1.);}';
  function make() {
    cv = document.createElement('canvas'); cv.setAttribute('aria-hidden', 'true');
    gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false }); if (!gl) return false;
    var pr = gl.createProgram(), add = function (type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(pr, s); };
    add(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'); add(gl.FRAGMENT_SHADER, FS); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { gl = null; return false; }
    gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var a = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    ['R', 'T', 'M'].forEach(function (k) { U[k] = gl.getUniformLocation(pr, k); });
    cv.addEventListener('webglcontextlost', function () { cancelAnimationFrame(raf); cv.remove(); gl = null; });
    addEventListener('pointermove', function (e) { mx = e.clientX / innerWidth * 2 - 1; my = e.clientY / innerHeight * 2 - 1; }, { passive: true });
    ro = new ResizeObserver(size); return true;
  }
  function size() {
    if (!gl || !host) return; var k = Math.min(devicePixelRatio || 1, 2), h = Math.min(host.clientHeight * k, 1100), w = h * host.clientWidth / (host.clientHeight || 1);
    cv.width = Math.max(1, Math.round(w)); cv.height = Math.max(1, Math.round(h)); gl.viewport(0, 0, cv.width, cv.height); paint(last);
  }
  function paint(now) {
    if (!gl) return; x += (mx - x) * .05; y += (my - y) * .05;
    gl.uniform2f(U.R, cv.width, cv.height); gl.uniform1f(U.T, still.matches ? .6 : now / 1000 + .6 + spin); gl.uniform2f(U.M, still.matches ? 0 : x, still.matches ? 0 : y); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function loop(now) { if (!gl) return; if (!still.matches && now - last > 30) { last = now; paint(now); } raf = requestAnimationFrame(loop); }
  // Two words stand either side of the glass (.door h1). What the two words still differ by is shared out: a trace of letter-spacing in the shorter one, a small step outwards, the rest left.
  function even() {
    var w = [].slice.call(document.querySelectorAll('.door h1 span')); if (w.length < 2) return;
    w.forEach(function (x) { x.style.letterSpacing = x.style.translate = ''; }); if (innerWidth < 900) return;
    var n = w.map(function (x) { var q = document.createRange(); q.selectNodeContents(x); return q.getBoundingClientRect().width; }), k = n[0] < n[1] ? 0 : 1, c = getComputedStyle(w[k]), em = parseFloat(c.fontSize), t = w[k].textContent.length, gap = Math.abs(n[0] - n[1]), add = Math.min(gap / t, em * .02);
    w[k].style.letterSpacing = parseFloat(c.letterSpacing) + add + 'px'; w[k].style.translate = (k ? 1 : -1) * (gap - add * t) / 2 + 'px';
  }
  addEventListener('resize', even); if (document.fonts) document.fonts.addEventListener('loadingdone', even);
  return { even: even, turn: function (v) { spin = v; }, // extra turning, driven by the scroll of /members-club
    mount: function (el) {
    if (!el || (cv && !gl) || (!cv && !make())) return; host = el; el.appendChild(cv); ro.disconnect(); ro.observe(el); size(); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
  } };
})();
