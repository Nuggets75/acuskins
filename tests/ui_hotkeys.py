# Blender-style controls: click to select a part, drag it, G/R/S with axis
# locks and typed values, cancel, duplicate, delete, numpad views, F1, brush keys.
import asyncio, json, math
from playwright.async_api import async_playwright
FIX = '/home/claude/acuskins/tests/fixtures/units_subset.scd'
OUT = '/home/claude/acuskins/tests/out/ui/'

JS_PART = '''() => {
  const s = __acuStore.get(), v = __acuViewer;
  const sk = s.pack[s.faction];
  return sk ? sk.parts.map((p) => ({ id: p.id, name: p.name, offset: p.offset, rotation: p.rotation, scale: p.scale, stretch: p.stretch, visible: p.visible })) : [];
}'''
JS_STATE = '''() => { const s = __acuStore.get(); return { sel: s.selection, past: s.past.length, tool: s.tool, modal: s.modal, help: s.helpOpen, brush: s.brush, panels: s.panels }; }'''
# screen position of a part's pivot
JS_SCREEN = '''(i) => {
  const s = __acuStore.get(), v = __acuViewer;
  const p = s.pack[s.faction].parts[i];
  const a = s.info[s.faction].anchors[p.anchor === 'bone' ? 'headTop' : p.anchor];
  const pt = v.controls.target.clone().set(a.pos[0] + p.offset[0] * a.size, a.pos[1] + p.offset[1] * a.size, a.pos[2] + p.offset[2] * a.size);
  const c = v.toClient(pt);
  return [c.x, c.y];
}'''
# find a screen point that hits part i (scan around its pivot)
JS_FIND = '''(i) => {
  const s = __acuStore.get(), v = __acuViewer;
  const r = s.lastBake.partRanges;
  const p = s.pack[s.faction].parts[i];
  const a = s.info[s.faction].anchors[p.anchor === 'bone' ? 'headTop' : p.anchor];
  const pt = v.controls.target.clone().set(a.pos[0] + p.offset[0] * a.size, a.pos[1] + p.offset[1] * a.size, a.pos[2] + p.offset[2] * a.size);
  const c = v.toClient(pt);
  for (let rad = 0; rad < 120; rad += 3) for (let k = 0; k < 16; k++) {
    const x = c.x + Math.cos(k / 16 * 6.283) * rad, y = c.y + Math.sin(k / 16 * 6.283) * rad;
    const h = v.pick(x, y);
    if (!h) continue;
    for (let q = 0; q < r.length; q += 4) if (h.vertex >= r[q + 1] && h.vertex < r[q + 2] && r[q] === i) return [x, y, r[q + 3]];
  }
  return null;
}'''

