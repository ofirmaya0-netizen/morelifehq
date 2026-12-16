/* The person every More Life guest form asks for (since December 2026): first and last name, e-mail, phone, date of birth
   and gender. Phone and e-mail stay in each form's own fields; this file draws the name, date-of-birth and gender fields
   (and the details of each guest someone brings) in the page's own field style, and reads them back.
   Used by the invitation page, the table page, the link page, the site's community form and the ticket shop. */
(function () {
  var T = {
    en: { first: 'First name', last: 'Last name', dob: 'Date of birth', day: 'Day', month: 'Month', year: 'Year', gender: 'Gender', pick: 'Select', female: 'Female', male: 'Male', other: 'Other',
      months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
      eName: 'Please enter your first and last name.', eDob: 'Please enter your date of birth.', eGender: 'Please choose your gender.',
      young: function (n) { return 'Sorry, this event is for guests aged ' + n + ' and over.'; },
      guest: 'Guest', phone: 'Phone / WhatsApp', ePlus: 'Please enter the first and last name, phone number and gender of each guest you are bringing.' },
    tr: { first: 'Ad', last: 'Soyad', dob: 'Doğum tarihi', day: 'Gün', month: 'Ay', year: 'Yıl', gender: 'Cinsiyet', pick: 'Seçin', female: 'Kadın', male: 'Erkek', other: 'Diğer',
      months: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'],
      eName: 'Lütfen adınızı ve soyadınızı girin.', eDob: 'Lütfen doğum tarihinizi girin.', eGender: 'Lütfen cinsiyetinizi seçin.',
      young: function (n) { return 'Bu etkinlik ' + n + ' yaş ve üzeri içindir.'; },
      guest: 'Misafir', phone: 'Telefon / WhatsApp', ePlus: 'Lütfen getirdiğiniz her misafirin adını, soyadını, telefonunu ve cinsiyetini girin.' }
  };
  var tx = function (L) { return T[L] || T.en; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function css() {
    if (document.getElementById('mlp-css')) return;
    var st = document.createElement('style'); st.id = 'mlp-css';
    st.textContent = '.mlp-dob{display:grid;grid-template-columns:.8fr 1.5fr 1fr;gap:8px}.mlp-dob select{min-width:0;width:100%}' +
      '.mlp-plus{grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr;gap:12px 16px;padding:14px 0 4px;border-top:1px solid rgba(255,255,255,.1)}.mlp-plus>p{grid-column:1/-1;margin:0;font-weight:500}' +
      '@media(max-width:560px){.mlp-plus{grid-template-columns:1fr}}';
    document.head.appendChild(st);
  }
  var opt = function (v, l, on) { return '<option value="' + v + '"' + (on ? ' selected' : '') + '>' + l + '</option>'; };
  // the page's field: wrap(id, label, control) → html; the default is <div class="field"><label>…</label>…</div>
  var plain = function (id, label, ctl) { return '<div class="field"><label for="' + id + '">' + label + '</label>' + ctl + '</div>'; };
  function nameFields(o) {
    var t = tx(o.L), p = o.pre || 'mlp', w = o.wrap || plain, v = o.v || {};
    return w(p + '-first', t.first, '<input id="' + p + '-first" name="firstName" type="text" autocomplete="given-name" autocapitalize="words" maxlength="60" required value="' + esc(v.firstName || '') + '"' + (o.ph ? ' placeholder=" "' : '') + '>', 'firstName') +
      w(p + '-last', t.last, '<input id="' + p + '-last" name="lastName" type="text" autocomplete="family-name" autocapitalize="words" maxlength="60" required value="' + esc(v.lastName || '') + '"' + (o.ph ? ' placeholder=" "' : '') + '>', 'lastName');
  }
  // three boxes, so a year far back is two taps on every phone; v: 'YYYY-MM-DD' to show again after a redraw
  function dob(id, L, v) {
    css(); var t = tx(L), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '') || [], yr = new Date().getFullYear(), d = '', mo = '', y = '';
    for (var k = 1; k <= 31; k++) d += opt(k, k, +m[3] === k);
    t.months.forEach(function (n, i) { mo += opt(i + 1, n, +m[2] === i + 1); });
    for (var j = yr - 10; j >= yr - 100; j--) y += opt(j, j, +m[1] === j);
    return '<div class="mlp-dob" role="group" aria-label="' + t.dob + '"><select id="' + id + '" name="dobDay" aria-label="' + t.day + '" autocomplete="bday-day" required>' + opt('', t.day) + d + '</select>' +
      '<select name="dobMonth" aria-label="' + t.month + '" autocomplete="bday-month" required>' + opt('', t.month) + mo + '</select>' +
      '<select name="dobYear" aria-label="' + t.year + '" autocomplete="bday-year" required>' + opt('', t.year) + y + '</select></div>';
  }
  function gender(id, L, v, name) {
    var t = tx(L);
    return '<select id="' + id + '" name="' + (name || 'gender') + '" required>' + opt('', t.pick) + opt('female', t.female, v === 'female') + opt('male', t.male, v === 'male') + opt('other', t.other, v === 'other') + '</select>';
  }
  function moreFields(o) {
    var t = tx(o.L), p = o.pre || 'mlp', w = o.wrap || plain, v = o.v || {};
    return w(p + '-dd', t.dob, dob(p + '-dd', o.L, v.birthDate), 'birthDate') + w(p + '-g', t.gender, gender(p + '-g', o.L, v.gender), 'gender');
  }
  // one block per guest someone brings: first and last name, phone and gender (k from 0)
  function plusFields(k, o) {
    css(); var t = tx(o.L), p = (o.pre || 'mlp') + '-p' + k, v = o.v || {};
    var w = function (id, label, ctl) { return '<div class="field"><label for="' + id + '">' + label + '</label>' + ctl + '</div>'; };
    return '<div class="mlp-plus" data-plus="' + k + '"><p>' + t.guest + ' ' + (k + 1) + '</p>' +
      w(p + '-f', t.first, '<input id="' + p + '-f" data-k="first" type="text" autocomplete="off" autocapitalize="words" maxlength="60" required value="' + esc(v.firstName || '') + '">') +
      w(p + '-l', t.last, '<input id="' + p + '-l" data-k="last" type="text" autocomplete="off" autocapitalize="words" maxlength="60" required value="' + esc(v.lastName || '') + '">') +
      w(p + '-ph', t.phone, '<input id="' + p + '-ph" data-k="phone" type="tel" autocomplete="off" inputmode="tel" maxlength="40" placeholder="532 123 45 67" required value="' + esc(v.phone || '') + '">') +
      w(p + '-g', t.gender, gender(p + '-g', o.L, v.gender, 'plusGender' + k).replace('<select ', '<select data-k="gender" ')) + '</div>';
  }
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  // 'YYYY-MM-DD' of a real day from the three boxes, or ''
  function readDob(form) {
    var el = form.elements, d = el.dobDay ? +el.dobDay.value : 0, m = el.dobMonth ? +el.dobMonth.value : 0, y = el.dobYear ? +el.dobYear.value : 0;
    if (!d || !m || !y) return ''; var t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCDate() === d && t.getUTCMonth() === m - 1 ? y + '-' + pad(m) + '-' + pad(d) : '';
  }
  function age(bd, onDay) {
    var b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(bd || ''); if (!b) return null;
    var on = /^(\d{4})-(\d{2})-(\d{2})$/.exec(onDay || '') || [0, new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate()];
    return +on[1] - +b[1] - (+on[2] < +b[2] || (+on[2] === +b[2] && +on[3] < +b[3]) ? 1 : 0);
  }
  // the person in a form → { data } or { error, el }; limit: the event's age limit, onDay: the event's date
  function read(form, o) {
    o = o || {}; var t = tx(o.L), el = form.elements, f = (el.firstName && el.firstName.value || '').trim(), l = (el.lastName && el.lastName.value || '').trim();
    if (!f) return { error: t.eName, el: el.firstName }; if (!l) return { error: t.eName, el: el.lastName };
    var bd = readDob(form); if (!bd) return { error: t.eDob, el: el.dobDay };
    if (!el.gender || !el.gender.value) return { error: t.eGender, el: el.gender };
    if (o.limit && age(bd, o.onDay) < o.limit) return { error: t.young(o.limit), el: el.dobYear };
    return { data: { firstName: f, lastName: l, birthDate: bd, gender: el.gender.value } };
  }
  // the guests someone brings → { list } or { error, el }; phone(raw) turns a typed number into the form's +… or ''
  function readPlus(box, o) {
    o = o || {}; var t = tx(o.L), out = [], bad = null;
    [].slice.call(box.querySelectorAll('[data-plus]')).forEach(function (g) {
      var q = function (k) { return g.querySelector('[data-k=' + k + ']'); }, x = { firstName: q('first').value.trim(), lastName: q('last').value.trim(), phone: o.phone ? o.phone(q('phone').value) : q('phone').value.trim(), gender: q('gender').value };
      [['first', x.firstName], ['last', x.lastName], ['phone', x.phone], ['gender', x.gender]].forEach(function (p) { var i = q(p[0]); if (!p[1]) { i.setAttribute('aria-invalid', 'true'); bad = bad || i; } else i.removeAttribute('aria-invalid'); });
      out.push(x);
    });
    return bad ? { error: t.ePlus, el: bad } : { list: out };
  }
  // what a block held before a redraw, so changing "+2" to "+3" keeps what was typed
  function keepPlus(box) {
    return [].slice.call(box.querySelectorAll('[data-plus]')).map(function (g) { var q = function (k) { return g.querySelector('[data-k=' + k + ']').value; }; return { firstName: q('first'), lastName: q('last'), phone: q('phone'), gender: q('gender') }; });
  }
  window.MLPerson = { T: T, nameFields: nameFields, moreFields: moreFields, dob: dob, gender: gender, plusFields: plusFields, read: read, readDob: readDob, readPlus: readPlus, keepPlus: keepPlus, age: age, css: css };
})();
