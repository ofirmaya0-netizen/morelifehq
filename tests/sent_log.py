# Giden mesajlar: every message the two WhatsApp lines sent, with its state, read from a stand-in for Bird
# (python3 tests/sent_log.py; UI=1 also opens the screen in a browser, SHOTS=<dir> keeps a screenshot).
import sys, os, json, threading, http.server, datetime, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
LISTED=[]; ASKED=[]
CH=[{'id':'ch-sms','platformId':'sms-messagebird','name':'SMS'},{'id':'ch-wa','platformId':'whatsapp','name':'More Life','identifier':'+447418313478','status':'active'},{'id':'ch-ic','platformId':'whatsapp','name':'More Life Inner Circle','identifier':'+447418304018','status':'active'}]
ago=lambda h:(datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)-datetime.timedelta(hours=h)).isoformat()+'Z'
rc=lambda ph:{'contacts':[{'identifierValue':ph,'identifierKey':'phonenumber'}]}
INV={'projectId':'aaaaaaaa-0000-0000-0000-000000000001','version':'bbbbbbbb-0000-0000-0000-000000000001'}
tp=lambda **kw:{'projectId':INV['projectId'],'version':'x','parameters':[{'key':k,'value':v} for k,v in kw.items()]}
MAIN=[{'id':'w1','direction':'outgoing','status':'delivered','receiver':rc('+905321112233'),'createdAt':ago(1),'template':tp(name='Ayşe',title='Santa’s Guestlist',line='19 December 2026 · 22:00',token='secret-token')},
  {'id':'w2','direction':'outgoing','status':'delivered','receiver':rc('+905559990001'),'createdAt':ago(2),'body':{'type':'text','text':{'text':'Kapılar 22:00’de açılıyor.'}}},
  {'id':'w3','direction':'outgoing','status':'delivery_failed','reason':'131026: Message undeliverable','receiver':rc('+905550001122'),'createdAt':ago(3),'template':tp(title='Santa’s Guestlist')},
  {'id':'w4','direction':'outgoing','status':'accepted','receiver':rc('+905550001123'),'createdAt':ago(0.1),'template':tp(title='Santa’s Guestlist')},
  {'id':'w5','direction':'outgoing','status':'sent','receiver':rc('+905550001124'),'createdAt':ago(4),'template':{'projectId':'flow-welcome','version':'x','parameters':[{'key':'name','value':'Mert'}]}},
  {'id':'x9','direction':'incoming','status':'delivered','sender':{'contact':{'identifierValue':'+905550009999'}},'createdAt':ago(1),'body':{'type':'text','text':{'text':'gelen'}}}]
