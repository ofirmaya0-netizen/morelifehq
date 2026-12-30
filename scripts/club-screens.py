# Photographs the member's app for /members-club, on the sample member (lib/club-demo.mjs):
#   python3 scripts/club-screens.py http://localhost:8888 '/member?t=…'      (needs playwright and Pillow)
import io, os, sys
from itertools import count
from playwright.sync_api import sync_playwright
from PIL import Image
base, path = sys.argv[1:3]; OUT = 'site/img/club/'; os.makedirs(OUT, exist_ok=True)
WORDS = {'tr': {'Örnek: Şu An': 'Cumartesi gecesi', 'Örnek: Geçen Gece': 'Geçen cuma', 'Örnek Üye': 'Senin adın', 'Arkestra': 'Akşam yemeği', 'Örnek Konser': 'Konser', 'Örnek Gece': 'Yeni yıl gecesi', 'Salonun sessiz tarafı.': 'Salonun sessiz tarafı.'},
         'en': {'Örnek: Şu An': 'Saturday night', 'Örnek: Geçen Gece': 'Last Friday', 'Örnek Üye': 'Your name', 'Arkestra': 'Dinner', 'Örnek Konser': 'Concert', 'Örnek Gece': 'New Year night', '20:00, pencere kenarı': '20:00, by the window', 'Salonun sessiz tarafı.': 'The quiet side of the room.'}}
FIX = '''w=>{const t=document.createTreeWalker(document.body,4);while(t.nextNode()){const n=t.currentNode;for(const k in w)if(n.data.includes(k))n.data=n.data.split(k).join(w[k])}
 for(const x of document.querySelectorAll('main *'))if(/^(Ayın bülteni|The month’s letter|The monthly letter)/.test(x.textContent.trim())===false&&x.tagName==='BUTTON'&&/bülten|letter/i.test(x.textContent))x.style.display='none'}'''
with sync_playwright() as p:
    b = p.chromium.launch()
    for L in ('tr', 'en'):
        c = b.new_context(viewport={'width': 390, 'height': 800}, device_scale_factor=2, reduced_motion='reduce', timezone_id='Europe/Istanbul'); g = c.new_page(); n = count()
        g.add_init_script("localStorage.setItem('ml-lang','%s')" % L)
        c.route('**://images.unsplash.com/**', lambda r, _q: r.fulfill(path='site/img/photos/community-0%d.jpg' % (next(n) % 8 + 1)))
        g.goto(base + path); g.wait_for_timeout(2500)
        for i, k in ((0, 'nights'), (1, 'card'), (2, 'keys')):
            g.query_selector_all('.tabs button')[i].click(); g.wait_for_timeout(1300); g.evaluate(FIX, WORDS[L]); g.wait_for_timeout(200)
            Image.open(io.BytesIO(g.screenshot())).convert('RGB').save(OUT + k + '-' + L + '.webp', quality=86, method=6)
        c.close()
