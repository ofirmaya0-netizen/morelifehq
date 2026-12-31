# The member card in Apple Wallet: certificate in HQ, the signed file, its button (python3 tests/clubwallet.py)
import sys, os, io, datetime, zipfile, tempfile, http.server
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cryptography import x509
from cryptography.x509.oid import NameOID as N
from cryptography.hazmat.primitives import hashes, serialization as ser
from cryptography.hazmat.primitives.asymmetric import rsa
from harness import *
# a stand-in for Apple: one authority that signs our request, and its certificate where Apple keeps it
now=datetime.datetime.now(datetime.timezone.utc); day=datetime.timedelta(days=1); caKey=rsa.generate_private_key(65537,2048)
nm=lambda **k: x509.Name([x509.NameAttribute(getattr(N,a),v) for a,v in k.items()])
caName=nm(COMMON_NAME='Apple Worldwide Developer Relations Certification Authority',ORGANIZATIONAL_UNIT_NAME='G4',ORGANIZATION_NAME='Apple Inc.',COUNTRY_NAME='US')
def cert(name,pub,key=caKey,days=365,ca=False): return x509.CertificateBuilder().subject_name(name).issuer_name(caName).public_key(pub).serial_number(x509.random_serial_number()).not_valid_before(now-400*day).not_valid_after(now+days*day).add_extension(x509.BasicConstraints(ca,None),True).sign(key,hashes.SHA256())
DER=lambda c: c.public_bytes(ser.Encoding.DER); ca=cert(caName,caKey.public_key(),ca=True); asked=[]
class A(http.server.BaseHTTPRequestHandler):
    def do_GET(s): asked.append(s.path); s.send_response(200); s.end_headers(); s.wfile.write(DER(ca))
    def log_message(s,*a): pass
