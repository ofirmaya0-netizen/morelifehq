# The member's page and the rest of HQ: the table on the plan, its people and bottles, giving a ticket away, the level,
# friends, the vote, the recordings (python3 tests/clubplus.py).
import sys, os, datetime, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import json, threading, http.server
class Mock(http.server.BaseHTTPRequestHandler):
    def do_POST(self): self.rfile.read(int(self.headers['content-length'])); self.send_response(202); self.end_headers(); self.wfile.write(b'{"id":"m1"}')
    def log_message(self,*a): pass
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1',8987),Mock).serve_forever,daemon=True).start()
os.environ.update(RESEND_API_KEY='re', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8987/emails')
from harness import *
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'}); J='/api/hq/club'; T={}; M={}
    a.req(J+'/settings','PUT',{'enabled':True,'open':True,'auto':True,'name':'More Life Club','founding':0,'terms':'x','prices':{'u25':{'m3':4500,'m12':15000},'std':{'m3':6000,'m12':20000}},'entries':{'m3':2,'m12':6}})
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test'}); D=lambda n: (datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3,days=n)).strftime('%Y-%m-%d')
    def join(first,email,no):
        g.req('/api/public/club/apply','POST',{'firstName':first,'lastName':'Uye','email':email,'phone':'+905321'+str(sum(map(ord,email))).zfill(6)[-6:],'birthDate':'1990-01-01','gender':'female','consent':True,'lang':'tr'}); x=next(q for q in a.req(J)[1]['members'] if q['email']==email); a.req(J+'/members/'+x['id']+'/decision','POST',{'decision':'approved'})
        def fn(r): r['periods']=[{'from':D(0),'to':D(300),'plan':'m12','orderId':'t','entries':6,'paid':1}]; r['no']=no; r['card']='c'+x['id']; T[email]=r['token']; M[email]=r['id']
        stored('clubMember/'+x['id'],fn)
    join('Ada','ada@x.com',1); join('Berk','berk@x.com',2)
    def event(title,venue='Indochine',day=20,vis='public'):
        e=a.req('/api/hq/events','POST',{'title':title,'date':D(day),'time':'22:00','venue':venue,'city':'Istanbul','visibility':vis,'ageLimit':'18+'})[1]['event']['id']; a.req('/api/hq/events/'+e+'/publish','POST',{}); return e
    act=lambda z,**k: g.req('/api/public/club/me','POST',{'t':T[z],'lang':'tr',**k},headers={'x-test-ip':z}); plus=lambda z: g.req('/api/public/club/plus?t='+T[z])[1]
    e1=event('Masali'); e2=event('Plansiz','Bir Yer'); e3=event('Ozel',vis='private')

    # ---------- the table ----------
    v=plus('ada@x.com'); ok('a night whose venue has a plan offers its tables; others and private ones do not', v['plans']=={e1:True} and v['seats']=={}, v['plans'])
    ok('a stranger sees nothing', g.req('/api/public/club/plus?t=yok')[0]==404)
    st,j,_=act('ada@x.com',action='table',event=e1,table='table-2',party=9); ok('too many for the table, said in Turkish', st==400 and 'en fazla 4' in j['error'], j)
    st,j,_=act('ada@x.com',action='table',event=e1,table='table-2',party=4,note='Dogum gunu'); ok('asked for', st==200, j); s=plus('ada@x.com')['seats'][e1]
    ok('the member sees it waiting and can take it back', s['state']=='asked' and s['party']==4 and s['can'] and 'url' not in s, s)
    enq=lambda em: next(x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['email']==em and x['kind']=='table' and not x.get('cancelled')); q=enq('ada@x.com')
    ok('HQ gets it like any other, with who the member is', q['phone'].startswith('+90') and '№ 1' in q['message'] and 'Dogum gunu' in q['message'] and q['name']=='Ada Uye', q)
    ok('nobody else gets the same table', act('berk@x.com',action='table',event=e1,table='table-2',party=2)[0]==409); ok('one table a night', act('ada@x.com',action='table',event=e1,table='table-3',party=2)[0]==409)
    ok('a private night is not reached by its id', act('ada@x.com',action='table',event=e3,table='table-2',party=2)[0]==409)
    ok('taken back: the table is free again', act('ada@x.com',action='tableoff',event=e1)[0]==200 and plus('ada@x.com')['seats']=={} and 'table-2' not in g.req('/api/public/table-plan?e='+e1)[1]['taken'])
    ok('Berk cannot take back what is not his', act('berk@x.com',action='tableoff',event=e1)[0]==409)
    act('ada@x.com',action='table',event=e1,table='table-2',party=4); q=enq('ada@x.com'); st,j,_=a.req('/api/hq/enquiries/'+q['id']+'/confirm','POST',{'party':4,'area':'standard'}); s=plus('ada@x.com')['seats'][e1]
    ok('confirmed: a link to its people, no bottles yet, no way back', st==200 and s['state']=='done' and s['guests'] and s['bottles']=='' and not s['can'], (st,j,s))
    tg=g.req('/api/public/table-guests?t='+s['guests'])[1]; ok('the link is the holder’s', tg['host'] is True and tg['table']['max']==4 and tg['people'][0]['name']=='Ada Uye', tg)
    st,j,_=a.req('/api/hq/bottles/'+e1,'PUT',{'on':True,'items':[{'name':'Votka','cat':'Vodka','price':60000}]}); s=plus('ada@x.com')['seats'][e1]; bo=g.req('/api/public/bottles?t='+(s['bottles'] or 'x'))[1]; ok('bottles open: her own link', st==200 and bo.get('open') and bo['table']['name']=='Ada', (st,j if st!=200 else bo))
    ok('Berk sees none of it', plus('berk@x.com')['seats']=={})

    # ---------- places at her table ----------
    join('Can','can@x.com',3); join('Derya','derya@x.com',4); O=lambda z: plus(z)['open'].get(e1,[])
    ok('nothing is open until she says so', O('berk@x.com')==[] and act('berk@x.com',action='openseat',event=e1,places=1)[0]==409); ok('not more than the table takes', act('ada@x.com',action='openseat',event=e1,places=4)[0]==400)
    act('ada@x.com',action='openseat',event=e1,places=2,note='Muzik icin',share='5.000 TL'); x=O('berk@x.com')[0]; ok('open to members: her first name, the places, her note, nobody else’s name', x['name']=='Ada U.' and x['left']==2 and x['people']==1 and x['share']=='5.000 TL' and x['mine']=='' and 'pass' not in x, x)
    for z in ('berk@x.com','can@x.com','derya@x.com'): act(z,action='join',event=e1,k=x['k'],note='Selam')
    asks=plus('ada@x.com')['seats'][e1]['open']['asks']; W={q['name']:q['who'] for q in asks}; ok('she sees who asks, without contact details', sorted(W)==['Berk U.','Can U.','Derya U.'] and '@' not in str(asks) and '+90' not in str(asks), asks)
    ok('others cannot answer for her', act('berk@x.com',action='joinyes',event=e1,who=W['Can U.'])[0]==404); st,j,_=act('ada@x.com',action='joinyes',event=e1,who=W['Berk U.']); y=O('berk@x.com')[0]; ok('yes: Berk is at the table with a pass of his own', st==200 and y['mine']=='yes' and y['pass'].startswith('/pass?t=') and y['people']==2, (st,j,y))
    b0={q['id']:q for q in g.req('/api/public/club/me?t='+T['berk@x.com'])[1]['events']}[e1]; ok('the night counts as his: his pass is on it', b0['pass']==y['pass'], b0['pass'])
    act('ada@x.com',action='joinno',event=e1,who=W['Can U.']); ok('no: he hears it kindly and cannot ask again', O('can@x.com')[0]['mine']=='no' and act('can@x.com',action='join',event=e1,k=x['k'])[0]==409)
    act('ada@x.com',action='joinyes',event=e1,who=W['Derya U.']); ok('two places, two people: closed to the rest', O('can@x.com')==[] and len(O('derya@x.com'))==1); ok('the door knows them', len(g.req('/api/public/table-guests?t='+s['guests'])[1]['people'])==3)
    ok('Derya leaves: her pass ends and the place opens again', act('derya@x.com',action='joinoff',event=e1,k=x['k'])[0]==200 and O('derya@x.com')[0]['mine']=='' and plus('ada@x.com')['seats'][e1]['open']['left']==1)
    act('ada@x.com',action='block',event=e1,who=W['Derya U.']); ok('somebody she blocked does not see her table', O('derya@x.com')==[] and act('derya@x.com',action='join',event=e1,k=x['k'])[0]==404)
    act('ada@x.com',action='openseat',event=e1,places=0); ok('closed: Berk stays, nobody new', plus('ada@x.com')['seats'][e1].get('open') is None and act('can@x.com',action='join',event=e1,k=x['k'])[0]==404 and len(g.req('/api/public/table-guests?t='+s['guests'])[1]['people'])==2)
    ok('Berk’s pass still works', g.req('/api/public/pass?t='+y['pass'].split('t=')[1])[0]==200)

    # ---------- a ticket for somebody else ----------
    e4=event('Biletli','Bir Yer',30); ty=a.req('/api/hq/tickets/'+e4+'/types','POST',{'name':'Genel','price':1000,'stock':5,'max':4})[1]['type']['id']; a.req('/api/hq/tickets/'+e4+'/shop','PUT',{'enabled':True}); slug=a.req('/api/hq/events/'+e4)[1]['event']['slug']
    j=g.req('/api/public/checkout','POST',{'slug':slug,'items':[{'typeId':ty,'qty':1}],'firstName':'Ada','lastName':'Uye','email':'ada@x.com','terms':True})[1]
    r=urllib.request.Request(B+'/api/public/pay/test?o='+j['url'].split('=')[-1],data=b'result=ok',method='POST',headers={'content-type':'application/x-www-form-urlencoded'}); urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r)
    ev=lambda z: {x['id']:x for x in g.req('/api/public/club/me?t='+T[z])[1]['events']}; tk=ev('ada@x.com')[e4]['tix'][0]; ok('her ticket can change hands', tk['move'] is True and tk['id'])
    ok('not to nobody, not to herself', act('ada@x.com',action='move',event=e4,ticket=tk['id'],name='Berk',email='berk@x.com')[0]==400 and act('ada@x.com',action='move',event=e4,ticket=tk['id'],name='Ada Uye',email='ada@x.com')[0]==400)
    ok('not by somebody else', act('berk@x.com',action='move',event=e4,ticket=tk['id'],name='Berk Uye',email='berk@x.com')[0]==404)
    st,j,_=act('ada@x.com',action='move',event=e4,ticket=tk['id'],name='Berk Uye',email='berk@x.com'); w=ev('berk@x.com')[e4]['tix']; ok('given: it is in his app, with a new code, and gone from hers', st==200 and len(w)==1 and w[0]['url']!=tk['url'] and ev('ada@x.com')[e4]['tix']==[], (st,j,w))
    ok('the old code is dead', g.req('/api/public/pass?t='+tk['url'].split('t=')[1])[0]==404); ok('he did not buy it, so he cannot pass it on', w[0]['move'] is False and act('berk@x.com',action='move',event=e4,ticket=w[0]['id'],name='Can Can',email='can@x.com')[0]==404)
    a.req('/api/hq/tickets/'+e4+'/shop','PUT',{'transfers':False}); ok('HQ can close it', ev('berk@x.com')[e4]['tix'][0]['move'] is False)

    # ---------- the level ----------
    ok('no level while the programme is off', plus('ada@x.com')['level'] is None); a.req('/api/hq/loyalty/settings','PUT',{'enabled':True,'months':12,'levels':[{'name':'Bir','nights':1},{'name':'Iki','nights':3,'early':True}]})
    lv=plus('berk@x.com')['level']; ok('nobody came yet: the first level is ahead', lv and lv['nights']==0 and lv['next']=={'name':'Bir','need':1} and lv['levels'][1]['early'] is True, lv)
    e5=event('Bu gece','Bir Yer',0); a.req(J+'/events/'+e5,'PUT',{'on':True,'quota':5}); stored('events/'+e5,lambda r: (r.update(time='23:59'),r['live'].update(time='23:59'))); st,j,_=act('berk@x.com',action='reserve',event=e5); a.req('/api/hq/checkin','POST',{'eventId':e5,'token':ev('berk@x.com')[e5]['pass'].split('t=')[1]}); ok('reserved for tonight', st==200, j)
    a.req('/api/hq/loyalty'); lv=plus('berk@x.com')['level']; ok('walked in: the first level', lv['nights']==1 and lv['name']=='Bir' and lv['next']['need']==2, lv)

    # ---------- friends ----------
    ok('nothing to earn until HQ says so', plus('berk@x.com')['earn']==[]); st=a.req('/api/hq/tickets/'+e4+'/earn','PUT',{'guest':{'on':True,'pct':10,'fixed':0,'max':0}})[0]; f=plus('berk@x.com')['earn'][0]; ok('he holds a ticket he did not buy: told how it starts, no link', st==200 and f['start'] and f['pct']==10 and f['link']=='', f)
    f=plus('ada@x.com')['earn'][0]; ok('she bought: her own link and her figures', f['link'].startswith('/events/'+slug+'?ref=') and f['people']==0 and f['earned']==0 and 'start' not in f, f)
    j=g.req('/api/public/checkout','POST',{'slug':slug,'items':[{'typeId':ty,'qty':2}],'firstName':'Dost','lastName':'Bir','email':'dost@x.com','terms':True,'ref':f['link'].split('ref=')[1]})[1]
    r=urllib.request.Request(B+'/api/public/pay/test?o='+j['url'].split('=')[-1],data=b'result=ok',method='POST',headers={'content-type':'application/x-www-form-urlencoded'}); urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r)
    f=plus('ada@x.com')['earn'][0]; ok('two friends bought through it', f['people']==2 and f['earned']==200 and f['balance']==200, f); ok('no friend is named', 'Dost' not in g.req('/api/public/club/plus?t='+T['ada@x.com'],raw=True)[1])

    # ---------- the vote ----------
    ok('a vote needs two answers', a.req(J+'/polls','POST',{'q':'Kim?','options':'Bir'})[0]==400); ok('only HQ', g.req(J+'/polls','POST',{'q':'Kim?','options':'Bir\nIki'})[0]==401)
    p=a.req(J+'/polls','POST',{'q':'Kim çalsın?','options':'Bir | sert\nIki\nBir','target':2,'closes':D(5)})[1]['polls'][0]; v=plus('ada@x.com')['polls'][0]; ok('open to members, without numbers before they vote', [o['name'] for o in v['options']]==['Bir','Iki'] and v['options'][0]['note']=='sert' and 'n' not in v['options'][0] and v['mine'] is None and v['target']==2, v)
    o1,o2=[o['id'] for o in v['options']]; ok('not for something else', act('ada@x.com',action='vote',poll=p['id'],opt='x')[0]==400); act('ada@x.com',action='vote',poll=p['id'],opt=o1,sure=True); j=act('berk@x.com',action='vote',poll=p['id'],opt=o1)[1]['poll']; ok('counted, with promises', j['total']==2 and j['options'][0]['n']==2 and j['options'][0]['sure']==1 and j['mine']=={'opt':o1,'sure':False}, j)
    j=act('berk@x.com',action='vote',poll=p['id'],opt=o2,sure=True)[1]['poll']; ok('a change of mind replaces the vote', j['total']==2 and [o['n'] for o in j['options']]==[1,1])
    h=a.req(J+'/polls')[1]['polls'][0]; ok('HQ sees who promised', h['options'][1]['sure']==['Berk Uye'], h); ok('members do not', 'Berk' not in str(plus('ada@x.com')['polls']))
    a.req(J+'/polls/'+p['id'],'PUT',{'on':False}); v=plus('ada@x.com')['polls'][0]; ok('closed: shown with its result, no more votes', v['over'] and act('ada@x.com',action='vote',poll=p['id'],opt=o2)[0]==409)
    a.req(J+'/polls/'+p['id'],'PUT',{'q':'Kim çalsın?','options':'Bir\nIki\nUc','target':2}); ok('an edit keeps the votes', a.req(J+'/polls')[1]['polls'][0]['total']==2)

    # ---------- recordings ----------
    ok('a recording needs a safe link', a.req(J+'/sets','POST',{'title':'Set','url':'javascript:alert(1)'})[0]==400 and a.req(J+'/sets','POST',{'title':'Set','url':'http://x.com/a'})[0]==400)
    for u in ('https://soundcloud.com/a/b/s-gizli','https://www.youtube.com/watch?v=abcdefghijk','https://ornek.com/kayit.mp3'): a.req(J+'/sets','POST',{'title':u[8:14],'artist':'Kim','url':u,'date':D(-10),'minutes':90})
    pl=[x['player'] for x in plus('ada@x.com')['sets']]; ok('plays inside for the known services, opens outside otherwise', sorted(x.split('/')[2] for x in pl if x)==['w.soundcloud.com','www.youtube-nocookie.com'] and pl.count('')==1, pl)
    sid=a.req(J+'/sets')[1]['sets'][0]['id']; ok('taken off', len(a.req(J+'/sets/'+sid,'DELETE')[1]['sets'])==2)

    # ---------- leaving ----------
    ok('leaving takes the vote along', act('berk@x.com',action='leave',sure=True)[0]==200 and a.req(J+'/polls')[1]['polls'][0]['total']==1)
    ok('HQ’s own record says who did it', 'Oylama açtı' in a.req('/api/hq/audit',raw=True)[1])
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
