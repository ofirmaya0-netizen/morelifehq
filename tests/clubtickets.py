# Tickets inside the members' app: the sale, early access, my tickets, the night with a bought ticket, what HQ sees (python3 tests/clubtickets.py).
import sys, os, datetime, base64, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'}); J='/api/hq/club'; T={}
    a.req(J+'/settings','PUT',{'enabled':True,'open':True,'auto':True,'name':'More Life Club','founding':0,'terms':'x','prices':{'u25':{'m3':4500,'m12':15000},'std':{'m3':6000,'m12':20000}},'entries':{'m3':2,'m12':6}})
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test'}); ist=lambda h: datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3+h); D=lambda n: ist(24*n).strftime('%Y-%m-%d')
    def join(first,email):
        g.req('/api/public/club/apply','POST',{'firstName':first,'lastName':'Uye','email':email,'phone':'+905321'+str(sum(map(ord,email))).zfill(6)[-6:],'birthDate':'1990-01-01','gender':'female','consent':True,'lang':'tr'}); x=next(q for q in a.req(J)[1]['members'] if q['email']==email); a.req(J+'/members/'+x['id']+'/decision','POST',{'decision':'approved'})
        def fn(r): r['periods']=[{'from':D(0),'to':D(300),'plan':'m12','orderId':'t','entries':6,'paid':1}]; r['no']=1; r['card']='c'+x['id']; r['seen']=True; T[email]=r['token']
        stored('clubMember/'+x['id'],fn)
    join('Ada','ada@x.com'); join('Berk','berk@x.com')
    def event(title,vis='public',day=20):
        e=a.req('/api/hq/events','POST',{'title':title,'date':D(day),'time':'22:00','venue':'Alice','city':'Istanbul','visibility':vis})[1]['event']['id']; a.req('/api/hq/events/'+e+'/publish','POST',{}); return e
    def sale(e,**kw):
        t=a.req('/api/hq/tickets/'+e+'/types','POST',{'name':'Genel','price':1000,'stock':3,'max':4,**kw})[1]; ok2=a.req('/api/hq/tickets/'+e+'/shop','PUT',{'enabled':True}); assert ok2[0]==200,(t,ok2); return t['type']['id']
    e1=event('Satista'); e2=event('Ozel','private'); e3=event('Erken'); quiet=event('Satissiz')
    t1=sale(e1); sale(e2); a.req(J+'/events/'+e2,'PUT',{'on':True,'quota':0}); au=a.req('/api/hq/audiences','POST',{'name':'Davetli','members':[]}); aid=(au[1].get('audience') or au[1]).get('id','yok')
    t3=sale(e3,earlyFor=aid,earlyUntil=D(5)+'T12:00',stock=9)
    ev=lambda z: {x['id']:x for x in g.req('/api/public/club/me?t='+T[z])[1]['events']}
    v=ev('ada@x.com'); ok('a night on sale says so, with its lowest price', v[e1]['sale']['state']=='on' and v[e1]['sale']['from']>=1000 and 'utm_source=club' in v[e1]['sale']['url'] and v[e1]['tix']==[], v[e1]['sale'])
    ok('a private night shows no public sale, one without a shop none', v[e2]['sale'] is None and v[quiet]['sale'] is None); ok('early sale is marked', v[e3]['sale']['early']==D(5)+'T12:00', v[e3]['sale'])
    slug={e:a.req('/api/hq/events/'+e)[1]['event']['slug'] for e in (e1,e3)}
    def buy(e,t,email,qty=1,utm=True,first='Ada'):
        st,j,_=g.req('/api/public/checkout','POST',{'slug':slug[e],'items':[{'typeId':t,'qty':qty}],'firstName':first,'lastName':'Uye','email':email,'terms':True,**({'utm':{'source':'club','medium':'app'}} if utm else {})})
        if st!=200: return st
        r=urllib.request.Request(B+'/api/public/pay/test?o='+j['url'].split('=')[-1],data=b'result=ok',method='POST',headers={'content-type':'application/x-www-form-urlencoded'}); 
        try: urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r)
        except urllib.error.HTTPError: pass
        return st
    ok('early: a stranger is refused, a member buys', buy(e3,t3,'yabanci@x.com')==403 and buy(e3,t3,'berk@x.com',first='Berk')==200)
    ok('bought from the app', buy(e1,t1,'ada@x.com',2)==200); v=ev('ada@x.com')[e1]; ok('my tickets: two, each with its own code and the order', len(v['tix'])==2 and len({x['url'] for x in v['tix']})==2 and all(x['order'] for x in v['tix']) and v['pass'].startswith('/pass?t='), v['tix'])
    b=ev('berk@x.com')[e1]; ok('nobody sees another member\'s tickets', b['tix']==[] and b['pass']=='' and 'pass?t' not in json.dumps(b)); ok('but sees that they are coming', b['coming']['n']==1)
    ok('a night not opened to members still shows its ticket holder', a.req(J+'/events/'+e1,'PUT',{'on':False,'quota':0})[0]==200 and e1 in ev('ada@x.com') and e1 not in ev('berk@x.com')); a.req(J+'/events/'+e1,'PUT',{'on':True,'quota':0})
    buy(e1,t1,'x@x.com',1,utm=False); ok('sold out is said', ev('berk@x.com')[e1]['sale']['state']=='soldout')
    s=a.req(J)[1]['appSales']; ok('HQ: what the app sold, and nothing else', len(s)==1 and s[0]['tickets']==3 and s[0]['orders']==2, s); src=json.dumps(a.req('/api/hq/tickets/'+e1)[1],ensure_ascii=False); ok('the sales report names the app', 'Kulüp uygulaması' in src)
    # the night itself, let in with a ticket
    q0,q1=ist(-1),ist(3)
    def fn(r):
        for y in (r,r['live']): y.update(date=q0.strftime('%Y-%m-%d'),time=q0.strftime('%H:%M'),doors='',endDate=q1.strftime('%Y-%m-%d'),endTime=q1.strftime('%H:%M'))
    stored('events/'+e1,fn); N=lambda z: g.req('/api/public/club/night?t='+T[z]+'&e='+e1); pic='data:image/jpeg;base64,'+base64.b64encode(b'\xff\xd8'+b'0'*400).decode(); act=lambda z,**k: g.req('/api/public/club/me','POST',{'t':T[z],**k})
    ok('a ticket not yet used: no camera', N('ada@x.com')[1]['in'] is False and act('ada@x.com',action='shot',event=e1,dataUrl=pic)[0]==409 and N('berk@x.com')[0]==404)
    r=a.req('/api/hq/checkin','POST',{'token':v['tix'][0]['url'].split('=')[1],'eventId':e1}); n=N('ada@x.com')[1]; ok('let in with a ticket: the camera opens', n['in'] and n['left']==12 and act('ada@x.com',action='shot',event=e1,dataUrl=pic)[0]==200 and ev('ada@x.com')[e1]['in'], r)
    q0,q1=ist(-40),ist(-32); stored('events/'+e1,fn); me=g.req('/api/public/club/me?t='+T['ada@x.com'])[1]; y=g.req('/api/public/club/year?t='+T['ada@x.com'])[1]
    ok('the night stays in the profile and the year', any(p['id']==e1 for p in me['past']) and (y['nights']==1 or q0.year!=ist(0).year), y); ok('the used tickets move to the past ones, with their order', me['oldTix'][0]['n']==2 and me['oldTix'][0]['order'].startswith('/order?t=') and g.req('/api/public/club/me?t='+T['berk@x.com'])[1]['oldTix']==[], me['oldTix']); ok('a ticket takes no included night', me['entries']['left']==6)
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
