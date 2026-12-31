# Announcement to approved guests by WhatsApp, with any approved template (python3 tests/notice.py).
import sys, os, json, threading, http.server
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
WA=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def _out(self,code,obj): self.send_response(code); self.end_headers(); self.wfile.write(json.dumps(obj).encode())
    def do_GET(self): self._out(200,{'results':[{'id':'ch-wa','platformId':'whatsapp','name':'WhatsApp: +44','status':'active'}]})
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['content-length']))); WA.append(b); self._out(202,{'id':'n%d'%len(WA),'status':'accepted'})
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8991),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(BIRD_ACCESS_KEY='bk', BIRD_WORKSPACE_ID='ws1', BIRD_API_URL='http://127.0.0.1:8991')
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    st,j,_=a.req('/api/hq/events','POST',{'title':'Notice Night','venue':'V','city':'Istanbul','date':'2027-06-16','time':'23:00','visibility':'private'}); ev=j['event']; st,j,_=a.req('/api/hq/events/'+ev['id']+'/publish','POST',{}); tok=j['event']['inviteToken']
    anon.req('/api/public/rsvp','POST',{'t':tok,'name':'Ayşe Yılmaz','email':'ayse@example.com','phone':'0532 111 22 33','consent':True}); anon.req('/api/public/rsvp','POST',{'t':tok,'name':'Wait Ing','email':'w@example.com','phone':'0532 111 22 44','consent':True})
    st,j,_=a.req('/api/hq/rsvps/'+ev['id']); r1=[r for r in j['rsvps'] if r['email']=='ayse@example.com'][0]; r2=[r for r in j['rsvps'] if r['email']=='w@example.com'][0]
    base='/api/hq/rsvps/'+ev['id']+'/'; P='29ee5dc5-0998-40d9-95cd-d4269573e8bd'; V='bed694a2-71a4-4f71-b020-2dd20a80c84f'; body={'projectId':P.upper(),'version':V}
    st,_,_=anon.req(base+r1['id']+'/send-notice','POST',body); ok('anon cannot send an announcement', st==401, st)
    st,j,_=a.req(base+r1['id']+'/send-notice','POST',body); ok('pending guest: refused', st==400 and not WA, (st,j))
    a.req(base+r1['id']+'/decision','POST',{'decision':'approved'}); n=len(WA)
    st,j,_=a.req(base+r1['id']+'/send-notice','POST',{'projectId':'x','version':V}); ok('ids are required', st==400 and len(WA)==n, (st,j))
    st,j,_=a.req(base+r1['id']+'/send-notice','POST',body); b=WA[-1]
    ok('announcement: the given template, +90 number, no variables', st==200 and len(WA)==n+1 and b['template']['projectId']==P and b['template']['version']==V and b['template']['parameters']==[] and b['receiver']['contacts'][0]['identifierValue']=='+905321112233', (st,b))
    ok('kept on the guest under the template', j['rsvp']['notices'][P]['status']=='sent' and j['rsvp']['notices'][P]['version']==V, j['rsvp'].get('notices'))
    ok('pass record untouched', j['rsvp'].get('wa')==[r for r in a.req('/api/hq/rsvps/'+ev['id'])[1]['rsvps'] if r['id']==r1['id']][0].get('wa'))
    st,j,_=a.req(base+r1['id']+'/send-notice','POST',dict(body,vars=True)); prm={x['key']:x['value'] for x in WA[-1]['template']['parameters']}; ok('with vars: name and event', st==200 and prm=={'name':'Ayşe','event':'Notice Night'}, prm)
    st,j,_=a.req(base+r1['id']+'/send-notice','POST',dict(body,vars='name')); prm={x['key']:x['value'] for x in WA[-1]['template']['parameters']}; ok('vars name: only the first name', st==200 and prm=={'name':'Ayşe'}, prm)
    st,j,_=a.req(base+r2['id']+'/send-notice','POST',body); ok('not approved: nothing goes', st==400 and len(WA)==n+3, st)
    st,j,_=a.req('/api/hq/rsvps/'+ev['id']); ok('list carries the notice', [r for r in j['rsvps'] if r['id']==r1['id']][0]['notices'][P]['status']=='sent')
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        br=p.chromium.launch(**({'executable_path':'/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {})); pg=br.new_page()
        k,v=a.cookie.split('=',1); pg.context.add_cookies([{'name':k,'value':v,'url':B}])
        for named in (True, False):
            n=len(WA); pg.goto(B+'/hq?view=rsvp&event='+ev['id']); pg.wait_for_selector('#ap-notice-all'); pg.click('#ap-notice-all'); pg.fill('#m-in',P+' '+V); pg.uncheck('#m-chk')
            if named: pg.check('#m-name')
            pg.click('.modal footer button:has-text("gönder")'); pg.wait_for_selector('text=kişiye gönderilsin mi'); pg.click('.modal footer button:has-text("Gönder")')
            for _ in range(40):
                if len(WA)>n: break
                pg.wait_for_timeout(100)
            prm=[(x['key'],x['value']) for x in WA[-1]['template']['parameters']]; ok('dialog: '+('name box ticked, first name goes' if named else 'name box empty, no variables'), len(WA)==n+1 and prm==([('name','Ayşe')] if named else []), prm)
        br.close()
    st,h,_=a.req('/hq',raw=True); ok('HQ bundle carries the announcement controls', 'ap-notice-all' in h and 'send-notice' in h and 'Onaylılara duyuru gönder' in h)
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); sys.exit(0 if all(R) else 1)
