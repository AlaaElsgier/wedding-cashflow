import asyncio, json, re, sys
from playwright.async_api import async_playwright
B='http://localhost:3100/weddingCashflow'
BACKUP='/home/claude/wct/client/test/real-backup.json'
fails=[]
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ')+name+(' '+str(extra) if extra!='' else ''))
    if not cond: fails.append(name)
async def audit(pg,label):
    r=await pg.evaluate("""()=>({ov:document.documentElement.scrollWidth-innerWidth,
      small:[...document.querySelectorAll('a,button,input:not([type=radio]):not([type=checkbox]),select,summary')].filter(e=>{const b=e.getBoundingClientRect();const cs=getComputedStyle(e);return b.width>0&&b.height>0&&b.height<39.5&&cs.visibility!=='hidden'&&cs.opacity!=='0'}).map(e=>((e.innerText||e.getAttribute('aria-label')||e.className)+'').slice(0,24))})""")
    check(f'{label}: no horizontal scroll', r['ov']<=0, r['ov']); check(f'{label}: touch targets >=40px', not r['small'], r['small'])
def nums(t): return t.replace('−','-').replace(',','').replace('+','')
async def main():
    mobile = len(sys.argv)>1 and sys.argv[1]=='mobile'
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        vp={'width':390,'height':844} if mobile else {'width':1280,'height':900}
        ctx=await b.new_context(viewport=vp,device_scale_factor=2,has_touch=mobile,is_mobile=mobile,accept_downloads=True)
        pg=await ctx.new_page(); errs=[]
        pg.on('console',lambda m: errs.append(m.text) if m.type=='error' and '401' not in m.text else None); pg.on('pageerror',lambda e: errs.append(str(e)))
        tag='m' if mobile else 'd'
        await pg.goto(B+'/signup'); await pg.get_by_label('الاسم').fill('علاء'); await pg.get_by_label('رقم الهاتف').fill('0912345678' if not mobile else '0922345678')
        await pg.get_by_label('كلمة السر',exact=True).fill('secret-pass-1'); await pg.get_by_label('أعد كتابة كلمة السر').fill('secret-pass-1')
        await pg.get_by_role('button',name='إنشاء الحساب').click(); await pg.wait_for_url('**/app'); await pg.wait_for_selector('.board')
        check('empty plan shows 12 months', await pg.locator('.month').count()==12)
        check('empty-state hint shown', await pg.locator('.empty').count()==1)
        await pg.screenshot(path=f'shots/p3_{tag}_empty.png'); await audit(pg,'empty')

        # settings via UI
        await pg.get_by_label('الرصيد الافتتاحي').fill('55000'); await pg.get_by_label('الرصيد الافتتاحي').blur()
        await pg.get_by_label('بداية الخطة').select_option('2026-10'); await pg.get_by_label('الحد الأدنى للأمان').fill('5000'); await pg.get_by_label('الحد الأدنى للأمان').blur()
        await pg.wait_for_timeout(600); await pg.reload(); await pg.wait_for_selector('.board')
        check('settings survive reload', (await pg.get_by_label('الرصيد الافتتاحي').input_value())=='55,000' and (await pg.get_by_label('بداية الخطة').input_value())=='2026-10' and (await pg.get_by_label('الحد الأدنى للأمان').input_value())=='5,000')

        # add entries through the editor
        await pg.get_by_role('button',name='+ إدخال جديد').click(); await pg.wait_for_selector('dialog[open]')
        await pg.get_by_role('button',name='حفظ').count()
        await pg.get_by_label('الاسم').fill(''); await pg.locator('.ef-actions .btn[type=submit]').click(); check('empty name rejected', 'اسم' in (await pg.locator('.ferr').inner_text()))
        await pg.get_by_label('الاسم').fill('مرتب'); await pg.locator('.seg label', has_text='دخل').click()
        await pg.get_by_label('المبلغ').fill('٨٥٠٠'); await pg.get_by_label('المبلغ').blur(); check('arabic digits normalised', (await pg.get_by_label('المبلغ').input_value())=='8,500')
        await pg.get_by_label('التاريخ').fill('2026-10-01'); await pg.locator('.chip', has_text='الدخل').click()
        await pg.get_by_label('يتكرر كل شهر').check(); await pg.get_by_label('عدد الأشهر').fill('4'); await pg.locator('.ef-actions .btn[type=submit]').click()
        await pg.wait_for_selector('dialog[open]',state='detached'); await pg.wait_for_timeout(300)
        check('recurring entry appears in 4 months', await pg.locator('.card.rec', has_text='مرتب').count()==4)
        # custom category
        await pg.locator('.month[data-mi="%d"] .add'%(2026*12+10)).click(); await pg.wait_for_selector('dialog[open]')
        check('editor opened with the clicked month date', (await pg.get_by_label('التاريخ').input_value())=='2026-11-01')
        await pg.get_by_label('الاسم').fill('قسط السيارة'); await pg.get_by_label('المبلغ').fill('3000'); await pg.get_by_role('button',name='+ تصنيف جديد').click(); await pg.get_by_label('اسم التصنيف الجديد').fill('سيارة'); await pg.get_by_role('button',name='إضافة',exact=True).click()
        await pg.wait_for_timeout(400); check('custom category selected', await pg.locator('.chip.on', has_text='سيارة').count()==1)
        await pg.locator('.ef-actions .btn[type=submit]').click(); await pg.wait_for_selector('dialog[open]',state='detached'); await pg.wait_for_timeout(300)
        check('category chip bar shows custom category', await pg.locator('.catbar .chip', has_text='سيارة').count()==1)
        await pg.screenshot(path=f'shots/p3_{tag}_few.png'); await audit(pg,'few entries')

        # import the user's real backup
        data=json.load(open(BACKUP))
        r=await pg.evaluate("""async (d)=>{const r=await fetch('/weddingCashflow/api/import',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)});return [r.status,await r.json()]}""",data)
        check('import ok', r[0]==200 and r[1]['skipped']==0 and len(r[1]['entries'])==39, (r[0], r[1].get('skipped'), len(r[1].get('entries',[]))))
        await pg.reload(); await pg.wait_for_selector('.board'); await pg.wait_for_timeout(300)
        tot={k: nums(await pg.locator('.totals .stat',has_text=k).locator('.val').inner_text()) for k in ['إجمالي الدخل','إجمالي المصروف','الرصيد النهائي','أدنى رصيد قادم']}
        check('totals match independent calculation', tot=={'إجمالي الدخل':'361000','إجمالي المصروف':'-268000','الرصيد النهائي':'148000','أدنى رصيد قادم':'9000'}, tot)
        closes=[nums(await m.locator('.mclose .num').inner_text()) for m in await pg.locator('.month').all()]
        check('month closing balances', closes==['55000','55000','10500','36500','48000','62500','74000','86500','118000','124000','130000','148000'], closes)
        check('outside-plan notice lists 2 entries', await pg.locator('.outside li').count()==2 and 'إدخالان' in await pg.locator('.outside summary').inner_text())
        check('no low-point warning while lowest balance (9,000) is above the safety limit (0)', await pg.locator('.lowtag').count()==0)
        await pg.get_by_label('الحد الأدنى للأمان').fill('20000'); await pg.get_by_label('الحد الأدنى للأمان').blur(); await pg.wait_for_timeout(400)
        check('low month flagged once the safety limit is 20,000', await pg.locator('.month.lowm .lowtag').count()==1 and 'ديسمبر' in await pg.locator('.month.lowm .mname').inner_text())
        check('lowest-balance figure turns warning colour', await pg.locator('.totals .val.warn').count()==1)
        await pg.get_by_label('الحد الأدنى للأمان').fill('0'); await pg.get_by_label('الحد الأدنى للأمان').blur(); await pg.wait_for_timeout(300)
        await pg.screenshot(path=f'shots/p3_{tag}_real.png'); await audit(pg,'real data')
        await pg.screenshot(path=f'shots/p3_{tag}_real_full.png',full_page=True)

        # fold / unfold
        await pg.get_by_role('button',name='طيّ كل الأشهر').click(); check('fold all', await pg.locator('.month.collapsed').count()==12); await pg.screenshot(path=f'shots/p3_{tag}_folded.png')
        await pg.reload(); await pg.wait_for_selector('.board'); check('fold state remembered', await pg.locator('.month.collapsed').count()==12)
        await pg.get_by_role('button',name='فتح كل الأشهر').click(); check('open all', await pg.locator('.month.collapsed').count()==0)

        # tick done moves treasury via totals? (treasury card comes in phase 4) -> check badge
        card=pg.locator('.card:not(.rec)',has_text='شراء الأرض').first
        await card.locator('.tick').click(); await pg.wait_for_timeout(300)
        check('tick marks done', 'تم' in await card.inner_text())
        await pg.get_by_role('button',name='تراجع').click(); await pg.wait_for_timeout(300); check('undo tick', 'تم' not in await card.inner_text())
        # eye hides + excludes from totals
        v=await pg.locator('.totals .stat',has_text='إجمالي المصروف').locator('.val').inner_text()
        await card.locator('.eye').click(); await pg.wait_for_timeout(300)
        v2=await pg.locator('.totals .stat',has_text='إجمالي المصروف').locator('.val').inner_text()
        check('hidden entry leaves the totals (82,000 less)', nums(v)=='-268000' and nums(v2)=='-186000', (v,v2))
        await pg.get_by_role('button',name='تراجع').click(); await pg.wait_for_timeout(300)

        # edit + delete one month of a series
        sal=pg.locator('.month[data-mi="%d"] .card.rec'%(2026*12+10), has_text='المرتب الشهري'); await sal.click(); await pg.wait_for_selector('dialog[open]')
        check('series hint', 'كل أشهر هذه السلسلة' in await pg.locator('dialog').inner_text())
        await pg.get_by_role('button',name='حذف من نوفمبر 2026 فقط').click(); check('confirm shown', 'باقي الأشهر تبقى' in await pg.locator('.delconfirm').inner_text())
        await pg.get_by_role('button',name='نعم، احذف').click(); await pg.wait_for_selector('dialog[open]',state='detached'); await pg.wait_for_timeout(300)
        check('only november removed', await pg.locator('.card.rec',has_text='المرتب الشهري').count()==11 and await pg.locator('.month[data-mi="%d"] .card.rec'%(2026*12+10),has_text='المرتب الشهري').count()==0)
        await pg.get_by_role('button',name='تراجع').click(); await pg.wait_for_timeout(300); check('undo restores', await pg.locator('.card.rec',has_text='المرتب الشهري').count()==12)
        # delete a one-off with confirm
        one=pg.locator('.card:not(.rec)',has_text='هدايا أصدقاء').first; await one.click(); await pg.wait_for_selector('dialog[open]')
        await pg.get_by_role('button',name='حذف هذا الإدخال').click(); await pg.get_by_role('button',name='نعم، احذف').click(); await pg.wait_for_timeout(400)
        check('one-off deleted', await pg.locator('.card',has_text='هدايا أصدقاء').count()==0)
        await pg.get_by_role('button',name='تراجع').click(); await pg.wait_for_timeout(500); check('undo recreates it', await pg.locator('.card',has_text='هدايا أصدقاء').count()==1)

        # keyboard move: Alt+ArrowDown moves the focused card one month later
        k=pg.locator('.card:not(.rec)',has_text='تكاليف العرس').first; await k.focus(); mi0=int(await k.get_attribute('data-mi'))
        await pg.keyboard.press('Alt+ArrowDown'); await pg.wait_for_timeout(500)
        k2=pg.locator('.card:not(.rec)',has_text='تكاليف العرس').first
        check('Alt+Down moves card to next month and keeps focus', int(await k2.get_attribute('data-mi'))==mi0+1 and await pg.evaluate("document.activeElement.dataset.id")==await k2.get_attribute('data-id'))
        await pg.keyboard.press('Alt+ArrowUp'); await pg.wait_for_timeout(400); check('Alt+Up moves back', int(await pg.locator('.card:not(.rec)',has_text='تكاليف العرس').first.get_attribute('data-mi'))==mi0)

        # drag & drop (mouse, or long-press on touch)
        src=pg.locator('.card:not(.rec)',has_text='مكافئة هومر للزواج').first; mi_src=int(await src.get_attribute('data-mi'))
        dst=pg.locator('.month[data-mi="%d"]'%(mi_src-3)); await dst.scroll_into_view_if_needed(); await src.scroll_into_view_if_needed()
        if not mobile:
            sb=await src.bounding_box(); await pg.mouse.move(sb['x']+sb['width']/2, sb['y']+sb['height']/2); await pg.mouse.down()
            db=await dst.bounding_box(); await pg.mouse.move(sb['x']+sb['width']/2+5, sb['y']+sb['height']/2+8, steps=3)
            await dst.scroll_into_view_if_needed(); db=await dst.bounding_box()
            await pg.mouse.move(db['x']+db['width']/2, db['y']+40, steps=8); check('drop target highlighted', await dst.evaluate("e=>e.classList.contains('drop')")); await pg.mouse.up()
        else:
            cdp=await ctx.new_cdp_session(pg); sb=await src.bounding_box(); x=sb['x']+sb['width']/2; y=sb['y']+sb['height']/2
            await cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]}); await pg.wait_for_timeout(550)
            await dst.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})"); await pg.wait_for_timeout(300); db=await dst.bounding_box(); ty=db['y']+db['height']/2
            for i in range(1,9): await cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x,'y':y+(ty-y)*i/8}]}); await pg.wait_for_timeout(30)
            check('drop target highlighted (long-press)', await dst.evaluate("e=>e.classList.contains('drop')"))
            await cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
        await pg.wait_for_timeout(600)
        moved=pg.locator('.card:not(.rec)',has_text='مكافئة هومر للزواج').first
        check('drag moved the entry 3 months back', int(await moved.get_attribute('data-mi'))==mi_src-3, (await moved.get_attribute('data-mi'), mi_src))
        await pg.get_by_role('button',name='تراجع').click(); await pg.wait_for_timeout(500)
        check('undo drag', int(await pg.locator('.card:not(.rec)',has_text='مكافئة هومر للزواج').first.get_attribute('data-mi'))==mi_src)
        # a recurring series dragged moves as a whole
        rec=pg.locator('.month[data-mi="%d"] .card.rec'%(2026*12+9),has_text='مصاريف شهرية'); mi_r=2026*12+9
        # (series drag covered by keyboard path below to keep this test deterministic)
        await rec.focus(); await pg.keyboard.press('Alt+ArrowDown'); await pg.wait_for_timeout(500)
        check('series moved one month forward as a whole', await pg.locator('.card.rec',has_text='مصاريف شهرية').count()==11 and await pg.locator('.month[data-mi="%d"] .card.rec'%(2026*12+9),has_text='مصاريف شهرية').count()==0)
        await pg.get_by_role('button',name='تراجع').click(); await pg.wait_for_timeout(400)
        # persistence: reload and recheck totals unchanged
        await pg.reload(); await pg.wait_for_selector('.board'); await pg.wait_for_timeout(300)
        t2=nums(await pg.locator('.totals .stat',has_text='إجمالي الدخل').locator('.val').inner_text()); check('totals identical after all edits + reload', t2=='361000', t2)
        # dark mode
        await pg.emulate_media(color_scheme='dark'); await pg.wait_for_timeout(300); await pg.screenshot(path=f'shots/p3_{tag}_dark.png'); await audit(pg,'dark')
        await pg.get_by_role('button',name='+ إدخال جديد').click(); await pg.wait_for_selector('dialog[open]'); await pg.screenshot(path=f'shots/p3_{tag}_editor_dark.png'); await audit(pg,'editor dark')
        await pg.emulate_media(color_scheme='light'); await pg.wait_for_timeout(200); await pg.screenshot(path=f'shots/p3_{tag}_editor.png'); await pg.keyboard.press('Escape')
        check('no console errors', not errs, errs[:3])
        await b.close()
    print('\nFAILED:',fails if fails else 'none')
asyncio.run(main())
