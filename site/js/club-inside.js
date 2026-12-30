// Moves the scenes of /members-club with the scroll. MLInside.start(root, lang) after the page is written.
window.MLInside = (function () {
  var root, L, wait = false, calm = matchMedia('(prefers-reduced-motion: reduce)');
  var $ = function (s) { return root.querySelector(s); }, all = function (s) { return [].slice.call(root.querySelectorAll(s)); };
  var part = function (p, a, b) { var x = Math.max(0, Math.min(1, (p - a) / (b - a))); return x * x * (3 - 2 * x); }; // eased share of the way from a to b
  var MOVES = {
    open: function (el, p) { var g = part(p, 0, .75); el.style.setProperty('--g', g); el.style.setProperty('--t', part(p, .42, .72)); window.MLGlass.turn(p * 3.2); },
    why: function (el, p) { var w = all('.why span'); w.forEach(function (x, i) { x.style.opacity = .16 + .84 * part(p * (w.length + 5), i, i + 5); }); },
    next: function (el, p) { var t = $('.track'), box = $('.next .stage'), q = part(p, .06, .94); if (calm.matches) return; t.style.transform = 'translateX(' + -Math.max(0, t.scrollWidth - box.clientWidth) * q + 'px)'; el.style.setProperty('--q', q); all('.step').forEach(function (x, i, a) { x.classList.toggle('on', q >= (i - .35) / (a.length - 1)); }); },
    world: function (el, p) { window.MLWorld.at(p); },
    played: function (el, p) { el.style.setProperty('--p', p); el.style.setProperty('--t', part(p, .04, .2)); },
    doors: function (el, p) { el.style.setProperty('--in', part(p, -.15, .08)); if (calm.matches) return; var m = p > .5; if (m !== doors) { doors = m; door(m); } },
    perks: function (el, p) { var n = all('.names li'), k = calm.matches ? n.length - 1 : Math.min(n.length - 1, Math.floor(part(p, -.02, .02) + Math.max(0, p - .04) / .92 * n.length) - (p < .04 ? 1 : 0)); el.style.setProperty('--in', part(p, -.12, .06)); n.forEach(function (x, i) { x.classList.toggle('on', calm.matches || i === k); }); all('.note1').forEach(function (x, i) { x.style.setProperty('--a', Math.max(0, k - i)); x.classList.toggle('on', i <= k); x.classList.toggle('old', !calm.matches && k - i > (innerWidth < 900 ? 2 : 3)); }); },
    first: function (el, p) { el.style.setProperty('--f', part(p, -.05, .5)); el.style.setProperty('--t', part(p, .3, .55)); },
    deal: function (el, p) { el.style.setProperty('--k', part(p, -.16, .46)); el.style.setProperty('--t', part(p, .42, .6)); },
    keys: function (el, p) { // one screen of the phone after another; between them the phone is there to be used
      el.style.setProperty('--in', part(p, -.12, .02)); if (calm.matches) return; screen(Math.max(0, Math.min(6, Math.floor(p * 7))));
    }
  };
  var now = -1, doors = false;
  function door(m) { var el = $('.doors'); el.classList.toggle('mem', m); all('[data-door]').forEach(function (b, i) { b.setAttribute('aria-pressed', !!i === m); }); }
  function screen(i) { if (i === now) return; now = i; var ph = $('.kphone'); all('.kl li').forEach(function (x, k) { x.classList.toggle('on', k === i); x.firstChild.setAttribute('aria-current', k === i); }); window.MLKeys.enter(ph, i); }
  function run() {
    wait = false; if (!root) return; var vh = innerHeight;
    all('[data-scene]').forEach(function (el) { var r = el.getBoundingClientRect(); if (!calm.matches && r.bottom < -vh || !calm.matches && r.top > 2 * vh) return; MOVES[el.getAttribute('data-scene')](el, calm.matches ? (el.getAttribute('data-scene') === 'open' ? 0 : 1) : -r.top / Math.max(1, r.height - vh)); });
  }
  function ask() { if (!wait) { wait = true; requestAnimationFrame(run); } }
  addEventListener('scroll', ask, { passive: true }); addEventListener('resize', ask);
  // the engraving of the member's app (member.html): drawn from the member number, no two alike
  function rosette(n) {
    var a = 5 + n % 7, b = 3 + (n * 7) % 11, k = 11 + (n * 13) % 9, q = .16 + (n * 5 % 7) / 60, out = ''; if (a === b) b += 1;
    for (var j = 0; j < 22; j++) { var p = '', R = 34 + j * 12.5; for (var i = 0; i <= 200; i++) { var g = i / 200 * 2 * Math.PI, r = R * (1 + q * Math.sin(a * g + j * .16) + .09 * Math.sin(b * g - j * .21) + .035 * Math.sin(k * g)); p += (i ? 'L' : 'M') + (200 + r * Math.cos(g)).toFixed(1) + ' ' + (200 + r * Math.sin(g)).toFixed(1); } out += '<path d="' + p + 'Z"/>'; }
    return '<svg class="rose" viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' + out + '</svg>';
  }
  var no = 7;
  return { rosette: rosette, no: function () { return ('00' + no).slice(-3); }, start: function (el, lang) {
    root = el; L = lang; el.classList.toggle('still', calm.matches);
    var card = $('.mcard'), name = $('#sign'), on = $('.nm b'), empty = on.textContent, kept = ''; try { kept = sessionStorage.getItem('ml-club-name') || ''; } catch (e) {}
    var write = function () { on.textContent = name.value.trim() || empty; }; name.value = kept; write();
    name.oninput = function () { write(); try { sessionStorage.setItem('ml-club-name', name.value.trim()); } catch (e) {} };
    card.onpointermove = function (e) { var r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5; card.style.setProperty('--rx', -y * 18 + 'deg'); card.style.setProperty('--ry', x * 22 + 'deg'); card.style.setProperty('--gx', x * 100 + 50 + '%'); };
    card.onpointerleave = function () { card.style.setProperty('--rx', '0deg'); card.style.setProperty('--ry', '0deg'); };
    card.onclick = function () { no = 1 + (no * 37 + 11) % 100; $('.art .rose').outerHTML = rosette(no); $('.art .num').textContent = ('00' + no).slice(-3); };
    doors = false; all('[data-door]').forEach(function (b, i) { b.onclick = function () { if (calm.matches) return door(!!i); var sc = $('.doors'); scrollTo({ top: sc.getBoundingClientRect().top + scrollY + (i ? .72 : .25) * (sc.offsetHeight - innerHeight), behavior: 'smooth' }); }; });
    var pl = $('.played .stage'), lx = .5, ly = .42, tx = .5, ty = .42, idle = 0; // the light over the names: it wanders until somebody takes it
    pl.onpointermove = pl.onpointerdown = function (e) { var r = pl.getBoundingClientRect(); tx = (e.clientX - r.left) / r.width; ty = (e.clientY - r.top) / r.height; idle = performance.now(); };
    (function light(t) { if (!pl.isConnected) return; var r = pl.getBoundingClientRect(); if (r.top < innerHeight && r.bottom > 0) { if (t - idle > 2200 && !calm.matches) { tx = .5 + .36 * Math.sin(t / 1900); ty = .42 + .24 * Math.sin(t / 1270); } lx += (tx - lx) * .12; ly += (ty - ly) * .12; pl.style.setProperty('--lx', lx * 100 + '%'); pl.style.setProperty('--ly', ly * 100 + '%'); } requestAnimationFrame(light); })(0);
    now = -1; var ph = $('.kphone'); if (ph) { window.MLKeys.bind(ph); if (calm.matches) screen(0); all('[data-part]').forEach(function (b, i) { b.onclick = function () { if (calm.matches) return screen(i); var sc = $('.keys-of'); scrollTo({ top: sc.getBoundingClientRect().top + scrollY + (i + .5) / 7 * (sc.offsetHeight - innerHeight), behavior: 'smooth' }); }; }); }
    run();
  } };
})();
