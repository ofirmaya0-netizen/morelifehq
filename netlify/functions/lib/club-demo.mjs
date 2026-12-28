// A member to look around with, on a preview deploy only (its data is apart from the live site's): /api/public/club/demo
// opens the club there, makes sample nights and one sample member, and leads to their page. Production never answers it.
import { id, token } from './auth.mjs';
import { istToday, now } from './util.mjs';
import { eventInput } from './model.mjs';
const add = (n) => new Date(Date.parse(istToday()) + n * 864e5).toISOString().slice(0, 10);
export async function clubDemo(s, set) {
  await s.set('settings/club', { ...set, enabled: true, desk: { ...set.desk, on: true } });
  if (!(await s.get('settings/clubDemo'))) {
    for (const [title, n, venue, city, area, quota, visibility, description] of [['Örnek Gece', 12, 'Arnavutköy', 'Istanbul', 'ist/Arnavutköy', 40, 'private', 'Örnek etkinlik. Uzun bir gece, kısa bir liste.'], ['Örnek Akşam', 26, 'Karaköy', 'Istanbul', 'ist/Karaköy', 25, 'private', 'Örnek etkinlik. Güneş batarken başlar.'], ['Örnek Gün Batımı', 48, 'Türkbükü', 'Bodrum', 'bod/Türkbükü', 30, 'private', 'Örnek etkinlik. Denizin kenarında, yalınayak.']]) {
      const e = { ...eventInput({ title, date: add(n), time: '22:00', doors: '21:30', venue, city, description, visibility }, { visibility }).event, id: id(), status: 'published', slug: 'ornek-' + token(6).toLowerCase().replace(/[^a-z0-9]/g, 'x'), inviteToken: token(24), createdAt: now(), updatedAt: now(), publishedAt: now() };
      e.live = { ...e, live: undefined }; await s.set('events/' + e.id, e); await s.set('clubEvent/' + e.id, { on: true, quota, note: '', area });
    }
    await s.set('settings/clubDemo', { at: now() });
  }
  const t = token(24), mid = id(), card = token(18), no = 7;
  await s.set('clubMember/' + mid, { id: mid, name: 'Örnek Üye', firstName: 'Örnek', email: '', phone: '', birthDate: '1994-05-05', status: 'approved', lang: 'tr', token: t, card, no, founding: true, periods: [{ from: istToday(), to: add(364), plan: 'm12', orderId: 'demo', entries: 6, paid: 0, at: now() }], entries: [], at: now(), updatedAt: now(), about: { line: 'Geç başlar, erken bitirmez.', city: 'Arnavutköy', music: 'House, disko', drink: 'Mezcal', table: 'Pencere kenarı, dört kişilik' }, saved: ['mikla', 'arkestra', 'bebek-balikci', 'arkaoda', 'kahve-6', 'the-bebek-hotel', 'limon-gumusluk-bodrum'] });
  await s.set('clubTok/' + t, { id: mid }); await s.set('passes/' + card, { club: mid });
  const at = (m) => new Date(Date.now() - m * 60000).toISOString(), say = (m, by, who, text) => s.set('clubChat/' + mid + '/' + at(m) + '~' + id(), { by, who, text, at: at(m) }), r1 = id(), r2 = id();
  const req = (r) => s.set('clubReq/' + mid + '/' + r.id, { memberId: mid, note: '', options: [], at: at(90), updatedAt: at(30), ...r });
  await req({ id: r1, kind: 'table', place: 'arkestra', placeName: 'Arkestra', date: add(5), time: '20:30', party: 2, status: 'options', options: [{ id: 'a', title: '20:00, pencere kenarı', detail: 'Salonun sessiz tarafı.', price: '' }, { id: 'b', title: '21:30, bar', detail: 'Müzik daha yüksek.', price: '' }] });
  await req({ id: r2, kind: 'boat', place: '', placeName: 'Boğaz’da tekne', date: add(9), time: '18:00', party: 6, status: 'confirmed', detail: 'Bebek iskelesinden kalkış. Kaptan seni kıyıda bekler.' });
  await say(90, 'me', 'Örnek Üye', 'Cumartesi iki kişiyiz, sakin bir masa olsun.'); await say(62, 'hq', set.desk.name, 'Arkestra’ya soruyorum, birazdan buradayım.'); await say(31, 'hq', set.desk.name, 'İki seçenek var. Hangisi?');
  await s.set('clubDesk/' + mid, { memberId: mid, lastAt: at(31), lastText: 'İki seçenek var. Hangisi?', lastBy: 'hq', hqAt: at(31), meAt: at(90), mailAt: '' });
  return '/member?t=' + t;
}
