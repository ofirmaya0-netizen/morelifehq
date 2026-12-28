/* Üyeler: kapıdan giren her gece sayılır; seviyeler erişim açar (erken bilet, öncelik, +1, merch ve masa), indirim değil. */
(function () {
  var H = HQ, e = H.esc, F = H.field;
  var PERKS = [['early', 'Erken bilet erişimi', 'Erken erişimdeki bilet türlerini davetlilerle birlikte alabilir.'], ['priority', 'Bekleme listesi ve kapı önceliği', 'Bilet açıldığında önce bu üyelere haber gider; kapıda okutunca “öncelikli” yazar.'], ['plusOne', 'Yılda bir ücretsiz giriş ya da +1', 'Hak edenler aşağıdaki listede işaretlenir; bileti siz tanımlarsınız.'], ['extras', 'Merch ve masa ayrıcalığı', 'Bilgi amaçlıdır; kimin hak ettiği listede görünür.']];
  H.views.uyeler = async function (main) {
    var d = await H.api('loyalty'), s = d.settings, ro = H.me.readOnly || ['owner', 'manager'].indexOf(H.me.role) < 0;
    main.innerHTML = H.head({ title: 'Sadakat', sub: 'Kapıdan girilen her gece sayılır; seviyeler erişim açar' }) +
      (s.enabled ? H.note('ok', 'Program <b>açık</b>. Son ' + s.months + ' ayda kapıdan giren ' + d.members.length + ' üye var.') : H.note('warn', 'Program <b>kapalı</b>: misafirler seviyelerini görmez, ayrıcalıklar uygulanmaz. Aşağıdaki liste, açtığınızda kimin hangi seviyede olacağını gösterir.')) +
      '<form id="lyf" style="margin-top:16px"><div class="card"><h2 class="h2" style="margin-bottom:14px">Program</h2><div class="form">' + F({ name: 'enabled', type: 'check', label: 'Sadakat programı açık', value: s.enabled, full: 1, hint: 'İlk biletini alan ya da davetle gelen herkes otomatik üyedir; ayrıca kayıt yoktur.' }) + F({ name: 'months', label: 'Geceler kaç ay geriye sayılsın', type: 'number', value: s.months, attrs: ' min="1" max="60" step="1"' }) + '</div></div>' +
      '<div class="grid g2" style="margin-top:16px">' + s.levels.map(function (l, i) {
        return '<div class="card" data-lv="' + i + '"><div class="row between" style="margin-bottom:12px"><h2 class="h2">' + (i + 1) + '. seviye</h2>' + H.pill('info', d.counts[i] + ' üye') + '</div><div class="form">' + F({ name: 'name' + i, label: 'Seviye adı', value: l.name, full: 1, attrs: ' maxlength="40"' }) + F({ name: 'nights' + i, label: 'Kaç geceden itibaren', type: 'number', value: l.nights, full: 1, attrs: ' min="1" step="1"' }) +
          PERKS.map(function (p) { return F({ name: p[0] + i, type: 'check', label: p[1], value: l[p[0]], full: 1, hint: p[2] }); }).join('') + '</div></div>';
      }).join('') + '</div>' +
      (ro ? '' : '<div class="savebar"><span class="small mute">Seviye adları misafire sipariş sayfasında ve kapıda görünür.</span><div class="row"><p class="msg bad" role="alert"></p><button class="btn pri" type="submit">Kaydet</button></div></div>') + '</form>' +
      '<div class="sec"><div class="sec-h"><h2 class="h2">Üyeler</h2></div>' + (d.members.length ? '<div class="card flat"><div class="scroll"><table><thead><tr><th>Üye</th><th>Seviye</th><th>Gece</th><th>Son gece</th><th></th></tr></thead><tbody>' + d.members.map(function (m) {
        return '<tr><td><b>' + e(m.name || '—') + '</b><br><span class="small mute">' + e(m.email) + '</span></td><td>' + H.pill(m.level >= s.levels.length ? 'ok' : 'info', m.levelName) + '</td><td class="num-t">' + m.nights + '</td><td class="small mute" style="white-space:nowrap">' + (H.fmtDate(m.last.slice(0, 10)) || '—') + '</td><td>' + (m.plusOne ? H.pill('warn', '+1 hakkı') : '') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>' : H.empty('shield', 'Henüz üye yok', 'Kapıda QR’ı okutulan ilk misafirle birlikte liste dolmaya başlar.')) + '</div>';
    var form = main.querySelector('#lyf');
    if (form && !ro) form.onsubmit = async function (x) {
      x.preventDefault(); var v = H.vals(form), btn = form.querySelector('button[type=submit]'), msg = form.querySelector('.msg'); msg.textContent = ''; H.busy(btn, 1);
      var levels = s.levels.map(function (l, i) { var o = { name: v['name' + i], nights: +v['nights' + i] }; PERKS.forEach(function (p) { o[p[0]] = v[p[0] + i] === true; }); return o; });
      try { await H.api('loyalty/settings', 'PUT', { enabled: v.enabled === true, months: +v.months, levels: levels }); H.toast('Kaydedildi', 'ok'); H.render(); } catch (err) { msg.textContent = err.message; H.busy(btn, 0); }
    };
  };
})();
