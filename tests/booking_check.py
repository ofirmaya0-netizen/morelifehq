# 15 days before the show: one WhatsApp message per booking to the person who checks it (python3 tests/booking_check.py).
import sys, os, json, threading, http.server, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
SENT=[]; FAIL={'on':False}
class Mock(http.server.BaseHTTPRequestHandler):
    def _out(self,code,obj): self.send_response(code); self.end_headers(); self.wfile.write(json.dumps(obj).encode())
    def do_GET(self): self._out(200,{'results':[{'id':'ch-wa','platformId':'whatsapp','name':'WhatsApp','status':'active'}]})
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['content-length'])))
        if FAIL['on']: return self._out(422,{'message':'template not approved'})
        SENT.append(b); self._out(202,{'id':'msg1','status':'accepted'})
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8997),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(BIRD_ACCESS_KEY='bk', BIRD_WORKSPACE_ID='ws1', BIRD_API_URL='http://127.0.0.1:8997', HQ_CHECK_ANY_HOUR='1')
from harness import *
def day(n): return (datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=3)))+datetime.timedelta(days=n)).strftime('%Y-%m-%d')
def par(b): return {x['key']:x['value'] for x in b['template']['parameters']}
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    run=lambda: a.req('/api/hq/automation/run','POST',{})[1]['bookingChecks']
    def mk(artist, n, **kw): st,j,_=a.req('/api/hq/bookings','POST',{'artist':artist,'date':day(n),'venue':'Lucca Beach','city':'Bodrum',**kw}); assert st==201, j; return j['booking']
    near=mk('PAWSA', 15, stage='confirmed'); far=mk('Blond:ish', 16, stage='confirmed'); off=mk('Prospa', 10, stage='cancelled'); past=mk('Old Show', -1, stage='balance')
    c=near['check']; ok('default checker is named, nothing can go until set up', c['state']=='due' and c['to']=='Can Özalp' and c['missing']==['telefon numarası','WhatsApp şablonu'], c)
    ok('not set up: run sends nothing', run()=={'sent':0,'failed':0} and not SENT)
    ok('manual send says what is missing', a.req('/api/hq/bookings/'+near['id']+'/check-notice','POST',{})[0]==400)
    ok('number needs a country code', a.req('/api/hq/whatsapp/settings','PUT',{'checker':{'name':'Can Özalp','phone':'12345'}})[0]==400)
    st,j,_=a.req('/api/hq/whatsapp/settings','PUT',{'checker':{'name':'Can Özalp','phone':'0532 111 22 33'},'bookingCheck':{'projectId':'aaaa-1111','version':'bbbb-2222'}})
    ok('checker and template saved, other templates untouched', st==200 and j['settings']['checker']['phone']=='0532 111 22 33' and j['settings']['bookingCheck']=={'projectId':'aaaa-1111','version':'bbbb-2222','locale':'tr'} and j['settings']['pass']['projectId']=='', j)
    c=a.req('/api/hq/bookings/'+far['id'])[1]['booking']['check']; ok('16 days out: scheduled for tomorrow', c['state']=='scheduled' and c['on']==day(1) and c['missing']==[], c)
    ok('cancelled and past shows get none', a.req('/api/hq/bookings/'+off['id'])[1]['booking']['check']['state']=='none' and a.req('/api/hq/bookings/'+past['id'])[1]['booking']['check']['state']=='none')
    a.req('/api/hq/bookings/'+near['id']+'/payments','POST',{'kind':'deposit','amount':'500','due':'2020-01-01'})
    ok('anon cannot trigger it', anon.req('/api/hq/bookings/'+near['id']+'/check-notice','POST',{})[0]==401)
    r=run(); ok('run: only the booking at 15 days', r=={'sent':1,'failed':0} and len(SENT)==1, (r,len(SENT)))
    p=par(SENT[0]); rc=SENT[0]['receiver']['contacts'][0]
    ok('goes to the checker’s number with the Turkish template', rc['identifierValue']=='+905321112233' and SENT[0]['template']['projectId']=='aaaa-1111' and SENT[0]['template']['locale']=='tr', SENT[0])
    ok('message says who, when and where it stands', p['name']=='Can' and p['artist']=='PAWSA' and p['days']=='15' and 'Lucca Beach, Bodrum' in p['date'] and p['bookingId']==near['id'] and p['status'].startswith('Onay · lojistikte 7 eksik (') and '1 ödeme bekliyor (1 gecikmiş)' in p['status'] and 'kontrat dosyası yok' in p['status'] and '\n' not in p['status'], p)
    ok('second run sends nothing', run()=={'sent':0,'failed':0} and len(SENT)==1)
    c=a.req('/api/hq/bookings/'+near['id'])[1]['booking']['check']; ok('booking shows it as sent', c['state']=='sent' and c['sent']['by']=='Otomatik' and c['sent']['days']=='15' and c['sent']['to']=='Can Özalp', c)
    st,j,_=a.req('/api/hq/bookings/'+near['id']+'/check-notice','POST',{}); ok('can be sent again by hand', st==200 and len(SENT)==2 and j['booking']['check']['sent']['by']=='Sahip' and j['check']['text'].startswith('Merhaba Can, PAWSA için 15 gün kaldı'), (st,j))
    a.req('/api/hq/bookings/'+near['id'],'PUT',{'date':day(40)}); c=a.req('/api/hq/bookings/'+near['id'])[1]['booking']['check']; ok('show moved: scheduled again for the new date', c['state']=='scheduled' and c['on']==day(25), c)
    a.req('/api/hq/bookings/'+near['id'],'PUT',{'date':day(12)}); r=run(); ok('…and sent again once the new date is inside 15 days', r['sent']==1 and par(SENT[-1])['days']=='12', (r, par(SENT[-1])))
    late=mk('Jimi Jules', 4, stage='offer'); r=run(); ok('a booking added late is checked on the next run, offers included', r['sent']==1 and par(SENT[-1])['artist']=='Jimi Jules' and par(SENT[-1])['status'].startswith('Teklif · '), (r, par(SENT[-1])))
    st,j,_=a.req('/api/hq/events','POST',{'title':'Gece','date':day(9),'venue':'Alice','city':'İstanbul'}); eid=j['event']['id']
    st,j,_=a.req('/api/hq/bookings','POST',{'artist':'Francis Mercier','eventId':eid,'stage':'confirmed'}); ok('no date of its own: the event’s date counts', j['booking']['check']['state']=='due', j['booking']['check'])
    FAIL['on']=True; n=len(SENT)
    for i in range(4): r=run()
    c=a.req('/api/hq/bookings/'+j['booking']['id'])[1]['booking']['check']; ok('refused by WhatsApp: error kept, three tries then stop', r=={'sent':0,'failed':0} and c['state']=='due' and c['error']['error']=='template not approved' and c['error']['fails']==3 and len(SENT)==n, (r,c))
    FAIL['on']=False; st,j2,_=a.req('/api/hq/bookings/'+j['booking']['id']+'/check-notice','POST',{}); ok('by hand once it works again', st==200 and j2['booking']['check']['state']=='sent' and j2['booking']['check']['error'] is None and par(SENT[-1])['days']=='9', (st,j2))
    st,j,_=a.req('/api/hq/bookings'); ok('list carries the check state', {x['artist']:x['check']['state'] for x in j['bookings']}=={'PAWSA':'sent','Blond:ish':'scheduled','Prospa':'none','Old Show':'none','Jimi Jules':'sent','Francis Mercier':'sent'}, {x['artist']:x['check']['state'] for x in j['bookings']})
    acts=[(x['action'],x['target'],x['detail']) for x in a.req('/api/hq/audit')[1]['entries']]; ok('record: who sent the check by hand', ('Booking kontrol bildirimini gönderdi','PAWSA','Can Özalp') in acts, acts[:6])
    th=a.req('/api/hq/inbox')[1]; ok('nothing else broke', a.req('/api/hq/summary')[0]==200 and a.req('/api/hq/whatsapp')[1]['settings']['checker']['name']=='Can Özalp')
finally:
    srv.terminate()
print(sum(R),'/',len(R)); sys.exit(0 if all(R) else 1)
