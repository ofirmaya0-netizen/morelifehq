/* Kulüp: ücretli üyelik. Davet → başvuru → onay → ödeme → üye kartı; etkinlik başına üye kontenjanı. (Sadakat programı ayrı: 38-uyeler.js) */
(function () {
  var H = HQ, e = H.esc, F = H.field;
  var ST = { applied: ['pending', 'Onay bekliyor'], approved: ['warn', 'Ödeme bekliyor'], active: ['ok', 'Aktif'], paused: ['plain', 'Donduruldu'], ended: ['archived', 'Bitti'], rejected: ['rejected', 'Reddedildi'] };
  var GR = { u25: '25 yaş altı', std: '25 yaş ve üzeri' }, PL = { m3: '3 ay', m12: '12 ay' };
  var TABS = [['uyeler', 'Üyeler'], ['davetler', 'Davetler'], ['etkinlikler', 'Etkinlikler'], ['ayarlar', 'Ayarlar']];
  function num(n, label) { return '<div class="stat"><span class="num">' + n + '</span><span class="lbl">' + label + '</span></div>'; }

  H.views.kulup = async function (main) {
    var tab = H.q().get('tab'), d, f = 'all', term = ''; if (!TABS.some(function (t) { return t[0] === tab; })) tab = 'uyeler';
    async function load() { d = await H.api('club'); draw(); }
    // runs one change, says what went wrong in place, and shows the screen as it is now
    async function run(btn, path, method, data, done) { H.busy(btn, 1, '…'); try { var r = await H.api('club/' + path, method, data); if (done) H.toast(done, 'ok'); await load(); return r; } catch (err) { H.toast(err.message, 'bad'); H.busy(btn, 0); return null; } }

    function members() {
      var by = function (s) { return d.members.filter(function (m) { return m.state === s; }).length; };
      // the test in one table: how far each age group came
      var fun = ['u25', 'std'].map(function (g) { var ms = d.members.filter(function (m) { return m.band === g; }); return '<tr><td>' + GR[g] + '</td><td class="num-t">' + ms.length + '</td><td class="num-t">' + ms.filter(function (m) { return m.state !== 'applied' && m.state !== 'rejected'; }).length + '</td><td class="num-t"><b>' + ms.filter(function (m) { return m.orders.length; }).length + '</b></td></tr>'; }).join('');
      var rows = d.members.filter(function (m) { return (f === 'all' ? m.state !== 'rejected' : m.state === f) && (!term || (m.name + ' ' + m.email + ' ' + m.phone).toLocaleLowerCase('tr').indexOf(term) > -1); });
      return '<div class="grid g4">' + num(by('active'), 'aktif üye') + num(by('applied'), 'onay bekleyen başvuru') + num(by('approved'), 'onaylı, ödeme bekleyen') + num(H.money(d.collected, 'TRY'), 'tahsil edilen (iadeler düşülmüş)') + '</div>' +
        '<div class="sec"><div class="card flat"><div class="scroll"><table><thead><tr><th>Yaş grubu</th><th>Başvuru</th><th>Onay</th><th>Ödeyen</th></tr></thead><tbody>' + fun + '</tbody></table></div></div></div>' +
        '<div class="sec"><div class="row" style="flex-wrap:wrap;gap:10px;margin-bottom:12px">' + H.seg([['all', 'Tümü'], ['applied', 'Bekleyen', by('applied')], ['approved', 'Ödeme bekleyen'], ['active', 'Aktif'], ['paused', 'Donduruldu'], ['ended', 'Bitti'], ['rejected', 'Reddedildi']], f, 'data-f') + '<label class="sr" for="k-q">Üye ara</label><input id="k-q" type="search" placeholder="Ad, e-posta, telefon" value="' + e(term) + '" style="width:auto;flex:1 1 200px"></div>' +
        (rows.length ? '<div class="card flat"><div class="list">' + rows.map(item).join('') + '</div></div>' : H.empty('users', d.members.length ? 'Bu filtrede kimse yok' : 'Henüz başvuru yok', d.members.length ? '' : 'Davetler sekmesinden kişisel link oluşturun; başvuranlar burada onayınızı bekler.')) + '</div>';
    }
    function item(m) {
      var s = ST[m.state], b = function (a, l, c) { return '<button class="btn sm ' + (c || '') + '" type="button" data-a="' + a + '" data-id="' + m.id + '">' + l + '</button>'; }, last = m.orders[m.orders.length - 1];
      var info = [m.age + ' yaş (' + GR[m.band] + ')', m.email, m.phone].map(e).join(' · '), more = [m.until ? 'Bitiş: ' + H.fmtDate(m.until) : '', m.entries ? 'Kalan giriş: ' + m.entries.left + ' / ' + m.entries.total : '', m.nights.length ? m.nights.filter(function (x) { return x.in; }).length + ' gece geldi, ' + m.nights.length + ' yer ayırdı' : '', m.invitedBy ? 'Davet eden: ' + e(m.invitedBy) : '', H.fmtTime(m.at) + ' başvurdu'].filter(Boolean).join(' · ');
      return '<div class="item"><span class="av' + (m.state === 'active' ? ' in' : '') + '">' + H.initials(m.name) + '</span><div class="main"><div class="row"><span class="t">' + e(m.name) + '</span>' + H.pill(s[0], s[1]) + (m.no ? '<span class="pill plain">№ ' + m.no + (m.founding ? ' · Kurucu' : '') + '</span>' : '') + '</div><span class="mute small">' + info + '</span><span class="dim small">' + more + '</span>' + (m.why ? '<p class="small" style="margin-top:4px">“' + e(m.why) + '”</p>' : '') +
        m.orders.map(function (o) { return '<span class="small mute">' + e(o.no) + ' · ' + PL[o.plan] + ' · ' + H.money(o.total, 'TRY') + ' · ' + H.fmtTime(o.paidAt) + (o.refunded ? ' · iade ' + H.money(o.refunded, 'TRY') : '') + '</span>'; }).join('') +
        (m.mail && m.mail.status === 'failed' ? '<span class="small" style="color:var(--bad)">Onay e-postası gönderilemedi: ' + e(m.mail.error || '') + '</span>' : '') + '</div><div class="acts">' +
        (m.state === 'applied' ? b('ok', 'Onayla', 'ok') + b('no', 'Reddet', 'ghost') : m.state === 'rejected' ? b('ok', 'Onayla') : '<button class="btn sm" type="button" data-copy="' + e(m.url) + '" data-copied="Üye linki kopyalandı">' + H.ico('copy') + 'Üye linki</button>' + (d.mail ? b('mail', 'Linki e-postala', 'ghost') : '')) +
        (m.state === 'active' ? b('pause', 'Dondur', 'ghost') : m.state === 'paused' ? b('resume', 'Yeniden aç') : '') + (m.state === 'approved' ? b('no', 'Onayı geri al', 'ghost') : '') + (last && !last.ended ? b('refund', 'İade et', 'ghost') : '') + b('dob', 'Doğum tarihi', 'ghost') + '</div></div>';
    }
    function invites() {
      return '<div class="grid g2"><form class="card" id="i1"><h2 class="h2" style="margin-bottom:12px">Bir kişiyi davet et</h2><div class="form">' + F({ name: 'name', label: 'Ad soyad', required: 1, full: 1, max: 120 }) + F({ name: 'phone', label: 'Telefon', type: 'tel' }) + F({ name: 'email', label: 'E-posta', type: 'email' }) + '</div><button class="btn pri" type="submit" style="margin-top:14px">Link oluştur</button></form>' +
        '<form class="card" id="i2"><h2 class="h2" style="margin-bottom:12px">Bir kitleyi davet et</h2>' + (d.audiences.length ? '<div class="form">' + F({ name: 'audienceId', label: 'Kitle', type: 'select', full: 1, options: d.audiences.map(function (a) { return [a.id, a.name]; }), hint: 'Kitledeki herkese kişisel link oluşturulur. Mesaj gönderilmez; linkleri CSV olarak indirip Bird’den gönderebilirsiniz.' }) + '</div><button class="btn pri" type="submit" style="margin-top:14px">Linkleri oluştur</button>' : '<p class="mute">Önce CRM’de bir kitle oluşturun.</p>') + '</form></div>' +
        '<div class="sec"><div class="sec-h"><h2 class="h2">Davetler</h2>' + (d.invites.length ? '<a class="btn sm" href="/api/hq/club/invites.csv">' + H.ico('down') + 'CSV indir</a>' : '') + '</div>' + (d.invites.length ? '<p class="mute small" style="margin-bottom:10px">' + d.invites.length + ' davet · ' + d.invites.filter(function (i) { return i.opened; }).length + ' açıldı · ' + d.invites.filter(function (i) { return i.used; }).length + ' başvurdu</p><div class="card flat"><div class="list">' + d.invites.map(function (i) {
          return '<div class="item"><div class="main"><div class="row"><span class="t">' + e(i.name || 'Kurucu üyenin önerisi') + '</span>' + (i.used ? H.pill('ok', 'Başvurdu') : i.opened ? H.pill('info', 'Açtı') : H.pill('plain', 'Açmadı')) + '</div><span class="mute small">' + e([i.email, i.by ? 'Öneren: ' + i.by : ''].filter(Boolean).join(' · ') || H.fmtTime(i.at)) + '</span></div><div class="acts">' + (i.used ? '' : '<button class="btn sm" type="button" data-copy="' + e(i.url) + '" data-copied="Davet linki kopyalandı">' + H.ico('copy') + 'Linki kopyala</button><button class="btn sm ghost" type="button" data-idel="' + e(i.token) + '">Sil</button>') + '</div></div>';
        }).join('') + '</div></div>' : H.empty('mail', 'Henüz davet yok', 'Her link tek kişiliktir ve bir kez kullanılır.')) + '</div>';
    }
    function events() {
      return d.events.length ? '<p class="mute" style="margin-bottom:14px">Açtığınız etkinlik üyelerin sayfasında görünür. Üye yeri, dahil girişle ayrılabilecek kişi sayısıdır; etkinliğin kapasitesinden düşer.</p><div class="card flat"><div class="list">' + d.events.map(function (x) {
        return '<form class="item" data-ev="' + x.id + '"><div class="main"><div class="row"><span class="t">' + e(x.title) + '</span>' + H.pill(x.visibility) + '</div><span class="mute small">' + H.fmtDate(x.date) + (x.on && x.quota ? ' · ' + (x.quota - x.left) + ' / ' + x.quota + ' üye yeri dolu' : '') + '</span></div><div class="form" style="flex:1 1 420px">' +
          F({ name: 'on', id: 'on-' + x.id, type: 'check', label: 'Üyelere açık', value: x.on, full: 1 }) + F({ name: 'quota', id: 'qu-' + x.id, label: 'Üye yeri', type: 'number', value: x.quota || '', attrs: ' min="0" step="1"', hint: '0: yalnızca duyurulur' }) + F({ name: 'note', id: 'no-' + x.id, label: 'Üyeye not', value: x.note, max: 160 }) + '</div><div class="acts"><button class="btn sm pri" type="submit">Kaydet</button></div></form>';
      }).join('') + '</div></div>' : H.empty('cal', 'Yaklaşan yayınlanmış etkinlik yok', 'Etkinliği yayınlayınca burada üyelere açabilirsiniz.');
    }
    function settings() {
      var s = d.settings, p = function (g, k) { return F({ name: g + k, label: GR[g] + ' · ' + PL[k] + ' (₺)', type: 'number', value: s.prices[g][k], attrs: ' min="1" step="1"' }); };
      return '<form id="ks"><div class="card"><h2 class="h2" style="margin-bottom:14px">Kulüp</h2><div class="form">' + F({ name: 'enabled', type: 'check', label: 'Kulüp açık', value: s.enabled, full: 1, hint: 'Kapalıyken başvuru, üye sayfası ve ödeme çalışmaz.' }) + F({ name: 'open', type: 'check', label: 'Davetsiz başvuru alınsın', value: s.open, full: 1, hint: 'Kapalıyken yalnızca kişisel davet linkiyle başvurulur.' }) + F({ name: 'name', label: 'Kulübün adı', value: s.name, max: 40, required: 1 }) + F({ name: 'founding', label: 'Kurucu üye sayısı', type: 'number', value: s.founding, attrs: ' min="0" step="1"', hint: 'İlk bu kadar üyenin fiyatı, katıldıkları günkü listede kalır.' }) + '</div></div>' +
        '<div class="card" style="margin-top:16px"><h2 class="h2" style="margin-bottom:14px">Fiyatlar (KDV dahil, peşin)</h2><div class="form">' + p('u25', 'm3') + p('std', 'm3') + p('u25', 'm12') + p('std', 'm12') + F({ name: 'e3', label: '3 aylıkta dahil giriş', type: 'number', value: s.entries.m3, attrs: ' min="0" max="60"' }) + F({ name: 'e12', label: '12 aylıkta dahil giriş', type: 'number', value: s.entries.m12, attrs: ' min="0" max="60"' }) + '</div></div>' +
        '<div class="card" style="margin-top:16px"><h2 class="h2" style="margin-bottom:14px">Üyelik sözleşmesi</h2><div class="form">' + F({ name: 'terms', label: 'Metin', type: 'textarea', rows: 12, value: s.terms, full: 1, hint: 'Üye ödemeden önce bunu okuyup onaylar. Cayma, iptal ve iade şartlarını içermeli; avukatınızın hazırladığı metni yapıştırın. Metin yokken gerçek ödeme alınmaz.' }) + '</div></div>' +
        '<div class="savebar"><span class="small mute">Fiyat değişikliği kurucu üyeleri ve ödenmiş üyelikleri etkilemez.</span><div class="row"><p class="msg bad" role="alert"></p><button class="btn pri" type="submit">Kaydet</button></div></div></form>';
    }
    function draw() {
      var s = d.settings, w = d.pay;
      main.innerHTML = H.head({ title: 'Kulüp', sub: 'Ücretli üyelik: davet, onay, ödeme ve üye kartı', acts: '<button class="btn" type="button" data-copy="/club" data-copied="Başvuru sayfası kopyalandı">' + H.ico('copy') + 'Başvuru sayfası</button>' }) +
        '<div class="tabs" role="tablist">' + TABS.map(function (t) { return '<button type="button" role="tab" aria-selected="' + (t[0] === tab) + '" data-nav="view=kulup&tab=' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
        (!s.enabled ? H.note('warn', 'Kulüp <b>kapalı</b>. Ayarlar sekmesinden açana kadar kimse başvuramaz.') : !w.ready ? H.note('warn', '<b>Ödeme alınamıyor.</b> ' + e(w.why)) : w.test ? H.note('info', 'Deneme ödemesi açık: para hareketi olmaz.') : '') +
        '<div style="margin-top:16px">' + { uyeler: members, davetler: invites, etkinlikler: events, ayarlar: settings }[tab]() + '</div>';
      var q = main.querySelector('#k-q'); if (q) q.oninput = function () { term = q.value.trim().toLocaleLowerCase('tr'); var at = q.selectionStart; draw(); var n = main.querySelector('#k-q'); n.focus(); n.setSelectionRange(at, at); };
    }
    main.onclick = async function (x) {
      var s = x.target.closest('[data-f]'); if (s) { f = s.getAttribute('data-f'); return draw(); }
      var del = x.target.closest('[data-idel]'); if (del) { if (await H.modal({ title: 'Davet silinsin mi?', text: 'Link çalışmaz olur.', ok: 'Sil', danger: 1 })) run(del, 'invites/' + del.getAttribute('data-idel'), 'DELETE', null, 'Davet silindi'); return; }
      var b = x.target.closest('[data-a]'); if (!b) return; var a = b.getAttribute('data-a'), m = d.members.find(function (y) { return y.id === b.getAttribute('data-id'); }), p = 'members/' + m.id + '/', v;
      if (a === 'ok') return run(b, p + 'decision', 'POST', { decision: 'approved' }, d.mail ? 'Onaylandı, üye linki e-postalandı' : 'Onaylandı');
      if (a === 'no') { if (await H.modal({ title: m.name + ' reddedilsin mi?', text: 'Kişiye mesaj gitmez. Sonradan yine onaylayabilirsiniz.', ok: 'Reddet', danger: 1 })) run(b, p + 'decision', 'POST', { decision: 'rejected' }, 'Reddedildi'); return; }
      if (a === 'mail') return run(b, p + 'mail', 'POST', {}, 'Üye linki gönderildi');
      if (a === 'pause') { if (await H.modal({ title: 'Üyelik dondurulsun mu?', text: 'Kart kapıda çalışmaz. Dondurulan günler, yeniden açtığınızda sona eklenir.', ok: 'Dondur' })) run(b, p + 'pause', 'POST', { on: true }, 'Donduruldu'); return; }
      if (a === 'resume') return run(b, p + 'pause', 'POST', { on: false }, 'Yeniden açıldı');
      if (a === 'dob') { v = await H.modal({ title: 'Doğum tarihi', body: '<div class="f"><label for="m-in">' + e(m.name) + '</label><input id="m-in" type="date" value="' + e(m.birthDate) + '"><span class="hint">Fiyat grubu buna göre belirlenir.</span></div>', ok: 'Kaydet' }); if (v) run(b, p + 'details', 'PUT', { birthDate: v.value }, 'Kaydedildi'); return; }
      if (a === 'refund') {
        var o = m.orders[m.orders.length - 1];
        v = await H.modal({ title: 'İade et ve bu üyelik dönemini bitir', body: '<p class="mute" style="margin-bottom:12px">' + e(m.name) + ' · ' + e(o.no) + ' · ' + H.money(o.total, 'TRY') + '. Para karta döner, dönem hemen biter, ayrılmış gelecek yerler iptal olur. Geri alınamaz.</p><div class="f"><label for="m-in">İade tutarı (₺)</label><input id="m-in" type="number" min="1" step="0.01" max="' + o.total + '" value="' + o.total + '"></div>', ok: 'İade et', danger: 1, check: function (y) { return +y.value > 0 && +y.value <= o.total ? '' : 'Tutar 0 ile ' + o.total + ' arasında olmalı.'; } });
        if (v) run(b, p + 'refund', 'POST', { orderId: o.id, amount: +v.value }, 'İade edildi');
      }
    };
    main.onsubmit = async function (x) {
      x.preventDefault(); var t = x.target, v = H.vals(t), b = t.querySelector('button[type=submit]'), r;
      if (t.id === 'i1' || t.id === 'i2') { r = await run(b, 'invites', 'POST', v); if (r) { if (r.url) H.copy(r.url, 'Davet linki kopyalandı'); else H.toast(r.added + ' link oluşturuldu' + (r.skipped ? ', ' + r.skipped + ' kişi zaten davetliydi' : ''), 'ok'); } return; }
      if (t.hasAttribute('data-ev')) return run(b, 'events/' + t.getAttribute('data-ev'), 'PUT', { on: v.on, quota: +v.quota || 0, note: v.note }, 'Kaydedildi');
      if (t.id === 'ks') run(b, 'settings', 'PUT', { enabled: v.enabled, open: v.open, name: v.name, founding: v.founding, terms: v.terms, prices: { u25: { m3: v.u25m3, m12: v.u25m12 }, std: { m3: v.stdm3, m12: v.stdm12 } }, entries: { m3: v.e3, m12: v.e12 } }, 'Kaydedildi');
    };
    await load();
  };
})();
