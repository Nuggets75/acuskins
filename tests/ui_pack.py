import asyncio, sys, os
from playwright.async_api import async_playwright
FIX = '/home/claude/acuskins/tests/fixtures/units_subset.scd'
OUT = sys.argv[1]
plan = [(0, 0), (1, 1), (2, 2), (3, 22)]  # faction idx, preset idx
async def baked(pg):
    await asyncio.sleep(0.4)
    await pg.wait_for_selector('.vp-status .muted', timeout=90000)
    await asyncio.sleep(0.5)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 900}, accept_downloads=True)
        await pg.goto('http://localhost:4173/')
        await pg.set_input_files('input[type=file]', FIX)
        await pg.wait_for_selector('.vp-status .muted', timeout=60000)
        for fi, pi in plan:
            await pg.click(f'.faction-tab >> nth={fi}')
            await baked(pg)
            await pg.click('.tabs >> button >> nth=0')
            await pg.click(f'.preset-card >> nth={pi} >> .preset-main')
            await baked(pg)
        await pg.click('text=Install in game')
        async with pg.expect_download(timeout=600000) as dl:
            await pg.click('.export-actions >> text=Download')
        d = await dl.value
        await d.save_as(OUT)
        print('saved', OUT, os.path.getsize(OUT))
        await b.close()
asyncio.run(main())
