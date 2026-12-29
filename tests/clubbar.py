# A drink for a friend on the night: HQ's list, the table or the bar pays, the friend's code, the bar's page (python3 tests/clubbar.py).
import sys, os, datetime, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import json, threading, http.server
class Mock(http.server.BaseHTTPRequestHandler):
    def do_POST(self): self.rfile.read(int(self.headers['content-length'])); self.send_response(202); self.end_headers(); self.wfile.write(b'{"id":"m1"}')
    def log_message(self,*a): pass
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1',8987),Mock).serve_forever,daemon=True).start()
os.environ.update(RESEND_API_KEY='re', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8987/emails')
from harness import *
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'}); J='/api/hq/club'; T={}; M={}
    a.req(J+'/settings','PUT',{'enabled':True,'open':True,'auto':True,'name':'More Life Club','founding':0,'terms':'x','prices':{'u25':{'m3':4500,'m12':15000},'std':{'m3':6000,'m12':20000}},'entries':{'m3':2,'m12':6}})
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test'}); D=lambda n: (datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3,days=n)).strftime('%Y-%m-%d')
    def join(first,email,no):
        g.req('/api/public/club/apply','POST',{'firstName':first,'lastName':'Uye','email':email,'phone':'+905321'+str(sum(map(ord,email))).zfill(6)[-6:],'birthDate':'1990-01-01','gender':'female','consent':True,'lang':'tr'}); x=next(q for q in a.req(J)[1]['members'] if q['email']==email); a.req(J+'/members/'+x['id']+'/decision','POST',{'decision':'approved'})
        def fn(r): r['periods']=[{'from':D(0),'to':D(300),'plan':'m12','orderId':'t','entries':6,'paid':1}]; r['no']=no; r['card']='c'+x['id']; T[email]=r['token']; M[email]=r['id']
        stored('clubMember/'+x['id'],fn)
    join('Ada','ada@x.com',1); join('Berk','berk@x.com',2)
    def event(title,venue='Indochine',day=20,vis='public'):
        e=a.req('/api/hq/events','POST',{'title':title,'date':D(day),'time':'22:00','venue':venue,'city':'Istanbul','visibility':vis,'ageLimit':'18+'})[1]['event']['id']; a.req('/api/hq/events/'+e+'/publish','POST',{}); return e
    act=lambda z,**k: g.req('/api/public/club/me','POST',{'t':T[z],'lang':'tr',**k},headers={'x-test-ip':z}); plus=lambda z: g.req('/api/public/club/plus?t='+T[z])[1]

    for n,z in enumerate(('Can','Derya')): join(z,z.lower()+'@x.com',3+n)
    Z={k:k+'@x.com' for k in ('ada','berk','can','derya')}; V=lambda z: g.req('/api/public/club/drinks?t='+T[Z[z]]+'&e='+e1)[1]; e1=event('Bu Gece','Indochine',2); a.req(J+'/events/'+e1,'PUT',{'on':True,'quota':9}); enter=lambda z: a.req('/api/hq/checkin','POST',{'eventId':e1,'token':next(x for x in g.req('/api/public/club/me?t='+T[Z[z]])[1]['events'] if x['id']==e1)['pass'].split('t=')[1]})
    act(Z['ada'],action='table',event=e1,table='table-2',party=4); q=next(x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['email']==Z['ada']); a.req('/api/hq/enquiries/'+q['id']+'/confirm','POST',{'party':4,'area':'standard'})
    for z in ('berk','can','derya'): act(Z[z],action='reserve',event=e1)
    for z in ('ada','berk','can'): enter(z)
    for z in Z: act(Z[z],action='seen',on=True)
    hi=lambda x,y: act(Z[x],action='wave',event=e1,to=next(p['k'] for p in {q['id']:q for q in g.req('/api/public/club/me?t='+T[Z[x]])[1]['events']}[e1]['coming']['people'] if p['name'].startswith(y)))
    for x,y in (('ada','Berk'),('berk','Ada'),('berk','Derya'),('derya','Berk'),('ada','Can')): hi(x,y)
    clock=datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=2); stored('events/'+e1,lambda r:[x.update(date=clock.strftime('%Y-%m-%d'),time=clock.strftime('%H:%M'),doors=clock.strftime('%H:%M')) for x in (r,r['live'])])
    H='/api/hq/club/bar'; ok('off until HQ writes a list', V('ada')=={'on':False}); ok('no list, no switch; a price is needed', a.req(H+'/'+e1,'PUT',{'on':True,'menu':''})[0]==400 and a.req(H+'/'+e1,'PUT',{'on':True,'menu':'Negroni'})[0]==400); ok('only HQ', g.req(H)[0]==401)
    n=next(x for x in a.req(H+'/'+e1,'PUT',{'on':True,'menu':'Negroni | 1.250\nSoda | 200','max':2})[1]['nights'] if x['id']==e1); bt=n['url'].split('t=')[1]; BAR=lambda **k: g.req('/api/public/bar','POST',{'t':bt,**k}); L=lambda: g.req('/api/public/bar?t='+bt)[1]
    v=V('ada'); ok('she sees her connection who is inside, not one who waits for a wave, and her table', [f['name'] for f in v['friends']]==['Berk'] and v['table']=='Table 2' and [(i['name'],i['price']) for i in v['items']]==[('Negroni',1250),('Soda',200)], v); ok('Derya is a connection but not in yet', [f['name'] for f in V('berk')['friends']]==['Ada']); ok('nothing for somebody outside', V('derya')=={'on':False})
    neg,soda=[i['id'] for i in v['items']]; k=v['friends'][0]['k']; st,j,_=act(Z['ada'],action='drink',event=e1,to=k,item=neg,pay='table'); w=V('berk')['got']; ok('on her table: his code is there at once', st==200 and len(w)==1 and w[0]['from']=='Ada U.' and len(w[0]['code'])==4, (st,j,w)); ok('she does not see his code', V('ada')['sent'][0]['status']=='ready' and 'code' not in V('ada')['sent'][0])
    ok('one at a time for each friend', act(Z['ada'],action='drink',event=e1,to=k,item=neg,pay='table')[0]==409); r=L()['open'][0]; ok('the bar sees code, drink, names and the table', r['code']==w[0]['code'] and r['item']=='Negroni' and r['table']=='Table 2', r); ok('a wrong key opens nothing', g.req('/api/public/bar?t=x')[0]==404 and g.req('/api/public/bar','POST',{'t':'x','id':r['id'],'do':'served'})[0]==404)
    ok('served once', BAR(id=r['id'],do='served')[0]==200 and BAR(id=r['id'],do='served')[0]==409 and V('berk')['got']==[]); ok('it goes on her table’s bill', L()['tables']==[{'table':'Table 2','name':'Ada U.','n':1,'total':1250}])
    a1=V('berk')['friends'][0]['k']; ok('no table, no “on my table”', act(Z['berk'],action='drink',event=e1,to=a1,item=soda,pay='table')[0]==409); st,j,_=act(Z['berk'],action='drink',event=e1,to=a1,item=soda,pay='bar'); ok('he pays at the bar first: he has a code, she nothing yet', st==200 and j['code'] and V('ada')['got']==[] and V('berk')['sent'][0]['code']==j['code'], j)
    r=L()['open'][0]; ok('not served before it is paid', BAR(id=r['id'],do='served')[0]==409); BAR(id=r['id'],do='paid'); ok('paid: hers opens', V('ada')['got'][0]['item']=='Soda'); ok('he cannot take back what is paid', act(Z['berk'],action='drinkoff',event=e1,id=r['id'])[0]==409)
    ok('she says no: the bar is told to give the money back', act(Z['ada'],action='drinkoff',event=e1,id=r['id'])[0]==200 and L()['open'][0]['refund'] is True and V('berk')['sent'][0]['declined'] is True); BAR(id=r['id'],do='refunded'); ok('given back', L()['open']==[])
    act(Z['berk'],action='drink',event=e1,to=a1,item=soda,pay='bar'); r=L()['open'][0]; ok('unpaid can be taken back', act(Z['berk'],action='drinkoff',event=e1,id=r['id'])[0]==200 and L()['open']==[]); ok('a stranger cannot touch it', act(Z['can'],action='drinkoff',event=e1,id=r['id'])[0]==404)
    act(Z['ada'],action='drink',event=e1,to=k,item=soda,pay='table'); BAR(id=L()['open'][0]['id'],do='served'); ok('two is the limit HQ set', V('ada')['left']==0 and act(Z['ada'],action='drink',event=e1,to=k,item=soda,pay='table')[0]==409)
    act(Z['berk'],action='block',event=e1,who=a1); ok('blocked: neither can send', V('ada')['friends']==[] and V('berk')['friends']==[]); a.req(H+'/'+e1,'PUT',{'renew':True}); ok('a new link ends the old one', g.req('/api/public/bar?t='+bt)[0]==404)
    ok('leaving removes the name from the bar’s list', act(Z['ada'],action='leave',sure=True)[0]==200 and 'Ada' not in str(g.req('/api/public/bar?t='+next(x for x in a.req(H)[1]['nights'] if x['id']==e1)['url'].split('t=')[1])[1]))
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
