# The fingerprint sign-in in a real browser (python3 tests/passkey_ui.py). Needs Playwright + Chromium; the fingerprint
# reader is Chromium's own virtual authenticator, so the page's WebAuthn code runs exactly as it does on a Mac with Touch ID.
import sys, os, asyncio
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *
from playwright.async_api import async_playwright
SHOT=os.environ.get('SHOTS','')
async def main():
    srv=start()
    try:
      async with async_playwright() as p:
        b=await p.chromium.launch(); errs=[]
        ctx=await b.new_context(viewport={'width':1360,'height':900}); pg=await ctx.new_page()
        pg.on('pageerror',lambda e: errs.append(str(e))); pg.on('console',lambda m: errs.append('console: '+m.text) if m.type=='error' and 'favicon' not in m.text and 'Failed to load resource' not in m.text else None)
        async def shot(n):
            if SHOT: await pg.screenshot(path=SHOT+'/'+n+'.png')
        cdp=await ctx.new_cdp_session(pg); await cdp.send('WebAuthn.enable')
        aid=(await cdp.send('WebAuthn.addVirtualAuthenticator',{'options':{'protocol':'ctap2','transport':'internal','hasResidentKey':True,'hasUserVerification':True,'isUserVerified':True,'automaticPresenceSimulation':True}}))['authenticatorId']
        # first visit: password, authenticator set up, recovery codes
        await pg.goto(B+'/hq?view=etkinlikler'); await pg.wait_for_selector('#email')
        ok('sign-in page offers the fingerprint under the password', await pg.is_visible('#pk') and 'Parmak iziyle gir' in await pg.inner_text('#pk') and 'first' not in (await pg.get_attribute('#pkb','class') or '')); await shot('pk-01-login')
        await pg.click('#pk'); await pg.wait_for_selector('#pk-msg:not([hidden])'); ok('no device added yet: the page says so and stays', await pg.is_visible('#email'), await pg.inner_text('#pk-msg'))
        await pg.fill('#email','admin@example.com'); await pg.fill('#password','test-password-123'); await pg.click('#go')
        await pg.wait_for_selector('#sf:not([hidden])'); ok('the fingerprint button belongs to the first step only', not await pg.is_visible('#pk'))
        SECRETS['admin@example.com']=(await pg.inner_text('#s-key')).replace(' ','')
        await pg.fill('#s-code',next_code('admin@example.com')); await pg.wait_for_selector('#rc:not([hidden])'); await pg.check('#rc-ok'); await pg.click('#rc-go'); await pg.wait_for_selector('#nav .navi')
        # Güvenlik: add this device
        await pg.click('#sec'); await pg.wait_for_selector('#g-pkf'); ok('Güvenlik has the fingerprint card, off', 'Parmak iziyle giriş' in await pg.inner_text('#g-pk') and 'Kapalı' in await pg.inner_text('#g-pk')); await shot('pk-02-guvenlik')
        await pg.fill('#g-pkf-c','000000' if totp(SECRETS['admin@example.com'])!='000000' else '111111'); await pg.click('#g-pkf button'); await pg.wait_for_selector('#g-pkf-m:not(:empty)'); ok('a wrong code adds nothing', 'tutmadı' in await pg.inner_text('#g-pkf-m'))
        await pg.fill('#g-pkf-c',next_code('admin@example.com')); await pg.click('#g-pkf button'); await pg.wait_for_selector('.pkl li')
        ok('the device is listed after one touch', await pg.locator('.pkl li').count()==1 and '1 cihaz' in await pg.inner_text('#g-pk') and 'henüz kullanılmadı' in await pg.inner_text('.pkl'), await pg.inner_text('#g-pk')); await shot('pk-03-eklendi')
        ok('the browser remembers it has a fingerprint here', await pg.evaluate("localStorage.getItem('hq_pk')")=='1')
        ok('the authenticator holds one key for this address', len((await cdp.send('WebAuthn.getCredentials',{'authenticatorId':aid}))['credentials'])==1)
        # sign out: the page does not ask to sign straight back in; one click does
        await pg.keyboard.press('Escape'); await pg.evaluate("document.querySelector('[data-x]') && document.querySelector('[data-x]').click()")
        await pg.evaluate("document.getElementById('logout').click()"); await pg.wait_for_selector('#email'); await pg.wait_for_timeout(700)
        ok('after “Çıkış” the sign-in page waits, fingerprint first', await pg.is_visible('#email') and 'first' in await pg.get_attribute('#pkb','class') and 'ŞİFREYLE' in await pg.inner_text('#pk-or'), (await pg.is_visible('#email'), await pg.get_attribute('#pkb','class'), await pg.inner_text('#pk-or'))); await shot('pk-04-login-first')
        await pg.click('#pk'); await pg.wait_for_selector('#nav .navi'); ok('one click on the fingerprint opens HQ: no password, no code', '/hq' in pg.url)
        # a session that ran out: opening HQ asks for the fingerprint by itself and keeps the address
        await ctx.clear_cookies(); await pg.goto(B+'/hq?view=rsvp'); await pg.wait_for_selector('#nav .navi')
        ok('next visit: straight in with the fingerprint, same address', 'view=rsvp' in pg.url and (await pg.inner_text('#nav [aria-current=page]')).startswith('Başvurular'), pg.url)
        await pg.click('#sec'); await pg.wait_for_selector('.pkl li'); ok('Güvenlik shows the last sign-in', 'son giriş' in await pg.inner_text('.pkl')); await shot('pk-05-son-giris')
        # the finger is not recognised (cancelled prompt): the password form is still there
        await cdp.send('WebAuthn.setUserVerified',{'authenticatorId':aid,'isUserVerified':False}); await ctx.clear_cookies(); await pg.goto(B+'/hq'); await pg.wait_for_selector('#email'); await pg.wait_for_timeout(1200)
        ok('fingerprint not recognised: stays on the sign-in page, password still works', await pg.is_visible('#email') and not await pg.locator('#nav .navi').count())
        await cdp.send('WebAuthn.setUserVerified',{'authenticatorId':aid,'isUserVerified':True})
        # removing the device
        await pg.click('#pk'); await pg.wait_for_selector('#nav .navi'); await pg.click('#sec'); await pg.wait_for_selector('[data-pk-del]'); await pg.click('[data-pk-del]'); await pg.wait_for_selector('#m-ok'); await pg.click('#m-ok')
        await pg.wait_for_selector('#g-pk'); await pg.wait_for_function("!document.querySelector('.pkl li')")
        ok('removed: the card is off again and the browser forgets', 'Kapalı' in await pg.inner_text('#g-pk') and await pg.evaluate("localStorage.getItem('hq_pk')") is None)
        # a phone-sized screen
        await pg.set_viewport_size({'width':390,'height':780}); await ctx.clear_cookies(); await pg.goto(B+'/hq'); await pg.wait_for_selector('#pk'); await shot('pk-06-login-mobile')
        ok('sign-in page fits a phone', await pg.evaluate('document.documentElement.scrollWidth<=window.innerWidth'))
        ok('no JS errors', not errs, errs[:4])
        await b.close()
    finally:
        srv.terminate()
    print(sum(R),'/',len(R),'passed'); sys.exit(0 if all(R) else 1)
asyncio.run(main())
