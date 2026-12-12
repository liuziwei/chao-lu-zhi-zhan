#!/usr/bin/env python3
"""QA-style perf probe: ?scenario=battle&play=1&fps=1, 844x390 DPR3 (or argv), CDP CPU throttle,
wait 8s for the governor, then sample rAF for 15s. Prints avg fps, 1% low (1000/p99 frame ms), >33ms share.
Usage: perf_battle.py THROTTLE [WxHxDPR] [base_url]"""
import sys, json
from playwright.sync_api import sync_playwright
rate = float(sys.argv[1]) if len(sys.argv) > 1 else 4
w, h, dpr = (int(x) for x in (sys.argv[2] if len(sys.argv) > 2 else '844x390x3').split('x'))
BASE = sys.argv[3] if len(sys.argv) > 3 else 'http://127.0.0.1:8765/chao-lu-zhi-zhan-v2/'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=dpr, is_mobile=True, has_touch=True)
    pg = ctx.new_page()
    cdp = ctx.new_cdp_session(pg)
    pg.goto(BASE + '?scenario=battle&play=1&fps=1')
    pg.wait_for_function('window.__RUSH && window.__RUSH.ready', timeout=90000)
    cdp.send('Emulation.setCPUThrottlingRate', {'rate': rate})
    traj = []
    for i in range(8):
        pg.wait_for_timeout(1000)
        s = pg.evaluate('({q: window.__RUSH.snapshot().quality, d: window.__RUSH.snapshot().dpr})')
        traj.append([s['q'], s['d']])
    pg.evaluate("window.__ft=[];window.__RUSH.resetProf&&window.__RUSH.resetProf();(function l(t){if(window.__lt)window.__ft.push(t-window.__lt);window.__lt=t;requestAnimationFrame(l)})(performance.now())")
    pg.wait_for_timeout(15000)
    ft = pg.evaluate('window.__ft.slice(1)')
    prof = pg.evaluate('window.__RUSH.prof()')
    snap = pg.evaluate('window.__RUSH.snapshot()')
    srt = sorted(ft)
    n = len(ft)
    p99 = srt[min(n - 1, int(n * 0.99))]
    print(json.dumps({'throttle': rate, 'viewport': [w, h, dpr], 'frames': n, 'avg_fps': round(1000.0 * n / sum(ft), 1),
        'low1_fps': round(1000.0 / p99, 1), 'over33ms_pct': round(100.0 * sum(1 for x in ft if x > 33.5) / n, 1),
        'quality': snap['quality'], 'dpr': snap['dpr'], 'traj': traj, 'prof_ms': {k: round(v, 1) for k, v in prof.items() if k != 'slow'}, 'errors': snap['errors'][:2]}))
    b.close()
