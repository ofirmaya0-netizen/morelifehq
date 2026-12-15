/* CRM */
(function () {
  var H = HQ, e = H.esc;
  var FIELDS = [['name', 'Ad soyad', 'text'], ['email', 'E-posta', 'email'], ['phone', 'Telefon', 'tel'], ['instagram', 'Instagram', 'text'], ['company', 'Şirket / mekân', 'text'], ['source', 'Kaynak', 'text'], ['tags', 'Etiketler', 'text']];
  var GUESS = { name: ['name', 'isim', 'ad', 'ad soyad', 'full name', 'adsoyad', 'ad-soyad'], email: ['email', 'e-posta', 'eposta', 'e-mail', 'mail'], phone: ['phone', 'telefon', 'tel', 'gsm', 'cep'], instagram: ['instagram', 'ig'], company: ['company', 'şirket', 'sirket', 'mekan', 'mekân', 'firma'], source: ['source', 'kaynak'], tags: ['tags', 'etiket', 'etiketler'], notes: ['notes', 'not', 'notlar'] };
  H.crmTabs = function (cur) { return '<div class="tabs" role="tablist">' + [['kisiler', 'Kişiler', 'view=crm'], ['kitleler', 'Kitleler', 'view=crm&tab=kitleler']].map(function (t) { return '<button type="button" role="tab" aria-selected="' + (t[0] === cur) + '" data-nav="' + t[2] + '">' + t[1] + '</button>'; }).join('') + '</div>'; };
  function parseCsv(text) {
  var rows = [], row = [], cur = '', inq = false, sep = (text.split('\n')[0].split(';').length > text.split('\n')[0].split(',').length) ? ';' : ',';
  text = text.replace(/^\uFEFF/, '');
  for (var i = 0; i < text.length; i++) {
    var c = text[i];
    if (inq) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') inq = false; else cur += c; }
    else if (c === '"') inq = true;
    else if (c === sep) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(function (x) { return x.trim(); })) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some(function (x) { return x.trim(); })) rows.push(row);
  return rows;
}
  H.views.crm = async function (main) {
    if (H.q().get('tab') === 'kitleler') return H.audiences(main);
    // The list comes one page at a time; search and the tag filter run on the server, so the screen stays quick however large the CRM gets.
    var PAGE = 100, st = { q: H.q().get('ara') || '', tags: (H.q().get('etiket') || '').split(',').filter(Boolean), open: false, tq: '' }, d = { contacts: [], matched: 0, total: 0, next: null, tags: [] }, seq = 0;
    function tagQs() { return st.tags.map(function (x) { return '&tag=' + encodeURIComponent(x); }).join(''); }
    async function load(more, focus) {
      var n = ++seq, r = await H.api('contacts?limit=' + PAGE + '&offset=' + (more ? d.next : 0) + (st.q.trim() ? '&q=' + encodeURIComponent(st.q.trim()) : '') + tagQs());
      if (n !== seq) return; // a newer search has started
      r.contacts = more ? d.contacts.concat(r.contacts) : r.contacts; d = r; draw(focus);
    }
    function draw(focus) {
      var r = d.contacts, qs = (st.q.trim() ? '&q=' + encodeURIComponent(st.q.trim()) : '') + tagQs();
      main.innerHTML = H.head({ title: 'CRM', sub: 'Kişiler, etiketler ve etkinlik geçmişi. Başvuru yapan herkes tek bir kişi kartında toplanır. Pazarlama izinleri “pazarlama-izni” etiketiyle görünür.', acts: '<button class="btn pri" type="button" id="c-new">' + H.ico('plus') + 'Kişi ekle</button><a class="btn" href="/api/hq/contacts/consents.csv" title="Sitede verilen ve geri alınan ticari ileti izinleri, İYS’ye yüklemek için">' + H.ico('down') + 'İYS izin listesi</a><label class="btn" for="csv-file">CSV içe aktar</label><input class="sr" id="csv-file" type="file" accept=".csv,text/csv"><a class="btn" href="/api/hq/contacts.csv?' + qs.slice(1) + '">' + H.ico('down') + (qs ? 'Filtreyi dışa aktar (' + d.matched + ')' : 'CSV dışa aktar') + '</a>' }) +
        H.crmTabs('kisiler') +
        '<div class="row" style="margin-bottom:14px"><label class="search"><span class="sr">Ara</span>' + H.ico('search') + '<input id="c-q" type="search" placeholder="İsim, e-posta, telefon, etiket…" value="' + e(st.q) + '"></label><details class="msel" id="c-tags"' + (st.open ? ' open' : '') + '><summary class="btn">' + (st.tags.length ? 'Etiketler · ' + st.tags.length : 'Tüm etiketler') + '<span aria-hidden="true" style="opacity:.6;font-size:11px">▾</span></summary><div class="msel-p"><input id="c-tq" type="search" placeholder="Etiket ara…" aria-label="Etiket ara" value="' + e(st.tq) + '"><div class="msel-l">' + d.tags.map(function (x) { return '<label data-tn="' + e(x.name.toLocaleLowerCase('tr')) + '"><input type="checkbox" class="c-tagchk" value="' + e(x.name) + '"' + (st.tags.indexOf(x.name) > -1 ? ' checked' : '') + '><span>' + e(x.name) + '</span><i>' + x.count + '</i></label>'; }).join('') + '</div>' + (st.tags.length ? '<button class="btn sm ghost" type="button" id="c-tclear">Seçimi temizle</button>' : '') + '</div></details>' + st.tags.map(function (x) { return '<button class="pill plain" type="button" data-untag="' + e(x) + '" aria-label="' + e(x) + ' filtresini kaldır">' + e(x) + ' ×</button>'; }).join('') + '<span class="small dim">' + d.matched + ' / ' + d.total + ' kişi</span></div>' +
        (r.length ? '<div class="card flat"><div class="scroll"><table><thead><tr><th style="width:38px"></th><th>Kişi</th><th>İletişim</th><th>Etiketler</th><th>Kaynak</th><th></th></tr></thead><tbody>' + r.map(function (c) {
          return '<tr class="click crm-row" data-open="' + c.id + '" data-cid="' + c.id + '" style="cursor:pointer"><td style="width:38px;padding-right:4px" onclick="event.stopPropagation()"><input type="checkbox" class="crm-chk" data-cid="' + c.id + '" data-cname="' + e(c.name) + '" onclick="event.stopPropagation()"></td><td><div class="row" style="flex-wrap:nowrap"><span class="av">' + H.initials(c.name) + '</span><b>' + e(c.name) + '</b></div></td><td class="small mute">' + [c.email, c.phone].filter(Boolean).map(e).join('<br>') + '</td><td>' + (c.tags || []).map(function (x) { return '<span class="pill plain">' + e(x) + '</span>'; }).join(' ') + '</td><td class="small mute">' + e(c.source || '—') + '</td><td class="r"><button class="btn sm" type="button" data-open="' + c.id + '">Aç</button></td></tr>';
        }).join('') + '</tbody></table></div></div>' +
        '<div id="crm-sel-bar" class="selbar" hidden><span id="crm-sel-count"></span><button class="btn sm ghost" id="crm-clear-sel" type="button">Temizle</button><button class="btn sm pri" id="crm-send-link" type="button">Etkinlik linki gönder</button></div>' +
        (d.next != null ? '<div class="row" style="justify-content:center;margin-top:14px"><button class="btn" type="button" id="c-more">Sonraki ' + Math.min(PAGE, d.matched - r.length) + ' kişiyi göster</button><span class="small dim">' + r.length + ' / ' + d.matched + '</span></div>' : '') : H.empty('users', d.total ? 'Kişi bulunamadı.' : 'Henüz kişi yok.', d.total ? 'Aramayı ya da etiket filtresini değiştirin.' : 'Kişileri elle ekleyin, CSV\'den aktarın ya da başvurularla kendiliğinden oluşsun.'));
      var qi = main.querySelector('#c-q'); if (focus) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
      var dt = main.querySelector('#c-tags'); if (dt) { dt.ontoggle = function () { st.open = dt.open; }; filterTags(); }
    }
    await load();
    var timer, oops = function (err) { H.toast(err.message, 'bad'); };
    function filterTags() { var q = st.tq.trim().toLocaleLowerCase('tr'); main.querySelectorAll('#c-tags .msel-l label').forEach(function (l) { l.hidden = !!q && l.getAttribute('data-tn').indexOf(q) < 0; }); }
    main.oninput = function (ev) { if (ev.target.id === 'c-tq') { st.tq = ev.target.value; filterTags(); return; } if (ev.target.id === 'c-q') { st.q = ev.target.value; clearTimeout(timer); timer = setTimeout(function () { load(false, 1).catch(oops); }, 250); } };
    var sel = {};
    function selCount() { return Object.keys(sel).length; }
    function updateBar() {
      var bar = main.querySelector('#crm-sel-bar'); if (!bar) return;
      var n = selCount();
      if (n > 0) { bar.hidden = false; bar.querySelector('#crm-sel-count').textContent = n + ' kişi seçildi'; }
      else bar.hidden = true;
    }
    main.onchange = function (ev) {
      if (ev.target.classList.contains('c-tagchk')) { var tv = ev.target.value, sc = main.querySelector('#c-tags .msel-l').scrollTop; st.tags = ev.target.checked ? st.tags.concat(tv) : st.tags.filter(function (x) { return x !== tv; }); st.open = true; load().then(function () { var l = main.querySelector('#c-tags .msel-l'); if (l) l.scrollTop = sc; }).catch(oops); return; }
      if (ev.target.id === 'csv-file') importCsv(ev.target);
      if (ev.target.classList.contains('crm-chk')) {
        var cid = ev.target.dataset.cid, cname = ev.target.dataset.cname;
        if (ev.target.checked) sel[cid] = cname; else delete sel[cid];
        updateBar();
      }
    };
    main.onclick = function (ev) {
      var un = ev.target.closest('[data-untag]'); if (un) { st.tags = st.tags.filter(function (x) { return x !== un.getAttribute('data-untag'); }); load().catch(oops); return; }
      if (ev.target.closest('#c-tclear')) { st.tags = []; st.tq = ''; st.open = false; load().catch(oops); return; }
      var dtg = main.querySelector('#c-tags'); if (dtg && dtg.open && !ev.target.closest('#c-tags')) { dtg.open = false; st.open = false; }
      if (ev.target.closest('#crm-send-link')) { sendLinkModal(); return; }
      if (ev.target.closest('#crm-clear-sel')) { sel = {}; main.querySelectorAll('.crm-chk').forEach(function (x) { x.checked = false; }); updateBar(); return; }
      var more = ev.target.closest('#c-more'); if (more) { H.busy(more, 1, 'Yükleniyor…'); load(true).catch(oops); return; }
      var o = ev.target.closest('[data-open]'); if (o && !ev.target.classList.contains('crm-chk')) card(o.getAttribute('data-open'));
      if (ev.target.closest('#c-new')) card(null);
    };
    // Who of these people has no marketing permission for the chosen channels (worked out from the loaded list; warns, never blocks).
    function covers(x, ch) { var k = x && x.consent; if (k && typeof k.marketing === 'boolean') return k.marketing && (k.channels || []).indexOf(ch) > -1; var tg = (x && x.tags) || []; return tg.indexOf('mesaj-istemiyor') < 0 && tg.indexOf('pazarlama-izni') > -1 && ch === 'email'; }
    function consentGap(ids, wa, mail) { var by = {}; d.contacts.forEach(function (x) { by[x.id] = x; }); return ids.filter(function (i) { var x = by[i]; return x && ((wa && x.phone && !covers(x, 'whatsapp')) || (mail && x.email && !covers(x, 'email'))); }).length; }
    H.consentWarn = function (n) { return n ? H.note('warn', '<b>' + n + ' kişinin</b> seçilen kanal için pazarlama izni kaydı yok. Davet ticari ileti sayılır; izinsiz gönderim 6563 sayılı Kanun’a aykırı olabilir ve şikâyette idari para cezası doğurabilir. Yine de gönderebilirsiniz.') : ''; };
    async function sendLinkModal(contactIds, label) {
      var ids = contactIds || Object.keys(sel);
      var names = label || (Object.values(sel).slice(0, 4).join(', ') + (selCount() > 4 ? ' ve ' + (selCount() - 4) + ' kişi daha' : ''));
      var d = await H.api('site').catch(function () { return { events: [] }; });
      var evs = d.events || [];
      if (!evs.length) { H.toast('Henüz etkinlik yok. Önce etkinliği oluşturun.', 'bad'); return; }
      var pick = evs[0].id, waEl, mailEl;
      var modal = H.modal({
        title: 'Etkinlik linki gönder',
        body: '<p class="small mute" style="margin-bottom:12px">' + H.esc(names) + '</p>' +
          '<div class="f"><label for="sl-ev">Etkinlik</label><select id="sl-ev">' +
          evs.map(function (x) { return '<option value="' + x.id + '">' + H.esc(x.title) + (x.date ? ' · ' + H.fmtDate(x.date) : '') + '</option>'; }).join('') +
          '</select></div>' +
          '<div style="margin-top:12px"><p class="lab" style="margin-bottom:8px">Kanallar</p>' +
          '<label class="check"><input type="checkbox" id="sl-wa" checked> WhatsApp</label>' +
          '<label class="check" style="margin-top:8px"><input type="checkbox" id="sl-mail" checked> E-posta</label></div>' +
          '<p class="small mute" style="margin-top:10px">Her kişiye kişiye özel takip linki gönderilir.</p><div id="sl-warn" style="margin-top:10px"></div>',
        ok: ids.length + ' kişiye gönder'
      });
      var evEl = document.getElementById('sl-ev'); if (evEl) evEl.onchange = function () { pick = this.value; };
      waEl = document.getElementById('sl-wa'); mailEl = document.getElementById('sl-mail');
      var warnEl = document.getElementById('sl-warn'), upd = function () { if (warnEl) warnEl.innerHTML = H.consentWarn(consentGap(ids, waEl.checked, mailEl.checked)); };
      if (waEl && mailEl) { waEl.onchange = upd; mailEl.onchange = upd; upd(); }
      if (!(await modal)) return;
      var chWa = waEl ? waEl.checked : true, chMail = mailEl ? mailEl.checked : true;
      if (!chWa && !chMail) { H.toast('En az bir kanal seçin.', 'bad'); return; }
      try {
        var res = await H.api('events/' + pick + '/invite-send', 'POST', { contactIds: ids, channels: { wa: chWa, mail: chMail } });
        var n = res.sent.wa + res.sent.mail, bad = (res.failed || []).length, sk = res.skip ? Object.keys(res.skip).reduce(function (a, k) { return a + (+res.skip[k] || 0); }, 0) : 0;
        if (bad) H.toast(n + ' mesaj gitti, ' + bad + ' başarısız: ' + res.failed[0].error, 'bad');
        else if (!n) H.toast('Mesaj gitmedi' + (sk ? ' (' + sk + ' kişi atlandı: telefon/e-posta yok ya da daha önce gönderilmiş)' : ''), 'bad');
        else H.toast(n + ' mesaj gönderildi — ' + ids.length + ' kişi', 'ok');
        if (!contactIds) { sel = {}; main.querySelectorAll('.crm-chk').forEach(function (x) { x.checked = false; }); updateBar(); }
      } catch (err) { H.toast(err.message, 'bad'); }
    }
    if (H.q().get('kisi')) { var k = H.q().get('kisi'); history.replaceState(null, '', '/hq?view=crm'); card(k); }

    async function card(id) {
      var det = id ? await H.api('contacts/' + id).catch(function (err) { H.toast(err.message, 'bad'); return null; }) : { contact: {}, history: [] }; if (!det) return;
      var c = det.contact, F = H.field; c0id = c.id || '';
      var dr = H.drawer({ title: id ? c.name : 'Yeni kişi', body: '<form class="form" id="cf">' + FIELDS.map(function (f) { return F({ name: f[0], label: f[1], type: f[2], value: f[0] === 'tags' ? (c.tags || []).join(', ') : c[f[0]], hint: f[0] === 'tags' ? 'Virgülle ayırın' : '', full: f[0] === 'name' }); }).join('') + F({ name: 'notes', label: 'Notlar', type: 'textarea', rows: 4, value: c.notes, full: 1 }) + '<p class="msg bad full" id="cf-msg" role="alert"></p></form>' +
        (id ? consentBlock(det.consent || {}) : '') +
        (id ? '<h3 class="eye" style="margin:24px 0 10px">Etkinlik geçmişi</h3>' + (det.history.length ? (function () { var hs = det.history, ap = hs.filter(function (h) { return h.status === 'approved'; }), came = hs.filter(function (h) { return h.checkedInAt; }).length, miss = ap.filter(function (h) { return h.past && !h.checkedInAt; }).length;
          return '<div class="row" style="gap:8px;margin-bottom:12px">' + H.pill('archived', hs.length + ' başvuru') + H.pill('ok', ap.length + ' onay') + H.pill('ok', came + ' katılım') + (miss ? H.pill('bad', miss + ' kez gelmedi') : '') + '</div>'; })() : '') + (det.history.length ? '<div class="card flat"><div class="list">' + det.history.map(function (h) { return '<div class="item"><div class="main"><span class="t">' + e(h.event) + '</span><span class="mute small">' + H.fmtDate(h.date) + ' · ' + h.guests + ' kişi · başvuru ' + H.fmtTime(h.createdAt) + (h.campaign ? ' · ' + e(h.campaign) : '') + '</span>' + (h.checkedInAt ? '<span class="small" style="color:var(--ok)">Giriş: ' + H.fmtTime(h.checkedInAt) + '</span>' : '') + '</div>' + H.pill(h.checkedInAt ? 'checkedin' : h.status) + '</div>'; }).join('') + '</div></div>' : '<p class="mute small">Henüz etkinlik geçmişi yok.</p>') : ''),
        foot: '<button class="btn ghost" type="button" id="cf-x">Vazgeç</button>' + (id ? '<button class="btn" type="button" id="cf-sendlink">Etkinlik linki gönder</button>' : '') + '<button class="btn pri" type="submit" form="cf">Kaydet</button>' });
      dr.querySelector('#cf-x').onclick = H.closeLayer;
      if (id) { var slBtn = dr.querySelector('#cf-sendlink'); if (slBtn) slBtn.onclick = function () { sendLinkModal([id], c.name); }; }
      if (id) wireConsent(dr, c, det.consent || {});
      dr.querySelector('#cf').onsubmit = async function (ev) {
        ev.preventDefault(); var btn = dr.querySelector('button[type=submit]'); H.busy(btn, 1);
        try { await H.api(id ? 'contacts/' + id : 'contacts', id ? 'PUT' : 'POST', H.vals(this)); H.closeLayer(); H.toast('Kişi kaydedildi', 'ok'); H.render(); } catch (err) { dr.querySelector('#cf-msg').textContent = err.message; H.busy(btn, 0); }
      };
    }
    function importCsv(input) { var file = input.files[0]; input.value = ''; if (file) H.csvImport(file); }
    // Marketing permission (KVKK + Law 6563): where it stands, its proof and history; and the person's data rights.
    var CH = { email: 'E-posta', whatsapp: 'WhatsApp' };
    function consentBlock(k) {
      var st = k.state === 'yes' ? H.pill('ok', 'Pazarlama izni var') : k.state === 'no' ? H.pill('bad', 'İzni yok · geri çekti') : H.pill('plain', 'İzin kaydı yok');
      var conf = k.confirm ? (k.confirm.status === 'sent' ? 'onay e-postası gönderildi' : k.confirm.status === 'off' ? 'onay e-postası gitmedi (e-posta servisi bağlı değil)' : 'onay e-postası gönderilemedi') : '';
      var line = k.state === 'yes' ? (k.channels || []).map(function (x) { return CH[x] || x; }).join(' + ') + (k.at ? ' · ' + H.fmtTime(k.at) : '') + (k.source ? ' · ' + e(k.source) : '') + (k.version ? ' · metin sürümü ' + e(k.version) : '') + (conf ? ' · ' + conf : '')
        : k.state === 'no' ? (k.at ? H.fmtTime(k.at) + ' · ' : '') + e(k.source || '') + ' · Bu kişiye davet ve duyuru gitmez.' : 'Davet ve duyuru gönderebilmek için kişinin izni gerekir (6563 sayılı Kanun). İzin sitedeki formlarda kutu işaretlenince kendiliğinden kaydedilir.';
      var log = (k.log || []).slice().reverse();
      return '<h3 class="eye" style="margin:24px 0 10px">Pazarlama izni · KVKK</h3><div class="card flat" style="padding:14px"><div class="row between" style="gap:10px;flex-wrap:wrap"><div class="row" style="gap:8px">' + st + '</div>' +
        (H.me.readOnly ? '' : '<button class="btn sm" type="button" id="ck-edit">İzni düzenle</button>') + '</div><p class="small mute" style="margin-top:8px">' + line + '</p>' +
        (log.length ? '<details style="margin-top:8px"><summary class="small">Geçmiş (' + log.length + ')</summary><div class="list" style="margin-top:6px">' + log.map(function (x) { return '<div class="item"><div class="main"><span class="t small">' + (x.granted ? 'İzin verdi' : 'İzni geri çekti') + (x.channels && x.channels.length ? ' · ' + x.channels.map(function (y) { return CH[y] || y; }).join(' + ') : '') + '</span><span class="mute small">' + H.fmtTime(x.at) + ' · ' + e(x.source || '') + (x.by ? ' · ' + e(x.by) : '') + (x.note ? ' · ' + e(x.note) : '') + '</span></div></div>'; }).join('') + '</div></details>' : '') +
        '<div class="row" style="gap:8px;margin-top:12px;flex-wrap:wrap"><a class="btn sm" id="ck-export" href="/api/hq/contacts/' + e(String(c0id)) + '/kvkk">' + H.ico('down') + 'Veri dökümü (KVKK)</a>' + (H.me.readOnly ? '' : '<button class="btn sm bad" type="button" id="ck-erase">Verilerini sil (KVKK)</button>') + '</div></div>';
    }
    var c0id = '';
    function wireConsent(dr, c, k) {
      var ed = dr.querySelector('#ck-edit'); if (ed) ed.onclick = async function () {
        var hasP = /^\+\d{8,15}$/.test(String(c.phone || '').replace(/[^\d+]/g, '')), yes = k.state !== 'no';
        var m = H.modal({ title: 'Pazarlama izni · ' + c.name, ok: 'Kaydet', body: '<div class="form"><div class="f full"><label class="check"><input type="radio" name="ck-st" value="yes"' + (yes ? ' checked' : '') + '><span>İzin verdi</span></label><label class="check" style="margin-top:6px"><input type="radio" name="ck-st" value="no"' + (yes ? '' : ' checked') + '><span>İzni yok / geri çekti <small>Bu kişiye davet ve duyuru gitmez.</small></span></label></div>' +
          '<div class="f full" id="ck-chs"><label>Kanallar</label><label class="check"><input type="checkbox" id="ck-em"' + (c.email ? ' checked' : ' disabled') + '><span>E-posta' + (c.email ? '' : '<small>Kayıtlı e-posta yok.</small>') + '</span></label><label class="check" style="margin-top:6px"><input type="checkbox" id="ck-wa"' + (hasP ? ((k.channels || []).indexOf('whatsapp') > -1 || k.state !== 'yes' ? ' checked' : '') : ' disabled') + '><span>WhatsApp' + (hasP ? '' : '<small>Telefon +90… biçiminde kayıtlı değil.</small>') + '</span></label></div>' +
          '<div class="f full"><label for="ck-note">Nasıl alındı / not</label><textarea id="ck-note" rows="3" maxlength="300" placeholder="Ör. “Kapıda imzalı form, 12 Aralık” ya da “Telefonda vazgeçtiğini söyledi”"></textarea><small class="hint">İzin verdiyse kanıtı yazın: ispat yükü bizdedir (6563 s. Kanun m. 6). Elle girilen izinler için onay e-postası gönderilmez.</small></div></div>' });
        var rs = document.querySelectorAll('input[name=ck-st]'), em = document.getElementById('ck-em'), wa = document.getElementById('ck-wa'), nt = document.getElementById('ck-note'), chs = document.getElementById('ck-chs');
        var sync = function () { chs.hidden = !rs[0].checked; }; rs.forEach(function (r) { r.onchange = sync; }); sync();
        if (!(await m)) { card(c.id); return; } // the card was under the dialog
        try {
          await H.api('contacts/' + c.id + '/consent', 'POST', { state: rs[0].checked ? 'yes' : 'no', channels: [em.checked && !em.disabled ? 'email' : '', wa.checked && !wa.disabled ? 'whatsapp' : ''].filter(Boolean), note: nt.value });
          H.toast('Pazarlama izni kaydedildi', 'ok'); H.closeLayer(); card(c.id);
        } catch (err) { H.toast(err.message, 'bad'); card(c.id); }
      };
      var er = dr.querySelector('#ck-erase'); if (er) er.onclick = async function () {
        var r = await H.modal({ title: 'Verilerini sil (KVKK)', danger: 1, ok: 'Kalıcı olarak sil', body: '<p class="mute" style="margin-bottom:10px">Bu, kişinin silme talebi (KVKK m. 7 ve 11) içindir ve geri alınamaz. Kişi kartı, WhatsApp yazışmaları ve davet linkleri silinir; etkinlik başvuruları ve talepleri anonimleşir (sayılar kalır). <b>Bilet siparişleri ve faturalar</b> vergi ve ticaret mevzuatı gereği 10 yıl saklanır; KVKK başvurusunun kaydı da yanıtın kanıtı olarak kalır.</p><p class="mute small" style="margin-bottom:10px">Önce “Veri dökümü”nü alıp kişiye göndermek isterseniz şimdi vazgeçin.</p><div class="f"><label for="m-in">Onaylamak için kişinin adını aynen yazın: <b>' + e(c.name) + '</b></label><input id="m-in" autocomplete="off"></div>' });
        if (!r) { card(c.id); return; }
        try {
          var x = await H.api('contacts/' + c.id + '/erase', 'POST', { confirm: r.value });
          H.closeLayer(); H.toast('Kişinin verileri silindi · ' + x.done.rsvps + ' başvuru anonimleşti' + (x.kept.orders ? ' · ' + x.kept.orders + ' sipariş yasal süre için tutuldu' : ''), 'ok'); H.render();
        } catch (err) { H.toast(err.message, 'bad'); card(c.id); }
      };
    }
  };
  // The CSV drawer: match columns, preview, import. With `opt.audience` ({ eventId, eventTitle, own: [{id,name}], done(id) }) the people in
  // the file are also put on a list that belongs to that event: a new one, or one uploaded for it earlier.
  H.csvImport = async function (file, opt) {
      var A = opt && opt.audience, audId = '';
      var table; try { table = parseCsv(await file.text()); } catch (x) { H.toast('Dosya okunamadı.', 'bad'); return; }
      if (table.length < 2) { H.toast('CSV\'de başlık satırı ve en az bir kayıt olmalı.', 'bad'); return; }
      var head = table.shift(), low = head.map(function (h) { return h.trim().toLocaleLowerCase('tr'); }), keys = FIELDS.map(function (f) { return f; }).concat([['notes', 'Notlar']]);
      var opts = [['', '— Kullanma —']].concat(head.map(function (h, i) { return [String(i), h || 'Sütun ' + (i + 1)]; }));
      var audForm = A ? '<form class="form" id="auf" style="margin-bottom:16px">' + (A.own.length ? H.field({ name: 'into', label: 'Kitle', type: 'select', value: '', options: [['', 'Yeni kitle oluştur']].concat(A.own.map(function (x) { return [x.id, x.name + ' (listeye ekle)']; })) }) : '') + H.field({ name: 'name', label: 'Kitle adı', value: (A.eventTitle + ' listesi').slice(0, 80), max: 80, full: !A.own.length }) + '</form>' : '';
      var dr = H.drawer({ title: (A ? 'Etkinliğe özel kitle yükle · ' : 'CSV içe aktar · ') + file.name, body: (A ? '<p class="mute" style="margin-bottom:14px">Bu liste yalnızca <b>' + e(A.eventTitle) + '</b> etkinliğinin davetinde kullanılır. Dosyadaki kişiler CRM’e de eklenir; CRM’de zaten olanlar yeniden oluşturulmaz.</p>' + audForm : '') + '<p class="mute" style="margin-bottom:14px">' + table.length + ' satır bulundu. ' + (A ? 'Sütunları eşleştirin.' : 'Önce sütunları eşleştirin.') + '</p><form class="form" id="mf">' + keys.map(function (k) { var g = low.findIndex(function (h) { return GUESS[k[0]].indexOf(h) > -1; }); return H.field({ name: k[0], label: k[1], type: 'select', value: g > -1 ? String(g) : '', options: opts }); }).join('') + '</form><div id="imp" style="margin-top:18px"></div>', foot: '<button class="btn ghost" type="button" id="mf-x">Vazgeç</button><button class="btn" type="button" id="mf-pv">Önizle</button><button class="btn pri" type="button" id="imp-go" disabled>İçe aktar</button>' });
      var data = [], box = dr.querySelector('#imp'), goBtn = dr.querySelector('#imp-go'), auf = dr.querySelector('#auf');
      if (auf && auf.into) { var syncName = function () { auf.name.closest('.f').style.display = auf.into.value ? 'none' : ''; }; auf.into.onchange = syncName; syncName(); }
      dr.querySelector('#mf-x').onclick = H.closeLayer;
      dr.querySelector('#mf').onchange = function () { goBtn.disabled = true; box.innerHTML = ''; };
      dr.querySelector('#mf-pv').onclick = async function () {
        var map = H.vals(dr.querySelector('#mf'));
        if (map.name === '' && map.email === '') { box.innerHTML = H.note('bad', '“Ad soyad” ya da “E-posta” için bir sütun seçin.'); return; }
        data = table.map(function (r) { var o = {}; Object.keys(map).forEach(function (k) { if (map[k] !== '') o[k] = r[+map[k]] || ''; }); return o; });
        var pv = this; H.busy(pv, 1, 'Kontrol ediliyor…');
        try {
          var p = await sendAll(false, function (done) { pv.textContent = 'Kontrol ediliyor… ' + done + ' / ' + data.length; }), L = { 'new': ['ok', 'Yeni'], match: ['info', 'Eşleşti'], conflict: ['bad', 'Çakışma'], 'duplicate-in-file': ['warn', 'Dosyada mükerrer'], invalid: ['bad', 'Hatalı'] }, t = p.totals;
          box.innerHTML = '<div class="grid g4" style="margin-bottom:12px">' + [['Yeni kayıt', t.new], ['Eşleşen', t.match], ['Çakışan', t.conflict], ['Mükerrer', t.duplicateInFile], ['Hatalı', t.invalid]].map(function (x) { return '<div class="card" style="padding:12px"><p class="eye">' + x[0] + '</p><p style="font-size:24px;font-weight:600">' + x[1] + '</p></div>'; }).join('') + '</div>' +
            '<p class="small mute" style="margin-bottom:10px">Eşleşen kişiler yeniden oluşturulmaz; yalnızca yeni etiketleri eklenir. Çakışan satırlar (e-posta bir kişiyle, telefon başka bir kişiyle eşleşiyor) otomatik birleştirilmez ve atlanır.</p>' +
            '<div class="card flat"><div class="scroll" style="max-height:340px;overflow-y:auto"><table><thead><tr><th>Satır</th><th>Ad</th><th>E-posta</th><th>Telefon</th><th>Sonuç</th></tr></thead><tbody>' + p.rows.map(function (o) { return '<tr><td class="num-t">' + o.line + '</td><td>' + e(o.row.name) + '</td><td>' + e(o.row.email) + '</td><td>' + e(o.row.phone) + '</td><td>' + H.pill(L[o.status][0], L[o.status][1]) + (o.match ? ' <span class="small mute">' + e(o.match.name) + '</span>' : '') + (o.reason ? '<br><span class="small" style="color:var(--bad)">' + e(o.reason) + '</span>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div></div>';
          goBtn.disabled = !(t.new + t.match); goBtn.textContent = A ? (t.new + t.match) + ' kişiyi kitleye yükle' : t.new + ' yeni kişiyi içe aktar';
        } catch (err) { box.innerHTML = H.note('bad', e(err.message)); }
        H.busy(this, 0);
      };
      // Big files go up in windows of 250 rows so no single request runs long; a failed window is retried once.
      async function sendAll(commit, tick) {
        var acc = { totals: { 'new': 0, match: 0, conflict: 0, duplicateInFile: 0, invalid: 0 }, rows: [], created: 0, updated: 0, added: 0 }, from = 0;
        while (from !== null) {
          var req = { rows: data, commit: commit, from: from, size: 250 }, r; if (commit && audId) req.audienceId = audId;
          try { r = await H.api('contacts/import', 'POST', req); } catch (x) { r = await H.api('contacts/import', 'POST', req); }
          Object.keys(acc.totals).forEach(function (k) { acc.totals[k] += r.totals[k]; });
          if (r.rows && acc.rows.length < 500) acc.rows = acc.rows.concat(r.rows).slice(0, 500);
          acc.created += r.created || 0; acc.updated += r.updated || 0; acc.added += r.added || 0;
          from = r.next; tick(from === null ? data.length : from);
        }
        return acc;
      }
      goBtn.onclick = async function () {
        if (A && !audId) { // the list is made once; pressing again after an interruption goes on filling the same one
          var av = H.vals(auf);
          if (av.into) audId = av.into;
          else { if (!av.name.trim()) { box.insertAdjacentHTML('afterbegin', H.note('bad', 'Kitleye bir ad verin.')); return; }
            H.busy(goBtn, 1, 'Aktarılıyor…');
            try { audId = (await H.api('audiences', 'POST', { name: av.name, forEvent: A.eventId })).audience.id; } catch (err) { H.busy(goBtn, 0); box.insertAdjacentHTML('afterbegin', H.note('bad', e(err.message))); return; } }
        }
        H.busy(goBtn, 1, 'Aktarılıyor…');
        try { var r = await sendAll(true, function (done) { goBtn.textContent = 'Aktarılıyor… ' + done + ' / ' + data.length; }); H.closeLayer();
          if (A) { H.toast(r.added + ' kişi kitleye yüklendi' + (r.created ? ' · ' + r.created + ' yeni CRM kişisi' : ''), 'ok'); A.done(audId); }
          else { H.toast(r.created + ' kişi eklendi, ' + r.updated + ' kişi güncellendi', 'ok'); H.render(); } }
        catch (err) { H.busy(goBtn, 0); box.insertAdjacentHTML('afterbegin', H.note('bad', e(err.message) + ' Aktarılan satırlar kaydedildi; “İçe aktar”a yeniden basarak kaldığı yerden devam edebilirsiniz, kimse iki kez eklenmez.')); }
      };
  };
})();
