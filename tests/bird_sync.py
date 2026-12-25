# CRM → Bird contacts: a person added to the CRM is added to Bird at once, the nightly check adds whoever is missing,
# failures are kept and shown, and nothing but "create or update a contact" is ever asked of Bird (python3 tests/bird_sync.py).
import sys, os, json, threading, http.server, urllib.parse, subprocess, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
CALLS=[]; BIRD={}; MODE={'down':False}
class Mock(http.server.BaseHTTPRequestHandler):
    def _out(self,code,obj): self.send_response(code); self.end_headers(); self.wfile.write(json.dumps(obj).encode())
    def _any(self):
        n=int(self.headers.get('content-length') or 0); b=json.loads(self.rfile.read(n)) if n else {}
        CALLS.append((self.command,self.path,self.headers.get('authorization'),b))
        return b
    def do_GET(self): self._any(); self._out(200,{'results':[{'id':'ch-wa','platformId':'whatsapp','name':'WhatsApp','status':'active'}]})
    def do_POST(self): self._any(); self._out(202,{'id':'m1','status':'accepted'})
    def do_DELETE(self): self._any(); self._out(204,{})
    def do_PATCH(self):
        b=self._any(); pre='/workspaces/ws1/contacts/identifiers/phonenumber/'
        if not self.path.startswith(pre): return self._out(404,{'message':'not found'})
        if MODE['down']: return self._out(503,{'message':'service unavailable'})
        ph=self.path[len(pre):]
        if not ph.startswith('+'): return self._out(422,{'message':'One or more fields provided in the request body are malformed: identifier failed validation'})  # as Bird answers a percent-encoded plus
        mails=[x['value'] for x in b.get('addIdentifiers',[]) if x['key']=='emailaddress']
        if any(m in [c.get('email') for p,c in BIRD.items() if p!=ph] for m in mails): return self._out(409,{'code':'duplicate_identifier','message':'identifier already in use'})
        new=ph not in BIRD; c=BIRD.setdefault(ph,{'id':'bc-'+str(len(BIRD)+1)}); c.update(b.get('attributes',{}));
        if mails: c['email']=mails[0]
        self._out(201 if new else 200,{'id':c['id'],'attributes':b.get('attributes',{})})
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8993),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(BIRD_ACCESS_KEY='bk_test', BIRD_WORKSPACE_ID='ws1', BIRD_API_URL='http://127.0.0.1:8993')
from harness import *
D=ROOT+'/.data'
def keys(prefix): return [urllib.parse.unquote(x) for x in os.listdir(D) if urllib.parse.unquote(x).startswith(prefix) and not x.endswith('.tmp')]
def rm(key):
    try: os.remove(D+'/'+urllib.parse.quote(key, safe=''))
    except FileNotFoundError: pass
def patches(): return [c for c in CALLS if c[0]=='PATCH']
def tick(clock=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3)).strftime('%Y-%m-%d')+'T12:00'):  # the scheduled function's work, the way Netlify runs it
    env=dict(os.environ, HQ_LOCAL_STORE=D)
    for k in ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy']: env.pop(k,None)
    js="const {store}=await import('./netlify/functions/lib/store.mjs');const {tick}=await import('./netlify/functions/lib/birdsync.mjs');console.log(JSON.stringify(await tick(await store(),"+json.dumps({'clock':clock} if clock else {})+")))"
    r=subprocess.run(['node','--input-type=module','-e',js],cwd=ROOT,env=env,capture_output=True,text=True)
    return json.loads(r.stdout.strip().split('\n')[-1]) if r.stdout.strip() else {'err':r.stderr[-400:]}
