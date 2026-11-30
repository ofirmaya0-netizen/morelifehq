# Booking logistics (flights, transfers, hotel, show day) and the day sheet PDF that goes to the artist and manager by itself
# (python3 tests/day_sheet.py). Uses a local stand-in for the mail provider.
import sys, os, json, threading, http.server, glob, base64, datetime, io
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
SENT=[]; FAIL={'on':False}
class Mock(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['content-length'])))
        if FAIL['on']: self.send_response(422); self.end_headers(); self.wfile.write(b'{"message":"Domain not verified"}'); return
        SENT.append(b); self.send_response(200); self.end_headers(); self.wfile.write(b'{"id":"m1"}')
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8996),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(RESEND_API_KEY='re_test', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8996/emails')
from harness import *
def day(n): return (datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=3)))+datetime.timedelta(days=n)).strftime('%Y-%m-%d')
def patch(bid, fn):
    hit=[f for f in glob.glob(ROOT+'/.data/**/*', recursive=True) if os.path.isfile(f) and 'bookings' in f and bid in f]; assert hit, bid
    j=json.load(open(hit[0])); fn(j); json.dump(j, open(hit[0],'w'))
def quiet_over(j): j['adv']['changedAt']='2020-01-01T00:00:00.000Z'
def pdf_text(b64):
    try: import pdfplumber
    except Exception: return None
    return '\n'.join(p.extract_text() or '' for p in pdfplumber.open(io.BytesIO(base64.b64decode(b64))).pages)
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    show=day(30)
    st,j,_=a.req('/api/hq/bookings','POST',{'artist':'PAWSA','agency':'Primary Talent','date':show,'venue':'Lucca Beach','city':'Bodrum','fee':'100000'}); bid=j['booking']['id']; A='/api/hq/bookings/'+bid+'/advance'
    ok('new booking: nothing entered yet', j['booking']['advance']['state']=='none' and 'adv' not in j['booking'] and len(j['booking']['advance']['missing'])==7, j['booking']['advance'])
    ok('anon cannot touch logistics or the PDF', [anon.req(A,'PUT',{'note':'x'})[0], anon.req(A+'/daysheet.pdf')[0], anon.req(A+'/send','POST',{})[0]]==[401,401,401])
    ok('no PDF before anything is entered', a.req(A+'/daysheet.pdf')[0]==404)
    ok('bad e-mail refused', a.req(A,'PUT',{'artistEmail':'nope'})[0]==400 and a.req(A,'PUT',{'cc':'ok@x.com, bad'})[0]==400)
    ok('bad time refused', a.req(A,'PUT',{'setStart':'25:00'})[0]==400)
    st,j,_=a.req(A,'PUT',{'artistEmail':'David@Pawsa.com','managerEmail':'tm@agency.com','managerName':'Marwan K','cc':'agent@agency.com; tm@agency.com','party':'David (artist)\nTour manager'})
    v=j['booking']['advance']; ok('recipients saved; a copy address that is already a recipient is not doubled', st==200 and v['recipients']=={'to':['david@pawsa.com','tm@agency.com'],'cc':['agent@agency.com']} and v['state']=='incomplete' and 'Geliş uçuşu' in v['missing'], v)
    ok('flight needs number, route, date and time', a.req(A+'/flights','POST',{'dir':'in','no':'TK 2504'})[0]==400 and a.req(A+'/flights','POST',{'dir':'in','no':'TK 2504','from':'IST','to':'BJV','date':show,'dep':'9'})[0]==400)
    st,j,_=a.req(A+'/flights','POST',{'dir':'in','no':'tk 2504','airline':'Turkish Airlines','from':'ist','to':'bjv','date':day(29),'dep':'14:20','arr':'15:35','passenger':'David + 1','pnr':'xk29pl'}); fin=j['flight']['id']
    ok('flight added, codes upper-cased', st==201 and j['flight']['no']=='TK 2504' and j['flight']['from']=='IST' and j['flight']['pnr']=='XK29PL' and 'Geliş uçuşu' not in j['booking']['advance']['missing'] and 'Dönüş uçuşu' in j['booking']['advance']['missing'], j)
    st,j,_=a.req(A+'/flights','POST',{'dir':'out','no':'TK 2511','from':'BJV','to':'IST','date':day(31),'dep':'12:10'}); fout=j['flight']['id']
    ok('transfer needs both ends and a time', a.req(A+'/transfers','POST',{'from':'BJV','date':day(29),'time':'15:45'})[0]==400)
    st,j,_=a.req(A+'/transfers','POST',{'from':'Milas–Bodrum Airport','to':'Maçakızı','date':day(29),'time':'15:45','driver':'Şükrü Yıldız','phone':'+90 532 000 00 00'}); tid=j['transfer']['id']
    ok('transfer added', st==201 and len(j['booking']['advance']['transfers'])==1, j)
    ok('hotel check-out before check-in refused', a.req(A,'PUT',{'hotelName':'Maçakızı','hotelCheckIn':day(31),'hotelCheckOut':day(29)})[0]==400)
    st,j,_=a.req(A,'PUT',{'hotelName':'Maçakızı','hotelCheckIn':day(29),'hotelCheckOut':day(31),'hotelConf':'MK-88213','setStart':'23:30','setEnd':'01:30','soundcheck':'18:00','contactName':'İpek Çağlar'})
    v=j['booking']['advance']; ok('one thing left', v['missing']==['Sahadaki sorumlu (ad ve telefon)'] and v['state']=='incomplete' and not v['ready'], v)
    ok('cannot send an incomplete sheet', a.req(A+'/send','POST',{})[0]==400)
    st,j,_=a.req(A,'PUT',{'contactPhone':'+90 533 111 22 33'}); v=j['booking']['advance']
    ok('complete, but an offer is held back', v['ready'] and v['state']=='ready' and v['hold']=='stage' and v['dueAt']=='', v)
    patch(bid, quiet_over); st,j,_=a.req('/api/hq/automation/run','POST',{}); ok('nothing goes out for an offer', j['daySheets']=={'sent':0,'failed':0} and not SENT, j)
    st,j,_=a.req('/api/hq/bookings/'+bid,'PUT',{'stage':'confirmed'}); v=j['booking']['advance']; ok('confirmed: queued to go by itself', v['state']=='queued' and v['dueAt'], v)
    st,j,_=a.req(A,'PUT',{'note':'Dinner is booked at the hotel for 20:00.'}); st,j,_=a.req('/api/hq/automation/run','POST',{}); ok('just edited: waits before sending', j['daySheets']['sent']==0 and not SENT, j)
    st,txt,h=a.req(A+'/daysheet.pdf',raw=True); ok('PDF downloads as an attachment', st==200 and txt.startswith('%PDF') and h.get('content-type')=='application/pdf' and 'attachment' in h.get('content-disposition','') and 'Day%20sheet%20-%20PAWSA' in h.get('content-disposition',''), h.items())
    patch(bid, quiet_over); st,j,_=a.req('/api/hq/automation/run','POST',{})
    ok('left alone: sent once, to artist and manager together, agent in copy', j['daySheets']=={'sent':1,'failed':0} and len(SENT)==1 and SENT[0]['to']==['david@pawsa.com','tm@agency.com'] and SENT[0]['cc']==['agent@agency.com'], (j, [(s['to'],s.get('cc')) for s in SENT]))
    mail=SENT[0]; att=mail['attachments'][0]
    ok('mail: subject, greeting, PDF attached', mail['subject'].startswith('Day sheet — PAWSA · ') and 'Lucca Beach, Bodrum' in mail['subject'] and 'Hi Marwan,' in mail['text'] and att['filename']=='Day sheet - PAWSA - '+show+'.pdf' and base64.b64decode(att['content'])[:4]==b'%PDF' and mail['reply_to']=='admin@example.com', (mail['subject'], mail['text'], att['filename']))
    t=pdf_text(att['content'])
    ok('PDF carries flights, transfer, hotel, times and Turkish letters', t is None or all(x in t for x in ['PAWSA','TK 2504','IST 14:20','BJV 15:35','TK 2511','Booking ref XK29PL','Milas–Bodrum Airport','Driver Şükrü Yıldız','Maçakızı','Confirmation MK-88213','23:30 – 01:30','İpek Çağlar','+90 533 111 22 33','Dinner is booked','Version 1']), t)
    st,j,_=a.req('/api/hq/automation/run','POST',{}); v=a.req('/api/hq/bookings/'+bid)[1]['booking']['advance']
    ok('second run sends nothing; shown as sent', j['daySheets']['sent']==0 and len(SENT)==1 and v['state']=='sent' and v['lastSent']['version']==1 and v['lastSent']['by']=='Otomatik' and v['lastSent']['to']==['david@pawsa.com','tm@agency.com'], v)
    ok('nothing to send again', a.req(A+'/send','POST',{})[0]==409)
    st,j,_=a.req(A+'/flights/'+fin,'PUT',{'dep':'16:05','arr':'17:20'}); v=j['booking']['advance']; ok('edited after sending: marked out of date', st==200 and j['flight']['dep']=='16:05' and j['flight']['no']=='TK 2504' and v['state']=='changed', v)
    patch(bid, quiet_over); st,j,_=a.req('/api/hq/automation/run','POST',{}); ok('an updated sheet never goes by itself', j['daySheets']['sent']==0 and len(SENT)==1, j)
    st,j,_=a.req(A+'/send','POST',{}); ok('sent by hand as an update', st==200 and j['sent']['version']==2 and j['booking']['advance']['state']=='sent' and j['booking']['advance']['lastSent']['by']=='Sahip' and SENT[1]['subject'].startswith('Updated day sheet — PAWSA') and 'replaces the earlier version' in SENT[1]['text'], (st,j))
    t=pdf_text(SENT[1]['attachments'][0]['content']); ok('update carries the new time', t is None or ('IST 16:05' in t and 'Version 2' in t and '14:20' not in t), t)
    st,j,_=a.req('/api/hq/bookings/'+bid,'PUT',{'venue':'Before Sunset','city':'Çeşme'}); ok('a new venue on the deal makes the sheet out of date too', j['booking']['advance']['state']=='changed', j['booking']['advance']['state'])
    st,j,_=a.req('/api/hq/bookings/'+bid,'PUT',{'notes':'iç not','venue':'Lucca Beach','city':'Bodrum'}); ok('back to what was sent: in date again; internal notes do not count', j['booking']['advance']['state']=='sent', j['booking']['advance']['state'])
    st,j,_=a.req(A+'/transfers/'+tid,'DELETE',{}); ok('removing the only transfer leaves a gap', 'Transfer' in j['booking']['advance']['missing'] and j['booking']['advance']['state']=='changed', j['booking']['advance'])
    st,j,_=a.req(A,'PUT',{'skipTransfers':True}); ok('“not needed” closes the gap', j['booking']['advance']['ready'], j['booking']['advance']['missing'])
    st,j,_=a.req(A+'/flights/'+fout,'DELETE',{}); ok('flight deleted', st==200 and len(j['booking']['advance']['flights'])==1 and 'Dönüş uçuşu' in j['booking']['advance']['missing'])

    # a second deal: no flights or hotel needed, provider refuses, then recovers
    st,j,_=a.req('/api/hq/bookings','POST',{'artist':'Jimi Jules','date':day(5),'venue':'Alice','city':'İstanbul','stage':'confirmed'}); b2=j['booking']['id']; A2='/api/hq/bookings/'+b2+'/advance'
    st,j,_=a.req(A2,'PUT',{'managerEmail':'mgr@jj.com','skipFlights':True,'skipHotel':True,'skipTransfers':True,'setStart':'01:00','setEnd':'03:00','contactName':'Can','contactPhone':'+90 532 111 11 11'})
    ok('local artist: complete without flights, hotel or transfer', j['booking']['advance']['state']=='queued' and j['booking']['advance']['recipients']['to']==['mgr@jj.com'], j['booking']['advance'])
    FAIL['on']=True; n=len(SENT)
    for i in range(3): patch(b2, quiet_over); st,j,_=a.req('/api/hq/automation/run','POST',{})
    v=a.req('/api/hq/bookings/'+b2)[1]['booking']['advance']; ok('refused by the provider: not marked sent, error kept, stops after three tries', j['daySheets']=={'sent':0,'failed':1} and v['state']=='ready' and v['hold']=='failed' and v['lastError']['error']=='Domain not verified' and not v['lastSent'], v)
    st,j,_=a.req('/api/hq/automation/run','POST',{}); ok('no fourth try', j['daySheets']=={'sent':0,'failed':0}, j)
    st,j,_=a.req(A2+'/send','POST',{}); ok('manual send reports the failure', st==502 and 'Domain not verified' in j['error'], (st,j))
    FAIL['on']=False; st,j,_=a.req(A2+'/send','POST',{}); ok('provider back: sent by hand, greeting without a name', st==200 and j['booking']['advance']['state']=='sent' and len(SENT)==n+1 and SENT[-1]['text'].startswith('Hi,\n') and 'cc' not in SENT[-1], (st,j))
    t=pdf_text(SENT[-1]['attachments'][0]['content']); ok('skipped sections are left off the sheet', t is None or ('ARRIVAL' not in t and 'HOTEL' not in t and 'İstanbul' in t and '01:00 – 03:00' in t), t)

    # switched off, and the Özet screen
    st,j,_=a.req('/api/hq/bookings','POST',{'artist':'Prospa','date':day(6),'venue':'Alice','stage':'contract'}); b3=j['booking']['id']; A3='/api/hq/bookings/'+b3+'/advance'
    st,j,_=a.req(A3,'PUT',{'artistEmail':'p@prospa.com','skipFlights':True,'skipHotel':True,'skipTransfers':True,'setStart':'02:00','setEnd':'04:00','contactName':'Can','contactPhone':'+90 532 111 11 11','auto':False})
    ok('automatic sending off: held', j['booking']['advance']['state']=='ready' and j['booking']['advance']['hold']=='off', j['booking']['advance'])
    n=len(SENT); patch(b3, quiet_over); a.req('/api/hq/automation/run','POST',{}); ok('…and nothing goes', len(SENT)==n)
    st,j,_=a.req('/api/hq/bookings','POST',{'artist':'Francis Mercier','date':day(10),'venue':'Lucca Beach','stage':'confirmed'}); b4=j['booking']['id']
    st,j,_=a.req('/api/hq/summary'); lg={x['artist']:x for x in j['logistics']}
    ok('Özet: near shows whose sheet has not gone out', set(lg)=={'Prospa','Francis Mercier'} and lg['Francis Mercier']['missing']==7 and lg['Prospa']['missing']==0 and lg['Prospa']['state']=='ready', j['logistics'])
    st,j,_=a.req('/api/hq/bookings'); row=[x for x in j['bookings'] if x['id']==b2][0]; ok('list carries the sheet state', row['advance']['state']=='sent' and 'adv' not in row, row['advance']['state'])
    acts=[(x['action'],x['target'],x['detail']) for x in a.req('/api/hq/audit')[1]['entries']]
    ok('record: logistics', ('Uçuş ekledi','PAWSA','TK 2504 · IST → BJV · '+day(29)) in acts and ('Uçuşu düzenledi','PAWSA','TK 2504 · IST → BJV · '+day(29)) in acts and ('Day sheet’i gönderdi','PAWSA','david@pawsa.com, tm@agency.com, agent@agency.com') in acts and any(x[0]=='Transferi sildi' for x in acts) and ('Lojistik bilgilerini düzenledi','PAWSA','') in acts, acts[:14])
finally:
    srv.terminate()
print(sum(R),'/',len(R)); sys.exit(0 if all(R) else 1)
