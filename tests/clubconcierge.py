# The concierge from the member's word to HQ's answer: who waits, who is told, what is chased, and the screen (python3 tests/clubconcierge.py [folder for pictures])
import sys, os, json, threading, http.server, datetime, re, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
MAIL=[]; DOWN=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['content-length']))); bad=bool(DOWN)
        if not bad: MAIL.append(b)
        self.send_response(500 if bad else 200); self.end_headers(); self.wfile.write(b'{"id":"m1"}')
    def log_message(self,*a): pass
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1',8992),Mock).serve_forever,daemon=True).start()
os.environ.update(RESEND_API_KEY='re_test', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8992/emails')
from harness import *
OUT=sys.argv[1] if len(sys.argv)>1 else ''
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'}); J='/api/hq/club'; T={}; ID={}
    D=lambda n:(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3,days=n)).strftime('%Y-%m-%d'); ago=lambda m:(datetime.datetime.now(datetime.timezone.utc)-datetime.timedelta(minutes=m)).strftime('%Y-%m-%dT%H:%M:%S.000Z')
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test'})
    a.req(J+'/settings','PUT',{'enabled':True,'open':True,'auto':True,'name':'More Life Club','founding':3,'terms':'Örnek metin','prices':{'u25':{'m3':7500,'m12':20000},'std':{'m3':10000,'m12':26000}},'entries':{'m3':2,'m12':6},'desk':{'on':True,'name':'The Keys','person':'Lara','hours':'Her gün 11.00 - 23.00'}})
    for n,(f,l) in enumerate((('Deniz','Örnek'),('Can','Deneme'),('Ece','Test'),('Mert','Örnek'),('Selin','Deneme'))):
        r=a.req(J+'/members','POST',{'firstName':f,'lastName':l,'email':f.lower()+'@example.com','phone':'+90532111220'+str(n),'birthDate':'1992-04-1'+str(n),'gender':'female','plan':'life'}); T[f]=r[1]['member']['url'].split('=')[1]; ID[f]=r[1]['member']['id']
    act=lambda f,lang='tr',**k: g.req('/api/public/club/me','POST',{'t':T[f],'lang':lang,**k})
    row=lambda f: next((x for x in a.req(J+'/desk')[1]['threads'] if x['id']==ID[f]),None); one=lambda f: a.req(J+'/desk/'+ID[f])[1]; bad=lambda: a.req('/api/hq/summary?badge=1')[1]['deskWaiting']; desk=lambda f,fn: stored('clubDesk/'+ID[f],fn)
    def put(f,**k): return a.req(J+'/desk/'+ID[f]+'/requests/'+one(f)['requests'][0]['id'],'PUT',k)
    PUSH=[]
    def run(hour=15):
        js="const c=await import('./netlify/functions/lib/clubdesk.mjs'),k=await import('./netlify/functions/lib/club.mjs'),{store}=await import('./netlify/functions/lib/store.mjs');const s=await store();console.log(JSON.stringify(await c.deskRun(s,await k.clubSettings(s),'http://localhost:8888',%d)))"%hour
        o=subprocess.run(['node','--input-type=module','-e',js],cwd=ROOT,env=dict(os.environ,HQ_LOCAL_STORE=ROOT+'/.data'),capture_output=True,text=True); return json.loads(o.stdout.strip().split('\n')[-1]) if o.stdout.strip() else o.stderr[-600:]

    act('Can',action='ask',text='Merhaba, cumartesi için bir masa ayarlayabilir misiniz?'); one('Can'); x=row('Can')
    ok('read is not answered: still waiting after it was opened', x['turn']=='hq' and not x['unread'] and x['since'] and bad()==1, x)
    ok('Özet names who waits', [q['name'] for q in a.req('/api/hq/summary')[1]['desk']]==['Can Deneme'])
    ok('fresh: nobody is chased', run()=={'reminded':0,'mailed':0})
    desk('Can',lambda d: d.update(askAt=ago(40))); r=[run(3),run(),run()]; ok('half an hour: HQ is reminded once, never at night', [q['reminded'] for q in r]==[0,1,0], r)
    desk('Can',lambda d: d.update(askAt=ago(200))); r=[run(),run()]; ok('three hours: once more, then no more', [q['reminded'] for q in r]==[1,0], r)
    MAIL.clear(); a.req(J+'/desk/'+ID['Can']+'/message','POST',{'text':'Tabii, bakıyorum.'}); x=one('Can'); ok('answered: nobody waits, and the member was mailed', x['waiting']=='' and x['told']['mail']=='sent' and len(MAIL)==1 and bad()==0, (x['told'],len(MAIL)))
    a.req(J+'/desk/'+ID['Can']+'/message','POST',{'text':'Masa 20.30 için hazır.'}); ok('a second message right after: the mail is held back, and HQ sees that', one('Can')['told']['mail']=='later' and len(MAIL)==1)
    ok('not yet', run()['mailed']==0); desk('Can',lambda d: d.update(mailAt=ago(40))); r=[run(),run()]; ok('unread half an hour later: it goes, once', [q['mailed'] for q in r]==[1,0] and len(MAIL)==2, (r,len(MAIL)))
    g.req('/api/public/club/me?desk=1&t='+T['Can']); act('Can',action='desk'); DOWN.append(1); desk('Can',lambda d: d.update(mailAt='')); a.req(J+'/desk/'+ID['Can']+'/message','POST',{'text':'Bir şey daha.'}); DOWN.clear(); ok('a mail that failed is not hidden', one('Can')['told']['mail']=='failed')
    act('Can',action='ask',text='Teşekkürler!'); n=len(one('Can')['chat']); x=a.req(J+'/desk/'+ID['Can']+'/done','POST',{}); ok('"no answer needed" sends nothing', x[0]==200 and x[1]['waiting']=='' and len(x[1]['chat'])==n and bad()==0, x[0])

    act('Ece',action='ask',text='Yarın hava nasıl olur?'); act('Ece',action='request',kind='table',place='mikla',date=D(4),time='20:30',party=2,note=''); put('Ece',status='working'); x=row('Ece'); ok('taking on a request does not answer the other question', x['turn']=='hq' and one('Ece')['waiting'], x)
    a.req(J+'/desk/'+ID['Ece']+'/done','POST',{}); ok('then it is only being worked on', row('Ece')['turn']=='work' and bad()==0, row('Ece'))
    put('Ece',status='options',options=[{'title':'Teras','price':'2.000 TL'},{'title':'Salon'}]); ok('options sent: the member\'s turn', row('Ece')['turn']=='member'); q=one('Ece')['requests'][0]; act('Ece',action='choose',req=q['id'],option=q['options'][0]['id']); ok('chosen: HQ\'s turn again', row('Ece')['turn']=='hq' and bad()==1, row('Ece'))
    put('Ece',status='confirmed',detail='Teras'); ok('confirmed: closed', row('Ece')['turn']=='' and row('Ece')['open']==0, row('Ece')); act('Ece',action='drop',req=q['id']); ok('a plan the member cancels waits for HQ', row('Ece')['turn']=='hq', row('Ece')); a.req(J+'/desk/'+ID['Ece']+'/done','POST',{})
    act('Deniz',action='request',kind='table',place='mikla',date=D(3),time='21:00',party=2,note=''); act('Deniz',action='drop',req=one('Deniz')['requests'][0]['id']); ok('taken back before anyone looked: nothing to do', row('Deniz')['turn']=='' and bad()==0, row('Deniz'))
    act('Mert',action='ask',text='Bir sorum var'); act('Mert',action='watch',place='mikla',date=D(6),party=2); a.req(J+'/tables','POST',{'place':'mikla','date':D(6),'times':'20:00','time':'20:00','count':1,'min':1,'max':4}); x=one('Mert'); ok('an automatic notice answers nobody', x['waiting'] and row('Mert')['turn']=='hq', (row('Mert'),len(x['chat'])))
    act('Selin',action='request',kind='table',place='mikla',date=D(1),time='21:00',party=2,note=''); a.req(J+'/desk/'+ID['Selin']+'/message','POST',{'text':'Bakıyorum'}); stored('clubReq/'+ID['Selin']+'/'+one('Selin')['requests'][0]['id'],lambda r: r.update(at=ago(60),updatedAt=ago(60))); r=[run(),run()]; ok('a request for tomorrow that is still open is chased once', [q['reminded'] for q in r]==[1,0], r)
    b=C(); a.req('/api/hq/team','POST',{'name':'Kapı','email':'kapi@example.com','role':'door','password':'test-password-456'}); ok('signed out: nothing', b.req(J+'/desk/'+ID['Can']+'/done','POST',{})[0]==401)

    # ---------- the screen ----------
    act('Ece',action='request',kind='table',place='mikla',date=D(5),time='20:30',party=4,note='Pencere kenarı olursa seviniriz'); put('Ece',status='options',options=[{'title':'Teras','price':'2.000 TL'},{'title':'Salon'}])
    act('Can',action='request',kind='table',place='mikla',date=D(1),time='20:30',party=4,note='Pencere kenarı olursa seviniriz'); 
    stored('clubMember/'+ID['Deniz'],lambda m: m.update(lang='en')); act('Deniz',lang='en',action='ask',text='Hello, can you get us a car from Karaköy on Friday?')
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        br=pw.chromium.launch()
        for w in (1440,390):
            act('Can',action='ask',text='Bir de doğum günü pastası ayarlayabilir misiniz?'); desk('Can',lambda d: d.update(askAt=ago(95)))
            c=br.new_context(viewport={'width':w,'height':900},locale='tr-TR',has_touch=w<500,is_mobile=w<500,device_scale_factor=2 if OUT else 1); c.add_cookies([{'name':a.cookie.split('=',1)[0],'value':a.cookie.split('=',1)[1],'url':B}]); c.add_init_script("try{localStorage.setItem('hq_app_nudge','1')}catch(e){}"); p=c.new_page(); errs=[]; p.on('pageerror',lambda x: errs.append(str(x)))
            pic=lambda n,**k: OUT and (p.wait_for_timeout(400), p.screenshot(path='%s/%s-%d.png'%(OUT,n,w),**k)); wide=lambda: p.evaluate('document.documentElement.scrollWidth>innerWidth')
            p.goto(B+'/hq'); p.wait_for_selector('text=concierge’den cevap bekliyor'); pic('ozet'); ok('%d: Özet shows who waits, and the menu counts them'%w, p.locator('.cnt[title*=Concierge]').first.inner_text()==str(bad()), (p.locator('.cnt[title*=Concierge]').first.inner_text(),bad()))
            p.goto(B+'/hq?view=kulup&tab=concierge'); p.wait_for_selector('.kd-g'); pic('liste'); t=p.inner_text('.kd-g >> nth=0'); ok('%d: the longest wait is first'%w, 'Can Deneme' in p.locator('.kd-g').first.locator('.kl').first.inner_text() and 'Ece' not in t and not wide(), t); ok('%d: told that no phone will ring'%w, p.locator('[data-phone]').count()==1)
            p.click('.kl-b:has-text("Can Deneme")'); p.wait_for_selector('#km'); pic('konusma',full_page=w<500); ok('%d: conversation fits'%w, not wide() and p.locator('.kd-wait').count()==1)
            n=len(one('Can')['chat']); p.click('[data-say] >> nth=0'); ok('%d: a ready sentence goes in the box, not to the member'%w, p.input_value('#km-t')!='' and len(one('Can')['chat'])==n)
            p.fill('#km-t','Yarım kalan'); act('Can',action='ask',text='Yeni mesaj %d'%w); p.wait_for_selector('#kt >> text=Yeni mesaj %d'%w,timeout=25000); ok('%d: a new message arrives while writing; the words and the cursor stay'%w, p.input_value('#km-t')=='Yarım kalan' and p.evaluate("document.activeElement.id")=='km-t')
            p.goto(B+'/hq?view=kulup&tab=concierge'); p.wait_for_selector('.kd-g'); p.click('.kl-b:has-text("Deniz Örnek")'); p.wait_for_selector('#km'); ok('%d: English is announced, the ready sentences are English'%w, 'İngilizce' in p.inner_text('.kd-top') and 'Hello' in p.inner_text('.kd-ready') and p.input_value('#km-t')=='')
            if w>500:
                p.click('.kd-list .kl-b:has-text("Can Deneme")'); p.wait_for_selector('.kd-top:has-text("Can")'); p.fill('#km-t','Taslak'); p.click('.kd-list .kl-b:has-text("Deniz")'); p.wait_for_selector('.kd-top:has-text("Deniz")'); p.click('.kd-list .kl-b:has-text("Can")'); p.wait_for_selector('.kd-top:has-text("Can")'); ok('an unsent answer is kept per member', p.input_value('#km-t')=='Taslak')
                p.fill('#km-t','Tabii, hallediyoruz.'); p.press('#km-t','Control+Enter'); p.wait_for_selector('#kt >> text=hallediyoruz'); ok('Ctrl+Enter sends; the box is empty', p.input_value('#km-t')=='' and p.locator('.kd-wait').count()==0 and re.search('Henüz okumadı|Görüldü',p.inner_text('#kt .bub >> nth=-1')) is not None, p.inner_text('#kt .bub >> nth=-1')); pic('cevaplandi')
            else:
                p.click('[data-settle]'); p.wait_for_selector('.kd-wait',state='detached'); ok('%d: taken off the waiting list by a tap'%w, one('Deniz')['waiting']=='')
            ok('%d: no error on the way'%w, not errs, errs); c.close()
        br.close()
finally: srv.terminate()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
