// The Keys, to try on /members-club: a phone with seven small working screens. Everything here happens in the page only;
// nothing is sent. Each screen stands for something the member's app really does (lib/clubdesk.mjs, member.html).
// MLKeys.parts(lang, name) → [{ title, text, html }] · MLKeys.bind(phone) · MLKeys.enter(phone, i)
window.MLKeys = (function () {
  var IC = {
    eat: '<path d="M7 4v16M4.500 4v5a2.500 2.500 0 0 0 5 0V4M16.500 20v-6.500c-2 0-3-1.500-3-4.500 0-3 1.500-5 3-5z"/>',
    beach: '<path d="M12 5v15M4 12a8 8 0 0 1 16 0zM8.500 20h7"/>',
    boat: '<path d="M3.500 15h17l-2.500 4.500H6zM12 3.500V15M12 5l6 7.500h-6"/>',
    car: '<path d="M4 16.500v-4l2-5h12l2 5v4zM4 12.500h16M7 16.500v2M17 16.500v2"/>',
    stay: '<path d="M3.500 19v-12M3.500 15.500h17V19M20.500 15.500V13a3 3 0 0 0-3-3H10v5.500"/><circle cx="6.800" cy="11.800" r="1.600"/>',
    cal: '<rect x="4" y="5.500" width="16" height="15" rx="3"/><path d="M4 10.500h16M8.500 3.500v4M15.500 3.500v4"/>',
    gift: '<rect x="4" y="9" width="16" height="11" rx="2"/><path d="M12 9v11M4 13h16M12 9C9 9 7.500 7.500 8.500 5.500S12 6 12 9c0-3 2.500-5.500 3.500-3.500S15 9 12 9z"/>',
    other: '<path d="M6 12h.01M12 12h.01M18 12h.01"/>',
    up: '<path d="M12 19.500V5M5.500 11.500L12 5l6.500 6.500"/>',
    save: '<path d="M6.500 4h11v16.500L12 16.300l-5.500 4.200z"/>',
    go: '<path d="M5 12h14M13 6l6 6-6 6"/>'
  };
  var L = 'en', S = function (en, tr) { return L === 'tr' ? tr : en; }, ico = function (n) { return '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + IC[n] + '</svg>'; };
  var hm = function (h) { h = (h + 24) % 24; return ('0' + Math.floor(h)).slice(-2) + S(':', '.') + (h % 1 ? '30' : '00'); };
  var KINDS = function () { return [
    ['eat', S('Table', 'Masa'), S('A window table on Friday, two of us', 'Cuma cam kenarı, iki kişi'), S('We ask for the table, not just the place. A birthday or an allergy goes with the booking.', 'Yalnızca yeri değil, masanın kendisini isteriz. Doğum günü ya da alerji notun da birlikte gider.')],
    ['beach', 'Beach', S('Four loungers on Sunday, front row', 'Pazar dört şezlong, önde olsun'), S('Loungers, a cabana, and lunch at the hour you say.', 'Şezlong, cabana ve söylediğin saatte öğle yemeği.')],
    ['boat', S('Boat', 'Tekne'), S('Six of us on Saturday, for the sunset', 'Cumartesi altı kişi, gün batımı'), S('A few hours or a few days. Captain, food and music are talked through before.', 'Birkaç saat ya da birkaç gün. Kaptan, yemek ve müzik önceden konuşulur.')],
    ['car', 'Transfer', S('Pick me up at the airport', 'Beni havalimanından alın'), S('There, back, and home at the end of the night.', 'Gidiş, dönüş ve gecenin sonunda eve.')],
    ['stay', S('Hotel', 'Otel'), S('Two nights, a sea view', 'İki gece, deniz görsün'), S('You say how it should feel, we come back with rooms.', 'Sen nasıl bir yer istediğini söyle, biz odalarla dönelim.')],
    ['cal', S('Day plan', 'Gün planı'), S('A day in Bodrum. You decide.', 'Bodrum’da bir gün. Siz kurun.'), S('Breakfast to the last song, in one plan.', 'Kahvaltıdan son şarkıya, tek planda.')],
    ['gift', S('Gift', 'Hediye'), S('Flowers to her office tomorrow', 'Yarın ofisine çiçek'), S('Found, wrapped and at the door on the day.', 'Bulunur, paketlenir, gününde kapıda olur.')],
    ['other', S('Other', 'Diğer'), S('Where do we eat before the concert?', 'Konserden önce nerede yesek?'), S('Not on the list? Ask anyway.', 'Listede yok mu? Yine de sor.')]]; };
  // what the typing box finds: kinds of places, never a real name
  var FIND = function () { return [
    ['eat', S('A terrace on the Bosphorus', 'Boğaz’da bir teras'), 'Bebek', 'masa table boğaz bosphorus teras akşam yemek dinner iki two cam window'],
    ['eat', S('A small room with ten tables', 'On masalık küçük bir yer'), 'Karaköy', 'masa table yemek dinner sakin quiet akşam küçük small iki two'],
    ['eat', S('A long breakfast by the water', 'Suyun kenarında uzun kahvaltı'), 'Arnavutköy', 'kahvaltı breakfast sabah morning pazar sunday boğaz bosphorus sakin quiet'],
    ['boat', S('A wooden boat for eight', 'Sekiz kişilik ahşap tekne'), 'Bodrum', 'tekne boat deniz sea cumartesi saturday bodrum gün batımı sunset altı six'],
    ['boat', S('A fast boat for the afternoon', 'Öğleden sonra için sürat teknesi'), 'Bodrum', 'tekne boat deniz sea bodrum cumartesi saturday'],
    ['beach', S('A quiet beach, front row', 'Sakin bir beach, ön sıra'), 'Bodrum', 'beach plaj şezlong lounger deniz sea bodrum pazar sunday sakin quiet'],
    ['stay', S('Twelve rooms above the bay', 'Koyun üstünde on iki oda'), 'Bodrum', 'otel hotel oda room deniz sea bodrum gece night'],
    ['car', S('A car at the door', 'Kapıda bir araç'), S('Every city', 'Her şehir'), 'araç car transfer havalimanı airport taksi taxi'],
    ['gift', S('Flowers, today', 'Bugün çiçek'), 'İstanbul', 'hediye gift çiçek flower doğum birthday']]; };
  var TRY = function () { return [S('A table on the Bosphorus for two', 'Boğaz’da iki kişilik masa'), S('A boat in Bodrum on Saturday', 'Cumartesi Bodrum’da tekne'), S('A quiet breakfast on Sunday', 'Pazar sabahı sakin bir kahvaltı')]; };
  var DAY = function () { return [[10, S('Breakfast', 'Kahvaltı'), S('Under the trees', 'Ağaçların altında')], [12.5, 'Beach', S('Front row, four loungers', 'Ön sıra, dört şezlong')], [17, S('Boat', 'Tekne'), S('Back after the sunset', 'Dönüş gün batımından sonra')], [20.5, S('Dinner', 'Akşam yemeği'), S('The long table', 'Uzun masa')], [23.5, S('The night', 'Gece'), S('Your card opens the door', 'Kapıyı kartın açar')]]; };
  var PINS = function () { return [[24, 22, 'eat', S('A terrace', 'Bir teras'), 4, 1], [62, 14, 'stay', S('A small hotel', 'Küçük bir otel'), 2, 0], [44, 38, 'eat', S('Ten tables', 'On masa'), 7, 1], [78, 36, 'beach', S('The quiet beach', 'Sakin beach'), 5, 0], [17, 58, 'beach', S('The far beach', 'Uzaktaki beach'), 3, 0], [58, 62, 'eat', S('Fish by the water', 'Suyun kenarında balık'), 6, 1], [84, 66, 'boat', S('The jetty', 'İskele'), 2, 0]]; };
  var steps = function (n) { return '<div class="ks" aria-hidden="true">' + [1, 2, 3, 4].map(function (k) { return '<i' + (k <= n ? ' class="on"' : '') + '></i>'; }).join('') + '</div>'; };
  var count = function (k, label, val) { return '<div class="kn" data-n="' + k + '"><span>' + label + '</span><button type="button" data-d="-1" aria-label="' + label + ', ' + S('less', 'azalt') + '">−</button><b>' + val + '</b><button type="button" data-d="1" aria-label="' + label + ', ' + S('more', 'artır') + '">+</button></div>'; };

  function parts(lang) {
    L = lang; var ks = KINDS();
    return [
      { title: S('Just write.', 'Yaz, yeter.'), text: S('No need for a perfect sentence. Places appear as you type, and a person answers, not a bot.', 'Cümleyi düzgün kurman gerekmez. Yazdıkça uygun yerler gelir; cevabı bir bot değil, bir insan yazar.'),
        html: '<div class="kchat" aria-live="polite"></div><div class="kfind" aria-live="polite"></div><div class="ktry">' + TRY().map(function (x) { return '<button type="button">' + x + '</button>'; }).join('') + '</div><form class="kask"><input type="text" maxlength="90" autocomplete="off" aria-label="' + S('Try writing something', 'Bir şey yazmayı dene') + '" placeholder="' + S('What would you like?', 'Ne istersin?') + '"><button aria-label="' + S('Send', 'Gönder') + '">' + ico('up') + '</button></form>' },
      { title: S('Eight doors.', 'Sekiz kapı.'), text: S('A table, a beach, a boat, a car, a room, a whole day, a gift. And for everything else, “other”.', 'Masa, beach, tekne, transfer, otel, gün planı, hediye. Kalan her şey için “diğer”.'),
        html: '<div class="kkinds">' + ks.map(function (x, i) { return '<button type="button" aria-pressed="' + !i + '"><span>' + ico(x[0]) + '</span>' + x[1] + '</button>'; }).join('') + '</div><div class="kcard kkind"></div>' },
      { title: S('We bring options. You choose.', 'Biz getiririz, sen seçersin.'), text: S('You always see where a request stands. Once confirmed, it drops into your plan.', 'İsteğinin nerede olduğunu hep görürsün. Onaylanınca planına düşer.'),
        html: '<div class="kcard kopt"></div>' },
      { title: S('Tables of our own.', 'Kulübün kendi masaları.'), text: S('Tables held for the club wait for nobody’s approval: touch one and it is yours. If it is taken, we tell you when it opens.', 'Kulübe ayrılan masalar onay beklemez, dokunduğun an senindir. Doluysa, açılınca haber veririz.'),
        html: '<div class="kpush" role="status"></div><div class="kcard ktab"></div>' },
      { title: S('A whole day.', 'Bütün bir gün.'), text: S('Breakfast to the last song in one plan. Drag the hour. Tap what you do not want.', 'Kahvaltıdan son şarkıya tek plan. Saati sürükle, istemediğine dokun.'),
        html: '<div class="kday"><b class="kclock"></b><p class="know"></p><input type="range" min="9" max="25" step="0.5" value="17" aria-label="' + S('Hour of the day', 'Günün saati') + '"><ul>' + DAY().map(function (x) { return '<li><button type="button" aria-pressed="true"><span>' + hm(x[0]) + '</span><b>' + x[1] + '</b></button></li>'; }).join('') + '</ul></div>' },
      { title: S('Plans change.', 'Plan değişir.'), text: S('Another hour, two more friends. What you have stays yours until we confirm the new one.', 'Başka bir saat, iki arkadaş daha. Yenisi onaylanana kadar elindeki senin kalır.'),
        html: '<div class="kcard kchg"></div>' },
      { title: S('Your map.', 'Senin haritan.'), text: S('The places worth going to. Keep the ones you like, and see how many members kept them too.', 'Gitmeye değer yerler. Beğendiğini sakla, kaç üyenin daha sakladığını gör.'),
        html: '<div class="kmap"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="sea" d="M0 74C16 66 24 80 40 74S62 82 74 72 92 60 100 58V100H0Z"/><path d="M8 0C14 24 34 30 32 52S50 70 52 78M100 22C78 24 70 44 48 46S12 40 0 46M66 0C64 18 82 30 100 44"/></svg>' + PINS().map(function (x, i) { return '<button type="button" data-i="' + i + '" style="left:' + x[0] + '%;top:' + x[1] + '%" aria-label="' + x[3] + '">' + ico(x[2]) + '</button>'; }).join('') + '</div><div class="kbar"><button type="button" class="konly" aria-pressed="false">' + S('Has a table', 'Masası olan') + '</button><span class="kkept" role="status"></span></div><div class="kcard kplace"></div>' }];
  }

  function bind(ph) {
    var $ = function (s) { return ph.querySelector(s); }, all = function (s) { return [].slice.call(ph.querySelectorAll(s)); }, T = [], later = function (f, ms) { T.push(setTimeout(function () { if (ph.isConnected) f(); }, ms)); };

    /* 1 — writing */
    var chat = $('.kchat'), find = $('.kfind'), tries = $('.ktry'), form = $('.kask'), inp = form.querySelector('input'), typing = 0;
    var low = function (s) { return s.toLocaleLowerCase(L === 'tr' ? 'tr' : 'en'); };
    var hits = function () { var ws = low(inp.value).split(/[^a-zçğıöşü0-9]+/).filter(function (w) { return w.length > 2; }); return FIND().map(function (f) { var has = low(f[1] + ' ' + f[2] + ' ' + f[3]); return [ws.filter(function (w) { return has.indexOf(w.slice(0, 5)) > -1; }).length, f]; }).filter(function (x) { return x[0]; }).sort(function (a, b) { return b[0] - a[0]; }).filter(function (x, i, l) { return x[0] >= l[0][0] - 1; }).slice(0, 3).map(function (x) { return x[1]; }); };
    var show = function () { find.innerHTML = hits().map(function (f) { return '<div><span>' + ico(f[0]) + '</span><p><b>' + f[1] + '</b>' + f[2] + '</p></div>'; }).join(''); };
    var bubble = function (t, me) { var p = document.createElement('p'); if (me) p.className = 'me0'; p.textContent = t; chat.appendChild(p); while (chat.children.length > 5) chat.firstChild.remove(); };
    inp.oninput = function () { clearInterval(typing); show(); };
    var type = function (t) { clearInterval(typing); var n = 0; inp.value = ''; typing = setInterval(function () { if (!ph.isConnected) return clearInterval(typing); inp.value = t.slice(0, ++n); show(); if (n >= t.length) clearInterval(typing); }, 34); };
    all('.ktry button').forEach(function (b) { b.onclick = function () { ph.touched = true; type(b.textContent); }; });
    form.onsubmit = function (e) {
      e.preventDefault(); ph.touched = true; clearInterval(typing); var t = inp.value.trim(), h = hits()[0]; if (!t) return inp.focus(); bubble(t, true); inp.value = ''; find.innerHTML = ''; tries.hidden = true;
      later(function () { bubble(S('Got it. Looking now.', 'Aldık, bakıyoruz.')); }, 800);
      later(function () { bubble(!h ? S('Tell me a little more: which day, and how many of you?', 'Biraz daha anlat: hangi gün, kaç kişi?') : { eat: S('What time suits you?', 'Saat kaç olsun?'), boat: S('Noon, or for the sunset?', 'Öğlen mi, gün batımı mı?'), beach: S('Front row, or somewhere quieter?', 'Ön sıra mı, daha sakin bir köşe mi?'), stay: S('Which nights?', 'Hangi geceler?'), car: S('Where from, and when?', 'Nereden, saat kaçta?'), gift: S('Shall we add a note?', 'Yanına bir not yazalım mı?') }[h[0]]); }, 2300);
    };

    /* 2 — the eight kinds */
    var kind = function (i) { var x = KINDS()[i]; all('.kkinds button').forEach(function (b, k) { b.setAttribute('aria-pressed', k === i); }); $('.kkind').innerHTML = '<p class="kq">“' + x[2] + '”</p><p>' + x[3] + '</p><button type="button" class="kgo">' + S('Ask for it', 'Bunu iste') + '</button>'; $('.kkind .kgo').onclick = function () { this.disabled = true; this.textContent = S('We have it', 'Bize ulaştı'); }; };
    all('.kkinds button').forEach(function (b, i) { b.onclick = function () { kind(i); }; }); kind(0);

    /* 3 — options */
    var opt = function (at, k) {
      var O = [[S('By the window', 'Cam kenarı'), '20' + S(':', '.') + '00'], [S('On the terrace', 'Terasta'), '21' + S(':', '.') + '00'], [S('At the bar', 'Barda'), '21' + S(':', '.') + '30']], st = ['', S('We are on it', 'İlgileniyoruz'), S('Choose one', 'Birini seç'), S('We are confirming', 'Onaylatıyoruz'), S('Confirmed', 'Onaylandı')][at];
      $('.kopt').innerHTML = '<header><div><b>' + S('Dinner, Friday', 'Akşam yemeği, cuma') + '</b><p>' + S('2 people', '2 kişi') + '</p></div><span class="' + (at === 4 ? 'k' : '') + '">' + st + '</span></header>' + steps(at) + '<div class="kos">' + O.map(function (o, i) { return k != null && i !== k ? '' : '<div><p><b>' + o[0] + '</b>' + o[1] + '</p>' + (at === 2 ? '<button type="button" data-k="' + i + '">' + S('Choose', 'Bunu seç') + '</button>' : '') + '</div>'; }).join('') + '</div>' + (at === 4 ? '<p class="kend">' + S('It is in your plan.', 'Planına eklendi.') + '</p><button type="button" class="kagain">' + S('Start again', 'Baştan') + '</button>' : '');
      all('.kos button').forEach(function (b) { b.onclick = function () { var i = +b.getAttribute('data-k'); opt(3, i); later(function () { opt(4, i); }, 1300); }; }); if (at === 4) $('.kopt .kagain').onclick = function () { opt(2); };
    }; opt(2);

    /* 4 — tables the club holds */
    var tab = { n: 2, wait: false, open: false, got: '' }, push = $('.kpush');
    var table = function () {
      var c = S(':', '.'), ts = [['20' + c + '00', 1], ['21' + c + '30', 1], ['22' + c + '30', tab.open]];
      $('.ktab').innerHTML = tab.got ? '<div class="kgot"><span>' + S('Friday', 'Cuma') + '</span><b>' + tab.got + '</b><p>' + S('A terrace on the Bosphorus, ' + tab.n + ' people', 'Boğaz’da bir teras, ' + tab.n + ' kişi') + '</p></div><p class="kend">' + S('Yours. No waiting.', 'Senin. Beklemek yok.') + '</p><button type="button" class="kagain">' + S('Give it back', 'Geri ver') + '</button>' :
        '<header><div><b>' + S('A terrace on the Bosphorus', 'Boğaz’da bir teras') + '</b><p>' + S('Friday, held for the club', 'Cuma, kulübe ayrıldı') + '</p></div></header>' + count('t', S('People', 'Kişi'), tab.n) + '<div class="kts">' + ts.map(function (t) { return t[1] ? '<button type="button" data-t="' + t[0] + '"><b>' + t[0] + '</b>' + S('Book', 'Ayır') + '</button>' : '<button type="button" class="full" data-w="1"><b>' + t[0] + '</b>' + (tab.wait ? S('We will tell you', 'Haber vereceğiz') : S('Taken. Tell me if it opens', 'Dolu. Açılınca haber ver')) + '</button>'; }).join('') + '</div>';
      all('.ktab [data-t]').forEach(function (b) { b.onclick = function () { tab.got = b.getAttribute('data-t'); push.classList.remove('on'); table(); }; });
      all('.ktab [data-w]').forEach(function (b) { b.onclick = function () { tab.wait = !tab.wait; table(); if (tab.wait) later(function () { if (!tab.wait || tab.got) return; tab.open = true; tab.wait = false; push.textContent = S('A table has opened: Friday, 22:30', 'Masa açıldı: cuma, 22.30'); push.classList.add('on'); table(); later(function () { push.classList.remove('on'); }, 5000); }, 2400); }; });
      all('.ktab .kn button').forEach(function (b) { b.onclick = function () { tab.n = Math.max(1, Math.min(6, tab.n + +b.getAttribute('data-d'))); table(); }; }); if (tab.got) $('.ktab .kagain').onclick = function () { tab.got = ''; table(); };
    }; table();

    /* 5 — a day */
    var day = $('.kday'), rng = day.querySelector('input'), lis = all('.kday li button');
    // morning paper, the amber of the evening, then the dark of the club: [hour, top, bottom]
    var SKY = [[14, [248, 245, 238], [248, 245, 238]], [17, [246, 226, 198], [250, 240, 224]], [18.5, [226, 160, 98], [244, 206, 160]], [19, [128, 66, 16], [86, 44, 18]], [21, [58, 32, 18], [26, 17, 14]], [23, [19, 18, 16], [14, 11, 10]]];
    var sky = function (h, k) { var i = 0; while (i < SKY.length - 2 && h > SKY[i + 1][0]) i++; var a = SKY[i], b = SKY[i + 1], t = Math.max(0, Math.min(1, (h - a[0]) / (b[0] - a[0]))); return 'rgb(' + a[1 + k].map(function (v, n) { return Math.round(v + (b[1 + k][n] - v) * t); }).join(',') + ')'; };
    var hour = function () {
      var h = +rng.value, D = DAY(), on = -1; D.forEach(function (x, i) { if (x[0] <= h && lis[i].getAttribute('aria-pressed') === 'true') on = i; }); $('.kclock').textContent = hm(h); rng.setAttribute('aria-valuetext', hm(h));
      $('.know').textContent = on < 0 ? S('Nothing yet. Sleep in.', 'Henüz bir şey yok. Uyu.') : D[on][1] + '. ' + D[on][2] + '.'; lis.forEach(function (b, i) { b.classList.toggle('now', i === on); }); var a = sky(h, 0), z = sky(h, 1); day.style.setProperty('--sky1', a); day.style.setProperty('--sky2', z); day.classList.toggle('late', h >= 19);
    }; rng.oninput = hour; lis.forEach(function (b, i) { b.onclick = function () { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); if (b.getAttribute('aria-pressed') === 'true') rng.value = DAY()[i][0]; hour(); }; }); hour();

    /* 6 — a change */
    var was = { h: 21, n: 2 }, want = { h: 21, n: 2 }, chg = function (at) {
      var same = was.h === want.h && was.n === want.n, line = function (x) { return hm(x.h) + ', ' + S(x.n + ' people', x.n + ' kişi'); }, el = $('.kchg');
      if (at === 'gone') { el.innerHTML = '<header><div><b>' + S('Cancelled', 'İptal edildi') + '</b><p>' + S('Whoever was waiting for this table has just been told.', 'Bu masayı bekleyene az önce haber verildi.') + '</p></div></header><button type="button" class="kagain">' + S('Start again', 'Baştan') + '</button>'; el.querySelector('.kagain').onclick = function () { was = { h: 21, n: 2 }; want = { h: 21, n: 2 }; chg(); }; return; }
      el.innerHTML = '<header><div><b>' + S('Friday dinner', 'Cuma yemeği') + '</b><p>' + line(was) + '</p></div><span class="k">' + S('Confirmed', 'Onaylandı') + '</span></header>' + (at === 'wait' ? '<p class="kend">' + S('You asked for: ', 'İstediğin: ') + line(want) + '</p><p>' + S('Your booking stays as it is until we confirm.', 'Biz onaylayana kadar rezervasyonun olduğu gibi kalır.') + '</p>' : count('h', S('Time', 'Saat'), hm(want.h)) + count('p', S('People', 'Kişi'), want.n) + '<button type="button" class="kgo"' + (same ? ' disabled' : '') + '>' + S('Ask for the change', 'Değişikliği iste') + '</button><button type="button" class="kagain">' + S('Cancel the table', 'Masayı iptal et') + '</button>');
      if (at === 'wait') return later(function () { was = { h: want.h, n: want.n }; chg(); }, 2400);
      all('.kchg .kn button').forEach(function (b) { b.onclick = function () { var d = +b.getAttribute('data-d'); if (b.parentNode.getAttribute('data-n') === 'h') want.h = Math.max(19, Math.min(23, want.h + d / 2)); else want.n = Math.max(1, Math.min(8, want.n + d)); chg(); }; });
      el.querySelector('.kgo').onclick = function () { chg('wait'); }; el.querySelector('.kagain').onclick = function () { chg('gone'); };
    }; chg();

    /* 7 — the map */
    var kept = {}, pin = function (i) {
      var x = PINS()[i], n = x[4] + (kept[i] ? 1 : 0); all('.kmap button').forEach(function (b, k) { b.setAttribute('aria-pressed', k === i); b.classList.toggle('kept', !!kept[k]); });
      $('.kplace').innerHTML = '<header><div><b>' + x[3] + '</b><p>' + S(n + ' members kept this', n + ' üye sakladı') + '</p></div><button type="button" class="ksave" aria-pressed="' + !!kept[i] + '" aria-label="' + S('Keep', 'Sakla') + '">' + ico('save') + '</button></header>';
      $('.ksave').onclick = function () { kept[i] = !kept[i]; pin(i); }; var k = Object.keys(kept).filter(function (z) { return kept[z]; }).length; $('.kkept').textContent = k ? S(k + ' kept', k + ' kayıt') : '';
    }; all('.kmap button').forEach(function (b, i) { b.onclick = function () { pin(i); }; }); pin(2);
    $('.konly').onclick = function () { var on = this.getAttribute('aria-pressed') !== 'true'; this.setAttribute('aria-pressed', on); all('.kmap button').forEach(function (b, i) { b.hidden = on && !PINS()[i][5]; }); if (on) pin(2); };

    ph.keysType = function () { if (!ph.touched && !inp.value && !chat.children.length) type(TRY()[0]); };
  }
  return { parts: parts, bind: bind, enter: function (ph, i) { [].forEach.call(ph.querySelectorAll('.scr'), function (x, k) { x.classList.toggle('on', k === i); x.inert = k !== i; }); if (i === 0 && ph.keysType) ph.keysType(); } };
})();
