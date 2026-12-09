/* Venue workspace: setup progress on Özet, and the account screen (name, look, own WhatsApp / payment / e-mail accounts). */
(function () {
  var H = HQ, e = H.esc, F = H.field;
  var COLORS = ['#e0705f', '#d9a441', '#7fd1a0', '#3fb6a8', '#6d9df2', '#a78bfa', '#e879a6', '#f3eee6'];
  function stepHtml(i) {
    var inner = '<span class="dot">' + (i.done ? H.ico('check') : '') + '</span><span><b>' + e(i.label) + '</b>' + (!i.done && i.hint ? '<small>' + e(i.hint) + '</small>' : '') + '</span>';
    if (i.done || !i.go) return '<div class="step' + (i.done ? ' ok' : '') + '">' + inner + '</div>';
    return i.go.indexOf('start:') === 0 ? '<a class="step" href="/hq?view=ayarlar#' + i.go.slice(6) + '" data-nav="view=ayarlar&sec=' + i.go.slice(6) + '">' + inner + '</a>' : '<button class="step" type="button" data-nav="' + i.go + '">' + inner + '</button>';
  }
  function setupCard(w) {
    var c = w.checklist, p = Math.round(c.done / c.total * 100);
    return '<div class="card" id="setup"><div class="setup"><div class="ring" style="--p:' + p + '"><b>%' + p + '</b></div><div><h2 class="h2">' + e(w.workspace.name) + ' HQ kurulumu</h2><p class="mute" style="margin-top:4px">' + c.done + ' / ' + c.total + ' adım tamam. Kalanları istediğiniz sırayla yapın; her biri birkaç dakika sürer.</p></div></div><div class="steps">' + c.items.map(stepHtml).join('') + '</div></div>';
  }
  // Özet: the setup list sits above everything else until every step is done.
  var ozet = H.views.ozet;
  H.views.ozet = async function (main) {
    var out = await ozet(main);
    if (!H.me.workspace || H.me.observing || H.me.role === 'door' || H.me.role === 'rsvp') return out;
    try {
      var w = await H.api('workspace');
      if (w.isTenant && w.checklist.done < w.checklist.total) { var first = main.querySelector('.grid.g4') || main.querySelector('.sec'); if (first) first.insertAdjacentHTML('beforebegin', '<div style="margin-bottom:22px">' + setupCard(w) + '</div>'); }
    } catch (x) {}
    return out;
  };

  function accounts(w) {
    var iv = w.integrations, ro = w.canEdit ? '' : ' disabled', yes = function (b, a, c) { return H.pill(b ? 'ok' : 'archived', b ? (a || 'Bağlı') : (c || 'Bağlı değil')); };
    return '<div class="sec" id="sec-connect"><div class="sec-h"><h2 class="h2">Bağlantılar</h2><span class="small dim">Anahtarlar şifreli saklanır; kaydedildikten sonra kimseye gösterilmez.</span></div><div class="grid g2">' +
      '<form class="card" id="wa-form"><div class="row between" style="margin-bottom:6px"><h3 class="h2">WhatsApp</h3>' + yes(iv.whatsapp.connected) + '</div><p class="small dim" style="margin-bottom:14px">Davetler, giriş kartları ve masa mesajları kendi WhatsApp Business hattınızdan gider. Bird hesabınızdan: Settings → Access keys ve workspace kimliği. <a href="/hq/rehber" target="_blank" rel="noopener" style="color:var(--ink)">Adım adım kurulum rehberi</a></p><div class="form">' +
      F({ name: 'accessKey', label: 'Bird erişim anahtarı', type: 'password', full: 1, ph: iv.whatsapp.accessKey || 'Access key', attrs: ' autocomplete="off"' + ro }) + F({ name: 'workspaceId', label: 'Workspace ID', full: 1, value: iv.whatsapp.workspaceId, attrs: ro }) + F({ name: 'channelId', label: 'Kanal ID (isteğe bağlı)', full: 1, value: iv.whatsapp.channelId, hint: 'Boş bırakırsanız hesaptaki ilk WhatsApp kanalı kullanılır.', attrs: ro }) +
      '</div><div class="row between" style="margin-top:14px"><p class="msg" role="status"></p><div class="row">' + (iv.whatsapp.connected ? '<button class="btn sm" type="button" data-test="whatsapp">Bağlantıyı dene</button>' : '') + (w.canEdit ? '<button class="btn pri" type="submit">Kaydet</button>' : '') + '</div></div></form>' +
      '<form class="card" id="iy-form"><div class="row between" style="margin-bottom:6px"><h3 class="h2">Ödeme · iyzico</h3>' + yes(iv.iyzico.connected, iv.iyzico.live ? 'Canlı' : 'Sandbox') + '</div><p class="small dim" style="margin-bottom:14px">Bilet ve masa satışının parası doğrudan sizin iyzico hesabınıza yatar. iyzico paneli → Ayarlar → Firma ayarları → API anahtarları.</p><div class="form">' +
      F({ name: 'apiKey', label: 'API anahtarı', type: 'password', full: 1, ph: iv.iyzico.apiKey || 'API key', attrs: ' autocomplete="off"' + ro }) + F({ name: 'secretKey', label: 'Güvenlik anahtarı', type: 'password', full: 1, ph: iv.iyzico.connected ? '••••' : 'Secret key', attrs: ' autocomplete="off"' + ro }) + F({ name: 'live', type: 'check', full: 1, value: iv.iyzico.live, label: 'Canlı ödeme al', hint: 'İşaretli değilken iyzico sandbox kullanılır: gerçek para çekilmez.' }) +
      '</div><div class="row between" style="margin-top:14px"><p class="msg" role="status"></p>' + (w.canEdit ? '<button class="btn pri" type="submit">Kaydet</button>' : '') + '</div></form>' +
      '<div class="card"><div class="row between" style="margin-bottom:6px"><h3 class="h2">E-posta</h3>' + yes(w.email, iv.email.own ? 'Kendi adresiniz' : 'Hazır') + '</div><p class="small dim" style="margin-bottom:14px">' + (iv.email.own ? 'E-postalar ' + e(iv.email.from) + ' adresinden gider.' : w.email ? 'E-postalar hiçbir kurulum gerekmeden “' + e(w.workspace.senderName || w.workspace.name) + '” adıyla gider; yanıtlar size gelir. Kendi alan adınızdan göndermek isterseniz bize yazın.' : 'E-posta gönderimi henüz açılmadı.') + '</p><div class="row between"><p class="msg" role="status"></p>' + (w.email ? '<button class="btn sm" type="button" data-test="email">Kendime deneme gönder</button>' : '') + '</div></div>' +
      '<div class="card"><h3 class="h2" style="margin-bottom:10px">Modüller</h3><div class="list">' + w.modules.map(function (m) { return '<div class="item"><div class="main"><span class="t">' + e(m.label) + '</span><span class="mute small">' + e(m.text) + '</span></div>' + H.pill(m.on ? 'ok' : 'archived', m.on ? 'Açık' : 'Kapalı') + '</div>'; }).join('') + '</div><p class="small dim" style="margin-top:10px">Kapalı bir modülü açtırmak için ' + e(w.product) + ' ekibine yazın.</p></div>' +
      '</div></div>';
  }
  function look(w) {
    var ws = w.workspace, ro = w.canEdit ? '' : ' disabled';
    return '<div class="sec" id="sec-venue"><div class="sec-h"><h2 class="h2">Mekân ve görünüm</h2><span class="small dim">Misafir sayfaları, giriş kartları ve e-postalar bu kimlikle görünür.</span></div><form class="card" id="ws-form"><div class="form">' +
      F({ name: 'name', label: 'Mekân adı', value: ws.name, required: 1, max: 60, attrs: ro }) + F({ name: 'city', label: 'Şehir', value: ws.city, max: 60, attrs: ro }) +
      F({ name: 'senderName', label: 'E-postalarda görünen ad', value: ws.senderName, ph: ws.name, max: 60, attrs: ro }) + F({ name: 'notifyEmail', label: 'Bildirim ve yanıt e-postası', type: 'email', value: ws.notifyEmail, ph: w.owner.email, hint: 'Yeni masa talepleri buraya gelir; misafirin yanıtı da.', attrs: ro }) +
      '<div class="f"><label>Logo</label><div class="logo-up"><img id="ws-logo" src="' + e(ws.logo) + '" alt=""><div>' + (w.canEdit ? '<input type="file" id="ws-file" accept="image/*" hidden><button class="btn sm" type="button" id="ws-pick">Logo yükle</button>' : '') + '<span class="hint">Kare, şeffaf arka planlı PNG en iyi sonucu verir.</span></div></div></div>' +
      '<div class="f"><label>Vurgu rengi</label><div class="swatches" id="ws-sw">' + COLORS.map(function (c) { return '<button type="button" style="background:' + c + '" data-c="' + c + '" aria-label="' + c + '" aria-pressed="' + (ws.accent === c) + '"' + ro + '></button>'; }).join('') + '<input type="color" id="ws-color" value="' + e(ws.accent || '#e0705f') + '" aria-label="Özel renk"' + ro + ' style="width:38px;height:30px;padding:0;border:0;background:none"></div><span class="hint">Butonlar, vurgular ve davet sayfasının ışığı bu renge döner.</span></div>' +
      '</div><div class="row between" style="margin-top:16px"><p class="msg" role="status"></p>' + (w.canEdit ? '<button class="btn pri" type="submit">Kaydet</button>' : '<span class="small dim">Bu ayarları yalnızca hesap sahibi değiştirir.</span>') + '</div></form></div>';
  }
  function billing(b, canEdit) {
    var when = function (iso) { return iso ? H.fmtDate(iso.slice(0, 10)) : ''; }, tone = b.locked || b.state === 'past_due' ? 'rejected' : b.state === 'active' ? 'ok' : b.state === 'free' ? 'archived' : 'pending';
    if (b.state === 'free') return '';
    var line = b.state === 'trial' ? 'Deneme süren ' + (b.trialEndsAt ? when(b.trialEndsAt) + ' tarihinde bitiyor (' + b.daysLeft + ' gün).' : b.daysLeft + ' gün.') + ' Bitmeden abone olursan kesinti olmaz.'
      : b.state === 'active' ? (b.card ? 'Kartından her ay otomatik alınır. Sonraki yenileme: ' : 'Ödendi. Geçerlilik: ') + when(b.paidUntil) + '.'
      : b.state === 'ending' ? 'Abonelik iptal edildi; panel ' + when(b.paidUntil) + ' tarihine kadar açık.'
      : b.state === 'past_due' ? 'Ödeme alınamadı ya da süre doldu. ' + b.graceLeft + ' gün içinde ödeme yapılmazsa panel kapanır; misafir sayfaları ve kapı linki çalışmaya devam eder.'
      : 'Panel kapalı. Ödeme yapılınca hemen açılır; verileriniz, misafir sayfaları ve kapı linki yerinde duruyor.';
    var canPay = canEdit && !(b.state === 'active' && b.card), p = b.payer || {};
    var pay = !canPay ? '' : b.provider ? '<details class="sec" style="margin-top:18px"' + (b.locked || b.state === 'past_due' ? ' open' : '') + '><summary class="btn pri" style="display:inline-flex;cursor:pointer;list-style:none">Kartla abone ol</summary><form class="form" id="bill-form" style="margin-top:16px">' +
        F({ name: 'name', label: 'Ad', value: p.name, required: 1 }) + F({ name: 'surname', label: 'Soyad', value: p.surname, required: 1 }) + F({ name: 'email', label: 'Fatura e-postası', type: 'email', value: p.email || H.me.email, required: 1 }) + F({ name: 'phone', label: 'Telefon', type: 'tel', value: p.phone, ph: '+90 5…', required: 1 }) +
        F({ name: 'company', label: 'Firma unvanı (faturada görünür)', value: p.company, full: 1 }) + F({ name: 'identityNumber', label: 'T.C. kimlik ya da vergi no', required: 1, hint: 'Fatura için ödeme kuruluşuna iletilir; burada saklanmaz.', attrs: ' inputmode="numeric" autocomplete="off"' }) + F({ name: 'city', label: 'Şehir', value: p.city, required: 1 }) + F({ name: 'address', label: 'Fatura adresi', value: p.address, full: 1, required: 1 }) +
        '<div class="f full"><div class="row between"><p class="msg bad" role="alert"></p><button class="btn pri" type="submit">Ödeme adımına geç</button></div><span class="hint">' + (b.provider === 'test' ? 'Önizleme: gerçek ödeme alınmaz, abonelik hemen başlar.' : 'Kart bilgileri iyzico’nun güvenli formuna yazılır; HQ kartı görmez.') + '</span></div></form></details>'
      : H.note('', 'Kartla ödeme henüz açık değil.' + (b.transfer ? ' ' + e(b.transfer) : '') + (b.contact ? ' Ödeme için: ' + e(b.contact) : ''));
    var hist = b.history && b.history.length ? '<div class="list" style="margin-top:16px">' + b.history.map(function (h) { return '<div class="item"><div class="main"><span class="t">' + e(h.text) + '</span><span class="mute small">' + H.fmtTime(h.at) + (h.by ? ' · ' + e(h.by) : '') + '</span></div>' + (h.amount ? '<b class="num-t">' + H.money(h.amount, h.currency) + '</b>' : '') + '</div>'; }).join('') + '</div>' : '';
    return '<div class="sec" id="sec-billing"><div class="sec-h"><h2 class="h2">Abonelik</h2>' + H.pill(tone, b.label) + '</div><div class="card"><div class="subplan"><div><p class="mute" style="max-width:62ch">' + line + '</p></div><div class="amt">' + H.money(b.price, b.currency) + ' <small>/ ay</small></div></div>' + pay +
      (canEdit && b.state === 'active' && b.card ? '<div style="margin-top:16px"><button class="btn sm ghost" type="button" id="bill-cancel">Aboneliği iptal et</button></div>' : '') + hist + '</div></div>';
  }
  H.workspaceSettings = async function (main) {
    var w = await H.api('workspace'), bill = await H.api('billing'), accent = w.workspace.accent, logoId = w.workspace.logoId;
    main.insertAdjacentHTML('afterbegin', H.head({ title: 'Hesap <i>&</i> bağlantılar', sub: e(w.workspace.name) + ' HQ' + (w.workspace.host ? ' · <span class="url">' + e(w.workspace.host) + '</span>' : '') }) + (H.me.billing && H.me.billing.locked ? '' : (w.checklist.done < w.checklist.total ? setupCard(w) : '')) + billing(bill, w.canEdit) + (H.me.billing && H.me.billing.locked ? '' : look(w) + accounts(w)));
    var pq = H.q().get('pay'); if (pq) H.toast(pq === 'ok' ? 'Abonelik başladı. Teşekkürler.' : pq === 'expired' ? 'Ödeme formunun süresi doldu.' : 'Ödeme tamamlanmadı.', pq === 'ok' ? 'ok' : 'bad');
    var bf = main.querySelector('#bill-form'), bc = main.querySelector('#bill-cancel');
    if (bf) bf.onsubmit = async function (x) { x.preventDefault(); var b = bf.querySelector('button[type=submit]'), msg = bf.querySelector('.msg'); msg.textContent = ''; H.busy(b, 1, 'Hazırlanıyor…'); try { var r = await H.api('billing/subscribe', 'POST', H.vals(bf)); if (r.form) location.href = r.form; else location.href = '/hq?view=ayarlar&sec=billing&pay=ok'; } catch (err) { msg.textContent = err.message; H.busy(b, 0); } };
    if (bc) bc.onclick = async function () { if (!(await H.modal({ title: 'Abonelik iptal edilsin mi?', text: 'Kartından bir daha ödeme alınmaz. Panel, ödediğin dönemin sonuna kadar açık kalır.', ok: 'İptal et', danger: 1, cancel: 'Vazgeç' }))) return; try { await H.api('billing/cancel', 'POST', {}); location.reload(); } catch (err) { H.toast(err.message, 'bad'); } };
    if (H.me.billing && H.me.billing.locked) return;
    var say = function (form, text, ok) { var m = form.querySelector('.msg'); m.className = 'msg ' + (ok ? 'ok' : 'bad'); m.textContent = text; };
    var again = function () { H.go('view=ayarlar', true); };
    var wsf = main.querySelector('#ws-form'), sw = main.querySelector('#ws-sw'), col = main.querySelector('#ws-color');
    var paint = function (c) { accent = c; sw.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-c') === c); }); document.documentElement.style.setProperty('--acc', c); };
    sw.onclick = function (x) { var b = x.target.closest('[data-c]'); if (b && !b.disabled) { paint(b.getAttribute('data-c')); col.value = accent; } };
    col.oninput = function () { paint(col.value.toLowerCase()); };
    var pick = main.querySelector('#ws-pick'), file = main.querySelector('#ws-file');
    if (pick) { pick.onclick = function () { file.click(); }; file.onchange = async function () { var f = file.files[0]; if (!f) return; H.busy(pick, 1, 'Yükleniyor…'); try { var url = /png|webp/.test(f.type) && f.size < 900000 ? await H.readFile(f) : null; var r = url ? await H.api('images', 'POST', { dataUrl: url }) : { id: await H.upload(file) }; logoId = r.id; main.querySelector('#ws-logo').src = '/api/public/image/' + r.id; } catch (err) { H.toast(err.message, 'bad'); } H.busy(pick, 0); }; }
    wsf.onsubmit = async function (x) { x.preventDefault(); if (!w.canEdit) return; var v = H.vals(wsf), b = wsf.querySelector('button[type=submit]'); H.busy(b, 1); try { await H.api('workspace', 'PUT', { name: v.name, city: v.city, senderName: v.senderName, notifyEmail: v.notifyEmail, accent: accent || '', logoId: logoId || '' }); H.toast('Kaydedildi', 'ok'); setTimeout(function () { location.reload(); }, 500); } catch (err) { say(wsf, err.message); H.busy(b, 0); } };
    var waf = main.querySelector('#wa-form'), iyf = main.querySelector('#iy-form');
    waf.onsubmit = async function (x) { x.preventDefault(); var v = H.vals(waf), b = waf.querySelector('button[type=submit]'); H.busy(b, 1); try { await H.api('workspace/integrations', 'PUT', { whatsapp: { accessKey: v.accessKey, workspaceId: v.workspaceId, channelId: v.channelId } }); H.toast('WhatsApp bağlantısı kaydedildi', 'ok'); again(); } catch (err) { say(waf, err.message); H.busy(b, 0); } };
    iyf.onsubmit = async function (x) { x.preventDefault(); var v = H.vals(iyf), b = iyf.querySelector('button[type=submit]'); H.busy(b, 1); try { await H.api('workspace/integrations', 'PUT', { iyzico: { apiKey: v.apiKey, secretKey: v.secretKey, live: v.live } }); H.toast('Ödeme hesabı kaydedildi', 'ok'); again(); } catch (err) { say(iyf, err.message); H.busy(b, 0); } };
    main.querySelectorAll('[data-test]').forEach(function (b) { b.onclick = async function () { var box = b.closest('.card'); H.busy(b, 1, 'Deneniyor…'); try { var r = await H.api('workspace/integrations/test', 'POST', { which: b.getAttribute('data-test') }); say(box, r.text, 1); } catch (err) { say(box, err.message); } H.busy(b, 0); }; });
    var sec = H.q().get('sec'), el = sec && main.querySelector('#sec-' + sec); if (el) setTimeout(function () { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
  };
})();