async def main():
    fails = []
    def check(name, ok, info=''):
        print(('PASS ' if ok else 'FAIL ') + name + (f'  ({info})' if info else ''))
        if not ok: fails.append(name)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width': 1600, 'height': 900})
        logs = []
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
        await pg.goto('http://localhost:4173/')
        await pg.wait_for_selector('button.primary.big', timeout=20000)
        await pg.set_input_files('input[type=file]', FIX)
        await pg.wait_for_selector('.editor', timeout=60000)
        await pg.wait_for_selector('.vp-status .muted', timeout=60000)
        # bunny preset (ears + tail)
        await pg.click('.preset-card >> nth=0 >> .preset-main')
        async def baked():
            await asyncio.sleep(0.3)
            await pg.wait_for_selector('.vp-status .muted', timeout=60000)
            await asyncio.sleep(0.3)
        await baked()
        parts = await pg.evaluate(JS_PART)
        print('parts', [x['name'] for x in parts])
        await pg.click('.viewport-canvas', position={'x': 50, 'y': 400})  # focus, deselect
        st = await pg.evaluate(JS_STATE)
        check('click empty deselects', st['sel'] is None)

        # 1. click a part on the model
        hitpt = await pg.evaluate(JS_FIND, 0)
        check('found part on screen', hitpt is not None, str(hitpt))
        x, y, mir = hitpt
        await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.up()
        st = await pg.evaluate(JS_STATE)
        check('click selects part', st['sel'] and st['sel']['id'] == parts[0]['id'], json.dumps(st['sel']))

        # 2. drag an unselected part straight away (no gizmo on it yet)
        await pg.click('.viewport-canvas', position={'x': 50, 'y': 400})
        check('deselected before drag', (await pg.evaluate(JS_STATE))['sel'] is None)
        hx, hy, _ = await pg.evaluate(JS_FIND, 0)
        past0 = (await pg.evaluate(JS_STATE))['past']
        await pg.mouse.move(hx, hy); await pg.mouse.down()
        for i in range(1, 11):
            await pg.mouse.move(hx + i * 6, hy)
            await asyncio.sleep(0.03)
        st = await pg.evaluate(JS_STATE)
        check('drag runs the move modal', st['modal'] is not None and st['modal']['title'] == 'Move', json.dumps(st['modal'])[:120])
        await asyncio.sleep(0.6)
        await pg.screenshot(path=OUT + 'h1_drag.png')
        await pg.mouse.up()
        await baked()
        p1 = (await pg.evaluate(JS_PART))[0]
        st = await pg.evaluate(JS_STATE)
        moved = [round(a - b, 3) for a, b in zip(p1['offset'], parts[0]['offset'])]
        # dragging right in the angled start view moves along +X and a bit along -Z, not up
        check('drag follows the mouse', moved[0] > 0.05 and abs(moved[1]) < 0.02, str(moved))
        check('drag selects the part', st['sel'] and st['sel']['id'] == parts[0]['id'])
        check('drag is one undo step', st['past'] == past0 + 1, f"{past0} -> {st['past']}")
        check('modal ended after drag', st['modal'] is None)

        # 3. G, X, type 0.5, Enter -> x offset +0.5 exactly
        await pg.mouse.move(800, 300)
        base = p1['offset']
        await pg.keyboard.press('g')
        await pg.mouse.move(850, 320)
        await pg.keyboard.press('x')
        await pg.keyboard.type('0.5')
        await pg.screenshot(path=OUT + 'h2_grab_typed.png')
        st = await pg.evaluate(JS_STATE)
        check('header shows', st['modal'] and 'Move' in st['modal']['title'], json.dumps(st['modal'])[:160])
        await pg.keyboard.press('Enter')
        await baked()
        p2 = (await pg.evaluate(JS_PART))[0]
        check('G X 0.5', abs(p2['offset'][0] - base[0] - 0.5) < 1e-3 and abs(p2['offset'][1] - base[1]) < 1e-3 and abs(p2['offset'][2] - base[2]) < 1e-3, f"{base} -> {p2['offset']}")

        # 4. G, Y (global), move, Esc -> unchanged
        await pg.keyboard.press('g')
        await pg.keyboard.press('y')
        await pg.mouse.move(820, 200)
        await asyncio.sleep(0.2)
        await pg.keyboard.press('Escape')
        await baked()
        p3 = (await pg.evaluate(JS_PART))[0]
        check('Esc cancels', p3['offset'] == p2['offset'], f"{p2['offset']} -> {p3['offset']}")
        # right-click cancels too
        await pg.keyboard.press('g')
        await pg.mouse.move(700, 250)
        await pg.mouse.click(700, 250, button='right')
        await baked()
        p3b = (await pg.evaluate(JS_PART))[0]
        check('right-click cancels', p3b['offset'] == p2['offset'])

        # 5. R Z 90 Enter -> rotation about global Z by 90
        await pg.keyboard.press('r')
        await pg.keyboard.press('z')
        await pg.keyboard.type('90')
        await pg.keyboard.press('Enter')
        await baked()
        p4 = (await pg.evaluate(JS_PART))[0]
        check('R Z 90 changes rotation', p4['rotation'] != p3['rotation'], f"{p3['rotation']} -> {p4['rotation']}")
        rz = await pg.evaluate('''([a, b]) => {
          const T = __acuViewer.camera.quaternion.constructor;
          const E = (r) => { const e = new __acuViewer.camera.rotation.constructor(r[0]*Math.PI/180, r[1]*Math.PI/180, r[2]*Math.PI/180, 'ZYX'); return new T().setFromEuler(e); };
          const q = E(b).multiply(E(a).invert());
          const ang = 2 * Math.acos(Math.min(1, Math.abs(q.w))) * 180 / Math.PI;
          const s = Math.sqrt(1 - q.w * q.w) || 1;
          return [ang, q.x / s, q.y / s, q.z / s];
        }''', [p3['rotation'], p4['rotation']])
        check('rotation is 90 around Z', abs(rz[0] - 90) < 0.5 and abs(abs(rz[3]) - 1) < 1e-2, str([round(v, 3) for v in rz]))

        # 6. S 2 Enter -> scale x2; S X (own axis) 1.5 -> stretch x
        s0 = p4['scale']
        await pg.keyboard.press('s'); await pg.keyboard.type('2'); await pg.keyboard.press('Enter')
        await baked()
        p5 = (await pg.evaluate(JS_PART))[0]
        check('S 2 doubles size', abs(p5['scale'] - s0 * 2) < 1e-3, f"{s0} -> {p5['scale']}")
        await pg.keyboard.press('s'); await pg.keyboard.press('x'); await pg.keyboard.type('1.5'); await pg.keyboard.press('Enter')
        await baked()
        p6 = (await pg.evaluate(JS_PART))[0]
        check('S X 1.5 stretches X', abs(p6['stretch'][0] - p5['stretch'][0] * 1.5) < 1e-3 and p6['stretch'][1] == p5['stretch'][1], f"{p5['stretch']} -> {p6['stretch']}")

        # 7. mouse-driven rotate screenshot, then Alt+R clears rotation
        await pg.mouse.move(900, 300)
        await pg.keyboard.press('r')
        cx, cy = await pg.evaluate(JS_SCREEN, 0)
        for k in range(12):
            a = k / 12 * 1.5
            await pg.mouse.move(cx + math.cos(a) * 150, cy - math.sin(a) * 150)
            await asyncio.sleep(0.02)
        await pg.screenshot(path=OUT + 'h3_rotate.png')
        await pg.keyboard.press('Escape')
        await pg.keyboard.press('Alt+r')
        await baked()
        p7 = (await pg.evaluate(JS_PART))[0]
        check('Alt+R clears rotation', p7['rotation'] == [0, 0, 0], str(p7['rotation']))

        # 8. Shift+D duplicates and grabs; Esc keeps the copy where it was
        n0 = len(await pg.evaluate(JS_PART))
        await pg.keyboard.press('Shift+D')
        await pg.mouse.move(950, 330)
        await pg.keyboard.press('Escape')
        await baked()
        ps = await pg.evaluate(JS_PART)
        check('Shift+D duplicates', len(ps) == n0 + 1 and ps[1]['name'].endswith('.001'), str([q['name'] for q in ps]))
        # 9. H hides, Alt+H shows, X deletes
        await pg.keyboard.press('h')
        ps = await pg.evaluate(JS_PART)
        check('H hides', ps[1]['visible'] is False)
        await pg.keyboard.press('Alt+h')
        ps = await pg.evaluate(JS_PART)
        check('Alt+H shows all', all(q['visible'] for q in ps))
        await pg.keyboard.press('x')
        ps = await pg.evaluate(JS_PART)
        check('X deletes', len(ps) == n0)
        await pg.keyboard.press('Control+z')
        ps = await pg.evaluate(JS_PART)
        check('Ctrl+Z restores', len(ps) == n0 + 1)

        # 10. views
        await pg.keyboard.press('Numpad1')
        await asyncio.sleep(0.4)
        cam = await pg.evaluate('''() => { const v = __acuViewer; const d = v.camera.position.clone().sub(v.controls.target).normalize(); return [d.x, d.y, d.z, v.ortho, v.camera.fov]; }''')
        check('Numpad1 front ortho', abs(cam[2] - 1) < 1e-3 and cam[3] is True, str([round(c, 3) if isinstance(c, float) else c for c in cam]))
        await pg.screenshot(path=OUT + 'h4_front.png')
        await pg.keyboard.press('Digit7')
        await asyncio.sleep(0.4)
        cam = await pg.evaluate('''() => { const v = __acuViewer; const d = v.camera.position.clone().sub(v.controls.target).normalize(); return [d.x, d.y, d.z]; }''')
        check('7 top', abs(cam[1] - 1) < 1e-3, str(cam))
        await pg.keyboard.press('Numpad9')
        await asyncio.sleep(0.4)
        cam = await pg.evaluate('''() => { const v = __acuViewer; const d = v.camera.position.clone().sub(v.controls.target).normalize(); return [d.x, d.y, d.z]; }''')
        check('9 opposite (bottom)', abs(cam[1] + 1) < 1e-3, str(cam))
        await pg.keyboard.press('Numpad5')
        ortho = await pg.evaluate('() => __acuViewer.ortho')
        check('Numpad5 toggles ortho', ortho is False)
        await pg.keyboard.press('Home')
        await asyncio.sleep(0.4)
        await pg.keyboard.press('NumpadDecimal')
        await asyncio.sleep(0.4)
        await pg.screenshot(path=OUT + 'h5_framed.png')

        # 11. panels and help
        await pg.keyboard.press('n')
        st = await pg.evaluate(JS_STATE)
        check('N hides right panel', st['panels']['right'] is False and await pg.locator('aside.right').count() == 0)
        await pg.keyboard.press('n')
        await pg.keyboard.press('F1')
        await pg.wait_for_selector('.shortcuts', timeout=3000)
        await pg.screenshot(path=OUT + 'h6_help.png')
        await pg.keyboard.press('Escape')
        check('F1 help closes', await pg.locator('.shortcuts').count() == 0)

        # 12. paint keys
        await pg.keyboard.press('Home')
        await asyncio.sleep(0.4)
        await pg.keyboard.press('Tab')
        st = await pg.evaluate(JS_STATE)
        check('Tab paint mode', st['tool'] == 'paint')
        tx, ty = await pg.evaluate('''() => { const v = __acuViewer; const c = v.toClient(v.controls.target.clone().divideScalar(v.modelScale)); return [c.x, c.y]; }''')
        await pg.mouse.move(tx, ty)
        r0 = st['brush']['radius']
        await pg.keyboard.press('f')
        await pg.mouse.move(tx + 60, ty)
        await pg.screenshot(path=OUT + 'h7_brush.png')
        await pg.mouse.click(tx + 60, ty)
        st = await pg.evaluate(JS_STATE)
        check('F changes brush size', abs(st['brush']['radius'] - r0) > 1e-4 and st['modal'] is None, f"{r0} -> {st['brush']['radius']}")
        await pg.keyboard.press('s')
        st2 = await pg.evaluate(JS_STATE)
        check('S picks a colour', st2['brush']['color'] != st['brush']['color'], f"{st['brush']['color']} -> {st2['brush']['color']}")
        await pg.keyboard.press('Escape')

        errs = [l for l in logs if 'error' in l.lower()]
        check('no page errors', not errs, '\n'.join(errs[:5]))
        await b.close()
    print('FAILED: ' + ', '.join(fails) if fails else 'ALL PASSED')

asyncio.run(main())
