# CRM: filtering by several tags at once, and an audience that is the union of other audiences (python3 tests/audience_merge.py)
import sys, os, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv=start()
try:
    a=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    P=[('Ada','ada@x.com','vip, bodrum'),('Bora','bora@x.com','vip'),('Cem','cem@x.com','bodrum'),('Derin','derin@x.com','istanbul'),('Ece','ece@x.com','basın')]
    for n,e,t in P: a.req('/api/hq/contacts','POST',{'name':n+' Test','email':e,'tags':t})
    q=lambda tags: a.req('/api/hq/contacts?limit=100&offset=0'+''.join('&tag='+urllib.parse.quote(t) for t in tags))[1]
    ok('no tag: everyone', q([])['matched']==5)
    ok('one tag', q(['vip'])['matched']==2)
    ok('two tags: anyone with either, counted once', q(['vip','bodrum'])['matched']==3 and q(['istanbul','basın'])['matched']==2, q(['vip','bodrum']))
    st,body,_=a.req('/api/hq/contacts.csv?tag=vip&tag=istanbul',raw=True); ok('the export follows the same filter', st==200 and body.count('@x.com')==3, body[:200])
    mk=lambda name,rules: a.req('/api/hq/audiences','POST',{'name':name,'rules':rules})
    vip=mk('VIP',{'tags':['vip']})[1]['audience']['id']; ist=mk('İstanbul',{'tags':['istanbul']})[1]['audience']['id']
    st,j,_=mk('VIP + İstanbul',{'union':[vip,ist]}); u=j['audience']['id']; ok('merged audience is saved with its parts', st==201 and j['audience']['rules']['union']==[vip,ist], j)
    L={x['name']:x for x in a.req('/api/hq/audiences')[1]['audiences']}; ok('its size is the union, each person once', L['VIP + İstanbul']['count']==3 and L['VIP']['count']==2 and L['İstanbul']['count']==1, L)
    ok('members listed', sorted(m['name'] for m in a.req('/api/hq/audiences/'+u)[1]['members'])==['Ada Test','Bora Test','Derin Test'])
    a.req('/api/hq/contacts','POST',{'name':'Feza Test','email':'feza@x.com','tags':'istanbul'}); ok('someone who joins a part joins the merge', a.req('/api/hq/audiences/'+u)[1]['audience']['count']==4)
    ok('rules on top of the merge still narrow it', a.req('/api/hq/audiences/preview','POST',{'rules':{'union':[vip,ist],'exclude':['bodrum']}})[1]['count']==3)
    ok('cannot merge with itself', a.req('/api/hq/audiences/'+u,'PUT',{'rules':{'union':[u,vip]}})[0]==400)
    ok('unknown part is refused', mk('Bozuk',{'union':['nope']})[0]==400)
    a.req('/api/hq/audiences/'+vip,'PUT',{'rules':{'union':[u]}}); ok('a loop between two merges does not hang', a.req('/api/hq/audiences')[0]==200)
    a.req('/api/hq/audiences/'+vip,'PUT',{'rules':{'tags':['vip']}}); a.req('/api/hq/audiences/'+ist,'DELETE'); ok('a deleted part simply drops out', a.req('/api/hq/audiences/'+u)[1]['audience']['count']==2)
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
