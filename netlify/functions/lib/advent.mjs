// Advent calendar (/advent): 24 doors for December 2026, one opens each day (Istanbul time). What is behind a door leaves the
// server only once its day has come, so nobody reads a reveal early from the page source. A door marked draft is not ready:
// guests see it stay shut; someone signed in to HQ sees everything with ?preview=1.
import { json } from './util.mjs';

export const ADVENT_YEAR = 2026;
// label: the tab on the pop-up card · figure: the big line on it · title + body: the panel · link: optional button
export const DOORS = [
  { day: 1, label: 'Since', figure: '2023', title: 'More Life started in 2023.', body: 'Three years of nights. This calendar is a small thank-you for being at them.' },
  { day: 2, label: 'Bookings', figure: '50+', title: 'More than 50 bookings so far.', body: 'Every one of them is listed on morelife.events.', link: '/', linkLabel: 'See the archive' },
  { day: 3, label: 'Bodrum', figure: 'Lucca', title: 'Summer lives at Lucca Beach.', body: 'More Life is the exclusive event partner of Lucca Beach Bodrum.' },
  { day: 4, label: 'Çeşme', figure: 'Sunset', title: 'And at Before Sunset.', body: 'More Life is the exclusive event partner of Before Sunset Çeşme.' },
  { day: 5, label: 'Agencies', figure: '3', title: 'WME, CAA and Wasserman.', body: 'The agencies behind the artists we bring.' },
  { day: 6, label: 'On repeat', figure: 'Selects', title: 'More Life Selects.', body: 'The playlist we keep adding to, between nights.', link: 'https://open.spotify.com/playlist/41r6iGbQ2qOjOlNV2Qvqqg', linkLabel: 'Open in Spotify' },
  { day: 7, label: 'Tickets', figure: 'Ours', title: 'Tickets are in-house now.', body: 'You buy straight from morelife.events. No other platform in between.', link: '/tickets', linkLabel: 'Tickets' },
  { day: 8, label: 'Tables', figure: 'Pick', title: 'Pick your table from the floor plan.', body: '“We’ll find a spot when we get there” is not a plan. The floor plan is.' },
  { day: 9, label: 'Deposit', figure: '48 h', title: 'A table deposit comes off your bill.', body: 'And it is refundable until 48 hours before the night.' },
  { day: 10, label: 'Members', figure: 'Nights', title: 'Nights count.', body: 'Membership starts with your first ticket. Status comes from the nights you attend: early tickets, door priority, a plus one.' },
  { day: 11, label: 'Istanbul', figure: 'Alice', title: 'Alice joined this year.', body: 'A new room for More Life nights in Istanbul.' },
  { day: 12, label: 'Istanbul', figure: 'Indochine', title: 'So did Indochine.', body: 'More on that before the year ends.' },
  { day: 13, label: 'December', figure: 'Santa', title: 'Santa’s Guestlist.', body: 'The More Life Christmas party, with Alice.', link: '/tickets', linkLabel: 'See the night' },
  { day: 14, label: 'Community', figure: '@', title: '@themorelifecommunity', body: 'Where the nights are announced first.', link: 'https://www.instagram.com/themorelifecommunity/', linkLabel: 'Instagram' },
  // ---- not ready: the figures and reveals below are Ofir's to fill in; remove draft once a door is right ----
  { day: 15, draft: true, label: 'Nights', figure: '—', title: 'Nights in 2026.', body: 'How many nights More Life put on this year.' },
  { day: 16, draft: true, label: 'Guests', figure: '—', title: 'Guests through the door.', body: 'How many people came this year.' },
  { day: 17, draft: true, label: 'Tickets', figure: '—', title: 'Tickets since we went in-house.', body: 'Sold on morelife.events.' },
  { day: 18, label: 'Cities', figure: '3', title: 'Istanbul, Bodrum, Çeşme.', body: 'Three cities this year.' },
  { day: 19, draft: true, label: 'Wallet', figure: 'Pass', title: 'Your invitation lives in your Wallet.', body: 'Add it once, show it at the door.' },
  { day: 20, draft: true, label: 'Line-up', figure: '?', title: 'First name for 2027.', body: 'Reveal.' },
  { day: 21, draft: true, label: 'Line-up', figure: '?', title: 'Second name for 2027.', body: 'Reveal.' },
  { day: 22, draft: true, label: 'Summer', figure: '2027', title: 'Summer 2027.', body: 'Announcement.' },
  { day: 23, draft: true, label: 'Line-up', figure: '?', title: 'Third name for 2027.', body: 'Reveal.' },
  { day: 24, draft: true, label: 'First of 2027', figure: '+1', title: 'Plus One, Minus Resolutions.', body: 'The first More Life party of 2027, at Indochine.', link: '/tickets', linkLabel: 'Tickets' },
];

// How far the calendar has got on an Istanbul date: 0 before 1 December, 24 from the 24th on.
export const adventDay = (today) => {
  const [y, m, d] = today.split('-').map(Number);
  if (y < ADVENT_YEAR || (y === ADVENT_YEAR && m < 12)) return 0;
  return y > ADVENT_YEAR ? 24 : Math.min(d, 24);
};

export function adventPublic(today, preview, asDay) {
  const upTo = preview && asDay >= 0 && asDay <= 24 ? asDay : adventDay(today);
  const doors = DOORS.map((d) => {
    if (d.day > upTo && !preview) return { day: d.day, open: false };
    if (d.draft && !preview) return { day: d.day, open: false, soon: true };
    return { ...d, open: d.day <= upTo };
  });
  return json({ year: ADVENT_YEAR, today: upTo, preview: !!preview, doors });
}
