# Every guest form asks for the same person: first and last name, e-mail, phone, date of birth and gender. A guest's +1s
# give their name, phone and gender. An event's age limit (or 18 where the ticket shop asks for adults) turns younger
# guests away. Business forms (contact, partnership) keep their own fields.
# python3 tests/guest_person.py   (UI=1 also fills every form in a browser; SHOTS=dir keeps screenshots)
import sys, os, json, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    st,j,_=a.req('/api/hq/events','POST',{'title':'Age Night','venue':'V','city':'Bodrum','date':'2027-06-16','time':'22:00','visibility':'private','capacity':80,'ageLimit':'21+'}); eid=j['event']['id']
    a.req('/api/hq/events/'+eid,'PUT',{'invite':{'plusOnes':2}})
    st,j,_=a.req('/api/hq/events/'+eid+'/publish','POST',{}); tok=j['event']['inviteToken']
    inv=a.req('/api/hq/events/'+eid)[1]['event']['inviteUrl']
    ME={'t':tok,'firstName':'Ayşe','lastName':'Yılmaz','email':'ayse@x.com','phone':'+90 532 111 00 01','birthDate':'1995-03-02','gender':'female','consent':True}
    n={'i':0}
    def post(path, d, **kw):
        n['i']+=1; d=dict(d,_raw=True); d.update(kw)
        return anon.req(path,'POST',{k:v for k,v in d.items() if v is not None},headers={'x-test-ip':'p%d'%n['i']})
    rsvp=lambda **kw: post('/api/public/rsvp', ME, **kw)
    # the CRM card with this e-mail (the HQ search matches words, so the address is checked here)
    def card(email):
        st,c,_=a.req('/api/hq/contacts?q='+email.split('@')[0]); return ([x for x in c.get('contacts',[]) if x.get('email')==email] or [{}])[0]
    err=lambda r: (r[1] or {}).get('error','') if isinstance(r[1],dict) else ''

    # ---------- the invitation form: the whole person ----------
    r=rsvp(lastName=''); ok('RSVP: needs first and last name', r[0]==400 and 'first and last name' in err(r), r[:2])
    r=rsvp(phone=None); ok('RSVP: needs a phone', r[0]==400 and 'phone' in err(r).lower(), r[:2])
    r=rsvp(email='nope'); ok('RSVP: needs a valid e-mail', r[0]==400 and 'email' in err(r).lower(), r[:2])
    r=rsvp(birthDate=None); ok('RSVP: needs the date of birth', r[0]==400 and 'date of birth' in err(r), r[:2])
    r=rsvp(birthDate='2001-02-30'); ok('RSVP: a day that does not exist is no date of birth', r[0]==400 and 'date of birth' in err(r), r[:2])
    r=rsvp(gender=None); ok('RSVP: needs the gender', r[0]==400 and 'gender' in err(r), r[:2])
    r=rsvp(gender='x'); ok('RSVP: only Kadın / Erkek / Diğer', r[0]==400 and 'gender' in err(r), r[:2])
    r=rsvp(birthDate='2006-06-17',email='young@x.com'); ok('RSVP: 20 on the night of a 21+ event is turned away', r[0]==400 and 'aged 21 and over' in err(r), r[:2])
    r=rsvp(birthDate='2006-06-16',email='bday@x.com',firstName='Bora',lastName='Gün',phone='+90 532 111 00 09',gender='male'); ok('RSVP: turning 21 on the night is in', r[0] in (200,201), r[:2])
    # a guest someone brings: first and last name, phone, gender
    P1={'firstName':'Mert','lastName':'Ak','phone':'+90 532 111 00 02','gender':'male'}; P2={'firstName':'Ece','lastName':'Su','phone':'+90 532 111 00 03','gender':'female'}
    r=rsvp(plus=2,guestPeople=[P1]); ok('+1: every guest brought needs their details', r[0]==400 and 'each guest' in err(r), r[:2])
    r=rsvp(plus=1,guestPeople=[dict(P1,phone='')]); ok('+1: needs a phone', r[0]==400 and 'phone' in err(r), r[:2])
    r=rsvp(plus=1,guestPeople=[dict(P1,phone=ME['phone'])]); ok('+1: a phone of their own, not the host’s', r[0]==400 and 'own' in err(r), r[:2])
    r=rsvp(plus=1,guestPeople=[dict(P1,gender='')]); ok('+1: needs a gender', r[0]==400 and 'gender' in err(r), r[:2])
    r=rsvp(plus=1,guestPeople=[dict(P1,lastName='')]); ok('+1: needs first and last name', r[0]==400 and 'first and last name' in err(r), r[:2])
    r=rsvp(plus=2,guestPeople=[P1,P2]); ok('RSVP with two +1s is saved', r[0] in (200,201), r[:2])
    st,j,_=a.req('/api/hq/rsvps/'+eid); RS={x['email']:x for x in j['rsvps'] if x.get('email')}; me=RS.get('ayse@x.com',{})
    ok('HQ: the request keeps first and last name, date of birth and the guest’s own gender', me.get('firstName')=='Ayşe' and me.get('lastName')=='Yılmaz' and me.get('birthDate')=='1995-03-02' and me.get('gender')=='kadin' and me.get('phone')=='+905321110001', me)
    pp=me.get('plusPeople') or []
    ok('HQ: the +1s with their phone and gender', [(x.get('name'),x.get('phone'),x.get('gender')) for x in pp]==[('Mert Ak','+905321110002','erkek'),('Ece Su','+905321110003','kadin')], pp)
    cc=card('ayse@x.com')
    ok('CRM: the host’s card has the date of birth and gender', cc.get('birthDate')=='1995-03-02' and cc.get('gender')=='kadin', cc)
    st,c,_=a.req('/api/hq/contacts?q=mert'); cm=[x for x in c.get('contacts',[]) if x.get('name')=='Mert Ak']
    ok('CRM: each +1 gets a card of their own, with phone and gender', len(cm)==1 and cm[0].get('phone')=='+905321110002' and cm[0].get('gender')=='erkek' and cm[0].get('source')=='RSVP (+1)', cm)
    r=rsvp(email='host2@x.com',firstName='Host',lastName='Two',phone='+90 532 111 00 11',plus=1,guestPeople=[dict(P2,gender='male')])
    cm=[x for x in a.req('/api/hq/contacts?q=ece')[1].get('contacts',[]) if x.get('phone')=='+905321110003']
    ok('CRM: a host’s word about their +1 never replaces what the card already says', r[0] in (200,201) and len(cm)==1 and cm[0].get('gender')=='kadin', (r[:2],cm))
    # a card that was there before learns what the guest says about themselves
    a.req('/api/hq/contacts','POST',{'name':'Can Er','email':'can@x.com'})
    rsvp(firstName='Can',lastName='Er',email='can@x.com',phone='+90 532 111 00 05',birthDate='1990-01-20',gender='male')
    cc=card('can@x.com')
    ok('CRM: a card added earlier gains date of birth, gender and phone', cc.get('birthDate')=='1990-01-20' and cc.get('gender')=='erkek' and cc.get('phone')=='+905321110005', cc)
    st,h,_=a.req('/api/hq/contacts.csv',raw=True); ok('CRM export has a date of birth column', 'Doğum tarihi' in h.splitlines()[0] and ('1995' in h), h[:200])

    # ---------- table requests, the community list, the link page ----------
    TB={'kind':'table','eventId':eid,'party':4,'firstName':'Selin','lastName':'Kaya','email':'selin@x.com','phone':'+90 532 111 00 06','birthDate':'1992-11-05','gender':'female'}
    r=post('/api/public/enquiries',TB,birthDate=None); ok('table: needs the date of birth', r[0]==400 and 'date of birth' in err(r), r[:2])
    r=post('/api/public/enquiries',TB,gender=None); ok('table: needs the gender', r[0]==400 and 'gender' in err(r), r[:2])
    r=post('/api/public/enquiries',TB,phone=None); ok('table: needs the phone', r[0]==400 and 'phone' in err(r).lower(), r[:2])
    r=post('/api/public/enquiries',TB,birthDate='2008-01-01',email='kid@x.com'); ok('table: the event’s age limit applies', r[0]==400 and 'aged 21 and over' in err(r), r[:2])
    r=post('/api/public/enquiries',TB); ok('table: the whole person is accepted', r[0] in (200,201), r[:2])
    cc=card('selin@x.com'); ok('table: the card has date of birth and gender', cc.get('birthDate')=='1992-11-05' and cc.get('gender')=='kadin', cc)
    CO={'kind':'community','firstName':'Deniz','lastName':'Ak','email':'deniz@x.com','phone':'+90 532 111 00 07','birthDate':'1998-07-07','gender':'other','city':'all','consent':True}
    r=post('/api/public/enquiries',CO,gender=None); ok('community: needs the gender', r[0]==400 and 'gender' in err(r), r[:2])
    r=post('/api/public/enquiries',CO,phone=None); ok('community: needs the phone', r[0]==400 and 'phone' in err(r).lower(), r[:2])
    r=post('/api/public/enquiries',CO); ok('community: the whole person is accepted', r[0] in (200,201), r[:2])
    cc=card('deniz@x.com'); ok('community: the card says Diğer, with the date of birth', cc.get('gender')=='diger' and cc.get('birthDate')=='1998-07-07', cc)
    r=post('/api/public/enquiries',dict(CO,analyticsPath='/links',email='bio@x.com'),birthDate=None); ok('link page: needs the date of birth', r[0]==400 and 'date of birth' in err(r), r[:2])
    r=post('/api/public/enquiries',{'kind':'contact','name':'Lara Demir','email':'lara@venue.com','message':'Sunset opening in June?'}); ok('contact form (business) keeps its own fields', r[0] in (200,201), r[:2])
    r=post('/api/public/enquiries',{'kind':'partner','name':'Ozan Tek','email':'ozan@brand.com','company':'Brand','message':'Collab?'}); ok('partnership form (business) keeps its own fields', r[0] in (200,201), r[:2])

    # ---------- the ticket shop: checkout and the waitlist ----------
    st,j,_=a.req('/api/hq/events','POST',{'title':'Shop Night','venue':'V','city':'Istanbul','date':'2027-07-10','time':'23:00','visibility':'public','capacity':200}); e2=j['event']['id']
    slug2=a.req('/api/hq/events/'+e2+'/publish','POST',{})[1]['event']['slug']; T='/api/hq/tickets/'+e2
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test'})
    one=a.req(T+'/types','POST',{'name':'Last One','price':300,'stock':1})[1]['type']['id']
    std=a.req(T+'/types','POST',{'name':'Standard','price':500,'stock':20})[1]['type']['id']
    a.req(T+'/shop','PUT',{'enabled':True,'currency':'TRY'})
    ok('shop data carries the age limit (18: the shop asks for adults)', anon.req('/api/public/shop?slug='+slug2)[1].get('age')==18)
    BUY={'slug':slug2,'items':[{'typeId':std,'qty':1}],'firstName':'Ada','lastName':'Yıldız','email':'ada@x.com','phone':'+90 532 111 00 08','birthDate':'1999-09-09','gender':'female','terms':True}
    r=post('/api/public/checkout',BUY,gender=None); ok('checkout: needs the gender', r[0]==400 and 'gender' in err(r), r[:2])
    r=post('/api/public/checkout',BUY,phone=None); ok('checkout: the phone is always asked', r[0]==400 and 'phone' in err(r).lower(), r[:2])
    r=post('/api/public/checkout',BUY,birthDate='2010-01-01'); ok('checkout: under 18 is refused before anything is held', r[0]==400 and 'aged 18 and over' in err(r), r[:2])
    r=post('/api/public/checkout',BUY,lang='tr',birthDate='2010-01-01'); ok('checkout: the refusal in Turkish', r[0]==400 and '18 yaş ve üzeri' in err(r), r[:2])
    r=post('/api/public/checkout',BUY); ok('checkout: the whole person goes to payment', r[0]==200 and '/pay/test' in r[1].get('url',''), r[:2])
    cc=card('ada@x.com')
    r=post('/api/public/checkout',dict(BUY,items=[{'typeId':one,'qty':1}],email='first@x.com',phone='+90 532 111 00 10'))
    if r[0]==200: form_ok=urllib.request.build_opener(urllib.request.ProxyHandler({})).open(urllib.request.Request(B+'/api/public/pay/test?o='+r[1]['url'].split('=')[-1],data=b'result=ok',method='POST',headers={'content-type':'application/x-www-form-urlencoded'}))
    by={x['id']:x for x in anon.req('/api/public/shop?slug='+slug2)[1]['types']}; ok('a type sells out', by[one]['state']=='soldout', by[one])
    W={'slug':slug2,'typeId':one,'firstName':'Liam','lastName':'Ross','email':'liam@x.com','phone':'+44 7700 900123','birthDate':'1996-02-02','gender':'male'}
    r=post('/api/public/waitlist',W,phone=None); ok('waitlist: needs the phone', r[0]==400 and 'phone' in err(r).lower(), r[:2])
    r=post('/api/public/waitlist',W,birthDate=None); ok('waitlist: needs the date of birth', r[0]==400 and 'date of birth' in err(r), r[:2])
    r=post('/api/public/waitlist',W); ok('waitlist: the whole person is accepted', r[0]==200, r[:2])
    w=[x for x in a.req(T)[1]['waitlist'] if x['email']=='liam@x.com']; ok('waitlist: HQ has the phone', len(w)==1 and w[0].get('phone')=='+447700900123', w)
    cc=card('liam@x.com'); ok('waitlist: a card with date of birth and gender', cc.get('birthDate')=='1996-02-02' and cc.get('gender')=='erkek', cc)

    if os.environ.get('UI'):
        import asyncio
        from playwright.async_api import async_playwright
        SHOT=os.environ.get('SHOTS','')
        async def ui():
            async with async_playwright() as p:
                b=await p.chromium.launch(); errs=[]
                ctx=await b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,is_mobile=True,has_touch=True)
                await ctx.route('**/*googletagmanager*', lambda r: r.abort())
                pg=await ctx.new_page(); pg.on('pageerror',lambda e: errs.append(str(e)))
                shot=lambda name, sel=None: (pg.locator(sel).screenshot(path=SHOT+'/'+name+'.png') if sel else pg.screenshot(path=SHOT+'/'+name+'.png', full_page=True)) if SHOT else asyncio.sleep(0)
                msg=lambda sel='#g-msg': pg.inner_text(sel)
                # --- the invitation
                await pg.goto(B+inv); await pg.wait_for_selector('#g-first', state='attached')
                if await pg.is_visible('[data-way=standing]'): await pg.click('[data-way=standing]')
                await pg.wait_for_selector('#g-first', state='visible')
                req=await pg.evaluate("['#g-first','#g-last','#g-email','#g-phone','#g-dd','#g-g'].map(s=>{var e=document.querySelector(s);return !!(e&&e.required)})")
                ok('invitation: first and last name, e-mail, phone, date of birth and gender, all required', all(req), req)
                await pg.fill('#g-first','Zeynep'); await pg.fill('#g-last','Arı'); await pg.fill('#g-email','zeynep@x.com'); await pg.fill('#g-phone','532 222 33 44'); await pg.check('#g-consent')
                errs_=lambda: pg.evaluate("Array.from(document.querySelectorAll('#g-form .g-err')).map(e=>e.textContent).join(' | ')")
                await pg.click('#g-form button[type=submit]'); t=await errs_(); ok('invitation: asks for the date of birth and the gender, under their boxes', 'Enter your date of birth.' in t and 'Choose your gender.' in t, t)
                await pg.select_option('#g-dd','3'); await pg.select_option('#g-form [name=dobMonth]','4'); await pg.select_option('#g-form [name=dobYear]','2008')
                t=await errs_(); ok('invitation: a box drops its warning once it is answered', 'date of birth' not in t and 'Choose your gender.' in t, t)
                await pg.select_option('#g-g','female'); await pg.click('#g-form button[type=submit]'); t=await errs_(); ok('invitation: too young for 21+ is told so on the page', 'aged 21 and over' in t, t)
                await pg.select_option('#g-form [name=dobYear]','1994')
                await pg.click('#g-add'); await pg.wait_for_selector('#g-names .g-pass')
                k=await pg.evaluate("Array.from(document.querySelectorAll('#g-names .g-pass [name]')).map(e=>e.name+(e.required?'*':''))")
                ok('invitation: a guest’s pass asks first and last name, phone and gender', k==['guestFirst*','guestLast*','guestCc','guestPhone*','guestGender*'], k)
                await pg.click('#g-form button[type=submit]'); t=await errs_(); ok('invitation: the guest’s details are needed', 'Guest 1’s first name' in t and 'Guest 1’s last name' in t and 'Guest 1’s gender' in t and 'WhatsApp number' in t, t)
                g='#g-names .g-pass '; await pg.fill(g+'[name=guestFirst]','Kerem'); await pg.fill(g+'[name=guestLast]','Su'); await pg.fill(g+'[name=guestPhone]','532 444 55 66'); await pg.select_option(g+'[name=guestGender]','male')
                await shot('20-invitation-form','#g-form')
                await pg.click('#g-form button[type=submit]'); await pg.wait_for_selector('.g-done'); ok('invitation: sent', True)
                rs={x['email']:x for x in a.req('/api/hq/rsvps/'+eid)[1]['rsvps'] if x.get('email')}; z=rs.get('zeynep@x.com',{})
                ok('invitation: what the page sent is what HQ shows', z.get('birthDate')=='1994-04-03' and z.get('gender')=='kadin' and z.get('phone')=='+905322223344' and [(x.get('name'),x.get('phone'),x.get('gender')) for x in z.get('plusPeople') or []]==[('Kerem Su','+905324445566','erkek')], z)
                # --- the table page
                await pg.goto(B+'/tables?e='+eid+'&t='+tok); await pg.wait_for_selector('#t-first')
                await pg.fill('#t-first','Mira'); await pg.fill('#t-last','Taş'); await pg.fill('#t-phone','532 555 66 77'); await pg.fill('#t-email','mira@x.com')
                await pg.select_option('#t-dd','9'); await pg.select_option('#tf [name=dobMonth]','9'); await pg.select_option('#tf [name=dobYear]','1990'); await pg.select_option('#t-g','female')
                await shot('21-table-form','#tf'); await pg.click('#send'); await pg.wait_for_selector('#done:not([hidden])', timeout=10000)
                cc=card('mira@x.com'); ok('table page: sent, the card has date of birth and gender', cc.get('birthDate')=='1990-09-09' and cc.get('gender')=='kadin', cc)
                # --- the link page
                await pg.goto(B+'/links#guest-list'); await pg.wait_for_selector('#j-first')
                await pg.fill('#j-first','Nil'); await pg.fill('#j-last','Kar'); await pg.fill('#j-email','nil@x.com'); await pg.fill('#j-phone','+90 532 777 88 99')
                await pg.click('#join-submit'); ok('link page: asks for the date of birth', 'date of birth' in await msg('#join-msg'), await msg('#join-msg'))
                await pg.select_option('#j-dd','1'); await pg.select_option('#join-form [name=dobMonth]','12'); await pg.select_option('#join-form [name=dobYear]','1997'); await pg.select_option('#j-g','other'); await pg.check('#j-consent')
                await shot('22-link-form','#join'); await pg.click('#join-submit'); await pg.wait_for_function("document.getElementById('join-title').textContent.indexOf('on the list')>-1")
                cc=card('nil@x.com'); ok('link page: sent, the card says Diğer', cc.get('gender')=='diger' and cc.get('birthDate')=='1997-12-01', cc)
                # --- the community form on the site
                await pg.goto(B+'/#community'); f=pg.locator('form[data-form=community]'); await f.locator('[name=firstName]').wait_for()
                await f.locator('[name=firstName]').fill('Ufuk'); await f.locator('[name=lastName]').fill('Er'); await f.locator('[name=email]').fill('ufuk@x.com'); await f.locator('[name=phone]').fill('+90 532 888 99 00')
                await f.locator('[name=dobDay]').select_option('5'); await f.locator('[name=dobMonth]').select_option('5'); await f.locator('[name=dobYear]').select_option('1993'); await f.locator('[name=gender]').select_option('male'); await f.get_by_text('All cities').click(); await f.locator('[name=consent]').check()
                await shot('23-community-form','form[data-form=community]'); await f.locator('button[type=submit]').click(); await f.locator('.result:not([hidden])').wait_for(); res=await f.locator('.result').inner_text()
                cc=card('ufuk@x.com'); ok('community form: sent, the card has date of birth and gender', 'on the list' in res and cc.get('birthDate')=='1993-05-05' and cc.get('gender')=='erkek' and cc.get('phone')=='+905328889900', (res,cc))
                # --- the ticket shop
                await pg.goto(B+'/events/'+slug2); await pg.wait_for_selector('[data-inc="'+std+'"]'); await pg.click('[data-inc="'+std+'"]'); await pg.click('[data-next]'); await pg.wait_for_selector('#sh-first')
                await pg.fill('#sh-first','Ece'); await pg.fill('#sh-last','Naz'); await pg.fill('#sh-email','ece@x.com'); await pg.fill('#sh-phone','532 999 00 11')
                await pg.select_option('#sh-dd','2'); await pg.select_option('#sh-form [name=dobMonth]','2'); await pg.select_option('#sh-form [name=dobYear]','2011'); await pg.select_option('#sh-g','female'); await pg.check('#sh-form [name=terms]')
                await pg.click('#sh-form button[type=submit]'); t=await pg.inner_text('#sh-form [data-err=birthDate]'); ok('shop: under 18 is told so under the date of birth', 'aged 18 and over' in t, t)
                await pg.select_option('#sh-form [name=dobYear]','2000'); await pg.wait_for_timeout(100); t=await pg.inner_text('#sh-form [data-err=birthDate]'); ok('shop: the note goes away once the date is fine', t.strip()=='', t)
                await shot('24-shop-form','#sh-form')
                await pg.click('#sh-form button[type=submit]'); await pg.wait_for_url('**/pay/test**', timeout=10000); ok('shop: on to payment', '/pay/test' in pg.url, pg.url)
                cc=card('ece@x.com'); ok('shop: the buyer’s card has date of birth and gender', cc.get('birthDate')=='2000-02-02' and cc.get('gender')=='kadin', cc)
                # --- the waitlist of the sold-out type
                await pg.goto(B+'/events/'+slug2); await pg.wait_for_selector('[data-wait="'+one+'"]'); await pg.click('[data-wait="'+one+'"]'); await pg.wait_for_selector('[data-waitform] #sh-w')
                k=await pg.evaluate("Array.from(document.querySelectorAll('[data-waitform] [name]')).map(e=>e.name)")
                ok('waitlist: asks the whole person', all(x in k for x in ['firstName','lastName','email','cc','phone','dobDay','dobMonth','dobYear','gender']), k)
                await pg.fill('#sh-w','Oya'); await pg.fill('#sh-wl','Gök'); await pg.fill('#sh-we','oya@x.com'); await pg.fill('#sh-wp','532 123 98 76')
                await pg.click('[data-waitform] button[type=submit]'); ok('waitlist: asks for the date of birth', 'date of birth' in await pg.inner_text('[data-waitform] .g-msg'), await pg.inner_text('[data-waitform] .g-msg'))
                await pg.select_option('#sh-wdd','7'); await pg.select_option('[data-waitform] [name=dobMonth]','7'); await pg.select_option('[data-waitform] [name=dobYear]','1991'); await pg.select_option('#sh-wg','female')
                await shot('25-waitlist-form','[data-waitform]'); await pg.click('[data-waitform] button[type=submit]'); await pg.wait_for_selector('text=You are on the list')
                w=[x for x in a.req(T)[1]['waitlist'] if x['email']=='oya@x.com']; ok('waitlist: sent with phone, date of birth and gender', len(w)==1 and w[0].get('phone')=='+905321239876' and w[0].get('birthDate')=='1991-07-07' and w[0].get('gender')=='kadin', w)
                ok('no script errors on the pages', not errs, errs)
                await b.close()
        asyncio.run(ui())
finally:
    srv.terminate()
print(sum(R),'/',len(R)); sys.exit(0 if all(R) else 1)
