# The yearly membership in twelve monthly charges, against a stand-in for iyzico (python3 tests/clubmonthly.py)
import sys, os, http.server, datetime, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.update(IYZICO_API_KEY='k', IYZICO_SECRET_KEY='s', IYZICO_BASE_URL='http://localhost:8979')
from harness import *
SUBS={}; FORMS={}; CALLS=[]; MODE={'off':True,'down':False}
class I(http.server.BaseHTTPRequestHandler):
    def log_message(s,*a): pass
    def go(s):
        raw=s.rfile.read(int(s.headers.get('content-length') or 0)).decode(); b=json.loads(raw) if raw else {}; p=s.path; CALLS.append((p,b)); r={'status':'success'}; last=p.split('/')[-1]
        if MODE['down']: r={'status':'failure','errorMessage':'yok'}
        elif 'subscription' in p and MODE['off']: r={'status':'failure','errorMessage':'Abonelik özelliği kapalı'}
        elif last=='products': r['data']={'referenceCode':'prod'}
        elif last=='pricing-plans': r['data']={'referenceCode':'plan-'+b['price']}
        elif p.endswith('initialize'): tk='tok%d'%len(CALLS); FORMS[tk]=b; r.update(token=tk,checkoutFormContent='<script>window.iyz=1</script>',tokenExpireTime=1800)
        elif '/checkoutform/' in p:
            if last in FORMS and FORMS[last].get('sub'): r['data']={'referenceCode':FORMS[last]['sub'],'customerReferenceCode':'cus','subscriptionStatus':'ACTIVE'}
            else: r={'status':'failure','errorMessage':'bekliyor'}
        elif last=='cancel': SUBS[p.split('/')[-2]]['st']='CANCELED'
        elif last=='retry': pass
        elif p=='/v2/payment/refund': r['paymentId']=b['paymentId']
        elif s.command=='GET': x=SUBS[last]; r['data']={'items':[{'referenceCode':last,'customerReferenceCode':'cus','subscriptionStatus':x['st'],'orders':x['orders']}]}
        out=json.dumps(r).encode(); s.send_response(200); s.send_header('content-type','application/json'); s.end_headers(); s.wfile.write(out)
    do_GET=do_POST=go
