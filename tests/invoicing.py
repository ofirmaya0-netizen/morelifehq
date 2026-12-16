# Invoices for ticket sales: the accountant's list (manual), Paraşüt against a stand-in server, refunds before and after the
# invoice, door sales, deposits and the CSV (python3 tests/invoicing.py)
import sys, os, json, threading, urllib.parse, hashlib, base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# ---------- a stand-in for Paraşüt: id.parasut.com (OAuth with PKCE) and api.parasut.com/v4 ----------
PS = {'invoices': {}, 'cancelled': [], 'deleted': [], 'contacts': [], 'challenge': None, 'refresh': 'ref-tok-1', 'n': 1, 'inboxes': {'9876543210': 'urn:mail:defaultpk@kayitli.com'}}
class Parasut(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _j(self, code, obj):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self): self.route('GET')
    def do_POST(self): self.route('POST')
    def do_DELETE(self): self.route('DELETE')
    def route(self, m):
        u = urllib.parse.urlparse(self.path); n = int(self.headers.get('content-length') or 0); raw = self.rfile.read(n).decode() if n else ''
        if u.path.endswith('/openid-connect/token'):
            f = dict(urllib.parse.parse_qsl(raw))
            if f.get('client_id') != 'cid' or f.get('client_secret') != 'csecret': return self._j(401, {'error': 'invalid_client'})
            if f.get('grant_type') == 'authorization_code':
                ch = base64.urlsafe_b64encode(hashlib.sha256(f.get('code_verifier', '').encode()).digest()).decode().rstrip('=')
                if f.get('code') != 'good-code' or ch != PS['challenge'] or not f.get('redirect_uri', '').endswith('/api/hq/invoices/parasut/callback'): return self._j(400, {'error': 'invalid_grant'})
                return self._j(200, {'access_token': 'acc-tok-1', 'expires_in': 300, 'refresh_token': 'ref-tok-1', 'refresh_expires_in': 0})
            if f.get('grant_type') == 'refresh_token':
                if f.get('refresh_token') != PS['refresh']: return self._j(400, {'error': 'invalid_grant'})
                PS['n'] += 1; PS['refresh'] = 'ref-tok-%d' % PS['n']; return self._j(200, {'access_token': 'acc-tok-%d' % PS['n'], 'expires_in': 300, 'refresh_token': PS['refresh']})
            return self._j(400, {'error': 'unsupported_grant_type'})
        if not self.headers.get('authorization', '').startswith('Bearer acc-tok-'): return self._j(401, {'errors': [{'title': 'Unauthorized'}]})
        p = u.path.strip('/').split('/')
        if p[:2] != ['v4', '777']: return self._j(404, {'errors': [{'title': 'Company not found'}]})
        rest, q, body = p[2:], dict(urllib.parse.parse_qsl(u.query)), (json.loads(raw) if raw else {})
        if rest == ['products'] and m == 'POST': return self._j(201, {'data': {'id': 'p-' + body['data']['attributes']['name'], 'type': 'products'}})
        if rest == ['contacts'] and m == 'GET': return self._j(200, {'data': []})
        if rest == ['contacts'] and m == 'POST': PS['contacts'].append(body['data']['attributes']); return self._j(201, {'data': {'id': 'c%d' % len(PS['contacts']), 'type': 'contacts'}})
        if rest == ['sales_invoices'] and m == 'POST': sid = 's%d' % (len(PS['invoices']) + 1); PS['invoices'][sid] = {'body': body, 'doc': None}; return self._j(201, {'data': {'id': sid, 'type': 'sales_invoices'}})
        if rest == ['e_invoice_inboxes'] and m == 'GET':
            v = q.get('filter[vkn]', ''); return self._j(200, {'data': [{'id': 'b1', 'type': 'e_invoice_inboxes', 'attributes': {'vkn': v, 'e_invoice_address': PS['inboxes'][v]}}] if v in PS['inboxes'] else []})
        if rest == ['e_archives'] and m == 'POST': sid = body['data']['relationships']['sales_invoice']['data']['id']; PS['invoices'][sid]['doc'] = ('e_archives', body['data']['attributes']); return self._j(201, {'data': {'id': 'job-' + sid, 'type': 'trackable_jobs'}})
        if rest == ['e_invoices'] and m == 'POST': sid = body['data']['relationships']['invoice']['data']['id']; PS['invoices'][sid]['doc'] = ('e_invoices', body['data']['attributes']); return self._j(201, {'data': {'id': 'job-' + sid, 'type': 'trackable_jobs'}})
        if len(rest) == 2 and rest[0] == 'trackable_jobs': return self._j(200, {'data': {'id': rest[1], 'type': 'trackable_jobs', 'attributes': {'status': 'done'}}})
        if len(rest) == 3 and rest[2] == 'pdf' and m == 'GET': return self._j(200, {'data': {'attributes': {'url': 'https://pdf.example/' + rest[1] + '.pdf'}}})
        if len(rest) == 3 and rest[0] == 'sales_invoices' and rest[2] == 'cancel' and m == 'DELETE': PS['cancelled'].append(rest[1]); return self._j(200, {'data': {'id': rest[1], 'type': 'sales_invoices'}})
        if len(rest) == 2 and rest[0] == 'sales_invoices' and m == 'GET':
            sid = rest[1]; t = PS['invoices'][sid]['doc'][0]
            return self._j(200, {'data': {'id': sid, 'type': 'sales_invoices', 'attributes': {}, 'relationships': {'active_e_document': {'data': {'id': 'd' + sid, 'type': t}}}}, 'included': [{'id': 'd' + sid, 'type': t, 'attributes': {'invoice_number': 'OFR2026%09d' % int(sid[1:])}}]})
        if len(rest) == 2 and rest[0] == 'sales_invoices' and m == 'DELETE': PS['deleted'].append(rest[1]); return self._j(200, {})
        return self._j(404, {'errors': [{'title': 'no route', 'detail': m + ' ' + u.path}]})
