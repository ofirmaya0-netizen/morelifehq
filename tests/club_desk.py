# The member's page on a phone and on a computer: two layouts from one page (python3 tests/club_desk.py)
import sys, os, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
from playwright.sync_api import sync_playwright
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'}); D=lambda n:(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3,days=n)).strftime('%Y-%m-%d')
    a.req('/api/hq/club/settings','PUT',{'enabled':True,'open':True,'name':'More Life Club','founding':0,'terms':'x','prices':{'u25':{'m3':4500,'m12':15000},'std':{'m3':6000,'m12':20000}},'entries':{'m3':2,'m12':6},'desk':{'on':True,'name':'The Keys'}})
    t=a.req('/api/hq/club/members','POST',dict(firstName='Ada',lastName='Uye',email='ada@x.com',phone='+905329990022',birthDate='1990-01-01',gender='female',plan='m12'))[1]['member']['url'].split('=')[1]
    for n in range(4):
        e=a.req('/api/hq/events','POST',{'title':'Gece %d'%n,'date':D(5+n),'time':'22:00','venue':'V','city':'Istanbul','visibility':'public'})[1]['event']['id']; a.req('/api/hq/events/'+e+'/publish','POST',{}); a.req('/api/hq/club/events/'+e,'PUT',{'on':True,'quota':10,'note':''})
    with sync_playwright() as pw:
        b=pw.chromium.launch()
        def look(w):
            p=b.new_context(viewport={'width':w,'height':900},locale='tr-TR',reduced_motion='reduce').new_page(); bad=[]; p.on('pageerror',lambda x:bad.append(str(x))); p.goto(B+'/member?t='+t); p.wait_for_selector('.show .night')
            box=lambda s:p.locator(s).first.bounding_box(); r={'bar':box('#tabs')['y'],'brand':p.locator('#tabs .brand').is_visible(),'nights':p.evaluate("[...document.querySelectorAll('.show .night')].filter(x=>{const r=x.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth}).length")}; wide=[]
            for k in ('nights','card','desk','me','map'): p.click('#tabs [data-tab=%s]'%k); p.wait_for_timeout(500); wide+=[k] if p.evaluate('document.documentElement.scrollWidth>innerWidth') else []
            p.wait_for_selector('.pmap'); r['map']=box('#map')['x']; r['deck']=box('.pcards')['width']; p.click('#tabs [data-tab=desk]'); p.click('[data-ask=table]'); r['field']=box('#w-place')['width']; r['wide']=wide; r['bad']=bad; p.close(); return r
        m,c=look(390),look(1440); b.close()
    ok('nothing breaks or runs over the edge', not (m['bad'] or c['bad'] or m['wide'] or c['wide']), (m,c))
    ok('phone: the bar at the bottom, one night at a time, the map across the screen', m['bar']>700 and not m['brand'] and m['nights']==1 and m['map']==0 and m['deck']==390, m)
    ok('computer: names at the top, every night in view, the places beside the map', c['bar']==0 and c['brand'] and c['nights']==4 and c['map']>=400 and c['deck']<500, c)
    ok('the place can be typed in the concierge’s form', m['field']>300 and c['field']>400, (m['field'],c['field']))
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
