/* Özet: bugün benden ne bekleniyor, sonra yaklaşan etkinliklerin durumu */
(function () {
  var H = HQ, e = H.esc;
  // one waiting item: tone (bad | warn | info), icon, title, detail line, where it goes, button label
  function row(x) {
    return '<div class="item todo ' + x.tone + '"><span class="chip-i">' + H.ico(x.icon) + '</span><div class="main"><span class="t">' + x.title + '</span>' + (x.sub ? '<span class="mute small">' + x.sub + '</span>' : '') + '</div><div class="acts">' + (x.btn || '<button class="btn sm' + (x.tone === 'bad' ? ' pri' : '') + '" type="button" data-nav="' + x.nav + '">' + e(x.go) + '</button>') + '</div></div>';
  }
  H.todoRow = row;
  function ago(iso) { var h = Math.floor((Date.now() - Date.parse(iso)) / 36e5); return h < 1 ? 'az önce' : h < 24 ? h + ' saat önce' : Math.floor(h / 24) + ' gün önce'; }
  H.ago = ago;
  function left(n) { return n == null ? '' : n < 0 ? 'Sürüyor' : n === 0 ? 'Bugün' : n === 1 ? 'Yarın' : n + ' gün'; }

  H.views.ozet = async function (main) {
    var s = await H.api('summary'); H.refreshBadge(s); var me = H.me, hr = new Date(Date.now() + 3 * 36e5).getUTCHours(), hi = hr < 6 ? 'İyi geceler' : hr < 12 ? 'Günaydın' : hr < 18 ? 'İyi günler' : 'İyi akşamlar';
    var money = !!s.payments, full = H.can('gorevler'), canRsvp = H.can('rsvp'), make = H.can('etkinlikler') && !me.readOnly && !me.scoped, now = [], soon = [];
    // HQ's own problems first (backups, the scheduled run, connections, WhatsApp messages that never arrived); texts come plain from the server
    (s.health || []).forEach(function (p) { now.push({ tone: p.tone, icon: p.icon, title: e(p.title), sub: e(p.sub || ''), nav: p.nav, go: p.go, btn: p.nav ? '' : ' ' }); });

    // --- what is waiting, most urgent first ---
    (s.desk || []).slice(0, 5).forEach(function (x) { now.push({ tone: Date.now() - Date.parse(x.since) > 36e5 ? 'bad' : 'warn', icon: 'chat', title: e(x.name) + ' concierge’den cevap bekliyor', sub: ago(x.since) + ' başladı', nav: 'view=kulup&tab=concierge&uye=' + x.id, go: 'Yanıtla' }); });
    if ((s.desk || []).length > 5) now.push({ tone: 'warn', icon: 'chat', title: '<b class="num-t">' + (s.desk.length - 5) + '</b> üye daha concierge’den cevap bekliyor', sub: '', nav: 'view=kulup&tab=concierge', go: 'Concierge' });
    (s.payments || []).forEach(function (p) {
      (p.late ? now : soon).push({ tone: p.late ? 'bad' : 'info', icon: 'coin', title: e(p.artist) + ' · ' + e(p.label) + ' <b class="num-t">' + H.money(p.amount, p.currency) + '</b>', sub: p.late ? 'Vadesi ' + H.inDays(H.daysTo(p.due)) + ' geçti (' + H.fmtDate(p.due) + ')' : 'Vade ' + H.fmtDate(p.due) + ' · ' + H.inDays(H.daysTo(p.due)), nav: 'view=booking&id=' + p.bookingId, go: 'Booking’i aç' });
    });
    (s.offers || []).forEach(function (o) {
      now.push({ tone: o.late ? 'bad' : 'warn', icon: 'mic', title: e(o.artist) + ' teklifi yanıt bekliyor', sub: (o.agency ? e(o.agency) + ' · ' : '') + (o.late ? 'Geçerlilik ' + H.fmtDate(o.expires) + ' tarihinde doldu' : 'Geçerlilik ' + H.inDays(H.daysTo(o.expires)) + ' doluyor'), nav: 'view=booking&id=' + o.bookingId, go: 'Booking’i aç' });
    });
    if (canRsvp) s.waiting.forEach(function (w) {
      now.push({ tone: 'warn', icon: 'mail', title: e(w.title) + ': <b class="num-t">' + w.pending + '</b> başvuru onay bekliyor', sub: 'En eskisi ' + ago(w.oldest) + ' geldi' + (w.date ? ' · etkinlik ' + H.fmtDate(w.date) : ''), nav: 'view=rsvp&event=' + w.id + '&durum=pending', go: 'Başvurular' });
    });
    (s.ticketWaiting || []).forEach(function (w) { // tickets sold on request: confirming sends the person their own link to buy
      now.push({ tone: 'warn', icon: 'mail', title: e(w.title) + ': <b class="num-t">' + w.pending + '</b> bilet talebi onay bekliyor', sub: 'En eskisi ' + ago(w.oldest) + ' geldi' + (w.date ? ' · etkinlik ' + H.fmtDate(w.date) : ''), nav: 'view=etkinlik&id=' + w.id + '&tab=biletler', go: 'Bilet talepleri' });
    });
    s.tasks.forEach(function (t) {
      var n = H.daysTo(t.due);
      (n <= 0 ? now : soon).push({ tone: t.late ? 'bad' : n === 0 ? 'warn' : 'info', icon: 'task', title: e(t.title), sub: [t.late ? 'Son tarih ' + H.inDays(n) + ' geçti' : 'Son tarih ' + H.inDays(n), t.event ? e(t.event) : '', t.assignee ? 'Sorumlu: ' + e(t.assignee) : ''].filter(Boolean).join(' · '), nav: t.eventId ? 'view=etkinlik&id=' + t.eventId + '&tab=gorevler' : 'view=gorevler', go: 'Görevi aç' });
    });
    if (s.unreadMessages) now.push({ tone: 'warn', icon: 'chat', title: '<b class="num-t">' + s.unreadMessages + '</b> okunmamış WhatsApp konuşması', sub: 'More Life hattına gelen mesajlar. Yanıt için son mesajdan sonra 24 saat var.', nav: 'view=mesajlar', go: 'Gelen kutusu' });
    if (s.newEnquiries) now.push({ tone: 'warn', icon: 'info', title: '<b class="num-t">' + s.newEnquiries + '</b> yeni talep', sub: s.enquiries.map(function (q) { return e(q.name) + ' (' + e(q.kind) + ')'; }).join(' · '), nav: 'view=talepler', go: 'Talepler' });
    s.unpublished.forEach(function (u) { now.push({ tone: 'info', icon: 'globe', title: e(u.title) + ': yayınlanmamış değişiklik var', sub: 'Kaydedildi ama sitede hâlâ eski hali görünüyor.', nav: 'view=etkinlik&id=' + u.id + '&tab=public', go: 'Gözden geçir' }); });
    // a night close at hand that hardly sells: under a tenth of the tickets in the last three weeks, under a quarter in the last one
    s.upcoming.forEach(function (x) {
      var v = x.sales, n = x.daysLeft; if (!v || !v.enabled || n == null || n < 0 || n > 21 || !H.can('satislar')) return;
      if (v.stock ? v.tickets < v.stock * (n <= 7 ? 0.25 : 0.1) : !v.tickets) now.push({ tone: n <= 7 ? 'bad' : 'warn', icon: 'coin', title: e(x.title) + ': ' + (n === 0 ? 'bugün' : n + ' gün kaldı') + ', ' + (v.stock ? v.stock + ' biletten <b class="num-t">' + v.tickets + '</b> satıldı' : 'henüz bilet satılmadı'), sub: 'Son 7 günde ' + v.last7 + ' bilet, önceki 7 günde ' + v.prev7 + '.', nav: 'view=etkinlik&id=' + x.id + '&tab=biletler', go: 'Biletler' });
    });
    // taxes and premiums: the owner's own, the server sends them to nobody else
    if (s.tax) {
      s.tax.items.forEach(function (t) { var n = H.daysTo(t.due); (n <= 3 ? now : soon).push({ tone: n < 0 ? 'bad' : n <= 3 ? 'warn' : 'info', icon: 'file', title: e(t.label) + ' · ' + e(t.period) + (t.amount ? ' <b class="num-t">' + H.money(t.amount, 'TRY') + '</b>' : ''), sub: 'Son gün ' + H.fmtDate(t.due) + ' · ' + (n < 0 ? H.inDays(n) + ' geçti' : H.inDays(n)) + (t.amount ? ' · tahmini tutar' : ' · ödeme çıkmıyor, beyanname yine verilir'), nav: 'view=muhasebe', go: 'Muhasebe' }); });
      if (s.tax.review) now.push({ tone: 'info', icon: 'file', title: '<b class="num-t">' + s.tax.review + '</b> gelen fatura onay bekliyor', sub: 'Onaylanana kadar KDV’si düşülmez.', nav: 'view=muhasebe&tab=defter', go: 'Muhasebe' });
    }
    var order = { bad: 0, warn: 1, info: 2 }; now.sort(function (a, b) { return order[a.tone] - order[b.tone]; });

    var stat = function (nav, n, label, icon, alert) { return '<button class="stat' + (alert && n ? ' alert' : '') + '" type="button" data-nav="' + nav + '"><span class="top"><span class="chip-i">' + H.ico(icon) + '</span>' + H.ico('ext') + '</span><span class="num">' + n + '</span><span class="lbl">' + label + '</span></button>'; };
    var tiles = (canRsvp ? stat('view=rsvp&durum=pending', s.pendingRsvps, 'Bekleyen başvuru', 'mail', 1) : '') +
      (money ? stat('view=booking', s.payments.length, '14 gün içinde ödeme', 'coin', s.payments.some(function (p) { return p.late; })) : '') +
      (full ? stat('view=gorevler&durum=overdue', s.overdueTasks, 'Geciken görev', 'task', 1) : '') +
      (H.can('etkinlikler') ? stat('view=etkinlikler&durum=upcoming', s.upcoming.length, 'Yaklaşan etkinlik', 'cal') : '') +
      (canRsvp && !money ? stat('view=rsvp&durum=approved', s.approvedGuests, 'Onaylanan misafir', 'check') : '');

    var sales = s.upcoming.some(function (x) { return x.useTickets && x.ticketUrl && !x.sales; });
    var events = s.upcoming.length ? s.upcoming.map(function (x) {
      var all = H.parts.total(x), p = x.pace, up = p.last7 > p.prev7, down = p.last7 < p.prev7, fill = x.capacity ? Math.round(all.n / x.capacity * 100) : null;
      var acts = (canRsvp ? '<button class="btn sm" type="button" data-nav="view=' + (H.can('etkinlikler') ? 'etkinlik&id=' + x.id + '&tab=basvurular' : 'rsvp&event=' + x.id) + '">Başvurular' + (x.counts.pending ? ' (' + x.counts.pending + ')' : '') + '</button>' : '') +
        (H.can('kapi') ? '<button class="btn sm" type="button" data-nav="view=kapi&event=' + x.id + '">' + H.ico('qr') + 'Kapı</button>' : '') +
        (H.can('etkinlikler') && !me.readOnly ? '<button class="btn sm" type="button" data-copy="' + e(x.inviteUrl) + '" data-copied="Davet linki kopyalandı">' + H.ico('copy') + 'Davet linki</button>' : '');
      return '<article class="ev">' + H.cover(x) + '<div><div class="row">' + (H.can('etkinlikler') ? '<a class="t" href="/hq?view=etkinlik&id=' + x.id + '" data-nav="view=etkinlik&id=' + x.id + '">' + e(x.title) + '</a>' : '<span class="t">' + e(x.title) + '</span>') +
        (x.daysLeft != null ? '<span class="pill plain ' + (x.daysLeft <= 3 ? 'warn' : 'info') + '">' + H.ico('clock') + left(x.daysLeft) + '</span>' : '') + (x.visibility === 'private' ? H.pill('private') : '') + '</div>' +
        '<p class="mute small">' + H.fmtDate(x.date) + (x.time ? ' · ' + e(x.time) : '') + (x.venue ? ' · ' + e(x.venue) : '') + '</p>' +
        '<div class="stats"><span><b>' + x.counts.pending + '</b> bekleyen</span><span><b>' + all.n + (x.capacity ? ' / ' + x.capacity : '') + '</b> ' + all.label + (fill != null ? ' · %' + fill + ' dolu' : '') + '</span><span><b>' + x.counts.checkedIn + '</b> giriş</span></div>' + (x.capacity ? '<div style="margin-top:8px;max-width:320px">' + H.meter(all.n, x.capacity) + '</div>' : '') + (all.mix ? '<p class="small mute" style="margin:6px 0 0">' + all.mix + '</p>' : '') +
        (full ? '<p class="pace small"><span class="' + (up ? 'up' : down ? 'down' : '') + '">' + (up ? '▲' : down ? '▼' : '■') + ' Son 7 gün <b>' + p.last7 + '</b> başvuru</span><span class="dim">önceki 7 gün ' + p.prev7 + '</span><span class="dim">' + p.views7 + ' ziyaret</span>' + (x.useTickets && x.ticketUrl ? '<span class="dim">' + p.clicks7 + ' bilet linki tıklaması</span>' : '') + '</p>' : '') +
        (x.sales ? '<p class="pace small"><span class="' + (x.sales.last7 > x.sales.prev7 ? 'up' : x.sales.last7 < x.sales.prev7 ? 'down' : '') + '">' + (x.sales.last7 > x.sales.prev7 ? '▲' : x.sales.last7 < x.sales.prev7 ? '▼' : '■') + ' Son 7 gün <b>' + x.sales.last7 + '</b> bilet</span><span class="dim">önceki 7 gün ' + x.sales.prev7 + '</span><span><b>' + x.sales.tickets + (x.sales.stock ? ' / ' + x.sales.stock : '') + '</b> bilet satıldı</span>' + (x.sales.tables ? '<span><b>' + x.sales.tables + '</b> masa ödemesi</span>' : '') + (H.can('booking') ? '<span><b>' + H.money(x.sales.net, x.sales.currency) + '</b> tahsilat (KDV dahil)</span>' : '') + (x.sales.enabled ? '' : '<span class="dim">satış kapalı</span>') + '</p>' : '') +
        '</div><div class="acts">' + acts + '</div></article>';
    }).join('') : H.empty('cal', me.scoped ? 'Size açık yaklaşan etkinlik yok.' : 'Yayında yaklaşan etkinlik yok.', make ? 'İlk etkinliği oluşturun; yayınladığınızda burada görünür.' : me.scoped ? 'Yalnızca size açılan etkinlikleri görürsünüz.' : '', make ? '<button class="btn pri" type="button" data-nav="view=etkinlikler&yeni=1">Yeni etkinlik</button>' : '');

    main.innerHTML = H.head({ eye: new Date().toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', weekday: 'long', day: 'numeric', month: 'long' }), title: hi + (me.role !== 'owner' && s.name ? ', ' + e(s.name.split(' ')[0]) : '') + ' <i>.</i>',
      sub: now.length ? 'Bugün senden <b style="color:var(--ink)">' + now.length + '</b> şey bekleniyor.' : 'Bugün bekleyen bir şey yok.',
      acts: make ? (money ? '<button class="btn" type="button" data-nav="view=booking&yeni=1">' + H.ico('mic') + 'Yeni booking</button>' : '') + '<button class="btn pri" type="button" data-nav="view=etkinlikler&yeni=1">' + H.ico('plus') + 'Yeni etkinlik</button>' : '' }) +
      (tiles ? '<div class="grid g4">' + tiles + '</div>' : '') +
      '<div class="' + (soon.length ? 'split' : '') + ' sec"><div><div class="sec-h"><h2 class="h2">Bugün senden beklenenler</h2></div>' +
      (now.length ? '<div class="card flat"><div class="list">' + now.map(row).join('') + '</div></div>' : '<div class="card done-all">' + H.ico('check') + '<div><b>Hepsi tamam.</b><p class="mute small">' + (money ? 'Onay bekleyen başvuru, vadesi gelen ödeme ya da geciken görev yok.' : 'Onay bekleyen bir şey yok.') + '</p></div></div>') + '</div>' +
      (soon.length ? '<div><div class="sec-h"><h2 class="h2">Sırada</h2><span class="small dim">önümüzdeki günler</span></div><div class="card flat"><div class="list">' + soon.map(row).join('') + '</div></div></div>' : '') + '</div>' +
      '<div class="sec"><div class="sec-h"><h2 class="h2">Yaklaşan etkinlikler</h2>' + (s.drafts ? '<button class="btn ghost sm" type="button" data-nav="view=etkinlikler&durum=draft">' + s.drafts + ' taslak</button>' : '') + '</div>' + events +
      (full && sales ? '<p class="small dim" style="margin-top:10px">Harici bilet linki kullanan etkinliklerde satış HQ’da görünmez: tıklama satış sayısı değildir, yalnızca bilet linkine gidenleri gösterir.</p>' : '') + '</div>';
  };
})();
