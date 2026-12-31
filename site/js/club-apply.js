/* The application to the members club: one plain form in four short parts, in the formal register (Turkish: siz).
   club.html opens it with MLApply.draw(app, ctx). ctx: { L, d (club info), i (invitation key), bar(), wire(), post(path, data) }.
   Beside it stands the applicant's card: the engraving takes its shape from the name and is drawn ring by ring as the required fields are filled.
   What was typed survives a language change; a reload brings back only the answers, not the contact details. Answers: lib/club.mjs (answersIn). */
window.MLApply = (function () {
  var P = window.MLPerson, KEY = 'ml-club-form', c, app, sent = false, busy = false;
  var KEEP = ['work', 'field', 'company', 'city', 'likes', 'reason', 'member'], V = {};
  try { var old = JSON.parse(sessionStorage.getItem(KEY) || '{}'); KEEP.forEach(function (k) { if (typeof old[k] === 'string') V[k] = old[k]; }); var nm = (sessionStorage.getItem('ml-club-name') || '').trim().split(/\s+/); if (nm.length > 1) V.lastName = nm.pop(); V.firstName = nm.join(' '); } catch (e) {} // the name written on the sample card of /members-club
  // the industry is kept in Turkish, as HQ reads it
  var FIELDS = [['Finans', 'Finance'], ['Gayrimenkul ve inşaat', 'Real estate and construction'], ['Hukuk', 'Law'], ['Medya ve reklam', 'Media and advertising'], ['Mimarlık ve tasarım', 'Architecture and design'], ['Moda ve perakende', 'Fashion and retail'], ['Müzik, sanat ve eğlence', 'Music, arts and entertainment'], ['Sağlık', 'Health'], ['Teknoloji', 'Technology'], ['Turizm, otel ve restoran', 'Travel and hospitality'], ['Üretim ve ticaret', 'Manufacturing and trade'], ['Öğrenci', 'Student'], ['Diğer', 'Other']];
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (x) { return '&#' + x.charCodeAt(0) + ';'; }); }, S = function (en, tr) { return c.L === 'tr' ? tr : en; };
  var money = function (n) { return '₺' + new Intl.NumberFormat(S('en-GB', 'tr-TR')).format(n); }, opt = function () { return ' <span class="opt">' + S('optional', 'isteğe bağlı') + '</span>'; };
  var wrap = function (id, label, ctl) { return '<div class="field"><label for="' + id + '">' + label + '</label>' + ctl + '<p class="err" id="' + id + '-e"></p></div>'; };
  var text = function (k, label, max, attr) { return wrap('a-' + k, label, '<input id="a-' + k + '" name="' + k + '" type="text" maxlength="' + max + '" value="' + esc(V[k]) + '" ' + (attr || '') + '>'); };
  var area = function (k, label, max) { return wrap('a-' + k, label, '<textarea id="a-' + k + '" name="' + k + '" rows="3" maxlength="' + max + '">' + esc(V[k]) + '</textarea>'); };
  var part = function (id, title, body) { return '<section class="part" aria-labelledby="' + id + '"><h2 id="' + id + '">' + title + '</h2><div class="part-in">' + body + '</div></section>'; };
  // the card. Its engraving is the member card's (js/club-inside.js), here numbered by the letters of the name
  var NEED = [function () { return V.firstName; }, function () { return V.lastName; }, function () { return /^\S+@\S+\.\S+$/.test((V.email || '').trim()); }, function () { return (V.phone || '').replace(/\D/g, '').length >= 8; }, function () { return V.birthDate; }, function () { return V.gender; }, function () { return V.work; }, function () { return V.field; }, function () { return V.city; }, function () { return V.reason; }, function () { return V.consent; }];
  var T = function (k) { return String(V[k] || '').trim(); }, full = function () { return [T('firstName'), T('lastName')].filter(Boolean).join(' '); }, seed = function (s) { var n = 7; s.toLocaleLowerCase('tr').split('').forEach(function (x) { n = (n * 31 + x.charCodeAt(0)) % 9973; }); return n; };
  function card() {
    return '<div class="acard" aria-hidden="true"><div class="aart">' + window.MLInside.rosette(seed('')) + '<div class="atop"><img src="/img/logo.svg" alt=""><span>' + (sent ? S('Application received', 'Başvuru alındı') : S('Application', 'Başvuru')) + '</span></div></div><div class="anm"><b></b><p></p></div></div>';
  }
  var shape = -1;
  function fill() {
    var el = app.querySelector('.acard'); if (!el) return;
    var name = full(), n = seed(name), ring = el.querySelectorAll('.rose path'), on = Math.round(NEED.filter(function (f) { return f(); }).length / NEED.length * ring.length), b = el.querySelector('b');
    if (n !== shape) { var t = document.createElement('div'); t.innerHTML = window.MLInside.rosette(n); [].forEach.call(t.querySelectorAll('path'), function (p, i) { ring[i].setAttribute('d', p.getAttribute('d')); }); shape = n; }
    [].forEach.call(ring, function (p, i) { p.classList.toggle('on', sent || i < on); });
    b.textContent = name || S('Your name', 'Adınız Soyadınız'); b.className = (name ? '' : 'none') + (name.length > 17 ? ' long' : ''); el.querySelector('p').textContent = [T('work'), T('city')].filter(Boolean).join(', ') || S('Profession, city', 'Meslek, şehir');
  }
  function reason() { // the values are listed again in answersIn (lib/club.mjs) and named in HQ
    return '<fieldset class="field pick"><legend>' + S('What interests you most about membership?', 'Üyelikte sizi en çok ne ilgilendiriyor?') + '</legend><div>' + [['concierge', 'Concierge', 'Concierge'], ['events', 'More Life events', 'More Life etkinlikleri'], ['both', 'Both', 'Her ikisi']].map(function (x) { return '<label><input type="radio" name="reason" value="' + x[0] + '"' + (V.reason === x[0] ? ' checked' : '') + '><span>' + S(x[1], x[2]) + '</span></label>'; }).join('') + '</div><p class="err" id="a-reason-e"></p></fieldset>';
  }
  function form() {
    var d = c.d, plain = 'autocapitalize="none" autocomplete="off" spellcheck="false"', row = function (t, p) { return '<tr><th scope="row">' + t + '</th><td>' + money(p.m3) + '</td><td>' + money(p.m12) + '</td></tr>'; };
    return '<div class="ap-side"><header><h1 id="ap-q" tabindex="-1">' + S('Membership application', 'Üyelik başvurusu') + '</h1><p class="lead">' + S('Every application is reviewed by our team. The outcome is sent to you by email.', 'Başvurular ekibimiz tarafından değerlendirilir. Sonuç <span style="white-space:nowrap">e-posta</span> ile bildirilir.') + '</p></header>' + card() + '</div><form id="f" novalidate>' +
      part('p1', S('Personal details', 'Kişisel bilgiler'), '<div class="two">' + P.nameFields({ L: c.L, pre: 'a', wrap: wrap, v: V }) +
        wrap('a-em', S('Email', 'E-posta'), '<input id="a-em" name="email" type="email" autocomplete="email" value="' + esc(V.email) + '">') + wrap('a-ph', S('Phone', 'Telefon'), '<input id="a-ph" name="phone" type="tel" autocomplete="tel" placeholder="+90 5__ ___ __ __" value="' + esc(V.phone) + '">') +
        P.moreFields({ L: c.L, pre: 'a', wrap: wrap, v: V }) + '</div>') +
      part('p2', S('Work', 'Mesleki bilgiler'), '<div class="two">' + text('work', S('Profession or title', 'Meslek veya unvan'), 120, 'autocomplete="organization-title"') +
        wrap('a-field', S('Industry', 'Sektör'), '<select id="a-field" name="field"><option value="">' + S('Select', 'Seçin') + '</option>' + FIELDS.map(function (x) { return '<option value="' + x[0] + '"' + (V.field === x[0] ? ' selected' : '') + '>' + S(x[1], x[0]) + '</option>'; }).join('') + '</select>') +
        text('company', S('Company or organisation', 'Şirket veya kurum') + opt(), 120, 'autocomplete="organization"') + text('city', S('City of residence', 'Yaşadığınız şehir'), 80, 'autocomplete="address-level2"') + '</div>') +
      part('p3', S('About you', 'Hakkınızda'), reason() + area('likes', S('Your interests outside work', 'İş dışındaki ilgi alanlarınız') + opt(), 240)) +
      part('p4', S('Reference and profile', 'Referans ve profil'), text('member', S('A member who knows you', 'Sizi tanıyan bir üye') + opt(), 120, 'autocomplete="off" placeholder="' + S('First and last name', 'Adı ve soyadı') + '"') + '<div class="two">' + text('ig', 'Instagram' + opt(), 80, plain) + text('link', S('LinkedIn or website', 'LinkedIn veya web sitesi') + opt(), 200, 'inputmode="url" ' + plain) + '</div>') +
      (d.prices ? part('p5', S('Membership fees', 'Üyelik ücretleri'), '<table><thead><tr><td></td><th scope="col">' + S('3 months', '3 ay') + '</th><th scope="col">' + S('12 months', '12 ay') + '</th></tr></thead><tbody>' + row(S('Under ' + d.age, d.age + ' yaş altı'), d.prices.u25) + row(S(d.age + ' and over', d.age + ' yaş ve üzeri'), d.prices.std) + '</tbody></table><p class="small mute">' + (d.monthly ? S('The 12-month membership can be paid monthly by credit card: ₺' + d.monthly.u25.toLocaleString('en-US') + ' a month under ' + d.age + ', ₺' + d.monthly.std.toLocaleString('en-US') + ' for ' + d.age + ' and over. ', '12 aylık üyelik kredi kartıyla aylık da ödenebilir: ' + d.age + ' yaş altı ayda ' + d.monthly.u25.toLocaleString('tr-TR') + ' ₺, ' + d.age + ' yaş ve üzeri ayda ' + d.monthly.std.toLocaleString('tr-TR') + ' ₺. ') : '') + S('VAT included. Applying is free. The fee is due only once an application is approved.', 'Fiyatlara KDV dahildir. Başvuru ücretsizdir. Ücret yalnızca başvurunuz onaylandıktan sonra ödenir.') + '</p>') : '') +
      '<div class="part last"><div class="part-in"><input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><label class="check"><input type="checkbox" name="consent"' + (V.consent ? ' checked' : '') + '><span>' + S('I have read the <a href="/kvkk" target="_blank" rel="noopener">privacy notice</a>.', '<a href="/kvkk" target="_blank" rel="noopener">Aydınlatma metnini</a> okudum.') + '</span></label><label class="check"><input type="checkbox" name="news"' + (V.news ? ' checked' : '') + '><span>' + S('I would like to receive the monthly newsletter, event announcements and invitations by email. I can unsubscribe at any time.', 'Aylık bülten, etkinlik duyuruları ve davetleri e-posta ile almak istiyorum. Dilediğim zaman vazgeçebilirim.') + opt() + '</span></label><p class="msg" role="alert"></p><button class="act" type="submit" id="ap-next">' + S('Submit application', 'Başvuruyu gönder') + '</button></div></div></form>';
  }
  function done() { return '<div class="ap-side">' + card() + '</div><header><h1 id="sent" tabindex="-1">' + S('Your application has been received', 'Başvurunuz alındı') + '</h1><p class="lead">' + S('Thank you. Our team will review it and reply by email.', 'Teşekkür ederiz. Ekibimiz başvurunuzu değerlendirip size e-posta ile dönüş yapacak.') + '</p><a class="link" href="/events">' + S('Upcoming events', 'Yaklaşan etkinlikler') + '</a></header>'; }
  function draw(a, ctx) {
    if (a) { app = a; c = ctx; }
    app.innerHTML = '<div class="ap">' + c.bar() + '<div class="ap-in' + (sent ? ' is-sent' : '') + '">' + (sent ? done() : form()) + '</div></div>'; P.css(); shape = -1; fill(); c.wire(); if (!sent) wire();
  }
  function wire() {
    var f = document.getElementById('f'), el = f.elements, msg = f.querySelector('.msg'), b = document.getElementById('ap-next');
    var val = function (k) { return el[k].value.trim(); }, box = function (x) { return x.closest('.field'); };
    var clear = function (x) { var w = box(x); if (!w) return; w.querySelector('.err').textContent = ''; [].forEach.call(w.querySelectorAll('[aria-invalid]'), function (y) { y.removeAttribute('aria-invalid'); y.removeAttribute('aria-describedby'); }); };
    f.oninput = function (e) {
      var x = e.target; clear(x); msg.textContent = ''; if (x.name === 'website') return;
      if (/^dob/.test(x.name)) V.birthDate = P.readDob(f); else V[x.name] = x.type === 'checkbox' ? x.checked : x.value;
      fill();
      try { var o = {}; KEEP.forEach(function (k) { if (V[k]) o[k] = V[k]; }); sessionStorage.setItem(KEY, JSON.stringify(o)); } catch (err) {}
    };
    f.onsubmit = function (e) {
      e.preventDefault(); if (busy) return; msg.textContent = ''; var bad = [], need = function (x, ok, en, tr) { clear(x); if (!ok) bad.push([x, S(en, tr)]); }, bd = P.readDob(f), years = bd ? P.age(bd) : 0;
      need(el.firstName, val('firstName'), 'Please enter your first name.', 'Lütfen adınızı girin.'); need(el.lastName, val('lastName'), 'Please enter your last name.', 'Lütfen soyadınızı girin.');
      need(el.email, /^\S+@\S+\.\S+$/.test(val('email')), 'Please enter a valid email address.', 'Lütfen geçerli bir e-posta adresi girin.'); need(el.phone, val('phone').replace(/\D/g, '').length >= 8, 'Please enter your phone number.', 'Lütfen telefon numaranızı girin.');
      need(el.dobDay, bd && years >= 18, bd ? 'Membership is for people aged 18 and over.' : 'Please enter your date of birth.', bd ? 'Üyelik 18 yaş ve üzeri içindir.' : 'Lütfen doğum tarihinizi girin.'); need(el.gender, el.gender.value, 'Please select.', 'Lütfen seçin.');
      need(el.work, val('work'), 'Please enter your profession.', 'Lütfen mesleğinizi girin.'); need(el.field, el.field.value, 'Please select your industry.', 'Lütfen sektörünüzü seçin.'); need(el.city, val('city'), 'Please enter your city.', 'Lütfen yaşadığınız şehri girin.');
      need(f.querySelector('[name=reason]'), el.reason.value, 'Please choose one.', 'Lütfen birini seçin.');
      bad.forEach(function (x) { var t = box(x[0]).querySelector('.err'); t.textContent = x[1]; x[0].setAttribute('aria-invalid', 'true'); x[0].setAttribute('aria-describedby', t.id); });
      if (bad.length) { msg.textContent = S('Please check the marked fields.', 'Lütfen işaretli alanları kontrol edin.'); return bad[0][0].focus(); }
      if (!el.consent.checked) { msg.textContent = S('Please confirm that you have read the privacy notice.', 'Lütfen aydınlatma metnini okuduğunuzu onaylayın.'); return el.consent.focus(); }
      busy = true; b.disabled = true;
      var ans = { field: el.field.value }; ['work', 'company', 'city', 'likes', 'reason', 'member', 'ig', 'link'].forEach(function (k) { ans[k] = val(k); });
      c.post('apply', { firstName: val('firstName'), lastName: val('lastName'), birthDate: bd, gender: el.gender.value, i: c.i, email: val('email'), phone: val('phone'), website: el.website.value, consent: true, news: el.news.checked, answers: ans })
        .then(function () { sent = true; try { sessionStorage.removeItem(KEY); } catch (x) {} draw(); scrollTo(0, 0); app.querySelector('h1').focus({ preventScroll: true }); }).catch(function (err) { msg.textContent = err.message; b.disabled = false; }).then(function () { busy = false; });
    };
  }
  return { draw: draw, sent: function () { return sent; } };
})();
