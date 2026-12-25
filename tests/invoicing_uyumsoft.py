# Invoices issued through Uyumsoft (python3 tests/invoicing_uyumsoft.py), against a stand-in for Uyumsoft's Integration
# SOAP service that checks what a real one would: the WS-Security user name, the UBL element order, e-Arşiv / e-Fatura
# details and that every total adds up. Covers sends with no answer (never invoiced twice), refusals, credits running out,
# refunds (e-Arşiv cancel and re-issue), a status in error, the PDF copy, the test-system sample and the health warnings.
import sys, os, json, threading, base64, io, zipfile, re, time
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

NS = {'s': 'http://schemas.xmlsoap.org/soap/envelope/', 'o': 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd', 'u': 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd',
      't': 'http://tempuri.org/', 'cbc': 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2', 'cac': 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2'}
PWTEXT = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordText'
# Element order Uyumsoft's schema expects (from its Integration WSDL, sequences of the UBL-TR 2.1 types it embeds)
SEQ = {
  'InvoiceInfo': 'Invoice TargetCustomer EArchiveInvoiceInfo Scenario Notification CreateDateUtc',
  'Invoice': 'UBLExtensions UBLVersionID CustomizationID ProfileID ID CopyIndicator UUID IssueDate IssueTime InvoiceTypeCode Note DocumentCurrencyCode TaxCurrencyCode PricingCurrencyCode PaymentCurrencyCode PaymentAlternativeCurrencyCode AccountingCost LineCountNumeric InvoicePeriod OrderReference BillingReference DespatchDocumentReference ReceiptDocumentReference OriginatorDocumentReference ContractDocumentReference AdditionalDocumentReference Signature AccountingSupplierParty AccountingCustomerParty BuyerCustomerParty SellerSupplierParty TaxRepresentativeParty Delivery PaymentMeans PaymentTerms AllowanceCharge TaxExchangeRate PricingExchangeRate PaymentExchangeRate PaymentAlternativeExchangeRate TaxTotal WithholdingTaxTotal LegalMonetaryTotal InvoiceLine',
  'Party': 'WebsiteURI EndpointID IndustryClassificationCode PartyIdentification PartyName PostalAddress PhysicalLocation PartyTaxScheme PartyLegalEntity Contact Person AgentParty',
  'PostalAddress': 'ID Postbox Room StreetName BlockName BuildingName BuildingNumber CitySubdivisionName CityName PostalZone Region District Country',
  'InvoiceLine': 'ID Note InvoicedQuantity LineExtensionAmount OrderLineReference DespatchLineReference ReceiptLineReference Delivery AllowanceCharge TaxTotal WithholdingTaxTotal Item Price SubInvoiceLine',
  'TaxTotal': 'TaxAmount TaxSubtotal', 'TaxSubtotal': 'TaxableAmount TaxAmount CalculationSequenceNumeric TransactionCurrencyTaxAmount Percent BaseUnitMeasure PerUnitAmount TaxCategory',
  'TaxCategory': 'Name TaxExemptionReasonCode TaxExemptionReason TaxScheme', 'TaxScheme': 'ID Name TaxTypeCode',
  'LegalMonetaryTotal': 'LineExtensionAmount TaxExclusiveAmount TaxInclusiveAmount AllowanceTotalAmount ChargeTotalAmount PayableRoundingAmount PayableAmount',
  'Person': 'FirstName FamilyName Title MiddleName NameSuffix NationalityID FinancialAccount IdentityDocumentReference', 'Contact': 'ID Name Telephone Telefax ElectronicMail Note OtherCommunication',
  'EArchiveInvoiceInfo': 'NewGenerationPamentRecorderInfo InternetSalesInfo WithHoldings', 'InternetSalesInfo': 'WebAddress PaymentMidierName PaymentType PaymentDate ShipmentInfo',
  'OrderReference': 'ID SalesOrderID IssueDate OrderTypeCode DocumentReference', 'PricingExchangeRate': 'SourceCurrencyCode TargetCurrencyCode CalculationRate Date', 'Item': 'Description Name', 'Price': 'PriceAmount',
}
loc = lambda t: t.split('}')[-1]
# The live account is a sole proprietorship (its owner's TCKN, like More Life's); Uyumsoft's public test account is a company.
SELLER = {'WSUSER': {'id': '12345678950', 'type': 'Person', 'name': 'Deniz', 'surname': 'Kaya', 'title': 'Deniz Kaya Organizasyon', 'office': 'ŞİŞLİ'},
          'Uyumsoft': {'id': '9000068418', 'type': 'Enterprise', 'name': 'Uyumsoft Test Firma', 'surname': '', 'title': 'Uyumsoft Test Firma', 'office': 'KADIKÖY'}}
US = {'pass': 'WSPASS', 'ts': 'any', 'invoices': {}, 'counter': {}, 'errors': [], 'ops': [], 'cancelled': [], 'credits': 240, 'refuse': None, 'drop': None, 'next_status': 'SentToGib', 'lag': 1, 'zip': False,
      'users': {'9876543210': 'urn:mail:defaultpk@kayitli.com'}}

def check_order(el, path):
    seq = SEQ.get(loc(el.tag))
    if seq:
        names = seq.split(); last = -1
        for ch in el:
            n = loc(ch.tag)
            if n not in names: US['errors'].append('%s: unexpected <%s>' % (path, n)); continue
            i = names.index(n)
            if i < last: US['errors'].append('%s: <%s> out of order' % (path, n))
            last = max(last, i)
    for ch in el: check_order(ch, path + '/' + loc(ch.tag))

def txt(el, p):
    x = el.find(p, NS); return (x.text or '').strip() if x is not None else ''
def num(el, p): return float(txt(el, p) or 'nan')

