# Bottles ahead: a table's own link to choose its bottles before the night, the minimum per area, the WhatsApp message,
# what HQ and the venue see (python3 tests/bottles.py).
import sys, os, json, threading, http.server, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
WA=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def _out(self,code,obj): self.send_response(code); self.end_headers(); self.wfile.write(json.dumps(obj).encode())
    def do_GET(self): self._out(200,{'results':[{'id':'ch-wa','platformId':'whatsapp','name':'WhatsApp: +44','status':'active'}]})
    def do_POST(self):
        WA.append(json.loads(self.rfile.read(int(self.headers['content-length'])))); self._out(202,{'id':'m%d'%len(WA),'status':'accepted'})
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8996),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(BIRD_ACCESS_KEY='bk', BIRD_WORKSPACE_ID='ws1', BIRD_API_URL='http://127.0.0.1:8996')
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    def event(title, venue, date, time='23:00'):
        e=a.req('/api/hq/events','POST',{'title':title,'venue':venue,'city':'Istanbul','date':date,'time':time,'visibility':'private'})[1]['event']
        return a.req('/api/hq/events/'+e['id']+'/publish','POST',{})[1]['event']
    ev=event('Alice Night','Alice Club','2027-06-16'); B='/api/hq/bottles/'+ev['id']
    def table(e, name, area, phone=None, label=''):
        d={'event':e['id'],'name':name,'people':6,'area':area,'label':label}
        if phone: d['phone']=phone
        return a.req('/api/hq/venue-links/notes','POST',d)[1]['table']['key']
    kb=table(ev,'Deniz Arslan','backstage','0532 111 22 33','B1'); kd=table(ev,'Ece Kaya','standard','+90 533 444 55 66','T4'); kn=table(ev,'Telefonsuz Masa','standard')

    st,j,_=a.req('/api/hq/venue-links/notes','PUT',{'event':ev['id'],'key':kn,'phone':'0535 000 11 22'}); t0=[t for t in a.req('/api/hq/venue-links/notes?event='+ev['id'])[1]['tables'] if t['key']==kn][0]
    ok('a number alone can be set on a hand-added table; nothing else changes', st==200 and t0['phone']=='0535 000 11 22' and t0['name']=='Telefonsuz Masa' and t0['people']==6 and t0['area']=='standard', t0)
    a.req('/api/hq/venue-links/notes','PUT',{'event':ev['id'],'key':kn,'phone':''}); ok('and cleared again', 'phone' not in [t for t in a.req('/api/hq/venue-links/notes?event='+ev['id'])[1]['tables'] if t['key']==kn][0])
    # ---------- settings and menu ----------
    ok('anon cannot read bottles', anon.req(B)[0]==401)
    st,j,_=a.req(B); rows={r['key']:r for r in j['tables']}
    ok('defaults: off, a minimum spend of 100,000 backstage and 50,000 elsewhere, 24 hours', st==200 and j['settings']['on'] is False and j['settings']['unit']=='spend' and j['settings']['min']=={'backstage':100000,'standard':50000} and j['settings']['lockHours']==24 and j['settings']['items']==[], j['settings'])
    ok('each table gets its area’s spend', rows[kb]['min']==100000 and rows[kb]['minText']=='₺100,000' and rows[kd]['min']==50000, rows[kb])
    st,j,_=a.req(B,'PUT',{'unit':'bottles'}); rows={r['key']:r for r in j['tables']}
    ok('counting bottles instead: every minimum starts over at that unit’s defaults', st==200 and j['settings']['unit']=='bottles' and j['settings']['min']=={'backstage':5,'standard':2} and j['settings']['planMins']=={'sedir-son':4,'sedir-1':4,'konsol':3}, j['settings'])
    ok('each table gets its area’s minimum; no links while off', rows[kb]['min']==5 and rows[kb]['zone']=='backstage' and rows[kd]['min']==2 and rows[kd]['zone']=='standard' and rows[kn]['min']==2 and all(r['url']=='' for r in j['tables']), rows)
    ok('phones are read in international form; a table without one has none', rows[kb]['phone']=='+905321112233' and rows[kd]['phone']=='+905334445566' and rows[kn]['phone']=='', rows)
    ok('the venue’s ready-made menu is offered', j['preset'] and j['preset']['count']==72 and 'Alice' in j['preset']['name'], j['preset'])
    ok('cannot open without a menu', a.req(B,'PUT',{'on':True})[0]==400)
    st,j,_=a.req(B+'/preset','POST',{}); items=j['settings']['items']; by={i['name']:i for i in items}
    ok('preset loaded: 72 bottles with prices, mixers, TRY', st==200 and len(items)==72 and by['Belvedere']['price']==22000 and by['Don Julio 1942']['price']==76000 and by['Moët & Chandon']['price']==14750 and by['Belvedere']['cat']=='Vodka' and j['settings']['currency']=='TRY' and 'Tonic' in j['settings']['mixers'], (st,len(items)))
    ok('only hard liquor counts: champagne and liqueurs are extras', by['Moët & Chandon'].get('extra') is True and by['Jägermeister'].get('extra') is True and 'extra' not in by['Belvedere'] and 'extra' not in by['Macallan 12'] and 'extra' not in by['Zacapa'] and sum(1 for i in items if i.get('extra'))==14, [i['name'] for i in items if i.get('extra')])
    ok('the plan’s own minimums come with it: Sedir Son and Sedir 1 at 4, Konsol at 3', j['settings']['planMins']=={'sedir-son':4,'sedir-1':4,'konsol':3} and {t['id']:t['min'] for t in j['planTables']}['sedir-1']==4 and {t['id']:t['min'] for t in j['planTables']}['sedir-2'] is None, j['settings']['planMins'])
    ok('no preset for another venue', a.req('/api/hq/bottles/'+event('Other','Somewhere','2027-06-20')['id']+'/preset','POST',{})[0]==404)
    st,j,_=a.req(B,'PUT',{'on':True}); rows={r['key']:r for r in j['tables']}; tb=rows[kb]['url'].split('t=')[1]; td=rows[kd]['url'].split('t=')[1]
    ok('opened: every table has its own link', st==200 and j['settings']['on'] and len({r['url'] for r in j['tables']})==3 and all(r['url'].startswith('/bottles?t=') for r in j['tables']), j['tables'])
    ok('links are stable', {r['key']:r['url'] for r in a.req(B)[1]['tables']}=={r['key']:r['url'] for r in j['tables']})

    # ---------- the guest's page ----------
    st,h,_=anon.req('/bottles?t='+tb,raw=True); ok('page is served', st==200 and 'api/public/bottles' in h)
    ok('robots keeps it out of search', 'Disallow: /bottles' in anon.req('/robots.txt',raw=True)[1])
    ok('a wrong key opens nothing', anon.req('/api/public/bottles?t=nope')[0]==404 and anon.req('/api/public/bottles')[0]==404)
    P='/api/public/bottles'
    st,j,_=anon.req(P+'?t='+tb); ids={i['name']:i['id'] for i in j['items']}
    ok('guest sees event, first name, area, minimum, menu with prices', st==200 and j['event']['title']=='Alice Night' and j['table']=={'name':'Deniz','label':'B1','zone':'backstage','people':6} and j['min']==5 and j['open'] and not j['locked'] and len(j['items'])==72 and j['items'][0]['price']>0 and j['order'] is None and j['until'], j['table'])
    raw=anon.req(P+'?t='+tb,raw=True)[1]; ok('no phone, surname or other table leaves the server', '532' not in raw and 'Arslan' not in raw and 'Ece' not in raw and td not in raw)
    ok('dancefloor table starts at 2', anon.req(P+'?t='+td)[1]['min']==2)
    st,j,_=anon.req(P,'POST',{'t':tb,'items':[{'id':ids['Belvedere'],'qty':2},{'id':ids['Don Julio 1942'],'qty':2}]}); ok('below the minimum: refused, says how many more', st==400 and '5 bottles' in j['error'] and '1 more' in j['error'], j)
    st,j,_=anon.req(P,'POST',{'t':tb,'items':[{'id':ids['Belvedere'],'qty':2},{'id':ids['Don Julio 1942'],'qty':2},{'id':ids['Moët & Chandon'],'qty':3}]}); ok('champagne does not fill the minimum', st==400 and '1 more' in j['error'] and 'champagne' in j['error'], j)
    ok('an unknown bottle is refused', anon.req(P,'POST',{'t':tb,'items':[{'id':'nope','qty':4}]})[0]==400)
    st,j,_=anon.req(P,'POST',{'t':tb,'items':[{'id':ids['Belvedere'],'qty':2},{'id':ids['Don Julio 1942'],'qty':3},{'id':ids['Moët & Chandon'],'qty':1},{'id':ids['Tito’s'],'qty':0}],'mixers':['Tonic','Not A Mixer'],'note':'Birthday, candle please'})
    ok('at the minimum: saved with total, champagne on top, only mixers of the menu', st==200 and j['saved'] and j['order']['bottles']==6 and j['order']['counted']==5 and j['order']['total']==2*22000+3*76000+14750 and j['order']['mixers']==['Tonic'] and [i['qty'] for i in j['order']['items']]==[2,3,1], j.get('order'))
    st,j,_=anon.req(P,'POST',{'t':tb,'items':[{'id':ids['Belvedere'],'qty':3},{'id':ids['Don Julio 1942'],'qty':2}],'mixers':['Soda'],'note':'Birthday, candle please'}); ok('the guest can change the choice', st==200 and j['order']['bottles']==5 and j['order']['counted']==5 and j['order']['mixers']==['Soda'], j.get('order'))
    ok('reading again gives the saved choice', anon.req(P+'?t='+tb)[1]['order']['bottles']==5)

    # ---------- HQ and the venue ----------
    st,j,_=a.req(B); rows={r['key']:r for r in j['tables']}; T=j['totals']
    ok('HQ: the choice with who made it; totals and what to prepare', rows[kb]['order']['bottles']==5 and rows[kb]['order']['by']=='guest' and rows[kb]['order']['note']=='Birthday, candle please' and rows[kd]['order'] is None and T['chosen']==1 and T['waiting']==2 and T['bottles']==5 and T['total']==3*22000+2*76000 and {p['name']:p['qty'] for p in T['prep']}=={'Belvedere':3,'Don Julio 1942':2} and T['mixers']==[{'name':'Soda','tables':1}], T)
    key=a.req('/api/hq/venue-links','POST',{'venue':'Alice Club'})[1]['link']['url'].split('k=')[1]; V='/api/public/venue?k='+key
    j=anon.req(V)[1]; vt={t['name']:t for t in j['event']['tables']}
    ok('venue: the table’s bottles and the night added up', vt['Deniz Arslan']['bottles']==[{'name':'Belvedere','qty':3},{'name':'Don Julio 1942','qty':2}] and vt['Deniz Arslan']['mixers']==['Soda'] and 'bottles' not in vt['Ece Kaya'] and j['event']['prep']==[{'name':'Belvedere','qty':3},{'name':'Don Julio 1942','qty':2}], vt['Deniz Arslan'])
    raw=anon.req(V,raw=True)[1]; ok('venue never gets the guest’s note, a price, a phone or a link key', 'candle' not in raw and '22000' not in raw and '532' not in raw and tb not in raw and 'token' not in raw)
    ok('HQ table list carries the bottles too', [t for t in a.req('/api/hq/venue-links/notes?event='+ev['id'])[1]['tables'] if t['key']==kb][0]['bottles'][0]=={'name':'Belvedere','qty':3})

    # ---------- the WhatsApp message ----------
    st,j,_=a.req(B+'/send','POST',{'all':'new'}); ok('no template: nothing sent', st==409 and 'şablon' in j['error'].lower() and not WA, (st,j))
    ok('HQ says why it cannot send', a.req(B)[1]['wa']['ready'] is False and 'şablon' in a.req(B)[1]['wa']['why'].lower())
    st,j,_=a.req('/api/hq/whatsapp/settings','PUT',{'bottles':{'projectId':'aaaaaaaa-2222-3333-4444-555555555555','version':'bbbbbbbb-7777-8888-9999-000000000000'}}); ok('bottle template saved; other templates kept', j['settings']['bottles']['projectId'].startswith('aaaa') and 'pass' in j['settings'] and 'tableOk' in j['settings'], j)
    st,j,_=a.req(B+'/send','POST',{'all':'new','dryRun':True}); ok('preview: only tables that have not chosen and have a phone; the rest named', st==200 and [x['key'] for x in j['to']]==[kd] and [x['key'] for x in j['skipped']]==[kn] and 'Hi Ece' in j['text'] and 'getting a table for Alice Night was the hard part' in j['text'] and 'from the link below, minimum 2,' in j['text'] and not WA, j)
    st,j,_=a.req(B+'/send','POST',{'all':'new'}); prm={x['key']:x['value'] for x in WA[-1]['template']['parameters']} if WA else {}
    ok('sent: bottle template, +90 number, name / event / min / the table’s own key', st==200 and j['sent']==1 and j['failed']==0 and len(WA)==1 and WA[-1]['template']['projectId'].startswith('aaaa') and WA[-1]['receiver']['contacts'][0]['identifierValue']=='+905334445566' and prm=={'name':'Ece','event':'Alice Night','min':'2','token':td}, (st,prm))
    ok('the row remembers it', {r['key']:r for r in j['tables']}[kd]['wa']['status']=='sent')
    st,j,_=a.req(B+'/send','POST',{'all':'new'}); ok('nobody gets the first message twice', st==200 and j['sent']==0 and len(WA)==1, j.get('sent'))
    st,j,_=a.req(B+'/send','POST',{'all':'remind'}); ok('a reminder goes to who got it and has not chosen', st==200 and j['sent']==1 and len(WA)==2 and {r['key']:r for r in j['tables']}[kd]['wa']['n']==2, j.get('sent'))
    st,j,_=a.req(B+'/send','POST',{'keys':[kn]}); ok('a table without a phone is skipped, not sent', st==200 and j['sent']==0 and j['skipped'][0]['key']==kn and len(WA)==2, j.get('skipped'))
    st,j,_=a.req(B+'/send','POST',{'keys':[kb]}); ok('one table by hand, with its own minimum', st==200 and j['sent']==1 and {x['key']:x['value'] for x in WA[-1]['template']['parameters']}['min']=='5', j.get('sent'))

    # ---------- the team's own changes ----------
    st,j,_=a.req(B+'/tables/'+kd,'PUT',{'min':1}); r=[x for x in j['tables'] if x['key']==kd][0]; ok('a table’s own minimum', st==200 and r['min']==1 and r['minOwn'] and anon.req(P+'?t='+td)[1]['min']==1, r)
    st,j,_=a.req(B+'/tables/'+kd,'PUT',{'min':''}); ok('and back to the area’s', [x for x in j['tables'] if x['key']==kd][0]['min']==2 and 'minOwn' not in [x for x in j['tables'] if x['key']==kd][0])
    st,j,_=a.req(B+'/orders/'+kn,'PUT',{'items':[{'id':ids['Jameson'],'qty':1}],'note':'phoned in'}); r=[x for x in j['tables'] if x['key']==kn][0]
    ok('HQ writes a choice; below the minimum it is kept and flagged', st==200 and r['order']['bottles']==1 and r['order']['note']=='phoned in' and r.get('under') is True and r['order']['by']!='guest', (st,r))
    st,j,_=a.req(B+'/orders/'+kn,'DELETE',{}); ok('HQ clears it', st==200 and [x for x in j['tables'] if x['key']==kn][0]['order'] is None and a.req(B+'/orders/'+kn,'DELETE',{})[0]==404)
    st,c,hd=a.req(B+'/tables.csv',raw=True); ok('the whole table list downloads: table, name, people, area, minimum, phone, choice', st==200 and 'text/csv' in hd.get('content-type','') and 'attachment' in hd.get('content-disposition','') and 'Masa,İsim,Kişi,Alan,Minimum şişe,Telefon' in c and "B1,Deniz Arslan,6,Backstage,5,'+905321112233" in c and 'Telefonsuz Masa' in c and 'Belvedere' in c and '3 masa' in c, c[:400])
    ok('anon cannot download it', anon.req(B+'/tables.csv')[0]==401)
    st,c,hd=a.req(B+'/prep.csv',raw=True); ok('the list downloads', st==200 and 'Belvedere' in c and 'Deniz Arslan' in c and 'Seçim yok' in c and 'text/csv' in hd.get('content-type',''), st)

    # ---------- a table of the plan with its own minimum ----------
    st,j,_=a.req('/api/hq/venue-links/plan','PUT',{'event':ev['id'],'table':'sedir-1','add':{'type':'table','id':kd}}); ok('seated at Sedir 1', st==200, (st,j))
    r=[x for x in a.req(B)[1]['tables'] if x['key']==kd][0]; ok('a reservation at Sedir 1 starts at 4', r['min']==4 and r.get('minPlan') is True and anon.req(P+'?t='+td)[1]['min']==4, r)
    a.req('/api/hq/venue-links/plan','PUT',{'event':ev['id'],'table':'konsol','add':{'type':'table','id':kd}}); ok('moved to Konsol: 3', [x for x in a.req(B)[1]['tables'] if x['key']==kd][0]['min']==3)
    a.req('/api/hq/venue-links/plan','PUT',{'event':ev['id'],'table':'sedir-3','add':{'type':'table','id':kd}}); ok('another sedir keeps the area’s 2', [x for x in a.req(B)[1]['tables'] if x['key']==kd][0]['min']==2)
    st,j,_=a.req(B,'PUT',{'planMins':{'sedir-3':6,'sedir-1':'','nope':9}}); ok('plan minimums are edited in HQ; empty goes back to the area, unknown tables are dropped', j['settings']['planMins']=={'sedir-3':6} and [x for x in j['tables'] if x['key']==kd][0]['min']==6, j['settings']['planMins'])
    a.req('/api/hq/venue-links/plan','PUT',{'event':ev['id'],'table':'paris-2','add':{'type':'table','id':kd}}); r=[x for x in a.req(B)[1]['tables'] if x['key']==kd][0]; pt={t['id']:t for t in a.req(B)[1]['planTables']}
    ok('Paris and Back tables are backstage: a normal reservation seated there starts at 5', r['zone']=='backstage' and r['min']==5 and anon.req(P+'?t='+td)[1]['table']['zone']=='backstage' and pt['paris'].get('back') and pt['back-3'].get('back') and not pt['paris-yan'].get('back') and not pt['sedir-1'].get('back'), r)
    st,j,_=a.req(B,'PUT',{'planBack':['back-1','nope']}); ok('which plan tables are backstage is edited in HQ', j['settings']['planBack']==['back-1'] and [x for x in j['tables'] if x['key']==kd][0]['zone']=='standard', j['settings'].get('planBack'))
    a.req(B,'PUT',{'planBack':['back-1','back-2','back-3','back-4','back-5','paris','paris-2']}); a.req('/api/hq/venue-links/plan','PUT',{'event':ev['id'],'table':'sedir-3','add':{'type':'table','id':kd}})
    st,j,_=a.req(B+'/tables/'+kd,'PUT',{'min':1}); ok('a reservation’s own minimum wins over the plan table’s', [x for x in j['tables'] if x['key']==kd][0]['min']==1); a.req(B+'/tables/'+kd,'PUT',{'min':''})
    a.req('/api/hq/venue-links/plan','PUT',{'event':ev['id'],'table':'sedir-3','remove':{'type':'table','id':kd}}); a.req(B,'PUT',{'planMins':{'sedir-son':4,'sedir-1':4,'konsol':3}})

    # ---------- menu changes, prices hidden, lock ----------
    items=a.req(B)[1]['settings']['items']
    for i in items:
        if i['name']=='Belvedere': i['off']=True
    st,j,_=a.req(B,'PUT',{'items':items,'showPrices':False}); g=anon.req(P+'?t='+tb)[1]
    ok('a bottle marked out of stock leaves the menu but stays in the choice; prices hidden', st==200 and len(g['items'])==71 and 'Belvedere' not in [i['name'] for i in g['items']] and 'price' not in g['items'][0] and g['order']['items'][0]['name']=='Belvedere' and 'total' not in g['order'] and 'price' not in g['order']['items'][0], g['order'])
    st,j,_=anon.req(P,'POST',{'t':tb,'items':[{'id':ids['Belvedere'],'qty':3},{'id':ids['Jameson'],'qty':2}]}); ok('the guest keeps the bottle they already had', st==200 and j['order']['bottles']==5, (st,j))
    ok('a new table cannot pick it', anon.req(P,'POST',{'t':td,'items':[{'id':ids['Belvedere'],'qty':2}]})[0]==400)
    ok('menu rows keep their ids when saved again', {i['id'] for i in a.req(B)[1]['settings']['items']}=={i['id'] for i in items})
    a.req(B,'PUT',{'on':False}); st,j,_=anon.req(P,'POST',{'t':td,'items':[{'id':ids['Jameson'],'qty':2}]}); ok('switched off: link opens, nothing can be chosen', st==409 and anon.req(P+'?t='+td)[1]['open'] is False, (st,j))
    today=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3)).strftime('%Y-%m-%d'); e2=event('Tonight','Alice Club',today,'00:00'); B2='/api/hq/bottles/'+e2['id']; k2=table(e2,'Geç Kalan','standard','+90 533 000 00 01')
    a.req(B2+'/preset','POST',{}); j=a.req(B2,'PUT',{'on':True,'min':{'backstage':6,'standard':3},'lockHours':12})[1]; t2=j['tables'][0]['url'].split('t=')[1]
    ok('an event’s own minimums', j['settings']['min']=={'backstage':6,'standard':3} and j['tables'][0]['min']==3 and a.req(B)[1]['settings']['min']=={'backstage':5,'standard':2})
    g=anon.req(P+'?t='+t2)[1]; i2=g['items'][0]['id']
    ok('past the lock: the guest cannot choose', j['locked'] and g['locked'] and anon.req(P,'POST',{'t':t2,'items':[{'id':i2,'qty':3}]})[0]==409)
    ok('and no message goes out', a.req(B2+'/send','POST',{'all':'new'})[0]==409)
    st,j,_=a.req(B2+'/orders/'+k2,'PUT',{'items':[{'id':i2,'qty':3}]}); ok('HQ can still write it', st==200 and j['tables'][0]['order']['bottles']==3 and anon.req(P+'?t='+t2)[1]['order']['bottles']==3)
    a.req('/api/hq/venue-links/notes','DELETE',{'event':e2['id'],'key':k2}); ok('a removed table’s link stops', anon.req(P+'?t='+t2)[0]==404)

    # ---------- the minimum as a spend ----------
    e3=event('Spend Night','Alice','2027-06-18'); B3='/api/hq/bottles/'+e3['id']; sb=table(e3,'Bora Akın','backstage','+90 533 000 00 02'); sd=table(e3,'Su Er','standard','+90 533 000 00 03')
    j=a.req(B3+'/preset','POST',{})[1]; ok('the venue’s spend minimums come with its menu: Konsol 70,000, Sedir Son and Sedir 1 85,000', j['settings']['unit']=='spend' and j['settings']['planMins']=={'sedir-son':85000,'sedir-1':85000,'konsol':70000}, j['settings']['planMins'])
    j=a.req(B3,'PUT',{'on':True,'showPrices':False})[1]; u={r['key']:r['url'].split('t=')[1] for r in j['tables']}; g=anon.req(P+'?t='+u[sb])[1]; i3={i['name']:i['id'] for i in g['items']}
    ok('guest: minimum spend, and prices shown even if switched off (the spend cannot be met blind)', g['unit']=='spend' and g['min']==100000 and g['minText']=='₺100,000' and g['items'][0]['price']>0, (g['unit'],g['min']))
    st,j,_=anon.req(P,'POST',{'t':u[sb],'items':[{'id':i3['Belvedere'],'qty':4}]}); ok('under the spend: refused, says how much more', st==400 and '₺100,000' in j['error'] and '₺12,000 more' in j['error'], j)
    st,j,_=anon.req(P,'POST',{'t':u[sb],'items':[{'id':i3['Belvedere'],'qty':4},{'id':i3['Dom Pérignon'],'qty':1}]}); ok('champagne does not count towards the spend', st==400 and '₺12,000 more' in j['error'] and 'champagne' in j['error'], j)
    st,j,_=anon.req(P,'POST',{'t':u[sb],'items':[{'id':i3['Belvedere'],'qty':2},{'id':i3['Don Julio 1942'],'qty':1},{'id':i3['Moët & Chandon'],'qty':1}]}); ok('three bottles are enough when they reach the spend', st==200 and j['order']['spend']==120000 and j['order']['bottles']==4 and j['order']['total']==134750, j.get('order'))
    st,j,_=a.req(B3+'/orders/'+sd,'PUT',{'items':[{'id':i3['Belvedere'],'qty':2}]}); r=[x for x in j['tables'] if x['key']==sd][0]; ok('HQ: a choice under the spend is flagged, one over it is not', r['under'] is True and r['order']['spend']==44000 and 'under' not in [x for x in j['tables'] if x['key']==sb][0], r)
    a.req(B3+'/orders/'+sd,'DELETE',{}); n0=len(WA); st,j,_=a.req(B3+'/send','POST',{'keys':[sd]}); ok('the message carries the spend', st==200 and j['sent']==1 and {x['key']:x['value'] for x in WA[-1]['template']['parameters']}['min']=='₺50,000', (st,j.get('sent')))
    a.req('/api/hq/venue-links/plan','PUT',{'event':e3['id'],'table':'konsol','add':{'type':'table','id':sd}}); ok('seated at Konsol: 70,000', [x for x in a.req(B3)[1]['tables'] if x['key']==sd][0]['min']==70000)
    st,j,_=a.req(B3,'PUT',{'min':{'backstage':120000,'standard':40000},'planMins':{'konsol':''}}); ok('spends are edited in HQ', j['settings']['min']=={'backstage':120000,'standard':40000} and [x for x in j['tables'] if x['key']==sd][0]['min']==40000, j['settings']['min'])
    st,c,_=a.req(B3+'/tables.csv',raw=True); ok('the table list names the spend', 'Minimum harcama' in c and '120000 TRY' in c, c[:200])

    # ---------- roles and the record ----------
    st,j,_=a.req('/api/hq/team','POST',{'name':'Kapı Görevlisi','email':'kapi@example.com','role':'door'}); d0=C()
    d0.req('/api/hq/setup','POST',{'t':j['setupUrl'].split('kur=')[1],'password':'door-password-123'}); d0.req('/api/hq/login','POST',{'email':'kapi@example.com','password':'door-password-123'})
    ok('the door role cannot read or change bottles', d0.req(B)[0]==403 and d0.req(B,'PUT',{'on':True})[0]==403)
    log=json.dumps(a.req('/api/hq/audit')[1],ensure_ascii=False)
    ok('settings, sends and written choices are in the record of actions', 'Şişe ön siparişi ayarlarını kaydetti' in log and 'Şişe seçimi mesajı gönderdi' in log and 'Hazır şişe menüsünü yükledi' in log and 'Masanın şişe seçimini yazdı' in log and 'Masanın şişe minimumunu değiştirdi' in log, log[:300])
    st,h,_=a.req('/hq',raw=True); ok('HQ bundle carries the bottles screen and its template fields', 'Şişe ön siparişi' in h and 'bt-menu' in h and 'bottlesProject' in h and 'tab=siseler' in h)
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); sys.exit(0 if all(R) else 1)
