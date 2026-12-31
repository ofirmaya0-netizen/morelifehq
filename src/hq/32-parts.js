/* Shared parts used by more than one screen: applications, check-in, tasks, SEO editor. */
(function () {
  var H = HQ, e = H.esc; H.parts = {};

  /* ---------- WhatsApp teslim durumu ve kapı oranı (Başvurular, etkinlik Özeti, davet takibi) ---------- */
  // x: what a WhatsApp send left on the guest (wa, tableWa, namesWa…): Bird's first answer, then what WhatsApp reported (dlv).
  H.parts.waLine = function (x, label) {
    if (!x) return '';
    var tone = 'ok', say;
    if (x.status !== 'sent') { tone = 'bad'; say = 'gönderilemedi: ' + e(x.error || ''); }
    else if (x.dlv === 'failed') { tone = 'bad'; say = 'ulaşmadı: ' + e(x.dlvWhy || ''); }
    else if (x.dlv === 'read') say = 'okundu · ' + H.fmtTime(x.dlvAt || x.at);
    else if (x.dlv === 'delivered') say = 'ulaştı · ' + H.fmtTime(x.dlvAt || x.at);
    else { tone = 'dim'; say = 'gönderildi · ' + H.fmtTime(x.at) + (x.dlv === 'sent' ? ' · WhatsApp’a iletildi' : ''); }
    return '<span class="small" style="color:var(--' + tone + ')">' + label + ' ' + say + '</span>';
  };
  H.parts.waFailed = function (r) { return ['wa', 'tableWa', 'namesWa', 'guestsWa'].map(function (k) { return r[k]; }).concat(Object.keys(r.notices || {}).map(function (k) { return r.notices[k]; })).some(function (x) { return x && (x.status === 'failed' || x.dlv === 'failed'); }); };
  // the entry pass messages of a list of requests: sent, delivered, read, failed
  H.parts.waCounts = function (rs) {
    var o = { sent: 0, delivered: 0, read: 0, failed: 0 };
    rs.forEach(function (r) { var x = r.wa; if (!x) return; if (x.status === 'sent') o.sent++; if (x.status !== 'sent' || x.dlv === 'failed') { o.failed++; return; } if (x.dlv === 'read') { o.read++; o.delivered++; } else if (x.dlv === 'delivered') o.delivered++; });
    return o;
  };
  // Who is on the list by gender (from the CRM card); the people a guest brings without a name are counted apart.
  // The people a host brings count with the gender the host gave for them (plusPeople); older requests only have a number.
  H.parts.genders = function (rs) {
    var o = { kadin: 0, erkek: 0, diger: 0, yok: 0, extra: 0 }, put = function (g) { o[g === 'kadin' || g === 'erkek' || g === 'diger' ? g : 'yok'] += 1; };
    rs.forEach(function (r) { put(r.gender); var pp = r.plusPeople || []; pp.forEach(function (p) { put(p.gender); }); o.extra += Math.max(0, (r.guests || 1) - 1 - pp.length); });
    return o;
  };
  // Everyone expected at an event: the guest list, the tables' people and the tickets, then all of them against the capacity.
  // `c` is what the server counted (venue-links/notes): somebody who signed up for a table is in the table's number only.
  // '' when there is nothing besides the guest list (or the role cannot see tables); the caller then shows the list alone.
  H.parts.crowd = function (c, tables, capacity) {
    if (!c || !(c.tablePeople || c.tickets)) return '';
    var signed = (tables || []).reduce(function (n, t) { return n + (t.signed || 0); }, 0);
    var cell = function (cls, label, n, sub) { return '<div class="crowd-n ' + cls + '"><p class="eye">' + label + '</p><p class="num-t"><b>' + n + '</b>' + (sub ? '<span class="dim">' + sub + '</span>' : '') + '</p></div>'; };
    var bar = function (cls, n) { return n ? '<i class="' + cls + '" style="width:' + n * 100 / Math.max(capacity || 0, c.expected) + '%"></i>' : ''; };
    return '<div class="crowd"><div class="crowd-row">' + cell('g', 'Guestlist', c.list) + (c.tablePeople ? cell('m', 'Masa misafiri', c.tablePeople, c.tables + ' masa') : '') + (c.tickets ? cell('b', 'Bilet', c.tickets) : '') +
      cell('t', 'Toplam', c.expected, capacity ? '/ ' + capacity : '') + '</div>' +
      '<div class="crowd-bar" aria-hidden="true">' + bar('g', c.list) + bar('m', c.tablePeople) + bar('b', c.tickets) + '</div>' +
      (capacity && c.expected > capacity ? '<p class="small" style="color:var(--bad)">Kapasiteden ' + (c.expected - capacity) + ' kişi fazla.</p>' : '') +
      (signed ? '<p class="small mute">Masa misafirlerinden ' + signed + ' kişi adını bıraktı; onlar masada sayılır, guestlist’te tekrar sayılmaz.</p>' : '') + '</div>';
  };
  // The same for a card: how many are expected and what they are made of; `mix` is '' when there is only the guest list.
  H.parts.total = function (x) {
    var c = x.crowd, more = !!(c && (c.tablePeople || c.tickets));
    return { n: more ? c.expected : x.counts.approved, label: more ? 'toplam' : 'onaylı', mix: more ? [c.list + ' guestlist', c.tablePeople ? c.tablePeople + ' masa misafiri (' + c.tables + ' masa)' : '', c.tickets ? c.tickets + ' bilet' : ''].filter(Boolean).join(' · ') : '' };
  };
  H.parts.ratio = function (o, label) {
    var t = o.kadin + o.erkek + (o.diger || 0) + o.yok; if (!t) return '';
    var pc = function (n) { return Math.round(n * 1000 / t) / 10; }, known = o.kadin + o.erkek, kp = known ? Math.round(o.kadin * 100 / known) : 0;
    return '<div class="ratio"><div class="row between"><span class="eye">' + e(label || 'Kapı oranı') + '</span>' + (known ? '<span class="small"><b class="num-t">%' + kp + '</b> kadın · <b class="num-t">%' + (100 - kp) + '</b> erkek</span>' : '') + '</div>' +
      '<div class="ratio-bar" role="img" aria-label="' + o.kadin + ' kadın, ' + o.erkek + ' erkek, ' + (o.diger || 0) + ' diğer, ' + o.yok + ' bilinmiyor"><i class="k" style="width:' + pc(o.kadin) + '%"></i><i class="e" style="width:' + pc(o.erkek) + '%"></i><i class="d" style="width:' + pc(o.diger || 0) + '%"></i><i class="u" style="width:' + pc(o.yok) + '%"></i></div>' +
      '<p class="small mute">' + o.kadin + ' kadın · ' + o.erkek + ' erkek' + (o.diger ? ' · ' + o.diger + ' diğer' : '') + (o.yok ? ' · ' + o.yok + ' bilinmiyor' : '') + (o.extra ? ' · ayrıca ' + o.extra + ' isimsiz misafir' : '') + '</p></div>';
  };

  /* ---------- Başvurular ---------- */
  H.parts.apps = async function (root, eventId, start) {
    var st = { f: (start && start.f) || 'pending', q: '', g: '', sel: {} }, data;
    var F = [['pending', 'Beklemede'], ['approved', 'Onaylandı'], ['waitlist', 'Bekleme listesi'], ['rejected', 'Reddedildi'], ['cancelled', 'İptal'], ['checkedin', 'Giriş yaptı'], ['all', 'Tümü']];
    var inF = function (r, f) { return f === 'all' || (f === 'checkedin' ? !!r.checkedInAt : f === 'wafail' ? H.parts.waFailed(r) : r.status === f); };
    var inG = function (r) { return !st.g || (st.g === 'yok' ? ['kadin', 'erkek', 'diger'].indexOf(r.gender) < 0 : r.gender === st.g); };
    var first = true;
    // The event's tables (bought, confirmed requests, added by hand) sit next to the requests; roles that cannot see them get none.
    var tables = null, sums = null;
    async function load() { data = await H.api('rsvps/' + eventId); try { var vt = await H.api('venue-links/notes?event=' + eventId); tables = vt.tables; sums = vt.counts; } catch (err) { tables = null; sums = null; } draw(); if (!first) H.refreshBadge(); first = false; }
    function draw() {
      var ev = data.event, rs = data.rsvps, t = st.q.trim().toLocaleLowerCase('tr');
      var rows = rs.filter(function (r) { return inF(r, st.f) && inG(r) && (!t || (r.name + ' ' + r.email + ' ' + r.phone + (r.via === 'venue' ? ' mekân daveti ' + (r.invitedBy || '') : r.via === 'forward' ? ' iletildi ' + (r.forwardedByName || '') : '')).toLocaleLowerCase('tr').indexOf(t) > -1); });
      var ids = rows.filter(function (r) { return st.sel[r.id]; }).map(function (r) { return r.id; });
      var canNames = data.whatsapp.connected && data.whatsapp.guestNames, plusN = rs.filter(function (r) { return r.status === 'approved' && r.guests > 1 && r.phone; }).length;
      var canTable = data.email.connected || data.whatsapp.connected, nAppr = rs.filter(function (r) { return r.status === 'approved'; }).length;
      var crowd = H.parts.crowd(sums, tables, ev.capacity);
      root.innerHTML = '<div class="card" style="margin-bottom:16px">' + crowd + '<div class="row between">' + (crowd ? '' : '<div><p class="eye">Onaylanan misafir</p><p style="font-size:26px;font-weight:600" class="num-t">' + ev.counts.approved + (ev.capacity ? '<span class="dim" style="font-size:16px"> / ' + ev.capacity + '</span>' : '') + '</p></div>') +
        '<div class="row"><a class="btn sm" href="/api/hq/rsvps.csv?event=' + ev.id + (st.f !== 'all' ? '&status=' + st.f : '') + (t ? '&q=' + encodeURIComponent(st.q) : '') + '">' + H.ico('down') + 'CSV (' + rows.length + ')</a><button class="btn sm" type="button" data-nav="view=kapi&event=' + ev.id + '">' + H.ico('qr') + 'Kapı</button>' + (canTable && nAppr ? '<button class="btn sm" type="button" id="ap-table-all">' + H.ico('link') + 'Onaylılara masa linki gönder</button>' : '') + (data.whatsapp.connected && nAppr && H.me.role !== 'viewer' ? '<button class="btn sm" type="button" id="ap-notice-all">' + H.ico('chat') + 'Onaylılara duyuru gönder</button>' : '') + (canNames && plusN ? '<button class="btn sm" type="button" id="ap-names-all">' + H.ico('chat') + 'Misafiri olanlara isim sor (' + plusN + ')</button>' : '') +
        (ev.status === 'published' && ev.invite.enabled !== false ? '<button class="btn sm" type="button" data-copy="' + e(ev.inviteUrl) + '" data-copied="Davet linki kopyalandı">' + H.ico('copy') + 'Davet linki</button>' : '') + '</div></div>' + (ev.capacity && !crowd ? '<div style="margin-top:12px">' + H.meter(ev.counts.approved, ev.capacity) + '</div>' : '') +
        (function () { var appr = rs.filter(function (r) { return r.status === 'approved'; }), wc = H.parts.waCounts(appr), out = '';
          if (appr.length) out += '<div style="margin-top:14px">' + H.parts.ratio(H.parts.genders(appr), 'Onaylılarda kapı oranı') + '</div>';
          if (data.whatsapp.connected && (wc.sent || wc.failed)) out += '<div class="row between wa-sum"><span class="small"><span class="eye" style="margin-right:8px">Giriş kartı WhatsApp</span>' + wc.sent + ' gönderildi · <span style="color:var(--ok)">' + wc.delivered + ' ulaştı</span> · ' + wc.read + ' okundu' + (wc.failed ? ' · <span style="color:var(--bad)">' + wc.failed + ' ulaşmadı</span>' : '') + '</span><span class="row" style="gap:8px">' + (data.delivery && data.delivery.checkedAt ? '<span class="small dim">Son kontrol ' + H.ago(data.delivery.checkedAt) + '</span>' : '') + '<button class="btn sm ghost" type="button" id="ap-wa-sync">' + H.ico('refresh') + 'Durumları güncelle</button></span></div>';
          return out; })() + '</div>' +
        (ev.status !== 'published' ? H.note('warn', 'Etkinlik yayında değil; davet sayfası ve başvuru formu kapalı.') + '<div style="height:14px"></div>' : '') +
        '<div class="row" style="margin-bottom:14px">' + H.seg(F.map(function (x) { return [x[0], x[1], rs.filter(function (r) { return inF(r, x[0]); }).length]; }).concat(rs.some(H.parts.waFailed) || st.f === 'wafail' ? [['wafail', 'WhatsApp ulaşmadı', rs.filter(H.parts.waFailed).length]] : []).concat(tables ? [['tables', 'Masalar', tables.length]] : []), st.f, 'data-af') +
          '<label class="sr" for="ap-g">Cinsiyet</label><select id="ap-g" class="sel-sm">' + [['', 'Tüm cinsiyetler'], ['kadin', 'Kadın'], ['erkek', 'Erkek'], ['diger', 'Diğer'], ['yok', 'Bilinmiyor']].map(function (o) { return '<option value="' + o[0] + '"' + (st.g === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' + '<label class="search"><span class="sr">Ara</span>' + H.ico('search') + '<input type="search" id="ap-q" placeholder="İsim, e-posta veya telefon" value="' + e(st.q) + '"></label></div>' +
        (rows.length && st.f !== 'approved' && st.f !== 'checkedin' ? '<div class="row" style="margin-bottom:10px"><label class="check small"><input type="checkbox" id="ap-all"' + (ids.length && ids.length === rows.length ? ' checked' : '') + '><span>Listedekilerin tümünü seç</span></label>' + (ids.length ? '<button class="btn sm ok" type="button" id="ap-bulk">' + ids.length + ' başvuruyu onayla…</button>' : '') + '</div>' : '') +
        (rows.length ? '<div class="card flat"><div class="list">' + (function () { var under = {}, shown = {}; rows.forEach(function (r) { shown[r.id] = 1; }); rows.forEach(function (r) { if (r.plusOf && shown[r.plusOf]) (under[r.plusOf] = under[r.plusOf] || []).push(r); }); var out = []; rows.forEach(function (r) { if (r.plusOf && shown[r.plusOf]) return; out.push(r); (under[r.id] || []).forEach(function (p) { out.push(p); }); }); return out; })().map(function (r) {
          var tl = function (x, label) { return x ? '<span class="small" style="color:var(--' + (x.status === 'sent' ? 'ok' : 'bad') + ')">' + label + (x.status === 'sent' ? ' gönderildi: ' + H.fmtTime(x.at) : ' gönderilemedi: ' + e(x.error || '')) + '</span>' : ''; };
          var b = function (dec, label, cls) { return r.status === dec ? '' : '<button class="btn sm ' + cls + '" type="button" data-dec="' + dec + '" data-id="' + r.id + '">' + label + '</button>'; };
          return '<div class="item' + (r.plusOf && rows.some(function (h) { return h.id === r.plusOf; }) ? ' sub' : '') + '">' + (st.f !== 'approved' && st.f !== 'checkedin' ? '<input type="checkbox" data-sel="' + r.id + '"' + (st.sel[r.id] ? ' checked' : '') + ' aria-label="' + e(r.name) + ' seç">' : '') + '<span class="av' + (r.checkedInAt ? ' in' : '') + '">' + H.initials(r.name) + '</span><div class="main"><div class="row"><button class="t" type="button" data-open="' + r.id + '" style="background:none;border:0;padding:0;text-align:left">' + e(r.name) + '</button>' + (H.me.role !== 'viewer' ? '<button type="button" class="pill plain" data-plus="' + r.id + '" title="Yanında getirdiği kişi sayısını değiştir" style="cursor:pointer;border:1px dashed var(--line2)">+' + (r.guests - 1) + '</button>' : r.guests > 1 ? '<span class="pill plain">+' + (r.guests - 1) + '</span>' : '') + H.pill(r.checkedInAt ? 'checkedin' : r.status) + (r.listHidden ? '<span class="pill plain" title="Etkinlik sayfasındaki misafir listesinde görünmez">Listede gizli</span>' : '') + (r.via === 'forward' ? '<span class="pill plain" title="Başkasına gönderilen kişisel davet linkinden başvurdu">İletildi</span>' : '') + (r.via === 'venue' ? '<span class="pill plain" title="Mekânın kendi davet linkinden başvurdu">Mekân daveti' + (r.invitedBy ? ' · ' + e(r.invitedBy) : '') + '</span>' : '') + '</div>' +
            '<span class="mute small">' + [{ kadin: 'Kadın', erkek: 'Erkek', diger: 'Diğer' }[r.gender], H.age(r.birthDate) != null ? H.age(r.birthDate) + ' yaş' : ''].filter(Boolean).map(function (x) { return x + ' · '; }).join('') + e(r.email) + (r.phone ? ' · ' + e(r.phone) : '') + ' · ' + H.fmtTime(r.createdAt) + (r.utm && r.utm.campaign ? ' · kampanya: ' + e(r.utm.campaign) : '') + '</span>' + (function () { var by = r.referredBy && data.rsvps.find(function (x) { return x.id === r.referredBy; }), n = data.rsvps.filter(function (x) { return x.referredBy === r.id; }).length, o = [];
              if (r.via === 'club') o.push('Kulüp üyesi · dahil giriş hakkını kullandı');
              if (r.via === 'forward') o.push('İleten: ' + e(r.forwardedByName || '?') + ' (onun kişisel davet linkinden başvurdu)');
              if (r.plusOf) o.push('+1 · ' + e(r.plusOfName || '?') + ' ile geliyor · ayrı onaylanır, kendi QR kartını alır'); if (r.plus && r.plus.length) o.push((function () { var ps = data.rsvps.filter(function (x) { return x.plusOf === r.id; }), w = ps.filter(function (x) { return x.status === 'pending'; }).length; return ps.length + ' misafir getiriyor: ' + ps.map(function (x) { return e(x.name); }).join(', ') + (w ? ' · ' + w + ' tanesi onayınızı bekliyor' : ''); })());
              if (by) o.push('Getiren: ' + e(by.name)); if (n) o.push(n + ' kişi getirdi'); if (r.cancelledBy === 'guest') o.push('Misafir kendi iptal etti');
              if (r.offer && r.status === 'waitlist') o.push(r.offer.expired ? 'Yer teklifi süresi doldu' : 'Yer teklif edildi: ' + H.fmtTime(r.offer.at));
              return o.length ? '<span class="small" style="color:var(--info)">' + o.join(' · ') + '</span>' : ''; })() + (r.note ? '<span class="small">“' + e(r.note) + '”</span>' : '') + (r.mail ? '<span class="small" style="color:var(--' + (r.mail.status === 'sent' ? 'ok' : 'bad') + ')">' + (r.mail.status === 'sent' ? 'Kart e-postası gönderildi: ' + H.fmtTime(r.mail.at) : 'Kart e-postası gönderilemedi: ' + e(r.mail.error || '')) + '</span>' : '') + (H.parts.waLine(r.wa, 'Giriş kartı WhatsApp’ı')) + tl(r.tableMail, 'Masa linki e-postası') + H.parts.waLine(r.tableWa, 'Masa linki WhatsApp’ı') + H.parts.waLine(r.namesWa, 'Misafir isimleri sorusu') + Object.keys(r.notices || {}).map(function (k) { return H.parts.waLine(r.notices[k], 'Duyuru' + (r.notices[k].label ? ' (' + e(r.notices[k].label) + ')' : '') + ' WhatsApp’ı'); }).join('') + (r.guestNames ? '<span class="small">Misafirleri: ' + e(r.guestNames) + '</span>' : '') + (r.checkedInAt ? '<span class="small" style="color:var(--ok)">Giriş: ' + H.fmtTime(r.checkedInAt) + '</span>' : '') + '</div><div class="acts">' +
            (r.status === 'approved' ? '<a class="btn sm" href="/pass?t=' + e(r.passToken) + '" target="_blank" rel="noopener">' + H.ico('qr') + 'QR kartı</a><details class="more"><summary class="btn sm">Diğer işlemler</summary><div class="more-menu"><button class="btn sm" type="button" data-copy="/pass?t=' + e(r.passToken) + '" data-copied="Giriş kartı bağlantısı kopyalandı">' + H.ico('copy') + 'Kart linki</button>' + (data.whatsapp.connected && r.phone ? '<button class="btn sm" type="button" data-wa="' + r.id + '">' + (r.wa && r.wa.status === 'sent' ? 'WhatsApp: yeniden' : 'WhatsApp’tan gönder') + '</button>' : '') + (data.email.connected ? '<button class="btn sm" type="button" data-mail="' + r.id + '">' + (r.mail && r.mail.status === 'sent' ? 'Yeniden gönder' : 'E-postayla gönder') + '</button>' : '') + (canTable ? '<button class="btn sm" type="button" data-table="' + r.id + '">' + H.ico('link') + 'Masa linki gönder</button>' : '') + (canNames && r.guests > 1 && r.phone ? '<button class="btn sm" type="button" data-names="' + r.id + '">' + H.ico('chat') + (r.namesWa && r.namesWa.status === 'sent' ? 'İsimleri yeniden sor' : 'Misafir isimlerini sor') + '</button>' : '') + hideBtn(r) + b('cancelled', 'İptal et', 'ghost') + '</div></details>' : hideBtn(r)) +
            b('approved', 'Onayla', 'ok') + (r.status === 'pending' ? b('waitlist', 'Bekleme listesi', '') : '') + (r.status === 'approved' ? '' : b('rejected', 'Reddet', 'ghost')) + '</div></div>';
        }).join('') + '</div></div>' : H.empty('mail', rs.length ? 'Bu durumda başvuru yok.' : 'Henüz başvuru yok.', rs.length ? '' : 'Davet linkini paylaştığınızda başvurular burada görünür.')) +
        (st.f === 'approved' && rows.length && !data.email.connected ? '<p class="small dim" style="margin-top:12px">E-posta servisi bağlı değil: giriş kartı otomatik gönderilmez. “Kart linki” ile bağlantıyı kopyalayıp misafire iletin.</p>' : '');
      if (st.f === 'tables' && tables) {
        var old = root.querySelectorAll('.card.flat, .empty'), last = old[old.length - 1], wrap = document.createElement('div'); wrap.id = 'ap-tables'; wrap.innerHTML = H.parts.tableRows(tables, st.q);
        var bulk = root.querySelector('#ap-all'); if (bulk) bulk.closest('.row').remove();
        if (last) last.replaceWith(wrap); else root.appendChild(wrap);
        wrap.querySelectorAll('[data-ask]').forEach(function (b) { b.onclick = function () { H.parts.askDeposit(eventId, b.getAttribute('data-ask')); }; });
        root.querySelector('#ap-tables-edit').onclick = function () { H.parts.venueTables(eventId, data.event.title); var t = setInterval(async function () { if (document.querySelector('.drawer')) return; clearInterval(t); await load(); }, 600); };
      }
      var qi = root.querySelector('#ap-q'); if (st.focus) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); st.focus = 0; }
    }
    // Masa linki (/tables?e=…): seçilen kanaldan, onaylı misafirlere tek tek gönderilir; her sonuç misafirin satırına yazılır.
    async function tableSend(list) {
      var one = list.length === 1, waOk = data.whatsapp.connected && data.whatsapp.table, mailOk = data.email.connected, nPhone = list.filter(function (r) { return r.phone; }).length;
      var sentM = list.filter(function (r) { return r.tableMail && r.tableMail.status === 'sent'; }).length, sentW = list.filter(function (r) { return r.tableWa && r.tableWa.status === 'sent'; }).length;
      var opt = function (v, label, sub, off, on) { return '<label style="display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border:1px solid var(--line);border-radius:12px;cursor:' + (off ? 'default;opacity:.55' : 'pointer') + '"><input type="radio" name="ch" value="' + v + '"' + (off ? ' disabled' : '') + (on ? ' checked' : '') + ' style="width:16px;height:16px;min-height:0;margin:3px 0 0;flex:none;padding:0;accent-color:var(--acc)" onchange="document.getElementById(\'m-in\').value=this.value"><span style="display:flex;flex-direction:column;gap:2px"><b>' + label + '</b><span class="small mute">' + sub + '</span></span></label>'; };
      var v = await H.modal({ title: one ? list[0].name + ' · masa linki' : list.length + ' onaylı misafire masa linki', ok: 'Gönder',
        body: '<p class="mute" style="margin-bottom:14px">Misafire bu etkinliğin masa talebi sayfası gider: <span class="url">/tables?e=' + e(data.event.id) + '</span></p><input type="hidden" id="m-in" value="' + (mailOk ? 'mail' : waOk && nPhone ? 'wa' : '') + '">' +
          opt('mail', 'E-posta', mailOk ? (one ? e(list[0].email) : list.length + ' kişi') + (sentM ? ' · ' + (one ? 'daha önce gönderildi' : sentM + ' kişiye daha önce gönderildi') : '') : 'E-posta servisi bağlı değil.', !mailOk, mailOk) +
          opt('wa', 'WhatsApp', !data.whatsapp.connected ? 'WhatsApp bağlı değil.' : !data.whatsapp.table ? 'Masa linki şablonu Ayarlar’da tanımlı değil. Bird’de onaylı şablonun kimliklerini Ayarlar → WhatsApp’a girin.' : (one ? e(list[0].phone || 'Telefon yok') : nPhone + ' kişi (telefonu olanlar)') + ' · her gönderim ücretlidir' + (sentW ? ' · ' + (one ? 'daha önce gönderildi' : sentW + ' kişiye daha önce gönderildi') : ''), !waOk || !nPhone, !mailOk && waOk && nPhone) +
          (!one ? '<label class="check small"><input type="checkbox" id="m-chk" checked><span>Bu kanaldan daha önce gönderilenleri atla</span></label>' : '') });
      if (!v || !v.value) return;
      v = { ch: v.value, skip: v.checked };
      var key = v.ch === 'wa' ? 'tableWa' : 'tableMail', todo = list.filter(function (r) { return (v.ch !== 'wa' || r.phone) && !(v.skip && r[key] && r[key].status === 'sent'); }), okN = 0, bad = 0, last = '';
      if (!todo.length) { H.toast('Gönderilecek kimse yok', ''); return; }
      if (!one) H.toast(todo.length + ' misafire masa linki gönderiliyor…', '');
      for (var i = 0; i < todo.length; i++) {
        try { await H.api('rsvps/' + eventId + '/' + todo[i].id + '/send-table', 'POST', { channel: v.ch }); okN++; } catch (err) { bad++; last = err.message; }
      }
      H.toast(bad ? (one ? last : okN + ' gönderildi, ' + bad + ' gönderilemedi') : (one ? 'Masa linki gönderildi' : okN + ' misafire masa linki gönderildi'), bad ? 'bad' : 'ok');
      await load();
    }
    // Duyuru: Bird’de Meta onayı almış herhangi bir şablon, bu etkinliğin onaylı misafirlerine WhatsApp’tan tek tek gönderilir.
    // Şablon, Bird’deki sürüm sayfasının adresiyle (ya da Project ID ve Version ID ile) seçilir; değişkensiz olmalı ya da yalnızca name (ilk isim) içermelidir.
    async function noticeSend(list) {
      var nPhone = list.filter(function (r) { return r.phone; }).length, UU = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/ig;
      var v = await H.modal({ title: list.length + ' onaylı misafire duyuru', ok: 'WhatsApp’tan gönder',
        body: '<p class="mute" style="margin-bottom:12px">Bird’de Meta onayı almış bir şablon, ' + e(data.whatsapp.lineName || 'More Life') + ' hattından onaylı misafirlere gider (' + nPhone + ' kişi, telefonu olanlar). Her gönderim ücretlidir. Şablonda name dışında değişken olmamalıdır.</p>' +
          '<label class="small" for="m-in" style="display:block;margin-bottom:6px">Şablon: Bird’deki sürüm sayfasının adresi ya da Project ID ve Version ID</label><input id="m-in" type="text" autocomplete="off" placeholder="…/channelTemplate/PROJECT-ID/versions/VERSION-ID" style="width:100%;margin-bottom:12px">' +
          '<label class="check small"><input type="checkbox" id="m-chk" checked><span>Bu duyuruyu daha önce alanları atla</span></label>' +
          '<label class="check small" style="margin-top:8px"><input type="checkbox" id="m-name"><span>Şablonda name değişkeni var: herkese ilk ismiyle gitsin</span></label>' });
      if (!v) return;
      var ws = String(v.value || '').replace(/workspaces\/[0-9a-f-]{36}/ig, ''), ids = ws.match(UU) || [];
      if (ids.length < 2) { H.toast('Şablonun Project ID ve Version ID değerleri gerekli', 'bad'); return; }
      var pid = ids[0].toLowerCase(), ver = ids[1].toLowerCase(), got = function (r) { return r.notices && r.notices[pid] && r.notices[pid].status === 'sent'; };
      var todo = list.filter(function (r) { return r.phone && !(v.checked && got(r)); }), okN = 0, bad = 0, last = '';
      if (!todo.length) { H.toast('Gönderilecek kimse yok', ''); return; }
      if (!(await H.modal({ title: todo.length + ' kişiye gönderilsin mi?', text: 'Duyuru ' + todo.length + ' onaylı misafire WhatsApp’tan hemen gider; geri alınamaz.', ok: 'Gönder' }))) return;
      H.toast(todo.length + ' misafire duyuru gönderiliyor…', '');
      for (var i = 0; i < todo.length; i++) {
        try { await H.api('rsvps/' + eventId + '/' + todo[i].id + '/send-notice', 'POST', Object.assign({ projectId: pid, version: ver }, v.byName ? { vars: 'name' } : {})); okN++; } catch (err) { bad++; last = err.message; }
      }
      H.toast(bad ? okN + ' gönderildi, ' + bad + ' gönderilemedi' + (okN ? '' : ': ' + last) : okN + ' misafire duyuru gönderildi', bad ? 'bad' : 'ok');
      await load();
    }
    // Asks guests who bring people for their names, by WhatsApp. The wording shown is what the approved template says.
    async function namesSend(list) {
      var one = list.length === 1, sentN = list.filter(function (r) { return r.namesWa && r.namesWa.status === 'sent'; }).length;
      var v = await H.modal({ title: one ? list[0].name + ' · misafir isimlerini sor' : list.length + ' kişiye misafir isimlerini sor', ok: 'WhatsApp’tan gönder', body: '<p class="mute" style="margin-bottom:10px">' + (one ? 'Bu kişiye' : 'Yanında misafir getiren onaylı kişilere') + ' misafirlerinin ad soyadını soran mesaj gider. Cevaplar Gelen kutusu’na düşer; isimleri misafirin kartına siz yazarsınız. Her gönderim ücretlidir.</p><div class="card" style="white-space:pre-wrap;font-size:14px">' + e(data.whatsapp.guestNamesText || '') + '</div><p class="small dim" style="margin:8px 0 12px">Örnek isim ve sayıyla gösterilir.</p>' + (!one && sentN ? '<label class="check small"><input type="checkbox" id="m-chk" checked><span>Daha önce sorulanları atla (' + sentN + ')</span></label>' : '') });
      if (!v) return;
      var skip = !one && sentN && v.checked !== false, todo = list.filter(function (r) { return !(skip && r.namesWa && r.namesWa.status === 'sent'); }), okN = 0, bad = 0, last = '';
      if (!todo.length) { H.toast('Gönderilecek kimse yok', ''); return; }
      for (var i = 0; i < todo.length; i++) { try { await H.api('rsvps/' + eventId + '/' + todo[i].id + '/send-guest-names', 'POST', {}); okN++; } catch (err) { bad++; last = err.message; } }
      H.toast(bad ? (one ? last : okN + ' gönderildi, ' + bad + ' gönderilemedi') : (one ? 'Misafir isimleri soruldu' : okN + ' kişiye soruldu'), bad ? 'bad' : 'ok');
      await load();
    }
    // Keeps a guest off the public guest list, or puts them back. Only offered for guests who asked to be shown.
    function hideBtn(r) { return H.me.role !== 'viewer' && (r.showName || r.listHidden) ? '<button class="btn sm' + (r.listHidden ? '' : ' ghost') + '" type="button" data-hide="' + r.id + '">' + H.ico('eye') + (r.listHidden ? 'Listede göster' : 'Sayfadaki listeden gizle') + '</button>' : ''; }
    async function decide(id, dec, btn) {
      async function send(force) { await H.api('rsvps/' + eventId + '/' + id + '/decision', 'POST', { decision: dec, force: force }); }
      if (btn) H.busy(btn, 1, '…');
      try { await send(false); }
      catch (err) {
        if (err.data && err.data.overCapacity && await H.modal({ title: 'Kapasite aşılıyor', text: err.message + ' Yine de onaylansın mı?', ok: 'Yine de onayla' })) { try { await send(true); } catch (e2) { H.toast(e2.message, 'bad'); } }
        else if (!(err.data && err.data.overCapacity)) H.toast(err.message, 'bad');
      }
      await load();
    }
    root.onclick = async function (ev) {
      var a = ev.target.closest('[data-af]'), d = ev.target.closest('[data-dec]'), o = ev.target.closest('[data-open]');
      if (a) { st.f = a.getAttribute('data-af'); st.sel = {}; draw(); }
      else if (d) decide(d.getAttribute('data-id'), d.getAttribute('data-dec'), d);
      else if (ev.target.closest('#ap-wa-sync')) {
        // asks Bird now; the first call also queues messages sent before HQ followed deliveries
        var sb = ev.target.closest('#ap-wa-sync'); H.busy(sb, 1, 'Bird’e soruluyor…');
        try { var left = 1, n = 0, first = true, loops = 0; while (left && loops < 15) { var w = await H.api('rsvps/' + eventId + '/wa-status', 'POST', { seed: first }); first = false; left = w.left; n += w.checked; loops++; } H.toast(n ? n + ' mesajın durumu güncellendi' : 'Değişen bir şey yok', 'ok'); await load(); }
        catch (err) { H.busy(sb, 0); H.toast(err.message, 'bad'); }
      }
      else if (ev.target.closest('[data-wa]')) { var wb = ev.target.closest('[data-wa]'); H.busy(wb, 1, 'Gönderiliyor…'); try { await H.api('rsvps/' + eventId + '/' + wb.getAttribute('data-wa') + '/send-pass-wa', 'POST', {}); H.toast('Giriş kartı WhatsApp’tan gönderildi', 'ok'); } catch (err) { H.toast(err.message, 'bad'); } await load(); }
      else if (ev.target.closest('[data-mail]')) { var mb = ev.target.closest('[data-mail]'); H.busy(mb, 1, 'Gönderiliyor…'); try { await H.api('rsvps/' + eventId + '/' + mb.getAttribute('data-mail') + '/send-pass', 'POST', {}); H.toast('Giriş kartı e-postası gönderildi', 'ok'); } catch (err) { H.toast(err.message, 'bad'); } await load(); }
      else if (ev.target.closest('[data-table]')) { var tr = data.rsvps.filter(function (r) { return r.id === ev.target.closest('[data-table]').getAttribute('data-table'); })[0]; if (tr) await tableSend([tr]); }
      else if (ev.target.closest('[data-hide]')) { var hr = data.rsvps.filter(function (r) { return r.id === ev.target.closest('[data-hide]').getAttribute('data-hide'); })[0]; if (hr) { try { await H.api('rsvps/' + eventId + '/' + hr.id + '/list-hidden', 'PUT', { hidden: !hr.listHidden }); H.toast(hr.name + (hr.listHidden ? ' sayfadaki listede yeniden görünüyor' : ' sayfadaki listeden gizlendi'), 'ok'); await load(); } catch (err) { H.toast(err.message, 'bad'); } } }
      else if (ev.target.closest('[data-plus]')) { var pr = data.rsvps.filter(function (r) { return r.id === ev.target.closest('[data-plus]').getAttribute('data-plus'); })[0]; if (pr) detail(pr, true); }
      else if (ev.target.closest('[data-names]')) { var nr = data.rsvps.filter(function (r) { return r.id === ev.target.closest('[data-names]').getAttribute('data-names'); })[0]; if (nr) await namesSend([nr]); }
      else if (ev.target.closest('#ap-names-all')) await namesSend(data.rsvps.filter(function (r) { return r.status === 'approved' && r.guests > 1 && r.phone; }));
      else if (ev.target.closest('#ap-notice-all')) await noticeSend(data.rsvps.filter(function (r) { return r.status === 'approved'; }));
      else if (ev.target.closest('#ap-table-all')) await tableSend(data.rsvps.filter(function (r) { return r.status === 'approved'; }));
      else if (o) detail(data.rsvps.filter(function (r) { return r.id === o.getAttribute('data-open'); })[0]);
      else if (ev.target.closest('#ap-bulk')) {
        var ids = Object.keys(st.sel).filter(function (k) { return st.sel[k]; });
        try {
          var p = await H.api('rsvps/' + eventId + '/bulk', 'POST', { ids: ids, decision: 'approved', dryRun: true });
          var okd = await H.modal({ title: p.count + ' başvuru onaylanacak', body: '<dl class="kv"><dt>Etkilenen başvuru</dt><dd>' + p.count + '</dd><dt>Misafir sayısı (+1 dahil)</dt><dd>' + p.guests + '</dd><dt>' + (p.crowd.tablePeople || p.crowd.tickets ? 'Toplam misafir (masa ve bilet dahil)' : 'Onaylı misafir') + '</dt><dd>' + p.approvedNow + ' → <b>' + p.approvedAfter + '</b>' + (p.capacity ? ' / ' + p.capacity + ' kapasite' : ' (kapasite tanımlı değil)') + '</dd></dl>' + (p.over ? H.note('warn', 'Bu onay kapasiteyi <b>' + (p.approvedAfter - p.capacity) + '</b> kişi aşar.') : ''), ok: p.over ? 'Kapasiteyi aşarak onayla' : 'Onayla' });
          if (okd) { await H.api('rsvps/' + eventId + '/bulk', 'POST', { ids: ids, decision: 'approved', force: true }); st.sel = {}; H.toast(p.count + ' başvuru onaylandı', 'ok'); await load(); }
        } catch (err) { H.toast(err.message, 'bad'); }
      }
    };
    root.onchange = function (ev) {
      if (ev.target.id === 'ap-g') { st.g = ev.target.value; st.sel = {}; draw(); return; }
      var s = ev.target.closest('[data-sel]');
      if (s) { st.sel[s.getAttribute('data-sel')] = s.checked; draw(); }
      if (ev.target.id === 'ap-all') { root.querySelectorAll('[data-sel]').forEach(function (c) { st.sel[c.getAttribute('data-sel')] = ev.target.checked; }); draw(); }
    };
    var timer; root.oninput = function (ev) { if (ev.target.id === 'ap-q') { st.q = ev.target.value; clearTimeout(timer); timer = setTimeout(function () { st.focus = 1; draw(); }, 200); } };
    function detail(r, focusPlus) {
      var dw = H.drawer({ title: r.name, body: (H.me.role !== 'viewer' ? '<form class="form" id="gd-f" style="margin-bottom:18px">' + H.field({ name: 'name', label: 'Ad soyad', value: r.name, required: 1, max: 120, full: 1 }) + H.field({ name: 'email', label: 'E-posta', type: 'email', value: r.email, max: 200 }) + H.field({ name: 'phone', label: 'Telefon', value: r.phone, max: 40, ph: '+90 532 123 45 67' }) + '<div class="row between full"><p class="msg bad" role="alert" id="gd-m"></p><button class="btn sm pri" type="submit">Bilgileri kaydet</button></div></form>' : '') + '<dl class="kv"><dt>Durum</dt><dd>' + H.pill(r.checkedInAt ? 'checkedin' : r.status) + '</dd><dt>E-posta</dt><dd>' + e(r.email) + '</dd><dt>Telefon</dt><dd>' + e(r.phone || '—') + '</dd>' + (r.birthDate ? '<dt>Doğum tarihi</dt><dd>' + e(r.birthDate.split('-').reverse().join('.')) + ' · ' + H.age(r.birthDate) + ' yaş</dd>' : '') + (r.gender ? '<dt>Cinsiyet</dt><dd>' + ({ kadin: 'Kadın', erkek: 'Erkek', diger: 'Diğer' }[r.gender] || '—') + '</dd>' : '') + ((r.plusPeople || []).length ? '<dt>Getirdikleri</dt><dd>' + r.plusPeople.map(function (p) { return e(p.name) + ' <span class="dim">· ' + ({ kadin: 'Kadın', erkek: 'Erkek', diger: 'Diğer' }[p.gender] || '') + ' · ' + e(p.phone) + '</span>'; }).join('<br>') + '</dd>' : '') + '<dt>Sayfadaki liste</dt><dd>' + (r.listHidden ? 'Gizli (siz gizlediniz)' : r.showName ? 'Görünüyor' + (r.status === 'approved' ? '' : ' (onaylanınca)') : 'Görünmüyor (misafir adının gösterilmesini istemedi)') + '</dd><dt><label for="pl-in">Yanında getirdiği</label></dt><dd>' + (H.me.role !== 'viewer' ? '<div class="row" style="gap:6px"><button class="btn sm" type="button" id="pl-dn" aria-label="Bir azalt">−</button><input id="pl-in" type="number" min="0" max="50" inputmode="numeric" value="' + (r.guests - 1) + '" style="width:72px;text-align:center"><button class="btn sm" type="button" id="pl-up" aria-label="Bir artır">+</button><button class="btn sm pri" type="button" id="pl-save">Kaydet</button></div><span class="hint small dim" id="pl-h" aria-live="polite">Toplam ' + r.guests + ' kişi. Formdaki +1 sınırı sizi bağlamaz.</span>' + (r.status === 'approved' && r.phone && data.whatsapp.connected && data.whatsapp.guestsChanged ? '<label class="check small" style="margin-top:8px"><input type="checkbox" id="pl-tell"><span>Misafire WhatsApp’tan haber ver</span></label><details class="small mute" style="margin-top:4px"><summary style="cursor:pointer">Gidecek mesaj</summary><p style="white-space:pre-wrap;margin-top:6px">' + e(data.whatsapp.guestsChangedText || '') + '</p><p class="dim" style="margin-top:4px">Örnek isim ve sayıyla gösterilir. Her gönderim ücretlidir.</p></details>' : '') + (r.guestsWa ? '<span class="small" style="display:block;margin-top:6px;color:var(--' + (r.guestsWa.status === 'sent' ? 'ok' : 'bad') + ')">Değişiklik ' + (r.guestsWa.status === 'sent' ? 'bildirildi: ' + H.fmtTime(r.guestsWa.at) : 'bildirilemedi') + '</span>' : '') : (r.guests - 1) + ' kişi (toplam ' + r.guests + ')') + '</dd>' + (r.guests > 1 ? '<dt><label for="gn-in">Misafir isimleri</label></dt><dd><input id="gn-in" value="' + e(r.guestNames || '') + '" maxlength="400" placeholder="Ad Soyad, Ad Soyad" style="width:100%"><div class="row" style="margin-top:6px"><button class="btn sm pri" type="button" id="gn-save">Kaydet</button><span class="hint small dim" id="gn-h" aria-live="polite"></span></div></dd>' : '') + '<dt>Not</dt><dd>' + e(r.note || '—') + '</dd><dt>Başvuru</dt><dd>' + H.fmtTime(r.createdAt) + '</dd><dt>Karar</dt><dd>' + (H.fmtTime(r.decidedAt) || '—') + (r.decidedAt && r.decidedBy ? ' · ' + e(r.decidedBy) : '') + '</dd><dt>Giriş</dt><dd>' + (r.checkedInAt ? H.fmtTime(r.checkedInAt) + ' · ' + r.scanCount + ' okutma' + (r.checkedInBy ? ' · ' + e(r.checkedInBy) : '') : '—') + '</dd><dt>Geldiği yer</dt><dd>' + (r.via === 'invite' ? 'Davet linki' : 'Etkinlik sayfası') + '</dd><dt>Kampanya</dt><dd>' + (r.utm && r.utm.campaign ? e([r.utm.source, r.utm.medium, r.utm.campaign].join(' / ')) : 'Bilinmiyor') + '</dd>' +
        '<dt>Giriş kartı e-postası</dt><dd>' + (r.mail ? (r.mail.status === 'sent' ? 'Gönderildi · ' + H.fmtTime(r.mail.at) : 'Gönderilemedi · ' + e(r.mail.error || '')) : (data.email.connected ? 'Gönderilmedi' : 'Gönderilmedi (e-posta servisi bağlı değil)')) + '</dd></dl>',
        foot: (r.contactId && H.can('crm') ? '<button class="btn" type="button" data-nav="view=crm&kisi=' + r.contactId + '">Kişi kartını aç</button>' : '') + (r.status === 'approved' ? '<a class="btn pri" href="/pass?t=' + e(r.passToken) + '" target="_blank" rel="noopener">QR kartını aç</a>' : '') });
      var gf = dw.querySelector('#gd-f'); if (gf) gf.onsubmit = async function (ev) {
        ev.preventDefault(); var btn = gf.querySelector('button[type=submit]'), gm = dw.querySelector('#gd-m'); gm.textContent = ''; H.busy(btn, 1);
        try { var o = await H.api('rsvps/' + eventId + '/' + r.id + '/details', 'PUT', H.vals(gf)); H.toast(o.rsvp.name + ' · bilgiler güncellendi', 'ok'); await load(); var nr = data.rsvps.filter(function (y) { return y.id === r.id; })[0]; if (nr && document.body.contains(dw)) detail(nr); }
        catch (err) { gm.textContent = err.message; H.busy(btn, 0); }
      };
      var pi = dw.querySelector('#pl-in');
      if (pi) {
        var ph = dw.querySelector('#pl-h'), step = function (d) { pi.value = Math.max(0, Math.min(50, (parseInt(pi.value, 10) || 0) + d)); };
        dw.querySelector('#pl-dn').onclick = function () { step(-1); }; dw.querySelector('#pl-up').onclick = function () { step(1); };
        dw.querySelector('#pl-save').onclick = async function () {
          var n = parseInt(pi.value, 10), tell = dw.querySelector('#pl-tell'), send = function (force) { return H.api('rsvps/' + eventId + '/' + r.id + '/guests', 'PUT', { plus: n, force: force, notify: !!(tell && tell.checked) }); }, o;
          try { o = await send(false); } catch (err) {
            if (err.data && err.data.overCapacity && await H.modal({ title: 'Kapasite aşılıyor', text: err.message + ' Yine de kaydedilsin mi?', ok: 'Yine de kaydet' })) { try { o = await send(true); } catch (e2) { H.toast(e2.message, 'bad'); return; } }
            else { if (!(err.data && err.data.overCapacity)) ph.textContent = err.message; return; }
          }
          H.toast(r.name + ': +' + (o.rsvp.guests - 1) + (o.notified ? ' · misafire bildirildi' : '') + (o.notifyError ? ' · bildirilemedi: ' + o.notifyError : ''), o.notifyError ? 'bad' : 'ok'); await load(); var nr = data.rsvps.filter(function (x) { return x.id === r.id; })[0]; if (nr && document.body.contains(dw)) detail(nr);
        };
        if (focusPlus) setTimeout(function () { pi.focus(); pi.select(); }, 50);
      }
      var gi = dw.querySelector('#gn-in'); if (gi) dw.querySelector('#gn-save').onclick = async function () { var h = dw.querySelector('#gn-h'); try { var o = await H.api('rsvps/' + eventId + '/' + r.id + '/guest-names', 'PUT', { names: gi.value }); r.guestNames = o.rsvp.guestNames; h.textContent = 'Kaydedildi'; } catch (err) { h.textContent = err.message; } };
    }
    await load();
  };

  /* ---------- Check-in ---------- */
  H.parts.door = async function (root, eventId) {
    var d = await H.api('rsvps/' + eventId), list = d.rsvps.filter(function (x) { return x.status === 'approved'; }).concat(d.tickets || []), stop = null, tables = d.tables || [], tab = ''; // approved guests and bought tickets, one list
    root.innerHTML = '<div id="k-res" class="door" role="status" aria-live="assertive"><span class="st">Hazır</span><span class="ex">QR okutun ya da isim arayın</span></div>' +
      '<div class="row" style="margin:14px 0"><button class="btn pri lg" id="k-scan" type="button" style="flex:1">' + H.ico('qr') + 'QR tara</button><span class="pill plain" id="k-count" style="height:36px;font-size:14px"></span></div><video id="k-video" playsinline muted hidden></video><div id="k-cap" role="status"></div><div id="k-live"></div>' +
      '<label class="search" style="max-width:none;display:block;margin:14px 0"><span class="sr">İsim, e-posta veya telefon</span>' + H.ico('search') + '<input id="k-q" type="search" autocomplete="off" placeholder="İsim, e-posta veya telefon" style="min-height:52px;font-size:17px"></label><div id="k-tab" role="status"></div><div class="card flat"><div class="list" id="k-list"></div></div>';
    var res = root.querySelector('#k-res'), qEl = root.querySelector('#k-q');
    function draw() {
      var T = {}; tables.forEach(function (x) { T[x.tk] = x; }); var tkOf = function (x) { return x.tk || (x.tbl && x.tbl.key) || ''; }, tb = tab && T[tab], in1 = tb ? list.filter(function (x) { return tkOf(x) === tab; }) : [], n1 = in1.reduce(function (n, x) { return n + x.guests; }, 0);
      root.querySelector('#k-tab').innerHTML = tb ? '<div class="card" style="margin-bottom:14px"><div class="row between"><h3 class="h2">' + e([tb.label || 'Masa', tb.name].join(' · ')) + '</h3><button class="btn sm" type="button" id="k-notab">Tüm liste</button></div><p class="small mute" style="margin-top:6px">' + in1.reduce(function (n, x) { return n + (x.checkedInAt ? x.guests : 0); }, 0) + ' içeride · ' + n1 + ' kişinin bilgisi girildi · en fazla ' + tb.max + ' kişi. ' + (n1 >= tb.max ? 'Masa dolu, başka misafir eklenemez.' : 'Adı listede olmayan misafir, masanın QR’ını kendi telefonuyla okutup bilgisini girmeli.') + '</p></div>' : '';
      var nt = root.querySelector('#k-notab'); if (nt) nt.onclick = function () { tab = ''; draw(); };
      var t = qEl.value.trim().toLocaleLowerCase('tr'), rows = list.filter(function (x) { return (!tb || tkOf(x) === tab) && (!t || (x.name + ' ' + (x.email || '') + ' ' + (x.phone || '')).toLocaleLowerCase('tr').indexOf(t) > -1); }).slice(0, 80);
      root.querySelector('#k-list').innerHTML = rows.length ? rows.map(function (x) {
        return '<div class="item"><span class="av' + (x.checkedInAt ? ' in' : '') + '">' + H.initials(x.name) + '</span><div class="main"><span class="t">' + e(x.name) + '</span><span class="mute small">' + (x.addon ? 'Ek ürün · ' + e(x.ticket) : x.ticket ? 'Bilet · ' + e(x.ticket) : x.guests + ' kişi') + (T[tkOf(x)] ? ' · ' + e(T[tkOf(x)].label || 'Masa') : '') + (x.email ? ' · ' + e(x.email) : '') + (x.due ? ' · <b style="color:var(--warn)">Kapıda ' + H.money(x.due, x.currency) + ' alınacak</b>' : '') + '</span></div><div class="acts">' +
          (x.checkedInAt ? H.pill('checkedin', 'Giriş ' + H.fmtTime(x.checkedInAt)) + '<button class="btn sm ghost" type="button" data-undo="' + x.id + '">Geri al</button>' : '<button class="btn pri" type="button" data-in="' + x.id + '">Giriş yap</button>') + '</div></div>';
      }).join('') : '<div class="item"><span class="mute">' + (list.length ? 'Eşleşen onaylı misafir yok.' : 'Bu etkinlikte onaylı misafir yok.') + '</span></div>';
      root.querySelector('#k-count').textContent = list.filter(function (x) { return x.checkedInAt; }).reduce(function (n, x) { return n + x.guests; }, 0) + ' / ' + list.reduce(function (n, x) { return n + x.guests; }, 0) + ' içeride';
      // capacity warning: from 90 % of the event's capacity, the same line the venue portal uses
      var cap = d.event.capacity || 0, inN = list.filter(function (x) { return x.checkedInAt; }).reduce(function (n, x) { return n + x.guests; }, 0);
      root.querySelector('#k-cap').innerHTML = cap && inN >= cap * 0.9 ? '<div style="margin-bottom:14px">' + H.note(inN >= cap ? 'bad' : 'warn', inN >= cap ? '<b>Kapasite doldu:</b> içeride ' + inN + ' kişi, kapasite ' + cap + '.' : '<b>Kapasiteye yaklaşıldı:</b> içeride ' + inN + ' / ' + cap + ' kişi (%' + Math.round(inN / cap * 100) + ').') + '</div>' : '';
      live();
    }
    // The night at a glance: who is in by ticket type, and how fast the door is moving. Counted from the same list, refreshed every 20 s.
    function live() {
      var box = root.querySelector('#k-live'), ins = list.filter(function (x) { return x.checkedInAt; }); if (!ins.length) { box.innerHTML = ''; return; }
      var groups = {}, order = []; list.forEach(function (x) { var k = x.addon ? 'Ek ürün · ' + x.ticket : x.ticket || 'Davetli listesi', g = groups[k] || (order.push(k), groups[k] = { n: 0, i: 0 }), w = x.addon ? 1 : x.guests; g.n += w; if (x.checkedInAt) g.i += w; });
      var nowMs = Date.now(), slots = [], m15 = ins.filter(function (x) { return nowMs - Date.parse(x.checkedInAt) < 9e5; }).reduce(function (n, x) { return n + x.guests; }, 0);
      for (var i = 7; i >= 0; i--) { var a = nowMs - (i + 1) * 18e5, b = nowMs - i * 18e5; slots.push({ at: b, n: ins.filter(function (x) { var t = Date.parse(x.checkedInAt); return t > a && t <= b; }).reduce(function (n, x) { return n + x.guests; }, 0) }); }
      var top = Math.max.apply(null, slots.map(function (s) { return s.n; })) || 1, hm = function (ms) { return new Date(ms).toLocaleTimeString('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' }); };
      box.innerHTML = '<div class="grid g2" style="margin:0 0 14px"><div class="card"><h3 class="h2" style="margin-bottom:10px">Türe göre içeride</h3>' + order.map(function (k) { var g = groups[k]; return '<div style="margin-bottom:10px"><div class="row" style="justify-content:space-between"><span class="small">' + e(k) + '</span><span class="small num-t"><b>' + g.i + '</b> / ' + g.n + '</span></div><div class="meter"><i style="width:' + (g.n ? Math.round(g.i / g.n * 100) : 0) + '%"></i></div></div>'; }).join('') + '</div>' +
        '<div class="card"><h3 class="h2" style="margin-bottom:4px">Kapı temposu</h3><p class="small mute" style="margin-bottom:12px">Son 15 dakikada <b style="color:var(--ink)">' + m15 + '</b> kişi girdi</p><div class="k-bars" role="img" aria-label="Son dört saatte yarım saatlik girişler">' + slots.map(function (s) { return '<div><span class="small num-t">' + (s.n || '') + '</span><i style="height:' + Math.max(2, Math.round(s.n / top * 56)) + 'px"></i><span class="small mute">' + hm(s.at) + '</span></div>'; }).join('') + '</div></div></div>';
    }
    var beat = setInterval(async function () {
      if (!document.body.contains(root)) { clearInterval(beat); return; }
      if (document.visibilityState !== 'visible') return;
      try { var n = await H.api('rsvps/' + eventId); list = n.rsvps.filter(function (x) { return x.status === 'approved'; }).concat(n.tickets || []); tables = n.tables || []; draw(); } catch (err) {}
    }, 20000);
    var LBL = { ok: ['ok', 'Giriş onaylandı'], duplicate: ['duplicate', 'Daha önce kullanıldı'], invalid: ['bad', 'Geçersiz kart'], 'wrong-event': ['wrong', 'Başka etkinliğin kartı'], 'not-approved': ['bad', 'Onaylı değil'], undone: ['', 'Giriş geri alındı'] };
    function show(r) {
      if (r.result === 'table') { tab = r.table.tk; if (!tables.some(function (x) { return x.tk === tab; })) tables.push(r.table); qEl.value = ''; res.className = 'door wrong'; res.innerHTML = '<span class="st">' + e(r.table.label || 'Masa') + '</span><span class="who">' + e(r.table.name) + ' · ' + r.table.people + ' kişilik rezervasyon</span><span class="ex">Gelenleri aşağıdan tek tek içeri alın.</span>'; draw(); return; }
      var L = LBL[r.result] || ['bad', r.message]; res.className = 'door ' + L[0];
      res.innerHTML = '<span class="st">' + e(L[1]) + '</span>' + (r.rsvp ? '<span class="who">' + e(r.rsvp.name) + ' · ' + (r.rsvp.ticket ? e(r.rsvp.ticket) : r.rsvp.guests + ' kişi') + '</span>' : '') + (r.member ? '<span class="who">' + e(r.member.name) + ' · ' + r.member.nights + ' gece' + (r.member.priority ? ' · öncelikli' : '') + '</span>' : '') + '<span class="ex">' + e(r.result === 'duplicate' ? 'İlk giriş: ' + H.fmtTime(r.rsvp.checkedInAt) + ' · ' + r.rsvp.scanCount + '. okutma. Yeni giriş kaydedilmedi.' : r.result === 'ok' ? H.fmtTime(r.rsvp.checkedInAt) + (r.note ? ' · ' + r.note : '') : r.result === 'undone' ? '' : r.message) + '</span>';
      if (navigator.vibrate) navigator.vibrate(r.result === 'ok' ? 60 : [80, 60, 80]);
      if (r.rsvp && r.rsvp.eventId === eventId) { var hit = false; list = list.map(function (x) { if (x.id === r.rsvp.id) { hit = true; return r.rsvp; } return x; }); if (hit) draw(); }
    }
    async function check(data) { data.eventId = eventId; try { show(await H.api('checkin', 'POST', data)); } catch (err) { res.className = 'door bad'; res.innerHTML = '<span class="st">Kaydedilemedi</span><span class="ex">' + e(err.message) + '</span>'; } }
    qEl.oninput = draw; draw();
    root.querySelector('#k-list').onclick = function (ev) { var a = ev.target.closest('[data-in]'), u = ev.target.closest('[data-undo]'); if (a) check({ rsvpId: a.getAttribute('data-in') }); if (u) check({ rsvpId: u.getAttribute('data-undo'), undo: true }); };
    window.__hqCheck = function (text) { var m = /[?&]t=([A-Za-z0-9_-]+)/.exec(text); check({ token: m ? m[1] : String(text).trim() }); };
    var video = root.querySelector('#k-video'), btn = root.querySelector('#k-scan');
    btn.onclick = async function () {
      if (stop) { stop(); return; }
      try {
        var stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        video.srcObject = stream; video.hidden = false; await video.play(); btn.innerHTML = 'Taramayı durdur';
        var liveOn = true, last = '', lastAt = 0, det = ('BarcodeDetector' in window) ? new BarcodeDetector({ formats: ['qr_code'] }) : null, canvas = document.createElement('canvas');
        if (!det && !window.jsQR) await new Promise(function (ok, no) { var s = document.createElement('script'); s.src = '/js/vendor/jsQR.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
        stop = function () { liveOn = false; stream.getTracks().forEach(function (t) { t.stop(); }); video.hidden = true; btn.innerHTML = H.ico('qr') + 'QR tara'; stop = null; };
        (async function loop() {
          if (!liveOn) return; var text = '';
          try {
            if (det) { var c = await det.detect(video); if (c[0]) text = c[0].rawValue; }
            else if (video.videoWidth) { canvas.width = video.videoWidth; canvas.height = video.videoHeight; var g = canvas.getContext('2d', { willReadFrequently: true }); g.drawImage(video, 0, 0); var im = g.getImageData(0, 0, canvas.width, canvas.height), o = window.jsQR(im.data, im.width, im.height); if (o) text = o.data; }
          } catch (x) {}
          if (text && (text !== last || Date.now() - lastAt > 4000)) { last = text; lastAt = Date.now(); window.__hqCheck(text); }
          setTimeout(loop, 250);
        })();
      } catch (err) { res.className = 'door bad'; res.innerHTML = '<span class="st">Kamera açılamadı</span><span class="ex">Tarayıcıda kamera iznini kontrol edin. İsim arayarak giriş yapabilirsiniz.</span>'; }
    };
    return function () { if (stop) stop(); window.__hqCheck = null; };
  };

  /* ---------- Görevler ---------- */
  H.parts.tasks = async function (root, opt) {
    opt = opt || {}; var st = { f: opt.f || 'open' }, tasks, evs, by = {};
    async function load() { var r = await Promise.all([H.api('tasks'), H.api('events')]); tasks = r[0].tasks; evs = r[1].events; evs.forEach(function (x) { by[x.id] = x; }); draw(); }
    function draw() {
      var td = H.today(), mine = tasks.filter(function (t) { return !opt.eventId || t.eventId === opt.eventId; });
      var is = { open: function (t) { return t.status !== 'done'; }, overdue: function (t) { return t.status !== 'done' && t.due && t.due < td; }, done: function (t) { return t.status === 'done'; }, all: function () { return true; } };
      var rows = mine.filter(is[st.f]), F = H.field;
      root.innerHTML = '<form class="card" id="tf" style="margin-bottom:16px"><div class="form">' + F({ name: 'title', id: 't-title', label: 'Yeni görev', required: 1, full: 1, ph: 'Örn. Ses sistemi teyidi' }) +
        (opt.eventId ? '' : F({ name: 'eventId', id: 't-ev', label: 'Etkinlik', type: 'select', options: [['', 'Etkinlik yok']].concat(evs.filter(function (x) { return x.status !== 'archived'; }).map(function (x) { return [x.id, x.title]; })) })) +
        F({ name: 'assignee', id: 't-as', label: 'Sorumlu', ph: 'Ekipten bir isim', hint: 'Atama HQ erişimi vermez.' }) + F({ name: 'due', id: 't-due', label: 'Son tarih', type: 'date' }) + F({ name: 'priority', id: 't-pr', label: 'Öncelik', type: 'select', value: 'normal', options: [['high', 'Yüksek'], ['normal', 'Normal'], ['low', 'Düşük']] }) +
        '</div><div class="row" style="margin-top:14px"><button class="btn pri" type="submit">' + H.ico('plus') + 'Görev ekle</button><p class="msg bad" id="t-msg" role="alert"></p></div></form>' +
        '<div class="row" style="margin-bottom:14px">' + H.seg([['open', 'Açık', mine.filter(is.open).length], ['overdue', 'Geciken', mine.filter(is.overdue).length], ['done', 'Biten', mine.filter(is.done).length], ['all', 'Tümü', mine.length]], st.f, 'data-tf') + '</div>' +
        (rows.length ? '<div class="card flat"><div class="list">' + rows.map(function (t) {
          var late = t.status !== 'done' && t.due && t.due < td;
          return '<div class="item"><div class="main"><div class="row"><span class="t"' + (t.status === 'done' ? ' style="text-decoration:line-through;color:var(--dim)"' : '') + '>' + e(t.title) + '</span>' + (t.priority && t.priority !== 'normal' ? H.pill(t.priority, H.STATUS[t.priority] + ' öncelik') : '') + (late ? H.pill('bad', 'Gecikti') : '') + '</div><span class="mute small">' +
            [!opt.eventId && t.eventId && by[t.eventId] ? '<a href="/hq?view=etkinlik&id=' + t.eventId + '&tab=gorevler" data-nav="view=etkinlik&id=' + t.eventId + '&tab=gorevler">' + e(by[t.eventId].title) + '</a>' : '', t.assignee ? 'Sorumlu: ' + e(t.assignee) : 'Sorumlu yok', t.due ? 'Son tarih: ' + H.fmtDate(t.due) : ''].filter(Boolean).join(' · ') + '</span></div><div class="acts">' +
            '<label class="sr" for="ts-' + t.id + '">Durum</label><select id="ts-' + t.id + '" data-ts="' + t.id + '" style="width:auto;min-height:36px">' + ['todo', 'doing', 'done'].map(function (s) { return '<option value="' + s + '"' + (s === t.status ? ' selected' : '') + '>' + H.STATUS[s] + '</option>'; }).join('') + '</select><button class="btn sm ghost" type="button" data-del="' + t.id + '" aria-label="Görevi sil">Sil</button></div></div>';
        }).join('') + '</div></div>' : H.empty('task', 'Görev yok.', st.f === 'open' ? 'Yukarıdan ilk görevi ekleyin.' : ''));
    }
    root.onsubmit = async function (ev) {
      if (ev.target.id !== 'tf') return; ev.preventDefault(); var v = H.vals(ev.target), btn = ev.target.querySelector('button[type=submit]'); if (opt.eventId) v.eventId = opt.eventId;
      H.busy(btn, 1); try { await H.api('tasks', 'POST', v); await load(); H.toast('Görev eklendi', 'ok'); } catch (err) { H.busy(btn, 0); root.querySelector('#t-msg').textContent = err.message; }
    };
    root.onchange = async function (ev) { var s = ev.target.closest('[data-ts]'); if (s) { try { await H.api('tasks/' + s.getAttribute('data-ts'), 'PUT', { status: s.value }); await load(); } catch (err) { H.toast(err.message, 'bad'); } } };
    root.onclick = async function (ev) {
      var f = ev.target.closest('[data-tf]'), d = ev.target.closest('[data-del]');
      if (f) { st.f = f.getAttribute('data-tf'); draw(); }
      if (d && await H.modal({ title: 'Görev silinsin mi?', text: 'Bu işlem geri alınamaz.', ok: 'Sil', danger: 1 })) { try { await H.api('tasks/' + d.getAttribute('data-del'), 'DELETE', {}); await load(); } catch (err) { H.toast(err.message, 'bad'); } }
    };
    await load();
  };

  /* ---------- SEO editörü ---------- */
  // row: one entry from GET /api/hq/seo. save(seo) persists the draft. Returns HTML wiring inside root.
  H.parts.seoEditor = function (root, row, save, publishHint) {
    var s = row.seoInput || {}, df = row.defaults, F = H.field, host = row.url.replace(/^https:\/\//, '');
    root.innerHTML = '<div class="split"><form class="card" id="sf"><div class="form">' +
      F({ name: 'title', label: 'SEO başlığı', value: s.title, full: 1, ph: df.title, count: 60, hint: 'Boş bırakılırsa varsayılan kullanılır. Sayfadaki görünür başlıktan (H1: “' + row.h1 + '”) bağımsızdır.' }) +
      F({ name: 'description', label: 'Meta açıklaması', type: 'textarea', rows: 3, value: s.description, full: 1, ph: df.description, count: 160 }) +
      F({ name: 'canonical', label: 'Canonical URL', value: s.canonical, full: 1, ph: df.canonical, type: 'url' }) +
      F({ name: 'index', label: 'İndeksleme', type: 'select', value: s.index || 'default', full: 1, options: [['default', 'Varsayılan (' + (row.type === 'Etkinlik' && !row.listed ? 'özel/taslak: noindex' : 'indekslenir') + ')'], ['index', 'İndekslensin'], ['noindex', 'İndekslenmesin (noindex)']] }) +
      F({ name: 'ogTitle', label: 'Paylaşım başlığı', value: s.ogTitle, full: 1, ph: 'SEO başlığıyla aynı' }) + F({ name: 'ogDescription', label: 'Paylaşım açıklaması', type: 'textarea', rows: 2, value: s.ogDescription, full: 1, ph: 'Meta açıklamasıyla aynı' }) +
      '<div class="f full"><label for="sf-og">Paylaşım (Open Graph) görseli</label><input id="sf-og" type="file" accept="image/jpeg,image/png,image/webp"><span class="hint">' + (s.ogImageId ? 'Özel görsel yüklü.' : row.draft.ogImage ? 'Şu an varsayılan görsel kullanılıyor.' : 'Görsel yok. 1200×630 önerilir.') + (s.ogImageId ? ' <button class="btn sm ghost" type="button" id="sf-ogx">Özel görseli kaldır</button>' : '') + '</span></div>' +
      '</div><p class="msg bad" id="sf-msg" role="alert" style="margin-top:12px"></p><div class="savebar"><span class="small mute">' + e(publishHint || 'Kaydedilen değerler taslaktır; yayınlayınca sayfaya yazılır.') + '</span><button class="btn pri" type="submit">Taslağı kaydet</button></div></form>' +
      '<div class="stack"><div><p class="eye" style="margin-bottom:8px">Google arama sonucu (yaklaşık)</p><div class="serp"><div class="u" id="pv-u"></div><div class="t" id="pv-t"></div><div class="d" id="pv-d"></div></div><p class="small dim" style="margin-top:6px">Google başlığı ve açıklamayı aramaya göre değiştirebilir.</p></div>' +
      '<div><p class="eye" style="margin-bottom:8px">Sosyal paylaşım kartı (yaklaşık)</p><div class="og"><div class="im" id="pv-im"></div><div class="tx"><div class="h">' + e(host.split('/')[0]) + '</div><div class="t" id="pv-ot"></div><div class="d" id="pv-od"></div></div></div></div>' +
      '<div class="card"><p class="eye" style="margin-bottom:10px">Yayındaki sayfa şu an ne sunuyor</p><dl class="kv"><dt>URL</dt><dd class="url">' + e(row.url) + '</dd><dt>Görünür başlık (H1)</dt><dd>' + e(row.h1) + '</dd><dt>title</dt><dd>' + e(row.title) + src(row.from.title) + '</dd><dt>description</dt><dd>' + e(row.description) + src(row.from.description) + '</dd><dt>canonical</dt><dd class="url">' + e(row.canonical) + '</dd><dt>robots</dt><dd>' + (row.noindex ? 'noindex' : 'index, follow') + '</dd></dl>' +
      (row.jsonld ? '<p class="eye" style="margin:14px 0 8px">Yapılandırılmış veri (JSON-LD)</p><pre class="code">' + e(JSON.stringify(row.jsonld, null, 2)) + '</pre>' : '<p class="small dim" style="margin-top:12px">' + (row.type === 'Etkinlik' ? 'Bu etkinlik herkese açık ve yayında olmadığı için yapılandırılmış veri üretilmez.' : '') + '</p>') + '</div></div></div>';
    function src(f) { return '<span class="src' + (f === 'custom' ? ' c' : '') + '">' + (f === 'custom' ? 'özel' : 'varsayılan') + '</span>'; }
    var form = root.querySelector('#sf'), clearOg = false;
    function pv() {
      var v = H.vals(form), t = v.title || df.title, d = v.description || df.description, img = clearOg ? df.ogImage : row.draft.ogImage;
      root.querySelector('#pv-u').textContent = (v.canonical || df.canonical).replace(/^https:\/\//, '').replace(/\/$/, '').split('/').join(' › ');
      root.querySelector('#pv-t').innerHTML = e(t) + (v.title ? '' : src('default')); root.querySelector('#pv-d').innerHTML = e(d) + (v.description ? '' : src('default'));
      root.querySelector('#pv-ot').textContent = v.ogTitle || t; root.querySelector('#pv-od').textContent = v.ogDescription || d;
      root.querySelector('#pv-im').innerHTML = img ? '<img src="' + e(img.replace(/^https:\/\/[^/]+/, '')) + '" alt="">' : 'Paylaşım görseli yok';
    }
    form.oninput = pv; pv(); H.counters(form);
    var x = root.querySelector('#sf-ogx'); if (x) x.onclick = function () { clearOg = true; x.parentNode.firstChild.textContent = 'Özel görsel kaydedince kaldırılacak.'; x.remove(); pv(); };
    form.onsubmit = async function (ev) {
      ev.preventDefault(); var btn = form.querySelector('button[type=submit]'), msg = root.querySelector('#sf-msg'); msg.textContent = ''; H.busy(btn, 1);
      try { var v = H.vals(form), id = await H.upload(root.querySelector('#sf-og')); if (id) v.ogImageId = id; else if (clearOg) v.ogImageId = ''; await save(v); }
      catch (err) { msg.textContent = err.message; H.busy(btn, 0); }
    };
  };
})();
