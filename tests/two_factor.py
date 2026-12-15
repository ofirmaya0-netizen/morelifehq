# Two-step sign-in: password, then the authenticator code (or a recovery code) (python3 tests/two_factor.py)
import sys, os, json as J, base64, hmac, hashlib, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
os.environ.pop('HQ_2FA_RESET', None)
srv=start()
N=[0]
class Rc(C):  # each client from its own address, so the per-address sign-in limits stay out of the way
    def __init__(s, auto=False): C.__init__(s); s.auto_mfa=auto; N[0]+=1; s.ip='10.%d.%d.%d' % (N[0]//65536%256, N[0]//256%256, N[0]%256)
    def _req(s, path, method='GET', data=None, headers=None, raw=False):
        h={'x-test-ip':s.ip}; h.update(headers or {}); return C._req(s, path, method, data, h, raw)
def raw(): return Rc()  # stops at the authenticator step, like a person without the phone
def owner_login(c, pw='test-password-123'): return c.req('/api/hq/login','POST',{'email':'admin@example.com','password':pw})
try:
    # ---------- first sign-in: the owner sets up the authenticator ----------
    o=raw(); st,j,_=owner_login(o)
    ok('password alone signs nothing in', st==200 and j['step']=='setup' and not o.cookie and o.req('/api/hq/session')[0]==401, j.get('step'))
    ok('setup gives a QR, the key and the otpauth link', j['qr'].startswith('data:image/png;base64,') and j['uri'].startswith('otpauth://totp/More%20Life%20HQ%3Aadmin%40example.com?secret=') and 'issuer=More%20Life%20HQ' in j['uri'] and len(j['key'].replace(' ',''))==32 and j['account']=='admin@example.com')
    key=j['key'].replace(' ',''); t1=j['ticket']
    st,r,_=o.req('/api/hq/login/code','POST',{'ticket':t1,'code':'000000' if totp(key)!='000000' else '111111'}); ok('wrong first code refused, tries left', st==400 and r['left']==4 and not o.cookie, r)
    SECRETS['admin@example.com']=key; LAST.pop('admin@example.com',None)
    st,r,_=o.req('/api/hq/login/code','POST',{'ticket':t1,'code':next_code('admin@example.com')})
    ok('right code signs in, ten recovery codes once', st==200 and o.cookie and len(r['recovery'])==10 and all(len(x)==11 and x[5]=='-' for x in r['recovery']) and o.req('/api/hq/session')[1]['role']=='owner', r)
    rec=r['recovery']; first=LAST['admin@example.com']; ok('ticket is used up', o.req('/api/hq/login/code','POST',{'ticket':t1,'code':'123456'})[0]==401)
    cookie=J.loads(base64.urlsafe_b64decode(o.cookie.split('=',1)[1].split('.')[0]+'=='))
    ok('the session says it passed the code step', cookie.get('m')==1, cookie)

    # ---------- sessions from before two-step sign-in end ----------
    sec=J.load(open(ROOT+'/.data/'+'config%2FsessionSecret'))['v']
    def forge(payload):
        b=base64.urlsafe_b64encode(J.dumps(payload).encode()).decode().rstrip('='); s=base64.urlsafe_b64encode(hmac.new(sec.encode(), b.encode(), hashlib.sha256).digest()).decode().rstrip('=')
        c=C(); c.cookie='hq_s='+b+'.'+s; return c
    old=forge({'e':'admin@example.com','u':'owner','x':int(time.time())+3600})
    ok('an old cookie (no code step) is refused', old.req('/api/hq/session')[0]==401 and 'Giriş yap' in old.req('/hq',raw=True)[1])
    ok('the same cookie with the step mark works (control)', forge({'e':'admin@example.com','u':'owner','v':0,'m':1,'x':int(time.time())+3600}).req('/api/hq/session')[0]==200)

    # ---------- the next sign-in asks for the code ----------
    c=raw(); st,j,_=owner_login(c); ok('second sign-in asks for the code', st==200 and j['step']=='code' and j['recoveryLeft']==10 and 'qr' not in j and 'key' not in j, j)
    used=totp(key, first)  # the code the setup just used
    st,r,_=c.req('/api/hq/login/code','POST',{'ticket':j['ticket'],'code':used}); ok('a code works once (no replay)', st==400 and not c.cookie, r)
    st,r,_=c.req('/api/hq/login/code','POST',{'ticket':j['ticket'],'code':next_code('admin@example.com')}); ok('a fresh code signs in', st==200 and c.cookie and r['recovery'] is None)
    # five wrong codes and the password has to be typed again
    c=raw(); t=owner_login(c)[1]['ticket']
    for i in range(5): st,r,_=c.req('/api/hq/login/code','POST',{'ticket':t,'code':'12345'+str(i)})
    ok('fifth wrong code says one more try ends it', st==400 and r['left']==0, r)
    st,r,_=c.req('/api/hq/login/code','POST',{'ticket':t,'code':next_code('admin@example.com')}); ok('sixth try: ticket closed even with a right code', st==429 and r['restart'] is True and not c.cookie, r)
    acts=[(x['name'],x['action'],x['detail']) for x in o.req('/api/hq/audit')[1]['entries']]
    ok('record: five wrong codes are written down', any(x[1]=='Doğrulama kodunu 5 kez hatalı girdi' for x in acts), acts[:5])
    ok('unknown ticket asks to start again', raw().req('/api/hq/login/code','POST',{'ticket':'nope','code':'123456'})[1].get('restart') is True)
    # recovery code: works once
    c=raw(); t=owner_login(c)[1]['ticket']; st,r,_=c.req('/api/hq/login/code','POST',{'ticket':t,'code':rec[0].upper().replace('-',' ')})
    ok('a recovery code signs in (case and spaces do not matter)', st==200 and c.cookie and r['recoveryLeft']==9, r)
    c=raw(); t=owner_login(c)[1]['ticket']; ok('the same recovery code does not work twice', c.req('/api/hq/login/code','POST',{'ticket':t,'code':rec[0]})[0]==400)
    acts=[(x['action'],x['detail']) for x in o.req('/api/hq/audit')[1]['entries']]
    ok('record: sign-in with a recovery code', ('Giriş yaptı','Kurtarma koduyla · 9 kod kaldı') in acts, acts[:6])

    # ---------- signed in: own security ----------
    st,s,_=o.req('/api/hq/me/security'); ok('security: on, 9 recovery codes, owner sees the reset variable', st==200 and s['mfa']['on'] and s['mfa']['recoveryLeft']==9 and s['resetVar']=='HQ_2FA_RESET', s)
    ok('new recovery codes need a current code', o.req('/api/hq/me/recovery','POST',{'code':'000000'})[0]==400)
    st,r,_=o.req('/api/hq/me/recovery','POST',{'code':next_code('admin@example.com')}); rec2=r.get('recovery',[])
    ok('ten new recovery codes; the old ones stop working', st==200 and len(rec2)==10 and o.req('/api/hq/me/security')[1]['mfa']['recoveryLeft']==10)
    c=raw(); t=owner_login(c)[1]['ticket']; ok('an old recovery code is refused', c.req('/api/hq/login/code','POST',{'ticket':t,'code':rec[1]})[0]==400)
    # moving to a new phone
    ok('moving needs the old phone’s code', o.req('/api/hq/me/authenticator','POST',{'code':'000000'})[0]==400)
    st,mv,_=o.req('/api/hq/me/authenticator','POST',{'code':next_code('admin@example.com')}); nkey=mv['key'].replace(' ','')
    ok('new key and QR for the new phone', st==200 and nkey!=key and mv['qr'].startswith('data:image/png'))
    ok('a wrong code from the new phone changes nothing', o.req('/api/hq/me/authenticator/confirm','POST',{'ticket':mv['ticket'],'code':totp(key)})[0]==400)
    st,_,_=o.req('/api/hq/me/authenticator/confirm','POST',{'ticket':mv['ticket'],'code':totp(nkey)}); ok('new phone confirmed', st==200)
    SECRETS['admin@example.com']=nkey; LAST['admin@example.com']=int(time.time()//30)
    c=raw(); t=owner_login(c)[1]['ticket']; ok('the old phone no longer works', c.req('/api/hq/login/code','POST',{'ticket':t,'code':totp(key)})[0]==400)
    ok('the new phone does', c.req('/api/hq/login/code','POST',{'ticket':t,'code':next_code('admin@example.com')})[0]==200)
    # signing out the other devices
    o2=Rc(True); owner_login(o2); ok('two owner sessions', o.req('/api/hq/session')[0]==200 and o2.req('/api/hq/session')[0]==200)
    ok('sign out the others: this one stays', o.req('/api/hq/me/signout-others','POST',{})[0]==200 and o.req('/api/hq/session')[0]==200 and o2.req('/api/hq/session')[0]==401)
    acts=[x['action'] for x in o.req('/api/hq/audit')[1]['entries']]
    ok('record: codes renewed, phone moved, sessions closed', {'Kurtarma kodlarını yeniledi','Doğrulayıcıyı yeni telefona taşıdı','Diğer cihazlardaki oturumları kapattı'}<=set(acts), acts[:8])

    # ---------- team members ----------
    st,j,_=o.req('/api/hq/team','POST',{'name':'Kapı Ali','email':'ali@x.com','role':'door'}); mid=j['member']['id']; tok=j['setupUrl'].split('kur=')[1]
    m=raw(); st,j,_=m.req('/api/hq/setup','POST',{'t':tok,'password':'uzun-bir-sifre-1'})
    ok('setup link: password saved, then the authenticator, no session yet', st==200 and j['step']=='setup' and j['account']=='ali@x.com' and not m.cookie, j.get('step'))
    ok('the link works once', raw().req('/api/hq/setup','POST',{'t':tok,'password':'uzun-bir-sifre-2'})[0]==404)
    SECRETS['ali@x.com']=j['key'].replace(' ',''); LAST.pop('ali@x.com',None)
    st,r,_=m.req('/api/hq/login/code','POST',{'ticket':j['ticket'],'code':next_code('ali@x.com')}); ok('member signed in after the code', st==200 and m.req('/api/hq/session')[1]['role']=='door')
    t=o.req('/api/hq/team')[1]; ali=[x for x in t['members'] if x['id']==mid][0]
    ok('team shows who has two-step on', ali['mfa']['on'] is True and t['owner']['mfa']['on'] is True and '"recovery"' not in J.dumps(t) and 'secret' not in J.dumps(t), ali)
    ok('a member cannot reset anyone’s authenticator', m.req('/api/hq/team/'+mid+'/mfa-reset','POST',{})[0]==403)
    m2=Rc(True); m2.req('/api/hq/login','POST',{'email':'ali@x.com','password':'uzun-bir-sifre-1'})
    ok('owner resets a lost phone: every session of theirs ends', o.req('/api/hq/team/'+mid+'/mfa-reset','POST',{})[0]==200 and m.req('/api/hq/session')[0]==401 and m2.req('/api/hq/session')[0]==401)
    st,j,_=raw().req('/api/hq/login','POST',{'email':'ali@x.com','password':'uzun-bir-sifre-1'}); ok('next sign-in sets up a new authenticator', st==200 and j['step']=='setup', j.get('step'))
    acts=[(x['action'],x['target']) for x in o.req('/api/hq/audit')[1]['entries']]
    ok('record: reset by the owner', ('Doğrulayıcısını sıfırladı','Kapı Ali') in acts)
    # many wrong passwords for one account lock that account for a while, whatever the address they come from
    for i in range(10): raw().req('/api/hq/login','POST',{'email':'ali@x.com','password':'yanlis-sifre-'+str(i)},headers={'x-test-ip':'10.0.0.'+str(i)})
    st,j,_=raw().req('/api/hq/login','POST',{'email':'ali@x.com','password':'uzun-bir-sifre-1'},headers={'x-test-ip':'10.0.1.1'})
    ok('ten wrong passwords: the account waits 15 minutes', st==429 and 'hesap' in j['error'], (st,j))
    ok('other accounts are not affected', owner_login(raw())[0]==200)
    # deleting a member removes their authenticator too
    o.req('/api/hq/team/'+mid,'DELETE',{}); ok('deleted member: authenticator gone', not os.path.exists(ROOT+'/.data/mfa%2F'+mid))

    # ---------- what never leaves the server ----------
    bk=o.req('/api/hq/backups','POST',{})[1]['backup']; st,dl,_=o.req('/api/hq/backups/'+bk['id']+'/download')
    keys=list(dl['records'].keys())
    ok('backups hold no authenticator keys, recovery codes or sign-in tickets', st==200 and not any(k.startswith(('mfa/','mfaTicket/','config/')) for k in keys), [k for k in keys if 'mfa' in k][:3])
    stored=J.load(open(ROOT+'/.data/mfa%2Fowner'))
    ok('the key is stored sealed, recovery codes only as hashes', nkey not in J.dumps(stored) and stored['secret'].count('.')==2 and not any(x in J.dumps(stored) for x in rec2), list(stored))
    ok('HQ page headers', C().req('/hq',raw=True)[2].get('x-content-type-options')=='nosniff')
    # access keys (Jarvis) are their own credential
    sk=o.req('/api/hq/keys','POST',{'name':'Jarvis','role':'viewer'})[1]['secret']
    ok('an access key still works without a code', C().req('/api/hq/events',headers={'authorization':'Bearer '+sk,'x-hq':''})[0]==200)

    # ---------- the owner's way back in: HQ_2FA_RESET ----------
    srv.terminate(); srv.wait()
    env=dict(os.environ, HQ_ADMIN_EMAIL='admin@example.com', HQ_ADMIN_PASSWORD='test-password-123', HQ_PAYMENTS_TEST='1', PORT='8888', HQ_2FA_RESET='kayboldu-1')
    for k in ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy']: env.pop(k,None)
    srv=subprocess.Popen(['node','scripts/dev-server.mjs'],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=open('/tmp/dev.err','w')); time.sleep(1.5)
    ok('after the restart the old session still works until the reset is used', o.req('/api/hq/session')[0]==200)
    st,j,_=owner_login(raw()); ok('HQ_2FA_RESET: the next sign-in sets up a new authenticator', st==200 and j['step']=='setup', j.get('step'))
    ok('and every owner session ended', o.req('/api/hq/session')[0]==401)
    SECRETS['admin@example.com']=j['key'].replace(' ',''); LAST.pop('admin@example.com',None)
    c=raw(); st,_,_=c.req('/api/hq/login/code','POST',{'ticket':j['ticket'],'code':next_code('admin@example.com')}); ok('owner back in', st==200)
    st,j,_=owner_login(raw()); ok('the same value resets only once', j['step']=='code', j.get('step'))
    acts=[x['action'] for x in c.req('/api/hq/audit')[1]['entries']]
    ok('record: the reset is written down', 'Doğrulayıcısı HQ_2FA_RESET ile sıfırlandı' in acts)
finally:
    srv.terminate(); shutil.rmtree(ROOT+'/.data-backups', ignore_errors=True)
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
