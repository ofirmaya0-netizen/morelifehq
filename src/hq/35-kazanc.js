/* Getir & kazan: promoterlar ve misafirler linklerinden gelen her kişi için kazanır. Ayarlar, kim kimi getirdi, hak ediş ve ödemeler. */
(function () {
  var H = HQ, e = H.esc, F = H.field;
  var KIND = { promoter: 'Promoter', buyer: 'Bilet alıcısı', guest: 'Misafir' }, METHOD = { bank: 'Banka', cash: 'Nakit', other: 'Diğer' };
  function tile(label, value, sub) { return '<div class="stat"><span class="lbl">' + label + '</span><span class="num sm">' + value + '</span>' + (sub ? '<span class="small mute">' + sub + '</span>' : '') + '</div>'; }

  H.parts.earn = async function (root, eventId) {
    var d, P = 'tickets/' + eventId, E = P + '/earn', ro = H.me.readOnly, cur;
    var M = function (n) { return H.money(n, cur); };
    function oops(err) { H.toast(err.message, 'bad'); }
    async function load() { d = await H.api(E); cur = d.currency; draw(); }
    function rate(x) { return [x.pct ? '%' + x.pct : '', x.fixed ? M(x.fixed) + ' / kişi' : ''].filter(Boolean).join(' + ') || 'oran yok'; }
    function money3(x) { return '<td class="r"><b>' + M(x.earned) + '</b></td><td class="r">' + (x.paid ? M(x.paid) : '<span class="dim">—</span>') + '</td><td class="r"><b style="color:var(--' + (x.balance > 0 ? 'ink' : x.balance < 0 ? 'bad' : 'mute') + ')">' + M(x.balance) + '</b></td>'; }
    function payBtn(x) { return ro || !(x.balance > 0) ? '' : '<button class="btn sm" type="button" data-pay="' + e(x.key) + '">Ödeme gir</button>'; }
    function draw() {
      var st = d.settings, g = st.guest, t = d.totals, ev = d.event, door = st.basis === 'checkin';
      var pms = d.rows.filter(function (x) { return x.kind === 'promoter'; }), gs = d.rows.filter(function (x) { return x.kind !== 'promoter'; });
      root.innerHTML = '<div class="grid g4" style="margin-bottom:22px">' +
          tile('Getirilen kişi', t.people, t.in + ' kişi kapıdan girdi') + tile('Hak ediş', M(t.earned), !ev.sells ? 'Kapıdan giren her kişi sayılıyor' : door ? 'Biletler kapıdan girişte sayılıyor' : 'Biletler satılınca sayılıyor') + tile('Ödenen', M(t.paid), d.payouts.length ? d.payouts.length + ' ödeme kaydı' : 'Henüz ödeme yok') + tile('Kalan', '<span style="color:var(--' + (t.balance > 0 ? 'warn' : 'ink') + ')">' + M(t.balance) + '</span>', t.balance > 0 ? 'Ödenecek' : 'Borç yok') + '</div>' +
        // the rules of this event
        '<form class="card" id="ef"><div class="sec-h" style="margin-bottom:6px"><h2 class="h2">Kurallar</h2></div><p class="small mute" style="margin-bottom:14px">Promoterın oranı kendi kaydında; misafirlerin oranı burada. Linkle gelen biri promoterdan da bir misafirden de geldiyse promoterın sayılır. Kendi linkiyle kendine bilet alan kazanmaz.</p><div class="form">' +
          (ev.sells ? F({ name: 'basis', label: 'Biletler ne zaman sayılsın', type: 'select', value: st.basis, options: [['checkin', 'Kapıdan girişte (önerilen)'], ['sale', 'Bilet satılınca']], hint: 'Kapıdan girişte: gelmeyen kişi için ödeme yok. RSVP’de her zaman giriş sayılır.' }) : '') +
          F({ name: 'on', type: 'check', label: 'Misafirler de kazansın', value: g.on, hint: 'Bileti ya da onaylı yeri olan herkes kendi linkini paylaşır; linkle gelen her arkadaşı için kazanır.' }) +
          (ev.sells ? F({ name: 'pct', label: 'Arkadaşın biletinden pay (%)', type: 'number', value: g.pct || '', attrs: ' min="0" max="50" step="0.5"' + (ro ? ' disabled' : ''), hint: 'Hizmet bedeli hariç bilet fiyatından' }) : '') +
          F({ name: 'fixed', label: 'Kişi başı (' + cur + ')', type: 'number', value: g.fixed || '', attrs: ' min="0" step="1"' + (ro ? ' disabled' : ''), hint: ev.sells ? 'Yüzdeye eklenir; RSVP’de yalnızca bu tutar geçer' : 'Linkle gelip kapıdan giren her arkadaş için' }) +
          F({ name: 'max', label: 'Misafir başına en fazla kişi', type: 'number', value: g.max || '', attrs: ' min="0" max="1000" step="1"' + (ro ? ' disabled' : ''), hint: 'Boş ya da 0: sınır yok' }) + '</div>' +
          (ro ? '' : '<div class="row between" style="margin-top:14px"><p class="msg bad" role="alert"></p><button class="btn pri" type="submit">Kuralları kaydet</button></div>') + '</form>' +
        // promoters: their link, panel and what they are owed
        '<div class="sec"><div class="sec-h"><h2 class="h2">Promoterlar</h2>' + (ro ? '' : '<button class="btn sm" type="button" id="pm-new">' + H.ico('plus') + 'Promoter ekle</button>') + '</div>' +
          (pms.length ? '<div class="card flat"><div class="scroll"><table><thead><tr><th>Promoter</th><th class="r">Getirdiği</th><th class="r">Giren</th><th class="r">Hak ediş</th><th class="r">Ödenen</th><th class="r">Kalan</th><th></th></tr></thead><tbody>' + pms.map(function (x) {
            return '<tr><td><b>' + e(x.name) + '</b> ' + (x.active === false ? H.pill('archived', 'Kapalı') : '') + (x.gone ? H.pill('archived', 'Silindi') : '') + '<br><span class="small mute">' + e(x.code || '') + (x.code ? ' · ' + e(rate(x)) : '') + '</span></td><td class="r">' + x.people + '</td><td class="r">' + x.in + '</td>' + money3(x) +
              '<td class="r"><div class="row" style="justify-content:flex-end;flex-wrap:nowrap">' + (x.link ? '<button class="btn sm" type="button" data-copy="' + e(x.link) + '" data-copied="Link kopyalandı">' + H.ico('copy') + 'Link</button>' : '') + (x.panelUrl ? '<button class="btn sm" type="button" data-copy="' + e(x.panelUrl) + '" data-copied="Panel linki kopyalandı">Paneli</button>' : '') + payBtn(x) + (ro || x.gone ? '' : '<button class="btn sm ghost" type="button" data-pm="' + e(x.code) + '">Düzenle</button>') + '</div></td></tr>';
          }).join('') + '</tbody></table></div></div><p class="small dim" style="margin-top:8px">' + (ev.published ? '“Link” biletli gecede satış, RSVP gecesinde başvuru linkidir; ikisinde de linkle gelen promoterın sayılır. ' : 'Linkler etkinlik yayınlanınca çalışır. ') + '“Paneli” promoterın kendi rakamlarını gördüğü özel sayfadır; misafirlerin iletişim bilgisini göstermez.</p>'
            : '<p class="mute small">Promoter yok. Her promotera kendi linkini verin; linkten gelen biletler ve listeye yazılanlar burada toplanır.</p>') + '</div>' +
        // guests and ticket buyers who brought friends
        '<div class="sec"><h2 class="h2" style="margin-bottom:12px">Arkadaş getirenler</h2>' +
          (!g.on ? '<p class="mute small">Misafir kazancı kapalı. Açınca bilet alanlar ve onaylı misafirler, linklerinden gelen arkadaşları için kazanır.</p>'
            : gs.length ? '<div class="card flat"><div class="scroll"><table><thead><tr><th>Kişi</th><th class="r">Getirdiği</th><th class="r">Giren</th><th class="r">Hak ediş</th><th class="r">Ödenen</th><th class="r">Kalan</th><th></th></tr></thead><tbody>' + gs.map(function (x) {
                return '<tr><td><b>' + e(x.name) + '</b> ' + H.pill('archived', KIND[x.kind] || x.kind) + '<br><span class="small mute">' + e([x.email, x.phone, x.orderNo].filter(Boolean).join(' · ')) + '</span></td><td class="r">' + x.people + '</td><td class="r">' + x.in + (g.max && x.in > g.max ? ' <span class="small mute">(' + g.max + ' ödenir)</span>' : '') + '</td>' + money3(x) + '<td class="r">' + payBtn(x) + '</td></tr>';
              }).join('') + '</tbody></table></div></div>'
            : '<p class="mute small">Henüz kimse linkiyle arkadaş getirmedi. Link, onaylanan misafirin giriş kartında ve bilet alanın sipariş sayfasında.</p>') + '</div>' +
        // what was paid, newest first
        '<div class="sec"><div class="sec-h"><h2 class="h2">Ödemeler</h2>' + (d.rows.length ? '<a class="btn sm ghost" href="/api/hq/' + E + '.csv" download>' + H.ico('down') + 'CSV indir</a>' : '') + '</div>' +
          (d.payouts.length ? '<div class="card flat"><div class="list">' + d.payouts.map(function (p) {
            return '<div class="item"><div class="main"><span class="t">' + e(p.name) + ' · <b>' + H.money(p.amount, p.currency) + '</b></span><span class="mute small">' + e(H.fmtDate(p.at.slice(0, 10))) + ' · ' + e(METHOD[p.method] || p.method) + (p.note ? ' · ' + e(p.note) : '') + (p.by ? ' · ' + e(p.by) : '') + '</span></div>' + (ro ? '' : '<button class="btn sm ghost" type="button" data-unpay="' + e(p.id) + '">Sil</button>') + '</div>';
          }).join('') + '</div></div>' : '<p class="mute small">Ödeme kaydı yok.</p>') +
          '<p class="small dim" style="margin-top:8px">Para HQ’dan çıkmaz: ödemeyi bankadan yapın, sonra “Ödeme gir” ile kaydedin. Kişinin gördüğü “ödenen” tutarı buradan gelir.</p></div>';
      var f = root.querySelector('#ef');
      if (ro) f.querySelectorAll('input,select').forEach(function (x) { x.disabled = true; });
      else f.onsubmit = async function (x) {
        x.preventDefault(); var b = f.querySelector('button[type=submit]'), v = H.vals(f), msg = f.querySelector('.msg'); msg.textContent = ''; H.busy(b, 1);
        var put = { guest: { on: v.on, fixed: v.fixed || 0, max: v.max || 0 } }; if ('basis' in v) put.basis = v.basis; if ('pct' in v) put.guest.pct = v.pct || 0;
        try { await H.api(E, 'PUT', put); H.toast('Kurallar kaydedildi', 'ok'); await load(); } catch (err) { msg.textContent = err.message; H.busy(b, 0); }
      };
    }
    function payForm(x) {
      var dr = H.drawer({ title: 'Ödeme gir · ' + x.name, body: '<p class="mute small" style="margin-bottom:14px">' + e(KIND[x.kind] || '') + ' · hak ediş ' + e(M(x.earned)) + (x.paid ? ', ödenen ' + e(M(x.paid)) : '') + '. Ödemeyi bankadan yaptıktan sonra kaydedin.</p><form class="form" id="pyf">' +
          F({ name: 'amount', label: 'Tutar (' + cur + ')', type: 'number', value: x.balance, required: 1, attrs: ' min="0.01" step="0.01"' }) + F({ name: 'method', label: 'Nasıl ödendi', type: 'select', value: 'bank', options: [['bank', 'Banka'], ['cash', 'Nakit'], ['other', 'Diğer']] }) +
          F({ name: 'note', label: 'Not (yalnızca HQ’da)', full: 1, max: 200, ph: 'Dekont no, açıklama…' }) + '<p class="msg bad f full" role="alert"></p></form>',
        foot: '<button class="btn pri" type="submit" form="pyf">Kaydet</button>' });
      dr.querySelector('#pyf').onsubmit = async function (ev) {
        ev.preventDefault(); var b = dr.querySelector('button[type=submit]'), v = H.vals(this), f = this; H.busy(b, 1);
        try { await H.api(E + '/payouts', 'POST', { earner: x.key, amount: v.amount, method: v.method, note: v.note }); H.closeLayer(); H.toast('Ödeme kaydedildi', 'ok'); await load(); } catch (err) { f.querySelector('.msg').textContent = err.message; H.busy(b, 0); }
      };
    }
    function promoForm(pm) {
      var isNew = !pm; pm = pm || { pct: '', fixed: '', active: true };
      var dr = H.drawer({ title: isNew ? 'Yeni promoter' : pm.name, body: '<form class="form" id="pmf">' + F({ name: 'name', label: 'Ad', value: pm.name, required: 1, full: 1, ph: 'Kişi ya da mekân', max: 80 }) + (isNew ? F({ name: 'code', label: 'Link kodu', full: 1, ph: 'CAN', hint: 'Linkte görünür: …?p=CAN. Boş bırakılırsa addan üretilir.', attrs: ' autocapitalize="characters"' }) : '') +
        F({ name: 'pct', label: 'Bilet fiyatından (%)', type: 'number', value: pm.pct || '', attrs: ' min="0" max="100" step="0.01"', hint: 'Biletli gecede' }) + F({ name: 'fixed', label: 'Kişi başı (' + cur + ')', type: 'number', value: pm.fixed || '', attrs: ' min="0" step="0.01"', hint: 'Her bilet ya da kapıdan giren her misafir için' }) +
        F({ name: 'note', label: 'Not (yalnızca HQ’da)', value: pm.note, full: 1 }) + F({ name: 'active', type: 'check', label: 'Link aktif', value: pm.active !== false, full: 1, hint: 'Kapatılınca yeni gelenler bu promotera yazılmaz; eskiler kalır.' }) + '<p class="msg bad f full" role="alert"></p></form>',
        foot: (isNew ? '' : '<button class="btn ghost bad" type="button" id="pm-del">Sil</button>') + '<button class="btn pri" type="submit" form="pmf">Kaydet</button>' });
      dr.querySelector('#pmf').onsubmit = async function (x) { x.preventDefault(); var b = dr.querySelector('button[type=submit]'), v = H.vals(this), f = this; if (v.pct === '') v.pct = 0; if (v.fixed === '') v.fixed = 0; H.busy(b, 1); try { await H.api(P + '/promoters' + (isNew ? '' : '/' + pm.code), isNew ? 'POST' : 'PUT', v); H.closeLayer(); H.toast('Promoter kaydedildi', 'ok'); await load(); } catch (err) { f.querySelector('.msg').textContent = err.message; H.busy(b, 0); } };
      var del = dr.querySelector('#pm-del'); if (del) del.onclick = async function () { if (!(await H.modal({ title: 'Promoter silinsin mi?', text: 'Linki ve paneli çalışmaz olur. Ödeme kayıtları kalır.', ok: 'Sil', danger: 1 }))) return; try { await H.api(P + '/promoters/' + pm.code, 'DELETE', {}); H.closeLayer(); H.toast('Promoter silindi', 'ok'); await load(); } catch (err) { oops(err); } };
    }
    root.onclick = async function (x) {
      var el;
      if (x.target.closest('#pm-new')) promoForm(null);
      else if ((el = x.target.closest('[data-pm]'))) { var code = el.getAttribute('data-pm'), pm; try { pm = (await H.api(P)).promoters.filter(function (y) { return y.code === code; })[0]; } catch (err) { oops(err); return; } if (pm) promoForm(pm); }
      else if ((el = x.target.closest('[data-pay]'))) { var k = el.getAttribute('data-pay'), row = d.rows.filter(function (y) { return y.key === k; })[0]; if (row) payForm(row); }
      else if ((el = x.target.closest('[data-unpay]'))) {
        if (!(await H.modal({ title: 'Ödeme kaydı silinsin mi?', text: 'Yalnızca HQ’daki kayıt silinir; bankadan yapılan ödeme geri gelmez.', ok: 'Sil', danger: 1 }))) return;
        try { await H.api(E + '/payouts/' + el.getAttribute('data-unpay'), 'DELETE', {}); H.toast('Ödeme kaydı silindi', 'ok'); await load(); } catch (err) { oops(err); }
      }
    };
    await load();
  };
})();