mock = ThreadingHTTPServer(('127.0.0.1', 8899), Parasut); threading.Thread(target=mock.serve_forever, daemon=True).start()
os.environ.update(PARASUT_CLIENT_ID='cid', PARASUT_CLIENT_SECRET='csecret', PARASUT_API_URL='http://127.0.0.1:8899', PARASUT_ID_URL='http://127.0.0.1:8899/realms/parasut/protocol/openid-connect')

from harness import *
srv = start()
try:
    a = C(); anon = C(); a.req('/api/hq/login', 'POST', {'email': 'admin@example.com', 'password': 'test-password-123'})
    st, j, _ = a.req('/api/hq/events', 'POST', {'title': 'Fatura Gecesi', 'date': '2027-06-20', 'time': '22:00', 'venue': 'Alice', 'city': 'İstanbul'}); eid = j['event']['id']; a.req('/api/hq/events/' + eid + '/publish', 'POST', {})
    slug = a.req('/api/hq/events/' + eid)[1]['event']['slug']; T = '/api/hq/tickets/' + eid; INV = '/api/hq/invoices'
    ga = a.req(T + '/types', 'POST', {'name': 'General', 'price': 1200, 'stock': 100, 'max': 6})[1]['type']['id']
    tb = a.req(T + '/types', 'POST', {'name': 'Masa', 'price': 10000, 'stock': 5, 'admits': 4, 'deposit': 2000})[1]['type']['id']
    a.req(T + '/shop', 'PUT', {'enabled': True, 'currency': 'TRY'}); a.req('/api/hq/tickets/settings', 'PUT', {'provider': 'test', 'feeMode': 'buyer', 'feePct': 5, 'feeFixed': 0})
    def form(path, data):
        r = urllib.request.Request(B + path, data=urllib.parse.urlencode(data).encode(), method='POST', headers={'content-type': 'application/x-www-form-urlencoded'})
        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k): return None
        try: resp = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedir).open(r)
        except urllib.error.HTTPError as e: resp = e
        return resp.status
    def buy(items, email, name='Ada Yılmaz', **kw):
        d = {'slug': slug, 'items': items, 'name': name, 'email': email, 'terms': True}; d.update(kw)
        st, j, _ = anon.req('/api/public/checkout', 'POST', d)
        if st != 200: return st, None
        tok = j['url'].split('=')[-1]; form('/api/public/pay/test?o=' + tok, {'result': 'ok'}); return st, tok
    order = lambda tok: anon.req('/api/public/order?t=' + tok)[1]
    invs = lambda: a.req(INV + '?status=')[1]['invoices']
    of = lambda tok: [x for x in invs() if x['orderNo'] == order(tok)['order']['no']]

    # ---------- off: nothing is recorded ----------
    _, tok0 = buy([{'typeId': ga, 'qty': 1}], 'off@x.com')
    d = a.req(INV)[1]; ok('invoicing off: no record, the screen says so', d['settings']['mode'] == 'off' and d['invoices'] == [], d['settings'])
    ok('a viewer of the API without a session gets nothing', anon.req(INV)[0] == 401)

    # ---------- the accountant's list ----------
    ok('KDV rate is checked', a.req(INV + '/settings', 'PUT', {'ticketVat': 18})[0] == 400)
    st, j, _ = a.req(INV + '/settings', 'PUT', {'mode': 'manual'}); ok('manual mode on, from now', st == 200 and j['settings']['mode'] == 'manual' and j['settings']['since'], j)
    _, tok1 = buy([{'typeId': ga, 'qty': 2}], 'ada@x.com')
    inv = of(tok1)[0]
    ok('a paid order waits for the accountant, KDV taken out of the price', inv['status'] == 'manual' and inv['total'] == 2520 and inv['vat'] == 420 and inv['net'] == 2100 and [(l['qty'], l['gross'], l['vat']) for l in inv['lines']] == [(2, 1200, 20), (1, 120, 20)], inv)
    ok('the line names the event and the ticket', inv['lines'][0]['name'] == 'Fatura Gecesi · General' and inv['lines'][1]['name'] == 'Hizmet bedeli', inv['lines'])
    ok('a person is invoiced as an individual, online', inv['buyer']['kind'] == 'person' and inv['buyer']['name'] == 'Ada Yılmaz' and inv['online'] is True and inv['method'] == 'Online · test', inv)
    ok('the order drawer shows the invoice', a.req(T + '/orders/' + inv['orderId'])[1]['invoices'][0]['status'] == 'manual')
    form('/api/public/pay/test?o=' + tok1, {'result': 'ok'}); ok('the payment reported again makes no second record', len(of(tok1)) == 1)
    ok('the order page has no invoice before it is issued', order(tok1)['invoices'] == [])
    ok('invoice number format is checked', a.req(INV + '/' + inv['key'] + '/mark', 'POST', {'number': '123'})[0] == 400)
    ok('a PDF link must be https', a.req(INV + '/' + inv['key'] + '/mark', 'POST', {'number': 'OFR2026000000012', 'pdf': 'http://x.example/a.pdf'})[0] == 400)
    st, j, _ = a.req(INV + '/' + inv['key'] + '/mark', 'POST', {'number': 'ofr2026000000012', 'pdf': 'https://muhasebe.example/f/12.pdf'})
    ok('marked as issued with its number', st == 200 and j['invoice']['status'] == 'issued' and j['invoice']['number'] == 'OFR2026000000012' and j['invoice']['provider'] == 'manual', j)
    o = order(tok1); ok('the buyer sees the invoice on the order page', o['invoices'] == [{'no': 'OFR2026000000012', 'url': '/api/public/invoice?t=' + tok1 + '&k=sale'}], o.get('invoices'))
    st, _, h = anon.req('/api/public/invoice?t=' + tok1 + '&k=sale', raw=True); ok('the invoice link opens the PDF', st == 302 and h['location'] == 'https://muhasebe.example/f/12.pdf', (st, dict(h)))
    ok('a wrong order key opens nothing', anon.req('/api/public/invoice?t=nope')[0] == 404)
    ok('issued means closed for marking', a.req(INV + '/' + inv['key'] + '/mark', 'POST', {'number': 'OFR2026000000013'})[0] == 409)

    # company invoice: the address is part of it
    st, _ = buy([{'typeId': ga, 'qty': 1}], 'firma@x.com', name='Can Er', invoice={'company': 'Örnek Ltd.', 'no': '1234567890', 'office': 'Şişli'})
    ok('a company invoice needs the address and city', st == 400, st)
    st, tokc = buy([{'typeId': ga, 'qty': 1}], 'firma@x.com', name='Can Er', invoice={'company': 'Örnek Ltd.', 'no': '1234567890', 'office': 'Şişli', 'address': 'Halaskargazi Cd. 10', 'city': 'İstanbul'})
    ic = of(tokc)[0]; ok('the company is the buyer, the person stays as contact', ic['buyer']['kind'] == 'company' and ic['buyer']['name'] == 'Örnek Ltd.' and ic['buyer']['taxNo'] == '1234567890' and ic['buyer']['address'] == 'Halaskargazi Cd. 10' and ic['buyer']['person'] == 'Can Er', ic['buyer'])
    a.req(T + '/orders/' + ic['orderId'] + '/refund', 'POST', {'notify': False})
    ok('refunded before it was issued: no invoice needed', a.req(INV + '/' + ic['key'])[1]['invoice']['status'] == 'void')
    _, tokm = buy([{'typeId': ga, 'qty': 1}], 'm@x.com', name='Mert Su'); im = of(tokm)[0]
    a.req(T + '/orders/' + im['orderId'] + '/refund', 'POST', {'keepTickets': True, 'amount': 100, 'notify': False})
    x = a.req(INV + '/' + im['key'])[1]['invoice']; ok('money back without cancelling a ticket, before the invoice: flagged for a check', x['status'] == 'check' and 'kontrol' in x['note'], x)

    # refund after the accountant issued it
    a.req(T + '/orders/' + inv['orderId'] + '/refund', 'POST', {'ticketIds': [o['tickets'][0]['id']], 'notify': False})
    x = a.req(INV + '/' + inv['key'])[1]['invoice']
    ok('refund after the invoice: listed as a return to document', x['status'] == 'issued' and x['open'] == 1260 and x['returns'][0]['fresh'] is True, x)
    ok('counted for the accountant', a.req(INV)[1]['counts'].get('returns') == 1)
    st, j, _ = a.req(INV + '/' + inv['key'] + '/reissue', 'POST', {})
    ok('cancelled in the program: a new record for what was kept', st == 200 and j['invoice']['status'] == 'cancelled' and j['next']['kind'] == 'sale2' and j['next']['total'] == 1260 and j['next']['status'] == 'manual', j)
    ok('no return left to document', not a.req(INV)[1]['counts'].get('returns'))
    st, txt, _ = a.req(INV + '/export.csv?from=2000-01-01&to=2999-12-31', raw=True)
    ok('CSV for the accountant: one row per line, KDV split out', st == 200 and 'Birim fiyat (KDV hariç)' in txt and 'OFR2026000000012' in txt and ',1000,' in txt and 'Örnek Ltd.' not in txt, txt[:400])

    # door sales and the rest of a deposit only when switched on; comps never
    door = a.req(T + '/orders', 'POST', {'channel': 'boxoffice', 'typeId': ga, 'qty': 1, 'name': 'Kapı Misafir', 'method': 'cash'})[1]['order']
    ok('a door sale is not invoiced unless switched on', not [x for x in invs() if x['orderId'] == door['id']])
    a.req(INV + '/settings', 'PUT', {'door': True})
    door2 = a.req(T + '/orders', 'POST', {'channel': 'boxoffice', 'typeId': ga, 'qty': 1, 'name': 'Kapı İkinci', 'method': 'card'})[1]['order']
    d2 = [x for x in invs() if x['orderId'] == door2['id']]
    ok('a door sale is invoiced when switched on', len(d2) == 1 and d2[0]['online'] is False and d2[0]['method'] == 'Kapıda kart' and d2[0]['total'] == 1200, d2)
    comp = a.req(T + '/orders', 'POST', {'channel': 'comp', 'typeId': ga, 'qty': 1, 'name': 'Davetli Konuk'})[1]['order']
    ok('comps are never invoiced', not [x for x in invs() if x['orderId'] == comp['id']])
    _, tokd = buy([{'typeId': tb, 'qty': 1}], 'masa@x.com', name='Selin Kaya'); idp = of(tokd)[0]
    ok('a deposit ticket: only what was paid online is invoiced', idp['total'] == 2100 and idp['lines'][0]['name'].endswith('ön ödeme'), idp)
    a.req(T + '/orders/' + idp['orderId'] + '/collect', 'POST', {'method': 'cash'})
    rest = [x for x in invs() if x['orderId'] == idp['orderId'] and x['kind'] == 'rest']
    ok('the rest collected at the door gets its own invoice', len(rest) == 1 and rest[0]['total'] == 8000 and rest[0]['method'] == 'Kapıda nakit', rest)

    # ---------- Paraşüt ----------
    ok('connecting needs the company number first', a.req(INV + '/parasut/connect', 'POST', {})[0] == 400)
    a.req(INV + '/settings', 'PUT', {'mode': 'parasut', 'companyId': '777'})
    st, j, _ = a.req(INV + '/parasut/connect', 'POST', {}); qs = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(j['url']).query))
    ok('connect sends the browser to Paraşüt with PKCE and offline access', st == 200 and j['url'].startswith('http://127.0.0.1:8899/realms/parasut/protocol/openid-connect/auth?') and qs['code_challenge_method'] == 'S256' and qs['scope'] == 'openid offline_access' and qs['client_id'] == 'cid' and qs['redirect_uri'].endswith('/api/hq/invoices/parasut/callback'), j)
    PS['challenge'] = qs['code_challenge']
    st, _, h = anon.req('/api/hq/invoices/parasut/callback?state=' + qs['state'] + '&code=good-code', raw=True); ok('the callback needs the HQ session', st == 401)
    st, _, h = a.req('/api/hq/invoices/parasut/callback?state=' + qs['state'] + '&code=good-code', raw=True)
    ok('back from Paraşüt: connected', st == 302 and h['location'].endswith('parasut=ok') and a.req(INV)[1]['parasut']['connected'] is True, (st, dict(h)))
    st, _, h = a.req('/api/hq/invoices/parasut/callback?state=' + qs['state'] + '&code=good-code', raw=True); ok('a state works once', h['location'].endswith('parasut=expired'))
    ok('tokens never reach the browser', 'tok-' not in json.dumps(a.req(INV)[1]))
    mv = a.req(INV + '/move', 'POST', {})[1]; ok('waiting records move to Paraşüt', mv['moved'] == 4, mv)  # sale2, the door sale, the deposit and its rest
    _, tokp = buy([{'typeId': ga, 'qty': 1}], 'p@x.com', name='Pınar Su')
    r = a.req(INV + '/run', 'POST', {})[1]; ok('the queue is issued through Paraşüt', r.get('issued') == 5 and r.get('failed') == 0, r)
    ip = of(tokp)[0]; sid = ip['p']['invoice']
    ok('e-Arşiv, numbered by Paraşüt', ip['status'] == 'issued' and ip['doc'] == 'e-arsiv' and ip['number'] == 'OFR2026%09d' % int(sid[1:]), ip)
    body = PS['invoices'][sid]['body']['data']; det = body['relationships']['details']['data']
    ok('Paraşüt gets unit prices without KDV and the rates', [(x['attributes']['quantity'], x['attributes']['unit_price'], x['attributes']['vat_rate']) for x in det] == [(1, 1000, 20), (1, 50, 20)] and body['attributes']['currency'] == 'TRL' and [x['relationships']['product']['data']['id'] for x in det] == ['p-Etkinlik bileti', 'p-Hizmet bedeli'], det)
    doc = PS['invoices'][sid]['doc']; ok('the internet sale details go on the e-Arşiv', doc[0] == 'e_archives' and doc[1]['internet_sale']['payment_type'] == 'ODEMEARACISI' and doc[1]['internet_sale']['payment_platform'] == 'iyzico' and doc[1]['internet_sale']['url'], doc)
    dd = [v for v in PS['invoices'].values() if v['doc'] and 'internet_sale' not in v['doc'][1]]; ok('door sales go without internet sale details', len(dd) >= 2, len(dd))
    st, _, h = anon.req('/api/public/invoice?t=' + tokp, raw=True); ok('the buyer opens the Paraşüt PDF', st == 302 and h['location'] == 'https://pdf.example/d' + sid + '.pdf', (st, dict(h)))
    _, tokf = buy([{'typeId': ga, 'qty': 1}], 'f@x.com', name='Deniz Ak', invoice={'company': 'Kayıtlı A.Ş.', 'no': '9876543210', 'office': 'Beşiktaş', 'address': 'Levent 5', 'city': 'İstanbul'})
    a.req(INV + '/run', 'POST', {}); fi = of(tokf)[0]
    ok('a company registered for e-Fatura gets an e-Fatura', fi['doc'] == 'e-fatura' and PS['invoices'][fi['p']['invoice']]['doc'] == ('e_invoices', {'scenario': 'basic', 'to': 'urn:mail:defaultpk@kayitli.com'}), fi)
    ok('the company card carries its tax details', any(c.get('tax_number') == '9876543210' and c.get('contact_type') == 'company' and c.get('city') == 'İstanbul' for c in PS['contacts']), PS['contacts'][-1])
    a.req(T + '/orders/' + ip['orderId'] + '/refund', 'POST', {'notify': False})
    x = a.req(INV + '/' + ip['key'])[1]['invoice']
    ok('whole refund in the window: cancelled in Paraşüt, nothing issued again', x['status'] == 'cancelled' and sid in PS['cancelled'] and len(of(tokp)) == 1, x)
    _, tokp2 = buy([{'typeId': ga, 'qty': 2}], 'p2@x.com', name='Ece Su'); a.req(INV + '/run', 'POST', {})
    o2 = order(tokp2); ip2 = of(tokp2)[0]
    a.req(T + '/orders/' + ip2['orderId'] + '/refund', 'POST', {'ticketIds': [o2['tickets'][0]['id']], 'notify': False}); a.req(INV + '/run', 'POST', {})
    l2 = sorted(of(tokp2), key=lambda y: y['kind'])
    ok('partial refund in the window: cancelled and issued again for the rest', [(y['kind'], y['status'], y['total']) for y in l2] == [('sale', 'cancelled', 2520), ('sale2', 'issued', 1260)], [(y['kind'], y['status'], y['total']) for y in l2])
    ok('the order page links the invoice that stands', order(tokp2)['invoices'] == [{'no': l2[1]['number'], 'url': '/api/public/invoice?t=' + tokp2 + '&k=sale2'}], order(tokp2)['invoices'])
    ok('an order bought while invoicing was off has none', order(tok0)['invoices'] == [])
    ok('disconnect', a.req(INV + '/parasut/disconnect', 'POST', {})[0] == 200 and a.req(INV)[1]['parasut']['connected'] is False)
    _, tokw = buy([{'typeId': ga, 'qty': 1}], 'w@x.com', name='Bekleyen Kişi')
    ok('while disconnected the invoice waits in the queue', of(tokw)[0]['status'] == 'queued' and a.req(INV + '/run', 'POST', {})[1].get('skipped') == 'not connected')
finally:
    srv.terminate(); mock.shutdown()
print('\n%d passed, %d failed' % (sum(R), len(R) - sum(R)))
sys.exit(0 if all(R) else 1)
