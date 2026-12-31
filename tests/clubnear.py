# People from the nights: who was there, connections, and which of them are around now (python3 tests/clubnear.py).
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

    for n,z in enumerate(('Can','Derya')): join(z,z.lower()+'@x.com',3+n)
    P=lambda z: g.req('/api/public/club/people?t='+T[z])[1]; N=lambda z,e: g.req('/api/public/club/night?t='+T[z]+'&e='+e)[1]; Z={k:k+'@x.com' for k in ('ada','berk','can','derya')}
    def night(title,who,ago):
        e=event(title,'Bir Yer',2); a.req(J+'/events/'+e,'PUT',{'on':True,'quota':9})
        for z in who: act(Z[z],action='reserve',event=e); a.req('/api/hq/checkin','POST',{'eventId':e,'token':next(x for x in g.req('/api/public/club/me?t='+T[Z[z]])[1]['events'] if x['id']==e)['pass'].split('t=')[1]})
        stored('events/'+e,lambda r:(r.update(date=D(-ago)),r['live'].update(date=D(-ago)))); return e
    e1=night('Eski',('ada','berk'),60); e2=night('Yeni',('ada','berk','can'),30)
    act(Z['ada'],action='about',ig='ada_ig'); act(Z['berk'],action='about',ig='berk_ig',line='Vinyl')
    ok('hidden: nobody is listed to her, she to nobody', P(Z['ada'])['same']==[] and N(Z['ada'],e2)['there']==[])
    for z in ('ada','berk','can','derya'): act(Z[z],action='seen',on=True)
    s=P(Z['ada'])['same']; ok('those of her nights, most shared first', [(x['name'],x['count'],x['last']) for x in s]==[('Berk U.',2,'Yeni'),('Can U.',1,'Yeni')], s); ok('somebody who was not there sees nobody and is not seen', P(Z['derya'])['same']==[] and 'Derya' not in str(s))
    ok('no contact details before both agree', 'berk_ig' not in str(s) and '@' not in str(s) and '+90' not in str(s)); ok('the night itself lists who was there', sorted(x['name'] for x in N(Z['ada'],e2)['there'])==['Berk U.','Can U.'])
    b=s[0]; st,j,_=act(Z['ada'],action='wave',event=b['e'],to=b['k']); ok('a wave a month later still goes', st==200 and j['met'] is False, j); ok('one wave is no connection, and he is not told who', P(Z['ada'])['people']==[] and P(Z['berk'])['people']==[] and N(Z['berk'],e2)['waves']['waiting']==1)
    k=next(x['k'] for x in N(Z['berk'],e1)['there'] if x['name']=='Ada U.'); act(Z['berk'],action='wave',event=e1,to=k); p=P(Z['ada'])['people']; ok('he waves back on the other night: connected', len(p)==1 and p[0]['name']=='Berk' and p[0]['ig']=='berk_ig' and p[0]['count']==2 and p[0]['near'] is None, p)
    ok('one who was not there cannot be waved at', act(Z['derya'],action='wave',event=e2,to='x')[0]==404)

    near=lambda z,**k: act(Z[z],action='near',**k); A={'lat':41.0774,'lng':29.0431}
    ok('off by default', P(Z['ada'])['me'] is None); ok('nonsense is refused', near('ada',on=True,hours=3,lat=None,lng=None)[0]==400 and near('ada',on=True,hours=99,**A)[0]==400 and near('ada',on=True,**A)[0]==409)
    st,j,_=near('ada',on=True,hours=3,**A); ok('on: a neighbourhood, with an end', st==200 and j['me']['area']=='Bebek' and j['me']['until'], j); import glob
    rec=json.load(open(next(f for f in glob.glob('.data/clubNear*') ))); ok('what is kept is rounded to a kilometre', rec['lat']==41.08 and rec['lng']==29.04 and '41.0774' not in str(rec), rec)
    ok('he does not share, so neither sees the other', P(Z['ada'])['people'][0]['near'] is None and P(Z['berk'])['people'][0]['near'] is None)
    near('berk',on=True,hours=1,lat=41.0681,lng=29.0432); n=P(Z['ada'])['people'][0]['near']; ok('both share: area and a rough distance, no coordinates', n['area']=='Arnavutköy' and n['far']=='walk' and 'lat' not in str(P(Z['ada'])), n)
    near('can',on=True,hours=8,**A); ok('a stranger who shares is not shown, nor sees them', len(P(Z['ada'])['people'])==1 and P(Z['can'])['people']==[])
    kb=P(Z['ada'])['people'][0]['k']; ok('she can say hello once', act(Z['ada'],action='nudge',k=kb)[0]==200 and act(Z['ada'],action='nudge',k=kb)[0]==409 and P(Z['ada'])['people'][0]['nudged']); ok('not to somebody else', act(Z['can'],action='nudge',k=kb)[0]==404)
    near('berk',on=True,lat=37.105,lng=27.29); ok('he moved: far away is not around', P(Z['ada'])['people'][0]['near'] is None)
    stored('clubNear/'+M[Z['ada']],lambda r: r.update(until='2020-01-01T00:00:00.000Z')); ok('time is up: gone, record and all', P(Z['ada'])['me'] is None and not any(M[Z['ada']] in f for f in glob.glob('.data/clubNear*')))
    near('ada',on=True,hours=1,**A); near('ada',on=False); ok('switched off at once', P(Z['ada'])['me'] is None)
    act(Z['berk'],action='unlink',k=P(Z['berk'])['people'][0]['k']); ok('he ends the connection: both lists are empty', P(Z['ada'])['people']==[] and P(Z['berk'])['people']==[])
    near('can',on=True,hours=8,**A); ok('leaving takes the location along', act(Z['can'],action='leave',sure=True)[0]==200 and not any(M[Z['can']] in f for f in glob.glob('.data/clubNear*')))
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
