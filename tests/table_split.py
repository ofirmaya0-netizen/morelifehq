# A table's payment shared between friends (2–5 people), deposit and full price alike (python3 tests/table_split.py)
import sys, os, glob, urllib.parse, threading
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    e=a.req('/api/hq/events','POST',{'title':'Split Night','venue':'Alice','city':'Istanbul','date':'2027-12-20','time':'22:00'})[1]['event']; a.req('/api/hq/events/'+e['id']+'/publish','POST',{})
    eid=e['id']; T='/api/hq/tickets/'+eid; PP='/api/public/table-plan?e='+eid; a.req('/api/hq/tickets/settings','PUT',{'provider':'test'})
    a.req(T+'/shop','PUT',{'tableDeposit':1000,'tablePay':'full','tablePrices':{'table-2':10001}})
    def ask(email,table,n,**k):
        anon.req('/api/public/enquiries','POST',{'kind':'table','name':'Ada Yılmaz','email':email,'party':4,'eventId':eid,'tableId':table,**k},headers={'x-test-ip':email}); return approve_pay(a,anon,email,split=n)
    def pay(url,result='ok'):
        tok=url.split('=')[-1]; r=urllib.request.Request(B+'/api/public/pay/test?o='+tok,data=urllib.parse.urlencode({'result':result}).encode())
        class N(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*a,**k): return None
        try: urllib.request.build_opener(urllib.request.ProxyHandler({}),N).open(r)
        except urllib.error.HTTPError: pass
        return tok
    order=lambda t: anon.req('/api/public/order?t='+t)[1]
    enq=lambda m: next((x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['email']==m),None)
    view=lambda k: anon.req('/api/public/split?t='+k)
    def share(k,email,n=1,**x): return anon.req('/api/public/split','POST',{'t':k,'shares':n,'firstName':'Can','lastName':'Ak','birthDate':'1990-06-15','gender':'male','phone':'+90 532 111 22 33','email':email,'terms':True,'lang':'tr',**x},headers={'x-test-ip':email})
    ok('six is too many', ask('x@x.com','table-7',6)[0]==400)
    st,j,_=ask('ada@x.com','table-2',4); ok('full price: the first share goes to payment', st==200, j)
    ok('approved, not paid: the table is held and not confirmed', not enq('ada@x.com').get('table') and 'table-2' in anon.req(PP)[1]['taken'])
    tk=pay(j['url']); o=order(tk); ok('first share is a quarter, odd kuruş included', o['order']['total']==2500.25 and o['order']['status']=='paid', o['order'])
    K=o['split']['url'].split('t=')[1]; q=enq('ada@x.com'); ok('HQ sees the table with 1 of 4 paid', q['deposit']['status']=='partial' and q['deposit']['amount']==2500.25 and q['split']['paid']==1, q)
    st,v,_=view(K); ok('the link shows shares, no contact details', v['state']=='open' and [s['state'] for s in v['shares']]==['paid','free','free','free'] and v['shares'][0]['who']=='Ada Y.' and 'ada@x.com' not in json.dumps(v), v)
    ok('shares add up to the price', round(sum(s['amount'] for s in v['shares']),2)==10001)
    ok('a wrong link opens nothing', view('nope')[0]==404 and share('nope','z@x.com')[0]==404)
    ok('terms and a full person are needed', share(K,'b@x.com',terms=False)[0]==400 and share(K,'b@x.com',birthDate='')[0]==400)
    st,j,_=share(K,'b@x.com'); ok('a friend goes to payment', st==200 and view(K)[1]['shares'][1]['state']=='busy', j)
    st,j2,_=share(K,'b@x.com'); ok('starting over does not take a second share', [s['state'] for s in view(K)[1]['shares']].count('busy')==1)
    pay(j2['url']); ok('2 of 4, not confirmed yet', enq('ada@x.com')['split']['paid']==2 and not enq('ada@x.com').get('table'))
    ok('more shares than are left: refused', share(K,'c@x.com',3)[0]==409)
    res=[]; th=[threading.Thread(target=lambda i=i: res.append(share(K,'r%d@x.com'%i))) for i in range(5)]; [x.start() for x in th]; [x.join() for x in th]
    good=[r for r in res if r[0]==200]; ok('five friends, two shares left: exactly two get one', len(good)==2, [r[0] for r in res])
    th=[threading.Thread(target=pay,args=(r[1]['url'],)) for r in good]; [x.start() for x in th]; [x.join() for x in th]
    q=enq('ada@x.com'); ok('paid together: the table is paid in full', q['deposit']['status']=='paid' and q['deposit']['amount']==10001 and q['split']['paid']==4, q['deposit']); ok('and is confirmed by itself', q['table']['by']=='Otomatik' and q['status']=='done', q)
    ok('the link is closed', view(K)[1]['state']=='paid' and share(K,'z@x.com')[0]==409)
    os_=[x for x in a.req(T+'/orders')[1]['orders'] if x['buyer']['email']=='b@x.com' and x['status']=='paid']; a.req(T+'/orders/'+os_[0]['id']+'/refund','POST',{'reason':'x','notify':False})
    q=enq('ada@x.com'); ok('one share refunded: 3 of 4', q['deposit']['status']=='partial' and q['split']['paid']==3, q['deposit'])

    # the same deposit split; two shares at once; a payment nobody finished; time running out
    st,j,_=ask('eda@x.com','table-5',3); o=order(pay(j['url'])); K=o['split']['url'].split('t=')[1]; ok('a deposit is split too', o['order']['total']==333.34, o['order']['total'])
    st,j,_=share(K,'g@x.com',2)
    def expire():
        for f in glob.glob(ROOT+'/.data/pending%2F*'): d=json.load(open(f)); d['exp']='2020-01-01T00:00:00.000Z'; json.dump(d,open(f,'w'))
        a.req(T)
    expire(); ok('left unpaid: the shares are free again', [s['state'] for s in view(K)[1]['shares']]==['paid','free','free'], view(K)[1]['shares'])
    pay(j['url']); ok('paid late while they are free: they count', enq('eda@x.com')['deposit']['status']=='paid', enq('eda@x.com')['deposit'])
    st,j,_=ask('nil@x.com','table-4',2) ; K=order(pay(j['url']))['split']['url'].split('t=')[1]; st,j,_=share(K,'h@x.com'); expire(); st,j3,_=share(K,'i@x.com'); pay(j3['url']); late=pay(j['url'])
    ok('paid late after somebody else paid: refunded at once', order(late)['order']['status']=='refunded', order(late)['order'])
    st,j,_=ask('ozan@x.com','table-1',2); K=order(pay(j['url']))['split']['url'].split('t=')[1]; Q=enq('ozan@x.com')
    stored('enquiries/'+Q['id'], lambda r: r['split'].update(until='2020-01-01T00:00:00.000Z')); ok('after a day the link stops, the table stays held', view(K)[1]['state']=='late' and share(K,'k@x.com')[0]==409 and 'table-1' in anon.req(PP)[1]['taken'])
    ok('HQ gives another day', a.req('/api/hq/enquiries/'+Q['id']+'/split-extend','POST',{})[0]==200 and view(K)[1]['state']=='open')
    a.req('/api/hq/enquiries/'+Q['id']+'/cancel','POST',{'refund':False}); ok('a cancelled table takes no more payments', view(K)[1]['state']=='closed' and share(K,'k@x.com')[0]==409)
    st,j,_=ask('cift@x.com','table-8',2); z1=pay(j['url']); K=order(z1)['split']['url'].split('t=')[1]; z2=pay(share(K,'es@x.com')[1]['url']); C1='/api/hq/enquiries/'+enq('cift@x.com')['id']+'/cancel'
    m0=a.req(C1)[1]['money']; st,j,_=a.req(C1,'POST',{'refund':True}); ok('a shared table cancelled with a refund: everybody gets their share back', m0['orders']==2 and m0['paid']==1000 and st==200 and [order(z)['order']['status'] for z in (z1,z2)]==['refunded']*2 and enq('cift@x.com')['deposit']['status']=='refunded' and 'table' not in enq('cift@x.com'), (m0,j))
    st,j,_=ask('pia@x.com','table-6',2); st,j2,_=approve_pay(a,anon,'pia@x.com'); old=pay(j['url']); ok('a split left for one whole payment: paid later, it is refunded, not lost', order(old)['order']['status']=='refunded', order(old)['order'])
    a.req(T+'/shop','PUT',{'tableSplit':0}); ok('HQ can turn it off', ask('l@x.com','table-3',2)[0]==400)
finally: srv.terminate()
print(sum(R),'/',len(R)); sys.exit(0 if all(R) else 1)
