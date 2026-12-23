# More Life HQ — veritabanı şeması

Depolama: **Netlify Blobs** (site kapsamlı, kalıcı, güçlü tutarlılık). Canlı ortam `morelife-hq`,
preview ve dal yayınları `morelife-hq-preview` deposunu kullanır; ikisi birbirini görmez.
Her kayıt bir JSON belgesidir. Anahtar düzeni:

| Anahtar | İçerik |
|---|---|
| `meta/schema` | Uygulanan migration sürümü ve geçmişi |
| `config/sessionSecret` | `HQ_SESSION_SECRET` tanımlı değilse sunucunun ürettiği oturum imza anahtarı |
| `events/<id>` | Etkinlik: taslak alanları + `live` (son yayınlanan public alanlar), `invite` ayarları, `seo`, `inviteToken` |
| `slugs/<slug>` | slug → etkinlik id |
| `redirects/<eski-slug>` | `{ to }` — slug değişince 301 hedefi |
| `invites/<token>` | davet anahtarı → etkinlik id |
| `rsvps/<eventId>/<id>` | Başvuru: kişi bilgisi, durum, `passToken`, `utm`, `contactId` |
| `rsvpEmail/<eventId>/<hash>` | Aynı e-postanın aynı etkinliğe ikinci başvurusunu engelleyen kayıt |
| `doors/<token>` | Kapı linki anahtarı → etkinlik id (yalnızca o etkinliğin check-in listesi) |
| `passes/<token>` | giriş kartı anahtarı → etkinlik + başvuru |
| `checkins/<eventId>/<rsvpId>` | Giriş kaydı. **Atomik oluşturulur**: aynı kart iki cihazda okutulursa yalnızca biri yazar |
| `contacts/<id>` | CRM kişisi |
| `contactEmail/<hash>`, `contactPhone/<hash>` | Normalleştirilmiş e-posta / telefon → kişi id |
| `audiences/<id>` | CRM kitlesi: ad, not ve kurallar (`tags`, `tagMode`, `exclude`, `source`, `reach`, `eventId`, `eventState`). Üyeler saklanmaz, her seferinde CRM'den hesaplanır |
| `tasks/<id>` | Görev |
| `enquiries/<id>` | Site formlarından gelen talep (iletişim, brief, community, partnerlik) |
| `images/<id>` | Yüklenen görsel (ikili) |
| `pages/<key>` | Site sayfası içeriği: `draft`, `live`, `versions[]`, `publishedAt` |
| `settings/seo` | SEO varsayılanları ve organizatör kimliği |
| `utm/<id>` | Kaydedilmiş kampanya linki |
| `hits/<eventId>/<gün>/<tür>/<id>` | Sayfa görüntüleme / bilet linki tıklaması (kişisel veri ve link anahtarı içermez) |
| `linkhits/<gün>/<etiket>/<id>` | Link sayfası (`/links`) sayacı: `view` = sayfa ziyareti, diğer etiketler basılan link (kişisel veri içermez) |
| `rate/<key>` | Kötüye kullanım sınırı sayaçları |

Şema değişiklikleri `netlify/functions/lib/migrations.mjs` içindeki sıralı listeyle uygulanır;
her birinin açıklaması `db/migrations/` altındadır. Migration'lar ilk istekte, eksik olan sürümden başlayarak çalışır.

## Guest list and message fields (no migration needed; absent values use the defaults)
- `events/<id>.wideImageId` — landscape cover (1.91:1) for WhatsApp and link previews; published with the other public fields.
- `events/<id>.waPromo` — one-paragraph promo line for the WhatsApp invitation (operational, not shown on the site).
- `events/<id>.invite.showGuests` — guest list on the event page; default on.
- `rsvps/<event>/<id>.showName` — the guest ticked "show my name"; absent = not shown.

- `settings/whatsapp.pass.qr` — the pass template has an image header (variable `qr`): the message is sent with `qr` = `/api/public/pass-qr/<pass key>.png`, the entry QR as a PNG. Off by default; the route answers only for an approved guest or a valid ticket.

## Guest automation (no migration needed; absent values use the defaults)
- `events/<id>.dressCode`, `.listenUrl` — public; `.galleryUrl` — used in the thank-you mail only.
- `events/<id>.invite.{reminders,thanks,referrals,selfCancel}` default on; `.autoWaitlist` default off.
- `rsvps/<event>/<id>.refCode` + `refs/<code>` → `{eventId, rsvpId}`; `.referredBy` = rsvp id of the guest whose link was used.
- `rsvps/<event>/<id>.offer` = `{token, at, expiresAt, expired?, passedOn?, mail?}` + `offers/<token>`; `offerTaken/<token>` is the atomic claim.
- `rsvps/<event>/<id>.cancelledBy` = `guest` when the guest released the place; `.reminders`, `.thanks` = provider results.
- `sent/<event>/<rsvp>/<kind>` (kind: d1, h4, thanks) — atomic claim so an automatic message is sent once.
- Contacts get the tag `katıldı` at their first check-in.

## Audience invitations (no migration needed)
- `sent/<event>/c-<contactId>/invite-wa`, `.../invite-mail` — atomic claim so a contact gets an event's invitation once per channel; holds `{at, id, audienceId}` and is removed again when the provider refuses the message.
- Contacts tagged `mesaj-istemiyor` are never sent an invitation.

