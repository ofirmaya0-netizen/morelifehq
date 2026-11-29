# Access keys: a program (Jarvis) uses the admin API with a key instead of a browser session (python3 tests/access_keys.py)
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv=start()
try:
    a=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    class K(C):
        def __init__(s,key): s.cookie=''; s.key=key
        def req(s,path,method='GET',data=None,headers=None,raw=False):
            h={'authorization':'Bearer '+s.key,'x-hq':''}; h.update(headers or {}); return C.req(s,path,method,data,h,raw)
    ok('anon cannot list keys', C().req('/api/hq/keys')[0]==401)
    ok('name required', a.req('/api/hq/keys','POST',{'name':'','role':'viewer'})[0]==400)
    ok('owner role refused', a.req('/api/hq/keys','POST',{'name':'J','role':'owner'})[0]==400)
    st,j,_=a.req('/api/hq/keys','POST',{'name':'Jarvis','role':'viewer'}); kid=j['key']['id']; sec=j['secret']
    ok('key created, shown once', st==201 and sec.startswith('mlhq_') and len(sec)>40 and 'hash' not in j['key'] and j['key']['hint']==sec[-4:], j)
    st,l,_=a.req('/api/hq/keys'); ok('list never carries the key', st==200 and len(l['keys'])==1 and sec not in str(l) and 'hash' not in l['keys'][0], l)
    k=K(sec)
    st,me,_=k.req('/api/hq/session'); ok('key session: name and role', st==200 and me['name']=='Jarvis' and me['role']=='viewer', me)
    ok('viewer key reads', k.req('/api/hq/summary')[0]==200 and k.req('/api/hq/events')[0]==200)
    ok('viewer key changes nothing', k.req('/api/hq/tasks','POST',{'title':'t'})[0]==403)
    ok('wrong key refused', K(sec[:-1]+('a' if sec[-1]!='a' else 'b')).req('/api/hq/summary')[0]==401)
    ok('key does not open the HQ page', 'login' in k.req('/hq',raw=True)[1].lower() or 'şifre' in k.req('/hq',raw=True)[1].lower())
    ok('role change is immediate', a.req('/api/hq/keys/'+kid,'PUT',{'role':'manager'})[0]==200 and k.req('/api/hq/session')[1]['role']=='manager')
    st,t,_=k.req('/api/hq/tasks','POST',{'title':'Jarvis görevi'}); ok('manager key writes without a browser origin header', st==201, t)
    ok('key cannot reach keys, team, backups', [k.req(p)[0] for p in ['/api/hq/keys','/api/hq/team','/api/hq/backups']]==[403,403,403])
    ok('key cannot mint a key', k.req('/api/hq/keys','POST',{'name':'x','role':'manager'})[0]==403)
    au=a.req('/api/hq/audit')[1]['entries']
    ok('change is logged under the key name', any(x['name']=='Jarvis' and x['uid']=='key:'+kid and 'Görev' in x['action'] for x in au), au[:3])
    ok('key creation is logged', any('Erişim anahtarı oluşturdu' in x['action'] and x['target']=='Jarvis' for x in au), au[:5])
    ok('audit filter by key', all(x['uid']=='key:'+kid for x in a.req('/api/hq/audit?uid=key:'+kid)[1]['entries']) and len(a.req('/api/hq/audit?uid=key:'+kid)[1]['entries'])>=1)
    ok('switch off', a.req('/api/hq/keys/'+kid,'PUT',{'active':False})[0]==200 and k.req('/api/hq/summary')[0]==401)
    ok('switch on', a.req('/api/hq/keys/'+kid,'PUT',{'active':True})[0]==200 and k.req('/api/hq/summary')[0]==200)
    ok('seen time recorded', a.req('/api/hq/keys')[1]['keys'][0]['lastUsedAt']!='')
    # a backup neither carries keys nor removes them on restore
    st,b,_=a.req('/api/hq/backups','POST',{}); dl=a.req('/api/hq/backups/'+b['backup']['id']+'/download',raw=True)[1]
    ok('backup holds no key records', 'apikey' not in dl)
    ok('delete', a.req('/api/hq/keys/'+kid,'DELETE',{})[0]==200 and k.req('/api/hq/summary')[0]==401 and a.req('/api/hq/keys')[1]['keys']==[])
    ok('a session cookie still needs the origin header', C.req(a,'/api/hq/tasks','POST',{'title':'x'},{'x-hq':''})[0]==403)
finally:
    srv.terminate()
print(sum(R),'/',len(R)); sys.exit(0 if all(R) else 1)
