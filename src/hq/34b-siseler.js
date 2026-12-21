/* Etkinlik · Masalar · Şişe ön siparişi: masa sahibi gelmeden ne içeceğini seçer, şişeler masada hazır bekler.
   Menü ve minimumlar burada tutulur; her masanın kendi linki WhatsApp’tan gider; seçimler ve hazırlık listesi burada toplanır. */
(function () {
  var H = HQ, e = H.esc, ZONE = { backstage: 'Backstage', standard: 'Normal masa' }, SRC = { manual: 'Elle eklendi', request: 'Onaylı masa talebi', bought: 'Satın alındı' };
  var CATS = ['Vodka', 'Tequila', 'Gin', 'Champagne', 'Whisky', 'Malt', 'Rum & Cognac', 'Liqueur', 'Wine', 'Other'];
  H.parts.bottles = async function (root, eventId) {
    var d, can = H.me.role !== 'viewer', q = '', base = 'bottles/' + eventId;
    function cur() { return d.settings.currency; }
    // the minimum is a spend or a number of bottles, as the event counts it
    function spend() { return d.settings.unit === 'spend'; }
    function mn(n) { return spend() ? H.money(n, cur()) : n; }
    function cap() { return spend() ? 10000000 : 40; }
    function lines(o) { return o.items.map(function (i) { return i.qty + '× ' + i.name; }).join(' · '); }
    // where the WhatsApp message to a table stands, in a few words
    function waLine(r) {
      var x = r.wa; if (!x) return r.phone ? 'Mesaj henüz gönderilmedi' : 'Telefon yok: linki kopyalayıp kendiniz iletin';
      if (x.status !== 'sent') return '<span style="color:var(--bad)">Gönderilemedi: ' + e(x.error || '') + '</span>';
      var st = x.dlv === 'read' ? 'okundu' : x.dlv === 'delivered' ? 'ulaştı' : x.dlv === 'failed' ? '<span style="color:var(--bad)">ulaşmadı' + (x.dlvWhy ? ': ' + e(x.dlvWhy) : '') + '</span>' : 'gönderildi';
      return 'WhatsApp ' + st + ' · ' + H.fmtTime(x.at) + (x.n > 1 ? ' · ' + x.n + ' kez' : '');
    }
    function tableRow(r) {
      var o = r.order, acts = '';
      if (can && !o && r.phone && d.settings.on && d.wa.ready && !d.locked) acts += '<button class="btn sm' + (r.wa && r.wa.status === 'sent' ? '' : ' pri') + '" type="button" data-send="' + e(r.key) + '">' + (r.wa && r.wa.status === 'sent' ? 'Hatırlat' : 'Gönder') + '</button>';
      if (r.url) acts += '<button class="btn sm" type="button" data-copy="' + e(r.url) + '" data-copied="Masanın şişe linki kopyalandı">' + H.ico('copy') + 'Link</button>';
      if (can && d.settings.items.length) acts += '<button class="btn sm" type="button" data-order="' + e(r.key) + '">' + (o ? 'Düzenle' : 'Seçimi yaz') + '</button>';
      if (can) acts += '<button class="btn sm ghost" type="button" data-min="' + e(r.key) + '" title="Bu masanın minimumunu değiştir">Min ' + mn(r.min) + '</button>';
      return '<div class="item"><span class="av' + (o ? ' in' : '') + '">' + H.initials(r.name) + '</span><div class="main"><div class="row"><span class="t">' + e(r.name) + '</span>' + (r.label ? '<span class="pill plain">' + e(r.label) + '</span>' : '') + H.pill(r.zone === 'backstage' ? 'info' : 'plain', ZONE[r.zone]) + '<span class="pill plain">' + r.people + ' kişi</span>' + (can ? '' : '<span class="pill plain">min ' + mn(r.min) + '</span>') +
        (o ? H.pill(r.under ? 'warn' : 'ok', (spend() ? H.money(o.spend, cur()) + ' · ' : '') + o.counted + ' şişe' + (o.bottles > o.counted ? ' + ' + (o.bottles - o.counted) + ' ekstra' : '') + (r.under ? ' · minimumun altında' : '')) : H.pill('pending', 'Bekliyor')) + '</div>' +
        (o ? '<span class="small">' + e(lines(o)) + (o.total ? ' <span class="dim">· ' + H.money(o.total, cur()) + '</span>' : '') + '</span>' + (o.mixers.length ? '<span class="small mute">Mikser: ' + e(o.mixers.join(', ')) + '</span>' : '') + (o.note ? '<span class="small">Not: “' + e(o.note) + '”</span>' : '') + '<span class="small dim">' + (o.by === 'guest' ? 'Misafir seçti' : e(o.by) + ' yazdı') + ' · ' + H.fmtTime(o.updatedAt) + '</span>'
          : '<span class="small mute">' + waLine(r) + (r.openedAt ? ' · linki açtı' : '') + '</span>') +
        '<span class="small dim">' + SRC[r.src] + (r.minOwn ? ' · bu rezervasyona özel minimum' : r.minPlan ? ' · plandaki masanın minimumu' : '') + '</span></div><div class="acts">' + acts + '</div></div>';
    }
    function menuRow(i) {
      return '<tr data-id="' + e(i.id || '') + '"><td><input data-f="name" value="' + e(i.name || '') + '" maxlength="80" placeholder="Şişe adı" aria-label="Şişe adı"></td><td><input data-f="cat" value="' + e(i.cat || '') + '" maxlength="40" list="bt-cats" placeholder="Kategori" aria-label="Kategori"></td><td><input data-f="price" value="' + (i.price || '') + '" inputmode="decimal" placeholder="0" aria-label="Fiyat" style="min-width:96px"></td><td style="white-space:nowrap"><label class="check" style="margin:0"><input type="checkbox" data-f="count"' + (i.extra ? '' : ' checked') + '><span>Sayılır</span></label></td><td style="white-space:nowrap"><label class="check" style="margin:0"><input type="checkbox" data-f="off"' + (i.off ? ' checked' : '') + '><span>Yok</span></label></td><td><button class="btn sm ghost" type="button" data-rm aria-label="Satırı sil">' + H.ico('x') + '</button></td></tr>';
    }
    function readMenu() {
      return Array.prototype.map.call(root.querySelectorAll('#bt-menu tbody tr'), function (tr) { var g = function (f) { return tr.querySelector('[data-f=' + f + ']'); }; return { id: tr.getAttribute('data-id') || '', name: g('name').value.trim(), cat: g('cat').value.trim(), price: g('price').value.trim(), off: g('off').checked, extra: !g('count').checked }; }).filter(function (x) { return x.name; });
    }
    function draw() {
      var s = d.settings, T = d.totals, f = q.trim().toLocaleLowerCase('tr'), rows = d.tables.filter(function (r) { return !f || (r.name + ' ' + r.label + ' ' + ZONE[r.zone] + ' ' + (r.order ? lines(r.order) : '')).toLocaleLowerCase('tr').indexOf(f) > -1; });
      var fresh = d.tables.filter(function (r) { return !r.order && r.phone && !(r.wa && r.wa.status === 'sent'); }).length, again = d.tables.filter(function (r) { return !r.order && r.phone && r.wa && r.wa.status === 'sent'; }).length, noPhone = d.tables.filter(function (r) { return !r.order && !r.phone; }).length;
      var cell = function (n, l) { return '<div><b>' + n + '</b><span>' + l + '</span></div>'; }, sendOk = can && s.on && d.wa.ready && !d.locked;
      var hasMenu = s.items.length > 0;
      root.innerHTML =
        '<div class="card" style="margin-bottom:16px"><div class="row between" style="margin-bottom:6px"><h2 class="h2">Şişe ön siparişi ' + H.pill(s.on ? 'ok' : 'archived', s.on ? 'Açık' : 'Kapalı') + '</h2>' + (can && hasMenu ? '<button class="btn sm' + (s.on ? '' : ' pri') + '" type="button" id="bt-on">' + (s.on ? 'Kapat' : 'Aç') + '</button>' : '') + '</div>' +
        '<p class="small mute" style="margin-bottom:14px;max-width:76ch">Masa sahibine WhatsApp’tan kendi linki gider; ne içeceğini seçer, şişeleri geldiğinde masada hazır olur. Masanın minimumuna (harcama limiti ya da şişe sayısı) ulaşmadan onaylayamaz. Ödeme alınmaz; seçim mekândaki hesaba yazılır. Mekân, portalında her masanın şişelerini ve toplam hazırlık listesini görür.</p>' +
        (hasMenu ? '<div class="ev-funnel" style="margin-bottom:14px">' + cell(T.tables, 'Masa') + cell(T.chosen, 'Seçti') + cell(T.waiting, 'Bekliyor') + cell(T.bottles, 'Şişe') + (T.total ? cell(H.money(T.total, cur()), 'Tahmini tutar') : '') + '</div>' : '') +
        (!hasMenu ? H.note('', 'Önce aşağıdan şişe menüsünü girin' + (d.preset ? ' ya da hazır listeyi yükleyin' : '') + '; sonra ön siparişi açıp masalara gönderebilirsiniz.')
          : !s.on ? H.note('', 'Ön sipariş kapalı: linkler açılır ama misafir seçim yapamaz. Menü hazırsa “Aç”a basın.')
          : d.locked ? H.note('warn', 'Seçim süresi doldu (' + H.fmtTime(d.lockAt) + '). Misafirler artık değiştiremez; siz “Düzenle” ile yazabilirsiniz.')
          : !d.wa.ready ? H.note('warn', e(d.wa.why) + ' O zamana kadar her masanın linkini kopyalayıp kendiniz iletebilirsiniz.')
          : '<p class="small dim">Mesajlar <b>' + e(d.wa.line) + '</b> hattından gider.' + (d.lockAt ? ' Misafir seçimini ' + H.fmtTime(d.lockAt) + '’e kadar değiştirebilir.' : '') + '</p>') +
        (hasMenu ? '<div class="row" style="margin-top:14px">' + (sendOk ? '<button class="btn pri" type="button" data-all="new"' + (fresh ? '' : ' disabled') + '>' + H.ico('chat') + 'Masalara gönder' + (fresh ? ' (' + fresh + ')' : '') + '</button><button class="btn" type="button" data-all="remind"' + (again ? '' : ' disabled') + '>Seçmeyenlere hatırlat' + (again ? ' (' + again + ')' : '') + '</button>' : '') + '<a class="btn" href="/api/hq/bottles/' + eventId + '/prep.csv">' + H.ico('down') + 'Liste (CSV)</a></div>' + (noPhone && s.on ? '<p class="small dim" style="margin-top:8px">' + noPhone + ' masada telefon yok; onlara linki kopyalayıp kendiniz iletin.</p>' : '') : '') + '</div>' +

        (hasMenu ? '<div class="row" style="margin-bottom:10px"><label class="search" style="max-width:none;flex:1"><span class="sr">Ara</span>' + H.ico('search') + '<input type="search" id="bt-q" placeholder="İsim, masa ya da şişe" value="' + e(q) + '"></label></div>' +
          (rows.length ? '<div class="card flat" style="margin-bottom:16px"><div class="list">' + rows.map(tableRow).join('') + '</div></div>' : '<div style="margin-bottom:16px">' + H.empty('qr', f ? 'Eşleşen masa yok' : 'Henüz masa yok', f ? '' : 'Satılan, onaylanan ya da elle eklediğiniz masalar burada listelenir.') + '</div>') +
          (T.prep.length ? '<div class="card" style="margin-bottom:16px"><h2 class="h2" style="margin-bottom:4px">Hazırlık listesi</h2><p class="small mute" style="margin-bottom:12px">Seçim yapan ' + T.chosen + ' masanın toplamı. Mekân aynı listeyi portalında görür.</p><div class="scroll"><table><thead><tr><th>Şişe</th><th>Kategori</th><th>Adet</th></tr></thead><tbody>' + T.prep.map(function (p) { return '<tr><td><b>' + e(p.name) + '</b></td><td class="small mute">' + e(p.cat) + '</td><td><b>' + p.qty + '</b></td></tr>'; }).join('') + '</tbody></table></div>' + (T.mixers.length ? '<p class="small mute" style="margin-top:12px">Mikser isteyen masa sayısı: ' + T.mixers.map(function (m) { return e(m.name) + ' <b style="color:var(--ink)">' + m.tables + '</b>'; }).join(' · ') + '</p>' : '') + '</div>' : '') : '') +

        '<form class="card" id="bt-f"><details' + (hasMenu ? '' : ' open') + '><summary class="h2" style="cursor:pointer">Menü ve kurallar' + (hasMenu ? ' <span class="small mute" style="font-weight:400">· ' + s.items.filter(function (i) { return !i.off; }).length + ' şişe · backstage ' + mn(s.min.backstage) + ', normal ' + mn(s.min.standard) + (Object.keys(s.planMins).length ? ', ' + Object.keys(s.planMins).length + ' masa özel' : '') + '</span>' : '') + '</summary>' +
        '<div class="form" style="margin-top:16px">' + H.field({ name: 'unit', label: 'Minimum neye göre', type: 'select', value: s.unit, full: 1, options: [['spend', 'Harcama limiti (tutar)'], ['bottles', 'Şişe sayısı']], hint: 'Değiştirip kaydederseniz tüm minimumlar o ölçünün varsayılanına döner; sonra düzenleyebilirsiniz.' }) + H.field({ name: 'minB', label: 'Backstage minimum (' + (spend() ? cur() : 'şişe') + ')', type: 'number', value: s.min.backstage, attrs: ' min="0" max="' + cap() + '" inputmode="numeric"' }) + H.field({ name: 'minS', label: 'Normal masa minimum (' + (spend() ? cur() : 'şişe') + ')', type: 'number', value: s.min.standard, attrs: ' min="0" max="' + cap() + '" inputmode="numeric"', hint: 'Backstage olmayan her masa' }) +
        H.field({ name: 'lockHours', label: 'Seçim kapanışı (etkinlikten kaç saat önce)', type: 'number', value: s.lockHours, attrs: ' min="0" max="240" inputmode="numeric"', hint: 'Sonrasında misafir değiştiremez; liste mekân için sabitlenir.' }) + H.field({ name: 'currency', label: 'Para birimi', type: 'select', value: s.currency, options: [['TRY', 'TRY ₺'], ['EUR', 'EUR €'], ['USD', 'USD $']] }) +
        H.field({ name: 'showPrices', type: 'check', value: s.showPrices || spend(), full: 1, label: 'Misafir fiyatları görsün', hint: spend() ? 'Harcama limitinde fiyatlar her zaman görünür; misafir tutarı görmeden limiti dolduramaz.' : 'Kapalıyken misafir yalnızca şişe adlarını görür; tutarlar HQ’da kalır.' }) + '</div>' +
        (d.planTables.length ? '<h3 class="h2" style="margin:18px 0 4px">Masaya özel minimumlar</h3><p class="small dim" style="margin-bottom:10px">“Backstage” işaretli masaya oturtulan rezervasyon backstage sayılır. Bir masa alanından farklı başlıyorsa sayısını yazın; boş bırakılan masa alanının minimumuyla gider.</p><div id="bt-plan" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:8px">' + d.planTables.map(function (t) { return '<label class="small" style="display:flex;flex-direction:column;gap:4px">' + e(t.label) + '<input type="number" min="0" max="' + cap() + '" inputmode="numeric" data-plan="' + e(t.id) + '" value="' + (t.min == null ? '' : t.min) + '" placeholder="alan" style="min-height:38px"><span class="check" style="margin:0"><input type="checkbox" data-back="' + e(t.id) + '"' + (t.back ? ' checked' : '') + '><span>Backstage</span></span></label>'; }).join('') + '</div>' : '') +
        '<div class="row between" style="margin:18px 0 8px"><h3 class="h2">Şişe menüsü</h3><div class="row">' + (can && d.preset ? '<button class="btn sm" type="button" id="bt-preset">' + e(d.preset.name) + ' yükle (' + d.preset.count + ')</button>' : '') + (can ? '<button class="btn sm" type="button" id="bt-paste">Excel’den yapıştır</button><button class="btn sm" type="button" id="bt-add">' + H.ico('plus') + 'Şişe ekle</button>' : '') + '</div></div>' +
        '<datalist id="bt-cats">' + CATS.map(function (c) { return '<option value="' + c + '">'; }).join('') + '</datalist>' +
        '<div class="scroll"><table id="bt-menu"><thead><tr><th>Şişe</th><th>Kategori</th><th>Fiyat</th><th>Minimuma</th><th>Stok</th><th></th></tr></thead><tbody>' + s.items.map(menuRow).join('') + '</tbody></table></div>' +
        '<p class="small dim" style="margin:8px 0 14px">Misafir sayfasında kategoriler sekme olur, şişeler bu sırayla görünür. Minimumu yalnızca “Sayılır” işaretli şişeler doldurur (sert içki); işaretsizler (şampanya, likör) ekstra olarak seçilir. “Yok” işaretli şişe misafire gösterilmez; daha önce seçen masada kalır. Fiyatı boş bırakılan şişe fiyatsız görünür.</p>' +
        '<div class="form">' + H.field({ name: 'mixers', label: 'Mikserler', value: s.mixers.join(', '), full: 1, ph: 'Tonic, Soda, Red Bull, Cranberry', hint: 'Virgülle ayırın. Misafir şişelerin yanında hangilerini istediğini işaretler; ücret yazılmaz.' }) + '</div>' +
        (can ? '<div class="row between" style="margin-top:14px"><p class="msg bad" role="alert"></p><button class="btn pri" type="submit">Menü ve kuralları kaydet</button></div>' : '') + '</details></form>';

      var qi = root.querySelector('#bt-q'); if (qi) qi.oninput = function () { q = this.value; var pos = this.selectionStart; draw(); var n = root.querySelector('#bt-q'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (x) {} };
      var form = root.querySelector('#bt-f'), body = root.querySelector('#bt-menu tbody');
      if (!can) form.querySelectorAll('input,select').forEach(function (el) { el.disabled = true; });
      form.onsubmit = async function (x) { x.preventDefault(); var v = H.vals(form), btn = form.querySelector('button[type=submit]'), msg = form.querySelector('.msg'); msg.textContent = ''; H.busy(btn, 1);
        var swap = v.unit !== d.settings.unit, mins = swap ? { unit: v.unit } : { min: { backstage: v.minB, standard: v.minS }, planMins: (function () { var o = {}; root.querySelectorAll('[data-plan]').forEach(function (el) { o[el.getAttribute('data-plan')] = el.value.trim(); }); return o; })() };
        try { d = await H.api(base, 'PUT', Object.assign(mins, { planBack: Array.prototype.filter.call(root.querySelectorAll('[data-back]'), function (el) { return el.checked; }).map(function (el) { return el.getAttribute('data-back'); }), lockHours: v.lockHours, currency: v.currency, showPrices: v.showPrices, items: readMenu(), mixers: v.mixers })); H.toast(swap ? 'Ölçü değişti; minimumlar varsayılana döndü, kontrol edin' : 'Menü ve kurallar kaydedildi', 'ok'); draw(); if (swap) root.querySelector('#bt-f details').open = true; } catch (err) { msg.textContent = err.message; H.busy(btn, 0); } };
      var add = root.querySelector('#bt-add'); if (add) add.onclick = function () { form.querySelector('details').open = true; body.insertAdjacentHTML('beforeend', menuRow({})); body.lastChild.querySelector('input').focus(); };
      body.onclick = function (x) { var b = x.target.closest('[data-rm]'); if (b) b.closest('tr').remove(); };
      var pre = root.querySelector('#bt-preset'); if (pre) pre.onclick = async function () {
        if (!(await H.modal({ title: 'Hazır menü yüklensin mi?', text: d.preset.name + ': ' + d.preset.count + ' şişe, fiyatlarıyla. Elle eklediğiniz şişeler kalır; listedeki şişelerin adı ve fiyatı bu listeye göre güncellenir.', ok: 'Yükle' }))) return;
        H.busy(pre, 1, 'Yükleniyor…'); try { d = await H.api(base + '/preset', 'POST', {}); H.toast(d.settings.items.length + ' şişe menüde', 'ok'); draw(); } catch (err) { H.toast(err.message, 'bad'); H.busy(pre, 0); } };
      var paste = root.querySelector('#bt-paste'); if (paste) paste.onclick = async function () {
        var v = await H.modal({ title: 'Excel’den yapıştır', ok: 'Listeye ekle', body: '<p class="mute small" style="margin-bottom:10px">Her satır bir şişe: <b>ad</b>, <b>kategori</b>, <b>fiyat</b>. Excel’de üç sütunu seçip kopyalayın ya da aralarına sekme / noktalı virgül koyun. Kaydetmeden önce listede düzeltebilirsiniz.</p><textarea id="m-in" rows="8" placeholder="Belvedere&#9;Vodka&#9;22000&#10;Don Julio 1942&#9;Tequila&#9;76000"></textarea>' });
        if (!v || !v.value.trim()) return; form.querySelector('details').open = true; var n = 0;
        v.value.split(/\r?\n/).forEach(function (ln) { var c = ln.split(/\t|;/).map(function (y) { return y.trim(); }); if (!c[0]) return; body.insertAdjacentHTML('beforeend', menuRow({ name: c[0], cat: c.length > 2 ? c[1] : '', price: (c.length > 2 ? c[2] : c[1] || '').replace(/[^\d.,]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.') })); n++; });
        H.toast(n + ' satır eklendi; kaydetmeyi unutmayın', 'ok');
      };
      var on = root.querySelector('#bt-on'); if (on) on.onclick = async function () { H.busy(on, 1, '…'); try { d = await H.api(base, 'PUT', { on: !d.settings.on }); H.toast(d.settings.on ? 'Şişe ön siparişi açıldı' : 'Şişe ön siparişi kapatıldı', 'ok'); draw(); } catch (err) { H.toast(err.message, 'bad'); H.busy(on, 0); } };
    }
    // Shows exactly what goes out and to whom before anything is sent.
    async function send(body, btn) {
      var p; H.busy(btn, 1, '…');
      try { p = await H.api(base + '/send', 'POST', Object.assign({ dryRun: true }, body)); } catch (err) { H.toast(err.message, 'bad'); H.busy(btn, 0); return; }
      H.busy(btn, 0);
      if (!p.to.length) { H.toast(p.skipped.length ? 'Gönderilecek masa yok: ' + p.skipped.length + ' masada telefon yok' : 'Gönderilecek masa yok', 'bad'); return; }
      var okd = await H.modal({ title: p.to.length === 1 ? p.to[0].name + ' · şişe seçimi mesajı' : p.to.length + ' masaya şişe seçimi mesajı', ok: 'WhatsApp’tan gönder', body: '<p class="mute" style="margin-bottom:10px">' + e(p.line) + ' hattından, her masaya kendi linkiyle gider. Her gönderim ücretlidir.</p><div class="card flat" style="padding:12px 14px;white-space:pre-wrap;font-size:14px;margin-bottom:10px">' + e(p.text) + '\n\n<b>[ Choose your bottles ]</b></div><p class="small mute">' + e(p.to.slice(0, 12).map(function (x) { return x.name + ' (min ' + (x.minText || x.min) + ')'; }).join(' · ')) + (p.to.length > 12 ? ' · +' + (p.to.length - 12) : '') + '</p>' + (p.skipped.length ? '<p class="small dim" style="margin-top:8px">Telefonu olmadığı için atlanan: ' + e(p.skipped.map(function (x) { return x.name; }).join(', ')) + '</p>' : '') });
      if (!okd) return;
      H.busy(btn, 1, 'Gönderiliyor…');
      try { d = await H.api(base + '/send', 'POST', body); H.toast(d.sent + ' masaya gönderildi' + (d.failed ? ', ' + d.failed + ' gönderilemedi' : ''), d.failed ? 'bad' : 'ok'); draw(); } catch (err) { H.toast(err.message, 'bad'); H.busy(btn, 0); }
    }
    // The team writes down what a table told them (by phone, at the door): every bottle of the menu with a number next to it.
    function editOrder(r) {
      var o = r.order || { items: [], mixers: [], note: '' }, have = {}, s = d.settings; o.items.forEach(function (i) { have[i.id] = i; });
      var menu = s.items.filter(function (i) { return !i.off || have[i.id]; }), gone = o.items.filter(function (i) { return !s.items.some(function (m) { return m.id === i.id; }); }), cats = [];
      menu.concat(gone).forEach(function (i) { if (cats.indexOf(i.cat) < 0) cats.push(i.cat); });
      var dr = H.drawer({ title: r.name + ' · şişe seçimi', body: '<p class="small mute" style="margin-bottom:14px">' + e([r.label, ZONE[r.zone], r.people + ' kişi'].filter(Boolean).join(' · ')) + ' · minimum <b style="color:var(--ink)">' + mn(r.min) + '</b>' + (spend() ? '' : ' şişe') + ' (yalnızca minimuma sayılanlar). Buradan yazdığınız seçim süre dolmuş olsa da kaydedilir; minimumun altındaysa listede uyarıyla görünür.</p><form id="bo-f">' +
        cats.map(function (c) { return '<p class="eye" style="margin:14px 0 6px">' + e(c) + '</p>' + menu.concat(gone).filter(function (i) { return i.cat === c; }).map(function (i) { return '<div class="row between" style="padding:5px 0;flex-wrap:nowrap"><label for="bo-' + e(i.id) + '" style="min-width:0">' + e(i.name) + (i.extra ? ' <span class="dim small">ekstra</span>' : '') + (i.price ? ' <span class="dim small">' + H.money(i.price, cur()) + '</span>' : '') + '</label><input id="bo-' + e(i.id) + '" data-item="' + e(i.id) + '" type="number" min="0" max="30" inputmode="numeric" value="' + (have[i.id] ? have[i.id].qty : '') + '" placeholder="0" style="width:84px;flex:none"></div>'; }).join(''); }).join('') +
        (s.mixers.length ? '<p class="eye" style="margin:16px 0 6px">Mikser</p><div class="row">' + s.mixers.map(function (m, k) { return '<label class="check" for="bo-m' + k + '" style="margin:0"><input type="checkbox" id="bo-m' + k + '" data-mix="' + e(m) + '"' + (o.mixers.indexOf(m) > -1 ? ' checked' : '') + '><span>' + e(m) + '</span></label>'; }).join('') + '</div>' : '') +
        '<div class="form" style="margin-top:16px">' + H.field({ name: 'note', label: 'Not', value: o.note, max: 300, full: 1 }) + '<p class="msg bad f full" role="alert"></p></div></form>',
        foot: (r.order ? '<button class="btn bad" type="button" id="bo-del">Seçimi sil</button>' : '') + '<button class="btn pri" type="submit" form="bo-f">Kaydet</button>' });
      dr.querySelector('#bo-f').onsubmit = async function (x) { x.preventDefault(); var btn = dr.querySelector('button[type=submit]'), msg = dr.querySelector('.msg'); msg.textContent = '';
        var items = Array.prototype.map.call(dr.querySelectorAll('[data-item]'), function (el) { return { id: el.getAttribute('data-item'), qty: parseInt(el.value, 10) || 0 }; }).filter(function (i) { return i.qty > 0; });
        var mixers = Array.prototype.filter.call(dr.querySelectorAll('[data-mix]'), function (el) { return el.checked; }).map(function (el) { return el.getAttribute('data-mix'); });
        H.busy(btn, 1); try { d = await H.api(base + '/orders/' + r.key, 'PUT', { items: items, mixers: mixers, note: dr.querySelector('[name=note]').value }); H.closeLayer(); H.toast('Seçim kaydedildi', 'ok'); draw(); } catch (err) { msg.textContent = err.message; H.busy(btn, 0); } };
      var del = dr.querySelector('#bo-del'); if (del) del.onclick = async function () { try { d = await H.api(base + '/orders/' + r.key, 'DELETE', {}); H.closeLayer(); H.toast('Seçim silindi', 'ok'); draw(); } catch (err) { H.toast(err.message, 'bad'); } };
    }
    root.onclick = async function (x) {
      var b = x.target.closest('[data-send],[data-all],[data-order],[data-min]'); if (!b || !d) return;
      var row = function (k) { return d.tables.filter(function (r) { return r.key === k; })[0]; };
      if (b.hasAttribute('data-send')) return send({ keys: [b.getAttribute('data-send')] }, b);
      if (b.hasAttribute('data-all')) return send({ all: b.getAttribute('data-all') }, b);
      if (b.hasAttribute('data-order')) return editOrder(row(b.getAttribute('data-order')));
      var r = row(b.getAttribute('data-min')), v = await H.modal({ title: r.name + (spend() ? ' · minimum harcama' : ' · minimum şişe'), ok: 'Kaydet', body: '<p class="mute small" style="margin-bottom:10px">' + ZONE[r.zone] + ' masalarının minimumu ' + mn(d.settings.min[r.zone]) + '. Yalnızca bu rezervasyon için farklı bir sayı yazın; boş bırakırsanız plandaki masanın ya da alanın minimumuna döner.</p><input id="m-in" type="number" min="0" max="' + cap() + '" inputmode="numeric" value="' + (r.minOwn ? r.min : '') + '" placeholder="' + d.settings.min[r.zone] + '">' });
      if (!v) return;
      try { d = await H.api(base + '/tables/' + r.key, 'PUT', { min: v.value.trim() }); H.toast('Minimum güncellendi', 'ok'); draw(); } catch (err) { H.toast(err.message, 'bad'); }
    };
    try { d = await H.api(base); } catch (err) { root.innerHTML = H.note('bad', e(err.message)); return; }
    draw();
  };
})();