## Lists uploaded for one event (no migration needed)
- `audiences/<id>.members` — CRM ids of the people in an uploaded file; such an audience is a fixed list, not worked out from rules (its rules, usually empty, are applied on top). Never sent to the browser: the API answers `list: true` and `uploaded` (how many).
- `audiences/<id>.forEvent` — the event the list was uploaded for (event → Mesajlar → “Etkinliğe özel kitle yükle”). It is offered only in that event's invitations; `invite-send` and `invite-links.csv` of another event refuse it.
- `POST /api/hq/audiences { name, forEvent }` makes the empty list; `POST /api/hq/contacts/import { …, commit, audienceId }` puts every new or matching person of that window on it. A repeated window adds nobody twice.

## Booking pipeline, team, record of actions, backups (no migration needed; new key groups)
| Key | Content |
|---|---|
| `bookings/<id>` | One artist deal: artist, agency, agent, `eventId`, date, venue, `fee` + `currency`, `stage` (`offer` → `confirmed` → `contract` → `deposit` → `balance`, or `cancelled`), `offerExpires`, `payments[]` (label, kind, amount, currency, due, `paidAt`, `paidBy`), `files[]` (metadata), `history[]` of stage changes |
| `files/<id>` | Booking file (binary). Served only through `/api/hq/bookings/<id>/files/<fileId>` to owner and manager roles, always as a download |
| `users/<id>` | Team member: name, e-mail, `role` (`manager`, `rsvp`, `door`, `viewer`), `active`, `pass` (scrypt salt + key), `sv` (session version; raising it signs the member out), `setup` (one-time link) |
| `userEmail/<hash>` | Normalised e-mail → member id (atomic create: one member per e-mail) |
| `setup/<token>` | One-time password link → member id. Valid 72 hours, deleted on use |
| `audit/<iso time>~<id>` | One line of the record of actions: who, what, on what. Written after every successful change; keys sort by time |
| `meta/contactsStamp`, `cache/contacts` | CRM snapshot: all contacts in one record, trusted only while its stamp matches (see `allContacts` in `store.mjs`) |

- `rsvps/<event>/<id>.decidedBy`, `.checkedInBy` and `checkins/<event>/<rsvp>.by` hold the name of the person who decided or checked the guest in.
- The owner is not a record: it comes from `HQ_ADMIN_EMAIL` / `HQ_ADMIN_PASSWORD` (optional `HQ_ADMIN_NAME` for the name shown in the log).
- Backups live in a second store, `<store>-backups`: `snap/<id>` (every record except `rate/`, `cache/`, `config/`, `setup/`, `hits/`), `meta/<id>`, `bin/<key>` (copies of `images/` and `files/`), `lock/<day>` (one automatic backup a day). A restore never touches `audit/`, `users/` or `userEmail/`.

## Ticket sales (no migration needed; new key groups)
| Key | Content |
|---|---|
| `settings/tickets` | Provider (`test`, `iyzico`), service fee, seller details, terms of sale, refund policy, support e-mail |
| `tshop/<eventId>` | Per event: sales on/off, currency, whether buyers may change the name on a ticket |
| `ttypes/<eventId>/<id>` | Ticket type: name, price, `stock` (0 = unlimited), min/max per order, `admits` (tickets issued per unit), sale window, `hidden`, `after` (opens when that type is sold out or over) |
| `tstock/<typeId>/<n>` | One unit of stock, held or sold. **Created atomically**: two buyers can never take the same unit. Unlimited types use `u<id>` keys |
| `tcodes/<eventId>/<CODE>`, `tcodeUse/<eventId>/<CODE>/<orderId>` | Discount / access code and one record per order that used it |
| `orders/<eventId>/<id>` | Order: number, buyer, items with prices at purchase, discount, fee, total, status (`pending`, `paid`, `partial`, `refunded`, `expired`, `cancelled`), channel (`online`, `comp`, `boxoffice`), stock keys, ticket ids, refunds, accepted terms, campaign tags |
| `orderTok/<token>` | Private order link → order |
| `pending/<eventId>/<orderId>` | Unpaid basket and when its hold ends; removed on payment or when the stock is given back |
| `tickets/<eventId>/<id>` | One ticket per person admitted: type, holder name and e-mail, QR key, `valid` / `void`, check-in |
| `passes/<token>` | Now also `{ eventId, ticketId }`: a bought ticket opens in the same pass page and scans at the same door as an approved guest |
| `checkins/<eventId>/tk-<ticketId>` | Atomic check-in record of a ticket |

