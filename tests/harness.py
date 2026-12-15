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
        if data is not None: d=json.dumps(data).encode(); h['content-type']='application/json'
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
R=[]
def ok(name, cond, extra=''):
    R.append(bool(cond)); print(('PASS ' if cond else 'FAIL ')+name+((' — '+str(extra)[:300]) if not cond and extra!='' else ''))
def start():
    shutil.rmtree(ROOT+'/.data', ignore_errors=True); shutil.rmtree(ROOT+'/.data-backups', ignore_errors=True)
    env=dict(os.environ, **({'HQ_BLOBS_TEST':'1'} if os.environ.get('BLOBS') else {}), HQ_ADMIN_EMAIL='admin@example.com', HQ_ADMIN_PASSWORD='test-password-123', HQ_PAYMENTS_TEST='1', PORT='8888')
    for k in ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy']: env.pop(k,None)
    p=subprocess.Popen(['node','scripts/dev-server.mjs'],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=open('/tmp/dev.err','w')); time.sleep(1.5); return p
