# Sign-in with a passkey (Touch ID, Face ID, Windows Hello): a device is added under Güvenlik and then signs in alone
# (python3 tests/passkey.py; about two minutes: every device added uses up one authenticator code). The "device" here is a software authenticator: a P-256 key that signs the way WebAuthn does.
import sys, os, json as J, base64, hashlib, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives import hashes
os.environ.pop('HQ_2FA_RESET', None)
srv=start()
ORIGIN='http://localhost:8888'; RP='localhost'
def b64(b): return base64.urlsafe_b64encode(b).decode().rstrip('=')
def unb(s): return base64.urlsafe_b64decode(s+'='*(-len(s)%4))
def cb(n, major=0):  # CBOR head
    return bytes([major<<5|n]) if n<24 else bytes([major<<5|24,n]) if n<256 else bytes([major<<5|25])+struct.pack('>H',n)
def cint(n): return cb(n) if n>=0 else cb(-1-n,1)
def cbytes(b): return cb(len(b),2)+b
def ctext(s): return cb(len(s),3)+s.encode()
class Device:
    def __init__(s, counts=False): s.key=ec.generate_private_key(ec.SECP256R1()); s.id=os.urandom(20); s.n=0; s.counts=counts
    def authdata(s, rp, flags, extra=b''):
        if s.counts: s.n+=1
        return hashlib.sha256(rp.encode()).digest()+bytes([flags])+struct.pack('>I', s.n)+extra
    def client(s, typ, challenge, origin): return J.dumps({'type':typ,'challenge':challenge,'origin':origin,'crossOrigin':False}).encode()
    def create(s, opts, origin=ORIGIN, rp=RP, flags=0x45, name='Mac · Chrome'):
        pub=s.key.public_key().public_numbers(); x=pub.x.to_bytes(32,'big'); y=pub.y.to_bytes(32,'big')
        cose=cb(5,5)+cint(1)+cint(2)+cint(3)+cint(-7)+cint(-1)+cint(1)+cint(-2)+cbytes(x)+cint(-3)+cbytes(y)
        ad=s.authdata(rp, flags, b'\0'*16+struct.pack('>H',len(s.id))+s.id+cose)
        att=cb(3,5)+ctext('fmt')+ctext('none')+ctext('attStmt')+cb(0,5)+ctext('authData')+cbytes(ad)
        return {'name':name,'clientDataJSON':b64(s.client('webauthn.create',opts['challenge'],origin)),'attestationObject':b64(att)}
    def get(s, opts, origin=ORIGIN, rp=RP, flags=0x05, uid=None, typ='webauthn.get', key=None):
        cd=s.client(typ,opts['challenge'],origin); ad=s.authdata(rp, flags)
        sig=(key or s.key).sign(ad+hashlib.sha256(cd).digest(), ec.ECDSA(hashes.SHA256()))
        return {'id':b64(s.id),'clientDataJSON':b64(cd),'authenticatorData':b64(ad),'signature':b64(sig),'userHandle':b64(uid.encode()) if uid else ''}
