# First visit: pick units.scd, editor opens and the ACU files are kept.
# Reload: the editor opens straight away without picking anything.
import asyncio, time
from playwright.async_api import async_playwright
FIX = '/home/claude/acuskins/tests/fixtures/units_subset.scd'
OUT = '/home/claude/acuskins/tests/out/ui/'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        ctx = await b.new_context(viewport={'width': 1600, 'height': 900})
        pg = await ctx.new_page()
        logs = []
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
        await pg.goto('http://localhost:4173/')
        await pg.wait_for_selector('button.primary.big', timeout=20000)
        await pg.screenshot(path=OUT + 'c1_load.png')
        await pg.set_input_files('input[type=file]', FIX)
        await pg.wait_for_selector('.editor', timeout=60000)
        await pg.wait_for_selector('.vp-status .muted', timeout=60000)
        n = await pg.evaluate('''() => new Promise((res) => { const r = indexedDB.open('acuskins', 1); r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get('gameCache'); g.onsuccess = () => res(g.result ? g.result.blob.size : 0); }; })''')
        print('cache bytes', n)
        await pg.reload()
        t0 = time.time()
        await pg.wait_for_selector('.editor', timeout=30000)
        print('editor after reload in %.1fs' % (time.time() - t0))
        await pg.wait_for_selector('.vp-status .muted', timeout=60000)
        await asyncio.sleep(1.5)
        await pg.screenshot(path=OUT + 'c2_reload.png')
        await pg.click('.preset-card >> nth=0 >> .preset-main')
        await asyncio.sleep(1)
        await pg.click('.topbar .primary')
        await pg.wait_for_selector('.modal', timeout=5000)
        await pg.screenshot(path=OUT + 'c3_export.png')
        print('\n'.join(l for l in logs if 'error' in l.lower())[-2000:] or 'no errors')
        await b.close()
asyncio.run(main())
