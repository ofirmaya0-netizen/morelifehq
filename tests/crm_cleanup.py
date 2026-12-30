# CRM clean-up: duplicate cards found and merged into one, people without a phone filtered and deleted (python3 tests/crm_cleanup.py).
import sys, os, json, re, threading, http.server, urllib.parse, hashlib, asyncio
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
WA=[]; MAIL=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def _out(self,code,obj): self.send_response(code); self.end_headers(); self.wfile.write(json.dumps(obj).encode())
    def do_GET(self): self._out(200,{'results':[{'id':'ch-wa','platformId':'whatsapp','name':'WhatsApp','status':'active'}]})
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['content-length'])))
        (MAIL if self.path=='/emails' else WA).append(b); self._out(202,{'id':'x1','status':'accepted'})
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8996),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(BIRD_ACCESS_KEY='bk', BIRD_WORKSPACE_ID='ws1', BIRD_API_URL='http://127.0.0.1:8996', RESEND_API_KEY='re', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8996/emails')
from harness import *
D=ROOT+'/.data'
def put(key, val):  # a record written straight into the local store, the way older imports left them
    with open(D+'/'+urllib.parse.quote(key, safe=''),'w') as f: json.dump(val, f)
def get(key):
    try: return json.load(open(D+'/'+urllib.parse.quote(key, safe='')))
    except Exception: return None
def keys(prefix): return [urllib.parse.unquote(x) for x in os.listdir(D) if urllib.parse.unquote(x).startswith(prefix)]
def fresh():  # the contact snapshot is rebuilt on the next read
    try: os.remove(D+'/'+urllib.parse.quote('cache/contacts', safe=''))
    except FileNotFoundError: pass
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    mk=lambda **c: a.req('/api/hq/contacts','POST',c)[1]['contact']
    k1=mk(name='Ada Tuzcu', phone='05380543743', tags='vip', notes='VIP masası')
    ah1=mk(name='Ahmet Sevil', email='ahmet@x.com', source='crm_ml.xlsx'); ah2=mk(name='Ahmet Sevil', phone='+905324272364', source='VIP.csv')
    b1=mk(name='Bartu Olcay', phone='+905325960017'); b2=mk(name='Bartu Olcay', phone='+13322946046')
    al1=mk(name='Alek Çetinkaya', email='alek2@x.com'); al2=mk(name='Alek Cetinkaya', phone='+905380533786', email='alek@x.com')
    c1=mk(name='Can', email='can1@x.com'); c2=mk(name='Can', email='can2@x.com')
    d_new=mk(name='Defne Abas', phone='+905301527878'); d_old=mk(name='Defne Abas', source='Eski liste')
    bos=mk(name='Boş Kişi'); ret=mk(name='Ret Kişi', email='ret@x.com', tags='mesaj-istemiyor')
    # cards an older import left behind: the same number written another way, the same e-mail on two cards
    dup={'id':'dupAda0000001','name':'ada tuzcu','email':'ada@x.com','phone':'5380543743','instagram':'adatz','company':'','tags':['rsvp'],'source':'RSVP','notes':'',
         'consent':{'marketing':True,'channels':['email'],'at':'2026-10-01T10:00:00.000Z','source':'RSVP formu','version':'1','log':[{'at':'2026-10-01T10:00:00.000Z','granted':True,'channels':['email'],'source':'RSVP formu','version':'1'}]},
         'createdAt':'2026-01-01T00:00:00.000Z','updatedAt':'2026-01-01T00:00:00.000Z'}
    put('contacts/dupAda0000001', dup)
    put('contacts/zeyA000000001', {'id':'zeyA000000001','name':'Zeynep Kaya','email':'zey@x.com','phone':'','tags':['bodrum'],'source':'CSV','notes':'','createdAt':'2025-05-01T00:00:00.000Z','updatedAt':'2025-05-01T00:00:00.000Z'})
    put('contacts/zeyB000000001', {'id':'zeyB000000001','name':'Zey Kaya','email':'zey@x.com','phone':'','tags':['london'],'source':'CSV','notes':'Arkadaşı: Ece','createdAt':'2026-02-01T00:00:00.000Z','updatedAt':'2026-02-01T00:00:00.000Z'})
    put('contactEmail/'+hashlib.sha256(b'zey@x.com').hexdigest()[:32], {'id':'zeyB000000001'})
    put('wathreads/t1', {'contactId':k1['id'],'name':'Ada','lastAt':'2026-12-01T00:00:00.000Z'})
    fresh()
    # an event, a list for it, and a personal invitation sent to the card that will be merged away
    eid=a.req('/api/hq/events','POST',{'title':'NYE','venue':'V','city':'Istanbul','date':'2027-12-31','time':'23:00','visibility':'private'})[1]['event']['id']
    a.req('/api/hq/events/'+eid+'/publish','POST',{}); a.req('/api/hq/whatsapp/settings','PUT',{'invite':{'projectId':'aaaa1111','version':'bbbb2222'}})
    E='/api/hq/events/'+eid
    aid=a.req('/api/hq/audiences','POST',{'name':'NYE listesi','forEvent':eid})[1]['audience']['id']
    au=get('audiences/'+aid); au['members']=[k1['id'],'dupAda0000001',d_old['id'],d_new['id'],bos['id']]; put('audiences/'+aid, au)
    st,j,_=a.req(E+'/invite-send','POST',{'contactIds':[k1['id']],'channels':{'wa':True}}); ok('invitation sent to the first Ada card', st==200 and j['sent']['wa']==1, j)
    tok={p['key']:p['value'] for p in WA[-1]['template']['parameters']}['token']
    anon.req('/invite?t='+tok,raw=True)
    st,j,_=anon.req('/api/public/rsvp','POST',{'t':tok,'name':'Ada Tuzcu','email':'ada.t@y.com','phone':'05380543743','consent':True}); ok('Ada asks for a place through her link', st in (200,201), j)
    r0=[get(k) for k in keys('rsvps/'+eid+'/')][0]; ok('the request points at the first card', r0['contactId']==k1['id'] and r0['inviteOf']==k1['id'], r0)

    # ---------- finding duplicates ----------
    st,j,_=a.req('/api/hq/contacts/duplicates'); G={g['members'][0]['name']:g for g in j['groups']}
    ok('six people on more than one card; single-word names are not matched', st==200 and len(j['groups'])==6 and 'Can' not in G and j['totals']=={'groups':6,'cards':12,'sure':4,'maybe':2}, (j.get('totals'),list(G)))
    ga=G.get('Ada Tuzcu') or G.get('ada tuzcu'); ok('same number written two ways: sure, the fuller card is kept', ga and ga['keep']=='dupAda0000001' and ga['sure'] and [x['link'] for x in ga['members']]==['keep','phone'], ga)
    ok('same name, one card with e-mail and one with phone: sure, the phone card kept', G['Ahmet Sevil']['keep']==ah2['id'] and G['Ahmet Sevil']['members'][1]['link']=='name')
    gb=G['Bartu Olcay']; ok('same name, two different numbers: only a maybe', not gb['sure'] and gb['members'][1]['link']=='maybe' and gb['members'][1]['reason']=='Aynı isim, farklı telefon', gb)
    gal=[g for n,g in G.items() if n.startswith('Alek')][0]; ok('same name, different e-mails: a maybe too', gal['keep']==al2['id'] and gal['members'][1]['reason']=='Aynı isim, farklı e-posta', gal)
    ok('same e-mail on two cards: sure, the older card kept', G['Zeynep Kaya']['keep']=='zeyA000000001' and G['Zeynep Kaya']['members'][1]['link']=='email', G['Zeynep Kaya'])
    ok('Defne: the old card without contact details joins the new one', G['Defne Abas']['keep']==d_new['id'] and G['Defne Abas']['sure'])

    # ---------- merging ----------
    ok('nothing to merge is refused', a.req('/api/hq/contacts/merge','POST',{'groups':[]})[0]==400)
    ok('a card in two merges at once is refused', a.req('/api/hq/contacts/merge','POST',{'groups':[{'keep':b1['id'],'remove':[b2['id']]},{'keep':b2['id'],'remove':[al1['id']]}]})[0]==400)
    plan=[{'keep':g['keep'],'remove':[x['id'] for x in g['members'] if x['link'] not in ('keep','maybe')]} for g in j['groups']]; plan=[p for p in plan if p['remove']]
    st,j,_=a.req('/api/hq/contacts/merge','POST',{'groups':plan}); ok('the sure ones merge: 4 cards removed', st==200 and j['removed']==4 and j['groups']==4, j)
    ada=a.req('/api/hq/contacts/dupAda0000001')[1]
    c=ada['contact']; ok('the kept card has everything: best-written name, both cards’ tags and notes, Instagram', c['name']=='Ada Tuzcu' and set(c['tags'])>={'vip','rsvp','pazarlama-izni'} and c['notes'] in ('VIP masası','VIP masası\nDiğer e-posta: ada.t@y.com') and c['instagram']=='adatz' and c['phone']=='+905380543743', c)
    ok('its marketing permission is kept', ada['consent']['state']=='yes' and ada['consent']['channels']==['email'], ada['consent'])
    ok('the copy is gone', a.req('/api/hq/contacts/'+k1['id'])[0]==404)
    ok('the event request moved to the kept card (history shows it)', len(ada['history'])==1 and ada['history'][0]['eventId']==eid, ada['history'])
    r1=get('rsvps/'+eid+'/'+r0['id']); ok('request’s person and invitation now point at the kept card', r1['contactId']=='dupAda0000001' and r1['inviteOf']=='dupAda0000001', r1)
    ok('the personal link moved with its openings and “sent” mark; the old key opens the kept card', get('pinv/'+eid+'/dupAda0000001') and not get('pinv/'+eid+'/'+k1['id']) and get('invites/'+tok)['contactId']=='dupAda0000001' and len(keys('pinvhits/'+eid+'/dupAda0000001/'))==1 and get('sent/'+eid+'/c-dupAda0000001/invite-wa'))
    tr={x['name']:x for x in a.req(E+'/invite-tracking')[1]['rows']}; ok('tracking shows one Ada: sent, opened, applied', tr.get('Ada Tuzcu',{}).get('sent',{}).get('wa') and tr['Ada Tuzcu']['opens']==1 and tr['Ada Tuzcu']['own'], tr)
    ok('the WhatsApp thread follows', get('wathreads/t1')['contactId']=='dupAda0000001')
    au=get('audiences/'+aid); ok('the list holds each person once, on the kept cards', au['members']==['dupAda0000001',d_new['id'],bos['id']], au['members'])
    st,j,_=a.req(E+'/invite-send','POST',{'audienceId':aid,'channels':{'wa':True},'dryRun':True}); ok('nobody is invited twice: Ada counts as already answered', j['plan']['skip']['applied']==1 and j['plan']['wa']==1, j['plan'])
    ok('the number finds the kept card', a.req('/api/hq/contacts','POST',{'name':'X','phone':'+90 538 054 37 43'})[1].get('existingId')=='dupAda0000001')
    ah=a.req('/api/hq/contacts/'+ah2['id'])[1]['contact']; ok('Ahmet: phone and e-mail on one card, the e-mail finds it', ah['email']=='ahmet@x.com' and ah['phone']=='+905324272364' and a.req('/api/hq/contacts','POST',{'name':'Y','email':'ahmet@x.com'})[1].get('existingId')==ah2['id'], ah)
    z=a.req('/api/hq/contacts/zeyA000000001')[1]['contact']; ok('Zeynep: the other spelling of the name is kept in the notes, tags joined', 'Diğer isim: Zey Kaya' in z['notes'] and 'Arkadaşı: Ece' in z['notes'] and set(z['tags'])=={'bodrum','london'} and z['createdAt']=='2025-05-01T00:00:00.000Z', z)
    ok('the shared e-mail now finds the kept Zeynep', get('contactEmail/'+hashlib.sha256(b'zey@x.com').hexdigest()[:32])['id']=='zeyA000000001')
    st,j,_=a.req('/api/hq/contacts/duplicates'); ok('only the two maybes are left', st==200 and j['totals']=={'groups':2,'cards':4,'sure':0,'maybe':2}, j.get('totals'))
    st,j,_=a.req('/api/hq/contacts/merge','POST',{'groups':[{'keep':b1['id'],'remove':[b2['id']]}]}); b=a.req('/api/hq/contacts/'+b1['id'])[1]['contact']
    ok('a maybe merged by hand keeps the other number in the notes', st==200 and b['phone']=='+905325960017' and 'Diğer telefon: +13322946046' in b['notes'], b)
    ok('the other number is free again', a.req('/api/hq/contacts','POST',{'name':'Yeni','phone':'+13322946046'})[0]==201)
    log=[x['action'] for x in a.req('/api/hq/audit')[1]['entries']]; ok('merges are in the record of actions', log.count('Kopya kişileri birleştirdi')==2, log[:6])
    d1=a.req('/api/hq/contacts','POST',{'name':'Dogum Kalan','phone':'+905550101010'})[1]['contact']; d2=a.req('/api/hq/contacts','POST',{'name':'Dogum Kalan','email':'dk@x.com','birthDate':'2001-02-03'})[1]['contact']
    a.req('/api/hq/contacts/merge','POST',{'groups':[{'keep':d1['id'],'remove':[d2['id']]}]}); ok('the birth date comes along from the removed card', a.req('/api/hq/contacts/'+d1['id'])[1]['contact'].get('birthDate')=='2001-02-03'); a.req('/api/hq/contacts/delete','POST',{'ids':[d1['id']]})

    # ---------- people without a phone ----------
    st,j,_=a.req('/api/hq/contacts?limit=100&eksik=telefon'); names=sorted(x['name'] for x in j['contacts'])
    ok('filter: everyone without a phone, with counts', names==['Alek Çetinkaya','Boş Kişi','Can','Can','Ret Kişi','Zeynep Kaya'] and j['noPhone']==6 and j['noPhoneMail']==5 and j['matched']==6, (names, j.get('noPhone'), j.get('noPhoneMail')))
    ok('filter with no contact details at all', [x['name'] for x in a.req('/api/hq/contacts?limit=100&eksik=iletisim')[1]['contacts']]==['Boş Kişi'], a.req('/api/hq/contacts?limit=100&eksik=iletisim')[1])
    st,csvt,_=a.req('/api/hq/contacts.csv?eksik=telefon',raw=True); ok('the filtered list exports', csvt.count('\n')>=6 and 'Ret Kişi' in csvt and 'Bartu' not in csvt, csvt[:200])
    ok('the full list without paging can be filtered too', len(a.req('/api/hq/contacts?eksik=telefon')[1]['contacts'])==6)
    ok('deleting nobody is refused', a.req('/api/hq/contacts/delete','POST',{'ids':[]})[0]==400)
    st,j,_=a.req('/api/hq/contacts/delete','POST',{'ids':[x['id'] for x in a.req('/api/hq/contacts?eksik=telefon')[1]['contacts']]+[bos['id'],'nope']})
    ok('deleted, except the person who said no to messages (proof kept)', st==200 and j['deleted']==5 and j['kept']==1 and j['keptNames']==['Ret Kişi'] and j['missing']==1, j)
    left=sorted(x['name'] for x in a.req('/api/hq/contacts')[1]['contacts']); ok('what is left', left==['Ada Tuzcu','Ahmet Sevil','Alek Cetinkaya','Bartu Olcay','Defne Abas','Ret Kişi','Yeni'], left)
    ok('their e-mails are free again', a.req('/api/hq/contacts','POST',{'name':'Can Yeni','email':'can1@x.com'})[0]==201)
    ok('and they leave the list', get('audiences/'+aid)['members']==['dupAda0000001',d_new['id']], get('audiences/'+aid)['members'])
    ok('event requests are not touched by a delete', get('rsvps/'+eid+'/'+r0['id'])['contactId']=='dupAda0000001')
    log=[x['action'] for x in a.req('/api/hq/audit')[1]['entries']]; ok('the delete is in the record of actions', 'Kişileri CRM’den sildi' in log, log[:4])

    # ---------- the screen ----------
    for n,p in [('Selin Ataman','+905497799539'),('Selin Ataman',''),('Lara Öksüm','+447384361212'),('Lara Oksum','')]: a.req('/api/hq/contacts','POST',{'name':n,'phone':p,'email':'' if p else n.split()[0].lower()+'@z.com'})
    a.req('/api/hq/contacts','POST',{'name':'Adsız Kişi'})
    from playwright.async_api import async_playwright
    async def ui():
        async with async_playwright() as p:
            b=await p.chromium.launch(); errs=[]
            ctx=await b.new_context(viewport={'width':1360,'height':900}); name,val=a.cookie.split('=',1)
            await ctx.add_cookies([{'name':name,'value':val,'url':B}]); pg=await ctx.new_page()
            pg.on('pageerror',lambda e: errs.append(str(e)))
            await pg.goto(B+'/hq?view=crm'); await pg.wait_for_selector('#c-tools')
            ok('the “no phone” chip shows its count', ' '.join((await pg.inner_text('#c-nophone + span')).split())=='Telefonu yok 5', await pg.inner_text('#c-nophone + span'))
            await pg.click('#c-tools summary'); await pg.click('#c-dupes'); await pg.wait_for_selector('.drawer #dup-go')
            ok('the drawer lists the people on two cards', await pg.locator('.drawer [id^=dg]').count()==2 and 'Kopya kişiler' in await pg.inner_text('.drawer h2'), await pg.locator('.drawer [id^=dg]').count())
            if os.environ.get('SHOTS'): await pg.screenshot(path=os.environ['SHOTS']+'/crm-kopyalar.png')
            ok('sure ones ticked, maybes not', await pg.inner_text('#dup-go')=='2 kopya kartı birleştir', await pg.inner_text('#dup-go'))
            await pg.click('[data-dsel=none]'); ok('nothing chosen: the button waits', await pg.is_disabled('#dup-go'))
            await pg.click('[data-dsel=sure]'); await pg.click('#dup-go'); ok('first press asks to be sure', (await pg.inner_text('#dup-go')).startswith('Eminim'))
            await pg.click('#dup-go'); await pg.wait_for_selector('.toast.ok'); ok('merged from the screen', '2 kopya kart silindi' in await pg.inner_text('.toast.ok'), await pg.inner_text('.toast.ok'))
            await pg.wait_for_selector('#c-nophone'); await pg.check('#c-nophone'); await pg.wait_for_selector('#c-del-nophone')
            ok('the filter shows who has no phone', await pg.locator('tr.crm-row').count()==3, await pg.locator('tr.crm-row').count())
            await pg.click('#c-del-nophone'); await pg.wait_for_selector('.modal')
            ok('the delete dialog counts them and offers to keep e-mails', '3 kişi' in await pg.inner_text('.modal') and '2 tanesinin e-postası var' in await pg.inner_text('.modal') and await pg.locator('.modal #m-chk').count()==1, await pg.inner_text('.modal'))
            if os.environ.get('SHOTS'): await pg.wait_for_timeout(500); await pg.screenshot(path=os.environ['SHOTS']+'/crm-telefonsuz.png')
            await pg.click('#m-ok'); await pg.wait_for_selector('.toast.ok >> text=tutuldu')
            ok('deleted from the screen; the opt-out stays', '2 kişi silindi' in await pg.inner_text('.toast.ok >> text=tutuldu'), await pg.inner_text('.toast.ok >> text=tutuldu'))
            ok('no script errors', not errs, errs)
            await b.close()
    asyncio.run(ui())
    names=sorted(x['name'] for x in a.req('/api/hq/contacts')[1]['contacts']); ok('after the screen: one Selin, one Lara, Ret Kişi kept', names.count('Selin Ataman')==1 and sum(n.startswith('Lara') for n in names)==1 and 'Ret Kişi' in names and 'Adsız Kişi' not in names and 'Can Yeni' not in names, names)
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); print(open('/tmp/dev.err').read()[-1500:])
sys.exit(0 if all(R) else 1)
