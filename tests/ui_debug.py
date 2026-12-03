import asyncio, sys
from playwright.async_api import async_playwright
FIX = '/home/claude/acuskins/tests/fixtures/units_subset.scd'
OUT = '/home/claude/acuskins/tests/out/ui/'
steps = sys.argv[1:]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width': 1600, 'height': 900})
        logs = []
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if 'GPU stall' not in m.text else None)
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
        await pg.goto('http://localhost:4173/')
        await pg.set_input_files('input[type=file]', FIX)
        await pg.wait_for_selector('.vp-status .muted', timeout=60000)
        await asyncio.sleep(1)
        n = 0
        for s in steps:
            if s.startswith('click:'):
                await pg.click(s[6:])
            elif s.startswith('wait'):
                await asyncio.sleep(float(s[4:] or 1))
            elif s == 'baked':
                await asyncio.sleep(0.3)
                await pg.wait_for_selector('.vp-status .muted', timeout=90000)
                await asyncio.sleep(1.2)
            elif s.startswith('shot:'):
                await pg.screenshot(path=OUT + s[5:] + '.png')
            elif s.startswith('eval:'):
                print(await pg.evaluate(s[5:]))
            elif s.startswith('drag:'):
                x0, y0, x1, y1 = map(float, s[5:].split(','))
                await pg.mouse.move(x0, y0); await pg.mouse.down(); await pg.mouse.move(x1, y1, steps=12); await pg.mouse.up()
        print('\n'.join(logs[-20:]))
        await b.close()
asyncio.run(main())
