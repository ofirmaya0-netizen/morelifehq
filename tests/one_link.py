# One link for everybody: the invitation first asks "standing or a table"; a table asked for through it belongs to that
# invitation's event and is traced like a place request (python3 tests/one_link.py).
import sys, os, json, re, threading, http.server
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
WA=[]; MAIL=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def _out(self,code,obj): self.send_response(code); self.end_headers(); self.wfile.write(json.dumps(obj).encode())
    def do_GET(self): self._out(200,{'results':[{'id':'ch-wa','platformId':'whatsapp','name':'WhatsApp','status':'active'}]})
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['content-length'])))
        (MAIL if self.path=='/emails' else WA).append(b); self._out(202,{'id':'x1','status':'accepted'})
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8996),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(BIRD_ACCESS_KEY='bk', BIRD_WORKSPACE_ID='ws1', BIRD_API_URL='http://127.0.0.1:8996', RESEND_API_KEY='re', EMAIL_FROM='rsvp@example.com', EMAIL_API_URL='http://127.0.0.1:8996/emails')
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    for n,e,p in [('Ada Yılmaz','ada@x.com','05321110001'),('Bora Kaya','bora@x.com','05321110002'),('Cem Demir','cem@x.com','05321110003')]: a.req('/api/hq/contacts','POST',{'name':n,'email':e,'phone':p,'tags':'ff'})
    aid=a.req('/api/hq/audiences','POST',{'name':'FF','rules':{'tags':['ff']}})[1]['audience']['id']
    ev=a.req('/api/hq/events','POST',{'title':'One Link Night','venue':'ALICE Club','city':'Istanbul','date':'2027-12-20','time':'22:00','visibility':'private'})[1]['event']; eid=ev['id']
    other=a.req('/api/hq/events','POST',{'title':'Other Night','venue':'V','city':'Istanbul','date':'2027-12-21','time':'22:00','visibility':'private'})[1]['event']; a.req('/api/hq/events/'+other['id']+'/publish','POST',{})
    ok('the choice is on for a new event', ev['invite']['tableChoice'] is True, ev['invite'])
    tok=a.req('/api/hq/events/'+eid+'/publish','POST',{})[1]['event']['inviteToken']; E='/api/hq/events/'+eid
    a.req('/api/hq/whatsapp/settings','PUT',{'invite':{'projectId':'aaaa1111','version':'bbbb2222'}})

    st,h,_=anon.req('/invite?t='+tok,raw=True)
    ok('the invitation asks standing or a table, and still carries the request form', st==200 and 'id="g-way"' in h and 'data-way="standing"' in h and 'id="g-form"' in h and 'id="g-way-back"' in h, st)
    ok('the table way goes to this event’s table page with the invitation key', ('href="/tables?e='+eid+'&amp;t='+tok+'"') in h, re.findall(r'href="/tables[^"]*"',h))
    a.req(E,'PUT',{'invite':{'tableChoice':False}}); st,h,_=anon.req('/invite?t='+tok,raw=True)
    ok('switched off in HQ: the form alone, as before', st==200 and 'id="g-way"' not in h and '/tables?e=' not in h and 'id="g-form"' in h)
    j=a.req(E,'PUT',{'invite':{'tableChoice':True}})[1]; ok('switched back on', j['event']['invite']['tableChoice'] is True)

    # personal links
    st,j,_=a.req(E+'/invite-send','POST',{'audienceId':aid,'channels':{'mail':True}}); ok('invitations sent', st==200 and j['sent']['mail']==3, j)
    mk={x['to'][0]:re.search(r'/invite\?t=([A-Za-z0-9_-]+)', x['html']).group(1) for x in MAIL}
    ask=lambda name,email,t,table='',eventId='',phone='+90 532 111 00 01': anon.req('/api/public/enquiries','POST',{'kind':'table','name':name,'email':email,'phone':phone,'party':6,'area':'either','tableId':table,'eventId':eventId,'t':t},headers={'x-test-ip':email})
    enq=lambda: {x['email']:x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['kind']=='table'}
    h=anon.req('/invite?t='+mk['ada@x.com'],raw=True)[1]; ok('a personal link offers the table way with its own key', ('/tables?e='+eid+'&amp;t='+mk['ada@x.com']) in h)

    st,j,_=ask('Ada Yılmaz','ada@x.com',mk['ada@x.com'],'table-3'); q=enq().get('ada@x.com',{})
    ok('own link, own details: a table request of that event, marked personal, table on hold', st==200 and q.get('eventId')==eid and q.get('eventTitle')=='One Link Night' and q.get('personal') is True and q.get('pickLabel') and q.get('via')=='invite', (st,j,q))
    st,j,_=ask('Zeynep Friend','zeynep@x.com',mk['bora@x.com'],phone='+90 532 999 00 09'); q=enq().get('zeynep@x.com',{})
    ok('somebody else on Bora’s link: passed on by Bora', st==200 and q.get('via')=='forward' and q.get('forwardedByName')=='Bora Kaya' and q.get('eventId')==eid, q)
    st,j,_=ask('Shared Guest','shared@x.com',tok,eventId=other['id'],phone='+90 532 999 00 10'); q=enq().get('shared@x.com',{})
    ok('the shared link: the invitation decides the event, whatever the form says', st==200 and q.get('eventId')==eid and q.get('via')=='invite' and not q.get('personal'), q)
    st,j,_=ask('No Key','nokey@x.com','not-a-key',eventId=other['id'],phone='+90 532 999 00 11'); q=enq().get('nokey@x.com',{})
    ok('an unknown key changes nothing: a plain table request', st==200 and q.get('eventId')==other['id'] and not q.get('via'), q)

    t=a.req(E+'/invite-tracking')[1]; rows={r['name']:r for r in t['rows']}
    ok('tracking: Ada answered with a table', rows['Ada Yılmaz']['own'] and rows['Ada Yılmaz']['own'].get('table') is True and t['totals']['applied']==1, rows.get('Ada Yılmaz'))
    ok('tracking: Bora passed it on to a table request', [f['name'] for f in rows['Bora Kaya']['forwarded']]==['Zeynep Friend'] and rows['Bora Kaya']['forwarded'][0].get('table') is True and t['totals']['forwarded']==1, rows.get('Bora Kaya'))
    st,j,_=a.req(E+'/invite-send','POST',{'audienceId':aid,'channels':{'wa':True},'dryRun':True}); ok('who asked for a table is not invited again', j['plan']['skip']['applied']==1 and j['plan']['wa']==2, j)

    # standing still works through the same link
    st,j,_=anon.req('/api/public/rsvp','POST',{'t':mk['cem@x.com'],'name':'Cem Demir','email':'cem@x.com','phone':'+905321110003','consent':True}); ok('standing: the place request as before', st==200 and j['created'] is True, j)
    st,h,_=anon.req('/tables.html',raw=True); ok('the table page sends the invitation key and offers the way back', st==200 and 't: inv' in h and 'id="back"' in h, st)
    st,h,_=a.req('/hq',raw=True); ok('HQ carries the setting and the labels', 'tableChoice' in h and 'Geldiği link' in h)
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); sys.exit(0 if all(R) else 1)
