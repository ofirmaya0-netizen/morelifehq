# KDV and the legal steps of a ticket sale (python3 tests/sale_kdv_legal.py; the browser part needs Playwright):
# the KDV inside every total, worked out like the invoice; the summary shown right before the buyer accepts the terms;
# the payment obligation; the seller; the order e-mail as the buyer's durable copy of what they accepted; the order page;
# the sale texts (KDV, e-Arşiv, iyzico or Tami, mediation before a consumer court, how the contract is kept).
import sys, os, re, json, asyncio, threading, http.server, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
MAILS = []
class Mail(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        MAILS.append(json.loads(self.rfile.read(int(self.headers['content-length']))))
        self.send_response(200); self.send_header('content-type', 'application/json'); self.end_headers(); self.wfile.write(b'{"id":"m1"}')
    def log_message(self, *a): pass
srvm = http.server.ThreadingHTTPServer(('127.0.0.1', 8991), Mail); threading.Thread(target=srvm.serve_forever, daemon=True).start()
os.environ.update(RESEND_API_KEY='re', EMAIL_FROM='bilet@example.com', EMAIL_API_URL='http://127.0.0.1:8991/emails')
from harness import *

sp = lambda x: (x or '').replace('\xa0', ' ').replace('&nbsp;', ' ')  # no-break spaces read as spaces
def kdv(gross, rate):  # what lib/vat.mjs and the invoice do: KDV taken out of a line total, to the kuruş
    g = round(gross, 2); return round(g - round(g / (1 + rate / 100), 2), 2) if rate > 0 and g > 0 else 0

async def browser(slug, pay, check_order):
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(); errs = []
        ctx = await b.new_context(viewport={'width': 420, 'height': 900}, locale='tr-TR')
        await ctx.add_init_script("try { localStorage.setItem('ml-lang', 'tr'); } catch (e) {}")  # the visitor chose Türkçe
        async def relay(route):
            try: r = await ctx.request.fetch(route.request.url.replace('https://morelife.events', B), method=route.request.method, data=route.request.post_data); await route.fulfill(response=r)
            except Exception: await route.abort()
        await ctx.route('https://morelife.events/**', relay)
        await ctx.route(re.compile(r'https://(open\.spotify|www\.google|www\.googletagmanager)\.com/.*'), lambda r: r.abort())
        pg = await ctx.new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' and 'favicon' not in m.text and 'Failed to load resource' not in m.text else None)
        await pg.goto(B + '/tickets/' + slug); await pg.wait_for_timeout(1200)
        shop = await pg.inner_text('#g-shop')
        ok('list: prices say all taxes are included', 'Fiyatlara tüm vergiler dâhildir.' in shop, shop[:400])
        ok('list: the service fee paid on top is shown next to the price', '+ ₺75 hizmet bedeli' in shop, shop[:400])
        await pg.click('#g-shop [data-inc]'); await pg.wait_for_timeout(200); await pg.click('#g-shop [data-inc]'); await pg.wait_for_timeout(300)
        await pg.click('#g-shop [data-next]'); await pg.wait_for_timeout(500)
        rv = sp(await pg.text_content('#g-shop .sh-review'))
        ok('summary before the terms: what is bought and what it costs', 'Sipariş özeti' in rv and '2 × Genel Giriş' in rv and 'Hizmet bedeli' in rv and '₺150' in rv and 'Ödenecek toplam' in rv and '₺3.150' in rv, rv)
        vf = pg.locator('#g-shop .sh-review details.sh-vat')
        ok('summary: "all taxes included" in view; the KDV per rate in a fold under it, closed', await vf.count() == 1 and not await vf.evaluate('d => d.open') and sp(await pg.inner_text('#g-shop .sh-review .sh-vat summary')) == 'Tüm vergiler dâhil')
        await pg.click('#g-shop .sh-review .sh-vat summary'); await pg.wait_for_timeout(150)
        vt = sp(await vf.inner_text())
        ok('summary: opened, the fold shows the KDV as the invoice will', 'KDV %20: ₺25' in vt and 'KDV %10: ₺272,73' in vt, vt)
        ok('summary: event, date and venue', 'KDV Gecesi' in rv and '2027' in rv and 'Alice' in rv, rv)
        ok('summary: no right of withdrawal stays in view', 'Cayma hakkı yok' in rv and 'm. 15' in rv, rv)
        ok('summary: seller and delivery are not in it (they are one tap away)', 'Satıcı' not in rv and 'E-bilet' not in rv and '6130505040' not in rv, rv)
        tf = pg.locator('#sh-terms-d')
        tfs = sp(await pg.inner_text('#sh-terms-d summary'))
        ok('the fold under the summary: seller, terms of sale and refund policy, closed', tfs == 'Satıcı, satış koşulları ve iade politikası' and not await tf.evaluate('d => d.open'), tfs)
        tft = sp(await tf.text_content())
        ok('that fold holds the seller with tax number, delivery and the texts', 'Ofir Maya' in tft and '6130505040' in tft and 'Teslimat' in tft and 'E-bilet' in tft and '1. Taraflar' in tft and 'İade' in tft, tft[:300])
        order_ok = await pg.evaluate("""() => { const f = document.getElementById('sh-form'), kids = [...f.children], i = (sel) => kids.findIndex((k) => k.matches(sel));
          return [i('.sh-review'), i('#sh-terms-d'), i('label[for=sh-terms]'), i('.sh-oblig'), i('button[type=submit]')]; }""")
        ok('order on the page: summary, the fold, the terms box, the payment obligation, the button', order_ok[0] >= 0 and order_ok[0] < order_ok[1] < order_ok[2] < order_ok[3] < order_ok[4], order_ok)
        ok('upper-case labels follow Turkish capitals (İ)', await pg.get_attribute('#g-shop .sh-review-k', 'lang') == 'tr' and await pg.get_attribute('#g-shop .sh-stub-eye', 'lang') == 'tr')
        ob = await pg.inner_text('#g-shop .sh-oblig')
        ok('the payment obligation is stated before the button', 'ödeme yükümlülüğü' in ob, ob)
        stub = sp(await pg.text_content('#g-shop .sh-fold .sh-stub')) if await pg.locator('#g-shop .sh-fold .sh-stub').count() else ''
        ok('the folded summary at the top says the same', 'KDV %10: ₺272,73' in stub, stub)
        await pg.fill('#sh-first', 'Ada'); await pg.fill('#sh-last', 'Yılmaz'); await pg.fill('#sh-email', 'ada.ui@ornek.com'); await pg.fill('#sh-phone', '5321234567')
        await pg.select_option('select[name=dobDay]', '15'); await pg.select_option('select[name=dobMonth]', '6'); await pg.select_option('select[name=dobYear]', '1995'); await pg.select_option('select[name=gender]', 'female')
        await pg.check('#sh-terms'); await pg.click('#sh-form button[type=submit]'); await pg.wait_for_url('**/pay/test?o=*', timeout=8000)
        tok = pg.url.split('o=')[-1]; pay(tok)
        await order_page(pg, tok); check_order(tok)
        ok('no script errors', not errs, errs[:3])
        await b.close()

async def order_page(pg, tok):
    await pg.goto(B + '/order?t=' + tok); await pg.wait_for_timeout(900)
    sm = sp(await pg.inner_text('.sh-sum'))
    ok('order page: total with the KDV inside it', '₺3.150' in sm and 'Tüm vergiler dâhil' in sm and 'KDV %10: ₺272,73' in sm and 'KDV %20: ₺25' in sm, sm)
    await pg.click('details.sh-terms summary'); await pg.wait_for_timeout(200)
    tx = await pg.inner_text('details.sh-terms')
    ok('order page: the seller and the texts accepted, with the date', 'Satıcı ve satış koşulları' in tx and '6130505040' in tx and 'Ön Bilgilendirme Formu' in tx and 'Mesafeli Satış Sözleşmesi' in tx and 'tarihinde onayladınız' in tx and 'cayma hakkı yoktur' in tx, tx)

srv = start()
try:
    a = C(); anon = C(); a.req('/api/hq/login', 'POST', {'email': 'admin@example.com', 'password': 'test-password-123'})
    st, j, _ = a.req('/api/hq/events', 'POST', {'title': 'KDV Gecesi', 'date': '2027-06-20', 'time': '22:00', 'venue': 'Alice', 'city': 'İstanbul'}); eid = j['event']['id']; a.req('/api/hq/events/' + eid + '/publish', 'POST', {})
    slug = a.req('/api/hq/events/' + eid)[1]['event']['slug']; T = '/api/hq/tickets/' + eid; INV = '/api/hq/invoices'
    ga = a.req(T + '/types', 'POST', {'name': 'Genel Giriş', 'price': 1500, 'stock': 50, 'max': 6})[1]['type']['id']
    tb = a.req(T + '/types', 'POST', {'name': 'Masa', 'price': 10000, 'stock': 5, 'admits': 4, 'deposit': 2000})[1]['type']['id']
    a.req(T + '/shop', 'PUT', {'enabled': True, 'currency': 'TRY'}); a.req('/api/hq/tickets/settings', 'PUT', {'provider': 'test', 'feeMode': 'buyer', 'feePct': 5, 'feeFixed': 0})
    def form(path, data):
        r = urllib.request.Request(B + path, data=urllib.parse.urlencode(data).encode(), method='POST', headers={'content-type': 'application/x-www-form-urlencoded'})
        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k): return None
        try: resp = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedir).open(r)
        except urllib.error.HTTPError as e: resp = e
        return resp.status
    def buy(items, email, lang='tr', pay=True):
        st, j, _ = anon.req('/api/public/checkout', 'POST', {'slug': slug, 'items': items, 'name': 'Ada Yılmaz', 'email': email, 'terms': True, 'lang': lang})
        if st != 200: return None
        tok = j['url'].split('=')[-1]
        if pay: form('/api/public/pay/test?o=' + tok, {'result': 'ok'})
        return tok
    order = lambda tok: anon.req('/api/public/order?t=' + tok)[1]
    mails_to = lambda addr: [m for m in MAILS if m['to'] == [addr]]

    # ---------- the shop says which KDV rates apply ----------
    sh = anon.req('/api/public/shop?slug=' + slug)[1]
    ok('shop: the KDV rates of the invoice, 20 % by default', sh['vat'] == {'ticket': 20, 'fee': 20}, sh.get('vat'))
    ok('shop: the sale texts name the payment institutions and mediation', 'iyzico ya da Tami' in sh['terms'] and 'arabulucuya' in sh['terms'] and '73/A' in sh['terms'] and 'iyzico’nun' not in sh['terms'], sh['terms'][:200])
    ok('shop: the contract says KDV is shown, an e-Arşiv invoice is issued, and how the contract is kept', 'içindeki KDV' in sh['terms'] and 'e-Arşiv fatura' in sh['terms'] and 'ödeme yükümlülüğü' in sh['terms'] and 'sipariş onay e-postasıyla' in sh['terms'])
    ok('shop: the seller, with the tax number', '6130505040' in sh['seller'] and 'Ofir Maya' in sh['seller'])
    st, j, _ = a.req(INV + '/settings', 'PUT', {'mode': 'manual', 'ticketVat': 10, 'feeVat': 20}); ok('invoice settings: tickets 10 %, service fee 20 %', st == 200 and j['settings']['ticketVat'] == 10, j)
    ok('shop: the rates follow the invoice settings', anon.req('/api/public/shop?slug=' + slug)[1]['vat'] == {'ticket': 10, 'fee': 20})

    # ---------- a paid order: KDV on the order page equals the invoice's ----------
    tok1 = buy([{'typeId': ga, 'qty': 2}], 'ada@x.com', 'tr'); d1 = order(tok1); o1 = d1['order']
    want = {'total': round(kdv(3000, 10) + kdv(150, 20), 2), 'parts': [{'rate': 20, 'amount': kdv(150, 20)}, {'rate': 10, 'amount': kdv(3000, 10)}]}
    ok('order: total 3,000 + 150 service fee', o1['status'] == 'paid' and o1['total'] == 3150 and o1['fee'] == 150, o1)
    ok('order: the KDV inside it, per rate (10 % on tickets, 20 % on the fee)', o1['vat'] == want, (o1['vat'], want))
    inv = [x for x in a.req(INV + '?status=')[1]['invoices'] if x['orderNo'] == o1['no']][0]
    ok('order KDV is the invoice KDV, to the kuruş', inv['vat'] == o1['vat']['total'] and inv['total'] == o1['total'], (inv['vat'], o1['vat']))
    ok('order page: the seller and when the texts were accepted', '6130505040' in d1['seller'] and re.match(r'^\d{4}-\d\d-\d\dT', o1['acceptedAt'] or ''), (d1.get('seller'), o1.get('acceptedAt')))

    # ---------- deposit: only what is paid now carries KDV now ----------
    tok2 = buy([{'typeId': tb, 'qty': 1}], 'masa@x.com', 'en'); o2 = order(tok2)['order']
    want2 = round(kdv(2000, 10) + kdv(100, 20), 2)
    ok('deposit order: 2,000 now + 100 fee, 8,000 at the venue', o2['total'] == 2100 and o2['due'] == 8000, o2)
    ok('deposit order: KDV on what is paid now, as on its invoice', o2['vat']['total'] == want2 and [x for x in a.req(INV + '?status=')[1]['invoices'] if x['orderNo'] == o2['no']][0]['vat'] == want2, o2['vat'])

    # ---------- the order e-mail: the buyer's durable copy ----------
    m1 = mails_to('ada@x.com'); m1 = [m for m in m1 if m['subject'].startswith('Biletlerin')]
    ok('order mail sent', len(m1) == 1, [m['subject'] for m in MAILS])
    h, t = sp(m1[0]['html']), m1[0]['text']
    ok('mail: what was bought and paid, KDV per rate', '2 × Genel Giriş' in h and 'Hizmet bedeli' in h and 'Ödenen toplam' in h and '₺3.150' in h and 'KDV %10: ₺272,73' in h and 'KDV %20: ₺25,00' in h, h[h.find('Ödenen'):h.find('Ödenen') + 600])
    ok('mail: the seller with address and tax number', 'Satıcı' in h and '6130505040' in h and 'Beşiktaş' in h)
    ok('mail: the accepted texts in full, with the date accepted', 'Ön Bilgilendirme Formu' in h and 'tarihinde elektronik ortamda onayladın' in h and 'İptal ve iade koşulları' in h and 'Mesafeli Satış Sözleşmesi' in h and 'arabulucuya' in h and '1. Taraflar' in h and 'Masa depozitosu' in h)
    ok('mail: no right of withdrawal, said plainly', 'Cayma hakkı yok.' in h and '15. maddesi' in h)
    ok('mail: the e-Arşiv invoice follows separately', 'e-Arşiv faturası' in h)
    ok('mail: the plain-text part carries the same', 'Ödenen toplam: ₺3.150' in t and 'KDV %10' in t and 'SATICI' in t and 'MESAFELİ SATIŞ SÖZLEŞMESİ' in t and 'İPTAL VE İADE KOŞULLARI' in t, t[:400])
    m2 = [m for m in mails_to('masa@x.com') if m['subject'].startswith('Your tickets')]
    h2 = sp(m2[0]['html']) if m2 else ''
    ok('English mail: totals, VAT, deposit rest, and the Turkish texts labelled as such', 'Total paid' in h2 and 'VAT 10%' in h2 and 'Rest, paid at the venue' in h2 and 'No right of withdrawal.' in h2 and 'Distance sales agreement (Turkish)' in h2 and 'deposit' in h2, h2[:300])
    # a ticket handed to someone else: their mail has no order total or contract
    tk = order(tok1)['tickets'][1]['id']
    st, j, _ = anon.req('/api/public/ticket', 'POST', {'o': tok1, 'ticketId': tk, 'name': 'Can Demir', 'email': 'can@x.com'})
    mt = mails_to('can@x.com')
    ok('a transferred ticket: no order total, no contract in that mail', st == 200 and len(mt) == 1 and 'Ödenen toplam' not in mt[0]['html'] and 'Total paid' not in mt[0]['html'] and 'Mesafeli Satış Sözleşmesi' not in mt[0]['html'], (st, j))
    # HQ's preview of the order mail is the same mail
    oid = [x for x in a.req(T + '/orders')[1]['orders'] if x['no'] == o1['no']][0]['id']; pv = a.req(T + '/orders/' + oid + '/preview')[1]
    ok('HQ mail preview shows the summary and the texts too', 'Ödenen toplam' in pv['html'] and 'Mesafeli Satış Sözleşmesi' in pv['html'], pv.get('subject'))

    # ---------- KDV 0 %: only "all taxes included" ----------
    a.req(INV + '/settings', 'PUT', {'ticketVat': 0, 'feeVat': 0})
    tok3 = buy([{'typeId': ga, 'qty': 1}], 'sifir@x.com', 'tr'); o3 = order(tok3)['order']
    h3 = [m for m in mails_to('sifir@x.com') if m['subject'].startswith('Biletlerin')][0]['html']
    ok('KDV 0 %: no KDV part, the mail says only that all taxes are included', o3['vat'] == {'total': 0, 'parts': []} and 'Tüm vergiler dâhil' in h3 and 'KDV %' not in h3, o3['vat'])
    a.req(INV + '/settings', 'PUT', {'ticketVat': 10, 'feeVat': 20})

    # ---------- the payment step (Tami pending) ----------
    a.req('/api/hq/tickets/settings', 'PUT', {'provider': 'tami'})
    st, j, _ = anon.req('/api/public/checkout', 'POST', {'slug': slug, 'items': [{'typeId': ga, 'qty': 2}], 'name': 'Ada Yılmaz', 'email': 'tami@x.com', 'terms': True, 'lang': 'tr'})
    st, ph, _ = anon.req('/pay/card?o=' + j['url'].split('o=')[-1], raw=True); ph = sp(ph)
    ok('payment step: the KDV inside the total in a fold, both languages', st == 200 and '<details class="ps-vat">' in ph and 'İçindeki KDV %20: ₺25' in ph and 'KDV %10: ₺272,73' in ph and 'VAT 10%: ₺272.73' in ph, ph[ph.find('ps-total'):ph.find('ps-total') + 500])
    ok('payment step: the payment obligation before the pay button', 'ödeme yükümlülüğü doğurur' in ph and ph.find('ödeme yükümlülüğü') < ph.find('disabled aria-disabled'))
    ok('payment step: no right of withdrawal in view with the total, before the pay button', 0 < ph.find('Cayma hakkı yok') < ph.find('disabled aria-disabled') and ph.find('ps-total') < ph.find('Cayma hakkı yok'))
    ok('payment step: the seller', 'Satıcı' in ph and '6130505040' in ph)
    a.req('/api/hq/tickets/settings', 'PUT', {'provider': 'test'})

    # ---------- the site's sale and privacy texts ----------
    st, home, _ = anon.req('/', raw=True)
    sec = lambda vid: home[home.find('id="' + vid + '"'):home.find('</section>', home.find('id="' + vid + '"'))]
    ms, ob, kv = sec('v-mesafeli-satis'), sec('v-on-bilgilendirme'), sec('v-kvkk')
    ok('contract: mediation before a consumer court, the THH for small claims', 'arabulucuya başvurulması zorunludur' in ms and '73/A' in ms and 'Tüketici Hakem Heyeti' in ms)
    ok('contract: KDV shown, e-Arşiv invoice, payment obligation, iyzico or Tami, how it is kept', 'içindeki KDV' in ms and 'e-Arşiv fatura' in ms and 'ödeme yükümlülüğü' in ms and 'iyzico ya da Tami' in ms and 'Sözleşme metni ve sipariş kayıtları' in ms and 'iyzico’nun' not in ms)
    ok('pre-information: steps to order, correcting mistakes, language and keeping the contract', 'Siparişin verilmesi, düzeltilmesi ve sözleşmenin saklanması' in ob and 'Biletleri değiştir' in ob and 'Türkçe düzenlenir' in ob and 'arabulucuya' in ob and '10. Kişisel veriler' in ob)
    ok('pre-information: KDV inside the total, no extra charge', 'KDV dâhil tüm vergiler dâhil' in ob and 'bunun dışında ek bir bedel alınmaz' in ob)
    ok('privacy notice: both payment institutions by their legal names', 'İyzi Ödeme ve Elektronik Para Hizmetleri A.Ş.' in kv and 'Garanti Ödeme ve Elektronik Para Hizmetleri A.Ş.' in kv and '24 Aralık 2026' in kv)
    ok('legal pages carry the new date', '17 Aralık 2026' in ms and '17 Aralık 2026' in ob)

    # ---------- in a browser ----------
    try:
        import playwright  # noqa
        has_pw = True
    except Exception:
        has_pw = False
    if has_pw:
        def check_order(tok):
            sv = order(tok)['order']
            ok('the summary before payment matched what was charged', sv['total'] == 3150 and sv['vat'] == want, sv.get('vat'))
        asyncio.run(browser(slug, lambda tok: form('/api/public/pay/test?o=' + tok, {'result': 'ok'}), check_order))
    else:
        print('SKIP browser part (no Playwright)')
finally:
    srv.terminate(); srvm.shutdown()
print('%d/%d passed' % (sum(R), len(R)))
sys.exit(0 if all(R) else 1)
