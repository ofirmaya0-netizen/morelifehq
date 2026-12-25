# Table payment: HQ picks deposit or full price per event and sets a price for each table (python3 tests/table_prices.py)
import sys, os, json, threading, http.server, urllib.parse, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
MAIL=[]
MAIL=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def do_POST(self): MAIL.append(json.loads(self.rfile.read(int(self.headers['content-length'])))); self.send_response(202); self.end_headers(); self.wfile.write(b'{"id":"m1"}')
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8995),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(RESEND_API_KEY='re', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8995/emails')
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    e=a.req('/api/hq/events','POST',{'title':'Price Night','venue':'Alice','city':'Istanbul','date':'2027-12-20','time':'22:00','visibility':'private'})[1]['event']; e=a.req('/api/hq/events/'+e['id']+'/publish','POST',{})[1]['event']
    eid=e['id']; T='/api/hq/tickets/'+eid; PP='/api/public/table-plan?e='+eid
    def ask(name,email,table,ok_=True,**kw): return anon.req('/api/public/enquiries','POST',dict({'kind':'table','name':name,'email':email,'phone':'+90 532 111 22 44','party':4,'area':'either','eventId':eid,'tableId':table,'depositOk':ok_},**kw),headers={'x-test-ip':email})
    def askpay(name,email,table): ask(name,email,table); return approve_pay(a,anon,email)
    enq=lambda: {x['email']:x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['kind']=='table'}
    def pay(url,result='ok'):
        tok=url.split('=')[-1]; r=urllib.request.Request(B+'/api/public/pay/test?o='+tok,data=urllib.parse.urlencode({'result':result}).encode(),method='POST',headers={'content-type':'application/x-www-form-urlencoded'})
        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*a,**k): return None
        try: urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedir).open(r)
        except urllib.error.HTTPError: pass
        return tok
    order=lambda tok: anon.req('/api/public/order?t='+tok)[1]

    a.req('/api/hq/tickets/settings','PUT',{'provider':'test'})
    ok('nothing set: no price, no deposit', 'tablePrices' not in anon.req(PP)[1]['event'] and 'deposit' not in anon.req(PP)[1]['event'])
    ok('a table price must be a sane amount', a.req(T+'/shop','PUT',{'tablePrices':{'table-1':'abc'}})[0]==400)
    ok('prices saved per table; empty and zero are dropped', a.req(T+'/shop','PUT',{'tablePrices':{'table-1':25000,'table-2':'40000','table-3':'','table-4':0}})[0]==200 and a.req(T)[1]['shop']['tablePrices']=={'table-1':25000,'table-2':40000}, a.req(T)[1]['shop'].get('tablePrices'))
    ok('deposit mode: prices are not charged or shown', 'tablePrices' not in anon.req(PP)[1]['event'] and ask('Free Guest','free@x.com','table-5')[1]=={'ok':True})
    ok('mode saved', a.req(T+'/shop','PUT',{'tablePay':'full'})[0]==200 and a.req(T)[1]['shop']['tablePay']=='full')
    ev=anon.req(PP)[1]['event']; ok('full mode: the table page is told each priced table', ev.get('tablePrices')=={'currency':'TRY','prices':{'table-1':25000,'table-2':40000}} and 'deposit' not in ev, ev)
    st,j,_=askpay('Ada Yılmaz','ada@x.com','table-2'); ok('full mode: a priced table goes to the payment page', st==200 and '/pay/test' in j.get('url',''), j)
    tok=pay(j['url']); o=order(tok)['order']; ok('the table\'s own price is charged, no service fee', o['status']=='paid' and o['total']==40000 and o['fee']==0 and o['items'][0]['name'].startswith('Table · '), o)
    q=enq()['ada@x.com']; ok('HQ sees a full payment, not a deposit', q['deposit']['status']=='paid' and q['deposit']['amount']==40000 and q['deposit']['kind']=='full' and q['pick']=='table-2', q.get('deposit'))
    ok('full mode: a table without a price and no deposit is a plain request', ask('Bora Kaya','bora@x.com','table-3')[1]=={'ok':True})
    a.req(T+'/shop','PUT',{'tableDeposit':1000}); ev=anon.req(PP)[1]['event']; ok('with a deposit set as well, both are told', ev['deposit']=={'amount':1000,'currency':'TRY'} and ev['tablePrices']['prices']['table-1']==25000, ev)
    st,j,_=askpay('Cem Su','cem@x.com','table-4'); o=order(pay(j['url']))['order']; ok('full mode: an unpriced table falls back to the deposit', o['total']==1000 and o['items'][0]['name'].startswith('Table deposit'), o)
    ok('and is recorded as a deposit', enq()['cem@x.com']['deposit']['kind']=='deposit')
    st,j,_=askpay('Derin Ak','derin@x.com','table-1'); o=order(pay(j['url']))['order']; ok('a priced table still pays its price', o['total']==25000, o)
    a.req(T+'/shop','PUT',{'tablePay':'deposit'}); st,j,_=askpay('Ece Er','ece@x.com','table-6'); o=order(pay(j['url']))['order']; ok('back in deposit mode every table pays the deposit', o['total']==1000 and 'tablePrices' not in anon.req(PP)[1]['event'], o)
    # ---------- what the tables add up to, on the event card ----------
    rv=[x for x in a.req('/api/hq/events')[1]['events'] if x['id']==eid][0].get('tableRevenue'); ok('event card: potential, reserved and paid from the table prices', rv and rv['potential']==65000 and rv['expected']==65000 and rv['priced']==2 and rv['paid']==40000+1000+25000+1000 and rv['taken']>=5 and rv['currency']=='TRY', rv)
    pl=anon.req(PP)[1]; free=[x['id'] for x in pl['plan']['shapes'] if x['k']=='table' and x['id'] not in pl['taken']][0]
    a.req(T+'/shop','PUT',{'tablePrices':{'table-1':25000,'table-2':40000,free:10000}}); rv=[x for x in a.req('/api/hq/events')[1]['events'] if x['id']==eid][0]['tableRevenue']; ok('a free priced table raises the potential, not the expected', rv['potential']==75000 and rv['expected']==65000 and rv['pending']==0, rv)
    anon.req('/api/public/enquiries','POST',{'kind':'table','name':'Bekleyen Kisi','email':'bek@x.com','phone':'+90 532 111 22 44','party':2,'eventId':eid,'tableId':free,'depositOk':True},headers={'x-test-ip':'bek'}); rv=[x for x in a.req('/api/hq/events')[1]['events'] if x['id']==eid][0]['tableRevenue']; ok('a request still waiting is told apart, not counted as reserved', rv['expected']==65000 and rv['pending']==10000, rv)
    e2=a.req('/api/hq/events','POST',{'title':'No Prices','venue':'Alice','date':'2027-12-21'})[1]['event']; ok('no prices: nothing on the card', 'tableRevenue' not in [x for x in a.req('/api/hq/events')[1]['events'] if x['id']==e2['id']][0])
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