threading.Thread(target=http.server.ThreadingHTTPServer(('localhost',8979),I).serve_forever,daemon=True).start()
def month(sub,n,ok=True,price=2167):
    o=SUBS[sub]['orders']; o[:]=[x for x in o if x['referenceCode']!='%s-%d'%(sub,n)]
    o.append({'referenceCode':'%s-%d'%(sub,n),'price':price,'currencyCode':'TRY','startPeriod':n,'endPeriod':n+1,'orderStatus':'SUCCESS' if ok else 'FAILED','paymentAttempts':[{'createdDate':n,'paymentStatus':'SUCCESS' if ok else 'FAILED','paymentId':'pay%d'%n,'errorMessage':'Yetersiz bakiye'}]})
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'}); a.req('/api/hq/tickets/settings','PUT',{'provider':'iyzico'})
    td=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3)).date(); club=lambda: a.req('/api/hq/club')[1]; who=lambda m: next(x for x in club()['members'] if x['email']==m); me=lambda t: g.req('/api/public/club/me?t='+t)[1]; act=lambda t,**k: g.req('/api/public/club/me','POST',{'t':t,**k})
    base={'enabled':True,'open':True,'name':'More Life Club','founding':1,'terms':'Peşin ödenir.','prices':{'u25':{'m3':7500,'m12':20000},'std':{'m3':10000,'m12':26000}},'entries':{'m3':2,'m12':6}}
    put=lambda **k: a.req('/api/hq/club/settings','PUT',{**base,**k}); DR=club()['draftTerms']
    ok('not opened on an agreement that says nothing of it', put(monthly=True)[0]==409)
    r=put(monthly=True,terms=DR); ok('nor while the add-on is off, with iyzico’s own words', r[0]==409 and 'kapalı' in r[1]['error'], r); put(terms=DR)
    def join(mail):
        g.req('/api/public/club/apply','POST',{'firstName':'Ada','lastName':'Yılmaz','email':mail,'phone':'+90532'+str(int(hashlib.md5(mail.encode()).hexdigest(),16))[-7:],'birthDate':'%d-01-01'%(td.year-31),'gender':'female','consent':True,'lang':'tr'}); i=who(mail)['id']; a.req('/api/hq/club/members/'+i+'/decision','POST',{'decision':'approved'}); return i,who(mail)['url'].split('=')[1]
    i,t=join('ada@x.com'); P=dict(action='pay',plan='m12',monthly=True,terms=True,tckn='10000000146',lang='tr')
    ok('closed: not offered, not taken', me(t)['offer']['monthly'] is None and act(t,**P)[0]==409)
    MODE['off']=False; r=put(monthly=True,terms=DR); ok('opens when iyzico answers', r[0]==200 and r[1]['settings']['monthly'] is True, r)
    ok('and the public pages say so', g.req('/api/public/club/info')[1]['monthly']=={'u25':1667,'std':2167})
    m=me(t)['offer']['monthly']; ok('offered at a twelfth, rounded up', m=={'price':2167,'times':12,'total':26004,'entries':6}, m)
    st,j,_=act(t,**P); ok('opens the card page', st==200 and '/pay/monthly?k=' in j.get('url',''), j); k=j['url'].split('=')[1]; html=urllib.request.build_opener(urllib.request.ProxyHandler({})).open(B+j['url']).read().decode()
    ok('which says the whole of it before the card', all(x in html for x in ('2.167','26.004','12 kez','window.iyz')), html[-900:])
    ok('the T.C. number is kept nowhere', subprocess.run(['grep','-rl','10000000146',ROOT+'/.data'],capture_output=True,text=True).stdout=='')
    def back(k):
        class N(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*a,**k): return None
        try: urllib.request.build_opener(urllib.request.ProxyHandler({}),N).open(urllib.request.Request(B+'/api/public/pay/iyzico-sub?k='+k,data=b'token=x',headers={'origin':'https://api.iyzipay.com'}))
        except urllib.error.HTTPError as e: return e.code,e.headers.get('location')
    notice=lambda sub: g.req('/api/public/pay/iyzico-notice','POST',{'subscriptionReferenceCode':sub,'iyziEventType':'subscription.order.success'})[0]
    ok('back without paying: nothing begins', back(k)==(303,'/member?t='+t) and who('ada@x.com')['state']=='approved')
    tk=[x for x in FORMS][-1]; FORMS[tk]['sub']='S1'; SUBS['S1']={'st':'ACTIVE','orders':[]}; month('S1',1)
    th=[threading.Thread(target=f) for f in [lambda:back(k),lambda:notice('S1')]*3]; [x.start() for x in th]; [x.join() for x in th]; back(k)
    x=who('ada@x.com'); end=x['until']; ok('first month: a member, once', x['state']=='active' and len(x['orders'])==1 and x['orders'][0]['total']==2167 and x['sub']['paid']==1 and 27<=(datetime.date.fromisoformat(end)-td).days<=30, x)
    ok('with the first night open', x['entries']=={'left':1,'total':1}, x['entries'])
    d=me(t); ok('their page: 1 of 12, the next day, no second offer', d['sub']['paid']==1 and d['sub']['next'] and d['offer'] is None and len(d['paid'])==1, d['sub'])
    ok('no second payment while it runs', act(t,**P)[0]==409 and act(t,action='pay',plan='m3',terms=True,tckn='10000000146')[0]==409)
    ok('it cannot be put on hold while the card is charged', a.req('/api/hq/club/members/'+i+'/pause','POST',{'on':True})[0]==409)
    ok('a notice about a stranger’s subscription changes nothing', notice('nobody')==200)
    month('S1',2,False); notice('S1'); x=who('ada@x.com'); ok('a failed month: late, still in, no money counted', x['sub']['status']=='late' and x['state']=='active' and len(x['orders'])==1 and x['sub']['error']=='Yetersiz bakiye' and me(t)['sub']['late'], x['sub'])
    r=act(t,action='subcard'); ok('they can change the card', r[0]==200 and '/pay/monthly?k=' in r[1]['url'], r)
    month('S1',2); month('S1',3); notice('S1'); x=who('ada@x.com'); ok('paid after all: longer, two nights, three orders', x['sub']['status']=='active' and x['until']>end and x['entries']['total']==2 and len(x['orders'])==3, x)
    # refund of the last month: charging stops, only that month goes
    r=a.req('/api/hq/club/members/'+i+'/refund','POST',{'orderId':x['orders'][-1]['id'],'amount':2167}); y=who('ada@x.com'); ok('refunding a month stops the charges and takes back that month', r[0]==200 and SUBS['S1']['st']=='CANCELED' and y['until']<x['until'] and y['state']=='active' and any(p=='/v2/payment/refund' and b['paymentId']=='pay3' for p,b in CALLS), (r[0],y))
    ok('a late notice does not bring it back', notice('S1')==200 and who('ada@x.com')['until']==y['until'])
    # another member: stops it themselves; iyzico away
    i,t=join('eda@x.com'); j=act(t,**P)[1]; FORMS[[x for x in FORMS][-1]]['sub']='S2'; SUBS['S2']={'st':'ACTIVE','orders':[]}; month('S2',1); back(j['url'].split('=')[1])
    MODE['down']=True; ok('iyzico away: we do not say it stopped', act(t,action='substop',sure=True)[0]==502 and who('eda@x.com')['sub']['status']=='active'); MODE['down']=False
    ok('stopped by the member', act(t,action='substop',sure=True)[0]==200 and SUBS['S2']['st']=='CANCELED'); d=me(t); ok('in until the paid month ends', d['state']=='active' and d['sub'] is None and d['offer'] is not None)
    # first charge refused
    i,t=join('oya@x.com'); j=act(t,**P)[1]; FORMS[[x for x in FORMS][-1]]['sub']='S3'; SUBS['S3']={'st':'ACTIVE','orders':[]}; month('S3',1,False); back(j['url'].split('=')[1])
    ok('first charge refused: not a member, cancelled, may try again', who('oya@x.com')['state']=='approved' and SUBS['S3']['st']=='CANCELED' and act(t,**P)[0]==200)
    # leaving
    SUBS['S4']={'st':'ACTIVE','orders':[]}; month('S4',1)
    j=act(t,**P)[1]; FORMS[[x for x in FORMS][-1]]['sub']='S4'; back(j['url'].split('=')[1]); ok('member again', who('oya@x.com')['state']=='active')
    r=act(t,action='leave',sure=True); ok('deleting the account stops the charges', r[0]==200 and SUBS['S4']['st']=='CANCELED', r)
    # twelve months
    i,t=join('ece@x.com'); j=act(t,**P)[1]; FORMS[[x for x in FORMS][-1]]['sub']='S5'; SUBS['S5']={'st':'ACTIVE','orders':[]}; [month('S5',n) for n in range(1,13)]; back(j['url'].split('=')[1]); x=who('ece@x.com')
    ok('twelve payments: a full year, six nights, finished', x['sub']['status']=='done' and x['entries']['total']==6 and (datetime.date.fromisoformat(x['until'])-td).days in (364,365) and len(x['orders'])==12, x)
    # the scheduled run: a missed month is asked for again, then given up; nobody stays in unpaid
    i,t=join('nil@x.com'); j=act(t,**P)[1]; FORMS[[x for x in FORMS][-1]]['sub']='S6'; SUBS['S6']={'st':'ACTIVE','orders':[]}; month('S6',1); back(j['url'].split('=')[1]); month('S6',2,False); notice('S6'); srv.terminate(); srv.wait()
    f=ROOT+'/.data/clubMember%2F'+i
    def ago(days,**k): # the paid month ended, and the failure came, this many days ago
        m=json.load(open(f)); e=(td-datetime.timedelta(days=days)).isoformat(); p=m['periods'][0]; p['from']=(td-datetime.timedelta(days=days+30)).isoformat(); p['to']=e; m['sub'].update(checkedAt='2020-01-01T00:00:00Z',lateAt=e,**k); json.dump(m,open(f,'w'))
    JS="const c=await import('./netlify/functions/lib/club.mjs'),{store}=await import('./netlify/functions/lib/store.mjs');const s=await store();const r=await c.clubRun(s,'http://localhost:8888');const m=await s.get('clubMember/%s');console.log(JSON.stringify([r.monthly,c.stateOf(m),m.sub]))"%i
    def run():
        r=subprocess.run(['node','--input-type=module','-e',JS],cwd=ROOT,capture_output=True,text=True,env={**{k:v for k,v in os.environ.items() if 'proxy' not in k.lower()},'HQ_LOCAL_STORE':ROOT+'/.data','HQ_PAYMENTS_TEST':'1'}); assert r.stdout, r.stderr; return json.loads(r.stdout.strip().split('\n')[-1])
    n=lambda: len([1 for p,b in CALLS if p.endswith('/retry')]); ago(3); r=run(); ok('three days late: asked for again, still in', n()==1 and r[1]=='active' and r[2]['tries']==1, r)
    ago(7,tries=1,retryAt=td.isoformat()); r=run(); ok('a week late: out; not asked twice in a day', r[1]=='ended' and n()==1, r)
    ago(15); r=run(); ok('two weeks late: given up, cancelled at iyzico', r[2]['status']=='cancelled' and SUBS['S6']['st']=='CANCELED', r)
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
