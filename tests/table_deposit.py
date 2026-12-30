# Tables are approved first: the request reaches HQ unpaid, HQ approves it with a payment link or suggests another table,
# and the payment (or the acceptance) confirms the table by itself
# (python3 tests/table_deposit.py).
import sys, os, json, threading, http.server, urllib.parse, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
MAIL=[]; WA=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        d=json.loads(self.rfile.read(int(self.headers['content-length']))); (WA if 'bird' in self.path else MAIL).append(d); self.send_response(202); self.end_headers(); self.wfile.write(b'{"id":"m1"}')
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8994),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(RESEND_API_KEY='re', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8994/emails', BIRD_ACCESS_KEY='bk', BIRD_WORKSPACE_ID='ws1', BIRD_API_URL='http://127.0.0.1:8994/bird', BIRD_CHANNEL_ID='ch1')
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    e=a.req('/api/hq/events','POST',{'title':'Deposit Night','venue':'Alice','city':'Istanbul','date':'2027-12-20','time':'22:00','visibility':'private'})[1]['event']; e=a.req('/api/hq/events/'+e['id']+'/publish','POST',{})[1]['event']
    eid=e['id']; T='/api/hq/tickets/'+eid; PP='/api/public/table-plan?e='+eid
    def ask(name,email,table,ok_=True,**kw): return anon.req('/api/public/enquiries','POST',dict({'kind':'table','name':name,'email':email,'phone':'+90 532 111 22 44','party':4,'area':'either','eventId':eid,'tableId':table,'depositOk':ok_},**kw),headers={'x-test-ip':email})
    enq=lambda: {x['email']:x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['kind']=='table'}
    def pay(url,result='ok'):
        tok=url.split('=')[-1]; r=urllib.request.Request(B+'/api/public/pay/test?o='+tok,data=urllib.parse.urlencode({'result':result}).encode(),method='POST',headers={'content-type':'application/x-www-form-urlencoded'})
        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*a,**k): return None
        try: urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedir).open(r)
        except urllib.error.HTTPError: pass
        return tok
    order=lambda tok: anon.req('/api/public/order?t='+tok)[1]

    hq=lambda mail,**b: a.req('/api/hq/enquiries/'+enq()[mail]['id']+'/confirm','POST',b)
    page=lambda t: anon.req('/api/public/table-offer?t='+t)
    def act(t,**b): return anon.req('/api/public/table-offer','POST',dict({'t':t},**b),headers={'x-test-ip':t})
    taken=lambda: anon.req(PP)[1]['taken']
    lab={x['id']:x['label'] for x in anon.req(PP)[1]['plan']['shapes'] if x['k']=='table'}

    # nothing to pay: approving confirms at once, as before
    ok('no deposit set: a plain request', ask('Free Guest','free@x.com','table-1')[1]=={'ok':True})
    st,j,_=hq('free@x.com',dryRun=True); ok('nothing to pay: the preview is the confirmation itself', not j['preview'].get('offer') and j['preview']['price'] is None and 'is confirmed' in j['preview']['text'], j)
    st,j,_=hq('free@x.com'); ok('and it is confirmed at once', j.get('confirmed') and j['enquiry']['table']['status']=='confirmed', j)

    ok('deposit must be a sane amount', a.req(T+'/shop','PUT',{'tableDeposit':'abc'})[0]==400)
    a.req(T+'/shop','PUT',{'tableDeposit':1000}); a.req('/api/hq/tickets/settings','PUT',{'provider':'test','feeMode':'buyer','feePct':10,'feeFixed':5})
    ok('the table page tells the deposit', anon.req(PP)[1]['event'].get('deposit')=={'amount':1000,'currency':'TRY'})
    st,j,_=ask('Ada Yılmaz','ada@x.com','table-2'); ok('asking for a table takes no payment', st==200 and j=={'ok':True}, j)
    q=enq()['ada@x.com']; ok('it is in HQ at once, waiting for approval, the table held', q['status']=='new' and 'table' not in q and 'deposit' not in q and 'table-2' in taken(), q)
    ok('somebody else cannot take the table meanwhile', ask('Bora Kaya','bora@x.com','table-2')[0]==409)
    n=len(MAIL); st,j,_=hq('ada@x.com',dryRun=True); P=j['preview']; ok('preview: a payment link for the deposit, nothing sent', P['offer'] and P['pays'] and P['price']=={'amount':1000,'kind':'deposit','currency':'TRY'} and 'Deposit: ₺1,000, deducted from your bill' in P['text'] and 'Pay the deposit' in P['text'] and len(MAIL)==n and 'offer' not in enq()['ada@x.com'], P)
    st,j,_=hq('ada@x.com'); K=j['enquiry']['offer']['token']; ok('approved: the link goes out by mail, the table is not confirmed yet', j['offered'] and len(MAIL)==n+1 and MAIL[-1]['to']==['ada@x.com'] and '/table-offer?t='+K in MAIL[-1]['html'] and 'table' not in enq()['ada@x.com'], j)
    ok('not sent twice by accident', hq('ada@x.com')[0]==409)
    st,v,_=page(K); ok('the page shows the table and price, no contact details', v['state']=='open' and v['amount']==1000 and v['table']==lab['table-2'] and v['pick']=='table-2' and 'ada@x.com' not in json.dumps(v), v)
    ok('a wrong key opens nothing', page('nope')[0]==404 and act('nope',action='pay',terms=True)[0]==404)
    ok('terms must be accepted, and paying cannot be skipped', act(K,action='pay')[0]==400 and act(K,action='accept')[0]==400)
    st,j,_=act(K,action='pay',terms=True); st,j2,_=act(K,action='pay',terms=True); ok('payment can be started over', st==200 and j2['url']!=j['url'], j2)
    pay(j2['url'],'fail'); ok('declined card: still open', page(K)[1]['state']=='open' and 'table' not in enq()['ada@x.com'])
    n=len(MAIL); st,j2,_=act(K,action='pay',terms=True); tok=pay(j2['url']); o=order(tok)['order']; q=enq()['ada@x.com']
    ok('the deposit is charged as it is, with no service fee', o['status']=='paid' and o['total']==1000 and o['fee']==0 and o['items'][0]['name']=='Table deposit · '+lab['table-2'], o)
    ok('paid: confirmed by itself and closed', q['table']['by']=='Otomatik' and q['status']=='done' and q['deposit']['status']=='paid' and q['deposit']['orderNo']==o['no'], q)
    ok('and seated on the plan', any(x['id']=='q-'+q['id'] for x in a.req('/api/hq/venue-links/plan?event='+eid)[1]['assign']['table-2']))
    ok('the guest gets the confirmation', any('Your table is confirmed' in m['subject'] for m in MAIL[n:]), [m['subject'] for m in MAIL[n:]])
    old=pay(j['url']); ok('the first payment, finished late: refunded, not taken twice', order(old)['order']['status']=='refunded' and enq()['ada@x.com']['deposit']['orderNo']==o['no'], order(old)['order'])
    ok('the page says it is confirmed', page(K)[1]['state']=='done' and act(K,action='decline')[0]==409)

    # another table suggested
    ask('Cem Arı','cem@x.com','table-3')
    ok('a table that is taken cannot be suggested', hq('cem@x.com',pick='table-2')[0]==409 and hq('cem@x.com',pick='nope')[0]==400)
    st,j,_=hq('cem@x.com',pick='table-5'); q=j['enquiry']; K=q['offer']['token']
    ok('suggested: the hold moves to the new table', q['offer']['suggested'] and q['asked']['id']=='table-3' and q['pick']=='table-5' and 'table-5' in taken() and 'table-3' not in taken(), q)
    ok('the mail says so', lab['table-3']+' is not available' in MAIL[-1]['text'] and lab['table-5'] in MAIL[-1]['text'], MAIL[-1]['text'])
    v=page(K)[1]; ok('the page shows both names', v['suggested'] and v['asked']==lab['table-3'] and v['table']==lab['table-5'], v)
    st,jp,_=act(K,action='pay',terms=True); ok('the guest says no: the table is free, HQ has the request back', act(K,action='decline')[0]==200 and 'table-5' not in taken() and enq()['cem@x.com']['status']=='new' and 'pick' not in enq()['cem@x.com'])
    ok('a payment left open for it is refunded', order(pay(jp['url']))['order']['status']=='refunded' and 'table' not in enq()['cem@x.com'])
    st,j,_=hq('cem@x.com',pick='table-6'); K=j['enquiry']['offer']['token']; ok('HQ suggests a third table', st==200 and j['enquiry']['offer']['suggested'] and j['enquiry']['asked']['id']=='table-3', j)
    st,j,_=act(K,action='pay',terms=True); pay(j['url']); ok('paying the suggestion confirms it', enq()['cem@x.com']['table']['status']=='confirmed' and enq()['cem@x.com']['pick']=='table-6')
    ask('Lale Su','lale@x.com','table-3'); st,j,_=hq('lale@x.com',pick='table-5',pay='none'); K=j['enquiry']['offer']['token']
    ok('a suggestion without payment is accepted on the page', page(K)[1]['amount']==0 and act(K,action='accept')[0]==200 and enq()['lale@x.com']['table']['status']=='confirmed' and act(K,action='accept')[0]==409)

    # both messages on WhatsApp, each with its own template and exactly its variables
    X='aaaaaaaa-1111-2222-3333-44444444444'; a.req('/api/hq/whatsapp/settings','PUT',{'tablePay':{'projectId':X+'1','version':X+'2'},'tableSuggest':{'projectId':X+'3','version':X+'4'}})
    free=[t for t in lab if t not in taken()]; ask('Wa Bir','wa@x.com',free[0]); hq('wa@x.com'); w=WA[-1]['template']; keys={p['key']:p['value'] for p in w['parameters']}
    ok('WhatsApp: payment link', w['projectId']==X+'1' and set(keys)=={'name','event','line','table','amount','until','token'} and all(keys.values()) and enq()['wa@x.com']['offer']['wa']['status']=='sent', keys)
    # the link of the same table sent again: a reminder, never the first message twice
    n=len(WA); st,j,_=hq('wa@x.com',again=True); ok('sent again without a reminder template: only the mail, and it is a reminder', len(WA)==n and j['reminded'] and 'still waiting' in MAIL[-1]['subject'] and 'quick reminder' in MAIL[-1]['text'] and 'is approved' not in MAIL[-1]['text']+MAIL[-1]['html'] and '₺1,000' in MAIL[-1]['text'], (j,MAIL[-1]['text']))
    a.req('/api/hq/whatsapp/settings','PUT',{'tableRemind':{'projectId':X+'5','version':X+'6'}}); p=hq('wa@x.com',dryRun=True)[1]['preview']; ok('the preview shows the reminder', p['remind'] and p['wa']['on'] and 'quick reminder' in p['text'], p)
    st,j,_=hq('wa@x.com',again=True); w=WA[-1]['template']; keys={p['key']:p['value'] for p in w['parameters']}
    ok('WhatsApp: the reminder template', len(WA)==n+1 and w['projectId']==X+'5' and set(keys)=={'name','event','line','table','amount','until','token'} and all(keys.values()) and j['enquiry']['offer']['reminded']==2, (keys,j))
    hq('wa@x.com',pick=free[1],again=True); w=WA[-1]['template']; keys={p['key']:p['value'] for p in w['parameters']}
    ok('WhatsApp: another table', w['projectId']==X+'3' and set(keys)=={'name','event','line','asked','table','until','token'} and all(keys.values()) and '₺1,000 deposit' in keys['table'], keys)
    a.req('/api/hq/enquiries/'+enq()['wa@x.com']['id']+'/cancel','POST',{})

    # without payment, moving, cancelling, time running out
    ask('Eda Er','eda@x.com','table-3'); st,j,_=hq('eda@x.com'); K=j['enquiry']['offer']['token']; st,jp,_=act(K,action='pay',terms=True)
    st,j,_=hq('eda@x.com',pay='none'); ok('HQ can confirm without the payment after all', j.get('confirmed') and page(K)[1]['state']=='done', j)
    ok('and a payment under way goes back', order(pay(jp['url']))['order']['status']=='refunded' and 'deposit' not in enq()['eda@x.com'])
    ask('Fer Oz','fer@x.com','table-4'); st,j,_=hq('fer@x.com'); K=j['enquiry']['offer']['token']
    free=[t for t in lab if t not in taken()]; st,j,_=a.req('/api/hq/enquiries/'+enq()['fer@x.com']['id'],'PUT',{'pick':free[0]}); ok('moved by hand: the old link closes and HQ is told', j.get('offerClosed') and page(K)[0]==404 and enq()['fer@x.com']['status']=='new', j)
    st,j,_=hq('fer@x.com'); K=j['enquiry']['offer']['token']; st,jp,_=act(K,action='pay',terms=True); a.req('/api/hq/enquiries/'+enq()['fer@x.com']['id']+'/cancel','POST',{})
    ok('cancelled in HQ: link closed, late payment refunded', page(K)[1]['state']=='closed' and order(pay(jp['url']))['order']['status']=='refunded' and 'table' not in enq()['fer@x.com'])
    ask('Gül Ay','gul@x.com','table-4'); st,j,_=hq('gul@x.com'); K=j['enquiry']['offer']['token']; Q=enq()['gul@x.com']['id']
    stored('enquiries/'+Q, lambda r: r['offer'].update(until='2020-01-01T00:00:00.000Z')); ok('time ran out: no payment, table still held', page(K)[1]['state']=='late' and act(K,action='pay',terms=True)[0]==409 and 'table-4' in taken())
    st,j,_=hq('gul@x.com',again=True,hours=48); ok('sent again after the time ran out: a reminder, the same link lives on', j['reminded'] and WA[-1]['template']['projectId']==X+'5' and j['enquiry']['offer']['token']==K and page(K)[1]['state']=='open', j)
    st,j,_=act(K,action='pay',terms=True); tok=pay(j['url'])

    oid=[x for x in a.req(T+'/orders')[1]['orders'] if x['no']==order(tok)['order']['no']][0]['id']
    st,j,_=a.req(T+'/orders/'+oid+'/refund','POST',{'reason':'48 saat öncesinde iptal','notify':False}); ok('HQ refunds the deposit, the request shows it', st==200 and enq()['gul@x.com']['deposit']['status']=='refunded', (st,j))
    by={t['name'] for t in anon.req('/api/public/shop?t='+e['inviteUrl'].split('t=')[-1])[1].get('types',[])}; ok('the deposit is not something sold in the shop', 'Table deposit' not in by, by)

    # cancelling a paid table: the money is never passed over in silence
    def paid(name,mail):
        f=[t for t in lab if t not in taken()][0]; ask(name,mail,f); K=hq(mail)[1]['enquiry']['offer']['token']; tk=pay(act(K,action='pay',terms=True)[1]['url']); return enq()[mail]['id'],tk
    I='/api/hq/enquiries/'; q1,t1=paid('Hale Can','hale@x.com'); q2,t2=paid('Ilgaz Er','ilgaz@x.com')
    m0=a.req(I+q1+'/cancel')[1]['money']; ok('HQ sees what was paid and that the terms give it back', m0['paid']==1000 and m0['orders']==1 and m0['due'] is True and m0['hours']>48, m0)
    st,j,_=a.req(I+q1+'/cancel','POST',{}); ok('cancelling without saying what happens to the money is refused', st==409 and j['money']['paid']==1000 and enq()['hale@x.com'].get('table'), j)
    n=len(MAIL); st,j,_=a.req(I+q1+'/cancel','POST',{'refund':True}); q=enq()['hale@x.com']
    ok('cancelled with the refund: order, request and record agree', st==200 and order(t1)['order']['status']=='refunded' and q['deposit']['status']=='refunded' and 'table' not in q and q['cancelled']['money']=={'paid':1000,'back':1000,'currency':'TRY'}, (st,q))
    ok('the guest gets the refund mail', len(MAIL)==n+1 and MAIL[-1]['to']==['hale@x.com'], MAIL[n:])
    ok('nothing is left to give back twice', a.req(I+q1+'/cancel')[1]['money']['paid']==0 and a.req(I+q1+'/cancel','POST',{'refund':True})[0]==409)
    n=len(MAIL); st,j,_=a.req(I+q2+'/cancel','POST',{'refund':False}); q=enq()['ilgaz@x.com']; ok('cancelled without a refund: the money stays, and it is written down', st==200 and order(t2)['order']['status']=='paid' and q['cancelled']['money']['back']==0 and len(MAIL)==n, q)
    ok('both are in the record of actions', all(w in json.dumps(a.req('/api/hq/audit')[1],ensure_ascii=False) for w in ['1000 TRY iade edildi','1000 TRY iade edilmedi']))
    stored('events/'+eid, lambda r: [x.update(date='2020-01-01') for x in (r,r['live'])]); m2=a.req(I+q2+'/cancel')[1]['money']; ok('after the 48 hours the terms no longer give it back', m2['due'] is False and m2['paid']==1000, m2)
    stored('events/'+eid, lambda r: [x.update(date='2027-12-20') for x in (r,r['live'])])

    # the screens, as people see them
    import asyncio
    from playwright.async_api import async_playwright
    a.req(T+'/shop','PUT',{'tablePay':'full','tablePrices':{'table-7':50000,'table-8':30000}}); free=[t for t in lab if t not in taken()]; P1,P2=free[0],free[1]
    a.req(T+'/shop','PUT',{'tablePrices':{P1:50000,P2:30000}}); SHOT=os.environ.get('SHOTS')
    async def ui():
        async with async_playwright() as p:
            b=await p.chromium.launch(); errs=[]
            async def new(w,h,cookie=''):
                c=await b.new_context(viewport={'width':w,'height':h},locale='tr-TR')
                if cookie: k,v=cookie.split('=',1); await c.add_cookies([{'name':k,'value':v,'url':B}])
                g=await c.new_page(); g.on('pageerror',lambda x: errs.append(str(x))); return g
            async def shot(g,n):
                if SHOT: await g.screenshot(path=SHOT+'/'+n+'.png',full_page=False)
            g=await new(390,844); await g.goto(B+'/tables?e='+eid); await g.wait_for_selector('.tb'); await g.click('.tb[data-t="'+P1+'"]'); tx=await g.inner_text('#dep')
            ok('table page: price told, no payment fields', '50,000' in tx and await g.locator('[name=tckn],[name=split],[name=depositOk]').count()==0, tx)
            await g.locator('#dep').scroll_into_view_if_needed(); await shot(g,'tables')
            ask('Deniz Kara','deniz@x.com',P1); Q=enq()['deniz@x.com']['id']
            h=await new(1360,900,a.cookie); await h.goto(B+'/hq?view=talepler&ac='+Q); await h.click('#tb-ok'); await h.wait_for_function("document.querySelector('#tb-send').textContent.indexOf('ödeme linkini')>-1 && !document.querySelector('#tb-send').disabled")
            ok('HQ screen: the amount is in lira', '₺50.000' in await h.inner_text('#tn'), await h.inner_text('#tn')); await h.wait_for_timeout(500); await shot(h,'hq-onay'); await h.click('#tb-back'); await h.click('#tb-other'); await h.wait_for_selector('#pk-w:not([hidden])'); await h.wait_for_timeout(500)
            ok('HQ screen: suggesting starts without a message, and never offers the table the guest picked', 'approved' not in await h.inner_text('#tp') and await h.is_disabled('#tb-send') and await h.locator('#f-pick option[value="'+P1+'"]').count()==0, await h.inner_text('#tp')); await shot(h,'hq-oner-bos')
            ok('HQ screen: the floor plan is there, taken tables say so', await h.locator('#pk-plan .fp-table').count()==len(lab) and await h.locator('#pk-plan .fp-table.no[data-t="'+P1+'"]').count()==1)
            await h.locator('#pk-plan .fp-table[data-t="'+P1+'"]').dispatch_event('click'); ok('HQ screen: a click on the guest’s own table picks nothing', await h.input_value('#f-pick')=='')
            await h.click('#pk-plan .fp-table[data-t="'+P2+'"]'); ok('HQ screen: a click on the plan picks the table', await h.input_value('#f-pick')==P2 and await h.locator('#pk-plan .fp-table.sel').count()==1); await h.wait_for_function("document.querySelector('#tb-send').textContent==='Masayı öner'")
            await h.wait_for_timeout(300); ok('HQ screen: the message is the suggestion', 'is not available' in await h.inner_text('#tp') and 'is approved' not in await h.inner_text('#tp'), await h.inner_text('#tp')); await shot(h,'hq-oner'); await h.set_viewport_size({'width':390,'height':844}); await h.wait_for_timeout(300); ok('HQ screen: on a phone the plan scrolls in its own box', await h.evaluate('document.documentElement.scrollWidth<=innerWidth')); await shot(h,'hq-oner-mobil'); await h.set_viewport_size({'width':1360,'height':900}); await h.click('#tb-send'); await h.wait_for_selector('.drawer',state='detached'); q=enq()['deniz@x.com']; ok('HQ screen: another table is suggested', q['offer']['suggested'] and q['pick']==P2 and q['offer']['amount']==30000, q)
            await h.goto(B+'/hq?view=talepler&durum=all&ac='+Q); await h.wait_for_selector('#tb-ok'); ok('HQ screen: waiting state, link to copy', 'Öneriye yanıt bekleniyor' in await h.inner_text('body') and await h.locator('[data-copy*="/table-offer?t="]').count()==1); await shot(h,'hq-bekliyor')
            await h.click('#tb-ok'); await h.wait_for_function("document.querySelector('#tb-send').textContent==='Hatırlatmayı gönder'"); ok('HQ screen: sending again shows the reminder', 'quick reminder' in await h.inner_text('#tp') and 'hatırlatma mesajı gider' in await h.inner_text('.drawer')); await shot(h,'hq-hatirlat')
            u=B+'/table-offer?t='+q['offer']['token']; g=await new(390,844); await g.goto(u); await g.wait_for_selector('#go'); await g.wait_for_timeout(300); await shot(g,'oneri-mobil')
            d=await new(1360,900); await d.goto(u); await d.wait_for_selector('#go'); await d.wait_for_timeout(300); await shot(d,'oneri-masaustu')
            ok('guest page: no sideways scroll', await g.evaluate('document.documentElement.scrollWidth<=innerWidth'))
            await g.click('#go'); ok('guest page: asks for the terms first', 'koşulları' in await g.inner_text('#msg')); await g.check('[name=terms]'); await g.click('#go'); await g.click('#pay-ok'); await g.wait_for_url('**/order**'); await g.goto(u); await g.wait_for_selector('h1'); await g.wait_for_timeout(300)
            ok('guest page: paid and confirmed', 'onaylandı' in await g.inner_text('h1') and enq()['deniz@x.com']['table']['status']=='confirmed', await g.inner_text('h1')); await shot(g,'onaylandi')
            await h.goto(B+'/hq?view=ayarlar'); await h.wait_for_selector('[name=tablePayProject]'); ok('settings: both new templates can be connected', await h.locator('[name=tableSuggestVersion]').count()==1 and await h.locator('[name=tableRemindVersion]').count()==1)
            ok('no script errors', not errs, errs); await b.close()
    asyncio.run(ui())
finally:
    srv.terminate()
print(sum(R),'/',len(R)); sys.exit(0 if all(R) else 1)
