import asyncio, json, re, subprocess, sys
from playwright.async_api import async_playwright
B='http://localhost:3100/weddingCashflow'
BACKUP='/home/claude/wct/client/test/real-backup.json'
fails=[]
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ')+name+(' '+str(extra) if extra!='' else ''))
    if not cond: fails.append(name)
def n(t): return int(re.sub(r'[^\d-]','',t.replace('−','-').replace('+','')) or 0)
async def audit(pg,label):
    r=await pg.evaluate("""()=>({ov:document.documentElement.scrollWidth-innerWidth,
      small:[...document.querySelectorAll('a,button,input:not([type=radio]):not([type=checkbox]),select,summary,[role=tab]')].filter(e=>{const b=e.getBoundingClientRect();const cs=getComputedStyle(e);return b.width>0&&b.height>0&&b.height<39.5&&cs.visibility!=='hidden'&&cs.opacity!=='0'&&!e.closest('.skip')}).map(e=>((e.innerText||e.getAttribute('aria-label')||e.className)+'').slice(0,24))})""")
    check(f'{label}: no horizontal scroll', r['ov']<=0, r['ov']); check(f'{label}: touch targets >=40px', not r['small'], r['small'])
async def server_plan(pg):
    return await pg.evaluate("""async()=>{const r=await fetch('/weddingCashflow/api/plan');return r.json()}""")
