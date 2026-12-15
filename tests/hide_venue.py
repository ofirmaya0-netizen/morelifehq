# "Mekânı gizle": the place of an event is kept back until a guest is approved (python3 tests/hide_venue.py).
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    ev=a.req('/api/hq/events','POST',{'title':'Secret Night','venue':'Hidden Villa','city':'Bebek','date':'2027-12-31','time':'23:30','visibility':'private'})[1]['event']; E='/api/hq/events/'+ev['id']
    ok('off for a new event', ev['invite']['hideVenue'] is False, ev['invite'])
    tok=a.req(E+'/publish','POST',{})[1]['event']['inviteToken']
    st,h,_=anon.req('/invite?t='+tok,raw=True); ok('by default the invitation shows the place and the way there', st==200 and 'Hidden Villa' in h and 'Bebek' in h and 'g-dir' in h)
    j=a.req(E,'PUT',{'invite':{'hideVenue':True}})[1]; ok('switched on in HQ', j['event']['invite']['hideVenue'] is True and j['event']['venue']=='Hidden Villa')
    st,h,_=anon.req('/invite?t='+tok,raw=True); ok('hidden: no venue, no city, no directions, the form stays', st==200 and 'Hidden Villa' not in h and 'Bebek' not in h and 'g-dir' not in h and 'maps/search' not in h and 'id="g-form"' in h, [x for x in ('Hidden Villa','Bebek','g-dir') if x in h])
    st,j,_=anon.req('/api/public/rsvp','POST',{'t':tok,'name':'Ada Yılmaz','email':'ada@x.com','phone':'+905321110001','consent':True}); ok('a place can still be asked for', st==200 and j['created'] is True, j)
    rs=a.req('/api/hq/rsvps/'+ev['id'])[1]['rsvps']; rid=rs[0]['id']
    pt=a.req('/api/hq/rsvps/'+ev['id']+'/'+rid+'/decision','POST',{'decision':'approved'})[1]['rsvp']['passToken']
    st,j,_=anon.req('/api/public/pass?t='+str(pt)); ok('once approved, the entry pass tells the place', st==200 and j['event']['venue']=='Hidden Villa' and j['event']['city']=='Bebek', (st,j))
    a.req(E,'PUT',{'visibility':'public'}); a.req(E+'/publish','POST',{}); slug=a.req(E)[1]['event']['slug']
    st,h,_=anon.req('/events/'+slug,raw=True); ok('the public page keeps it back too, structured data included', st==200 and 'Hidden Villa' not in h and 'Bebek' not in h, st)
    a.req(E,'PUT',{'invite':{'hideVenue':False}}); st,h,_=anon.req('/events/'+slug,raw=True); ok('switched off: shown again', 'Hidden Villa' in h)
    st,h,_=a.req('/hq',raw=True); ok('HQ carries the setting', 'hideVenue' in h and 'Mekânı gizle' in h)
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); sys.exit(0 if all(R) else 1)
