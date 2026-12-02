import asyncio, json
from playwright.async_api import async_playwright
B='http://localhost:3100/weddingCashflow'
async def audit(pg,label):
    r=await pg.evaluate("""()=>({ov:document.documentElement.scrollWidth-innerWidth,
      small:[...document.querySelectorAll('a,button,input,select,summary')].filter(e=>{const b=e.getBoundingClientRect();return b.width>0&&b.height>0&&(b.height<40)&&getComputedStyle(e).visibility!=='hidden'}).map(e=>(e.innerText||e.id||e.tagName).slice(0,20))})""")
    print(f"{label}: overflow={r['ov']} small={r['small']}")
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        ctx=await b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,accept_downloads=True)
        pg=await ctx.new_page(); errs=[]
        pg.on('console',lambda m: errs.append(m.text) if m.type=='error' and '401' not in m.text else None); pg.on('pageerror',lambda e: errs.append(str(e)))
        await pg.goto(B+'/app/settings'); await pg.wait_for_url('**/login'); print('guard redirect ->',pg.url.replace(B,''))
        await pg.goto(B+'/signup'); await pg.wait_for_timeout(400); await audit(pg,'signup')
        await pg.get_by_role('button',name='إنشاء الحساب').click()
        print('empty errors:',await pg.locator('.ferr').all_inner_texts())
        await pg.get_by_label('الاسم').fill('علاء'); await pg.get_by_label('رقم الهاتف').fill('٠٩١٢٣٤٥٦٧٨')
        await pg.get_by_label('كلمة السر',exact=True).fill('secret-pass-1'); await pg.get_by_label('أعد كتابة كلمة السر').fill('different-1')
        await pg.get_by_role('button',name='إنشاء الحساب').click(); print('mismatch:',await pg.locator('.ferr').all_inner_texts())
        await pg.screenshot(path='shots/p2_signup_err.png')
        await pg.get_by_label('أعد كتابة كلمة السر').fill('secret-pass-1')
        await pg.get_by_role('button',name='إنشاء الحساب').click(); await pg.wait_for_url('**/app'); print('signup ->',pg.url.replace(B,''), '|', await pg.locator('h1').inner_text())
        cookies=await ctx.cookies(); c=[x for x in cookies if x['name']=='wct_sid'][0]; print('cookie httpOnly',c['httpOnly'],'sameSite',c['sameSite'],'path',c['path'])
        print('JS can read cookie:', await pg.evaluate("document.cookie.includes('wct_sid')"))
        await pg.reload(); await pg.wait_for_timeout(500); print('after reload still in app:', pg.url.replace(B,''))
        await pg.screenshot(path='shots/p2_home.png')
        await pg.get_by_role('link',name='الإعدادات').first.click(); await pg.wait_for_url('**/settings'); await pg.wait_for_timeout(300); await audit(pg,'settings')
        await pg.get_by_label('الاسم').fill('علاء الصغير'); await pg.get_by_label('رمز العملة').fill('LYD'); await pg.get_by_role('button',name='حفظ').click()
        await pg.wait_for_selector('.fok'); print('profile:',await pg.locator('.fok').first.inner_text())
        async with pg.expect_download() as d: await pg.get_by_role('button',name='تنزيل النسخة').click()
        dl=await d.value; path='/tmp/export.json'; await dl.save_as(path); data=json.load(open(path)); print('export:',data['user'],data['app'])
        await pg.get_by_label('كلمة السر الحالية').fill('wrong-wrong'); await pg.get_by_label('كلمة السر الجديدة').fill('new-secret-22'); await pg.get_by_label('أعد كتابة الجديدة').fill('new-secret-22')
        await pg.get_by_role('button',name='تغيير كلمة السر').click(); await pg.wait_for_selector('.ferr.box'); print('bad current:',await pg.locator('.ferr.box').first.inner_text())
        await pg.get_by_label('كلمة السر الحالية').fill('secret-pass-1'); await pg.get_by_role('button',name='تغيير كلمة السر').click(); await pg.wait_for_selector('.fok.box'); print('pw:',(await pg.locator('.fok.box').last.inner_text())[:40])
        await pg.screenshot(path='shots/p2_settings.png',full_page=True)
        await pg.get_by_role('button',name='خروج').click(); await pg.wait_for_url('**/login'); 
        await pg.goto(B+'/app'); await pg.wait_for_url('**/login'); print('after logout /app ->',pg.url.replace(B,''))
        await pg.get_by_label('رقم الهاتف').fill('0912345678'); await pg.get_by_label('كلمة السر').fill('secret-pass-1'); await pg.get_by_role('button',name='دخول',exact=True).click()
        await pg.wait_for_selector('.ferr.box'); print('old pw rejected:',await pg.locator('.ferr.box').inner_text())
        await pg.get_by_label('كلمة السر').fill('new-secret-22'); await pg.get_by_role('button',name='دخول',exact=True).click(); await pg.wait_for_url('**/app'); print('login new pw ok; name:',await pg.locator('h1').inner_text())
        await pg.goto(B+'/app/settings'); await pg.get_by_role('button',name='أريد حذف حسابي').click(); await pg.get_by_label('اكتب كلمة السر للتأكيد').fill('new-secret-22'); await pg.screenshot(path='shots/p2_delete.png')
        await pg.get_by_role('button',name='احذف حسابي نهائيًا').click(); await pg.wait_for_url(lambda u: u.rstrip('/')==B); print('deleted ->',pg.url.replace(B,'') or '/')
        await pg.goto(B+'/login'); await pg.get_by_label('رقم الهاتف').fill('0912345678'); await pg.get_by_label('كلمة السر').fill('new-secret-22'); await pg.get_by_role('button',name='دخول',exact=True).click(); await pg.wait_for_selector('.ferr.box'); print('deleted account cannot login:',await pg.locator('.ferr.box').inner_text())
        # dark + desktop snapshot of the login page
        d=await b.new_context(viewport={'width':1280,'height':800},color_scheme='dark'); q=await d.new_page(); await q.goto(B+'/login'); await q.wait_for_timeout(500); await q.screenshot(path='shots/p2_login_dark.png')
        print('console errors:',errs)
        await b.close()
asyncio.run(main())