- Card details never reach HQ. The provider adapters are in `lib/payments.mjs`; keys live only in `IYZICO_API_KEY`, `IYZICO_SECRET_KEY`, `IYZICO_BASE_URL`.
- The `test` provider moves no money and is refused on the live store (`morelife-hq`) unless `HQ_PAYMENTS_TEST=1`.
- `twait/<eventId>/<id>` — someone who asked to be told when a type can be bought (sold out, or sale not open yet): type, e-mail, quantity, language, `waiting` / `notified`. One record per e-mail and type.
- `tresale/<typeId>/<ticketId>` — a ticket its holder put back on sale; `tresaleTaken/<typeId>/<ticketId>` — the atomic claim of a basket that is buying it. On payment the old ticket is voided and its price refunded to the first buyer.
- `orders/….lang` (`en` / `tr`) decides the language of that buyer's mails; `orders/….reminded` records the one unpaid-basket reminder.
- `tpromo/<eventId>/<CODE>` + `tpromoTok/<token>` — a promoter: name, commission (% and/or fixed per ticket), private panel key. Orders carry `promoter` when the buyer came through `?p=CODE`.
- `orders/….refCode` + `refs/<code>` → `{ eventId, orderId }` — the buyer's link for friends; orders bought through it carry `referredBy`.
- `ttypes/….earlyFor` (audience id) + `.earlyUntil` — early access: until then only e-mails in that CRM audience can buy the type.
- `tshop/<eventId>.look` — theme, accent colour, heading and button text of the shop; `/tickets/<slug>` is the shop alone, `?embed=1` its iframe form (`/js/embed.js`).
- `pnl/<eventId>` — profit and loss: reporting currency, rates entered by hand, income / expense lines. Ticket income and booking fees are read live, not stored.
- `pastsales/<eventId>` — tickets the event sold before HQ sold them (Weeztix, another platform's report), entered by hand under Biletler → Geçmiş satış: `source`, `currency`, `fee` (the platform's cut, optional), `note` and `lines[]` `{ id, name, price, qty, first, last, note, at, by }`; price 0 = a free ticket (import, invitation). Kâr/Zarar reads it live as a ticket-income line (and the cut as an expense); the events list shows its totals. Only the owner and managers see it (like Kâr/Zarar); nothing of it reaches the site.
- `tmap/<eventId>` — table plan: optional floor-plan image and tables `{ id, label, typeId, n, seats, x, y }`. A table is unit `n` of its type's stock (`tstock/<typeId>/<n>`); numbers are never reused. `tickets/….slot` is the unit a ticket came from and `.table` its table name.
- `tshop/<eventId>.questions` — up to five extra questions asked at checkout; answers are kept in `orders/….answers`.
- `settings/webhooks` — up to five outgoing hooks `{ url, events, secret, active, last }`; calls are signed with HMAC-SHA256 (`x-morelife-signature`).

## Ticketing: add-ons, deposits, door without a connection

- `ttypes/<eventId>/<id>` gains `addon` (sold only together with a ticket, not counted as a ticket, 0 guests at the door) and `deposit` (the part charged online; the rest is due at the venue).
- `orders/...` items gain `unitPay` (charged online per unit), `unitDue` (left to pay at the venue) and `addon`; the order gains `due` and, once taken at the door, `collected { at, by, amount, method }`. `total` is always what was charged online.
- `tickets/<eventId>/<id>` gains `addon` and `due` (on the first ticket of a unit, cleared when collected).
- Door lists (`/api/door/list`, `rsvps/<eventId>` for HQ) carry `h`: the first 20 hex characters of sha256 of the QR key. The key itself never leaves the server; a device without a connection matches scans against `h`, queues the entries in its own storage and sends them later with `at` (accepted when within the last 24 hours).
- Nothing new is stored for notices to ticket holders, "My tickets" or the settlement report: they read orders and tickets. Rate-limit counters: `mine/<ip>`, `mine-to/<email>`.

## Incoming WhatsApp messages (no migration needed; new key groups)
| Key | Content |
|---|---|
| `config/waHook` | Bird webhook subscription: `id`, `url`, `channelId`, when and by whom it was connected, and the signing `key`. Made by the server, never returned by any route, left out of backups like the rest of `config/` |
| `wathreads/<key>` | One conversation per phone number (`key` = hash of the number): `phone`, WhatsApp `name`, `contactId` when the number is in the CRM, `lastAt`, `lastText`, `lastDir`, `lastInAt`, `readAt`, `optOut` |
| `wamsgs/<key>/<time>~<id>` | One message: `dir` (`in` / `out`), `at`, `kind`, `text`, Bird's id, and `by` for a reply sent from HQ |
| `waseen/<hash of Bird's message id>` | Atomic claim: Bird delivers at least once, a message is stored once |

- `POST /api/public/wa-hook` accepts only requests signed with the subscription's key (`BIRD_WEBHOOK_SECRET` overrides the stored key when the subscription is created by hand in Bird).
- A conversation is unread while `lastInAt` is later than `readAt`. A reply is allowed for 24 hours after `lastInAt`.
- A message that is exactly `STOP` (also `unsubscribe`, `dur`, `durdur`) tags the matching CRM contact `mesaj-istemiyor`.
- “Geçmiş mesajları yükle” reads the channel's incoming messages from Bird page by page (`POST /api/hq/inbox/import`). A message already stored is skipped; one older than 24 hours arrives as read. Then it reads the sent ones (`direction: outgoing`): replies typed in Bird and templates.
- Every template HQ sends (invitation, entry pass, test) is also written to `wamsgs/` as `kind: template`, with one line saying what it was about; the full wording stays in Bird. A number that has never written has messages but no `wathreads/` record, so it is not in the list until it writes.
- Media is not copied into HQ: such a message shows its type and caption, the file stays in Bird.

