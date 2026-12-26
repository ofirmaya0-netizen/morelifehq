# Muhasebe: the tax arithmetic against figures worked out by hand, the ledger, e-Faturas fetched from a stand-in Uyumsoft, who may
# see it, reminders, and the screen itself (python3 tests/books.py)
import sys, os, json, threading, subprocess, re, asyncio
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
TODAY = (datetime.now(timezone.utc) + timedelta(hours=3)).strftime('%Y-%m-%d'); MONTH = TODAY[:7]
def node(js):
    r = subprocess.run(['node', '--input-type=module', '-e', "import * as T from './netlify/functions/lib/tax.mjs';" + js], cwd=ROOT, capture_output=True, text=True)
    if r.returncode: print(r.stderr); return None
    return json.loads(r.stdout)
def calc(st, moves, paid, today):
    base = dict(openVat=0, openIncome=0, openExpense=0, openGecici=0, openLoss=0, bagkur=0, young=False, youngFrom=0, quarterly=False); base.update(st)
    mv = [dict(dict(net=0, vat=0, vat2=0, stopaj=0, dVat=True, dTax=True), **m) for m in moves]
    return node('console.log(JSON.stringify(T.compute(%s,%s,%s,%s)))' % tuple(json.dumps(x) for x in (base, mv, paid, today)))
it = lambda r, k: next((x for x in r['items'] if x['key'] == k), None)

# ---------- arithmetic ----------
t = node('console.log(JSON.stringify([0,190000,400000,1000000,5300000,6000000,250000].map((b)=>T.incomeTax(b,2026))))')
ok('the 2026 scale gives the communiqué’s own totals', t == [0, 28500, 70500, 232500, 1737500, 2017500, 40500], t)
s27 = node('console.log(JSON.stringify(T.scaleOf(2027)))'); ok('2027 is estimated and says so', s27['estimated'] and s27['limits'][0] == 242877 and s27['limits'][1] == 511320, s27)
w = node("console.log(JSON.stringify(['2027-01-28','2026-11-28','2027-02-28','2027-05-17','2027-10-29','2027-01-31'].map(T.workday)))")
ok('last days move past weekends and holidays', w == ['2027-01-28', '2026-11-30', '2027-03-01', '2027-05-20', '2027-11-01', '2027-02-01'], w)
r = calc({'from': '2026-12'}, [{'date': '2026-12-25', 'kind': 'income', 'net': 4166.67, 'vat': 833.33}], {}, '2026-12-25')
ok('one ₺5.000 deposit: ₺833,33 VAT by 28 January', it(r, 'kdv:2026-12')['amount'] == 833.33 and it(r, 'kdv:2026-12')['due'] == '2027-01-28' and it(r, 'kdv:2026-12')['status'] == 'running')
ok('…₺625 provisional tax by 17 February, nothing more in March', it(r, 'gecici:2026-4')['amount'] == 625 and it(r, 'gecici:2026-4')['due'] == '2027-02-17' and it(r, 'yillik:2026-1')['amount'] == 0, r['items'])
ok('…and ₺1.458,33 to keep aside', r['setAside'] == 1458.33, r['setAside'])
mv = [{'date': '2026-01-10', 'kind': 'income', 'net': 100000, 'vat': 20000}, {'date': '2026-01-12', 'kind': 'expense', 'net': 150000, 'vat': 30000}, {'date': '2026-02-10', 'kind': 'income', 'net': 600000, 'vat': 120000, 'stopaj': 5000},
      {'date': '2026-02-15', 'kind': 'expense', 'net': 50000, 'vat': 0, 'vat2': 10000}, {'date': '2026-02-20', 'kind': 'expense', 'net': 10000, 'vat': 2000, 'dVat': False}, {'date': '2026-03-05', 'kind': 'expense', 'net': 20000, 'vat': 4000, 'dTax': False, 'dVat': False},
      {'date': '2026-05-05', 'kind': 'income', 'net': 700000, 'vat': 140000}, {'date': '2026-05-20', 'kind': 'expense', 'net': 40000, 'vat': 0, 'stopaj': 8000}]