web=http.server.HTTPServer(('127.0.0.1',8977),A); threading.Thread(target=web.serve_forever,daemon=True).start(); os.environ['APPLE_CA_URL']='http://127.0.0.1:8977'
srv=start()
try:
    a=C(); g=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    a.req('/api/hq/club/settings','PUT',{'enabled':True,'open':True,'name':'More Life Club','founding':1,'terms':'','prices':{'u25':{'m3':4500,'m12':15000},'std':{'m3':6000,'m12':20000}},'entries':{'m3':2,'m12':6},'desk':{'on':True,'name':'The Keys'}})
    add=lambda f,plan: a.req('/api/hq/club/members','POST',{'firstName':f,'lastName':'Üye','email':f.lower()+'@x.com','phone':'+9053211122'+str(len(f))+'1','birthDate':'1990-01-01','gender':'female','plan':plan})
    r1=add('Ofir','life'); r2=add('Deniz','m12'); who=lambda e: next(m for m in a.req('/api/hq/club')[1]['members'] if m['email']==e); t1=who('ofir@x.com')['url'].split('=')[1]; t2=who('deniz@x.com')['url'].split('=')[1]
    me=lambda t: g.req('/api/public/club/me?t='+t)[1]
    def pk(t,lang='tr'):
        r=urllib.request.urlopen(B+'/api/public/club/wallet?t='+t+'&lang='+lang); return r.headers,r.read()
    W=lambda p,d=None: a.req('/api/hq/club/wallet'+p,'POST' if d is not None else 'GET',d); up=lambda c: W('/certificate',{'file':base64.b64encode(DER(c)).decode()})
    ok('no certificate: no button and no file', me(t1)['wallet'] is False and g.req('/api/public/club/wallet?t='+t1)[0]==404)
    ok('strangers cannot reach the certificate', C().req('/api/hq/club/wallet')[0]==401)
    ok('a certificate before a request is refused', up(ca)[0]==409)
    q=W('/request',{}); csr=x509.load_pem_x509_csr(q[1]['file'].encode()); ok('the request is a sound one', q[0]==200 and csr.is_signature_valid and csr.public_key().key_size==2048)
    ok('asked again: the same key', x509.load_pem_x509_csr(W('/request',{})[1]['file'].encode()).public_key()==csr.public_key())
    raw=open(os.path.join(ROOT,'.data','config%2Fwallet')).read(); ok('the key is sealed and HQ never sees it', 'PRIVATE' not in raw and 'key' not in W('')[1] and 'PRIVATE' not in json.dumps(q[1]))
    subj=nm(USER_ID='pass.events.morelife.club',COMMON_NAME='Pass Type ID: pass.events.morelife.club',ORGANIZATIONAL_UNIT_NAME='8Q744H7B55',ORGANIZATION_NAME='Ofir',COUNTRY_NAME='US')
    ok('nonsense is refused', W('/certificate',{'file':'aGVsbG8='})[0]==400)
    ok('a certificate for another key is refused', up(cert(subj,caKey.public_key()))[0]==400)
    ok('another kind of certificate is refused', up(cert(nm(COMMON_NAME='Apple Development'),csr.public_key()))[0]==400)
    ok('an old one is refused', up(cert(subj,csr.public_key(),days=-1))[0]==400)
    ok('one not signed by Apple is refused', up(cert(subj,csr.public_key(),key=rsa.generate_private_key(65537,2048)))[0]==400)
    mine=cert(subj,csr.public_key()); r=up(mine); ok('the right one opens it', r[0]==200 and r[1]['ready'] and r[1]['passType']=='pass.events.morelife.club' and asked[-1]=='/AppleWWDRCAG4.cer', r)
    ok('the button is there', me(t1)['wallet'] is True)
    h,b=pk(t1); z=zipfile.ZipFile(io.BytesIO(b)); F={n:z.read(n) for n in z.namelist()}; p=json.loads(F['pass.json']); man=json.loads(F['manifest.json'])
    ok('it is a Wallet file', h['content-type']=='application/vnd.apple.pkpass' and z.testzip() is None and h['cache-control']=='no-store')
    ok('the manifest names every file', set(man)==set(F)-{'manifest.json','signature'} and all(hashlib.sha1(F[n]).hexdigest()==man[n] for n in man))
    d=tempfile.mkdtemp(); w=lambda n,x: open(os.path.join(d,n),'wb').write(x); w('m',F['manifest.json']); w('s',F['signature']); w('ca.pem',ca.public_bytes(ser.Encoding.PEM))
    v=lambda m: subprocess.run(['openssl','cms','-verify','-binary','-inform','DER','-in',d+'/s','-content',d+'/'+m,'-CAfile',d+'/ca.pem','-purpose','any','-out','/dev/null'],capture_output=True,text=True)
    r=v('m'); ok('openssl accepts the signature', r.returncode==0, r.stderr); w('x',F['manifest.json']+b' '); ok('and not on a changed manifest', v('x').returncode!=0)
    n=subprocess.run(['openssl','pkcs7','-inform','DER','-in',d+'/s','-print_certs','-noout'],capture_output=True,text=True).stdout; ok('Apple\'s own certificate travels along', n.count('subject')==2, n)
    ok('it matches the certificate', (p['passTypeIdentifier'],p['teamIdentifier'])==('pass.events.morelife.club','8Q744H7B55'))
    ok('the code is the card of the member page', p['barcodes'][0]['message']==B+'/pass?t='+me(t1)['card'], p['barcodes']); r=a.req('/api/hq/checkin','POST',{'token':p['barcodes'][0]['message'].split('=')[1]}); ok('the door knows it', 'Üye kartı geçerli: Ofir Üye' in json.dumps(r[1],ensure_ascii=False), r)
    f=lambda p: {x['key']:x['value'] for s in ('headerFields','primaryFields','secondaryFields') for x in p['posterGeneric'].get(s,[])+p['storeCard'].get(s,[])}
    ok('number one: founding, no end', p['posterGeneric']['headerFields'][0]['label']=='Kurucu üye' and f(p)=={'top':'1 / 1','name':'Ofir Üye','term':'Süresiz'}, f(p))
    p2=json.loads(zipfile.ZipFile(io.BytesIO(pk(t2,'en')[1])).read('pass.json')); ok('another member, in English: first day, no end promised', f(p2)['top']=='Member' and 'since' in f(p2) and 'term' not in f(p2) and p2['serialNumber']!=p['serialNumber'], f(p2)); ok('founding members have a card of their own', p['backgroundColor']=='rgb(20, 48, 41)' and p2['backgroundColor']=='rgb(13, 22, 43)')
    ok('made again it replaces the first', json.loads(zipfile.ZipFile(io.BytesIO(pk(t1)[1])).read('pass.json'))['serialNumber']==p['serialNumber'])
    S={n:struct.unpack('>II',F[n][16:24]) for n in F if n.endswith('.png')}; ok('pictures in Apple\'s sizes', S['artwork@3x.png']==(1074,1344) and S['strip@2x.png']==(750,288) and S['icon.png']==(38,38) and S['primaryLogo@3x.png']==(378,90), S)
    a.req('/api/hq/club/members/'+who('deniz@x.com')['id']+'/pause','POST',{'on':True}); ok('paused: no file', g.req('/api/public/club/wallet?t='+t2)[0]==404 and g.req('/api/public/club/wallet?t=nobody')[0]==404)
    W('/request',{}); ok('while it is renewed the old one works', W('')[1]['asked'] and me(t1)['wallet'] is True)
    a.req('/api/hq/club/members/'+who('deniz@x.com')['id']+'/pause','POST',{'on':False})
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        br=pw.chromium.launch()
        for name,wide,ua,want in (('an iPhone',390,'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X)',1),('a Mac',1440,'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',1),('Android',390,'Mozilla/5.0 (Linux; Android 16)',0)):
            c=br.new_context(user_agent=ua,viewport={'width':wide,'height':844},locale='tr-TR'); pg=c.new_page(); err=[]; pg.on('pageerror',lambda e: err.append(str(e))); pg.goto(B+'/member?t='+t1); pg.locator('[data-tab="card"]:visible').first.click(); pg.wait_for_selector('.mcard'); pg.wait_for_timeout(500)
            x=pg.locator('.towal'); fits=pg.evaluate('document.documentElement.scrollWidth<=innerWidth'); ok('button on '+name+': '+('yes' if want else 'no'), x.count()==want and fits and not err and (not want or 'lang=tr' in x.get_attribute('href')), err)
            pg.screenshot(path='/tmp/wallet-'+str(wide)+'-'+str(want)+'.png',full_page=True)
        c=br.new_context(viewport={'width':1280,'height':900},accept_downloads=True); c.add_cookies([{'name':a.cookie.split('=',1)[0],'value':a.cookie.split('=',1)[1],'url':B}]); pg=c.new_page(); err=[]; pg.on('pageerror',lambda e: err.append(str(e))); pg.goto(B+'/hq?view=kulup&tab=ayarlar'); pg.wait_for_selector('#k-wal')
        pg.click('#k-wal>summary')
        with pg.expect_download() as dl: pg.click('#k-wreq')
        c2=x509.load_pem_x509_csr(open(dl.value.path(),'rb').read()); f2=os.path.join(d,'pass.cer'); w('pass.cer',DER(cert(subj,c2.public_key(),days=300))); pg.wait_for_selector('#k-wcer'); pg.set_input_files('#k-wcer',f2); pg.wait_for_selector('text=Apple Wallet açıldı'); pg.wait_for_timeout(400)
        ok('HQ: request down, certificate up, renewed', W('')[1]['until'][:10]==(now+300*day).date().isoformat() and not W('')[1]['asked'] and not err, (W('')[1],err)); pg.locator('#k-wal').screenshot(path='/tmp/wallet-hq.png'); ok('and the card is still made', len(pk(t1)[1])>100000)
        br.close()
finally: srv.terminate(); web.shutdown()
print('\n%d passed, %d failed' % (sum(R), len(R)-sum(R)))
sys.exit(0 if all(R) else 1)
