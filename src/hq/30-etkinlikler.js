/* Etkinlikler: liste + yeni etkinlik */
(function () {
  var H = HQ, e = H.esc;
  H.views.etkinlikler = async function (main) {
    // "Yayında" only says the page is live on the site. Whether an event is still ahead is a separate question, so the
    // list is split by date first: past events keep their public page (the site's archive) but leave the working list.
    var d = await H.api('events'), f = H.q().get('durum') || 'upcoming', td = H.today(); if (f === 'active' || f === 'published') f = 'upcoming';
    var isPast = function (x) { return !!x.date && (x.endDate || x.date) < td; };
    var is = { upcoming: function (x) { return x.status !== 'archived' && x.status !== 'draft' && !isPast(x); }, past: function (x) { return x.status !== 'archived' && x.status !== 'draft' && isPast(x); }, draft: function (x) { return x.status === 'draft'; }, archived: function (x) { return x.status === 'archived'; } };
    if (!is[f]) f = 'upcoming';
    var cnt = {}; Object.keys(is).forEach(function (k) { cnt[k] = d.events.filter(is[k]).length; });
    var rows = d.events.filter(is[f]); if (f === 'upcoming') rows.reverse(); // nearest first
    var make = !H.me.readOnly && !H.me.scoped; // a member limited to some events works only on the events given to them
    main.innerHTML = H.head({ title: 'Etkinlikler', sub: H.me.scoped ? 'Size açılan etkinlikler: bilgileri, daveti, başvuruları ve check-in’i tek yerde.' : 'Bir etkinliğin bilgileri, daveti, başvuruları, check-in’i ve SEO’su tek yerde.', acts: make ? '<button class="btn pri" type="button" id="new">' + H.ico('plus') + 'Yeni etkinlik</button>' : '' }) +
      '<div class="row" style="margin-bottom:16px">' + H.seg([['upcoming', 'Yaklaşan', cnt.upcoming], ['past', 'Geçmiş', cnt.past], ['draft', 'Taslak', cnt.draft], ['archived', 'Arşiv', cnt.archived]], f, 'data-f') + '</div>' +
      (rows.length ? rows.map(function (x) {
        var past = isPast(x);
        return '<article class="ev">' + H.cover(x) + '<div><div class="row"><a class="t" href="/hq?view=etkinlik&id=' + x.id + '" data-nav="view=etkinlik&id=' + x.id + '">' + e(x.title) + '</a>' + (past && x.status === 'published' ? H.pill('archived', x.listed ? 'Geçmiş · sayfası sitede' : 'Geçmiş') : H.pill(x.status)) + H.pill(x.visibility) + (x.sale === 'request' ? H.pill('info', 'Talep ile satış') : x.sale === 'tickets' ? H.pill('info', 'Biletli') : x.useRsvp !== false ? H.pill('plain', 'RSVP') : '') + (x.dirty ? H.pill('warn', 'Yayınlanmamış değişiklik') : '') + '</div>' +
          '<p class="mute small">' + H.fmtDate(x.date) + (x.time ? ' · ' + e(x.time) : '') + ' · ' + e(x.venue || 'Mekân yok') + (x.artist ? ' · ' + e(x.artist) : '') + '</p>' +
          '<div class="stats"><span><b>' + x.counts.pending + '</b> bekleyen</span><span><b>' + x.counts.approved + (x.capacity ? ' / ' + x.capacity : '') + '</b> onaylı</span><span><b>' + x.counts.waitlist + '</b> bekleme listesi</span><span><b>' + x.counts.checkedIn + '</b> giriş</span></div>' + (x.capacity ? '<div style="margin-top:8px;max-width:320px">' + H.meter(x.counts.approved, x.capacity) + '</div>' : '') +
          (x.pastSales ? '<div class="stats" style="margin-top:10px"><span><b>' + Number(x.pastSales.tickets).toLocaleString('tr-TR') + '</b> bilet' + (x.pastSales.free ? ' (' + Number(x.pastSales.free).toLocaleString('tr-TR') + ' ücretsiz)' : '') + '</span><span><b>' + H.money(x.pastSales.revenue, x.pastSales.currency) + '</b> bilet geliri</span><span class="mute">Geçmiş satış' + (x.pastSales.source ? ' · ' + e(x.pastSales.source) : '') + '</span></div>' : '') +
          (x.tableRevenue ? (function (r) { var m = function (n) { return H.money ? H.money(n, r.currency) : Number(n).toLocaleString('tr-TR') + ' ' + r.currency; }; return '<div class="stats" style="margin-top:10px"><span><b>' + r.taken + ' / ' + r.tables + '</b> masa dolu</span><span><b>' + m(r.expected) + '</b> beklenen masa geliri</span><span><b>' + m(r.potential) + '</b> tüm masalar dolarsa</span>' + (r.paid ? '<span><b>' + m(r.paid) + '</b> online tahsil edildi</span>' : '') + '</div>' + (r.potential ? '<div class="meter" style="margin-top:8px;max-width:320px" role="img" aria-label="Beklenen masa geliri: tüm masaların yüzde ' + Math.round(r.expected / r.potential * 100) + '’i"><i style="width:' + Math.min(100, Math.round(r.expected / r.potential * 100)) + '%"></i></div>' : ''); })(x.tableRevenue) : '') + '</div>' +
          '<div class="acts"><button class="btn sm pri" type="button" data-nav="view=etkinlik&id=' + x.id + '">Yönet</button><button class="btn sm" type="button" data-nav="view=etkinlik&id=' + x.id + '&tab=basvurular">Başvurular' + (x.counts.pending ? ' (' + x.counts.pending + ')' : '') + '</button>' +
          (x.status === 'published' ? '<button class="btn sm" type="button" data-nav="view=kapi&event=' + x.id + '">' + H.ico('qr') + 'Check-in</button><button class="btn sm" type="button" data-copy="' + e(x.inviteUrl) + '" data-copied="Davet linki kopyalandı">' + H.ico('copy') + 'Davet linki</button>' : '') + '</div></article>';
      }).join('') : H.empty('cal', d.events.length ? (f === 'upcoming' ? 'Yaklaşan etkinlik yok.' : 'Bu filtrede etkinlik yok.') : H.me.scoped ? 'Size açık etkinlik yok.' : 'Henüz etkinlik yok.', d.events.length ? '' : make ? 'Etkinlik taslak olarak açılır; hazır olduğunda yayınlarsınız.' : '', make ? '<button class="btn pri" type="button" id="new2">Yeni etkinlik</button>' : ''));
    main.onclick = function (ev) { var b = ev.target.closest('[data-f]'); if (b) H.go('view=etkinlikler&durum=' + b.getAttribute('data-f')); if (ev.target.closest('#new,#new2')) create(); };
    if (H.q().get('yeni')) { history.replaceState(null, '', '/hq?view=etkinlikler'); if (make) create(); }
  };
  // Yeni etkinlik: önce nasıl bir gece olduğu (RSVP · Biletli · Talep ile satış), sonra ana bilgiler, sonra türün kendi
  // ayarları (davet ya da biletler). Hepsi tek istekte kurulur, etkinlik taslak açılır; biletli türlerde satış da hazırdır.
  var KINDS = [['rsvp', 'RSVP', 'Misafirler ücretsiz başvurur, sen onaylarsın. Onaylanan QR giriş kartı alır.', 'mail'], ['tickets', 'Biletli', 'Biletler etkinlik sayfasında satılır. Alan herkes QR biletini alır.', 'coin'], ['request', 'Talep ile satış', 'Özel geceler için. Kişi önce talep eder; onayladığında kendine özel linkle bilet alır.', 'key']];
  function create() {
    var F = H.field, step = 1, kind = '', rows = [{ name: 'General', price: '', stock: '' }];
    var hide = F({ name: 'hideVenue', type: 'check', label: 'Konumu onaydan sonra göster', hint: 'Adres sayfada görünmez; onaylanan misafirin giriş kartında ve biletinde yazar.', full: 1 }).replace('<div class="f full">', '<div class="f full" id="wz-hide" hidden>');
    var dr = H.drawer({ title: 'Yeni etkinlik', body: '<form id="nf" novalidate><ol class="wz-steps" aria-label="Adımlar"><li data-s="1">Tür</li><li data-s="2">Bilgiler</li><li data-s="3" id="wz-s3">Ayarlar</li></ol>' +
      '<section data-step="1"><h3 class="h2 wz-h">Nasıl bir etkinlik?</h3><div class="wz-kinds">' + KINDS.map(function (k) { return '<button type="button" class="wz-kind" data-kind="' + k[0] + '" aria-pressed="false"><span class="chip-i">' + H.ico(k[3]) + '</span><span><b>' + k[1] + '</b><small>' + k[2] + '</small></span></button>'; }).join('') + '</div></section>' +
      '<section data-step="2" hidden><h3 class="h2 wz-h">Ana bilgiler</h3><div class="form wz-form">' + F({ name: 'title', label: 'Etkinlik adı', required: 1, full: 1, max: 160 }) + F({ name: 'artist', label: 'Sanatçı' }) + F({ name: 'support', label: 'Support', hint: 'Virgülle ayırın' }) +
        F({ name: 'date', label: 'Tarih', type: 'date', required: 1 }) + F({ name: 'time', label: 'Başlangıç saati', type: 'time', hint: 'Europe/Istanbul' }) + F({ name: 'endTime', label: 'Bitiş saati', type: 'time' }) + F({ name: 'ageLimit', label: 'Yaş sınırı', ph: '18+', max: 20 }) + F({ name: 'venue', label: 'Mekân' }) + F({ name: 'city', label: 'Şehir' }) +
        F({ name: 'visibility', label: 'Görünürlük', type: 'select', full: 1, value: 'public', options: [['public', 'Herkese açık — yayınlanınca sitede listelenir'], ['private', 'Özel davet — yalnızca davet linkiyle açılır']] }) + hide +
        '<div class="f full"><label for="wz-img">Afiş <span class="dim">(isteğe bağlı)</span></label><input id="wz-img" type="file" accept="image/jpeg,image/png,image/webp"><span class="hint">Dikey 4:5 · 1600 × 2000 px. Sonra da eklenebilir.</span></div></div></section>' +
      '<section data-step="3" hidden><div data-for="rsvp" hidden><h3 class="h2 wz-h">Davet</h3><div class="form wz-form">' + F({ name: 'capacity', label: 'Kapasite', type: 'number', attrs: ' min="0" inputmode="numeric"', hint: 'Boş: sınır yok' }) + F({ name: 'plusOnes', label: 'Yanında getirebileceği kişi', type: 'select', value: '0', options: [['0', 'Yok'], ['1', '+1'], ['2', '+2'], ['3', '+3'], ['4', '+4'], ['5', '+5']] }) + '</div><p class="small dim" style="margin-top:12px">Form açılış saati, hatırlatmalar ve masa seçeneği sonra Davet sekmesinden ayarlanır.</p></div>' +
        '<div data-for="sale" hidden><h3 class="h2 wz-h">Biletler</h3><div id="wz-types"></div><div class="row" style="justify-content:space-between;margin-bottom:16px"><button class="btn sm" type="button" id="wz-add">' + H.ico('plus') + 'Bilet türü</button>' + F({ name: 'chain', type: 'check', label: 'Sırayla açılsın: biri tükenince sonraki satışa çıkar' }).replace('class="f"', 'class="f" style="margin:0"') + '</div>' +
        '<div class="form wz-form">' + F({ name: 'currency', label: 'Para birimi', type: 'select', value: 'TRY', options: [['TRY', 'TRY ₺'], ['EUR', 'EUR €'], ['USD', 'USD $'], ['GBP', 'GBP £']] }) + '</div><p class="small dim" id="wz-sale-note" style="margin-top:12px"></p></div></section>' +
      '<p class="msg bad" id="nf-msg" role="alert" style="margin-top:12px"></p></form>', foot: '<button class="btn ghost" type="button" id="wz-back">Vazgeç</button><span style="flex:1"></span><button class="btn pri" type="button" id="wz-next" hidden>Devam</button>' });
    var form = dr.querySelector('#nf'), msg = dr.querySelector('#nf-msg'), back = dr.parentNode.querySelector('#wz-back'), next = dr.parentNode.querySelector('#wz-next'), sale = function () { return kind === 'tickets' || kind === 'request'; };
    function rowsNow() { return [].map.call(form.querySelectorAll('.wz-trow[data-i]'), function (r) { var o = {}; r.querySelectorAll('[data-k]').forEach(function (i) { o[i.getAttribute('data-k')] = i.value.trim(); }); return o; }); }
    function drawRows() {
      form.querySelector('#wz-types').innerHTML = '<div class="wz-types"><div class="wz-trow head" aria-hidden="true"><span>Bilet türü</span><span>Fiyat</span><span>Adet</span><span></span></div>' + rows.map(function (r, i) {
        return '<div class="wz-trow" data-i="' + i + '"><input data-k="name" value="' + e(r.name) + '" maxlength="80" aria-label="Bilet türü ' + (i + 1) + ' adı" placeholder="Early Bird"><input data-k="price" value="' + e(r.price) + '" inputmode="decimal" aria-label="Fiyat" placeholder="0"><input data-k="stock" value="' + e(r.stock) + '" inputmode="numeric" aria-label="Adet" placeholder="Sınırsız">' + (rows.length > 1 ? '<button class="icon-btn" type="button" data-rm="' + i + '" aria-label="Bu türü kaldır">' + H.ico('x') + '</button>' : '<span></span>') + '</div>';
      }).join('') + '</div>';
    }
    function go(n) {
      step = n; msg.textContent = '';
      form.querySelectorAll('section[data-step]').forEach(function (x) { x.hidden = +x.getAttribute('data-step') !== n; });
      form.querySelectorAll('.wz-steps li').forEach(function (li) { var k = +li.getAttribute('data-s'); li.className = k === n ? 'on' : k < n ? 'done' : ''; });
      form.querySelector('#wz-s3').textContent = kind === 'rsvp' ? 'Davet' : kind ? 'Biletler' : 'Ayarlar';
      form.querySelector('[data-for="rsvp"]').hidden = kind !== 'rsvp'; form.querySelector('[data-for="sale"]').hidden = !sale();
      form.querySelector('#wz-sale-note').textContent = kind === 'request' ? 'Sayfada herkes önce talep gönderir; onayladığında kişiye özel satın alma linki gider (48 saat geçerli). Davet’ten kitleye gönderilen kişisel linkler doğrudan satın alır.' : 'Etkinliği yayınlayınca biletler satışa çıkar. Kademeli fiyat, gizli tür ve masalar sonra Biletler sekmesinden ayarlanır.';
      back.textContent = n === 1 ? 'Vazgeç' : '← Geri'; next.hidden = n === 1; next.textContent = n === 3 ? 'Etkinliği oluştur' : 'Devam →';
      var f = n === 1 ? form.querySelector('.wz-kind[aria-pressed=true]') || form.querySelector('.wz-kind') : n === 2 ? form.querySelector('#f-title') : form.querySelector(kind === 'rsvp' ? '#f-capacity' : '.wz-trow[data-i] input');
      if (f) f.focus(); dr.querySelector('.body').scrollTop = 0;
    }
    function check2() {
      var t = form.querySelector('#f-title'), d = form.querySelector('#f-date');
      if (!t.value.trim()) { msg.textContent = 'Etkinliğe bir ad verin.'; t.focus(); return false; }
      if (!d.value) { msg.textContent = 'Tarihi girin.'; d.focus(); return false; }
      return true;
    }
    async function submit() {
      var v = H.vals(form), b = { kind: kind, title: v.title, artist: v.artist, support: v.support, date: v.date, time: v.time, endTime: v.endTime, ageLimit: v.ageLimit, venue: v.venue, city: v.city, visibility: v.visibility, invite: { hideVenue: v.visibility === 'private' && !!v.hideVenue, plusOnes: kind === 'rsvp' ? +v.plusOnes || 0 : 0 } };
      if (kind === 'rsvp') b.capacity = v.capacity;
      if (sale()) { b.types = rowsNow(); b.currency = v.currency; b.chain = !!v.chain; if (!b.types.some(function (r) { return r.name && r.price !== ''; })) { msg.textContent = 'En az bir bilet türü girin: adı ve fiyatı (ücretsizse 0).'; return; } }
      H.busy(next, 1, 'Oluşturuluyor…');
      try {
        var img = await H.upload(form.querySelector('#wz-img')); if (img) b.imageId = img;
        var r = await H.api('events', 'POST', b); H.closeLayer(); H.toast('Taslak oluşturuldu', 'ok'); H.go('view=etkinlik&id=' + r.event.id + '&tab=' + (kind === 'rsvp' ? 'ozet' : 'biletler'));
      } catch (err) { msg.textContent = err.message; H.busy(next, 0); }
    }
    form.onclick = function (x) {
      var k = x.target.closest('[data-kind]'), rm = x.target.closest('[data-rm]');
      if (k) { kind = k.getAttribute('data-kind'); form.querySelectorAll('[data-kind]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === k)); }); // a night on request is usually private; the visibility can still be changed
        var vis = form.querySelector('#f-visibility'); if (!vis.dataset.touched) { vis.value = kind === 'request' ? 'private' : 'public'; form.querySelector('#wz-hide').hidden = vis.value !== 'private'; } go(2); return; }
      if (x.target.closest('#wz-add')) { rows = rowsNow(); rows.push({ name: '', price: '', stock: '' }); drawRows(); var ins = form.querySelectorAll('.wz-trow[data-i] input[data-k=name]'); ins[ins.length - 1].focus(); return; }
      if (rm) { rows = rowsNow(); rows.splice(+rm.getAttribute('data-rm'), 1); drawRows(); }
    };
    form.oninput = function () { msg.textContent = ''; }; // a message about a field goes once it is being fixed
    form.onchange = function (x) { if (x.target.id === 'f-visibility') { x.target.dataset.touched = '1'; form.querySelector('#wz-hide').hidden = x.target.value !== 'private'; } };
    form.onsubmit = function (x) { x.preventDefault(); next.click(); };
    back.onclick = function () { if (step === 1) H.closeLayer(); else go(step - 1); };
    next.onclick = function () { if (step === 2) { if (check2()) go(3); } else if (step === 3) submit(); };
    drawRows(); go(1);
  }
})();
