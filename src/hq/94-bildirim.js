/* Uygulama ve bildirimler: HQ’yu telefona kurmak, bu cihazda bildirimleri açmak, neyin haber verileceği (push.mjs, /hq-sw.js) */
(function () {
  var H = HQ, e = H.esc;
  var ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android = /Android/.test(ua);
  var hasSw = 'serviceWorker' in navigator;
  function standalone() { try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (x) { return false; } }
  // on an iPhone notifications exist only inside the app on the home screen, never in a Safari tab
  var canPush = hasSw && 'PushManager' in window && 'Notification' in window && !(ios && !standalone());
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (x) {} return null; }
  function b64(buf) { var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function bytes(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); var r = atob(s), a = new Uint8Array(r.length); for (var i = 0; i < a.length; i++) a[i] = r.charCodeAt(i); return a; }
  function deviceName() {
    var d = /iPhone/.test(ua) ? 'iPhone' : ios ? 'iPad' : android ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Cihaz';
    var b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
    return d + (standalone() ? ' · uygulama' : b ? ' · ' + b : '');
  }

  // Android and desktop Chrome offer the install themselves; the offer is kept for the button
  var installEvt = null;
  window.addEventListener('beforeinstallprompt', function (x) { x.preventDefault(); installEvt = x; });
  window.addEventListener('appinstalled', function () { installEvt = null; ls('hq_app_nudge', '1'); hideNudge(); });

  // the worker that shows notifications; registered once, quietly
  var regP = null;
  function worker() {
    if (!hasSw) return Promise.resolve(null);
    if (!regP) regP = navigator.serviceWorker.register('/hq-sw.js', { scope: '/hq' }).then(function () { return navigator.serviceWorker.ready; }).catch(function () { regP = null; return null; });
    return regP;
  }
  async function current() { var r = canPush ? await worker() : null; return r ? r.pushManager.getSubscription() : null; }
  function send(sub) { var j = sub.toJSON(); return H.api('me/push', 'POST', { subscription: { endpoint: j.endpoint, keys: j.keys }, name: deviceName() }); }

  // Switches notifications on for this device. Called from a tap: the phone asks its own "allow?" question only then.
  async function enable() {
    if (!canPush) throw new Error(ios && !standalone() ? 'iPhone’da bildirimler yalnızca ana ekrana eklenen uygulamada açılır. Önce HQ’yu ana ekrana ekleyin.' : 'Bu tarayıcı bildirimleri desteklemiyor.');
    var perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Bildirimlere bu cihazda izin verilmemiş. Cihazın bildirim ayarlarından HQ’ya izin verip tekrar deneyin.' : 'Bildirim izni verilmedi.');
    var r = await worker(); if (!r) throw new Error('Uygulama hazırlanamadı. Sayfayı yenileyip tekrar deneyin.');
    var st = await H.api('me/push'), sub = await r.pushManager.getSubscription();
    // a subscription made for another key (an older install) cannot be used: it is replaced
    if (sub && sub.options && sub.options.applicationServerKey && b64(sub.options.applicationServerKey) !== st.key) { await sub.unsubscribe(); sub = null; }
    if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(st.key) });
    var res = await send(sub); ls('hq_push', res.id); ls('hq_app_nudge', '1'); hideNudge();
    return res;
  }
  async function disable() {
    var id = ls('hq_push'), sub = await current(); ls('hq_push', '');
    if (sub) { try { await sub.unsubscribe(); } catch (x) {} }
    return id ? H.api('me/push/' + encodeURIComponent(id), 'DELETE') : H.api('me/push');
  }
  // On opening HQ: a device that has notifications on tells the server its address again (the push service may have
  // changed it, or someone else may have been signed in here since). Never asks for permission by itself.
  async function sync() {
    if (!canPush || !ls('hq_push') || Notification.permission !== 'granted') return;
    try {
      var r = await worker(), sub = r && await r.pushManager.getSubscription();
      if (!sub) { var st = await H.api('me/push'); sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(st.key) }); }
      var res = await send(sub); ls('hq_push', res.id);
    } catch (x) {}
  }
  // "Çıkış": this device stops receiving until someone signs in on it again (the session running out does not stop it)
  H.pushOff = async function () { var id = ls('hq_push'); if (id) { try { await H.api('me/push/' + encodeURIComponent(id), 'DELETE'); } catch (x) {} } };

  /* the sheet */
  function installCard() {
    var on = standalone(), steps;
    if (on) steps = '<p class="mute small" style="margin-top:8px">HQ bu cihazda uygulama olarak açık.</p>';
    else if (ios) steps = '<ol class="nsteps"><li>Bu sayfayı <b>Safari</b>’de aç.</li><li>Alttaki <b>Paylaş</b> düğmesine dokun.</li><li><b>Ana Ekrana Ekle</b>’yi seç, “Ekle”ye dokun.</li><li>HQ’yu ana ekrandaki simgesinden aç ve aşağıdan bildirimleri aç.</li></ol>';
    else if (installEvt) steps = '<p class="mute small" style="margin-top:8px">Tek dokunuşla ana ekrana eklenir; adres çubuğu olmadan, uygulama gibi açılır.</p><button class="btn pri" type="button" id="n-inst" style="margin-top:12px">' + H.ico('down') + 'Bu cihaza kur</button>';
    else if (android) steps = '<ol class="nsteps"><li>Bu sayfayı <b>Chrome</b>’da aç.</li><li>Sağ üstteki <b>⋮</b> menüsüne dokun.</li><li><b>Uygulamayı yükle</b> (ya da “Ana ekrana ekle”) seçeneğini seç.</li></ol>';
    else steps = '<p class="mute small" style="margin-top:8px">Telefonda: bu adresi telefonunun tarayıcısında aç (iPhone’da Safari, Android’de Chrome) ve bu ekrana gel. Bilgisayarda: Chrome ya da Edge’in adres çubuğundaki “Yükle” simgesi.</p>';
    return '<div class="card" style="margin-bottom:14px"><div class="row between" style="gap:10px"><h2 class="h2">Telefona kur</h2>' + (on ? H.pill('ok', 'Kurulu') : H.pill('', 'Tarayıcıda')) + '</div>' + steps + '</div>';
  }
  function devices(d, here) {
    return d.devices.length ? '<ul class="pkl">' + d.devices.map(function (x) { return '<li><span class="pk-i">' + H.ico('phone') + '</span><div class="pk-t"><b>' + e(x.name) + (x.id === here ? ' · bu cihaz' : '') + '</b><span class="mute small">Açıldı ' + H.fmtTime(x.createdAt) + '</span></div>' + (x.id === here ? '' : '<button class="btn sm" type="button" data-n-del="' + e(x.id) + '" data-n-name="' + e(x.name) + '">Kaldır</button>') + '</li>'; }).join('') + '</ul>' : '';
  }
  H.phone = async function () {
    var d; try { d = await H.api('me/push'); } catch (err) { H.toast(err.message, 'bad'); return; }
    var sub = null; try { sub = await current(); } catch (x) {}
    var here = sub && Notification.permission === 'granted' ? ls('hq_push') : '', on = !!here && d.devices.some(function (x) { return x.id === here; });
    if (!on) here = '';
    var blocked = canPush && Notification.permission === 'denied';
    var dr = H.drawer({ title: 'Uygulama ve bildirimler', body: installCard() +
      '<div class="card" style="margin-bottom:14px"><div class="row between" style="gap:10px"><h2 class="h2">Bu cihazda bildirimler</h2>' + (on ? H.pill('ok', 'Açık') : H.pill('', 'Kapalı')) + '</div>' +
        '<p class="mute small" style="margin-top:8px">HQ’da bir şey olduğunda telefonuna bildirim düşer; dokununca ilgili ekran açılır. Uygulama kapalıyken de gelir.</p>' +
        (!canPush ? '<div style="margin-top:12px">' + H.note('', ios ? 'iPhone’da bildirimler yalnızca ana ekrana eklenen uygulamada çalışır (iOS 16.4 ve üzeri). Önce yukarıdaki adımlarla HQ’yu kur, sonra uygulamadan bu ekrana gel.' : 'Bu tarayıcı bildirimleri desteklemiyor. Chrome, Edge ya da Safari’nin güncel sürümüyle aç.') + '</div>'
          : blocked ? '<div style="margin-top:12px">' + H.note('warn', 'Bu cihazda HQ bildirimlerine izin verilmemiş. Cihazın bildirim ayarlarından (telefonda Ayarlar → Bildirimler, bilgisayarda tarayıcının site ayarları) HQ’ya izin ver, sonra bu ekranı yeniden aç.') + '</div>'
          : '<div class="row" style="gap:8px;margin-top:12px;flex-wrap:wrap">' + (on ? '<button class="btn" type="button" id="n-test">' + H.ico('bell') + 'Deneme bildirimi gönder</button><button class="btn ghost" type="button" id="n-off">Bu cihazda kapat</button>' : '<button class="btn pri" type="button" id="n-on">' + H.ico('bell') + 'Bildirimleri aç</button>') + '</div>') +
        '<p class="msg" id="n-msg" role="alert" style="margin-top:10px"></p>' + devices(d, here) + '</div>' +
      '<div class="card" style="margin-bottom:14px"><h2 class="h2">Neler haber verilsin</h2><p class="mute small" style="margin-top:6px">Seçim size aittir ve bildirim açtığınız bütün cihazlarınızda geçerlidir.</p><div class="nkinds" id="n-kinds">' +
        d.kinds.map(function (k) { return '<label class="check"><input type="checkbox" value="' + e(k.id) + '"' + (k.on ? ' checked' : '') + '><span>' + e(k.label) + '<small>' + e(k.text) + '</small></span></label>'; }).join('') + '</div></div>' });
    var body = dr.querySelector('.body'), msg = body.querySelector('#n-msg'), q = function (s) { return body.querySelector(s); };
    var again = function () { H.closeLayer(); return H.phone(); };
    if (q('#n-inst')) q('#n-inst').onclick = async function () { if (!installEvt) return; installEvt.prompt(); try { await installEvt.userChoice; } catch (x) {} installEvt = null; again(); };
    if (q('#n-on')) q('#n-on').onclick = async function () { var b = this; msg.textContent = ''; H.busy(b, 1, 'İzin bekleniyor…'); try { await enable(); await again(); H.toast('Bildirimler bu cihazda açıldı', 'ok'); } catch (err) { msg.textContent = err.message; H.busy(b, 0); } };
    if (q('#n-off')) q('#n-off').onclick = async function () { var b = this; H.busy(b, 1, 'Kapatılıyor…'); try { await disable(); await again(); H.toast('Bu cihazda bildirimler kapandı', 'ok'); } catch (err) { msg.textContent = err.message; H.busy(b, 0); } };
    if (q('#n-test')) q('#n-test').onclick = async function () { var b = this; msg.textContent = ''; H.busy(b, 1, 'Gönderiliyor…'); try { await H.api('me/push/test', 'POST', {}); H.toast('Gönderildi: birkaç saniye içinde düşer', 'ok'); } catch (err) { msg.textContent = err.message; } H.busy(b, 0); };
    body.querySelectorAll('[data-n-del]').forEach(function (b) { b.onclick = async function () {
      if (await H.modal({ title: b.getAttribute('data-n-name') + ' kaldırılsın mı?', text: 'Bu cihaza artık bildirim gitmez. O cihazdan istediğiniz zaman yeniden açarsınız.', ok: 'Kaldır', danger: 1 })) { try { await H.api('me/push/' + encodeURIComponent(b.getAttribute('data-n-del')), 'DELETE'); H.toast('Cihaz kaldırıldı', 'ok'); } catch (err) { H.toast(err.message, 'bad'); } }
      H.phone();
    }; });
    q('#n-kinds').onchange = async function () {
      var off = []; this.querySelectorAll('input').forEach(function (i) { if (!i.checked) off.push(i.value); });
      try { await H.api('me/push/prefs', 'PUT', { off: off }); H.toast('Kaydedildi', 'ok'); } catch (err) { H.toast(err.message, 'bad'); }
    };
  };

  /* a single, quiet invitation on a phone that has not been set up yet */
  function hideNudge() { var n = document.getElementById('appnudge'); if (n) n.remove(); }
  function nudge() {
    var phone = false; try { phone = matchMedia('(pointer:coarse)').matches; } catch (x) {}
    if (!phone || ls('hq_app_nudge') || ls('hq_push') || document.getElementById('appnudge')) return;
    if (!standalone() && !ios && !android) return;
    var n = document.createElement('div'); n.id = 'appnudge'; n.className = 'appnudge';
    n.innerHTML = '<button type="button" class="appnudge-go">' + H.ico('bell') + '<span><b>' + (standalone() ? 'Bildirimleri aç' : 'HQ’yu telefona kur') + '</b><small>' + (standalone() ? 'Başvuru, satış ve mesajlar anında telefonuna düşsün' : 'Uygulama gibi açılır, bildirim gönderir') + '</small></span></button><button type="button" class="icon-btn" aria-label="Kapat">' + H.ico('x') + '</button>';
    n.querySelector('.appnudge-go').onclick = function () { hideNudge(); H.phone(); };
    n.querySelector('.icon-btn').onclick = function () { ls('hq_app_nudge', '1'); hideNudge(); };
    document.body.appendChild(n);
  }

  // a tapped notification while HQ is already open: the worker asks this window to go to the screen
  if (hasSw) navigator.serviceWorker.addEventListener('message', function (ev) {
    var m = ev.data || {};
    if (typeof m.hqGo === 'string' && /^\/hq(\?|$)/.test(m.hqGo)) { H.closeLayer(); H.go(m.hqGo.split('?')[1] || 'view=ozet'); }
    if (m.hqResubscribe) sync();
  });
  H.phoneStart = function () { worker().then(sync); setTimeout(nudge, 1200); };
})();
