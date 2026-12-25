/* Faturalar (Muhasebe → Faturalar): her ödemenin e-Arşiv / e-Fatura kaydı. Muhasebeciye liste + CSV, ya da Uyumsoft / Paraşüt’ten otomatik kesim. */
(function () {
  var H = HQ, e = H.esc, F = H.field;
  H.parts = H.parts || {};
  var TONE = { manual: 'warn', queued: 'info', working: 'info', issued: 'ok', failed: 'bad', check: 'warn', cancelled: 'archived', void: 'archived' };
  var AUTO = { parasut: 'Paraşüt', uyumsoft: 'Uyumsoft' };
  var BACK = { ok: ['ok', 'Paraşüt bağlandı. Bekleyen faturalar bir sonraki çalışmada kesilir; hemen kesmek için “Şimdi kes”e basın.'], denied: ['warn', 'Paraşüt girişi tamamlanmadı ya da izin verilmedi.'], expired: ['warn', 'Bağlantı isteğinin süresi doldu; “Paraşüt’e bağlan”a yeniden basın.'], failed: ['bad', 'Paraşüt girişi reddetti. Uygulama kimliği, gizli anahtar ve kayıtlı dönüş adresini kontrol edin.'] };
  H.parts.invoices = async function (main, head) {
    var st = { status: H.q().get('st') || 'open', q: '' }, d, ro = H.me.readOnly, back = BACK[H.q().get('parasut')];
    async function load() { d = await H.api('invoices?status=' + encodeURIComponent(st.status) + (st.q ? '&q=' + encodeURIComponent(st.q) : '')); draw(); }
    var M = function (n, cur) { return H.money(n || 0, cur || 'TRY'); };
    function tile(label, value, sub) { return '<div class="stat"><span class="lbl">' + label + '</span><span class="num sm">' + value + '</span>' + (sub ? '<span class="small mute">' + sub + '</span>' : '') + '</div>'; }
    function draw() {
      var s = d.settings, c = d.counts, p = d.parasut, u = d.uyumsoft, L = d.statusLabels, open = (c.manual || 0) + (c.queued || 0) + (c.working || 0) + (c.failed || 0) + (c.check || 0), bad = (c.failed || 0) + (c.check || 0);
      var live = s.mode === 'parasut' ? p.connected && !p.broken : s.mode === 'uyumsoft' ? u.ready && !u.broken : false;
      var banner = s.mode === 'off' ? H.note('warn', '<b>Fatura kesimi kapalı.</b> İnternetten yapılan her bilet satışı için, tutarı ne olursa olsun, fatura (e-Arşiv) kesilmesi gerekiyor. Aşağıdan bir yöntem seçin.')
        : s.mode === 'manual' ? H.note('info', '<b>Faturaları muhasebeciniz kesiyor.</b> Her ödeme burada “Muhasebecide” olarak bekler. CSV’yi muhasebecinize verin; kestiği faturanın numarasını siparişe girin.')
        : s.mode === 'uyumsoft' ? (live ? H.note('ok', '<b>Faturalar Uyumsoft hesabınızdan otomatik kesiliyor.</b> Ödemeden birkaç dakika sonra e-Arşiv (e-Fatura kullanıcısı firmaya e-Fatura) kesilir ve alıcıya PDF linki gider.' + (u.seller ? '' : ' Henüz “Bağlantıyı dene” yapılmadı; aşağıdan deneyin.'))
          : H.note('bad', u.ready ? '<b>Uyumsoft girişi reddedildi.</b> ' + e(u.broken.error) + ' Faturalar sırada bekliyor.' : '<b>Uyumsoft kullanıcısı tanımlı değil.</b> Faturalar sırada bekliyor; aşağıdaki Uyumsoft bölümündeki adımları izleyin.'))
        : live ? H.note('ok', '<b>Faturalar Paraşüt’ten otomatik kesiliyor.</b> Ödemeden birkaç dakika sonra e-Arşiv (e-Fatura kullanıcısı firmaya e-Fatura) kesilir ve alıcıya PDF linki gider.')
        : H.note('bad', '<b>Paraşüt bağlı değil.</b> Faturalar sırada bekliyor; aşağıdaki Paraşüt bölümünden bağlantıyı kurun.');
      var rows = d.invoices.map(function (x) {
        return '<tr class="click" data-inv="' + e(x.key) + '" style="cursor:pointer"><td><b class="num-t">' + e(x.orderNo) + '</b><br><span class="small mute">' + H.fmtTime(x.paidAt) + '</span></td><td>' + e(x.buyer.name) + '<br><span class="small mute">' + (x.buyer.kind === 'company' ? 'VKN ' + e(x.buyer.taxNo) : 'Bireysel') + '</span></td><td class="small">' + e(x.event.title) + (x.kind !== 'sale' ? '<br><span class="mute">' + (x.kind === 'rest' ? 'kapıda alınan kalan' : 'yeniden kesim') + '</span>' : '') + '</td>' +
          '<td class="r"><b>' + M(x.total, x.currency) + '</b><br><span class="small mute">KDV ' + M(x.vat, x.currency) + '</span></td><td>' + (x.number ? '<span class="url" style="color:var(--ink)">' + e(x.number) + '</span><br>' : '') + '<span class="small mute">' + (x.doc === 'e-fatura' ? 'e-Fatura' : x.doc === 'e-arsiv' ? 'e-Arşiv' : AUTO[x.provider] || 'Muhasebeci') + '</span></td>' +
          '<td>' + H.pill(TONE[x.status] || 'archived', L[x.status] || x.status) + (x.open ? ' ' + H.pill('warn', 'İade belgesi') : '') + '</td><td class="r"><button class="btn sm" type="button" data-inv="' + e(x.key) + '">Aç</button></td></tr>';
      }).join('');
      var mon = new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 7);
      main.innerHTML = head + (back ? H.note(back[0], back[1]) + '<div style="height:12px"></div>' : '') + banner +
        '<div class="grid g4" style="margin:16px 0 22px">' + tile('Bekleyen', open, s.mode === 'manual' ? 'muhasebecide' : 'kesilecek') + tile('Kesildi', c.issued || 0) + tile('Sorunlu', bad, bad ? 'hata ya da kontrol' : '') + tile('İade belgesi', c.returns || 0, c.returns ? 'muhasebeci belgelemeli' : '') + '</div>' +
        '<div class="sec"><div class="sec-h"><h2 class="h2">Faturalar</h2><div class="row">' + (ro ? '' : (AUTO[s.mode] && live && open ? '<button class="btn sm pri" type="button" id="iv-run">Şimdi kes</button>' : '') +
          (AUTO[s.mode] && ((c.manual || 0) + (c.queued || 0)) ? '<button class="btn sm" type="button" data-move>Bekleyenleri ' + AUTO[s.mode] + (s.mode === 'parasut' ? '’e' : '’a') + ' aktar</button>' : '') + (s.mode === 'manual' && ((c.queued || 0) + (c.failed || 0)) ? '<button class="btn sm" type="button" data-move>Bekleyenleri muhasebeciye aktar</button>' : '') +
          (s.mode !== 'off' ? '<button class="btn sm" type="button" id="iv-back">Geçmiş siparişleri ekle</button>' : '')) +
          '<label class="sr" for="iv-mon">Ay</label><input type="month" id="iv-mon" value="' + mon + '" style="width:auto;min-height:36px"><a class="btn sm" id="iv-csv" href="/api/hq/invoices/export.csv?from=' + mon + '-01&to=' + mon + '-31">' + H.ico('down') + 'Muhasebeci CSV’si</a></div></div>' +
          '<div class="row" style="margin-bottom:12px">' + H.seg([['open', 'Bekleyen', open], ['issued', 'Kesildi', c.issued || 0], ['failed', 'Hata', c.failed || 0], ['check', 'Kontrol', c.check || 0], ['returns', 'İade belgesi', c.returns || 0], ['', 'Hepsi']], st.status, 'data-st') +
          '<label class="sr" for="iv-q">Ara</label><input id="iv-q" type="search" placeholder="Sipariş, alıcı, VKN, fatura no" value="' + e(st.q) + '" style="max-width:260px;min-height:36px"></div>' +
          (d.invoices.length ? '<div class="card flat"><div class="scroll"><table><thead><tr><th>Sipariş</th><th>Alıcı</th><th>Etkinlik</th><th class="r">Tutar</th><th>Belge</th><th>Durum</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div></div>' + (d.total > d.invoices.length ? '<p class="small dim" style="margin-top:8px">İlk ' + d.invoices.length + ' kayıt gösteriliyor; aramayı daraltın ya da CSV indirin.</p>' : '')
            : '<p class="mute small">' + (s.mode === 'off' ? 'Fatura kesimi açıldığında her ödeme burada listelenir.' : st.q ? 'Eşleşen fatura yok.' : 'Bu listede fatura yok.') + '</p>') + '</div>' +
        settingsForm(s, p, u) +
        '<p class="small dim" style="margin-top:14px">Fiyatlar KDV dahildir: her kalemin KDV’si alıcının ödediği tutarın içinden ayrılır, fatura toplamı ödemeye eşittir. Ücretsiz biletler ve davetiyeler faturalanmaz. İnternet satışında e-Arşiv faturanın alıcıya elektronik iletilmesi gerekir; Uyumsoft ve Paraşüt yöntemlerinde link e-postayla gider, sipariş sayfasında da durur. KDV oranını ve ödeme şeklini mali müşavirinizle teyit edin.</p>';
      wire();
    }
    // The card of the method picked in the form (Uyumsoft unless Paraşüt is picked).
    function showCard(mode) { [].forEach.call(main.querySelectorAll('[data-for]'), function (n) { n.hidden = n.getAttribute('data-for') !== (mode === 'parasut' ? 'parasut' : 'uyumsoft'); }); }
    function uyCard(s, u) {
      var cr = (u.credits || []).map(function (k) { return k.invoice ? H.pill(k.left < 25 ? (k.left <= 0 ? 'bad' : 'warn') : 'ok', e(k.name) + ': ' + k.left + ' fatura hakkı') : H.pill('archived', e(k.name) + ': ' + k.left + (k.unit ? ' ' + e(k.unit) : '')); }).join(' ');
      var sv = u.services ? [u.services.earchive ? 'e-Arşiv açık' : 'e-Arşiv kapalı', u.services.einvoice ? 'e-Fatura açık' : 'e-Fatura kapalı'].join(' · ') : '';
      return '<div class="card" data-for="uyumsoft"><h2 class="h2" style="margin-bottom:4px">Uyumsoft ' + (u.ready ? H.pill('ok', 'Kullanıcı tanımlı') : H.pill('archived', 'Kullanıcı yok')) + '</h2>' +
        '<p class="small dim" style="margin-bottom:14px">' + (u.broken ? '<b style="color:var(--bad)">' + e(u.broken.error) + '</b>' : u.seller ? 'Hesap: <b style="color:var(--ink)">' + e(u.seller.name) + '</b> · ' + (u.seller.id.length === 11 ? 'TCKN ' : 'VKN ') + e(u.seller.id) + (u.seller.taxOffice ? ' · ' + e(u.seller.taxOffice) + ' VD' : '') + (sv ? '<br>' + sv : '') + (u.checkedAt ? '<br>Denendi ' + H.fmtTime(u.checkedAt) + (u.checkedBy ? ' · ' + e(u.checkedBy) : '') : '') : u.ready ? 'Henüz denenmedi.' : 'Bağlı değil.') + '</p>' +
        (cr ? '<div class="row" style="margin-bottom:14px;gap:6px">' + cr + '</div>' : '') +
        '<ol class="small" style="margin:0 0 14px 18px;line-height:1.6"><li>Uyumsoft’tan (müşteri temsilciniz ya da destek) e-Fatura / e-Arşiv için <b>web servis (entegrasyon) kullanıcısı</b> isteyin. Faturalar sizin Uyumsoft hesabınızdan kesilir.</li><li>Gelen kullanıcı adını ve şifreyi Netlify’da <code>UYUMSOFT_USERNAME</code> ve <code>UYUMSOFT_PASSWORD</code> olarak tanımlayın (buraya ya da sohbete yazmayın). Uyumsoft başka bir servis adresi verirse <code>UYUMSOFT_URL</code> olarak ekleyin.</li><li>“Bağlantıyı dene”ye basın: hesabın firma bilgisi ve kalan kontör görünür. Her sipariş bir fatura, yani bir kontör harcar.</li><li>İsterseniz önce “Test sisteminde örnek fatura” ile Uyumsoft’un herkese açık test ortamında örnek bir fatura kesip PDF’ine bakın.</li></ol><div class="form">' +
        F({ name: 'series', label: 'Fatura serisi (isteğe bağlı)', value: s.series, max: 3, ph: 'OFR', attrs: ' autocapitalize="characters" style="text-transform:uppercase"', hint: 'Boşsa Uyumsoft hesabın varsayılan serisini kullanır. Muhasebecinizin kestiği faturalar OFR… diye başlıyorsa OFR yazın.' }) + '</div>' +
        (ro ? '' : '<div class="row" style="margin-top:14px"><button class="btn sm pri" type="button" id="uy-check"' + (u.ready ? '' : ' disabled') + '>Bağlantıyı dene</button><button class="btn sm" type="button" id="uy-sample">Test sisteminde örnek fatura</button></div><div id="uy-out" aria-live="polite"></div>') + '</div>';
    }
    function settingsForm(s, p, u) {
      var env = p.ready ? H.pill('ok', 'Uygulama anahtarları tanımlı') : H.pill('archived', 'Anahtar yok');
      return '<form id="ivf" class="sec"><div class="grid g2"><div class="stack"><div class="card"><h2 class="h2" style="margin-bottom:14px">Fatura yöntemi</h2><fieldset class="pick">' +
        [['manual', 'Muhasebeci keser', 'Her ödeme HQ’da bekler; muhasebeci CSV’den kendi programında keser, numarayı buraya girer. Hemen başlamak için.'], ['uyumsoft', 'Uyumsoft otomatik keser', 'HQ ödemeden sonra faturayı Uyumsoft e-Fatura / e-Arşiv hesabınızdan keser ve alıcıya gönderir. Uyumsoft’tan web servis kullanıcısı gerekir.'], ['parasut', 'Paraşüt otomatik keser', 'HQ ödemeden sonra faturayı Paraşüt’te açar, e-Arşiv / e-Fatura olarak resmileştirir ve alıcıya gönderir. Paraşüt hesabı ve API izni gerekir.'], ['off', 'Kapalı', 'Fatura kaydı tutulmaz. Gerçek satış açıkken önerilmez.']].map(function (x) { return '<label><input type="radio" name="mode" value="' + x[0] + '"' + (s.mode === x[0] ? ' checked' : '') + (ro ? ' disabled' : '') + '><span><b>' + x[1] + '</b><small>' + x[2] + '</small></span></label>'; }).join('') + '</fieldset></div>' +
        '<div class="card"><h2 class="h2" style="margin-bottom:14px">KDV ve kapsam</h2><div class="form">' +
        F({ name: 'ticketVat', label: 'Bilet KDV oranı', type: 'select', value: s.ticketVat, options: d.vatRates.map(function (v) { return [v, '%' + v]; }), hint: 'Konser ve parti girişleri genel orandadır (%20). Tiyatro, sinema gibi girişler %10 olabilir.' }) +
        F({ name: 'feeVat', label: 'Hizmet bedeli KDV oranı', type: 'select', value: s.feeVat, options: d.vatRates.map(function (v) { return [v, '%' + v]; }) }) +
        F({ name: 'door', type: 'check', label: 'Kapı satışları ve kapıda alınan kalanlar', value: s.door, full: 1, hint: 'Kapıda nakit ya da kartla alınan bilet parası için de fatura kaydı açılır. Kapıda yazar kasa fişi veriliyorsa kapalı bırakın.' }) +
        F({ name: 'tables', type: 'check', label: 'Masa ödemeleri (depozito ve tam ödeme)', value: s.tables, full: 1, hint: 'Masa parası mekân adına alınıyorsa faturayı mekân keser; More Life’ın geliriyse açın. Muhasebecinizle karar verin.' }) +
        F({ name: 'payType', label: 'e-Arşiv ödeme şekli (internet satışı)', type: 'select', value: s.payType, options: d.payTypes, full: 1 }) + F({ name: 'payPlatform', label: 'Ödeme aracısı adı', value: s.payPlatform, max: 60 }) +
        F({ name: 'city', label: 'Adresi bilinmeyen alıcı için il', value: s.city, max: 60, hint: 'Bireysel alıcıdan adres istenmiyor.' }) + F({ name: 'district', label: 'İlçe', value: s.district, max: 60 }) + '</div></div></div>' +
        '<div class="stack">' + uyCard(s, u) + '<div class="card" data-for="parasut"><h2 class="h2" style="margin-bottom:4px">Paraşüt ' + env + '</h2><p class="small dim" style="margin-bottom:14px">' + (p.connected ? (p.broken ? '<b style="color:var(--bad)">' + e(p.broken.error) + '</b>' : 'Bağlı · ' + H.fmtTime(p.connectedAt) + (p.by ? ' · ' + e(p.by) : '')) : 'Bağlı değil.') + '</p>' +
        '<ol class="small" style="margin:0 0 14px 18px;line-height:1.6"><li>Paraşüt’te e-Fatura / e-Arşiv kullanıcısı olun (muhasebeciniz bilir).</li><li><a class="link" href="https://devhub.parasut.com/api-basvuru" target="_blank" rel="noopener">devhub.parasut.com</a>’dan API başvurusu yapın; dönüş adresi olarak şunu yazın:<br><code style="word-break:break-all">' + e(p.callback) + '</code> <button class="btn sm ghost" type="button" data-copy="' + e(p.callback) + '" data-copied="Adres kopyalandı">' + H.ico('copy') + 'Kopyala</button></li><li>Gelen <code>CLIENT_ID</code> ve <code>CLIENT_SECRET</code>’ı Netlify’da <code>PARASUT_CLIENT_ID</code> ve <code>PARASUT_CLIENT_SECRET</code> olarak tanımlayın (buraya ya da sohbete yazmayın).</li><li>Firma numarasını girip kaydedin, sonra “Paraşüt’e bağlan”a basın.</li></ol><div class="form">' +
        F({ name: 'companyId', label: 'Paraşüt firma numarası', value: s.companyId, max: 20, attrs: ' inputmode="numeric"', hint: 'Paraşüt’e girince adres çubuğundaki sayı (ör. app.parasut.com/123456).' }) +
        F({ name: 'accountId', label: 'Tahsilat hesabı numarası (isteğe bağlı)', value: s.accountId, max: 20, attrs: ' inputmode="numeric"', hint: 'Doluysa ödeme faturaya bu kasa / banka hesabına tahsil edildi diye işlenir (iyzico hesabı gibi).' }) + '</div>' +
        (ro ? '' : '<div class="row" style="margin-top:14px">' + (p.connected ? '<button class="btn sm ghost" type="button" id="pr-off">Bağlantıyı kaldır</button>' + (p.broken ? '<button class="btn sm pri" type="button" id="pr-on">Yeniden bağlan</button>' : '') : '<button class="btn sm pri" type="button" id="pr-on"' + (p.ready ? '' : ' disabled') + '>Paraşüt’e bağlan</button>') + '</div>') + '</div></div></div>' +
        (ro ? '' : '<div class="savebar"><span class="small mute">Yöntem değişince bekleyen faturalar kendiliğinden taşınmaz; listedeki “aktar” düğmesini kullanın.</span><div class="row"><p class="msg bad" role="alert"></p><button class="btn pri" type="submit">Kaydet</button></div></div>') + '</form>';
    }
    function wire() {
      var f = main.querySelector('#ivf'), q = main.querySelector('#iv-q'), mo = main.querySelector('#iv-mon'), timer;
      showCard(d.settings.mode);
      if (f) [].forEach.call(f.querySelectorAll('[name=mode]'), function (r) { r.onchange = function () { showCard(r.value); }; });
      if (q) q.oninput = function () { clearTimeout(timer); timer = setTimeout(function () { st.q = q.value.trim(); load().then(function () { var n = main.querySelector('#iv-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }); }, 300); };
      if (mo) mo.onchange = function () { if (mo.value) main.querySelector('#iv-csv').href = '/api/hq/invoices/export.csv?from=' + mo.value + '-01&to=' + mo.value + '-31'; };
      if (f) f.onsubmit = async function (x) {
        x.preventDefault(); var b = f.querySelector('button[type=submit]'), v = H.vals(f); v.mode = (f.querySelector('[name=mode]:checked') || {}).value || 'off';
        H.busy(b, 1); try { await H.api('invoices/settings', 'PUT', v); H.toast('Fatura ayarları kaydedildi', 'ok'); back = null; await load(); } catch (err) { f.querySelector('.msg').textContent = err.message; H.busy(b, 0); }
      };
      main.onclick = async function (x) {
        var t = x.target, k;
        try {
          if ((k = t.closest('[data-st]'))) { st.status = k.getAttribute('data-st'); return load(); }
          if ((k = t.closest('[data-inv]'))) return open(k.getAttribute('data-inv'));
          if (t.closest('#iv-run')) { var rb = t.closest('#iv-run'); H.busy(rb, 1, 'Kesiliyor…'); var r = await H.api('invoices/run', 'POST', {}); H.toast((r.issued || 0) + ' fatura kesildi' + (r.failed ? ', ' + r.failed + ' hata' : '') + (r.waiting ? ', ' + r.waiting + ' bekliyor' : ''), r.failed ? 'bad' : 'ok'); return load(); }
          if (t.closest('[data-move]')) { var mv = await H.api('invoices/move', 'POST', {}); H.toast(mv.moved + ' fatura aktarıldı', 'ok'); return load(); }
          if (t.closest('#iv-back')) return backfill();
          if (t.closest('#uy-check')) { var ub = t.closest('#uy-check'); H.busy(ub, 1, 'Deneniyor…'); try { var ur = await H.api('invoices/uyumsoft/check', 'POST', {}); H.toast('Uyumsoft bağlantısı çalışıyor: ' + ((ur.uyumsoft.seller || {}).name || 'hesap okundu'), 'ok'); await load(); } catch (err) { H.busy(ub, 0); throw err; } return; }
          if (t.closest('#uy-sample')) return sample(t.closest('#uy-sample'));
          if (t.closest('#pr-on')) { var c = await H.api('invoices/parasut/connect', 'POST', {}); location.href = c.url; return; }
          if (t.closest('#pr-off')) { if (await H.modal({ title: 'Paraşüt bağlantısı kaldırılsın mı?', text: 'Faturalar kesilmez, sırada bekler. Paraşüt’teki kayıtlar silinmez.', ok: 'Kaldır', danger: 1 })) { await H.api('invoices/parasut/disconnect', 'POST', {}); H.toast('Bağlantı kaldırıldı', 'ok'); await load(); } }
        } catch (err) { H.toast(err.message, 'bad'); }
      };
    }
    // An example invoice on Uyumsoft's test system; its PDF opens from the result.
    async function sample(btn) {
      var out = main.querySelector('#uy-out'); H.busy(btn, 1, 'Kesiliyor…');
      try {
        var r = await H.api('invoices/uyumsoft/sample', 'POST', {}), link = '';
        if (r.pdf) { var raw = atob(r.pdf), buf = new Uint8Array(raw.length); for (var i = 0; i < raw.length; i++) buf[i] = raw.charCodeAt(i); link = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' })); }
        out.innerHTML = '<div style="margin-top:14px">' + H.note('ok', '<b>Uyumsoft örnek faturayı kabul etti.</b> No <b class="url" style="white-space:nowrap">' + e(r.number || '—') + '</b> · ' + (r.scenario === 'eInvoice' ? 'e-Fatura' : 'e-Arşiv') + ' · ' + M(r.total) + '<br><span class="small">Satıcı test hesabının firması (' + e(r.seller) + '), alıcı örnek bir kişi; gerçek fatura değildir. ETTN ' + e(r.id) + '</span>') + (link ? '<div class="row" style="margin-top:10px"><a class="btn sm" href="' + link + '" target="_blank" rel="noopener">' + H.ico('ext') + 'Örnek PDF’i aç</a></div>' : '<p class="small dim" style="margin-top:8px">PDF henüz hazır değil; birkaç saniye sonra tekrar deneyebilirsiniz.</p>') + '</div>';
      } catch (err) { out.innerHTML = '<div style="margin-top:14px">' + H.note('bad', '<b>Uyumsoft örnek faturayı kabul etmedi.</b> ' + e(err.message)) + '</div>'; }
      H.busy(btn, 0);
    }
    function backfill() {
      var dr = H.drawer({ title: 'Geçmiş siparişleri ekle', body: '<form class="form" id="bff"><p class="mute f full">Seçtiğiniz günden bu yana ödenmiş ve henüz fatura kaydı olmayan siparişler listeye eklenir (fatura yöntemi açıkken gelenler zaten listede).</p>' + F({ name: 'from', label: 'Şu günden itibaren', type: 'date', required: 1, full: 1, value: (d.settings.since || '').slice(0, 10) }) + '<p class="msg bad f full" role="alert"></p></form>', foot: '<button class="btn pri" type="submit" form="bff">Ekle</button>' });
      dr.querySelector('#bff').onsubmit = async function (x) { x.preventDefault(); var b = dr.querySelector('button[type=submit]'); H.busy(b, 1, 'Ekleniyor…'); try { var r = await H.api('invoices/backfill', 'POST', H.vals(this)); H.closeLayer(); H.toast(r.added + ' fatura kaydı eklendi' + (r.more ? '; devamı için tekrar basın' : ''), 'ok'); await load(); } catch (err) { this.querySelector('.msg').textContent = err.message; H.busy(b, 0); } };
    }
    async function open(key) {
      var r = await H.api('invoices/' + key), x = r.invoice, L = r.statusLabels, cur = x.currency, b = x.buyer, closed = ['issued', 'void', 'cancelled'].indexOf(x.status) > -1, M2 = function (n) { return M(n, cur); };
      var lines = '<div class="scroll"><table><thead><tr><th>Kalem</th><th class="r">Adet</th><th class="r">Birim (KDV dahil)</th><th class="r">KDV</th><th class="r">Toplam</th></tr></thead><tbody>' + x.lines.map(function (l) { return '<tr><td>' + e(l.name) + '</td><td class="r">' + l.qty + '</td><td class="r">' + M2(l.gross) + '</td><td class="r">%' + l.vat + '<br><span class="small mute">' + M2(l.lineVat) + '</span></td><td class="r"><b>' + M2(l.lineGross) + '</b></td></tr>'; }).join('') +
        '<tr><td colspan="4" class="r mute">KDV hariç ' + M2(x.net) + ' · KDV ' + M2(x.vat) + '</td><td class="r"><b>' + M2(x.total) + '</b></td></tr></tbody></table></div>';
      var waiting = x.status === 'working' || (x.p && x.p.sending);
      var markForm = !closed && !waiting && !ro ? '<h3 class="h2" style="margin:20px 0 8px">Kesildi olarak işaretle</h3><form class="form" id="mkf">' + F({ name: 'number', label: 'Fatura no', required: 1, max: 20, ph: 'OFR2026000000012' }) + F({ name: 'doc', label: 'Belge', type: 'select', options: [['e-arsiv', 'e-Arşiv'], ['e-fatura', 'e-Fatura']], value: b.kind === 'company' ? 'e-fatura' : 'e-arsiv' }) + F({ name: 'pdf', label: 'PDF linki (isteğe bağlı)', type: 'url', full: 1, ph: 'https://', hint: 'Verilirse alıcının sipariş sayfasında “Fatura” linki çıkar.' }) + F({ name: 'send', type: 'check', label: 'PDF linkini alıcıya e-postayla gönder', value: false, full: 1 }) + '<p class="msg bad f full" role="alert"></p><div class="f full"><button class="btn pri" type="submit">Kaydet</button></div></form>' : '';
      var openRet = (x.returns || []).filter(function (t) { return !t.done; });
      var dr = H.drawer({ title: x.orderNo + ' · ' + (L[x.status] || x.status), body:
        '<dl class="kv"><dt>Durum</dt><dd>' + H.pill(TONE[x.status] || 'archived', L[x.status] || x.status) + (x.number ? ' <b class="url" style="color:var(--ink)">' + e(x.number) + '</b>' : '') + (x.doc ? ' · ' + (x.doc === 'e-fatura' ? 'e-Fatura' : 'e-Arşiv') : '') + '</dd>' +
        (x.error ? '<dt>Hata</dt><dd style="color:var(--bad)">' + e(x.error) + '</dd>' : '') + (x.note ? '<dt>Not</dt><dd>' + e(x.note) + '</dd>' : '') +
        '<dt>Alıcı</dt><dd>' + e(b.name) + (b.kind === 'company' ? '<br><span class="small mute">VKN/TCKN ' + e(b.taxNo) + (b.taxOffice ? ' · ' + e(b.taxOffice) + ' VD' : '') + '<br>' + e([b.address, b.city].filter(Boolean).join(', ')) + '<br>İletişim: ' + e(b.person) + '</span>' : '<br><span class="small mute">Bireysel' + (b.abroad ? ' · yurt dışı' : '') + '</span>') + '<br><span class="small mute">' + e([b.email, b.phone].filter(Boolean).join(' · ')) + '</span></dd>' +
        '<dt>Ödeme</dt><dd>' + H.fmtTime(x.paidAt) + ' · ' + e(x.method) + (x.payRef ? '<br><span class="small mute url">' + e(x.payRef) + '</span>' : '') + (cur !== 'TRY' ? '<br><span class="small mute">' + cur + ' · TCMB kuru ' + (x.rate || 'alınamadı') + '</span>' : '') + '</dd>' +
        (x.provider === 'uyumsoft' && x.p && x.p.id ? '<dt>ETTN</dt><dd><span class="small url">' + e(x.p.id) + '</span>' + (x.p.state ? '<br><span class="small mute">Uyumsoft durumu: ' + e(x.p.state) + '</span>' : '') + '</dd>' : '') +
        '<dt>Etkinlik</dt><dd>' + e(x.event.title) + (x.event.date ? ' · ' + H.fmtDate(x.event.date) : '') + '</dd>' + (x.issuedAt ? '<dt>Kesim</dt><dd>' + H.fmtTime(x.issuedAt) + (x.issuedBy ? ' · ' + e(x.issuedBy) : '') + '</dd>' : '') + (x.mail ? '<dt>E-posta</dt><dd>' + (x.mail.status === 'sent' ? 'Alıcıya gönderildi · ' + H.fmtTime(x.mail.at) : 'Gönderilemedi') + '</dd>' : '') + '</dl>' +
        '<h3 class="h2" style="margin:20px 0 8px">Kalemler</h3>' + lines +
        (openRet.length ? '<h3 class="h2" style="margin:20px 0 8px">Belgelenecek iade</h3>' + H.note('warn', 'Fatura kesildikten sonra <b>' + M2(openRet.reduce(function (n, t) { return n + t.amount; }, 0)) + '</b> iade edildi. ' + (openRet.some(function (t) { return t.fresh; }) && x.provider === 'manual' ? 'Fatura ' + r.cancelDays + ' gün içinde kesilmiş: muhasebe programınızda iptal edip kalan tutar için yeniden kesebilirsiniz.' : 'Muhasebeci iadeyi belgelemeli (iade faturası ya da gider pusulası).')) : '') +
        markForm,
        foot: (ro ? '' : (x.status === 'issued' && x.hasPdf ? '<a class="btn" href="/api/hq/invoices/' + e(x.key) + '/pdf" target="_blank" rel="noopener">' + H.ico('ext') + 'PDF</a><button class="btn" type="button" id="iv-send">Alıcıya gönder</button>' : '') +
          (['failed', 'check'].indexOf(x.status) > -1 && AUTO[x.provider] ? '<button class="btn pri" type="button" id="iv-retry">Tekrar dene</button>' : '') +
          (openRet.length ? '<button class="btn" type="button" id="iv-ret">İade belgelendi</button>' : '') + (openRet.length && x.provider === 'manual' ? '<button class="btn" type="button" id="iv-re">Programda iptal ettim, yeniden kes</button>' : '')) + '<a class="btn ghost" href="/hq?view=etkinlik&id=' + e(x.eventId) + '&tab=biletler" data-nav="view=etkinlik&id=' + e(x.eventId) + '&tab=biletler">Siparişe git</a>' });
      var act = async function (path, msg, data) { try { await H.api('invoices/' + key + '/' + path, 'POST', data || {}); H.closeLayer(); H.toast(msg, 'ok'); if (path === 'retry') { await H.api('invoices/run', 'POST', {}).catch(function () {}); } await load(); } catch (err) { H.toast(err.message, 'bad'); } };
      var bind = function (id, fn) { var el = dr.querySelector(id) || document.querySelector(id); if (el) el.onclick = fn; };
      bind('#iv-retry', function () { act('retry', 'Fatura yeniden sıraya alındı'); });
      bind('#iv-send', function () { act('send', 'Fatura linki alıcıya gönderildi'); });
      bind('#iv-ret', async function () { if (await H.modal({ title: 'İade belgelendi mi?', text: 'Muhasebeci iade faturasını ya da gider pusulasını düzenlediyse işaretleyin.', ok: 'Belgelendi' })) act('returned', 'İade belgelendi olarak işaretlendi'); });
      bind('#iv-re', async function () { if (await H.modal({ title: 'Fatura programda iptal edildi mi?', text: 'Bu kayıt iptal olarak kapanır; siparişte kalan tutar için muhasebeciye yeni bir fatura kaydı açılır.', ok: 'Evet, yeniden kes' })) act('reissue', 'Yeni fatura kaydı açıldı'); });
      var mk = dr.querySelector('#mkf'); if (mk) mk.onsubmit = async function (y) { y.preventDefault(); var bt = mk.querySelector('button[type=submit]'); H.busy(bt, 1); try { await H.api('invoices/' + key + '/mark', 'POST', H.vals(mk)); H.closeLayer(); H.toast('Fatura kesildi olarak işaretlendi', 'ok'); await load(); } catch (err) { mk.querySelector('.msg').textContent = err.message; H.busy(bt, 0); } };
    }
    await load();
  };
})();
