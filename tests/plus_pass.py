# "+1'lere ayrı QR": everyone a guest brings is named with a phone number, becomes a guest of their own, is decided with
# the host and gets an entry pass of their own on WhatsApp (python3 tests/plus_pass.py).
import sys, os, json, threading, http.server
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
WA=[]; MAIL=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def _out(self,code,obj): self.send_response(code); self.end_headers(); self.wfile.write(json.dumps(obj).encode())
    def do_GET(self): self._out(200,{'results':[{'id':'ch-wa','platformId':'whatsapp','name':'WhatsApp','status':'active'}]})
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['content-length'])))
        (MAIL if self.path=='/emails' else WA).append(b); self._out(202,{'id':'x1','status':'accepted'})
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8997),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(BIRD_ACCESS_KEY='bk', BIRD_WORKSPACE_ID='ws1', BIRD_API_URL='http://127.0.0.1:8997', RESEND_API_KEY='re', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8997/emails')
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    a.req('/api/hq/whatsapp/settings','PUT',{'pass':{'projectId':'aaaa1111','version':'bbbb2222'}})
    ev=a.req('/api/hq/events','POST',{'title':'Plus Night','venue':'V','city':'Istanbul','date':'2027-12-31','time':'23:30','visibility':'private','capacity':4})[1]['event']; eid=ev['id']; E='/api/hq/events/'+eid; L='/api/hq/rsvps/'+eid
    ok('off for a new event', ev['invite']['plusPass'] is False)
    a.req(E,'PUT',{'invite':{'plusOnes':2}}); tok=a.req(E+'/publish','POST',{})[1]['event']['inviteToken']
    R0={'t':tok,'name':'Ada Yılmaz','email':'ada@x.com','phone':'+905321110001','consent':True}
    st,j,_=anon.req('/api/public/rsvp','POST',{**R0,'name':'Eski Usul','email':'old@x.com','phone':'+905321110009','plus':1,'guestNames':['Old Way']},headers={'x-test-ip':'1'})
    old=[r for r in a.req(L)[1]['rsvps'] if r['email']=='old@x.com'][0]; ok('switched off: one record for the party, as before', st==200 and old['guests']==2 and not old.get('plus'), old)
    j=a.req(E,'PUT',{'invite':{'plusPass':True}})[1]; ok('switched on in HQ', j['event']['invite']['plusPass'] is True)
    st,h,_=anon.req('/invite?t='+tok,raw=True); ok('the page tells the form to ask for numbers', '"plusPass":true' in h)
    P=lambda **k: anon.req('/api/public/rsvp','POST',{**R0,**k},headers={'x-test-ip':'2'})
    ok('a guest without a number: refused', P(plus=2,guestNames=['Bora Kaya','Cem Demir'],guestPhones=['+905321110002',''])[0]==400)
    ok('a guest with the host’s number: refused', P(plus=1,guestNames=['Bora Kaya'],guestPhones=['+90 532 111 00 01'])[0]==400)
    st,j,_=P(plus=2,guestNames=['Bora Kaya','Cem Demir'],guestPhones=['0532 111 00 02','+44 7700 900123']); ok('taken with a number each', st==200 and j['created'] is True, j)
    rs={r['name']:r for r in a.req(L)[1]['rsvps']}; ada,bora,cem=rs['Ada Yılmaz'],rs['Bora Kaya'],rs['Cem Demir']
    ok('three guests of their own, tied to the host', ada['guests']==1 and len(ada['plus'])==2 and bora['plusOf']==ada['id'] and cem['plusOfName']=='Ada Yılmaz' and bora['guests']==1 and bora['status']=='pending' and bora['email']=='', (ada,bora))
    ok('numbers kept in international form', bora['phone']=='+905321110002' and cem['phone']=='+447700900123', (bora['phone'],cem['phone']))
    a.req(L+'/'+old['id']+'/decision','POST',{'decision':'approved'}); WA.clear(); MAIL.clear()
    st,j,_=a.req(L+'/'+ada['id']+'/decision','POST',{'decision':'approved'}); ok('capacity counts the people brought', st==409 and j.get('overCapacity'), (st,j))
    a.req(E,'PUT',{'capacity':10}); st,j,_=a.req(L+'/'+ada['id']+'/decision','POST',{'decision':'approved'})
    rs={r['name']:r for r in a.req(L)[1]['rsvps']}; ada,bora,cem=rs['Ada Yılmaz'],rs['Bora Kaya'],rs['Cem Demir']
    ok('approving the host approves the guests, each with a pass of their own', st==200 and bora['status']=='approved' and cem['status']=='approved' and len({ada['passToken'],bora['passToken'],cem['passToken']})==3 and all([bora['passToken'],cem['passToken']]), (bora['status'],cem['status']))
    to=sorted(x['receiver']['contacts'][0]['identifierValue'] for x in WA); ok('each pass goes to its own number on WhatsApp', to==['+447700900123','+905321110001','+905321110002'], to)
    ok('the host alone gets the e-mail; nothing is mailed to an empty address', [x['to'] for x in MAIL]==[['ada@x.com']], [x['to'] for x in MAIL])
    st,j,_=anon.req('/api/public/pass?t='+bora['passToken']); ok('a guest’s pass is theirs: own name, one person', st==200 and j['pass']['name']=='Bora Kaya' and j['pass']['guests']==1, j)
    c=a.req(E)[1]['event']['counts']; ok('counted once each', c['approved']==5, c)
    a.req(L+'/'+ada['id']+'/decision','POST',{'decision':'rejected'}); rs={r['name']:r for r in a.req(L)[1]['rsvps']}
    ok('turning the host down turns the guests down', rs['Bora Kaya']['status']=='rejected' and rs['Cem Demir']['status']=='rejected', rs['Bora Kaya']['status'])
    st,h,_=a.req('/hq',raw=True); ok('HQ carries the setting and the row label', 'plusPass' in h and 'kendi QR kartı var' in h)
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); sys.exit(0 if all(R) else 1)
