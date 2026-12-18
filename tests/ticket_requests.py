# Tickets sold on request: the request, HQ's confirmation, the private link to buy, personal invitations (python3 tests/ticket_requests.py)
import sys, os, json, re, threading, http.server, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
WA=[]; MAIL=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def _out(self,code,obj): self.send_response(code); self.end_headers(); self.wfile.write(json.dumps(obj).encode())
    def do_GET(self): self._out(200,{'results':[{'id':'ch-wa','platformId':'whatsapp','name':'WhatsApp','status':'active'}]})
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['content-length'])))
        (MAIL if self.path=='/emails' else WA).append(b); self._out(202,{'id':'m%d'%(len(WA)+len(MAIL)),'status':'accepted'})
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8996),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(BIRD_ACCESS_KEY='bk', BIRD_WORKSPACE_ID='ws1', BIRD_API_URL='http://127.0.0.1:8996', RESEND_API_KEY='re', EMAIL_FROM='tickets@example.com', EMAIL_API_URL='http://127.0.0.1:8996/emails')
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    a.req('/api/hq/contacts','POST',{'name':'Ada Yılmaz','email':'ada@x.com','phone':'05321110001','tags':'ff'})
    aid=a.req('/api/hq/audiences','POST',{'name':'FF','rules':{'tags':['ff']}})[1]['audience']['id']
    eid=a.req('/api/hq/events','POST',{'title':'Inner Night','venue':'Villa','city':'Bodrum','date':'2027-07-10','time':'23:00','visibility':'private'})[1]['event']['id']
    tok=a.req('/api/hq/events/'+eid+'/publish','POST',{})[1]['event']['inviteToken']; T='/api/hq/tickets/'+eid; E='/api/hq/events/'+eid
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test','feeMode':'absorb'})
    ga=a.req(T+'/types','POST',{'name':'General','price':2000,'stock':40,'max':6})[1]['type']['id']
    vip=a.req(T+'/types','POST',{'name':'Backstage','price':5000,'stock':10,'max':4})[1]['type']['id']
    a.req(T+'/shop','PUT',{'enabled':True,'currency':'TRY','questions':[{'label':'Who invited you?','required':True,'options':''}]})
    qid=a.req(T)[1]['shop']['questions'][0]['id']
    page=lambda t: anon.req('/invite?t='+t,raw=True)
    shop=lambda t: anon.req('/api/public/shop?t='+t)[1]
    def form(path,data):
        r=urllib.request.Request(B+path,data=urllib.parse.urlencode(data).encode(),method='POST',headers={'content-type':'application/x-www-form-urlencoded'})
        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*a,**k): return None
        try: resp=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedir).open(r)
        except urllib.error.HTTPError as e: resp=e
        return resp.status
    def buy(t, items, pay='ok', **kw):
        d={'t':t,'items':items,'name':'Ada Yılmaz','email':'ada@x.com','terms':True,'answers':{qid:'Ofir'}}; d.update(kw)
        st,j,_=anon.req('/api/public/checkout','POST',d)
        if st!=200: return st,j,None
        o=j['url'].split('=')[-1]
        if '/pay/test' in j['url'] and pay: form('/api/public/pay/test?o='+o,{'result':pay})
        return st,j,o
    ask={'t':tok,'items':[{'typeId':ga,'qty':2}],'firstName':'Mert','lastName':'Ak','email':'mert@x.com','phone':'+905321234567','birthDate':'1994-03-02','gender':'male','consent':True,'answers':{qid:'Selin'},'lang':'en'}

    # ---------- off: the shop sells as before ----------
    ok('without the switch the shared link buys directly', shop(tok)['access'] is None and buy(tok,[{'typeId':ga,'qty':1}],email='zed@x.com',name='Zed Kaya')[0]==200)
    ok('without the switch a request is refused', anon.req('/api/public/treq','POST',ask)[0]==409)

    # ---------- on: everybody asks first ----------
    st,j,_=a.req(T+'/shop','PUT',{'request':True}); ok('switch on, link life defaults to 48 hours', st==200 and j['shop']['request'] is True and a.req(T)[1]['reqSend']['hours']==48, j)
    j=shop(tok); ok('the shared link is told to ask', j['access']=={'mode':'request','name':'','personal':False} and j['enabled'], j.get('access'))
    st,j,_=buy(tok,[{'typeId':ga,'qty':1}],email='zed2@x.com',name='Zed Two'); ok('checkout through the shared link is refused and points to a request', st==403 and j.get('request') is True, (st,j))
    ok('a request needs the privacy box', anon.req('/api/public/treq','POST',dict(ask,consent=False))[0]==400)
    ok('a request needs the event’s own required question', anon.req('/api/public/treq','POST',dict(ask,answers={}))[0]==400)
    ok('a request needs a ticket', anon.req('/api/public/treq','POST',dict(ask,items=[]))[0]==400)
    ok('a request keeps to the type’s limits', anon.req('/api/public/treq','POST',dict(ask,items=[{'typeId':ga,'qty':9}]))[0]==400)
    ok('under the age limit nothing is kept', anon.req('/api/public/treq','POST',dict(ask,birthDate='2015-01-01',email='kid@x.com'))[0]==400)
    MAIL.clear(); st,j,_=anon.req('/api/public/treq','POST',ask); ok('request taken', st==200 and j['ok'], j)
    ok('“we have your request” mail, nothing charged', len(MAIL)==1 and MAIL[0]['to']==['mert@x.com'] and 'Request received' in MAIL[0]['subject'] and '2 × General' in MAIL[0]['html'] and 'Nothing has been charged' in MAIL[0]['html'], MAIL[-1:] and MAIL[-1]['subject'])
    st,j,_=anon.req('/api/public/treq','POST',dict(ask,items=[{'typeId':ga,'qty':3}])); ok('asking again while waiting updates the same request', st==200 and j.get('again') is True)
    H=a.req(T)[1]; rq=[r for r in H['requests'] if r['email']=='mert@x.com']
    ok('HQ lists one pending request with what was asked and the answer', len(rq)==1 and rq[0]['status']=='pending' and rq[0]['qty']==3 and rq[0]['items'][0]['name']=='General' and rq[0]['answers'][0]['value']=='Selin' and rq[0]['via']=='invite', rq)
    c=a.req('/api/hq/contacts?q=mert')[1]; ok('the person is in the CRM, tagged', any('bilet-talebi' in (x.get('tags') or []) for x in (c.get('contacts') or [])), c)
    rid=rq[0]['id']
    sm=a.req('/api/hq/summary')[1]; ok('Özet says requests are waiting for this event', [w['pending'] for w in sm['ticketWaiting'] if w['id']==eid]==[1], sm.get('ticketWaiting'))

    # ---------- confirming: the private link ----------
    ok('anon cannot confirm', anon.req(T+'/requests/'+rid+'/approve','POST',{})[0]==401)
    a.req('/api/hq/whatsapp/settings','PUT',{'ticketOk':{'projectId':'cccc1111','version':'dddd2222'}})
    ok('HQ knows both channels can carry the link', a.req(T)[1]['reqSend']['wa'] is True and a.req(T)[1]['reqSend']['mail'] is True)
    WA.clear(); MAIL.clear(); st,j,_=a.req(T+'/requests/'+rid+'/approve','POST',{'qty':2}); key=j['url'].split('t=')[-1]
    ok('confirmed for 2: a link of its own', st==200 and j['request']['status']=='approved' and j['request']['grant']['qty']==2 and key not in (tok,) and len(key)>20, j)
    p={x['key']:x['value'] for x in WA[0]['template']['parameters']} if WA else {}
    ok('WhatsApp carries the template with the link key', len(WA)==1 and WA[0]['template']['projectId']=='cccc1111' and p.get('token')==key and p.get('name')=='Mert' and p.get('event')=='Inner Night' and p.get('until'), p)
    ok('the e-mail carries the link', len(MAIL)==1 and MAIL[0]['to']==['mert@x.com'] and ('/invite?t='+key) in MAIL[0]['html'] and 'up to 2 tickets' in MAIL[0]['html'], MAIL[-1:] and MAIL[-1]['subject'])
    st,h,_=page(key); ok('the link opens the event page with its own key', st==200 and key in h and tok not in h, st)
    page(key); anon.req('/invite?t='+key,raw=True,headers={'user-agent':'WhatsApp/2.23 A'})
    g=[r for r in a.req(T)[1]['requests'] if r['id']==rid][0]['grant']; ok('openings are counted, robots are not', g['opened']==2 and g['url']=='/invite?t='+key, g)
    j=shop(key); A=j['access']
    ok('the link buys: up to 2, with the person and the answer filled in', A['mode']=='buy' and A['max']==2 and A['name']=='Mert' and A['me']['email']=='mert@x.com' and A['me']['gender']=='male' and A['me']['birthDate']=='1994-03-02' and A['answers'][qid]=='Selin' and A['pick']==[{'typeId':ga,'qty':3}], A)
    ok('the private link works on the shop page alone too', anon.req('/tickets?t='+key,raw=True)[0]==200)
    st,j,_=buy(key,[{'typeId':ga,'qty':3}],name='Mert Ak',email='mert@x.com'); ok('no more than confirmed', st==400 and '2' in j['error'], (st,j))
    st,j,o1=buy(key,[{'typeId':ga,'qty':1}],pay=None,name='Mert Ak',email='mert@x.com'); ok('a basket from the link is held', st==200)
    st,j,o2=buy(key,[{'typeId':ga,'qty':2}],name='Mert Ak',email='mert@x.com'); ok('a new try from the same link lets the unpaid basket go, and pays', st==200 and anon.req('/api/public/order?t='+o1)[1]['order']['status']=='cancelled' and anon.req('/api/public/order?t='+o2)[1]['order']['status']=='paid', (st,j))
    rq=[r for r in a.req(T)[1]['requests'] if r['id']==rid][0]; ok('paid: the request is bought, with its order', rq['status']=='bought' and rq['orderNo'] and rq['orderId'], rq)
    od=[x for x in a.req(T+'/orders')[1]['orders'] if x['id']==rq['orderId']][0]; ok('the order knows its request and carries the answer given at checkout', od['reqId']==rid and any(x['label']=='Who invited you?' for x in od['answers']), od)
    j=shop(key)['access']; ok('the link now shows the order, and sells nothing more', j['mode']=='used' and j['order']=='/order?t='+o2 and buy(key,[{'typeId':ga,'qty':1}],name='Mert Ak',email='mert@x.com')[0]==409, j)
    ok('asking again after buying is answered, not repeated', anon.req('/api/public/treq','POST',ask)[1].get('bought') is True)

    # ---------- declining, taking a link back, reopening ----------
    st,j,_=anon.req('/api/public/treq','POST',dict(ask,email='lara@x.com',firstName='Lara',lastName='Su',phone='+905321234500')); rl=[r for r in a.req(T)[1]['requests'] if r['email']=='lara@x.com'][0]['id']
    st,j,_=a.req(T+'/requests/'+rl+'/decline','POST',{}); ok('declined, quietly', st==200 and j['request']['status']=='declined')
    ok('asking again after a decline changes nothing', anon.req('/api/public/treq','POST',dict(ask,email='lara@x.com',firstName='Lara',lastName='Su',phone='+905321234500'))[0]==200 and [r for r in a.req(T)[1]['requests'] if r['id']==rl][0]['status']=='declined')
    ok('reopened, it waits again', a.req(T+'/requests/'+rl+'/reopen','POST',{})[1]['request']['status']=='pending')
    k2=a.req(T+'/requests/'+rl+'/approve','POST',{'send':False})[1]['url'].split('t=')[-1]
    ok('approve without sending makes only the link', shop(k2)['access']['mode']=='buy')
    a.req(T+'/requests/'+rl+'/decline','POST',{}); st,h,_=page(k2)
    ok('a link taken back stops at once', st==404 and anon.req('/api/public/shop?t='+k2)[0]==404, st)

    # ---------- a link running out ----------
    st,j,_=anon.req('/api/public/treq','POST',dict(ask,email='nil@x.com',firstName='Nil',lastName='Er',phone='+905321234511')); rn=[r for r in a.req(T)[1]['requests'] if r['email']=='nil@x.com'][0]['id']
    k3=a.req(T+'/requests/'+rn+'/approve','POST',{'hours':1})[1]['url'].split('t=')[-1]
    stored('treq/'+eid+'/'+rn, lambda r: r['grant'].update(expiresAt='2020-01-01T00:00:00.000Z'))
    ok('a run-out link says so and buys nothing', shop(k3)['access']['mode']=='expired' and buy(k3,[{'typeId':ga,'qty':1}],name='Nil Er',email='nil@x.com')[0]==410)
    ok('HQ shows it run out', [r for r in a.req(T)[1]['requests'] if r['id']==rn][0]['status']=='expired')
    st,j,_=anon.req('/api/public/treq','POST',dict(ask,email='nil@x.com',firstName='Nil',lastName='Er',phone='+905321234511')); ok('asking again after it ran out waits again, the old link is gone', st==200 and [r for r in a.req(T)[1]['requests'] if r['id']==rn][0]['status']=='pending' and page(k3)[0]==404)

    # ---------- a link made by hand ----------
    ok('a hand-made link needs first and last name', a.req(T+'/requests','POST',{'name':'Deniz','email':'deniz@x.com'})[0]==400)
    WA.clear(); MAIL.clear(); st,j,_=a.req(T+'/requests','POST',{'name':'Deniz Ay','email':'deniz@x.com','phone':'05321112299','qty':3,'lang':'tr'})
    k4=j['url'].split('t=')[-1]; A=shop(k4)['access']
    ok('hand-made: confirmed at once, sent by both channels, in Turkish', st==200 and j['request']['status']=='approved' and j['request']['via']=='hq' and len(WA)==1 and len(MAIL)==1 and 'Onaylandın' in MAIL[0]['subject'], (st,j))
    ok('hand-made link: up to 3, the name filled in, the rest asked', A['mode']=='buy' and A['max']==3 and A['me']['firstName']=='Deniz' and A['me']['birthDate']=='', A)
    ok('the same e-mail cannot get a second hand-made link', a.req(T+'/requests','POST',{'name':'Deniz Ay','email':'deniz@x.com'})[0]==409)

    # ---------- personal invitations from HQ buy directly, for their owner only ----------
    csvt=a.req(E+'/invite-links.csv?audience='+aid,raw=True)[1]; pk=re.search(r'/invite\?t=([A-Za-z0-9_-]+)', csvt).group(1)
    A=shop(pk)['access']; ok('a personal invitation is a link to buy', A['mode']=='buy' and A['personal'] is True and A['name']=='Ada' and 'me' not in A, A)
    st,j,_=buy(pk,[{'typeId':vip,'qty':1}],name='Kerem Taş',email='kerem@x.com',phone='+905329998877'); ok('somebody else on it is asked to send a request', st==403 and j.get('request') is True and j.get('forwarded') is True and 'Ada' in j['error'], (st,j))
    st,j,_=anon.req('/api/public/treq','POST',dict(ask,t=pk,email='kerem@x.com',firstName='Kerem',lastName='Taş',phone='+905329998877')); kr=[r for r in a.req(T)[1]['requests'] if r['email']=='kerem@x.com'][0]
    ok('their request says whose link it came through', st==200 and kr['via']=='forward' and kr['forwardedByName']=='Ada Yılmaz', kr)
    st,j,o3=buy(pk,[{'typeId':vip,'qty':1}],name='Ada Yılmaz',email='other@x.com',phone='+905321110001'); ok('the owner buys (matched by phone)', st==200 and anon.req('/api/public/order?t='+o3)[1]['order']['status']=='paid', (st,j))

    # ---------- the pages ----------
    st,h,_=page(tok); ok('the invitation page still sells on it: the shop is there, no request form of the guest list', st==200 and 'id="g-shop"' in h and 'id="g-form"' not in h)
    a.req(E,'PUT',{'invite':{'enabled':False}}); a.req(E+'/publish','POST',{})
    ok('with the invitation link off, the shared link is closed but a private link still opens', page(tok)[0]==404 and page(k4)[0]==200)
    a.req(E,'PUT',{'invite':{'enabled':True}}); a.req(E+'/publish','POST',{})
    sh=anon.req('/js/shop.js',raw=True)[1]; ok('the shop script knows the request flow', '/api/public/treq' in sh and 'Send request' in sh and 'Talep gönder' in sh)

    # ---------- record of actions, switch off ----------
    au=a.req('/api/hq/audit')[1]; acts=[x.get('action','') for x in au['entries']]
    ok('the record of actions names what was done', any('Bilet talebini onayladı' in x for x in acts) and any('Özel bilet linki oluşturdu' in x for x in acts) and any('Talep ile satışı açtı' in x for x in acts), acts[:12])
    a.req(T+'/shop','PUT',{'request':False}); ok('switched off: the shared link buys directly again', shop(tok)['access'] is None and buy(tok,[{'typeId':ga,'qty':1}],name='Ece Naz',email='ece@x.com')[0]==200)
finally:
    srv.terminate(); m.shutdown()
print('\n%d passed, %d failed' % (R.count(True), R.count(False))); sys.exit(0 if all(R) else 1)
