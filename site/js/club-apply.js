/* The application to the members club: a short letter whose blanks the applicant fills in by hand, then how to reach them.
   club.html opens it with MLApply.draw(app, ctx). ctx: { L, d (club info), i (invitation key), bar(), wire(), post(path, data) }.
   The letter survives a language change and a reload (sessionStorage); contact details are not kept. Answers: lib/club.mjs (answersIn). */
window.MLApply = (function () {
  var P = window.MLPerson, KEY = 'ml-club-letter', c, app, step = 0, sent = false, busy = false;
  var A = { name: '', work: '', best: 'sunset', track: '', guest: '', place: '' }, MAX = { name: 100, work: 160, track: 120, guest: 100, place: 160 };
  try { var old = JSON.parse(sessionStorage.getItem(KEY) || '{}'); Object.keys(A).forEach(function (k) { if (typeof old[k] === 'string') A[k] = old[k]; }); if (!A.name) A.name = (sessionStorage.getItem('ml-club-name') || '').trim(); } catch (e) {} // the name written on the sample card of /members-club
  var keep = function () { try { sessionStorage.setItem(KEY, JSON.stringify(A)); } catch (e) {} };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (x) { return '&#' + x.charCodeAt(0) + ';'; }); }, S = function (en, tr) { return c.L === 'tr' ? tr : en; };
  var money = function (n) { return '₺' + new Intl.NumberFormat(S('en-GB', 'tr-TR')).format(n); }, first = function () { return A.name.trim().split(/\s+/)[0] || ''; };
  // a blank in a sentence: it wraps with the line, so a long answer reads on like the letter itself
  var gap = function (k, label, hint) { return '<span class="gap" contenteditable="true" role="textbox" tabindex="0" enterkeyhint="next" spellcheck="false" data-k="' + k + '" aria-label="' + esc(label) + '" data-hint="' + esc(hint) + '">' + esc(A[k]) + '</span>'; };
  var best = function () { return '<select class="gap" id="l-best" aria-label="' + S('When you are at your best', 'En iyi hâlin ne zaman') + '">' + [['sunset', 'at sunset', 'gün batımında'], ['late', 'after midnight', 'gece yarısından sonra'], ['sunrise', 'at sunrise', 'gün doğarken'], ['next', 'at lunch the next day', 'ertesi gün öğle yemeğinde']].map(function (x) { return '<option value="' + x[0] + '"' + (A.best === x[0] ? ' selected' : '') + '>' + S(x[1], x[2]) + '</option>'; }).join('') + '</select>'; };
  function letter() {
    var n = gap('name', S('Your first and last name', 'Adın ve soyadın'), S('first and last name', 'adın soyadın')), w = gap('work', S('What keeps you busy by day', 'Gündüzleri neyle meşgulsün'), S('what you do', 'ne yapıyorsun')), t = gap('track', S('The last track of the night', 'Gecenin son parçası'), S('a track', 'bir parça')), g = gap('guest', S('Who gets the empty chair', 'Boş sandalyeye kim otursun'), S('anyone, ever', 'kim olursa')), p = gap('place', S('A place few people know', 'Az kişinin bildiği bir yer'), S('a place', 'bir yer'));
    return '<h1 class="sr" id="ap-q" tabindex="-1">' + S('Apply to the club', 'Kulübe başvur') + '</h1><div class="letter">' + (c.L === 'tr' ?
      '<p>Merhaba, ben ' + n + '.</p><p>Gündüzleri ' + w + ' ile meşgulüm. En iyi hâlim ' + best() + ' ortaya çıkar.</p><p>Gecenin son parçası ' + t + ' olsun. Masamda bir sandalye boş kalsa, oraya ' + g + ' otursun isterdim.</p><p>Az kişinin bildiği bir yer de söyleyeyim: ' + p + '.</p>' :
      '<p>Hello, I’m ' + n + '.</p><p>By day I’m busy with ' + w + '. You’ll find me at my best ' + best() + '.</p><p>The last track of the night should be ' + t + '. If one chair at my table were empty, I’d give it to ' + g + '.</p><p>And a place few people know: ' + p + '.</p>') +
      '</div><div class="ap-go"><p class="msg" role="alert"></p><button class="act" type="button" id="ap-next">' + S('Continue', 'Devam') + '</button><p class="small mute">' + S('Your name and what you do are enough. Leave the rest empty if you like. Only our team reads it.', 'Adın ve ne yaptığın yeter, gerisini boş bırakabilirsin. Yalnızca ekibimiz okur.') + '</p></div>';
  }
  function reach() {
    var d = c.d, f = function (id, label, ctl) { return '<div class="field"><label for="' + id + '">' + label + '</label>' + ctl + '</div>'; }, nm = A.name.trim().split(/\s+/), l = nm.length > 1 ? nm.pop() : '', pr = function (t, p) { return '<div class="price"><span>' + t + '<span class="small mute">' + S('or ' + money(p.m3) + ' for 3 months', 'ya da 3 ay ' + money(p.m3)) + '</span></span><b>' + money(p.m12) + '<span class="small mute" style="font-family:var(--sans)"> / ' + S('year', 'yıl') + '</span></b></div>'; };
    return '<h1 id="ap-q" tabindex="-1">' + S('Where do we reply?', 'Sana nereden yazalım?') + '</h1><form id="f" novalidate><input type="hidden" name="firstName" value="' + esc(nm.join(' ')) + '"><input type="hidden" name="lastName" value="' + esc(l) + '"><div class="two">' +
      f('a-em', S('Email', 'E-posta'), '<input id="a-em" name="email" type="email" autocomplete="email">') + f('a-ph', S('Phone / WhatsApp', 'Telefon / WhatsApp'), '<input id="a-ph" name="phone" type="tel" autocomplete="tel" placeholder="+90 532 123 45 67">') + P.moreFields({ L: c.L, pre: 'a', wrap: f }) + '</div>' +
      f('a-ig', S('Instagram (optional)', 'Instagram (isteğe bağlı)'), '<input id="a-ig" name="ig" type="text" autocapitalize="none" autocomplete="off" spellcheck="false" maxlength="80">') + '<input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">' +
      (d.prices ? '<div><p class="small mute" style="margin-bottom:10px">' + S('Applying is free. You pay only if you are approved.', 'Başvuru ücretsiz. Yalnızca onaylanırsan ödersin.') + '</p>' + pr(S('Under ' + d.age, d.age + ' yaş altı'), d.prices.u25) + pr(S(d.age + ' and over', d.age + ' yaş ve üzeri'), d.prices.std) + '</div>' : '') +
      '<label class="check"><input type="checkbox" name="consent"><span>' + S('I have read the <a href="/kvkk" target="_blank" rel="noopener">privacy notice</a>.', '<a href="/kvkk" target="_blank" rel="noopener">Aydınlatma metnini</a> okudum.') + '</span></label><label class="check"><input type="checkbox" name="news"><span>' + S('Send me the monthly letter, event announcements and invitations by email. I can leave at any time. (optional)', 'Aylık bülten, etkinlik duyuruları ve davetler e-postama gelsin. İstediğim an çıkabilirim. (isteğe bağlı)') + '</span></label>' +
      '<p class="msg" role="alert"></p><button class="act" type="submit" id="ap-next">' + S('Send', 'Gönder') + '</button><button class="link" type="button" id="ap-back">' + S('Back to my letter', 'Mektubuma dön') + '</button></form>';
  }
  function done() { return '<h1 id="sent" tabindex="-1">' + S('Thank you, ', 'Teşekkürler ') + esc(first()) + '.</h1><p class="lead">' + S('We read every letter ourselves. If there is a place for you, your page arrives by email.', 'Her mektubu kendimiz okuyoruz. Yerin hazır olduğunda sayfan e-postana gelecek.') + '</p><a class="link" href="/events">' + S('See the next nights', 'Sıradaki geceler') + '</a>'; }
  function draw(a, ctx) {
    if (a) { app = a; c = ctx; }
    app.innerHTML = '<div class="ap"><div class="ap-pic">' + c.bar() + '<div class="name hand" id="ap-name" aria-hidden="true"></div></div><div class="ap-page' + (sent ? ' is-sent' : step ? '' : ' is-letter') + '"><div class="ap-in">' + (sent ? done() : step ? reach() : letter()) + '</div></div></div>';
    sign(); P.css(); c.wire(); if (!sent) (step ? wireReach : wireLetter)();
  }
  function sign() { var x = document.getElementById('ap-name'), n = first(); x.textContent = n; x.classList.toggle('long', n.length > 9); }
  function show(n) { step = n; draw(); scrollTo(0, 0); app.querySelector('h1').focus({ preventScroll: true }); }
  function wireLetter() {
    var gs = [].slice.call(app.querySelectorAll('.gap[data-k]')), msg = app.querySelector('.msg');
    var read = function (x) { return x.textContent.replace(/\s+/g, ' '); };
    gs.forEach(function (x, n) {
      var k = x.getAttribute('data-k');
      x.oninput = function (e) { var v = read(x); if (!v.trim()) x.textContent = ''; if (v.length > MAX[k] && !(e && e.isComposing)) { v = v.slice(0, MAX[k]); x.textContent = v; getSelection().selectAllChildren(x); getSelection().collapseToEnd(); } A[k] = v.trim(); keep(); x.removeAttribute('aria-invalid'); msg.textContent = ''; if (k === 'name') sign(); };
      x.onkeydown = function (e) { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); if (gs[n + 1]) gs[n + 1].focus(); else go(); };
      x.onpaste = function (e) { e.preventDefault(); document.execCommand('insertText', false, (e.clipboardData.getData('text/plain') || '').replace(/\s+/g, ' ').slice(0, MAX[k])); };
      x.ondrop = function (e) { e.preventDefault(); };
    });
    var b = document.getElementById('l-best'), fit = function () { var t = document.createElement('span'); t.className = 'gap probe'; t.textContent = b.options[b.selectedIndex].text; b.parentNode.appendChild(t); b.style.width = Math.ceil(t.getBoundingClientRect().width) + 4 + 'px'; t.remove(); };
    b.onchange = function () { A.best = b.value; keep(); fit(); }; fit(); if (document.fonts) document.fonts.ready.then(function () { if (b.isConnected) fit(); });
    function go() { var bad = A.name.trim().split(/\s+/).length < 2 ? ['name', S('Your first and last name, please.', 'Adını ve soyadını yaz.')] : !A.work ? ['work', S('Tell us what you do.', 'Ne yaptığını da yaz.')] : 0; if (!bad) return show(1); msg.textContent = bad[1]; var x = app.querySelector('[data-k=' + bad[0] + ']'); x.setAttribute('aria-invalid', 'true'); x.focus(); }
    document.getElementById('ap-next').onclick = go;
  }
  function wireReach() {
    var f = document.getElementById('f'), msg = f.querySelector('.msg'), b = document.getElementById('ap-next'), el = f.elements; document.getElementById('ap-back').onclick = function () { show(0); };
    f.onsubmit = function (e) {
      e.preventDefault(); if (busy) return; msg.textContent = ''; var r = P.read(f, { L: c.L, limit: 18 }); if (r.error) { msg.textContent = r.error; if (r.el && r.el.type !== 'hidden') r.el.focus(); return; }
      busy = true; b.disabled = true;
      c.post('apply', Object.assign(r.data, { i: c.i, email: el.email.value, phone: el.phone.value, website: el.website.value, consent: el.consent.checked, news: el.news.checked, answers: { work: A.work, best: A.best, track: A.track, guest: A.guest, place: A.place, ig: el.ig.value } }))
        .then(function () { sent = true; try { sessionStorage.removeItem(KEY); } catch (x) {} draw(); scrollTo(0, 0); app.querySelector('h1').focus({ preventScroll: true }); }).catch(function (err) { msg.textContent = err.message; b.disabled = false; }).then(function () { busy = false; });
    };
  }
  return { draw: draw, sent: function () { return sent; } };
})();