## Venue portal (no migration needed; new key groups)
| Key | Content |
|---|---|
| `vlinks/<token>` | One private link per venue: `venue` (name as typed), `key` (the name folded with `slugify`, so spellings match), `createdAt`, `by` |
| `vvenue/<hash of key>` | Venue → its current token. Renewing deletes the old `vlinks/` record, so the old link stops at once |

- `/venue?k=<token>` reads `GET /api/public/venue`: every published event whose published venue name folds to the link's key, until two days after its date. Per event: approved guests (name, party size), valid tickets (name, type), tables (plan tables, units that admit several people with what is still due at the venue, and table requests confirmed in HQ) and who is in. No e-mail, phone, note, QR key or price paid.
- `vlinks/<token>.scan` (absent = on): the venue's door staff may open the QR reader. `POST /api/public/venue { k, e }` returns the door link of that event (`events/<id>.door`, made on the spot when HQ has not made one), so they scan with the same `/door` screen, for that event only. Switched off in HQ without changing the link.
- Made, renewed and closed in HQ (event → Check-in → “Mekân portalı”, `/api/hq/venue-links`): owner and managers; a viewer can read the link; the rsvp and door roles cannot.
- `vnotes/<eventId>/<table key>` — `{ key, note, at, by }`: a short note More Life writes for the venue about one table (HQ → Check-in → Mekân portalı → “Masa notları”, `/api/hq/venue-links/notes`). The key is `t-<hash of order and unit>` for a bought table and `q-<enquiry id>` for a confirmed request; it stays in HQ. What a guest typed into a form is never shown to the venue.
- Capacity: `counts.capacity` is `events/<id>.capacity`; `counts.level` is `near` from 90 % of it and `full` at 100 %. The portal and the HQ check-in screen show the same warning.
- `events/<id>.venueInvite` = `{ token, venue, createdAt }` + `invites/<token>` → `{ eventId, venue: true }` — the venue's own invitation link of that event, handed out by `POST /api/public/venue { k, e, a: 'invite' }`. It opens the same `/invite` page as More Life's link but is a different key; it works only while the venue's portal link exists and `vlinks/<token>.invite` is not `false` (switched in HQ).
- `rsvps/<event>/<id>.via` = `venue` + `.invitedBy` (venue name) for a guest who asked through that link. HQ shows “Mekân daveti” on the request and in the guest export; the request still waits for More Life's decision. The portal marks those guests as the venue's and counts `yours` (people approved) and `yoursPending` (requests not decided yet).

## Personal invitation links (no migration needed; new key groups)
| Key | Content |
|---|---|
| `pinv/<eventId>/<contactId>` | One person's own key for the event's invitation page: `token`, `name`, `g`, `createdAt`. Made when an invitation is sent to an audience, or when the audience's links are downloaded as CSV |
| `invites/<token>` | Now also `{ eventId, contactId, g }` for such a key. `g` is a mark of the event's invite key at that time: “Linki yenile” ends every personal link with the shared one |
| `pinvhits/<eventId>/<contactId>/<id>` | One record per opening of that person's link (link-preview robots are not counted) |

