# People limits per table, the table's QR and who gave their details for it (python3 tests/table_guests.py).
import sys, os, json, threading, http.server
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
MAIL=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def do_POST(self): MAIL.append(json.loads(self.rfile.read(int(self.headers['content-length'])))); self.send_response(202); self.end_headers(); self.wfile.write(b'{"id":"m1"}')
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8993),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(RESEND_API_KEY='re', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8993/emails')
from harness import *
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    def event(title, venue):
        e=a.req('/api/hq/events','POST',{'title':title,'venue':venue,'city':'Istanbul','date':'2027-12-20','time':'22:00','visibility':'public','capacity':200,'ageLimit':'18+'})[1]['event']
        return a.req('/api/hq/events/'+e['id']+'/publish','POST',{})[1]['event']
    ev=event('Same old Mistakes','Indochine'); al=event('Alice Night','Alice'); E=ev['id']
    TG='/api/public/table-guests'; HG='/api/hq/table-guests/'+E; N='/api/hq/venue-links/notes'; PL='/api/hq/venue-links/plan'
    ask=lambda name,email,table,party,e=ev: g.req('/api/public/enquiries','POST',{'kind':'table','name':name,'email':email,'party':party,'area':'either','eventId':e['id'],'tableId':table},headers={'x-test-ip':email})
    enq=lambda em: next(x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['email']==em and x['kind']=='table')
    ph=[0]
    def me(name,email=None,**k):
        ph[0]+=1; f,l=name.split(' ',1); d={'firstName':f,'lastName':l,'phone':'+9053211100%02d'%ph[0],'gender':'female','consent':True}
        if email: d.update(email=email,birthDate='1995-03-04')
        d.update(k); return d
    put=lambda t,d,ip='1.1.1.1': g.req(TG,'POST',dict(d,t=t),headers={'x-test-ip':ip})
    get=lambda t: g.req(TG+'?t='+t)
    key=lambda u: u.split('t=')[1]
    rows=lambda: a.req('/api/hq/rsvps/'+E)[1]['rsvps']

    # ---------- limits ----------
    st,j,_=a.req(HG); lim={x['label']:x['max'] for x in j['seats']}
    ok('Indochine comes with limits: 15 tables, 110 people, room for 90 standing', j['on'] and len(lim)==15 and sum(lim.values())==110 and j['capacity']==200 and lim['Booth 4']==12, lim)
    ok('Alice has none, and nothing changes there', a.req('/api/hq/table-guests/'+al['id'])[1]['on'] is False and 'max' not in g.req('/api/public/table-plan?e='+al['id'])[1])
    st,j,_=g.req('/api/public/table-plan?e='+E); ok('the table page knows how many a table takes', j['max']['table-2']==4)
    st,j,_=ask('Big Party','big@x.com','table-2',5); ok('too many for the table: refused, table stays free', st==400 and j.get('max')==4 and g.req('/api/public/table-plan?e='+E)[1]['taken']==[], (st,j))
    ok('exactly as many as it takes', ask('Melis Senel','melis@x.com','table-2',4)[0]==200)
    q=enq('melis@x.com')
    st,j,_=a.req('/api/hq/enquiries/'+q['id']+'/confirm','POST',{'party':6,'dryRun':True}); ok('HQ cannot approve more either', st==409 and '4 kişilik' in j['error'], (st,j))
    ok('nor write a bigger party on the request', a.req('/api/hq/enquiries/'+q['id'],'PUT',{'party':9})[0]==409)
    seats={x['id']:x['max'] for x in a.req(HG)[1]['seats']}
    st,j,_=a.req(HG,'PUT',{'seats':dict(seats,**{'table-2':3})}); ok('a limit under a waiting party is refused by name', st==409 and 'Melis' in j['error'], (st,j))

    # ---------- the table is confirmed ----------
    MAIL.clear(); st,j,_=a.req('/api/hq/enquiries/'+q['id']+'/confirm','POST',{'party':4,'area':'standard'}); ok('confirmed', st==200 and j['confirmed'], (st,j))
    conf=[x for x in MAIL if 'table is confirmed' in x['subject']]; ok('the confirmation carries the way to the guest list', len(conf)==1 and '/table-guests?t=' in conf[0]['html'] and '/table-guests?t=' in conf[0]['text'])
    ok('the minimum spend is nowhere in it', 'minimum' not in conf[0]['html'].lower())
    T=a.req(HG)[1]['tables'][0]; host,join=key(T['url']),key(T['join'])
    ok('the holder is the first guest, with a pass of their own', T['max']==4 and T['count']==1 and T['people'][0]['host'] and any('entry pass' in x['subject'] for x in MAIL), T)
    st,j,_=get(host); ok('the holder sees names', j['host'] and j['people'][0]['name']=='Melis Senel' and j['pass'].startswith('/pass?t='))
    st,j,_=get(join); ok('the QR shows no names, no links', st==200 and not j['host'] and 'people' not in j and 'pass' not in j and 'Senel' not in json.dumps(j) and host not in json.dumps(j), j)
    st,p,h=g.req('/api/public/table-qr/'+join+'.png',raw=True); ok('the QR is a picture; the holder link has none', st==200 and h['content-type']=='image/png' and g.req('/api/public/table-qr/'+host+'.png')[0]==404)

    # ---------- people give their details ----------
    for miss in ('firstName','lastName','email','phone','gender','birthDate'):
        d=me('Ada Yılmaz','ada@x.com'); d[miss]=''; st,j,_=put(join,d,'2.2.2.2'); ok('details are required: '+miss, st==400, (st,j))
    ok('so is the privacy notice', put(join,me('Ada Yılmaz','ada@x.com',consent=False))[0]==400)
    ok('the age limit applies', put(join,me('Genç Biri','genc@x.com',birthDate='2012-01-01'))[0]==400 and get(join)[1]['table']['count']==1)
    MAIL.clear(); st,j,_=put(join,me('Ada Yılmaz','ada@x.com')); ok('through the QR: on the list, pass at once and by e-mail', st==200 and j['myPass'].startswith('/pass?t=') and j['table']['count']==2 and any(x['to'] in ('ada@x.com',['ada@x.com']) for x in MAIL), (st,j))
    ps=g.req('/api/public/pass?t='+key(j['myPass']))[1]['pass']; ok('the pass names the table, without the holder link', ps['name']=='Ada Yılmaz' and ps['table']=={'label':'Table 2'}, ps)
    st,j,_=put(join,me('Someone Else','ada@x.com')); ok('the same e-mail again: not counted twice, no pass handed out', st==200 and j['already'] and 'myPass' not in j and j['table']['count']==2, j)
    fr=me('Can Demir'); st,j,_=put(host,dict(fr,friend=True)); ok('the holder adds a friend with name, phone and gender', st==200 and j['table']['count']==3, (st,j))
    st,j,_=put(join,dict(me('Can Demir','can@x.com'),phone=fr['phone'])); ok('that friend then scans the QR: details completed, still one person', st==200 and j['table']['count']==3 and [r['email'] for r in rows() if r['name']=='Can Demir']==['can@x.com'], (st,j))
    ok('a friend cannot be added through the QR link with less', put(join,dict(me('Az Bilgi'),friend=True))[0]==400)

    # ---------- somebody already on the event's list ----------
    g.req('/api/public/rsvp','POST',{'slug':ev['slug'],'name':'Ece Liste','email':'ece@x.com','consent':True}); ece=next(r for r in rows() if r['email']=='ece@x.com')
    a.req('/api/hq/rsvps/'+E+'/'+ece['id']+'/decision','POST',{'decision':'approved'}); n=len(rows())
    # the last place, two people at the same moment
    out=[]; ths=[threading.Thread(target=lambda d,i: out.append(put(join,d,i)),args=x) for x in ((me('Son Bir','son1@x.com'),'3.3.3.1'),(me('Son İki','son2@x.com'),'3.3.3.2'),(me('Son Üç','son3@x.com'),'3.3.3.3'))]
    [t.start() for t in ths]; [t.join() for t in ths]
    ok('three people for the last place: never over the limit', get(join)[1]['table']['count']<=4 and sum(1 for x in out if x[0]==200)<=1 and all(x[0] in (200,409) for x in out), [(x[0],x[1].get('error')) for x in out])
    if get(join)[1]['table']['count']<4: put(join,me('Son Dört','son4@x.com'))
    st,j,_=put(join,me('Beşinci Kişi','bes@x.com')); ok('full is full, and nothing is left behind', st==409 and j['full'] and not any(r['email']=='bes@x.com' for r in rows()), (st,j))
    ok('for the holder too', put(host,dict(me('Altı Kişi'),friend=True))[0]==409)
    ppl=get(host)[1]['people']; last=[x for x in ppl if x['name'].startswith('Son')][0]
    st,j,_=put(join,{'action':'remove','id':last['id']}); ok('the QR link removes nobody', st==403)
    st,j,_=put(host,{'action':'remove','id':ppl[0]['id']}); ok('the holder stays', st==404)
    st,j,_=put(host,{'action':'remove','id':last['id']}); ok('the holder takes somebody off', st==200 and j['table']['count']==3)
    st,j,_=put(join,dict(me('Ece Liste','ece@x.com'))); ok('a guest of the event is tied to the table and keeps their pass', st==200 and 'myPass' not in j and j['table']['count']==4 and next(r for r in rows() if r['email']=='ece@x.com')['passToken']==next(r for r in rows() if r['id']==ece['id'])['passToken'], (st,j))
    d=a.req(N+'?event='+E)[1]; t=d['tables'][0]; ok('HQ: nobody is counted twice', t['people']==4 and t['signed']==4 and t['limit']==4 and d['counts']['expected']==4 and d['counts']['list']==0, d['counts'])

    # ---------- the door ----------
    dk=key(a.req('/api/hq/events/'+E+'/door-link','POST',{})[1]['event']['doorUrl'].replace('k=','t=')); D={'x-door':dk}
    l=g.req('/api/door/list',headers=D)[1]; tb=l['tables'][0]; ok('the door knows the table and who belongs to it', tb['label']=='Table 2' and tb['max']==4 and sum(1 for x in l['guests'] if x.get('tk')==tb['tk'])==4 and 'email' not in json.dumps(l), tb)
    for nm,k in (('QR',join),('holder link',host)):
        st,j,_=g.req('/api/door/checkin','POST',{'token':k},headers=D); ok('scanning the '+nm+' opens the table and checks nobody in', j['result']=='table' and j['table']['tk']==tb['tk'] and not any(x['checkedInAt'] for x in g.req('/api/door/list',headers=D)[1]['guests']), j)
    ok('HQ check-in reads it too', a.req('/api/hq/checkin','POST',{'eventId':E,'token':join})[1]['result']=='table' and a.req('/api/hq/checkin','POST',{'eventId':al['id'],'token':join})[1]['result']=='wrong-event')
    who=next(x for x in l['guests'] if x['name']=='Ada Yılmaz'); ok('one person of the table goes in', g.req('/api/door/checkin','POST',{'rsvpId':who['id']},headers=D)[1]['result']=='ok')
    d=a.req(N+'?event='+E)[1]; ok('1 of 4 inside, counted once', d['tables'][0]['in']==1 and d['counts']['in']==1, d['counts'])
    ok('somebody inside is not taken off', put(host,{'action':'remove','id':who['id']})[0]==409 and a.req(HG+'/'+tb['tk']+'/'+who['id'],'DELETE',{})[0]==409)

    # ---------- a table by hand, moves ----------
    k=a.req(N,'POST',{'event':E,'name':'Kerem Öztürk','people':8})[1]['table']['key']
    st,j,_=a.req(PL,'PUT',{'event':E,'table':'stand-1','add':{'type':'table','id':k}}); ok('8 people are not seated at a table for 4', st==409, (st,j))
    ok('they fit Table 1', a.req(PL,'PUT',{'event':E,'table':'table-1','add':{'type':'table','id':k}})[0]==200)
    T2=next(x for x in a.req(HG)[1]['tables'] if x['key']==k); j=get(key(T2['url']))[1]; ok('its holder gives their own details first', j['needHost'] and T2['count']==0)
    ok('then they are the host', put(key(T2['url']),me('Kerem Öztürk','kerem@x.com'))[1]['needHost'] is False)
    ok('one person, one table', put(key(T2['join']),me('Ada Yılmaz','ada@x.com'))[0]==409)

    # ---------- cancelled and back ----------
    tok=[r for r in rows() if r['name']=='Can Demir'][0]['passToken']
    a.req('/api/hq/enquiries/'+q['id']+'/cancel','POST',{}); ok('cancelled: links closed, passes made for the table gone, the event guest stays', get(host)[0]==404 and get(join)[0]==404 and g.req('/api/public/pass?t='+tok)[0]==404 and next(r for r in rows() if r['email']=='ece@x.com')['status']=='approved')
    ok('its QR says so at the door', g.req('/api/door/checkin','POST',{'token':join},headers=D)[1]['result']=='not-approved')
    a.req('/api/hq/enquiries/'+q['id']+'/restore','POST',{}); ok('taken back: everybody is there again', get(host)[1]['table']['count']==4 and g.req('/api/public/pass?t='+tok)[0]==200, get(host)[1].get('table'))
    st,j,_=a.req(HG+'/'+tb['tk']+'/'+next(x['id'] for x in get(host)[1]['people'] if x['name']=='Can Demir'),'DELETE',{}); ok('HQ takes somebody off: their pass ends', st==200 and g.req('/api/public/pass?t='+tok)[0]==404)

    # ---------- paid with the deposit ----------
    a.req('/api/hq/tickets/'+E+'/shop','PUT',{'tableDeposit':5000,'tablePay':'deposit'}); a.req('/api/hq/tickets/settings','PUT',{'provider':'test'})
    ask('Eytan Saul','eytan@x.com','booth-4',12); st,j,_=approve_pay(a,g,'eytan@x.com')
    if st==200 and j.get('url'):
        o=j['url'].split('=')[-1]; urllib.request.build_opener(urllib.request.ProxyHandler({})).open(urllib.request.Request(B+'/api/public/pay/test?o='+o,data=b'result=ok',method='POST',headers={'content-type':'application/x-www-form-urlencoded'})).read(); od=g.req('/api/public/order?t='+o)[1]
        ok('after the payment the page leads to the guest list, 1 of 12', od.get('order',{}).get('status')=='paid' and od.get('tableGuests','').startswith('/table-guests?t=') and get(key(od['tableGuests']))[1]['table']=={'label':'Booth 4','holder':'Eytan','max':12,'count':1}, (od.get('order',{}).get('status'),od.get('tableGuests')))
    else: ok('payment opens', False, (st,j))
    ok('an unknown link', get('nope')[0]==404)
finally:
    srv.terminate()
print(sum(R),'/',len(R)); print(open('/tmp/dev.err').read()[-1500:])
