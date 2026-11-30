/* Booking içindeki lojistik: uçuş, transfer, otel, gösteri günü saatleri ve day sheet (PDF, sanatçıya ve menajere e-postayla) */
(function () {
  var H = HQ, e = H.esc, F = H.field;
  var hhmm = function (iso) { return new Date(Date.parse(iso) + 3 * 36e5).toISOString().slice(11, 16); };
  var HOLD = { off: 'Otomatik gönderim kapalı. “Şimdi gönder” ile gönderebilirsiniz.', email: 'E-posta bağlı olmadığı için gönderilemiyor (Ayarlar › E-posta).', stage: 'Booking hâlâ “Teklif” aşamasında ya da “Olmadı” işaretli. Onaylandığında kendiliğinden gider.', past: 'Gösteri tarihi geçtiği için kendiliğinden gönderilmez.', failed: 'Üç kez denendi, gönderilemedi. Adresleri kontrol edip “Şimdi gönder” ile yeniden deneyin.' };

  // root: boş bir kapsayıcı · b: booking (b.advance ile) · onBooking: sunucudan dönen güncel booking’i üst ekrana verir
  H.bookingAdvance = function (root, id, b, onBooking) {
    var a = b.advance, base = 'bookings/' + id + '/advance', dirty = {};
    function people(s) { return s.to.concat(s.cc || []).map(e).join(', '); }
    function status() {
      var s = a.state, last = a.lastSent, to = a.recipients.to.concat(a.recipients.cc), err = a.lastError ? ' Son deneme: ' + e(a.lastError.error) + '.' : '';
      if (s === 'none') return H.note('', 'Uçuş, transfer, otel ve saatleri girin. Liste tamamlandığında day sheet PDF olarak sanatçıya ve menajere <b>kendiliğinden</b> e-postayla gider.');
      if (s === 'incomplete') return H.note('warn', '<b>' + a.missing.length + ' eksik var.</b> Tamamlandığında day sheet kendiliğinden gider.');
      if (s === 'queued') return H.note('ok', '<b>Her şey tamam.</b> Day sheet ' + hhmm(a.dueAt) + '’den sonraki ilk turda (en geç 15 dakika içinde) şu adreslere gidecek: ' + to.map(e).join(', ') + '. Bir şeyi düzeltirseniz süre baştan başlar.');
      if (s === 'ready') return H.note(a.hold === 'failed' || a.hold === 'email' ? 'bad' : 'warn', '<b>Her şey tamam, ama henüz gönderilmedi.</b> ' + HOLD[a.hold] + err);
      if (s === 'sent') return H.note('ok', '<b>Day sheet gönderildi</b> (sürüm ' + last.version + ', ' + H.fmtTime(last.at) + '): ' + people(last) + '.');
      return H.note('warn', '<b>Gönderildikten sonra değişiklik yapıldı.</b> Sanatçıdaki kopya eski (sürüm ' + last.version + ', ' + H.fmtTime(last.at) + '). Güncel hali kendiliğinden gitmez; hazır olduğunda “Güncel halini gönder”e basın.' + (a.missing.length ? ' Önce eksikleri tamamlayın.' : '') + err);
    }
    function check() {
      var c = b.check; if (!c || c.state === 'none') return '';
      var who = e(c.to || 'Kontrol eden kişi'), stop = c.missing.length ? ' <span style="color:var(--warn)">Şu an gidemez; Ayarlar › WhatsApp’ta eksik: ' + e(c.missing.join(', ')) + '.</span>' : '', err = c.error ? ' <span style="color:var(--bad)">Son deneme: ' + e(c.error.error) + '.</span>' : '';
      var line = c.state === 'sent' ? who + '’e kontrol bildirimi WhatsApp’tan gitti (' + H.fmtTime(c.sent.at) + ', gösteriye ' + e(c.sent.days) + ' gün kala).' : c.state === 'due' ? who + '’e kontrol bildirimi sıradaki turda (10:00’dan sonra) WhatsApp’tan gidecek.' + stop + err : 'Gösteriden 15 gün önce, ' + H.fmtDate(c.on) + ' günü ' + who + '’e WhatsApp’tan kontrol bildirimi gidecek.' + stop;
      return '<div class="row between" style="margin-top:14px;padding-top:14px;border-top:1px solid var(--line)"><p class="small mute" style="flex:1 1 260px">' + line + '</p>' + (c.missing.length ? '' : '<button class="btn sm ghost" type="button" id="adv-check">' + (c.state === 'sent' ? 'Yeniden gönder' : 'Şimdi gönder') + '</button>') + '</div>';
    }
    function flightRow(f) {
      return '<div class="item"><div class="main"><span class="t">' + e(f.no) + ' <span class="num-t" style="font-weight:500">' + e(f.from) + ' ' + e(f.dep) + ' → ' + e(f.to) + (f.arr ? ' ' + e(f.arr) : '') + '</span></span><span class="mute small">' + [f.dir === 'out' ? 'Dönüş' : 'Geliş', H.fmtDate(f.date), e(f.airline), e(f.passenger), f.pnr ? 'PNR ' + e(f.pnr) : ''].filter(Boolean).join(' · ') + '</span></div><div class="acts"><button class="btn sm ghost" type="button" data-fedit="' + f.id + '">Düzenle</button><button class="btn sm ghost" type="button" data-fdel2="' + f.id + '" aria-label="Uçuşu sil">Sil</button></div></div>';
    }
    function transferRow(t) {
      return '<div class="item"><div class="main"><span class="t">' + e(t.from) + ' → ' + e(t.to) + '</span><span class="mute small">' + [H.fmtDate(t.date) + ' ' + e(t.time), t.driver ? 'Şoför ' + e(t.driver) : '', e(t.phone), e(t.vehicle)].filter(Boolean).join(' · ') + '</span></div><div class="acts"><button class="btn sm ghost" type="button" data-tedit="' + t.id + '">Düzenle</button><button class="btn sm ghost" type="button" data-tdel="' + t.id + '" aria-label="Transferi sil">Sil</button></div></div>';
    }
    function flag(name, label, hint) { return '<label class="check" style="margin-top:12px"><input type="checkbox" data-flag="' + name + '"' + (a[name] ? ' checked' : '') + '><span>' + label + (hint ? '<small>' + hint + '</small>' : '') + '</span></label>'; }
    function saveRow(msg) { return '<div class="row between" style="margin-top:16px"><p class="msg bad" role="alert"></p><button class="btn pri" type="submit">' + (msg || 'Kaydet') + '</button></div>'; }
    function sortBy(list, k1, k2) { return list.slice().sort(function (x, y) { return (x[k1] + x[k2]).localeCompare(y[k1] + y[k2]); }); }

    function draw() {
      var canSend = a.ready && a.emailOn && a.state !== 'sent', sendLabel = a.lastSent ? 'Güncel halini gönder' : 'Şimdi gönder';
      root.innerHTML = '<div class="sec"><div class="sec-h"><div><h2 class="h2">Lojistik ve day sheet</h2><p class="small mute" style="margin-top:4px">Sanatçının gelişinden dönüşüne her şey. Day sheet İngilizce hazırlanır.</p></div><div class="row">' +
        (a.state !== 'none' ? '<a class="btn" href="/api/hq/' + base + '/daysheet.pdf">' + H.ico('down') + 'PDF’i gör</a>' : '') + (canSend ? '<button class="btn pri" type="button" id="adv-send">' + H.ico('mail') + sendLabel + '</button>' : '') + '</div></div>' +
        '<div class="card" id="adv-status">' + status() + '<div class="row" style="margin-top:12px;gap:6px">' + a.checks.map(function (c) { return '<span class="pill plain ' + (c.ok ? 'ok' : 'warn') + '">' + (c.ok ? '✓ ' : '') + e(c.label) + '</span>'; }).join('') + '</div>' +
        flag('auto', 'Tamamlanınca kendiliğinden gönder', 'Kapalıyken day sheet yalnızca siz gönderdiğinizde gider.') +
        (a.sent.length > 1 ? '<p class="small dim" style="margin-top:12px">Önceki gönderimler: ' + a.sent.slice(0, -1).map(function (s) { return 'sürüm ' + s.version + ' · ' + H.fmtTime(s.at) + ' · ' + e(s.by); }).join(' — ') + '</p>' : '') + check() + '</div>' +
        '<div class="grid g2" style="margin-top:14px;align-items:start">' +

        '<div class="card" id="adv-flights"><div class="row between" style="margin-bottom:4px"><h2 class="h2">Uçuşlar</h2><button class="btn sm" type="button" id="adv-fnew">' + H.ico('plus') + 'Uçuş ekle</button></div>' +
        (a.flights.length ? '<div class="list tight">' + sortBy(a.flights, 'date', 'dep').map(flightRow).join('') + '</div>' : '<p class="mute small" style="margin:8px 0">' + (a.skipFlights ? 'Bu booking için uçuş gerekmiyor.' : 'Geliş ve dönüş uçuşlarını ekleyin. Ekipten biri ayrı uçuyorsa onu da ayrı satır olarak ekleyin.') + '</p>') +
        flag('skipFlights', 'Uçuş gerekmiyor', 'Sanatçı şehirdeyse ya da uçuşu kendisi ayarlıyorsa.') + '</div>' +

        '<div class="card" id="adv-transfers"><div class="row between" style="margin-bottom:4px"><h2 class="h2">Transferler</h2><button class="btn sm" type="button" id="adv-tnew">' + H.ico('plus') + 'Transfer ekle</button></div>' +
        (a.transfers.length ? '<div class="list tight">' + sortBy(a.transfers, 'date', 'time').map(transferRow).join('') + '</div>' : '<p class="mute small" style="margin:8px 0">' + (a.skipTransfers ? 'Bu booking için transfer gerekmiyor.' : 'Havalimanı → otel → mekân → otel → havalimanı. Her yolculuk bir satır.') + '</p>') +
        flag('skipTransfers', 'Transfer gerekmiyor') + '</div>' +

        '<form class="card" data-af="hotel"><h2 class="h2" style="margin-bottom:14px">Otel</h2><div class="form">' + F({ name: 'hotelName', label: 'Otel', value: a.hotelName, full: 1, max: 160 }) + F({ name: 'hotelAddress', label: 'Adres', value: a.hotelAddress, full: 1, max: 200 }) +
        F({ name: 'hotelCheckIn', label: 'Giriş', type: 'date', value: a.hotelCheckIn }) + F({ name: 'hotelCheckOut', label: 'Çıkış', type: 'date', value: a.hotelCheckOut }) + F({ name: 'hotelRoom', label: 'Oda', value: a.hotelRoom, ph: 'Suite, late check-out…', max: 120 }) + F({ name: 'hotelConf', label: 'Rezervasyon no', value: a.hotelConf, max: 60 }) + '</div>' +
        flag('skipHotel', 'Otel gerekmiyor') + saveRow() + '</form>' +

        '<form class="card" data-af="day"><h2 class="h2" style="margin-bottom:14px">Gösteri günü</h2><div class="form">' + F({ name: 'soundcheck', label: 'Soundcheck', type: 'time', value: a.soundcheck }) + F({ name: 'doors', label: 'Kapı açılış', type: 'time', value: a.doors }) + F({ name: 'setStart', label: 'Set başlangıç', type: 'time', value: a.setStart }) + F({ name: 'setEnd', label: 'Set bitiş', type: 'time', value: a.setEnd }) +
        F({ name: 'contactName', label: 'Sahadaki sorumlu', value: a.contactName, hint: 'Sanatçının o gün arayacağı kişi.', max: 120 }) + F({ name: 'contactPhone', label: 'Telefonu', type: 'tel', value: a.contactPhone, ph: '+90 5xx xxx xx xx', max: 40 }) + F({ name: 'venueAddress', label: 'Mekân adresi / sanatçı girişi', value: a.venueAddress, full: 1, max: 200 }) + '</div>' + saveRow() + '</form>' +

        '<form class="card" data-af="to" style="grid-column:1/-1"><h2 class="h2" style="margin-bottom:4px">Day sheet kime gidecek</h2><p class="small dim" style="margin-bottom:14px">Tek e-posta olarak hepsine birlikte gider; yanıtlar More Life adresine düşer.</p><div class="form">' +
        F({ name: 'artistEmail', label: 'Sanatçı e-postası', type: 'email', value: a.artistEmail }) + F({ name: 'managerEmail', label: 'Menajer / tour manager e-postası', type: 'email', value: a.managerEmail }) + F({ name: 'managerName', label: 'Menajerin adı', value: a.managerName, max: 120 }) + F({ name: 'managerPhone', label: 'Menajerin telefonu', type: 'tel', value: a.managerPhone, max: 40 }) +
        F({ name: 'cc', label: 'Kopya (CC)', value: (a.cc || []).join(', '), full: 1, ph: 'ajans@…, ekip@…', hint: 'İsteğe bağlı, en fazla 5 adres. Virgülle ayırın.' }) +
        F({ name: 'party', label: 'Gelen ekip', type: 'textarea', rows: 3, value: a.party, full: 1, ph: 'Her satıra bir kişi: ad ve görevi', max: 600 }) + F({ name: 'note', label: 'Day sheet’e yazılacak not (İngilizce)', type: 'textarea', rows: 3, value: a.note, full: 1, ph: 'Dinner is booked at the hotel for 20:00…', max: 1500 }) + '</div>' + saveRow() + '</form></div></div>';
      Object.keys(dirty).forEach(function (n) { var el = root.querySelector('[name="' + n + '"]'); if (el) el.value = dirty[n]; }); // başka kartta yazılıp henüz kaydedilmemiş alanlar yerinde kalır
    }
    function took(r, msg) { b = r.booking; a = b.advance; onBooking(b); draw(); if (msg) H.toast(msg, 'ok'); }
    draw();

    root.oninput = function (x) { if (x.target.name && x.target.closest('[data-af]')) dirty[x.target.name] = x.target.value; };
    root.onchange = async function (x) {
      var f = x.target.getAttribute && x.target.getAttribute('data-flag'); if (!f) return;
      x.stopPropagation(); var o = {}; o[f] = x.target.checked;
      try { took(await H.api(base, 'PUT', o), f === 'auto' ? (o[f] ? 'Otomatik gönderim açık' : 'Otomatik gönderim kapalı') : 'Kaydedildi'); } catch (err) { x.target.checked = !x.target.checked; H.toast(err.message, 'bad'); }
    };
    root.onsubmit = async function (x) {
      x.preventDefault(); x.stopPropagation(); var form = x.target, btn = form.querySelector('button[type=submit]'), msg = form.querySelector('.msg'), v = H.vals(form); msg.textContent = '';
      H.busy(btn, 1);
      try { var r = await H.api(base, 'PUT', v); Object.keys(v).forEach(function (n) { delete dirty[n]; }); took(r, 'Kaydedildi'); } catch (err) { msg.textContent = err.message; H.busy(btn, 0); }
    };
    root.onclick = async function (x) {
      var t = x.target, fe = t.closest('[data-fedit]'), fd = t.closest('[data-fdel2]'), te = t.closest('[data-tedit]'), td = t.closest('[data-tdel]');
      if (!(fe || fd || te || td || t.closest('#adv-fnew,#adv-tnew,#adv-send,#adv-check'))) return;
      x.stopPropagation();
      try {
        if (t.closest('#adv-check')) { if (await H.modal({ title: 'Kontrol bildirimi gönderilsin mi?', text: (b.check.to || 'Kontrol eden kişi') + ' bu booking’in güncel durumunu WhatsApp’tan alır.', ok: 'Gönder' })) took(await H.api('bookings/' + id + '/check-notice', 'POST', {}), 'Bildirim gönderildi'); }
        else if (t.closest('#adv-fnew')) flightForm(null);
        else if (fe) flightForm(a.flights.filter(function (f) { return f.id === fe.getAttribute('data-fedit'); })[0]);
        else if (t.closest('#adv-tnew')) transferForm(null);
        else if (te) transferForm(a.transfers.filter(function (f) { return f.id === te.getAttribute('data-tedit'); })[0]);
        else if (fd) { if (await H.modal({ title: 'Uçuş silinsin mi?', text: 'Uçuş day sheet’ten de çıkar.', ok: 'Sil', danger: 1 })) took(await H.api(base + '/flights/' + fd.getAttribute('data-fdel2'), 'DELETE', {}), 'Uçuş silindi'); }
        else if (td) { if (await H.modal({ title: 'Transfer silinsin mi?', text: 'Transfer day sheet’ten de çıkar.', ok: 'Sil', danger: 1 })) took(await H.api(base + '/transfers/' + td.getAttribute('data-tdel'), 'DELETE', {}), 'Transfer silindi'); }
        else if (t.closest('#adv-send')) {
          var to = a.recipients.to.concat(a.recipients.cc);
          if (Object.keys(dirty).length && !(await H.modal({ title: 'Kaydedilmemiş alanlar var', text: 'Kaydetmediğiniz değişiklikler day sheet’e girmez. Yine de gönderilsin mi?', ok: 'Yine de gönder' }))) return;
          if (!(await H.modal({ title: a.lastSent ? 'Güncel day sheet gönderilsin mi?' : 'Day sheet gönderilsin mi?', body: '<p class="mute">PDF şu adreslere e-postayla gider:</p><p style="margin-top:8px"><b>' + to.map(e).join('<br>') + '</b></p><p class="small dim" style="margin-top:10px">Göndermeden önce “PDF’i gör” ile son haline bakabilirsiniz.</p>', ok: 'Gönder' }))) return;
          var btn = root.querySelector('#adv-send'); H.busy(btn, 1, 'Gönderiliyor…');
          try { took(await H.api(base + '/send', 'POST', {}), 'Day sheet gönderildi'); } catch (err) { H.busy(btn, 0); throw err; }
        }
      } catch (err) { H.toast(err.message, 'bad'); }
    };

    function rowForm(title, fields, row, path, done) {
      var dr = H.drawer({ title: title, body: '<form class="form" id="rf">' + fields + '<p class="msg bad f full" role="alert"></p></form>', foot: '<button class="btn pri" type="submit" form="rf">' + (row ? 'Kaydet' : 'Ekle') + '</button>' });
      var form = dr.querySelector('#rf');
      form.onsubmit = async function (x) {
        x.preventDefault(); var btn = dr.querySelector('button[type=submit]'); H.busy(btn, 1);
        try { var r = await H.api(base + '/' + path + (row ? '/' + row.id : ''), row ? 'PUT' : 'POST', H.vals(form)); H.closeLayer(); took(r, done); } catch (err) { form.querySelector('.msg').textContent = err.message; H.busy(btn, 0); }
      };
    }
    function flightForm(f) {
      var n = f || { dir: a.flights.some(function (y) { return y.dir === 'in'; }) ? 'out' : 'in', date: '' };
      rowForm(f ? 'Uçuşu düzenle' : 'Uçuş ekle', F({ name: 'dir', label: 'Yön', type: 'select', value: n.dir, full: 1, options: [['in', 'Geliş'], ['out', 'Dönüş']] }) + F({ name: 'no', label: 'Uçuş no', value: n.no, required: 1, ph: 'TK 2504', max: 12 }) + F({ name: 'airline', label: 'Havayolu', value: n.airline, max: 80 }) +
        F({ name: 'from', label: 'Kalkış', value: n.from, required: 1, ph: 'IST', max: 60 }) + F({ name: 'to', label: 'Varış', value: n.to, required: 1, ph: 'BJV', max: 60 }) + F({ name: 'date', label: 'Tarih', type: 'date', value: n.date, required: 1, full: 1 }) +
        F({ name: 'dep', label: 'Kalkış saati', type: 'time', value: n.dep, required: 1 }) + F({ name: 'arr', label: 'Varış saati', type: 'time', value: n.arr }) + F({ name: 'passenger', label: 'Yolcu(lar)', value: n.passenger, full: 1, ph: 'Sanatçı + tour manager', max: 160 }) + F({ name: 'pnr', label: 'PNR / rezervasyon kodu', value: n.pnr, full: 1, max: 20, hint: 'Saatler yerel saattir.' }), f, 'flights', f ? 'Uçuş güncellendi' : 'Uçuş eklendi');
    }
    function transferForm(t) {
      var n = t || {};
      rowForm(t ? 'Transferi düzenle' : 'Transfer ekle', F({ name: 'from', label: 'Nereden', value: n.from, required: 1, full: 1, ph: 'Milas–Bodrum Havalimanı', max: 160 }) + F({ name: 'to', label: 'Nereye', value: n.to, required: 1, full: 1, ph: 'Otel', max: 160 }) +
        F({ name: 'date', label: 'Tarih', type: 'date', value: n.date, required: 1 }) + F({ name: 'time', label: 'Alış saati', type: 'time', value: n.time, required: 1 }) + F({ name: 'driver', label: 'Şoför', value: n.driver, max: 120 }) + F({ name: 'phone', label: 'Şoför telefonu', type: 'tel', value: n.phone, max: 40 }) + F({ name: 'vehicle', label: 'Araç', value: n.vehicle, full: 1, ph: 'Mercedes V-Class', max: 80 }), t, 'transfers', t ? 'Transfer güncellendi' : 'Transfer eklendi');
    }
  };
})();