def validate(info, user):
    """What Uyumsoft would refuse; returns an error message or None, and the facts the tests look at."""
    errs = []; inv = info.find('t:Invoice', NS); check_order(info, 'InvoiceInfo')
    scen = txt(info, 't:Scenario'); prof = txt(inv, 'cbc:ProfileID'); f = {'scenario': scen, 'profile': prof, 'local': info.get('LocalDocumentId')}
    if (scen, prof) not in (('eArchive', 'EARSIVFATURA'), ('eInvoice', 'TEMELFATURA')): errs.append('scenario %s / profile %s' % (scen, prof))
    if txt(inv, 'cbc:UBLVersionID') != '2.1' or txt(inv, 'cbc:CustomizationID') != 'TR1.2' or txt(inv, 'cbc:InvoiceTypeCode') != 'SATIS' or txt(inv, 'cbc:CopyIndicator') != 'false': errs.append('header')
    f['uuid'] = txt(inv, 'cbc:UUID'); f['series'] = txt(inv, 'cbc:ID')
    if not re.match(r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$', f['uuid']): errs.append('uuid')
    if f['series'] and not re.match(r'^[A-Z0-9]{3}$', f['series']): errs.append('series ' + f['series'])
    if not re.match(r'^\d{4}-\d{2}-\d{2}$', txt(inv, 'cbc:IssueDate')) or not re.match(r'^\d{2}:\d{2}:\d{2}$', txt(inv, 'cbc:IssueTime')): errs.append('issue date')
    cur = txt(inv, 'cbc:DocumentCurrencyCode'); f['currency'] = cur
    for a in inv.iter():
        if a.get('currencyID') is not None and a.get('currencyID') != cur: errs.append('currencyID'); break
    if cur != 'TRY' and not txt(inv, 'cac:PricingExchangeRate/cbc:CalculationRate'): errs.append('exchange rate')
    sup = inv.find('cac:AccountingSupplierParty/cac:Party', NS); cus = inv.find('cac:AccountingCustomerParty/cac:Party', NS)
    for who, p in (('supplier', sup), ('customer', cus)):
        pid = p.find('cac:PartyIdentification/cbc:ID', NS); scheme = pid.get('schemeID'); idv = (pid.text or '')
        if scheme == 'TCKN' and (not re.match(r'^\d{11}$', idv) or not txt(p, 'cac:Person/cbc:FirstName') or not txt(p, 'cac:Person/cbc:FamilyName')): errs.append(who + ' TCKN needs 11 digits and a person')
        if scheme == 'VKN' and (not re.match(r'^\d{10}$', idv) or not txt(p, 'cac:PartyName/cbc:Name')): errs.append(who + ' VKN needs 10 digits and a name')
        if not txt(p, 'cac:PostalAddress/cbc:CitySubdivisionName') or not txt(p, 'cac:PostalAddress/cbc:CityName') or not txt(p, 'cac:PostalAddress/cac:Country/cbc:Name'): errs.append(who + ' address')
    if sup.find('cac:PartyIdentification/cbc:ID', NS).text != SELLER[user]['id']: errs.append('supplier is not the account')
    f['seller'] = (sup.find('cac:PartyIdentification/cbc:ID', NS).get('schemeID'), txt(sup, 'cac:Person/cbc:FirstName'), txt(sup, 'cac:Person/cbc:FamilyName'), txt(sup, 'cac:PartyName/cbc:Name'))
    cid = cus.find('cac:PartyIdentification/cbc:ID', NS); tc = info.find('t:TargetCustomer', NS)
    f.update(buyerId=cid.text, buyerScheme=cid.get('schemeID'), buyerName=txt(cus, 'cac:PartyName/cbc:Name'), first=txt(cus, 'cac:Person/cbc:FirstName'), family=txt(cus, 'cac:Person/cbc:FamilyName'), country=txt(cus, 'cac:PostalAddress/cac:Country/cbc:Name'),
             street=txt(cus, 'cac:PostalAddress/cbc:StreetName'), taxOffice=txt(cus, 'cac:PartyTaxScheme/cac:TaxScheme/cbc:Name'), target=dict(tc.attrib) if tc is not None else {}, notes=[n.text for n in inv.findall('cbc:Note', NS)], order=txt(inv, 'cac:OrderReference/cbc:ID'))
    if tc is None or tc.get('VknTckn') != cid.text: errs.append('target customer')
    if scen == 'eInvoice' and tc.get('Alias') != US['users'].get(cid.text): errs.append('alias')
    ea = info.find('t:EArchiveInvoiceInfo', NS)
    if scen == 'eArchive':
        if ea is None or ea.get('DeliveryType') != 'Electronic': errs.append('delivery type')
        s = ea.find('t:InternetSalesInfo', NS) if ea is not None else None
        f['internet'] = {loc(c.tag): c.text for c in s} if s is not None else None
        if s is not None and (txt(s, 't:PaymentType') not in ('KREDIKARTI/BANKAKARTI', 'EFT/HAVALE', 'KAPIDAODEME', 'ODEMEARACISI', 'DIGER') or not txt(s, 't:WebAddress').startswith('http') or not re.match(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$', txt(s, 't:PaymentDate'))): errs.append('internet sale')
    elif ea is not None: errs.append('e-Arşiv info on an e-Fatura')
    lines = inv.findall('cac:InvoiceLine', NS); f['lines'] = []
    if int(txt(inv, 'cbc:LineCountNumeric') or 0) != len(lines) or not lines: errs.append('line count')
    net = tax = 0.0; groups = {}
    for i, l in enumerate(lines):
        q = float(txt(l, 'cbc:InvoicedQuantity')); ext = num(l, 'cbc:LineExtensionAmount'); price = num(l, 'cac:Price/cbc:PriceAmount'); lt = num(l, 'cac:TaxTotal/cbc:TaxAmount'); pct = float(txt(l, 'cac:TaxTotal/cac:TaxSubtotal/cbc:Percent'))
        if l.find('cbc:InvoicedQuantity', NS).get('unitCode') != 'C62' or txt(l, 'cbc:ID') != str(i + 1): errs.append('line id / unit')
        if abs(q * price - ext) > 0.01: errs.append('line %d: %s x %s != %s' % (i + 1, q, price, ext))
        if abs(round(ext * pct / 100, 2) - lt) > 0.011: errs.append('line %d tax %s at %s%% of %s' % (i + 1, lt, pct, ext))
        if num(l, 'cac:TaxTotal/cac:TaxSubtotal/cbc:TaxableAmount') != ext or txt(l, 'cac:TaxTotal/cac:TaxSubtotal/cac:TaxCategory/cac:TaxScheme/cbc:TaxTypeCode') != '0015': errs.append('line tax detail')
        if pct == 0 and not txt(l, 'cac:TaxTotal/cac:TaxSubtotal/cac:TaxCategory/cbc:TaxExemptionReasonCode'): errs.append('0% needs an exemption code')
        net += ext; tax += lt; g = groups.setdefault(pct, [0.0, 0.0]); g[0] += ext; g[1] += lt
        f['lines'].append((txt(l, 'cac:Item/cbc:Name'), q, ext, lt, pct))
    subs = inv.findall('cac:TaxTotal/cac:TaxSubtotal', NS)
    if sorted((float(txt(sb, 'cbc:Percent')), round(num(sb, 'cbc:TaxableAmount'), 2), round(num(sb, 'cbc:TaxAmount'), 2)) for sb in subs) != sorted((k, round(v[0], 2), round(v[1], 2)) for k, v in groups.items()): errs.append('tax subtotals')
    T = lambda n: num(inv, 'cac:LegalMonetaryTotal/cbc:' + n)
    if abs(num(inv, 'cac:TaxTotal/cbc:TaxAmount') - tax) > 0.005 or abs(T('LineExtensionAmount') - net) > 0.005 or T('TaxExclusiveAmount') != T('LineExtensionAmount') or abs(T('TaxInclusiveAmount') - T('LineExtensionAmount') - tax) > 0.005 or T('PayableAmount') != T('TaxInclusiveAmount'): errs.append('totals')
    f['total'] = T('PayableAmount'); f['tax'] = round(tax, 2)
    return ('; '.join(errs) if errs else None), f

def pdf_of(number):
    data = ('%%PDF-1.4\n%% invoice %s\n%%%%EOF\n' % number).encode()
    if US['zip']: b = io.BytesIO(); z = zipfile.ZipFile(b, 'w', zipfile.ZIP_DEFLATED); z.writestr(number + '.pdf', data); z.close(); data = b.getvalue()
    return base64.b64encode(data).decode()

class Uyum(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *a): pass
    def out(self, op, inner, code=200):
        b = ('<s:Envelope xmlns:s="%s"><s:Body><%sResponse xmlns="http://tempuri.org/">%s</%sResponse></s:Body></s:Envelope>' % (NS['s'], op, inner, op)).encode()
        self.send_response(code); self.send_header('content-type', 'text/xml; charset=utf-8'); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def fault(self, code, msg):
        b = ('<s:Envelope xmlns:s="%s"><s:Body><s:Fault><faultcode xmlns:a="%s">a:%s</faultcode><faultstring xml:lang="en-US">%s</faultstring></s:Fault></s:Body></s:Envelope>' % (NS['s'], NS['o'], code, msg)).encode()
        self.send_response(500); self.send_header('content-type', 'text/xml; charset=utf-8'); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_POST(self):
        raw = self.rfile.read(int(self.headers.get('content-length') or 0)); env = ET.fromstring(raw)
        sec = env.find('s:Header/o:Security', NS); tok = sec.find('o:UsernameToken', NS) if sec is not None else None
        user = txt(tok, 'o:Username') if tok is not None else ''; pw = tok.find('o:Password', NS) if tok is not None else None; stamp = sec.find('u:Timestamp', NS) if sec is not None else None
        body = env.find('s:Body', NS)[0]; op = loc(body.tag); action = (self.headers.get('soapaction') or '').strip('"')
        US['ops'].append((op, user, stamp is not None))
        if action != ('http://tempuri.org/ICustomerServiceBase/' if op == 'GetCustomerCreditInfo' else 'http://tempuri.org/IIntegration/') + op or body.tag != '{http://tempuri.org/}' + op: US['errors'].append('action ' + action); return self.fault('ActionNotSupported', 'bad action')
        if (US['ts'] == 'required' and stamp is None) or (US['ts'] == 'forbidden' and stamp is not None): return self.fault('InvalidSecurity', 'An error occurred when verifying security for the message.')
        if pw is None or pw.get('Type') != PWTEXT or not ((user == 'WSUSER' and pw.text == US['pass']) or (user == 'Uyumsoft' and pw.text == 'Uyumsoft')): return self.fault('InvalidSecurity', 'An error occurred when verifying security for the message.')
        R = op + 'Result'
        if op == 'WhoAmI':
            sl = SELLER[user]
            return self.out(op, '<%s IsSucceded="true"><Value><User><Username>%s</Username></User><Customer><Name>%s</Name><VkTckNo>%s</VkTckNo><TypeEnum>%s</TypeEnum><TaxOffice>%s</TaxOffice><AddressCountry>Türkiye</AddressCountry><AddressCity>İstanbul</AddressCity><AddressSubDivisionName>Şişli</AddressSubDivisionName><AddressStreetName>Halaskargazi Cd. No:1</AddressStreetName><Surname>%s</Surname><Title>%s</Title><WebSite>https://morelife.events</WebSite></Customer><Services HasEarchive="true" HasEInvoice="true"/></Value></%s>' % (R, user, sl['name'], sl['id'], sl['type'], sl['office'], sl['surname'], sl['title'], R))
        if op == 'GetCustomerCreditInfo':
            return self.out(op, '<%s IsSucceded="true"><Value><VknTckn>12345678950</VknTckn><Product>eArchive</Product><Credits>%d</Credits><IsNeedToBuy>%s</IsNeedToBuy><QuantityUnitEnum>Adet</QuantityUnitEnum></Value><Value><VknTckn>12345678950</VknTckn><Product>gibArchiveInvoice</Product><Credits>5</Credits><QuantityUnitEnum>GB</QuantityUnitEnum></Value></%s>' % (R, US['credits'], 'true' if US['credits'] <= 0 else 'false', R))
        if op == 'TestConnection': return self.out(op, '<%s IsSucceded="true" Value="true"/>' % R)
        if op == 'IsEInvoiceUser': return self.out(op, '<%s IsSucceded="true" Value="%s"/>' % (R, 'true' if txt(body, 't:vknTckn') in US['users'] else 'false'))
        if op == 'GetUserAliasses':
            a = US['users'].get(txt(body, 't:vknTckn'))
            return self.out(op, '<%s IsSucceded="true"><Value><Definition Identifier="x" Title="Kayıtlı A.Ş."/>%s<SenderboxAliases Alias="urn:mail:defaultgb@x.com" Type="0" Enabled="true"/></Value></%s>' % (R, ('<ReceiverboxAliases Alias="urn:mail:old@x.com" Type="1" Enabled="false"/><ReceiverboxAliases Alias="%s" Type="1" Enabled="true"/>' % a) if a else '', R))
        if op == 'SendInvoice':
            infos = body.findall('t:invoices/t:InvoiceInfo', NS)
            if len(infos) != 1: US['errors'].append('one invoice per send'); return self.out(op, '<%s IsSucceded="false" Message="bad"/>' % R)
            if US['drop'] == 'before': US['drop'] = None; self.close_connection = True; self.wfile.flush(); self.connection.shutdown(2); return
            err, f = validate(infos[0], user)
            if err: US['errors'].append('SendInvoice: ' + err); return self.out(op, '<%s IsSucceded="false" Message="Fatura şema kontrolünden geçemedi: %s"/>' % (R, err))
            if US['refuse']: m = US['refuse']; US['refuse'] = None; return self.out(op, '<%s IsSucceded="false"><Value IsSucceded="false" Message="%s"/></%s>' % (R, m, R))
            if user == 'WSUSER' and US['credits'] <= 0: return self.out(op, '<%s IsSucceded="false" Message="Yetersiz kontör. Lütfen kontör satın alınız."/>' % R)
            if f['uuid'] in US['invoices']: return self.out(op, '<%s IsSucceded="false" Message="Bu ETTN ile daha önce fatura gönderilmiş."/>' % R)
            series = f['series'] or ('TST' if user == 'Uyumsoft' else 'MLE'); n = US['counter'][series] = US['counter'].get(series, 0) + 1; number = '%s2026%09d' % (series, n)
            US['invoices'][f['uuid']] = dict(f, number=number, user=user, status='Queued', lag=US['lag'], final=US['next_status'], zip=US['zip'], xml=raw.decode()); US['next_status'] = 'SentToGib'
            if user == 'WSUSER': US['credits'] -= 1
            if US['drop'] == 'after': US['drop'] = None; self.close_connection = True; self.wfile.flush(); self.connection.shutdown(2); return
            return self.out(op, '<%s IsSucceded="true"><Value Id="%s" Number="%s" InvoiceScenario="%s"/></%s>' % (R, f['uuid'], number, f['scenario'], R))
        if op == 'QueryOutboxInvoiceStatus':
            v = US['invoices'].get(txt(body, 't:invoiceIds/t:string'))
            if not v: return self.out(op, '<%s IsSucceded="true"/>' % R)
            if v['status'] == 'Queued':
                if v['lag'] > 0: v['lag'] -= 1
                else: v['status'] = v['final']
            return self.out(op, '<%s IsSucceded="true"><Value Status="%s" StatusCode="%d" InvoiceId="%s"%s/></%s>' % (R, v['status'], 300, v['uuid'], ' Message="GİB şema hatası: alıcı adı eksik"' if v['status'] == 'Error' else '', R))
        if op == 'GetOutboxInvoicePdf':
            v = US['invoices'].get(txt(body, 't:invoiceId'))
            if not v: return self.out(op, '<%s IsSucceded="false" Message="Fatura bulunamadı"/>' % R)
            zp = US['zip']; US['zip'] = v['zip']; data = pdf_of(v['number']); US['zip'] = zp
            return self.out(op, '<%s IsSucceded="true"><Value InvoiceId="%s"><Data>%s</Data></Value></%s>' % (R, v['uuid'], data, R))
        if op == 'GetOutboxInvoice':
            v = US['invoices'].get(txt(body, 't:invoiceId'))
            if not v: return self.out(op, '<%s IsSucceded="false" Message="Fatura bulunamadı."/>' % R)
            return self.out(op, '<%s IsSucceded="true"><Value LocalDocumentId="%s"><Invoice><UBLVersionID xmlns="%s">2.1</UBLVersionID><ID xmlns="%s">%s</ID><UUID xmlns="%s">%s</UUID></Invoice><Scenario>%s</Scenario></Value></%s>' % (R, v['local'], NS['cbc'], NS['cbc'], v['number'], NS['cbc'], v['uuid'], v['scenario'], R))
        if op == 'CancelEArchiveInvoice':
            rq = body.find('t:request', NS); v = US['invoices'].get(rq.get('InvoiceId'))
            if not v or v['scenario'] != 'eArchive' or not re.match(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$', rq.get('CancelDate') or ''): return self.out(op, '<%s IsSucceded="false" Message="İptal edilemez" Value="false"/>' % R)
            v['status'] = 'EArchivedCanceled'; US['cancelled'].append(v['uuid']); return self.out(op, '<%s IsSucceded="true" Value="true"/>' % R)
        US['errors'].append('unknown op ' + op); return self.fault('ActionNotSupported', 'no such operation')

mock = ThreadingHTTPServer(('127.0.0.1', 8898), Uyum); threading.Thread(target=mock.serve_forever, daemon=True).start()
os.environ.update(UYUMSOFT_USERNAME='WSUSER', UYUMSOFT_PASSWORD='WSPASS', UYUMSOFT_URL='http://127.0.0.1:8898/Services/Integration', UYUMSOFT_TEST_URL='http://127.0.0.1:8898/Services/Integration')

from harness import *
srv = start()
try:
    a = C(); anon = C(); a.req('/api/hq/login', 'POST', {'email': 'admin@example.com', 'password': 'test-password-123'})
    st, j, _ = a.req('/api/hq/events', 'POST', {'title': 'Uyum Gecesi', 'date': '2027-06-20', 'time': '22:00', 'venue': 'Alice', 'city': 'İstanbul'}); eid = j['event']['id']; a.req('/api/hq/events/' + eid + '/publish', 'POST', {})
    slug = a.req('/api/hq/events/' + eid)[1]['event']['slug']; T = '/api/hq/tickets/' + eid; INV = '/api/hq/invoices'
    ga = a.req(T + '/types', 'POST', {'name': 'General', 'price': 1200, 'stock': 200, 'max': 6})[1]['type']['id']
    a.req(T + '/shop', 'PUT', {'enabled': True, 'currency': 'TRY'}); a.req('/api/hq/tickets/settings', 'PUT', {'provider': 'test', 'feeMode': 'buyer', 'feePct': 5, 'feeFixed': 0})
    def form(path, data):
        import urllib.parse
        r = urllib.request.Request(B + path, data=urllib.parse.urlencode(data).encode(), method='POST', headers={'content-type': 'application/x-www-form-urlencoded'})
        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k): return None
        try: resp = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedir).open(r)
        except urllib.error.HTTPError as e: resp = e
        return resp.status
    def buy(items, email, name='Ada Nur Yılmaz', **kw):
        d = {'slug': slug, 'items': items, 'name': name, 'email': email, 'terms': True}; d.update(kw)
        st, j, _ = anon.req('/api/public/checkout', 'POST', d)
        if st != 200: return None
        tok = j['url'].split('=')[-1]; form('/api/public/pay/test?o=' + tok, {'result': 'ok'}); return tok
    order = lambda tok: anon.req('/api/public/order?t=' + tok)[1]
    invs = lambda: a.req(INV + '?status=')[1]['invoices']
    of = lambda tok: sorted([x for x in invs() if x['orderNo'] == order(tok)['order']['no']], key=lambda y: y['kind'])
    run = lambda: a.req(INV + '/run', 'POST', {})[1]
    sent = lambda: [v for v in US['invoices'].values() if v['user'] == 'WSUSER']
    health = lambda: a.req('/api/hq/summary')[1]['health']

    # ---------- settings and the connection check ----------
    ok('Uyumsoft is offered with its state', a.req(INV)[1]['uyumsoft']['ready'] is True and a.req(INV)[1]['uyumsoft']['seller'] is None)
    st, j, _ = a.req(INV + '/settings', 'PUT', {'mode': 'uyumsoft', 'series': 'OF'}); ok('a series is three characters', st == 400, j)
    st, j, _ = a.req(INV + '/settings', 'PUT', {'mode': 'uyumsoft', 'series': 'ofr'}); ok('Uyumsoft chosen, series upper-cased', st == 200 and j['settings']['mode'] == 'uyumsoft' and j['settings']['series'] == 'OFR', j)
    US['ts'] = 'forbidden'; n0 = len(US['ops'])
    st, j, _ = a.req(INV + '/uyumsoft/check', 'POST', {})
    ok('check reads the account: seller, services, credits', st == 200 and j['uyumsoft']['seller']['id'] == '12345678950' and j['uyumsoft']['seller']['name'] == 'Deniz Kaya Organizasyon' and j['uyumsoft']['services'] == {'earchive': True, 'einvoice': True} and {k: j['uyumsoft']['credits'][0][k] for k in ('product', 'name', 'left', 'invoice')} == {'product': 'eArchive', 'name': 'e-Arşiv', 'left': 240, 'invoice': True} and j['uyumsoft']['credits'][1]['invoice'] is False, j)
    ok('a service that refuses the timestamp is tried once without it, and that is remembered', [o[2] for o in US['ops'][n0:n0 + 2]] == [True, False])
    n0 = len(US['ops']); a.req(INV + '/uyumsoft/check', 'POST', {}); ok('the next call goes without a timestamp straight away', all(not o[2] for o in US['ops'][n0:]) and len(US['ops']) - n0 == 2, US['ops'][n0:])
    US['ts'] = 'any'; US['pass'] = 'rotated'
    st, j, _ = a.req(INV + '/uyumsoft/check', 'POST', {}); ok('a refused password says so', st == 502 and 'kabul edilmedi' in j['error'], j)
    ok('…and is shown on the screen', 'kabul edilmedi' in a.req(INV)[1]['uyumsoft']['broken']['error'])
    US['pass'] = 'WSPASS'; ok('checking again clears it', a.req(INV + '/uyumsoft/check', 'POST', {})[0] == 200 and a.req(INV)[1]['uyumsoft']['broken'] is None)

    # ---------- a consumer bought online: e-Arşiv with the internet sale ----------
    tok1 = buy([{'typeId': ga, 'qty': 2}], 'ada@x.com')
    i1 = of(tok1)[0]; ok('the paid order waits in the Uyumsoft queue', i1['provider'] == 'uyumsoft' and i1['status'] == 'queued' and i1['total'] == 2520, i1)
    r = run(); i1 = of(tok1)[0]
    ok('the run sends it and Uyumsoft numbers it from the series', r['issued'] == 0 and i1['status'] == 'working' and i1['number'] == 'OFR2026000000001' and i1['doc'] == 'e-arsiv' and len(i1['p']['id']) == 36, (r, i1))
    v = US['invoices'][i1['p']['id']]
    ok('e-Arşiv for a consumer: 11111111111, first and family name, no tax office', v['scenario'] == 'eArchive' and v['buyerId'] == '11111111111' and v['buyerScheme'] == 'TCKN' and (v['first'], v['family']) == ('Ada Nur', 'Yılmaz') and v['taxOffice'] == '' and v['target'] == {'VknTckn': '11111111111', 'Title': 'Ada Nur Yılmaz'}, v)
    ok('a sole proprietorship sells under its owner’s TCKN: owner as the person, trade name as the name', v['seller'] == ('TCKN', 'Deniz', 'Kaya', 'Deniz Kaya Organizasyon'), v['seller'])
    ok('internet sale: site, iyzico, payment type and time', v['internet'] and v['internet']['PaymentType'] == 'ODEMEARACISI' and v['internet']['PaymentMidierName'] == 'iyzico' and v['internet']['WebAddress'].startswith('https://') and 'T' in v['internet']['PaymentDate'], v['internet'])
    ok('lines and KDV as paid: 2 tickets and the fee, totals add up', [(l[0].split(' · ')[-1], l[1], l[2], l[3], l[4]) for l in v['lines']] == [('General', 2, 2000.0, 400.0, 20.0), ('Hizmet bedeli', 1, 100.0, 20.0, 20.0)] and v['total'] == 2520 and v['tax'] == 420, v['lines'])
    ok('the order and event are noted, the record is the local document id', v['order'] == i1['orderNo'] and v['notes'][0].startswith('Sipariş ' + i1['orderNo']) and 'Uyum Gecesi' in v['notes'][0] and v['local'] == i1['key'], (v['notes'], v['local']))
    ok('no buyer link while Uyumsoft is still signing it', order(tok1)['invoices'] == [])
    st, j, _ = a.req(INV + '/' + i1['key'] + '/mark', 'POST', {'number': 'OFR2026000000099'}); ok('cannot be marked by hand while Uyumsoft works on it', st == 409, j)
    r = run(); i1 = of(tok1)[0]
    ok('next run: on its way to GİB, PDF kept, issued', r['issued'] == 1 and i1['status'] == 'issued' and i1['hasPdf'] and i1['p']['state'] == 'SentToGib', (r, i1))
    ok('the buyer sees the invoice on the order page', order(tok1)['invoices'] == [{'no': 'OFR2026000000001', 'url': '/api/public/invoice?t=' + tok1 + '&k=sale'}], order(tok1)['invoices'])
    st, body, h = anon.req('/api/public/invoice?t=' + tok1 + '&k=sale', raw=True)
    ok('the link opens the PDF itself, not a third-party page', st == 200 and h['content-type'] == 'application/pdf' and body.startswith('%PDF-') and 'OFR2026000000001' in body and 'no-store' in h['cache-control'], (st, dict(h)))
    ok('one credit spent', US['credits'] == 239)

    # ---------- companies: e-Fatura when registered, e-Arşiv when not; abroad ----------
    tokc = buy([{'typeId': ga, 'qty': 1}], 'firma@x.com', name='Can Öz', invoice={'company': 'Kayıtlı A.Ş.', 'no': '9876543210', 'office': 'Kadıköy', 'address': 'Moda Cd. 5', 'city': 'İstanbul'})
    tokn = buy([{'typeId': ga, 'qty': 1}], 'kucuk@x.com', name='Ece Su', invoice={'company': 'Küçük Ltd.', 'no': '1234567890', 'office': 'Beşiktaş', 'address': 'Barbaros Blv. 9', 'city': 'İstanbul'})
    toka = buy([{'typeId': ga, 'qty': 1}], 'hans@x.de', name='Hans Müller', country='Germany', city='Berlin')
    ok('company details reached the records', of(tokc) and of(tokc)[0]['buyer']['kind'] == 'company' and of(tokn)[0]['buyer']['taxNo'] == '1234567890', of(tokc))
    run(); run()
    ic, inn, ia = of(tokc)[0], of(tokn)[0], of(toka)[0]
    vc, vn, va = US['invoices'][ic['p']['id']], US['invoices'][inn['p']['id']], US['invoices'][ia['p']['id']]
    ok('a company registered for e-Fatura gets an e-Fatura at its mailbox', ic['status'] == 'issued' and ic['doc'] == 'e-fatura' and vc['scenario'] == 'eInvoice' and vc['profile'] == 'TEMELFATURA' and vc['target']['Alias'] == 'urn:mail:defaultpk@kayitli.com' and vc['buyerScheme'] == 'VKN' and vc['taxOffice'] == 'Kadıköy' and vc['street'] == 'Moda Cd. 5', (ic, vc))
    ok('an unregistered company gets an e-Arşiv in its name', inn['doc'] == 'e-arsiv' and vn['scenario'] == 'eArchive' and vn['buyerId'] == '1234567890' and vn['buyerName'] == 'Küçük Ltd.', vn)
    ok('a buyer abroad: 2222222222 with the name and country', ia['doc'] == 'e-arsiv' and va['buyerId'] == '2222222222' and va['buyerScheme'] == 'VKN' and va['buyerName'] == 'Hans Müller' and va['country'] == 'Germany', va)

    # ---------- a send that ends without an answer is never invoiced twice ----------
    tokd = buy([{'typeId': ga, 'qty': 1}], 'drop@x.com', name='Kopan Bağlantı')
    US['drop'] = 'after'; n_before = len(sent()); run(); idd = of(tokd)[0]
    ok('Uyumsoft made it but the answer was lost: the record waits, marked as sent', idd['status'] == 'queued' and idd['p']['sending'] is True and len(sent()) == n_before + 1, idd)
    st, j, _ = a.req(INV + '/' + idd['key'] + '/mark', 'POST', {'number': 'OFR2026000000099'}); ok('…and cannot be marked by hand meanwhile', st == 409 and 'yanıt' in j['error'], j)
    run(); idd = of(tokd)[0]
    ok('the next run finds it by its ETTN instead of sending again', idd['status'] in ('working', 'issued') and len(sent()) == n_before + 1 and idd['number'] == US['invoices'][idd['p']['id']]['number'], (idd, len(sent())))
    run(); ok('…and finishes it', of(tokd)[0]['status'] == 'issued')
    toke = buy([{'typeId': ga, 'qty': 1}], 'drop2@x.com', name='Hiç Varmadı')
    US['drop'] = 'before'; n_before = len(sent()); run(); ie = of(toke)[0]
    ok('lost before Uyumsoft saw it: waits', ie['status'] == 'queued' and ie['p']['sending'] is True and len(sent()) == n_before, ie)
    run(); ie2 = of(toke)[0]
    ok('the next run sends it once, under the same ETTN', len(sent()) == n_before + 1 and ie2['status'] in ('working', 'issued') and ie2['p']['id'] == list(US['invoices'].keys())[-1], ie2)
    run()

    # ---------- refusals, credits, a status in error ----------
    tokr = buy([{'typeId': ga, 'qty': 1}], 'ref@x.com', name='Red Edilen')
    for k in range(3): US['refuse'] = 'Alıcı adresi geçersiz.'; run()
    ir = of(tokr)[0]; ok('a refusal stops after three tries, with Uyumsoft’s reason', ir['status'] == 'failed' and 'Alıcı adresi geçersiz' in ir['error'] and ir['attempts'] == 3, ir)
    ok('the screen counts it as a problem', a.req(INV)[1]['counts'].get('failed') == 1)
    st, j, _ = a.req(INV + '/' + ir['key'] + '/retry', 'POST', {}); ok('try again', st == 200 and j['invoice']['status'] == 'queued', j)
    run(); run(); ok('…goes through', of(tokr)[0]['status'] == 'issued')
    US['credits'] = 0; tokk = buy([{'typeId': ga, 'qty': 1}], 'kontor@x.com', name='Kontör Bitti')
    for k in range(4): run()
    ik = of(tokk)[0]; ok('credits ran out: the invoice waits (not failed) with the reason', ik['status'] == 'queued' and 'kontör' in ik['error'].lower(), ik)
    ok('the credits shown are refreshed', a.req(INV)[1]['uyumsoft']['credits'][0]['left'] == 0)
    hp = health(); codes = [p['code'] for p in hp]
    cw = [p for p in hp if p['code'] == 'uyumsoft-credit']
    ok('health warns that invoice credits ran out (archive storage in GB is not counted)', cw and cw[0]['tone'] == 'bad' and 'e-Arşiv: 0' in cw[0]['sub'] and 'Arşiv alanı' not in cw[0]['sub'], cw)
    US['credits'] = 100; run(); run(); ok('bought more: it goes through', of(tokk)[0]['status'] == 'issued')
    ok('…and while credits are low they are read after each invoice, so the warning goes by itself', a.req(INV)[1]['uyumsoft']['credits'][0]['left'] == 99 and 'uyumsoft-credit' not in [p['code'] for p in health()], a.req(INV)[1]['uyumsoft']['credits'])
    tokx = buy([{'typeId': ga, 'qty': 1}], 'err@x.com', name='Hatalı Fatura')
    US['next_status'] = 'Error'; run(); run(); ix = of(tokx)[0]
    ok('Uyumsoft reports the invoice in error: failed, with its message', ix['status'] == 'failed' and 'Error' in ix['error'] and 'alıcı adı eksik' in ix['error'], ix)
    old = ix['p']['id']; st, j, _ = a.req(INV + '/' + ix['key'] + '/retry', 'POST', {})
    ok('try again: a new invoice, the one in error is noted', st == 200 and j['invoice']['p'].get('id', '') == '' and j['invoice']['number'] == '' and 'hatalı fatura kaldı' in j['invoice']['note'], j)
    run(); run(); ix = of(tokx)[0]; ok('…issued under a new ETTN', ix['status'] == 'issued' and ix['p']['id'] != old, ix)

    # ---------- refunds ----------
    tokp = buy([{'typeId': ga, 'qty': 2}], 'iade@x.com', name='İade Eden')
    US['zip'] = True; run(); run(); US['zip'] = False
    ip = of(tokp)[0]; st, body, h = anon.req('/api/public/invoice?t=' + tokp + '&k=sale', raw=True)
    ok('a zipped PDF from Uyumsoft is unpacked', ip['status'] == 'issued' and body.startswith('%PDF-') and ip['number'] in body, body[:40])
    o2 = order(tokp)
    a.req(T + '/orders/' + ip['orderId'] + '/refund', 'POST', {'ticketIds': [o2['tickets'][0]['id']], 'notify': False})
    lp = of(tokp)
    ok('refund within the window: the e-Arşiv is cancelled in Uyumsoft', ip['p']['id'] in US['cancelled'] and [(y['kind'], y['status']) for y in lp] == [('sale', 'cancelled'), ('sale2', 'queued')] and lp[1]['total'] == 1260, [(y['kind'], y['status'], y['total']) for y in lp])
    run(); run(); lp = of(tokp)
    ok('…and issued again for what was kept', lp[1]['status'] == 'issued' and lp[1]['total'] == 1260 and US['invoices'][lp[1]['p']['id']]['total'] == 1260, lp[1])
    ok('the order page links only the invoice that stands', order(tokp)['invoices'] == [{'no': lp[1]['number'], 'url': '/api/public/invoice?t=' + tokp + '&k=sale2'}], order(tokp)['invoices'])
    ok('the cancelled one no longer opens', anon.req('/api/public/invoice?t=' + tokp + '&k=sale', raw=True)[0] == 404)
    oc = order(tokc); a.req(T + '/orders/' + ic['orderId'] + '/refund', 'POST', {'ticketIds': [oc['tickets'][0]['id']], 'notify': False})
    xc = of(tokc)[0]; ok('an e-Fatura is not cancelled from HQ: the return is listed for the accountant', xc['status'] == 'issued' and xc['open'] == 1260 and xc['p']['id'] not in US['cancelled'], xc)
    tokw = buy([{'typeId': ga, 'qty': 2}], 'w@x.com', name='Arada İade')
    run(); iw = of(tokw)[0]; ok('sent, Uyumsoft still working on it', iw['status'] == 'working', iw)
    ow = order(tokw); a.req(T + '/orders/' + iw['orderId'] + '/refund', 'POST', {'ticketIds': [ow['tickets'][0]['id']], 'notify': False})
    run(); lw = of(tokw)
    ok('a refund while it was being issued: cancelled once issued, made again for the rest', [(y['kind'], y['status']) for y in lw][:2] == [('sale', 'cancelled'), ('sale2', 'queued')] and lw[1]['total'] == 1260, [(y['kind'], y['status'], y['total']) for y in lw])
    run(); run(); ok('…issued', of(tokw)[1]['status'] == 'issued')

    # ---------- the password stops working ----------
    US['pass'] = 'changed'; tokb = buy([{'typeId': ga, 'qty': 1}], 'b@x.com', name='Bekleyen Kişi')
    for k in range(4): run()
    ib = of(tokb)[0]; ok('refused password: the invoice waits, not failed', ib['status'] == 'queued' and 'kabul edilmedi' in ib['error'], ib)
    ok('health says the Uyumsoft sign-in was refused', 'uyumsoft' in [p['code'] for p in health()])
    US['pass'] = 'WSPASS'; run(); run(); ok('fixed in Netlify: it goes through and the warning goes', of(tokb)[0]['status'] == 'issued' and a.req(INV)[1]['uyumsoft']['broken'] is None)

    # ---------- moving between methods, the CSV, the sample on the test system ----------
    a.req(INV + '/settings', 'PUT', {'mode': 'manual'}); tokm = buy([{'typeId': ga, 'qty': 1}], 'm@x.com', name='Elle Kesilen')
    ok('manual: waits for the accountant', of(tokm)[0]['status'] == 'manual' and of(tokm)[0]['provider'] == 'manual')
    a.req(INV + '/settings', 'PUT', {'mode': 'uyumsoft'}); mv = a.req(INV + '/move', 'POST', {})[1]
    ok('back to Uyumsoft: waiting records move to its queue', mv['moved'] == 1 and of(tokm)[0]['status'] == 'queued' and of(tokm)[0]['provider'] == 'uyumsoft', mv)
    run(); run(); ok('…and are issued', of(tokm)[0]['status'] == 'issued')
    st, txt_, _ = a.req(INV + '/export.csv?from=2000-01-01&to=2999-12-31', raw=True)
    ok('the CSV carries the ETTN, 11111111111 and 2222222222', st == 200 and 'ETTN' in txt_.splitlines()[0] and i1['p']['id'] in txt_ and '11111111111' in txt_ and '2222222222' in txt_, txt_[:300])
    n_test = len([v for v in US['invoices'].values() if v['user'] == 'Uyumsoft'])
    st, j, _ = a.req(INV + '/uyumsoft/sample', 'POST', {})
    tv = [v for v in US['invoices'].values() if v['user'] == 'Uyumsoft']
    ok('the sample goes to the test system with the public test account and an invented buyer', st == 200 and len(tv) == n_test + 1 and tv[-1]['first'] == 'Örnek' and tv[-1]['buyerId'] == '11111111111' and tv[-1]['series'] == '' and j['seller'] == 'Uyumsoft Test Firma' and j['number'].startswith('TST2026'), (st, j if st != 200 else {k: j[k] for k in j if k != 'pdf'}))
    ok('…and comes back with its PDF', base64.b64decode(j.get('pdf') or '')[:5] == b'%PDF-')
    sg=lambda: a.req(INV+'?status=')[1]['seriesGap']; g0=sg(); a.req(INV+'/settings','PUT',{'series':'ZZZ'}); g1=sg(); a.req(INV+'/settings','PUT',{'series':g1['got']}); ok('HQ says so when Uyumsoft numbers from another series than the one asked for', g1['want']=='ZZZ' and g1['number'].startswith(g1['got']) and sg() is None, (g0,g1))
    ok('the sample changed nothing in HQ', not [x for x in invs() if x['orderNo'].startswith('ORNEK')])
    ok('the run left its heartbeat: no stale-queue warning', 'invoice-run' not in [p['code'] for p in health()])
    ok('the stand-in found nothing Uyumsoft would refuse', not US['errors'], US['errors'][:5])
finally:
    srv.terminate(); mock.shutdown()
print('\n%d passed, %d failed' % (sum(R), len(R) - sum(R)))
sys.exit(0 if all(R) else 1)
