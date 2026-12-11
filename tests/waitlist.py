# "Tell me when it opens" and the sold-out waitlist: the request-received mail, the list in HQ, and the mail that goes
# by itself when a sale opens with nobody touching anything (python3 tests/waitlist.py).
import sys, os, json, threading, http.server, glob, datetime, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
SENT=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['content-length']))); SENT.append(b); self.send_response(200); self.end_headers(); self.wfile.write(b'{"id":"m1"}')
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8992),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(RESEND_API_KEY='re_test', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8992/emails')
from harness import *
def subjects(to): return [b['subject'] for b in SENT if to in b['to']]
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    st,j,_=a.req('/api/hq/events','POST',{'title':'Gece','date':'2027-06-16','time':'22:00','venue':'Alice','city':'Istanbul'}); eid=j['event']['id']; a.req('/api/hq/events/'+eid+'/publish','POST',{})
    slug=a.req('/api/hq/events/'+eid)[1]['event']['slug']; T='/api/hq/tickets/'+eid
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test'})
    eb=a.req(T+'/types','POST',{'name':'Early Bird','price':1000,'stock':1})[1]['type']['id']
    ga=a.req(T+'/types','POST',{'name':'General','price':1500,'stock':50,'after':eb})[1]['type']['id']
    a.req(T+'/shop','PUT',{'enabled':True,'currency':'TRY'})
    join=lambda typ,email,**kw: anon.req('/api/public/waitlist','POST',dict({'slug':slug,'typeId':typ,'email':email},**kw))[0]
    run=lambda: a.req('/api/hq/automation/run','POST',{})[1]

    ok('asking to be told sends "request received" once', join(ga,'ece@x.com',lang='tr')==200 and subjects('ece@x.com')==['Talebin alındı — Gece'], subjects('ece@x.com'))
    ok('asking again does not mail again', join(ga,'ECE@x.com',lang='tr')==200 and len(subjects('ece@x.com'))==1, subjects('ece@x.com'))
    ok('the mail says nothing is held', 'bilet ayırmaz' in [b for b in SENT if 'ece@x.com' in b['to']][0]['html'])
    w=a.req(T)[1]['waitlist']; ok('HQ lists who is waiting, and for what', len(w)==1 and w[0]['email']=='ece@x.com' and w[0]['typeId']==ga and w[0]['kind']=='onsale' and w[0]['status']=='waiting' and w[0]['confirm']=='sent', w)
    ok('the scheduled run mails nobody while the sale is still closed', run()['waitlistMails']==0 and len(subjects('ece@x.com'))==1)

    # the phase before sells out: nobody edits anything, the next phase opens by itself
    st,j,_=anon.req('/api/public/checkout','POST',{'slug':slug,'items':[{'typeId':eb,'qty':1}],'name':'Ada Yılmaz','email':'ada@x.com','terms':True}); tok=j['url'].split('=')[-1]
    r=urllib.request.Request(B+'/api/public/pay/test?o='+tok,data=urllib.parse.urlencode({'result':'ok'}).encode(),method='POST',headers={'content-type':'application/x-www-form-urlencoded'})
    class NoRedir(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*a,**k): return None
    try: urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedir).open(r)
    except urllib.error.HTTPError: pass
    by={t['id']:t for t in anon.req('/api/public/shop?slug='+slug)[1]['types']}; ok('the next phase is on sale', by[eb]['state']=='soldout' and by[ga]['state']=='on', by)
    ok('sold-out type: joining its waitlist confirms in English', join(eb,'liam@x.com',name='Liam Ross')==200 and subjects('liam@x.com')==['You are on the list — Gece'], subjects('liam@x.com'))
    j=run(); ok('the scheduled run tells the person the sale opened', j['waitlistMails']==1 and subjects('ece@x.com')[-1]=='Satış açıldı — Gece', (j,subjects('ece@x.com')))
    ok('and only once', run()['waitlistMails']==0 and len(subjects('ece@x.com'))==2)
    w={x['email']:x for x in a.req(T)[1]['waitlist']}; ok('HQ shows who was told and who still waits', w['ece@x.com']['status']=='notified' and w['ece@x.com']['notifiedAt'] and w['liam@x.com']['status']=='waiting' and w['liam@x.com']['kind']=='waitlist', w)
    ok('the list is private', anon.req(T)[0]==401)
finally:
    srv.terminate()
print(sum(R),'/',len(R)); sys.exit(0 if all(R) else 1)
