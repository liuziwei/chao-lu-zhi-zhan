#!/usr/bin/env python3
"""Build the runtime art pack for 潮炉之战 from the designer's v2 delivery.

Reads SRC/manifest.json (version 2), converts every runtime PNG to WebP,
crops unit sheets to the union bounding box of their frames (anchors are
shifted to match), and writes assets/manifest.json with the new paths.
Usage: python3 tools/build_art_v2.py [SRC] [OUT_ASSETS]
"""
import json, os, sys, copy
from concurrent.futures import ProcessPoolExecutor
from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else '/workspace/rts-art'
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', 'assets')
Q = 88

jobs = []          # (src_rel, out_rel, crop_box_or_None, resize_or_None, quality)
src_bytes = {}

def webp_rel(rel):
    return rel[:-4] + '.webp' if rel.endswith('.png') else rel

def one_x(rel):
    return rel.replace('@2x', '@1x')

def add(rel, crop=None, resize=None, q=Q):
    if not rel:
        return None
    p = os.path.join(SRC, rel)
    if not os.path.exists(p):
        print('MISSING', rel)
        return None
    out = webp_rel(rel)
    jobs.append((rel, out, crop, resize, q))
    src_bytes[rel] = os.path.getsize(p)
    return out

def convert(job):
    rel, out, crop, resize, q = job
    im = Image.open(os.path.join(SRC, rel))
    im.load()
    if im.mode not in ('RGBA', 'RGB'):
        im = im.convert('RGBA')
    if crop:
        im = im.crop(crop)
    if resize:
        im = im.resize(resize, Image.LANCZOS)
    dst = os.path.join(OUT, out)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    has_alpha = im.mode == 'RGBA' and im.getextrema()[3][0] < 255
    if not has_alpha:
        im = im.convert('RGB')
    im.save(dst, 'WEBP', quality=q, method=5, alpha_quality=92)
    return out, os.path.getsize(dst)

