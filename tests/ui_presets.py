import asyncio, sys
from playwright.async_api import async_playwright
FIX = '/home/claude/acuskins/tests/fixtures/units_subset.scd'
OUT = '/home/claude/acuskins/tests/out/ui/'
faction_idx = int(sys.argv[1]); presets = [int(x) for x in sys.argv[2].split(',')]; tag = sys.argv[3]
async def baked(pg):
    await asyncio.sleep(0.4)
    await pg.wait_for_selector('.vp-status .muted', timeout=90000)
    await asyncio.sleep(0.8)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 900})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:4173/')
        await pg.set_input_files('input[type=file]', FIX)
        await pg.wait_for_selector('.vp-status .muted', timeout=60000)
        await pg.click(f'.faction-tab >> nth={faction_idx}')
        await baked(pg)
        for i in presets:
            await pg.click('.tabs >> button >> nth=0')
            await pg.click(f'.preset-card >> nth={i} >> .preset-main')
            await baked(pg)
            await pg.click('button[title="Reset camera"]')
            await pg.evaluate('''(() => { const v = window.__acuViewer; const t = v.controls.target; const h = t.y/0.55; t.y = h*0.75; const d = h*1.55;
              const a = 28*Math.PI/180, e = 8*Math.PI/180; v.camera.position.set(Math.sin(a)*Math.cos(e)*d, t.y+Math.sin(e)*d, Math.cos(a)*Math.cos(e)*d); v.controls.update(); })()''')
            await asyncio.sleep(0.6)
            await pg.screenshot(path=f'{OUT}p_{tag}_{i:02d}.png', clip={'x': 330, 'y': 56, 'width': 730, 'height': 844})
        print('errors:', errs)
        await b.close()
asyncio.run(main())
