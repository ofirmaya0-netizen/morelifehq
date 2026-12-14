# Advent calendar (/advent): page served, a door's content stays on the server until its day, preview is for HQ only (python3 tests/advent.py).
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    st,t,_=anon.req('/advent',raw=True); ok('advent page served', st==200 and '/api/public/advent' in t and 'Plus One' not in t, st)
    st,j,_=anon.req('/api/public/advent'); d=j['doors']; n=j['today']
    ok('24 doors in order', st==200 and [x['day'] for x in d]==list(range(1,25)), st)
    ok('doors after today carry nothing but their number', all(set(x)<={'day','open','soon'} and not x['open'] for x in d if x['day']>n), n)
    ok('draft doors stay shut and empty for guests', all(not x['open'] and 'title' not in x for x in d if x.get('soon')), d)
    st,j,_=anon.req('/api/public/advent?preview=1&day=24'); ok('preview without a session shows nothing more', j['today']==n and not j['preview'], j['today'])
    st,j,_=a.req('/api/public/advent?preview=1&day=24'); ok('HQ preview opens every door, drafts marked', j['preview'] and all(x['open'] and x['title'] for x in j['doors']) and any(x.get('draft') for x in j['doors']), j['today'])
    st,j,_=a.req('/api/public/advent?preview=1&day=3'); ok('HQ preview can pick a day', [x['open'] for x in j['doors']][:4]==[True,True,True,False], j['today'])
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); sys.exit(0 if all(R) else 1)
