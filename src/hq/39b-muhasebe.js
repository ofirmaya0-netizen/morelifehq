/* Muhasebe: ödenecek KDV, geçici vergi, gelir vergisi, stopaj ve Bağ-Kur tek yerde; altında gelir-gider defteri. Yalnızca hesap sahibi görür. */
(function () {
  var H = HQ, e = H.esc, F = H.field, MON = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  var M = function (n) { return H.money(n || 0, 'TRY'); }, ay = function (ym) { return MON[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4); };
  var stat = function (l, v, s, alert) { return '<div class="stat' + (alert ? ' alert' : '') + '"><span class="lbl">' + l + '</span><span class="num sm">' + v + '</span><span class="small mute">' + (s || '') + '</span></div>'; };
  var line = function (l, v, o) { o = o || {}; return '<tr' + (o.b ? ' style="font-weight:600"' : '') + '><td>' + l + (o.s ? '<br><span class="small mute" style="font-weight:400">' + o.s + '</span>' : '') + '</td><td class="r num-t">' + v + '</td></tr>'; };
  var sheet = function (rows) { return '<div class="scroll"><table><tbody>' + rows.join('') + '</tbody></table></div>'; };
  var when = function (x) { var d = H.daysTo(x.due); return d < 0 ? -d + ' gün geçti' : d === 0 ? 'bugün' : d + ' gün kaldı'; };

  H.views.muhasebe = async function (main) {
    var tab = H.q().get('tab'), tabs = [['ozet', 'Ödenecekler'], ['defter', 'Gelir ve gider'], ['faturalar', 'Faturalar'], ['ayarlar', 'Ayarlar']], d, vm, lm, owner = H.me.role === 'owner';
    if (!owner) { tabs = [tabs[2]]; tab = 'faturalar'; } // a manager works with the invoices; the taxes are the owner's alone
    if (['defter', 'faturalar', 'ayarlar'].indexOf(tab) < 0) tab = 'ozet';
    var bar = function (n) { return tabs.length < 2 ? '' : '<div class="tabs" role="tablist">' + tabs.map(function (t) { return '<button type="button" role="tab" aria-selected="' + (t[0] === tab) + '" data-nav="view=muhasebe&tab=' + t[0] + '">' + t[1] + (t[0] === 'defter' && n ? ' · ' + n : '') + '</button>'; }).join('') + '</div>'; };
    if (tab === 'faturalar') return H.parts.invoices(main, H.head({ title: owner ? 'Muhasebe' : 'Faturalar', sub: 'HQ’dan yapılan satışların kesilen ve bekleyen faturaları.' }) + bar()); // 39-faturalar.js
    async function load() { d = await H.api('books'); draw(); }
    function draw() {
      var n = d.review.length + d.fees.length;
      main.innerHTML = H.head({ title: 'Muhasebe', sub: 'Vergi ve prim hesabı kesilen faturalardan ve girilen giderlerden çıkar. Tutarlar tahmindir, kesin tutar beyannamededir.', acts: tab === 'ayarlar' ? '' : '<button class="btn" type="button" data-add="income">' + H.ico('plus') + 'Gelir</button><button class="btn pri" type="button" data-add="expense">' + H.ico('plus') + 'Gider</button>' }) +
        bar(n) + (tab === 'defter' ? ledger() : tab === 'ayarlar' ? settings() : overview());
      var f = main.querySelector('#bkf'); if (f) f.onsubmit = save;
    }

    /* ---------- what has to be paid ---------- */
    function gaps() { // what is missing from the sum, in plain words, each with the place to fix it
      var o = [], to = function (nav, t) { return ' <button class="btn sm" type="button" data-nav="' + nav + '">' + t + '</button>'; };
      if (!d.settings.saved) o.push('<b>Başlangıç bilgileri girilmedi.</b> Devreden KDV, bu yılın önceki geliri ve gideri, Bağ-Kur primi hesapta yok.' + to('view=muhasebe&tab=ayarlar', 'Gir'));
      if (d.review.length) o.push('<b>' + d.review.length + ' gelen fatura</b> onayınızı bekliyor. Onaylanana kadar KDV’si düşülmez.' + to('view=muhasebe&tab=defter', 'Bak'));
      if (d.fees.length) o.push('<b>' + d.fees.length + ' sanatçı ödemesi</b> Booking’te ödendi ama gider olarak girilmedi.' + to('view=muhasebe&tab=defter', 'Bak'));
      if (d.invoicing.mode === 'off') o.push('<b>Fatura kesimi kapalı.</b> Satışlar bu hesaba girmiyor.' + to('view=muhasebe&tab=faturalar', 'Aç'));
      else if (!d.invoicing.door || !d.invoicing.tables) o.push('<b>' + [d.invoicing.door ? '' : 'Kapı satışlarının', d.invoicing.tables ? '' : 'masa ödemelerinin'].filter(Boolean).join(' ve ').replace(/^./, function (c) { return c.toLocaleUpperCase('tr'); }) + ' fatura kesimi kapalı.</b> O tutarlar bu hesaba girmiyor.' + to('view=muhasebe&tab=faturalar', 'Faturalar'));
      if (d.waiting.n) o.push('<b>' + d.waiting.n + ' ödemenin faturası</b> henüz kesilmedi' + (d.waiting.vat ? ' (KDV ' + M(d.waiting.vat) + ')' : '') + '. Kesilince hesaba girer.' + to('view=muhasebe&tab=faturalar', 'Faturalar'));
      if (d.returns) o.push('<b>' + d.returns + ' iadenin belgesi</b> bekliyor. Belgelenene kadar vergisi düşülmez.' + to('view=muhasebe&tab=faturalar&st=returns', 'Bak'));
      if (d.noRate.length) o.push('<b>Kuru bulunamayan fatura:</b> ' + e(d.noRate.join(', ')) + '. Hesaba katılmadı.');
      return o.length ? H.note('warn', '<b>Hesabı tamamlamak için</b><ul style="margin:8px 0 0;padding:0;list-style:none;display:grid;gap:8px">' + o.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>') + '<div style="height:18px"></div>' : '';
    }
    function overview() {
      var y = d.years[d.years.length - 1], v = d.vat[d.vat.length - 1], nx = d.next, open = d.items.filter(function (x) { return x.status !== 'paid'; }), done = d.items.filter(function (x) { return x.status === 'paid'; }).reverse();
      vm = vm && d.vat.some(function (x) { return x.month === vm; }) ? vm : v.month;
      return gaps() + '<div class="grid g4" style="margin-bottom:26px">' + stat('Kenarda durması gereken', M(d.setAside), d.late ? M(d.late) + ' gecikmiş' : 'bugüne kadar doğan vergi ve prim', d.late > 0) + stat('Sıradaki ödeme', nx ? M(nx.amount) : '—', nx ? e(nx.label) + ' · ' + H.fmtDate(nx.due) : 'açık ödeme yok') +
          stat(ay(v.month) + ' KDV’si', M(v.pay), v.carryOut ? M(v.carryOut) + ' sonraki aya devrediyor' : 'ay kapanınca kesinleşir') + stat(y.year + ' gelir vergisi', M(y.tax), 'bugüne kadarki kâr: ' + M(y.profit)) + '</div>' +
        '<div class="sec"><div class="sec-h"><h2 class="h2">Ödenecekler</h2></div>' + due(open, 1) + '</div>' +
        '<div class="grid g2" style="margin-top:26px"><div class="card" id="vatbox">' + vatBox() + '</div>' + d.years.slice().reverse().map(taxBox).join('') + '</div>' +
        (done.length ? '<div class="sec"><div class="sec-h"><h2 class="h2">Ödenenler</h2></div>' + due(done) + '</div>' : '') +
        '<p class="small dim" style="margin-top:14px">Beyanname damga vergisi, gecikme faizi, SGK işveren primleri ve diğer vergiler hesapta yok. Son günler hafta sonu ve resmî tatile göre kaydırılır; uzatma ilan edilirse GİB takvimi geçerlidir.</p>';
    }
    function due(list, open) {
      if (!list.length) return '<p class="mute small">Açık kalem yok.</p>';
      return '<div class="card flat dues"><div class="scroll"><table><thead><tr><th>Kalem</th><th>Son gün</th><th class="r">Tutar</th><th></th></tr></thead><tbody>' + list.map(function (x) {
        var st = x.status === 'paid' ? H.pill('ok', 'Ödendi') : x.status === 'late' ? H.pill('bad', 'Gecikti') : x.running ? H.pill('info', 'Sürüyor') : '';
        return '<tr><td><b>' + e(x.label) + '</b><br><span class="small mute">' + e(x.period) + '</span></td><td style="white-space:nowrap">' + H.fmtDate(x.due) + (open ? '<br><span class="small mute">' + when(x) + '</span>' : '') + '</td><td class="r"><b>' + M(x.paid ? x.paid.amount : x.amount) + '</b>' + (x.paid && Math.abs(x.paid.amount - x.amount) > 1 ? '<br><span class="small mute">hesaplanan ' + M(x.amount) + '</span>' : !x.paid && !x.amount && x.file ? '<br><span class="small mute">beyanname yine verilir</span>' : '') + '</td><td class="r">' + st + (x.paid ? '<br><span class="small mute">' + H.fmtDate(x.paid.on) + '</span><br>' : st ? ' ' : '') +
          (x.paid ? '<button class="btn sm ghost" type="button" data-undo="' + x.key + '">Geri al</button>' : x.running ? '' : '<button class="btn sm" type="button" data-pay="' + x.key + '">' + (x.amount ? 'Ödendi' : 'Verildi') + '</button>') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
    }
    function vatBox() {
      var v = d.vat.filter(function (x) { return x.month === vm; })[0];
      return '<div class="row between" style="margin-bottom:12px"><h2 class="h2">KDV hesabı</h2><label class="sr" for="vm">Ay</label><select id="vm" style="width:auto;min-height:36px">' + d.vat.slice().reverse().map(function (x) { return '<option value="' + x.month + '"' + (x.month === vm ? ' selected' : '') + '>' + ay(x.month) + '</option>'; }).join('') + '</select></div>' +
        sheet([line('Satışlarda tahsil edilen KDV', M(v.out), { s: 'KDV hariç satış ' + M(v.sales) }), line('Giderlerde ödenen KDV', '−' + M(v.input), v.vat2 ? { s: 'yurt dışı hizmetin KDV-2’si dahil: ' + M(v.vat2) } : 0), line('Önceki aydan devreden', '−' + M(v.carryIn)), v.carryOut ? line('Sonraki aya devreden', M(v.carryOut), { b: 1 }) : line('Ödenecek KDV', M(v.pay), { b: 1, s: 'son gün ' + H.fmtDate(v.due) })]);
    }
    function taxBox(y) {
      var L = y.limits, R = [15, 20, 27, 35, 40], i = 0; while (i < 4 && y.base > L[i]) i++;
      return '<div class="card"><h2 class="h2" style="margin-bottom:12px">' + y.year + ' gelir vergisi' + (y.running ? ' <span class="small mute" style="font-weight:400">bugüne kadar</span>' : '') + '</h2>' + sheet([line('Gelir (KDV hariç)', M(y.income)), line('Gider (KDV hariç)', '−' + M(y.expense))].concat(y.bagkur ? [line('Ödenen Bağ-Kur', '−' + M(y.bagkur))] : [], [line('Kâr', M(y.profit), { b: 1 })], y.exempt ? [line('Genç girişimci istisnası', '−' + M(y.exempt))] : [], y.loss ? [line('Geçmiş yıl zararı', '−' + M(y.loss))] : [],
        [line('Hesaplanan vergi', M(y.tax), { s: y.base > 0 ? 'son dilim %' + R[i] : 'vergiye tabi kâr yok' })], y.stopaj ? [line('Müşterinin kestiği stopaj', '−' + M(y.stopaj))] : [], [line('Geçici vergi', '−' + M(y.provisional), { s: 'yıl içinde peşin ödenen %15' }), y.back ? line('Fazla ödenen', M(y.back), { b: 1, s: 'iade ya da mahsup edilir' }) : line('Mart ve Temmuz’da kalan', M(y.left), { b: 1 })])) +
        (y.scaleEstimated ? '<p class="small mute" style="margin-top:10px">' + y.year + ' vergi dilimleri henüz HQ’da yok; önceki yılın dilimleri yeniden değerleme oranıyla artırılarak tahmin edildi.</p>' : '') + '</div>';
    }

    /* ---------- the ledger ---------- */
    function ledger() {
      var months = d.vat.map(function (x) { return x.month; }).reverse(); if (lm == null || (lm && months.indexOf(lm) < 0)) lm = months[0];
      var rows = d.lines.filter(function (x) { return !lm || x.date.slice(0, 7) === lm; }), sum = function (k, f) { return rows.filter(function (x) { return x.kind === k; }).reduce(function (n, x) { return n + x[f]; }, 0); }, p = d.uyumsoft.pull;
      return '<div class="sec"><div class="sec-h"><h2 class="h2">Gelen e-Faturalar</h2><div class="row">' + (d.review.filter(function (x) { return !x.flag; }).length > 1 ? '<button class="btn sm" type="button" data-okall>Sorunsuzları gider yaz</button>' : '') + (d.uyumsoft.ready ? '<button class="btn sm" type="button" data-pull>Uyumsoft’tan al</button>' : '') + '</div></div>' +
          (p && p.error ? H.note('bad', 'Son denemede alınamadı: ' + e(p.error)) + '<div style="height:12px"></div>' : '') +
          (d.review.length ? '<div class="card flat"><div class="scroll"><table><thead><tr><th>Gönderen</th><th>Tarih</th><th class="r">Tutar</th><th></th></tr></thead><tbody>' + d.review.map(function (x) {
            return '<tr><td><b>' + e(x.party || x.doc) + '</b><br><span class="small mute">' + e(x.doc) + '</span>' + (x.flag ? '<br><span class="small" style="color:var(--warn)">' + e(x.flag) + '</span>' : '') + '</td><td style="white-space:nowrap">' + H.fmtDate(x.date) + '</td><td class="r"><b>' + (x.gross ? M(x.gross) : '—') + '</b><br><span class="small mute">KDV ' + M(x.vat) + '</span></td><td class="r" style="white-space:nowrap"><a class="btn sm ghost" target="_blank" rel="noopener" href="/api/hq/books/lines/' + e(x.id) + '/pdf">PDF</a> <button class="btn sm ghost" type="button" data-st="ignored" data-id="' + e(x.id) + '">İşletmeye ait değil</button> ' + (x.gross ? '<button class="btn sm pri" type="button" data-st="ok" data-id="' + e(x.id) + '">Gider yaz</button>' : '') + '</td></tr>';
          }).join('') + '</tbody></table></div></div>' : '<p class="mute small">' + (d.uyumsoft.ready ? 'Onay bekleyen fatura yok.' + (p && p.at ? ' Son kontrol ' + H.fmtTime(p.at) + '.' + (p.earlier ? ' Son 100 günde, hesabın başladığı aydan önce gelmiş ' + p.earlier + ' fatura var; başlangıç ayını Ayarlar’dan geri alırsanız onlar da gelir.' : '') : ' Henüz kontrol edilmedi.') + ' Size kesilen e-Arşiv ve kâğıt faturalar buraya düşmez; onları “Gider” ile ekleyin.' : 'Uyumsoft kullanıcısı tanımlı değil; giderleri “Gider” ile ekleyin.') + '</p>') + '</div>' +
        (d.fees.length ? '<div class="sec"><div class="sec-h"><h2 class="h2">Girilmemiş sanatçı ödemeleri</h2></div><div class="card flat"><div class="scroll"><table><tbody>' + d.fees.map(function (x, i) { return '<tr><td><b>' + e(x.artist) + '</b><br><span class="small mute">' + e(x.label) + ' · ' + H.fmtDate(x.date) + '</span></td><td class="r"><b>' + H.money(x.amount, x.currency) + '</b></td><td class="r"><button class="btn sm" type="button" data-fee="' + i + '">Gider olarak gir</button></td></tr>'; }).join('') + '</tbody></table></div></div><p class="small dim" style="margin-top:8px">Sanatçı ödemesinde stopaj, yurt dışındaki ajansta ayrıca KDV-2 çıkabilir. Oranı ödemeden önce mali müşavirinize sorun.</p></div>' : '') +
        '<div class="sec"><div class="sec-h"><h2 class="h2">Defter</h2><div class="row"><label class="sr" for="lm">Ay</label><select id="lm" style="width:auto;min-height:36px">' + months.map(function (x) { return '<option value="' + x + '"' + (x === lm ? ' selected' : '') + '>' + ay(x) + '</option>'; }).join('') + '<option value=""' + (lm ? '' : ' selected') + '>Hepsi</option></select><a class="btn sm" href="/api/hq/books/export.csv' + (lm ? '?from=' + lm + '&to=' + lm : '') + '">' + H.ico('down') + 'CSV</a></div></div>' +
          (rows.length ? '<p class="small mute" style="margin-bottom:10px">Gelir ' + M(sum('income', 'net')) + ' · Gider ' + M(sum('expense', 'net')) + ' (KDV hariç)</p><div class="card flat"><div class="scroll"><table><thead><tr><th>Kayıt</th><th>Tarih</th><th class="r">KDV hariç</th><th class="r">KDV</th><th></th></tr></thead><tbody>' + rows.map(function (x) {
            var no = x.kind === 'expense' ? [x.dVat ? '' : 'KDV’si indirilmiyor', x.dTax ? '' : 'gider yazılmıyor', x.vat2 ? 'KDV-2 ' + M(x.vat2) : '', x.stopaj ? 'stopaj ' + M(x.stopaj) : ''].filter(Boolean).join(' · ') : x.stopaj ? 'stopaj ' + M(x.stopaj) : '';
            return '<tr><td><b>' + e(x.source === 'hq' ? x.party : x.label) + '</b><br><span class="small mute">' + e([x.category, x.doc, x.source === 'hq' ? x.label : x.party !== x.label ? x.party : ''].filter(Boolean).join(' · ')) + '</span>' + (no ? '<br><span class="small mute">' + no + '</span>' : '') + '</td><td style="white-space:nowrap">' + H.fmtDate(x.date) + '</td><td class="r"><b style="color:var(--' + (x.kind === 'income' ? 'ok' : 'ink') + ')">' + (x.kind === 'income' ? '+' : '−') + M(x.net) + '</b></td><td class="r">' + M(x.vat) + '</td><td class="r">' + (x.source === 'hq' ? '<span class="small mute">HQ satışı</span>' : '<button class="btn sm" type="button" data-edit="' + e(x.id) + '">Düzenle</button>') + '</td></tr>';
          }).join('') + '</tbody></table></div></div>' : '<p class="mute small">Bu ayda kayıt yok.</p>') + '</div>';
    }
    function form(x, kind, ref) {
      var isNew = !x || !x.id, uy = x && x.source === 'uyumsoft'; x = x || {}; kind = x.kind || kind; var exp = kind === 'expense';
      var dr = H.drawer({ title: isNew ? (exp ? 'Gider ekle' : 'Gelir ekle') : x.label, body: '<form class="form" id="lnf">' + (uy ? '<p class="small mute f full">' + e(x.doc) + ' · ' + M(x.gross) + ' · KDV ' + M(x.vat) + ' · <a target="_blank" rel="noopener" href="/api/hq/books/lines/' + e(x.id) + '/pdf">PDF</a></p>' : exp ? '' : '<p class="small mute f full">HQ’nun kestiği faturalar kendiliğinden gelir. Buraya HQ dışında kestiğiniz faturaları girin.</p>') +
        F({ name: 'label', label: 'Açıklama', value: x.label, required: 1, full: 1, max: 160, ph: exp ? 'Örn. Ses ve ışık kiralama' : 'Örn. Danışmanlık faturası' }) + F({ name: 'category', label: 'Kategori', type: 'select', value: x.category || d.categories[kind][d.categories[kind].length - 1], options: d.categories[kind].map(function (c) { return [c, c]; }) }) + (uy ? '' : F({ name: 'date', label: 'Belge tarihi', type: 'date', value: x.date || d.today, required: 1, attrs: ' max="' + d.today + '"' }) +
        F({ name: 'gross', label: 'Toplam tutar, KDV dahil (₺)', value: x.gross, required: 1, attrs: ' inputmode="decimal"' }) + F({ name: 'rate', label: 'KDV oranı', type: 'select', value: x.rate == null ? 20 : x.rate, options: d.rates.map(function (r) { return [r, '%' + r]; }) }) + F({ name: 'vat', label: 'KDV tutarı (farklıysa)', value: x.vatTyped == null ? '' : x.vatTyped, attrs: ' inputmode="decimal"', hint: 'Belgede birden fazla oran varsa toplam KDV’yi yazın.' }) + F({ name: 'doc', label: 'Belge no', value: x.doc, max: 40 }) + F({ name: 'party', label: exp ? 'Kimden' : 'Kime', value: x.party, max: 120 })) +
        F({ name: 'stopaj', label: exp ? 'Kestiğiniz stopaj (₺)' : 'Müşterinin kestiği stopaj (₺)', value: x.stopaj || '', attrs: ' inputmode="decimal"', hint: exp ? 'Kira, serbest meslek ya da sanatçı ödemesinde. Tutar brüt yazılır.' : '' }) +
        (exp ? (uy ? '' : F({ name: 'abroad', type: 'check', full: 1, value: x.abroad, label: 'Yurt dışından alınan hizmet', hint: 'KDV’siz yabancı fatura. %20 KDV’yi siz beyan edersiniz (KDV-2), aynı ay indirirsiniz.' })) + F({ name: 'dVat', type: 'check', full: 1, value: x.dVat !== false, label: 'KDV’si indirilebilir', hint: 'Adınıza kesilmiş fatura varsa. Fatura yoksa işareti kaldırın.' }) + F({ name: 'dTax', type: 'check', full: 1, value: x.dTax !== false, label: 'Gider yazılabilir', hint: 'Kişisel ya da kanunen kabul edilmeyen giderse işareti kaldırın.' }) : '') +
        F({ name: 'note', label: 'Not', value: x.note, full: 1, max: 300 }) + '<p class="msg bad f full" role="alert"></p></form>',
        foot: (isNew ? '' : uy ? '<button class="btn ghost bad" type="button" id="ln-del">İşletmeye ait değil</button>' : '<button class="btn ghost bad" type="button" id="ln-del">Sil</button>') + '<button class="btn pri" type="submit" form="lnf">Kaydet</button>' });
      var ab = dr.querySelector('[name=abroad]'); if (ab) ab.onchange = function () { if (ab.checked) { dr.querySelector('[name=rate]').value = '0'; dr.querySelector('[name=vat]').value = ''; } };
      dr.querySelector('#lnf').onsubmit = async function (ev) {
        ev.preventDefault(); var b = dr.querySelector('button[type=submit]'), v = H.vals(this); v.kind = kind; if (ref) v.ref = ref; H.busy(b, 1);
        try { await H.api('books/lines' + (isNew ? '' : '/' + x.id), isNew ? 'POST' : 'PUT', v); H.closeLayer(); H.toast('Kaydedildi', 'ok'); lm = v.date ? v.date.slice(0, 7) : lm; await load(); } catch (err) { this.querySelector('.msg').textContent = err.message; H.busy(b, 0); }
      };
      var del = dr.querySelector('#ln-del'); if (del) del.onclick = async function () { H.busy(del, 1); try { await H.api('books/lines/' + x.id, uy ? 'PUT' : 'DELETE', uy ? { status: 'ignored' } : {}); H.closeLayer(); H.toast(uy ? 'Defterden çıkarıldı' : 'Kayıt silindi', 'ok'); await load(); } catch (err) { H.toast(err.message, 'bad'); H.busy(del, 0); } };
    }
    function pay(x) {
      var dr = H.drawer({ title: x.label + ' · ' + x.period, body: '<form class="form" id="pyf"><p class="small mute f full">HQ’nun hesabı ' + M(x.amount) + '. Beyannamedeki tutar farklıysa onu yazın.</p>' + F({ name: 'amount', label: 'Ödenen tutar (₺)', value: x.amount, required: 1, attrs: ' inputmode="decimal"' }) + F({ name: 'on', label: 'Ödeme tarihi', type: 'date', value: d.today, required: 1, attrs: ' max="' + d.today + '"' }) + '<p class="small dim f full">Bu yalnızca HQ’daki işarettir; ödemeyi siz ya da mali müşaviriniz yapar.</p><p class="msg bad f full" role="alert"></p></form>', foot: '<button class="btn pri" type="submit" form="pyf">Ödendi olarak işaretle</button>' });
      dr.querySelector('#pyf').onsubmit = async function (ev) { ev.preventDefault(); var b = dr.querySelector('button[type=submit]'), v = H.vals(this); v.key = x.key; H.busy(b, 1); try { await H.api('books/paid', 'POST', v); H.closeLayer(); H.toast('İşaretlendi', 'ok'); await load(); } catch (err) { this.querySelector('.msg').textContent = err.message; H.busy(b, 0); } };
    }

    /* ---------- settings ---------- */
    function settings() {
      var s = d.settings, N = function (k, l, h) { return F({ name: k, label: l, value: s[k] || '', attrs: ' inputmode="decimal"', hint: h }); };
      return '<form id="bkf"><div class="card"><h2 class="h2" style="margin-bottom:4px">Başlangıç bilgileri</h2><p class="small dim" style="margin-bottom:14px">HQ hesabı bu aydan başlatır. Öncesini mali müşavirinizden alıp girin; bilmediğinizi boş bırakın, sonra değiştirebilirsiniz.</p><div class="form">' +
          F({ name: 'from', label: 'Hesabın başladığı ay', type: 'month', value: s.from, required: 1, full: 1, attrs: ' max="' + d.today.slice(0, 7) + '"' }) + N('openVat', 'Önceki aydan devreden KDV (₺)', 'Son KDV beyannamesindeki “sonraki döneme devreden”.') + N('openIncome', 'O yılın önceki geliri (₺)', 'Yılbaşından başlangıç ayına kadar, KDV hariç.') + N('openExpense', 'O yılın önceki gideri (₺)', 'Aynı dönem, ödenen Bağ-Kur dahil.') + N('openGecici', 'O yıl hesaplanan geçici vergi (₺)', 'Önceki dönemlerin toplamı.') + N('openLoss', 'Geçmiş yıllardan devreden zarar (₺)') + '</div></div>' +
        '<div class="card" style="margin-top:16px"><h2 class="h2" style="margin-bottom:14px">Bağ-Kur ve vergi durumu</h2><div class="form">' + N('bagkur', 'Aylık Bağ-Kur primi (₺)', '2026’da en düşük prim 11.808,23 ₺, 5 puan indirimle 10.156,73 ₺. Prim yılbaşında değişir. Ödemiyorsanız boş bırakın.') + F({ name: 'quarterly', type: 'check', label: 'Muhtasar üç ayda bir veriliyor', value: s.quarterly, full: 1, hint: 'Çalışan sayısı 10’a kadarsa seçilebilir. Bilmiyorsanız boş bırakın.' }) +
          F({ name: 'young', type: 'check', label: 'Genç girişimci istisnasından yararlanıyorum', value: s.young, full: 1, hint: 'İlk mükellefiyetini 29 yaşını doldurmadan açanlar için, üç takvim yılı. 2026’da yıllık 400.000 ₺ kâra kadar. Vergi dairesinden alındığından emin değilseniz işaretlemeyin.' }) + F({ name: 'youngFrom', label: 'Mükellefiyetin başladığı yıl', type: 'number', value: s.youngFrom || '', attrs: ' min="2018" max="' + d.today.slice(0, 4) + '"' }) + '</div></div>' +
        '<div class="savebar"><span class="small mute">Bu bölümü yalnızca hesap sahibi görür.</span><div class="row"><p class="msg bad" role="alert"></p><button class="btn pri" type="submit">Kaydet</button></div></div></form>';
    }
    async function save(x) { x.preventDefault(); var b = this.querySelector('button[type=submit]'), msg = this.querySelector('.msg'); msg.textContent = ''; H.busy(b, 1); try { await H.api('books/settings', 'PUT', H.vals(this)); H.toast('Kaydedildi', 'ok'); H.go('view=muhasebe'); } catch (err) { msg.textContent = err.message; H.busy(b, 0); } }

    main.onchange = function (x) { if (x.target.id === 'vm') { vm = x.target.value; main.querySelector('#vatbox').innerHTML = vatBox(); } if (x.target.id === 'lm') { lm = x.target.value; draw(); } };
    main.onclick = async function (x) {
      var t = x.target.closest('button'); if (!t) return; var g = function (a) { return t.getAttribute(a); }, by = function (l, k, v) { return l.filter(function (y) { return y[k] === v; })[0]; };
      if (g('data-add')) return form(null, g('data-add'));
      if (g('data-edit')) return form(by(d.lines, 'id', g('data-edit')));
      if (g('data-pay')) return pay(by(d.items, 'key', g('data-pay')));
      if (g('data-fee')) { var p = d.fees[+g('data-fee')]; return form({ label: p.artist + ' · ' + p.label, category: 'Sanatçı ücreti', party: p.artist, date: p.date, gross: p.currency === 'TRY' ? p.amount : '', rate: p.currency === 'TRY' ? 20 : 0, abroad: p.currency !== 'TRY', note: p.currency === 'TRY' ? '' : H.money(p.amount, p.currency) + '; ₺ karşılığını ödeme günkü kurla girin' }, 'expense', p.ref); }
      var act = g('data-undo') ? ['books/paid', 'POST', { key: g('data-undo'), undo: true }, 'İşaret kaldırıldı'] : g('data-st') ? ['books/lines/' + g('data-id'), 'PUT', { status: g('data-st') }, g('data-st') === 'ok' ? 'Gider yazıldı' : 'Defter dışında bırakıldı'] : t.hasAttribute('data-okall') ? ['books/lines/approve', 'POST', { ids: d.review.filter(function (y) { return !y.flag; }).map(function (y) { return y.id; }) }, 'Gider yazıldı'] : t.hasAttribute('data-pull') ? ['books/pull', 'POST', {}, ''] : null;
      if (!act) return; H.busy(t, 1);
      try { var r = await H.api(act[0], act[1], act[2]); H.toast(act[3] || (r.added ? r.added + ' yeni fatura geldi' : 'Yeni fatura yok'), 'ok'); await load(); } catch (err) { H.toast(err.message, 'bad'); H.busy(t, 0); }
    };
    await load();
  };
})();
