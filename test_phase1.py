import asyncio
from playwright.async_api import async_playwright
URL='http://localhost:4173/weddingCashflow/'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs=[]
        for name,vw,vh,scheme in [('mobile',390,844,'light'),('desktop',1280,900,'light'),('dark-mobile',390,844,'dark')]:
            ctx = await b.new_context(viewport={'width':vw,'height':vh}, color_scheme=scheme, has_touch=(vw<500), is_mobile=(vw<500))
            pg = await ctx.new_page()
            pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.on('requestfailed', lambda r: errs.append('req '+r.url))
            await pg.goto(URL); await pg.wait_for_timeout(700)
            await pg.evaluate("document.fonts.ready")
            ov = await pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            small = await pg.evaluate("""[...document.querySelectorAll('a.btn,button')].map(e=>{const r=e.getBoundingClientRect();return [e.textContent.trim().slice(0,14)||e.getAttribute('aria-label')||'',Math.round(r.width),Math.round(r.height)]}).filter(x=>x[2]<40||x[1]<40)""")
            print(name,'h-overflow px:',ov,'| touch targets <40:',small[:6])
            await pg.screenshot(path=f'/home/claude/wct/shots/{name}.png', full_page=(name!='desktop'))
            if name=='mobile':
                v=lambda: pg.evaluate("document.querySelector('.vault .a').textContent")
                print('vault start:', await v())
                # tick salary March -> +4500
                await pg.click("button[aria-label='تم: الراتب في مارس']"); print('after tick Mar salary:', await v())
                # hide salary (all months) -> vault loses done salaries 4500*3
                await pg.click("button[aria-label='إخفاء الراتب']", force=True); print('after hide salary group:', await v())
                ends = await pg.evaluate("[...document.querySelectorAll('.mfoot .num')].map(e=>e.textContent)")
                print('month ends after hide:', ends)
                await pg.click("button[aria-label='إظهار الراتب']", force=True); print('after show again:', await v(), await pg.evaluate("[...document.querySelectorAll('.mfoot .num')].map(e=>e.textContent)"))
            await ctx.close()
        # routes
        ctx = await b.new_context(viewport={'width':390,'height':844}); pg=await ctx.new_page()
        for path in ['login','signup','privacy','terms','nonexistent']:
            await pg.goto(URL+path); await pg.wait_for_timeout(300)
            print(path,'->',pg.url.replace('http://localhost:4173',''), '|', (await pg.inner_text('h1'))[:30] if await pg.query_selector('h1') else '')
        print('errors:',errs)
        await b.close()
asyncio.run(main())
