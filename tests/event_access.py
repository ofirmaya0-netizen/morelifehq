# Event-based access: a team member limited to some events reaches only those (python3 tests/event_access.py)
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    def event(title, publish=True, venue='ALICE Club'):
        e=a.req('/api/hq/events','POST',{'title':title,'date':'2027-06-16','time':'22:00','venue':venue,'city':'Istanbul','capacity':50})[1]['event']
        if publish: a.req('/api/hq/events/'+e['id']+'/publish','POST',{})
        return a.req('/api/hq/events/'+e['id'])[1]['event']
    A=event('Alice NYE'); B=event('Private Night'); D=event('Taslak Gece', False)
    for ev,people in [(A,[('Ada Y','ada@x.com'),('Bora K','bora@x.com')]),(B,[('Cem T','cem@x.com')])]:
        for n,em in people: anon.req('/api/public/rsvp','POST',{'slug':ev['slug'],'name':n,'email':em,'consent':True})
    ra={x['name']:x for x in a.req('/api/hq/rsvps/'+A['id'])[1]['rsvps']}; rb={x['name']:x for x in a.req('/api/hq/rsvps/'+B['id'])[1]['rsvps']}
    a.req('/api/hq/rsvps/'+B['id']+'/'+rb['Cem T']['id']+'/decision','POST',{'decision':'approved'})
    passB=[x for x in a.req('/api/hq/rsvps/'+B['id'])[1]['rsvps'] if x['name']=='Cem T'][0]['passToken']

    # ---------- the team screen ----------
    st,t,_=a.req('/api/hq/team'); ok('team lists the events that can be given', st==200 and {x['title'] for x in t['eventChoices']}=={'Alice NYE','Private Night','Taslak Gece'}, t.get('eventChoices'))
    ok('empty choice refused', a.req('/api/hq/team','POST',{'name':'X','email':'x@x.com','role':'door','events':[]})[0]==400)
    ok('unknown event refused', a.req('/api/hq/team','POST',{'name':'X','email':'x@x.com','role':'door','events':['nope']})[0]==400)
    ok('bad shape refused', a.req('/api/hq/team','POST',{'name':'X','email':'x@x.com','role':'door','events':'abc'})[0]==400)
    def member(name, email, role, events):
        st,j,_=a.req('/api/hq/team','POST',{'name':name,'email':email,'role':role,'events':events}); assert st==201, j
        tok=j['setupUrl'].split('kur=')[1]; c=C(); st2,r,_=c.req('/api/hq/setup','POST',{'t':tok,'password':'uzun-bir-sifre-'+role}); assert st2==200, r
        return j['member'], c
    md,door=member('Kapı Ali','ali@x.com','door',[A['id']])
    ok('member keeps the chosen events', md['events']==[A['id']], md)
    ok('everyone else keeps every event', a.req('/api/hq/team','POST',{'name':'Tümü','email':'tum@x.com','role':'viewer'})[1]['member']['events'] is None)
    mr,rsvp=member('Rsvp Ece','ece@x.com','rsvp',[A['id'],A['id']])
    ok('a doubled event is kept once', mr['events']==[A['id']], mr)
    mm,mgr=member('Partner Can','can@x.com','manager',[A['id']])
    mv,vw=member('Mekân Bora','mb@x.com','viewer',[A['id']])

    # ---------- door, limited to A ----------
    s=door.req('/api/hq/session')[1]
    ok('door: session says which events', s['scoped'] is True and s['events']==[A['id']] and s['screens']==['ozet','kapi'], s)
    ok('door: event list is A only', [x['id'] for x in door.req('/api/hq/events')[1]['events']]==[A['id']])
    ok('door: B is closed', [door.req('/api/hq/rsvps/'+B['id'])[0], door.req('/api/hq/events/'+B['id'])[0]]==[403,403])
    ok('door: no check-in at B', door.req('/api/hq/checkin','POST',{'eventId':B['id'],'rsvpId':rb['Cem T']['id']})[0]==403)
    ok('door: check-in needs an event of theirs', door.req('/api/hq/checkin','POST',{'token':passB})[0]==403)
    st,j,_=door.req('/api/hq/checkin','POST',{'eventId':A['id'],'token':passB})
    ok('door: B pass at A is refused without naming B', j.get('result')=='wrong-event' and 'Private Night' not in j.get('message',''), j)
    ok('owner still sees which event a pass belongs to', 'Private Night' in a.req('/api/hq/checkin','POST',{'eventId':A['id'],'token':passB})[1].get('message',''))
    sm=door.req('/api/hq/summary')[1]
    ok('door: Özet is A only', [x['id'] for x in sm['upcoming']]==[A['id']] and sm['pendingRsvps']==2 and [w['id'] for w in sm['waiting']]==[A['id']], sm)

    # ---------- rsvp, limited to A ----------
    ok('rsvp: decides at A', rsvp.req('/api/hq/rsvps/'+A['id']+'/'+ra['Ada Y']['id']+'/decision','POST',{'decision':'approved'})[0]==200)
    ok('rsvp: nothing at B', [rsvp.req('/api/hq/rsvps/'+B['id'])[0], rsvp.req('/api/hq/rsvps/'+B['id']+'/bulk','POST',{'decision':'rejected','ids':[rb['Cem T']['id']]})[0], rsvp.req('/api/hq/rsvps.csv?event='+B['id'])[0]]==[403,403,403])
    ok('rsvp: CSV of A', rsvp.req('/api/hq/rsvps.csv?event='+A['id'],raw=True)[0]==200)
    ok('rsvp: checks in at A', rsvp.req('/api/hq/checkin','POST',{'eventId':A['id'],'rsvpId':ra['Ada Y']['id']})[1].get('result')=='ok')

    # ---------- manager, limited to A ----------
    s=mgr.req('/api/hq/session')[1]
    ok('manager: event screens only', s['screens']==['ozet','etkinlikler','satislar','rsvp','kapi','talepler'] and s['readOnly'] is False, s)
    ok('manager: edits A', mgr.req('/api/hq/events/'+A['id'],'PUT',{'description':'Yeni açıklama'})[0]==200)
    ok('manager: cannot open, edit or publish B', [mgr.req('/api/hq/events/'+B['id'])[0], mgr.req('/api/hq/events/'+B['id'],'PUT',{'title':'X'})[0], mgr.req('/api/hq/events/'+B['id']+'/publish','POST',{})[0], mgr.req('/api/hq/events/'+D['id'])[0]]==[403,403,403,403])
    ok('manager: makes no new event', mgr.req('/api/hq/events','POST',{'title':'Yeni'})[0]==403)
    closed=['/api/hq/contacts','/api/hq/contacts.csv','/api/hq/audiences','/api/hq/bookings','/api/hq/inbox','/api/hq/site','/api/hq/seo/settings','/api/hq/utm','/api/hq/marketing','/api/hq/settings','/api/hq/whatsapp','/api/hq/loyalty','/api/hq/venue-links/overview','/api/hq/venue-links?venue=ALICE%20Club','/api/hq/audit','/api/hq/team','/api/hq/keys','/api/hq/backups','/api/hq/tickets/settings','/api/hq/tickets/webhooks','/api/hq/pnl/'+A['id'],'/api/hq/enquiries.csv','/api/hq/events/'+A['id']+'/invite-links.csv?audience=x']
    got=[mgr.req(p)[0] for p in closed]; ok('manager: everything that spans all events is closed', got==[403]*len(closed), list(zip(closed,got)))
    ok('manager: no audience send', mgr.req('/api/hq/events/'+A['id']+'/invite-send','POST',{'audienceId':'x','dryRun':True,'channels':{'mail':True}})[0]==403)
    ok('manager: no settings changes', [mgr.req('/api/hq/tickets/settings','PUT',{'feePct':5})[0], mgr.req('/api/hq/venue-links','POST',{'venue':'ALICE Club'})[0], mgr.req('/api/hq/import-site-events','POST',{})[0], mgr.req('/api/hq/automation/run','POST',{})[0]]==[403,403,403,403])
    # CRM audiences: only a list made for A itself is offered inside A
    a.req('/api/hq/audiences','POST',{'name':'Friends & Family','rules':{'tags':['ff']}})
    st,j,_=mgr.req('/api/hq/events/'+A['id']+'/invite-sends'); ok('manager: invite history of A, no CRM audience names', st==200 and j['audiences']==[], j)
    ok('owner still gets the audiences', len(a.req('/api/hq/events/'+A['id']+'/invite-sends')[1]['audiences'])==1)
    ok('manager: invite tracking of A', mgr.req('/api/hq/events/'+A['id']+'/invite-tracking')[0]==200 and mgr.req('/api/hq/events/'+B['id']+'/invite-tracking')[0]==403)
    # tickets
    for ev in (A,B): a.req('/api/hq/tickets/'+ev['id']+'/types','POST',{'name':'General','price':1000,'stock':10})
    st,j,_=mgr.req('/api/hq/tickets/sales'); ok('manager: sales list is A only', st==200 and [x['id'] for x in j['events']]==[A['id']], j)
    ok('owner sales list has both', {x['id'] for x in a.req('/api/hq/tickets/sales')[1]['events']}=={A['id'],B['id']})
    ok('manager: tickets of A, not B', mgr.req('/api/hq/tickets/'+A['id'])[0]==200 and mgr.req('/api/hq/tickets/'+B['id'])[0]==403 and mgr.req('/api/hq/tickets/'+B['id']+'/types','POST',{'name':'X','price':1})[0]==403)
    ok('manager: adds a ticket type at A', mgr.req('/api/hq/tickets/'+A['id']+'/types','POST',{'name':'VIP','price':3000,'stock':5})[0]==201)
    # tables and table requests
    anon.req('/api/public/enquiries','POST',{'kind':'table','name':'Masa A','email':'ma@x.com','phone':'+90 532 111 22 44','party':4,'eventId':A['id']},headers={'x-test-ip':'qa'})
    anon.req('/api/public/enquiries','POST',{'kind':'table','name':'Masa B','email':'mbx@x.com','phone':'+90 532 111 22 55','party':2,'eventId':B['id']},headers={'x-test-ip':'qb'})
    anon.req('/api/public/enquiries','POST',{'website':'','kind':'contact','brief':True,'name':'Lara Demir','email':'lara@venue.com','company':'Venue X','service':'event-production','city':'Bodrum','budget':'25000-50000','message':'Hello'},headers={'x-test-ip':'qc'})
    allq={x['name']:x for x in a.req('/api/hq/enquiries')[1]['enquiries']}
    ok('owner sees all three requests', {'Masa A','Masa B','Lara Demir'}<=set(allq), list(allq))
    ok('manager: table requests of A only', [x['name'] for x in mgr.req('/api/hq/enquiries')[1]['enquiries']]==['Masa A'])
    ok('manager: cannot touch B request or the contact form', [mgr.req('/api/hq/enquiries/'+allq['Masa B']['id'],'PUT',{'note':'x'})[0], mgr.req('/api/hq/enquiries/'+allq['Masa B']['id']+'/cancel','POST',{})[0], mgr.req('/api/hq/enquiries/'+allq['Lara Demir']['id'],'PUT',{'note':'x'})[0]]==[403,403,403])
    ok('manager: works on the A request', mgr.req('/api/hq/enquiries/'+allq['Masa A']['id'],'PUT',{'note':'VIP'})[0]==200)
    P='/api/hq/venue-links/plan'; N='/api/hq/venue-links/notes'
    ok('manager: plan and tables of A', mgr.req(P+'?event='+A['id'])[0]==200 and mgr.req(N+'?event='+A['id'])[0]==200)
    ok('manager: plan and tables of B closed', [mgr.req(P+'?event='+B['id'])[0], mgr.req(N+'?event='+B['id'])[0], mgr.req(N,'POST',{'event':B['id'],'name':'X','people':2})[0], mgr.req(P,'PUT',{'event':B['id'],'table':'t','clear':True})[0]]==[403,403,403,403])
    st,j,_=mgr.req(N,'POST',{'event':A['id'],'name':'Kerem','people':6}); ok('manager: adds a table at A', st in (200,201) and j['table']['name']=='Kerem', j)
    # tasks
    ta=a.req('/api/hq/tasks','POST',{'title':'A görevi','eventId':A['id']})[1]['task']; tb=a.req('/api/hq/tasks','POST',{'title':'B görevi','eventId':B['id']})[1]['task']; tn=a.req('/api/hq/tasks','POST',{'title':'Genel görev'})[1]['task']
    ok('manager: tasks of A only', [x['title'] for x in mgr.req('/api/hq/tasks')[1]['tasks']]==['A görevi'])
    ok('manager: task needs an event of theirs', [mgr.req('/api/hq/tasks','POST',{'title':'x'})[0], mgr.req('/api/hq/tasks','POST',{'title':'x','eventId':B['id']})[0], mgr.req('/api/hq/tasks','POST',{'title':'Ses teyidi','eventId':A['id']})[0]]==[403,403,201])
    ok('manager: cannot change B or general tasks, nor move one to B', [mgr.req('/api/hq/tasks/'+tb['id'],'PUT',{'status':'done'})[0], mgr.req('/api/hq/tasks/'+tn['id'],'DELETE',{})[0], mgr.req('/api/hq/tasks/'+ta['id'],'PUT',{'eventId':B['id']})[0], mgr.req('/api/hq/tasks/'+ta['id'],'PUT',{'status':'done'})[0]]==[403,403,403,200])
    # SEO, Özet, images, preview
    st,j,_=mgr.req('/api/hq/seo'); ok('manager: SEO rows of A only', st==200 and [r['key'] for r in j['rows']]==['event:'+A['id']], [r['key'] for r in j.get('rows',[])])
    sm=mgr.req('/api/hq/summary')[1]
    ok('manager: Özet is A only, without payments, tasks or requests', [x['id'] for x in sm['upcoming']]==[A['id']] and sm['payments'] is None and sm['tasks']==[] and sm['newEnquiries']==0 and sm['unpublished']==[], sm)
    ok('manager: uploads a cover image', mgr.req('/api/hq/images','POST',{'dataUrl':'data:image/png;base64,'+'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='})[0]==201)
    ok('manager: previews A', mgr.req('/events/'+A['slug']+'?preview=1')[2].get('x-robots-tag')=='noindex')
    ok('manager: no preview of the draft D', mgr.req('/events/'+D['slug']+'?preview=1')[0]==404)
    ok('owner previews the draft D', a.req('/events/'+D['slug']+'?preview=1')[2].get('x-robots-tag')=='noindex')
    ok('manager: no draft of the home page', mgr.req('/?preview=1')[2].get('x-robots-tag')!='noindex')

    # ---------- viewer, limited to A ----------
    ok('viewer: A only, read only', [x['id'] for x in vw.req('/api/hq/events')[1]['events']]==[A['id']] and vw.req('/api/hq/events/'+A['id'],'PUT',{'title':'X'})[0]==403 and vw.req('/api/hq/tickets/'+A['id'])[0]==200)
    ok('viewer: no CRM', vw.req('/api/hq/contacts')[0]==403 and vw.req('/api/hq/session')[1]['screens']==['ozet','etkinlikler','satislar','rsvp','talepler'])

    # ---------- changing access ----------
    ok('owner moves the manager to B', a.req('/api/hq/team/'+mm['id'],'PUT',{'events':[B['id']]})[0]==200)
    ok('applies at once, still signed in', mgr.req('/api/hq/events/'+A['id'])[0]==403 and mgr.req('/api/hq/events/'+B['id'])[0]==200 and mgr.req('/api/hq/session')[1]['events']==[B['id']])
    ok('owner gives every event', a.req('/api/hq/team/'+mm['id'],'PUT',{'events':None})[0]==200)
    s=mgr.req('/api/hq/session')[1]
    ok('every event and every screen again', s['scoped'] is False and s['events'] is None and 'crm' in s['screens'] and len(mgr.req('/api/hq/events')[1]['events'])==3 and mgr.req('/api/hq/contacts')[0]==200, s)
    ok('empty list refused on edit', a.req('/api/hq/team/'+mm['id'],'PUT',{'events':[]})[0]==400)
    ok('role change keeps the events', a.req('/api/hq/team/'+md['id'],'PUT',{'role':'rsvp'})[1]['member']['events']==[A['id']])
    t=a.req('/api/hq/team')[1]; ok('team list shows each member’s events', {m['name']:m['events'] for m in t['members']}['Kapı Ali']==[A['id']] and {m['name']:m['events'] for m in t['members']}['Partner Can'] is None)

    # ---------- record of actions ----------
    acts=[(x['action'],x['target'],x['detail']) for x in a.req('/api/hq/audit')[1]['entries']]
    ok('record: member added with their events', ('Ekibe üye ekledi','Kapı Ali','Kapı · Yalnızca: Alice NYE') in acts, [x for x in acts if x[0]=='Ekibe üye ekledi'])
    ok('record: access changed', ('Etkinlik erişimini değiştirdi','Partner Can','Yalnızca: Private Night') in acts and ('Etkinlik erişimini değiştirdi','Partner Can','Tüm etkinlikler') in acts, [x for x in acts if 'erişim' in x[0]])
    ok('record: a scoped member’s work carries their name', any(x[0]=='Başvuruyu onayladı' and x[1]=='Ada Y' for x in acts))

    # ---------- access keys are not limited ----------
    sec=a.req('/api/hq/keys','POST',{'name':'Jarvis','role':'viewer'})[1]['secret']
    st,j,_=C().req('/api/hq/events',headers={'authorization':'Bearer '+sec,'x-hq':''}); ok('an access key still reads every event', st==200 and len(j['events'])==3)
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
