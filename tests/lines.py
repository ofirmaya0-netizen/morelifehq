# Two WhatsApp lines: More Life (main) and Inner Circle (private events), against a stand-in for Bird (python3 tests/lines.py).
import sys, os, json, threading, http.server, hmac, hashlib, base64, time, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
SUBS=[]; SENT=[]; DEL=[]; LISTED=[]
CH=[{'id':'ch-sms','platformId':'sms-messagebird','name':'SMS'},{'id':'ch-wa','platformId':'whatsapp','name':'More Life','identifier':'+447418313478','status':'active'},{'id':'ch-ic','platformId':'whatsapp','name':'More Life Inner Circle','identifier':'+447418304018','status':'active'}]
class Mock(http.server.BaseHTTPRequestHandler):
    def _out(self,code,obj): self.send_response(code); self.end_headers(); self.wfile.write(json.dumps(obj).encode())
    def do_GET(self):
        if '/messages' in self.path: LISTED.append(self.path); return self._out(200,{'results':[]})
        self._out(200,{'results':CH})
    def do_DELETE(self): DEL.append(self.path); self.send_response(204); self.end_headers()
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['content-length'])))
        if self.path.endswith('/webhook-subscriptions'): SUBS.append(b); return self._out(201,{'id':'sub-%d'%len(SUBS)})
        SENT.append((self.path,b)); self._out(202,{'id':'out%d'%len(SENT),'status':'accepted'})
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8993),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(BIRD_ACCESS_KEY='bk_test', BIRD_WORKSPACE_ID='ws1', BIRD_API_URL='http://127.0.0.1:8993')
from harness import *
import urllib.request
URL=B+'/api/public/wa-hook'
def hook(payload, key):
    body=json.dumps(payload).encode(); ts=str(int(time.time()))
    sig=base64.b64encode(hmac.new(key.encode(), (ts+'\n'+URL+'\n').encode()+hashlib.sha256(body).digest(), hashlib.sha256).digest()).decode()
    r=urllib.request.Request(URL, data=body, method='POST', headers={'content-type':'application/json','messagebird-signature':sig,'messagebird-request-timestamp':ts})
    try: resp=urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r)
    except urllib.error.HTTPError as e: resp=e
    t=resp.read().decode()
    try: return resp.status, json.loads(t)
    except Exception: return resp.status, t
def inbound(mid, phone, text, ch, name='Ayşe'):
    return {'service':'channels','event':'whatsapp.inbound','payload':{'id':mid,'channelId':ch,'sender':{'contact':{'identifierKey':'phonenumber','identifierValue':phone,'annotations':{'name':name}}},'body':{'type':'text','text':{'text':text}},'direction':'incoming','createdAt':datetime.datetime.utcnow().isoformat()+'Z'}}
T1={'projectId':'11111111-2222-3333-4444-555555555555','version':'66666666-7777-8888-9999-000000000000'}
T2={'projectId':'aaaaaaaa-2222-3333-4444-555555555555','version':'bbbbbbbb-7777-8888-9999-000000000000'}
def mk(a, title, vis, **kw):
    st,j,_=a.req('/api/hq/events','POST',dict({'title':title,'venue':'V','city':'Istanbul','date':'2027-06-16','time':'22:00','visibility':vis},**kw)); ev=j['event']
    st,j,_=a.req('/api/hq/events/'+ev['id']+'/publish','POST',{}); return j['event']