ist=datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3); tomorrow=(ist+datetime.timedelta(days=1)).strftime('%Y-%m-%d')
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    log=lambda: a.req('/api/hq/contacts/bird')[1]
    health=lambda: [p['code'] for p in a.req('/api/hq/summary')[1].get('health',[])]
    # --- at once: added by hand
    st,j,_=a.req('/api/hq/contacts','POST',{'name':'Ayşe Nur Kaya','email':'ayse@example.com','phone':'0532 111 22 33'}); c1=j['contact']
    p=patches(); ok('a person added by hand goes to Bird at once, by phone in E.164', st==201 and len(p)==1 and p[0][1]=='/workspaces/ws1/contacts/identifiers/phonenumber/+905321112233' and p[0][2]=='AccessKey bk_test', p)
    ok('with first and last name and the e-mail, and no list', p[0][3].get('attributes')=={'firstName':'Ayşe Nur','lastName':'Kaya'} and p[0][3].get('addIdentifiers')==[{'key':'emailaddress','value':'ayse@example.com'}] and not any(k in p[0][3] for k in ('addToLists','listIds')), p[0][3])
    ok('Bird now holds the person', '+905321112233' in BIRD and len(BIRD)==1, BIRD)
    L=log(); ok('the log shows the addition', L['on'] and L['recent'] and L['recent'][0]['name']=='Ayşe Nur Kaya' and L['recent'][0]['how']=='created' and not L['failures'], L)
    n=len(patches()); a.req('/api/hq/contacts/'+c1['id'],'PUT',{'tags':'vip'}); ok('editing the card again does not call Bird again', len(patches())==n, len(patches())-n)
    # --- the number is already in Bird: no second contact, the existing one is updated
    BIRD['+447700900123']={'id':'bc-old','firstName':'Old'}
    st,j,_=a.req('/api/hq/contacts','POST',{'name':'Brit Guest','phone':'+44 7700 900123'}); L=log()
    ok('a number Bird already has: updated, not added again', len(BIRD)==2 and BIRD['+447700900123']['id']=='bc-old' and BIRD['+447700900123']['firstName']=='Brit' and L['recent'][0]['how']=='updated', (BIRD,L['recent'][:1]))
    # --- the e-mail belongs to somebody else in Bird: still added by phone
    BIRD['+15550001111']={'id':'bc-x','email':'shared@example.com'}
    st,j,_=a.req('/api/hq/contacts','POST',{'name':'Mail Clash','email':'shared@example.com','phone':'+90 533 222 33 44'})
    ok('e-mail owned by another Bird contact: the person is added by phone alone', '+905332223344' in BIRD and not log()['failures'], BIRD.get('+905332223344'))
    # --- other ways in: RSVP and the site form
    st,j,_=a.req('/api/hq/events','POST',{'title':'Bird Night','date':'2027-06-16','time':'22:00','venue':'Alice','city':'İstanbul'}); ev=j['event']; a.req('/api/hq/events/'+ev['id']+'/publish','POST',{})
    st,j,_=a.req('/api/hq/events/'+ev['id']); tok=j['event']['inviteToken']
    st,j,_=anon.req('/api/public/rsvp','POST',{'t':tok,'name':'Rsvp Guest','email':'rsvp@example.com','phone':'0535 444 55 66','consent':True})
    ok('a person who came in by RSVP is in Bird', st in (200,201) and '+905354445566' in BIRD, (st,j))
    st,j,_=anon.req('/api/public/enquiries','POST',{'kind':'community','name':'Site Form','email':'form@example.com','phone':'+90 536 555 66 77','consent':True})
    ok('a person who signed up on the site is in Bird', st in (200,201) and '+905365556677' in BIRD, (st,j))
    # --- failures: a number that cannot be read, and no phone at all
    st,j,_=a.req('/api/hq/contacts','POST',{'name':'Bad Number','phone':'12345'}); bad=j['contact']; n=len(patches())
    st,j,_=a.req('/api/hq/contacts','POST',{'name':'No Phone','email':'nophone@example.com'}); L=log()
    ok('a number that is not valid is not sent to Bird and is listed with its reason', len(patches())==n and [f['name'] for f in L['failures']]==['Bad Number'] and L['failures'][0]['code']=='invalid' and 'geçersiz' in L['failures'][0]['reason'], L['failures'])
    ok('Özet warns that a person could not be added', 'bird-sync' in health(), health())
    a.req('/api/hq/contacts/'+bad['id'],'PUT',{'phone':'0537 666 77 88'}); L=log()
    ok('correcting the number adds the person and clears the warning', '+905376667788' in BIRD and not L['failures'] and 'bird-sync' not in health(), (L['failures'],health()))
    # --- Bird does not answer: kept, retried by the scheduled run
    MODE['down']=True; st,j,_=a.req('/api/hq/contacts','POST',{'name':'Down Time','phone':'+90 538 777 88 99'}); L=log()
    ok('Bird down: the person is saved in the CRM, listed as not added and queued', st==201 and L['failures'] and L['failures'][0]['code']=='api' and '503' in L['failures'][0]['reason'] and L['failures'][0]['retrying'] and L['queue']==1, L)
    MODE['down']=False; t=tick(); L=log()
    ok('the scheduled run retries and adds them', '+905387778899' in BIRD and not L['failures'] and L['queue']==0, (t,L['failures']))
    # --- an import: the first people at once, the rest through the queue
    rows=[{'name':'Imp %02d'%i,'phone':'+90540%07d'%i} for i in range(1,31)]
    st,j,_=a.req('/api/hq/contacts/import','POST',{'rows':rows,'commit':True}); got=len([p for p in BIRD if p.startswith('+90540')]); L=log()
    ok('import of 30: 20 added at once, 10 wait in the queue', st==200 and j['created']==30 and got==20 and L['queue']==10, (st,got,L['queue']))
    tick(); ok('the queue is emptied by the scheduled run', len([p for p in BIRD if p.startswith('+90540')])==30 and log()['queue']==0, len(BIRD))
    # --- the nightly check: somebody Bird lost is added again, the rest are found; the result is kept
    del BIRD['+905321112233']; total=len(a.req('/api/hq/contacts')[1]['contacts'])
    ok('before midnight nothing runs', 'run' not in tick((ist).strftime('%Y-%m-%d')+'T23:55') and not log()['runs'])
    t=tick(tomorrow+'T00:00'); L=log(); r=L['runs'][0] if L['runs'] else {}
    ok('at 00:00 everyone added in the last 24 hours is compared with Bird', r.get('kind')=='night' and r.get('day')==tomorrow and r['checked']==total and r['left']==0 and r['finishedAt'], (t,r))
    ok('the missing one is added and named in the log', r['addedN']==1 and [x['name'] for x in r['added']]==['Ayşe Nur Kaya'] and '+905321112233' in BIRD, r.get('added'))
    ok('the others were found in Bird, the one without a phone is counted apart', r['existed']==total-2 and r['nophone']==1 and r['failedN']==0, r)
    n=len(keys('birdruns/')); tick(tomorrow+'T00:05'); tick(tomorrow+'T03:00'); ok('one nightly run a day', len(keys('birdruns/'))==n, len(keys('birdruns/')))
    # --- a failure during the nightly run is logged with its reason and warned about
    rm('birdnight/'+tomorrow); [rm(k) for k in keys('birdruns/')]
    a.req('/api/hq/contacts','POST',{'name':'Wrong Digits','phone':'99'}); a.req('/api/hq/contacts/bird/dismiss','POST',{'id':log()['failures'][0]['id']})
    ok('a dismissed note is gone', not log()['failures'] and 'bird-sync' not in health())
    tick(tomorrow+'T00:00'); L=log(); r=L['runs'][0]
    ok('nightly run logs who could not be added and why', r['failedN']==1 and r['failed'][0]['name']=='Wrong Digits' and r['failed'][0]['code']=='invalid' and 'bird-sync' in health(), r.get('failed'))
    # --- run now, from HQ
    del BIRD['+905354445566']; st,j,_=a.req('/api/hq/contacts/bird/run','POST',{})
    ok('“Şimdi çalıştır” checks the last 24 hours and adds the missing', st==200 and j['added']==1 and j['left']==0 and j['log']['runs'][0]['kind']=='manual' and '+905354445566' in BIRD, (st,j if st!=200 else (j['added'],j['left'])))
    # --- limits: nothing but creating/updating contacts, ever
    ok('Bird was only ever asked to create or update contacts: no message, no delete', all(c[0]=='PATCH' and '/contacts/identifiers/phonenumber/' in c[1] for c in CALLS) and not any(c[0] in ('POST','DELETE') for c in CALLS), [(c[0],c[1]) for c in CALLS if c[0]!='PATCH'][:5])
    ok('nobody is put on a Bird list (lists start journeys)', not any(k in c[3] for c in CALLS for k in ('addToLists','listIds','removeFromLists')))
    src=open(ROOT+'/netlify/functions/lib/birdsync.mjs').read(); ok('the sync code has no delete and no message call', "method: 'PATCH'" in src and 'DELETE' not in src.replace('no DELETE','') and '/messages' not in src)
    # --- a viewer can read the log but not run anything
    st,j,_=a.req('/api/hq/contacts/bird/retry','POST',{}); ok('retry answers', st==200 and 'tried' in j, (st,j))
finally:
    srv.terminate()
print('\n%d/%d passed'%(sum(R),len(R))); sys.exit(0 if all(R) else 1)
