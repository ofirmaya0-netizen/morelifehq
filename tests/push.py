# HQ on the phone: devices, what each role hears about, and the encrypted push itself (python3 tests/push.py).
# The "phone" here is a software one: a P-256 key and an auth secret, as a browser's push subscription has. The "push
# service" is a local server that keeps what it is sent; the test decrypts it the way a phone does (RFC 8291) and checks
# the signature a push service checks (VAPID, RFC 8292).
import sys, os, json as J, base64, hashlib, hmac, threading, http.server, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
def b64(b): return base64.urlsafe_b64encode(b).decode().rstrip('=')
def unb(s): return base64.urlsafe_b64decode(s+'='*(-len(s)%4))
GOT=[]; GONE=set()
class Push(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body=self.rfile.read(int(self.headers['content-length'])); GOT.append((self.path, dict((k.lower(),v) for k,v in self.headers.items()), body))
        self.send_response(410 if self.path in GONE else 201); self.end_headers()
    def log_message(self,*a): pass
ps=http.server.ThreadingHTTPServer(('127.0.0.1',8993),Push); threading.Thread(target=ps.serve_forever,daemon=True).start()
def hkdf(ikm, salt, info, n): return HKDF(algorithm=hashes.SHA256(), length=n, salt=salt, info=info).derive(ikm)
class Phone:
    def __init__(s, path): s.key=ec.generate_private_key(ec.SECP256R1()); s.auth=os.urandom(16); s.path=path
    @property
    def pub(s): return s.key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    def sub(s): return {'endpoint':'http://127.0.0.1:8993'+s.path,'keys':{'p256dh':b64(s.pub),'auth':b64(s.auth)}}
    def read(s, body):  # RFC 8188 header: salt(16) rs(4) idlen(1) keyid(the server's one-time public key), then one record
        salt, rs, n = body[:16], int.from_bytes(body[16:20],'big'), body[20]; as_pub=body[21:21+n]; ct=body[21+n:]
        secret=s.key.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_pub))
        ikm=hkdf(secret, s.auth, b'WebPush: info\0'+s.pub+as_pub, 32)
        cek=hkdf(ikm, salt, b'Content-Encoding: aes128gcm\0', 16); nonce=hkdf(ikm, salt, b'Content-Encoding: nonce\0', 12)
        plain=AESGCM(cek).decrypt(nonce, ct, None); assert plain[-1]==2 and rs==4096 and n==65, (plain[-1:], rs, n)
        return J.loads(plain[:-1])
    def inbox(s): return [(h, s.read(b)) for p,h,b in GOT if p==s.path]
    def last(s): x=s.inbox(); return x[-1][1] if x else None
