# The site's sections as pages of their own, the not-found page, the sharing picture, and two people saving the same thing at once
# (python3 tests/site_pages.py)
import sys, os, re, asyncio, threading
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv = start()
try:
    a = C(); anon = C(); a.req('/api/hq/login', 'POST', {'email': 'admin@example.com', 'password': 'test-password-123'})
    P = ['events', 'tickets', 'artists', 'gallery', 'references', 'about', 'book', 'partnerships', 'community', 'guide', 'contact']; seen = {}
    for p in P:
        st, h, _ = anon.req('/' + p, raw=True); t = re.search(r'<title>(.*?)</title>', h).group(1); d = re.search(r'<meta name="description" content="([^"]*)', h).group(1); seen[p] = (t, d)
        if not (st == 200 and 'href="https://morelife.events/%s"' % p in h and re.search('class="view[^"]* is-active" id="v-%s"' % p, h) and h.count(' is-active"') == 1 and 50 <= len(d) <= 160 and len(t) <= 60 and 'og:image' in h): ok('page /' + p, False, (st, t, d, len(d)))
    ok('every section answers at its own address, open, with its own title, description and canonical', len({x[0] for x in seen.values()}) == len(P) and len({x[1] for x in seen.values()}) == len(P), seen)
    ok('a trailing slash works too', anon.req('/events/', raw=True)[0] == 200)
    st, h, _ = anon.req('/shop', raw=True); sm = anon.req('/sitemap.xml', raw=True)[1]; ok('the shop opens but stays out of search until it sells', st == 200 and 'content="noindex' in h and '/shop<' not in sm and all('morelife.events/%s<' % p in sm for p in P))
    st, h, _ = anon.req('/boyle-bir-sayfa-yok', raw=True); ok('an unknown address: our own page, in both languages', st == 404 and 'This page does not exist' in h and 'Bu sayfa yok' in h and 'Netlify' not in h)
    ok('a private ticket link is still a ticket page', anon.req('/tickets?t=yok', raw=True)[0] == 404)
    e = a.req('/api/hq/events', 'POST', {'title': 'A Very Long Name For One Particular Night Out', 'date': '2027-06-20', 'time': '22:00', 'venue': 'Four Seasons Private Residences', 'city': 'İstanbul'})[1]['event']; E = '/api/hq/events/' + e['id']; a.req(E + '/publish', 'POST', {}); slug = a.req(E)[1]['event']['slug']
    st, h, _ = anon.req('/events/' + slug, raw=True); t = re.search(r'<title>(.*?)</title>', h).group(1); ok('a long event title is shortened for search, whole words', len(t) <= 60 and t.startswith('A Very Long Name'), t)
    ok('without a picture the logo card is shared, and it exists', '/img/share.png' in h and anon.req('/img/share.png', raw=True)[0] == 200)
    rows = a.req('/api/hq/seo')[1]['rows']; ok('SEO checks: nothing left about pictures or long titles', not [i for r in rows for i in r['issues'] if i['code'] in ('og-image', 'title-long')], [(r['url'], r['issues']) for r in rows])

    # ---------- two people, one event ----------
    ev = a.req(E)[1]['event']; base = {k: ev.get(k) for k in ('title', 'venue', 'description')}
    st, j, _ = a.req(E, 'PUT', {'venue': 'Alice'}); ok('the first save goes in', st == 200)
    st, j, _ = a.req(E, 'PUT', {'title': ev['title'], 'venue': ev['venue'], 'description': 'Yeni', '_base': base}); ok('unchanged fields on an old screen do not undo the other person’s change silently', st == 409 and j['conflict'] == ['venue'] and a.req(E)[1]['event']['venue'] == 'Alice', (st, j))
    st, j, _ = a.req(E, 'PUT', {'description': 'Yeni', '_base': {'description': ev.get('description')}}); ok('different fields: both stay', st == 200 and j['event']['venue'] == 'Alice' and j['event']['description'] == 'Yeni', j)
    st, j, _ = a.req(E, 'PUT', {'venue': 'Klein', '_base': {'venue': ev['venue']}, '_force': True}); ok('saving anyway is the person’s own choice', st == 200 and j['event']['venue'] == 'Klein' and '_base' not in j['event'])
    iv = a.req(E)[1]['event'].get('invite') or {}; a.req(E, 'PUT', {'invite': {'selfCancel': False}}); st, j, _ = a.req(E, 'PUT', {'invite': {'reminders': False}, '_base': {'invite': iv}}); ok('one invite setting does not clash with another', st == 200, j)

    # ---------- two people, one table plan ----------
    p = a.req('/api/hq/events', 'POST', {'title': 'Plan', 'date': '2027-07-01', 'venue': 'Alice'})[1]['event']['id']; V = '/api/hq/venue-links/'
    keys = [a.req(V + 'notes', 'POST', {'event': p, 'name': 'Grup %d' % i, 'people': 2})[1]['table']['key'] for i in range(8)]
    plan = a.req(V + 'plan?event=' + p)[1]; T = [x['id'] for x in plan['plan']['shapes'] if x['k'] == 'table']
    out = []; th = [threading.Thread(target=lambda i=i: out.append(a.req(V + 'plan', 'PUT', {'event': p, 'table': T[i], 'add': {'type': 'table', 'id': keys[i]}})[0])) for i in range(8)]; [x.start() for x in th]; [x.join() for x in th]
    now = a.req(V + 'plan?event=' + p)[1]['assign']; ok('eight people seated at the same moment: all eight stay', out == [200] * 8 and sorted(x['id'] for l in now.values() for x in l) == sorted(keys), (out, now))
    extra = a.req(V + 'notes', 'POST', {'event': p, 'name': 'Geç Kalan', 'people': 2})[1]['table']['key']
    st, j, _ = a.req(V + 'plan', 'PUT', {'event': p, 'table': T[0], 'add': {'type': 'table', 'id': extra}, 'was': []}); ok('a table somebody filled meanwhile: told who sits there, nothing changed', st == 409 and 'Grup 0' in j['error'] and len(a.req(V + 'plan?event=' + p)[1]['assign'][T[0]]) == 1, (st, j))
    st, j, _ = a.req(V + 'plan', 'PUT', {'event': p, 'table': T[0], 'add': {'type': 'table', 'id': extra}, 'was': [keys[0]]}); ok('knowing that, it goes through', st == 200 and len(j['assign'][T[0]]) == 2, (st, j if st != 200 else ''))

    # ---------- in the browser ----------
    from playwright.async_api import async_playwright
    OUT = os.environ.get('SHOTS', '/tmp/shots'); os.makedirs(OUT, exist_ok=True)
    async def ui():
        async with async_playwright() as pw:
            br = await pw.chromium.launch(); errs = []; cx = await br.new_context(viewport={'width': 1360, 'height': 850}); pg = await cx.new_page(); pg.on('pageerror', lambda x: errs.append(str(x)))
            at = lambda: pg.evaluate("location.pathname+location.hash+' '+document.querySelector('.view.is-active').id")
            await pg.goto(B + '/'); await pg.wait_for_timeout(700); await pg.evaluate('window.__same=1'); await pg.click('.nav [data-nav=artists]'); await pg.wait_for_timeout(700); ok('the menu changes the address without loading the page again', await at() == '/artists v-artists' and await pg.evaluate('window.__same') == 1, await at())
            await pg.click('.nav [data-nav=events]'); await pg.wait_for_timeout(700); await pg.click('#events-list a'); await pg.wait_for_timeout(700); u = await at(); ok('a show of the archive opens', u.startswith('/events#event-') and u.endswith('v-event'), u)
            await pg.go_back(); await pg.wait_for_timeout(700); x = await at(); await pg.go_back(); await pg.wait_for_timeout(700); y = await at(); await pg.go_forward(); await pg.wait_for_timeout(700); ok('back and forward', x == '/events v-events' and y == '/artists v-artists' and await at() == '/events v-events', (x, y))
            await pg.goto(B + '/#gallery'); await pg.wait_for_timeout(700); ok('an old address moves to the new one', await at() == '/gallery v-gallery', await at())
            bad = await pg.evaluate("[...document.images].filter(i=>i.complete&&!i.naturalWidth&&i.offsetParent).map(i=>i.src)"); ok('pictures load there', not bad, bad)
            await pg.goto(B + '/kvkk'); await pg.wait_for_timeout(500); await pg.click('.nav [data-nav=about]'); await pg.wait_for_timeout(700); ok('from a legal page too', await at() == '/about v-about', await at())
            await pg.goto(B + '/yok'); await pg.wait_for_timeout(300); await pg.screenshot(path=OUT + '/404.png'); await pg.goto(B + '/events'); await pg.wait_for_timeout(1500); await pg.screenshot(path=OUT + '/site-events.png'); ok('no script errors', not errs, errs)
            hq = await br.new_context(viewport={'width': 1360, 'height': 900}, locale='tr-TR'); await hq.add_cookies([{'name': a.cookie.split('=', 1)[0], 'value': a.cookie.split('=', 1)[1], 'url': B}]); h = await hq.new_page()
            await h.goto(B + '/hq?view=etkinlik&id=' + e['id'] + '&tab=genel'); await h.wait_for_selector('#f-title'); a.req(E, 'PUT', {'venue': 'Sahne'}); await h.fill('#f-title', 'Benim Adım'); await h.click('form:has(#f-title) button[type=submit]'); await h.wait_for_selector('.modal'); await h.wait_for_timeout(400); m = await h.inner_text('.modal'); await h.screenshot(path=OUT + '/cakisma.png'); ok('the question names the field', 'Mekân' in m, m)
            await h.click('.modal [data-x]:not(.scrim)'); await h.wait_for_timeout(400); ok('declined: nothing saved, the words still on screen', a.req(E)[1]['event']['venue'] == 'Sahne' and await h.input_value('#f-title') == 'Benim Adım')
            await h.set_viewport_size({'width': 390, 'height': 844}); await h.goto(B + '/hq?view=mekanlar'); await h.wait_for_selector('[data-venue]'); await h.wait_for_timeout(500); ok('Mekânlar fits a phone', await h.evaluate('document.documentElement.scrollWidth<=innerWidth')); await h.screenshot(path=OUT + '/mekanlar-tel.png')
            await br.close()
    asyncio.run(ui())
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R) - sum(R)))
sys.exit(0 if all(R) else 1)
