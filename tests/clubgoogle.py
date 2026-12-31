# Google Maps in the members' app, against a stand-in for Google (python3 tests/clubgoogle.py)
import sys, os, threading, http.server, datetime, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
ASK=[]; UP=[True]
class G(http.server.BaseHTTPRequestHandler):
    def log_message(s,*a): pass
    def out(s,j,c=200): b=json.dumps(j).encode(); s.send_response(c); s.send_header('content-type','application/json'); s.send_header('content-length',str(len(b))); s.end_headers(); s.wfile.write(b)
    def do_POST(s):
        q=json.loads(s.rfile.read(int(s.headers['content-length']))); ASK.append(('find',q['textQuery'],s.headers.get('x-goog-api-key'),s.headers.get('x-goog-fieldmask')))
        if not UP[0]: return s.out({},500)
        n=q['textQuery'].split(',')[0]; c=q['locationBias']['circle']['center']; at={'latitude':round(c['latitude']+.001,5),'longitude':c['longitude']}; s.out({'places':[{'id':'other','displayName':{'text':'Bambaşka Bir Yer'},'location':{'latitude':1,'longitude':1}}]+([] if n=='Araka' or (n=='Basilica Cistern' and q['languageCode']=='tr') else [{'id':i+str(len(n)),'displayName':{'text':x},'location':l} for i,x,l in [('far-','%s'%n,{'latitude':52.5,'longitude':13.4}),('hotel-',n+' View Terrace',at),('gid-',n+' İstanbul',at)]])})
    def do_GET(s):
        ASK.append(('get',s.path,s.headers.get('x-goog-api-key'),s.headers.get('x-goog-fieldmask')))
        if not UP[0]: return s.out({},500)
        if '/media' in s.path: return s.out({'photoUri':'https://lh3.googleusercontent.com/x'})
        s.out({'rating':4.6,'userRatingCount':1234,'businessStatus':'OPERATIONAL','currentOpeningHours':{'openNow':True,'weekdayDescriptions':['Pazartesi: 18:00–02:00']},'internationalPhoneNumber':'+90 212 000 00 00','websiteUri':'javascript:alert(1)','googleMapsUri':'https://maps.google.com/?cid=1','photos':[{'name':'places/x/photos/y','authorAttributions':[{'displayName':'Ayşe','uri':'//maps.google.com/maps/contrib/1'}]}]})
gs=http.server.ThreadingHTTPServer(('',0),G); threading.Thread(target=gs.serve_forever,daemon=True).start()
from harness import *
os.environ.update(GOOGLE_MAPS_KEY='pubkey',GOOGLE_PLACES_KEY='secretkey',GOOGLE_PLACES_HOST='http://localhost:%d'%gs.server_port)
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'}); td=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3)).date(); D=lambda n:(td+datetime.timedelta(days=n)).isoformat()
    a.req('/api/hq/club/settings','PUT',{'enabled':True,'open':True,'name':'Club','founding':5,'terms':'','prices':{'u25':{'m3':1,'m12':1},'std':{'m3':1,'m12':1}},'entries':{'m3':2,'m12':6},'desk':{'on':True,'name':'The Keys'}})
    g.req('/api/public/club/apply','POST',{'firstName':'Ada','lastName':'Uye','email':'ada@x.com','phone':'+905321112233','birthDate':'1990-01-01','gender':'female','consent':True}); m=a.req('/api/hq/club')[1]['members'][0]; a.req('/api/hq/club/members/'+m['id']+'/decision','POST',{'decision':'approved'}); t=a.req('/api/hq/club')[1]['members'][0]['url'].split('=')[1]
    stored('clubMember/'+m['id'], lambda x: x.update(periods=[{'from':D(0),'to':D(300),'plan':'m12','orderId':'x','entries':6,'paid':0}],no=1,card='c1'))
    guide=lambda: g.req('/api/public/club/guide?t='+t)[1]; info=lambda i,l='tr': g.req('/api/public/club/place?id=%s&lang=%s&t=%s'%(i,l,t))
    j=guide(); pin=[p for p in j['places'] if p.get('g')]; ok('the map key goes to members, the other one never', j['google']=='pubkey' and 'secretkey' not in json.dumps(j)); ok('missing positions are filled a few at a time', 0<len(pin)<=24 and all(abs(p['lat']-j['cities'][p['city']]['areas'][p['area']][1]-.001)<1e-4 for p in pin), len(pin))
    for _ in range(45): j=guide()
    n=len(ASK); j=guide(); ok('all of them in the end, and then Google is left alone', len(ASK)==n and all(p.get('lat') for p in j['places'] if p['id'] not in ('araka','caresse-a-luxury-collection-resort-bodrum')), [p['id'] for p in j['places'] if not p.get('lat')]); ok('a place Google does not know stays without a point', not next(p for p in j['places'] if p['id']=='araka').get('lat'))
    ok('a place known by its English name is found too', next(p for p in j['places'] if p['name']=='Basilica Cistern').get('lat') and sum(q[1].startswith('Basilica') for q in ASK if q[0]=='find')<=2)
    ok('our own points are kept', next(p for p in j['places'] if p['id']=='mikla')['lat']==41.03109)
    st,x,_=info('mikla'); ok('hours, stars, telephone and photograph', st==200 and x['on'] and x['open'] is True and x['rating']==4.6 and x['phone'] and x['week'] and x['photo']=={'url':'https://lh3.googleusercontent.com/x','by':'Ayşe','link':'https://maps.google.com/maps/contrib/1'}, x); ok('only real web addresses', x['web']=='')
    ok('neither the wrong neighbour, nor a namesake far away, nor the hotel named after it', x['gid'].startswith('gid-'), x['gid']); ok('not found: said so quietly', info('araka')[1]=={'on':False}); ok('nor an unknown place', info('nope')[0]==404); ok('members only', g.req('/api/public/club/place?id=mikla&t=x')[0]==404)
    data=''.join(open(os.path.join(ROOT,'.data',f)).read() for f in os.listdir(os.path.join(ROOT,'.data')) if f.startswith('club')); ok('hours and stars are never written down', '1234' not in data and '"rating"' not in data and '18:00–02:00' not in data and 'googleusercontent' not in data)
    ok('every question carried the server key', all(q[2]=='secretkey' for q in ASK))
    key=[f for f in os.listdir(os.path.join(ROOT,'.data')) if '~detail' in urllib.parse.unquote(f)][0]; stored(urllib.parse.unquote(key), lambda c: c.update(n=950)); n=len(ASK); ok('the ceiling holds', info('mikla')[1]=={'on':False} and len(ASK)==n); stored(urllib.parse.unquote(key), lambda c: c.update(n=0))
    UP[0]=False; ok('Google down: the page goes on', info('mikla')[1]=={'on':False} and guide()['places'])
finally: srv.terminate()
srv2=None
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R))); sys.exit(0 if all(R) else 1)