paid = {'bagkur:2026-01': {'key': 'bagkur:2026-01', 'on': '2026-02-20', 'amount': 10000}, 'kdv:2026-02': {'key': 'kdv:2026-02', 'on': '2026-03-27', 'amount': 111000}}
r = calc({'from': '2026-01', 'openVat': 1000, 'bagkur': 10000}, mv, paid, '2027-01-05'); v = {x['month']: x for x in r['vat']}; y = r['years'][0]
ok('more input than output VAT is carried forward', v['2026-01']['pay'] == 0 and v['2026-01']['carryOut'] == 11000)
ok('…and used the next month; reverse-charge VAT is paid and deducted', v['2026-02']['pay'] == 99000 and it(r, 'kdv2:2026-02')['amount'] == 10000 and it(r, 'kdv2:2026-02')['due'] == '2026-03-25', v['2026-02'])
# Q1: 700.000 − (150.000 + 50.000 + 12.000) − 10.000 Bağ-Kur = 478.000; ×15% = 71.700 − 5.000 withheld = 66.700
ok('first quarter', y['quarters'][0]['base'] == 478000 and y['quarters'][0]['pay'] == 66700, y['quarters'][0])
# to June: 478.000 + 700.000 − 40.000 = 1.138.000; ×15% = 170.700 − 5.000 − 66.700 = 99.000
ok('second quarter is cumulative', y['quarters'][1]['pay'] == 99000 and y['quarters'][2]['pay'] == 0 and y['quarters'][3]['pay'] == 0, y['quarters'])
# 232.500 + 138.000 × 35% = 280.800 − 5.000 − 165.700 = 110.100, in two halves
ok('annual tax less what was paid in advance, in two instalments', y['tax'] == 280800 and y['left'] == 110100 and it(r, 'yillik:2026-1')['amount'] == 55050 and it(r, 'yillik:2026-2')['amount'] == 55050 and it(r, 'yillik:2026-1')['due'] == '2027-03-31' and it(r, 'yillik:2026-2')['due'] == '2027-08-02', y)
ok('withholding is due on the 26th of the next month', it(r, 'stopaj:2026-05')['amount'] == 8000 and it(r, 'stopaj:2026-05')['due'] == '2026-06-26')
ok('what was marked paid leaves the sum; an unpaid past item is late', it(r, 'kdv:2026-02')['status'] == 'paid' and it(r, 'kdv:2026-05')['status'] == 'late' and r['setAside'] == round(sum(x['amount'] for x in r['items'] if x['status'] != 'paid'), 2))
r = calc({'from': '2026-01', 'young': True, 'youngFrom': 2024}, [{'date': '2026-02-10', 'kind': 'income', 'net': 500000, 'vat': 0}], {}, '2026-12-25')
ok('young-entrepreneur exemption takes the first ₺400.000, provisional tax too', r['years'][0]['base'] == 100000 and r['years'][0]['quarters'][0]['pay'] == 15000 and r['years'][0]['tax'] == 15000, r['years'][0])
r = calc({'from': '2026-01', 'young': True, 'youngFrom': 2023}, [{'date': '2026-02-10', 'kind': 'income', 'net': 500000, 'vat': 0}], {}, '2026-12-25'); ok('…for three calendar years only', r['years'][0]['base'] == 500000)
r = calc({'from': '2026-12', 'openIncome': 900000, 'openExpense': 300000, 'openGecici': 80000}, [], {}, '2026-12-25'); ok('opening figures carry the earlier months of the year', r['years'][0]['profit'] == 600000 and it(r, 'gecici:2026-4')['amount'] == 10000 and r['years'][0]['tax'] == 124500, r['years'][0])
r = calc({'from': '2026-10', 'quarterly': True}, [{'date': '2026-10-05', 'kind': 'expense', 'net': 1000, 'stopaj': 200}, {'date': '2026-12-05', 'kind': 'expense', 'net': 1000, 'stopaj': 100}], {}, '2027-01-02'); ok('quarterly withholding is one item', it(r, 'stopaj:2026-12')['amount'] == 300 and it(r, 'stopaj:2026-12')['due'] == '2027-01-26' and r['years'][0]['profit'] == -2000 and r['years'][0]['tax'] == 0)

# ---------- a stand-in Uyumsoft inbox ----------
def row(i, **k):
    d = dict(InvoiceId='SUP2026%09d' % i, DocumentId='AAAAAAAA-0000-4000-8000-%012d' % i, Status='Approved', InvoiceTipType='Sales', ExecutionDate=TODAY + 'T10:00:00', TargetTcknVkn='1234567890', TargetTitle='Tedarikçi %d A.Ş.' % i, TaxExclusiveAmount='1000', TaxTotal='200', PayableAmount='1200', DocumentCurrencyCode='TRY', ExchangeRate='0'); d.update(k); return d
