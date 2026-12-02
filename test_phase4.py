import asyncio, json, re, sys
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
      small:[...document.querySelectorAll('a,button,input:not([type=radio]):not([type=checkbox]),select,summary')].filter(e=>{const b=e.getBoundingClientRect();const cs=getComputedStyle(e);return b.width>0&&b.height>0&&b.height<39.5&&cs.visibility!=='hidden'&&cs.opacity!=='0'}).map(e=>((e.innerText||e.getAttribute('aria-label')||e.className)+'').slice(0,24))})""")
    check(f'{label}: no horizontal scroll', r['ov']<=0, r['ov']); check(f'{label}: touch targets >=40px', not r['small'], r['small'])
CONTRAST="""()=>{const cv=document.createElement('canvas');cv.width=cv.height=1;const cx=cv.getContext('2d',{willReadFrequently:true});
const rgb=c=>{cx.clearRect(0,0,1,1);cx.fillStyle='#000';cx.fillStyle=c;cx.fillRect(0,0,1,1);const d=cx.getImageData(0,0,1,1).data;return [d[0],d[1],d[2],d[3]/255]};
const lum=m=>{const f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)};return .2126*f(m[0])+.7152*f(m[1])+.0722*f(m[2])};
const bg=e=>{let layers=[];while(e){const c=rgb(getComputedStyle(e).backgroundColor);if(c[3]>0){layers.push(c);if(c[3]>=1)break}e=e.parentElement}let base=[255,255,255];for(const c of layers.reverse())base=base.map((v,i)=>c[i]*c[3]+v*(1-c[3]));return base};
return [...document.querySelectorAll('.tvault dd .num,.tvault .vnum .num,.tvault dt,.tvault .vsub,.health,.attn .cname,.attn .arow2 span,.attn .camt')].map(e=>{const a=lum(rgb(getComputedStyle(e).color)),b=lum(bg(e));const r=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);return [e.className||e.tagName,(e.innerText||'').slice(0,14),Math.round(r*10)/10]}).filter(x=>x[2]<4.5)}"""
async def main():
    mobile = len(sys.argv)>1 and sys.argv[1]=='mobile'
    tag='m' if mobile else 'd'
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        vp={'width':390,'height':844} if mobile else {'width':1280,'height':900}
        ctx=await b.new_context(viewport=vp,device_scale_factor=2,has_touch=mobile,is_mobile=mobile)
        pg=await ctx.new_page(); errs=[]
        pg.on('console',lambda m: errs.append(m.text) if m.type=='error' and '401' not in m.text else None); pg.on('pageerror',lambda e: errs.append(str(e)))
        await pg.clock.install(time='2026-12-20T10:00:00')
        await pg.goto(B+'/signup'); await pg.get_by_label('الاسم').fill('علاء'); await pg.get_by_label('رقم الهاتف').fill('0916660000' if not mobile else '0926660000')
        await pg.get_by_label('كلمة السر',exact=True).fill('secret-pass-1'); await pg.get_by_label('أعد كتابة كلمة السر').fill('secret-pass-1')
        await pg.get_by_role('button',name='إنشاء الحساب').click(); await pg.wait_for_url('**/app'); await pg.wait_for_selector('.board')
        # empty plan: vault shows zero, no banner, no attention list
        check('empty: vault shows 0', n(await pg.locator('.vnum').inner_text())==0)
        check('empty: no health banner and no attention list', await pg.locator('.health').count()==0 and await pg.locator('.attn').count()==0)
        data=json.load(open(BACKUP))
        r=await pg.evaluate("""async (d)=>{const r=await fetch('/weddingCashflow/api/import',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)});return r.status}""",data)
        await pg.reload(); await pg.wait_for_selector('.board'); await pg.wait_for_selector('.tvault')
        check('import ok', r==200)
        # today = 20 Dec 2026 (fixed clock)
        check('vault: treasury = opening balance (nothing ticked)', n(await pg.locator('.vnum').inner_text())==55000, await pg.locator('.vnum').inner_text())
        check('vault: says "until 20 ديسمبر 2026"', '20 ديسمبر 2026' in await pg.locator('.vsub').inner_text(), await pg.locator('.vsub').inner_text())
        check('health banner ok (limit 0, low point 9,000 on 9 Dec is in the past)', 'ok' in (await pg.locator('.health').get_attribute('class')))
        rows=pg.locator('.attn li'); cnt=await rows.count()
        check('attention list present with late items', cnt>0, cnt)
        summ=await pg.locator('.attn summary').inner_text()
        check('summary names late items', 'متأخر' in summ, summ)
        check('every row is marked late or today', await pg.locator('.attn li .badge').count()==cnt)
        if not await pg.locator('.attn').evaluate('e=>e.open'): await pg.locator('.attn summary').click()
        await pg.screenshot(path=f'shots/p4_{tag}_top.png')
        await audit(pg,'phase4 top'); lowc=await pg.evaluate(CONTRAST); check('contrast >= 4.5 in vault, banner and attention list (light)', not lowc, lowc)
        # tick the first late row
        first=rows.first; amt=n(await first.locator('.camt').inner_text()); name=await first.locator('.cname').inner_text()
        before=n(await pg.locator('.vnum').inner_text())
        await first.locator('.tick').click(); await pg.wait_for_timeout(200)
        after=n(await pg.locator('.vnum').inner_text())
        check('tick on late row moves treasury by the row amount', after==before+amt, (before,amt,after))
        check('tick removes the row', await pg.locator('.attn li').count()==cnt-1 if cnt>1 else await pg.locator('.attn').count()==0)
        eq=[n(x) for x in await pg.locator('.veq dd').all_inner_texts()]
        check('vault equation: opening + done-in - done-out = treasury', eq[0]+eq[1]-eq[2]==after, eq)
        # undo from the toast
        await pg.locator('.toast button').click(); await pg.wait_for_timeout(200)
        check('undo restores treasury and row', n(await pg.locator('.vnum').inner_text())==before and await pg.locator('.attn li').count()==cnt)
        # eye on a card removes it from the late list
        # (open a month card of the first row's name and hide it)
        card=pg.locator('.card', has_text=name).first
        await card.locator('.eye').click(); await pg.wait_for_timeout(200)
        check('hiding an entry drops its occurrences from the attention list', await pg.locator('.attn li', has_text=name).count()==0)
        await pg.locator('.toast button').click(); await pg.wait_for_timeout(200)
        check('undo hide brings it back', await pg.locator('.attn li', has_text=name).count()>=1)
        # safety limit → warning state
        await pg.clock.install(time='2026-12-01T10:00:00') if False else None
        await pg.get_by_label('الحد الأدنى للأمان').fill('20000'); await pg.get_by_label('الحد الأدنى للأمان').blur(); await pg.wait_for_timeout(300)
        cls=await pg.locator('.health').get_attribute('class')
        check('limit 20,000 above the upcoming low point turns the banner amber and mentions the limit', 'low' in cls.split() and 'حدّ الأمان' in await pg.locator('.health').inner_text(), (cls, await pg.locator('.health').inner_text()))
        # open the row's editor from the attention list
        await pg.locator('.attn li .arow').first.click(); await pg.wait_for_selector('dialog[open]')
        check('clicking a row opens its editor', await pg.locator('dialog[open] #ef-title').count()==1)
        await pg.keyboard.press('Escape'); await pg.wait_for_selector('dialog[open]',state='detached')
        # month badges
        check('current month is tagged', await pg.locator('.month.curm').count()==1 and 'ديسمبر' in await pg.locator('.month.curm .mname').inner_text())
        # complete a whole month: pick the month with the fewest un-ticked counted cards, tick them all
        mi=await pg.evaluate("""()=>{let best=null;for(const m of document.querySelectorAll('.month:not(.collapsed)')){const t=[...m.querySelectorAll('.card:not(.off) .tick[aria-pressed=false]')];const pr=m.querySelector('.mprog');if(!pr||!t.length)continue;if(!best||t.length<best[1])best=[m.dataset.mi,t.length]}return best}""")
        check('found a month to complete', mi is not None, mi)
        mon=pg.locator(f'.month[data-mi="{mi[0]}"]')
        check('that month is not yet marked complete', await mon.locator('.badge.done', has_text='مكتمل').count()==0)
        for _ in range(mi[1]):
            await mon.locator('.card:not(.off) .tick[aria-pressed=false]').first.click(); await pg.wait_for_timeout(150)
        check('ticking every counted item tags the month "مكتمل"', await mon.locator('.badge.done', has_text='مكتمل').count()==1, await mon.locator('.mtags').inner_text())
        # make a deficit: add a huge expense in the future
        await pg.get_by_role('button',name='+ إدخال جديد').click(); await pg.wait_for_selector('dialog[open]')
        await pg.get_by_label('الاسم').fill('مصروف كبير'); await pg.get_by_label('المبلغ').fill('900000'); await pg.get_by_label('التاريخ').fill('2027-03-01')
        await pg.locator('.ef-actions .btn[type=submit]').click(); await pg.wait_for_selector('dialog[open]',state='detached'); await pg.wait_for_timeout(300)
        cls=await pg.locator('.health').get_attribute('class'); txt=await pg.locator('.health').inner_text()
        check('deficit shows red banner naming the item and date', 'neg' in cls.split() and 'تحذير' in txt and '−' in txt and ' مارس' in txt, (cls,txt))
        await pg.screenshot(path=f'shots/p4_{tag}_neg.png')
        await audit(pg,'phase4 deficit')
        # reload keeps everything
        await pg.reload(); await pg.wait_for_selector('.tvault')
        check('after reload the banner is still red', 'neg' in await pg.locator('.health').get_attribute('class'))
        # dark mode
        await pg.emulate_media(color_scheme='dark'); await pg.wait_for_timeout(200)
        await pg.screenshot(path=f'shots/p4_{tag}_dark.png'); await audit(pg,'phase4 dark'); lowd=await pg.evaluate(CONTRAST); check('contrast >= 4.5 (dark)', not lowd, lowd)
        check('no console errors', not errs, errs[:3])
        await b.close()
    print('FAILED:', fails or 'none')
asyncio.run(main())
