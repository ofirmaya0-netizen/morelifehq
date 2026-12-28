# The event picker of Başvurular, Kapı and Marketing: upcoming, past and archived events in their own groups
# (python3 tests/event_picker.py). Needs Playwright + Chromium. SHOTS=<dir> keeps screenshots.
import sys, os, asyncio
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
from playwright.async_api import async_playwright
SHOT=os.environ.get('SHOTS','')
GROUPS="s=>[...s.querySelectorAll('optgroup')].map(g=>[g.label,[...g.children].map(o=>o.textContent.split(' · ')[0])])"
async def main():
    srv=start()
    try:
        a=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
        ids={}
        for t,d in (('Far Night','2099-05-01'),('Near Night','2099-01-01'),('Old Night','2020-01-01'),('Older Night','2019-01-01'),('Shelved Night','2020-06-01')):
            st,j,_=a.req('/api/hq/events','POST',{'title':t,'date':d,'time':'23:00','venue':'Alice','city':'Istanbul'}); ids[t]=j['event']['id']
            a.req('/api/hq/events/'+ids[t]+'/publish','POST',{})
        a.req('/api/hq/events/'+ids['Shelved Night']+'/status','POST',{'status':'archived'})
        async with async_playwright() as p:
            b=await p.chromium.launch(); errs=[]
            ctx=await b.new_context(viewport={'width':1360,'height':900}); await ctx.add_cookies([{'name':a.cookie.split('=')[0],'value':a.cookie.split('=',1)[1],'url':B}]); pg=await ctx.new_page()
            pg.on('pageerror',lambda e: errs.append(str(e)))
            up=['Yaklaşan',['Near Night','Far Night']]; past=['Geçmiş',['Old Night','Older Night']]; arc=['Arşiv',['Shelved Night']]
            await pg.goto(B+'/hq?view=rsvp'); await pg.wait_for_selector('#evp')
            g=await pg.eval_on_selector('#evp',GROUPS); ok('Başvurular: upcoming, past and archive, each in order', g==[up,past,arc], g)
            ok('it does not start on an archived event', await pg.input_value('#evp')!=ids['Shelved Night'])
            await pg.select_option('#evp',ids['Shelved Night']); await pg.wait_for_url('**event='+ids['Shelved Night']+'*')
            await pg.wait_for_function("id=>document.querySelector('#evp')&&document.querySelector('#evp').value===id&&document.querySelector('#apps').children.length>0",arg=ids['Shelved Night'])
            ok('an archived event can be picked and opens', True)
            if SHOT: await pg.screenshot(path=SHOT+'/event-picker.png')
            await pg.goto(B+'/hq?view=kapi'); await pg.wait_for_selector('#evp')
            g=await pg.eval_on_selector('#evp',GROUPS); ok('Kapı: published nights only, past ones apart', g==[up,past], g)
            await pg.goto(B+'/hq?view=marketing&event='+ids['Shelved Night']); await pg.wait_for_selector('#r-ev')
            g=await pg.eval_on_selector('#r-ev',GROUPS); ok('Marketing: the same groups, the archived event stays picked', g==[up,past,arc] and await pg.input_value('#r-ev')==ids['Shelved Night'], g)
            ok('no script errors', not errs, errs); await b.close()
    finally: srv.terminate()
asyncio.run(main())
print('\n%d passed, %d failed' % (R.count(True), R.count(False))); sys.exit(0 if all(R) else 1)
