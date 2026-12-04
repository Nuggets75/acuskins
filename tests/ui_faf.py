# FAF's own ACU files: fetched from GitHub (served from fixtures here), cached,
# Seraphim previews FAF's mesh without parts, Cybran/Seraphim show what is limited.
import asyncio, json
from playwright.async_api import async_playwright
FIX = '/home/claude/acuskins/tests/fixtures/units_subset.scd'
FAF = '/home/claude/acuskins/tests/fixtures/faf/'
OUT = '/home/claude/acuskins/tests/out/ui/'

async def main():
    fails = []
    def check(name, ok, info=''):
        print(('PASS ' if ok else 'FAIL ') + name + (f'  ({info})' if info else ''))
        if not ok: fails.append(name)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width': 1600, 'height': 900})
        logs, fetched = [], []
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
        async def serve(route):
            name = route.request.url.split('/')[-1]
            fetched.append(name)
            await route.fulfill(status=200, body=open(FAF + name, 'rb').read(), headers={'access-control-allow-origin': '*'})
        await pg.route('https://raw.githubusercontent.com/**', serve)
        await pg.goto('http://localhost:4173/')
        await pg.wait_for_selector('button.primary.big', timeout=20000)
        await pg.set_input_files('input[type=file]', FIX)
        await pg.wait_for_selector('.editor', timeout=60000)
        await pg.wait_for_selector('.vp-status .muted', timeout=60000)
        check('FAF files fetched', sorted(fetched) == sorted(['XSL0001_lod0.scm', 'URL0001_SpecTeam.dds', 'UAL0001_lod1_SpecTeam.dds']), str(fetched))
        n = await pg.evaluate('''() => new Promise((res) => { const r = indexedDB.open('acuskins', 1); r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get('fafFiles'); g.onsuccess = () => res(g.result ? Object.keys(g.result.files).length : 0); }; })''')
        check('FAF files cached', n == 3, str(n))
        async def baked():
            await asyncio.sleep(0.4)
            await pg.wait_for_selector('.vp-status .muted', timeout=60000)
            await asyncio.sleep(0.4)
        # Seraphim
        await pg.click('.faction-tab:has-text("Seraphim")')
        await baked()
        await pg.click('.preset-card >> nth=0 >> .preset-main')
        await baked()
        vc = await pg.evaluate('() => __acuStore.get().lastBake.mesh.vertexCount')
        check('seraphim preview is FAF mesh, no parts', vc == 10090, str(vc))
        await pg.click('.tabs button:has-text("Parts")')
        note = await pg.locator('.faf-note').inner_text()
        check('seraphim notice', 'parts' in note and 'FAF' in note, note[:80])
        check('seraphim add part disabled', await pg.locator('.parts button:has-text("Add part")').is_disabled())
        await pg.screenshot(path=OUT + 'f1_seraphim.png')
        # Cybran
        await pg.click('.faction-tab:has-text("Cybran")')
        await baked()
        await pg.click('.tabs button:has-text("Presets")')
        await pg.click('.preset-card >> nth=0 >> .preset-main')
        await baked()
        info = await pg.evaluate('() => { const s = __acuStore.get(); return { vc: s.lastBake.mesh.vertexCount, w: s.lastBake.albedo.width, locks: s.info.cybran.locks }; }')
        check('cybran close-up stock layout with parts', info['w'] == 1024 and info['vc'] > 9000, json.dumps(info))
        await pg.click('.tabs button:has-text("Layers")')
        note = await pg.locator('.faf-note').inner_text()
        check('cybran notice', 'gloss' in note, note[:80])
        await pg.screenshot(path=OUT + 'f2_cybran.png')
        # Cybran far model: no limits
        await pg.click('.seg >> text=Far') if await pg.locator('.seg >> text=Far').count() else await pg.click('text=Far')
        await baked()
        check('cybran far has no notice', await pg.locator('.faf-note').count() == 0)
        errs = [l for l in logs if 'error' in l.lower()]
        check('no page errors', not errs, '\n'.join(errs[:5]))
        await b.close()
    print('FAILED: ' + ', '.join(fails) if fails else 'ALL PASSED')
asyncio.run(main())