def union_bbox(path, fw, fh, cols, rows):
    im = Image.open(path).convert('RGBA')
    a = im.getchannel('A').point(lambda v: 255 if v > 6 else 0)
    x0, y0, x1, y1 = fw, fh, 0, 0
    for r in range(rows):
        for c in range(cols):
            b = a.crop((c * fw, r * fh, (c + 1) * fw, (r + 1) * fh)).getbbox()
            if not b:
                continue
            x0, y0 = min(x0, b[0]), min(y0, b[1])
            x1, y1 = max(x1, b[2]), max(y1, b[3])
    if x1 <= x0:
        return 0, 0, fw, fh
    pad = 4
    x0 = max(0, (x0 - pad) // 4 * 4)
    y0 = max(0, (y0 - pad) // 4 * 4)
    x1 = min(fw, -(-(x1 + pad) // 4) * 4)
    y1 = min(fh, -(-(y1 + pad) // 4) * 4)
    return x0, y0, x1, y1

def crop_sheet_jobs(rel2, fw2, fh2, cols, rows, box2):
    """Repack a sheet so each frame keeps only box2 (in @2x frame coords)."""
    x0, y0, x1, y1 = box2
    nw2, nh2 = x1 - x0, y1 - y0
    outs = {}
    for scale, rel in ((2, rel2), (1, one_x(rel2))):
        p = os.path.join(SRC, rel)
        if not os.path.exists(p):
            print('MISSING', rel)
            continue
        k = 2 // scale
        src_bytes[rel] = os.path.getsize(p)
        out = webp_rel(rel)
        jobs.append((rel, out, ('repack', fw2 // k, fh2 // k, cols, rows, x0 // k, y0 // k, nw2 // k, nh2 // k), None, Q))
        outs[scale] = out
    return outs, (nw2, nh2)

def convert_any(job):
    rel, out, crop, resize, q = job
    if crop and crop[0] == 'repack':
        _, fw, fh, cols, rows, x0, y0, nw, nh = crop
        im = Image.open(os.path.join(SRC, rel)).convert('RGBA')
        sheet = Image.new('RGBA', (nw * cols, nh * rows), (0, 0, 0, 0))
        for r in range(rows):
            for c in range(cols):
                fr = im.crop((c * fw + x0, r * fh + y0, c * fw + x0 + nw, r * fh + y0 + nh))
                sheet.paste(fr, (c * nw, r * nh))
        dst = os.path.join(OUT, out)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        sheet.save(dst, 'WEBP', quality=q, method=5, alpha_quality=92)
        return out, os.path.getsize(dst)
    return convert(job)

def main():
    m = json.load(open(os.path.join(SRC, 'manifest.json')))
    assert m.get('version') == 2, 'expected manifest version 2'
    out = {'version': 2, 'format': 'webp', 'project': m['project'], 'license': m['license'],
           'coordinate_system': m['coordinate_system']}
    # ---- terrain
    T = m['terrain']
    tiles = {}
    for name, t in T['tiles'].items():
        tiles[name] = {'file@2x': add(t['file@2x']), 'file@1x': add(t['file@1x']),
                       'size@2x': t['size@2x'], 'size@1x': t['size@1x'], 'group': t.get('group')}
    wa = T['water_anim']
    water = dict(wa, **{'file@2x': add(wa['file@2x']), 'file@1x': add(wa['file@1x'])})
    foam = {'frames': T['shore_foam']['frames'], 'fps': T['shore_foam']['fps'],
            'frame_size@2x': T['shore_foam']['frame_size@2x'], 'frame_size@1x': [128, 64], 'files': {}}
    for i in range(1, 15):
        r2 = 'terrain/shore_foam_%02d@2x.png' % i
        foam['files']['%02d' % i] = {'file@2x': add(r2), 'file@1x': add(one_x(r2))}
    decals = {}
    for name, d in T['decals'].items():
        decals[name] = {'file@2x': add(d['file@2x']), 'file@1x': add(d['file@1x']), 'size@2x': d['size@2x'],
                        'anchor@2x': d['anchor@2x'], 'ground': d['layer'].startswith('ground')}
    trees = {}
    for name, t in T['trees'].items():
        trees[name] = {'sway@2x': add(t['sway@2x']), 'sway@1x': add(one_x(t['sway@2x'])),
                       'fell@2x': add(t['fell@2x']), 'fell@1x': add(one_x(t['fell@2x'])),
                       'frame_size@2x': t['frame_size@2x'], 'frame_size@1x': t['frame_size@1x'],
                       'anchor@2x': t['anchor@2x'], 'anchor@1x': t['anchor@1x'],
                       'sway': t['sway'], 'fell': t['fell']}
    gm = m['props']['goldmine']
    glint = T['goldmine_glint']
    goldmine = {'sheet@2x': add(gm['sheet@2x']), 'sheet@1x': add(gm['sheet@1x']),
                'frame_size@2x': gm['frame_size@2x'], 'frame_size@1x': gm['frame_size@1x'],
                'cols': gm['cols'], 'rows': gm['rows'], 'frame_order': gm['frame_order'],
                'anchor@2x': gm['anchor@2x'], 'anchor@1x': gm['anchor@1x'],
                'glint': {'file@2x': add(glint['file@2x']), 'file@1x': add(one_x(glint['file@2x'])),
                          'frames': glint['frames'], 'fps': glint['fps'], 'blend': glint['blend']}}
    amb = {}
    for rel, note in T['ambient'].items():
        key = 'cloud' if 'cloud' in rel else 'vignette' if 'vignette' in rel else 'sunlight'
        # screen-space overlays are soft gradients: ship them at half size
        im = Image.open(os.path.join(SRC, rel))
        size = (im.width // 2, im.height // 2) if key != 'cloud' else None
        amb[key] = {'file': add(rel, resize=size, q=80), 'note': note}
    out['terrain'] = {'tiles': tiles, 'water_anim': water, 'shore_foam': foam, 'decals': decals,
                      'trees': trees, 'goldmine': goldmine, 'ambient': amb,
                      'transition_rule': T['transition_rule'], 'variant_rule': T['variant_rule']}
    # ---- buildings (still v1 art)
    out['buildings'] = {}
    for name, b in m['buildings'].items():
        nb = copy.deepcopy(b)
        nb['sheet@2x'] = add(b['sheet@2x'])
        nb['sheet@1x'] = add(b['sheet@1x'])
        out['buildings'][name] = nb
    # ---- units (cropped)
    U = m['units']
    out['units'] = {k: v for k, v in U.items() if k != 'items'}
    out['units']['items'] = {}
    crop_report = []
    for uname, u in U['items'].items():
        nu = {k: v for k, v in u.items() if k != 'animations'}
        nu['animations'] = {}
        fw2, fh2 = u['frame_size@2x']
        ax2, ay2 = u['anchor@2x']
        for an, a in u['animations'].items():
            box = union_bbox(os.path.join(SRC, a['file@2x']), fw2, fh2, a['cols'], a['rows'])
            outs, (nw2, nh2) = crop_sheet_jobs(a['file@2x'], fw2, fh2, a['cols'], a['rows'], box)
            na = {k: v for k, v in a.items() if k not in ('file@2x', 'file@1x')}
            na.update({'file@2x': outs.get(2), 'file@1x': outs.get(1),
                       'frame@2x': [nw2, nh2], 'frame@1x': [nw2 // 2, nh2 // 2],
                       'anchor@2x': [ax2 - box[0], ay2 - box[1]],
                       'anchor@1x': [(ax2 - box[0]) / 2, (ay2 - box[1]) / 2],
                       'fps': U['fps_recommended'].get(an, 12)})
            nu['animations'][an] = na
            crop_report.append('%s.%s %dx%d' % (uname, an, nw2, nh2))
        out['units']['items'][uname] = nu
    # ---- ui
    UI = m['ui']
    ui = {'nine_slice': {}, 'icons': {}, 'health_bar': {}, 'hud_layout_landscape': UI['hud_layout_landscape']}
    for kind, ns in UI['nine_slice'].items():
        if not isinstance(ns, dict):
            continue
        ui['nine_slice'][kind] = {'size@1x': ns['size@1x'], 'margins@1x': ns['margins@1x'], 'states': {}}
        for st, files in ns['states'].items():
            ui['nine_slice'][kind]['states'][st] = {s: add(f, q=92) for s, f in files.items()}
    for grp, items in UI['icons'].items():
        ui['icons'][grp] = {}
        for name, sizes in items.items():
            ui['icons'][grp][name] = {s: add(f, q=90) for s, f in sizes.items()}
    for kind, hb in UI['health_bar'].items():
        if not isinstance(hb, dict):
            ui['health_bar'][kind] = hb
            continue
        nh = {'size@1x': hb['size@1x'], 'fill_rect@1x': hb['fill_rect@1x']}
        for part in ('frame', 'green', 'yellow', 'red', 'chip'):
            nh[part] = {s: add(f, q=92) for s, f in hb[part].items()}
        ui['health_bar'][kind] = nh
    out['ui'] = ui
    # ---- vfx
    out['vfx'] = {}
    for name, v in m['vfx'].items():
        nv = dict(v)
        nv['file@2x'] = add(v['file@2x'])
        nv['file@1x'] = add(v.get('file@1x') or one_x(v['file@2x']))
        if 'frame_size@1x' not in nv:
            nv['frame_size@1x'] = [v['frame_size@2x'][0] // 2, v['frame_size@2x'][1] // 2]
        if 'anchor@1x' not in nv:
            nv['anchor@1x'] = [v['anchor@2x'][0] / 2, v['anchor@2x'][1] / 2]
        nv.setdefault('cols', nv.get('frames', 1))
        nv.setdefault('rows', 1)
        nv['additive'] = str(v.get('blend', '')).startswith('additive')
        out['vfx'][name] = nv
    # ---- keyart: loading splash only
    out['keyart'] = {
        'landscape': add('keyart/keyart_1920x1080.png', resize=(1280, 720), q=80),
    }
    # ---- run
    os.makedirs(OUT, exist_ok=True)
    with ProcessPoolExecutor(8) as ex:
        res = list(ex.map(convert_any, jobs, chunksize=2))
    sizes = dict(res)
    json.dump(out, open(os.path.join(OUT, 'manifest.json'), 'w'), ensure_ascii=False, indent=1)
    tot_src = sum(src_bytes.values())
    tot_out = sum(sizes.values())
    print('files', len(jobs), 'png MB %.1f' % (tot_src / 1e6), 'webp MB %.1f' % (tot_out / 1e6))
    def grp(path):
        return path.split('/')[0] + ('@1x' if '@1x' in path else '@2x' if '@2x' in path else '@3x' if '@3x' in path else '')
    agg = {}
    for p, s in sizes.items():
        agg[grp(p)] = agg.get(grp(p), 0) + s
    for k in sorted(agg):
        print('  %-16s %.2f MB' % (k, agg[k] / 1e6))
    print('unit frames @2x:', ', '.join(crop_report))

if __name__ == '__main__':
    main()
