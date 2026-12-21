# Community welcome: whoever joins the community list gets one WhatsApp welcome, once, when their permission covers
# WhatsApp and the template is set. Against a local stand-in for Bird (python3 tests/community_welcome.py).
import sys, os, json, threading, http.server, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
SENT=[]; FAIL={'on':False}
class Mock(http.server.BaseHTTPRequestHandler):
    def _out(self,code,obj): self.send_response(code); self.end_headers(); self.wfile.write(json.dumps(obj).encode())
    def do_GET(self): self._out(200,{'results':[{'id':'ch-wa','platformId':'whatsapp','name':'WhatsApp: +44','status':'active'}]})
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['content-length'])))
        if FAIL['on']: return self._out(422,{'message':'template not approved'})
        SENT.append((self.path,b)); self._out(202,{'id':'msg'+str(len(SENT)),'status':'accepted'})
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8996),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(BIRD_ACCESS_KEY='bk_test', BIRD_WORKSPACE_ID='ws1', BIRD_API_URL='http://127.0.0.1:8996')
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    def contact(email):
        st,j,_=a.req('/api/hq/contacts?limit=200&q='+urllib.parse.quote(email)); hit=[c for c in j['contacts'] if c['email']==email]
        return a.req('/api/hq/contacts/'+hit[0]['id'])[1]['contact'] if hit else None
    N=[0]
    def ip(): N[0]+=1; return {'x-test-ip':'10.0.0.'+str(N[0])}  # each form from its own address: the form limit is not what is tested
    def join(first,last,email,phone,**kw):
        return anon.req('/api/public/enquiries','POST',dict({'kind':'community','firstName':first,'lastName':last,'email':email,'phone':phone,'birthDate':'1990-06-15','gender':'female','city':'all','consent':True},**kw),ip())
    st,j,_=a.req('/api/hq/whatsapp'); ok('settings carry the welcome template, empty at first', j['settings']['welcome']=={'projectId':'','version':'','locale':'en'}, j['settings'].get('welcome'))
    st,_,_=join('Ada','Kaya','ada@x.com','+905321110001'); c=contact('ada@x.com')
    ok('no template set: the sign-up works and nothing is sent', st==200 and len(SENT)==0 and 'welcomeWa' not in c, (st,c))
    ok('the number given on the form goes with the permission', c['consent']['channels']==['email','whatsapp'], c.get('consent'))
    st,j,_=a.req('/api/hq/whatsapp/settings','PUT',{'welcome':{'projectId':'007a8e0f-dc3e-487a-bd93-3fa16181e1ae','version':'4a5df047-faf3-4e08-b818-fcfe916ff767'}})
    ok('template saved; the others untouched', st==200 and a.req('/api/hq/whatsapp')[1]['settings']['welcome']['projectId'].startswith('007a8e0f') and a.req('/api/hq/whatsapp')[1]['settings']['bottles']['projectId']=='', st)
    st,_,_=join('Yeşim','Aksoy','yesim@x.com','0532 111 00 02'); c=contact('yesim@x.com')
    p,b=SENT[-1] if SENT else ('',{})
    ok('joining sends the welcome from the main line: number in +90 form, template ids, first name', st==200 and len(SENT)==1 and p=='/workspaces/ws1/channels/ch-wa/messages' and b['receiver']['contacts'][0]['identifierValue']=='+905321110002' and b['template']['projectId'].startswith('007a8e0f') and b['template']['version'].startswith('4a5df047') and b['template']['parameters']==[{'type':'string','key':'name','value':'Yeşim'}], (st,SENT))
    ok('the card keeps that it was sent', c['welcomeWa']['status']=='sent' and c['welcomeWa']['id']=='msg1', c.get('welcomeWa'))
    join('Yeşim','Aksoy','yesim@x.com','0532 111 00 02'); ok('joining again: no second welcome', len(SENT)==1, len(SENT))
    join('Ada','Kaya','ada@x.com','+905321110001'); ok('someone who joined before the template was set gets it when they join again', len(SENT)==2 and SENT[-1][1]['receiver']['contacts'][0]['identifierValue']=='+905321110001', len(SENT))
    join('Bio','Guest','bio@x.com','+905321110003',analyticsPath='/links',instagram='bio'); ok('the link page counts too', len(SENT)==3 and SENT[-1][1]['template']['parameters'][0]['value']=='Bio', len(SENT))
    # a card that already has another number: the permission stays e-mail only, so no WhatsApp goes
    anon.req('/api/public/enquiries','POST',{'kind':'contact','name':'Cem Su','email':'cem@x.com','message':'hello'},ip())
    cid=contact('cem@x.com')['id']; stored('contacts/'+cid, lambda c: c.update(phone='+905329999999'))
    join('Cem','Su','cem@x.com','+905321110004'); c=contact('cem@x.com')
    ok('permission not covering WhatsApp: nothing is sent', len(SENT)==3 and c['consent']['channels']==['email'] and 'welcomeWa' not in c, (len(SENT),c.get('consent')))
    anon.req('/api/public/enquiries','POST',{'kind':'contact','name':'Lara','email':'lara@x.com','message':'hi'},ip()); ok('other forms send no welcome', len(SENT)==3, len(SENT))
    FAIL['on']=True; st,_,_=join('Efe','Tan','efe@x.com','+905321110005'); c=contact('efe@x.com')
    ok('Bird refusing the message never fails the sign-up; the card says it failed', st==200 and c['welcomeWa']['status']=='failed' and 'template not approved' in c['welcomeWa']['error'], (st,c.get('welcomeWa')))
    FAIL['on']=False; join('Efe','Tan','efe@x.com','+905321110005'); ok('a failed welcome goes on the next sign-up', len(SENT)==4 and contact('efe@x.com')['welcomeWa']['status']=='sent', len(SENT))
    st,h,_=a.req('/hq',raw=True); ok('HQ settings screen lists the template', 'Community karşılama' in h and 'welcomeProject' in h, st)
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); sys.exit(0 if all(R) else 1)