def guest(a, anon, ev, mail, phone):
    anon.req('/api/public/rsvp','POST',{'t':ev['inviteToken'],'name':'Ayşe Yılmaz','email':mail,'phone':phone,'consent':True})
    st,j,_=a.req('/api/hq/rsvps/'+ev['id']); r=[x for x in j['rsvps'] if x['email']==mail][0]
    st,j,_=a.req('/api/hq/rsvps/'+ev['id']+'/'+r['id']+'/decision','POST',{'decision':'approved'}); return j['rsvp']
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    st,j,_=a.req('/api/hq/whatsapp'); ok('both WhatsApp channels listed; the second line starts off', [c['id'] for c in j['channels']]==['ch-wa','ch-ic'] and j['settings']['lines']['private']['channelId']=='' and j['mainChannel']=='ch-wa', j)
    a.req('/api/hq/whatsapp/settings','PUT',{'pass':T1})
    old=mk(a,'Before Night','private'); ok('private event made before the second line exists stays on the main line', old.get('waLine','main')=='main', old.get('waLine'))
    st,j,_=a.req('/api/hq/whatsapp/settings','PUT',{'lines':{'private':{'channelId':'ch-wa'}}}); ok('the main channel cannot be the second line', st==400, (st,j))
    st,j,_=a.req('/api/hq/whatsapp/settings','PUT',{'lines':{'private':{'channelId':'ch-nope'}}}); ok('a channel Bird does not list is refused', st==400, (st,j))
    st,j,_=a.req('/api/hq/whatsapp/settings','PUT',{'lines':{'private':{'channelId':'ch-ic','name':'Inner Circle'}}})
    ok('second line saved; templates kept; no webhook made while the main line is not connected', st==200 and j['settings']['lines']['private']['channelId']=='ch-ic' and j['settings']['lines']['private']['name']=='Inner Circle' and j['settings']['pass']['projectId']==T1['projectId'] and SUBS==[] and j['hook']['private']=={'set':True,'name':'Inner Circle','connected':False,'at':''}, (st,j,SUBS))
    st,j,_=a.req('/api/hq/whatsapp'); ok('main line is still the first channel', j['mainChannel']=='ch-wa', j)
    pub=mk(a,'Public Night','public'); prv=mk(a,'Circle Night','private')
    ok('new public event: main line; new private event: second line', pub.get('waLine','main')=='main' and prv.get('waLine')=='private', (pub.get('waLine'),prv.get('waLine')))
    st,j,_=a.req('/api/hq/events/'+old['id']); 
    r0=guest(a,anon,old,'a0@example.com','0532 111 22 30'); p0=SENT[-1][0]
    r1=guest(a,anon,pub,'a1@example.com','0532 111 22 31'); p1=SENT[-1][0]
    r2=guest(a,anon,prv,'a2@example.com','0532 111 22 32'); p2,b2=SENT[-1]
    ok('passes leave from each event\'s own number', p0.endswith('/channels/ch-wa/messages') and p1.endswith('/channels/ch-wa/messages') and p2.endswith('/channels/ch-ic/messages') and r2['wa']['status']=='sent', (p0,p1,p2,r2.get('wa')))
    ok('second line without its own template uses the main template', b2['template']['projectId']==T1['projectId'], b2['template'])
    st,j,_=a.req('/api/hq/whatsapp/settings','PUT',{'lines':{'private':{'tpl':{'pass':T2}}}}); ok('own template saved; channel and name kept', j['settings']['lines']['private']['tpl']['pass']['projectId']==T2['projectId'] and j['settings']['lines']['private']['channelId']=='ch-ic' and j['settings']['lines']['private']['name']=='Inner Circle', j)
    a.req('/api/hq/rsvps/'+prv['id']+'/'+r2['id']+'/send-pass-wa','POST',{}); a.req('/api/hq/rsvps/'+pub['id']+'/'+r1['id']+'/send-pass-wa','POST',{})
    ok('own template goes out on the second line only', SENT[-2][1]['template']['projectId']==T2['projectId'] and SENT[-2][0].endswith('/ch-ic/messages') and SENT[-1][1]['template']['projectId']==T1['projectId'] and SENT[-1][0].endswith('/ch-wa/messages'), (SENT[-2],SENT[-1]))
    st,j,_=a.req('/api/hq/events/'+prv['id']+'/messages'); w=j['whatsapp']; ok('event messages: line, its name and both choices', w['line']=='private' and w['lineName']=='Inner Circle' and w['lineReady'] and w['passReady'] and w['lines']==[['main','More Life'],['private','Inner Circle']], w)
    st,j,_=a.req('/api/hq/events/'+pub['id'],'PUT',{'waLine':'private'}); st,j,_=a.req('/api/hq/events/'+pub['id']+'/messages'); ok('an event can be moved to the other line', j['whatsapp']['line']=='private', j['whatsapp'])
    a.req('/api/hq/events/'+pub['id'],'PUT',{'waLine':'main'})
    st,j,_=a.req('/api/hq/whatsapp/test','POST',{'to':'+905550001122','line':'private',**T1}); ok('test send on the second line', st==200 and SENT[-1][0].endswith('/channels/ch-ic/messages'), (st,SENT[-1][0]))
    # incoming messages
    st,j,_=a.req('/api/hq/inbox/connect','POST',{}); ok('connect: one subscription per line, each with its own key', st==200 and [s['eventFilters'][0]['value'] for s in SUBS]==['ch-wa','ch-ic'] and SUBS[0]['signingKey']!=SUBS[1]['signingKey'] and j['hook']['connected'] and j['hook']['private']['connected'], (st,j,SUBS))
    K1=SUBS[0]['signingKey']; K2=SUBS[1]['signingKey']
    st,j=hook(inbound('m1','+905321112232','Circle?','ch-ic'),K2); st2,j2=hook(inbound('m2','+905321112232','Public?','ch-wa'),K1)
    st,j,_=a.req('/api/hq/inbox'); th={t['line']:t for t in j['threads'] if t['phone']=='+905321112232'}
    ok('the same number has one conversation per line', set(th)=={'main','private'} and th['private']['lastText']=='Circle?' and th['main']['lastText']=='Public?' and th['main']['key']!=th['private']['key'] and j['lines']=={'main':'More Life','private':'Inner Circle'}, j)
    st,j,_=a.req('/api/hq/inbox/'+th['private']['key']); ks=[m['kind'] for m in j['messages']]
    ok('second-line conversation holds its passes and the message, and names its line', j['thread']['lineName']=='Inner Circle' and ks.count('template')==2 and j['messages'][-1]['text']=='Circle?' and j['canReply'], j)
    st,j,_=a.req('/api/hq/inbox/'+th['main']['key']); ok('main conversation holds only the main line', [m['text'] for m in j['messages'] if m['dir']=='in']==['Public?'] and len([m for m in j['messages'] if m['kind']=='template'])==0, j)
    st,j,_=a.req('/api/hq/inbox/'+th['private']['key']+'/reply','POST',{'text':'See you there.'}); p,b=SENT[-1]; ok('reply leaves from the line the person wrote to', st==200 and p.endswith('/channels/ch-ic/messages') and b['body']['text']['text']=='See you there.', (st,p,b))
    st,j,_=a.req('/api/hq/inbox/'+th['main']['key']+'/reply','POST',{'text':'Doors at ten.'}); ok('main reply leaves from the main line', SENT[-1][0].endswith('/channels/ch-wa/messages'), SENT[-1][0])
    st,j=hook(inbound('m3','+905321119999','wrong key','ch-ic'),'nope'); ok('unsigned message refused', st==401, st)
    n=len(LISTED); a.req('/api/hq/inbox/import','POST',{'direction':'incoming','line':'private'}); a.req('/api/hq/inbox/import','POST',{'direction':'incoming'}); ok('history is read per line', '/channels/ch-ic/messages' in LISTED[n] and '/channels/ch-wa/messages' in LISTED[n+1], LISTED[n:])
    # switching the second line off
    st,j,_=a.req('/api/hq/whatsapp/settings','PUT',{'lines':{'private':{'channelId':''}}}); ok('line off: its subscription is removed, the main one stays', st==200 and DEL[-1].endswith('/webhook-subscriptions/sub-2') and j['hook']['connected'] and not j['hook']['private']['set'], (st,j,DEL))
    n=len(SENT); st,j,_=a.req('/api/hq/rsvps/'+prv['id']+'/'+r2['id']+'/send-pass-wa','POST',{}); ok('event on a line that is off: nothing is sent from the wrong number', st==502 and 'Inner Circle' in j['error'] and len(SENT)==n, (st,j))
    st,j=hook(inbound('m4','+905321112232','late','ch-ic'),K2); ok('removed line\'s key no longer opens the hook', st==401, (st,j))
    st,j,_=a.req('/api/hq/whatsapp/settings','PUT',{'lines':{'private':{'channelId':'ch-ic'}}}); ok('line back on while the main line is connected: connected by itself', j['hook']['private']['connected'] and SUBS[-1]['eventFilters'][0]['value']=='ch-ic' and j['hookError']=='', (j,SUBS[-1]))
    st,j,_=a.req('/api/hq/audit'); ok('line changes are in the record of actions', any(x['action']=='WhatsApp hat ayarlarını düzenledi' for x in j['entries']), str(j)[:300])
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); sys.exit(0 if all(R) else 1)