OLD=[{'id':'w%d'%i,'direction':'outgoing','status':'delivered','receiver':rc('+9055511100%02d'%i),'createdAt':ago(400+i),'body':{'type':'text','text':{'text':'eski %d'%i}}} for i in range(10,13)]
IC=[{'id':'c1','direction':'outgoing','status':'delivered','receiver':rc('+905321112233'),'createdAt':ago(0.5),'template':tp(name='Ayşe',title='See You Next Year!')}]
READ={'w1'}
class Mock(http.server.BaseHTTPRequestHandler):
    def _out(self,code,obj): self.send_response(code); self.end_headers(); self.wfile.write(json.dumps(obj).encode())
    def do_GET(self):
        m=re.search(r'/messages/([^/]+)/interactions', self.path)
        if m: ASKED.append(m.group(1)); return self._out(200,{'results':[{'type':'read'}] if m.group(1) in READ else [{'type':'delivered'}]})
        if '/messages' in self.path:
            LISTED.append(self.path)
            if '/ch-ic/' in self.path: return self._out(200,{'results':IC})
            return self._out(200,{'results':OLD} if 'pageToken=p2' in self.path else {'results':MAIN,'nextPageToken':'p2'})
        self._out(200,{'results':CH})
    def do_POST(self): self.rfile.read(int(self.headers['content-length'])); self._out(202,{'id':'out','status':'accepted'})
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8996),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(BIRD_ACCESS_KEY='bk_test', BIRD_WORKSPACE_ID='ws1', BIRD_API_URL='http://127.0.0.1:8996')
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    st,_,_=anon.req('/api/hq/inbox/sent'); ok('anon cannot read sent messages', st==401, st)
    st,me,_=a.req('/api/hq/session'); ok('owner has the Giden mesajlar screen', 'gidenler' in me['screens'], me['screens'])
    a.req('/api/hq/whatsapp/settings','PUT',{'invite':INV})
    a.req('/api/hq/contacts','POST',{'name':'Ayşe Yılmaz','email':'ayse@example.com','phone':'0532 111 22 33'})
    st,j,_=a.req('/api/hq/inbox/sent?line=private'); ok('second line not chosen: off, nothing asked of Bird for it', st==200 and j.get('off') and j['rows']==[] and not any('/ch-ic/' in x for x in LISTED), j)
    st,j,_=a.req('/api/hq/inbox/sent'); rows={r['id']:r for r in j.get('rows',[])}
    ok('main line: outgoing only, newest page, next page offered', st==200 and list(rows)==['w1','w2','w3','w4','w5'] and j['nextPageToken']=='p2' and 'direction=outgoing' in LISTED[-1] and '/ch-wa/' in LISTED[-1], (st,j))
    ok('states: read from the receipt, delivered, failed with a reason in Turkish, waiting, sent', [rows[k]['st'] for k in ['w1','w2','w3','w4','w5']]==['read','delivered','failed','accepted','sent'] and rows['w3']['why'].startswith('Numara WhatsApp kullanmıyor') and 'why' not in rows['w2'], rows)
    ok('named by the CRM contact; template shown by what it was about, without its link key', rows['w1']['name']=='Ayşe Yılmaz' and rows['w1']['contactId'] and rows['w1']['text']=='Davet: Santa’s Guestlist · 19 December 2026 · 22:00' and rows['w1']['kind']=='template' and 'secret-token' not in json.dumps(j), rows['w1'])
    ok('a message Bird sent by itself (a flow) is listed too; free text as written', rows['w5']['kind']=='template' and rows['w5']['text'].startswith('Şablon mesajı') and rows['w2']['text'].startswith('Kapılar') and rows['w2']['name']=='', (rows['w5'],rows['w2']))
    ok('lines come with their names and numbers', j['lines']['main']=={'name':'More Life','number':'+447418313478'} and j['lines']['private']['set'] is False, j.get('lines'))
    ok('receipts asked only for delivered and sent ones', sorted(ASKED)==['w1','w2','w5'], ASKED)
    n=len(ASKED); READ.clear(); st,j,_=a.req('/api/hq/inbox/sent'); r1=[r for r in j['rows'] if r['id']=='w1'][0]
    ok('a read message stays read', r1['st']=='read', r1)
    st,j,_=a.req('/api/hq/inbox/sent?pageToken=p2'); ok('older page by its token; old messages are not asked about again; lines not repeated', st==200 and [r['id'] for r in j['rows']]==['w10','w11','w12'] and j['nextPageToken']=='' and 'pageToken=p2' in LISTED[-1] and 'lines' not in j and not any(x in ASKED for x in ['w10','w11','w12']), (j,ASKED))
    a.req('/api/hq/whatsapp/settings','PUT',{'lines':{'private':{'channelId':'ch-ic','name':'Inner Circle'}}})
    st,j,_=a.req('/api/hq/inbox/sent?line=private'); ok('second line lists its own messages from its own channel', st==200 and [r['id'] for r in j['rows']]==['c1'] and j['rows'][0]['line']=='private' and '/ch-ic/' in LISTED[-1] and j['lines']['private']=={'name':'Inner Circle','number':'+447418304018','set':True}, j)
    st,j,_=a.req('/api/hq/team','POST',{'name':'Vera','email':'vera@example.com','role':'viewer'}); tok=j['setupUrl'].split('kur=')[1]; v=C()
    v.req('/api/hq/setup?t='+tok); v.req('/api/hq/setup','POST',{'t':tok,'password':'uzun-bir-sifre-viewer'}); st,j,_=v.req('/api/hq/inbox/sent'); st2,vm,_=v.req('/api/hq/session')
    ok('a viewer can read the list and has the screen', st==200 and len(j.get('rows',[]))==5 and 'gidenler' in vm['screens'], (st,j if st!=200 else ''))
    if os.environ.get('UI'):
        import asyncio
        from playwright.async_api import async_playwright
        SHOT=os.environ.get('SHOTS')
        async def ui():
            async with async_playwright() as p:
                b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':1360,'height':900})
                await pg.goto(B+'/hq?view=gidenler'); await pg.fill('#email','admin@example.com'); await pg.fill('#password','test-password-123'); await pg.click('#go')
                await pg.wait_for_selector('#code'); await pg.fill('#code', next_code('admin@example.com')); await pg.keyboard.press('Enter')
                await pg.wait_for_selector('#gd-t'); t=await pg.inner_text('main')
                ok('screen: both lines with numbers, six messages, states in words', '+447418313478' in t and '+447418304018' in t and await pg.locator('#gd-t tbody tr').count()==6 and all(x in t for x in ['Okundu','Ulaştı','Ulaşmadı','Sırada','Numara WhatsApp kullanmıyor']), t[:500])
                ok('menu has Giden mesajlar', 'Giden mesajlar' in await pg.inner_text('#nav'))
                if SHOT: await pg.screenshot(path=SHOT+'/gidenler.png', full_page=True)
                await pg.click('[data-gh=private]'); ok('line filter: only Inner Circle', await pg.locator('#gd-t tbody tr').count()==1)
                await pg.click('[data-gh=all]'); await pg.click('[data-gs=failed]'); ok('state filter: only the failed one', await pg.locator('#gd-t tbody tr').count()==1 and '+905550001122' in await pg.inner_text('#gd-t'))
                await pg.click('[data-gs=all]'); await pg.fill('#gd-q','ayşe'); ok('search by name across both lines', await pg.locator('#gd-t tbody tr').count()==2)
                await pg.fill('#gd-q',''); await pg.click('#gd-more'); await pg.wait_for_function("document.querySelectorAll('#gd-t tbody tr').length===9"); ok('older messages load under the newer ones; no more to load', await pg.locator('#gd-more').count()==0)
                if SHOT: mp=await b.new_page(viewport={'width':390,'height':800}); await mp.context.add_cookies(await pg.context.cookies()); await mp.goto(B+'/hq?view=gidenler'); await mp.wait_for_selector('#gd-t'); await mp.screenshot(path=SHOT+'/gidenler-m.png')
                await b.close()
        asyncio.run(ui())
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); sys.exit(0 if all(R) else 1)
