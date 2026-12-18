/* Geçmiş satış: HQ'dan önce satılmış biletler (Weeztix ya da başka bir platformun raporu), elle girilir. Biletler sekmesinin
   başında durur; yalnızca parayı görenlere (sahip, yönetici) açıktır, sitede hiçbir yerde görünmez. */
(function () {
  var H = HQ, e = H.esc, F = H.field;
  var SOURCES = ['Weeztix', 'Biletix', 'Passo', 'iTicket', 'Bubilet', 'Biletinial'];
  // Sayılar yapıştırıldığı gibi: 2500, "2.500", "2.500,00 ₺", "6.363,36", "6363.36" (sunucudaki amount() ile aynı kural)
  function num(v) {
    var t = String(v == null ? '' : v).replace(/[^\d.,-]/g, ''); if (!t || t === '-') return null;
    var dot = t.lastIndexOf('.'), com = t.lastIndexOf(',');
    if (dot > -1 && com > -1) t = dot > com ? t.replace(/,/g, '') : t.replace(/\./g, '').replace(',', '.');
    else if (com > -1) t = /^-?\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.');
    else if (dot > -1 && /^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    return /^-?\d+(\.\d+)?$/.test(t) ? parseFloat(t) : null;
  }
  // Excel'den kopyalanan satırlar: Bilet tipi · Fiyat · Adet · İlk satış · Son satış · Not (sekme ya da ; ile ayrılmış). Başlık satırı atlanır.
  function parse(text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (raw) {
      if (!raw.trim()) return;
      var c = (raw.indexOf('\t') > -1 ? raw.split('\t') : raw.split(';')).map(function (x) { return x.trim(); });
      if (!out.length && num(c[1]) == null && num(c[2]) == null) return; // başlık
      out.push({ name: c[0] || '', price: c[1] || '', qty: c[2] || '', first: c[3] || '', last: c[4] || '', note: c[5] || '' });
    });
    return out;
  }
  function tile(label, value, sub) { return '<div class="stat"><span class="lbl">' + label + '</span><span class="num sm">' + value + '</span>' + (sub ? '<span class="small mute">' + sub + '</span>' : '') + '</div>'; }
  var n0 = function (n) { return Number(n || 0).toLocaleString('tr-TR'); };

  H.parts.pastSales = async function (root, eventId, opts) {
    var d, P = 'pastsales/' + eventId, ro = H.me.readOnly;
    var M = function (n) { return H.money(n, d.currency); };
    async function load() { d = await H.api(P); draw(); }
    function span(l) { return l.first ? H.fmtDate(l.first) + (l.last && l.last !== l.first ? ' – ' + H.fmtDate(l.last) : '') : (l.last ? H.fmtDate(l.last) : ''); }
    function draw() {
      var s = d.summary, info = !!(d.note || d.source);
      if (!s && !info && !(opts && opts.past)) { root.innerHTML = ''; return; } // yaklaşan etkinlikte, kayıt yoksa hiç görünmez
      var acts = ro ? '' : '<div class="row">' + (s || info ? '<button class="btn sm" type="button" data-ps="settings">Kaynak ve kesinti</button>' : '') + '<button class="btn sm" type="button" data-ps="paste">' + H.ico('copy') + 'Excel’den yapıştır</button><button class="btn sm pri" type="button" data-ps="add">' + H.ico('plus') + 'Satır ekle</button></div>';
      var head = '<div class="sec-h"><h2 class="h2">Geçmiş satış' + (s && d.source ? ' <span class="small mute" style="font-weight:400">· ' + e(d.source) + '</span>' : '') + '</h2>' + acts + '</div>';
      if (!s) {
        root.innerHTML = '<div style="margin-bottom:22px">' + head + H.empty('coin', 'Geçmiş satış girilmedi.', 'Bu etkinliğin biletleri HQ’dan önce satıldıysa (Weeztix ya da başka bir platform) her bilet tipini fiyatı ve adediyle buraya girin. Sadece HQ’da görünür, sitede yayınlanmaz.') + (d.note ? '<p class="small dim" style="margin-top:8px">' + e(d.note) + '</p>' : '') + '</div>';
        return;
      }
      var tiles = '<div class="grid g4" style="margin-bottom:14px">' +
        tile('Bilet', n0(s.tickets), s.free ? n0(s.paid) + ' ücretli · ' + n0(s.free) + ' ücretsiz' : 'hepsi ücretli') +
        tile('Bilet geliri', M(s.revenue), s.avg != null ? 'ücretli bilet başı ort. ' + M(s.avg) : '') +
        tile('Fiyat aralığı', s.min == null ? '—' : s.min === s.max ? M(s.min) : M(s.min) + ' – ' + M(s.max), s.lines + ' satır') +
        (s.fee != null ? tile('Net (kesinti sonrası)', M(s.net), M(s.fee) + ' platform kesintisi') : tile('Kaynak', e(d.source || '—'), d.updatedAt ? 'güncellendi ' + H.fmtDate(d.updatedAt.slice(0, 10)) : '')) + '</div>';
      var rows = d.lines.map(function (l) {
        return '<tr><td><b>' + e(l.name) + '</b>' + (l.note ? '<br><span class="small mute">' + e(l.note) + '</span>' : '') + '</td><td class="r">' + (l.price ? M(l.price) : H.pill('info', 'Ücretsiz')) + '</td><td class="r"><b>' + n0(l.qty) + '</b></td><td class="r">' + (l.price ? M(Math.round(l.price * l.qty * 100) / 100) : '—') + '</td><td class="small mute">' + span(l) + '</td><td class="r">' + (ro ? '' : '<button class="btn sm" type="button" data-pl="' + e(l.id) + '">Düzenle</button>') + '</td></tr>';
      }).join('');
      root.innerHTML = '<div style="margin-bottom:22px">' + head + tiles +
        '<div class="card flat"><div class="scroll"><table><thead><tr><th>Bilet tipi</th><th class="r">Fiyat</th><th class="r">Adet</th><th class="r">Gelir</th><th>Satış dönemi</th><th></th></tr></thead><tbody>' + rows +
        '<tr><td><b>Toplam</b></td><td></td><td class="r"><b>' + n0(s.tickets) + '</b></td><td class="r"><b>' + M(s.revenue) + '</b></td><td></td><td></td></tr></tbody></table></div></div>' +
        '<p class="small dim" style="margin-top:8px">' + [d.note ? e(d.note) : '', 'Elle girilen kayıt: sadece HQ’da görünür, sitede yayınlanmaz. Bilet geliri Kâr/Zarar’a kendiliğinden geçer.'].filter(Boolean).join(' · ') + '</p></div>';
    }
    function done(text) { H.closeLayer(); H.toast(text, 'ok'); return load(); }
    function lineForm(l) {
      var isNew = !l; l = l || { name: '', price: '', qty: '', first: '', last: '', note: '' };
      var dr = H.drawer({ title: isNew ? 'Satır ekle' : l.name, body: '<form class="form" id="plf">' +
        F({ name: 'name', label: 'Bilet tipi', value: l.name, required: 1, full: 1, max: 80, ph: 'Örn. Early Bird - Standard Area' }) +
        F({ name: 'price', label: 'Fiyat (' + d.currency + ')', value: l.price === '' ? '' : l.price, required: 1, attrs: ' inputmode="decimal" autocomplete="off"', hint: 'Bilet başına, hizmet bedeli hariç. Ücretsiz bilet için 0.' }) +
        F({ name: 'qty', label: 'Adet', value: l.qty, required: 1, attrs: ' inputmode="numeric" autocomplete="off"' }) +
        F({ name: 'first', label: 'İlk satış', type: 'date', value: l.first }) + F({ name: 'last', label: 'Son satış', type: 'date', value: l.last }) +
        F({ name: 'note', label: 'Not', value: l.note, full: 1, max: 200 }) + '<p class="msg bad f full" role="alert"></p></form>',
        foot: (isNew ? '' : '<button class="btn ghost bad" type="button" id="pl-del">Sil</button>') + '<button class="btn pri" type="submit" form="plf">Kaydet</button>' });
      dr.querySelector('#plf').onsubmit = async function (x) {
        x.preventDefault(); var b = dr.querySelector('button[type=submit]'); H.busy(b, 1);
        try { await H.api(P + '/lines' + (isNew ? '' : '/' + l.id), isNew ? 'POST' : 'PUT', H.vals(this)); await done('Satır kaydedildi'); } catch (err) { this.querySelector('.msg').textContent = err.message; H.busy(b, 0); }
      };
      var del = dr.querySelector('#pl-del'); if (del) del.onclick = async function () { try { await H.api(P + '/lines/' + l.id, 'DELETE', {}); await done('Satır silindi'); } catch (err) { H.toast(err.message, 'bad'); } };
    }
    function srcField(v) { return F({ name: 'source', label: 'Kaynak', value: v, max: 60, ph: 'Örn. Weeztix', attrs: ' list="ps-src"', hint: 'Biletlerin satıldığı platform ya da rapor.' }) + '<datalist id="ps-src">' + SOURCES.map(function (x) { return '<option value="' + x + '">'; }).join('') + '</datalist>'; }
    function curField(v) { return F({ name: 'currency', label: 'Para birimi', type: 'select', value: v, options: d.currencies.map(function (c) { return [c, c]; }) }); }
    function settingsForm() {
      var dr = H.drawer({ title: 'Kaynak ve kesinti', body: '<form class="form" id="psf">' + srcField(d.source) + curField(d.currency) +
        F({ name: 'fee', label: 'Platform kesintisi (' + d.currency + ')', value: d.fee == null ? '' : d.fee, attrs: ' inputmode="decimal" autocomplete="off"', hint: 'Platformun bilet gelirinden aldığı toplam tutar. Girilirse Kâr/Zarar’a gider olarak geçer; boş bırakılabilir.' }) +
        F({ name: 'note', label: 'Not', type: 'textarea', value: d.note, full: 1, rows: 3, max: 500 }) + '<p class="msg bad f full" role="alert"></p></form>',
        foot: '<button class="btn ghost bad" type="button" id="ps-del">Tüm kaydı sil</button><button class="btn pri" type="submit" form="psf">Kaydet</button>' });
      dr.querySelector('#psf').onsubmit = async function (x) {
        x.preventDefault(); var b = dr.querySelector('button[type=submit]'); H.busy(b, 1);
        try { await H.api(P, 'PUT', H.vals(this)); await done('Kaydedildi'); } catch (err) { this.querySelector('.msg').textContent = err.message; H.busy(b, 0); }
      };
      dr.querySelector('#ps-del').onclick = async function () {
        if (!(await H.modal({ title: 'Geçmiş satış kaydı silinsin mi?', text: 'Bu etkinliğin ' + d.lines.length + ' satırı ve kaynak bilgisi silinir. Kâr/Zarar’daki geçmiş satış geliri de kalkar.', ok: 'Sil', danger: 1 }))) return;
        try { await H.api(P, 'DELETE', {}); await done('Geçmiş satış kaydı silindi'); } catch (err) { H.toast(err.message, 'bad'); }
      };
    }
    function pasteForm() {
      var first = !d.lines.length;
      var dr = H.drawer({ title: 'Excel’den yapıştır', body: '<form class="form" id="ppf">' +
        F({ name: 'rows', label: 'Satırlar', type: 'textarea', full: 1, rows: 9, ph: 'Early Bird - Standard Area\t2500\t9\t12.05.2025\t14.05.2025\nFirst Release - Standard Area\t3000\t32', hint: 'Excel’de şu sütunları seçip kopyalayın: Bilet tipi · Fiyat · Adet · İlk satış · Son satış · Not (son üçü isteğe bağlı). Başlık satırı atlanır; noktalı virgülle ayrılmış metin de olur.' }) +
        (first ? srcField(d.source) + curField(d.currency) : '') + '<div class="f full" id="pp-sum"></div><p class="msg bad f full" role="alert"></p></form>',
        foot: '<button class="btn pri" type="submit" form="ppf">Ekle</button>' });
      var f = dr.querySelector('#ppf'), ta = f.querySelector('[name=rows]'), sum = f.querySelector('#pp-sum');
      ta.oninput = function () {
        var rows = parse(ta.value), bad = 0, t = 0, r = 0;
        rows.forEach(function (x) { var p = num(x.price), q = num(x.qty); if (!x.name || p == null || p < 0 || q == null || q < 1 || q % 1) bad += 1; else { t += q; r += p * q; } });
        sum.innerHTML = rows.length ? '<span class="small' + (bad ? '" style="color:var(--warn)' : ' mute') + '">' + rows.length + ' satır · ' + n0(t) + ' bilet · ' + H.money(Math.round(r * 100) / 100, (f.querySelector('[name=currency]') || {}).value || d.currency) + (bad ? ' · ' + bad + ' satır okunamadı (bilet tipi, fiyat ve adet gerekli)' : '') + '</span>' : '';
      };
      f.onsubmit = async function (x) {
        x.preventDefault(); var b = dr.querySelector('button[type=submit]'), rows = parse(ta.value), v = H.vals(f);
        if (!rows.length) { f.querySelector('.msg').textContent = 'Yapıştırılan satır yok.'; return; }
        H.busy(b, 1);
        try { var j = await H.api(P + '/lines', 'POST', first ? { lines: rows, source: v.source, currency: v.currency } : { lines: rows }); await done(j.added.length + ' satır eklendi'); } catch (err) { f.querySelector('.msg').textContent = err.message; H.busy(b, 0); }
      };
    }
    root.onclick = function (x) {
      var a = x.target.closest('[data-ps]'), l = x.target.closest('[data-pl]');
      if (a) { var k = a.getAttribute('data-ps'); if (k === 'add') lineForm(null); else if (k === 'paste') pasteForm(); else settingsForm(); }
      if (l) lineForm(d.lines.filter(function (r) { return r.id === l.getAttribute('data-pl'); })[0]);
    };
    await load();
  };
})();
