/* Giden mesajlar: iki WhatsApp hattından (More Life, Inner Circle) çıkan her mesaj ve durumu, Bird’ün listesinden */
(function () {
  var H = HQ, e = H.esc;
  var ST = { read: ['ok', 'Okundu'], delivered: ['ok', 'Ulaştı'], sent: ['info', 'Gönderildi'], accepted: ['warn', 'Sırada'], failed: ['bad', 'Ulaşmadı'] };
  H.views.gidenler = async function (main) {
    var st = { hat: 'all', durum: 'all', q: '', rows: [], tok: { main: '', private: '' }, more: { main: false, private: false }, lines: null, off: false, err: '' };
    // one page of a line from Bird, added to what is on the screen (a message already there is replaced by its newer state)
    async function load(line, first) {
      var d = await H.api('inbox/sent?line=' + line + (first || !st.tok[line] ? '' : '&pageToken=' + encodeURIComponent(st.tok[line])));
      if (d.whatsapp && !d.whatsapp.connected) { st.off = true; return; }
      if (d.lines) st.lines = d.lines;
      var seen = {}; d.rows.forEach(function (r) { seen[r.id] = 1; });
      st.rows = st.rows.filter(function (r) { return !seen[r.id]; }).concat(d.rows).sort(function (a, b) { return b.at.localeCompare(a.at); });
      if (!first || !st.tok[line]) { st.tok[line] = d.nextPageToken || ''; st.more[line] = !!d.nextPageToken; }
    }
    async function both(first) { st.err = ''; var two = !st.lines || st.lines.private.set; try { await Promise.all([load('main', first)].concat(two ? [load('private', first)] : [])); } catch (err) { st.err = err.message; } }
    function draw() {
      var L = st.lines || { main: { name: 'More Life', number: '' }, private: { name: 'Inner Circle', number: '', set: false } }, two = L.private.set;
      var inLine = st.rows.filter(function (r) { return st.hat === 'all' || r.line === st.hat; }), cnt = function (k) { return inLine.filter(function (r) { return r.st === k; }).length; };
      var q = st.q.trim().toLocaleLowerCase('tr'), digits = q.replace(/[^\d]/g, '');
      var rows = inLine.filter(function (r) { return (st.durum === 'all' || r.st === st.durum) && (!q || (r.name || '').toLocaleLowerCase('tr').indexOf(q) > -1 || (r.text || '').toLocaleLowerCase('tr').indexOf(q) > -1 || (digits.length > 2 && r.phone.replace(/[^\d]/g, '').indexOf(digits) > -1)); });
      var ln = function (k) { return e(L[k].name) + (L[k].number ? ' <span class="dim">' + e(L[k].number) + '</span>' : ''); }, more = (st.hat !== 'private' && st.more.main) || (st.hat !== 'main' && st.more.private);
      main.innerHTML = H.head({ title: 'Giden mesajlar', sub: (two ? 'İki hattan' : 'More Life hattından') + ' çıkan her WhatsApp mesajı ve durumu. Liste Bird’den okunur: HQ’nun gönderdikleri de, Bird’den giden akış ve kampanya mesajları da burada.', acts: '<button class="btn" type="button" id="gd-ref">' + H.ico('refresh') + 'Yenile</button>' }) +
        (st.off ? H.note('', 'WhatsApp bağlı değil. Ayarlar’daki Bird bağlantısı kurulunca giden mesajlar burada listelenir.') : (st.err ? '<div style="margin-bottom:14px">' + H.note('bad', e(st.err)) + '</div>' : '') +
        (two ? '<p class="small mute" style="margin-bottom:12px">' + ln('main') + ' &nbsp;·&nbsp; ' + ln('private') + '</p>' : '') +
        '<div class="row" style="margin-bottom:14px;gap:10px;flex-wrap:wrap">' + (two ? H.seg([['all', 'İki hat', st.rows.length], ['main', L.main.name, st.rows.filter(function (r) { return r.line === 'main'; }).length], ['private', L.private.name, st.rows.filter(function (r) { return r.line === 'private'; }).length]], st.hat, 'data-gh') : '') +
        H.seg([['all', 'Tümü', inLine.length], ['read', 'Okundu', cnt('read')], ['delivered', 'Ulaştı', cnt('delivered')], ['sent', 'Gönderildi', cnt('sent')], ['accepted', 'Sırada', cnt('accepted')], ['failed', 'Ulaşmadı', cnt('failed')]], st.durum, 'data-gs') + '</div>' +
        '<div class="row" style="margin-bottom:14px"><input id="gd-q" type="search" placeholder="İsim, telefon ya da mesaj ara…" aria-label="Giden mesajlarda ara" value="' + e(st.q) + '" style="max-width:360px"></div>' +
        (rows.length ? '<div class="card flat"><div class="scroll"><table id="gd-t"><thead><tr><th>Zaman</th><th>Kime</th><th>Durum</th>' + (two ? '<th>Hat</th>' : '') + '<th>Mesaj</th></tr></thead><tbody>' + rows.map(function (r) {
          var s = ST[r.st] || ST.accepted;
          return '<tr><td class="small mute" style="white-space:nowrap">' + H.fmtTime(r.at) + '</td><td>' + (r.contactId ? '<button class="link" type="button" data-nav="view=crm&kisi=' + r.contactId + '"><b>' + e(r.name) + '</b></button>' : r.name ? '<b>' + e(r.name) + '</b>' : '') + '<div class="small mute">' + e(r.phone) + '</div></td>' + '<td>' + H.pill(s[0], s[1]) + (r.why ? '<div class="small" style="color:var(--bad);max-width:260px;margin-top:4px">' + e(r.why) + '</div>' : '') + '</td>' + (two ? '<td><span class="pill plain">' + e(L[r.line].name) + '</span></td>' : '') +
            '<td class="small" style="min-width:220px;max-width:420px">' + (r.kind === 'template' ? '<span class="dim">Şablon · </span>' : r.kind !== 'text' ? '<span class="dim">[' + e(r.kind) + '] </span>' : '') + e(r.text || '') + '</td></tr>';
        }).join('') + '</tbody></table></div></div>' : H.empty('chat', st.rows.length ? 'Bu filtreye uyan mesaj yok.' : 'Henüz giden mesaj yok.', st.rows.length ? '' : 'Hatlardan bir mesaj çıktığında burada görünür.')) +
        '<div class="row between" style="margin-top:12px;gap:10px;flex-wrap:wrap"><p class="small dim">En yeni ' + st.rows.length + ' mesaj yüklü' + (more ? '; daha eskileri var.' : '.') + ' Okundu bilgisi, kişi okundu bilgisini kapattıysa gelmez.</p>' + (more ? '<button class="btn" type="button" id="gd-more">' + H.ico('down') + 'Daha eski mesajları yükle</button>' : '') + '</div>');
    }
    await both(true); draw();
    main.onclick = async function (ev) {
      var h = ev.target.closest('[data-gh]'), s = ev.target.closest('[data-gs]'), m = ev.target.closest('#gd-more'), r = ev.target.closest('#gd-ref');
      if (h) { st.hat = h.getAttribute('data-gh'); return draw(); }
      if (s) { st.durum = s.getAttribute('data-gs'); return draw(); }
      if (r) { H.busy(r, 1, 'Yenileniyor…'); await both(true); draw(); return H.toast(st.err ? st.err : 'Durumlar güncellendi', st.err ? 'bad' : 'ok'); }
      if (m) { H.busy(m, 1, 'Yükleniyor…'); st.err = ''; try { await Promise.all(['main', 'private'].filter(function (l) { return st.more[l] && (st.hat === 'all' || st.hat === l); }).map(function (l) { return load(l, false); })); } catch (err) { st.err = err.message; } draw(); }
    };
    main.oninput = function (ev) { if (ev.target.id !== 'gd-q') return; st.q = ev.target.value; var pos = ev.target.selectionStart; draw(); var i = main.querySelector('#gd-q'); i.focus(); try { i.setSelectionRange(pos, pos); } catch (x) {} };
  };
})();
