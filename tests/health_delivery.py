# WhatsApp delivery follow-up, door ratio (gender) and HQ health, against local stand-ins for Bird and the mail provider
# (python3 tests/health_delivery.py).
import sys, os, json, threading, http.server, gzip, base64, glob, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
WA=[]; MAIL=[]; GETS=[]; STATUS={}; READ=set(); N={'n':0}
class Mock(http.server.BaseHTTPRequestHandler):
    def _out(self,code,obj): self.send_response(code); self.end_headers(); self.wfile.write(json.dumps(obj).encode())
    def do_GET(self):
        if self.path.endswith('/interactions'):
            mid=self.path.rsplit('/',2)[1]; return self._out(200,{'results':[{'id':'i1','messageId':mid,'type':'read'}] if mid in READ else []})
        if '/messages/' in self.path:
            mid=self.path.rsplit('/',1)[1]; GETS.append(mid); st=STATUS.get(mid,'sent')
            if st=='missing': return self._out(404,{'message':'not found'})
            return self._out(200,{'id':mid,'status':st,**({'reason':'131026 Message undeliverable'} if st=='delivery_failed' else {})})
        self._out(200,{'results':[{'id':'ch-wa','platformId':'whatsapp','name':'WhatsApp','status':'active'}]})
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['content-length'])))
        if self.path=='/emails': MAIL.append(b); return self._out(200,{'id':'e%d'%len(MAIL)})
        N['n']+=1; mid='m%d'%N['n']; WA.append((mid,b)); self._out(202,{'id':mid,'status':'accepted'})
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8993),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(BIRD_ACCESS_KEY='bk', BIRD_WORKSPACE_ID='ws1', BIRD_API_URL='http://127.0.0.1:8993', RESEND_API_KEY='re', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8993/emails')
from harness import *
srv=start()
def to_of(mid): return [b for i,b in WA if i==mid][0]['receiver']['contacts'][0]['identifierValue']
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    a.req('/api/hq/whatsapp/settings','PUT',{'pass':{'projectId':'11111111-2222-3333-4444-555555555555','version':'66666666-7777-8888-9999-000000000000'},'invite':{'projectId':'aaaa1111','version':'bbbb2222'}})
    st,j,_=a.req('/api/hq/events','POST',{'title':'Door Night','venue':'V','city':'Bodrum','date':'2027-06-16','time':'22:00','visibility':'private','capacity':50}); eid=j['event']['id']
    st,j,_=a.req('/api/hq/events/'+eid+'/publish','POST',{}); tok=j['event']['inviteToken']
    G=[('Ayşe Yılmaz','ayse@x.com','0532 111 00 01'),('Mehmet Kaya','mehmet@x.com','0532 111 00 02'),('Deniz Ak','deniz@x.com','0532 111 00 03')]
    GEN={'Ayşe Yılmaz':'female','Mehmet Kaya':'male','Deniz Ak':'other'}
    for n,e,p in G: anon.req('/api/public/rsvp','POST',{'t':tok,'name':n,'email':e,'phone':p,'consent':True,'gender':GEN[n]})
    st,j,_=a.req('/api/hq/rsvps/'+eid); RS={r['email']:r for r in j['rsvps']}
    # --- gender: a new person gets one from the first name; a name used for both stays empty
    ok('each guest’s own answer: kadın, erkek, diğer', RS['ayse@x.com']['gender']=='kadin' and RS['mehmet@x.com']['gender']=='erkek' and RS['deniz@x.com']['gender']=='diger', {k:v['gender'] for k,v in RS.items()})
    st,c,_=a.req('/api/hq/contacts?q=ayse'); ok('the CRM card carries it too', c['contacts'][0].get('gender')=='kadin', c['contacts'][0])
    ok('…and the date of birth', c['contacts'][0].get('birthDate')=='1990-06-15', c['contacts'][0])
    st,c,_=a.req('/api/hq/contacts','POST',{'name':'Zeynep Ar','email':'zeynep@x.com'}); ok('a card added by hand is left as typed (no guess)', not c['contact'].get('gender'), c)
    # --- delivery: approving sends the pass; Bird's later answer is followed
    for e in ['ayse@x.com','mehmet@x.com','deniz@x.com']: a.req('/api/hq/rsvps/'+eid+'/'+RS[e]['id']+'/decision','POST',{'decision':'approved'})
    ids={to_of(i):i for i,_ in WA}; ma=ids['+905321110001']; mm=ids['+905321110002']; md=ids['+905321110003']
    STATUS.update({ma:'read', mm:'delivery_failed', md:'delivered'})
    st,j,_=a.req('/api/hq/automation/run','POST',{}); d=j.get('deliveries',{})
    ok('scheduled run asks Bird about the three passes', d.get('checked')==3 and sorted(GETS)==sorted([ma,mm,md]), (d,GETS))
    st,j,_=a.req('/api/hq/rsvps/'+eid); RS={r['email']:r for r in j['rsvps']}
    ok('guest list shows read / failed / delivered with the reason in words', RS['ayse@x.com']['wa']['dlv']=='read' and RS['mehmet@x.com']['wa']['dlv']=='failed' and 'WhatsApp kullanmıyor' in RS['mehmet@x.com']['wa']['dlvWhy'] and RS['deniz@x.com']['wa']['dlv']=='delivered', [RS[k]['wa'] for k in RS])
    ok('list says when Bird was last asked', j['delivery']['checkedAt']!='', j['delivery'])
    n=len(GETS); st,j,_=a.req('/api/hq/automation/run','POST',{})
    ok('read and failed are final; delivered is not asked again within the hour', len(GETS)==n and j['deliveries']['checked']==0, (GETS[n:], j['deliveries']))
    # --- the button: asks now, and (seed) queues messages HQ was not following yet
    for f in glob.glob(os.path.join(ROOT,'.data','wadlv%2F*'))+glob.glob(os.path.join(ROOT,'.data','wapend%2F*')): os.remove(f)
    STATUS[ma]='delivered'
    st,j,_=a.req('/api/hq/rsvps/'+eid+'/wa-status','POST',{'seed':True}); ok('refresh queues the three older passes and asks at once', st==200 and j['seeded']==3 and j['checked']==3 and j['left']==0, j)
    st,j,_=a.req('/api/hq/rsvps/'+eid); RS={r['email']:r for r in j['rsvps']}
    ok('states come back after the refresh', RS['ayse@x.com']['wa']['dlv']=='delivered' and RS['mehmet@x.com']['wa']['dlv']=='failed', [RS[k]['wa'].get('dlv') for k in RS])
    st,j,_=a.req('/api/hq/rsvps/'+eid+'/wa-status','POST',{}); ok('asking again right away asks nothing (one minute apart)', st==200 and j['checked']==0, j)
    import glob as _g
    for f in _g.glob(os.path.join(ROOT,'.data','wapend%2F'+md)): os.remove(f)
    a.req('/api/hq/rsvps/'+eid+'/wa-status','POST',{'seed':True}); READ.add(md)
    for f in _g.glob(os.path.join(ROOT,'.data','wapend%2F'+md)):
        rec=json.load(open(f)); rec['last']=''; json.dump(rec,open(f,'w'))
    st,j,_=a.req('/api/hq/rsvps/'+eid+'/wa-status','POST',{}); st,j,_=a.req('/api/hq/rsvps/'+eid); RS={r['email']:r for r in j['rsvps']}
    ok('a read receipt that comes as an interaction counts as read', RS['deniz@x.com']['wa']['dlv']=='read', RS['deniz@x.com']['wa'])
    # --- invitations: a WhatsApp invitation that never arrives shows in the tracking
    for nm,ph in [('Can Er','0532 222 00 01'),('Ece Su','0532 222 00 02')]: a.req('/api/hq/contacts','POST',{'name':nm,'phone':ph,'tags':'davetli'})
    st,j,_=a.req('/api/hq/audiences','POST',{'name':'Davetli','rules':{'tags':['davetli']}}); aid=j['audience']['id']
    k=len(WA); st,j,_=a.req('/api/hq/events/'+eid+'/invite-send','POST',{'audienceId':aid,'channels':{'wa':True,'mail':False}})
    ok('two WhatsApp invitations sent', st==200 and j['sent']['wa']==2, j)
    inv={to_of(i):i for i,_ in WA[k:]}; STATUS[inv['+905322220001']]='read'; STATUS[inv['+905322220002']]='delivery_failed'
    a.req('/api/hq/automation/run','POST',{})
    st,j,_=a.req('/api/hq/events/'+eid+'/invite-tracking'); rows={r['name']:r for r in j['rows']}
    ok('tracking: read for one, failed (with why) for the other', rows['Can Er']['dlv']['s']=='read' and rows['Ece Su']['dlv']['s']=='failed' and rows['Ece Su']['dlv']['why'], [r['dlv'] for r in j['rows']])
    ok('tracking totals count WhatsApp sends, deliveries and failures', j['totals']['waSent']==2 and j['totals']['delivered']==1 and j['totals']['read']==1 and j['totals']['waFailed']==1, j['totals'])
    # --- health on Özet
    st,j,_=a.req('/api/hq/summary'); codes=[p['code'] for p in j['health']]
    ok('Özet lists the failed guest message with a link to those guests', ('wa-failed-'+eid) in codes and [p for p in j['health'] if p['code']=='wa-failed-'+eid][0]['nav'].endswith('durum=wafail'), j['health'])
    ok('…and the failed invitation separately, pointing at the tracking', ('wa-invite-'+eid) in codes, codes)
    ok('incoming WhatsApp not connected is reported', 'wa-hook' in codes, codes)
    ok('scheduled-only checks stay quiet here (no live cron)', 'backup' not in codes and 'cron' not in codes, codes)
    st,j,_=a.req('/api/hq/settings'); ok('settings report the real context (local here)', j.get('context')=='local', j.get('context'))
    # --- backups: schedule shown truthfully, e-mail copy
    st,j,_=a.req('/api/hq/backups'); ok('backups: no schedule locally; e-mail copy on by default, owner address masked', j['scheduled'] is False and j['mail']['on'] is True and j['mail']['to'].startswith('ad') and '…@example.com' in j['mail']['to'], j.get('mail'))
    st,j,_=a.req('/api/hq/backups/mail','POST',{}); ok('sending a copy needs a backup first', st==409 and 'yedek' in j['error'].lower(), (st,j))
    a.req('/api/hq/backups','POST',{}); k=len(MAIL)
    st,j,_=a.req('/api/hq/backups/mail','POST',{}); mail=MAIL[-1] if len(MAIL)>k else {}
    att=(mail.get('attachments') or [{}])[0]; data=json.loads(gzip.decompress(base64.b64decode(att.get('content','')))) if att.get('content') else {}
    ok('copy e-mailed to the owner as a gzip file holding every record', st==200 and mail.get('to')==['admin@example.com'] and att.get('filename','').endswith('.json.gz') and len(data.get('records',{}))>10, (st,j,mail.get('to'),att.get('filename')))
    ok('no team passwords in the copy', all((v or {}).get('pass') is None for k2,v in data.get('records',{}).items() if k2.startswith('users/')), '')
    st,j,_=a.req('/api/hq/backups/settings','PUT',{'mail':False}); st,j,_=a.req('/api/hq/backups'); ok('e-mail copy can be turned off', j['mail']['on'] is False and j['mail']['at']!='', j['mail'])
    st,j,_=anon.req('/api/hq/backups/mail','POST',{}); ok('anon cannot mail a backup', st==401, st)
    if os.environ.get('UI'):
        import asyncio
        from playwright.async_api import async_playwright
        SHOT=os.environ.get('SHOTS','')
        a.req('/api/hq/backups/settings','PUT',{'mail':False})
        async def ui():
            async with async_playwright() as p:
                b=await p.chromium.launch(); errs=[]; ctx=await b.new_context(viewport={'width':1360,'height':1000})
                await ctx.add_cookies([{'name':'hq_s','value':a.cookie.split('=',1)[1],'url':B}]); pg=await ctx.new_page()
                pg.on('pageerror',lambda e: errs.append(str(e))); pg.on('console',lambda m: errs.append(m.text) if m.type=='error' and 'Failed to load resource' not in m.text else None)
                await pg.goto(B+'/hq?view=etkinlik&id='+eid+'&tab=basvurular&durum=all'); await pg.wait_for_selector('.ratio')
                t=' '.join((await pg.inner_text('#tab')).split())
                ok('guest list: door ratio of the approved, with the share of women and men', 'Onaylılarda kapı oranı' in t.replace('ONAYLILARDA KAPI ORANI','Onaylılarda kapı oranı') and '1 kadın · 1 erkek · 1 diğer' in t, t[:300])
                ok('guest list: how the entry passes did on WhatsApp', '1 ulaşmadı' in t and 'Durumları güncelle' in t, t[:400])
                if SHOT: await pg.screenshot(path=SHOT+'/h1-basvurular.png')
                await pg.click('[data-af=wafail]'); await pg.wait_for_timeout(150); names=await pg.locator('.list .item .t').all_inner_texts() if await pg.locator('.list .item .t').count() else []
                body=' '.join((await pg.inner_text('#tab')).split())
                ok('“WhatsApp ulaşmadı” shows only Mehmet, with the reason', 'Mehmet Kaya' in body and 'Ayşe Yılmaz' not in body and 'WhatsApp kullanmıyor' in body, body[:500])
                await pg.click('[data-af=all]'); await pg.select_option('#ap-g','kadin'); await pg.wait_for_timeout(150); body=' '.join((await pg.inner_text('#tab')).split())
                ok('gender filter: Kadın shows Ayşe only', 'Ayşe Yılmaz' in body and 'Mehmet Kaya' not in body and 'Deniz Ak' not in body, body[:300])
                await pg.select_option('#ap-g','diger'); await pg.wait_for_timeout(150); body=' '.join((await pg.inner_text('#tab')).split())
                ok('gender filter: Diğer shows Deniz', 'Deniz Ak' in body and 'Ayşe Yılmaz' not in body, body[:300])
                await pg.click('#ap-wa-sync'); await pg.wait_for_selector('.toast'); ok('refresh button asks Bird and reports back', True)
                await pg.goto(B+'/hq?view=etkinlik&id='+eid+'&tab=ozet'); await pg.wait_for_selector('.ratio'); t=' '.join((await pg.inner_text('#tab')).split())
                ok('event Özet: door ratio and the message that did not arrive', '1 misafire WhatsApp mesajı ulaşmadı' in t and '1 WhatsApp daveti ulaşmadı' in t and 'ulaştı' in t.lower(), t[:600])
                if SHOT: await pg.screenshot(path=SHOT+'/h2-ozet-tab.png', full_page=True)
                await pg.goto(B+'/hq'); await pg.wait_for_selector('.todo'); t=' '.join((await pg.inner_text('main')).split())
                ok('dashboard: HQ problems at the top of “Bugün senden beklenenler”', 'Door Night: 1 misafire WhatsApp mesajı ulaşmadı' in t and 'Gelen WhatsApp mesajları HQ’ya düşmüyor' in t, t[:600])
                if SHOT: await pg.screenshot(path=SHOT+'/h3-dashboard.png')
                await pg.goto(B+'/hq?view=yedekler'); await pg.wait_for_selector('#bk-mail-on'); t=' '.join((await pg.inner_text('main')).split())
                ok('Yedekler: e-mail copy off; switch turns it on', 'E-posta kopyası' in t and 'Kapalı' in t, t[:500])
                await pg.click('#bk-mail-on'); await pg.wait_for_function("document.querySelector('main').innerText.includes('haftada bir')"); ok('…now on, weekly', True)
                if SHOT: await pg.screenshot(path=SHOT+'/h4-yedekler.png')
                await pg.goto(B+'/hq?view=etkinlik&id='+eid+'&tab=mesajlar'); await pg.wait_for_selector('.astats'); await pg.wait_for_function("document.querySelectorAll('table').length>0"); t=' '.join((await pg.inner_text('#tab')).split())
                ok('invitation tracking: delivered / not delivered per person', 'okundu' in t and 'ulaşmadı' in t and 'WhatsApp ulaştı' in t, t[:700])
                if SHOT: await pg.screenshot(path=SHOT+'/h5-takip.png', full_page=True)
                ok('no browser errors', not errs, errs); await b.close()
        asyncio.run(ui())
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed')
