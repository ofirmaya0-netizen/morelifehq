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
            p=b.new_context(viewport={'width':w,'height':900},locale='tr-TR',reduced_motion='reduce').new_page(); bad=[]; p.on('pageerror',lambda x:bad.append(str(x))); p.goto(B+'/member?t='+t); p.wait_for_selector('.show .night',state='attached')
            box=lambda s:p.locator(s).first.bounding_box(); r={'bar':box('#tabs')['y'],'brand':p.locator('#tabs .brand').is_visible(),'rail':box('#tabs')['width'],'lead':p.locator('.lead0').is_visible(),'keys':p.locator('#beside').is_visible(),'rows':p.locator('.evs .ev:visible').count(),'nights':p.evaluate("[...document.querySelectorAll('.show .night')].filter(x=>{const r=x.getBoundingClientRect();return r.width&&r.left>=0&&r.right<=innerWidth}).length")}; wide=[]
            for k in ('nights','card','desk','me','map'): p.click('#tabs [data-tab=%s]'%k); p.wait_for_timeout(500); wide+=[k] if p.evaluate('document.documentElement.scrollWidth>innerWidth') else []
            p.wait_for_selector('.pmap'); r['map']=box('#map')['x']; r['deck']=box('.pcards')['width']; p.click('#tabs [data-tab=desk]'); p.click('[data-ask=table]'); r['field']=box('#w-place')['width']; p.keyboard.press('Escape'); r['wide']=wide
            if w>1000: p.click('#tabs [data-tab=nights]'); r['whole']=p.evaluate("(()=>{const i=document.querySelector('.poster img'),r=i.getBoundingClientRect();return Math.abs(r.width/r.height-i.naturalWidth/i.naturalHeight)<.02&&document.elementFromPoint(r.x+r.width/2,r.y+r.height*.85).closest('.poster')!==null})()"); p.fill('#bs-t','Cumaya iki kişilik masa'); p.press('#bs-t','Enter'); p.wait_for_selector('#talk .me'); r['said']='iki kişilik' in p.inner_text('#talk')
            r['bad']=bad; p.close(); return r
        m,c=look(390),look(1440); b.close()
    ok('nothing breaks or runs over the edge', not (m['bad'] or c['bad'] or m['wide'] or c['wide']), (m,c))
    ok('phone: the bar at the bottom, one night at a time, the map across the screen, nothing of the computer', m['bar']>700 and not (m['brand'] or m['lead'] or m['keys']) and m['nights']==1 and m['map']==0 and m['deck']==390, m)
    ok('computer: the menu on the left, the next night with its poster, the concierge on the right, the places beside the map', c['bar']==0 and c['rail']<320 and c['brand'] and c['lead'] and c['keys'] and c['nights']==0 and c['rows']==4 and c['map']>=600 and c['deck']<500, c)
    ok('computer: the poster is shown whole, nothing lies over it', c['whole'], c)
    ok('computer: a message written beside the night reaches the concierge', c['said'], c)
    ok('the place can be typed in the concierge’s form', m['field']>300 and c['field']>400, (m['field'],c['field']))
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
