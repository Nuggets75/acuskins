import asyncio, sys, time
from playwright.async_api import async_playwright
FIX = '/home/claude/acuskins/tests/fixtures/units_subset.scd'
OUT = '/home/claude/acuskins/tests/out/ui/'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width': 1600, 'height': 900})
        logs = []
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
        await pg.goto('http://localhost:4173/')
        await pg.screenshot(path=OUT + '01_load.png')
        await pg.set_input_files('input[type=file]', FIX)
        await pg.wait_for_selector('.editor', timeout=60000)
        await pg.wait_for_selector('.vp-status .muted', timeout=60000)
        await asyncio.sleep(1.5)
        await pg.screenshot(path=OUT + '02_stock.png')
        await pg.click('.preset-card >> nth=0 >> .preset-main')
        await asyncio.sleep(1)
        await pg.wait_for_selector('.vp-status .muted', timeout=60000)
        await asyncio.sleep(1.5)
        await pg.screenshot(path=OUT + '03_bunny.png')
        print('\n'.join(logs[-30:]))
        await b.close()
asyncio.run(main())
