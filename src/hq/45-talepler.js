/* Talepler: site formlarından gelenler */
(function () {
  var H = HQ, e = H.esc, AREA = { backstage: 'Backstage', standard: 'Normal masa', either: 'Fark etmez' }, ST = { 'new': ['warn', 'Yeni'], open: ['info', 'İlgileniliyor'], done: ['ok', 'Kapandı'] };
  // A KVKK application must be answered within 30 days (KVKK art. 13): the days left show on the list and in the request.
  function due(x) { if (x.kind !== 'kvkk' || !x.dueAt) return null; var n = Math.ceil((Date.parse(x.dueAt) - Date.now()) / 864e5); return { n: n, text: H.fmtDate(x.dueAt.slice(0, 10)) + (x.status === 'done' ? '' : n >= 0 ? ' · ' + n + ' gün kaldı' : ' · süresi ' + (-n) + ' gün önce doldu') }; }
  function duePill(x) { var d = due(x); return d && x.status !== 'done' ? H.pill(d.n < 7 ? 'bad' : 'warn', d.n >= 0 ? 'Yanıt için ' + d.n + ' gün' : 'Yanıt süresi geçti') : ''; }
  H.views.talepler = async function (main) {
    var d = await H.api('enquiries'), f = H.q().get('durum') || 'new', rows = d.enquiries.filter(function (x) { return f === 'all' || x.status === f; });
    var n = function (s) { return d.enquiries.filter(function (x) { return x.status === s; }).length; };
    // a member limited to some events gets only those events' table requests, without the site-wide link and export
    main.innerHTML = H.head({ title: 'Talepler', sub: H.me.scoped ? 'Erişiminiz olan etkinliklerin masa talepleri.' : 'Sitedeki Contact, Book, Community, Partnerships ve KVKK başvuru formlarından ve masa talebi sayfasından gelenler. Her talep CRM’de bir kişiye bağlanır; KVKK başvuruları yalnızca kayıtlı kişiye bağlanır, yeni kişi oluşturmaz.', acts: H.me.scoped ? '' : '<button class="btn" type="button" data-copy="/tables" data-copied="Masa talebi linki kopyalandı">' + H.ico('link') + 'Masa talebi linki</button><a class="btn" href="/api/hq/enquiries.csv' + (f !== 'all' ? '?status=' + f : '') + '">' + H.ico('down') + 'CSV (' + rows.length + ')</a>' }) +
      (d.email.connected ? '' : '<div style="margin-bottom:14px">' + H.note('', 'E-posta servisi bağlı değil: yeni talepler için bildirim e-postası gelmez, yalnızca burada görünür.') + '</div>') +
      '<div class="row" style="margin-bottom:14px">' + H.seg([['new', 'Yeni', n('new')], ['open', 'İlgileniliyor', n('open')], ['done', 'Kapandı', n('done')], ['all', 'Tümü', d.enquiries.length]], f, 'data-ef') + '</div>' +
      (rows.length ? '<div class="card flat"><div class="list">' + rows.map(function (x) {
        return '<div class="item click" data-open="' + x.id + '"><span class="av">' + H.initials(x.name) + '</span><div class="main"><div class="row"><span class="t">' + e(x.name) + '</span><span class="pill plain">' + e(x.kindLabel) + '</span>' + H.pill(ST[x.status][0], ST[x.status][1]) + duePill(x) + (x.table ? H.pill('ok', 'Masa onaylandı') : x.cancelled ? H.pill('bad', x.cancelled.was === 'confirmed' ? 'Masa iptal edildi' : 'Talep iptal edildi') : '') + '</div><span class="mute small">' + e(x.email) + (x.company ? ' · ' + e(x.company) : '') + ' · ' + H.fmtTime(x.createdAt) + '</span>' + (x.kind === 'table' ? '<span class="small"><b>' + (x.party || '?') + ' kişi</b> · ' + (x.pickLabel ? 'Plandan seçti: <b>' + e(x.pickLabel) + '</b>' + (x.table || x.status === 'done' ? '' : ' (beklemede)') : AREA[x.area || 'either']) + (x.eventTitle ? ' · ' + e(x.eventTitle) : '') + (x.preferredDates ? ' · ' + e(x.preferredDates) : '') + '</span>' : '') + (x.message ? '<span class="small trunc" style="max-width:640px">' + e(x.message) + '</span>' : '') + '</div><div class="acts"><button class="btn sm" type="button" data-open="' + x.id + '">Aç</button></div></div>';
      }).join('') + '</div></div>' : H.empty('mail', d.enquiries.length ? 'Bu durumda talep yok.' : 'Henüz talep yok.', d.enquiries.length ? '' : 'Sitedeki formlardan biri gönderildiğinde burada görünür.'));
    var ac = H.q().get('ac'), acx = ac && d.enquiries.filter(function (x) { return x.id === ac; })[0]; if (acx) setTimeout(function () { open(acx); }, 0);
    main.onclick = function (ev) {
      var b = ev.target.closest('[data-ef]'), o = ev.target.closest('[data-open]');
      if (b) H.go('view=talepler&durum=' + b.getAttribute('data-ef'));
      else if (o) open(d.enquiries.filter(function (x) { return x.id === o.getAttribute('data-open'); })[0]);
    };
    // Confirming a table: choose what is confirmed, read the exact message, then send. Nothing goes out before the last button.
    function confirmTable(x) {
      var tb = x.table, F = H.field, P = 'enquiries/' + x.id + '/confirm';
      var dr = H.drawer({ title: 'Masayı onayla · ' + x.name, body: '<form class="form" id="tf">' + F({ name: 'area', label: 'Onaylanan alan', type: 'select', value: tb ? tb.area : x.area === 'backstage' ? 'backstage' : 'standard', options: [['backstage', 'Backstage'], ['standard', 'Normal masa']] }) + F({ name: 'party', label: 'Kişi sayısı', type: 'number', value: tb ? tb.party : x.party || 1, attrs: ' min="1" max="200"' }) + '</form>' +
        (x.pickLabel && !tb ? '<div style="margin-top:14px">' + H.note('', 'Misafir plandan <b>' + e(x.pickLabel) + '</b> masasını seçti. Onayladığınızda rezervasyon bu masaya oturtulur; sonra masa planından taşıyabilirsiniz.') + '</div>' : '') + (tb ? '<div style="margin-top:14px">' + H.note('warn', 'Bu talep için onay mesajı ' + H.fmtTime(tb.at) + ' tarihinde gönderildi. Yeniden gönderirseniz misafir ikinci bir mesaj alır.') + '</div>' : '') +
        '<p class="eye" style="margin:18px 0 8px">Misafire gidecek mesaj</p><div class="card" id="tp" style="white-space:pre-wrap">…</div><div id="tc" style="margin-top:14px"></div><p class="msg bad" role="alert" id="tm" style="margin-top:12px"></p>',
        foot: '<button class="btn ghost" type="button" id="tb-back">Geri</button><button class="btn pri" type="button" id="tb-send" disabled>' + (tb ? 'Yeniden gönder' : 'Onayla ve gönder') + '</button>' });
      var form = dr.querySelector('#tf'), send = dr.querySelector('#tb-send'), msg = dr.querySelector('#tm'), seq = 0;
      var line = function (label, c) { return '<div class="item"><div class="main"><span class="t">' + label + '</span><span class="mute small">' + (c.on ? e(c.to) : e(c.why)) + '</span></div><div class="acts">' + H.pill(c.on ? 'ok' : 'plain', c.on ? 'Gidecek' : 'Gitmeyecek') + '</div></div>'; };
      async function preview() {
        var n = ++seq; send.disabled = true; msg.textContent = '';
        try {
          var p = (await H.api(P, 'POST', Object.assign(H.vals(form), { dryRun: true }))).preview; if (n !== seq) return;
          dr.querySelector('#tp').textContent = p.text;
          dr.querySelector('#tc').innerHTML = '<div class="card flat"><div class="list">' + line('E-posta', p.mail) + line('WhatsApp', p.wa) + '</div></div>';
          send.disabled = !(p.mail.on || p.wa.on); if (send.disabled) msg.textContent = 'Mesajı gönderecek bir kanal yok; talebi WhatsApp ya da e-posta düğmesiyle elle yanıtlayabilirsiniz.';
        } catch (err) { if (n === seq) msg.textContent = err.message; }
      }
      form.oninput = form.onchange = preview; form.onsubmit = function (ev) { ev.preventDefault(); };
      dr.querySelector('#tb-back').onclick = function () { open(x); };
      send.onclick = async function () {
        H.busy(send, 1, 'Gönderiliyor…'); msg.textContent = '';
        try { var r = await H.api(P, 'POST', Object.assign(H.vals(form), tb ? { again: true } : {})); H.closeLayer(); H.toast('Masa onaylandı, misafire ' + sentTo(r.enquiry.table) + ' ile bildirildi', 'ok'); H.render(); }
        catch (err) { msg.textContent = err.message; H.busy(send, 0); }
      };
      preview();
    }
    function sentTo(t) { return [t.mail.status === 'sent' ? 'e-posta' : '', t.wa.status === 'sent' ? 'WhatsApp' : ''].filter(Boolean).join(' + '); }
    function open(x) {
      var tb = x.table;
      var rows = [['Tür', x.kindLabel], ['Talep', x.requestLabel], ['Yasal yanıt süresi', due(x) ? due(x).text : ''], ['Kimlik no', x.idNo], ['Tebligat adresi', x.address], ['Etkinlik', x.eventTitle], ['Kişi sayısı', x.party], [x.deposit && x.deposit.kind === 'full' ? 'Masa ödemesi (tam)' : 'Depozito', x.deposit ? (x.deposit.status === 'paid' ? 'Ödendi' : x.deposit.status === 'refunded' ? 'İade edildi' : x.deposit.status) + ' · ' + x.deposit.amount + ' ' + (x.deposit.currency || '') + (x.deposit.orderNo ? ' · sipariş ' + x.deposit.orderNo : '') : ''], ['Plandan seçtiği masa', x.pickLabel ? x.pickLabel + (x.table ? (x.table.seated ? ' · onayla birlikte plana oturtuldu' : '') : x.status === 'done' ? ' · talep kapandı, masa serbest' : ' · onaylanana ya da talep kapanana kadar misafirlere dolu görünür') : ''], ['Alan', x.kind === 'table' && !x.pick ? AREA[x.area || 'either'] : ''], ['Masa onayı', tb ? AREA[tb.area] + ' · ' + tb.party + ' kişi · ' + H.fmtTime(tb.at) + (tb.by ? ' · ' + tb.by : '') + ' · ' + sentTo(tb) + ' ile bildirildi' : ''], ['Masa iptali', x.cancelled ? (x.cancelled.was === 'confirmed' ? 'Onaylı masa iptal edildi' : 'Talep iptal edildi') + ' · ' + H.fmtTime(x.cancelled.at) + (x.cancelled.by ? ' · ' + x.cancelled.by : '') : ''], ['Geldiği link', x.via === 'venue' ? 'Mekânın davet linki' + (x.invitedBy ? ' (' + x.invitedBy + ')' : '') : x.via === 'forward' ? 'Davet linki · ' + (x.forwardedByName || 'bir davetli') + ' iletti' : x.personal ? 'Kendi kişisel davet linki' : x.via === 'invite' ? 'Davet linki' : ''], ['Telefon', x.phone], ['E-posta', x.email], ['Şirket / mekân', x.company], ['Konu', x.topic || x.service], ['Şehir', x.city], ['Tarihler', x.preferredDates], ['Mekân', x.venue], ['Kapasite', x.capacity], ['Bütçe', x.budget], ['Sanatçı / yön', x.artist], ['Gönderildiği sayfa', x.path], ['Tarih', H.fmtTime(x.createdAt)], ['Duyuru izni', x.kind === 'community' ? (x.consent ? 'Verildi' : 'Yok') : '']].filter(function (r) { return r[1]; });
      var dr = H.drawer({ title: x.name, body: '<dl class="kv">' + rows.map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + e(r[1]) + '</dd>'; }).join('') + '</dl>' +
        (x.kind === 'kvkk' ? '<div style="margin-top:14px">' + H.note('info', 'KVKK başvurusu: en geç 30 gün içinde, ücretsiz ve yazılı (e-posta) yanıt verilmeli. Kimliği, bizde kayıtlı e-posta ya da telefondan doğrulamadan veri göndermeyin. ' + (x.contactId ? 'Kopya için kişi kartındaki <b>Veri dökümü</b>, silme için <b>Verilerini sil</b> düğmesini kullanın.' : 'Bu e-postayla kayıtlı bir CRM kişisi yok; başka e-posta veya telefonla kayıtlı olabilir, CRM’de arayın.') + ' Yanıtı verince talebi “Kapandı” yapın.') + '</div>' : '') + (x.message ? '<p class="eye" style="margin:18px 0 8px">Mesaj</p><div class="card" style="white-space:pre-wrap">' + e(x.message) + '</div>' : '') +
        '<form class="form" id="qf" style="margin-top:18px">' + (x.kind === 'table' && !H.me.readOnly ? '<p class="eye" style="grid-column:1/-1;margin-bottom:2px">Düzenle</p>' + H.field({ name: 'name', label: 'Kimin adına', value: x.name, required: 1, max: 120 }) + H.field({ name: 'party', label: 'Kişi sayısı', type: 'number', value: tb ? tb.party : x.party || 1, attrs: ' min="1" max="200" inputmode="numeric"' }) + H.field({ name: 'phone', label: 'Telefon', value: x.phone, max: 40, ph: '+90 532 123 45 67' }) + H.field({ name: 'email', label: 'E-posta', type: 'email', value: x.email, max: 200 }) + (x.eventId ? H.field({ name: 'pick', label: tb ? 'Masa (plandaki yeri)' : 'Seçtiği masa', type: 'select', value: x.pick || '', options: [['', 'Masa seçilmedi']].concat(x.pick ? [[x.pick, x.pickLabel || x.pick]] : []), hint: 'Planı olan mekânlarda masayı buradan değiştirebilirsiniz.' }) : '') + H.field({ name: 'area', label: 'Alan', type: 'select', value: tb ? tb.area : x.area || 'either', options: [['backstage', 'Backstage'], ['standard', 'Normal masa']].concat(tb ? [] : [['either', 'Fark etmez']]) }) : '') + H.field({ name: 'status', label: 'Durum', type: 'select', value: x.status, options: [['new', 'Yeni'], ['open', 'İlgileniliyor'], ['done', 'Kapandı']] }) + H.field({ name: 'note', label: 'İç not', type: 'textarea', rows: 3, value: x.note, full: 1 }) + '<p class="msg bad full" role="alert"></p></form>',
        foot: (x.kind === 'table' && !H.me.readOnly ? '<button class="btn" type="button" id="tb-ok">' + (tb ? 'Onayı yeniden gönder' : 'Masayı onayla') + '</button>' + (x.cancelled && !tb ? '<button class="btn" type="button" id="tb-restore">İptali geri al</button>' : '') + (tb || x.status !== 'done' ? '<button class="btn bad" type="button" id="tb-cancel">' + (tb ? 'Masayı iptal et' : 'Talebi iptal et') + '</button>' : '') : '') + (x.contactId && H.can('crm') ? '<button class="btn" type="button" data-nav="view=crm&kisi=' + x.contactId + '">Kişi kartı</button>' : '') + (x.phone ? '<a class="btn" target="_blank" rel="noopener" href="https://wa.me/' + e(String(x.phone).replace(/[^0-9]/g, '').replace(/^0(?=5)/, '90')) + '">WhatsApp</a>' : '') + '<a class="btn" href="mailto:' + e(x.email) + '">E-posta yaz</a><button class="btn pri" type="submit" form="qf">Kaydet</button>' });
      var tbBtn = dr.querySelector('#tb-ok'); if (tbBtn) tbBtn.onclick = function () { confirmTable(x); };
      // the tables of the event's plan, for the Masa field: taken ones say by whom they are held
      var pk = dr.querySelector('#f-pick'); if (pk) H.api('venue-links/plan?event=' + x.eventId).then(function (pd) {
        if (!pd.plan || !document.body.contains(pk)) { if (!pd.plan && pk) pk.closest('.f').hidden = true; return; }
        var mine = 'q-' + x.id;
        pk.innerHTML = '<option value="">Masa seçilmedi</option>' + pd.plan.shapes.filter(function (t) { return t.k === 'table'; }).sort(function (a, b) { return a.label.localeCompare(b.label, 'tr', { numeric: true }); }).map(function (t) {
          var others = (pd.assign[t.id] || []).filter(function (o) { return o.id !== mine; }).concat((pd.holds[t.id] || []).filter(function (o) { return o.id !== x.id; }));
          return '<option value="' + e(t.id) + '"' + (t.id === (x.pick || '') ? ' selected' : '') + '>' + e(t.label) + (others.length ? ' · dolu: ' + e(others.map(function (o) { return o.name; }).join(', ')) : '') + '</option>';
        }).join('');
      }).catch(function () {});
      var rBtn = dr.querySelector('#tb-restore'); if (rBtn) rBtn.onclick = async function () {
        H.busy(rBtn, 1); try { await H.api('enquiries/' + x.id + '/restore', 'POST', {}); H.closeLayer(); H.toast(x.name + ' · iptal geri alındı', 'ok'); H.render(); } catch (err) { H.toast(err.message, 'bad'); H.busy(rBtn, 0); }
      };
      var cBtn = dr.querySelector('#tb-cancel'); if (cBtn) cBtn.onclick = async function () {
        if (!(await H.cancelTable(x))) { open(x); return; }
        H.closeLayer(); H.render();
      };
      dr.querySelector('#qf').onsubmit = async function (ev) { ev.preventDefault(); var btn = dr.querySelector('button[type=submit]'); H.busy(btn, 1); try { await H.api('enquiries/' + x.id, 'PUT', H.vals(this)); H.closeLayer(); H.toast('Talep güncellendi', 'ok'); H.render(); } catch (err) { dr.querySelector('.msg').textContent = err.message; H.busy(btn, 0); } };
    }
  };
})();
