# A new event starts with its kind: RSVP, tickets, or tickets sold on request, with the main details and the sale set up (python3 tests/new_event_kinds.py)
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test'})
    ev=lambda i: a.req('/api/hq/events/'+i)[1]['event']
    tk=lambda i: a.req('/api/hq/tickets/'+i)[1]
    n0=len(a.req('/api/hq/events')[1]['events'])
    base={'title':'Night','date':'2027-08-01','time':'23:00','endTime':'05:00','venue':'Alice','city':'Istanbul','artist':'Kaz James','support':'Ece, Mert','ageLimit':'21+'}

    # ---------- RSVP ----------
    st,j,_=a.req('/api/hq/events','POST',dict(base,title='Guest Night',kind='rsvp',capacity=120,invite={'plusOnes':2}))
    e=ev(j['event']['id']); ok('RSVP: a draft with the main details, the guest list on, no sale', st==201 and j['kind']=='rsvp' and j['types']==0 and e['status']=='draft' and e['useRsvp'] is True and e['capacity']==120 and e['invite']['plusOnes']==2 and e['artist']=='Kaz James' and e['endTime']=='05:00' and e['ageLimit']=='21+' and tk(e['id'])['shop']['enabled'] is False, (st,j,e.get('useRsvp')))

    # ---------- tickets ----------
    st,j,_=a.req('/api/hq/events','POST',dict(base,title='Ticket Night',kind='tickets',currency='EUR',types=[{'name':'General','price':'40','stock':'200'},{'name':'Backstage','price':120,'stock':''},{'name':'','price':'','stock':''}]))
    eid=j['event']['id']; e=ev(eid); t=tk(eid); ts={x['name']:x for x in t['types']}
    ok('tickets: no RSVP form, the sale open in its currency, not on request', st==201 and j['kind']=='tickets' and j['types']==2 and e['useRsvp'] is False and t['shop']['enabled'] is True and t['shop']['currency']=='EUR' and not t['shop'].get('request'), (st,j,t['shop']))
    ok('tickets: the types as typed, in order; an empty row is skipped; empty stock is unlimited', list(ts)==['General','Backstage'] and ts['General']['price']==40 and ts['General']['stock']==200 and ts['Backstage']['stock']==0 and not ts['Backstage'].get('after'), ts)
    st,j,_=a.req('/api/hq/events','POST',dict(base,title='Phases',kind='tickets',chain=True,types=[{'name':'Early Bird','price':1750,'stock':100},{'name':'1st Phase','price':2000,'stock':200},{'name':'Final Phase','price':2500,'stock':''}]))
    ts=tk(j['event']['id'])['types']; ok('in sequence: each phase opens when the one before it is gone', [x['name'] for x in ts]==['Early Bird','1st Phase','Final Phase'] and not ts[0].get('after') and ts[1]['after']==ts[0]['id'] and ts[2]['after']==ts[1]['id'] and ts[0]['state']=='on' and ts[1]['state']=='soon', [(x['name'],x.get('after'),x['state']) for x in ts])

    # ---------- refused before anything is made ----------
    st,j,_=a.req('/api/hq/events','POST',dict(base,title='No Types',kind='tickets',types=[]))
    ok('tickets without a type are refused', st==400 and 'bilet türü' in j['error'], (st,j))
    st,j,_=a.req('/api/hq/events','POST',dict(base,title='No Price',kind='request',types=[{'name':'VIP','price':'','stock':5}]))
    ok('a type without a price is refused, naming it', st==400 and 'VIP' in j['error'], (st,j))
    ok('a bad price is refused', a.req('/api/hq/events','POST',dict(base,title='Bad Price',kind='tickets',types=[{'name':'GA','price':'abc'}]))[0]==400)
    ok('nothing was created by the refused ones', len(a.req('/api/hq/events')[1]['events'])==n0+3)

    # ---------- on request ----------
    st,j,_=a.req('/api/hq/events','POST',{'title':'Inner Night','date':'2027-09-09','venue':'Villa','city':'Bodrum','kind':'request','invite':{'hideVenue':True},'types':[{'name':'Entry','price':3000,'stock':80}]})
    rid=j['event']['id']; e=ev(rid); t=tk(rid)
    ok('on request: private by default, the venue told after approval, sold on request', st==201 and j['kind']=='request' and e['visibility']=='private' and e['invite']['hideVenue'] is True and e['useRsvp'] is False and t['shop']['enabled'] is True and t['shop']['request'] is True, (e['visibility'], t['shop']))
    st,j,_=a.req('/api/hq/events','POST',{'title':'Open Request','date':'2027-09-10','kind':'request','visibility':'public','types':[{'name':'Entry','price':0}]})
    ok('on request can still be public, and a free ticket is fine', st==201 and ev(j['event']['id'])['visibility']=='public' and tk(j['event']['id'])['types'][0]['price']==0, (st,j))
    tok=a.req('/api/hq/events/'+rid+'/publish','POST',{})[1]['event']['inviteToken']
    ok('published: its invitation link asks for a request', anon.req('/api/public/shop?t='+tok)[1]['access']['mode']=='request')

    # ---------- as before without a kind ----------
    st,j,_=a.req('/api/hq/events','POST',{'title':'Plain','date':'2027-10-10'}); e=ev(j['event']['id'])
    ok('without a kind: as before (public, RSVP on, no sale)', st==201 and j['kind']=='' and e['visibility']=='public' and e['useRsvp'] is True and tk(e['id'])['shop']['enabled'] is False)

    # ---------- the list and the record ----------
    L={x['title']:x for x in a.req('/api/hq/events')[1]['events']}
    ok('the list says how each event takes its guests', L['Ticket Night']['sale']=='tickets' and L['Inner Night']['sale']=='request' and L['Guest Night']['sale']=='' and L['Guest Night']['useRsvp'] is True, {k:v['sale'] for k,v in L.items()})
    au=[x for x in a.req('/api/hq/audit')[1]['entries'] if x['action']=='Etkinlik oluşturdu']
    ok('the record of actions names the kind', any(x['target']=='Ticket Night' and x['detail']=='Biletli · 2 bilet türü' for x in au) and any(x['target']=='Guest Night' and x['detail']=='RSVP' for x in au), [(x['target'],x['detail']) for x in au][:6])
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (R.count(True), R.count(False))); sys.exit(0 if all(R) else 1)
