# Cancelling a table in HQ: a confirmed request stops being a reservation, a waiting pick gives its table back (python3 tests/table_cancel.py).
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
    e=a.req('/api/hq/events','POST',{'title':"Santa's Guestlist",'venue':'Alice','city':'Istanbul','date':'2027-12-20','time':'22:00','visibility':'private'})[1]['event']; e=a.req('/api/hq/events/'+e['id']+'/publish','POST',{})[1]['event']
    PP='/api/public/table-plan?e='+e['id']; P='/api/hq/venue-links/plan'; E='/api/hq/enquiries/'
    ask=lambda name,email,table=None: anon.req('/api/public/enquiries','POST',dict({'kind':'table','name':name,'email':email,'phone':'+90 532 111 22 44','party':4,'area':'either','eventId':e['id']},**({'tableId':table} if table else {})),headers={'x-test-ip':email})
    enq=lambda: {x['email']:x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['kind']=='table'}
    taken=lambda: sorted(anon.req(PP)[1]['taken']); tables=lambda: [t['name'] for t in a.req('/api/hq/venue-links/notes?event='+e['id'])[1]['tables']]

    ask('Selin Talep','selin@x.com','sedir-3'); ask('Deniz Bekleyen','deniz@x.com','paris'); ask('Plansız Talep','plansiz@x.com'); q=enq()
    ok('anon cannot cancel', anon.req(E+q['selin@x.com']['id']+'/cancel','POST',{})[0]==401)
    # ---------- a pick that is still waiting ----------
    st,j,_=a.req(E+q['deniz@x.com']['id']+'/cancel','POST',{}); ok('a waiting pick is cancelled: closed, marked, table free again', st==200 and j['enquiry']['status']=='done' and j['enquiry']['cancelled']['was']=='pending' and 'table' not in j['enquiry'] and taken()==['sedir-3'], (st,j))
    ok('cancelling twice is refused', a.req(E+q['deniz@x.com']['id']+'/cancel','POST',{})[0]==409)
    ok('the freed table can be picked by someone else', ask('Next Guest','next@x.com','paris')[0]==200)
    # ---------- a confirmed table ----------
    a.req(E+q['selin@x.com']['id']+'/confirm','POST',{'party':5,'area':'standard'}); n=len(MAIL)
    ok('confirmed and seated', tables()==['Selin Talep'] and a.req(P+'?event='+e['id'])[1]['assign']['sedir-3'][0]['name']=='Selin Talep')
    st,j,_=a.req(E+q['selin@x.com']['id']+'/cancel','POST',{}); pj=a.req(P+'?event='+e['id'])[1]
    ok('a confirmed table is cancelled: no longer a reservation, off the plan, free for guests', st==200 and j['enquiry']['cancelled']['was']=='confirmed' and j['enquiry']['cancelled']['party']==5 and 'table' not in j['enquiry'] and tables()==[] and pj['assign']['sedir-3']==[] and pj['options']==[] and 'sedir-3' not in taken(), (st,j,pj['assign']['sedir-3']))
    ok('the guest is told nothing', len(MAIL)==n)
    key=a.req('/api/hq/venue-links','POST',{'venue':'Alice'})[1]['link']['url'].split('k=')[1]; ok('the venue no longer sees the table', anon.req('/api/public/venue?k='+key)[1]['event']['tables']==[])
    st,j,_=a.req(E+q['selin@x.com']['id']+'/confirm','POST',{'party':5,'area':'standard'}); ok('it can be confirmed again later, and is seated again', st==200 and 'cancelled' not in j['enquiry'] and tables()==['Selin Talep'] and a.req(P+'?event='+e['id'])[1]['assign']['sedir-3'][0]['name']=='Selin Talep', (st,j))
    # ---------- a request without a pick, other kinds ----------
    st,j,_=a.req(E+q['plansiz@x.com']['id']+'/cancel','POST',{}); ok('a request without a pick can be cancelled too', st==200 and j['enquiry']['status']=='done')
    anon.req('/api/public/enquiries','POST',{'kind':'contact','name':'Bir Kişi','email':'c@x.com','message':'hi'},headers={'x-test-ip':'c'}); cid=[x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['kind']=='contact'][0]['id']
    ok('only table requests', a.req(E+cid+'/cancel','POST',{})[0]==400)
    log=[x['action'] for x in a.req('/api/hq/audit')[1].get('entries',a.req('/api/hq/audit')[1].get('items',[]))]
    ok('cancelling is in the record of actions', 'Masayı iptal etti' in log and 'Masa talebini iptal etti' in log, log[:8])
    st,h,_=a.req('/hq',raw=True); ok('HQ bundle carries the cancel controls', 'Masayı iptal et' in h and 'Talebi iptal et' in h and 'data-hold' in h and 'data-pcancel' in h and 'Masa iptal edildi' in h)
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); sys.exit(0 if all(R) else 1)
