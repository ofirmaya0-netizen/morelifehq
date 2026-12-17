# The Turkish option in a browser: the TR / EN switch, pages swapped before their scripts run, texts drawn later swapped as
# they appear, the choice kept across pages and shared with the ticket shop (python3 tests/i18n_ui.py). Needs Playwright.
import sys, os, re, asyncio
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
from playwright.async_api import async_playwright

async def main():
    srv = start()
    try:
        a = C(); a.req('/api/hq/login', 'POST', {'email': 'admin@example.com', 'password': 'test-password-123'})
        st, j, _ = a.req('/api/hq/events', 'POST', {'title': 'Gece Bir', 'date': '2027-03-20', 'time': '22:00', 'venue': 'Indochine', 'city': 'Istanbul'}); eid = j['event']['id']
        a.req('/api/hq/events/' + eid, 'PUT', {'artist': 'Francis Mercier', 'doors': '21:00', 'ageLimit': '21'}); a.req('/api/hq/events/' + eid + '/publish', 'POST', {})
        slug = a.req('/api/hq/events/' + eid)[1]['event']['slug']; T = '/api/hq/tickets/' + eid
        ty = a.req(T + '/types', 'POST', {'name': 'General', 'price': 1500, 'stock': 50, 'max': 6})[1]['type']['id']; a.req(T + '/shop', 'PUT', {'enabled': True, 'currency': 'TRY'})
        a.req('/api/hq/tickets/settings', 'PUT', {'provider': 'tami'})
        st, j, _ = C().req('/api/public/checkout', 'POST', {'slug': slug, 'items': [{'typeId': ty, 'qty': 1}], 'name': 'Ada Yılmaz', 'email': 'ada@x.com', 'terms': True, 'lang': 'en'})
        async with async_playwright() as p:
            b = await p.chromium.launch(); errs = []
            ctx = await b.new_context(viewport={'width': 1360, 'height': 900}, locale='tr-TR')
            async def relay(route):  # the site's script asks morelife.events for events when served elsewhere
                try: r = await ctx.request.fetch(route.request.url.replace('https://morelife.events', B), method=route.request.method, data=route.request.post_data); await route.fulfill(response=r)
                except Exception: await route.abort()
            await ctx.route('https://morelife.events/**', relay)
            await ctx.route(re.compile(r'https://(open\.spotify|www\.google|www\.googletagmanager)\.com/.*'), lambda r: r.abort())
            pg = await ctx.new_page()
            pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' and 'favicon' not in m.text and 'Failed to load resource' not in m.text else None)
            nav = lambda: pg.inner_text('.nav [data-nav="events"]')

            await pg.goto(B + '/'); await pg.wait_for_timeout(600)
            ok('English by default, even in a Turkish browser', await nav() == 'Events' and await pg.get_attribute('html', 'data-ui-lang') == 'en')
            ok('the switch sits in the menu bar, EN pressed', await pg.get_attribute('.nav .ml-lang [data-ml-lang="en"]', 'aria-pressed') == 'true')
            await pg.click('.nav .ml-lang [data-ml-lang="tr"]'); await pg.wait_for_load_state('load'); await pg.wait_for_timeout(700)
            ok('TR: the page reloads in Turkish', await nav() == 'Etkinlikler' and await pg.get_attribute('html', 'data-ui-lang') == 'tr' and 'Müziğe yakın kalın.' in await pg.inner_text('.float-card'))
            ok('TR: the choice is kept for the ticket shop too', await pg.evaluate("localStorage.getItem('ml-lang')") == 'tr')
            ok('TR: a sentence with styled words keeps its styling', 'Birlikte' in (await pg.inner_text('.statement')).replace('\n', ' ') and await pg.locator('.statement .serif.accent').count() >= 2)
            await pg.goto(B + '/#tickets'); await pg.wait_for_timeout(1500)
            t = await pg.inner_text('#v-tickets')
            ok('TR: texts the page script draws later are Turkish too', 'Sırada' in t and 'Başlangıç ₺1.500' in t and 'Satın alma nasıl işler' in t, t[:300])
            await pg.goto(B + '/#contact'); await pg.wait_for_timeout(900); await pg.click('form[data-form="contact"] button[type=submit]'); await pg.wait_for_timeout(300)
            fm = await pg.text_content('form[data-form="contact"]')
            ok('TR: form labels and messages are Turkish', 'Ad soyad' in fm and 'Talebi gönder' in fm and 'Full name' not in fm, fm[:200])
            await pg.goto(B + '/events/' + slug); await pg.wait_for_timeout(1200)
            ok('TR: event page swapped before its scripts ran', 'Kapı açılışı 21:00' in await pg.inner_text('.g-meta') and await pg.is_visible('.ml-lang.ml-float'))
            ok('TR: names keep their own capitals (no Turkish dotted I in INDOCHINE)', await pg.get_attribute('.g-where', 'lang') is None)
            ok('TR: the shop follows the choice and its own switch is hidden', await pg.is_hidden('.sh-lang') and 'Biletler' in await pg.inner_text('#g-shop'))
            # the whole buyer path a payment provider's reviewer takes, in Turkish: + , Devam et, details, payment step
            for page_path in ['/tickets/' + slug, '/events/' + slug]:
                await pg.goto(B + page_path); await pg.wait_for_timeout(1200)
                await pg.click('#g-shop [data-inc]'); await pg.wait_for_timeout(300)
                ok('TR ' + page_path.split('/')[1] + ': + adds a ticket and offers Devam et', await pg.inner_text('#g-shop .sh-qty output') == '1' and await pg.locator('#g-shop [data-next]').count() == 1)
            await pg.click('#g-shop [data-next]'); await pg.wait_for_timeout(400)
            await pg.fill('#sh-first', 'Ada'); await pg.fill('#sh-last', 'Yılmaz'); await pg.fill('#sh-email', 'ada@ornek.com'); await pg.fill('#sh-phone', '5321234567')
            await pg.select_option('select[name=dobDay]', '15'); await pg.select_option('select[name=dobMonth]', '6'); await pg.select_option('select[name=dobYear]', '1995'); await pg.select_option('select[name=gender]', 'female')
            await pg.check('#sh-terms'); await pg.click('#sh-form button[type=submit]'); await pg.wait_for_url('**/pay/card?o=*', timeout=8000); await pg.wait_for_timeout(400)
            ok('TR: details and the accepted terms lead to the payment step', await pg.is_visible('#pay-step h1 [data-l="tr"]') and 'Genel' not in pg.url and await pg.is_disabled('#pay-step .btn'))
            await pg.goto(B + '/urun-ve-hizmetler'); await pg.wait_for_timeout(700)
            ok('TR: the products page shows the Turkish text only', await pg.is_visible('#v-urun-ve-hizmetler .legal[lang="tr"]') and await pg.is_hidden('#v-urun-ve-hizmetler [data-l="en"]'))
            tok = j['url'].split('o=')[-1]
            await pg.goto(B + '/pay/card?o=' + tok); await pg.wait_for_timeout(600)
            ok('payment step: the visitor’s kept choice wins over the order’s language', await pg.is_visible('h1 [data-l="tr"]') and await pg.is_hidden('h1 [data-l="en"]'))
            await pg.click('.ml-lang [data-ml-lang="en"]'); await pg.wait_for_load_state('load'); await pg.wait_for_timeout(500)
            ok('payment step: EN shows the English text', await pg.is_visible('h1 [data-l="en"]') and await pg.is_hidden('h1 [data-l="tr"]') and await pg.is_disabled('#pay-step .btn'))
            await pg.goto(B + '/?lang=tr'); await pg.wait_for_timeout(500)
            ok('?lang=tr in a link turns Turkish on and keeps it', await nav() == 'Etkinlikler' and await pg.evaluate("localStorage.getItem('ml-lang')") == 'tr')
            await pg.set_viewport_size({'width': 390, 'height': 800}); await pg.goto(B + '/'); await pg.wait_for_timeout(500)
            ok('phone: the switch stays in the bar next to Menu', await pg.is_visible('.nav .ml-lang') and await pg.inner_text('.nav-toggle') == 'Menü')
            await pg.click('.nav-toggle'); await pg.wait_for_timeout(500); await pg.click('#menu .ml-lang [data-ml-lang="en"]'); await pg.wait_for_load_state('load'); await pg.wait_for_timeout(500)
            ok('phone: the menu has the switch too', await pg.inner_text('.nav-toggle') == 'Menu')
            ok('no script errors', not errs, errs[:5])
            await b.close()
    finally:
        srv.terminate()
    print(f"{sum(R)} / {len(R)} passed"); sys.exit(0 if all(R) else 1)
asyncio.run(main())