IN = {'rows': [row(1), row(2, DocumentCurrencyCode='EUR', ExchangeRate='50', TaxExclusiveAmount='100', TaxTotal='20', PayableAmount='120'), row(3, Status='Declined'), row(4, PayableAmount='1100'), row(5, TaxExclusiveAmount='', TaxTotal='')], 'reqs': [], 'fail': False}
class Uy(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        raw = self.rfile.read(int(self.headers.get('content-length') or 0)).decode(); IN['reqs'].append(raw); op = re.search(r'<s:Body><(\w+)', raw).group(1)
        if IN['fail']: inner = '<%sResult IsSucceded="false" Message="Yetki yok"/>' % op
        elif op == 'GetInboxInvoiceList':
            its = ''.join('<InboxInvoiceListItem %s><%s/></InboxInvoiceListItem>' % (' '.join('%s="%s"' % kv for kv in x.items()), 'x') if n % 2 else '<InboxInvoiceListItem>' + ''.join('<%s>%s</%s>' % (k, v, k) for k, v in x.items()) + '</InboxInvoiceListItem>' for n, x in enumerate(IN['rows'])) # fields as attributes or as elements
            inner = '<%sResult IsSucceded="true"><Value PageIndex="0" PageSize="100" TotalCount="%d" TotalPages="1"><Items>%s</Items></Value></%sResult>' % (op, IN.get('count', 5), its, op)
        elif op == 'GetInboxInvoicePdf': inner = '<%sResult IsSucceded="true"><Value><Data>%s</Data></Value></%sResult>' % (op, base64.b64encode(b'%PDF-1.4 x').decode(), op)
        else: inner = '<%sResult IsSucceded="false" Message="?"/>' % op
        b = ('<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><%sResponse xmlns="http://tempuri.org/">%s</%sResponse></s:Body></s:Envelope>' % (op, inner, op)).encode()
        self.send_response(200); self.send_header('content-type', 'text/xml'); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
mock = ThreadingHTTPServer(('127.0.0.1', 8897), Uy); threading.Thread(target=mock.serve_forever, daemon=True).start()
os.environ.update(UYUMSOFT_USERNAME='WS', UYUMSOFT_PASSWORD='PW', UYUMSOFT_URL='http://127.0.0.1:8897/x')
srv = start(); K = '/api/hq/books'
try:
    a = C(); a.req('/api/hq/login', 'POST', {'email': 'admin@example.com', 'password': 'test-password-123'}); get = lambda: a.req(K)[1]
    st, j, _ = a.req(K); ok('opens empty', st == 200 and j['setAside'] == 0 and not j['settings']['saved'] and j['settings']['from'] == MONTH, j)
    ok('not without signing in', C().req(K)[0] == 401)
    st, u, _ = a.req('/api/hq/team', 'POST', {'name': 'Mine', 'email': 'm@example.com', 'role': 'manager'}); m = C(); m.req('/api/hq/setup', 'POST', {'t': u['setupUrl'].split('kur=')[1], 'password': 'manager-pass-123'}); m.req('/api/hq/login', 'POST', {'email': 'm@example.com', 'password': 'manager-pass-123'})
    ss = m.req('/api/hq/session'); ok('a manager reaches neither the invoices nor the taxes', ss[0] == 200 and 'muhasebe' not in ss[1]['screens'] and m.req('/api/hq/invoices')[0] == 403 and m.req('/api/hq/invoices/settings', 'PUT', {'mode': 'off'})[0] == 403 and m.req(K)[0] == 403 and m.req(K + '/export.csv')[0] == 403, (st, u, ss[:2]))
    # lines by hand
    L = K + '/lines'
    st, j, _ = a.req(L, 'POST', {'kind': 'expense', 'date': TODAY, 'label': 'Ses', 'gross': '12.000,50', 'rate': 20, 'category': 'Prodüksiyon'}); ok('VAT is taken out of the total; Turkish number format', st == 201 and j['line']['vat'] == 2000.08 and j['line']['net'] == 10000.42, j); one = j['line']['id']
    ok('refused: no amount, future date, impossible date, VAT over total', [a.req(L, 'POST', dict({'date': TODAY, 'label': 'x', 'gross': 100, 'rate': 20}, **k))[0] for k in ({'gross': ''}, {'date': '2099-01-01'}, {'date': '2026-02-31'}, {'vat': 100})] == [400] * 4)
    st, j, _ = a.req(L, 'POST', {'kind': 'income', 'date': TODAY, 'label': 'Danışmanlık', 'gross': 120000, 'rate': 20, 'stopaj': 0}); b = get(); ok('income and expense meet in the VAT of the month', b['vat'][-1]['pay'] == round(20000 - 2000.08, 2), b['vat'])
    ok('foreign service: VAT-2 both ways', a.req(L, 'POST', {'date': TODAY, 'label': 'Reklam', 'gross': 5000, 'rate': 20, 'abroad': True})[0] == 400 and a.req(L, 'POST', {'date': TODAY, 'label': 'Reklam', 'gross': 5000, 'rate': 0, 'abroad': True})[1]['line']['vat2'] == 1000 and get()['vat'][-1]['pay'] == round(20000 - 3000.08, 2))
    st, j, _ = a.req(L + '/' + one, 'PUT', {'dVat': False}); ok('edited: input VAT off', st == 200 and get()['vat'][-1]['pay'] == 19000)
    ok('removed', a.req(L + '/' + one, 'DELETE', {})[0] == 200 and len(get()['lines']) == 2)
    # inbox
    st, j, _ = a.req(K + '/pull', 'POST', {}); rv = {x['doc'][-1]: x for x in get()['review']}
    ok('fetched, refused invoices left out', st == 200 and j['added'] == 4 and set(rv) == {'1', '2', '4', '5'}, (j, rv))
    ok('the request names a period', '<ExecutionStartDate>' + MONTH + '-01T00:00:00</ExecutionStartDate><ExecutionEndDate>' + TODAY in IN['reqs'][-1], IN['reqs'][-1][-400:])
    ok('foreign currency at the invoice’s own rate', rv['2']['net'] == 5000 and rv['2']['vat'] == 1000); ok('an odd total and an unreadable one are pointed out', 'tevkifat' in rv['4']['flag'] and 'okunamadı' in rv['5']['flag'] and rv['1']['flag'] == '')
    ok('nothing counts before it is approved', get()['vat'][-1]['pay'] == 19000)
    ok('fetching again adds nothing', a.req(K + '/pull', 'POST', {})[1]['added'] == 0)
    st, j, _ = a.req(L + '/approve', 'POST', {'ids': [rv['1']['id'], rv['5']['id']]}); ok('approved in one go, never one without an amount', j['approved'] == 1 and get()['vat'][-1]['pay'] == 18800 and a.req(L + '/' + rv['5']['id'], 'PUT', {'status': 'ok'})[0] == 409)
    a.req(L + '/' + rv['2']['id'], 'PUT', {'status': 'ignored'}); a.req(K + '/pull', 'POST', {}); ok('one that is not the business’s stays out for good', rv['2']['id'] not in [x['id'] for x in get()['review'] + get()['lines']] and a.req(L + '/' + rv['1']['id'], 'DELETE', {})[0] == 409)
    st, p, h = a.req(L + '/' + rv['1']['id'] + '/pdf', raw=True); ok('its PDF opens', st == 200 and p.startswith('%PDF-'), st)
    IN['fail'] = True; st, j, _ = a.req(K + '/pull', 'POST', {}); ok('a refusal is told in words', st == 502 and 'Yetki yok' in j['error'], j); IN['fail'] = False
    keep = IN['rows']; IN['rows'] = []; st, j, _ = a.req(K + '/pull', 'POST', {}); ok('a count with nothing readable is an error, not an empty inbox', st == 502 and '5 gelen fatura' in j['error'], j)
    IN['count'] = 0; st, j, _ = a.req(K + '/pull', 'POST', {}); ok('an empty inbox is said to be empty', st == 200 and j['seen'] == 0 and j['earlier'] == 0, j); IN['count'] = 5; IN['rows'] = keep
    # settings, paid marks
    ok('settings are checked', a.req(K + '/settings', 'PUT', {'from': '2099-01'})[0] == 400 and a.req(K + '/settings', 'PUT', {'from': MONTH, 'young': True, 'youngFrom': ''})[0] == 400)
    prev = (datetime.strptime(MONTH + '-01', '%Y-%m-%d') - timedelta(days=1)).strftime('%Y-%m')
    st, j, _ = a.req(K + '/settings', 'PUT', {'from': prev, 'openVat': '1.500', 'bagkur': '11.808,23'}); b = get(); ok('saved, in Turkish format', st == 200 and b['settings']['openVat'] == 1500 and b['settings']['bagkur'] == 11808.23 and b['vat'][-1]['pay'] == 17300, (st, j, b['settings']))
    ok('a running period cannot be marked paid', a.req(K + '/paid', 'POST', {'key': 'kdv:' + MONTH, 'amount': 1, 'on': TODAY})[0] == 409)
    st, j, _ = a.req(K + '/paid', 'POST', {'key': 'bagkur:' + prev, 'amount': '11.808,23', 'on': TODAY}); b2 = get(); ok('paid Bağ-Kur leaves the list and lowers the profit', st == 200 and next(x for x in b2['items'] if x['key'] == 'bagkur:' + prev)['status'] == 'paid' and b2['years'][-1]['bagkur'] == 11808.23, (st, j))
    a.req(K + '/paid', 'POST', {'key': 'bagkur:' + prev, 'undo': True}); ok('undone', next(x for x in get()['items'] if x['key'] == 'bagkur:' + prev)['paid'] is None)
    # HQ's own sales and bookings
    e = a.req('/api/hq/events', 'POST', {'title': 'Defter Gecesi', 'date': '2027-06-20', 'time': '22:00', 'venue': 'Alice', 'city': 'İstanbul'})[1]['event']['id']; a.req('/api/hq/events/' + e + '/publish', 'POST', {}); slug = a.req('/api/hq/events/' + e)[1]['event']['slug']; T = '/api/hq/tickets/' + e
    ty = a.req(T + '/types', 'POST', {'name': 'General', 'price': 1200, 'stock': 100, 'max': 6})[1]['type']['id']; a.req(T + '/shop', 'PUT', {'enabled': True, 'currency': 'TRY'}); a.req('/api/hq/tickets/settings', 'PUT', {'provider': 'test', 'feeMode': 'absorb'}); a.req('/api/hq/invoices/settings', 'PUT', {'mode': 'manual'})
    st, j, _ = C().req('/api/public/checkout', 'POST', {'slug': slug, 'items': [{'typeId': ty, 'qty': 2}], 'name': 'Ada Yılmaz', 'email': 'ada@example.com', 'terms': True}); tok = j['url'].split('=')[-1]
    import urllib.request as U, urllib.parse as P
    class NR(U.HTTPRedirectHandler):
        def redirect_request(self, *x, **y): return None
    try: U.build_opener(U.ProxyHandler({}), NR).open(U.Request(B + '/api/public/pay/test?o=' + tok, data=P.urlencode({'result': 'ok'}).encode(), headers={'user-agent': 'Mozilla/5.0 test'}))
    except Exception: pass
    b = get(); ok('a sale not invoiced yet is announced, not counted', b['waiting'] == {'n': 1, 'vat': 400} and b['vat'][-1]['out'] == 20000, (b['waiting'], b['vat'][-1]))
    iv = a.req('/api/hq/invoices?status=')[1]['invoices'][0]; r = a.req('/api/hq/invoices/' + iv['key'] + '/mark', 'POST', {'number': 'OFR' + TODAY[:4] + '000000001'})
    b = get(); ok('once issued its VAT is in the month', b['vat'][-1]['out'] == 20400 and b['waiting']['n'] == 0, (r[:2], b['vat'][-1]))
    k = a.req('/api/hq/bookings', 'POST', {'artist': 'DJ Deneme', 'fee': 1000, 'currency': 'EUR', 'date': '2027-06-20'})[1]['booking']['id']; pm = a.req('/api/hq/bookings/' + k + '/payments', 'POST', {'kind': 'deposit', 'amount': 500, 'currency': 'EUR'})[1]; pid = (pm.get('booking') or {}).get('payments', [{}])[-1].get('id'); a.req('/api/hq/bookings/' + k + '/payments/' + str(pid), 'PUT', {'paid': True})
    f = get()['fees']; ok('a paid artist fee is asked for', len(f) == 1 and f[0]['artist'] == 'DJ Deneme', (pm, f))
    d = {'label': 'DJ Deneme', 'date': TODAY, 'gross': 25000, 'rate': 0, 'stopaj': 5000, 'category': 'Sanatçı ücreti', 'ref': f[0]['ref']}
    ok('…entered once, with its withholding to pay over', a.req(L, 'POST', d)[0] == 201 and a.req(L, 'POST', d)[0] == 409 and get()['fees'] == [] and next(x for x in get()['items'] if x['kind'] == 'stopaj')['amount'] == 5000)
    c = a.req(K + '/export.csv?from=' + MONTH + '&to=' + MONTH, raw=True)[1]; ok('the CSV lists the month', c.count('\n') == len([x for x in get()['lines'] if x['date'][:7] == MONTH]) and 'DJ Deneme' in c and 'HQ satışı' in c, c)
    au = json.dumps(a.req('/api/hq/audit')[1], ensure_ascii=False); mu = json.dumps(m.req('/api/hq/audit')[1], ensure_ascii=False).lower(); ok('the owner reads accounting in the log, a manager does not', 'Muhasebe kaydı girdi' in au and '25000' not in au and 'muhasebe' not in mu and 'fatura' not in mu and 'bilet' in mu, mu[:300])
    oid = iv['orderId']; ok('the order shows its invoice to the owner only', len(a.req(T + '/orders/' + oid)[1]['invoices']) == 1 and m.req(T + '/orders/' + oid)[1]['invoices'] == [])
    kk = a.req('/api/hq/keys', 'POST', {'name': 'K', 'role': 'manager'})[1]; bk = C(); hd = {'authorization': 'Bearer ' + (kk.get('secret') or kk.get('token') or '')}
    import urllib.request, urllib.error
    def bst(p):
        try: return urllib.request.urlopen(urllib.request.Request(B + p, headers=hd)).status
        except urllib.error.HTTPError as x: return x.code
    ok('an access key reaches neither', [bst('/api/hq/session'), bst('/api/hq/books'), bst('/api/hq/invoices')] == [200, 403, 403], [list(kk), bst('/api/hq/session')])
    # one cost, one entry: the event's Kâr/Zarar and Muhasebe share the ledger
    PN = '/api/hq/pnl/' + e; v0 = get()['vat'][-1]['input']; p = a.req(PN)[1]; tk = [x for x in p['rows'] if x.get('auto') == 'tickets'][0]
    ok('ticket income is counted without its VAT', tk['amount'] == 2000 and tk['vat'] == 400 and p['totals']['income'] == 2000 and p['vat']['out'] == 400, p['rows'])
    st, j, _ = a.req(PN + '/lines', 'POST', {'kind': 'expense', 'label': 'Işık', 'amount': 1200, 'currency': 'TRY', 'invoiced': True, 'vatRate': 20, 'category': 'Prodüksiyon'}); li = j['line']['id']; b = get(); r = [x for x in b['lines'] if x['id'] == li]
    ok('an invoiced cost entered in the event is in Muhasebe too, VAT deducted', st == 201 and j['line']['amount'] == 1000 and r and r[0]['eventId'] == e and b['vat'][-1]['input'] == v0 + 200, (j, r))
    st, j, _ = a.req(PN + '/lines', 'POST', {'kind': 'expense', 'label': 'Taksi', 'amount': 500, 'currency': 'TRY'}); b2 = get(); ok('one without an invoice lowers the profit, not the tax', a.req(PN)[1]['totals']['expense'] >= 1500 and b2['vat'][-1]['input'] == v0 + 200 and b2['years'][-1]['expense'] == b['years'][-1]['expense'] and [x for x in b2['lines'] if x['label'] == 'Taksi'][0]['noDoc'])
    ok('it is not in the accountant\'s CSV', 'Taksi' not in a.req(K + '/export.csv', raw=True)[1])
    st, j, _ = a.req(L, 'POST', {'kind': 'expense', 'date': TODAY, 'label': 'Güvenlik', 'gross': 2400, 'rate': 20, 'eventId': e, 'invoiced': True, 'settled': True}); ok('entered in Muhasebe, seen in the event', st == 201 and [x for x in a.req(PN)[1]['rows'] if x['label'] == 'Güvenlik'][0]['amount'] == 2000 and a.req(L, 'POST', {'date': TODAY, 'label': 'x', 'gross': 1, 'rate': 0, 'eventId': 'yok'})[0] == 400)
    ok('a foreign invoice needs its lira amount', a.req(PN + '/lines', 'POST', {'kind': 'expense', 'label': 'Rider', 'amount': 100, 'currency': 'EUR', 'invoiced': True})[0] == 400); st, j, _ = a.req(PN + '/lines', 'POST', {'kind': 'expense', 'label': 'Rider', 'amount': 100, 'currency': 'EUR', 'invoiced': True, 'vatRate': 0, 'tryAmount': 5000}); ok('…and keeps both', j['line']['amount'] == 100 and j['line']['currency'] == 'EUR' and [x for x in get()['lines'] if x['label'] == 'Rider'][0]['net'] == 5000 and [x for x in a.req(PN)[1]['rows'] if x['label'] == 'Rider'][0]['inReport'] == 5000, j)
    st, j, _ = a.req(PN + '/lines', 'POST', {'kind': 'expense', 'label': 'Otel', 'amount': 80, 'currency': 'EUR'}); oid = j['line']['id']; st, j, _ = a.req(PN + '/lines/' + oid, 'PUT', {'invoiced': True, 'tryAmount': 4400, 'vatRate': 10}); rows = [x for x in a.req(PN)[1]['rows'] if x['label'] == 'Otel']; ok('a line that gets its invoice later moves over, once', st == 200 and len(rows) == 1 and rows[0]['id'] == oid and rows[0]['vat'] == 400 and rows[0]['amount'] == round(80 / 1.1, 2), rows)
    a.req(PN + '/lines/' + oid, 'DELETE', {}); ok('deleted in one place, gone in both', not [x for x in get()['lines'] if x['label'] == 'Otel'])
    fr = [x for x in a.req(PN)[1]['rows'] if x['label'] == 'DJ Deneme']; ok('an artist fee entered from Booking is not counted a second time', not [x for x in fr if x.get('ledger')], fr)
    a.req(PN + '/lines', 'POST', {'kind': 'income', 'label': 'Sponsor', 'amount': 3000, 'currency': 'TRY', 'category': 'Sponsorluk'}); ok('income without an invoice is pointed out', get()['noDocIncome'] == 1)
    ok('a manager may enter event costs, still never the taxes', m.req(PN + '/lines', 'POST', {'kind': 'expense', 'label': 'Buz', 'amount': 90, 'currency': 'TRY'})[0] == 201 and m.req(K)[0] == 403 and 'tax' not in m.req('/api/hq/summary')[1])
    mp0, op0 = m.req(PN)[1], a.req(PN)[1]; ok('the VAT of an event is shown to the owner only', mp0['vat'] == {'out': 0, 'in': 0} and not any('vat' in r for r in mp0['rows']) and mp0['totals'] == op0['totals'] and any('vat' in r for r in op0['rows']), mp0['vat'])
    tx = a.req('/api/hq/summary')[1]['tax']; ok('Özet tells the owner what is due and waiting', tx['review'] == 2 and any(x['label'] == 'Bağ-Kur primi' for x in tx['items']), tx)
    nd = (datetime.strptime(TODAY, '%Y-%m-%d') + timedelta(days=14)).strftime('%Y-%m-%d'); n1 = a.req('/api/hq/events', 'POST', {'title': 'Yakın Gece', 'date': nd, 'time': '22:00', 'venue': 'Alice'})[1]['event']['id']; a.req('/api/hq/events/' + n1 + '/publish', 'POST', {}); a.req('/api/hq/tickets/' + n1 + '/types', 'POST', {'name': 'General', 'price': 900, 'stock': 603}); a.req('/api/hq/tickets/' + n1 + '/shop', 'PUT', {'enabled': True, 'currency': 'TRY'})
    past = a.req('/api/hq/events', 'POST', {'title': 'Eski Gece', 'date': '2026-06-01', 'time': '22:00', 'venue': 'Alice'})[1]['event']['id']
    bd = a.req('/api/hq/summary?badge=1')[1]; fl = a.req('/api/hq/summary')[1]; ok('the menu numbers are the same ones, read lightly', all(bd[k] == fl[k] for k in ('pendingRsvps', 'newEnquiries', 'unreadMessages')) and 'upcoming' not in bd, bd)
    # visits: old records (origin inside) and new ones (origin in the key) add up, finished days are kept as totals
    import uuid
    dd = ROOT + '/.data/'; yes = (datetime.strptime(TODAY, '%Y-%m-%d') - timedelta(days=1)).strftime('%Y-%m-%d')
    for i in range(40): json.dump({'s': 'instagram', 'm': 'social', 'c': 'bio'} if i % 2 else {}, open(dd + P.quote('hits/%s/%s/%s/%s' % (e, yes, 'ticket' if i < 5 else 'view', uuid.uuid4().hex[:12]), safe=''), 'w'))
    vis = C(); [vis.req('/api/public/hit', 'POST', {'e': e, 'k': 'view', 'utm': {'source': 'Instagram', 'medium': 'social', 'campaign': 'bio'}}) for _ in range(3)]
    for tn in ('first', 'second'):
        mk = a.req('/api/hq/marketing?event=' + e)[1]; ig = [x for x in mk['campaigns'] if x['key'] == 'instagram|social|bio'][0]; ok('visits counted, %s look' % tn, mk['events'][0]['views'] == 38 and mk['events'][0]['ticketClicks'] == 5 and ig['views'] == 21 and ig['ticketClicks'] == 2 and not mk['truncated'], (mk['events'], ig))
    ks = [P.unquote(x) for x in os.listdir(dd)]; ok('…kept as a day total, the records still there', 'hitday/%s/%s' % (e, yes) in ks and len([x for x in ks if x.startswith('hits/' + e)]) == 43)
    # the screen
    from playwright.async_api import async_playwright
    OUT = os.environ.get('SHOTS', '/tmp/shots'); os.makedirs(OUT, exist_ok=True)
    async def ui():
        async with async_playwright() as p:
            br = await p.chromium.launch(); errs = []
            cx = await br.new_context(viewport={'width': 1360, 'height': 900}, locale='tr-TR'); await cx.add_cookies([{'name': a.cookie.split('=', 1)[0], 'value': a.cookie.split('=', 1)[1], 'url': B}]); pg = await cx.new_page(); pg.on('pageerror', lambda x: errs.append(str(x)))
            await pg.goto(B + '/hq?view=muhasebe'); await pg.wait_for_selector('#vatbox'); await pg.screenshot(path=OUT + '/ozet.png', full_page=True); tx = await pg.inner_text('#main') if await pg.locator('#main').count() else await pg.inner_text('body')
            ok('the overview shows what is due', 'Kenarda durması gereken' in tx and 'Geçici vergi' in tx and 'KDV hesabı' in tx and 'NaN' not in tx and 'undefined' not in tx)
            await pg.click('[data-pay]'); await pg.click('.drawer button[type=submit]'); await pg.wait_for_selector('[data-undo]'); ok('marked paid from the list', True)
            await pg.click('[data-nav="view=muhasebe&tab=defter"]'); await pg.wait_for_selector('#lm'); await pg.screenshot(path=OUT + '/defter.png', full_page=True); n = await pg.locator('[data-edit]').count()
            await pg.click('[data-add=expense]'); await pg.fill('[name=label]', 'Afiş baskısı'); await pg.fill('[name=gross]', '1.200'); await pg.wait_for_timeout(500); await pg.screenshot(path=OUT + '/form.png'); await pg.click('.drawer button[type=submit]'); await pg.wait_for_selector('text=Afiş baskısı'); ok('an expense goes in from the form', await pg.locator('[data-edit]').count() == n + 1)
            await pg.click('[data-nav="view=muhasebe&tab=ayarlar"]'); await pg.wait_for_selector('#bkf'); await pg.screenshot(path=OUT + '/ayarlar.png', full_page=True); await pg.click('#bkf button[type=submit]'); await pg.wait_for_selector('#vatbox'); ok('settings save unchanged', get()['settings']['bagkur'] == 11808.23 and get()['settings']['openVat'] == 1500, get()['settings'])
            await pg.click('[data-nav="view=muhasebe&tab=faturalar"]'); await pg.wait_for_selector('#ivf'); await pg.screenshot(path=OUT + '/faturalar.png'); ok('the invoices sit under Muhasebe', 'Ada Yılmaz' in await pg.inner_text('body') or await pg.locator('[data-st=issued]').count() == 1)
            await pg.goto(B + '/hq?view=satislar&tab=faturalar&st=issued'); await pg.wait_for_selector('#ivf'); ok('an old link still lands there', 'view=muhasebe' in pg.url and 'st=issued' in pg.url and 'Ada Yılmaz' in await pg.inner_text('body'), pg.url)
            await pg.goto(B + '/hq?view=satislar'); await pg.wait_for_selector('[data-nav="view=satislar&tab=ayarlar"]'); ok('and are gone from Satışlar', await pg.locator('[data-nav*="tab=faturalar"]').count() == 0)
            mc = await br.new_context(viewport={'width': 1360, 'height': 900}); await mc.add_cookies([{'name': m.cookie.split('=', 1)[0], 'value': m.cookie.split('=', 1)[1], 'url': B}]); mp = await mc.new_page(); mp.on('pageerror', lambda x: errs.append(str(x))); await mp.goto(B + '/hq?view=muhasebe&tab=faturalar'); await mp.wait_for_selector('.stat'); await mp.wait_for_timeout(400); await mp.screenshot(path=OUT + '/yonetici.png'); ok('a manager who opens the address lands on Özet, with no Muhasebe in the menu', await mp.locator('#ivf').count() == 0 and await mp.locator('[data-nav^="view=muhasebe"]').count() == 0 and 'Muhasebe' not in await mp.inner_text('body'))
            await pg.goto(B + '/hq?view=etkinlik&id=' + e + '&tab=karzarar'); await pg.wait_for_selector('[data-ln]'); await pg.screenshot(path=OUT + '/karzarar.png', full_page=True); await pg.click('[data-add=expense]'); await pg.fill('.drawer [name=label]', 'Çiçek'); await pg.fill('.drawer [name=amount]', '600'); ok('invoice fields appear only when asked', not await pg.is_visible('[name=vatRate]')); await pg.check('.drawer [name=invoiced]'); await pg.wait_for_timeout(400); await pg.screenshot(path=OUT + '/karzarar-form.png'); ok('…date and rate, no lira box for lira', await pg.is_visible('[name=vatRate]') and not await pg.is_visible('[name=tryAmount]')); await pg.click('.drawer button[type=submit]'); await pg.wait_for_selector('text=Çiçek')
            await pg.goto(B + '/hq?view=muhasebe&tab=defter'); await pg.wait_for_selector('text=Çiçek'); await pg.screenshot(path=OUT + '/defter2.png', full_page=True); ok('and stands in Muhasebe', True)
            await pg.goto(B + '/hq'); await pg.wait_for_selector('.stat'); await pg.wait_for_timeout(500); ok('a night two weeks away that sells nothing is on Özet', '14 gün kaldı, 603 biletten 0 satıldı' in await pg.inner_text('body')); ok('so are the taxes due', 'Bağ-Kur primi' in await pg.inner_text('body')); await pg.screenshot(path=OUT + '/ana.png', full_page=True)
            await pg.goto(B + '/hq?view=marketing'); await pg.wait_for_selector('text=instagram'); await pg.screenshot(path=OUT + '/marketing.png')
            await pg.set_viewport_size({'width': 390, 'height': 844}); await pg.goto(B + '/hq?view=muhasebe'); await pg.wait_for_selector('#vatbox'); await pg.screenshot(path=OUT + '/telefon.png', full_page=True)
            ok('fits a phone', await pg.evaluate('document.documentElement.scrollWidth <= innerWidth')); ok('no script errors', not errs, errs); await br.close()
    asyncio.run(ui())
finally:
    srv.terminate(); mock.shutdown()
# reminders run inside the scheduled job; here against the same store, on a day of our choosing
rm = subprocess.run(['node', '--input-type=module', '-e', """
import { store } from './netlify/functions/lib/store.mjs'; import { taxReminders } from './netlify/functions/lib/books.mjs';
const s = await store(); const real = Date.now; const at = (d) => { const t = Date.parse(d + 'T12:00:00+03:00'); Date.now = () => t; };
const out = []; const y = +process.argv[1].slice(0, 4), m = +process.argv[1].slice(5, 7), nx = m === 12 ? (y + 1) + '-01' : y + '-' + String(m + 1).padStart(2, '0');
for (const d of ['20', '21', '21', '27']) { at(nx + '-' + d); out.push(await taxReminders(s, true)); } console.log(JSON.stringify(out));""", MONTH], cwd=ROOT, capture_output=True, text=True, env=dict(os.environ, HQ_LOCAL_STORE=os.environ.get('HQ_LOCAL_STORE', os.path.join(ROOT, '.data'))))
print(rm.stdout.strip(), rm.stderr.strip()[:600])
print('\n%d passed, %d failed' % (sum(R), len(R) - sum(R)))
sys.exit(0 if all(R) else 1)
