# A list of people uploaded for one event only (python3 tests/event_audience_upload.py; UI=1 adds the browser part).
import sys, os, json, threading, http.server, asyncio
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
MAIL=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        MAIL.append(json.loads(self.rfile.read(int(self.headers['content-length'])))); self.send_response(200); self.end_headers(); self.wfile.write(b'{"id":"m1"}')
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8993),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(RESEND_API_KEY='re', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8993/emails')
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    a.req('/api/hq/contacts','POST',{'name':'Ada Yılmaz','email':'ada@x.com','phone':'05321110001','tags':'vip'})
    a.req('/api/hq/contacts','POST',{'name':'Dış','email':'dis@x.com'})
    st,j,_=a.req('/api/hq/audiences','POST',{'name':'VIP','rules':{'tags':['vip']}}); vip=j['audience']['id']
    ev=[]
    for t in ['Inner Night','Other Night']:
        st,j,_=a.req('/api/hq/events','POST',{'title':t,'venue':'V','city':'Istanbul','date':'2027-12-20','time':'22:00','visibility':'private'}); ev.append(j['event']['id']); a.req('/api/hq/events/'+j['event']['id']+'/publish','POST',{})
    e1,e2=ev
    ok('list for an unknown event refused', a.req('/api/hq/audiences','POST',{'name':'X','forEvent':'nope'})[0]==400)
    st,j,_=a.req('/api/hq/audiences','POST',{'name':'Inner Night listesi','forEvent':e1}); lid=j['audience']['id']
    ok('empty list made for the event; ids never sent', st==201 and j['audience']['forEvent']==e1 and j['audience']['list'] and j['audience']['uploaded']==0 and 'members' not in j['audience'], j)
    rows=[{'name':'Ada Y.','email':'ADA@x.com'},{'name':'Bora','email':'bora@x.com','phone':'05321110002'},{'name':'Cem','email':'cem@x.com'},{'name':'Bora again','email':'bora@x.com'},{'name':'','email':''}]
    ok('upload into a rule audience refused', a.req('/api/hq/contacts/import','POST',{'rows':rows,'commit':True,'audienceId':vip})[0]==404)
    st,j,_=a.req('/api/hq/contacts/import','POST',{'rows':rows,'audienceId':lid}); ok('preview adds nobody', j['totals']['new']==2 and j['totals']['match']==1 and a.req('/api/hq/audiences/'+lid)[1]['audience']['count']==0, j)
    added=0; frm=0
    while frm is not None:
        st,j,_=a.req('/api/hq/contacts/import','POST',{'rows':rows,'commit':True,'audienceId':lid,'from':frm,'size':2}); added+=j['added']; frm=j['next']
    st,j,_=a.req('/api/hq/audiences/'+lid); names=sorted(x['name'] for x in j['members'])
    ok('new and matching people are on the list, in windows', added==3 and names==['Ada Yılmaz','Bora','Cem'] and j['audience']['count']==3 and j['audience']['forEventTitle']=='Inner Night' and 'members' not in j['audience'], (added,names))
    st,j,_=a.req('/api/hq/contacts'); ok('the CRM person was not made twice', len(j['contacts'])==4, len(j['contacts']))
    st,j,_=a.req('/api/hq/contacts/import','POST',{'rows':rows+[{'name':'Derin','email':'derin@x.com'}],'commit':True,'audienceId':lid}); ok('second file into the same list adds only who is new', j['added']==1 and a.req('/api/hq/audiences/'+lid)[1]['audience']['count']==4, j)
    st,j,_=a.req('/api/hq/audiences'); L={x['id']:x for x in j['audiences']}
    ok('listed with its size, the rule audience unchanged', L[lid]['count']==4 and L[lid]['list'] and L[lid]['forEventTitle']=='Inner Night' and 'members' not in L[lid] and L[vip]['count']==1 and 'list' not in L[vip], L)
    st,j,_=a.req('/api/hq/events/'+e1+'/invite-sends'); ok('offered in its own event', {'id':lid,'name':'Inner Night listesi','own':True} in j['audiences'] and {'id':vip,'name':'VIP'} in j['audiences'] and j['title']=='Inner Night', j['audiences'])
    st,j,_=a.req('/api/hq/events/'+e1+'/invite-sends'); ok('its size is shown on the event', j['own']==[{'id':lid,'name':'Inner Night listesi','count':4,'phone':2,'email':4}], j['own'])
    st,j,_=a.req('/api/hq/events','POST',{'title':'Draft Night','venue':'V','city':'Istanbul','date':'2027-12-21','time':'22:00'}); e3=j['event']['id']; st,j,_=a.req('/api/hq/audiences','POST',{'name':'Draft listesi','forEvent':e3}); a.req('/api/hq/contacts/import','POST',{'rows':[{'name':'Gül','email':'gul@x.com','phone':'+905321110031'}],'commit':True,'audienceId':j['audience']['id']})
    st,j,_=a.req('/api/hq/events/'+e3+'/invite-sends'); ok('unpublished event still shows what was uploaded', j['ready']['block'] and j['own'][0]['count']==1 and j['own'][0]['phone']==1, j)
    st,j,_=a.req('/api/hq/events/'+e2+'/invite-sends'); ok('not offered in another event', j['audiences']==[{'id':vip,'name':'VIP'}], j['audiences'])
    S=lambda e:'/api/hq/events/'+e+'/invite-send'; q={'audienceId':lid,'channels':{'mail':True}}
    st,j,_=a.req(S(e2),'POST',dict(q,dryRun=True)); ok('another event cannot send to it', st==409 and 'başka bir etkinliğe' in j['error'], j)
    ok('nor make its links', a.req('/api/hq/events/'+e2+'/invite-links.csv?audience='+lid,raw=True)[0]==409)
    st,j,_=a.req(S(e1),'POST',dict(q,dryRun=True)); ok('plan for its own event', j['plan']['people']==4 and j['audience']['count']==4, j)
    st,j,_=a.req(S(e1),'POST',dict(q,**{'from':0,'size':25})); to=sorted(x['to'][0] for x in MAIL); ok('invitation goes to the uploaded people only', j['sent']['mail']==4 and to==['ada@x.com','bora@x.com','cem@x.com','derin@x.com'], to)
    st,j,_=a.req('/api/hq/audiences/'+lid,'PUT',{'name':'Inner','rules':{'tags':['vip']}}); ok('edit keeps the list; rules narrow it', st==200 and j['audience']['uploaded']==4 and a.req('/api/hq/audiences/'+lid)[1]['audience']['count']==1, j)
    st,j,_=a.req('/api/hq/audiences/preview','POST',{'rules':{},'id':lid}); ok('live count while editing follows the list', j['count']==4, j)
    a.req('/api/hq/audiences/'+lid,'PUT',{'rules':{}})
    st,j,_=a.req('/api/hq/audiences','POST',{'name':'All','rules':{'union':[lid,vip]}}); ok('can be merged with other audiences', a.req('/api/hq/audiences/'+j['audience']['id'])[1]['audience']['count']==4)
    ok('plain CRM import still works', a.req('/api/hq/contacts/import','POST',{'rows':[{'name':'Zed','email':'zed@x.com'}],'commit':True})[1].get('created')==1)
    if os.environ.get('UI'):
        from playwright.async_api import async_playwright
        SHOT=os.environ.get('SHOTS','')
        async def ui():
            async with async_playwright() as p:
                b=await p.chromium.launch(); errs=[]; pg=await (await b.new_context(viewport={'width':1360,'height':1000})).new_page()
                pg.on('pageerror',lambda e: errs.append(str(e))); pg.on('console',lambda m: errs.append(m.text) if m.type=='error' and 'Failed to load resource' not in m.text else None)
                await pg.goto(B+'/hq?view=etkinlik&id='+e2+'&tab=mesajlar'); await pg.fill('#email','admin@example.com'); await pg.fill('#password','test-password-123'); await pg.click('#go')
                await pg.wait_for_selector('#is-up',state='attached'); open('/tmp/liste.csv','w').write('Ad Soyad;Telefon;E-posta\nElif Kaya;+905321110021;elif@x.com\nFırat;+905321110022;\nAda;;ada@x.com\n')
                if SHOT: await pg.locator('#inv-send').scroll_into_view_if_needed(); await pg.screenshot(path=SHOT+'/u0-tab.png')
                await pg.set_input_files('#is-up','/tmp/liste.csv'); await pg.wait_for_selector('#auf'); ok('drawer names the event and proposes a name', 'Other Night' in await pg.inner_text('.drawer') and await pg.input_value('#auf [name=name]')=='Other Night listesi')
                await pg.click('#mf-pv'); await pg.wait_for_selector('#imp table'); ok('button counts new and matching people', '3 kişiyi kitleye yükle' in await pg.inner_text('#imp-go'), await pg.inner_text('#imp-go'))
                if SHOT: await pg.screenshot(path=SHOT+'/u1-drawer.png')
                await pg.click('#imp-go'); await pg.wait_for_selector('#is-aud option:checked >> text=bu etkinliğe özel',state='attached'); ok('uploaded list is selected in the send form', 'Other Night listesi' in await pg.inner_text('#is-aud option:checked'))
                ok('card says how many were uploaded', '3 kişi' in (await pg.inner_text('[data-own]')).replace('\n',' '), await pg.inner_text('[data-own]'))
                await pg.click('#isf button[type=submit]'); await pg.wait_for_selector('#is-out .astats'); t=(await pg.inner_text('#is-out')).replace('\n',' '); ok('plan for the uploaded list', '2 kişiye gidecek' in t and 'Elif Kaya' in t, t)
                if SHOT: await pg.locator('#inv-send').scroll_into_view_if_needed(); await pg.screenshot(path=SHOT+'/u2-plan.png')
                await pg.set_input_files('#is-up','/tmp/liste.csv'); await pg.wait_for_selector('#auf [name=into]'); await pg.select_option('#auf [name=into]',index=1); ok('adding to the earlier list hides the name', not await pg.is_visible('#auf [name=name]'))
                await pg.keyboard.press('Escape'); await pg.goto(B+'/hq?view=crm&tab=kitleler'); await pg.wait_for_selector('.aud'); t=await pg.inner_text('main'); ok('audiences screen marks the list and its event', 'Yüklenen liste · yalnızca “Other Night” için' in t, t[:400])
                if SHOT: await pg.screenshot(path=SHOT+'/u3-kitleler.png')
                ok('no browser errors', not errs, errs); await b.close()
        asyncio.run(ui())
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); print(open('/tmp/dev.err').read()[-1500:])
sys.exit(0 if all(R) else 1)
