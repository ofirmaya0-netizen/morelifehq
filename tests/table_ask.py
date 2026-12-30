# A table added by hand in HQ gets a deposit link: it becomes a table request that keeps its place, note and guest list
# (python3 tests/table_ask.py).
import sys, os, json, threading, http.server, urllib.parse, glob, asyncio
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
MAIL=[]; WA=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        d=json.loads(self.rfile.read(int(self.headers['content-length']))); (WA if 'bird' in self.path else MAIL).append(d); self.send_response(202); self.end_headers(); self.wfile.write(b'{"id":"m1"}')
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8992),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(RESEND_API_KEY='re', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8992/emails', BIRD_ACCESS_KEY='bk', BIRD_WORKSPACE_ID='ws1', BIRD_API_URL='http://127.0.0.1:8992/bird', BIRD_CHANNEL_ID='ch1')
from harness import *
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    e=a.req('/api/hq/events','POST',{'title':'Hand Night','venue':'Indochine','city':'Istanbul','date':'2027-12-20','time':'22:00','visibility':'private'})[1]['event']; a.req('/api/hq/events/'+e['id']+'/publish','POST',{}); E=e['id']
    a.req('/api/hq/tickets/'+E+'/shop','PUT',{'tableDeposit':5000}); a.req('/api/hq/tickets/settings','PUT',{'provider':'test'})
    X='aaaaaaaa-1111-2222-3333-44444444444'; a.req('/api/hq/whatsapp/settings','PUT',{'tablePay':{'projectId':X+'1','version':X+'2'}})
    a.req('/api/hq/contacts','POST',{'name':'Roy Basoğlu','phone':'+90 532 555 66 77'})
    N='/api/hq/venue-links/notes'; PL='/api/hq/venue-links/plan'; ASK='/api/hq/venue-links/ask'
    def hand(name,table,people=8,note=''):
        k=a.req(N,'POST',{'event':E,'name':name,'people':people,'note':note})[1]['table']['key']
        if table: assert a.req(PL,'PUT',{'event':E,'table':table,'add':{'type':'table','id':k}})[0]==200
        return k
    plan=lambda: a.req(PL+'?event='+E)[1]
    enq=lambda i: next(x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['id']==i)
    page=lambda t: g.req('/api/public/table-offer?t='+t)[1]
    act=lambda t,**b: g.req('/api/public/table-offer','POST',dict({'t':t},**b),headers={'x-test-ip':t})
    k=hand('Roy Basoglu','table-6',note='VIP'); TG=lambda: a.req('/api/hq/table-guests/'+E)[1]['tables']; link=next(t for t in TG() if t['key']==k)['url']
    st,j,_=a.req(ASK+'?event='+E+'&key='+k); ok('the phone comes from the one CRM card of that name, spelled either way', j['crm'] and j['phone'].replace(' ','')=='+905325556677' and j['table']=='Table 6' and j['people']==8, j)
    ok('nowhere to send: refused, the table stays', a.req(ASK,'POST',{'event':E,'key':k})[0]==400 and k in [o['id'] for o in plan()['options']])
    ok('a bad phone and a bad mail are refused', a.req(ASK,'POST',{'event':E,'key':k,'phone':'123'})[0]==400 and a.req(ASK,'POST',{'event':E,'key':k,'email':'x'})[0]==400)
    ok('signed out: closed', g.req(ASK,'POST',{'event':E,'key':k,'phone':'+905325556677'})[0]==401)
    n=(len(MAIL),len(WA)); st,j,_=a.req(ASK,'POST',{'event':E,'key':k,'phone':'0532 555 66 77'}); q=j['enquiry']; Q=q['id']
    ok('it is a request for the same table, nothing sent', st==201 and q['pick']=='table-6' and q['party']==8 and q['phone']=='+905325556677' and q.get('contactId') and (len(MAIL),len(WA))==n, j)
    p=plan(); ok('the table is on hold, not listed twice', [h['name'] for h in p['holds']['table-6']]==['Roy Basoglu'] and not p['assign']['table-6'] and k not in [o['id'] for o in p['options']], p['holds'])
    ok('a second time: there is nothing to turn', a.req(ASK,'POST',{'event':E,'key':k,'phone':'+905325556677'})[0]==404)
    C1='/api/hq/enquiries/'+Q+'/confirm'; P=a.req(C1,'POST',{'dryRun':True})[1]['preview']
    ok('the preview: deposit link, WhatsApp only', P['offer'] and P['price']['amount']==5000 and P['wa']['on'] and not P['mail']['on'] and 'E-posta adresi' in P['mail']['why'], P)
    st,j,_=a.req(C1,'POST',{}); T=j['enquiry']['offer']['token']; ok('the link goes out on WhatsApp', j['offered'] and len(WA)==n[1]+1 and len(MAIL)==n[0], j)
    ok('HQ can still edit the request without an e-mail', a.req('/api/hq/enquiries/'+Q,'PUT',{'name':'Roy Basoglu','party':8,'email':'','phone':'+905325556677'})[0]==200)
    ok('the page asks for the e-mail, and paying needs it', page(T)['askEmail'] and act(T,action='pay',terms=True)[0]==400 and act(T,action='pay',terms=True,email='nope')[0]==400)
    st,j,_=act(T,action='pay',terms=True,email='Roy@X.com'); tok=j['url'].split('=')[-1]
    r=urllib.request.Request(B+'/api/public/pay/test?o='+tok,data=b'result=ok',method='POST',headers={'content-type':'application/x-www-form-urlencoded'})
    class NoRedir(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*a,**k): return None
    try: urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedir).open(r)
    except urllib.error.HTTPError: pass
    q=enq(Q); ok('paid: confirmed and seated again', q['email']=='roy@x.com' and q['table']['status']=='confirmed' and q['deposit']['amount']==5000 and [o['name'] for o in plan()['assign']['table-6']]==['Roy Basoglu'], q)
    ok('the confirmation reaches the new e-mail', any(x['to']==['roy@x.com'] and 'confirmed' in x['subject'] for x in MAIL), [x['subject'] for x in MAIL])
    t=next(t for t in TG() if t['key']=='q-'+Q); ok('the guest page and the note moved along', t['url']==link and g.req('/api/public/table-guests?t='+link.split('t=')[1])[0]==200 and next(x for x in a.req(N+'?event='+E)[1]['tables'] if x['key']=='q-'+Q)['note']=='VIP', t)
    ok('it is in the record of actions', 'Elle eklenen masayı talebe çevirdi' in json.dumps(a.req('/api/hq/audit')[1],ensure_ascii=False) or 'Elle eklenen masayı talebe çevirdi' in json.dumps(a.req('/api/hq/team')[1],ensure_ascii=False))
    k2=hand('Yersiz Kişi','',4); q2=a.req(ASK,'POST',{'event':E,'key':k2,'email':'y@x.com'})[1]['enquiry']; ok('one that sits nowhere yet becomes a request without a table', 'pick' not in q2 and q2['status']=='new')
    k3=hand('Çift Bir','table-1',4); k4=hand('Çift İki','table-1',4); ok('two at one table: said so, nothing changes', a.req(ASK,'POST',{'event':E,'key':k3,'email':'c@x.com'})[0]==409 and len(plan()['assign']['table-1'])==2)
    hand('Ekran Test','table-2',4)
    from playwright.async_api import async_playwright
    exe=next((p for p in ['/usr/bin/google-chrome','/usr/bin/chromium']+glob.glob('/opt/pw-browsers/chromium-*/chrome-linux/chrome') if os.path.exists(p)),None)
    async def ui():
        async with async_playwright() as pw:
            b=await pw.chromium.launch(executable_path=exe); cx=await b.new_context(viewport={'width':1360,'height':900}); errs=[]
            n_,v_=a.cookie.split(';')[0].split('=',1); await cx.add_cookies([{'name':n_,'value':v_,'url':B}]); h=await cx.new_page(); h.on('pageerror',lambda x: errs.append(str(x)))
            await h.goto(B+'/hq?view=etkinlik&id='+E+'&tab=masalar'); await h.wait_for_selector('#tb-list [data-ask]'); await h.locator('#tb-list').scroll_into_view_if_needed(); await h.screenshot(path='/tmp/ask-list.png')
            await h.locator('.fp-table[data-t="table-2"]').dispatch_event('click'); await h.click('.drawer [data-ask]'); await h.wait_for_selector('#ask'); await h.wait_for_timeout(400); await h.screenshot(path='/tmp/ask-form.png')
            await h.fill('#ask [name=phone]','0533 111 22 33'); await h.click('button[form=ask]'); await h.wait_for_function("document.querySelector('#tb-send') && document.querySelector('#tb-send').textContent.indexOf('ödeme linkini')>-1 && !document.querySelector('#tb-send').disabled")
            ok('screen: from the plan straight to the message', '₺5.000' in await h.inner_text('#tn') and 'Deposit' in await h.inner_text('#tp'), await h.inner_text('#tp')); await h.wait_for_timeout(500); await h.screenshot(path='/tmp/ask-send.png')
            await h.click('#tb-send'); await h.wait_for_selector('.drawer',state='detached'); q=next(x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['name']=='Ekran Test')
            c2=await b.new_context(viewport={'width':390,'height':844},locale='tr-TR'); m1=await c2.new_page(); m1.on('pageerror',lambda x: errs.append(str(x))); await m1.goto(B+'/table-offer?t='+q['offer']['token']); await m1.wait_for_selector('#em'); await m1.click('#go'); ok('guest page: asks for the e-mail', 'e-posta' in await m1.inner_text('#msg')); await m1.screenshot(path='/tmp/ask-guest.png',full_page=True)
            ok('no script errors', not errs, errs); await b.close()
    asyncio.run(ui())
finally:
    srv.terminate()
print(sum(R),'/',len(R)); sys.exit(0 if all(R) else 1)
