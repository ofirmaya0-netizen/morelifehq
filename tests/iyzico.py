# iyzico end to end against a stand-in for its API that checks our signature and signs its answers the way iyzico documents:
# checkout, the buyer's return, iyzico's own notice, risk review, refunds (python3 tests/iyzico.py)
import sys, os, urllib.parse, http.server, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
KEY,SECRET='live-key-1','secret-1'
os.environ.update(IYZICO_API_KEY=KEY, IYZICO_SECRET_KEY=SECRET, IYZICO_BASE_URL='http://localhost:8977')
from harness import *
SESS={}; CALLS=[]; MODE={'badsig':False,'down':False}
def sig(vals): return hmac.new(SECRET.encode(), ':'.join(vals).encode(), hashlib.sha256).hexdigest()
def plain(v): v=str(v); return v.rstrip('0').rstrip('.') if '.' in v else v
class I(http.server.BaseHTTPRequestHandler):
    def log_message(s,*a): pass
    def do_POST(s):
        raw=s.rfile.read(int(s.headers['content-length'])); b=json.loads(raw)
        auth=dict(x.split(':',1) for x in base64.b64decode(s.headers['authorization'].split(' ')[1]).decode().split('&'))
        good=auth['apiKey']==KEY and auth['signature']==hmac.new(SECRET.encode(),(auth['randomKey']+s.path+raw.decode()).encode(),hashlib.sha256).hexdigest()
        CALLS.append((s.path,b)); r={'status':'success'}
        if not good or MODE['down']: r={'status':'failure','errorMessage':'imza hatasi'}
        elif 'initialize' in s.path:
            tk='tok-%d'%len(CALLS); SESS[tk]={'b':b,'st':'FAILURE','fraud':1}
            r.update(token=tk,conversationId=b['conversationId'],paymentPageUrl='https://pay.example/'+tk,signature=sig([b['conversationId'],tk]))
        elif 'detail' in s.path:
            x=SESS[b['token']]; q=x['b']; p=float(q['paidPrice'])+x.get('extra',0)
            r.update(paymentStatus=x['st'],paymentId='77',currency=q['currency'],basketId=q['basketId'],conversationId=q['conversationId'],paidPrice=p,price=float(q['price']),token=b['token'],fraudStatus=x['fraud'],
              itemTransactions=[{'itemId':i['id'],'paymentTransactionId':'t%d'%n,'paidPrice':float(i['price'])} for n,i in enumerate(q['basketItems'])])
            r['signature']='0'*64 if MODE['badsig'] else sig([x['st'],'77',q['currency'],q['basketId'],q['conversationId'],plain(p),plain(float(q['price'])),b['token']])
        elif 'refund' in s.path: r.update(paymentId='77')
        out=json.dumps(r).encode(); s.send_response(200); s.send_header('content-type','application/json'); s.end_headers(); s.wfile.write(out)
