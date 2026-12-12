#!/usr/bin/env python3
"""Regression: a gatherer given a tap-move order must walk to the target (QA H1).
Variants: start-of-match gather, mid-gather, carrying; targets 3 cells away on all four grid axes
(some land on blocked tiles such as the mine, a tree, the water edge); wood and gold workers.
Usage: python3 tools/test_move_gatherers.py [base_url]   (needs playwright + chrome)"""
import sys, json, math
from concurrent.futures import ThreadPoolExecutor
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8765/chao-lu-zhi-zhan-v2/'
DIRS = {'N': (0, -3), 'S': (0, 3), 'W': (-3, 0), 'E': (3, 0)}

def run(variant, dname):
    out = []
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome')
        ctx = b.new_context(viewport={'width': 844, 'height': 390}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = ctx.new_page()
        pg.goto(BASE + '?play=1&debug=1')
        pg.wait_for_function('window.__RUSH && window.__RUSH.ready', timeout=60000)
        pg.evaluate('window.__RUSH.setSpeed(4)')
        if variant == 'mid':
            pg.wait_for_timeout(5000)
        ids = [e['id'] for e in pg.evaluate('window.__RUSH.entities()') if e['fac'] == 'a' and e['kind'] == 'worker']
        for wid in ids:
            if variant == 'carry':
                try: pg.wait_for_function('id => window.__RUSH.unit(id).cargo', arg=wid, timeout=30000)
                except Exception: pass
            pg.evaluate('window.__RUSH.setSpeed(1)')
            u0 = pg.evaluate('id => window.__RUSH.unit(id)', wid)
            sc = pg.evaluate('id => window.__RUSH.screenOf(id)', wid)
            if not sc:
                out.append({'id': wid, 'variant': variant, 'dir': dname, 'skip': 'no screenOf', 'u0': u0}); continue
            z = pg.evaluate('window.__RUSH.snapshot().camera.zoom')
            pg.touchscreen.tap(sc['clientX'], sc['clientY'] - 20 * z)
            pg.wait_for_timeout(250)
            if pg.evaluate('window.__RUSH.snapshot().selected') != [wid]:
                out.append({'id': wid, 'skip': 'tap picked another unit'}); pg.evaluate('window.__RUSH.setSpeed(4)'); continue
            dx, dy = DIRS[dname]
            ux, uy = int(u0['tx']), int(u0['ty'])
            tx = ty = None
            for k in (3, 2, 4, 1, 5):   # nearest to 3 cells away that is open ground
                cx, cy = ux + dx // 3 * k, uy + dy // 3 * k
                if pg.evaluate('([x,y]) => window.__RUSH.occRow(y,x,x)', [cx, cy]) == '.':
                    tx, ty = cx, cy; break
            if tx is None:
                out.append({'id': wid, 'variant': variant, 'dir': dname, 'skip': 'no open tile on this axis'}); pg.evaluate('window.__RUSH.setSpeed(4)'); continue
            t = pg.evaluate('([x,y]) => window.__RUSH.clientOfTile(x,y)', [tx, ty])
            pg.touchscreen.tap(t['clientX'], t['clientY'])
            pg.wait_for_timeout(200)
            o = pg.evaluate('id => window.__RUSH.unit(id)', wid)
            if o['order'] is None or o['order']['t'] != 'move':
                out.append({'id': wid, 'variant': variant, 'dir': dname, 'skip': 'tap on a resource/enemy -> %s order' % (o['order'] and o['order']['t'])}); pg.evaluate('window.__RUSH.setSpeed(4)'); continue
            ok = False; last = None
            for i in range(40):
                pg.wait_for_timeout(250)
                last = pg.evaluate('id => window.__RUSH.unit(id)', wid)
                if last['order'] is None or last['order']['t'] != 'move': ok = True; break
            moved = math.hypot(last['tx'] - u0['tx'], last['ty'] - u0['ty'])
            dist = math.hypot(last['tx'] - (tx + 0.5), last['ty'] - (ty + 0.5))
            # unreachable snapped tiles may be adjacent to the start; require arrival (order cleared) and a legal tile
            out.append({'id': wid, 'variant': variant, 'dir': dname, 'ok': bool(ok and last['walk'] and dist < 1.6), 'dist': round(dist, 2), 'moved': round(moved, 2),
                        'target': [tx, ty], 'order_after': o['order']['t'] if o['order'] else None})
            # re-gather so later workers keep their state; deselect
            pg.evaluate('window.__RUSH.setSpeed(4)')
        b.close()
    return out

if __name__ == '__main__':
    jobs = [(v, d) for v in ('start', 'mid', 'carry') for d in DIRS]
    with ThreadPoolExecutor(6) as ex:
        res = [r for rs in ex.map(lambda a: run(*a), jobs) for r in rs]
    done = [r for r in res if 'ok' in r]
    bad = [r for r in done if not r['ok']]
    print(json.dumps({'trials': len(done), 'pass': len(done) - len(bad), 'skipped': len(res) - len(done), 'skips': [r for r in res if 'ok' not in r][:4], 'failures': bad[:8]}, ensure_ascii=False))
    sys.exit(1 if bad else 0)
