# A deposit for a table: set per event in HQ, paid when the table is asked for; the request reaches HQ once it is paid
# (python3 tests/table_deposit.py).
import sys, os, json, threading, http.server, urllib.parse, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
MAIL=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def do_POST(self): MAIL.append(json.loads(self.rfile.read(int(self.headers['content-length'])))); self.send_response(202); self.end_headers(); self.wfile.write(b'{"id":"m1"}')
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8994),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(RESEND_API_KEY='re', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8994/emails')
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    e=a.req('/api/hq/events','POST',{'title':'Deposit Night','venue':'Alice','city':'Istanbul','date':'2027-12-20','time':'22:00','visibility':'private'})[1]['event']; e=a.req('/api/hq/events/'+e['id']+'/publish','POST',{})[1]['event']
    eid=e['id']; T='/api/hq/tickets/'+eid; PP='/api/public/table-plan?e='+eid
    def ask(name,email,table,ok_=True,**kw): return anon.req('/api/public/enquiries','POST',dict({'kind':'table','name':name,'email':email,'phone':'+90 532 111 22 44','party':4,'area':'either','eventId':eid,'tableId':table,'depositOk':ok_},**kw),headers={'x-test-ip':email})
    enq=lambda: {x['email']:x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['kind']=='table'}
    def pay(url,result='ok'):
        tok=url.split('=')[-1]; r=urllib.request.Request(B+'/api/public/pay/test?o='+tok,data=urllib.parse.urlencode({'result':result}).encode(),method='POST',headers={'content-type':'application/x-www-form-urlencoded'})
        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*a,**k): return None
        try: urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedir).open(r)
        except urllib.error.HTTPError: pass
        return tok
    order=lambda tok: anon.req('/api/public/order?t='+tok)[1]

    ok('no deposit set: the plan says nothing about one, a request goes straight to HQ', 'deposit' not in anon.req(PP)[1]['event'] and ask('Free Guest','free@x.com','table-1')[1]=={'ok':True} and 'free@x.com' in enq())
    ok('deposit must be a sane amount', a.req(T+'/shop','PUT',{'tableDeposit':'abc'})[0]==400)
    ok('deposit saved', a.req(T+'/shop','PUT',{'tableDeposit':1000})[0]==200 and a.req(T)[1]['shop']['tableDeposit']==1000)
    ok('no payment provider yet: no deposit is asked', 'deposit' not in anon.req(PP)[1]['event'])
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test','feeMode':'buyer','feePct':10,'feeFixed':5})
    ok('the table page is told the deposit', anon.req(PP)[1]['event'].get('deposit')=={'amount':1000,'currency':'TRY'}, anon.req(PP)[1]['event'])
    ok('terms must be accepted', ask('Ada Yılmaz','ada@x.com','table-2',ok_=False)[0]==400)
    st,j,_=ask('Ada Yılmaz','ada@x.com','table-2'); ok('asking for a table leads to the payment page', st==200 and '/pay/test?o=' in j.get('url',''), (st,j))
    ok('unpaid: HQ does not see the request, but the table is held', 'ada@x.com' not in enq() and 'table-2' in anon.req(PP)[1]['taken'])
    ok('somebody else cannot take the table meanwhile', ask('Bora Kaya','bora@x.com','table-2')[0]==409)
    st,j2,_=ask('Ada Yılmaz','ada@x.com','table-2'); ok('the same person may start the payment again', st==200 and j2['url']!=j['url'], (st,j2))
    n=len(MAIL); tok=pay(j2['url']); o=order(tok)['order']
    ok('the deposit is charged as it is, with no service fee', o['status']=='paid' and o['total']==1000 and o['fee']==0 and o['items'][0]['name']=='Table deposit · '+enq()['ada@x.com']['pickLabel'], o)
    q=enq()['ada@x.com']; ok('paid: the request is in HQ and says what was paid', q['deposit']['status']=='paid' and q['deposit']['amount']==1000 and q['deposit']['orderNo']==o['no'] and q['pick']=='table-2', q.get('deposit'))
    subj=[b['subject'] for b in MAIL[n:]]; ok('the guest gets the order mail, the team hears of the request', any('Ada' in s and 'Masa talebi' in s for s in subj) and len(subj)>=2, subj)
    ok('the table stays held for them', 'table-2' in anon.req(PP)[1]['taken'])
    by={t['name']:t for t in anon.req('/api/public/shop?t='+e['inviteUrl'].split('t=')[-1])[1].get('types',[])}; ok('the deposit is not something sold in the shop', 'Table deposit' not in by, list(by))

    # a payment that fails or is abandoned
    st,j,_=ask('Cem Arı','cem@x.com','table-5'); pay(j['url'],'fail')
    ok('failed payment: still no request in HQ', 'cem@x.com' not in enq())
    for f in glob.glob(ROOT+'/.data/**/*', recursive=True):
        if os.path.isfile(f) and '/pending/' in f.replace('%2F','/'):
            d=json.load(open(f)); d['exp']='2020-01-01T00:00:00.000Z'; json.dump(d,open(f,'w'))
    a.req(T); ok('abandoned: the table is free again and nothing reached HQ', 'table-5' not in anon.req(PP)[1]['taken'] and 'cem@x.com' not in enq(), anon.req(PP)[1]['taken'])

    # refund from HQ
    oid=[x for x in a.req(T+'/orders')[1]['orders'] if x['no']==o['no']][0]['id']
    st,j,_=a.req(T+'/orders/'+oid+'/refund','POST',{'reason':'48 saat öncesinde iptal','notify':False}); ok('HQ refunds the deposit', st==200, (st,j))
    ok('the request shows the refund', enq()['ada@x.com']['deposit']['status']=='refunded', enq()['ada@x.com']['deposit'])
finally:
    srv.terminate()
print(sum(R),'/',len(R)); sys.exit(0 if all(R) else 1)
