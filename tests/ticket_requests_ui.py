# Browser checks of tickets sold on request: the request on the page, the private link, the forwarded invitation, HQ's list
# (python3 tests/ticket_requests_ui.py). Needs Playwright + Chromium. SHOTS=<dir> keeps screenshots.
import sys, os, asyncio, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
from playwright.async_api import async_playwright
SHOT=os.environ.get('SHOTS','')
async def main():
    srv=start()
    try:
        a=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
        a.req('/api/hq/contacts','POST',{'name':'Ada Yılmaz','email':'ada@x.com','phone':'05321110001','tags':'ff'})
        aid=a.req('/api/hq/audiences','POST',{'name':'FF','rules':{'tags':['ff']}})[1]['audience']['id']
        eid=a.req('/api/hq/events','POST',{'title':'Inner Night','venue':'Villa','city':'Bodrum','date':'2027-07-10','time':'23:00','visibility':'private'})[1]['event']['id']
        tok=a.req('/api/hq/events/'+eid+'/publish','POST',{})[1]['event']['inviteToken']; T='/api/hq/tickets/'+eid
        a.req('/api/hq/tickets/settings','PUT',{'provider':'test','feeMode':'absorb'})
        ga=a.req(T+'/types','POST',{'name':'General','price':2500,'stock':50,'max':6})[1]['type']['id']
        a.req(T+'/types','POST',{'name':'Backstage','price':6000,'stock':10,'max':4})
        a.req(T+'/shop','PUT',{'enabled':True,'currency':'TRY','request':True})
        async with async_playwright() as p:
            b=await p.chromium.launch(); errs=[]
            m=await b.new_context(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True); pg=await m.new_page()
            pg.on('pageerror',lambda e: errs.append(str(e)))
            async def shot(n, page=None):
                if SHOT: await (page or pg).screenshot(path=SHOT+'/'+n+'.png', full_page=True)
            async def person(first,last,email,phone):
                await pg.fill('#sh-first',first); await pg.fill('#sh-last',last); await pg.fill('#sh-email',email); await pg.fill('#sh-phone',phone)
                await pg.select_option('#sh-dd','2'); await pg.select_option('#sh-form [name=dobMonth]','3'); await pg.select_option('#sh-form [name=dobYear]','1994'); await pg.select_option('#sh-g','male')

            # ---------- the shared link asks ----------
            await pg.goto(B+'/invite?t='+tok); await pg.wait_for_selector('#g-shop:not([hidden]) .sh-gate')
            ok('the shared link says tickets are on request, with no code box', 'On request' in await pg.inner_text('.sh-gate') and await pg.locator('[data-code]').count()==0 and 'Request' in await pg.text_content('.sh-steps'))
            await pg.click('[data-inc="'+ga+'"]'); await pg.click('[data-inc="'+ga+'"]'); await pg.click('[data-next]'); await pg.wait_for_selector('#sh-form')
            ok('the request asks the person and the privacy box, not the terms of sale', await pg.locator('#sh-consent').count()==1 and await pg.locator('#sh-terms').count()==0 and await pg.locator('.sh-review').count()==0 and 'Send request' in await pg.inner_text('#sh-form button[type=submit]'))
            await person('Mert','Ak','mert@x.com','5321234567'); await pg.click('#sh-form button[type=submit]'); await pg.wait_for_selector('[data-err=consent]:not(:empty)')
            ok('without the privacy box nothing goes out', 'privacy notice' in await pg.inner_text('[data-err=consent]'))
            await pg.check('#sh-consent'); await shot('tr-01-request'); await pg.click('#sh-form button[type=submit]'); await pg.wait_for_selector('.sh-done')
            ok('sent: the page says so and that nothing was charged', 'Request sent' in await pg.inner_text('.sh-done') and '2 tickets' in await pg.inner_text('.sh-done') and 'Nothing has been charged' in await pg.inner_text('.sh-done'))
            rq=[r for r in a.req(T)[1]['requests'] if r['email']=='mert@x.com']; ok('HQ has the request', len(rq)==1 and rq[0]['qty']==2 and rq[0]['phone']=='+905321234567', rq)
            await pg.evaluate("localStorage.setItem('ml-lang','tr')"); await pg.goto(B+'/invite?t='+tok); await pg.wait_for_selector('#g-shop:not([hidden]) .sh-gate')
            ok('in Turkish too', 'Talep üzerine' in await pg.inner_text('.sh-gate') and 'Talep' in await pg.text_content('.sh-steps'))
            await pg.evaluate("localStorage.setItem('ml-lang','en')")

            # ---------- HQ confirms ----------
            d=await b.new_context(viewport={'width':1360,'height':900}); await d.add_cookies([{'name':a.cookie.split('=')[0],'value':a.cookie.split('=',1)[1],'url':B}]); hq=await d.new_page()
            hq.on('pageerror',lambda e: errs.append('hq: '+str(e)))
            await hq.goto(B+'/hq?view=etkinlik&id='+eid+'&tab=biletler'); await hq.wait_for_selector('#rq-sec .item')
            ok('HQ lists the request under the sale, waiting', 'Mert Ak' in await hq.inner_text('#rq-sec') and 'Bekliyor' in await hq.inner_text('#rq-sec') and '2× General' in await hq.inner_text('#rq-sec'))
            await hq.click('#rq-sec [data-rqa]'); await hq.wait_for_selector('.modal #m-in'); ok('confirming asks how many', await hq.input_value('.modal #m-in')=='2')
            await shot('tr-02-approve', hq); await hq.click('.modal #m-ok'); await hq.wait_for_selector('.modal input[readonly]')
            link=await hq.input_value('.modal input[readonly]'); ok('with no channel connected, the link is handed over to copy', '/invite?t=' in link, link)
            await hq.click('.modal #m-ok'); await hq.click('[data-rqf="approved"]'); await hq.wait_for_selector('#rq-sec .item')
            ok('the row says the link went out and was not opened yet', 'Link gönderildi' in await hq.inner_text('#rq-sec') and 'henüz açmadı' in await hq.inner_text('#rq-sec'))
            await shot('tr-03-hq-list', hq)

            # ---------- the private link ----------
            await pg.goto(link); await pg.wait_for_selector('#g-shop:not([hidden]) .sh-gate.ok')
            g=await pg.inner_text('.sh-gate'); ok('the private link names its person and its limit', 'Your private link' in g and 'For Mert' in g and 'up to 2 tickets' in g, g)
            ok('the tickets asked for are already chosen, and no more can be added', await pg.locator('.sh-qty:has([data-inc="'+ga+'"]) output').inner_text()=='2' and await pg.is_disabled('[data-inc="'+ga+'"]'))
            await pg.click('[data-next]'); await pg.wait_for_selector('#sh-form .sh-me')
            ok('the person is folded away, filled in', 'Mert Ak' in await pg.inner_text('.sh-me') and 'm•••@x.com' in await pg.inner_text('.sh-me') and not await pg.is_visible('#sh-first'))
            await shot('tr-04-link-details'); await pg.click('[data-me]'); ok('“Edit” opens the filled-in fields', await pg.is_visible('#sh-first') and await pg.input_value('#sh-email')=='mert@x.com' and await pg.input_value('#sh-g')=='male')
            await pg.check('#sh-terms'); await pg.click('#sh-form button[type=submit]'); await pg.wait_for_selector('#pay-ok'); await pg.click('#pay-ok'); await pg.wait_for_url(re.compile(r'/order\?t='))
            await pg.goto(link); await pg.wait_for_selector('#g-shop:not([hidden]) .sh-done')
            ok('bought: the link shows the order instead of the shop', 'Your tickets are bought' in await pg.inner_text('.sh-done') and await pg.locator('.sh-done a[href^="/order?t="]').count()==1)

            # ---------- a personal invitation passed on ----------
            pk=re.search(r'/invite\?t=([A-Za-z0-9_-]+)', a.req('/api/hq/events/'+eid+'/invite-links.csv?audience='+aid,raw=True)[1]).group(1)
            await pg.goto(B+'/invite?t='+pk); await pg.wait_for_selector('#g-shop:not([hidden]) .sh-gate.ok')
            ok('a personal invitation buys, for its owner', 'Your personal invitation' in await pg.inner_text('.sh-gate') and 'For Ada' in await pg.inner_text('.sh-gate'))
            await pg.click('[data-inc="'+ga+'"]'); await pg.click('[data-next]'); await pg.wait_for_selector('#sh-form'); await person('Kerem','Taş','kerem@x.com','5329998877'); await pg.check('#sh-terms')
            await pg.click('#sh-form button[type=submit]'); await pg.wait_for_selector('.sh-gate:not(.ok)')
            ok('somebody else on it: the same details become a request', 'Ada' in await pg.inner_text('#g-shop .g-msg.bad') and await pg.input_value('#sh-email')=='kerem@x.com' and await pg.locator('#sh-consent').count()==1)
            await pg.check('#sh-consent'); await pg.click('#sh-form button[type=submit]'); await pg.wait_for_selector('.sh-done')
            kr=[r for r in a.req(T)[1]['requests'] if r['email']=='kerem@x.com']; ok('their request says whose link it came through', len(kr)==1 and kr[0]['via']=='forward' and kr[0]['forwardedByName']=='Ada Yılmaz', kr)
            ok('no script errors', not errs, errs)
            await b.close()
    finally:
        srv.terminate()
asyncio.run(main())
print('\n%d passed, %d failed' % (R.count(True), R.count(False))); sys.exit(0 if all(R) else 1)
