/* Masaların kişi limiti, QR'ı ve misafirleri: her masada en fazla kaç kişi olur, kim bilgisini girdi. */
(function () {
  var H = HQ, e = H.esc;
  // How many people each table of the plan takes at this event. Together with the event's capacity: how many are left for standing guests.
  H.parts.tableLimits = async function (eventId, changed) {
    var d; try { d = await H.api('table-guests/' + eventId); } catch (err) { H.toast(err.message, 'bad'); return; }
    if (!d.seats.length) { H.toast('Bu etkinliğin mekânında masa planı yok.', 'bad'); return; }
    var ts = d.seats.slice().sort(function (a, b) { return a.label.localeCompare(b.label, 'tr', { numeric: true }); });
    var dr = H.drawer({ title: 'Masaların kişi limiti', body: '<p class="mute" style="margin-bottom:14px">Her masada en fazla kaç kişi olabileceği. Misafir bu sayıdan kalabalıksa masayı seçemez, limit dolunca masaya kimse eklenemez. Limit girilen etkinlikte onaylanan her masanın bir QR’ı ve misafir listesi olur.</p>' +
      '<form id="tl"><div class="grid g2">' + ts.map(function (t) { return '<div class="f"><label for="tl-' + e(t.id) + '">' + e(t.label) + '</label><input id="tl-' + e(t.id) + '" data-tl="' + e(t.id) + '" type="number" min="0" max="200" step="1" inputmode="numeric" placeholder="Limit yok" value="' + (t.max || '') + '"></div>'; }).join('') + '</div><p id="tl-sum" style="margin-top:14px" aria-live="polite"></p><p class="msg bad" role="alert" style="margin-top:10px"></p></form>',
      foot: '<button class="btn ghost" type="button" id="tl-x">Vazgeç</button><button class="btn pri" type="submit" form="tl">Limitleri kaydet</button>' });
    var sum = function () { var n = 0; dr.querySelectorAll('[data-tl]').forEach(function (i) { n += Math.max(0, parseInt(i.value, 10) || 0); }); dr.querySelector('#tl-sum').innerHTML = 'Masalar toplam <b>' + n + '</b> kişi' + (d.capacity ? n > d.capacity ? ' · <b style="color:var(--warn)">kapasiteden (' + d.capacity + ') ' + (n - d.capacity) + ' kişi fazla</b>' : ' · ayakta <b>' + (d.capacity - n) + '</b> kişilik yer kalır (kapasite ' + d.capacity + ')' : '') + '.'; };
    dr.querySelector('#tl').oninput = sum; sum(); dr.querySelector('#tl-x').onclick = function () { H.closeLayer(); };
    dr.querySelector('#tl').onsubmit = async function (x) {
      x.preventDefault(); var out = {}, btn = dr.querySelector('button[type=submit]'); dr.querySelectorAll('[data-tl]').forEach(function (i) { if (+i.value > 0) out[i.getAttribute('data-tl')] = i.value; });
      H.busy(btn, 1); try { await H.api('table-guests/' + eventId, 'PUT', { seats: out }); H.closeLayer(); H.toast('Kişi limitleri kaydedildi', 'ok'); if (changed) changed(); } catch (err) { dr.querySelector('.msg').textContent = err.message; H.busy(btn, 0); }
    };
  };
  // One table: its QR, the holder's link and everybody whose details are in.
  H.parts.tableGuests = async function (eventId, key, changed) {
    var d; try { d = await H.api('table-guests/' + eventId); } catch (err) { H.toast(err.message, 'bad'); return; }
    var t = d.tables.filter(function (x) { return x.key === key; })[0], can = H.me.role !== 'viewer'; if (!t) { H.toast('Bu masa artık yok.', 'bad'); return; }
    var left = Math.max(0, t.max - t.count);
    var dr = H.drawer({ title: [t.label || 'Masa', t.name].join(' · '), body:
      '<div class="row" style="gap:18px;align-items:flex-start;margin-bottom:18px"><img src="' + e(t.qr) + '" alt="' + e((t.label || 'Masa') + ' QR kodu') + '" width="150" height="150" style="border-radius:14px;background:#fff;flex:none"><div style="flex:1;min-width:220px"><p><b>' + t.count + ' / ' + t.max + '</b> kişinin bilgisi girildi' + (left ? ' · ' + left + ' kişi eksik' : ' · masa dolu') + '</p><p class="small mute" style="margin:6px 0 12px">Misafir QR’ı okutunca bilgisini girer ve kendi giriş kartını alır. Kapıda okutulunca bu masanın listesi açılır.</p><div class="row" style="gap:8px"><button class="btn sm pri" type="button" data-copy="' + e(location.origin + t.url) + '" data-copied="Masa sahibinin linki kopyalandı">' + H.ico('copy') + 'Masa sahibinin linki</button><button class="btn sm" type="button" data-copy="' + e(location.origin + t.join) + '" data-copied="Misafir linki kopyalandı">' + H.ico('copy') + 'Misafir linki</button><a class="btn sm" href="' + e(t.qr) + '" download="' + e((t.label || 'masa').replace(/\s+/g, '-').toLowerCase()) + '-qr.png">' + H.ico('down') + 'QR’ı indir</a></div></div></div>' +
      '<h3 class="h2" style="margin-bottom:8px">Misafirler</h3>' + (t.people.length ? '<div class="card flat"><div class="list">' + t.people.map(function (p) { return '<div class="item"><span class="av' + (p.in ? ' in' : '') + '">' + H.initials(p.name) + '</span><div class="main"><span class="t">' + e(p.name) + (p.guests > 1 ? ' · ' + p.guests + ' kişi' : '') + '</span><span class="mute small">' + e([p.host ? 'Masa sahibi' : '', p.phone, p.email].filter(Boolean).join(' · ')) + '</span></div><div class="acts">' + (p.in ? H.pill('checkedin', 'İçeride') : can ? '<button class="btn sm ghost" type="button" data-off="' + e(p.id) + '" data-name="' + e(p.name) + '">Çıkar</button>' : '') + '</div></div>'; }).join('') + '</div></div>' : '<p class="small mute">Henüz kimse bilgisini girmedi. Masa sahibinin linkini gönderin.</p>') });
    dr.querySelectorAll('[data-off]').forEach(function (b) { b.onclick = async function () {
      var ok = await H.modal({ title: 'Misafir masadan çıkarılsın mı?', text: b.getAttribute('data-name') + ' bu masadan çıkar. Giriş kartını bu masa için aldıysa kartı da geçersiz olur.', ok: 'Çıkar', danger: 1 });
      if (ok) { try { await H.api('table-guests/' + eventId + '/' + key + '/' + b.getAttribute('data-off'), 'DELETE', {}); H.toast('Masadan çıkarıldı', 'ok'); if (changed) await changed(); } catch (err) { H.toast(err.message, 'bad'); } }
      H.parts.tableGuests(eventId, key, changed);
    }; });
  };
})();
