# App Store kaydı

Bundle ID: `events.morelife.club` · SKU: `morelife-club-ios` · Yalnızca iPhone, iOS 16+

## App Store Connect alanları

| Alan | Türkçe | English |
|---|---|---|
| İsim (30) | More Life Club | More Life Club |
| Alt başlık (30) | Üyelere özel geceler | Nights for members |
| Anahtar kelimeler (100) | gece,kulüp,etkinlik,üyelik,concierge,istanbul,bodrum,mykonos,atina,müzik,misafir listesi,parti | nightlife,club,events,membership,concierge,istanbul,bodrum,mykonos,athens,music,guest list,party |
| Kategori | Yaşam Tarzı, ikinci: Eğlence | Lifestyle, second: Entertainment |
| Destek adresi | https://morelife.events/contact | aynı |
| Gizlilik politikası | https://morelife.events/gizlilik | aynı |
| Fiyat | Ücretsiz, uygulama içi satın alma yok | |

İsim başka bir app'te kullanılıyorsa sırayla: "More Life Members", "More Life: Members Club".

### Açıklama (TR)

More Life Club üyeleri için.

Gecelerin, kartın ve concierge'in tek yerde. Yerini ayır, kapıda kartını göster, gerisini geceye bırak.

GECELER
Sıradaki geceleri gör, yerini ayır, bir misafir davet et.

KART
Kapıda tek kart. Bağlantı olmasa da açılır.

THE KEYS
Masa, tekne, transfer ya da bütün bir gün. Yaz, concierge'in seçenekleriyle dönsün.

HARİTA
İstanbul, Bodrum, Mykonos ve Atina'da sevdiğimiz yerler.

FİLM
Gece boyunca on iki poz. Kimse bakamaz, ertesi gün öğlen hep birlikte açılır.

Üyelik başvuruyla ya da kişisel davetle başlar; her başvuruya biz bakarız. App'e üyeliğindeki e-postayla girersin. 18 yaş ve üzeri içindir.

### Description (EN)

For members of the More Life Club.

Your nights, your card and your concierge in one place. Reserve your place, show your card at the door, and leave the rest to the night.

NIGHTS
See what is next, reserve your place, bring one guest.

CARD
One card at the door. It opens without a connection, too.

THE KEYS
A table, a boat, a transfer or a whole day. Write to your concierge and choose from what comes back.

MAP
The places we love in Istanbul, Bodrum, Mykonos and Athens.

FILM
Twelve shots a night. Nobody can look until noon the next day, when they open for everyone who was there.

Membership starts with an application or a personal invitation, and we read every application ourselves. Sign in with the email of your membership. For people aged 18 and over.

## Gizlilik etiketleri (App Privacy)

Takip: yok. Hepsi "kimliğe bağlı", amaç "uygulama işlevi":
isim, e-posta, telefon, kullanıcı kimliği, cihaz kimliği (bildirim adresi), fotoğraflar, diğer kullanıcı içeriği (profil, geceye verilen not), müşteri desteği (concierge yazışması), satın alma geçmişi (üyelik ödemeleri).
Yaklaşık konum: yalnızca üye “Kim yakında?”yı açarsa, yaklaşık 1 km'ye yuvarlanmış olarak ve süre bitince silinerek. Kesin konum toplanmaz.
Başvuruda alınan doğum tarihi ve cinsiyet de sunucuda durur: "Diğer veri türleri" altında bildir.

## Yaş sınırı

Alkol göndermesi var, kullanıcı içeriği var (fotoğraf, profil cümlesi), üyeler arasında serbest mesajlaşma yok. Üyelik 18+ olduğu için anket sonucu daha düşük çıkarsa 18+ olarak yükselt.

## İnceleme notu (App Review Information → Notes)

> More Life Club is the members' app of More Life, an event company in Istanbul. Members are accepted personally; there is no sign-up in the app.
>
> Sign in: enter the demo email below, tap "Send the code", then enter the code below. For this account no email is sent and the code is always the same.
>
> The membership is for real-world events and a human concierge. The app has no in-app purchases and unlocks no paid digital content. Tickets to real events (guideline 3.1.3(e)) are bought on our website, which opens in the browser.
>
> User content: photographs are taken at an event and open the next day to people who were there. Every photograph has Report (hidden at once, then reviewed by our team) and Block. Members can also be blocked from the guest list. Contact: info@morelife.events
>
> Account deletion: Profile → Account → Delete my account.
>
> The camera feature opens only during a night the member was let in to. The demo account has such a night open.

**Göndermeden önce:** deneme üyesinin onaylı ve üyeliği süren bir hesabı olmalı, en az bir gecede yeri bulunmalı. Notun son cümlesi ancak inceleme günlerinde açık bir deneme gecesi varsa ve üye o geceye HQ'dan giriş yapmış görünüyorsa doğrudur; yoksa o cümleyi sil ve kamerayı kısa bir videoyla göster.

Demo e-posta: `CLUB_REVIEW_EMAIL` değeri · Kod: `CLUB_REVIEW_CODE` değeri (Netlify'da belirlenir, bu dosyaya yazma)

## Netlify ortam değişkenleri (canlı)

| Değişken | Nereden |
|---|---|
| `APPLE_TEAM_ID` | developer.apple.com → Membership |
| `APNS_KEY_ID`, `APNS_KEY` | developer.apple.com → Keys → Apple Push Notifications service; `.p8` dosyasının metni |
| `CLUB_REVIEW_EMAIL`, `CLUB_REVIEW_CODE` | Kendin belirle: HQ'dan onaylı bir deneme üyesinin e-postası ve altı haneli bir kod. Yayından sonra sil. |

## Google Maps (Netlify ortam değişkenleri)

console.cloud.google.com → proje → faturalandırma → **Maps JavaScript API** ve **Places API (New)** aç → iki ayrı anahtar:

| Değişken | Kısıtlama |
|---|---|
| `GOOGLE_MAPS_KEY` | Yalnızca Maps JavaScript API. Web sitesi kısıtlaması koyma: üye sayfası adresini Google'a söylemez, iPhone app'inin web adresi yok. Kota: günde 300 harita yükleme. |
| `GOOGLE_PLACES_KEY` | Yalnızca Places API (New). Üyelerin telefonuna gitmez. |

Önizleme için "Deploy Previews", canlı için "Production" kapsamına gir. İkisi de yoksa app kendi haritasını kullanır; mekân saatleri, puan, telefon ve gerçek fotoğraf görünmez.
Sunucu kendi tavanını tutar: ayda 950 mekân bilgisi, 950 fotoğraf. Google, Google Maps kullanan app'lerden gizlilik metninde bunun yazmasını ister: aydınlatma metnine eklet.

## GitHub secrets (TestFlight'a yükleme)

`APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY`: App Store Connect → Users and Access → Integrations → App Store Connect API, Admin yetkili anahtar.
Sonra: `app/RELEASE` dosyasındaki satırı değiştirip `ios-app` dalına gönder. İş yalnızca TestFlight'a yükler, incelemeye göndermez.

## Geliştirme

`cd app && npm ci && npm run sync` (Node 24). Sayfalar `site/member.html` ve `site/pass.html`'den gelir; onlar değişince yeni sürüm gerekir.
