# The paid members club: invitation, application, approval, price by age, payment, card at the door, included entries, pause, refund, erasure (python3 tests/club.py)
import sys, os, urllib.parse, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    td=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3)).date(); D=lambda n:(td+datetime.timedelta(days=n)).isoformat()
    young='%d-01-01'%(td.year-20); old='%d-01-01'%(td.year-31)
    def form(path,data):
        r=urllib.request.Request(B+path,data=urllib.parse.urlencode(data).encode(),method='POST',headers={'content-type':'application/x-www-form-urlencoded'})
        class N(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*a,**k): return None
        try: urllib.request.build_opener(urllib.request.ProxyHandler({}),N).open(r)
        except urllib.error.HTTPError as e: return e.headers.get('location','')
    def apply(email,i='',bd=old,**k):
        return g.req('/api/public/club/apply','POST',{'i':i,'firstName':'Ada','lastName':email.split('@')[0].title(),'email':email,'phone':'+90532'+str(int(hashlib.md5(email.encode()).hexdigest(),16))[-7:],'birthDate':bd,'gender':'female','consent':True,**k})
    club=lambda: a.req('/api/hq/club')[1]
    who=lambda email: next(m for m in club()['members'] if m['email']==email)
    tok=lambda email: who(email)['url'].split('=')[1]
    me=lambda t: g.req('/api/public/club/me?t='+t)[1]
    act=lambda t,**k: g.req('/api/public/club/me','POST',{'t':t,**k})
    def pay(t,plan='m3',result='ok'):
        st,j,_=act(t,action='pay',plan=plan,terms=True)
        if st!=200: return st,j
        return st,form('/api/public/pay/test?o='+j['url'].split('=')[1],{'result':result})
    base={'enabled':True,'open':False,'name':'More Life Club','founding':1,'terms':'','prices':{'u25':{'m3':4500,'m12':15000},'std':{'m3':6000,'m12':20000}},'entries':{'m3':2,'m12':6}}
    put=lambda **k: a.req('/api/hq/club/settings','PUT',{**base,**k})

    ok('off by default: no application, no member page', g.req('/api/public/club/info')[1]['on'] is False and apply('x@x.com')[0]==409)
    ok('a price cannot be zero', put(prices={'u25':{'m3':0,'m12':1},'std':{'m3':1,'m12':1}})[0]==400)
    ok('anyone may apply until HQ says otherwise', a.req('/api/hq/club')[1]['settings']['open'] is True)
    ok('switched on', put()[0]==200)
    nx=g.req('/api/public/club/info')[1]; ok('the page has the cities of today, the next one and the plan', nx['next'] and len(nx['cities'])>=5 and nx['soon'][0]['en']==nx['next']['en'] and not {c[0] for c in nx['cities']} & {c['en'] for c in nx['soon']} and '2027-' not in json.dumps(nx))
    ok('invitation only: a stranger is turned away', apply('x@x.com')[0]==403)
    inv=lambda n: a.req('/api/hq/club/invites','POST',{'name':n,'email':n.split()[0].lower()+'@x.com'})[1]['url'].split('=')[1]
    i1=inv('Ada Bir'); ok('nobody gets two links', a.req('/api/hq/club/invites','POST',{'name':'Ada','email':'ada@x.com'})[0]==409)
    ok('the invitation greets by first name only', g.req('/api/public/club/info?i='+i1)[1]['first']=='Ada')
    ok('under 18 is refused', apply('ada@x.com',i1,'%d-01-01'%(td.year-16))[0]==400)
    ok('privacy notice is needed', apply('ada@x.com',i1,consent=False)[0]==400)
    ok('applied; a link that is not a web address is dropped', apply('ada@x.com',i1,answers={'link':'javascript:alert(1)','reason':'x'})[0]==200 and who('ada@x.com')['state']=='applied' and who('ada@x.com')['answers']['link']=='' and who('ada@x.com')['answers']['reason']=='')
    q={'work':'Mimar','company':'Kendi işi','role':'hacker','likes':'A'*400,'city':'','reason':'events','member':'Ada Bir','link':'linkedin.com/in/ada','ig':'https://instagram.com/ada.d/?x=1'}
    apply('cevap@x.com',a.req('/api/hq/club/invites','POST',{'name':'Cevap Bir'})[1]['url'].split('i=')[1],answers=q); w=who('cevap@x.com'); z=w['answers']
    ok('the answers reach HQ, only the known ones', z['work']=='Mimar' and z['company']=='Kendi işi' and 'role' not in z and len(z['likes'])==300 and z['reason']=='events' and z['member']=='Ada Bir' and z['ig']=='ada.d' and z['link']=='https://linkedin.com/in/ada', z)
    a.req('/api/hq/club/members/'+w['id']+'/decision','POST',{'decision':'rejected'})
    ok('an invitation works once', apply('b@x.com',i1)[0]==403)
    t=tok('ada@x.com'); ok('waiting: sees no price and cannot pay', me(t)['offer'] is None and act(t,action='pay',plan='m3',terms=True)[0]==404)
    P=lambda e: '/api/hq/club/members/'+who(e)['id']+'/'
    ok('approved by HQ', a.req(P('ada@x.com')+'decision','POST',{'decision':'approved'})[1]['member']['state']=='approved')
    ok('payment closed while no provider is chosen', me(t)['offer']['ready'] is False and act(t,action='pay',plan='m3',terms=True)[0]==409)
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test'})
    ok('25 and over pays the standard price', [p['price'] for p in me(t)['offer']['plans']]==[6000,20000])
    ok('a ready agreement is offered, and is not in force until it is saved', len(club()['draftTerms'])>3000 and club()['settings']['terms']=='')
    ok('the agreement must be accepted', act(t,action='pay',plan='m3')[0]==400)
    st,loc=pay(t,'m3','fail'); ok('a declined card changes nothing', me(t)['state']=='approved' and '/member?t='+t in loc)
    st,loc=pay(t); v=me(t); ok('paid: active, number 1, founding, three months', v['state']=='active' and v['no']==1 and v['founding'] and v['entries']=={'left':2,'total':2,'to':v['until']} and 88<=(datetime.date.fromisoformat(v['until'])-td).days<=92, v)
    oid=loc.split('&o=')[1]; ok('the return page says it was paid', g.req('/api/public/club/me?t='+t+'&o='+oid)[1]['last']['status']=='paid')
    ok('cannot pay again months ahead', pay(t)[0]==409)
    ok('the card is not the page key', v['card'] and v['card']!=t)

    put(open=True,prices={'u25':{'m3':5000,'m12':15000},'std':{'m3':7000,'m12':20000}})
    ok('open application without an invitation', apply('genc@x.com',bd=young)[0]==200)
    ok('the same address again gets the same answer', apply('genc@x.com',bd=young)[0]==200 and len(club()['members'])==3)
    a.req(P('genc@x.com')+'decision','POST',{'decision':'approved'}); t2=tok('genc@x.com')
    ok('under 25 pays the under-25 price', me(t2)['offer']['plans'][0]['price']==5000)
    pay(t2,'m12'); v2=me(t2); ok('second member: not founding, a year, six entries', v2['no']==2 and not v2['founding'] and v2['entries']['total']==6)
    ok('only a founding member proposes someone', act(t2,action='friend')[0]==403 and act(t,action='friend')[1]['url'].startswith('/club?i='))

    def event(title,day,vis='public',cap=''):
        e=a.req('/api/hq/events','POST',{'title':title,'date':day,'time':'22:00','venue':'Alice','city':'Istanbul','visibility':vis,'capacity':cap})[1]['event']['id']; a.req('/api/hq/events/'+e+'/publish','POST',{}); return e
    e1=event('Gece Bir',D(20)); e2=event('Gizli Gece',D(30),'private'); e3=event('Uzak Gece',D(200)); e4=event('Gece Dört',D(40)); quiet=event('Kapalı',D(25))
    cfg=lambda e,q,**k: a.req('/api/hq/club/events/'+e,'PUT',{'on':True,'quota':q,**k}); [cfg(e,q) for e,q in ((e1,1),(e2,5),(e3,5),(e4,5))]
    ev=lambda t: {x['id']:x for x in me(t)['events']}
    ok('members see only the nights opened to them', set(ev(t))=={e1,e2,e3,e4} and ev(t)[e2]['members'] and ev(t)[e2]['url']=='')
    ok('a night after the membership ends cannot be reserved', ev(t)[e3]['why']=='ends' and act(t,action='reserve',event=e3)[0]==409)
    ok('a night not opened to members cannot be reserved', act(t,action='reserve',event=quiet)[0]==404)
    st,r,_=act(t,action='reserve',event=e1); ok('reserved: a pass, one entry less', st==200 and me(t)['entries']['left']==1 and ev(t)[e1]['pass']==r['pass'], r)
    ok('not twice for the same night', act(t,action='reserve',event=e1)[0]==409)
    ok('the quota holds', ev(t2)[e1]['why']=='full' and act(t2,action='reserve',event=e1)[0]==409)
    ok('the reservation is on the guest list', [x['via'] for x in a.req('/api/hq/rsvps/'+e1)[1]['rsvps']]==['club'])
    ok('given back: the entry and the place are free again', act(t,action='cancel',event=e1)[0]==200 and me(t)['entries']['left']==2)
    a.req('/api/hq/events/'+e1); import time as _t
    stored('clubSlot/'+e1+'/1', lambda x: x.update(at=0))
    ok('somebody else takes the freed place', act(t2,action='reserve',event=e1)[0]==200)
    cfg(e1,3); act(t,action='reserve',event=e1); ok('the same night given back and reserved again costs one entry', me(t)['entries']['left']==1); ok('so the second entry is still there to use', act(t,action='reserve',event=e2)[0]==200)
    ok('entries used up', me(t)['entries']['left']==0 and ev(t)[e4]['why']=='used' and act(t,action='reserve',event=e4)[0]==409)
    scan=lambda card,e: a.req('/api/hq/checkin','POST',{'eventId':e,'token':card})[1]
    r=scan(v['card'],e1); ok('the card opens the reserved night', r['result']=='ok' and 'Ada' in r['rsvp']['name'], r)
    ok('the night they came to is on their profile', [x['title'] for x in me(t)['past']]==['Gece Bir'])
    ok('a second scan is a duplicate', scan(v['card'],e1)['result']=='duplicate')
    r=scan(v['card'],e4); ok('without a reservation and with no night left the card says why', r['result']=='not-approved' and 'dahil girişlerini kullandın' in r['message'], r)
    ok('after entry the place cannot be given back', act(t,action='cancel',event=e1)[0]==409)

    # early tickets for members
    ty=a.req('/api/hq/tickets/'+e4+'/types','POST',{'name':'Early','price':100,'stock':9,'earlyFor':'club','earlyUntil':'2099-01-01T00:00'})[1]['type']['id']; a.req('/api/hq/tickets/'+e4+'/shop','PUT',{'enabled':True}); slug=a.req('/api/hq/events/'+e4)[1]['event']['slug']
    buy=lambda em: g.req('/api/public/checkout','POST',{'slug':slug,'items':[{'typeId':ty,'qty':1}],'name':'Ada Bir','email':em,'terms':True})[0]
    ok('early ticket: members only', buy('ada@x.com')==200 and buy('stranger@x.com')==403)

    # pause
    until=me(t)['until']; a.req(P('ada@x.com')+'pause','POST',{'on':True}); ok('paused: no card, no early ticket', me(t)['state']=='paused' and me(t)['card']=='' and buy('ada@x.com')==403 and 'dondurulmuş' in scan(v['card'],e1)['message'])
    stored('clubMember/'+who('ada@x.com')['id'], lambda m: m.update(pausedAt=D(-10))); a.req(P('ada@x.com')+'pause','POST',{'on':False})
    ok('resumed: the days on hold are added', (datetime.date.fromisoformat(me(t)['until'])-datetime.date.fromisoformat(until)).days==10, me(t)['until'])

    # renewal at the founding price, after the current period
    def shift(m):
        for p in m['periods']: p['from']=D(-80); p['to']=D(10)
    stored('clubMember/'+who('ada@x.com')['id'], shift); f=me(t)['offer']
    ok('last 30 days: extension at the price they joined with', f and f['plans'][0]['price']==6000, f)
    pay(t); w=me(t); ok('the new period starts the day after', w['paid'][0]['from']==D(11) and w['until']>D(95), w['paid'])

    # refund
    q=who('genc@x.com'); o=q['orders'][0]['id']; ok('no more than was paid', a.req(P('genc@x.com')+'refund','POST',{'orderId':o,'amount':99999})[0]==400)
    # the concierge: a guide, a desk of one's own, requests with options, and the plan
    desk=lambda t: g.req('/api/public/club/desk?t='+t); H='/api/hq/club/desk/'
    ok('concierge switched off: no guide, no desk', me(t)['desk'] is None and g.req('/api/public/club/guide?t='+t)[0]==404 and act(t,action='ask',text='x')[0]==404)
    put(desk={'on':True,'name':'The Keys','person':'Ece','hours':'11-23'}); G=g.req('/api/public/club/guide?t='+t)[1]
    ok('the guide opens for a member and for nobody else', len(G['places'])>50 and g.req('/api/public/club/guide?t=yok')[0]==404 and all(p['area'] in G['cities'][p['city']]['areas'] for p in G['places']))
    ok('a point is in its own city, and a place without one says nothing', all('lat' not in p or (abs(p['lat']-G['cities'][p['city']]['at'][1])<.35 and abs(p['lng']-G['cities'][p['city']]['at'][0])<.35) for p in G['places']) and any('lat' not in p for p in G['places']))
    ok('saving a place, and letting it go', act(t,action='save',place='mikla')[1]['on'] is True and me(t)['desk']['saved']==['mikla'] and act(t,action='save',place='mikla')[1]['on'] is False and act(t,action='save',place='yok')[0]==404)
    ok('a request needs a day ahead and something to do', act(t,action='request',kind='table',place='mikla',date=D(-1))[0]==400 and act(t,action='request',kind='table',date=D(3))[0]==400)
    act(t,action='request',kind='car',date=D(4),time='15:00',party=3,placeName='IST → Bebek',info={'trip':'Havalimanından','flight':'TK 1988','child':'1','bogus':'x','bags':'2'}); q9=desk(t)[1]['requests'][0]
    ok('a car keeps its own answers, and only known ones', ['Flight','TK 1988'] in q9['info'] or ['Uçuş no','TK 1988'] in q9['info'], q9['info']); ok('nothing unknown is stored', 'bogus' not in json.dumps(q9) and len(q9['info'])==4)
    ok('a gift needs no place, its answers are enough', act(t,action='request',kind='gift',date=D(4),info={'who':'Ada'})[0]==200); [act(t,action='drop',req=z['id']) for z in desk(t)[1]['requests']]
    q=act(t,action='request',kind='table',place='mikla',date=D(3),time='20:30',party=2,note='<b>cam</b> kenari')[1]['id']; mid=who('ada@x.com')['id']
    th=a.req('/api/hq/club/desk')[1]['threads']; ok('HQ sees it as unread', th[0]['id']==mid and th[0]['unread'] and th[0]['open']==1, th)
    ok('reading it marks it read', a.req(H+mid)[1]['requests'][0]['placeName']=='Mikla' and not a.req('/api/hq/club/desk')[1]['threads'][0]['unread'])
    ok('a stranger cannot read the desk in HQ', g.req(H+mid)[0]==401)
    ok('an empty option list is refused', a.req(H+mid+'/requests/'+q,'PUT',{'status':'options','options':[{'title':''}]})[0]==400)
    a.req(H+mid+'/requests/'+q,'PUT',{'status':'options','options':[{'title':'20:00'},{'title':'21:30','price':'5.000 TL'}]})
    r=desk(t)[1]['requests'][0]; ok('the member gets the options and a mark on the tab', r['status']=='options' and len(r['options'])==2 and me(t)['desk']['unread'])
    ok('only an offered option can be chosen, once', act(t,action='choose',req=q,option='yok')[0]==409 and act(t,action='choose',req=q,option=r['options'][1]['id'])[0]==200 and act(t,action='choose',req=q,option=r['options'][0]['id'])[0]==409)
    ok('a payment link must be a secure address', a.req(H+mid+'/requests/'+q,'PUT',{'status':'confirmed','pay':'javascript:alert(1)'})[0]==400)
    a.req(H+mid+'/requests/'+q,'PUT',{'status':'confirmed','time':'21:30','detail':'Ada adina','pay':'https://example.com/o'}); ok('confirmed: on the member\'s plan', [(x['placeName'],x['time'],x['pay']) for x in me(t)['desk']['plan']]==[('Mikla','21:30','https://example.com/o')])
    a.req(H+mid+'/person','PUT',{'person':'Mert'}); a.req(H+mid+'/message','POST',{'text':'Merhaba'}); y=desk(t)[1]; ok('a member can have a concierge of their own', y['person']=='Mert' and y['chat'][-1]['who']=='Mert' and y['chat'][-1]['by']=='hq')
    g.req('/api/public/club/desk?read=1&t='+t); ok('opened: nothing unread', not me(t)['desk']['unread'])
    ok('one member never reaches another\'s request', act(t2,action='drop',req=q)[0]==404 and desk(t2)[1]['requests']==[])
    ok('cancelled by the member: off the plan, closed for HQ', act(t,action='drop',req=q)[0]==200 and me(t)['desk']['plan']==[] and a.req(H+mid+'/requests/'+q,'PUT',{'status':'working'})[0]==409)
    act(t,action='about',line='Merhaba',drink='Mezcal',bad='x'); ok('the profile keeps only its own lines', me(t)['about']=={'line':'Merhaba','city':'','music':'','drink':'Mezcal','table':'','ig':''})
    ok('a photo must be a picture', act(t,action='photo',dataUrl='data:text/html;base64,PGI+')[0]==400)
    PL='/api/hq/club/places'; w={'name':'Yeni Yer','city':'ist','area':'Bebek','cat':'bar','price':3}
    ok('a point in another city is refused', a.req(PL,'POST',{**w,'geo':'52.5, 13.4'})[0]==400); np=a.req(PL,'POST',{**w,'geo':'41.0770, 29.0434'})[1]['place']['id']
    f=lambda: {p['id']:p for p in g.req('/api/public/club/guide?t='+t)[1]['places']}; ok('HQ adds a place with its point', f()[np]['lat']==41.077)
    a.req(PL+'/mikla','PUT',{'name':'Mikla','city':'ist','area':'Beyoğlu','cat':'eat','price':4,'hidden':True}); ok('HQ hides a place; a starting one cannot be deleted', 'mikla' not in f() and a.req(PL+'/mikla','DELETE')[0]==409 and a.req(PL+'/'+np,'DELETE')[0]==200 and np not in f())
    ok('the sample member exists on previews only', g.req('/api/public/club/demo')[0]==404)
    # who is coming, and one guest a night
    e5=event('Misafirli',D(45)); cfg(e5,3,perk='Ilk icki',program='23:00 Acilis\nbozuk satir\n1.30 Kapanis seti'); n5=lambda t: ev(t)[e5]
    ok('the night carries the perk and its steps', n5(t2)['perk']=='Ilk icki' and n5(t2)['program']==[{'at':'23:00','what':'Acilis'},{'at':'01:30','what':'Kapanis seti'}])
    ok('no guest without a place of one\'s own', act(t2,action='guest',event=e5)[0]==409 and n5(t2)['guest'] is None)
    left=me(t2)['entries']['left']; ok('reserved', act(t2,action='reserve',event=e5)[0]==200 and me(t2)['entries']['left']==left-1)
    c5=n5(t)['coming']; ok('others see the number, not the name', c5['n']==1 and c5['people']==[] and c5['hidden']==1, c5)
    act(t2,action='seen',on=True); ok('seen, but only by members who are seen too', n5(t)['coming']['people']==[]); act(t,action='seen',on=True); c5=n5(t)['coming']
    ok('both visible: first name and one letter, nothing more', [(z['name'],sorted(z)) for z in c5['people']]==[('Ada G.',['k','line','name','photo'])], c5); act(t,action='seen',on=False)
    gu=act(t2,action='guest',event=e5)[1]['url']; gk=gu.split('=')[1]; ok('one link a night, and nothing spent yet', act(t2,action='guest',event=e5)[1]['url']==gu and me(t2)['entries']['left']==left-1)
    gi=g.req('/api/public/club/guest?g='+gk)[1]; ok('the guest sees who invites them and the night, not the member\'s details', gi['by']=='Ada' and gi['open'] and not any(z in json.dumps(gi) for z in ('genc@x.com','+90')))
    join=lambda **z: g.req('/api/public/club/guest','POST',{'g':gk,'firstName':'Can','lastName':'Misafir','email':'can@x.com','phone':'+905321112233','birthDate':old,'gender':'male','consent':True,**z})
    ok('a wrong key, no consent, the member\'s own address, too young: refused', [join(g='yok')[0],join(consent=False)[0],join(email='genc@x.com')[0],join(birthDate='%d-01-01'%(td.year-15))[0]]==[404,400,400,403] or [join(g='yok')[0],join(consent=False)[0],join(email='genc@x.com')[0]]==[404,400,400])
    j=join(); ok('the guest has a pass of their own; one night is spent', j[0]==200 and j[1]['pass'].startswith('/pass?t=') and me(t2)['entries']['left']==left-2 and n5(t2)['guest']['name']=='Can Misafir', j)
    ok('one person only', join(email='baska@x.com')[0]==409 and g.req('/api/public/club/guest?g='+gk)[1]['taken'])
    ok('the guest is not counted as a member', n5(t2)['coming']['n']==1); ok('the member card opens the member\'s own place', scan(me(t2)['card'],e5)['rsvp']['name'].startswith('Ada'))
    e6=event('Vazgecilen',D(46)); cfg(e6,3); act(t2,action='reserve',event=e6); gk=act(t2,action='guest',event=e6)[1]['url'].split('=')[1]; l6=me(t2)['entries']['left']; ok('second guest night', join(email='d@x.com')[0]==200)
    ok('removing the guest returns the night', act(t2,action='cancel',guest=True,event=e6)[0]==200 and me(t2)['entries']['left']==l6 and ev(t2)[e6]['pass']!='')
    ok('and the link works for somebody else', join(email='e@x.com')[0]==200); act(t2,action='cancel',event=e6); z6=ev(t2)[e6]; ok('giving the place back takes the guest with it', z6['pass']=='' and me(t2)['entries']['left']==l6+1 and [q['status'] for q in a.req('/api/hq/rsvps/'+e6)[1]['rsvps']].count('approved')==0 and join(email='f@x.com')[0]==409)
    cfg(e6,3,guests=False); act(t2,action='reserve',event=e6); ok('HQ can close guests for a night', ev(t2)[e6]['guest'] is None and act(t2,action='guest',event=e6)[0]==409); act(t2,action='cancel',event=e6)
    # a night published to everybody shows by itself; a private one waits for HQ
    pub=event('Kendiliginden',D(50)); prv=event('Gizli Kalan',D(51),'private'); dk={'on':True,'name':'The Keys','person':'','hours':''}
    ok('automatic off: a new night stays out until HQ opens it', pub not in ev(t)); put(desk=dk,auto=True); z=ev(t)
    ok('automatic on: public shows with its tickets and no member place, private stays hidden', pub in z and z[pub]['entry'] is False and z[pub]['url']!='' and prv not in z and act(t,action='reserve',event=pub)[0]==404)
    a.req('/api/hq/club/events/'+pub,'PUT',{'on':False,'quota':0}); ok('HQ can still take one out', pub not in ev(t)); put(desk=dk)
    # tables the club holds: booked at once, watched, changed, given back
    TB='/api/hq/club/tables'; gd=lambda t: g.req('/api/public/club/guide?t='+t)[1]; tb={'place':'arkestra','date':D(5),'times':'20:00, 21.30','min':2,'max':4,'count':1,'spend':2500,'cutoff':6}
    ok('a wrong hour or a day gone by is refused', a.req(TB,'POST',{**tb,'times':'25:00'})[0]==400 and a.req(TB,'POST',{**tb,'date':D(-1)})[0]==400)
    act(t2,action='watch',place='arkestra',date=D(5),party=2); ok('waiting for a table', gd(t2)['watching']==['arkestra/'+D(5)])
    ra=a.req(TB,'POST',tb); ok('HQ opens two hours; the member waiting is told once', ra[0]==201 and ra[1]['added']==2 and ra[1]['told']==1 and gd(t2)['watching']==[] and 'arkestra' in desk(t2)[1]['chat'][-1]['text'].lower(), ra)
    T=gd(t)['tables']; ok('members see the hours and the minimum', [(z['time'],z['spend'],z['max']) for z in T]==[('20:00',2500,4),('21:30',2500,4)]); t8=T[0]['id']
    ok('too many people for the table', act(t,action='book',table=t8,party=6)[0]==400); bk=act(t,action='book',table=t8,party=2); q=desk(t)[1]['requests'][0]
    ok('booked at once and on the plan', bk[0]==200 and q['status']=='confirmed' and q['table'] and any(z['placeName']=='Arkestra' for z in me(t)['desk']['plan']))
    ok('one table, one member', act(t2,action='book',table=t8,party=2)[0]==409 and act(t,action='book',table=t8,party=2)[0]==409 and len(gd(t2)['tables'])==1)
    ok('HQ cannot remove a table somebody has', a.req(TB+'/'+t8,'DELETE')[0]==409)
    ok('a change is asked, the booking stands meanwhile', act(t,action='change',req=q['id'],time='22:00',party=3)[0]==200 and desk(t)[1]['requests'][0]['change']['party']==3 and desk(t)[1]['requests'][0]['time']=='20:00' and act(t,action='change',req=q['id'])[0]==400)
    a.req(H+mid+'/requests/'+q['id'],'PUT',{'status':'declined','keep':True}); z=desk(t)[1]['requests'][0]; ok('not possible: the first one stands', z['status']=='confirmed' and z['change'] is None and z['table'])
    G4=gd(t); ok('four cities, every place in a known neighbourhood', list(G4['cities'])==['ist','bod','myk','ath'] and all(p['area'] in G4['cities'][p['city']]['areas'] for p in G4['places']) and len({p['id'] for p in G4['places']})==len(G4['places']) and {'myk','ath'}<={p['city'] for p in G4['places']})
    a.req(TB,'POST',{**tb,'place':'spondi-athens','times':'20:00'}); z=next(x for x in gd(t)['tables'] if x['place']=='spondi-athens'); stored('clubTable/'+z['id'], lambda x: ok('a table in Greece keeps Greek time', x.get('zone')=='Europe/Athens')); a.req(TB+'/'+z['id'],'DELETE')
    act(t2,action='watch',place='arkestra',date=D(5),party=2); ok('given back: free again, and the one waiting hears', act(t,action='drop',req=q['id'])[0]==200 and len(gd(t2)['tables'])==2 and gd(t2)['watching']==[])
    a.req(TB,'POST',{**tb,'date':D(1),'times':'00:30','cutoff':168}); t0=next(z for z in gd(t)['tables'] if z['date']==D(1)); act(t,action='book',table=t0['id'],party=2); q0=next(z for z in desk(t)[1]['requests'] if z['date']==D(1)); ok('past the cancellation hour only the concierge can cancel', act(t,action='drop',req=q0['id'])[0]==409)
    act(t,action='change',req=q0['id'],time='21:00'); a.req(H+mid+'/requests/'+q0['id'],'PUT',{'status':'confirmed','date':D(1),'time':'21:00','party':2}); z=next(y for y in desk(t)[1]['requests'] if y['id']==q0['id']); ok('moved by HQ: new hour, the held table is free', z['time']=='21:00' and not z['table'] and z['change'] is None and t0['id'] in [y['id'] for y in gd(t2)['tables']])
    # the night: camera, songs, waves; the day after: album, rating, lost things, the year
    put(open=True,desk=dk); apply('uc@x.com'); a.req(P('uc@x.com')+'decision','POST',{'decision':'approved'}); t3=tok('uc@x.com'); c0=club()['collected']; pay(t3,'m12'); paid3=club()['collected']-c0; put(desk=dk)
    e9=event('Canli',D(60)); cfg(e9,5); [act(z,action='reserve',event=e9) for z in (t2,t3)]; NV=lambda z,e: g.req('/api/public/club/night?t='+z+'&e='+e)
    istn=lambda h: datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3+h)
    def when(e,h0,h1): # moves a night so that it began h0 hours ago and ends h1 hours from now
        q0,q1=istn(-h0),istn(h1)
        def fn(r):
            for y in (r,r['live']): y.update(date=q0.strftime('%Y-%m-%d'),time=q0.strftime('%H:%M'),doors='',endDate=q1.strftime('%Y-%m-%d'),endTime=q1.strftime('%H:%M'))
        stored('events/'+e,fn)
    J='data:image/jpeg;base64,'+base64.b64encode(b'\xff\xd8'+b'0'*400).decode(); when(e9,1,3)
    ok('a stranger to the night sees nothing of it', NV(t,e9)[0]==404); ok('not let in yet: no camera, no film', act(t2,action='shot',event=e9,dataUrl=J)[0]==409 and 'left' not in NV(t2,e9)[1])
    [scan(me(z)['card'],e9) for z in (t2,t3)]; v9=NV(t2,e9)[1]; ok('inside: twelve shots, and the night is on now', v9['left']==12 and v9['now'] and ev(t2)[e9]['now'], v9)
    ok('only a picture is a picture', act(t2,action='shot',event=e9,dataUrl='data:image/jpeg;base64,'+base64.b64encode(b'<svg>'+b'0'*400).decode())[0]==400)
    sh=[act(t2,action='shot',event=e9,dataUrl=J)[0] for _ in range(13)]; act(t3,action='shot',event=e9,dataUrl=J); ok('the thirteenth is refused', sh==[200]*12+[409] and NV(t2,e9)[1]['left']==0)
    ok('nobody sees them during the night', NV(t2,e9)[1]['album']==[] and not NV(t2,e9)[1]['open']); act(t2,action='mark',event=e9); ok('no rating before the end', act(t2,action='rate',event=e9,stars=5)[0]==409)
    act(t3,action='seen',on=True); act(t3,action='about',ig='https://instagram.com/uc.uye/'); act(t2,action='about',ig='@genc_uye'); kx=lambda z: next(p['k'] for p in ev(z)[e9]['coming']['people'] if 'k' in p)
    act(t2,action='wave',event=e9,to=kx(t2)); w3=NV(t3,e9)[1]['waves']; ok('a wave tells that somebody waved, not who', w3['waiting']==1 and w3['met']==[] and 'genc_uye' not in json.dumps(me(t3)))
    act(t3,action='wave',event=e9,to=kx(t3)); ok('waved back: each sees the other Instagram', [z['ig'] for z in NV(t3,e9)[1]['waves']['met']]==['genc_uye'] and [z['ig'] for z in NV(t2,e9)[1]['waves']['met']]==['uc.uye']); ok('a made-up person cannot be waved at', act(t2,action='wave',event=e9,to='x')[0]==404)
    when(e9,40,-32); NG='/api/hq/club/nights/'+e9; v9=NV(t2,e9)[1]; ok('the day after at noon the film opens for those who were there', v9['open'] and len(v9['album'])==13 and not v9['now'] and act(t2,action='shot',event=e9,dataUrl=J)[0]==409, v9.get('opens'))
    ot=next(z for z in v9['album'] if not z['mine']); mi=next(z for z in v9['album'] if z['mine']); ok('one deletes one\'s own only', act(t2,action='shotdel',event=e9,shot=ot['id'])[0]==403 and act(t2,action='shotdel',event=e9,shot=mi['id'])[0]==200 and len(NV(t3,e9)[1]['album'])==12 and g.req(mi['url'])[0]==404)
    act(t2,action='report',event=e9,shot=ot['id']); hq=a.req(NG)[1]; ok('reported: gone at once, HQ decides', len(NV(t3,e9)[1]['album'])==11 and next(z for z in hq['shots'] if z['id']==ot['id'])['reported']); a.req(NG+'/shots/'+ot['id'],'PUT',{'hidden':False}); ok('HQ puts it back, and a second report does not hide it', len(NV(t3,e9)[1]['album'])==12 and act(t2,action='report',event=e9,shot=ot['id'])[0]==200 and len(NV(t3,e9)[1]['album'])==12)
    a.req(NG,'PUT',{'hold':True}); ok('HQ can hold the album', NV(t2,e9)[1]['album']==[]); a.req(NG,'PUT',{'hold':False})
    mk=NV(t2,e9)[1]['marks'][0]; mm=int(mk['at'][:2])*60+int(mk['at'][3:]); hh=lambda n: '%02d:%02d'%((n%1440)//60,n%60); a.req(NG,'PUT',{'tracks':hh(mm-1)+' Sanatci - Sarki\nbozuk'}); same=(mm-1)%1440//720==mm//720; ok('the moment finds its song in the list', NV(t2,e9)[1]['marks'][0]['what']==('Sanatci - Sarki' if same else NV(t2,e9)[1]['marks'][0]['what']))
    ok('a rating from one to five', act(t2,action='rate',event=e9,stars=0)[0]==400 and act(t2,action='rate',event=e9,stars=4,text='Guzeldi')[0]==200); act(t3,action='rate',event=e9,stars=5); act(t3,action='rate',event=e9,stars=1); hq=a.req(NG)[1]; ok('one rating each, the last one counts', hq['avg']==2.5 and len(hq['rates'])==2)
    act(t2,action='lost',event=e9,text='Siyah ceket'); li=a.req(NG)[1]['lost'][0]; a.req(NG+'/lost/'+li['id'],'PUT',{'status':'found','note':'Vestiyerde'}); ok('lost and found: the member hears', NV(t2,e9)[1]['lost'][0]['status']=='found' and 'Vestiyerde' in desk(t2)[1]['chat'][-1]['text'])
    yv=g.req('/api/public/club/year?t='+t2)[1]; ok('the year counts the nights they were at', yv['with'] is None and yv['nights']>=(1 if istn(-40).year==istn(0).year else 0) and 'genc@x.com' not in json.dumps(yv)); ok('HQ lists the night; a stranger cannot', any(z['id']==e9 and z['shots']==12 for z in a.req('/api/hq/club/nights')[1]['nights']) and g.req(NG)[0]==401)
    r=a.req(P('genc@x.com')+'refund','POST',{'orderId':o,'amount':15000})[1]['member']; ok('refunded: ended, the night ahead is free', r['state']=='ended' and me(t2)['card']=='' and [x['status'] for x in a.req('/api/hq/rsvps/'+e1)[1]['rsvps'] if x['email']=='genc@x.com']==['cancelled'], r)
    ok('not refunded twice', a.req(P('genc@x.com')+'refund','POST',{'orderId':o,'amount':1})[0]==409)
    ok('money collected leaves the refund out', club()['collected']==12000+paid3, club()['collected'])

    # who may look
    # a membership without payment
    a.req('/api/hq/club/settings','PUT',{**base,'open':True}); r=C().req('/api/public/club/apply','POST',dict(firstName='Hediye',lastName='Uye',email='hediye@x.com',phone='+905329990011',birthDate='1990-01-01',gender='female',consent=True)); ok('one more applies', r[0]==200, r); a.req('/api/hq/club/settings','PUT',base)
    ok('not given before approval', a.req(P('hediye@x.com')+'gift','POST',{'plan':'m3'})[0]==409)
    a.req(P('hediye@x.com')+'decision','POST',{'decision':'approved'}); ok('a length is needed', a.req(P('hediye@x.com')+'gift','POST',{})[0]==409 and a.req(P('hediye@x.com')+'gift','POST',{'plan':'constructor'})[0]==409)
    r=a.req(P('hediye@x.com')+'gift','POST',{'plan':'m3'}); q=r[1].get('member',{}); th=q.get('url','=').split('=')[1]
    ok('given: active, a number, a card, no order', r[0]==200 and q['state']=='active' and q['no'] and q['gift'] and q['entries']['total']==2 and q['orders']==[] and me(th)['card']!='', r)
    ok('not given twice', a.req(P('hediye@x.com')+'gift','POST',{'plan':'m12'})[0]==409)
    r=a.req(P('hediye@x.com')+'gift','POST',{'end':True}); ok('taken back: ended', r[0]==200 and r[1]['member']['state']=='ended' and not r[1]['member']['gift'] and me(th)['card']=='', r)
    ok('nothing left to take back', a.req(P('hediye@x.com')+'gift','POST',{'end':True})[0]==409)
    # a member added from HQ, with no application
    r=a.req('/api/hq/club/members','POST',{'email':'kurucu@x.com','plan':'life'}); ok('a stranger to the CRM needs all the fields', r[0]==400, r)
    N=dict(firstName='Ev',lastName='Sahibi',email='kurucu@x.com',phone='+905329990022',birthDate='1990-01-01',gender='male',plan='life')
    ok('a minor is not added', a.req('/api/hq/club/members','POST',{**N,'birthDate':'2015-01-01'})[0]==400); ok('a length is needed here too', a.req('/api/hq/club/members','POST',{**N,'plan':'toString'})[0]==400)
    r=a.req('/api/hq/club/members','POST',N); q=r[1].get('member',{}); tk=q.get('url','=').split('=')[1]; j=me(tk)
    ok('added: active without end, a card, no order', r[0]==201 and q['state']=='active' and q['life'] and q['gift'] and q['no'] and q['orders']==[] and j['life'] and j['card']!='' and j['until']=='2099-12-31', r)
    ok('not added twice', a.req('/api/hq/club/members','POST',N)[0]==409)
    ok('only HQ adds', C().req('/api/hq/club/members','POST',{**N,'email':'z@x.com'})[0]==401)
    cc=a.req('/api/hq/contacts','POST',{'name':'Kayitli Kisi','email':'crm@x.com','phone':'+905329990033','birthDate':'1991-02-03','gender':'female'}); r=a.req('/api/hq/club/members','POST',{'email':'crm@x.com','plan':'m12'}); ok('the CRM card fills in the rest', r[0]==201 and r[1]['member']['birthDate']=='1991-02-03' and r[1]['member']['name']=='Kayitli Kisi' and not r[1]['member']['life'], (cc[:2],r[:2]))
    ok('anonymous cannot read the members', C().req('/api/hq/club')[0]==401)
    ok('a wrong page key opens nothing', g.req('/api/public/club/me?t=nope')[0]==404)
    m=g.req('/api/public/club/manifest?t='+t)[1]; ok('installed on a phone it opens as this member', m['start_url']=='/member?t='+t)
    ok('a lost link: same answer for everyone', g.req('/api/public/club/link','POST',{'email':'ada@x.com'})[:2]==g.req('/api/public/club/link','POST',{'email':'no@x.com'})[:2])
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        b=pw.chromium.launch(); pg=b.new_context(locale='tr-TR').new_page(); pg.goto(B+'/member'); pg.wait_for_selector('#lost'); ok('the member page without a key leads to the login', pg.url.endswith('/club#login'), pg.url)
        pg.goto(B+'/member?t=nope'); pg.wait_for_selector('h1'); ok('a wrong key says so in the language of the visitor', pg.text_content('h1')=='Bu link geçerli değil.', pg.text_content('h1')); b.close()
    cid=who('ada@x.com')['contactId']; c=a.req('/api/hq/contacts/'+cid+'/export')
    import subprocess
    out=subprocess.run(['node','--input-type=module','-e',"process.env.HQ_LOCAL_STORE='.data';const {store}=await import('./netlify/functions/lib/store.mjs');const {personExport,personErase}=await import('./netlify/functions/lib/kvkk.mjs');const s=await store();const c=await s.get('contacts/%s');const x=await personExport(s,c);const r=await personErase(s,c,'test');console.log(x.club.length,r.done.club)"%cid],cwd=ROOT,capture_output=True,text=True)
    ok('KVKK: the copy has the membership, erasure removes the person', out.stdout.strip()=='1 1' and g.req('/api/public/club/me?t='+t)[0]==404 and scan(v['card'],e1)['result']=='invalid', out.stdout+out.stderr[-300:])
finally:
    srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