- `rsvps/<event>/<id>.inviteOf` = contact whose link was used. When the request's e-mail, phone or name matches that contact it also gets `.personal: true`; otherwise `.via` = `forward` with `.forwardedBy` (contact id) and `.forwardedByName`.
- `GET /api/hq/events/<id>/invite-tracking` — per invited person: channels sent, openings, own request, requests of the people they passed the link on to. `GET …/invite-links.csv?audience=<id>` makes and lists the links of an audience without sending anything.
- A request through the shared invite link carries none of these marks and cannot be traced to a person.
- The next rings: everybody who asks for a place through an invitation link (not the venue's link, not the public event page) gets a link of their own. `rsvps/<event>/<id>.shareToken` + `.shareG`; for a CRM person it is the link they were sent, for anybody else a new key with `invites/<key>` → `{ eventId, rsvpId, g }`. It is shown after the request ("Bringing someone?") and on the entry pass ("Bring a friend").
- A request through a guest's link gets `.via` = `forward`, `.referredBy` = that guest's request and `.forwardedByName`; openings are counted under `pinvhits/<eventId>/r-<rsvpId>/`. The tracking report follows `referredBy` to any depth (`children`), lists guests from the shared link who passed their own link on (`guest: true`) and gives `totals.rings`.
- `vtables/<eventId>/<id>` — a table More Life adds by hand (`name`, `people`, `area`, `label`, `createdAt`, `by`), for tables that have neither a ticket nor a table request. Added and removed in HQ → Check-in → Mekân portalı → “Masalar ve notlar” (`POST` / `DELETE /api/hq/venue-links/notes`). The venue sees it among the tables, held by name; its note is `vnotes/<eventId>/m-<id>`.
- A hand-added table is changed with `PUT /api/hq/venue-links/notes { event, key: m-<id>, name, people, area, label, note }`. `GET /api/hq/venue-links/overview` lists every venue that has a current published event or a link, with its link and its events' numbers (HQ → Mekânlar).

## Guest names (no migration needed)
- `settings/whatsapp.guestNames` — template that asks an approved guest who brings people for their names. Variables: `name` (first name), `event`, `guests` (how many they bring). Sent with `POST /api/hq/rsvps/<event>/<id>/send-guest-names`; the result is kept in `rsvps/….namesWa`. The answer is an ordinary WhatsApp reply (HQ → Mesajlar).
- `rsvps/<event>/<id>.guestNames` — the names, typed in by the team (`PUT …/guest-names { names }`); shown on the request and in the guest export.
- `PUT /api/hq/rsvps/<event>/<id>/guests { plus, force }` — the host sets how many people a guest brings (0–50; the form's `plusOnes` limit does not apply). `rsvps/….guests` is the whole party; `guestsWas` and `guestsSetAt` keep the last change. For an approved guest a rise is checked against the event's capacity (`force` overrides); a fall offers the freed places to the waiting list.
- `settings/whatsapp.guestsChanged` — template that tells an approved guest their party size was changed. Variables: `name` (first name), `event`, `total` (everybody, the guest included). Sent only when the change is saved with `notify: true`; the result is kept in `rsvps/….guestsWa`. The change itself is saved whether or not the message goes out.
- `rsvps/<event>/<id>.listHidden` — the host keeps this guest off the event's public guest list (`PUT /api/hq/rsvps/<event>/<id>/list-hidden { hidden }`). The list still shows only guests who asked to be shown (`showName`); a hidden guest still counts in `going`.

## Floor plan and seating (no migration needed; new key groups)
| Key | Content |
|---|---|
| `vplan/<hash of venue key>` | A floor plan saved for a venue: `name`, `w`, `h`, `shapes`. None is written yet: plans that come with HQ live in `netlify/functions/lib/plans.mjs` and are picked by venue name (Alice Club: any venue whose name contains "alice") |
| `vassign/<eventId>` | Which table reservation is at which plan table: `{ tables: { <plan table id>: [{ type: 'table', id }] }, updatedAt, by }`. Only table reservations are seated (bought tables, confirmed table requests, hand-added tables); `rsvp` entries from the first version are ignored and dropped on the next change |

- A shape is `{ k, s, x, y, w, h, label, id?, c? }`: `k` = `table` (can be given to a party), `seat` (seating drawn but not given out), `fix` (walls, bar, sofas) or `text`. In the Alice Club plan the tables are the drawing's "Launch" shapes (named "Table 1" … "Table 8", "Table Sol", "Table Sağ") and its Back 1–5, Sedir 1–6, Sedir Son, Paris 1–2 (Paris 1 keeps the id `paris`), Kabin, Konsol, Bistro 1–3 and Paris yan spots: 30 in all. The K circles are columns.
- `GET /api/hq/venue-links/plan?event=<id>` returns the plan of the event's venue, the seating and who can be seated (approved guests and the event's tables). `PUT … { event, table, add | remove | clear }`; seating somebody again moves them. HQ → event → Masalar.
- A seated table entry shows the plan table as its `label` (`placed: true`); a seated guest gets `table` in the venue portal. Guests who are no longer approved and deleted tables drop out of the seating when it is read.

## Two WhatsApp lines (no migration needed; new fields and one new key)

The workspace has two WhatsApp numbers: the main More Life line and a second one for private events (More Life Inner Circle).

- `settings/whatsapp.lines.private` — the second line: `channelId` (its Bird channel; empty = line off), `name` (shown in HQ), `tpl.<pass|invite|table|tableOk|guestNames|guestsChanged>` — template ids of its own. A template left empty goes out with the main line's ids.
- `events/<id>.waLine` — `main` or `private`: the number this event's invitation, entry pass, table and guest messages leave from. Operational, not published. Missing = `main`, so events made before the second line are unchanged. A new event created as a private invitation gets `private` when the second line has a channel. An event on `private` while the line is off sends nothing (the failure says why); it never falls back to the main number.
- `config/waHook-private` — the second line's webhook subscription and signing key, same shape and rules as `config/waHook`. Made when the line's channel is saved (if the main line is connected) or from Mesajlar; removed when the channel is cleared.
- `wathreads/<key>.line` — `private` on conversations of the second line; missing = main. The key is the hash of the number for the main line (unchanged) and of `private:<number>` for the second, so the same person has one conversation per line. A reply leaves from the conversation's line.
- An incoming message belongs to the line whose key signed the request; when the message names a channel, the channel decides.
- `POST /api/hq/inbox/connect` connects the main line and, when it has a channel, the second; `{ line: 'private' }` connects only the second. `POST /api/hq/inbox/import` and `POST /api/hq/whatsapp/test` take `line`.

## Getir & kazan (no migration needed; new key groups)
| Key | Content |
|---|---|
| `earn/<eventId>` | The event's rules: `basis` (`sale` = a ticket counts once it is paid and not refunded, as promoter commission always worked; `checkin` = only once its holder is through the door) and `guest` = `{ on, pct, fixed, max }`: what a ticket holder or guest earns for each friend, a share of the friend's ticket price and/or a fixed amount per person, for at most `max` people (0 = no limit). Missing = `sale`, guests off |
| `payouts/<eventId>/<id>` | A payment More Life made to someone who earned: `earner` (`p-<promoter code>`, `o-<order id>`, `r-<rsvp id>`), `kind`, `name`, `amount`, `currency`, `method` (`bank`, `cash`, `other`), `note`, `at`, `by`. No money moves through HQ: the team pays by bank and records it here |

- `rsvps/<event>/<id>.promoter` — the code of the promoter whose link (`?p=CODE` on the event page or the invitation link; `guest.js` keeps it for the visit) the request came through. The promoter earns their fixed amount (`tpromo/….fixed`) for every person of that request who comes in: the host's whole party and the guests with passes of their own (`plusOf`).
- Nothing about earnings is stored: `lib/earn.mjs` works them out on every read from orders, tickets, requests and check-ins, so a refund, a void ticket or an undone check-in changes the figures at once.
- Who earns: a promoter, for everything through their link; with `guest.on`, a ticket buyer for orders through their `?ref=` link and a guest for requests through their own link (`referredBy`, or `forwardedBy` for a CRM person's personal link). A promoter's link wins over a friend's; the same person on both ends (same e-mail or phone) earns nothing. Place requests always count at the door and pay only the fixed amount.
- `GET` / `PUT /api/hq/tickets/<event>/earn`, `POST …/earn/payouts { earner, amount, method, note }` (refused above what is still owed unless `force`), `DELETE …/earn/payouts/<id>`, `GET /api/hq/tickets/<event>/earn.csv`. Same roles and event scope as the other ticket routes; every change is in the record of actions. HQ → event → Getir & kazan.
- What people see of their own figures: the promoter panel (`/api/public/promoter` → `earn`, `rate`), the order page (`friends.earn`; after the event the block stays when there is something to show), the entry pass (`pass.earn`), and the line under a guest's own link after a request (`earn` = the amount per friend).

## Tickets sold on request (no migration needed; new key groups)
For private ticketed nights: whoever opens the event's shared link, its public page or a link somebody passed on picks tickets and sends a request instead of paying. HQ confirms it, and the person gets a private link of their own that opens the same page with the shop unlocked for them. Code: `netlify/functions/lib/treq.mjs`.

| Key | Content |
|---|---|
| `tshop/<eventId>.request` | `true`: the event sells on request (HQ → event → Biletler → “Talep ile satış”). `.requestHours` = how long a private link works (default 48; 0 = until the event) |
| `treq/<eventId>/<id>` | One request: the person as every guest form asks (`name`, `firstName`, `lastName`, `email`, `phone`, `birthDate`, `gender`), `items[]` `{ typeId, name, qty, addon?, tables? }` (table names when tables were picked), `qty` (tickets, extras not counted), `answers[]` to the event's own questions, `lang`, `utm`, `via` (`invite`, `event-page`, `forward`, `venue`, `hq`), `inviteOf` / `personal` / `forwardedBy` / `forwardedByName` as on a place request, `referredBy` (order of the buyer whose friend link was used), `promoter`, `marketing`, `contactId`, `status` (`pending` → `approved` → `bought`, or `declined`), `decidedAt`, `decidedBy`, `again` (asked again while waiting), `received` (the "we have your request" mail), `grant` `{ token, qty, expiresAt, sentAt, by, opened, openedAt, wa, mail, revokedAt? }`, and once bought `orderId`, `orderNo`, `orderTok`, `boughtAt` |
| `treqMail/<eventId>/<hash of e-mail>` | `{ id }` — one request per e-mail and event (atomic create). Asking again while it waits, or after the link ran out, updates the same request; after a decline nothing changes |
| `invites/<token>` | Now also `{ eventId, reqId }`: a confirmed request's private link (`/invite?t=<token>`, also `/tickets?t=<token>`). It opens even with the event's invitation link switched off; deleted when HQ takes the link back (decline), so it stops at once |

- `GET /api/public/shop` answers `access`: `null` (anybody buys), `{ mode: 'request' }`, `{ mode: 'buy', name, max, until, pick, me, answers }` for a confirmed link (`me` = the person it was given to, so the details step is filled in), `{ mode: 'buy', personal: true, name }` for a personal invitation sent from HQ (`pinv/`), `{ mode: 'used', order }` once that link bought, `{ mode: 'expired' }` when its time ran out.
- `POST /api/public/treq` takes a request (items, person, answers, `consent` for the privacy notice, optional `marketing`). The contact gets the tag `bilet-talebi`.
- Checkout on an event that sells on request: a confirmed link buys up to `grant.qty` tickets (extras not counted); a new try from the same link cancels its unpaid basket first. A personal invitation buys only for its owner (e-mail, phone or name must match the CRM person); anybody else gets `403 { request: true, forwarded: true }` and the page turns the same details into a request. Everything else gets `403 { request: true }`. No stock is held for a confirmed request.
- `orders/….reqId` + `.reqKey` — bought through a private link; on payment the request becomes `bought` and the link shows the order. The unpaid-basket reminder points back to that link. `orders/….inviteOf` — bought through a personal invitation.
- HQ: `GET /api/hq/tickets/<event>` carries `requests` and `reqSend` (whether the confirmation can go by WhatsApp and e-mail, the link life in hours). `POST …/requests` makes a private link by hand (name, phone and/or e-mail, qty, lang); `POST …/requests/<id>/approve { qty, hours?, send? }`, `…/resend` (same link, time starts again), `…/decline` (also takes a confirmed link back), `…/reopen`.
- `settings/whatsapp.ticketOk` (and `lines.private.tpl.ticketOk`) — the "Bilet talebi onayı" template. Variables: `name`, `event`, `line`, `until`, `token`; button `morelife.events/invite?t={{token}}`. Without it the confirmation goes by e-mail only. Sends are followed like the others (`kind: ticketOk`, `tq` = request id).
- KVKK: export lists `ticketRequests`; erasure keeps a request as anonymous numbers and deletes its `treqMail/` key and private link.

## New event: its kind first (no migration needed)
HQ → Etkinlikler → Yeni etkinlik asks what kind of night it is, then the main details, then the invitation or the tickets, and makes it all with one `POST /api/hq/events`:
- `kind`: `rsvp` (guest list: `useRsvp` on, `capacity`, `invite.plusOnes`), `tickets` or `request` (no RSVP form: `useRsvp` off; `types[]` `{ name, price, stock }` become ticket types in that order, `currency`, `chain: true` makes each type open after the one before it via `after`; `tshop/<id>` is written enabled, with `request: true` for `request`). A `request` event is private unless `visibility` says otherwise. Without a `kind` the call works as before.
- Ticket rows are checked before anything is written: no type, a type without a price (0 = free) or a bad price → 400 and no event.
- `invite.hideVenue` (venue told after approval), `artist`, `support`, `endTime`, `ageLimit`, `imageId` (the poster, uploaded first) are taken like on the Genel form. The event is a draft until published.
- `GET /api/hq/events` gives each event `sale`: `tickets`, `request` or `''` (its RSVP), shown in the list.

## Bottles ahead (no migration needed; new key groups)
Whoever holds a table tells More Life what they will drink before the night, so the bottles are on the table when they arrive. Code: `netlify/functions/lib/bottles.mjs`; HQ → event → Masalar → Şişe ön siparişi.

| Key | Content |
|---|---|
| `bset/<eventId>` | The event's settings: `on`, `min` `{ backstage, standard }` (bottles a table starts at; 5 and 2 unless changed; `standard` is every table that is not backstage), `planMins` `{ <plan table id>: n }` (a table of the venue's floor plan that starts elsewhere than its area: at Alice Sedir Son and Sedir 1 at 4, Konsol at 3), `planBack` `[plan table ids]` (tables of the plan that are backstage whatever the reservation's area says; not saved yet = the list that comes with the venue: at Alice Back 1–5, Paris 1 and Paris 2), `lockHours` (the choice closes this long before the event starts; 24), `currency`, `showPrices`, `items[]` `{ id, name, cat, price, off?, extra? }` (`extra`: can be chosen but does not fill the minimum; only hard liquor counts, champagne and liqueurs are extras), `mixers[]`, `mins` `{ <table key>: n }` (one reservation's own minimum), `v` |
| `border/<eventId>/<table key>` | One table's link and choice: `token`, `items[]` `{ id, name, cat, price, qty, extra? }` (name and price as they were when chosen), `bottles` (all of them), `counted` (the ones that fill the minimum), `total`, `mixers[]`, `note`, `at`, `updatedAt`, `by` (`guest` or the team member who wrote it), `wa` (result of the last WhatsApp send, `n` = how many went out), `openedAt` |
| `btok/<token>` | Link key → `{ eventId, key }` |

- A table's minimum: the reservation's own (`mins`), else that of the plan table it is seated at (`planMins`, read through `vassign/`), else its area's. A choice is refused while `counted` is below it.
- The table key is the one the venue portal uses: `t-…` a bought table, `q-<enquiry id>` a confirmed table request, `m-<id>` a table added by hand. A table that is cancelled or removed drops out; its link answers 404.
- Where the message goes: the order's buyer, the request's phone, or `vtables/<eventId>/<id>.phone` (new, optional, typed with a hand-added table; never shown to the venue). A table without a number is skipped and its link is copied by hand.
- `/bottles?t=<token>` reads `GET /api/public/bottles`: event title and date, the holder's first name, area and table name, the minimum, the menu (prices only with `showPrices`), the choice so far, `locked` / `until`. `POST { t, items: [{ id, qty }], mixers, note }` saves; refused below the minimum, after the lock, or while `on` is false. A bottle switched `off` leaves the menu but stays in a choice that already has it. Nothing is paid: the bottles go on the bill at the venue.
- HQ: `GET` / `PUT /api/hq/bottles/<event>` (settings and menu), `POST …/preset` (the menu that comes with HQ for the venue, `lib/bottle-menus.mjs`: Alice), `PUT …/tables/<key> { min }`, `PUT` / `DELETE …/orders/<key>` (the team writes or clears a choice; no lock, and under the minimum is kept and flagged `under`), `POST …/send { keys | all: 'new' | 'remind', dryRun }`, `GET …/prep.csv`. Owner and managers; a viewer reads; rsvp and door roles cannot. Every change is in the record of actions.
- `settings/whatsapp.bottles` (and `lines.private.tpl.bottles`) — the "Şişe ön siparişi" template. Variables: `name`, `event`, `min`, `token`; button `morelife.events/bottles?t={{token}}`. `all: 'new'` never sends the first message twice; `remind` goes only to tables that got it and have not chosen.
- Venue portal: a table carries `bottles` `[{ name, qty }]` and `mixers`, and the event `prep` (all tables added up). The guest's own note, prices and link keys never reach the venue.

## CRM → Bird contacts (no migration needed; new key groups)
Everyone added to the CRM is also a contact in Bird, matched by phone number in E.164. Code: `netlify/functions/lib/birdsync.mjs`; scheduled function `netlify/functions/bird-sync.mjs` (every five minutes, live site only); HQ → CRM → Bird senkronu.

| Key | Content |
|---|---|
| `birdsync/meta` | `since`: when the link was switched on. Only people added to the CRM after it are handed over at once |
| `birdsync/c/<contactId>` | The person is in Bird: `p` (hash of the number that was handed over), `birdId`, `how` (`created` / `updated`), `at` |
| `birdsync/recent` | The last 30 people handed over at once: `rows[]` `{ id, how, at }` |
| `birdq/<contactId>` | Waiting: the remainder of a big import, or a call Bird did not answer (`tries`, at most 6) |
| `birdfail/<contactId>` | Could not be added: `code` (`invalid` number / `api` error), `reason`, `at`. Özet warns while any exist (`bird-sync`) |
| `birdruns/<startedAt>` | One nightly (`night`) or hand-started (`manual`) check: window `from`–`to`, `total`, `checked`, `existed`, `added[]` ids, `failed[]` `{ id, code, reason }`, `nophone`, `pending[]`, `finishedAt` |
| `birdnight/<YYYY-MM-DD>` | That night's run was started (one a day) |

- The only call made to Bird: `PATCH /workspaces/<ws>/contacts/identifiers/phonenumber/<+E.164>` with `attributes` `{ firstName, lastName }` and, when the card has one, `addIdentifiers` `[{ emailaddress }]`. 201 = added, 200 = was there and updated. No message, no list, no delete.
- At once: every write of `contacts/<id>` is noticed by the store (`takeTouched`); as the request ends, cards made after `since` and not yet handed over with their current number go to Bird (20 per request, the rest queued). Off on preview deploys.
- Nightly: the first tick after 00:00 Europe/Istanbul (made up for until 06:00) takes everyone with `createdAt` in the 24 hours before midnight and puts each to Bird again.
- Records hold CRM ids only; names and numbers are read from the card when the log is shown. A KVKK erasure removes the person's `birdsync/c`, `birdq` and `birdfail` records; the contact in Bird is removed by hand in Bird.
- HQ: `GET /api/hq/contacts/bird` (log), `POST …/run`, `POST …/retry`, `POST …/dismiss { id }`.

## Sign-in with a fingerprint: passkeys (no migration needed; new key groups)

- `passkey/<uid>`: `{ keys: [{ pid, id, jwk, counter, synced, name, createdAt, lastAt }] }`. A person's passkeys (`uid` is `owner` or a member id). `id` is the credential id the device made, `jwk` its public key (the private half never leaves the device), `pid` the short id the Güvenlik screen uses. At most 8 per person.
- `pkId/<hash of credential id>`: `{ uid, at }`. Whose a credential is, so sign-in needs no e-mail first.
- `pkChal/<challenge>`: `{ kind: 'reg' | 'auth', uid?, at, exp }`. One challenge, good for five minutes and one answer.
- None of the three is written to backups. Resetting a person's authenticator, or deleting the member, removes their passkeys.

## HQ on the phone: installable app and notifications (no migration needed; new key groups)

- HQ is installable from `/hq` (`site/hq.webmanifest`); `site/hq-sw.js` shows the notifications and opens the screen a tapped one points to. It caches nothing.
- `config/pushKeys`: `{ jwk, at }`. The key pair that signs every push (VAPID). Made by the server on first use, per store (live and preview each have their own); the private half is never returned by any route and, like the rest of `config/`, is left out of backups.
- `push/<uid>/<id>`: `{ id, uid, endpoint, keys: { p256dh, auth }, name, createdAt, updatedAt }`. One device of one person (`uid` is `owner` or a member id; `id` is a hash of the push address). The address must belong to a browser push service (Google, Apple, Mozilla, Microsoft); anything else is refused. One phone belongs to one person: whoever switches notifications on takes it over. Removed when the push service says the device is gone, on "Çıkış", by the person, or with the member. Not written to backups.
- `pushPrefs/<uid>`: `{ off: [kind…], updatedAt }`. The kinds a person switched off (`rsvp`, `ticket`, `request`, `table`, `enquiry`, `message`, `team`, `system`).
- `health/pushed/<day>/<code>`: a health problem already sent to the owner's phone that day (the e-mail keeps its own marks under `health/alerted/`).
- Who hears what follows the role (`kindsFor` in push.mjs uses the menu's `screens()`); a member limited to some events hears only about those, and nobody is told about their own action. Messages are queued during a request (`pushQueue`) and sent as it ends (`flushPush`), encrypted for the device (RFC 8291) with Node's crypto: no outside service, no environment variable.
- HQ: `GET /api/hq/me/push` (key, own devices, kinds), `POST` (add this device), `PUT …/prefs { off }`, `POST …/test`, `DELETE …/<id>`.
