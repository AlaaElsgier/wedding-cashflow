import asyncio, json, re, subprocess, sys, os, glob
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
CONTRAST="""(sel)=>{const cv=document.createElement('canvas');cv.width=cv.height=1;const cx=cv.getContext('2d',{willReadFrequently:true});
const rgb=c=>{cx.clearRect(0,0,1,1);cx.fillStyle='#000';cx.fillStyle=c;cx.fillRect(0,0,1,1);const d=cx.getImageData(0,0,1,1).data;return [d[0],d[1],d[2],d[3]/255]};
const lum=m=>{const f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)};return .2126*f(m[0])+.7152*f(m[1])+.0722*f(m[2])};
const bg=e=>{let layers=[];while(e){const c=rgb(getComputedStyle(e).backgroundColor);if(c[3]>0){layers.push(c);if(c[3]>=1)break}e=e.parentElement}let base=[255,255,255];for(const c of layers.reverse())base=base.map((v,i)=>c[i]*c[3]+v*(1-c[3]));return base};
const col=e=>getComputedStyle(e).color;
return [...document.querySelectorAll(sel)].map(e=>{const a=lum(rgb(e instanceof SVGElement?getComputedStyle(e).fill:col(e))),b=lum(bg(e));const r=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);return [e.getAttribute('class')||e.tagName,(e.textContent||'').slice(0,14),Math.round(r*10)/10]}).filter(x=>x[2]<4.5)}"""
CSEL='.chartcard h2,.clegend span,.cy,.cx,.cbuflab,.cbname,.cbval,.chartcard .ctbl summary,.hint'
async def main():
    mobile = len(sys.argv)>1 and sys.argv[1]=='mobile'
    tag='m' if mobile else 'd'
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        vp={'width':390,'height':844} if mobile else {'width':1280,'height':900}
        ctx=await b.new_context(viewport=vp,device_scale_factor=2,has_touch=mobile,is_mobile=mobile,accept_downloads=True)
        pg=await ctx.new_page(); errs=[]
        pg.on('console',lambda m: errs.append(m.text) if m.type=='error' and '401' not in m.text else None); pg.on('pageerror',lambda e: errs.append(str(e)))
        await pg.clock.install(time='2026-12-02T10:00:00')
        await pg.goto(B+'/signup'); await pg.get_by_label('الاسم').fill('علاء'); await pg.get_by_label('رقم الهاتف').fill('0917770000' if not mobile else '0927770000')
        await pg.get_by_label('كلمة السر',exact=True).fill('secret-pass-1'); await pg.get_by_label('أعد كتابة كلمة السر').fill('secret-pass-1')
        await pg.get_by_role('button',name='إنشاء الحساب').click(); await pg.wait_for_url('**/app'); await pg.wait_for_selector('.board')
        # empty plan → charts tab says so, report says so
        await pg.get_by_role('tab',name='الرسوم').click()
        check('empty: charts tab shows the empty message', await pg.locator('.chartempty.big').count()==1 and await pg.locator('svg.chart').count()==0)
        await pg.get_by_role('tab',name='الأشهر').click()
        data=json.load(open(BACKUP))
        r=await pg.evaluate("""async (d)=>{const r=await fetch('/weddingCashflow/api/import',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)});return r.status}""",data)
        await pg.reload(); await pg.wait_for_selector('.board'); check('import ok', r==200)
        # --- tabs
        tabs=pg.get_by_role('tab'); check('two tabs', await tabs.count()==2)
        check('board tab selected by default', await pg.get_by_role('tab',name='الأشهر').get_attribute('aria-selected')=='true')
        await pg.get_by_role('tab',name='الرسوم').click(); await pg.wait_for_selector('svg.chart')
        check('charts tab selected, board gone', await pg.get_by_role('tab',name='الرسوم').get_attribute('aria-selected')=='true' and await pg.locator('.board').count()==0)
        cards=pg.locator('.chartcard'); check('three chart cards', await cards.count()==3)
        # numbers in the tables agree with the plan
        balrows=await cards.nth(0).locator('.ctbl tbody tr td:last-child').all_text_contents()
        check('balance table: 12 months, last = 148,000', len(balrows)==12 and n(balrows[-1])==148000, balrows[-3:])
        check('balance table: closes match the real plan', [n(x) for x in balrows]==[55000,55000,10500,36500,48000,62500,74000,86500,118000,124000,130000,148000], balrows)
        flow=await cards.nth(1).locator('.ctbl tbody').evaluate("t=>[...t.rows].map(r=>[...r.cells].map(c=>c.textContent))")
        ins=sum(n(r[1]) for r in flow); outs=sum(n(r[2]) for r in flow)
        check('flow table sums = 361,000 in / 268,000 out', ins==361000 and outs==268000, (ins,outs))
        catvals=[n(x) for x in await cards.nth(2).locator('.cbval b').all_inner_texts()]
        check('category bars sum = total expenses and are sorted', sum(catvals)==268000 and catvals==sorted(catvals,reverse=True), catvals)
        # --- tooltips
        svg=pg.locator('svg.chart').first; await svg.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})"); await pg.wait_for_timeout(400); bb=await svg.bounding_box()
        async def poke(x,y):
            if mobile: await pg.touchscreen.tap(x,y)
            else: await pg.mouse.move(x,y)
        await poke(bb['x']+bb['width']*0.5, bb['y']+bb['height']*0.5); await pg.wait_for_timeout(150)
        tip=pg.locator('.chartwrap').first.locator('.ctip'); check('balance chart: tooltip appears with a date and a balance', await tip.count()==1 and 'الرصيد' in await tip.inner_text(), await tip.inner_text() if await tip.count() else '')
        tb=await tip.bounding_box(); wb=await pg.locator('.chartwrap').first.bounding_box()
        check('balance chart: tooltip stays inside the chart box', tb['x']>=wb['x']-1 and tb['x']+tb['width']<=wb['x']+wb['width']+1, (tb,wb))
        await poke(bb['x']+8, bb['y']+bb['height']*0.5); await pg.wait_for_timeout(100)
        check('balance chart: tooltip at the far edge stays inside', (lambda t,w: t and t['x']>=w['x']-1 and t['x']+t['width']<=w['x']+w['width']+1)(await tip.bounding_box(), wb))
        await (pg.touchscreen.tap(5,5) if mobile else pg.mouse.click(5,5)); await pg.wait_for_timeout(150)
        check('tapping outside closes the tooltip', await tip.count()==0)
        # keyboard
        await svg.focus(); await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(100)
        live=await pg.locator('.chartwrap').first.locator('[aria-live]').inner_text()
        check('keyboard: ArrowLeft steps forward and announces the balance', 'الرصيد' in live, live)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(100)
        check('keyboard: Escape closes the tooltip', await tip.count()==0)
        # flow chart tooltip
        fsvg=pg.locator('svg.chart').nth(1); await fsvg.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})"); await pg.wait_for_timeout(400); fb=await fsvg.bounding_box()
        await poke(fb['x']+fb['width']*0.45, fb['y']+fb['height']*0.4); await pg.wait_for_timeout(150)
        ft=pg.locator('.chartwrap').nth(1).locator('.ctip'); check('flow chart: tooltip shows a month with income and expense', await ft.count()==1 and 'دخل' in await ft.inner_text() and 'مصروف' in await ft.inner_text(), await ft.inner_text() if await ft.count() else '')
        await pg.screenshot(path=f'shots/p5_{tag}_charts.png',full_page=True)
        await audit(pg,'charts'); lc=await pg.evaluate(CONTRAST,CSEL); check('chart text contrast >= 4.5 (light)',not lc,lc)
        # --- view survives reload
        await pg.reload(); await pg.wait_for_selector('svg.chart'); check('reload keeps the charts view', await pg.get_by_role('tab',name='الرسوم').get_attribute('aria-selected')=='true')
        # --- hide an entry → charts drop it
        await pg.get_by_role('tab',name='الأشهر').click(); await pg.wait_for_selector('.board')
        card=pg.locator('.card:not(.off)',has_text='مصاريف شهرية').first
        await card.locator('.eye').click(); await pg.wait_for_timeout(200)
        await pg.get_by_role('tab',name='الرسوم').click(); await pg.wait_for_selector('svg.chart')
        c2=[n(x) for x in await pg.locator('.chartcard').nth(2).locator('.cbval b').all_inner_texts()]
        check('hidden entry leaves the category chart', sum(c2)<268000, sum(c2))
        await pg.get_by_role('tab',name='الأشهر').click(); await pg.locator('.toast button').click(); await pg.wait_for_timeout(200)
        # --- dark mode
        await pg.get_by_role('tab',name='الرسوم').click(); await pg.wait_for_selector('svg.chart')
        await pg.emulate_media(color_scheme='dark'); await pg.wait_for_timeout(200)
        ld=await pg.evaluate(CONTRAST,CSEL); check('chart text contrast >= 4.5 (dark)',not ld,ld)
        await pg.screenshot(path=f'shots/p5_{tag}_dark.png',full_page=True); await pg.emulate_media(color_scheme='light')
        # --- settings: Excel download
        await pg.goto(B+'/app/settings'); await pg.wait_for_selector('text=تقارير للقراءة والمشاركة')
        check('settings still offers JSON backup, Excel and the report', await pg.get_by_role('button',name='تنزيل النسخة (JSON)').count()==1 and await pg.get_by_role('button',name='تنزيل Excel').count()==1 and await pg.get_by_role('link',name='فتح تقرير PDF').count()==1)
        async with pg.expect_download() as dl: await pg.get_by_role('button',name='تنزيل Excel').click()
        d=await dl.value; path=f'/tmp/dl_{tag}.xlsx'; await d.save_as(path)
        check('excel file name', re.fullmatch(r'wedding-cashflow-2026-12-02\.xlsx', d.suggested_filename) is not None, d.suggested_filename)
        out=subprocess.run(['python3','-c',f"""
import openpyxl,json
wb=openpyxl.load_workbook('{path}');print(json.dumps({{'sheets':wb.sheetnames,'closes':[r[4] for r in list(wb['الأشهر'].iter_rows(values_only=True))[1:-1]],'moves':wb['الحركات'].max_row-1,'total_in':list(wb['الأشهر'].iter_rows(values_only=True))[-1][1]}}))"""],capture_output=True,text=True)
        x=json.loads(out.stdout); check('downloaded workbook opens and matches the plan', x['sheets']==['الملخص','الأشهر','الحركات','البنود'] and x['closes'][-1]==148000 and x['total_in']==361000 and x['moves']>=38, x)
        async with pg.expect_download() as dl2: await pg.get_by_role('button',name='تنزيل النسخة (JSON)').click()
        j=json.load(open(await (await dl2.value).path())); check('JSON backup still downloads', 'entries' in j or 'items' in j, list(j)[:5])
        await audit(pg,'settings')
        # --- report page
        await pg.get_by_role('link',name='فتح تقرير PDF').click(); await pg.wait_for_selector('.rpt .rsum'); await pg.wait_for_selector('.rpt svg.chart')
        txt=await pg.locator('.rpt').inner_text()
        check('report shows title, period, totals', 'خطة التدفق النقدي' in txt and 'أكتوبر 2026' in txt and '361,000' in txt and '268,000' in txt and '148,000' in txt)
        rows=await pg.locator('.rmoves tbody tr').count(); check('report lists every movement', rows>=38, rows)
        check('report: hidden entry is struck out and not summed', await pg.locator('.rmoves tr.roff').count()>=1)
        await audit(pg,'report'); await pg.screenshot(path=f'shots/p5_{tag}_report.png',full_page=True)
        await pg.emulate_media(color_scheme='dark'); await pg.wait_for_timeout(150)
        lightbg=await pg.evaluate("()=>getComputedStyle(document.querySelector('.rpt')).backgroundColor"); check('report stays light in dark mode', lightbg in ('rgb(255, 252, 247)',), lightbg)
        await pg.emulate_media(color_scheme='light')
        pdf=f'/tmp/report_{tag}.pdf'; await pg.pdf(path=pdf,prefer_css_page_size=True,print_background=True)
        t=subprocess.run(['pdftotext','-layout',pdf,'-'],capture_output=True,text=True).stdout; info=subprocess.run(['pdfinfo',pdf],capture_output=True,text=True).stdout
        pages=int(re.search(r'Pages:\s+(\d+)',info).group(1)); size=re.search(r'Page size:\s+(.*)',info).group(1)
        check('pdf: A4, a few pages', 'A4' in size and 1<=pages<=6, (size,pages))
        check('pdf: no app chrome (header/nav/print button) in print', 'تخطَّ' not in t and 'طباعة أو حفظ' not in t and 'رجوع إلى اللوحة' not in t and 'خروج' not in t)
        check('pdf: has summary numbers and the disclaimer', '361,000' in t and '148,000' in t and 'ليست استشارة مالية' in t)
        fonts=subprocess.run(['pdffonts',pdf],capture_output=True,text=True).stdout; check('pdf: fonts embedded', ' no ' not in fonts.split('\n',2)[2].replace('yes','Y') if len(fonts.split('\n'))>2 else True, fonts[:300])
        subprocess.run(['pdftoppm','-r','60','-png',pdf,f'/home/claude/wct/shots/p5_{tag}_pdf'])
        check('no console errors', not errs, errs[:3])
        await b.close()
    print('FAILED:', fails or 'none')
asyncio.run(main())
