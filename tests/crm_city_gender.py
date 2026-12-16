# CRM: city and gender are fields, not tags; old place and gender tags move into them; CSV files from Excel keep their Turkish letters (python3 tests/crm_city_gender.py).
import sys, os, json, urllib.parse, asyncio, tempfile, hashlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
D=ROOT+'/.data'
def put(key, val):
    with open(D+'/'+urllib.parse.quote(key, safe=''),'w') as f: json.dump(val, f)
def fresh():
    try: os.remove(D+'/'+urllib.parse.quote('cache/contacts', safe=''))
    except FileNotFoundError: pass
srv=start()
try:
    a=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    mk=lambda **c: a.req('/api/hq/contacts','POST',c)
    # ---------- the fields ----------
    cases=[('istanbul','İstanbul'),('İSTANBUL','İstanbul'),('new york','New York'),('New York','New York'),('muğla/bodrum','Bodrum'),('kadıköy','İstanbul'),('zürich','Zürich'),('ibiza','Ibiza'),('NYC','New York'),('  çeşme ','Çeşme'),('',''),('Los Angeles','Los Angeles')]
    got=[]
    for i,(raw,want) in enumerate(cases):
        st,j,_=mk(name='Şehir %d'%i, email='s%d@x.com'%i, city=raw); got.append((raw, j['contact'].get('city'), want))
    ok('cities are written one way', all(g==w for _,g,w in got), [x for x in got if x[1]!=x[2]])
    gg=[]
    for i,(raw,want) in enumerate([('Kız','kadin'),('kadın','kadin'),('K','kadin'),('female','kadin'),('E','erkek'),('Erkek','erkek'),('male','erkek'),('x',''),('','')]):
        st,j,_=mk(name='Cins %d'%i, email='g%d@x.com'%i, gender=raw); gg.append((raw, j['contact'].get('gender'), want))
    ok('genders understood in Turkish and English', all(g==w for _,g,w in gg), [x for x in gg if x[1]!=x[2]])
    st,j,_=mk(name='Etiket Test', email='tag@x.com', tags='İstanbul, VIP'); ok('a tag typed with İ has no loose dot', j['contact']['tags']==['istanbul','vip'], j['contact']['tags'])
    # ---------- old place and gender tags ----------
    old=[('o1','Ayla Demir',['i̇stanbul','vip']),('o2','Bora Kaya',['k�z','bodrum']),('o3','Cem Ak',['erkek','london','i̇stanbul']),('o4','Deniz Su',['kız','erkek']),('o5','Ece Tan',['muğla/bodrum']),('o6','Fikret Er',['a','aaa','rsvp']),('o7','Gül Ok',['paris','vip'])]
    for cid,name,tags in old: put('contactEmail/'+hashlib.sha256((cid+'@old.com').encode()).hexdigest()[:32], {'id':cid})
    for cid,name,tags in old: put('contacts/'+cid, {'id':cid,'name':name,'email':cid+'@old.com','phone':'','tags':tags,'source':'crm_ml.xlsx','notes':'','createdAt':'2025-01-01T00:00:00.000Z','updatedAt':'2025-01-01T00:00:00.000Z', **({'city':'Roma'} if cid=='o7' else {})})
    fresh()
    body={'cityTags':['i̇stanbul','bodrum','london','muğla/bodrum','paris'],'genderTags':{'k�z':'kadin','kız':'kadin','erkek':'erkek'},'dropTags':['a','aaa']}
    ok('nothing chosen is refused', a.req('/api/hq/contacts/retag','POST',{})[0]==400)
    st,j,_=a.req('/api/hq/contacts/retag','POST',dict(body,dryRun=True)); m={x['tag']:x['city'] for x in j.get('mapping',[])}
    ok('a dry run shows the plan and how each tag will be written', st==200 and j['plan']=={'people':7,'city':4,'gender':2,'dropped':2,'otherCity':2,'genderClash':1} and m['i̇stanbul']=='İstanbul' and m['muğla/bodrum']=='Bodrum' and m['london']=='London', j)
    ok('a dry run changes nothing', a.req('/api/hq/contacts/o1')[1]['contact']['tags']==['i̇stanbul','vip'])
    st,j,_=a.req('/api/hq/contacts/retag','POST',body); ok('moved', st==200 and j['done']==7 and j['left']==0, j)
    g=lambda cid: a.req('/api/hq/contacts/'+cid)[1]['contact']
    o1,o2,o3,o4,o5,o6,o7=[g('o%d'%i) for i in range(1,8)]
    ok('İstanbul tag → city, vip stays a tag', o1['city']=='İstanbul' and o1['tags']==['vip'], o1)
    ok('the broken “k?z” → Kadın, Bodrum → city', o2['gender']=='kadin' and o2['city']=='Bodrum' and o2['tags']==[], o2)
    ok('two places: the first is the city, the other kept in the notes', o3['city']=='London' and o3['gender']=='erkek' and 'Diğer şehir: İstanbul' in o3['notes'] and o3['tags']==[], o3)
    ok('two genders on one person are not guessed, only noted', not o4.get('gender') and 'çelişiyordu' in o4['notes'] and o4['tags']==[], o4)
    ok('muğla/bodrum → Bodrum', o5['city']=='Bodrum')
    ok('meaningless tags dropped, real ones kept', o6['tags']==['rsvp'])
    ok('a city already on the card is kept; the tag’s place goes to the notes', o7['city']=='Roma' and 'Diğer şehir: Paris' in o7['notes'] and o7['tags']==['vip'], o7)
    st,j,_=a.req('/api/hq/contacts/retag','POST',body); ok('running it again changes nobody', st==200 and j['done']==0 and j['plan']['people']==0, j)
    log=[x['action'] for x in a.req('/api/hq/audit')[1]['entries']]; ok('the move is in the record of actions', 'Şehir ve cinsiyet etiketlerini alanlara taşıdı' in log, log[:3])
    # ---------- list, filters, search, export ----------
    st,j,_=a.req('/api/hq/contacts?limit=200&sehir=istanbul'); ok('filter by city, however it is typed', st==200 and {'Ayla Demir','Şehir 0','Şehir 1','Şehir 5','Etiket Test'}-{x['name'] for x in j['contacts']}=={'Etiket Test'} and j['matched']==4, [x['name'] for x in j['contacts']])
    cities={x['name']:x['count'] for x in j['cities']}; ok('the list counts people per city', cities.get('İstanbul')==4 and cities.get('Bodrum')==3 and cities.get('New York')==3, cities)
    ok('gender counts', j['genders']['kadin']==5 and j['genders']['erkek']==4, j['genders'])
    st,j,_=a.req('/api/hq/contacts?limit=200&cinsiyet=kadin'); ok('filter by gender', j['matched']==5 and 'Bora Kaya' in [x['name'] for x in j['contacts']])
    st,j,_=a.req('/api/hq/contacts?limit=200&cinsiyet=yok&sehir=Bodrum'); ok('no gender, in Bodrum', sorted(x['name'] for x in j['contacts'])==['Ece Tan','Şehir 4'], [x['name'] for x in j['contacts']])
    st,j,_=a.req('/api/hq/contacts?limit=200&q=bodrum'); ok('search finds the city like the old tag', {'Bora Kaya','Ece Tan','Şehir 4'}<= {x['name'] for x in j['contacts']})
    st,c,_=a.req('/api/hq/contacts.csv?sehir=Bodrum',raw=True); ok('the export has Şehir and Cinsiyet', c.splitlines()[0].startswith('﻿Ad Soyad,E-posta,Telefon,Şehir,Cinsiyet') or c.splitlines()[0].startswith('Ad Soyad,E-posta,Telefon,Şehir,Cinsiyet'), c[:120])
    ok('and only the filtered people, with their fields', 'Bora Kaya' in c and 'Kadın' in c and 'Ayla Demir' not in c, c[:300])
    # ---------- import ----------
    rows=[{'name':'Yeni İthal','email':'ithal@x.com','city':'izmir','gender':'Kız'},{'name':'Ayla Demir','email':'o1@old.com','city':'Ankara','gender':'K'},{'name':'Ece Tan','email':'o5@old.com','city':'İzmir','gender':'E'}]
    st,j,_=a.req('/api/hq/contacts/import','POST',{'rows':rows,'commit':True}); ok('import: one new, two matched people updated', st==200 and j['created']==1 and j['updated']==2, j)
    n=[x for x in a.req('/api/hq/contacts')[1]['contacts'] if x['email']=='ithal@x.com'][0]; ok('a new person gets city and gender from their columns', n['city']=='İzmir' and n['gender']=='kadin' and n['tags']==[], n)
    o1,o5=g('o1'),g('o5'); ok('a matched person gains only what they lacked', o1['city']=='İstanbul' and o1['gender']=='kadin' and o5['city']=='Bodrum' and o5['gender']=='erkek', (o1,o5))
    # ---------- audiences ----------
    st,j,_=a.req('/api/hq/audiences/preview','POST',{'rules':{'cities':['İstanbul','bodrum'],'gender':'kadin'}}); ok('audience by city and gender', st==200 and j['count']==2, j)
    st,j,_=a.req('/api/hq/audiences','POST',{'name':'Bodrum kadınlar','rules':{'cities':['Bodrum'],'gender':'kadin'}}); aud=j['audience']
    cnt=a.req('/api/hq/audiences/'+aud['id'])[1]['audience'].get('count'); ok('saved with its rules', st==201 and aud['rules']['cities']==['Bodrum'] and aud['rules']['gender']=='kadin' and cnt==1, (aud,cnt))
    opts=a.req('/api/hq/audiences')[1]['options']; ok('the editor gets the cities to choose from', any(x['name']=='İstanbul' for x in opts['cities']), opts.get('cities'))
    # ---------- merging keeps them ----------
    mk(name='Hale Er', phone='+905551112233'); put('contacts/h2', {'id':'h2','name':'Hale Er','email':'hale@x.com','phone':'','city':'Bodrum','gender':'kadin','tags':[],'source':'CSV','notes':'','createdAt':'2025-01-01T00:00:00.000Z','updatedAt':'2025-01-01T00:00:00.000Z'}); fresh()
    grp=[x for x in a.req('/api/hq/contacts/duplicates')[1]['groups'] if x['members'][0]['name']=='Hale Er'][0]
    a.req('/api/hq/contacts/merge','POST',{'groups':[{'keep':grp['keep'],'remove':[x['id'] for x in grp['members'][1:]]}]}); h=g(grp['keep'])
    ok('a merge fills city and gender from the copy', h['city']=='Bodrum' and h['gender']=='kadin' and h['email']=='hale@x.com', h)

    # ---------- the screen ----------
    from playwright.async_api import async_playwright
    tmp=tempfile.mkdtemp()
    open(tmp+'/win.csv','wb').write('Ad Soyad;E-posta;Şehir;Cinsiyet\nIşıl Kızılay;isil@w.com;İzmir;Kız\nŞükrü Öğüt;sukru@w.com;muğla;Erkek\n'.encode('cp1254'))
    open(tmp+'/mac.csv','wb').write('Ad Soyad;E-posta;Cinsiyet\nAylin Kılıç;aylin@m.com;Kız\n'.replace('ç','c').encode('mac_roman'))
    async def ui():
        async with async_playwright() as p:
            b=await p.chromium.launch(); errs=[]
            ctx=await b.new_context(viewport={'width':1360,'height':900}); name,val=a.cookie.split('=',1)
            await ctx.add_cookies([{'name':name,'value':val,'url':B}]); pg=await ctx.new_page(); pg.on('pageerror',lambda e: errs.append(str(e)))
            await pg.goto(B+'/hq?view=crm'); await pg.wait_for_selector('#c-city')
            ok('names show their city and gender', 'Bodrum · Kadın' in await pg.inner_text('tr.crm-row:has-text("Bora Kaya")'), await pg.inner_text('tr.crm-row:has-text("Bora Kaya")'))
            await pg.select_option('#c-city','Bodrum'); await pg.wait_for_function("document.querySelectorAll('tr.crm-row').length===4")
            ok('the city filter', await pg.locator('tr.crm-row').count()==4)
            await pg.select_option('#c-gender','kadin'); await pg.wait_for_function("document.querySelectorAll('tr.crm-row').length===2")
            ok('city and gender together', await pg.locator('tr.crm-row').count()==2)
            if os.environ.get('SHOTS'): await pg.screenshot(path=os.environ['SHOTS']+'/crm-sehir.png')
            await pg.click('tr.crm-row:has-text("Bora Kaya") [data-open]'); await pg.wait_for_selector('#cf select[name=gender]')
            ok('the card has Şehir and Cinsiyet', await pg.input_value('#cf input[name=city]')=='Bodrum' and await pg.input_value('#cf select[name=gender]')=='kadin')
            await pg.fill('#cf input[name=city]','izmir'); await pg.click('button[form=cf]'); await pg.wait_for_selector('.toast.ok')
            ok('saving writes the city properly', g('o2')['city']=='İzmir', g('o2'))
            await pg.goto(B+'/hq?view=crm'); await pg.wait_for_selector('#csv-file')
            await pg.set_input_files('#csv-file', tmp+'/win.csv'); await pg.wait_for_selector('#mf')
            ok('a Windows Excel file: columns found by name', await pg.input_value('#mf select[name=city]')=='2' and await pg.input_value('#mf select[name=gender]')=='3')
            await pg.click('#mf-pv'); await pg.wait_for_selector('#imp table')
            t=await pg.inner_text('#imp'); ok('a Windows Excel file keeps its Turkish letters', 'Işıl Kızılay' in t and 'Şükrü Öğüt' in t and '�' not in t, t[:300])
            await pg.click('#imp-go'); await pg.wait_for_selector('.toast.ok')
            w=[x for x in a.req('/api/hq/contacts')[1]['contacts'] if x['email'] in ('isil@w.com','sukru@w.com')]
            ok('imported with city and gender', sorted((x['city'],x['gender']) for x in w)==[('Muğla','erkek'),('İzmir','kadin')], w)
            await pg.goto(B+'/hq?view=crm'); await pg.wait_for_selector('#csv-file')
            await pg.set_input_files('#csv-file', tmp+'/mac.csv'); await pg.wait_for_selector('#mf'); await pg.click('#mf-pv'); await pg.wait_for_selector('#imp table')
            t=await pg.inner_text('#imp'); ok('a Mac Excel file keeps its ı', 'Aylin Kılıc' in t and '�' not in t, t[:200])
            await pg.goto(B+'/hq?view=crm&tab=kitleler'); await pg.wait_for_selector('#a-new'); await pg.click('#a-new'); await pg.wait_for_selector('#af select[name=gender]')
            ok('the audience editor offers city and gender', await pg.locator('#af [data-chip=cities]').count()>=4)
            await pg.check('#af [data-chip=cities][value="Bodrum"]'); await pg.select_option('#af select[name=gender]','kadin'); await pg.wait_for_function("document.querySelector('#a-live') && /\\b1\\b/.test(document.querySelector('#a-live').innerText)")
            ok('and counts them', '1' in await pg.inner_text('#a-live'))
            ok('no script errors', not errs, errs)
            await b.close()
    asyncio.run(ui())
finally:
    srv.terminate()
print(sum(R),'/',len(R),'passed'); print(open('/tmp/dev.err').read()[-1500:])
sys.exit(0 if all(R) else 1)