fake=http.server.ThreadingHTTPServer(('localhost',8977),I); threading.Thread(target=fake.serve_forever,daemon=True).start()
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    j=a.req('/api/hq/events','POST',{'title':'Upperist','date':'2027-06-20','time':'22:00','venue':'Upperist','city':'Istanbul'})[1]; eid=j['event']['id']; a.req('/api/hq/events/'+eid+'/publish','POST',{})
    slug=a.req('/api/hq/events/'+eid)[1]['event']['slug']; T='/api/hq/tickets/'+eid
    ga=a.req(T+'/types','POST',{'name':'Genel Giriş','price':1500.5,'stock':20,'max':4})[1]['type']['id']; a.req(T+'/shop','PUT',{'enabled':True,'currency':'TRY'})
    j=a.req('/api/hq/tickets/settings','PUT',{'provider':'iyzico','feeMode':'buyer','feePct':5,'feeFixed':0})[1]; ok('iyzico with keys opens selling', j['blocked']=='', j)
    j=a.req('/api/hq/tickets/settings/iyzico-check','POST',{})[1]; ok('connection check passes with good keys', j['ok'] and not j['sandbox'], j)
    ok('connection check is for HQ only', anon.req('/api/hq/tickets/settings/iyzico-check','POST',{})[0]==401)
    MODE['down']=True; j=a.req('/api/hq/tickets/settings/iyzico-check','POST',{})[1]; ok('and says what iyzico answered when they are refused', not j['ok'] and j['error']=='imza hatasi', j); MODE['down']=False
    def buy(n=1, lang='tr', mail='ada@x.com'):
        st,j,_=anon.req('/api/public/checkout','POST',{'slug':slug,'items':[{'typeId':ga,'qty':n}],'name':'Ada Yılmaz','email':mail,'terms':True,'lang':lang,'tckn':'10000000146'}); assert st==200,(st,j)
        tk=j['url'].split('/')[-1]; return tk, SESS[tk]['b']['callbackUrl'].split('o=')[1], j['url']
    def order(o): return anon.req('/api/public/order?t='+o)[1]
    def back(o,tk):
        r=urllib.request.Request(B+'/api/public/pay/iyzico?o='+o,data=urllib.parse.urlencode({'token':tk}).encode(),headers={'origin':'https://api.iyzipay.com'})
        class N(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*a,**k): return None
        try: x=urllib.request.build_opener(urllib.request.ProxyHandler({}),N).open(r)
        except urllib.error.HTTPError as e: x=e
        return x.status, x.headers.get('location')
    def notice(tk, **k): return anon.req('/api/public/pay/iyzico-notice','POST',{'token':tk,'iyziEventType':'CHECKOUT_FORM_AUTH','status':'SUCCESS',**k})[0]

    tk,o,u=buy(2); q=SESS[tk]['b']
    ok('buyer goes to iyzico’s page, in their language', u.startswith('https://pay.example/') and q['locale']=='tr', u)
    ok('T.C. kimlik no reaches iyzico', q['buyer']['identityNumber']=='10000000146')
    def tc(**k): return anon.req('/api/public/checkout','POST',{'slug':slug,'items':[{'typeId':ga,'qty':1}],'name':'Hans Meier','email':'h@x.com','terms':True,'lang':'tr',**k})
    ok('no number, a wrong one or a mistyped one stops the payment', [tc(**k)[0] for k in ({},{'tckn':'11111111111'},{'tckn':'10000000145'},{'tckn':'123'})]==[400]*4)
    st,j,_=tc(foreign=True); ok('a foreign buyer goes on without one', st==200 and SESS[j['url'].split('/')[-1]]['b']['buyer']['identityNumber']=='11111111111', j)
    ok('the number is kept nowhere', subprocess.run(['grep','-rl','10000000146',ROOT+'/.data'],capture_output=True,text=True).stdout=='')
    ok('basket lines add up to the price', abs(sum(float(i['price']) for i in q['basketItems'])-float(q['price']))<.001 and q['price']==q['paidPrice'], q)
    ok('unpaid return: order stays pending, no tickets', back(o,tk)==(303,'/order?t='+o) and order(o)['order']['status']=='pending' and order(o)['tickets']==[])
    ok('a notice saying SUCCESS is not believed', notice(tk)==200 and order(o)['order']['status']=='pending')
    SESS[tk]['st']='SUCCESS'; MODE['badsig']=True; back(o,tk); ok('an answer with a wrong signature issues nothing', order(o)['tickets']==[]); ok('and the notice is asked for again', notice(tk)==503); MODE['badsig']=False
    back(o,tk); d=order(o); ok('paid: tickets issued', d['order']['status']=='paid' and len(d['tickets'])==2, d['order'])
    ok('later notice changes nothing', notice(tk)==200 and len(order(o)['tickets'])==2)
    tk,o,_=buy(1,mail='b@x.com'); SESS[tk]['st']='SUCCESS'; ok('buyer closed the page: the notice alone issues the ticket', notice(tk)==200 and len(order(o)['tickets'])==1)
    tk,o,_=buy(2,mail='c@x.com'); SESS[tk]['st']='SUCCESS'; before=len(a.req(T+'/orders')[1]['orders'])
    th=[threading.Thread(target=f) for f in [lambda:back(o,tk),lambda:notice(tk)]*4]; [x.start() for x in th]; [x.join() for x in th]
    import glob; made=[f for f in glob.glob(ROOT+'/.data/tickets%2F*') if json.load(open(f))['email']=='c@x.com']
    ok('return and notice at the same moment: one set of tickets', len(made)==2 and len(order(o)['tickets'])==2, len(made))
    tk,o,_=buy(1,mail='d@x.com'); SESS[tk].update(st='SUCCESS',extra=-10); back(o,tk); ok('a different amount issues nothing', order(o)['tickets']==[])
    tk,o,_=buy(1,mail='e@x.com'); SESS[tk].update(st='SUCCESS',fraud=0); back(o,tk); d=order(o); ok('under risk review: held, and the page says so', d['order']['status']=='pending' and d['order']['review'] and d['tickets']==[], d['order'])
    oid=[f for f in glob.glob(ROOT+'/.data/pending%2F*')]; 
    for f in oid: json.dump({'exp':'2020-01-01T00:00:00.000Z'},open(f,'w'))
    a.req('/api/hq/automation/run','POST',{}); anon.req('/api/public/shop?slug='+slug)
    ok('review outlives the hold', order(o)['order']['status']=='pending')
    SESS[tk]['fraud']=1; ok('approved: the notice issues the ticket', notice(tk)==200 and order(o)['order']['status']=='paid')
    tk,o,_=buy(1,mail='f@x.com'); SESS[tk].update(st='SUCCESS',fraud=-1); back(o,tk); d=order(o); ok('rejected by iyzico: no ticket', d['tickets']==[] and not d['order']['review'])
    ok('unknown notice is ignored', notice('nope')==200)
    x=[y for y in a.req(T+'/orders')[1]['orders'] if y['buyer']['email']=='b@x.com'][0]; n=len(CALLS)
    st,j,_=a.req(T+'/orders/'+x['id']+'/refund','POST',{'ticketIds':[],'reason':'test'}); ok('refund goes to iyzico', st==200 and any('refund' in c[0] for c in CALLS[n:]), (st,j))
    a.req(T+'/shop','PUT',{'tableDeposit':1000}); tb={'kind':'table','name':'Can Ak','email':'t@x.com','party':4,'eventId':eid,'depositOk':True,'analyticsPath':'/tables'}
    ok('asking for a table needs no identity number', anon.req('/api/public/enquiries','POST',tb)[1]=={'ok':True})
    ok('table payment asks for it too', approve_pay(a,anon,'t@x.com')[0]==400)
    st,j,_=approve_pay(a,anon,'t@x.com',tckn='10000000146'); ok('and sends it on', st==200 and SESS[j['url'].split('/')[-1]]['b']['buyer']['identityNumber']=='10000000146', (st,j))
    # membership: no real payment without its own agreement, one period per payment, the refund goes back through iyzico
    cs={'enabled':True,'open':True,'name':'Kulüp','founding':5,'terms':'','prices':{'u25':{'m3':4500,'m12':15000},'std':{'m3':6000,'m12':20000}},'entries':{'m3':2,'m12':6}}; put=lambda **k: a.req('/api/hq/club/settings','PUT',{**cs,**k})[0]; put()
    anon.req('/api/public/club/apply','POST',{'firstName':'Uye','lastName':'Bir','email':'uye@x.com','phone':'+905321112233','birthDate':'1990-01-01','gender':'male','consent':True})
    M=lambda: a.req('/api/hq/club')[1]['members'][0]; a.req('/api/hq/club/members/'+M()['id']+'/decision','POST',{'decision':'approved'}); mt=M()['url'].split('=')[1]
    act=lambda **k: anon.req('/api/public/club/me','POST',{'t':mt,'action':'pay','plan':'m3','terms':True,**k})
    ok('club: no membership agreement, no payment', act(tckn='10000000146')[0]==409 and not a.req('/api/hq/club')[1]['pay']['ready']); put(terms='Üyelik sözleşmesi')
    ok('club: identity number asked for', act()[0]==400)
    st,j,_=act(tckn='10000000146'); tk=j['url'].split('/')[-1]; q=SESS[tk]['b']; o=q['callbackUrl'].split('o=')[1]
    ok('club: sold as a membership at the right price', q['price']=='7200.00' and q['basketItems'][0]['category1']=='Üyelik', q)
    ok('club: unpaid return changes nothing', '/member?t='+mt in back(o,tk)[1] and M()['state']=='approved')
    SESS[tk]['st']='SUCCESS'; th=[threading.Thread(target=f) for f in [lambda:back(o,tk),lambda:notice(tk)]*3]; [x.start() for x in th]; [x.join() for x in th]
    ok('club: return and notice together make one member and one period', M()['state']=='active' and M()['no']==1 and len(anon.req('/api/public/club/me?t='+mt)[1]['paid'])==1, M())
    n=len(CALLS); r=a.req('/api/hq/club/members/'+M()['id']+'/refund','POST',{'orderId':M()['orders'][0]['id'],'amount':7200}); ok('club: refund goes through iyzico and ends the membership', r[0]==200 and M()['state']=='ended' and any('refund' in p for p,_ in CALLS[n:]), r[1])
    # which API the keys belong to, and live keys on a preview
    def status(env, ctx):
        e=dict(os.environ); e.pop('IYZICO_BASE_URL'); e.update(env)
        return json.loads(subprocess.check_output(['node','--input-type=module','-e',"import {setDeployContext} from './netlify/functions/lib/store.mjs'; import {providerStatus} from './netlify/functions/lib/payments.mjs'; setDeployContext('%s'); console.log(JSON.stringify(providerStatus().iyzico))"%ctx],cwd=ROOT,env=e))
    s1=status({},'production'); s2=status({},'deploy-preview'); s3=status({'IYZICO_API_KEY':'sandbox-abc'},'deploy-preview')
    ok('live keys: live API on the live site, off on previews', s1['ready'] and not s1['sandbox'] and not s2['ready'] and s2['previewOff'], (s1,s2)); ok('sandbox keys: sandbox, previews too', s3['ready'] and s3['sandbox'], s3)
finally: srv.terminate(); fake.shutdown()
print(sum(R),'/',len(R)); sys.exit(0 if all(R) else 1)
