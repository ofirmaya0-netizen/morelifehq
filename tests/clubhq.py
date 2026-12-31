# HQ > Kulüp as a person uses it: what is waiting, a member's sheet, an invitation, a night, a table, settings (python3 tests/clubhq.py [folder for pictures])
import sys, os, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
OUT=sys.argv[1] if len(sys.argv)>1 else ''
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'}); J='/api/hq/club'; T={}
    D=lambda n:(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3,days=n)).strftime('%Y-%m-%d'); club=lambda: a.req(J)[1]; who=lambda m: next(x for x in club()['members'] if x['email']==m)
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test'})
    a.req(J+'/settings','PUT',{'enabled':True,'open':True,'auto':True,'name':'More Life Club','founding':3,'terms':'Örnek metin','prices':{'u25':{'m3':7500,'m12':20000},'std':{'m3':10000,'m12':26000}},'entries':{'m3':2,'m12':6},'desk':{'on':True,'name':'The Keys','person':'Lara','hours':'Her gün 11.00 - 23.00'}})
    for n,(f,l,plan) in enumerate((('Deniz','Örnek','life'),('Can','Deneme','m12'),('Ece','Test','m3'))):
        r=a.req(J+'/members','POST',{'firstName':f,'lastName':l,'email':f.lower()+'@example.com','phone':'+90532111220'+str(n),'birthDate':'1992-04-1'+str(n),'gender':'female','plan':plan}); T[f]=r[1]['member']['url'].split('=')[1]
    for n,(f,l,work,co,city) in enumerate((('Mert','Örnek','Mimar','Kendi ofisi','İstanbul'),('Selin','Deneme','Yapımcı','Örnek Film','İzmir'),('Arda','Test','Avukat','Örnek Hukuk','İstanbul'))):
        g.req('/api/public/club/apply','POST',{'firstName':f,'lastName':l,'email':f.lower()+'@example.com','phone':'+90533111220'+str(n),'birthDate':'199%d-05-05'%n,'gender':'male','consent':True,'answers':{'work':work,'company':co,'city':city,'reason':'both','likes':'Elektronik müzik, tasarım','ig':'ornek'}},headers={'x-test-ip':f})
    a.req(J+'/members/'+who('arda@example.com')['id']+'/decision','POST',{'decision':'approved'})
    for n,t in enumerate(('Yaz Açılışı','Sahil Gecesi','Kapalı Sofra','Kış Partisi')):
        e=a.req('/api/hq/events','POST',{'title':t,'date':D(6+7*n),'time':'22:00','venue':'Alice','city':'Istanbul','visibility':'private' if n==2 else 'public'})[1]['event']['id']; a.req('/api/hq/events/'+e+'/publish','POST',{})
        if n<2: a.req(J+'/events/'+e,'PUT',{'on':True,'quota':10,'note':''})
        if not n: g.req('/api/public/club/me','POST',{'t':T['Can'],'action':'reserve','event':e})
    act=lambda t,**k: g.req('/api/public/club/me','POST',{'t':t,'lang':'tr',**k}); r1=act(T['Can'],action='request',kind='table',place='mikla',date=D(4),time='20:30',party=4,note='Pencere kenarı olursa seviniriz'); r2=act(T['Can'],action='ask',text='Merhaba, cumartesi için bir masa ayarlayabilir misiniz?'); ok('the member writes and asks for a table', r1[0]==200 and r2[0]==200, (r1,r2))
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        br=pw.chromium.launch()
        for w in (1440,390):
            c=br.new_context(viewport={'width':w,'height':900},locale='tr-TR',has_touch=w<500,is_mobile=w<500); c.add_cookies([{'name':a.cookie.split('=',1)[0],'value':a.cookie.split('=',1)[1],'url':B}]); c.add_init_script("try{localStorage.setItem('hq_app_nudge','1')}catch(e){}"); p=c.new_page(); bad=[]; p.on('pageerror',lambda x: bad.append(str(x)))
            see=lambda q,**k: (p.goto(B+'/hq?view=kulup'+q), p.wait_for_selector('.tabs'), p.wait_for_timeout(500)); pic=lambda n: OUT and (p.wait_for_timeout(350), p.screenshot(path='%s/%s-%d.png'%(OUT,n,w))); wide=[]
            for q in ('','&tab=uyeler','&tab=davetler','&tab=concierge','&tab=masalar','&tab=rehber','&tab=etkinlikler','&tab=gece','&tab=oylama','&tab=setler','&tab=bulten','&tab=ayarlar'):
                see(q); pic(q.split('=')[-1] or 'genel'); wide+=[q] if p.evaluate('document.documentElement.scrollWidth>innerWidth') else []
            ok('%d: no screen is wider than the window'%w, not wide, wide)
            see(''); ok('%d: what is waiting comes first'%w, p.locator('#k-genel .list').first.locator('.item').count()==(3 if w>500 else 2), p.locator('#k-genel').inner_text()[:300])
            if w>500:
                p.click('.kl-b:has-text("Mert Örnek")'); p.wait_for_selector('.drawer'); ok('the sheet has the answers', 'Kendi ofisi' in p.inner_text('.drawer')); pic('basvuru')
                p.click('.drawer [data-a=ok]'); p.wait_for_selector('.drawer [data-a=dob]'); ok('approved from the sheet, which now shows the next steps', who('mert@example.com')['state']=='approved' and p.locator('.drawer [data-a=gift]').count()==1)
                p.click('.drawer [data-a=gift]'); p.wait_for_selector('.modal'); p.click('.modal [data-x]'); p.wait_for_selector('.drawer'); ok('changing your mind leads back to the sheet', 'Mert' in p.inner_text('.drawer h2'))
                p.click('.drawer [data-x]'); p.wait_for_timeout(200); ok('closed stays closed', p.locator('.drawer').count()==0)
            see('&tab=uyeler'); p.click('.kl-b:has-text("Can Deneme")'); p.wait_for_selector('.drawer'); pic('uye')
            a1=p.locator('.drawer [data-a=pause], .drawer [data-a=resume]').get_attribute('data-a'); p.click('.drawer [data-a=pause]'); p.click('#m-ok'); p.wait_for_selector('.drawer [data-a=resume]'); ok('%d: put on hold from the sheet'%w, a1=='pause' and who('can@example.com')['state']=='paused'); p.click('.drawer [data-a=resume]'); p.wait_for_selector('.drawer [data-a=pause]'); ok('%d: and opened again'%w, who('can@example.com')['state']=='active'); p.click('.drawer [data-x]')
            p.fill('#k-q','ece'); ok('%d: search'%w, p.locator('.kl').count()==1 and p.evaluate("document.activeElement.id")=='k-q')
            see('&tab=davetler'); p.click('[data-inv=i1]'); p.fill('.drawer [name=name]','Davetli %d'%w); p.click('.drawer [type=submit]'); p.wait_for_selector('main >> text=Davetli %d'%w); ok('%d: invited'%w, any(i['name']=='Davetli %d'%w for i in club()['invites']))
            see('&tab=etkinlikler'); p.click('.kl-b:has-text("Kapalı Sofra")'); p.wait_for_selector('#ke'); pic('gece-duzenle'); p.check('.drawer [name=on]'); p.fill('.drawer [name=quota]',str(w)); p.fill('.drawer [name=perk]','İlk içki'); p.click('.drawer [type=submit]'); p.wait_for_selector('.drawer',state='detached'); x=next(z for z in club()['events'] if z['title']=='Kapalı Sofra'); ok('%d: a night opened to members'%w, x['on'] and x['quota']==w and x['perk']=='İlk içki', x)
            see('&tab=masalar'); p.click('[data-tnew]'); p.fill('.drawer [name=date]',D(9)); p.fill('.drawer [name=times]','20:00' if w>500 else '21:30'); pic('masa-ac'); p.click('.drawer [type=submit]'); p.wait_for_selector('.drawer',state='detached'); ok('%d: a table opened'%w, any(t['time']==('20:00' if w>500 else '21:30') for t in a.req(J+'/tables')[1]['tables']))
            see('&tab=concierge'); p.click('.kl-b:has-text("Can Deneme")'); p.wait_for_selector('#km'); pic('yazisma'); p.fill('#km-t','Tabii, bakıyoruz %d'%w); p.click('#km [type=submit]'); p.wait_for_selector('#kt >> text=bakıyoruz %d'%w)
            p.click('.kd-info [data-m]'); p.wait_for_selector('.drawer .kv'); ok('%d: the membership opens beside the conversation'%w, 'Can Deneme' in p.inner_text('.drawer h2')); p.click('.drawer [data-x]')
            see('&tab=ayarlar'); was=club()['settings']; ok('%d: nothing to save yet'%w, not p.is_visible('.savebar')); p.click('[data-k=desk]>summary'); p.fill('[name=dperson]','Lara %d'%w); p.wait_for_timeout(150); ok('%d: the save button is in reach'%w, p.evaluate("(()=>{var b=document.querySelector('.savebar [type=submit]').getBoundingClientRect(),t=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return !!t&&!!t.closest('.savebar')})()")); pic('ayar-acik'); p.click('.savebar [type=submit]'); p.wait_for_selector('.savebar',state='hidden'); now=club()['settings']
            ok('%d: one setting saved, the rest as it was'%w, now=={**was,'desk':{**was['desk'],'person':'Lara %d'%w},'openSet':True}, (was,now)); ok('%d: the section stays open'%w, p.is_visible('[name=dperson]'))
            p.click('[data-k=fiyat]>summary'); p.fill('[name=u25m3]',''); p.click('[data-k=fiyat]>summary'); p.fill('[name=dperson]','x'); p.click('[data-k=kulup]>summary'); p.fill('[name=name]',''); p.click('[data-k=kulup]>summary'); p.click('.savebar [type=submit]'); p.wait_for_timeout(200); ok('%d: a missing answer in a closed section opens it'%w, p.is_visible('[name=name]') and club()['settings']==now)
            ok('%d: no error on the way'%w, not bad, bad); c.close()
        br.close()
finally: srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
