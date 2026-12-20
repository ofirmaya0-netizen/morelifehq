# Browser checks of HQ's new-event flow: the kind first, then the main details, then the invitation or the tickets
# (python3 tests/new_event_ui.py). Needs Playwright + Chromium. SHOTS=<dir> keeps screenshots.
import sys, os, asyncio
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
from playwright.async_api import async_playwright
SHOT=os.environ.get('SHOTS','')
async def main():
    srv=start()
    try:
        a=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
        async with async_playwright() as p:
            b=await p.chromium.launch(); errs=[]
            ctx=await b.new_context(viewport={'width':1360,'height':900}); await ctx.add_cookies([{'name':a.cookie.split('=')[0],'value':a.cookie.split('=',1)[1],'url':B}]); pg=await ctx.new_page()
            pg.on('pageerror',lambda e: errs.append(str(e)))
            async def shot(n):
                if SHOT: await pg.screenshot(path=SHOT+'/'+n+'.png')
            async def start_new(kind):
                await pg.goto(B+'/hq?view=etkinlikler'); await pg.click('#new'); await pg.wait_for_selector('.wz-kind')
                await pg.click('[data-kind='+kind+']'); await pg.wait_for_selector('#f-title:visible')
            async def details(title):
                await pg.fill('#f-title',title); await pg.fill('#f-artist','Kaan Karaagac'); await pg.fill('#f-date','2027-07-10'); await pg.fill('#f-time','23:00'); await pg.fill('#f-venue','Villa'); await pg.fill('#f-city','Bodrum')

            # ---------- the first question ----------
            await pg.goto(B+'/hq?view=etkinlikler'); await pg.click('#new'); await pg.wait_for_selector('.wz-kind')
            ok('a new event starts with what kind it is: RSVP, tickets, on request', [x.strip() for x in await pg.locator('.wz-kind b').all_inner_texts()]==['RSVP','Biletli','Talep ile satış'] and not await pg.is_visible('#f-title') and not await pg.is_visible('#wz-next'))
            await shot('ne-01-kind')

            # ---------- on request ----------
            await pg.click('[data-kind=request]'); await pg.wait_for_selector('#f-title:visible')
            ok('on request: private by default, with the venue-after-approval box', await pg.input_value('#f-visibility')=='private' and await pg.is_visible('#wz-hide'))
            await pg.click('#wz-next'); ok('the name is needed before going on', 'ad verin' in await pg.inner_text('#nf-msg') and await pg.is_visible('#f-title'))
            await details('Inner Night'); await pg.check('#f-hideVenue'); await shot('ne-02-details')
            await pg.click('#wz-back'); ok('back keeps the choice', await pg.get_attribute('[data-kind=request]','aria-pressed')=='true' and await pg.is_visible('.wz-kind'))
            await pg.click('[data-kind=request]'); ok('…and what was typed', await pg.input_value('#f-title')=='Inner Night' and await pg.input_value('#f-visibility')=='private')
            await pg.click('#wz-next'); await pg.wait_for_selector('.wz-trow[data-i]')
            ok('step three is the tickets, starting with one row', (await pg.inner_text('#wz-s3'))=='Biletler' and await pg.locator('.wz-trow[data-i]').count()==1 and await pg.input_value('.wz-trow[data-i="0"] [data-k=name]')=='General')
            await pg.click('#wz-next'); ok('a ticket needs its price', 'fiyat' in await pg.inner_text('#nf-msg'))
            await pg.fill('.wz-trow[data-i="0"] [data-k=price]','3000'); await pg.fill('.wz-trow[data-i="0"] [data-k=stock]','80')
            await pg.click('#wz-add'); await pg.fill('.wz-trow[data-i="1"] [data-k=name]','Backstage'); await pg.fill('.wz-trow[data-i="1"] [data-k=price]','6000'); await shot('ne-03-tickets')
            await pg.click('#wz-next'); await pg.wait_for_selector('#rq-sec')
            ok('created: it opens on its tickets, sold on request', 'tab=biletler' in pg.url and await pg.is_checked('[data-tg=request]') and 'Bilet talepleri' in await pg.inner_text('#rq-sec'))
            eid=pg.url.split('id=')[1].split('&')[0]; e=a.req('/api/hq/events/'+eid)[1]['event']; t=a.req('/api/hq/tickets/'+eid)[1]
            ok('…with the details and both ticket types', e['title']=='Inner Night' and e['artist']=='Kaan Karaagac' and e['time']=='23:00' and e['visibility']=='private' and e['invite']['hideVenue'] is True and [(x['name'],x['price'],x['stock']) for x in t['types']]==[('General',3000,80),('Backstage',6000,0)], (e['visibility'],[(x['name'],x['price']) for x in t['types']]))
            await shot('ne-04-created')

            # ---------- tickets in phases ----------
            await start_new('tickets'); ok('tickets: public by default', await pg.input_value('#f-visibility')=='public' and not await pg.is_visible('#wz-hide'))
            await details('Summer Opening'); await pg.click('#wz-next'); await pg.wait_for_selector('.wz-trow[data-i]')
            await pg.fill('.wz-trow[data-i="0"] [data-k=name]','Early Bird'); await pg.fill('.wz-trow[data-i="0"] [data-k=price]','1750'); await pg.fill('.wz-trow[data-i="0"] [data-k=stock]','100')
            await pg.click('#wz-add'); await pg.fill('.wz-trow[data-i="1"] [data-k=name]','1st Phase'); await pg.fill('.wz-trow[data-i="1"] [data-k=price]','2000')
            await pg.click('#wz-add'); await pg.click('.wz-trow[data-i="2"] [data-rm]'); ok('a row can be taken out again', await pg.locator('.wz-trow[data-i]').count()==2)
            await pg.check('#f-chain'); await pg.select_option('#f-currency','EUR'); await pg.click('#wz-next'); await pg.wait_for_url('**tab=biletler**')
            tid=pg.url.split('id=')[1].split('&')[0]; t=a.req('/api/hq/tickets/'+tid)[1]
            ok('tickets: sold directly, in EUR, the second phase after the first', t['shop']['enabled'] and not t['shop'].get('request') and t['shop']['currency']=='EUR' and t['types'][1]['after']==t['types'][0]['id'] and a.req('/api/hq/events/'+tid)[1]['event']['useRsvp'] is False)

            # ---------- RSVP ----------
            await start_new('rsvp'); await details('Guest List Night'); await pg.click('#wz-next'); await pg.wait_for_selector('#f-capacity:visible')
            ok('RSVP: step three is the invitation', (await pg.inner_text('#wz-s3'))=='Davet' and not await pg.is_visible('.wz-trow'))
            await pg.fill('#f-capacity','150'); await pg.select_option('#f-plusOnes','1'); await pg.click('#wz-next'); await pg.wait_for_url('**tab=ozet**')
            rid=pg.url.split('id=')[1].split('&')[0]; e=a.req('/api/hq/events/'+rid)[1]['event']
            ok('RSVP: opens on its overview, with capacity and +1', e['useRsvp'] is True and e['capacity']==150 and e['invite']['plusOnes']==1 and not a.req('/api/hq/tickets/'+rid)[1]['shop']['enabled'])

            # ---------- the list ----------
            await pg.goto(B+'/hq?view=etkinlikler&durum=draft'); await pg.wait_for_selector('article.evc')
            rows={}
            for art in await pg.locator('article.evc').all(): rows[(await art.locator('.evc-t').inner_text()).strip()]=await art.inner_text()
            ok('the list shows how each one takes its guests', 'Talep ile satış' in rows['Inner Night'] and 'Biletli' in rows['Summer Opening'] and 'RSVP' in rows['Guest List Night'], {k:v[:80] for k,v in rows.items()})
            await shot('ne-05-list')
            ok('no script errors', not errs, errs)
            await b.close()
    finally:
        srv.terminate()
asyncio.run(main())
print('\n%d passed, %d failed' % (R.count(True), R.count(False))); sys.exit(0 if all(R) else 1)
