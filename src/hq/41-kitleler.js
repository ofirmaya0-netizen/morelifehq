/* CRM · Kitleler: saved segments worked out from the CRM by rules */
(function () {
  var H = HQ, e = H.esc;
  var REACH = { any: 'Herkes', phone: 'Telefonu olanlar', email: 'E-postası olanlar', both: 'Telefonu ve e-postası olanlar' };
  var STATE = { applied: 'başvuranlar', approved: 'onaylananlar', attended: 'katılanlar', noshow: 'onaylanıp gelmeyenler', none: 'başvurmayanlar' };
  function blank() { return { tags: [], tagMode: 'any', exclude: [], cities: [], gender: '', source: '', reach: 'any', eventId: '', eventState: 'applied', union: [] }; }
  var AUD = [];
  function summary(r, evs) {
    var out = [], ev = evs.filter(function (x) { return x.id === r.eventId; })[0];
    if (r.union && r.union.length) out.push('Birleşim: ' + r.union.map(function (i) { var a = AUD.filter(function (x) { return x.id === i; })[0]; return a ? a.name : 'silinmiş kitle'; }).join(' + '));
    if (r.tags.length) out.push('Etiket: ' + r.tags.join(r.tagMode === 'all' ? ' ve ' : ' veya '));
    if (r.exclude.length) out.push('Hariç: ' + r.exclude.join(', '));
    if (r.cities && r.cities.length) out.push('Şehir: ' + r.cities.join(' veya '));
    if (r.gender) out.push({ kadin: 'Kadınlar', erkek: 'Erkekler', diger: 'Cinsiyeti “diğer” olanlar' }[r.gender] || r.gender);
    if (r.source) out.push('Kaynak: ' + r.source);
    if (r.reach !== 'any') out.push(REACH[r.reach]);
    if (r.eventId) out.push((ev ? ev.title : 'Etkinlik') + ': ' + STATE[r.eventState]);
    return out.length ? out.join(' · ') : 'CRM’deki herkes';
  }
  // an uploaded list (made in an event's Mesajlar tab): the people come from the file, not from rules
  function about(a, evs) { var r = summary(a.rules, evs); return a.list ? 'Yüklenen liste' + (a.forEvent ? ' · yalnızca “' + (a.forEventTitle || 'silinmiş etkinlik') + '” için' : '') + (r === 'CRM’deki herkes' ? '' : ' · ' + r) : r; }
  function sizes(a) { return '<div class="astats"><span><b>' + a.count + '</b> kişi</span><span><b>' + a.phone + '</b> telefon</span><span><b>' + a.email + '</b> e-posta</span></div>'; }

  H.audiences = async function (main) {
    var d = await H.api('audiences'), O = d.options; AUD = d.audiences;
    main.innerHTML = H.head({ title: 'CRM', sub: 'Kitleler, CRM’deki kişileri kurallara göre gruplar. Kurala uyan yeni kişiler kitleye kendiliğinden girer.', acts: (d.audiences.length > 1 ? '<button class="btn" type="button" id="a-merge">Kitleleri birleştir</button>' : '') + '<button class="btn pri" type="button" id="a-new">' + H.ico('plus') + 'Kitle oluştur</button>' }) + H.crmTabs('kitleler') +
      (d.audiences.length ? '<div class="grid g2">' + d.audiences.map(function (a) {
        return '<button class="card aud" type="button" data-aud="' + a.id + '" style="text-align:left"><b style="font-size:17px">' + e(a.name) + '</b><p class="small mute" style="margin-top:6px">' + e(about(a, O.events)) + '</p>' + (a.note ? '<p class="small dim" style="margin-top:4px">' + e(a.note) + '</p>' : '') + sizes(a) + '</button>';
      }).join('') + '</div>' : H.empty('users', 'Henüz kitle yok.', d.total ? 'Etiket, kaynak ya da etkinlik katılımına göre ilk kitlenizi oluşturun.' : 'Önce CRM’e kişi ekleyin ya da CSV içe aktarın; kitleler o kişilerden oluşur.', '<button class="btn pri" type="button" id="a-new2" style="margin-top:14px">Kitle oluştur</button>'));
    main.onclick = function (ev) {
      if (ev.target.closest('#a-merge')) return edit(null, true);
      if (ev.target.closest('#a-new, #a-new2')) return edit(null);
      var c = ev.target.closest('[data-aud]'); if (c) open(c.getAttribute('data-aud'));
    };

    async function open(id) {
      var x = await H.api('audiences/' + id).catch(function (err) { H.toast(err.message, 'bad'); return null; }); if (!x) return;
      var a = x.audience, m = x.members;
      var dr = H.drawer({ title: a.name, body: '<p class="mute">' + e(about(a, O.events)) + '</p>' + (a.note ? '<p class="small dim" style="margin-top:6px">' + e(a.note) + '</p>' : '') + '<div style="margin:0 0 16px">' + sizes(a) + '</div>' +
        (m.length ? '<div class="card flat"><div class="scroll" style="max-height:52vh;overflow-y:auto"><table><thead><tr><th>Kişi</th><th>İletişim</th><th>Etiketler</th></tr></thead><tbody>' + m.slice(0, 300).map(function (c) { return '<tr data-nav="view=crm&kisi=' + c.id + '" style="cursor:pointer"><td><b>' + e(c.name) + '</b></td><td class="small mute">' + [c.email, c.phone].filter(Boolean).map(e).join('<br>') + '</td><td>' + c.tags.map(function (t) { return '<span class="pill plain">' + e(t) + '</span>'; }).join(' ') + '</td></tr>'; }).join('') + '</tbody></table></div></div>' + (m.length > 300 ? '<p class="small dim" style="margin-top:8px">İlk 300 kişi gösteriliyor; tamamı CSV’de.</p>' : '') : H.note('info', a.list ? 'Bu listede henüz kişi yok.' : 'Şu an bu kurallara uyan kişi yok.')),
        foot: '<button class="btn bad" type="button" id="a-del">Sil</button><span style="flex:1"></span><button class="btn" type="button" id="a-inv">Davet gönder</button><button class="btn" type="button" id="a-edit">Düzenle</button><a class="btn pri" href="/api/hq/audiences/' + a.id + '.csv">' + H.ico('down') + 'CSV dışa aktar</a>' });
      dr.querySelector('#a-edit').onclick = function () { edit(a); };
      dr.querySelector('#a-inv').onclick = async function () {
        if (a.forEvent) { H.go('view=etkinlik&id=' + a.forEvent + '&tab=mesajlar&kitle=' + id); return; } // a list uploaded for one event goes to that event
        var up = O.events.filter(function (x) { return !x.date || x.date >= H.today(); });
        if (!up.length) { H.toast('Yaklaşan etkinlik yok. Önce etkinliği oluşturun.', 'bad'); return; }
        var pick = up[0].id, asked = H.modal({ title: 'Hangi etkinliğe davet?', body: '<div class="f"><label for="inv-ev">Etkinlik</label><select id="inv-ev">' + up.map(function (x) { return '<option value="' + x.id + '">' + e(x.title) + (x.date ? ' · ' + H.fmtDate(x.date) : '') + '</option>'; }).join('') + '</select></div><p class="small mute" style="margin-top:10px">Etkinliğin “Davet → Gönderim ve takip” bölümü açılır; gönderimden önce kimlere gideceğini görürsünüz.</p>', ok: 'Devam' });
        document.getElementById('inv-ev').onchange = function () { pick = this.value; };
        if (await asked) H.go('view=etkinlik&id=' + pick + '&tab=mesajlar&kitle=' + id); else open(id);
      };

      dr.querySelector('#a-del').onclick = async function () {
        if (!(await H.modal({ title: 'Kitle silinsin mi?', text: '“' + a.name + '” kitlesi silinir. Kişiler CRM’de kalır.', ok: 'Kitleyi sil', danger: 1 }))) return open(id);
        try { await H.api('audiences/' + id, 'DELETE'); H.toast('Kitle silindi', 'ok'); H.render(); } catch (err) { H.toast(err.message, 'bad'); }
      };
    }

    function edit(a, merge) {
      var r = a ? a.rules : blank(), F = H.field, others = AUD.filter(function (x) { return !a || x.id !== a.id; }), showUnion = merge || (r.union && r.union.length);
      function chips(name, on) { return O.tags.length ? '<div class="chips">' + O.tags.map(function (t) { return '<label><input type="checkbox" data-chip="' + name + '" value="' + e(t.name) + '"' + (on.indexOf(t.name) > -1 ? ' checked' : '') + '><span>' + e(t.name) + ' <i>' + t.count + '</i></span></label>'; }).join('') + '</div>' : '<p class="small mute">CRM’de henüz etiket yok.</p>'; }
      var dr = H.drawer({ title: a ? 'Kitleyi düzenle' : merge ? 'Kitleleri birleştir' : 'Kitle oluştur', body: (a && a.list ? H.note('info', 'Bu kitle yüklenen listeden oluşur (' + a.uploaded + ' kişi). Aşağıda seçeceğiniz kurallar listenin üzerine ayrıca uygulanır; kişi eklemek için etkinliğin “Davet → Gönderim ve takip” bölümünden aynı kitleye yeni bir dosya yükleyin.') + '<div style="height:14px"></div>' : '') + '<form class="form" id="af">' +
        F({ name: 'name', label: 'Kitle adı', value: a && a.name, required: 1, max: 80, ph: 'Örn. Bodrum VIP', full: 1 }) +
        (showUnion && others.length ? '<div class="f full"><label>Şu kitlelerin birleşimi</label><div class="chips">' + others.map(function (x) { return '<label><input type="checkbox" data-chip="union" value="' + x.id + '"' + ((r.union || []).indexOf(x.id) > -1 ? ' checked' : '') + '><span>' + e(x.name) + ' <i>' + x.count + '</i></span></label>'; }).join('') + '</div><p class="small mute" style="margin-top:8px">Seçilen kitlelerin herhangi birinde olan herkes bu kitleye girer; aynı kişi bir kez sayılır. Aşağıdaki kurallar birleşimin üzerine ayrıca uygulanır.</p></div>' : '') +
        '<div class="f full"><label>Şu etiketlere sahip olanlar</label>' + chips('tags', r.tags) + '</div>' +
        F({ name: 'tagMode', label: 'Etiket eşleşmesi', type: 'select', value: r.tagMode, options: [['any', 'Seçilenlerden herhangi biri'], ['all', 'Seçilenlerin hepsi']] }) +
        F({ name: 'reach', label: 'Ulaşılabilirlik', type: 'select', value: r.reach, options: Object.keys(REACH).map(function (k) { return [k, REACH[k]]; }) }) +
        '<div class="f full"><label>Şu etiketlere sahip olanları çıkar</label>' + chips('exclude', r.exclude) + '</div>' +
        '<div class="f full"><label>Şehir</label>' + ((O.cities || []).length ? '<div class="chips">' + O.cities.map(function (t) { return '<label><input type="checkbox" data-chip="cities" value="' + e(t.name) + '"' + ((r.cities || []).indexOf(t.name) > -1 ? ' checked' : '') + '><span>' + e(t.name) + ' <i>' + t.count + '</i></span></label>'; }).join('') + '</div><p class="small mute" style="margin-top:8px">Seçmezseniz her şehirden kişi girer; birkaç şehir seçerseniz herhangi birinde olanlar girer.</p>' : '<p class="small mute">CRM’de şehri kayıtlı kişi yok.</p>') + '</div>' +
        F({ name: 'gender', label: 'Cinsiyet', type: 'select', value: r.gender || '', options: [['', 'Hepsi'], ['kadin', 'Kadınlar'], ['erkek', 'Erkekler'], ['diger', 'Diğer']] }) +
        F({ name: 'source', label: 'Kaynak', type: 'select', value: r.source, options: [['', 'Tüm kaynaklar']].concat(O.sources.map(function (x) { return [x.name, x.name + ' (' + x.count + ')']; })), full: 1 }) +
        F({ name: 'eventId', label: 'Etkinlik', type: 'select', value: r.eventId, options: [['', 'Etkinliğe bakma']].concat(O.events.map(function (x) { return [x.id, x.title + (x.date ? ' · ' + H.fmtDate(x.date) : '')]; })) }) +
        F({ name: 'eventState', label: 'Etkinlikteki durumu', type: 'select', value: r.eventState, options: Object.keys(STATE).map(function (k) { return [k, STATE[k][0].toLocaleUpperCase('tr') + STATE[k].slice(1)]; }) }) +
        F({ name: 'note', label: 'Not', value: a && a.note, max: 300, ph: 'Bu kitle ne için? (isteğe bağlı)', full: 1 }) +
        '<p class="msg bad full" id="af-msg" role="alert"></p></form><div class="card" id="a-live" style="margin-top:16px" aria-live="polite"></div>',
        foot: '<button class="btn ghost" type="button" id="af-x">Vazgeç</button><button class="btn pri" type="submit" form="af">' + (a ? 'Kaydet' : 'Kitleyi oluştur') + '</button>' });
      var form = dr.querySelector('#af'), live = dr.querySelector('#a-live'), timer, seq = 0;
      function rules() { var v = H.vals(form), pick = function (n) { return [].map.call(form.querySelectorAll('[data-chip=' + n + ']:checked'), function (x) { return x.value; }); }; return { tags: pick('tags'), tagMode: v.tagMode, exclude: pick('exclude'), cities: pick('cities'), gender: v.gender, source: v.source, reach: v.reach, eventId: v.eventId, eventState: v.eventState, union: showUnion ? pick('union') : [] }; }
      async function count() {
        var n = ++seq; form.eventState.disabled = !form.eventId.value;
        try { var p = await H.api('audiences/preview', 'POST', { rules: rules(), id: a ? a.id : '' }); if (n !== seq) return;
          live.innerHTML = '<p class="eye">Bu kurallara uyan</p>' + sizes(p) + '' + (p.sample.length ? '<p class="small mute" style="margin-top:8px">' + p.sample.map(e).join(', ') + (p.count > p.sample.length ? ' ve ' + (p.count - p.sample.length) + ' kişi daha' : '') + '</p>' : '<p class="small mute" style="margin-top:8px">Bu kurallara uyan kişi yok. Kitleyi yine de kaydedebilirsiniz; uyan kişiler eklendikçe dolar.</p>');
        } catch (err) { if (n === seq) live.innerHTML = '<p class="small" style="color:var(--bad)">' + e(err.message) + '</p>'; }
      }
      form.onchange = function (ev) { if (ev.target.name !== 'name' && ev.target.name !== 'note') { clearTimeout(timer); timer = setTimeout(count, 150); } };
      count();
      dr.querySelector('#af-x').onclick = function () { H.closeLayer(); if (a) open(a.id); };
      form.onsubmit = async function (ev) {
        ev.preventDefault(); var btn = dr.querySelector('button[type=submit]'), v = H.vals(form);
        if (merge && rules().union.length < 2) { dr.querySelector('#af-msg').textContent = 'Birleştirmek için en az iki kitle seçin.'; return; }
        H.busy(btn, 1);
        try { await H.api(a ? 'audiences/' + a.id : 'audiences', a ? 'PUT' : 'POST', { name: v.name, note: v.note, rules: rules() }); H.closeLayer(); H.toast(a ? 'Kitle güncellendi' : 'Kitle oluşturuldu', 'ok'); H.render(); }
        catch (err) { dr.querySelector('#af-msg').textContent = err.message; H.busy(btn, 0); }
      };
    }
  };
})();
