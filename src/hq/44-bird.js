/* CRM → Bird senkronu: CRM’e eklenen herkes Bird kişi listesine de girer. Gece kontrolünün kaydı ve eklenemeyenler burada. */
(function () {
  var H = HQ, e = H.esc;
  var KIND = { night: 'Gece kontrolü', manual: 'Elle' }, CODE = { invalid: 'Geçersiz numara', api: 'Bird hatası' };
  function who(p) { return p.gone ? '<span class="dim">Silinmiş kişi</span>' : '<button class="linkish" type="button" data-nav="view=crm&ara=' + encodeURIComponent(p.phone || p.name) + '">' + e(p.name || '—') + '</button>'; }
  function people(list, n, withReason) {
    return '<ul class="bird-l">' + list.map(function (p) { return '<li>' + who(p) + (p.phone ? ' <span class="dim">' + e(p.phone) + '</span>' : '') + (withReason ? ' · ' + H.pill(p.code === 'invalid' ? 'warn' : 'bad', CODE[p.code] || 'Hata') + ' <span class="mute">' + e(p.reason || '') + '</span>' : '') + '</li>'; }).join('') + (n > list.length ? '<li class="dim">ve ' + (n - list.length) + ' kişi daha</li>' : '') + '</ul>';
  }
  H.bird = async function (main) {
    var d = await H.api('contacts/bird');
    function draw() {
      var ro = H.me.readOnly, f = d.failures, last = d.runs.filter(function (r) { return r.kind === 'night'; })[0];
      main.innerHTML = H.head({ title: 'CRM', sub: 'CRM’e eklenen herkes Bird kişi listesine de eklenir: eklendiği anda, bir de her gece 00:00’daki kontrolde. Bu iş kimseye mesaj göndermez ve Bird’de kimseyi silmez.', acts: ro || !d.on ? '' : '<button class="btn pri" type="button" id="b-run">' + H.ico('refresh') + 'Şimdi çalıştır</button>' }) + H.crmTabs('bird') +
        (!d.connected ? H.note('warn', '<b>Bird bağlı değil.</b> BIRD_ACCESS_KEY ve BIRD_WORKSPACE_ID tanımlı olmadan kişiler Bird’e eklenemez.') : !d.on ? H.note('', 'Bu ortamda (önizleme) Bird’e kişi eklenmez; senkron yalnızca canlı sitede çalışır.') : '') +
        (f.length ? '<div class="card" style="margin-bottom:18px;border-color:rgba(242,196,107,.4)"><div class="row" style="justify-content:space-between;gap:10px;margin-bottom:10px"><h2 class="h2">' + H.ico('warn') + ' Bird’e eklenemeyenler · ' + f.length + '</h2>' + (ro || !d.on ? '' : '<button class="btn sm" type="button" id="b-retry">' + H.ico('refresh') + 'Yeniden dene</button>') + '</div><p class="small mute" style="margin-bottom:10px">Numarayı kişi kartında düzeltirseniz kişi kendiliğinden yeniden denenir. Bird hataları birkaç kez otomatik denenir.</p><div class="scroll"><table><thead><tr><th>Kişi</th><th>Telefon</th><th>Sebep</th><th>Zaman</th><th></th></tr></thead><tbody>' +
          f.map(function (p) { return '<tr><td>' + who(p) + '</td><td>' + e(p.phone || '—') + '</td><td>' + H.pill(p.code === 'invalid' ? 'warn' : 'bad', CODE[p.code] || 'Hata') + ' <span class="small mute">' + e(p.reason || '') + (p.retrying ? ' · yeniden denenecek' : '') + '</span></td><td class="small dim" style="white-space:nowrap">' + H.fmtTime(p.at) + '</td><td class="r">' + (ro ? '' : '<button class="btn sm ghost" type="button" data-dismiss="' + e(p.id) + '" title="Uyarıyı kapatır; kişi CRM’de kalır">Kapat</button>') + '</td></tr>'; }).join('') + '</tbody></table></div></div>' : '') +
        '<div class="grid g2" style="margin-bottom:18px"><div class="card"><h2 class="h2" style="margin-bottom:12px">Durum</h2><dl class="kv">' +
          '<dt>Anında ekleme</dt><dd>' + (d.on ? H.pill('ok', 'Açık') + ' Elle, içe aktarma, RSVP, bilet ya da site formuyla eklenen kişi hemen Bird’e gider.' : H.pill('warn', 'Kapalı')) + '</dd>' +
          '<dt>Gece kontrolü</dt><dd>' + (d.scheduled ? 'Her gece 00:00 (İstanbul) · son 24 saatte eklenenler' + (last ? ' · son çalışma ' + H.fmtTime(last.startedAt) : ' · ilki bu gece') : 'Yalnızca canlı sitede çalışır.') + '</dd>' +
          '<dt>Eşleştirme</dt><dd>Telefon numarası (+90… biçiminde). Numara Bird’de varsa yeni kayıt açılmaz, mevcut kayıt güncellenir.</dd>' +
          '<dt>Sırada bekleyen</dt><dd>' + (d.queue ? d.queue + ' kişi · beş dakikada bir işlenir' : 'Yok') + '</dd></dl></div>' +
        '<div class="card"><h2 class="h2" style="margin-bottom:12px">Son anında eklenenler</h2>' + (d.recent.length ? '<ul class="bird-l">' + d.recent.slice(0, 12).map(function (p) { return '<li>' + who(p) + ' ' + H.pill(p.how === 'created' ? 'ok' : p.how === 'failed' ? 'bad' : 'plain', p.how === 'created' ? 'Bird’e eklendi' : p.how === 'failed' ? 'Eklenemedi' : 'Bird’de vardı, güncellendi') + ' <span class="small dim">' + H.fmtTime(p.at) + '</span></li>'; }).join('') + '</ul>' : '<p class="mute small">Henüz yok. CRM’e yeni biri eklendiğinde burada görünür.</p>') + '</div></div>' +
        '<h2 class="h2" style="margin:0 0 12px">Kontrol kaydı</h2>' +
        (d.runs.length ? '<div class="card flat"><div class="scroll"><table><thead><tr><th>Çalışma</th><th>Tür</th><th class="r">Kontrol edilen</th><th class="r">Bird’de vardı</th><th class="r">Yeni eklenen</th><th class="r">Eklenemeyen</th><th class="r">Telefonu yok</th></tr></thead><tbody>' + d.runs.map(function (r, i) {
          var more = r.addedN || r.failedN;
          return '<tr><td style="white-space:nowrap"><b>' + H.fmtTime(r.startedAt) + '</b>' + (r.left ? ' ' + H.pill('warn', 'Sürüyor · ' + r.left + ' kaldı') : '') + '</td><td>' + (KIND[r.kind] || r.kind) + (r.by ? ' <span class="small dim">' + e(r.by) + '</span>' : '') + '</td><td class="r">' + r.checked + '</td><td class="r">' + r.existed + '</td><td class="r">' + (r.addedN ? '<b style="color:var(--ok)">' + r.addedN + '</b>' : '0') + '</td><td class="r">' + (r.failedN ? '<b style="color:var(--warn)">' + r.failedN + '</b>' : '0') + '</td><td class="r">' + r.nophone + '</td></tr>' +
            (more ? '<tr class="bird-d"><td colspan="7"><details' + (i === 0 && r.failedN ? ' open' : '') + '><summary class="small">Kimler?</summary>' + (r.addedN ? '<p class="small mute" style="margin:8px 0 4px">Bird’e yeni eklenenler</p>' + people(r.added, r.addedN) : '') + (r.failedN ? '<p class="small mute" style="margin:8px 0 4px">Eklenemeyenler</p>' + people(r.failed, r.failedN, true) : '') + '</details></td></tr>' : '');
        }).join('') + '</tbody></table></div></div>' : H.empty('clock', 'Henüz kayıt yok.', d.scheduled ? 'İlk gece kontrolü bu gece 00:00’da çalışır. Beklemeden görmek için “Şimdi çalıştır”.' : 'Gece kontrolü yalnızca canlı sitede çalışır.'));
    }
    draw();
    main.onclick = async function (ev) {
      var run = ev.target.closest('#b-run'), retry = ev.target.closest('#b-retry'), dis = ev.target.closest('[data-dismiss]'), b = run || retry || dis; if (!b) return;
      H.busy(b, 1, run ? 'Kontrol ediliyor…' : retry ? 'Deneniyor…' : '…');
      try {
        var r = await H.api('contacts/bird/' + (run ? 'run' : retry ? 'retry' : 'dismiss'), 'POST', dis ? { id: dis.getAttribute('data-dismiss') } : {});
        d = r.log; draw();
        if (run) H.toast(r.total + ' kişi kontrol edildi · ' + r.added + ' eklendi' + (r.failed ? ' · ' + r.failed + ' eklenemedi' : '') + (r.left ? ' · ' + r.left + ' kişi sırada' : ''), r.failed ? 'bad' : 'ok');
        else if (retry) H.toast(r.added + ' / ' + r.tried + ' kişi eklendi', r.added === r.tried ? 'ok' : 'bad');
        else H.toast('Uyarı kapatıldı', 'ok');
      } catch (err) { H.busy(b, 0); H.toast(err.message, 'bad'); }
    };
  };
})();
