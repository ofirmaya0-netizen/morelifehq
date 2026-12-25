import json, os, subprocess, time, shutil, urllib.request, urllib.error, sys, threading, hmac, hashlib, struct, base64
B='http://localhost:8888'; ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Two-step sign-in: the authenticator key each test account set up, and the last 30-second step it used (a code works once).
SECRETS={}; LAST={}
def totp(secret, step=None):
    key=base64.b32decode(secret.replace(' ','')+'='*(-len(secret.replace(' ',''))%8))
    h=hmac.new(key, struct.pack('>Q', int(time.time()//30) if step is None else step), hashlib.sha1).digest(); o=h[-1]&15
    return str((((h[o]&127)<<24)|(h[o+1]<<16)|(h[o+2]<<8)|h[o+3])%1000000).zfill(6)
def next_code(email):
    while True:  # the server takes the current step or one either side, each once
        now=int(time.time()//30); st=max(now-1, LAST.get(email,-1)+1)
        if st<=now+1: LAST[email]=st; return totp(SECRETS[email], st)
        time.sleep(1)
# Since December 2026 every guest form asks for first and last name, e-mail, phone, date of birth and gender (and the +1s'
# names, phones and genders). Older tests post only what they are about; the person is completed here the way a guest
# would fill the form. A test about the rule itself sends `_raw: True` and gets exactly what it wrote.
PERSON_FORMS=('/api/public/rsvp','/api/public/checkout','/api/public/waitlist','/api/public/enquiries')
def _ph(seed): return '+905'+str(int(hashlib.md5(seed.encode()).hexdigest(),16))[-9:]
def _split(n):
    w=str(n or '').split()
    return (' '.join(w[:-1]), w[-1]) if len(w)>1 else ((w[0] if w else ''), 'Test')
def person(path, data):
    if not isinstance(data, dict) or path not in PERSON_FORMS: return data
    d=dict(data)
    if d.pop('_raw', False): return d
    if path=='/api/public/enquiries' and not (d.get('kind') in ('community','table') or d.get('analyticsPath')=='/links'): return d
    if 'firstName' not in d and 'lastName' not in d: d['firstName'], d['lastName'] = _split(d['name']) if d.get('name') else ('Test', 'Guest')
    d.setdefault('birthDate','1990-06-15'); d.setdefault('gender','female')
    if 'phone' not in d and d.get('email'): d['phone']=_ph(d['email'])
    if 'guestPeople' not in d and d.get('guestNames'):
        ph=d.get('guestPhones') or []
        # numbers given by the test are kept as written (an empty one too); none given: each guest gets one
        d['guestPeople']=[dict(zip(('firstName','lastName'), _split(n)), phone=(ph[k] if k<len(ph) else '') if 'guestPhones' in d else _ph(str(d.get('email',''))+'+'+str(k)), gender='male') for k,n in enumerate(d['guestNames'])]
    return d
# A record in the local store changed in place, the way requests made before a rule look (fn edits the dict).
def stored(key, fn):
    import urllib.parse as _u
    f=os.path.join(ROOT,'.data',_u.quote(key, safe='')); r=json.load(open(f)); fn(r); json.dump(r, open(f,'w')); return r
class C:
    def __init__(s): s.cookie=''; s.auto_mfa=True
    def req(s, path, method='GET', data=None, headers=None, raw=False):
        st,j,h=s._req(path, method, data, headers, raw)
        # a correct password answers with the authenticator step; tests sign in through it like a person with the app
        if getattr(s,'auto_mfa',True) and method=='POST' and path in ('/api/hq/login','/api/hq/setup') and st==200 and isinstance(j,dict) and j.get('step') in ('setup','code'):
            email=(j.get('account') or (data or {}).get('email','')).strip().lower()
            if j['step']=='setup': SECRETS[email]=j['key'].replace(' ',''); LAST.pop(email,None)
            return s._req('/api/hq/login/code','POST',{'ticket':j['ticket'],'code':next_code(email)})
        return st,j,h
    def _req(s, path, method='GET', data=None, headers=None, raw=False):
        h={'x-hq':'1','user-agent':'Mozilla/5.0 test'}; h.update(headers or {})
        if s.cookie: h['cookie']=s.cookie
        d=None
        if data is not None: d=json.dumps(person(path.split('?')[0], data)).encode(); h['content-type']='application/json'
        r=urllib.request.Request(B+path, data=d, method=method, headers=h)
        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*a,**k): return None
        op=urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedir)
        try: resp=op.open(r)
        except urllib.error.HTTPError as e: resp=e
        body=resp.read(); sc=resp.headers.get('set-cookie')
        if sc and 'hq_s=' in sc: s.cookie=sc.split(';')[0]
        txt=body.decode('utf8','replace')
        try: j=json.loads(txt)
        except Exception: j=None
        return resp.status, (txt if raw or j is None else j), resp.headers
# Tables are approved first and paid with the link that follows: HQ approves the request of this e-mail, the guest opens
# the payment from their link. Answers like the payment route does: (status, { url }, headers).
def approve_pay(a, guest, email, split=1, **kw):
    q=next(x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['email']==email and x['kind']=='table' and x['status']!='done')
    st,j,h=a.req('/api/hq/enquiries/'+q['id']+'/confirm','POST',{'pay':'link','again':True})
    if st!=200 or not j.get('offered'): return st,j,h
    return guest.req('/api/public/table-offer','POST',{'t':j['enquiry']['offer']['token'],'action':'pay','terms':True,'split':split,**kw},headers={'x-test-ip':email})
R=[]
def ok(name, cond, extra=''):
    R.append(bool(cond)); print(('PASS ' if cond else 'FAIL ')+name+((' — '+str(extra)[:300]) if not cond and extra!='' else ''))
def start():
    shutil.rmtree(ROOT+'/.data', ignore_errors=True); shutil.rmtree(ROOT+'/.data-backups', ignore_errors=True)
    env=dict(os.environ, **({'HQ_BLOBS_TEST':'1'} if os.environ.get('BLOBS') else {}), HQ_ADMIN_EMAIL='admin@example.com', HQ_ADMIN_PASSWORD='test-password-123', HQ_PAYMENTS_TEST='1', PORT='8888')
    for k in ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy']: env.pop(k,None)
    p=subprocess.Popen(['node','scripts/dev-server.mjs'],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=open('/tmp/dev.err','w')); time.sleep(1.5); return p
