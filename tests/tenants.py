# Venue workspaces: isolation, own sign-in, own name and accounts, modules, the platform owner's read-only look and export
# (python3 tests/tenants.py).
import sys, os, re, json, glob, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
class H(C):
    """A browser on one address: keeps every cookie the server sets."""
    def __init__(s, host=''): s.host=host; s.jar={}; s.cookie=''
    def req(s, path, method='GET', data=None, headers=None, raw=False):
        h=dict(headers or {})
        if s.host: h['host']=s.host
        s.cookie='; '.join(k+'='+v for k,v in s.jar.items()); s.last_set_cookie=None
        out=C.req(s, path, method, data, h, raw)
        for part in re.split(r', (?=[a-z_0-9]+=)', out[2].get('set-cookie') or ''):
            kv=part.split(';')[0]
            if '=' in kv:
                k,v=kv.split('=',1)
                if v: s.jar[k]=v
                else: s.jar.pop(k,None)
        return out
srv=start()
try:
    boss=H(); anon=H()
    st,_,_=anon.req('/api/platform/tenants'); ok('platform API needs a sign-in', st==401, st)
    st,t,_=anon.req('/platform',raw=True); ok('platform page shows the sign-in to a stranger', st==200 and 'id="password"' in t)
    boss.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    st,j,_=boss.req('/api/platform/me'); ok('platform: owner is in', st==200 and j['email']=='admin@example.com', j)
    st,j,_=boss.req('/api/platform/tenants','POST',{'name':'Alice','ownerName':'Ada Lovelace','ownerEmail':'ada@alice.test','hosts':'alice.test'})
    ok('platform: venue created with an onboarding link', st==201 and '/start?k=' in j['tenant']['onboarding']['url'], j)
    tid=j['tenant']['id']; k=j['tenant']['onboarding']['url'].split('k=')[1]
    st,j2,_=boss.req('/api/platform/tenants','POST',{'name':'Alice Two','slug':'alice','ownerEmail':'x@y.co'}); ok('platform: a short name is taken once', st==409, j2)
    st,j2,_=boss.req('/api/platform/tenants','POST',{'name':'Other','ownerEmail':'x@y.co','hosts':'alice.test'}); ok('platform: an address belongs to one venue', st==400, j2)

    # --- onboarding: the key finds the workspace, the owner picks a password
    v=H('alice.test')
    st,t,_=v.req('/start?k='+k,raw=True); ok('onboarding page opens in the venue name', st==200 and 'More Life' not in t and 'window.BRAND' in t, t[:200])
    st,j,_=v.req('/api/public/onboard?k='+k); ok('onboarding: says whose it is', st==200 and j['venue']=='Alice' and j['email']=='ada@alice.test' and not j['hasAccount'], j)
    st,j,_=v.req('/api/public/onboard?k=wrong-key-wrong-key-wrong-key'); ok('onboarding: wrong key', st==404, st)
    st,j,_=v.req('/api/public/onboard','POST',{'k':k,'password':'short'}); ok('onboarding: short password refused', st==400, j)
    st,j,_=v.req('/api/public/onboard','POST',{'k':k,'password':'alice-password-1'}); ok('onboarding: account made and signed in', st==200 and any(c.startswith('hq_s_') for c in v.jar), (j, v.jar))
    st,j,_=v.req('/api/public/onboard','POST',{'k':k,'password':'another-password-1'}); ok('onboarding: the key cannot make a second owner', st==409, j)
    st,se,_=v.req('/api/hq/session'); ok('venue owner session', st==200 and se['role']=='owner' and se['workspace']['name']=='Alice', se)
    ok('venue menu follows its modules', 'crm' in se['screens'] and 'website' not in se['screens'] and 'seo' not in se['screens'] and 'booking' not in se['screens'], se['screens'])

    # --- isolation
    st,j,_=v.req('/api/hq/events','POST',{'title':'Alice Opening','date':'2027-01-10','venue':'Alice','city':'Istanbul'}); ok('venue: event created', st in (200,201), j); aev=j['event']['id']
    st,j,_=boss.req('/api/hq/events'); ok('More Life does not see the venue event', st==200 and not any(e['title']=='Alice Opening' for e in j['events']), j)
    st,j,_=boss.req('/api/hq/events','POST',{'title':'More Life Night','date':'2027-01-11','venue':'Lucca','city':'Bodrum'}); ok('More Life: event created', st in (200,201), j)
    st,j,_=v.req('/api/hq/events'); ok('venue sees only its own events', [e['title'] for e in j['events']]==['Alice Opening'], j)
    st,j,_=boss.req('/api/hq/events/'+aev); ok('More Life cannot open the venue event by id', st==404, st)
    x=H(); x.jar={c2:val for c2,val in v.jar.items() if c2!='hq_w'}; st,_,_=x.req('/api/hq/events'); ok('a venue session opens nothing on More Life address', st==401, st)
    y=H('alice.test'); y.jar=dict(boss.jar); st,_,_=y.req('/api/hq/events'); ok('More Life session opens nothing on the venue address', st==401, st)
    z=H('alice.test'); st,j,_=z.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'}); ok('platform owner password does not sign in to a venue', st==401, j)
    z=H('alice.test'); st,j,_=z.req('/api/hq/login','POST',{'email':'ada@alice.test','password':'alice-password-1'}); ok('venue owner signs in with her password', st==200, j)
    st,j,_=H().req('/api/hq/login','POST',{'email':'ada@alice.test','password':'alice-password-1'}); ok('venue owner cannot sign in to More Life', st==401, j)
    st,j,_=v.req('/api/platform/tenants'); ok('platform API does not exist on a venue address', st==404, st)
    st,j,_=v.req('/api/hq/contacts','POST',{'name':'Guest One','email':'g1@x.co'}); ok('venue: contact', st in (200,201), j)
    st,j,_=boss.req('/api/hq/contacts'); ok('More Life CRM stays empty', st==200 and len(j['contacts'])==0, j)

    # --- name and look
    st,t,_=v.req('/hq',raw=True); ok('venue HQ carries the venue name', st==200 and 'Alice <i>HQ</i>' in t and 'More Life' not in t and '/api/public/brand/logo' in t)
    st,t,_=boss.req('/hq',raw=True); ok('More Life HQ is unchanged', 'More Life <i>HQ</i>' in t and 'window.BRAND' not in t and '/img/logo.svg' in t)
    st,t,_=z.req('/pass?t=x',raw=True); ok('venue guest page in its own name', st==200 and 'more life' not in t.lower() and 'alice' in t)
    st,t,h=anon.req('/pass?t=x',raw=True); ok('More Life guest page is the file as it was', t==open(ROOT+'/site/pass.html',encoding='utf8').read() and h.get('x-robots-tag')=='noindex' and h.get('referrer-policy')=='no-referrer')
    st,t,h=anon.req('/venue?k=x',raw=True); ok('More Life venue page keeps its headers', t==open(ROOT+'/site/venue.html',encoding='utf8').read() and h.get('cache-control')=='no-store')
    st,t,h=v.req('/api/public/brand/logo',raw=True); ok('venue logo: a monogram until one is uploaded', st==200 and 'svg' in h.get('content-type') and '>A<' in t, t[:120])
    st,j,_=v.req('/api/hq/workspace','PUT',{'accent':'#3fb6a8','city':'Istanbul','senderName':'Alice Club'}); ok('venue: look saved', st==200 and j['workspace']['accent']=='#3fb6a8', j)
    st,t,_=v.req('/hq',raw=True); ok('venue colour reaches the page', '--acc:#3fb6a8' in t)
    st,j,_=v.req('/api/hq/workspace','PUT',{'accent':'red'}); ok('venue: bad colour refused', st==400, j)
    st,t,_=v.req('/',raw=True); ok('venue front page is its own', st==200 and '<title>Alice' in t and 'talent booking' not in t)
    st,j,_=v.req('/api/hq/events/'+aev+'/publish','POST',{}); ok('venue: event published', st==200, j)
    slug=j['event']['slug'] if 'event' in j else 'alice-opening'
    st,t,_=z.req('/events/'+slug,raw=True); ok('venue event page: venue name, not More Life', st==200 and 'Alice presents' in t and 'More Life' not in t, re.findall(r'More Life.{0,60}', t)[:3])
    st,t,_=anon.req('/events/'+slug,raw=True); ok('venue event page does not exist on More Life address', st==404, st)

    # --- the venue's own site and its health
    st,j,_=v.req('/api/hq/session'); ok('venue has its site and health screens', 'site' in j['screens'] and 'saglik' in j['screens'], j['screens'])
    st,j,_=v.req('/api/hq/workspace'); ok('website is a paid extra: offered at its price, not open', st==200 and not j['siteOffer']['on'] and j['siteOffer']['price']==500 and j['siteOffer']['currency']=='USD' and j['siteOffer']['request'] is None, j.get('siteOffer'))
    st,j,_=v.req('/api/hq/venue-site','PUT',{'tagline':'x'}); ok('website: closed until it is opened', st==403, j)
    st,j,_=v.req('/api/hq/workspace/site-request','POST',{'note':'We have our own domain'}); ok('website: the venue asks for it', st==200 and j['siteOffer']['request']['status']=='requested', j.get('siteOffer'))
    st,j,_=v.req('/api/hq/workspace/site-request','POST',{}); ok('website: one open request at a time', st==409, j)
    st,j,_=boss.req('/api/platform/tenants'); t1=[x for x in j['tenants'] if x['id']==tid][0]; ok('website: the request reaches the platform', t1['site']['request']['status']=='requested' and t1['site']['request']['note']=='We have our own domain', t1['site'])
    st,j,_=boss.req('/api/platform/tenants/'+tid,'PUT',{'site':'open'}); ok('website: opened once paid', j['tenant']['site']['on'] and j['tenant']['site']['request']['status']=='done', j['tenant']['site']); time.sleep(0.1)
    st,j,_=boss.req('/api/hq/session'); ok('More Life keeps its own website editor, gets health', 'site' not in j['screens'] and 'website' in j['screens'] and 'saglik' in j['screens'], j['screens'])
    st,j,_=v.req('/api/hq/venue-site','PUT',{'tagline':'Late nights in Karaköy','about':'A small room with a big sound.','address':'Kemankeş Cd. 1','hours':'Wed–Sat 22:00–04:00','whatsapp':'+90 532 000 00 00','instagram':'@aliceclub','menu':'# Cocktails\nNegroni | Gin, Campari, vermouth | 450 TL\nSpritz | 420 TL','mapUrl':'javascript:alert(1)'}); ok('venue site: a bad link is refused', st==400, j)
    st,j,_=v.req('/api/hq/venue-site','PUT',{'tagline':'Late nights in Karaköy','about':'A small room with a big sound.','address':'Kemankeş Cd. 1','hours':'Wed–Sat 22:00–04:00','whatsapp':'+90 532 000 00 00','instagram':'@aliceclub','menu':'# Cocktails\nNegroni | Gin, Campari, vermouth | 450 TL\nSpritz | 420 TL'}); ok('venue site: saved', st==200 and j['site']['instagram']=='aliceclub' and not j['site']['published'], j)
    st,t,_=z.req('/',raw=True); ok('venue site: nothing shows before it is published', st==200 and 'Late nights' not in t, t[:200])
    st,j,_=v.req('/api/hq/venue-site','PUT',{'published':True})
    st,t,_=z.req('/',raw=True,headers={'user-agent':'Mozilla/5.0 Chrome'}); ok('venue site: published with menu, contact, book button and search tags', all(x in t for x in ['Late nights in Karaköy','Negroni','450 TL','Spritz','wa.me/905320000000','instagram.com/aliceclub','application/ld+json','Alice Opening','<title>Alice']) and 'More Life' not in t, [x for x in ['Late nights in Karaköy','Negroni','450 TL','wa.me/905320000000','instagram.com/aliceclub','Alice Opening','<title>Alice'] if x not in t])
    st,j,_=v.req('/api/hq/health'); hk={c['key']:c for c in j['checks']}
    ok('health: scored, with what to fix first', st==200 and 0<j['score']<100 and hk['site-live']['level']=='warn' and 'galeri' in hk['site-live']['text'] and hk['ev-up']['level']=='ok' and hk['site-visits']['title'].startswith('Son 7 gün 1 ') and len(j['next'])>=1, j)
    st,j,_=boss.req('/api/hq/health'); ok('health works for More Life too', st==200 and not any(c['group']=='Site' for c in j['checks']), [c['key'] for c in j['checks']])
    st,t,_=anon.req('/',raw=True); ok('More Life home page untouched', 'talent booking' in t.lower() or 'more life' in t.lower())

    # --- modules
    st,j,_=v.req('/api/hq/bookings'); ok('module off: API refused', st==403 and 'Booking' in j['error'], j)
    st,j,_=boss.req('/api/platform/tenants/'+tid,'PUT',{'modules':{'booking':True}}); ok('platform: module switched on', st==200 and [m for m in j['tenant']['modules'] if m['key']=='booking'][0]['on'], j)
    import time; time.sleep(0.1)
    st,j,_=v.req('/api/hq/session'); ok('module on: menu has it', 'booking' in j['screens'], j['screens'])
    st,j,_=v.req('/api/hq/import-site-events','POST',{}); ok('More Life archive import is not offered to a venue', st==404, st)

    # --- own accounts, kept sealed
    st,j,_=v.req('/api/hq/workspace/integrations','PUT',{'whatsapp':{'accessKey':'bird-secret-key-ABCD','workspaceId':'ws-1'},'iyzico':{'apiKey':'iyzi-key-9999','secretKey':'iyzi-secret-1234','live':False}})
    ok('venue: accounts connected', st==200 and j['integrations']['whatsapp']['connected'] and j['integrations']['iyzico']['connected'], j)
    ok('keys come back masked', j['integrations']['whatsapp']['accessKey']=='••••ABCD' and 'bird-secret' not in json.dumps(j))
    blob=''.join(open(f,encoding='utf8',errors='replace').read() for d in glob.glob(ROOT+'/.data*') for f in glob.glob(d+'/*') if os.path.isfile(f))
    ok('keys are not stored in the clear', 'bird-secret-key-ABCD' not in blob and 'iyzi-secret-1234' not in blob)
    st,j,_=v.req('/api/hq/whatsapp'); ok('venue WhatsApp uses its own account', st==200 and j['status']['connected'], j.get('status'))
    st,j,_=boss.req('/api/hq/whatsapp'); ok('More Life WhatsApp is untouched', st==200 and not j['status']['connected'], j.get('status'))
    st,j,_=v.req('/api/hq/tickets/settings'); ok('venue payments: own iyzico ready', st==200 and j['providers']['iyzico']['ready'], j.get('providers'))
    st,j,_=boss.req('/api/hq/tickets/settings'); ok('More Life payments untouched', st==200 and not j['providers']['iyzico']['ready'], j.get('providers'))

    # --- team inside a venue
    st,j,_=v.req('/api/hq/team','POST',{'name':'Door Dan','email':'dan@alice.test','role':'door'}); ok('venue: team member', st==201, j)
    st,j,_=v.req('/api/hq/team'); ok('venue team: owner is the venue owner, listed once', j['owner']['email']=='ada@alice.test' and [m['name'] for m in j['members']]==['Door Dan'], j)
    st,j,_=v.req('/api/hq/workspace'); ok('setup list counts the progress', j['checklist']['done']>=4 and j['checklist']['total']>=7, j['checklist'])
    st,j,_=v.req('/api/hq/workspace/onboarding','POST',{'step':'finish'}); ok('onboarding finished', st==200 and j['onboarding']['doneAt'], j)
    w=H('alice.test'); w.req('/api/hq/login','POST',{'email':'dan@alice.test','password':'x'}); st,j,_=w.req('/api/hq/workspace','PUT',{'name':'Hacked'}); ok('only a signed-in owner changes the workspace', st==401, st)

    # --- the platform owner looks in: read-only, and on the venue's record
    st,j,_=boss.req('/api/platform/tenants'); t0=[x for x in j['tenants'] if x['id']==tid][0]
    ok('platform list: status and numbers', t0['statusLabel']=='Aktif' and t0['stats']['events']==1 and t0['stats']['contacts']==1 and t0['stats']['team']==1, t0)
    st,j,_=boss.req('/api/platform/tenants/'+tid); ok('platform detail: events, team, accounts', st==200 and j['events'][0]['title']=='Alice Opening' and j['integrations']['whatsapp'] and len(j['team'])==2, j)
    st,j,_=boss.req('/api/platform/observe','POST',{'id':tid}); ok('look-in opened', st==200 and 'hq_obs' in boss.jar, j)
    st,j,_=boss.req('/api/hq/session'); ok('look-in: session says whose data and read-only', j['observing']=='Alice' and j['readOnly'] and j['role']=='observer', j)
    st,j,_=boss.req('/api/hq/events'); ok('look-in: sees the venue events', [e['title'] for e in j['events']]==['Alice Opening'], j)
    st,j,_=boss.req('/api/hq/contacts'); ok('look-in: sees the venue CRM', len(j['contacts'])==1, j)
    st,j,_=boss.req('/api/hq/events','POST',{'title':'Nope'}); ok('look-in: cannot create', st==403, j)
    st,j,_=boss.req('/api/hq/events/'+aev,'PUT',{'title':'Changed'}); ok('look-in: cannot edit', st==403, j)
    st,j,_=boss.req('/api/hq/workspace/integrations','PUT',{'whatsapp':{'clear':True}}); ok('look-in: cannot touch accounts', st==403, j)
    st,j,_=boss.req('/api/hq/audit'); ok('look-in is written on the venue record', any(a['action']=='Salt okunur erişim açtı' for a in j['entries']), j['entries'][:2])
    st,j,_=v.req('/api/hq/events'); ok('venue data unchanged after the look-in', [e['title'] for e in j['events']]==['Alice Opening'], j)
    st,j,_=boss.req('/api/platform/observe','DELETE'); st,j,_=boss.req('/api/hq/session'); ok('look-in closed: back in More Life', not j['observing'] and j['role']=='owner' and not j['workspace'], j)
    st,j,_=boss.req('/api/hq/events'); ok('More Life events as before', [e['title'] for e in j['events']]==['More Life Night'], j)
    q=H(); q.jar={'hq_obs':boss.jar.get('hq_obs','x.9999999999.bad')}; st,_,_=q.req('/api/hq/events'); ok('a look-in cookie alone opens nothing', st==401, st)
    st,t,_=boss.req('/api/platform/tenants/'+tid+'/export',raw=True); d=json.loads(t)
    ok('export: every record, no passwords or keys', any(k2.startswith('events/') for k2 in d['records']) and any(k2.startswith('contacts/') for k2 in d['records']) and '"pass"' not in t and 'bird-secret' not in t and not any(k2.startswith('config/') for k2 in d['records']), list(d['records'])[:8])

    # --- suspend
    st,j,_=boss.req('/api/platform/tenants/'+tid,'PUT',{'status':'suspended'}); ok('platform: suspended', j['tenant']['status']=='suspended', j)
    time.sleep(0.1); st,j,_=v.req('/api/hq/session'); ok('suspended venue: HQ closed', st==403, st)
    st,t,_=v.req('/hq',raw=True); ok('suspended venue: page says so', st==403 and 'askıda' in t)
    st,t,_=z.req('/events/'+slug,raw=True); ok('suspended venue: guests still reach the event page', st==200)
    st,j,_=boss.req('/api/platform/tenants/'+tid,'PUT',{'status':'active'}); time.sleep(0.1); st,j,_=v.req('/api/hq/session'); ok('reopened', st==200, st)
    st,j,_=boss.req('/api/platform/tenants/'+tid+'/link','POST',{}); ok('platform: password link for the owner', st==200 and j['kind']=='password' and '/hq?kur=' in j['url'], j)
    st,j,_=v.req('/api/hq/session'); ok('password link signs the owner out', st==401, st)

    # --- every venue also answers on <short name>.morelife.events
    m=H('alice.morelife.events'); st,j,_=m.req('/api/hq/login','POST',{'email':'dan@alice.test','password':'x'}); st,t,_=m.req('/hq',raw=True); ok('venue answers on its morelife.events address', st==200 and 'Alice <i>HQ</i>' in t)
    st,t,_=H('www.morelife.events').req('/hq',raw=True); ok('www stays More Life', 'More Life <i>HQ</i>' in t)
    st,j,_=boss.req('/api/platform/tenants','POST',{'name':'Davet','ownerEmail':'x@y.co'}); ok('reserved short names are refused', st==400, j)
    # --- subscription: trial, grace, lock, paying by card (test provider) and by hand
    st,j,_=boss.req('/api/platform/tenants','POST',{'name':'Bill Club','ownerEmail':'b@bill.test','hosts':'bill.test','price':'40','currency':'USD','trialDays':'14'}); bid=j['tenant']['id']; bk=j['tenant']['onboarding']['url'].split('k=')[1]
    ok('billing: a new venue starts on trial at the set price', j['tenant']['billing']['state']=='trial' and j['tenant']['billing']['price']==40 and j['tenant']['billing']['currency']=='USD', j['tenant']['billing'])
    bv=H('bill.test'); bv.req('/api/public/onboard','POST',{'k':bk,'password':'bill-password-1'})
    st,j,_=bv.req('/api/hq/session'); ok('billing: trial clock starts with the account', j['billing']['state']=='trial' and j['billing']['daysLeft']==14 and not j['billing']['locked'], j['billing'])
    st,j,_=bv.req('/api/hq/events','POST',{'title':'Bill Night','date':'2027-02-01'}); ok('billing: panel works during trial', st in (200,201), j)
    st,j,_=boss.req('/api/platform/tenants/'+bid,'PUT',{'billing':{'trialEndsAt':'2026-12-05'}}); time.sleep(0.1)
    st,j,_=bv.req('/api/hq/session'); ok('billing: after the trial, a grace period', j['billing']['state']=='past_due' and j['billing']['graceLeft']>0 and not j['billing']['locked'], j['billing'])
    st,j,_=bv.req('/api/hq/events'); ok('billing: panel still works in grace', st==200, st)
    st,j,_=boss.req('/api/platform/tenants/'+bid,'PUT',{'billing':{'trialEndsAt':'2026-11-01'}}); time.sleep(0.1)
    st,j,_=bv.req('/api/hq/session'); ok('billing: unpaid after grace is locked', st==200 and j['billing']['locked'], j['billing'])
    st,j,_=bv.req('/api/hq/events'); ok('billing: locked panel refuses the rest', st==402, st)
    st,j,_=bv.req('/api/hq/billing'); ok('billing: locked venue still sees its subscription', st==200 and j['state']=='locked' and j['provider']=='test', j)
    st,t,_=H('bill.test').req('/events/x',raw=True); ok('billing: guest pages are not switched off', st==404 and 'Event not found' in t, st)
    st,j,_=bv.req('/api/hq/billing/subscribe','POST',{'name':'B','surname':'C','email':'b@bill.test','phone':'x','address':'A','city':'Istanbul'}); ok('billing: payer details are checked', st==400, j)
    st,j,_=bv.req('/api/hq/billing/subscribe','POST',{'name':'Bill','surname':'Club','email':'b@bill.test','phone':'+905321234567','address':'Some St 1','city':'Istanbul','identityNumber':'12345678901'}); ok('billing: subscribing opens the panel', st==200 and j['done'] and j['billing']['state']=='active', j)
    blob=''.join(open(f,encoding='utf8',errors='replace').read() for d in glob.glob(ROOT+'/.data*') for f in glob.glob(d+'/*') if os.path.isfile(f)); ok('billing: the identity number is not stored', '12345678901' not in blob)
    st,j,_=bv.req('/api/hq/events'); ok('billing: panel open again', st==200, st)
    st,j,_=bv.req('/api/hq/billing/cancel','POST',{}); ok('billing: cancelling keeps the paid period', st==200 and j['billing']['state']=='ending' and not j['billing']['locked'], j)
    st,j,_=boss.req('/api/platform/tenants/'+bid,'PUT',{'billing':{'markPaid':12}}); ok('billing: platform marks a transfer as paid', j['tenant']['billing']['state']=='active' and j['tenant']['billing']['daysLeft']>300, j['tenant']['billing'])
    st,j,_=boss.req('/api/platform/tenants'); ok('billing: monthly income counts paying venues', j['mrr'].get('USD')==40, j['mrr'])
    st,j,_=boss.req('/api/platform/tenants/'+bid,'PUT',{'billing':{'free':True}}); ok('billing: a venue can be made free', j['tenant']['billing']['state']=='free', j['tenant']['billing'])
    w2=H('bill.test'); st,j,_=w2.req('/api/hq/billing/subscribe','POST',{}); ok('billing: needs a sign-in', st==401, st)
    st,t,_=H('bill.test').req('/hq/rehber',raw=True); ok('set-up guide opens in the venue name', st==200 and 'Bird' in t and 'More Life' not in t)
    st,t,_=H().req('/hq/rehber',raw=True); ok('set-up guide on More Life address', st==200 and 'More Life' in t)
    # --- guest history, forecast, night report, floor plan, terms (in More Life's own workspace)
    def ev(title, date):
        st,j,_=boss.req('/api/hq/events','POST',{'title':title,'date':date,'venue':'Roof Bar','city':'Istanbul','capacity':50}); e=j['event']; st,j,_=boss.req('/api/hq/events/'+e['id']+'/publish','POST',{}); return j['event']
    def guest(e, name, dec='approved'):
        st,j,_=H().req('/api/public/rsvp','POST',{'slug':e['slug'],'name':name,'email':name.split()[0].lower()+'@ex.co','consent':True}); assert st==200,(st,j)
        st,j,_=boss.req('/api/hq/rsvps/'+e['id']); r=[x for x in j['rsvps'] if x['name']==name][0]
        if dec: st,j,_=boss.req('/api/hq/rsvps/'+e['id']+'/'+r['id']+'/decision','POST',{'decision':dec}); r=j['rsvp']
        return r
    today=time.strftime('%Y-%m-%d', time.gmtime(time.time()+3*3600))
    e1=ev('Roof One', today); e2=ev('Roof Two', today); e3=ev('Roof Three', today)
    for e in (e1,e2,e3):
        r=guest(e,'Reggie Regular'); st,j,_=boss.req('/api/hq/checkin','POST',{'eventId':e['id'],'token':r['passToken']}); assert j['result']=='ok',j
        guest(e,'Nora Noshow')
    ok('door: first visit is said so', j.get('note')=='İlk gelişi', j.get('note'))
    # the three nights become the past: their dates are moved back, and the ten-minute history cache is dropped
    for i,e in enumerate((e1,e2,e3)):
        st,j,_=boss.req('/api/hq/events/'+e['id'],'PUT',{'date':'2026-11-0'+str(i+1)}); st,j,_=boss.req('/api/hq/events/'+e['id']+'/publish','POST',{}); assert st==200,(st,j)
    for f in glob.glob(ROOT+'/.data/*guestStats*'): os.remove(f)
    e4=ev('Roof Four', today); r4=guest(e4,'Reggie Regular',None); n4=guest(e4,'Nora Noshow',None); guest(e4,'Fresh Face',None)
    st,j,_=boss.req('/api/hq/rsvps/'+e4['id']); L={x['name']:x['loyal'] for x in j['rsvps']}
    ok('request list: a regular is marked', L['Reggie Regular']['visits']==3 and 'Müdavim' in L['Reggie Regular']['label'] and L['Reggie Regular']['tone']=='ok', L['Reggie Regular'])
    ok('request list: repeated no-shows are marked', L['Nora Noshow']['noShows']==3 and L['Nora Noshow']['tone']=='bad' and 'gelmedi' in L['Nora Noshow']['label'], L['Nora Noshow'])
    ok('request list: a first-timer', L['Fresh Face']['label']=='İlk kez', L['Fresh Face'])
    st,j,_=boss.req('/api/hq/rsvps/'+e4['id']+'/'+r4['id']+'/decision','POST',{'decision':'approved'}); st,j,_=boss.req('/api/hq/checkin','POST',{'eventId':e4['id'],'token':j['rsvp']['passToken']}); ok('door: a regular is announced', j.get('note')=='4. gelişi · müdavim', j.get('note'))
    st,j,_=boss.req('/api/hq/summary'); f4=[u for u in j['upcoming'] if u['id']==e4['id']][0].get('forecast'); ok('summary: expected attendance', f4 and f4['expected']>=1, f4)
    st,j,_=boss.req('/api/hq/events/'+e1['id']+'/report'); rp=j['report']
    ok('night report: who came and who did not', st==200 and rp['total']==1 and rp['guests']['approved']==2 and rp['guests']['noShow']==1 and rp['guests']['rate']==50 and rp['noShows'][0]['name']=='Nora Noshow' and len(rp['hours'])==1, rp)
    st,j,_=H().req('/api/hq/events/'+e1['id']+'/report'); ok('night report needs a sign-in', st==401, st)
    plan={'w':800,'h':500,'shapes':[{'x':8,'y':8,'w':784,'h':484,'s':'b','k':'fix','c':'room','label':''},{'x':100,'y':100,'w':44,'h':44,'s':'e','k':'table','label':'VIP 1'},{'x':200,'y':100,'w':44,'h':44,'s':'e','k':'table','label':''},{'x':300,'y':40,'w':220,'h':44,'s':'r','k':'fix','c':'bar','label':'BAR'}]}
    st,j,_=boss.req('/api/hq/venue-links/plan-edit?venue=Roof%20Bar'); ok('floor plan: none yet', st==200 and j['plan'] is None, j)
    st,j,_=boss.req('/api/hq/venue-links/plan-edit','PUT',{'venue':'Roof Bar','plan':plan}); ok('floor plan: saved with its tables', st==200 and j['tables']==2, j)
    st,j,_=boss.req('/api/hq/venue-links/plan?event='+e4['id']); tb=[x for x in j['plan']['shapes'] if x['k']=='table']; ok('floor plan: used by the event at that venue', len(tb)==2 and tb[0]['label']=='VIP 1' and tb[1]['label']=='Masa 2' and tb[0]['id']!=tb[1]['id'], j.get('plan'))
    st,j,_=boss.req('/api/hq/venue-links/plan-edit','PUT',{'venue':'Roof Bar','plan':{'w':800,'h':500,'shapes':[plan['shapes'][0]]}}); ok('floor plan: needs a table', st==400, j)
    st,j,_=boss.req('/api/hq/inbox/nokey/suggest','POST',{}); ok('reply draft: off without a key', st==409, j)
    st,j,_=boss.req('/api/platform/terms'); ok('terms: a draft to start from, nothing published', st==200 and not j['publishedAt'] and 'ŞİRKET UNVANI' in j['draft'], j.get('publishedAt'))
    st,j2,_=boss.req('/api/platform/terms','PUT',{'text':j['draft']}); ok('terms: placeholders must be filled', st==400, j2)
    st,j2,_=boss.req('/api/platform/terms','PUT',{'text':j['draft'].replace('[ŞİRKET UNVANI]','Acme A.Ş.').replace('[SÜRE]','30 gün').replace('[ŞEHİR]','İstanbul')}); ok('terms: published', st==200 and j2['version']==1, j2)
    st,j,_=boss.req('/api/platform/tenants','POST',{'name':'Terms Bar','ownerEmail':'t@terms.test','hosts':'terms.test'}); tk=j['tenant']['onboarding']['url'].split('k=')[1]; tv=H('terms.test')
    st,j,_=tv.req('/api/public/onboard?k='+tk); ok('terms: onboarding asks for them', j['terms']=={'version':1}, j.get('terms'))
    st,j,_=tv.req('/api/public/onboard','POST',{'k':tk,'password':'terms-password-1'}); ok('terms: no account without accepting', st==400, j)
    st,j,_=tv.req('/api/public/onboard','POST',{'k':tk,'password':'terms-password-1','accept':True}); ok('terms: accepted', st==200, j)
    st,t,_=tv.req('/hq/kosullar',raw=True); ok('terms page', st==200 and 'Acme A.Ş.' in t)
    st,j,_=boss.req('/api/platform/tenants'); tt=[x for x in j['tenants'] if x['name']=='Terms Bar'][0]; ok('terms: acceptance is on the venue record', tt['terms'] and tt['terms']['version']==1, tt.get('terms'))

    # --- audit fixes: locks that hold on the server, password reset, privacy page, two-step sign-in, deleting a venue
    st,j,_=boss.req('/api/platform/tenants','POST',{'name':'Lean Bar','ownerEmail':'o@lean.test','hosts':'lean.test','modules':{'crm':False,'tickets':False,'tables':False},'price':'0'}); lid=j['tenant']['id']; lk=j['tenant']['onboarding']['url'].split('k=')[1]
    lv=H('lean.test'); lv.req('/api/public/onboard','POST',{'k':lk,'password':'lean-password-1','accept':True})
    for path,name in (('contacts','CRM'),('audiences','CRM'),('tickets/settings','Bilet'),('enquiries','Masa')):
        st,j,_=lv.req('/api/hq/'+path); ok('module off closes its API: '+path, st==403 and name in j['error'], (st,j))
    st,j,_=lv.req('/api/hq/events','POST',{'title':'Lean Night','date':'2027-03-01'}); ok('module off: the rest still works', st in (200,201), j)
    st,j,_=boss.req('/api/platform/tenants/'+bid,'PUT',{'billing':{'price':'40','trialEndsAt':'2026-10-01'}}); time.sleep(0.1)
    bv2=H('bill.test'); bv2.req('/api/hq/login','POST',{'email':'b@bill.test','password':'bill-password-1'})
    st,j,_=bv2.req('/api/hq/workspace'); st2,j2,_=bv2.req('/api/hq/workspace','PUT',{'name':'Renamed'}); ok('locked venue reads its workspace but cannot change it', st==200 and st2==402, (st,st2))
    st,j,_=H('lean.test').req('/api/hq/forgot','POST',{'email':'o@lean.test'}); st2,j2,_=H('lean.test').req('/api/hq/forgot','POST',{'email':'nobody@lean.test'}); ok('forgotten password: same answer for a known and an unknown address', st==200 and st2==200 and j==j2, (j,j2))
    st,j,_=lv.req('/api/hq/session'); ok('forgotten password: asking does not sign anyone out', st==200, st)
    st,t,_=H('lean.test').req('/privacy',raw=True); ok('venue privacy page', st==200 and 'Lean Bar' in t and 'o@lean.test' in t and 'More Life' not in t)
    st,t,_=H('lean.test').req('/tables',raw=True); ok('venue table page points at the venue privacy page', 'href="/privacy"' in t and '/#privacy' not in t)
    st,_,h=H('lean.test').req('/links',raw=True); ok('More Life link page is not served on a venue address', st==302 and h.get('location')=='/', st)
    st,t,_=H().req('/links',raw=True); ok('More Life link page still served on its own address', st==200 and t==open(ROOT+'/site/links.html',encoding='utf8').read())
    # two-step sign-in for the platform owner
    import hmac, hashlib, struct, base64
    def totp(secret, step=0):
        k=base64.b32decode(secret+'='*((8-len(secret)%8)%8)); c=struct.pack('>Q', int(time.time()//30)+step); h=hmac.new(k,c,hashlib.sha1).digest(); o=h[-1]&15
        return '%06d' % ((struct.unpack('>I',h[o:o+4])[0]&0x7fffffff)%1000000)
    st,j,_=boss.req('/api/platform/2fa'); ok('two-step: off to begin with', st==200 and not j['enabled'], j)
    st,j,_=boss.req('/api/platform/2fa/setup','POST',{}); sec=j['secret']; ok('two-step: a secret to scan', st==200 and len(sec)==32 and j['uri'].startswith('otpauth://totp/'), j)
    st,j,_=boss.req('/api/platform/2fa/enable','POST',{'code':'000000' if totp(sec)!='000000' else '111111'}); ok('two-step: a wrong code does not switch it on', st==400, j)
    st,j,_=boss.req('/api/platform/2fa/enable','POST',{'code':totp(sec)}); ok('two-step: switched on with the right code', st==200 and j['enabled'], j)
    n=H(); st,j,_=n.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'}); ok('two-step: the password alone no longer signs in', st==401 and j.get('needCode') and not n.jar, j)
    st,j,_=n.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123','code':'123456' if totp(sec)!='123456' else '654321'}); ok('two-step: wrong code refused', st==401, j)
    st,j,_=n.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123','code':totp(sec)}); ok('two-step: password and code sign in', st==200 and 'hq_s' in n.jar, j)
    st,j,_=lv.req('/api/platform/2fa'); ok('two-step settings are not reachable from a venue', st==404, st)
    st,j,_=boss.req('/api/platform/2fa/disable','POST',{'code':totp(sec)}); ok('two-step: switched off with a code', st==200 and not j['enabled'], j)
    # deleting a venue
    st,j,_=boss.req('/api/platform/tenants/'+lid,'DELETE',{'confirm':'lean-bar'}); ok('delete: only a suspended venue', st==409, j)
    boss.req('/api/platform/tenants/'+lid,'PUT',{'status':'suspended'})
    st,j,_=boss.req('/api/platform/tenants/'+lid,'DELETE',{'confirm':'wrong'}); ok('delete: the short name must be typed', st==400, j)
    st,j,_=boss.req('/api/platform/tenants/'+lid,'DELETE',{'confirm':'lean-bar'}); ok('delete: venue and its records are gone', st==200 and j['left']==0 and not [d for d in glob.glob(ROOT+'/.data-t-'+lid+'*') if os.listdir(d)], (j, glob.glob(ROOT+'/.data-t-'+lid+'*')))
    st,j,_=boss.req('/api/platform/tenants'); ok('delete: no longer listed', not any(x['id']==lid for x in j['tenants']))
    time.sleep(0.1); st,t,_=H('lean.test').req('/hq',raw=True); ok('delete: its address shows nothing of it', 'Lean Bar' not in t)
    st,j,_=boss.req('/api/platform/tenants','POST',{'name':'Lean Bar','ownerEmail':'o@lean.test'}); ok('delete: the name is free again', st==201, j)

    # --- a second venue on the preview cookie
    st,j,_=boss.req('/api/platform/tenants','POST',{'name':'Lucca Beach','ownerEmail':'l@lucca.test'}); k2=j['tenant']['onboarding']['url'].split('k=')[1]
    c=H(); st,t,_=c.req('/start?k='+k2,raw=True); ok('preview: onboarding link picks the workspace by cookie', st==200 and c.jar.get('hq_w')=='lucca-beach', c.jar)
    st,j,_=c.req('/api/public/onboard','POST',{'k':k2,'password':'lucca-password-1','accept':True}); st,j,_=c.req('/api/hq/events'); ok('preview: second venue starts empty', st==200 and j['events']==[], j)
    st,j,_=c.req('/w/-'); st,j,_=c.req('/api/hq/events'); ok('preview: leaving the workspace', st==401, st)
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); print(open('/tmp/dev.err').read()[-1500:])
sys.exit(0 if all(R) else 1)
