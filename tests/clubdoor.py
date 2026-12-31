# A member's card read at the door without a reservation: an included night is used, once (python3 tests/clubdoor.py)
import sys, os, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    td=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3)).date(); D=lambda n:(td+datetime.timedelta(days=n)).isoformat()
    a.req('/api/hq/club/settings','PUT',{'enabled':True,'open':True,'name':'More Life Club','founding':5,'terms':'','prices':{'u25':{'m3':4500,'m12':15000},'std':{'m3':6000,'m12':20000}},'entries':{'m3':2,'m12':6},'desk':{'on':True,'name':'The Keys'}})
    def member(f,plan,n):
        a.req('/api/hq/club/members','POST',{'firstName':f,'lastName':'Uye','email':f.lower()+'@x.com','phone':'+90532111220'+str(n),'birthDate':'1990-01-01','gender':'female','plan':plan}); return next(m for m in a.req('/api/hq/club')[1]['members'] if m['email']==f.lower()+'@x.com')
    ada,bora,can,ofi=[member(f,p,n) for n,(f,p) in enumerate((('Ada','m3'),('Bora','m3'),('Can','m3'),('Ofi','life')))]
    T=lambda m: m['url'].split('=')[1]; me=lambda m: g.req('/api/public/club/me?t='+T(m))[1]; left=lambda m: me(m)['entries']['left']; card={m['id']:me(m)['card'] for m in (ada,bora,can,ofi)}
    def night(title,day,quota,on=True):
        e=a.req('/api/hq/events','POST',{'title':title,'date':day,'time':'00:01','venue':'V','city':'Istanbul','visibility':'public'})[1]['event']['id']; a.req('/api/hq/events/'+e+'/publish','POST',{})
        a.req('/api/hq/club/events/'+e,'PUT',{'on':on,'quota':quota,'note':''}); return e
    scan=lambda m,e,**k: a.req('/api/hq/checkin','POST',{'eventId':e,'token':card[m['id']],**k})[1]
    e1=night('Bu Gece',D(0),2); e2=night('Yarin',D(1),5); e3=night('Kapali',D(0),0)
    r=scan(ada,e1,undo=True); ok('undoing a scan never spends a night', r['result']=='not-approved' and left(ada)==2, r)
    r=scan(ada,e1); ok('let in on an included night, although it has begun', r['result']=='ok' and 'Ada' in r['rsvp']['name'] and '1 kaldı' in r['note'] and left(ada)==1, r)
    r=scan(ada,e1); ok('a second scan is a duplicate and costs nothing', r['result']=='duplicate' and left(ada)==1, r)
    r=scan(ada,e2); ok('not for another day', r['result']=='not-approved' and left(ada)==1, r)
    r=scan(ada,e3); ok('not where members have no places', r['result']=='not-approved' and 'üyelere açık değil' in r['message'] and left(ada)==1, r)
    r=scan(ofi,e1); ok('a member without end enters too', r['result']=='ok' and r['note']=='Üye hakkıyla girdi.', r)
    r=scan(bora,e1); ok('the member places run out', r['result']=='not-approved' and 'üye yerleri doldu' in r['message'] and left(bora)==2, r)
    a.req('/api/hq/club/events/'+e1,'PUT',{'on':True,'quota':9,'note':''}); out=[]; ts=[threading.Thread(target=lambda: out.append(scan(bora,e1)['result'])) for _ in range(3)]; [t.start() for t in ts]; [t.join() for t in ts]
    ok('three doors at once: in once, one night spent', sorted(out)==['duplicate','duplicate','ok'] and left(bora)==1, out)
    e4=night('Biletli',D(0),9); ty=a.req('/api/hq/tickets/'+e4+'/types','POST',{'name':'Giriş','price':0,'stock':9})[1]['type']['id']; a.req('/api/hq/tickets/settings','PUT',{'provider':'test'}); a.req('/api/hq/tickets/'+e4+'/shop','PUT',{'enabled':True}); slug=a.req('/api/hq/events/'+e4)[1]['event']['slug']
    b=g.req('/api/public/checkout','POST',{'slug':slug,'items':[{'typeId':ty,'qty':1}],'name':'Can Uye','email':'can@x.com','terms':True}); r=scan(can,e4); ok('a ticket holder keeps the night', b[0]==200 and r['result']=='not-approved' and 'biletini okutun' in r['message'] and left(can)==2, (b,r))
    a.req('/api/hq/club/members/'+can['id']+'/pause','POST',{'on':True}); r=scan(can,e1); ok('paused: not let in', r['result']=='not-approved' and 'dondurulmuş' in r['message'], r)
finally: srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
