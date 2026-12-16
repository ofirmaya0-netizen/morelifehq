/* Ekip & kayıt: kimler girebilir, hangi rolle; ve kim neyi yaptı */
(function () {
  var H = HQ, e = H.esc, F = H.field;
  function tabs(cur) { return H.me.role === 'owner' ? '<div class="tabs" role="tablist">' + [['uyeler', 'Ekip'], ['anahtarlar', 'Erişim anahtarları'], ['kayit', 'İşlem kaydı']].map(function (t) { return '<button type="button" role="tab" aria-selected="' + (t[0] === cur) + '" data-nav="view=ekip&tab=' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' : ''; }

  H.views.ekip = async function (main) {
    var owner = H.me.role === 'owner';
    if (!owner || H.q().get('tab') === 'kayit') return log(main);
    if (H.q().get('tab') === 'anahtarlar') return keys(main);
    var d, evById = {};
    async function load() { d = await H.api('team'); evById = {}; d.eventChoices.forEach(function (x) { evById[x.id] = x; }); draw(); }
    function status(m) { return !m.active ? H.pill('archived', 'Erişim kapalı') : m.hasPassword ? H.pill('ok', 'Aktif') : m.linkExpiresAt ? H.pill('warn', 'Şifresini belirlemedi') : H.pill('bad', 'Linkin süresi doldu'); }
    // Event access: every event (null) or only the chosen ones; the member's role applies inside whatever they can open.
    function scopeLabel(m) { return m.events ? m.events.filter(function (id) { return evById[id]; }).length + ' etkinlik' : 'Tüm etkinlikler'; }
    // Two-step sign-in of a member (or the owner): set up or still to come; a member's can be reset when they lose their phone.
    function mfaChip(m, own) {
      if (!m.mfa || !m.mfa.on) return '<span class="scope-b off">' + H.ico('shield') + '<span>2FA henüz kurulmadı · ilk girişte kuracak</span></span>';
      return own ? '<button class="scope-b" type="button" data-own-sec>' + H.ico('shield') + '<span>2FA açık<span class="ch"> · Güvenlik</span></span></button>'
        : '<button class="scope-b" type="button" data-mfa="' + m.id + '" aria-label="İki adımlı doğrulama açık. Doğrulayıcıyı sıfırla">' + H.ico('shield') + '<span>2FA açık<span class="ch"> · Sıfırla</span></span></button>';
    }
    // Shown under the member's name; pressing it opens the choice.
    function scopeLine(m) {
      var ts = (m.events || []).map(function (id) { return evById[id] && evById[id].title; }).filter(Boolean);
      return '<button class="scope-b" type="button" data-scope="' + m.id + '" aria-label="Etkinlik erişimi: ' + e(scopeLabel(m)) + '. Değiştir">' + H.ico('cal') + '<span>' + (m.events ? 'Yalnızca: ' + e(ts.slice(0, 3).join(' · ') || '—') + (ts.length > 3 ? ' +' + (ts.length - 3) : '') : 'Tüm etkinlikler') + '<span class="ch"> · Değiştir</span></span></button>';
    }
    function draw() {
      main.innerHTML = H.head({ title: 'Ekip & kayıt', sub: 'HQ’ya kimlerin, hangi rolle ve hangi etkinliklerde girebildiği. Herkes kendi e-postası ve kendi belirlediği şifreyle girer; yapılan her değişiklik adıyla kaydedilir.', acts: '<button class="btn pri" type="button" id="t-new">' + H.ico('plus') + 'Üye ekle</button>' }) + tabs('uyeler') +
        '<div class="split"><div class="card flat"><div class="list">' +
        '<div class="item"><span class="av">' + H.initials(d.owner.email) + '</span><div class="main"><span class="t">' + e(d.owner.email) + '</span><span class="mute small">Şifre Netlify ortam değişkeninde durur; buradan değiştirilemez.</span><div class="chips">' + mfaChip(d.owner, true) + '</div></div><div class="acts">' + H.pill('ok', 'Sahip') + '</div></div>' +
        d.members.map(function (m) {
          return '<div class="item"><span class="av">' + H.initials(m.name) + '</span><div class="main"><span class="t">' + e(m.name) + '</span><span class="mute small">' + e(m.email) + ' · ' + (m.lastLoginAt ? 'son giriş ' + H.fmtTime(m.lastLoginAt) : 'henüz giriş yapmadı') + '</span><div class="chips">' + scopeLine(m) + mfaChip(m) + '</div></div><div class="acts">' + status(m) +
            '<label class="sr" for="r-' + m.id + '">Rol</label><select id="r-' + m.id + '" data-role="' + m.id + '" style="width:auto;min-height:36px">' + d.roles.map(function (r) { return '<option value="' + r.key + '"' + (r.key === m.role ? ' selected' : '') + '>' + e(r.label) + '</option>'; }).join('') + '</select>' +
            '<button class="btn sm" type="button" data-link="' + m.id + '">' + H.ico('key') + (m.hasPassword ? 'Şifreyi sıfırla' : 'Yeni link') + '</button><button class="btn sm ghost" type="button" data-act="' + m.id + '">' + (m.active ? 'Erişimi kapat' : 'Erişimi aç') + '</button><button class="btn sm ghost" type="button" data-del="' + m.id + '">Sil</button></div></div>';
        }).join('') + '</div>' + (d.members.length ? '' : '<p class="mute small" style="padding:0 18px 16px">Henüz ekip üyesi yok. Kapı görevlisini ya da RSVP’leri onaylayacak kişiyi ekleyin; herkes yalnızca rolünün izin verdiği ekranları ve sizin seçtiğiniz etkinlikleri görür.</p>') + '</div>' +
        '<div class="card"><h2 class="h2" style="margin-bottom:12px">Roller</h2><dl class="roles">' + d.roles.map(function (r) { return '<dt>' + e(r.label) + '</dt><dd>' + e(r.text) + '</dd>'; }).join('') + '</dl>' +
        '<h2 class="h2" style="margin:20px 0 12px">Giriş güvenliği</h2><dl class="roles"><dt>İki adımlı doğrulama</dt><dd>Herkes girişte şifresinin yanında telefonundaki doğrulayıcı uygulamanın 6 haneli kodunu girer; ilk girişte kurar. Zorunludur. Telefonunu kaybeden üyenin doğrulayıcısını buradan sıfırlarsınız; kendi ayarların sol menüde “Güvenlik”te.</dd></dl>' +
        '<h2 class="h2" style="margin:20px 0 12px">Etkinlik erişimi</h2><dl class="roles"><dt>Tüm etkinlikler</dt><dd>Rol bütün etkinliklerde geçerli; sonradan açılan etkinlikler de dahil.</dd><dt>Seçili etkinlikler</dt><dd>Üye yalnızca seçtiğiniz etkinlikleri görür, rolü orada geçerli olur. CRM, Gelen kutusu, Booking, Mekânlar, Website, SEO, Marketing ve Ayarlar ona kapanır; yeni etkinlik oluşturamaz. Yeni bir etkinliği erişimine siz eklersiniz.</dd></dl></div></div>';
    }
    // The event-access fields, for "Üye ekle" and for each member's own sheet. cur: null (every event) or the chosen ids.
    function scopeFields(cur) {
      var some = Array.isArray(cur), sel = some ? cur : [], td = H.today(), evs = d.eventChoices;
      var past = function (x) { return !!x.date && (x.endDate || x.date) < td; };
      var group = function (label, list) {
        return list.length ? '<div class="evg"><p class="eye">' + label + '</p>' + list.map(function (x) {
          var bits = [x.date ? H.fmtDate(x.date) : '', x.venue].filter(Boolean).map(e).concat(x.status === 'draft' ? ['Taslak'] : [], x.visibility === 'private' ? ['Özel davet'] : []).join(' · ');
          return '<label data-q="' + e((x.title + ' ' + x.venue).toLocaleLowerCase('tr')) + '"><input type="checkbox" name="ev" value="' + e(x.id) + '"' + (sel.indexOf(x.id) > -1 ? ' checked' : '') + '><span><b>' + e(x.title) + '</b>' + (bits ? '<small>' + bits + '</small>' : '') + '</span></label>';
        }).join('') + '</div>' : '';
      };
      var up = evs.filter(function (x) { return x.status !== 'archived' && !past(x); }).reverse(), old = evs.filter(function (x) { return x.status !== 'archived' && past(x); }), arc = evs.filter(function (x) { return x.status === 'archived'; });
      return '<fieldset class="f full pick"><legend class="lab">Etkinlik erişimi</legend>' +
        '<label><input type="radio" name="scope" value="all"' + (some ? '' : ' checked') + '><span><b>Tüm etkinlikler</b><small>Rolü bütün etkinliklerde geçerli; sonradan açılan etkinlikleri de görür.</small></span></label>' +
        '<label><input type="radio" name="scope" value="some"' + (some ? ' checked' : '') + '><span><b>Yalnızca seçtiğim etkinlikler</b><small>Seçmediğiniz etkinlikleri görmez. CRM, mesajlar, booking, website ve ayarlar ona kapanır; yeni etkinlik oluşturamaz.</small></span></label></fieldset>' +
        '<div class="f full evpick-w"' + (some ? '' : ' hidden') + '><span class="lab">Etkinlikler</span>' + (evs.length > 6 ? '<input type="search" class="evq" placeholder="Etkinlik ya da mekân ara" aria-label="Etkinlik ara">' : '') +
        '<div class="evpick">' + (evs.length ? group('Yaklaşan', up) + group('Geçmiş', old) + group('Arşiv', arc) : '<p class="small mute">Henüz etkinlik yok. Önce bir etkinlik oluşturun.</p>') + '</div><span class="hint evn" aria-live="polite"></span></div>';
    }
    function wireScope(root) {
      var w = root.querySelector('.evpick-w'), n = root.querySelector('.evn'), q = root.querySelector('.evq');
      var count = function () { var k = root.querySelectorAll('[name=ev]:checked').length; n.textContent = k ? k + ' etkinlik seçili' : 'En az bir etkinlik seçin.'; };
      root.querySelectorAll('[name=scope]').forEach(function (r) { r.onchange = function () { w.hidden = root.querySelector('[name=scope]:checked').value !== 'some'; }; });
      root.querySelectorAll('[name=ev]').forEach(function (c) { c.onchange = count; });
      if (q) {
        q.onkeydown = function (x) { if (x.key === 'Enter') x.preventDefault(); };
        q.oninput = function () {
          var v = q.value.trim().toLocaleLowerCase('tr');
          root.querySelectorAll('.evg').forEach(function (g) { var any = false; g.querySelectorAll('label').forEach(function (l) { l.hidden = !!v && l.getAttribute('data-q').indexOf(v) < 0; any = any || !l.hidden; }); g.hidden = !any; });
        };
      }
      count();
    }
    // null: every event; otherwise the ticked ones. Choosing "only" with nothing ticked is stopped here.
    function readScope(root) {
      if (root.querySelector('[name=scope]:checked').value !== 'some') return null;
      var ids = [].map.call(root.querySelectorAll('[name=ev]:checked'), function (c) { return c.value; });
      if (!ids.length) throw new Error('En az bir etkinlik seçin ya da “Tüm etkinlikler”i işaretleyin.');
      return ids;
    }
    function editScope(m) {
      var dr = H.drawer({ title: 'Etkinlik erişimi · ' + m.name, body: '<form class="form" id="sf"><div class="f full"><p class="mute small">' + e(m.name) + ' seçtiğiniz etkinliklerde <b style="color:var(--ink)">' + e((d.roles.filter(function (r) { return r.key === m.role; })[0] || {}).label || '') + '</b> rolüyle çalışır. Değişiklik bir sonraki tıklamasında geçerli olur; oturumu kapanmaz.</p></div>' + scopeFields(m.events) + '<p class="msg bad f full" role="alert"></p></form>', foot: '<button class="btn pri" type="submit" form="sf">Kaydet</button>' });
      var f = dr.querySelector('#sf'); wireScope(f);
      f.onsubmit = async function (x) {
        x.preventDefault(); var btn = dr.querySelector('button[type=submit]'), msg = f.querySelector('.msg'), ev; msg.textContent = '';
        try { ev = readScope(f); } catch (err) { msg.textContent = err.message; return; }
        H.busy(btn, 1); try { await H.api('team/' + m.id, 'PUT', { events: ev }); H.closeLayer(); H.toast(ev ? 'Erişim ' + ev.length + ' etkinlikle sınırlandı' : 'Tüm etkinliklere erişim açıldı', 'ok'); await load(); } catch (err) { msg.textContent = err.message; H.busy(btn, 0); }
      };
    }
    function showLink(m, url, fresh) {
      var abs = location.origin + url;
      H.modal({ title: fresh ? 'Üye eklendi: linki gönderin' : 'Yeni şifre linki', ok: 'Tamam', cancel: '', body: '<p class="mute">Bu linki <b style="color:var(--ink)">' + e(m.name) + '</b> ile paylaşın. Linki açıp kendi şifresini belirler; şifreyi siz görmezsiniz.</p><input readonly value="' + e(abs) + '" onfocus="this.select()" aria-label="Şifre belirleme linki"><button class="btn" type="button" data-copy="' + e(abs) + '" data-copied="Link kopyalandı">' + H.ico('copy') + 'Linki kopyala</button><p class="small dim">Tek kullanımlıktır ve ' + d.linkHours + ' saat geçerlidir. Bu pencereyi kapatınca link bir daha gösterilmez; gerekirse yenisini oluşturursunuz.</p>' });
    }
    function add() {
      var dr = H.drawer({ title: 'Üye ekle', body: '<form class="form" id="mf">' + F({ name: 'name', label: 'Ad soyad', required: 1, full: 1, max: 80 }) + F({ name: 'email', label: 'E-posta', type: 'email', required: 1, full: 1, hint: 'Giriş bu adresle yapılır. HQ bu adrese kendiliğinden e-posta göndermez; linki siz iletirsiniz.' }) +
        '<fieldset class="f full pick"><legend class="lab">Rol</legend>' + d.roles.map(function (r, i) { return '<label><input type="radio" name="role" value="' + r.key + '"' + (r.key === 'door' ? ' checked' : '') + '><span><b>' + e(r.label) + '</b><small>' + e(r.text) + '</small></span></label>'; }).join('') + '</fieldset>' + scopeFields(null) + '<p class="msg bad f full" role="alert"></p></form>', foot: '<button class="btn pri" type="submit" form="mf">Ekle ve link oluştur</button>' });
      var form = dr.querySelector('#mf'); wireScope(form);
      form.onsubmit = async function (x) {
        x.preventDefault(); var btn = dr.querySelector('button[type=submit]'), msg = this.querySelector('.msg'), v = { name: this.querySelector('[name=name]').value, email: this.querySelector('[name=email]').value, role: (this.querySelector('[name=role]:checked') || {}).value };
        msg.textContent = ''; try { v.events = readScope(this); } catch (err) { msg.textContent = err.message; return; }
        H.busy(btn, 1); try { var r = await H.api('team', 'POST', v); H.closeLayer(); await load(); showLink(r.member, r.setupUrl, true); } catch (err) { msg.textContent = err.message; H.busy(btn, 0); }
      };
    }
    main.onchange = async function (x) { var s = x.target.closest('[data-role]'); if (!s) return; try { await H.api('team/' + s.getAttribute('data-role'), 'PUT', { role: s.value }); H.toast('Rol değişti; hemen geçerli', 'ok'); await load(); } catch (err) { H.toast(err.message, 'bad'); await load(); } };
    main.onclick = async function (x) {
      var one = function (a) { var el = x.target.closest('[' + a + ']'); return el && d.members.filter(function (m) { return m.id === el.getAttribute(a); })[0]; }, m;
      try {
        if (x.target.closest('#t-new')) add();
        else if ((m = one('data-scope'))) editScope(m);
        else if (x.target.closest('[data-own-sec]')) H.security();
        else if ((m = one('data-mfa'))) { if (await H.modal({ title: 'Doğrulayıcı sıfırlansın mı?', text: m.name + ' tüm cihazlarda oturumdan çıkar; bir sonraki girişinde şifresinden sonra telefonuna doğrulayıcıyı yeniden kurar. Bunu yalnızca telefonunu kaybettiğini kendisiyle doğrudan konuştuysanız yapın: mesajla gelen bir istek başkasından olabilir.', ok: 'Sıfırla', danger: 1 })) { await H.api('team/' + m.id + '/mfa-reset', 'POST', {}); H.toast(m.name + ' bir sonraki girişte doğrulayıcıyı yeniden kuracak', 'ok'); await load(); } }
        else if ((m = one('data-link'))) { if (!m.hasPassword || await H.modal({ title: 'Şifre sıfırlansın mı?', text: m.name + ' tüm cihazlarda oturumdan çıkar ve mevcut şifresi geçersiz olur. Yeni linkle kendi şifresini yeniden belirler.', ok: 'Sıfırla ve link oluştur' })) { var r = await H.api('team/' + m.id + '/link', 'POST', {}); await load(); showLink(r.member, r.setupUrl, false); } }
        else if ((m = one('data-act'))) { if (!m.active || await H.modal({ title: 'Erişim kapatılsın mı?', text: m.name + ' hemen oturumdan çıkar ve yeniden açana kadar giremez. Kaydı ve geçmişi silinmez.', ok: 'Erişimi kapat', danger: 1 })) { await H.api('team/' + m.id, 'PUT', { active: !m.active }); H.toast(m.active ? 'Erişim kapatıldı' : 'Erişim açıldı', 'ok'); await load(); } }
        else if ((m = one('data-del'))) { if (await H.modal({ title: 'Üye silinsin mi?', text: m.name + ' HQ’ya giremez. İşlem kaydındaki geçmiş satırları kalır.', ok: 'Sil', danger: 1 })) { await H.api('team/' + m.id, 'DELETE', {}); H.toast('Üye silindi', 'ok'); await load(); } }
      } catch (err) { H.toast(err.message, 'bad'); }
    };
    await load();
  };

  /* Erişim anahtarları: Jarvis gibi kendi programlarının HQ’yu tarayıcısız kullanması */
  async function keys(main) {
    var d;
    async function load() { d = await H.api('keys'); draw(); }
    function draw() {
      main.innerHTML = H.head({ title: 'Ekip & kayıt', sub: 'Kendi asistanınızın (ör. Jarvis) HQ’yu sizin adınıza kullanması için anahtarlar. Her anahtarın bir yetkisi vardır; yaptığı her değişiklik işlem kaydına anahtarın adıyla yazılır.', acts: '<button class="btn pri" type="button" id="k-new">' + H.ico('plus') + 'Anahtar oluştur</button>' }) + tabs('anahtarlar') +
        '<div class="split"><div class="card flat"><div class="list">' + d.keys.map(function (k) {
          return '<div class="item"><span class="av">' + H.initials(k.name) + '</span><div class="main"><span class="t">' + e(k.name) + '</span><span class="mute small">mlhq_…' + e(k.hint) + ' · ' + (k.lastUsedAt ? 'son kullanım ' + H.fmtTime(k.lastUsedAt) : 'henüz kullanılmadı') + '</span></div><div class="acts">' + (k.active ? H.pill('ok', 'Açık') : H.pill('archived', 'Kapalı')) +
            '<label class="sr" for="kr-' + k.id + '">Yetki</label><select id="kr-' + k.id + '" data-krole="' + k.id + '" style="width:auto;min-height:36px">' + d.roles.map(function (r) { return '<option value="' + r.key + '"' + (r.key === k.role ? ' selected' : '') + '>' + e(r.label) + '</option>'; }).join('') + '</select>' +
            '<button class="btn sm ghost" type="button" data-kact="' + k.id + '">' + (k.active ? 'Kapat' : 'Aç') + '</button><button class="btn sm ghost" type="button" data-kdel="' + k.id + '">Sil</button></div></div>';
        }).join('') + '</div>' + (d.keys.length ? '' : '<p class="mute small" style="padding:18px">Henüz anahtar yok. Jarvis için bir tane oluşturun; anahtarı Jarvis’in ayarlarına siz yapıştırırsınız.</p>') + '</div>' +
        '<div class="card"><h2 class="h2" style="margin-bottom:12px">Nasıl çalışır</h2><ul class="dots"><li>Anahtar yalnızca oluşturulduğu anda bir kez gösterilir; HQ’da saklanmaz, sonradan okunamaz.</li><li>Kaybolursa ya da şüphelenirseniz kapatın ya da silin: anında geçersiz olur.</li><li>Anahtarlar ekibi, yedekleri ve diğer anahtarları yönetemez.</li><li>Adres: <span class="url">' + e(location.origin + d.base) + '</span></li></ul>' +
        '<h2 class="h2" style="margin:18px 0 12px">Yetkiler</h2><dl class="roles">' + d.roles.map(function (r) { return '<dt>' + e(r.label) + '</dt><dd>' + e(r.text) + '</dd>'; }).join('') + '</dl></div></div>';
    }
    function add() {
      var dr = H.drawer({ title: 'Anahtar oluştur', body: '<form class="form" id="kf">' + F({ name: 'name', label: 'Ad', required: 1, full: 1, max: 60, value: 'Jarvis', hint: 'İşlem kaydında bu adla görünür.' }) +
        '<fieldset class="f full pick"><legend class="lab">Yetki</legend>' + d.roles.map(function (r) { return '<label><input type="radio" name="role" value="' + r.key + '"' + (r.key === 'viewer' ? ' checked' : '') + '><span><b>' + e(r.label) + '</b><small>' + e(r.text) + '</small></span></label>'; }).join('') + '</fieldset><p class="msg bad f full" role="alert"></p></form>', foot: '<button class="btn pri" type="submit" form="kf">Oluştur</button>' });
      dr.querySelector('#kf').onsubmit = async function (x) {
        x.preventDefault(); var btn = dr.querySelector('button[type=submit]'), v = { name: this.querySelector('[name=name]').value, role: (this.querySelector('[name=role]:checked') || {}).value };
        H.busy(btn, 1);
        try {
          var r = await H.api('keys', 'POST', v); H.closeLayer(); await load();
          H.modal({ title: 'Anahtar hazır: şimdi kopyalayın', ok: 'Kopyaladım', cancel: '', body: '<p class="mute"><b style="color:var(--ink)">' + e(r.key.name) + '</b> anahtarı. Bunu yalnızca asistanınızın ayarlarına yapıştırın; sohbete, e-postaya ya da başka bir yere yazmayın.</p><input readonly value="' + e(r.secret) + '" onfocus="this.select()" aria-label="Erişim anahtarı"><button class="btn" type="button" data-copy="' + e(r.secret) + '" data-copied="Anahtar kopyalandı">' + H.ico('copy') + 'Anahtarı kopyala</button><p class="small dim">Bu pencereyi kapatınca anahtar bir daha gösterilmez; gerekirse yenisini oluşturursunuz.</p>' });
        } catch (err) { this.querySelector('.msg').textContent = err.message; H.busy(btn, 0); }
      };
    }
    main.onchange = async function (x) { var s = x.target.closest('[data-krole]'); if (!s) return; try { await H.api('keys/' + s.getAttribute('data-krole'), 'PUT', { role: s.value }); H.toast('Yetki değişti; hemen geçerli', 'ok'); await load(); } catch (err) { H.toast(err.message, 'bad'); await load(); } };
    main.onclick = async function (x) {
      var one = function (a) { var el = x.target.closest('[' + a + ']'); return el && d.keys.filter(function (k) { return k.id === el.getAttribute(a); })[0]; }, k;
      try {
        if (x.target.closest('#k-new')) add();
        else if ((k = one('data-kact'))) { if (!k.active || await H.modal({ title: 'Anahtar kapatılsın mı?', text: k.name + ' HQ’ya hemen erişemez olur. Yeniden açabilirsiniz.', ok: 'Kapat', danger: 1 })) { await H.api('keys/' + k.id, 'PUT', { active: !k.active }); H.toast(k.active ? 'Anahtar kapatıldı' : 'Anahtar açıldı', 'ok'); await load(); } }
        else if ((k = one('data-kdel'))) { if (await H.modal({ title: 'Anahtar silinsin mi?', text: k.name + ' bu anahtarla bir daha giremez. İşlem kaydındaki geçmiş satırları kalır.', ok: 'Sil', danger: 1 })) { await H.api('keys/' + k.id, 'DELETE', {}); H.toast('Anahtar silindi', 'ok'); await load(); } }
      } catch (err) { H.toast(err.message, 'bad'); }
    };
    await load();
  }

  async function log(main) {
    var st = { uid: H.q().get('kisi') || '', rows: [], next: null }, people = [];
    if (H.me.role === 'owner') { try { var t = await H.api('team'); people = [['owner', 'Sahip']].concat(t.members.map(function (m) { return [m.id, m.name]; })); var ks = await H.api('keys'); people = people.concat(ks.keys.map(function (k) { return ['key:' + k.id, k.name + ' (anahtar)']; })); } catch (x) {} }
    async function load(more) { var r = await H.api('audit?' + (st.uid ? 'uid=' + encodeURIComponent(st.uid) + '&' : '') + (more && st.next ? 'before=' + encodeURIComponent(st.next) : '')); st.rows = more ? st.rows.concat(r.entries) : r.entries; st.next = r.next; draw(); }
    function draw() {
      var day = '';
      main.innerHTML = H.head({ title: H.me.role === 'owner' ? 'Ekip & kayıt' : 'İşlem kaydı', sub: 'Kim, ne zaman, neyi değiştirdi. Girişler, onaylar, yayınlar, ödemeler ve ekip değişiklikleri buraya yazılır; kayıt silinemez ve yedekten geri yüklemede geri alınmaz.',
        acts: people.length ? '<label class="sr" for="a-who">Kişi</label><select id="a-who" style="width:auto;min-width:180px"><option value="">Herkes</option>' + people.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === st.uid ? ' selected' : '') + '>' + e(p[1]) + '</option>'; }).join('') + '</select>' : '' }) + tabs('kayit') +
        (st.rows.length ? '<div class="card flat"><div class="list log">' + st.rows.map(function (r) {
          var d = H.fmtDate(new Date(Date.parse(r.at) + 3 * 36e5).toISOString().slice(0, 10)), head = d !== day ? '<div class="day">' + d + '</div>' : ''; day = d;
          return head + '<div class="item"><span class="time num-t">' + new Date(r.at).toLocaleTimeString('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' }) + '</span><span class="av sm">' + H.initials(r.name) + '</span><div class="main"><span><b>' + e(r.name || '—') + '</b> ' + e(r.action.charAt(0).toLocaleLowerCase('tr') + r.action.slice(1)) + (r.target ? ': <b>' + e(r.target) + '</b>' : '') + '</span>' + (r.detail ? '<span class="mute small">' + e(r.detail) + '</span>' : '') + '</div></div>';
        }).join('') + '</div></div>' + (st.next ? '<div style="text-align:center;margin-top:14px"><button class="btn" type="button" id="a-more">Daha eski kayıtlar</button></div>' : '')
          : H.empty('shield', 'Kayıt yok.', st.uid ? 'Bu kişinin kayıtlı bir işlemi yok.' : 'İlk değişiklikten itibaren burada görünür.'));
    }
    main.onchange = function (x) { if (x.target.id === 'a-who') { st.uid = x.target.value; load().catch(function (err) { H.toast(err.message, 'bad'); }); } };
    main.onclick = function (x) { var b = x.target.closest('#a-more'); if (b) { H.busy(b, 1, 'Yükleniyor…'); load(true).catch(function (err) { H.toast(err.message, 'bad'); }); } };
    await load();
  }
})();
