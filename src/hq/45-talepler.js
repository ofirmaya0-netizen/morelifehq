/* Talepler: site formlarından gelenler */
(function () {
  var H = HQ, e = H.esc, AREA = { backstage: 'Backstage', standard: 'Normal masa', either: 'Fark etmez' }, ST = { 'new': ['warn', 'Yeni'], open: ['info', 'İlgileniliyor'], done: ['ok', 'Kapandı'] };
  // A KVKK application must be answered within 30 days (KVKK art. 13): the days left show on the list and in the request.
  function due(x) { if (x.kind !== 'kvkk' || !x.dueAt) return null; var n = Math.ceil((Date.parse(x.dueAt) - Date.now()) / 864e5); return { n: n, text: H.fmtDate(x.dueAt.slice(0, 10)) + (x.status === 'done' ? '' : n >= 0 ? ' · ' + n + ' gün kaldı' : ' · süresi ' + (-n) + ' gün önce doldu') }; }
  function duePill(x) { var d = due(x); return d && x.status !== 'done' ? H.pill(d.n < 7 ? 'bad' : 'warn', d.n >= 0 ? 'Yanıt için ' + d.n + ' gün' : 'Yanıt süresi geçti') : ''; }
  // HQ's answer waiting for the guest: a payment link, or another table suggested (lib/tableoffer.mjs)
  function offerOf(x) {
    var o = x.offer; if (!o || x.table || x.cancelled || (x.status === 'done')) return null;
    var paid = x.deposit && (x.deposit.status === 'partial' || x.deposit.status === 'paid'), late = Date.parse(o.until) <= Date.now();
    return o.declined ? { tone: 'bad', dead: true, text: o.suggested ? 'Öneriyi reddetti' : 'Misafir vazgeçti' } : paid ? { tone: 'info', text: 'Bir kısmı ödendi' } : late ? { tone: 'bad', late: true, text: 'Linkin süresi doldu' } : { tone: 'info', text: (o.suggested ? 'Öneriye yanıt' : 'Ödeme') + ' bekleniyor' };
  }
  H.offerPill = function (x) { var o = offerOf(x); return o ? H.pill(o.tone, o.text) : ''; };
  H.views.talepler = async function (main) {
    var d = await H.api('enquiries'), f = H.q().get('durum') || 'new', rows = d.enquiries.filter(function (x) { return f === 'all' || x.status === f; });
    var n = function (s) { return d.enquiries.filter(function (x) { return x.status === s; }).length; };
    // a member limited to some events gets only those events' table requests, without the site-wide link and export
    main.innerHTML = H.head({ title: 'Talepler', sub: H.me.scoped ? 'Erişiminiz olan etkinliklerin masa talepleri.' : 'Sitedeki Contact, Book, Community, Partnerships ve KVKK başvuru formlarından ve masa talebi sayfasından gelenler. Her talep CRM’de bir kişiye bağlanır; KVKK başvuruları yalnızca kayıtlı kişiye bağlanır, yeni kişi oluşturmaz.', acts: H.me.scoped ? '' : '<button class="btn" type="button" data-copy="/tables" data-copied="Masa talebi linki kopyalandı">' + H.ico('link') + 'Masa talebi linki</button><a class="btn" href="/api/hq/enquiries.csv' + (f !== 'all' ? '?status=' + f : '') + '">' + H.ico('down') + 'CSV (' + rows.length + ')</a>' }) +
      (d.email.connected ? '' : '<div style="margin-bottom:14px">' + H.note('', 'E-posta servisi bağlı değil: yeni talepler için bildirim e-postası gelmez, yalnızca burada görünür.') + '</div>') +
      '<div class="row" style="margin-bottom:14px">' + H.seg([['new', 'Yeni', n('new')], ['open', 'İlgileniliyor', n('open')], ['done', 'Kapandı', n('done')], ['all', 'Tümü', d.enquiries.length]], f, 'data-ef') + '</div>' +
      (rows.length ? '<div class="card flat"><div class="list">' + rows.map(function (x) {
        return '<div class="item click" data-open="' + x.id + '"><span class="av">' + H.initials(x.name) + '</span><div class="main"><div class="row"><span class="t">' + e(x.name) + '</span><span class="pill plain">' + e(x.kindLabel) + '</span>' + H.pill(ST[x.status][0], ST[x.status][1]) + duePill(x) + H.offerPill(x) + (x.table ? H.pill('ok', 'Masa onaylandı') : x.cancelled ? H.pill('bad', x.cancelled.was === 'confirmed' ? 'Masa iptal edildi' : 'Talep iptal edildi') : '') + '</div><span class="mute small">' + e(x.email) + (x.company ? ' · ' + e(x.company) : '') + ' · ' + H.fmtTime(x.createdAt) + '</span>' + (x.kind === 'table' ? '<span class="small"><b>' + (x.party || '?') + ' kişi</b> · ' + (x.pickLabel ? 'Plandan seçti: <b>' + e(x.pickLabel) + '</b>' + (x.table || x.status === 'done' ? '' : ' (beklemede)') : AREA[x.area || 'either']) + (x.eventTitle ? ' · ' + e(x.eventTitle) : '') + (x.preferredDates ? ' · ' + e(x.preferredDates) : '') + '</span>' : '') + (x.message ? '<span class="small trunc" style="max-width:640px">' + e(x.message) + '</span>' : '') + '</div><div class="acts"><button class="btn sm" type="button" data-open="' + x.id + '">Aç</button></div></div>';
      }).join('') + '</div></div>' : H.empty('mail', d.enquiries.length ? 'Bu durumda talep yok.' : 'Henüz talep yok.', d.enquiries.length ? '' : 'Sitedeki formlardan biri gönderildiğinde burada görünür.'));
    var ac = H.q().get('ac'), acx = ac && d.enquiries.filter(function (x) { return x.id === ac; })[0]; if (acx) { var u0 = H.q().get('onay'), u = new URLSearchParams(location.search); u.delete('ac'); u.delete('onay'); history.replaceState(history.state, '', location.pathname + '?' + u); setTimeout(function () { if (u0 && acx.kind === 'table' && !acx.table && !H.me.readOnly) confirmTable(acx); else open(acx); }, 0); } // opened once: a later refresh of the list does not open it again
    main.onclick = function (ev) {
      var b = ev.target.closest('[data-ef]'), o = ev.target.closest('[data-open]');
      if (b) H.go('view=talepler&durum=' + b.getAttribute('data-ef'));
      else if (o) open(d.enquiries.filter(function (x) { return x.id === o.getAttribute('data-open'); })[0]);
    };
    // Answering a table request: approve the table the guest picked (with a payment link when it costs something online) or
    // suggest another one. The exact message is shown first; nothing goes out before the last button.
    function confirmTable(x, other) {
      var tb = x.table, F = H.field, P = 'enquiries/' + x.id + '/confirm', of = offerOf(x), open1 = of && !of.dead, asked = x.asked || (x.pick ? { id: x.pick, label: x.pickLabel || x.pick } : null);
      var dr = H.drawer({ title: (other ? 'Başka masa öner · ' : open1 ? 'Linki yeniden gönder · ' : 'Masayı onayla · ') + x.name, body: '<form class="form" id="tf">' +
        (tb ? '' : '<div class="f" id="pk-w" style="grid-column:1/-1" hidden><label for="f-pick">Masa</label><select id="f-pick" name="pick"><option value="' + e(other ? '' : x.pick || '') + '">' + e(other ? 'Masa seçin' : x.pickLabel || 'Masa seçilmedi') + '</option></select><span class="hint">' + (asked ? 'Misafirin istediği: ' + e(asked.label) + (other ? '. Seçtiğiniz masa misafire öneri olarak gider.' : '. Başka bir masa seçerseniz misafire öneri olarak gider.') : 'Misafir plandan masa seçmedi; dilerseniz bir masa verin.') + '</span><div id="pk-plan" hidden></div></div>') +
        F({ name: 'area', label: 'Onaylanan alan', type: 'select', value: tb ? tb.area : x.offer ? x.offer.area : x.area === 'backstage' ? 'backstage' : 'standard', options: [['backstage', 'Backstage'], ['standard', 'Normal masa']] }) + F({ name: 'party', label: 'Kişi sayısı', type: 'number', value: tb ? tb.party : x.party || 1, attrs: ' min="1" max="200"' }) +
        (tb ? '' : F({ name: 'pay', label: 'Ödeme', type: 'select', value: 'link', options: [['link', 'Ödeme linki gönder'], ['none', 'Ödeme istemeden onayla']] }) + F({ name: 'hours', label: 'Link ne kadar geçerli', type: 'select', value: '24', options: [['24', '24 saat'], ['48', '48 saat'], ['0', 'Etkinliğe kadar']] })) + '</form>' +
        '<div id="tn"></div>' + (tb ? '<div style="margin-top:14px">' + H.note('warn', 'Bu talep için onay mesajı ' + H.fmtTime(tb.at) + ' tarihinde gönderildi. Yeniden gönderirseniz misafir ikinci bir mesaj alır.') + '</div>' : open1 ? '<div style="margin-top:14px">' + H.note('warn', 'Bu misafire ' + H.fmtTime(x.offer.at) + ' tarihinde link gönderildi. ' + (other ? 'Başka bir masa önerirseniz aynı link yeni masayı gösterir.' : 'Aynı masa için yeniden gönderirseniz ilk mesaj değil, hatırlatma mesajı gider; aynı link yeni süreyle geçerli olur.')) + '</div>' : '') +
        '<p class="eye" style="margin:18px 0 8px">Misafire gidecek mesaj</p><div class="card" id="tp" style="white-space:pre-wrap">…</div><div id="tc" style="margin-top:14px"></div><p class="msg bad" role="alert" id="tm" style="margin-top:12px"></p>',
        foot: '<button class="btn ghost" type="button" id="tb-back">Geri</button><button class="btn pri" type="button" id="tb-send" disabled>' + (tb ? 'Yeniden gönder' : 'Onayla ve gönder') + '</button>' });
      var form = dr.querySelector('#tf'), send = dr.querySelector('#tb-send'), msg = dr.querySelector('#tm'), seq = 0, shown = null;
      var field = function (n) { var el = form.elements[n]; return el && el.closest('.f'); };
      var line = function (label, c) { return '<div class="item"><div class="main"><span class="t">' + label + '</span><span class="mute small">' + (c.on ? e(c.to) : e(c.why)) + '</span></div><div class="acts">' + H.pill(c.on ? 'ok' : 'plain', c.on ? 'Gidecek' : 'Gitmeyecek') + '</div></div>'; };
      var wait = function (text) { dr.querySelector('#tp').textContent = text; dr.querySelector('#tn').innerHTML = dr.querySelector('#tc').innerHTML = ''; };
      async function preview() {
        var n = ++seq; send.disabled = true; msg.textContent = '';
        // suggesting: no table is chosen yet, so there is no message to show and nothing to send
        if (other && !form.elements.pick.value) { wait('Önereceğiniz masayı seçin; mesaj burada görünecek.'); return; }
        try {
          var p = (await H.api(P, 'POST', Object.assign(H.vals(form), { dryRun: true }))).preview; if (n !== seq) return; shown = p;
          if (!tb) { field('pay').hidden = !p.price; field('hours').hidden = !p.offer; }
          dr.querySelector('#tn').innerHTML = tb ? '' : '<div style="margin-top:14px">' + H.note('', p.offer ? (p.pays ? 'Misafire <b>' + e(H.money(p.price.amount, p.price.currency)) + '</b> için ödeme linki gider. Ödeme yapılınca masa kendiliğinden onaylanır ve plana oturur.' : 'Misafir öneriyi linkten kabul edince masa kendiliğinden onaylanır.') + ' O zamana kadar masa başkalarına dolu görünür; süre dolarsa haber verilir, kararı siz verirsiniz.' : 'Masa hemen onaylanır' + (p.price ? ', ödeme istenmez.' : '.')) + '</div>';
          dr.querySelector('#tp').textContent = p.text;
          dr.querySelector('#tc').innerHTML = '<div class="card flat"><div class="list">' + line('E-posta', p.mail) + line('WhatsApp', p.wa) + '</div></div>';
          if (!tb) send.textContent = !p.offer ? 'Onayla ve gönder' : p.remind ? 'Hatırlatmayı gönder' : (p.suggested ? 'Masayı öner' : 'Onayla, ödeme linkini gönder');
          var none = !(p.mail.on || p.wa.on); send.disabled = none && !p.offer;
          if (none) msg.textContent = p.offer ? 'Mesaj gönderecek bir kanal yok. Devam ederseniz linki kopyalayıp kendiniz iletebilirsiniz.' : 'Mesajı gönderecek bir kanal yok; talebi WhatsApp ya da e-posta düğmesiyle elle yanıtlayabilirsiniz.';
        } catch (err) { if (n === seq) { wait('Bu seçimle mesaj gönderilemez.'); msg.textContent = err.message; } } // never the message of the choice before
      }
      var paint = function () {}; // marks the chosen table on the floor plan, once that is drawn
      form.oninput = form.onchange = function () { paint(); preview(); }; form.onsubmit = function (ev) { ev.preventDefault(); };
      dr.querySelector('#tb-back').onclick = function () { open(x); };
      send.onclick = async function () {
        H.busy(send, 1, 'Gönderiliyor…'); msg.textContent = '';
        try {
          var r = await H.api(P, 'POST', Object.assign(H.vals(form), tb || open1 ? { again: true } : {})); H.closeLayer();
          if (r.offered) { var o = r.enquiry.offer, to = sentTo(o); H.toast(to ? (r.reminded ? 'Hatırlatma ' : o.suggested ? 'Masa önerisi ' : 'Ödeme linki ') + to + ' ile gönderildi' : 'Link hazır ama mesaj gitmedi. Talebi açıp linki kopyalayın.', to ? 'ok' : 'bad'); }
          else H.toast('Masa onaylandı, misafire ' + sentTo(r.enquiry.table) + ' ile bildirildi', 'ok');
          H.render();
        } catch (err) { msg.textContent = err.message; H.busy(send, 0); }
      };
      // the free tables of the plan, with their prices left to the preview; the guest's own pick first
      var pk = dr.querySelector('#f-pick'); if (pk && x.eventId) H.api('venue-links/plan?event=' + x.eventId).then(function (pd) {
        if (!document.body.contains(pk)) return;
        if (!pd.plan) { if (other) wait('Bu etkinliğin masa planı yok; başka masa önerilemez.'); return; }
        var free = pd.plan.shapes.filter(function (t) { return t.k === 'table' && (t.id === x.pick || !((pd.assign[t.id] || []).length || (pd.holds[t.id] || []).filter(function (h) { return h.id !== x.id; }).length)); }).sort(function (a, b) { return a.label.localeCompare(b.label, 'tr', { numeric: true }); });
        if (other) free = free.filter(function (t) { return t.id !== x.pick && !(asked && t.id === asked.id); }); // the guest's own table, or the one already suggested, is not another table
        pk.innerHTML = other ? '<option value="">' + (free.length ? 'Masa seçin' : 'Boş masa yok') + '</option>' + free.map(function (t) { return '<option value="' + e(t.id) + '">' + e(t.label) + '</option>'; }).join('') : (x.pick ? '' : '<option value="">Masa seçilmedi</option>') + free.map(function (t) { return '<option value="' + e(t.id) + '"' + (t.id === x.pick ? ' selected' : '') + '>' + e(t.label) + (asked && t.id === asked.id ? ' · misafirin istediği' : '') + '</option>'; }).join('');
        dr.querySelector('#pk-w').hidden = false;
        // the same choice on the floor plan: a click on a free table picks it, a taken one says whose it is
        var box = dr.querySelector('#pk-plan'), party = form.elements.party, seats = pd.limits || {}, can = {}; Array.prototype.forEach.call(pk.options, function (o) { if (o.value) can[o.value] = 1; });
        box.innerHTML = '<div class="fplan-wrap">' + H.planSvg(pd) + '</div><div class="row small mute" style="gap:14px;margin-top:10px"><span><i class="fp-key"></i>Boş</span><span><i class="fp-key sel"></i>Seçtiğiniz</span><span><i class="fp-key on"></i>Dolu</span><span><i class="fp-key hold"></i>Onay bekliyor</span><span>Soluk masa bu grup için küçük</span></div>';
        box.hidden = false; dr.classList.add('wide');
        paint = function () { box.querySelectorAll('.fp-table').forEach(function (g) { var id = g.getAttribute('data-t'), on = !!id && id === pk.value; g.classList.toggle('sel', on); g.classList.toggle('small-t', !!(can[id] && seats[id] && +party.value > seats[id])); g.setAttribute('aria-pressed', on); }); };
        box.querySelectorAll('.fp-table').forEach(function (g) {
          var id = g.getAttribute('data-t'); if (!can[id]) g.classList.add('no');
          var go = function () {
            if (can[id]) { if (pk.value !== id) { pk.value = id; paint(); preview(); } return; }
            var who = (pd.assign[id] || []).concat((pd.holds[id] || []).filter(function (h) { return h.id !== x.id; })), s = pd.plan.shapes.filter(function (t) { return t.id === id; })[0];
            H.toast(s.label + (who.length ? ' dolu: ' + who.map(function (o) { return o.name; }).join(', ') : asked && asked.id === id ? ' misafirin zaten istediği masa' : ' misafire zaten önerildi'), 'bad');
          };
          g.onclick = go; g.onkeydown = function (k) { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); go(); } };
        });
        paint();
      }).catch(function (err) { if (other) { wait('Masalar yüklenemedi.'); msg.textContent = err.message; } });
      preview();
    }
    function sentTo(t) { return [t.mail && t.mail.status === 'sent' ? 'e-posta' : '', t.wa && t.wa.status === 'sent' ? 'WhatsApp' : ''].filter(Boolean).join(' + '); }
    function open(x) {
      var tb = x.table;
      var rows = [['Tür', x.kindLabel], ['Talep', x.requestLabel], ['Yasal yanıt süresi', due(x) ? due(x).text : ''], ['Kimlik no', x.idNo], ['Tebligat adresi', x.address], ['Etkinlik', x.eventTitle], ['Kişi sayısı', x.party], [x.deposit && x.deposit.kind === 'full' ? 'Masa ödemesi (tam)' : 'Depozito', x.deposit ? (x.deposit.status === 'paid' ? 'Ödendi' : x.deposit.status === 'partial' ? 'Bir kısmı ödendi' : x.deposit.status === 'refunded' ? 'İade edildi' : x.deposit.status) + ' · ' + (x.split ? x.split.paid + '/' + x.split.n + ' pay · ' : '') + x.deposit.amount + (x.split ? ' / ' + x.split.total : '') + ' ' + (x.deposit.currency || '') + (x.deposit.orderNo ? ' · sipariş ' + x.deposit.orderNo : '') : ''], ['Paylar için süre', x.split && x.deposit.status === 'partial' ? H.fmtTime(x.split.until) + (Date.parse(x.split.until) <= Date.now() ? ' · süre doldu, masa siz karar verene kadar tutuluyor' : '') : ''], ['Plandan seçtiği masa', x.pickLabel ? x.pickLabel + (x.table ? (x.table.seated ? ' · onayla birlikte plana oturtuldu' : '') : x.status === 'done' ? ' · talep kapandı, masa serbest' : ' · onaylanana ya da talep kapanana kadar misafirlere dolu görünür') : ''], ['Alan', x.kind === 'table' && !x.pick ? AREA[x.area || 'either'] : ''], ['Masa onayı', tb ? AREA[tb.area] + ' · ' + tb.party + ' kişi · ' + H.fmtTime(tb.at) + (tb.by ? ' · ' + tb.by : '') + (sentTo(tb) ? ' · ' + sentTo(tb) + ' ile bildirildi' : ' · misafire mesaj gitmedi') : ''], ['Misafirin istediği masa', x.asked && x.asked.id !== x.pick ? x.asked.label : ''], ['Gönderilen link', x.offer && offerOf(x) ? (x.offer.suggested ? 'Masa önerisi' : 'Ödeme linki') + (x.offer.amount ? ' · ' + H.money(x.offer.amount, x.offer.currency) : '') + ' · ' + offerOf(x).text + (x.offer.declined ? ' (' + (x.offer.table || '') + ') · ' + H.fmtTime(x.offer.declined) : ' · son: ' + H.fmtTime(x.offer.until)) + (sentTo(x.offer) ? ' · ' + sentTo(x.offer) + ' ile gitti' : ' · mesaj gitmedi, linki kopyalayıp iletin') + (x.offer.reminded ? ' · ' + x.offer.reminded + ' kez hatırlatıldı' : '') : ''], ['Masa iptali', x.cancelled ? (x.cancelled.was === 'confirmed' ? 'Onaylı masa iptal edildi' : 'Talep iptal edildi') + ' · ' + H.fmtTime(x.cancelled.at) + (x.cancelled.by ? ' · ' + x.cancelled.by : '') + (x.cancelled.money ? ' · ' + (x.cancelled.money.back ? H.money(x.cancelled.money.back, x.cancelled.money.currency) + ' iade edildi' : H.money(x.cancelled.money.paid, x.cancelled.money.currency) + ' iade edilmedi') : '') : ''], ['Geldiği link', x.via === 'venue' ? 'Mekânın davet linki' + (x.invitedBy ? ' (' + x.invitedBy + ')' : '') : x.via === 'forward' ? 'Davet linki · ' + (x.forwardedByName || 'bir davetli') + ' iletti' : x.personal ? 'Kendi kişisel davet linki' : x.via === 'invite' ? 'Davet linki' : ''], ['Telefon', x.phone], ['E-posta', x.email], ['Şirket / mekân', x.company], ['Konu', x.topic || x.service], ['Şehir', x.city], ['Tarihler', x.preferredDates], ['Mekân', x.venue], ['Kapasite', x.capacity], ['Bütçe', x.budget], ['Sanatçı / yön', x.artist], ['Gönderildiği sayfa', x.path], ['Tarih', H.fmtTime(x.createdAt)], ['Duyuru izni', x.kind === 'community' ? (x.consent ? 'Verildi' : 'Yok') : '']].filter(function (r) { return r[1]; });
      var dr = H.drawer({ title: x.name, body: '<dl class="kv">' + rows.map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + e(r[1]) + '</dd>'; }).join('') + '</dl>' +
        (x.kind === 'kvkk' ? '<div style="margin-top:14px">' + H.note('info', 'KVKK başvurusu: en geç 30 gün içinde, ücretsiz ve yazılı (e-posta) yanıt verilmeli. Kimliği, bizde kayıtlı e-posta ya da telefondan doğrulamadan veri göndermeyin. ' + (x.contactId ? 'Kopya için kişi kartındaki <b>Veri dökümü</b>, silme için <b>Verilerini sil</b> düğmesini kullanın.' : 'Bu e-postayla kayıtlı bir CRM kişisi yok; başka e-posta veya telefonla kayıtlı olabilir, CRM’de arayın.') + ' Yanıtı verince talebi “Kapandı” yapın.') + '</div>' : '') + (x.message ? '<p class="eye" style="margin:18px 0 8px">Mesaj</p><div class="card" style="white-space:pre-wrap">' + e(x.message) + '</div>' : '') +
        (x.split && x.deposit.status === 'partial' ? '<div class="row" style="margin-top:14px;gap:8px"><button class="btn sm" type="button" data-copy="' + e(location.origin + '/split?t=' + x.split.key) + '" data-copied="Ödeme linki kopyalandı">' + H.ico('copy') + 'Ödeme linki</button>' + (H.me.readOnly ? '' : '<button class="btn sm" type="button" id="sp-ext">Süreyi 24 saat uzat</button>') + '</div>' : '') +
        (offerOf(x) && !offerOf(x).dead && !(x.split && x.deposit) ? '<div class="row" style="margin-top:14px;gap:8px"><button class="btn sm" type="button" data-copy="' + e(location.origin + '/table-offer?t=' + x.offer.token) + '" data-copied="Link kopyalandı">' + H.ico('copy') + (x.offer.amount ? 'Ödeme linkini kopyala' : 'Öneri linkini kopyala') + '</button></div>' : '') +
        '<form class="form" id="qf" style="margin-top:18px">' + (x.kind === 'table' && !H.me.readOnly ? '<p class="eye" style="grid-column:1/-1;margin-bottom:2px">Düzenle</p>' + H.field({ name: 'name', label: 'Kimin adına', value: x.name, required: 1, max: 120 }) + H.field({ name: 'party', label: 'Kişi sayısı', type: 'number', value: tb ? tb.party : x.party || 1, attrs: ' min="1" max="200" inputmode="numeric"' }) + H.field({ name: 'phone', label: 'Telefon', value: x.phone, max: 40, ph: '+90 532 123 45 67' }) + H.field({ name: 'email', label: 'E-posta', type: 'email', value: x.email, max: 200 }) + (x.eventId ? H.field({ name: 'pick', label: tb ? 'Masa (plandaki yeri)' : 'Seçtiği masa', type: 'select', value: x.pick || '', options: [['', 'Masa seçilmedi']].concat(x.pick ? [[x.pick, x.pickLabel || x.pick]] : []), hint: 'Planı olan mekânlarda masayı buradan değiştirebilirsiniz.' }) : '') + H.field({ name: 'area', label: 'Alan', type: 'select', value: tb ? tb.area : x.area || 'either', options: [['backstage', 'Backstage'], ['standard', 'Normal masa']].concat(tb ? [] : [['either', 'Fark etmez']]) }) : '') + H.field({ name: 'status', label: 'Durum', type: 'select', value: x.status, options: [['new', 'Yeni'], ['open', 'İlgileniliyor'], ['done', 'Kapandı']] }) + H.field({ name: 'note', label: 'İç not', type: 'textarea', rows: 3, value: x.note, full: 1 }) + '<p class="msg bad full" role="alert"></p></form>',
        foot: (x.kind === 'table' && !H.me.readOnly ? '<button class="btn" type="button" id="tb-ok">' + (tb ? 'Onayı yeniden gönder' : offerOf(x) && !offerOf(x).dead ? 'Linki yeniden gönder' : 'Masayı onayla') + '</button>' + (!tb && x.eventId ? '<button class="btn" type="button" id="tb-other">Başka masa öner</button>' : '') + (x.cancelled && !tb ? '<button class="btn" type="button" id="tb-restore">İptali geri al</button>' : '') + (tb || x.status !== 'done' ? '<button class="btn bad" type="button" id="tb-cancel">' + (tb ? 'Masayı iptal et' : 'Talebi iptal et') + '</button>' : '') : '') + (x.contactId && H.can('crm') ? '<button class="btn" type="button" data-nav="view=crm&kisi=' + x.contactId + '">Kişi kartı</button>' : '') + (x.phone ? '<a class="btn" target="_blank" rel="noopener" href="https://wa.me/' + e(String(x.phone).replace(/[^0-9]/g, '').replace(/^0(?=5)/, '90')) + '">WhatsApp</a>' : '') + (x.email ? '<a class="btn" href="mailto:' + e(x.email) + '">E-posta yaz</a>' : '') + '<button class="btn pri" type="submit" form="qf">Kaydet</button>' });
      var tbBtn = dr.querySelector('#tb-ok'); if (tbBtn) tbBtn.onclick = function () { confirmTable(x); };
      var oBtn = dr.querySelector('#tb-other'); if (oBtn) oBtn.onclick = function () { confirmTable(x, true); };
      // the tables of the event's plan, for the Masa field: taken ones say by whom they are held
      var pk = dr.querySelector('#f-pick'); if (pk) H.api('venue-links/plan?event=' + x.eventId).then(function (pd) {
        if (!pd.plan || !document.body.contains(pk)) { if (!pd.plan && pk) pk.closest('.f').hidden = true; return; }
        var mine = 'q-' + x.id;
        pk.innerHTML = '<option value="">Masa seçilmedi</option>' + pd.plan.shapes.filter(function (t) { return t.k === 'table'; }).sort(function (a, b) { return a.label.localeCompare(b.label, 'tr', { numeric: true }); }).map(function (t) {
          var others = (pd.assign[t.id] || []).filter(function (o) { return o.id !== mine; }).concat((pd.holds[t.id] || []).filter(function (o) { return o.id !== x.id; }));
          return '<option value="' + e(t.id) + '"' + (t.id === (x.pick || '') ? ' selected' : '') + '>' + e(t.label) + (others.length ? ' · dolu: ' + e(others.map(function (o) { return o.name; }).join(', ')) : '') + '</option>';
        }).join('');
      }).catch(function () {});
      var xBtn = dr.querySelector('#sp-ext'); if (xBtn) xBtn.onclick = async function () { H.busy(xBtn, 1); try { await H.api('enquiries/' + x.id + '/split-extend', 'POST', {}); H.closeLayer(); H.toast('Süre 24 saat uzatıldı', 'ok'); H.render(); } catch (err) { H.toast(err.message, 'bad'); H.busy(xBtn, 0); } };
      var rBtn = dr.querySelector('#tb-restore'); if (rBtn) rBtn.onclick = async function () {
        H.busy(rBtn, 1); try { await H.api('enquiries/' + x.id + '/restore', 'POST', {}); H.closeLayer(); H.toast(x.name + ' · iptal geri alındı', 'ok'); H.render(); } catch (err) { H.toast(err.message, 'bad'); H.busy(rBtn, 0); }
      };
      var cBtn = dr.querySelector('#tb-cancel'); if (cBtn) cBtn.onclick = async function () {
        if (!(await H.cancelTable(x))) { open(x); return; }
        H.closeLayer(); H.render();
      };
      dr.querySelector('#qf').onsubmit = async function (ev) { ev.preventDefault(); var btn = dr.querySelector('button[type=submit]'); H.busy(btn, 1); try { var sv = await H.api('enquiries/' + x.id, 'PUT', H.vals(this)); H.closeLayer(); H.toast(sv.offerClosed ? 'Masa değişti, gönderilmiş link kapandı. Yeni masa için yeniden onaylayın.' : 'Talep güncellendi', 'ok'); H.render(); } catch (err) { dr.querySelector('.msg').textContent = err.message; H.busy(btn, 0); } };
    }
  };
})();