N=[0]
class Rc(C):  # each client from its own address, so the per-address limits stay out of the way
    def __init__(s): C.__init__(s); N[0]+=1; s.ip='10.9.%d.%d' % (N[0]//256%256, N[0]%256)
    def _req(s, path, method='GET', data=None, headers=None, raw=False):
        h={'x-test-ip':s.ip}; h.update(headers or {}); return C._req(s, path, method, data, h, raw)
def opts(c=None): return (c or Rc()).req('/api/hq/passkey/options','POST',{})[1]['publicKey']
def signin(d, c=None, **k): c=c or Rc(); st,j,_=c.req('/api/hq/passkey/login','POST',d.get(opts(c),**k)); return st,j,c
try:
    o=Rc(); o.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    ok('owner signed in with password and code', o.req('/api/hq/session')[0]==200)
    sec=o.req('/api/hq/me/security')[1]; ok('Güvenlik lists no devices at first', sec['passkeys']==[] and sec['mfa']['on'])

    # ---------- adding a device ----------
    st,j,_=o.req('/api/hq/me/passkey/options','POST',{'code':'000000' if totp(SECRETS['admin@example.com'])!='000000' else '111111'})
    ok('adding a device needs a current authenticator code', st==400 and 'publicKey' not in j, j)
    ok('…and a session', Rc().req('/api/hq/me/passkey/options','POST',{'code':'123456'})[0]==401)
    st,j,_=o.req('/api/hq/me/passkey/options','POST',{'code':next_code('admin@example.com')}); po=j['publicKey']
    ok('options: fingerprint required, the key lives on the device, for this address', st==200 and po['rp']=={'id':'localhost','name':'More Life HQ'} and po['authenticatorSelection']['userVerification']=='required' and po['authenticatorSelection']['residentKey']=='required' and unb(po['user']['id'])==b'owner' and po['user']['name']=='admin@example.com' and len(unb(po['challenge']))==32 and po['excludeCredentials']==[], po)
    mac=Device()
    ok('an answer made on another site is refused', o.req('/api/hq/me/passkey','POST',mac.create(po, origin='https://evil.example'))[0]==400)
    ok('the challenge was used up by that try', o.req('/api/hq/me/passkey','POST',mac.create(po))[0]==400)
    def add(c, dev, email='admin@example.com', **k):
        p=c.req('/api/hq/me/passkey/options','POST',{'code':next_code(email)})[1]['publicKey']; return c.req('/api/hq/me/passkey','POST',dev.create(p, **k)), p
    (st,j,_),_=add(o, Device(), flags=0x41); ok('a device that did not check the fingerprint is not added', st==400 and 'doğrulama' in j['error'], j)
    (st,j,_),_=add(o, mac); pid=j['passkey']['id']
    ok('the Mac is added', st==201 and j['passkey']['name']=='Mac · Chrome' and len(j['passkeys'])==1 and 'jwk' not in J.dumps(j) and b64(mac.id) not in J.dumps(j), j)
    (st,j,_),p2=add(o, mac); ok('the same device is not added twice', st==400 and 'zaten' in j['error'] and p2['excludeCredentials']==[{'type':'public-key','id':b64(mac.id)}], j)
    sec=o.req('/api/hq/me/security')[1]['passkeys']; ok('Güvenlik lists it, not used yet', len(sec)==1 and sec[0]['name']=='Mac · Chrome' and sec[0]['lastAt']=='')

    # ---------- signing in with it ----------
    q=opts(); ok('sign-in options need no e-mail and ask for the fingerprint', q['rpId']=='localhost' and q['userVerification']=='required' and q['allowCredentials']==[] and len(unb(q['challenge']))==32, q)
    st,j,c=signin(mac, uid='owner'); cookie=J.loads(base64.urlsafe_b64decode(c.cookie.split('=',1)[1].split('.')[0]+'==')) if c.cookie else {}
    ok('one touch signs the owner in: no password, no code', st==200 and c.req('/api/hq/session')[1]['role']=='owner' and cookie.get('m')==1 and cookie.get('u')=='owner', j)
    ok('the HQ page opens for that session', 'More Life HQ — Giriş' not in c.req('/hq',raw=True)[1] and 'More Life HQ — Giriş' in Rc().req('/hq',raw=True)[1])
    ok('Güvenlik shows when it was last used', o.req('/api/hq/me/security')[1]['passkeys'][0]['lastAt']!='')
    a=c.req('/api/hq/audit')[1]['entries']
    ok('record: added the device, signed in with the fingerprint', any(x['action']=='Parmak iziyle giriş için cihaz ekledi' and x.get('target')=='Mac · Chrome' for x in a) and any(x['action']=='Giriş yaptı' and 'Parmak iziyle · Mac · Chrome' in (x.get('detail') or '') for x in a), [(x['action'],x.get('target'),x.get('detail')) for x in a[:4]])

    # ---------- what does not sign in ----------
    ok('without the fingerprint check: refused', signin(mac, flags=0x01)[0]==401)
    ok('signed by another key: refused', signin(mac, key=Device().key)[0]==401)
    ok('an answer made on another site: refused', signin(mac, origin='https://morelife.events.evil.example')[0]==401)
    ok('a key made for another address: refused', signin(mac, rp='evil.example')[0]==401)
    ok('a registration answer is not a sign-in', signin(mac, typ='webauthn.create')[0]==401)
    st,j,c=signin(Device()); ok('a device HQ does not know: refused, told to use the password', st==401 and 'kayıtlı değil' in j['error'] and not c.cookie, j)
    ok('a key that claims to be someone else: refused', signin(mac, uid='someone-else')[0]==401)
    c=Rc(); q=opts(c); d=mac.get(q); ok('first answer to a challenge works', c.req('/api/hq/passkey/login','POST',d)[0]==200)
    ok('the same answer again does not (no replay)', Rc().req('/api/hq/passkey/login','POST',d)[0]==401)
    ok('a made-up challenge: refused', Rc().req('/api/hq/passkey/login','POST',mac.get({'challenge':b64(os.urandom(32))}))[0]==401)
    ok('rubbish: refused, no crash', Rc().req('/api/hq/passkey/login','POST',{'id':'x','clientDataJSON':'!!','authenticatorData':'','signature':''})[0]==401 and Rc().req('/api/hq/passkey/login','POST',{})[0]==401)
    ok('requests from another site are refused', C._req(Rc(),'/api/hq/passkey/options','POST',{},{'x-hq':''})[0]==403 and C._req(Rc(),'/api/hq/passkey/options','POST',{},{'origin':'https://evil.example'})[0]==403)
    stale=stored('pkChal/'+opts()['challenge'], lambda r: r.update(exp='2020-01-01T00:00:00.000Z'))
    old=[k for k in os.listdir(ROOT+'/.data') if k.startswith('pkChal')]; opts()
    ok('abandoned challenges are cleared away', len([k for k in os.listdir(ROOT+'/.data') if k.startswith('pkChal')])<=len(old))

    # ---------- a security key that counts its uses ----------
    yk=Device(counts=True); (st,j,_),_=add(o, yk, name='Güvenlik anahtarı'); ok('a second device is added', st==201 and len(j['passkeys'])==2)
    ok('it signs in', signin(yk)[0]==200)
    yk.n-=2; st,j,c=signin(yk); ok('a counter that went backwards is refused (copied key)', st==401 and not c.cookie, j)
    ok('record: the refusal is written down', any(x['action']=='Parmak iziyle giriş reddedildi' for x in o.req('/api/hq/audit')[1]['entries']))
    yk.n+=5; ok('the real device, counting on, still signs in', signin(yk)[0]==200)

    # ---------- a team member ----------
    st,j,_=o.req('/api/hq/team','POST',{'name':'Deniz Kaya','email':'deniz@example.com','role':'viewer'}); mid=j['member']['id']; t=j['setupUrl'].split('kur=')[1]
    m=Rc(); m.req('/api/hq/setup','POST',{'t':t,'password':'deniz-password-1'}); ok('member signed in', m.req('/api/hq/session')[1]['role']=='viewer')
    ph=Device(); (st,j,_),p=add(m, ph, email='deniz@example.com', name='iPhone · Safari'); ok('a member adds their own device', st==201 and unb(p['user']['id']).decode()==mid and len(j['passkeys'])==1, j)
    st,j,c=signin(ph, uid=mid); ok('and signs in as themselves, with their own role', st==200 and c.req('/api/hq/session')[1]['role']=='viewer' and c.req('/api/hq/session')[1]['email']=='deniz@example.com')
    ok('a member cannot remove someone else’s device', m.req('/api/hq/me/passkey/'+pid,'DELETE')[0]==404 and len(o.req('/api/hq/me/security')[1]['passkeys'])==2)
    o.req('/api/hq/team/'+mid,'PUT',{'active':False}); ok('a switched-off member’s fingerprint does not sign in', signin(ph)[0]==401)
    o.req('/api/hq/team/'+mid,'PUT',{'active':True}); ok('switched back on: it does', signin(ph)[0]==200)
    o.req('/api/hq/team/'+mid+'/mfa-reset','POST',{}); ok('resetting a member’s authenticator removes their devices too', signin(ph)[0]==401 and not os.path.exists(ROOT+'/.data/passkey%2F'+mid) and not any(k.startswith('pkId') and J.load(open(ROOT+'/.data/'+k))['uid']==mid for k in os.listdir(ROOT+'/.data')))

    # ---------- other sessions, removing, backups ----------
    st,j,c=signin(mac); o.req('/api/hq/me/signout-others','POST',{})
    ok('“close other sessions” ends a fingerprint session too', c.req('/api/hq/session')[0]==401 and o.req('/api/hq/session')[0]==200)
    ok('and the device can sign in again afterwards', signin(mac)[0]==200)
    bk=o.req('/api/hq/backups','POST',{})[1]['backup']; keys=list(o.req('/api/hq/backups/'+bk['id']+'/download')[1]['records'].keys())
    ok('backups hold no passkeys', not any(k.startswith(('passkey/','pkId/','pkChal/')) for k in keys), [k for k in keys if 'pk' in k or 'passkey' in k][:3])
    rec=J.load(open(ROOT+'/.data/passkey%2Fowner')); ok('only public keys are stored', all(set(k['jwk'])<={'kty','crv','x','y','n','e'} for k in rec['keys']) and 'x' in rec['keys'][0]['jwk'])
    st,j,_=o.req('/api/hq/me/passkey/'+pid,'DELETE'); ok('the Mac is removed', st==200 and j['name']=='Mac · Chrome' and len(j['passkeys'])==1, j)
    ok('a removed device no longer signs in', signin(mac)[0]==401)
    ok('the password and the code still do', (lambda c: c.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})[0]==200 and c.req('/api/hq/session')[0]==200)(Rc()))
    stored('passkey/owner', lambda r: r['keys'].extend(dict(r['keys'][0], pid='pad%d' % i, id=b64(os.urandom(20)), name='Cihaz %d' % i) for i in range(7)))
    st,j,_=o.req('/api/hq/me/passkey/options','POST',{'code':next_code('admin@example.com')}); ok('at most eight devices per person', st==400 and '8' in j['error'] and len(o.req('/api/hq/me/security')[1]['passkeys'])==8, j)
    ok('an access key cannot touch passkeys', C().req('/api/hq/me/security',headers={'authorization':'Bearer '+o.req('/api/hq/keys','POST',{'name':'Jarvis','role':'manager'})[1]['secret'],'x-hq':''})[0]==403)
finally:
    srv.terminate(); shutil.rmtree(ROOT+'/.data-backups', ignore_errors=True)
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
