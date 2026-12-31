# The app side of the members club: sign-in by code, phones, blocking, leaving, notifications through a stand-in for Apple (python3 tests/club_app.py)
import sys, os, re, datetime, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.update(CLUB_REVIEW_EMAIL='review@x.com', CLUB_REVIEW_CODE='246810', APPLE_TEAM_ID='TEAM123456')
from harness import *
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    td=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3)).date(); D=lambda n:(td+datetime.timedelta(days=n)).isoformat()
    a.req('/api/hq/club/settings','PUT',{'enabled':True,'open':True,'name':'More Life Club','founding':5,'terms':'','prices':{'u25':{'m3':4500,'m12':15000},'std':{'m3':6000,'m12':20000}},'entries':{'m3':2,'m12':6},'desk':{'on':True,'name':'The Keys'}})
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test'})
    who=lambda e: next((m for m in a.req('/api/hq/club')[1]['members'] if m['email']==e),None)
    P=lambda path,**k: g.req('/api/public/club/'+path,'POST',k); act=lambda t,**k: P('me',t=t,**k); me=lambda t: g.req('/api/public/club/me?t='+t)
    def member(email,first,paid=True):
        P('apply',firstName=first,lastName='Uye',email=email,phone='+90532'+str(int(hashlib.md5(email.encode()).hexdigest(),16))[-7:],birthDate='1990-01-01',gender='female',consent=True)
        a.req('/api/hq/club/members/'+who(email)['id']+'/decision','POST',{'decision':'approved'}); t=who(email)['url'].split('=')[1]
        if paid: stored('clubMember/'+who(email)['id'], lambda m: m.update(periods=[{'from':D(0),'to':D(300),'plan':'m12','orderId':'x','entries':6,'paid':0}],no=int(hashlib.md5(email.encode()).hexdigest(),16)%90+1,card='card'+first))
        return t
    t1=member('ada@x.com','Ada'); t2=member('mert@x.com','Mert'); t3=member('review@x.com','Review')
    CK=lambda e:'clubCode/'+hashlib.sha256(e.encode()).hexdigest()
    ok('the same answer for a member and a stranger', P('code',email='ada@x.com')[:2]==P('code',email='nobody@x.com')[:2]==(200,{'ok':True}))
    files=lambda p: [f for f in os.listdir(os.path.join(ROOT,'.data')) if urllib.parse.unquote(f).startswith(p)]
    import urllib.parse
    ok('one code kept, and not in the open', len(files('clubCode/'))==1)
    # the code itself only goes into the mail: put a known one in its place
    key=urllib.parse.unquote(files('clubCode/')[0]); hs=lambda x: subprocess.run(['node','--input-type=module','-e',"const {hash}=await import('./netlify/functions/lib/auth.mjs');console.log(hash(process.argv[1]))",x],capture_output=True,text=True,cwd=ROOT).stdout.strip()
    known=lambda: stored(key, lambda c: c.update(h=hs('ada@x.com|123456')))
    known(); ok('a wrong code is refused', P('login',email='ada@x.com',code='000000')[0]==403)
    r=P('login',email='Ada@x.com ',code='123 456'); ok('the right one opens the member\'s own page', r[0]==200 and r[1]['t']==t1, r)
    ok('a code works once', P('login',email='ada@x.com',code='123456')[0]==403)
    P('code',email='ada@x.com'); known(); [P('login',email='ada@x.com',code='00000%d'%n) for n in range(5)]; ok('after five wrong ones the right one is dead too', P('login',email='ada@x.com',code='123456')[0]==403)
    P('code',email='ada@x.com'); known(); stored(key, lambda c: c.update(exp=1)); ok('an old code is refused', P('login',email='ada@x.com',code='123456')[0]==403)
    n=len(files('clubCode/')); P('code',email='review@x.com'); ok('the reviewer has a fixed code and gets no mail', len(files('clubCode/'))==n and P('login',email='review@x.com',code='246810')[1].get('t')==t3)
    n=len(files('clubCode/')); ok('the review account starts closed', a.req('/api/hq/club/review')[1]=={'on':False} and g.req('/api/hq/club/review')[0]==401)
    r=a.req('/api/hq/club/review','POST',{'on':True})[1]; P('code',email=r['email']); L=P('login',email=r['email'],code=r['code']); rt=L[1].get('t')
    ok('opened in HQ: its fixed code signs in, no mail', L[0]==200 and me(rt)[1]['state']=='active' and me(rt)[1]['no']==999 and len(files('clubCode/'))==n, (r,L))
    ok('opened twice it is the same account', a.req('/api/hq/club/review','POST',{'on':True})[1]['code']==r['code'])
    ok('its code opens nobody else', P('login',email='mert@x.com',code=r['code'])[0]==403)
    ok('asking for the code again and again never locks the reviewer out', all(P('code',email=r['email'])[0]==200 for _ in range(14)) and all(P('login',email=r['email'],code=r['code'])[0]==200 for _ in range(18)))
    lv=act(rt,action='leave',sure=True); L=P('login',email=r['email'],code=r['code']); ok('the reviewer deletes the account: it goes, and the same code opens a fresh one', lv[0]==200 and me(rt)[0]==404 and L[0]==200 and me(L[1]['t'])[1]['state']=='active' and a.req('/api/hq/club/review')[1]['code']==r['code'], (lv,L)); rt=L[1].get('t')
    a.req('/api/hq/club/review','POST',{'on':False}); ok('closed: neither the code nor the phone gets in', P('login',email=r['email'],code=r['code'])[0]==403 and me(rt)[0]==404 and a.req('/api/hq/club/review')[1]=={'on':False})
    q=a.req('/api/hq/club/review','POST',{'on':True})[1]; ok('opened again', P('login',email=q['email'],code=q['code'])[0]==200); a.req('/api/hq/club/review','POST',{'on':False})
    q=a.req('/api/hq/club/review','POST',{'on':True})[1]; c=[P('login',email=q['email'],code='x')[0] for _ in range(110)]; ok('guessing the reviewers\' code is still stopped', c[-1]==429 and c[0]==403 and P('login',email=q['email'],code=q['code'])[0]==429); a.req('/api/hq/club/review','POST',{'on':False})
    ok('the fixed code opens nobody else', P('login',email='mert@x.com',code='246810')[0]==403 and P('login',email='review@x.com',code='246811')[0]==403)
    al=g.req('/.well-known/apple-app-site-association'); ok('links open the app', al[0]==200 and al[1]['applinks']['details'][0]['appIDs']==['TEAM123456.events.morelife.club'], al)

    tok='ab'*32; ok('a phone is remembered', act(t1,action='device',token=tok)[0]==200 and len(files('clubDev/'))==1); ok('nonsense is not', act(t1,action='device',token='../x')[0]==400)
    act(t2,action='device',token=tok); ok('one phone belongs to one member', len(files('clubDev/'))==1); act(t2,action='device',token=tok,on=False); ok('signed out: forgotten', files('clubDev/')==[]); act(t1,action='device',token=tok)

    e=a.req('/api/hq/events','POST',{'title':'Gece','date':D(5),'time':'22:00','venue':'V','city':'Istanbul','visibility':'public'})[1]['event']['id']; a.req('/api/hq/events/'+e+'/publish','POST',{})
    a.req('/api/hq/club/events/'+e,'PUT',{'on':True,'quota':10,'note':''}); rs=[act(t,action='reserve',event=e) for t in (t1,t2)]; ok('both have a place', [x[0] for x in rs]==[200,200], rs)
    [act(t,action='seen',on=True) for t in (t1,t2)]; ev=lambda t: next(x for x in me(t)[1]['events'] if x['id']==e); names=lambda t: [p['name'] for p in ev(t)['coming']['people'] if 'k' in p]
    k=next(p['k'] for p in ev(t1)['coming']['people'] if 'k' in p); ok('they see each other', names(t1)==['Mert U.'] and names(t2)==['Ada U.'], (names(t1),names(t2)))
    ok('blocked: neither sees the other', act(t1,action='block',event=e,who=k)[0]==200 and names(t1)==[] and names(t2)==[] and ev(t2)['coming']['n']==2 and me(t1)[1]['blocked']==1 and me(t2)[1]['blocked']==0)
    pl=g.req('/api/public/club/guide?t='+t2)[1]['places'][0]['id']; act(t2,action='save',place=pl); by=lambda: 'Mert' in json.dumps(g.req('/api/public/club/guide?t='+t1)[1]['fans']); ok('nor on a place the other saved', not by())
    ok('nor can wave', act(t1,action='wave',event=e,to=k)[0]==404); ok('a made-up person cannot be blocked', act(t1,action='block',event=e,who='x')[0]==404)
    act(t1,action='unblock'); ok('unblocked: back', names(t1)==['Mert U.'] and by())

    ok('leaving needs a clear yes', act(t1,action='leave')[0]==400 and me(t1)[0]==200)
    ok('gone: page, phone and place', act(t1,action='leave',sure=True)[0]==200 and me(t1)[0]==404 and files('clubDev/')==[] and ev(t2)['coming']['n']==1 and who('ada@x.com') is None)
    ok('the others are untouched', me(t2)[0]==200 and me(t3)[0]==200)

    # what Apple would receive
    js='''
import http2 from 'node:http2'; import crypto from 'node:crypto';
const got=[]; const sv=http2.createServer(); sv.on('stream',(st,h)=>{let b='';st.on('data',(x)=>b+=x);st.on('end',()=>{got.push([h[':path'],h['apns-topic'],h.authorization.split('.').length,JSON.parse(b)]);if(h[':path'].endsWith('dd')){st.respond({':status':410});st.end('{"reason":"Unregistered"}');}else{st.respond({':status':200});st.end();}});});
await new Promise((r)=>sv.listen(0,r)); process.env.APNS_HOST='http://localhost:'+sv.address().port; process.env.APNS_KEY_ID='K'; process.env.APNS_KEY=crypto.generateKeyPairSync('ec',{namedCurve:'P-256'}).privateKey.export({type:'pkcs8',format:'pem'}).replace(/\\n/g,'\\\\n'); process.env.HQ_LOCAL_STORE='.data';
const {store}=await import('./netlify/functions/lib/store.mjs'),{tellPhones,clubDevice}=await import('./netlify/functions/lib/clubapp.mjs'),s=await store();
await clubDevice(s,{id:'m1'},{token:'a'.repeat(64)}); await clubDevice(s,{id:'m1'},{token:'d'.repeat(64)});
const n=await tellPhones(s,'m1',{title:'The Keys',body:'Sana yazdı.',go:'desk'}), left=(await s.list('clubDev/m1/')).length; console.log(JSON.stringify({n,left,got})); process.exit(0);'''
    o=subprocess.run(['node','--input-type=module','-e',js],capture_output=True,text=True,cwd=ROOT); 
    try: j=json.loads(o.stdout.strip().split('\n')[-1])
    except Exception: j={}
    ok('a notification reaches a phone, and a dead one is forgotten', j.get('n')==1 and j.get('left')==1 and len(j['got'])==2 and j['got'][0][1]=='events.morelife.club' and j['got'][0][3]['go']=='desk', o.stdout+o.stderr[-400:])
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
