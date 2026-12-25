/* Güvenlik: kendi iki adımlı doğrulaman (kurtarma kodları, yeni telefon), parmak iziyle giriş ve diğer cihazlardaki oturumlar */
(function () {
  var H = HQ, e = H.esc;
  function codesBox(list) {
    var text = 'More Life HQ — kurtarma kodları\nHesap: ' + H.me.email + '\nOluşturulma: ' + new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }) + '\nHer kod bir kez çalışır.\n\n' + list.join('\n') + '\n';
    return { text: text, html: '<ol class="rcodes">' + list.map(function (c) { return '<li>' + e(c) + '</li>'; }).join('') + '</ol><div class="row" style="gap:8px;margin-top:10px"><button class="btn sm" type="button" data-copy="' + e(text) + '" data-copied="Kodlar kopyalandı">' + H.ico('copy') + 'Kopyala</button><button class="btn sm" type="button" id="g-dl">' + H.ico('down') + '.txt olarak indir</button></div>' };
  }
  function download(text) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = 'more-life-hq-kurtarma-kodlari.txt'; document.body.appendChild(a); a.click(); a.remove(); }
  // one field for a current code from the authenticator app, with its button
  function codeForm(id, label, btn) { return '<form class="row g-code" id="' + id + '" style="gap:8px;margin-top:12px;align-items:flex-end"><div class="f" style="flex:1;min-width:160px"><label for="' + id + '-c">' + label + '</label><input id="' + id + '-c" class="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]*" required></div><button class="btn pri" type="submit">' + btn + '</button></form><p class="msg bad" id="' + id + '-m" role="alert" style="margin-top:8px"></p>'; }

  // passkeys (parmak izi / Face ID): the browser speaks in bytes, the server in base64url
  var pkOk = !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create);
  function b64(buf) { var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function bytes(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); var r = atob(s), a = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) a[i] = r.charCodeAt(i); return a.buffer; }
  function deviceName() {
    var u = navigator.userAgent, d = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : 'Cihaz';
    var b = /Edg\//.test(u) ? 'Edge' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : '';
    return d + (b ? ' · ' + b : '');
  }
  function pkList(list) {
    return list.length ? '<ul class="pkl">' + list.map(function (k) { return '<li><span class="pk-i">' + H.ico('finger') + '</span><div class="pk-t"><b>' + e(k.name) + '</b><span class="mute small">Eklendi ' + H.fmtTime(k.createdAt) + (k.lastAt ? ' · son giriş ' + H.fmtTime(k.lastAt) : ' · henüz kullanılmadı') + '</span></div><button class="btn sm" type="button" data-pk-del="' + e(k.id) + '" data-pk-name="' + e(k.name) + '">Kaldır</button></li>'; }).join('') + '</ul>' : '';
  }
  function remember(on) { try { if (on) localStorage.setItem('hq_pk', '1'); else localStorage.removeItem('hq_pk'); } catch (x) {} } // the sign-in page then asks for the fingerprint first

  H.security = async function () {
    var d; try { d = await H.api('me/security'); } catch (err) { H.toast(err.message, 'bad'); return; }
    var m = d.mfa, low = m.on && m.recoveryLeft <= 3;
    var dr = H.drawer({ title: 'Güvenlik', body:
      '<div class="card" style="margin-bottom:14px"><div class="row between" style="gap:10px"><h2 class="h2">İki adımlı doğrulama</h2>' + (m.on ? H.pill('ok', 'Açık') : H.pill('bad', 'Kurulu değil')) + '</div>' +
        '<p class="mute small" style="margin-top:8px">HQ’ya her girişte şifrenin yanında telefonundaki doğrulayıcı uygulamanın 6 haneli kodu sorulur. Bu ekip için zorunludur ve kapatılamaz.</p>' +
        (m.on ? '<dl class="kv" style="margin-top:12px"><dt>Kurulum</dt><dd>' + H.fmtTime(m.since) + (m.movedAt ? ' · yeni telefona taşındı ' + H.fmtTime(m.movedAt) : '') + '</dd><dt>Son doğrulama</dt><dd>' + (m.lastAt ? H.fmtTime(m.lastAt) : '—') + '</dd><dt>Kurtarma kodu</dt><dd>' + (low ? '<b style="color:var(--warn)">' + m.recoveryLeft + ' / 10 kaldı. Yenilerini oluşturun.</b>' : m.recoveryLeft + ' / 10 kullanılabilir') + '</dd></dl>' : '') + '</div>' +
      (m.on ? '<div class="card" style="margin-bottom:14px" id="g-pk"><div class="row between" style="gap:10px"><h2 class="h2">Parmak iziyle giriş</h2>' + (d.passkeys.length ? H.pill('ok', d.passkeys.length + ' cihaz') : H.pill('', 'Kapalı')) + '</div>' +
        '<p class="mute small" style="margin-top:8px">Bu cihazın parmak izi okuyucusu (Touch ID), Face ID ya da Windows Hello ile şifre ve kod yazmadan, tek dokunuşla girersiniz. Her cihazı bir kez eklersiniz; parmak iziniz cihazınızdan çıkmaz, HQ’ya gelmez.</p>' + pkList(d.passkeys) +
        (pkOk ? codeForm('g-pkf', 'Doğrulayıcıdaki kod', H.ico('finger') + 'Bu cihazı ekle') : '<div style="margin-top:12px">' + H.note('', 'Bu tarayıcı parmak iziyle girişi desteklemiyor. Safari ya da Chrome’un güncel sürümüyle aç.') + '</div>') + '</div>' : '') +
      (m.on ? '<div class="card" style="margin-bottom:14px" id="g-rc"><h2 class="h2">Kurtarma kodları</h2><p class="mute small" style="margin-top:6px">Telefonuna ulaşamadığında girişte bunlardan birini yazarsın. Yeni kodlar oluşturunca eskileri hemen geçersiz olur.</p>' + codeForm('g-rcf', 'Doğrulayıcıdaki kod', 'Yeni kodlar oluştur') + '<div id="g-rco"></div></div>' +
        '<div class="card" style="margin-bottom:14px" id="g-mv"><h2 class="h2">Yeni telefona taşı</h2><p class="mute small" style="margin-top:6px">Telefon değiştirirken: önce eski telefondaki kodu yaz, sonra yeni telefonla QR’ı okutup onun kodunu yaz. Yeni telefon doğrulanana kadar eskisi çalışmaya devam eder.</p>' + codeForm('g-mvf', 'Eski telefondaki kod', 'Devam') + '<div id="g-mvo"></div></div>' : '') +
      '<div class="card" style="margin-bottom:14px"><h2 class="h2">Oturumlar</h2><p class="mute small" style="margin-top:6px">Bir cihazı kaybettiysen ya da başka bir bilgisayarda açık bıraktıysan: bu cihaz dışındaki tüm oturumlar hemen kapanır.</p><button class="btn" type="button" id="g-out" style="margin-top:12px">' + H.ico('out') + 'Diğer cihazlardaki oturumları kapat</button></div>' +
      (d.owner ? H.note('', '<b>Telefonunu ve kurtarma kodlarını birlikte kaybedersen:</b> Netlify’da <span class="url">' + e(d.resetVar) + '</span> ortam değişkenine yeni bir değer yazıp siteyi yeniden yayınla. Bir sonraki girişinde doğrulayıcıyı baştan kurarsın. Ekip üyelerininkini Ekip ekranından sıfırlarsın.') : H.note('', 'Telefonunu ve kurtarma kodlarını birlikte kaybedersen HQ sahibine yaz: Ekip ekranından doğrulayıcını sıfırlar, bir sonraki girişinde yeniden kurarsın.')) });
    var body = dr.querySelector('.body');
    // sign-in with a fingerprint: a current code, then the device asks for the finger and hands back its public key
    var pf = body.querySelector('#g-pkf'); if (pf) pf.onsubmit = async function (x) {
      x.preventDefault(); var b = pf.querySelector('button'), mm = body.querySelector('#g-pkf-m'), inp = pf.querySelector('input'); mm.textContent = ''; H.busy(b, 1, 'Cihaz bekleniyor…');
      try {
        var o = (await H.api('me/passkey/options', 'POST', { code: inp.value })).publicKey;
        o.challenge = bytes(o.challenge); o.user.id = bytes(o.user.id); o.excludeCredentials = (o.excludeCredentials || []).map(function (c) { return { type: c.type, id: bytes(c.id) }; });
        var c; try { c = await navigator.credentials.create({ publicKey: o }); }
        catch (err) { throw new Error(err && err.name === 'InvalidStateError' ? 'Bu cihaz zaten ekli.' : 'Parmak izi alınmadı ya da iptal edildi. Yeni bir kod yazıp tekrar deneyin.'); }
        await H.api('me/passkey', 'POST', { name: deviceName(), clientDataJSON: b64(c.response.clientDataJSON), attestationObject: b64(c.response.attestationObject) });
        remember(1); H.closeLayer(); await H.security(); H.toast('Bu cihaz eklendi: bundan sonra HQ’ya parmak izinle girersin', 'ok');
      } catch (err) { mm.textContent = err.message; H.busy(b, 0); inp.value = ''; inp.focus(); }
    };
    body.querySelectorAll('[data-pk-del]').forEach(function (b) { b.onclick = async function () {
      var id = b.getAttribute('data-pk-del'), nm = b.getAttribute('data-pk-name');
      if (await H.modal({ title: nm + ' kaldırılsın mı?', text: 'Bu cihazdan parmak iziyle giriş kapanır; şifre ve doğrulama koduyla girmeye devam edersin. Cihazı istediğin zaman yeniden eklersin.', ok: 'Kaldır', danger: 1 })) {
        try { var r = await H.api('me/passkey/' + encodeURIComponent(id), 'DELETE'); if (!r.passkeys.length) remember(0); H.toast('Cihaz kaldırıldı', 'ok'); } catch (err) { H.toast(err.message, 'bad'); }
      }
      H.security();
    }; });
    // new recovery codes
    var rf = body.querySelector('#g-rcf'); if (rf) rf.onsubmit = async function (x) {
      x.preventDefault(); var b = rf.querySelector('button'), mm = body.querySelector('#g-rcf-m'); mm.textContent = ''; H.busy(b, 1, 'Oluşturuluyor…');
      try {
        var r = await H.api('me/recovery', 'POST', { code: rf.querySelector('input').value }), box = codesBox(r.recovery);
        rf.remove(); mm.remove(); body.querySelector('#g-rco').innerHTML = H.note('ok', 'Yeni kodlar hazır; eskiler artık çalışmaz. Bunları şimdi kaydedin: bir daha gösterilmez.') + '<div style="margin-top:12px">' + box.html + '</div>';
        body.querySelector('#g-dl').onclick = function () { download(box.text); };
      } catch (err) { mm.textContent = err.message; H.busy(b, 0); rf.querySelector('input').value = ''; }
    };
    // move to a new phone: current code → new QR → the new phone's code
    var mf = body.querySelector('#g-mvf'); if (mf) mf.onsubmit = async function (x) {
      x.preventDefault(); var b = mf.querySelector('button'), mm = body.querySelector('#g-mvf-m'); mm.textContent = ''; H.busy(b, 1, 'Kontrol ediliyor…');
      try {
        var r = await H.api('me/authenticator', 'POST', { code: mf.querySelector('input').value }), out = body.querySelector('#g-mvo');
        mf.remove(); mm.remove();
        out.innerHTML = '<div class="g-qr"><img src="' + e(r.qr) + '" alt="Yeni telefon için QR kod" width="200" height="200"><div class="stack" style="gap:8px;min-width:0"><p class="small">Yeni telefondaki doğrulayıcı uygulamayla bu QR’ı okut. Okutamıyorsan anahtarı elle gir:</p><span class="url" style="word-break:break-all">' + e(r.key) + '</span><button class="btn sm" type="button" data-copy="' + e(r.key.replace(/\s/g, '')) + '" data-copied="Anahtar kopyalandı">' + H.ico('copy') + 'Anahtarı kopyala</button></div></div>' + codeForm('g-nf', 'Yeni telefondaki kod', 'Doğrula ve taşı');
        var nf = out.querySelector('#g-nf'); nf.querySelector('input').focus();
        nf.onsubmit = async function (y) {
          y.preventDefault(); var b2 = nf.querySelector('button'), m2 = out.querySelector('#g-nf-m'); m2.textContent = ''; H.busy(b2, 1, 'Doğrulanıyor…');
          try { await H.api('me/authenticator/confirm', 'POST', { ticket: r.ticket, code: nf.querySelector('input').value }); H.closeLayer(); H.toast('Doğrulayıcı yeni telefona taşındı; eski telefondaki kod artık çalışmaz', 'ok'); }
          catch (err) { m2.textContent = err.message; H.busy(b2, 0); nf.querySelector('input').value = ''; if (err.data && err.data.restart) { H.closeLayer(); H.security(); } }
        };
      } catch (err) { mm.textContent = err.message; H.busy(b, 0); mf.querySelector('input').value = ''; }
    };
    body.querySelector('#g-out').onclick = async function () {
      if (!(await H.modal({ title: 'Diğer oturumlar kapatılsın mı?', text: 'Bu cihaz dışında HQ’nun açık olduğu her tarayıcı hemen çıkış yapar. Oralardan yeniden şifre ve doğrulama koduyla girilir.', ok: 'Oturumları kapat', danger: 1 }))) { H.security(); return; }
      try { await H.api('me/signout-others', 'POST', {}); H.toast('Diğer cihazlardaki oturumlar kapatıldı', 'ok'); } catch (err) { H.toast(err.message, 'bad'); }
    };
  };
})();
