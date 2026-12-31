# The iyzico subscription client against a stand-in that checks our signature, GET and POST alike (python3 tests/subscription.py)
import sys, os, json, base64, hmac, hashlib, http.server, threading, subprocess
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SECRET='secret-1'; CALLS=[]; BAD=[]; fails=0
def ok(n,c,x=''):
    global fails
    fails+=not c; print(('PASS ' if c else 'FAIL ')+n,'' if c else x)
ORDERS=[{'referenceCode':'o2','price':2500,'currencyCode':'TRY','startPeriod':200,'endPeriod':300,'orderStatus':'FAILED','paymentAttempts':[{'createdDate':1,'paymentStatus':'FAILED','errorMessage':'old'},{'createdDate':2,'paymentStatus':'FAILED','errorMessage':'Yetersiz bakiye'}]},
  {'referenceCode':'o1','price':2500,'currencyCode':'TRY','startPeriod':100,'endPeriod':200,'orderStatus':'SUCCESS','paymentAttempts':[{'createdDate':1,'paymentStatus':'SUCCESS','paymentId':77}]},
  {'referenceCode':'o3','price':2500,'currencyCode':'TRY','startPeriod':300,'endPeriod':400,'orderStatus':'WAITING'}]
class I(http.server.BaseHTTPRequestHandler):
    def log_message(s,*a): pass
    def go(s):
        raw=s.rfile.read(int(s.headers.get('content-length') or 0)).decode()
        a=dict(x.split(':',1) for x in base64.b64decode(s.headers['authorization'].split(' ')[1]).decode().split('&'))
        if a['signature']!=hmac.new(SECRET.encode(),(a['randomKey']+s.path+raw).encode(),hashlib.sha256).hexdigest(): BAD.append(s.path)
        CALLS.append([s.command,s.path,json.loads(raw) if raw else None]); p=s.path; r={'status':'success'}
        if p.endswith('/products'): r['data']={'referenceCode':'prod%d'%len(CALLS)}
        elif p.endswith('/pricing-plans'): r['data']={'referenceCode':'plan%d'%len(CALLS)}
        elif p.endswith('/initialize'): r.update(token='tok',checkoutFormContent='<script>1</script>',tokenExpireTime=1800)
        elif '/checkoutform/' in p: r['data']={'referenceCode':'sub1','customerReferenceCode':'cus1','pricingPlanReferenceCode':'plan2','subscriptionStatus':'ACTIVE'}
        elif s.command=='GET': r['data']={'items':[{'referenceCode':'sub1','customerReferenceCode':'cus1','subscriptionStatus':'UNPAID','orders':ORDERS}]}
        out=json.dumps(r).encode(); s.send_response(200); s.send_header('content-type','application/json'); s.end_headers(); s.wfile.write(out)
    do_GET=do_POST=go
srv=http.server.ThreadingHTTPServer(('localhost',8978),I); threading.Thread(target=srv.serve_forever,daemon=True).start()
JS='''import * as S from './netlify/functions/lib/subscription.mjs';
const m=new Map(), s={get:async(k)=>m.get(k)||null,set:async(k,v)=>{m.set(k,v)}}, o={};
o.a=await S.subPlan(s,{name:'Kulüp',price:2500}); o.b=await S.subPlan(s,{name:'Kulüp',price:2500}); o.c=await S.subPlan(s,{name:'Kulüp',price:3500,times:12});
o.st=await S.subStart({plan:o.a,id:'x1',person:{name:'Ada Nur Yılmaz',email:'a@x.com',phone:'+905550000000'},identity:'10000000146',callbackUrl:'https://x/y',lang:'tr'});
o.op=await S.subOpened('tok'); o.state=await S.subState('sub1'); o.none=await S.subState('other').catch((e)=>e.message);
await S.subRetry('o2'); await S.subCancel('sub1'); o.card=await S.subCard({sub:'sub1',customer:'cus1',callbackUrl:'https://x/z',lang:'en'});
o.kept=JSON.stringify([...m]); console.log(JSON.stringify(o));'''
r=subprocess.run(['node','--input-type=module','-e',JS],cwd=ROOT,capture_output=True,text=True,env={**os.environ,'IYZICO_API_KEY':'k','IYZICO_SECRET_KEY':SECRET,'IYZICO_BASE_URL':'http://localhost:8978','NO_PROXY':'localhost'})
if r.returncode: print(r.stderr); sys.exit(1)
o=json.loads(r.stdout.strip().split('\n')[-1]); post=lambda e:[c[2] for c in CALLS if c[0]=='POST' and c[1].endswith(e)]
ok('every request is signed the way iyzico checks it', not BAD, BAD)
pl=post('/pricing-plans'); ok('one plan per price, made once', o['a']==o['b']!=o['c'] and len(pl)==2, pl)
ok('charged monthly; until cancelled unless a number of months is given', pl[0]['paymentInterval']=='MONTHLY' and pl[0]['price']=='2500.00' and 'recurrenceCount' not in pl[0] and pl[1]['recurrenceCount']==12, pl)
c=post('/v2/subscription/checkoutform/initialize')[0]; ok('the card form is opened for this person and plan', c['customer']['name']=='Ada Nur' and c['customer']['surname']=='Yılmaz' and c['pricingPlanReferenceCode']==o['a'] and o['st']['session']=='tok', c)
ok('the T.C. number is not kept', '10000000146' not in o['kept'])
ok('the form’s outcome names the subscription', o['op']['sub']=='sub1' and o['op']['customer']=='cus1', o['op'])
M=o['state']['months']; ok('months in order: paid, failed with the latest reason, waiting', [(x['order'],x['paid'],x['failed'],x['error']) for x in M]==[('o1',True,False,''),('o2',False,True,'Yetersiz bakiye'),('o3',False,False,'')] and M[0]['payment']=='77', M)
ok('someone else’s subscription is not taken for this one', 'bulamadı' in str(o['none']), o['none'])
ok('retry, cancel and card change name the right thing', post('/retry')==[{'referenceCode':'o2'}] and len(post('/sub1/cancel'))==1 and post('/card-update/checkoutform/initialize')[0]['subscriptionReferenceCode']=='sub1')
print('failed:',fails); sys.exit(1 if fails else 0)
