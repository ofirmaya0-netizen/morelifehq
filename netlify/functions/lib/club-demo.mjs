// A member to look around with, on a preview deploy only (its data is apart from the live site's): /api/public/club/demo
// opens the club there, makes sample nights and one sample member, and leads to their page. Production never answers it.
import { id, token } from './auth.mjs';
import { istToday, now } from './util.mjs';
import { eventInput } from './model.mjs';
const add = (n) => new Date(Date.parse(istToday()) + n * 864e5).toISOString().slice(0, 10);
export async function clubDemo(s, set) {
  await s.set('settings/club', { ...set, enabled: true, desk: { ...set.desk, on: true } });
  if (((await s.get('settings/clubDemo')) || {}).v !== 3) {
    for (const k of await s.list('clubEvent/')) { const x = await s.get(k); if (x && x.area) await s.del(k); } const eids = [];
    for (const [title, n, venue, city, area, quota, visibility, description] of [['Örnek Gece', 12, 'Arnavutköy', 'Istanbul', 'ist/Arnavutköy', 40, 'private', 'Örnek etkinlik. Uzun bir gece, kısa bir liste.'], ['Örnek Akşam', 26, 'Karaköy', 'Istanbul', 'ist/Karaköy', 25, 'private', 'Örnek etkinlik. Güneş batarken başlar.'], ['Örnek Gün Batımı', 48, 'Türkbükü', 'Bodrum', 'bod/Türkbükü', 30, 'private', 'Örnek etkinlik. Denizin kenarında, yalınayak.']]) {
      const e = { ...eventInput({ title, date: add(n), time: '22:00', doors: '21:30', venue, city, description, visibility, artist: 'Örnek Sanatçı', support: 'İkinci İsim, Üçüncü İsim', endTime: '04:00', dressCode: 'Siyah ve rahat' }, { visibility }).event, id: id(), status: 'published', slug: 'ornek-' + token(6).toLowerCase().replace(/[^a-z0-9]/g, 'x'), inviteToken: token(24), createdAt: now(), updatedAt: now(), publishedAt: now() };
      e.live = { ...e, live: undefined }; await s.set('events/' + e.id, e); await s.set('clubEvent/' + e.id, { on: true, quota, note: '', area, guests: true, perk: 'Ayrı giriş ve ilk içki bizden', program: '22:00 Üçüncü İsim\n23:30 İkinci İsim\n01:00 Örnek Sanatçı' }); eids.push([e.id, e.date]);
    }
    const crowd = [['Ada', 'Örnek', 'İlk gelen, son çıkan.'], ['Mert', 'Örnek', 'Plak toplar.'], ['Lara', 'Örnek', ''], ['Can', 'Örnek', 'Hep önde.'], ['Derin', 'Örnek', ''], ['Ege', 'Örnek', '']];
    for (const [k, [firstName, lastName, line]] of crowd.entries()) {
      const mid = id(), es = eids.filter((_, n) => (k + n) % 3 !== 2), entries = []; for (const [eid, day] of es) { const rid = id(); await s.set('rsvps/' + eid + '/' + rid, { id: rid, eventId: eid, name: firstName + ' ' + lastName, firstName, lastName, email: '', phone: '', status: 'approved', via: 'club', guests: 1, note: '', createdAt: now(), passToken: '', checkedInAt: '' }); await s.set('clubSlot/' + eid + '/' + (k + 1), { rsvpId: rid, at: 0 }); entries.push({ eventId: eid, rsvpId: rid, orderId: 'demo', day }); }
      await s.set('clubMember/' + mid, { id: mid, name: firstName + ' ' + lastName, firstName, lastName, email: '', phone: '', birthDate: '1995-01-01', status: 'approved', lang: 'tr', token: token(24), card: '', no: 10 + k, founding: true, periods: [{ from: istToday(), to: add(364), plan: 'm12', orderId: 'demo', entries: 6, paid: 0 }], entries, at: now(), updatedAt: now(), about: { line }, seen: k < 5 });
    }
    await s.set('settings/clubDemo', { at: now(), v: 3 });
    for (const [place, n, times, spend, count] of [['mikla', 1, ['19:30', '21:00'], 4500, 2], ['arkestra', 1, ['20:00', '21:30', '22:00'], 5000, 1], ['bebek-balikci', 1, ['20:30'], 3000, 2], ['araka', 2, ['19:00', '20:30'], 4000, 1], ['octo', 2, ['21:00'], 3500, 2], ['neolokal', 4, ['19:30', '20:30'], 4500, 1], ['limon-gumusluk-bodrum', 6, ['19:00', '20:00'], 0, 3]]) for (const time of times) { const tid = id(); await s.set('clubTable/' + tid, { id: tid, place, date: add(n), time, min: 2, max: 4, count, spend, cutoff: 6, note: 'Örnek masa. Rezervasyon adı: More Life', at: now(), by: 'örnek' }); }
  }
  const t = token(24), mid = id(), card = token(18), no = 7;
  await s.set('clubMember/' + mid, { id: mid, name: 'Örnek Üye', firstName: 'Örnek', lastName: 'Üye', gender: 'female', seen: true, email: 'ornek-' + mid.toLowerCase().replace(/[^a-z0-9]/g, '') + '@example.com', phone: '', birthDate: '1994-05-05', status: 'approved', lang: 'tr', token: t, card, no, founding: true, periods: [{ from: istToday(), to: add(364), plan: 'm12', orderId: 'demo', entries: 6, paid: 0, at: now() }], entries: [], at: now(), updatedAt: now(), about: { line: 'Geç başlar, erken bitirmez.', city: 'Arnavutköy', music: 'House, disko', drink: 'Mezcal', table: 'Pencere kenarı, dört kişilik' }, saved: ['mikla', 'arkestra', 'bebek-balikci', 'arkaoda', 'kahve-6', 'the-bebek-hotel', 'limon-gumusluk-bodrum'] });
  await s.set('clubTok/' + t, { id: mid }); await s.set('passes/' + card, { club: mid });
  const at = (m) => new Date(Date.now() - m * 60000).toISOString(), say = (m, by, who, text) => s.set('clubChat/' + mid + '/' + at(m) + '~' + id(), { by, who, text, at: at(m) }), r1 = id(), r2 = id();
  const req = (r) => s.set('clubReq/' + mid + '/' + r.id, { memberId: mid, note: '', options: [], at: at(90), updatedAt: at(30), ...r });
  await req({ id: r1, kind: 'table', place: 'arkestra', placeName: 'Arkestra', date: add(5), time: '20:30', party: 2, status: 'options', options: [{ id: 'a', title: '20:00, pencere kenarı', detail: 'Salonun sessiz tarafı.', price: '' }, { id: 'b', title: '21:30, bar', detail: 'Müzik daha yüksek.', price: '' }] });
  await req({ id: r2, kind: 'boat', place: '', placeName: 'Boğaz’da tekne', date: add(9), time: '18:00', party: 6, status: 'confirmed', detail: 'Bebek iskelesinden kalkış. Kaptan seni kıyıda bekler.' });
  await say(90, 'me', 'Örnek Üye', 'Cumartesi iki kişiyiz, sakin bir masa olsun.'); await say(62, 'hq', set.desk.name, 'Arkestra’ya soruyorum, birazdan buradayım.'); await say(31, 'hq', set.desk.name, 'İki seçenek var. Hangisi?');
  await s.set('clubDesk/' + mid, { memberId: mid, lastAt: at(31), lastText: 'İki seçenek var. Hangisi?', lastBy: 'hq', hqAt: at(31), meAt: at(90), mailAt: '' });
  return '/member?t=' + t;
}
