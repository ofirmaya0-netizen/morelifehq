# Getir & kazan: promoter links on place requests, guests earning for their friends, counting at the door or at the sale,
# self-referral, the per-guest limit, payouts, the promoter panel, the pass and the order page (python3 tests/plus1.py)
import sys, os, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})

    # ---------- a guest-list night (RSVP) ----------
    st,j,_=a.req('/api/hq/events','POST',{'title':'Plus One','date':'2027-07-07','time':'22:00','venue':'Indochine','city':'Istanbul'}); eid=j['event']['id']
    a.req('/api/hq/events/'+eid,'PUT',{'invite':{'plusOnes':2}}); a.req('/api/hq/events/'+eid+'/publish','POST',{})
    slug=a.req('/api/hq/events/'+eid)[1]['event']['slug']; T='/api/hq/tickets/'+eid; EARN=T+'/earn'
    ok('earnings need a session', anon.req(EARN)[0]==401)
    st,j,_=a.req(EARN); ok('nothing set: guests earn nothing, the old rule (at the sale) stands', st==200 and j['settings']['guest']['on'] is False and j['settings']['basis']=='sale' and j['rows']==[] and j['currency']=='TRY', j)
    ok('guest earnings need an amount', a.req(EARN,'PUT',{'guest':{'on':True}})[0]==400)
    ok('guest share is bounded', a.req(EARN,'PUT',{'guest':{'on':True,'pct':80}})[0]==400)
    st,j,_=a.req(EARN,'PUT',{'guest':{'on':True,'fixed':50,'max':2}}); ok('guests earn 50 a friend, for at most 2 friends', st==200 and j['settings']['guest']=={'on':True,'pct':0,'fixed':50,'max':2}, j)
    st,j,_=a.req(T+'/promoters','POST',{'name':'Can PR','code':'can','pct':0,'fixed':100}); ok('a promoter on a night without tickets', st==201, j); ptok=j['promoter']['token']

    def rsvp(name, email, **kw):
        d={'slug':slug,'name':name,'email':email,'consent':True}; d.update(kw); return anon.req('/api/public/rsvp','POST',d)
    def rs(): return {r['email']:r for r in a.req('/api/hq/rsvps/'+eid)[1]['rsvps']}
    def approve(email): return a.req('/api/hq/rsvps/'+eid+'/'+rs()[email]['id']+'/decision','POST',{'decision':'approved'})[1]['rsvp']
    def checkin(r, undo=False): return a.req('/api/hq/checkin','POST',{'eventId':eid,'token':r['passToken'],'undo':undo})[1]
    def row(key): return {x['key']:x for x in a.req(EARN)[1]['rows']}.get(key)

    st,j,_=rsvp('Hakan Host','hakan@x.com',p='CAN',plus=1,guestNames=['Hilal Host'])
    ok('a request through the promoter link is the promoter’s', st==200 and rs()['hakan@x.com']['promoter']=='CAN', j)
    ok('an unknown promoter code is ignored', rsvp('Nur Kod','nur@x.com',p='ghost')[0]==200 and 'promoter' not in rs()['nur@x.com'])
    h1=approve('hakan@x.com')
    rsvp('Gizem Guest','gizem@x.com'); g1=approve('gizem@x.com')
    pas=anon.req('/api/public/pass?t='+g1['passToken'])[1]['pass']
    ok('the pass gives the guest her link and what it pays', pas['friendUrl']=='/events/'+slug+'?ref='+g1['refCode'] and pas['earn']['fixed']==50 and pas['earn']['in']==0 and pas['earn']['earned']==0, pas)
    ref=g1['refCode']
    for n,em in [('Fatma Friend','fatma@x.com'),('Fikret Friend','fikret@x.com'),('Ferda Friend','ferda@x.com'),('Fulya Friend','fulya@x.com')]: rsvp(n,em,ref=ref)
    rsvp('Gizem Again','gizem2@x.com',ref=ref,phone=g1['phone'])  # her own phone: herself
    rsvp('Pelin Both','pelin@x.com',ref=ref,p='CAN')                 # both links: the promoter's wins
    RS=rs(); ok('friends are tied to her request', all(RS[x]['referredBy']==g1['id'] for x in ['fatma@x.com','fikret@x.com','ferda@x.com','fulya@x.com']) and RS['pelin@x.com']['promoter']=='CAN', RS['fatma@x.com'].get('referredBy'))
    P={}
    for em in ['fatma@x.com','fikret@x.com','ferda@x.com','fulya@x.com','gizem2@x.com','pelin@x.com']: P[em]=approve(em)
    ok('approved but not in yet: brought, not earned', row('r-'+g1['id'])['people']==4 and row('r-'+g1['id'])['in']==0 and row('r-'+g1['id'])['earned']==0, row('r-'+g1['id']))
    for em in ['fatma@x.com','fikret@x.com','ferda@x.com','gizem2@x.com','pelin@x.com']: checkin(P[em])
    checkin(h1)
    g=row('r-'+g1['id']); ok('three friends in, paid for two (the limit), herself not counted', g['people']==4 and g['in']==3 and g['earned']==100 and g['kind']=='guest' and g['email']=='gizem@x.com', g)
    c=row('p-CAN'); ok('promoter: the host’s party of two and Pelin, 100 a person', c['people']==3 and c['in']==3 and c['earned']==300 and c['link']=='/events/'+slug+'?p=CAN', c)
    st,j,_=a.req(EARN); ok('totals add up', j['totals']=={'people':7,'in':6,'earned':400,'paid':0,'balance':400}, j['totals'])

    # ---------- payouts ----------
    gk='r-'+g1['id']
    st,j,_=a.req(EARN+'/payouts','POST',{'earner':gk,'amount':150}); ok('cannot pay more than is owed', st==409 and j['balance']==100, j)
    ok('a payout needs an amount', a.req(EARN+'/payouts','POST',{'earner':gk,'amount':0})[0]==400)
    ok('nobody unknown gets paid', a.req(EARN+'/payouts','POST',{'earner':'r-nope','amount':10})[0]==404)
    st,j,_=a.req(EARN+'/payouts','POST',{'earner':gk,'amount':60,'method':'bank','note':'IBAN ile'}); pid=j['payout']['id']
    ok('payout recorded', st==201 and j['payout']['amount']==60 and j['payout']['by'] and row(gk)['paid']==60 and row(gk)['balance']==40, j)
    pas=anon.req('/api/public/pass?t='+g1['passToken'])[1]['pass']['earn']; ok('the guest sees what came in and what was paid', pas['in']==3 and pas['earned']==100 and pas['paid']==60 and pas['balance']==40, pas)
    pr=anon.req('/api/public/promoter?t='+ptok)[1]; ok('promoter panel: people in, earned, link', pr['earn']['rsvpIn']==3 and pr['earn']['earned']==300 and pr['earn']['balance']==300 and pr['link']=='/events/'+slug+'?p=CAN' and pr['commission']==300, pr)
    checkin(P['pelin@x.com'], undo=True); ok('an undone entry is taken off at once', row('p-CAN')['earned']==200)
    ok('payout removed', a.req(EARN+'/payouts/'+pid,'DELETE')[0]==200 and row(gk)['paid']==0)
    csvt=a.req(T+'/earn.csv',raw=True)[1]; ok('CSV lists promoters and guests', 'Promoter' in csvt and 'Misafir' in csvt and 'Can PR' in csvt and 'Gizem Guest' in csvt, csvt[:200])
    txt=str(a.req('/api/hq/audit')[1]['entries']); ok('changes are in the record of actions', 'Getir & kazan ayarını düzenledi' in txt and 'Getir & kazan ödemesi girdi' in txt and 'Getir & kazan ödemesini sildi' in txt, txt[:300])
    a.req(EARN,'PUT',{'guest':{'on':False}}); ok('guest earnings off: only promoters remain', [x['kind'] for x in a.req(EARN)[1]['rows']]==['promoter'] and anon.req('/api/public/pass?t='+g1['passToken'])[1]['pass']['earn'] is None)

    # ---------- a ticketed night ----------
    st,j,_=a.req('/api/hq/events','POST',{'title':'Tickets Night','date':'2027-08-08','time':'22:00','venue':'Alice','city':'Istanbul'}); e2=j['event']['id']; a.req('/api/hq/events/'+e2+'/publish','POST',{})
    s2=a.req('/api/hq/events/'+e2)[1]['event']['slug']; T2='/api/hq/tickets/'+e2; E2=T2+'/earn'
    ga=a.req(T2+'/types','POST',{'name':'General','price':1000,'stock':50,'max':4})[1]['type']['id']
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test','feeMode':'buyer','feePct':10,'feeFixed':0}); a.req(T2+'/shop','PUT',{'enabled':True,'currency':'TRY'})
    a.req(T2+'/promoters','POST',{'name':'Deniz','code':'DNZ','pct':10,'fixed':0})
    a.req(E2,'PUT',{'basis':'checkin','guest':{'on':True,'pct':5,'fixed':0}})
    def form(path,data):
        r=urllib.request.Request(B+path,data=urllib.parse.urlencode(data).encode(),method='POST',headers={'content-type':'application/x-www-form-urlencoded'})
        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*a,**k): return None
        try: urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedir).open(r)
        except urllib.error.HTTPError: pass
    def buy(qty,name,email,**kw):
        d={'slug':s2,'items':[{'typeId':ga,'qty':qty}],'name':name,'email':email,'terms':True}; d.update(kw)
        st,j,_=anon.req('/api/public/checkout','POST',d); tok=j['url'].split('=')[-1]; form('/api/public/pay/test?o='+tok,{'result':'ok'}); return tok
    order=lambda tok: anon.req('/api/public/order?t='+tok)[1]
    def tin(tok, i=0): return a.req('/api/hq/checkin','POST',{'eventId':e2,'token':order(tok)['tickets'][i]['url'].split('t=')[-1]})[1]
    def row2(key): return {x['key']:x for x in a.req(E2)[1]['rows']}.get(key)
    ada=buy(2,'Ada Yılmaz','ada@x.com',promo='dnz')
    o1=order(ada); ok('bought through the promoter link', o1['order']['status']=='paid')
    ok('counted at the door: nothing earned before anyone is in', row2('p-DNZ')['people']==2 and row2('p-DNZ')['earned']==0, row2('p-DNZ'))
    tin(ada); ok('one ticket in: 10% of its price', row2('p-DNZ')['in']==1 and row2('p-DNZ')['earned']==100, row2('p-DNZ'))
    ord_id=[o for o in a.req(T2+'/orders')[1]['orders'] if o['no']==o1['order']['no']][0]
    ada_key='o-'+ord_id['id']; fr=o1['friends']['url']; aref=fr.split('ref=')[-1]
    ok('the order page offers the buyer’s link and what it pays', o1['friends']['earn']['pct']==5 and o1['friends']['earn']['earned']==0 and '?ref=' in fr, o1['friends'])
    bora=buy(1,'Bora Ak','bora@x.com',ref=aref)
    buy(1,'Ada Yılmaz','ada@x.com',ref=aref)   # herself again: no credit
    ok('a friend’s ticket before the door earns nothing yet', row2(ada_key)['people']==1 and row2(ada_key)['earned']==0, row2(ada_key))
    tin(bora); ok('the friend is in: 5% of the ticket', row2(ada_key)['in']==1 and row2(ada_key)['earned']==50, row2(ada_key))
    ok('the order page shows it', order(ada)['friends']['earn']['earned']==50)
    a.req(E2,'PUT',{'basis':'sale'})
    ok('counted at the sale: every paid ticket counts', row2('p-DNZ')['earned']==200 and row2(ada_key)['earned']==50, (row2('p-DNZ'),row2(ada_key)))
    pr=[x for x in a.req(T2)[1]['promoters'] if x['code']=='DNZ'][0]; ok('the ticket tab shows the same promoter figures', pr['commission']==200 and pr['tickets']==2, pr)
    bo=[o for o in a.req(T2+'/orders')[1]['orders'] if o['buyer']['email']=='bora@x.com'][0]
    a.req(T2+'/orders/'+bo['id']+'/refund','POST',{'notify':False}); ok('a refunded friend is taken off', row2(ada_key) is None or row2(ada_key)['earned']==0, row2(ada_key))
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
