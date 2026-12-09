# The table page shows the venue's plan: taken tables are closed, a free one can be picked and is held until HQ decides (python3 tests/table_picker.py).
import sys, os, json, threading, http.server
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
MAIL=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def do_POST(self): MAIL.append(json.loads(self.rfile.read(int(self.headers['content-length'])))); self.send_response(202); self.end_headers(); self.wfile.write(b'{"id":"m1"}')
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8993),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(RESEND_API_KEY='re', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8993/emails')
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    def event(title, venue, date='2027-12-20', publish=True):
        e=a.req('/api/hq/events','POST',{'title':title,'venue':venue,'city':'Istanbul','date':date,'time':'22:00','visibility':'private'})[1]['event']
        return a.req('/api/hq/events/'+e['id']+'/publish','POST',{})[1]['event'] if publish else e
    e1=event("Santa's Guestlist",'ALICE Club'); e2=event('Another Night','Alice'); roof=event('Elsewhere','Some Rooftop'); draft=event('Draft','Alice',publish=False)
    PP='/api/public/table-plan?e='; P='/api/hq/venue-links/plan'; N='/api/hq/venue-links/notes'
    ask=lambda name,email,table,ev=e1,party=4,phone='+90 532 111 22 44': anon.req('/api/public/enquiries','POST',{'kind':'table','name':name,'email':email,'phone':phone,'party':party,'area':'either','eventId':ev['id'],'tableId':table},headers={'x-test-ip':email}) # each guest from their own address: the form allows 8 an hour per address
    enq=lambda: {x['email']:x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['kind']=='table'}

    st,j,_=anon.req(PP+e1['id']); ts=[s for s in j['plan']['shapes'] if s['k']=='table']
    ok('the public plan: the venue plan, every table free, no login needed', st==200 and j['plan']['name']=='Alice Club' and len(ts)==24 and j['taken']==[], j.get('taken'))
    ok('a venue without a plan, a draft and an unknown event', anon.req(PP+roof['id'])[1]=={'event':{'id':roof['id'],'title':'Elsewhere','date':'2027-12-20'},'plan':None} and anon.req(PP+draft['id'])[0]==404 and anon.req(PP+'nope')[0]==404 and anon.req('/api/public/table-plan')[0]==404)

    # ---------- a reservation seated in HQ closes the table ----------
    mk=a.req(N,'POST',{'event':e1['id'],'name':'Kerem Öztürk','people':6})[1]['table']['key']; a.req(P,'PUT',{'event':e1['id'],'table':'table-3','add':{'type':'table','id':mk}})
    st,j,_=anon.req(PP+e1['id']); ok('a seated table is taken; nobody is named', j['taken']==['table-3'] and 'Kerem' not in json.dumps(j), j['taken'])
    ok('the other event at the same venue is untouched', anon.req(PP+e2['id'])[1]['taken']==[])
    st,j,_=ask('Late Guest','late@x.com','table-3'); ok('a taken table cannot be picked', st==409 and j.get('taken') is True and 'late@x.com' not in enq(), (st,j))
    ok('must be a table of the plan', ask('X Y','x@x.com','bar')[0]==400 and ask('X Y','x@x.com','nope')[0]==400 and 'x@x.com' not in enq())

    # ---------- picking ----------
    st,j,_=ask('Selin Talep','selin@x.com','sedir-3',party=5); q=enq()['selin@x.com']
    ok('a free table is picked: the request carries the table', st==200 and q['pick']=='sedir-3' and q['pickLabel']=='Sedir 3' and q['party']==5 and q['status']=='new', q)
    ok('HQ is told which table by e-mail', any('Sedir 3' in x.get('html','') and 'Seçtiği masa' in x.get('html','') for x in MAIL))
    ok('it is on hold at once', sorted(anon.req(PP+e1['id'])[1]['taken'])==['sedir-3','table-3'])
    st,j,_=ask('Second Guest','second@x.com','sedir-3'); ok('nobody else can pick it', st==409 and j.get('taken') is True and 'second@x.com' not in enq())
    st,j,_=ask('Selin Talep','selin@x.com','table-1'); ok('one table on hold per person per event', st==409 and 'taken' not in j and 'table-1' not in anon.req(PP+e1['id'])[1]['taken'], (st,j))
    ok('the same person can pick at another event', ask('Selin Talep','selin@x.com','sedir-3',ev=e2)[0]==200 and anon.req(PP+e2['id'])[1]['taken']==['sedir-3'])
    st,j,_=a.req(P+'?event='+e1['id']); ok('HQ sees who is waiting on which table; it is not a seated reservation yet', j['holds']=={'sedir-3':[{'id':q['id'],'name':'Selin Talep','people':5}]} and j['assign']['sedir-3']==[] and all(o['name']!='Selin Talep' for o in j['options']), j['holds'])
    st,j,_=anon.req('/api/public/enquiries','POST',{'kind':'table','name':'No Pick','email':'nopick@x.com','phone':'+90 532 111 22 55','party':2,'area':'backstage','eventId':e1['id']}); ok('a request without a pick still works', st==200 and 'pick' not in enq()['nopick@x.com'] and enq()['nopick@x.com']['area']=='backstage')
    st,j,_=ask('Roof Guest','roof@x.com','table-1',ev=roof); ok('an event without a plan takes no pick', st==400, (st,j))

    # ---------- HQ decides ----------
    st,j,_=a.req('/api/hq/enquiries/'+q['id']+'/confirm','POST',{'party':5,'area':'standard','dryRun':True}); ok('a dry run seats nobody', a.req(P+'?event='+e1['id'])[1]['assign']['sedir-3']==[])
    st,j,_=a.req('/api/hq/enquiries/'+q['id']+'/confirm','POST',{'party':5,'area':'standard'}); pj=a.req(P+'?event='+e1['id'])[1]
    ok('confirming seats the reservation at the picked table', st==200 and j['enquiry']['table']['seated']=='Sedir 3' and [(o['name'],o['people'],o['src']) for o in pj['assign']['sedir-3']]==[('Selin Talep',5,'Onaylı masa talebi')] and pj['holds']=={}, (st,pj['assign']['sedir-3'],pj['holds']))
    ok('still taken for guests, now as a reservation', sorted(anon.req(PP+e1['id'])[1]['taken'])==['sedir-3','table-3'])
    a.req(P,'PUT',{'event':e1['id'],'table':'back-1','add':{'type':'table','id':'q-'+q['id']}}); a.req('/api/hq/enquiries/'+q['id']+'/confirm','POST',{'party':5,'area':'standard','again':True})
    ok('moved in HQ: the old table is free again, and sending the confirmation again does not move it back', sorted(anon.req(PP+e1['id'])[1]['taken'])==['back-1','table-3'])
    ask('Deniz Vazgeçen','deniz@x.com','paris'); d=enq()['deniz@x.com']; ok('held', 'paris' in anon.req(PP+e1['id'])[1]['taken'])
    a.req('/api/hq/enquiries/'+d['id'],'PUT',{'status':'open'}); ok('still held while HQ is looking into it', 'paris' in anon.req(PP+e1['id'])[1]['taken'])
    a.req('/api/hq/enquiries/'+d['id'],'PUT',{'status':'done'}); ok('closing the request without confirming frees the table', 'paris' not in anon.req(PP+e1['id'])[1]['taken'] and ask('Next Guest','next@x.com','paris')[0]==200)

    # ---------- pages ----------
    st,h,_=anon.req('/tables',raw=True); ok('the table page carries the picker', st==200 and 'table-plan' in h and 'plan-svg' in h and 'tableId' in h and 'Choose your table' in h)
    st,h,_=a.req('/hq',raw=True); ok('HQ bundle: the link, the waiting state and the picked table', 'Masa seçim linki' in h and 'fpHold' in h and 'Plandan seçti' in h and 'onay bekliyor' in h)
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); sys.exit(0 if all(R) else 1)
