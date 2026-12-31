# The members' monthly letter: draft, permission, sending once, the app (python3 tests/clubnews.py).
import sys, os, json, threading, http.server, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
SENT=[]; BAD=set()
class Mock(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['content-length']))); bad=b['to'][0] in BAD
        if not bad: SENT.append(b)
        self.send_response(500 if bad else 200); self.end_headers(); self.wfile.write(b'{"id":"m1"}')
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8992),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(RESEND_API_KEY='re_test', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8992/emails')
from harness import *
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'}); J='/api/hq/club'
    a.req(J+'/settings','PUT',{'enabled':True,'open':True,'auto':True,'name':'More Life Club','founding':0,'terms':'x','prices':{'u25':{'m3':4500,'m12':15000},'std':{'m3':6000,'m12':20000}},'entries':{'m3':2,'m12':6}})
    td=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3)).date()
    def join(first, email, **kw):
        st,j,_=g.req('/api/public/club/apply','POST',{'firstName':first,'lastName':'Uye','email':email,'phone':'+9053211'+str(len(email)*1000+len(first)).zfill(5)[-5:]+'','birthDate':'1990-01-01','gender':'female','consent':True,'lang':'tr',**kw}); assert st==200,(st,j)
        x=next(q for q in a.req(J)[1]['members'] if q['email']==email); a.req(J+'/members/'+x['id']+'/decision','POST',{'decision':'approved'})
        def fn(r): r['periods']=[{'from':str(td),'to':str(td+datetime.timedelta(days=300)),'plan':'m12','orderId':'t','entries':6,'paid':1}]; r['no']=1; r['card']='c'+x['id']; T[email]=r['token']
        stored('clubMember/'+x['id'],fn)
    T={}; join('Ada','ada@x.com',news=True); join('Berk','berk@x.com'); join('Cem','cem@x.com',news=True,lang='en')
    ok('the box is optional, and ticking it is confirmed by e-mail', sorted(b['to'][0] for b in SENT if 'berk' not in b['to'][0] and 'izn' in (b['subject']+b['text']).lower())[:1]==['ada@x.com'])
    ap=lambda z: next(b for b in SENT if b['to']==[z] and '/club/art?s=' in b['html']); x=ap('ada@x.com'); y=ap('cem@x.com')
    ok('accepted: the letter, in the language of the application, with the nights HQ set', x['subject']=='Kulübe kabul edildiniz · More Life Club' and 'yıllık üyelikte 6 gece' in x['html'] and '/member?t='+T['ada@x.com'] in x['html'] and y['subject']=='You have been accepted · More Life Club' and 'undefined' not in x['html']+x['text']+y['html']+y['text'])
    a.req(J+'/members','POST',{'firstName':'Ece','lastName':'<b>Uye','email':'ece@x.com','phone':'+905329990044','birthDate':'1990-01-01','gender':'female','plan':'life'}); w=next(b for b in SENT if b['to']==['ece@x.com'])
    ok('the first day as a member: the number, no false end date, the name escaped', 'Aramıza hoş geldiniz' in w['subject'] and '/club/art?n=' in w['html'] and 'Süresiz' in w['html'] and '2099' not in w['html'] and '<b>Uye' not in w['html'] and 'undefined' not in w['html'])
    art=[urllib.request.build_opener(urllib.request.ProxyHandler({})).open(B+'/api/public/club/art?'+q) for q in ('s=12','n=7&f=1','n=abc')]; ok('its picture opens for a mailbox, whatever is asked', all(r.status==200 and r.headers['content-type']=='image/png' and r.read(4)==b'\x89PNG' for r in art))
    a.req(J+'/members/'+next(q['id'] for q in a.req(J)[1]['members'] if q['email']=='ece@x.com')+'/gift','POST',{'end':True})
    N=a.req(J+'/news')[1]; n=N['draft']; k=n['month']; ok('a draft waits, three read, two get mail', n['status']=='draft' and N['active']==3 and N['mails']==2, N)
    D0=max(datetime.date.fromisoformat(k+'-28'), td)
    def event(title, **kw):
        j=a.req('/api/hq/events','POST',{'title':title,'date':str(D0),'time':'22:00','venue':'Alice','city':'Istanbul','visibility':'public',**kw})[1]['event']; a.req('/api/hq/events/'+j['id']+'/publish','POST',{}); return j['id']
    e1=event('Acik Gece'); e2=event('Kapali Gece',visibility='private'); e3=event('Cikan Gece')
    p=a.req(J+'/places','POST',{'name':'Yepyeni Yer','city':'ist','area':'Karaköy','cat':'eat','price':3,'fresh':True,'note':'Tezgah on kisilik.'})[1]['place']; a.req(J+'/places','POST',{'name':'Eski Yer','city':'ist','area':'Karaköy','cat':'eat','price':3})
    n=a.req(J+'/news')[1]['draft']; ok('the month fills itself: public nights and places marked new', {x['title'] for x in n['events']}=={'Acik Gece','Cikan Gece'} and [x['name'] for x in n['places']]==['Yepyeni Yer'], n)
    G0=lambda z,q='': g.req('/api/public/club/news?lang=tr&t='+T[z]+q); ok('a draft is nobody else\'s', G0('ada@x.com')[0]==404 and g.req('/api/public/club/me?t='+T['ada@x.com'])[1]['news'] is None and g.req(J+'/news')[0]==401)
    ok('saved', a.req(J+'/news/'+k,'PUT',{'title':'Yeni yil','intro':'Merhaba <b>sehir</b>','skip':[e3],'add':['mikla'],'drop':[]})[0]==200)
    pv=a.req(J+'/news/'+k+'/preview')[1]; ok('the preview: what is in, what is out, nothing unescaped', 'Acik Gece' in pv['html'] and 'Cikan Gece' not in pv['html'] and 'Yepyeni Yer' in pv['html'] and '<b>sehir' not in pv['html'] and pv['subject']=='Yeni yil · More Life Club', pv['subject'])
    SENT.clear(); ok('a test goes to HQ alone', a.req(J+'/news/'+k+'/test','POST',{})[0]==200 and [b['to'] for b in SENT]==[['admin@example.com']])
    SENT.clear(); BAD.add('cem@x.com'); r=a.req(J+'/news/'+k+'/send','POST',{})[1]; ok('sent to who agreed; the failed one waits', r['sent']==1 and r['left']==1 and [b['to'] for b in SENT]==[['ada@x.com']], r)
    h=SENT[0]; ok('the way out is in the mail and in its headers', 'List-Unsubscribe' in h['headers'] and '/api/public/optout' in h['html'] and 'go=news' in h['html'])
    BAD.clear(); r=a.req(J+'/news/'+k+'/send','POST',{'more':True})[1]; r2=a.req(J+'/news/'+k+'/send','POST',{'more':True})[1]; ok('the rest goes once, nobody twice', r['sent']==1 and r2['sent']==0 and [b['to'][0] for b in SENT]==['ada@x.com','cem@x.com'])
    ok('a sent letter is fixed', a.req(J+'/news/'+k,'PUT',{'title':'x'})[0]==409); a.req(J+'/places/'+p['id'],'DELETE'); me=g.req('/api/public/club/me?t='+T['berk@x.com'])[1]
    ok('every member sees it in the app, as new', me['news']['unread'] and me['news']['title']=='Yeni yil'); v=G0('berk@x.com')[1]; ok('and it keeps what it said', [x['name'] for x in v['places']]==['Yepyeni Yer','Mikla'] and [x['id'] for x in v['events']]==[e1] and not v['mail'], v); ok('read once, no longer new', not g.req('/api/public/club/me?t='+T['berk@x.com'])[1]['news']['unread'])
    sw=lambda z,on: g.req('/api/public/club/me','POST',{'t':T[z],'action':'news','on':on})[1]; ok('switched on in the app: a permission of their own', sw('berk@x.com',True)['mail'] and a.req(J+'/news')[1]['mails']==3); ok('switched off: the letter alone', not sw('ada@x.com',False)['mail'] and a.req(J+'/news')[1]['mails']==2)
    ok('a stranger reads nothing', g.req('/api/public/club/news?t=zzz')[0]==404)
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