def count(phone): return len([1 for p,_,_ in GOT if p==phone.path])
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})

    # ---------- the device ----------
    ok('signed out: no access', anon.req('/api/hq/me/push')[0]==401)
    st,d,_=a.req('/api/hq/me/push'); key=unb(d['key'])
    ok('owner sees the signing key and every kind', st==200 and len(key)==65 and key[0]==4 and [k['id'] for k in d['kinds']]==['rsvp','ticket','request','table','club','desk','enquiry','message','team','tax','system'] and all(k['on'] for k in d['kinds']) and d['devices']==[], d)
    ok('the key stays the same', a.req('/api/hq/me/push')[1]['key']==d['key'])
    ph=Phone('/owner-phone')
    for bad in ['https://evil.example/x', 'http://127.0.0.1:8993@evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://user:pw@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'file:///etc/passwd', '']:
        ok('address refused: '+(bad or '(empty)'), a.req('/api/hq/me/push','POST',{'subscription':{**ph.sub(),'endpoint':bad}})[0]==400)
    ok('bad device key refused', a.req('/api/hq/me/push','POST',{'subscription':{**ph.sub(),'keys':{'p256dh':'abc','auth':b64(ph.auth)}}})[0]==400)
    ok('nothing to test before a device is added', a.req('/api/hq/me/push/test','POST',{})[0]==409)
    st,j,_=a.req('/api/hq/me/push','POST',{'subscription':ph.sub(),'name':'iPhone · uygulama'}); pid=j.get('id')
    ok('device added', st==201 and len(j['devices'])==1 and j['devices'][0]['name']=='iPhone · uygulama' and j['devices'][0]['id']==pid, j)
    ok('the device list never shows the address or keys', 'endpoint' not in J.dumps(j) and b64(ph.auth) not in J.dumps(j))
    ok('adding it again keeps one device', len(a.req('/api/hq/me/push','POST',{'subscription':ph.sub(),'name':'iPhone · uygulama'})[1]['devices'])==1)

    # ---------- the message itself ----------
    st,j,_=a.req('/api/hq/me/push/test','POST',{}); h,msg=ph.inbox()[-1]
    ok('test message arrives and the phone can read it', st==200 and j['sent']==1 and msg=={'title':'More Life HQ','body':'Bildirimler çalışıyor.','url':'/hq','tag':'test'}, (j,msg))
    ok('sent the way push services expect', h.get('content-encoding')=='aes128gcm' and h.get('ttl')=='86400' and h.get('urgency')=='high', h)
    t,k=[x.strip().split('=',1)[1] for x in h['authorization'][len('vapid '):].split(',')]; hd,cl,sg=t.split('.'); sig=unb(sg)
    ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), key).verify(encode_dss_signature(int.from_bytes(sig[:32],'big'), int.from_bytes(sig[32:],'big')), (hd+'.'+cl).encode(), ec.ECDSA(hashes.SHA256()))
    cl=J.loads(unb(cl))
    ok('signed with the key the phone subscribed to, for this push service only', k==d['key'] and J.loads(unb(hd))=={'typ':'JWT','alg':'ES256'} and cl['aud']=='http://127.0.0.1:8993' and cl['sub']=='mailto:admin@example.com' and 0 < cl['exp']-time.time() <= 12*3600+5, cl)
    ok('nothing readable travels in the clear', b'More Life' not in GOT[-1][2] and 'Bildirimler'.encode() not in GOT[-1][2])

    # ---------- what happens in HQ reaches the phone ----------
    def event(title):
        st,j,_=a.req('/api/hq/events','POST',{'title':title,'date':'2027-06-16','time':'22:00','venue':'V','city':'Bodrum','capacity':50,'invite':{'plusOnes':2}}); eid=j['event']['id']; a.req('/api/hq/events/'+eid+'/publish','POST',{})
        return eid, a.req('/api/hq/events/'+eid)[1]['event']['slug']
    eid,slug=event('Gece'); eid2,slug2=event('Öbür Gece'); n=count(ph)
    st,j,_=anon.req('/api/public/rsvp','POST',{'slug':slug,'name':'Ada Yılmaz','email':'ada@x.com','consent':True})
    ok('a new request → the phone', st==200 and j['created'] and count(ph)==n+1 and ph.last()=={'title':'Yeni başvuru · Gece','body':'Ada Yılmaz','url':'/hq?view=rsvp&event='+eid,'tag':'rsvp:'+eid}, ph.last())
    anon.req('/api/public/rsvp','POST',{'slug':slug,'name':'Bora Kaya','email':'bora@x.com','consent':True,'plus':2,'guestNames':['Cem T','Deniz A']})
    ok('with the people they bring', ph.last()['body']=='Bora Kaya +2', ph.last())
    n=count(ph); anon.req('/api/public/rsvp','POST',{'slug':slug,'name':'Ada Yılmaz','email':'ada@x.com','consent':True})
    ok('the same person asking twice is not news', count(ph)==n)
    anon.req('/api/public/rsvp','POST',{'slug':slug,'name':'Bot','email':'bot@x.com','consent':True,'website':'spam'})
    ok('a bot is not news', count(ph)==n)
    st,j,_=anon.req('/api/public/enquiries','POST',{'kind':'partner','name':'Elif Demir','email':'elif@brand.com','company':'Brand Co','message':'Merhaba, bir iş birliği konuşalım.'})
    ok('a site enquiry → the phone', st==200 and ph.last()=={'title':'Yeni talep · Partnerlik','body':'Elif Demir · Brand Co','url':'/hq?view=talepler','tag':'enquiry'}, ph.last())
    st,j,_=anon.req('/api/public/enquiries','POST',{'kind':'table','name':'Fatih Er','email':'fatih@x.com','party':6,'area':'backstage','eventSlug':slug,'consent':True})
    ok('a table request → the phone', st==200 and ph.last()['title']=='Masa talebi · Gece' and ph.last()['body']=='Fatih Er · 6 kişi' and ph.last()['tag']=='table:'+eid, (st,j,ph.last()))
    # the guest gives their place back
    rows={x['email']:x for x in a.req('/api/hq/rsvps/'+eid)[1]['rsvps']}; n=count(ph)
    st,j,_=a.req('/api/hq/rsvps/'+eid+'/'+rows['ada@x.com']['id']+'/decision','POST',{'decision':'approved'})
    ok('what the owner does themselves is not sent to the owner', st==200 and count(ph)==n, (st,j))
    tok=a.req('/api/hq/rsvps/'+eid)[1]['rsvps']; tok=[x for x in tok if x['email']=='ada@x.com'][0].get('passToken')
    st,j,_=anon.req('/api/public/pass','POST',{'t':tok,'action':'cancel'})
    ok('a guest cancelling → the phone', st==200 and ph.last()['title']=='Misafir iptal etti · Gece' and ph.last()['body']=='Ada Yılmaz', (st,j,ph.last()))

    # a ticket sale (test payment), and a sale made in HQ itself
    import urllib.parse
    eid3,slug3=event('Biletli Gece'); T='/api/hq/tickets/'+eid3; ga=a.req(T+'/types','POST',{'name':'General','price':1500,'stock':50})[1]['type']['id']; assert a.req(T+'/shop','PUT',{'enabled':True,'currency':'TRY'})[0]==200
    assert a.req('/api/hq/tickets/settings','PUT',{'provider':'test','feeMode':'buyer','feePct':0,'feeFixed':0})[1]['blocked']==''
    n=count(ph); st,j,_=anon.req('/api/public/checkout','POST',{'slug':slug3,'items':[{'typeId':ga,'qty':2}],'name':'Zeynep Ak','email':'zeynep@x.com','terms':True}); assert st==200, j
    ok('a basket that is not paid yet is not news', count(ph)==n)
    rq=urllib.request.Request(B+'/api/public/pay/test?o='+j['url'].split('=')[-1], data=urllib.parse.urlencode({'result':'ok'}).encode(), method='POST', headers={'content-type':'application/x-www-form-urlencoded'})
    class NoRedir(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*a,**k): return None
    try: urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedir).open(rq)
    except urllib.error.HTTPError: pass
    m=ph.last(); ok('a paid order → the phone, with what was bought', count(ph)==n+1 and m['title']=='Bilet satıldı · Biletli Gece' and m['body'].startswith('Zeynep Ak · 2 × General · ') and '3.000' in m['body'] and m['url']=='/hq?view=etkinlik&id='+eid3 and m['tag']=='ticket:'+eid3, m)
    n=count(ph); st,j,_=a.req(T+'/orders','POST',{'typeId':ga,'qty':1,'name':'Davetli Biri','email':'davetli@x.com'})
    ok('a ticket the owner issues in HQ is not sent to the owner', st in (200,201) and count(ph)==n, (st,j))

    # ---------- the person chooses ----------
    st,j,_=a.req('/api/hq/me/push/prefs','PUT',{'off':['rsvp','nonsense']})
    ok('a kind switched off', st==200 and [k['id'] for k in j['kinds'] if not k['on']]==['rsvp'], j)
    n=count(ph); anon.req('/api/public/rsvp','POST',{'slug':slug,'name':'Gül Ak','email':'gul@x.com','consent':True})
    ok('…is no longer sent', count(ph)==n)
    anon.req('/api/public/enquiries','POST',{'kind':'contact','name':'Hale Su','email':'hale@x.com','message':'Selam'})
    ok('…the others still are', count(ph)==n+1 and ph.last()['title']=='Yeni talep · İletişim')
    a.req('/api/hq/me/push/prefs','PUT',{'off':[]})

    # ---------- each role hears what it may see ----------
    def member(name,email,role,events=None):
        st,j,_=a.req('/api/hq/team','POST',{'name':name,'email':email,'role':role,**({'events':events} if events else {})}); assert st==201, j
        t=j['setupUrl'].split('kur=')[1]; c=C(); st3,r,_=c.req('/api/hq/setup','POST',{'t':t,'password':'uzun-bir-sifre-'+role}); assert st3==200, r
        return j['member']['id'], c
    n=count(ph); did,dc=member('Kapı Ali','ali@x.com','door'); rid,rc=member('Rsvp Ece','ece@x.com','rsvp'); sid,sc=member('Yönetici Selin','selin@x.com','manager',[eid2])
    ok('adding a team member is the owner’s own action: not sent to the owner', count(ph)==n)
    ok('door: nothing to hear about', [k['id'] for k in dc.req('/api/hq/me/push')[1]['kinds']]==[])
    ok('rsvp role: requests only', [k['id'] for k in rc.req('/api/hq/me/push')[1]['kinds']]==['rsvp'])
    ok('manager limited to one event: what belongs to events', [k['id'] for k in sc.req('/api/hq/me/push')[1]['kinds']]==['rsvp','ticket','request','table'])
    dp=Phone('/door-phone'); rp=Phone('/rsvp-phone'); sp=Phone('/scoped-phone')
    for c,p in [(dc,dp),(rc,rp),(sc,sp)]: assert c.req('/api/hq/me/push','POST',{'subscription':p.sub(),'name':'Android · uygulama'})[0]==201
    ok('a kind outside the role cannot be switched', [k['id'] for k in rc.req('/api/hq/me/push/prefs','PUT',{'off':['ticket']})[1]['kinds'] if not k['on']]==[])
    base={p.path:count(p) for p in (ph,dp,rp,sp)}; new=lambda p: count(p)-base[p.path]
    anon.req('/api/public/rsvp','POST',{'slug':slug,'name':'İpek Can','email':'ipek@x.com','consent':True})
    ok('request for an event: owner and rsvp role; not door, not the manager of another event', (new(ph),new(rp),new(dp),new(sp))==(1,1,0,0), (new(ph),new(rp),new(dp),new(sp)))
    anon.req('/api/public/rsvp','POST',{'slug':slug2,'name':'Jale Er','email':'jale@x.com','consent':True})
    ok('request for the manager’s own event reaches them', (new(ph),new(rp),new(dp),new(sp))==(2,2,0,1) and sp.last()['title']=='Yeni başvuru · Öbür Gece', (new(ph),new(rp),new(dp),new(sp)))
    anon.req('/api/public/enquiries','POST',{'kind':'contact','name':'Kaan Öz','email':'kaan@x.com','message':'Selam'})
    ok('a site enquiry: only people who see every event and the requests screen', (new(ph),new(rp),new(dp),new(sp))==(3,2,0,1))
    # what a team member does is told to the owner, not to the member
    rows={x['email']:x for x in a.req('/api/hq/rsvps/'+eid)[1]['rsvps']}
    st,j,_=rc.req('/api/hq/rsvps/'+eid+'/'+rows['ipek@x.com']['id']+'/decision','POST',{'decision':'approved'})
    ok('a team member’s action → the owner', st==200 and (new(ph),new(rp))==(4,2) and ph.last()['title'].startswith('Rsvp Ece · ') and ph.last()['tag']=='team' and ph.last()['url']=='/hq?view=ekip', ph.last())
    ok('members cannot reach each other’s devices', rc.req('/api/hq/me/push/'+pid,'DELETE')[0]==200 and len(a.req('/api/hq/me/push')[1]['devices'])==1)
    # a member who is switched off hears nothing more
    a.req('/api/hq/team/'+rid,'PUT',{'active':False}); b=count(rp)
    anon.req('/api/public/rsvp','POST',{'slug':slug,'name':'Lale Su','email':'lale@x.com','consent':True})
    ok('a member switched off gets nothing', count(rp)==b)

    # ---------- one phone, one person ----------
    st,j,_=sc.req('/api/hq/me/push','POST',{'subscription':ph.sub(),'name':'iPhone · uygulama'})
    ok('someone else signs in on the phone and switches on: it becomes theirs', st==201 and a.req('/api/hq/me/push')[1]['devices']==[] and len(j['devices'])==2, j)
    n=count(ph); anon.req('/api/public/enquiries','POST',{'kind':'contact','name':'Mert Ay','email':'mert@x.com','message':'Selam'})
    ok('…and it no longer gets what only the owner may see', count(ph)==n)
    a.req('/api/hq/me/push','POST',{'subscription':ph.sub(),'name':'iPhone · uygulama'})

    # ---------- housekeeping ----------
    GONE.add(ph.path); n=count(ph)
    anon.req('/api/public/enquiries','POST',{'kind':'contact','name':'Nil Ak','email':'nil@x.com','message':'Selam'})
    ok('a phone the push service says is gone is forgotten', count(ph)==n+1 and a.req('/api/hq/me/push')[1]['devices']==[])
    GONE.discard(ph.path); st,j,_=a.req('/api/hq/me/push','POST',{'subscription':ph.sub(),'name':'iPhone'}); pid=j['id']
    ok('removed by the person', a.req('/api/hq/me/push/'+pid,'DELETE')[1]['devices']==[])
    n=count(ph); anon.req('/api/public/enquiries','POST',{'kind':'contact','name':'Oya Er','email':'oya@x.com','message':'Selam'})
    ok('…and nothing more is sent', count(ph)==n)
    ok('with no device at all, guests are served as before', anon.req('/api/public/rsvp','POST',{'slug':slug,'name':'Pelin Su','email':'pelin@x.com','consent':True})[1].get('created') is True)

    # ---------- the app itself ----------
    st,man,hd=anon.req('/hq.webmanifest');
    ok('manifest: installable, opens HQ full screen', st==200 and man['start_url']=='/hq' and man['scope']=='/hq' and man['display']=='standalone' and any(i['sizes']=='512x512' for i in man['icons']) and 'manifest' in hd.get('content-type',''), (man,hd.get('content-type')))
    for i in man['icons']: ok('icon exists: '+i['src'], anon.req(i['src'],raw=True)[0]==200)
    st,sw,_=anon.req('/hq-sw.js',raw=True)
    ok('worker shows notifications and opens the screen', st==200 and "addEventListener('push'" in sw and 'showNotification' in sw and 'notificationclick' in sw and 'caches' not in sw)
    for path,c in [('/hq',anon),('/hq',a)]:
        st,html,_=c.req(path,raw=True); ok(('sign-in' if c is anon else 'app')+' page links the manifest', st==200 and '<link rel="manifest" href="/hq.webmanifest">' in html and 'apple-mobile-web-app-capable' in html)
    ok('the app page carries the notifications screen', 'Uygulama ve bildirimler' in a.req('/hq',raw=True)[1] and "register('/hq-sw.js'" in a.req('/hq',raw=True)[1])
finally:
    srv.terminate(); ps.shutdown()
print('\n%d/%d passed' % (sum(R), len(R))); sys.exit(0 if all(R) else 1)
