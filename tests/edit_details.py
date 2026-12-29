# Correcting things in HQ: a guest's name / e-mail / phone, every field of a table request, and undoing a cancellation (python3 tests/edit_details.py).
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
    e=a.req('/api/hq/events','POST',{'title':"Santa's Guestlist",'venue':'Alice','city':'Istanbul','date':'2027-12-20','time':'22:00','visibility':'private'})[1]['event']; e=a.req('/api/hq/events/'+e['id']+'/publish','POST',{})[1]['event']; tok=e['inviteToken']
    # ---------- guests ----------
    for n,em,ph in [('Lal Korkmaz','lal@x.com','+90 532 111 22 33'),('Ada Yılmaz','ada@x.com','+90 532 111 22 34')]: anon.req('/api/public/rsvp','POST',{'t':tok,'name':n,'email':em,'phone':ph,'consent':True},headers={'x-test-ip':em})
    rs={r['email']:r for r in a.req('/api/hq/rsvps/'+e['id'])[1]['rsvps']}; G='/api/hq/rsvps/'+e['id']+'/'+rs['lal@x.com']['id']+'/details'
    ok('anon cannot edit a guest', anon.req(G,'PUT',{'name':'X','email':'x@x.com','phone':''})[0]==401)
    st,j,_=a.req(G,'PUT',{'name':'Lâl Korkmaz Demir','email':'lal@x.com','phone':'0507 442 73 01'}); ok('name and phone corrected; a local number is stored with its country code', st==200 and j['rsvp']['name']=='Lâl Korkmaz Demir' and j['rsvp']['phone']=='+905074427301', (st,j))
    ok('a number that cannot be a phone is refused, an empty one is fine', a.req(G,'PUT',{'name':'Lal','email':'lal@x.com','phone':'12345'})[0]==400 and a.req(G,'PUT',{'name':'Lal','email':'lal@x.com','phone':''})[1]['rsvp']['phone']=='')
    ok('name and a valid e-mail are required', a.req(G,'PUT',{'name':' ','email':'lal@x.com','phone':''})[0]==400 and a.req(G,'PUT',{'name':'Lal','email':'nope','phone':''})[0]==400)
    ok('the e-mail cannot be another guest’s', a.req(G,'PUT',{'name':'Lal','email':'ada@x.com','phone':''})[0]==409)
    st,j,_=a.req(G,'PUT',{'name':'Lal Korkmaz','email':'Lal.New@x.com','phone':'+905074427301'}); ok('e-mail changed', st==200 and j['rsvp']['email']=='lal.new@x.com')
    st,j,_=anon.req('/api/public/rsvp','POST',{'t':tok,'name':'Someone Else','email':'lal@x.com','consent':True},headers={'x-test-ip':'z'}); n=len(a.req('/api/hq/rsvps/'+e['id'])[1]['rsvps'])
    ok('the old address is free for a new guest, the new one is taken', n==3 and anon.req('/api/public/rsvp','POST',{'t':tok,'name':'Dup','email':'lal.new@x.com','consent':True},headers={'x-test-ip':'y'})[1].get('created') is False and len(a.req('/api/hq/rsvps/'+e['id'])[1]['rsvps'])==3, n)

    # ---------- table requests ----------
    E='/api/hq/enquiries/'; P='/api/hq/venue-links/plan?event='+e['id']; PP='/api/public/table-plan?e='+e['id']
    anon.req('/api/public/enquiries','POST',{'kind':'table','name':'Selin Talep','email':'selin@x.com','phone':'+90 532 111 22 44','party':4,'eventId':e['id'],'tableId':'sedir-3'},headers={'x-test-ip':'s'})
    qid=[x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['kind']=='table'][0]['id']; taken=lambda: sorted(anon.req(PP)[1]['taken'])
    # a number corrected on the CRM card is corrected on the person's table request, where messages take it from
    en=lambda: [x for x in a.req(E[:-1])[1]['enquiries'] if x['id']==qid][0]; cid=en()['contactId']; K='/api/hq/contacts/'
    st,j,_=a.req(K+cid,'PUT',{'phone':'0532 999 88 77'}); ok('CRM number corrected: the table request follows', st==200 and j['tables']==1 and en()['phone']=='+905329998877', (st,j,en()['phone']))
    a.req(E+qid,'PUT',{'phone':'+905321110000'}); st,j,_=a.req(K+cid,'PUT',{'phone':'+905321112244'}); ok('a number written on the request by hand stays', j['tables']==0 and en()['phone']=='+905321110000', (j,en()['phone']))
    o=a.req('/api/hq/contacts','POST',{'name':'Bora Diğer','phone':'+905327776655'}); st,j,_=a.req(K+cid,'PUT',{'phone':'0532 777 66 55'}); ok('a number that is someone else’s is refused, with the name', st==409 and 'Bora Diğer' in j['error'], (st,j)); a.req(E+qid,'PUT',{'phone':'+905321112244'})
    st,j,_=a.req(E+qid,'PUT',{'name':'Selin Talep Kaya','phone':'0532 999 88 77','email':'selin.k@x.com','party':7,'pick':'table-2'}); q=j['enquiry']
    ok('a waiting request: name, phone, e-mail, party and table all change; the hold moves with the table', st==200 and (q['name'],q['phone'],q['email'],q['party'],q['pick'],q['pickLabel'])==('Selin Talep Kaya','+905329998877','selin.k@x.com',7,'table-2','Table 2') and taken()==['table-2'], (st,q))
    ok('bad values are refused and change nothing', a.req(E+qid,'PUT',{'name':''})[0]==400 and a.req(E+qid,'PUT',{'email':'x'})[0]==400 and a.req(E+qid,'PUT',{'phone':'123'})[0]==400 and a.req(E+qid,'PUT',{'pick':'bar'})[0]==400 and taken()==['table-2'])
    st,j,_=a.req(E+qid,'PUT',{'status':'open','note':'aradım'}); ok('status and note alone still work and touch nothing else', st==200 and j['enquiry']['status']=='open' and j['enquiry']['name']=='Selin Talep Kaya' and j['enquiry']['pick']=='table-2')
    a.req(E+qid+'/confirm','POST',{'party':7,'area':'standard'}); pj=a.req(P)[1]; ok('confirmed at the edited table', pj['assign']['table-2'][0]['name']=='Selin Talep Kaya' and pj['assign']['table-2'][0]['people']==7)
    st,j,_=a.req(E+qid,'PUT',{'name':'Selin Kaya','party':9,'pick':'back-1','area':'backstage'}); pj=a.req(P)[1]
    ok('a confirmed table: the reservation follows its new name, size and table', st==200 and pj['assign']['table-2']==[] and [(o['name'],o['people']) for o in pj['assign']['back-1']]==[('Selin Kaya',9)] and j['enquiry']['table']['party']==9 and j['enquiry']['table']['area']=='backstage' and taken()==['back-1'], (st,pj['assign']['back-1']))
    st,j,_=a.req(E+qid,'PUT',{'pick':''}); ok('the table can be taken off: still a reservation, seated nowhere', st==200 and 'pick' not in j['enquiry'] and a.req(P)[1]['assign']['back-1']==[] and [o['name'] for o in a.req(P)[1]['options']]==['Selin Kaya'] and taken()==[])
    a.req(E+qid,'PUT',{'pick':'paris'})
    # ---------- undoing a cancellation ----------
    ok('nothing to undo yet', a.req(E+qid+'/restore','POST',{})[0]==409)
    a.req(E+qid+'/cancel','POST',{}); ok('cancelled', a.req(P)[1]['options']==[] and taken()==[])
    n=len(MAIL); st,j,_=a.req(E+qid+'/restore','POST',{}); pj=a.req(P)[1]
    ok('cancellation undone: a reservation again, back at its table, nobody is messaged', st==200 and j['enquiry']['table']['status']=='confirmed' and j['enquiry']['table']['party']==9 and 'cancelled' not in j['enquiry'] and [(o['name'],o['people']) for o in pj['assign']['paris']]==[('Selin Kaya',9)] and taken()==['paris'] and len(MAIL)==n, (st,j))
    ok('and it can be cancelled again', a.req(E+qid+'/cancel','POST',{})[0]==200 and a.req(E+qid+'/restore','POST',{})[0]==200)
    anon.req('/api/public/enquiries','POST',{'kind':'table','name':'Deniz Bekleyen','email':'deniz@x.com','phone':'+90 532 111 22 55','party':2,'eventId':e['id'],'tableId':'table-1'},headers={'x-test-ip':'d'})
    did=[x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['email']=='deniz@x.com'][0]['id']; a.req(E+did+'/cancel','POST',{})
    st,j,_=a.req(E+did+'/restore','POST',{}); ok('a waiting request waits again and holds its table', st==200 and j['enquiry']['status']=='new' and 'table' not in j['enquiry'] and taken()==['paris','table-1'])
    log=[x['action'] for x in a.req('/api/hq/audit')[1].get('entries',a.req('/api/hq/audit')[1].get('items',[]))]
    ok('edits are in the record of actions', 'Misafir bilgilerini düzenledi' in log and 'Masa iptalini geri aldı' in log and 'Talebi güncelledi' in log, log[:8])
    st,h,_=a.req('/hq',raw=True); ok('HQ bundle carries the edit forms', 'gd-f' in h and 'Bilgileri kaydet' in h and 'İptali geri al' in h and 'f-pick' in h and 'data-edit-m' in h)
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); sys.exit(0 if all(R) else 1)