async def main():
    mobile = len(sys.argv)>1 and sys.argv[1]=='mobile'
    tag='m' if mobile else 'd'; phone='0916660001' if not mobile else '0926660001'
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        vp={'width':390,'height':844} if mobile else {'width':1280,'height':900}
        ctx=await b.new_context(viewport=vp,device_scale_factor=2,has_touch=mobile,is_mobile=mobile)
        pg=await ctx.new_page(); errs=[]; dialogs=[]
        pg.on('console',lambda m: errs.append(m.text) if m.type=='error' and '401' not in m.text and 'ERR_INTERNET_DISCONNECTED' not in m.text and 'Failed to load resource' not in m.text else None); pg.on('pageerror',lambda e: errs.append(str(e)))
        async def on_dialog(d): dialogs.append(d.message); await d.dismiss()
        pg.on('dialog',lambda d: asyncio.ensure_future(on_dialog(d)))
        await pg.goto(B+'/signup'); await pg.get_by_label('الاسم').fill('علاء'); await pg.get_by_label('رقم الهاتف').fill(phone)
        await pg.get_by_label('كلمة السر',exact=True).fill('secret-pass-1'); await pg.get_by_label('أعد كتابة كلمة السر').fill('secret-pass-1')
        await pg.get_by_role('button',name='إنشاء الحساب').click(); await pg.wait_for_url('**/app'); await pg.wait_for_selector('.board')
        data=json.load(open(BACKUP))
        await pg.evaluate("""async (d)=>{await fetch('/weddingCashflow/api/import',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)})}""",data)
        await pg.reload(); await pg.wait_for_selector('.board')
        # --- PWA basics
        man=await pg.evaluate("""async()=>{const l=document.querySelector('link[rel=manifest]');const r=await fetch(l.href);const j=await r.json();const ic=await Promise.all(j.icons.map(async i=>(await fetch(new URL(i.src,l.href))).status));return {ok:r.ok,j,ic,apple:!!document.querySelector('link[rel=apple-touch-icon]')}}""")
        check('manifest: rtl, arabic, standalone, in-scope start_url, icons load', man['ok'] and man['j']['dir']=='rtl' and man['j']['lang']=='ar' and man['j']['display']=='standalone' and man['ic']==[200,200,200] and man['apple'], man['ic'])
        await pg.evaluate("navigator.serviceWorker.ready.then(()=>1)"); await pg.wait_for_timeout(1500)
        cached=await pg.evaluate("""async()=>{const ks=await caches.keys();const c=await caches.open(ks.find(k=>k.startsWith('wct-shell-')));return {n:ks.length,keys:(await c.keys()).map(r=>new URL(r.url).pathname)}}""")
        check('service worker active with one cache holding index, js, css, fonts', cached['n']==1 and any(k.endswith('.js') for k in cached['keys']) and any(k.endswith('.css') for k in cached['keys']) and any(k.endswith('.woff2') for k in cached['keys']) and '/weddingCashflow/' in cached['keys'], cached['keys'][:12])
        check('api calls are never cached', not any('/api/' in k for k in cached['keys']))
        # --- go offline and reload: must open from the device
        before=await server_plan(pg); nb=len(before['entries'])
        await ctx.set_offline(True)
        await pg.reload(); await pg.wait_for_selector('.board', timeout=15000)
        check('offline reload opens the board with the saved plan', await pg.locator('.card').count()>=nb-3 and n(await pg.locator('.vnum').inner_text())==55000, await pg.locator('.card').count())
        bar=pg.locator('.syncbar.off'); check('offline banner shown', await bar.count()==1 and 'جهازك' in await bar.inner_text(), await bar.inner_text() if await bar.count() else '')
        await pg.screenshot(path=f'shots/p6_{tag}_offline.png'); await audit(pg,'offline board')
        # --- edits while offline
        await pg.get_by_label('الحد الأدنى للأمان').fill('4000'); await pg.get_by_label('الحد الأدنى للأمان').blur(); await pg.wait_for_timeout(300)
        first=pg.locator('.card:not(.off)').first; fname=(await first.locator('.cname, .rname').first.inner_text()).strip()
        await first.locator('.tick').click(); await pg.wait_for_timeout(200)
        await pg.get_by_role('button',name='+ إدخال جديد').click(); await pg.wait_for_selector('dialog[open]')
        await pg.get_by_label('الاسم').fill('بند أُضيف دون اتصال'); await pg.get_by_label('المبلغ').fill('1234'); await pg.get_by_label('التاريخ').fill('2027-02-03')
        await pg.locator('.ef-actions .btn[type=submit]').click(); await pg.wait_for_selector('dialog[open]',state='detached'); await pg.wait_for_timeout(300)
        check('offline: new entry appears at once', await pg.locator('.card',has_text='بند أُضيف دون اتصال').count()==1)
        # edit the new (still temporary) entry, then delete another existing one
        await pg.locator('.card',has_text='بند أُضيف دون اتصال').locator('.cname').first.click(); await pg.wait_for_selector('dialog[open]')
        await pg.get_by_label('المبلغ').fill('4321'); await pg.locator('.ef-actions .btn[type=submit]').click(); await pg.wait_for_selector('dialog[open]',state='detached'); await pg.wait_for_timeout(300)
        vname='جمعية أبلة نجاح 1'; victim=pg.locator('.card',has_text=vname).first
        await victim.locator('.cname, .rname').first.click(); await pg.wait_for_selector('dialog[open]')
        await pg.get_by_role('button',name=re.compile('حذف من كل الأشهر|حذف هذا الإدخال')).first.click(); await pg.get_by_role('button',name='نعم، احذف').click(); await pg.wait_for_selector('dialog[open]',state='detached'); await pg.wait_for_timeout(300)
        pend=n(await pg.locator('.syncbar.off b').first.inner_text()); check('offline: pending counter shows the queued changes (>=4)', pend>=4, pend)
        # reload offline keeps edits and queue
        await pg.reload(); await pg.wait_for_selector('.board')
        check('offline reload keeps the unsent edits', await pg.locator('.card',has_text='بند أُضيف دون اتصال').count()==1 and n(await pg.locator('.syncbar.off b').first.inner_text())==pend)
        # logging out with unsent changes asks first (dialog is dismissed by the test → stay signed in)
        await pg.get_by_role('button',name='خروج').click(); await pg.wait_for_timeout(300)
        check('logout with unsent edits warns and stays signed in when declined', len(dialogs)==1 and 'لم تُرسل' in dialogs[0] and await pg.locator('.board').count()==1, dialogs)
        # --- back online
        await ctx.set_offline(False); await pg.wait_for_timeout(500)
        try: await pg.wait_for_selector('.syncbar', state='detached', timeout=8000)
        except Exception:
            await pg.clock.run_for(31000) if False else None
            await pg.evaluate("window.dispatchEvent(new Event('online'))"); await pg.wait_for_selector('.syncbar', state='detached', timeout=15000)
        check('online: banner disappears after sync', await pg.locator('.syncbar').count()==0)
        sp=await server_plan(pg); names=[e['name'] for e in sp['entries']]
        new=[e for e in sp['entries'] if e['name']=='بند أُضيف دون اتصال']
        check('server received the new entry once, with the later edit (4321)', len(new)==1 and new[0]['amount']==4321, new)
        check('server removed the deleted entry', not any(e['name']==vname for e in sp['entries']) or sum(1 for e in sp['entries'] if e['name']==vname)<sum(1 for e in before['entries'] if e['name']==vname), vname)
        check('server has the safety limit 4000', sp['plan']['buffer']==4000, sp['plan'])
        check('server has the tick', any(e['done'] for e in sp['entries'] if e['name']==fname), fname)
        check('entry count = before +1 -1', len(sp['entries'])==nb, (len(sp['entries']),nb))
        await pg.reload(); await pg.wait_for_selector('.board')
        check('after reload the screen equals the server (no duplicate of the new entry)', await pg.locator('.card',has_text='بند أُضيف دون اتصال').count()==1)
        # --- offline settings page + report still reachable
        await ctx.set_offline(True)
        await pg.goto(B+'/app/report'); await pg.wait_for_selector('.rpt .rsum', timeout=15000); check('offline: the PDF report page opens', True)
        await pg.goto(B+'/app'); await pg.wait_for_selector('.board', timeout=15000)
        await ctx.set_offline(False); await pg.wait_for_timeout(400)
        # --- admin
        check('non-admin sees no admin link', await pg.get_by_role('link',name='الإدارة').count()==0)
        await pg.goto(B+'/app/admin'); await pg.wait_for_selector('.adm .ferr'); check('non-admin gets "for admin only"', 'للمسؤول' in await pg.locator('.adm .ferr').inner_text())
        subprocess.run(['mysql','-uroot','-e',f"UPDATE wct_dev.users SET role='admin' WHERE phone='218{phone[1:]}'"],check=True)
        await pg.goto(B+'/app'); await pg.wait_for_selector('.board'); await pg.reload(); await pg.wait_for_selector('.board')
        check('admin sees the link', await pg.get_by_role('link',name='الإدارة').count()==1)
        await pg.get_by_role('link',name='الإدارة').click(); await pg.wait_for_selector('.adm-grid')
        txt=await pg.locator('.adm').inner_text()
        check('admin page shows numbers and no personal data', 'الحسابات' in txt and 'علاء' not in txt and phone not in txt and 'بند أُضيف' not in txt)
        await pg.screenshot(path=f'shots/p6_{tag}_admin.png',full_page=True); await audit(pg,'admin')
        # --- logout online clears this device's copy
        keys=await pg.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('wct-cache')||k.startsWith('wct-queue')||k==='wct-user')")
        check('device holds a copy while signed in', len(keys)>=2, keys)
        await pg.get_by_role('button',name='خروج').click(); await pg.wait_for_url('**/login',timeout=8000) if False else await pg.wait_for_timeout(600)
        keys2=await pg.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('wct-cache')||k.startsWith('wct-queue')||k==='wct-user')")
        check('after logout nothing of the plan stays on the device', keys2==[], keys2)
        check('no unexpected console errors', not errs, errs[:3])
        await b.close()
    print('FAILED:', fails or 'none')
asyncio.run(main())
