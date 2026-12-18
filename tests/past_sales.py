# Past ticket sales: tickets an event sold before HQ sold them (Weeztix, another platform), entered by hand
# under Biletler → Geçmiş satış; read into Kâr/Zarar and the events list, never shown on the site (python3 tests/past_sales.py)
import sys, os, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    e=a.req('/api/hq/events','POST',{'title':'Solèy by Francis Mercier','date':'2025-08-02','time':'17:00','venue':'Before Sunset','city':'Çeşme'})[1]['event']; eid=e['id']
    a.req('/api/hq/events/'+eid+'/publish','POST',{}); slug=a.req('/api/hq/events/'+eid)[1]['event']['slug']
    P='/api/hq/pastsales/'+eid

    # ---------- empty ----------
    st,j,_=a.req(P); ok('empty record reads', st==200 and j['summary'] is None and j['lines']==[] and j['currency']=='TRY', j)
    ok('unknown event is a 404', a.req('/api/hq/pastsales/nope')[0]==404)

    # ---------- one line, checked ----------
    ok('line needs a ticket type', a.req(P+'/lines','POST',{'price':1750,'qty':95})[0]==400)
    ok('line needs a price (0 for free)', a.req(P+'/lines','POST',{'name':'Early Bird','qty':95})[0]==400)
    ok('quantity must be a whole number of at least 1', [a.req(P+'/lines','POST',{'name':'EB','price':1,'qty':q})[0] for q in (0,'2,5','x')]==[400,400,400])
    ok('first sale cannot come after the last', a.req(P+'/lines','POST',{'name':'EB','price':1,'qty':1,'first':'2025-07-10','last':'2025-07-01'})[0]==400)
    ok('a broken date is refused', a.req(P+'/lines','POST',{'name':'EB','price':1,'qty':1,'first':'2025-02-30'})[0]==400)
    st,j,_=a.req(P+'/lines','POST',{'name':'Early Bird','price':'1.750','qty':95,'first':'22.05.2026','last':'2026-06-01'})
    ln=j.get('added',[{}])[0]
    ok('line saved; Turkish number and date formats are read', st==201 and ln['price']==1750 and ln['qty']==95 and ln['first']=='2026-05-22' and ln['last']=='2026-06-01', j)

    # ---------- many lines pasted at once: all or nothing ----------
    bad=[{'name':'1st Phase','price':'2.000','qty':'93'},{'name':'2nd Phase','price':'iki','qty':'12'}]
    st,j,_=a.req(P+'/lines','POST',{'lines':bad}); ok('a bad row stops the whole paste and is named', st==400 and j.get('row')==2 and '2. satır' in j['error'], j)
    ok('nothing from the refused paste was kept', len(a.req(P)[1]['lines'])==1)
    rows=[{'name':'1st Phase','price':'2.000','qty':'93'},{'name':'2nd Phase','price':'2.250,00 ₺','qty':'12'},{'name':'Final Phase','price':'2500','qty':'811','note':'841 stok'},{'name':'Final Phase (davetiye)','price':'0','qty':'24'}]
    st,j,_=a.req(P+'/lines','POST',{'lines':rows,'source':'Bilet platformu','currency':'TRY'})
    s=j['sales']['summary']
    ok('paste adds every row', st==201 and len(j['added'])==4 and len(j['sales']['lines'])==5, j)
    ok('totals: tickets, paid, free and revenue', s['tickets']==1035 and s['paid']==1011 and s['free']==24 and s['revenue']==2406750, s)
    ok('price range and average leave free tickets out', s['min']==1750 and s['max']==2500 and abs(s['avg']-2380.56)<0.01, s)
    ok('the first paste sets the source', j['sales']['source']=='Bilet platformu')
    ok('a line limit protects the record', a.req(P+'/lines','POST',{'lines':[{'name':'x','price':1,'qty':1}]*116})[0]==400)

    # ---------- settings: source, currency, the platform's cut ----------
    ok('fee must be a number', a.req(P,'PUT',{'fee':'yüzde beş'})[0]==400)
    ok('currency must be known', a.req(P,'PUT',{'currency':'XYZ'})[0]==400)
    st,j,_=a.req(P,'PUT',{'source':'Before platformu','fee':'132.371,25','note':'Ekran görüntülerinden'})
    s=j['sales']['summary']; ok('platform cut and net', st==200 and s['fee']==132371.25 and s['net']==2274378.75 and j['sales']['note']=='Ekran görüntülerinden', s)

    # ---------- edit and remove one line ----------
    lid=a.req(P)[1]['lines'][0]['id']
    st,j,_=a.req(P+'/lines/'+lid,'PUT',{'qty':'96'}); ok('line edited, totals follow', st==200 and j['line']['qty']==96 and j['sales']['summary']['tickets']==1036, j)
    ok('an edit is checked too', a.req(P+'/lines/'+lid,'PUT',{'price':'-5'})[0]==400)
    a.req(P+'/lines/'+lid,'PUT',{'qty':95})
    extra=a.req(P+'/lines','POST',{'name':'Silinecek','price':10,'qty':1})[1]['added'][0]['id']
    st,j,_=a.req(P+'/lines/'+extra,'DELETE',{}); ok('line removed', st==200 and j['removed']['name']=='Silinecek' and j['sales']['summary']['tickets']==1035, j)
    ok('removed line is gone', a.req(P+'/lines/'+extra,'DELETE',{})[0]==404)

    # ---------- Kâr/Zarar reads it ----------
    st,p,_=a.req('/api/hq/pnl/'+eid)
    inc=[r for r in p['rows'] if r.get('auto')=='past']; fee=[r for r in p['rows'] if r.get('auto')=='pastFee']
    ok('P&L: past ticket income is an automatic line', st==200 and len(inc)==1 and inc[0]['amount']==2406750 and inc[0]['kind']=='income' and inc[0]['settled'], p['rows'])
    ok('P&L: the platform cut is an automatic expense', len(fee)==1 and fee[0]['amount']==132371.25 and fee[0]['kind']=='expense', fee)
    ok('P&L: totals and per-ticket figures include it', p['totals']['income']==2406750 and p['totals']['expense']==132371.25 and p['currency']=='TRY' and p['perTicket']['tickets']==1011 and p['perTicket']['breakEven']==56, (p['totals'], p['perTicket']))

    # ---------- events list ----------
    ev=[x for x in a.req('/api/hq/events')[1]['events'] if x['id']==eid][0]
    ok('events list carries the past sales for the people who see money', ev.get('pastSales')=={'tickets':1035,'paid':1011,'free':24,'revenue':2406750,'currency':'TRY','source':'Before platformu'}, ev.get('pastSales'))

    # ---------- the record of actions ----------
    aud=a.req('/api/hq/audit')[1]; txt=str(aud)
    ok('changes are in the record of actions', 'Geçmiş satış ekledi' in txt and 'Geçmiş satış satırını sildi' in txt and 'Geçmiş satış bilgisini düzenledi' in txt, txt[:300])

    # ---------- never on the site ----------
    op=urllib.request.build_opener(urllib.request.ProxyHandler({}))
    page=op.open(B+'/events/'+slug).read().decode()
    ok('event page shows none of it', '2406750' not in page and '2.406.750' not in page and 'Geçmiş satış' not in page and 'Before platformu' not in page)
    pub=anon.req('/api/public/events?scope=all')[1]; ok('public event list shows none of it', 'pastSales' not in str(pub) and '2406750' not in str(pub))
    ok('signed-out callers are refused', anon.req(P)[0]==401)

    # ---------- who may see it ----------
    def member(name, email, role, events=None):
        d={'name':name,'email':email,'role':role}
        if events is not None: d['events']=events
        st,j,_=a.req('/api/hq/team','POST',d); assert st==201, j
        tok=j['setupUrl'].split('kur=')[1]; c=C(); st2,r,_=c.req('/api/hq/setup','POST',{'t':tok,'password':'uzun-bir-sifre-'+role}); assert st2==200, r
        return c
    vw=member('İzleyici','vw@x.com','viewer'); rs=member('Rsvp','rs@x.com','rsvp'); mg=member('Yönetici','mg@x.com','manager'); sc=member('Kısıtlı','sc@x.com','manager',[eid])
    ok('viewer does not see past sales (money)', vw.req(P)[0]==403 and 'pastSales' not in str(vw.req('/api/hq/events')[1]))
    ok('rsvp role cannot reach it', rs.req(P)[0]==403)
    ok('a manager limited to some events cannot reach it, like Kâr/Zarar', sc.req(P)[0]==403 and sc.req('/api/hq/pnl/'+eid)[0]==403)
    ok('manager reads and edits', mg.req(P)[0]==200 and mg.req(P,'PUT',{'note':'Yönetici notu'})[0]==200)
    ok('viewer cannot change it', vw.req(P,'PUT',{'note':'x'})[0]==403)

    # ---------- remove everything ----------
    st,j,_=a.req(P,'DELETE',{}); ok('whole record removed', st==200 and j['removedAll']==5, j)
    ok('then it reads empty and P&L drops it', a.req(P)[1]['summary'] is None and not [r for r in a.req('/api/hq/pnl/'+eid)[1]['rows'] if str(r.get('auto','')).startswith('past')])
    ok('removing again is a 404', a.req(P,'DELETE',{})[0]==404)
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
