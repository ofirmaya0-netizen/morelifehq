# The event's expected guests in HQ: guest list + tables' people = total, nobody twice (python3 tests/crowd.py; SHOTS=<dir> keeps pictures).
import sys, os, asyncio
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
from playwright.async_api import async_playwright
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    def event(title,cap):
        e=a.req('/api/hq/events','POST',{'title':title,'venue':'Indochine','city':'Istanbul','date':'2027-12-20','time':'22:00','visibility':'public','capacity':cap})[1]['event']
        return a.req('/api/hq/events/'+e['id']+'/publish','POST',{})[1]['event']
    ev=event('Tables Night',200); plain=event('List Night',100); full=event('Small Night',5); N='/api/hq/venue-links/notes'
    def guests(e,n):
        for i in range(n): g.req('/api/public/rsvp','POST',{'slug':e['slug'],'name':'Guest %s'%'ABCDEFGH'[i],'email':'g%d-%s@x.com'%(i,e['id'].lower()),'consent':True},headers={'x-test-ip':'9.9.9.%d'%i})
        for r in a.req('/api/hq/rsvps/'+e['id'])[1]['rsvps']: a.req('/api/hq/rsvps/'+e['id']+'/'+r['id']+'/decision','POST',{'decision':'approved'})
    guests(ev,3); guests(plain,2); guests(full,2)
    key=a.req(N,'POST',{'event':ev['id'],'name':'Kerem Öztürk','people':8})[1]['table']['key']; a.req(N,'POST',{'event':ev['id'],'name':'Eytan Saul','people':12}); a.req(N,'POST',{'event':full['id'],'name':'Big Table','people':6})
    # the holder of the first table gives their own details: on the approved list, but counted at the table
    T=next(x for x in a.req('/api/hq/table-guests/'+ev['id'])[1]['tables'] if x['key']==key)
    st,j,_=g.req('/api/public/table-guests','POST',{'t':T['url'].split('t=')[1],'firstName':'Kerem','lastName':'Öztürk','email':'kerem@x.com','phone':'+905321110001','gender':'male','birthDate':'1990-01-01','consent':True}); ok('holder signed up',st==200,(st,j))
    c=a.req(N+'?event='+ev['id'])[1]['counts']; ok('3 on the list, 20 at 2 tables, 23 in all',(c['list'],c['tables'],c['tablePeople'],c['expected'])==(3,2,20,23),c)
    ok('the approved list alone says 4',a.req('/api/hq/rsvps/'+ev['id'])[1]['event']['counts']['approved']==4)
    # capacity: approving, bringing more people and approving several at once are held against the total, tables included
    R1='/api/hq/rsvps/'+ev['id']; a.req('/api/hq/events/'+ev['id'],'PUT',{'capacity':24})
    for i in (6,7): g.req('/api/public/rsvp','POST',{'slug':ev['slug'],'name':'Late %s'%'ABCDEFGH'[i],'email':'late%d@x.com'%i,'consent':True},headers={'x-test-ip':'8.8.8.%d'%i})
    late=[r for r in a.req(R1)[1]['rsvps'] if r['status']=='pending']
    st,j,_=a.req(R1+'/bulk','POST',{'ids':[r['id'] for r in late],'decision':'approved','dryRun':True}); ok('two more: 23 -> 25 of 24',(j['approvedNow'],j['approvedAfter'],j['over'])==(23,25,True),j)
    st,j,_=a.req(R1+'/bulk','POST',{'ids':[r['id'] for r in late],'decision':'approved'}); ok('stopped, and says why',st==409 and '20 masa misafiri' in j['error'],(st,j))
    ok('the last place is given',a.req(R1+'/'+late[0]['id']+'/decision','POST',{'decision':'approved'})[0]==200)
    st,j,_=a.req(R1+'/'+late[1]['id']+'/decision','POST',{'decision':'approved'}); ok('the next one is not',st==409 and j.get('overCapacity') and '24 / 24' in j['error'],(st,j))
    st,j,_=a.req(R1+'/'+late[0]['id']+'/guests','PUT',{'plus':1}); ok('nor a +1',st==409 and '25 / 24' in j['error'],(st,j))
    ok('unless HQ insists',a.req(R1+'/'+late[1]['id']+'/decision','POST',{'decision':'approved','force':True})[0]==200)
    for r in late: a.req(R1+'/'+r['id']+'/decision','POST',{'decision':'rejected'})
    a.req('/api/hq/events/'+ev['id'],'PUT',{'capacity':200})
    async def ui():
        async with async_playwright() as p:
            b=await p.chromium.launch(); errs=[]; ctx=await b.new_context(viewport={'width':1360,'height':900}); await ctx.add_cookies([{'name':'hq_s','value':a.cookie.split('=',1)[1],'url':B}]); pg=await ctx.new_page(); pg.on('pageerror',lambda e: errs.append(str(e)))
            async def crowd(e,tab,name=None):
                await pg.goto(B+'/hq?view=etkinlik&id='+e['id']+'&tab='+tab); await pg.wait_for_selector('#tab .card'); await pg.wait_for_timeout(500)
                if name and os.environ.get('SHOTS'): await pg.screenshot(path=os.environ['SHOTS']+'/'+name+'.png')
                return ' '.join((await pg.inner_text('.crowd')).split()).replace('İ','i').lower() if await pg.locator('.crowd').count() else ''
            for tab in ('basvurular','ozet'):
                t=await crowd(ev,tab,'crowd-'+tab); ok(tab+': list, tables and total','guestlist 3 ' in t and 'misafiri 202 masa' in t and 'toplam 23/ 200' in t,t)
            w=await pg.evaluate("[...document.querySelectorAll('.crowd-bar i')].map(x=>x.style.width)"); ok('the bar is filled by share of the capacity',w==['1.5%','10%'],w)
            ok('no tables: the approved guests alone, as before',await crowd(plain,'basvurular')=='' and 'onaylanan misafir' in (await pg.inner_text('#tab')).lower().replace('i̇','i'))
            t=await crowd(full,'basvurular'); ok('over the capacity is said','kapasiteden 3 kişi fazla' in t,t)
            for v,sel in (('etkinlikler','.evc'),('ozet','.ev')):
                await pg.goto(B+'/hq?view='+v); await pg.wait_for_selector(sel); await pg.wait_for_timeout(400)
                if os.environ.get('SHOTS'): await pg.screenshot(path=os.environ['SHOTS']+'/cards-'+v+'.png',full_page=True)
                x={k:' '.join((await pg.locator(sel).filter(has_text=k).first.inner_text()).split()) for k in ('Tables Night','List Night')}
                ok(v+' card: the total and what it is made of','23 / 200' in x['Tables Night'] and '3 guestlist · 20 masa misafiri (2 masa)' in x['Tables Night'],x['Tables Night']); ok(v+' card without tables: approved, as before','2 / 100 onaylı' in x['List Night'],x['List Night'])
            await pg.set_viewport_size({'width':390,'height':844}); await crowd(ev,'basvurular','crowd-tel'); ok('phone: nothing runs off the side',await pg.evaluate("document.querySelector('.crowd').scrollWidth<=document.querySelector('.crowd').clientWidth"))
            ok('no script errors',errs==[],errs); await b.close()
    asyncio.run(ui())
finally:
    srv.terminate()
print(sum(R),'/',len(R))
