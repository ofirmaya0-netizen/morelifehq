# KVKK: legal pages, consent records and their proof, opt-out links, data requests, export, erasure, İYS list (python3 tests/kvkk.py)
import sys, os, json, re, threading, http.server, urllib.request, urllib.parse, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
SENT=[]
class Mock(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['content-length']))); SENT.append(b)
        self.send_response(200); self.end_headers(); self.wfile.write(b'{"id":"m1"}')
    def log_message(self,*a): pass
m=http.server.ThreadingHTTPServer(('127.0.0.1',8993),Mock); threading.Thread(target=m.serve_forever,daemon=True).start()
os.environ.update(RESEND_API_KEY='re_test', EMAIL_FROM='More Life <rsvp@example.com>', EMAIL_API_URL='http://127.0.0.1:8993/emails')
from harness import *
srv=start()
def form(path, data):
    r=urllib.request.Request(B+path, data=urllib.parse.urlencode(data).encode(), method='POST', headers={'content-type':'application/x-www-form-urlencoded'})
    try: resp=urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r)
    except urllib.error.HTTPError as e: resp=e
    return resp.status, resp.read().decode()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    def contact(email):
        st,j,_=a.req('/api/hq/contacts?limit=200&q='+urllib.parse.quote(email)); hit=[c for c in j['contacts'] if c['email']==email]
        return hit[0] if hit else None
    def mails(to): return [x for x in SENT if x['to']==[to]]

    # ---------- the texts ----------
    for path,title in [('/kvkk','KVKK Aydınlatma Metni'),('/acik-riza','Ticari İleti ve Açık Rıza Metni'),('/cerez-politikasi','Çerez Politikası'),('/kvkk-basvuru','KVKK Başvuru Formu')]:
        st,h,_=anon.req(path,raw=True); ok(path+' has its own address, title and open section', st==200 and '<title>'+title+' — More Life</title>' in h and 'is-active" id="v-'+path[1:]+'"' in h, st)
    st,h,_=anon.req('/kvkk',raw=True)
    ok('notice names purposes, legal grounds, recipients, transfers abroad, retention and rights', all(x in h for x in ['m. 5/2-c','5/1','Netlify, Inc. (ABD)','Resend (ABD)','Bird','10 yıl','KVKK m. 11','30 gün','Kişisel Verileri Koruma Kurulu']))
    ok('consent text is separate from the notice and says how to withdraw', 'id="v-acik-riza"' in h and 'STOP' in h and 'önceden işaretli gelmez' in h)
    ok('home: every legal text linked in the footer', all('href="'+x+'"' in h for x in ['/kvkk','/acik-riza','/cerez-politikasi','/kvkk-basvuru','/gizlilik']))
    pages=[h, anon.req('/hq',raw=True)[1], anon.req('/tables',raw=True)[1], anon.req('/links',raw=True)[1]]
    ok('no page loads fonts from a font provider; fonts come from this site', all('fonts.googleapis' not in x and 'fonts.gstatic' not in x and '/css/fonts.css' in x for x in pages))
    st,css,_=anon.req('/css/fonts.css',raw=True); ok('font file list covers Turkish letters (latin-ext subset)', st==200 and 'latin-ext' in css and 'U+0100-02BA' in css)

    # ---------- RSVP: the notice box is required, the advertising box is separate and optional ----------
    st,j,_=a.req('/api/hq/events','POST',{'title':'İzin Gecesi','venue':'V','city':'Bodrum','date':'2027-07-01','visibility':'public'}); E1=j['event']; a.req('/api/hq/events/'+E1['id']+'/publish','POST',{})
    st,j,_=a.req('/api/hq/events','POST',{'title':'İkinci Gece','venue':'V','city':'Bodrum','date':'2027-07-08','visibility':'public'}); E2=j['event']; a.req('/api/hq/events/'+E2['id']+'/publish','POST',{})
    s1=a.req('/api/hq/events/'+E1['id'])[1]['event']['slug']; s2=a.req('/api/hq/events/'+E2['id'])[1]['event']['slug']
    st,pg,_=anon.req('/events/'+s1,raw=True); ok('RSVP form: a required notice box and an unticked optional advertising box', 'name="consent" type="checkbox" required' in pg and 'href="/kvkk"' in pg and 'name="marketing" type="checkbox">' in pg and 'href="/acik-riza"' in pg)
    st,j,_=anon.req('/api/public/rsvp','POST',{'slug':s1,'name':'Ada Yılmaz','email':'ada@x.com','consent':False}); ok('without the notice box: refused, saying why', st==400 and 'privacy notice' in j['error'], (st,j))
    n=len(SENT); st,j,_=anon.req('/api/public/rsvp','POST',{'slug':s1,'name':'Ada Yılmaz','email':'ada@x.com','phone':'+905321110001','consent':True}); ok('notice box only: request taken', st==200 and j['created'], j)
    c=contact('ada@x.com'); ok('no advertising box: no permission, no tag, no confirmation mail', c and not c.get('consent') and 'pazarlama-izni' not in c['tags'] and not mails('ada@x.com'), c)
    r=[x for x in a.req('/api/hq/rsvps/'+E1['id'])[1]['rsvps'] if x['email']=='ada@x.com'][0]; ok('request keeps which notice was shown and the box answer', r.get('notice')=='2026-12-17' and r.get('marketing') is False, r)
    st,j,_=anon.req('/api/public/rsvp','POST',{'slug':s1,'name':'Bora Kaya','email':'bora@x.com','phone':'+905321110002','consent':True,'marketing':True})
    b=contact('bora@x.com'); k=b.get('consent') or {}
    ok('advertising box: permission kept with channels, source, text version, tag', st==200 and k.get('marketing') is True and k.get('channels')==['email','whatsapp'] and k.get('source','').startswith('RSVP formu · İzin Gecesi') and k.get('version')=='2026-12-16' and 'pazarlama-izni' in b['tags'], b)
    mb=mails('bora@x.com'); cm=mb[-1] if mb else {}
    ok('permission confirmed to the person at once, with a way out (Regulation art. 7/3)', len(mb)==1 and 'iznin kaydedildi' in cm['subject'] and '/api/public/optout?c='+b['id'] in cm['text'] and k.get('confirm',{}).get('status')=='sent', (len(mb), k.get('confirm')))
    ok('the confirmation carries one-click unsubscribe headers', cm.get('headers',{}).get('List-Unsubscribe','').startswith('<http') and cm['headers'].get('List-Unsubscribe-Post')=='List-Unsubscribe=One-Click', cm.get('headers'))
    st,j,_=anon.req('/api/public/rsvp','POST',{'slug':s2,'name':'Bora Kaya','email':'bora@x.com','phone':'+905321110002','consent':True,'marketing':True}); b=contact('bora@x.com')
    ok('ticking again for the same channels: no second confirmation, the history grows', len(mails('bora@x.com'))==1 and len(b['consent']['log'])==2, b['consent'])

    # ---------- opt-out link ----------
    opt=re.search(r'(http://[^\s]+/api/public/optout\?c=\S+)', cm['text']).group(1); path=opt[len(B):]
    st,h,_=anon.req(path,raw=True); ok('opening the link only asks (mail scanners open links)', st==200 and 'Evet, izni geri al' in h and contact('bora@x.com')['consent']['marketing'] is True, st)
    ok('a forged link is refused', anon.req(path[:-4]+'abcd',raw=True)[0]==404 and anon.req('/api/public/optout?c='+b['id']+'&t=',raw=True)[0]==404)
    st,h=form(path,{'List-Unsubscribe':'One-Click'}); b=contact('bora@x.com')
    ok('one-click POST withdraws: permission off, never messaged, logged with its source', st==200 and 'İzin geri alındı' in h and b['consent']['marketing'] is False and 'mesaj-istemiyor' in b['tags'] and 'pazarlama-izni' not in b['tags'] and b['consent']['log'][-1]['source']=='E-postadaki çıkış bağlantısı', b)
    ok('opening it again says it is done', 'Zaten çıktın' in anon.req(path,raw=True)[1])
    st,j,_=a.req('/api/hq/events','POST',{'title':'Üçüncü Gece','venue':'V','city':'Bodrum','date':'2027-07-15','visibility':'public'}); E3=j['event']; a.req('/api/hq/events/'+E3['id']+'/publish','POST',{}); s3=a.req('/api/hq/events/'+E3['id'])[1]['event']['slug']
    anon.req('/api/public/rsvp','POST',{'slug':s3,'name':'Bora Kaya','email':'bora@x.com','phone':'+905321110002','consent':True,'marketing':True}); b=contact('bora@x.com')
    ok('a new tick on a form gives permission again (the person’s latest word), confirmed again', b['consent']['marketing'] is True and 'mesaj-istemiyor' not in b['tags'] and len(mails('bora@x.com'))==2, b['tags'])

    # ---------- the other forms ----------
    anon.req('/api/public/enquiries','POST',{'kind':'community','name':'Cem Su','email':'cem@x.com','city':'all','consent':True}); c=contact('cem@x.com')
    ok('community list: joining is the permission, for e-mail and for WhatsApp on the number given', c['consent']['marketing'] and c['consent']['channels']==['email','whatsapp'] and c['consent']['source']=='Community kaydı' and len(mails('cem@x.com'))==1, c.get('consent'))
    anon.req('/api/public/enquiries','POST',{'kind':'community','name':'Deniz Ay','email':'deniz@x.com','phone':'+905321110004','instagram':'deniz','city':'all','consent':True,'analyticsPath':'/links'}); d=contact('deniz@x.com')
    ok('link page with a phone: e-mail and WhatsApp', d['consent']['channels']==['email','whatsapp'] and d['consent']['source']=='Link sayfası (Instagram bio)', d.get('consent'))
    anon.req('/api/public/enquiries','POST',{'kind':'table','name':'Ece Tan','email':'ece@x.com','phone':'+905321110005','party':4,'area':'standard','eventId':E1['id'],'marketing':True})
    anon.req('/api/public/enquiries','POST',{'kind':'table','name':'Fatih Er','email':'fatih@x.com','phone':'+905321110006','party':2,'area':'standard','eventId':E1['id']})
    ok('table request: the optional box gives permission, leaving it empty gives none', contact('ece@x.com')['consent']['source'].startswith('Masa talebi formu') and not contact('fatih@x.com').get('consent'))
    T='/api/hq/tickets/'+E2['id']; free=a.req(T+'/types','POST',{'name':'Guest','price':0,'stock':5})[1]['type']['id']
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test'}); a.req(T+'/shop','PUT',{'enabled':True,'currency':'TRY'})
    st,j,_=anon.req('/api/public/checkout','POST',{'slug':s2,'items':[{'typeId':free,'qty':1}],'name':'Gül Ak','email':'gul@x.com','phone':'+905321110007','terms':True,'adult':True,'marketing':True}); g=contact('gul@x.com')
    ok('ticket checkout: the optional box is kept as a record (not just a tag)', st==200 and g and g['consent']['source']=='Bilet satın alma formu' and g['consent']['channels']==['email','whatsapp'] and 'bilet' in g['tags'] and 'pazarlama-izni' in g['tags'], (st,j,g))

    # ---------- HQ: setting a permission by hand ----------
    h_=a.req('/api/hq/contacts','POST',{'name':'Hasan Er','email':'hasan@x.com'})[1]['contact']; P='/api/hq/contacts/'+h_['id']+'/consent'
    ok('a yes needs a note saying how it was obtained', a.req(P,'POST',{'state':'yes','channels':['email'],'note':''})[0]==400)
    ok('WhatsApp permission needs a stored phone', a.req(P,'POST',{'state':'yes','channels':['whatsapp'],'note':'Kapıda imzalı form'})[0]==400)
    st,j,_=a.req(P,'POST',{'state':'yes','channels':['email'],'note':'Kapıda imzalı form, 12 Aralık'}); hc=j['contact']
    ok('set by hand: source, who, note kept; no confirmation mail for a hand entry', st==200 and hc['consent']['source']=='HQ (elle)' and hc['consent']['log'][-1]['note'].startswith('Kapıda') and hc['consent']['log'][-1].get('by') and not mails('hasan@x.com'), j)
    a.req('/api/hq/contacts/'+h_['id'],'PUT',{'name':'Hasan Er','email':'hasan@x.com','tags':'vip'}); ok('editing tags cannot drop the permission tag: the record decides', 'pazarlama-izni' in contact('hasan@x.com')['tags'] and 'vip' in contact('hasan@x.com')['tags'])
    st,j,_=a.req(P,'POST',{'state':'no','note':'Telefonda vazgeçti'}); ok('withdrawn by hand: never messaged', st==200 and 'mesaj-istemiyor' in j['contact']['tags'] and j['consent']['state']=='no', j)
    st,j,_=a.req('/api/hq/audit'); acts=[x['action'] for x in j['entries']]; ok('both changes are in the record of actions', 'Pazarlama iznini kaydetti' in acts and 'Pazarlama iznini geri çekti' in acts, acts[:6])

    # ---------- invitations: people without permission are counted (warning), never silently skipped ----------
    ids=[contact(x)['id'] for x in ['ada@x.com','cem@x.com','fatih@x.com']]; IS='/api/hq/events/'+E3['id']+'/invite-send'
    st,j,_=a.req(IS,'POST',{'contactIds':ids,'channels':{'mail':True},'dryRun':True})
    ok('dry run counts who has no permission for the channel, and still plans to send to them', st==200 and j['plan']['noConsent']==2 and j['plan']['people']==3 and sorted(j['noConsentSample'])==['Ada Yılmaz','Fatih Er'], j)
    n=len(SENT); st,j,_=a.req(IS,'POST',{'contactIds':[ids[1]],'channels':{'mail':True}}); im=SENT[-1] if len(SENT)>n else {}
    ok('invitation e-mail carries the person’s own opt-out link and one-click headers', st==200 and j['sent']['mail']==1 and '/api/public/optout?c='+ids[1] in im.get('html','') and im.get('headers',{}).get('List-Unsubscribe-Post')=='List-Unsubscribe=One-Click' and '/kvkk' in im.get('text',''), (st,j))

    # ---------- KVKK applications ----------
    KV={'kind':'kvkk','name':'İpek Su','email':'ipek@x.com','idNo':'12345678901','address':'Moda Cd. 1, Kadıköy','request':'copy','message':'Hakkımda ne var?'}
    st,j,_=anon.req('/api/public/enquiries','POST',{**KV,'idNo':''}); ok('application needs the ID number (Communiqué art. 5), message in Turkish', st==400 and 'kimlik' in j['error'], j)
    ok('application needs a request type', anon.req('/api/public/enquiries','POST',{**KV,'request':'x'})[0]==400)
    n=len(SENT); st,j,_=anon.req('/api/public/enquiries','POST',KV); due=j.get('dueAt','')
    ok('application taken, answer due in 30 days', st==200 and abs((datetime.datetime.fromisoformat(due.replace('Z','+00:00'))-datetime.datetime.now(datetime.timezone.utc)).days-30)<=1, j)
    q=[x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['kind']=='kvkk'][0]
    ok('in Talepler as a KVKK application with the request, ID and address', q['kindLabel']=='KVKK başvurusu' and q['requestLabel']=='Verilerimin bir kopyası' and q['idNo']=='12345678901' and q['address'].startswith('Moda') and not q.get('contactId'), q)
    ok('a data request never creates a CRM person', contact('ipek@x.com') is None)
    nm=[x for x in SENT[n:] if x['to']==['admin@example.com']]; ok('team notified with the deadline, without the ID number', nm and '30 gün' in nm[-1]['text'] and '12345678901' not in nm[-1]['text'] and '12345678901' not in nm[-1]['html'], nm[-1]['text'] if nm else '')
    anon.req('/api/public/enquiries','POST',{**KV,'name':'Ada Yılmaz','email':'ada@x.com','request':'erase'}); q2=[x for x in a.req('/api/hq/enquiries')[1]['enquiries'] if x['kind']=='kvkk' and x['email']=='ada@x.com'][0]
    ok('an application from a known person is tied to their card', q2.get('contactId')==contact('ada@x.com')['id'], q2)
    st,j,_=a.req('/api/hq/team','POST',{'name':'İzleyici','email':'viewer@x.com','role':'viewer'}); tok=j['setupUrl'].split('kur=')[1]; v=C(); v.req('/api/hq/setup','POST',{'t':tok,'password':'uzun-bir-sifre-viewer'})
    vq=[x for x in v.req('/api/hq/enquiries')[1]['enquiries'] if x['kind']=='kvkk']; ok('a read-only member sees the ID number masked', vq and all(x['idNo'].startswith('•') and '12345678' not in x['idNo'] for x in vq), [x['idNo'] for x in vq])
    ok('a read-only member cannot erase anyone', v.req('/api/hq/contacts/'+contact('ada@x.com')['id']+'/erase','POST',{'confirm':'Ada Yılmaz'})[0]==403)

    # ---------- a person's data: export ----------
    bora=contact('bora@x.com'); st,txt,hd=a.req('/api/hq/contacts/'+bora['id']+'/kvkk',raw=True); x=json.loads(txt)
    ok('export: one JSON file with the person, permission history, requests and recipients', st==200 and 'attachment' in hd.get('content-disposition','') and x['person']['email']=='bora@x.com' and x['marketingPermission']['state']=='given' and len(x['marketingPermission']['history'])==4 and len(x['eventRequests'])==3 and x['recipients'], {k:(len(v) if isinstance(v,list) else v) for k,v in x.items() if k!='person'})
    ok('reading a person out is in the record of actions', any(e['action']=='KVKK veri dökümünü indirdi' and e['target']=='Bora Kaya' for e in a.req('/api/hq/audit')[1]['entries']))

    # ---------- erasure ----------
    st,j,_=a.req('/api/hq/backups','POST',{}); bk=j['backup']
    E='/api/hq/contacts/'+bora['id']+'/erase'
    ok('erasure needs the name typed again', a.req(E,'POST',{'confirm':'bora'})[0]==400)
    st,j,_=a.req(E,'POST',{'confirm':'bora kaya'}); ok('erased: requests anonymised, nothing named in the reply', st==200 and j['erased'] and j['done']['rsvps']==3 and 'Bora' not in json.dumps(j), j)
    ok('the CRM card is gone', a.req('/api/hq/contacts/'+bora['id'])[0]==404 and contact('bora@x.com') is None)
    rs=[r for E_ in (E1,E2,E3) for r in a.req('/api/hq/rsvps/'+E_['id'])[1]['rsvps'] if r.get('erasedAt')]
    ok('their requests stay as anonymous numbers', len(rs)==3 and all(r['name']=='Silinmiş kişi' and r['email']=='' and r['phone']=='' for r in rs), rs[:1])
    st,j,_=anon.req('/api/public/rsvp','POST',{'slug':s1,'name':'Bora Kaya','email':'bora@x.com','consent':True}); ok('the address is free again: the same person can ask anew', st==200 and j['created'], j)
    au=a.req('/api/hq/audit')[1]['entries']; ok('record of actions no longer names them; the erasure line names nobody', not any('Bora Kaya' in (e['target']+e['detail']) for e in au) and any(e['action']=='KVKK: kişinin verilerini sildi' and e['target'].startswith('Kişi #') for e in au), [e['action']+' · '+e['target'] for e in au[:5]])
    g=contact('gul@x.com'); st,j,_=a.req('/api/hq/contacts/'+g['id']+'/erase','POST',{'confirm':'Gül Ak'}); ok('sales records are kept by law and the reply says so', st==200 and j['kept']['orders']==1, j)
    # a backup taken before the erasure is restored: the person is erased again
    for step in [{'step':'begin','confirm':'GERİ YÜKLE'}]: a.req('/api/hq/backups/'+bk['id']+'/restore','POST',step)
    nxt=0
    while nxt is not None: nxt=a.req('/api/hq/backups/'+bk['id']+'/restore','POST',{'step':'write','from':nxt})[1]['next']
    left=1
    while left: left=a.req('/api/hq/backups/'+bk['id']+'/restore','POST',{'step':'prune'})[1]['left']
    st,j,_=a.req('/api/hq/backups/'+bk['id']+'/restore','POST',{'step':'finish'})
    ok('restoring an older backup erases them again (both people erased since that backup)', j.get('ok') and j.get('reErased')==2 and a.req('/api/hq/contacts/'+bora['id'])[0]==404 and contact('bora@x.com') is None and contact('gul@x.com') is None, j)

    # ---------- İYS list ----------
    st,t,hd=a.req('/api/hq/contacts/consents.csv',raw=True); rows=[l.split(',') for l in t.replace('﻿','').strip().split('\r\n')]
    ok('İYS list: header, one row per address and channel', rows[0][:6]==['ALICI','TÜR','KAYNAK','DURUM','İZİN TARİHİ','ALICI TİPİ'], rows[0])
    has=lambda *v: any(r[:len(v)]==list(v) for r in rows)
    ok('İYS list: e-mail and WhatsApp permissions, withdrawals as RET, hand entries marked', has('cem@x.com','EPOSTA','HS_WEB','ONAY') and has('deniz@x.com','EPOSTA','HS_WEB','ONAY') and has('+905321110004','MESAJ','HS_WEB','ONAY') and has('hasan@x.com','EPOSTA','HS_FIZIKSEL_ORTAM','RET') and not any(r[0]=='bora@x.com' for r in rows), [r[:4] for r in rows[1:]])
    ok('İYS list: dates as İYS writes them', all(re.match(r'\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$', r[4]) for r in rows[1:]), [r[4] for r in rows[1:3]])

    # ---------- abuse limits keep no network address ----------
    keys=[urllib.parse.unquote(f) for f in os.listdir(ROOT+'/.data') if urllib.parse.unquote(f).startswith('rate/')]
    ok('abuse-limit records are named by a daily keyed hash, never by the address or its plain hash', keys and all(re.match(r'^rate/\d{4}-\d{2}-\d{2}/[A-Za-z0-9_-]{32}$', k) for k in keys), keys[:3])
finally:
    srv.terminate(); m.shutdown()
print('\n%d/%d passed' % (sum(R), len(R)))
sys.exit(0 if all(R) else 1)
