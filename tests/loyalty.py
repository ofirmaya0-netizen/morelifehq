# Membership by attendance: nights counted at the door, levels, early access, waitlist order, what the buyer and the door see (python3 tests/loyalty.py)
import sys, os, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test'})
    def form(path,data):
        r=urllib.request.Request(B+path,data=urllib.parse.urlencode(data).encode(),method='POST',headers={'content-type':'application/x-www-form-urlencoded'})
        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*a,**k): return None
        try: urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedir).open(r)
        except urllib.error.HTTPError: pass
    def event(title):
        j=a.req('/api/hq/events','POST',{'title':title,'date':'2027-06-16','time':'22:00','venue':'Lucca','city':'Bodrum'})[1]; eid=j['event']['id']; a.req('/api/hq/events/'+eid+'/publish','POST',{})
        slug=a.req('/api/hq/events/'+eid)[1]['event']['slug']; ty=a.req('/api/hq/tickets/'+eid+'/types','POST',{'name':'GA','price':100,'stock':50})[1]['type']['id']
        a.req('/api/hq/tickets/'+eid+'/shop','PUT',{'enabled':True}); return eid,slug,ty
    def buy(slug,ty,email,name='Ada Yılmaz'):
        st,j,_=anon.req('/api/public/checkout','POST',{'slug':slug,'items':[{'typeId':ty,'qty':1}],'name':name,'email':email,'terms':True})
        if st!=200: return st,j,None
        tok=j['url'].split('=')[-1]; form('/api/public/pay/test?o='+tok,{'result':'ok'}); return st,j,tok
    order=lambda tok: anon.req('/api/public/order?t='+tok)[1]
    def enter(eid,tok): return a.req('/api/hq/checkin','POST',{'eventId':eid,'token':order(tok)['tickets'][0]['url'].split('=')[1]})[1]

    e1,s1,t1=event('Gece Bir'); e2,s2,t2=event('Gece İki'); e3,s3,t3=event('Gece Üç')
    st,j,_=a.req('/api/hq/loyalty'); ok('programme is off by default, three levels', st==200 and j['settings']['enabled'] is False and len(j['settings']['levels'])==3 and j['members']==[], j)
    _,_,o1=buy(s1,t1,'ada@x.com'); ok('off: the order says nothing about membership', order(o1).get('member') is None)
    r=enter(e1,o1); ok('off: the door says nothing either', r['result']=='ok' and 'member' not in r, r)
    L=[{'name':'Member','nights':1},{'name':'Regular','nights':2,'early':True,'priority':True},{'name':'Inner Circle','nights':3,'early':True,'priority':True,'plusOne':True,'extras':True}]
    ok('levels must rise', a.req('/api/hq/loyalty/settings','PUT',{'enabled':True,'months':12,'levels':[{'name':'A','nights':2},{'name':'B','nights':2}]})[0]==400)
    ok('a level needs a name', a.req('/api/hq/loyalty/settings','PUT',{'enabled':True,'months':12,'levels':[{'name':'','nights':1}]})[0]==400)
    ok('switched on', a.req('/api/hq/loyalty/settings','PUT',{'enabled':True,'months':12,'levels':L})[0]==200)
    m=order(o1)['member']; ok('one night through the door: first level, one more to the next', m['level']==1 and m['name']=='Member' and m['nights']==1 and m['next']=={'name':'Regular','need':1}, m)
    _,_,o2=buy(s2,t2,'ada@x.com'); ok('a ticket that was not scanned does not count', order(o2)['member']['nights']==1)
    _,_,ob=buy(s2,t2,'bora@x.com','Bora Kaya'); ok('someone who never came in has no level yet', order(ob)['member']['level']==0 and order(ob)['member']['next']['need']==1, order(ob)['member'])
    r=enter(e2,o2); ok('second night: the door shows the level and the priority', r['result']=='ok' and r['member']=={'name':'Regular','nights':2,'priority':True}, r)
    ok('scanning twice on one night still counts once', enter(e2,o2)['result']=='duplicate' and order(o2)['member']['nights']==2)
    st,j,_=a.req('/api/hq/loyalty'); ok('HQ lists the member with nights and level', len(j['members'])==1 and j['members'][0]['email']=='ada@x.com' and j['members'][0]['nights']==2 and j['members'][0]['levelName']=='Regular' and j['counts']==[0,1,0], j)
    au=a.req('/api/hq/audiences','POST',{'name':'Davetliler','rules':{'tags':['yok']}})[1]['audience']['id']
    early=a.req('/api/hq/tickets/'+e3+'/types','POST',{'name':'Early','price':80,'stock':5,'earlyFor':au,'earlyUntil':'2099-01-01T00:00'})[1]['type']['id']
    ok('early access: a stranger is turned away', buy(s3,early,'stranger@x.com','Yabancı Biri')[0]==403)
    ok('early access: a first-level member is turned away too', a.req('/api/hq/loyalty/settings','PUT',{'enabled':True,'months':12,'levels':[L[0],{'name':'Regular','nights':5,'early':True},{'name':'Inner Circle','nights':9,'early':True}]})[0]==200 and buy(s3,early,'ada@x.com')[0]==403)
    a.req('/api/hq/loyalty/settings','PUT',{'enabled':True,'months':12,'levels':L})
    st,j,o3=buy(s3,early,'ada@x.com'); ok('early access: a member whose level carries it gets in', st==200, j)
    r=enter(e3,o3); ok('third night reaches the top level, with its +1', r['member']['name']=='Inner Circle' and order(o3)['member']['plusOne'] is True and order(o3)['member']['next'] is None, r)
    v=C(); ok('anonymous cannot read the member list', v.req('/api/hq/loyalty')[0] in (401,403))
    a.req('/api/hq/loyalty/settings','PUT',{'enabled':False,'months':12,'levels':L}); ok('switched off again: nothing shown, early access closed', order(o3).get('member') is None and buy(s3,early,'ada@x.com')[0]==403)
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
