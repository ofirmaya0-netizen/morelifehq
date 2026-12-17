# Tami while its merchant account is under review: the checkout runs to the payment step (/pay/card), which shows the
# order and the card schemes, asks for no card and moves no money. Also the products-and-services page a payment provider
# asks for, and the Turkish option's scripts on every public page (python3 tests/tami_paystep.py)
import sys, os, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
srv=start()
try:
    a=C(); anon=C(); a.req('/api/hq/login','POST',{'email':'admin@example.com','password':'test-password-123'})
    st,j,_=a.req('/api/hq/events','POST',{'title':'Yılbaşı Gecesi','date':'2027-06-20','time':'22:00','venue':'Indochine','city':'Istanbul'}); eid=j['event']['id']; a.req('/api/hq/events/'+eid+'/publish','POST',{})
    slug=a.req('/api/hq/events/'+eid)[1]['event']['slug']; T='/api/hq/tickets/'+eid
    ga=a.req(T+'/types','POST',{'name':'Genel Giriş','price':1500,'stock':20,'max':4})[1]['type']['id']
    a.req(T+'/shop','PUT',{'enabled':True,'currency':'TRY'})
    def raw(path, method='GET', data=None):
        r=urllib.request.Request(B+path, data=urllib.parse.urlencode(data).encode() if data else None, method=method, headers={'content-type':'application/x-www-form-urlencoded'} if data else {})
        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*a,**k): return None
        try: resp=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedir).open(r)
        except urllib.error.HTTPError as e: resp=e
        return resp.status, resp.headers.get('location',''), resp.read().decode('utf8','replace')

    # ---------- settings ----------
    st,j,_=a.req('/api/hq/tickets/settings'); ok('Tami is offered in the payment settings, pending', j['providers']['tami']['ready'] and j['providers']['tami']['active'] is False and 'Tami' in j['providers']['tami']['note'], j['providers'].get('tami'))
    st,j,_=a.req('/api/hq/tickets/settings','PUT',{'provider':'tami'}); ok('choosing Tami opens the checkout', st==200 and j['settings']['provider']=='tami' and j['blocked']=='', j)
    st,j,_=anon.req('/api/public/shop?slug='+slug); ok('the shop is ready and names Tami', j['ready'] and j['provider']=='tami' and not j['test'], {k:j.get(k) for k in ('ready','provider','test')})

    # ---------- checkout to the payment step ----------
    st,j,_=anon.req('/api/public/checkout','POST',{'slug':slug,'items':[{'typeId':ga,'qty':2}],'name':'Ada Yılmaz','email':'ada@x.com','terms':True,'lang':'tr'})
    ok('checkout goes to the payment step on this site', st==200 and '/pay/card?o=' in j['url'], (st,j)); tok=j['url'].split('o=')[-1]
    st,loc,h=raw('/pay/card?o='+tok)
    ok('payment step: the order, its number and total', st==200 and 'Ödeme' in h and 'Payment' in h and '₺3.000' in h and '£' not in h and 'Genel Giriş' in h and '× 2' in h, (st, h[:300]))
    o=anon.req('/api/public/order?t='+tok)[1]['order']
    ok('payment step: order number shown, page in the language of the order', o['no'] in h and 'data-ui-lang="tr"' in h and 'lang="tr"' in h)
    ok('payment step: card schemes and Tami named, card details never asked for', 'cards-band-white.svg' in h and 'Tami' in h and '<input' not in h and '<form' not in h)
    ok('payment step: the pay button is there but off, and says no money is taken', 'disabled' in h and 'çekim yapılmıyor' in h and 'No payment is taken' in h)
    ok('payment step: the accepted contracts are linked', '/mesafeli-satis' in h and '/on-bilgilendirme' in h and '/teslimat-iade' in h)
    ok('payment step: the TR / EN switch and Turkish texts load', '/js/i18n.js' in h and '/js/i18n-tr.js' in h)
    ok('order stays pending, with a way back to the payment step', o['status']=='pending' and o['payUrl']=='/pay/card?o='+tok and anon.req('/api/public/order?t='+tok)[1]['tickets']==[], o)
    st,loc,_=raw('/api/public/pay/tami?o='+tok,'POST',{'result':'ok','token':'x'}); o=anon.req('/api/public/order?t='+tok)[1]['order']
    ok('nothing a browser posts can mark it paid', st==303 and o['status']=='pending' and anon.req('/api/public/order?t='+tok)[1]['tickets']==[], (st,o['status']))
    ok('the held tickets count against stock until the hold runs out', {t['name']:t for t in anon.req('/api/public/shop?slug='+slug)[1]['types']}['Genel Giriş']['max']==4)
    st,loc,_=raw('/pay/card?o=nope'); ok('unknown order: back to the order page', st==303 and loc=='/order?t=nope', (st,loc))
    st,j,_=anon.req('/api/public/checkout','POST',{'slug':slug,'items':[{'typeId':ga,'qty':1}],'name':'Can Ak','email':'can@x.com','terms':True,'lang':'en'}); tok2=j['url'].split('o=')[-1]
    st,loc,h=raw('/pay/card?o='+tok2); ok('an English order opens the step in English first', st==200 and 'data-ui-lang="en"' in h and '₺1,500' in h, h[:200])
    a.req('/api/hq/tickets/settings','PUT',{'provider':'test'})
    st,j,_=anon.req('/api/public/checkout','POST',{'slug':slug,'items':[{'typeId':ga,'qty':1}],'name':'Lale Kor','email':'lale@x.com','terms':True}); tok3=j['url'].split('o=')[-1]
    st,loc,_=raw('/pay/card?o='+tok3); ok('an order of another provider never shows this step', st==303 and loc=='/order?t='+tok3, (st,loc))
    st,j,_=a.req('/api/hq/tickets/settings','PUT',{'provider':'bogus'}); ok('an unknown provider is not kept', j['settings']['provider']=='')

    # ---------- products and services page ----------
    st,loc,h=raw('/urun-ve-hizmetler')
    ok('products and services page: its own address, title and canonical', st==200 and '<title>Ürün ve Hizmetler — More Life</title>' in h and '/urun-ve-hizmetler"' in h and 'id="v-urun-ve-hizmetler"' in h)
    ok('products and services page: tickets and tables, prices, delivery, refunds, seller', all(x in h for x in ['Etkinlik bileti (e-bilet)', 'Masa rezervasyonu', 'tüm vergiler dâhil', 'e-posta adresinize gönderilir', 'Teslimat ve İade Şartları', 'Vergi Kimlik No']), h.count('Masa'))
    ok('products and services page: opens with its section shown', 'class="view nohero is-active" id="v-urun-ve-hizmetler"' in h)
    ok('older spelling of the address is redirected in netlify.toml', '/urunler-ve-hizmetler' in open(ROOT+'/netlify.toml').read())
    st,loc,sm=raw('/sitemap.xml'); ok('the page is in the sitemap', '/urun-ve-hizmetler</loc>' in sm)
    st,loc,home=raw('/'); ok('footer, About and the tickets page link to it', home.count('href="/urun-ve-hizmetler"')>=3, home.count('href="/urun-ve-hizmetler"'))
    ok('About no longer names one payment provider', 'Ödemeler iyzico altyapısıyla' not in home and 'lisanslı ödeme kuruluşunun güvenli ödeme sayfasında' in home)

    # ---------- the Turkish option is on every public page ----------
    pages={'home':home, 'event':raw('/events/'+slug)[2], 'shop page':raw('/tickets/'+slug)[2], 'tables':raw('/tables?e='+eid+'&s='+slug)[2], 'not found':raw('/events/nope-x')[2], 'legal':raw('/kvkk')[2]}
    for n,h in pages.items():
        k=h.find('/js/i18n-tr.js'); k2=h.find('/js/i18n.js')
        ok('i18n scripts on the '+n+' page, dictionary first', k>0 and k2>k, (k,k2))
    ev=pages['event']; ok('event page: the switch loads before the page scripts', ev.find('/js/i18n.js')<ev.find('/js/guest.js'))
finally:
    srv.terminate()
print(f"{sum(R)} / {len(R)} passed"); sys.exit(0 if all(R) else 1)
