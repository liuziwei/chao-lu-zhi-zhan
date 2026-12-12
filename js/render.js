/* Isometric renderer: cached terrain, sorted sprites, bars, particles. */
(function (g) {
  'use strict';

  function blit(ctx, asset, col, row, wx, wy, extra, round) {
    if (!asset || !asset.img) return;
    extra = extra || 1;
    var dw = asset.destW * extra;
    var dh = asset.destH * extra;
    var dx = wx - asset.ax * extra;
    var dy = wy - asset.ay * extra;
    if (round) { dx = Math.round(dx); dy = Math.round(dy); }
    var sx = col * asset.frameW;
    var sy = row * asset.frameH;
    if (sx >= asset.img.width || sy >= asset.img.height) return;
    ctx.drawImage(asset.img, sx, sy, asset.frameW, asset.frameH, dx, dy, dw, dh);
  }

  function makeGlow(rgb) {
    var c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    var gctx = c.getContext('2d');
    var grd = gctx.createRadialGradient(32, 32, 1, 32, 32, 30);
    grd.addColorStop(0, 'rgba(' + rgb + ',0.9)');
    grd.addColorStop(1, 'rgba(' + rgb + ',0)');
    gctx.fillStyle = grd;
    gctx.beginPath();
    gctx.arc(32, 32, 30, 0, Math.PI * 2);
    gctx.fill();
    return c;
  }

  function makeShadow() {
    var c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    var ctx = c.getContext('2d');
    var grd = ctx.createRadialGradient(64, 32, 4, 64, 32, 32);
    grd.addColorStop(0, 'rgba(0,0,0,0.45)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.ellipse(64, 32, 48, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    return c;
  }

  function worldToScreen(state, wx, wy) {
    return {
      x: (wx - state.cam.x) * state.cam.zoom,
      y: (wy - state.cam.y) * state.cam.zoom
    };
  }

  function screenToWorld(state, sx, sy) {
    return {
      x: sx / state.cam.zoom + state.cam.x,
      y: sy / state.cam.zoom + state.cam.y
    };
  }

  function screenToGrid(state, sx, sy) {
    var w = screenToWorld(state, sx, sy);
    return g.ISO.worldToGrid(w.x, w.y, state.origin);
  }

  function fogAt(state, x, y) {
    if (!g.Sim.walkable && (x < 0 || y < 0 || x >= state.mapN || y >= state.mapN)) return 0;
    if (x < 0 || y < 0 || x >= state.mapN || y >= state.mapN) return 0;
    return state.fog[y * state.mapN + x] || 0;
  }

  function seenLevel(state, e) {
    if (e.fac === 'a') return 2;
    var best = 0;
    if (e.cls === 'unit') return fogAt(state, Math.floor(e.tx), Math.floor(e.ty));
    for (var y = e.ty; y < e.ty + (e.sh || 1); y++) {
      for (var x = e.tx; x < e.tx + (e.sw || 1); x++) best = Math.max(best, fogAt(state, x, y));
    }
    return best;
  }

  function onScreen(state, wx, wy, margin) {
    var s = worldToScreen(state, wx, wy);
    return s.x > -margin && s.y > -margin && s.x < state.view.w + margin && s.y < state.view.h + margin * 0.4;
  }

  function bakeTerrain(state) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(state.world.w));
    c.height = Math.max(1, Math.ceil(state.world.h));
    var ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.fillStyle = '#163844';
    ctx.fillRect(0, 0, c.width, c.height);
    var order = [];
    for (var y = 0; y < state.mapN; y++) {
      for (var x = 0; x < state.mapN; x++) order.push([x, y]);
    }
    order.sort(function (a, b) { return (a[0] + a[1]) - (b[0] + b[1]); });
    for (var i = 0; i < order.length; i++) {
      var tx = order[i][0];
      var ty = order[i][1];
      var tile = state.tiles[ty * state.mapN + tx];
      var asset = state.art['terrain.' + tile.img] || state.art['terrain.grass_0'];
      var w = g.ISO.gridToWorld(tx + 0.5, ty + 0.5, state.origin);
      blit(ctx, asset, 0, 0, w.x, w.y, 1, true);
    }
    /* Decorations from terrain/decals: ground ones are baked, object ones are y-sorted. */
    var names = Object.keys(state.art).filter(function (k) { return k.indexOf('decal.') === 0; });
    var wet = { 'decal.reeds': 1, 'decal.lily_pads': 1 };
    var ground = names.filter(function (k) { return state.art[k].ground && !wet[k]; });
    var objs = names.filter(function (k) { return !state.art[k].ground && !wet[k]; });
    var waterObj = ['decal.reeds'];
    var waterGround = ['decal.lily_pads'];
    state.decor = [];
    function h2(x, y, k) { var n = (x * 73856093) ^ (y * 19349663) ^ (k * 83492791); n = (n ^ (n >>> 13)) * 1274126177; return ((n ^ (n >>> 16)) >>> 0); }
    for (var dy = 0; dy < state.mapN; dy++) {
      for (var dx = 0; dx < state.mapN; dx++) {
        var t = state.tiles[dy * state.mapN + dx];
        var r = h2(dx, dy, 7) % 100;
        var jx = (h2(dx, dy, 3) % 60) - 30;
        var jy = (h2(dx, dy, 5) % 30) - 15;
        var cw = g.ISO.gridToWorld(dx + 0.5, dy + 0.5, state.origin);
        var pickFrom = null;
        if (t.waterBits === 15) { if (r < 6) pickFrom = waterGround; }
        else if (t.waterBits) { if (r < 22) pickFrom = waterObj; }
        else if (state.occ[dy * state.mapN + dx] === 0 && r < 30) pickFrom = r < 20 ? ground : objs;
        if (!pickFrom || !pickFrom.length) continue;
        var key = pickFrom[h2(dx, dy, 11) % pickFrom.length];
        var dec = state.art[key];
        if (!dec) continue;
        if (dec.ground) blit(ctx, dec, 0, 0, cw.x + jx, cw.y + jy, 0.8, false);
        else if (key !== 'decal.campfire' || r % 3 === 0) state.decor.push({ key: key, x: cw.x + jx * 0.6, y: cw.y + jy * 0.6, tx: dx, ty: dy, s: 0.7 });
      }
    }
    state.terrain = c;
    state.rebakeScaled = bakeScaled;
    state.tS = null;
  }

  /* Terrain pre-scaled to device pixels at the current zoom, so each frame is one 1:1 blit
     with no resampling. Rebuilt when zoom or backing-store density changes. */
  function bakeScaled(state) {
    var sc = state.cam.zoom * (state.view.dpr || 1);
    var w = Math.ceil(state.terrain.width * sc);
    var h = Math.ceil(state.terrain.height * sc);
    state.tS = null;
    if (w * h > 14e6 || w < 2 || h < 2) return;
    var c = state.tSCanvas || document.createElement('canvas');
    c.width = w;
    c.height = h;
    var cx = c.getContext('2d', { alpha: false });
    cx.imageSmoothingEnabled = true;
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(state.terrain, 0, 0, w, h);
    state.tSCanvas = c;
    state.tS = c;
    state.tSs = sc;
  }

  function terrainFast(ctx, state, dpr) {
    var sc = state.cam.zoom * dpr;
    if (!state.tS || Math.abs(state.tSs - sc) > 0.002) {
      if (state._lastSc === sc) {
        if (++state._stableN > 8 && state.terrain) bakeScaled(state);
      } else { state._lastSc = sc; state._stableN = 0; }
      if (!state.tS || Math.abs(state.tSs - sc) > 0.002) return false;
    }
    var T = state.tS;
    var sx = state.cam.x * sc;
    var sy = state.cam.y * sc;
    var ix = Math.floor(sx);
    var iy = Math.floor(sy);
    var wd = Math.ceil(state.view.w * dpr) + 1;
    var hd = Math.ceil(state.view.h * dpr) + 1;
    var x0 = Math.max(0, ix);
    var y0 = Math.max(0, iy);
    var x1 = Math.min(T.width, ix + wd);
    var y1 = Math.min(T.height, iy + hd);
    if (x1 <= x0 || y1 <= y0) return true;
    ctx.drawImage(T, x0, y0, x1 - x0, y1 - y0, (x0 - sx) / dpr, (y0 - sy) / dpr, (x1 - x0) / dpr, (y1 - y0) / dpr);
    return true;
  }

  function frameOf(state, e) {
    if (e.cls === 'unit') {
      var anim = e.anim || 'idle';
      if (e.kind === 'worker' && !e.dead && e.order && e.order.t === 'gather') {
        if (e.cargoType && anim === 'walk') anim = 'carry_walk_' + e.cargoType;
        else if (!e.cargoType && e.swinging) anim = 'gather_' + e.order.res;
      }
      var key = 'unit.' + e.fac + '_' + e.kind + '.';
      var asset = state.art[key + anim] || state.art[key + (anim.indexOf('carry') === 0 ? 'walk' : anim.indexOf('gather') === 0 ? 'attack' : 'idle')] ||
        state.art[key + 'idle'];
      if (!asset) return null;
      var n = asset.cols || 1;
      var fps = asset.fps || g.Sim.FPS[anim] || 6;
      var loop = asset.loop != null ? asset.loop : (anim === 'idle' || anim === 'walk');
      if (e.kind === 'worker' && e.swinging && !e.dead) loop = true;
      var f = Math.floor((e.animT || 0) * fps);
      if (loop) f = ((f % n) + n) % n;
      else f = Math.max(0, Math.min(n - 1, f));
      return { asset: asset, col: f, row: e.dir || 0, extra: state.unitScale || 1 };
    }
    if (e.cls === 'building') {
      var b = state.art['building.' + e.fac + '_' + e.kind];
      if (!b) return null;
      return { asset: b, col: e.constructing ? 0 : 1, row: 0, extra: 1 };
    }
    if (e.kind === 'tree' || e.kind === 'stump') {
      var kinds = ['oak', 'pine', 'twisted', 'birch', 'maple', 'palm'];
      var tk = kinds[(e.variant || 0) % 6];
      if (e.kind === 'stump') {
        var fell = state.art['tree.' + tk + '.fell'];
        if (!fell) return null;
        return { asset: fell, col: Math.min((fell.cols || 5) - 1, Math.floor((e.fellT || 9) * (fell.fps || 8))), row: 0, extra: 0.8 };
      }
      var sway = state.art['tree.' + tk + '.sway'];
      if (!sway) return null;
      return { asset: sway, col: Math.floor((state.time || 0) * (sway.fps || 4) + e.id * 1.7) % (sway.cols || 4), row: 0, extra: 0.8 };
    }
    if (e.kind === 'mine') {
      var mine = state.art['prop.goldmine'];
      if (!mine) return null;
      return { asset: mine, col: e.depleted ? 1 : 0, row: 0, extra: 1 };
    }
    return null;
  }

  function diamond(ctx, cx, cy, hw, hh) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - hh);
    ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx - hw, cy);
    ctx.closePath();
  }

  function drawFootprint(ctx, state, tx, ty, sw, sh, color) {
    for (var y = ty; y < ty + sh; y++) {
      for (var x = tx; x < tx + sw; x++) {
        var c = g.ISO.gridToWorld(x + 0.5, y + 0.5, state.origin);
        diamond(ctx, c.x, c.y, 64, 32);
        ctx.fillStyle = color;
        ctx.fill();
      }
    }
  }

  function drawSelection(ctx, state, e) {
    var pulse = state.art['vfx.select_pulse'];
    var sw = e.cls === 'unit' ? (state.unitScale || 1) * 0.75 : (e.sw || 1) * 0.95;
    var wp = g.Sim.entWorld(state, e);
    if (e.fac === 'a' && pulse) {
      var f = Math.floor((state.time || 0) * (pulse.fps || 10)) % (pulse.cols || 1);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      blit(ctx, pulse, f, 0, wp.x, wp.y, sw, false);
      ctx.restore();
      return;
    }
    ctx.strokeStyle = e.fac === 'b' ? 'rgba(240,96,72,0.95)' : 'rgba(242,213,106,0.95)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(wp.x, wp.y, 40 * sw, 20 * sw, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawShadow(ctx, state, w, rx, ry) {
    var q = state.quality;
    if (q && q.shadows === false) return;
    ctx.drawImage(state.shadow, w.x - rx + 7, w.y - ry + 5, rx * 2, ry * 2);
  }

  function qualityOf(state) {
    return state.quality || { level: 2, shadows: true, vignette: true, glow: true, smooth: 'medium' };
  }

  function vignetteLayer(state) {
    var w = state.view.w | 0;
    var h = state.view.h | 0;
    if (w < 1 || h < 1) return null;
    if (state._vig && state._vigW === w && state._vigH === h) return state._vig;
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var vctx = c.getContext('2d');
    var g = vctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.28, w * 0.5, h * 0.55, Math.max(w, h) * 0.68);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(4,8,12,0.4)');
    vctx.fillStyle = g;
    vctx.fillRect(0, 0, w, h);
    state._vig = c;
    state._vigW = w;
    state._vigH = h;
    return c;
  }

  function drawCrystal(ctx, state, ent) {
    var sprite = ent.fac === 'a' ? state.glowA : state.glowB;
    if (!sprite) return;
    var x = ent._wx;
    var y = ent._wy - (ent.sw >= 3 ? 58 : 40);
    var pulse = 0.72 + Math.sin((state.time || 0) * 3.1 + ent.id) * 0.28;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.drawImage(sprite, x - 30, y - 30, 60, 60);
    ctx.restore();
  }

  var FX_KINDS = ['spark', 'dust', 'chip', 'leaf', 'smoke', 'fire', 'trail'];
  var FX_LISTS = {};
  for (var fxk = 0; fxk < FX_KINDS.length; fxk++) FX_LISTS[FX_KINDS[fxk]] = [];

  function drawParticles(ctx, state) {
    var pool = state.particlePool;
    if (!pool) return;
    for (var r = 0; r < FX_KINDS.length; r++) FX_LISTS[FX_KINDS[r]].length = 0;
    var z = state.cam.zoom || 1;
    for (var i = 0; i < pool.length; i++) {
      var p = pool[i];
      if (!p.alive) continue;
      var asset = state.art && state.art['fx.' + p.kind];
      if (asset && asset.source === 'file' && asset.img) {
        var alpha = Math.max(0, p.life / (p.max || 0.001));
        var cols = asset.cols || 1;
        ctx.globalAlpha = alpha;
        blit(ctx, asset, Math.min(cols - 1, Math.floor((1 - alpha) * cols)), 0, p.x, p.y, 1, false);
        ctx.globalAlpha = 1;
        continue;
      }
      var list = FX_LISTS[p.kind] || FX_LISTS.spark;
      list.push(p);
    }
    for (var k = 0; k < FX_KINDS.length; k++) {
      var group = FX_LISTS[FX_KINDS[k]];
      if (!group.length) continue;
      ctx.beginPath();
      for (var j = 0; j < group.length; j++) {
        var pt = group[j];
        var sz = Math.max(pt.size, 4.5 / z);
        var rad = pt.kind === 'smoke' ? sz * 1.3 : (pt.kind === 'dust' ? sz * 1.2 : Math.max(2 / z, sz * 0.7));
        ctx.moveTo(pt.x + rad, pt.y);
        ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
      }
      ctx.fillStyle = group[0].color;
      ctx.globalAlpha = 0.85;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /* ui/hb_*: frame, lagging chip layer, then the colour fill cropped to hp. */
  function drawHP(ctx, state, x, y, ratio, chip, big) {
    var k = big ? 'building' : 'unit';
    var frame = state.art['ui.hb.' + k + '.frame'];
    var color = ratio > 0.6 ? 'green' : ratio >= 0.3 ? 'yellow' : 'red';
    var size = (frame && frame.size) || (big ? [110, 12] : [56, 9]);
    var fillR = (frame && frame.fill) || (big ? [3, 3, 104, 6] : [3, 3, 50, 3]);
    var s = big ? 1 : 1.2;
    var fw = size[0] * s;
    var fh = size[1] * s;
    var dx = Math.round(x - fw / 2);
    var dy = Math.round(y);
    if (frame) ctx.drawImage(frame.img, dx, dy, fw, fh);
    else { ctx.fillStyle = 'rgba(20,16,12,0.85)'; ctx.fillRect(dx, dy, fw, fh); }
    var ox = dx + fillR[0] * s;
    var oy = dy + fillR[1] * s;
    var rw = fillR[2] * s;
    var rh = fillR[3] * s;
    function part(name, r, fallback) {
      if (r <= 0.002) return;
      var img = state.art['ui.hb.' + k + '.' + name];
      if (img) ctx.drawImage(img.img, 0, 0, Math.max(1, img.img.width * r), img.img.height, ox, oy, rw * r, rh);
      else { ctx.fillStyle = fallback; ctx.fillRect(ox, oy, rw * r, rh); }
    }
    if (chip > ratio) part('chip', Math.min(1, chip), '#f4e6c8');
    part(color, Math.max(0, Math.min(1, ratio)), color === 'green' ? '#7dba6a' : color === 'yellow' ? '#e2c15a' : '#d85a4a');
  }

  function drawVfxSprite(ctx, state, name, frame, x, y, scale, alpha) {
    var v = state.art['vfx.' + name];
    if (!v) return false;
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    if (v.additive) ctx.globalCompositeOperation = 'lighter';
    blit(ctx, v, frame % (v.cols || 1), 0, x, y, scale, false);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    return true;
  }

  var SHADOW_FOR = { 2: 'vfx.shadow_building_2x2', 3: 'vfx.shadow_building_3x3' };
  function drawShadowLayer(ctx, state, list, q) {
    if (q.shadows === false) return;
    ctx.globalAlpha = 0.6;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e.kind === 'stump' || e.cls === 'decor') continue;
      var key;
      var sc = 1;
      if (e.cls === 'unit') {
        if (e.dead) continue;
        key = e.kind === 'melee' && e.fac === 'b' ? 'vfx.shadow_unit_large' : 'vfx.shadow_unit';
        sc = (state.unitScale || 1) * 0.8;
      } else if (e.kind === 'tree') { key = 'vfx.shadow_tree'; sc = 0.6; }
      else key = SHADOW_FOR[e.sw >= 3 ? 3 : 2];
      var sh = state.art[key];
      if (sh) blit(ctx, sh, 0, 0, e._wx, e._wy, sc, false);
      else ctx.drawImage(state.shadow, e._wx - 18 * sc, e._wy - 8 * sc, 36 * sc, 16 * sc);
    }
    ctx.globalAlpha = 1;
  }

  function draw(state) {
    var canvas = state.canvas;
    if (!canvas) return;
    var ctx = canvas.getContext('2d', { alpha: false });
    var dpr = state.view.dpr || 1;
    var q = qualityOf(state);
    var now = state.time || 0;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = q.level >= 2 ? 'low' : (q.smooth || 'low');
    ctx.fillStyle = '#102028';
    ctx.fillRect(0, 0, state.view.w, state.view.h);
    var shakeX = 0;
    var shakeY = 0;
    if (state.fxShake !== false && state.shake > 0) {
      var amp = Math.min(4.5, state.shake * 12);
      shakeX = (Math.random() - 0.5) * 2 * amp;
      shakeY = (Math.random() - 0.5) * 2 * amp;
    }
    ctx.save();
    ctx.translate(shakeX, shakeY);
    var fastTerrain = terrainFast(ctx, state, dpr);
    ctx.translate(-state.cam.x * state.cam.zoom, -state.cam.y * state.cam.zoom);
    ctx.scale(state.cam.zoom, state.cam.zoom);

    /* 1. terrain + baked ground decor */
    if (state.terrain && !fastTerrain) {
      var x0 = Math.max(0, state.cam.x - 8);
      var y0 = Math.max(0, state.cam.y - 8);
      var x1 = Math.min(state.terrain.width, state.cam.x + state.view.w / state.cam.zoom + 8);
      var y1 = Math.min(state.terrain.height, state.cam.y + state.view.h / state.cam.zoom + 8);
      if (x1 > x0 && y1 > y0) ctx.drawImage(state.terrain, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    }

    var corners = [
      screenToGrid(state, 0, 0),
      screenToGrid(state, state.view.w, 0),
      screenToGrid(state, state.view.w, state.view.h),
      screenToGrid(state, 0, state.view.h)
    ];
    var minX = Math.max(0, Math.floor(Math.min(corners[0].gx, corners[1].gx, corners[2].gx, corners[3].gx)) - 1);
    var maxX = Math.min(state.mapN - 1, Math.ceil(Math.max(corners[0].gx, corners[1].gx, corners[2].gx, corners[3].gx)) + 1);
    var minY = Math.max(0, Math.floor(Math.min(corners[0].gy, corners[1].gy, corners[2].gy, corners[3].gy)) - 1);
    var maxY = Math.min(state.mapN - 1, Math.ceil(Math.max(corners[0].gy, corners[1].gy, corners[2].gy, corners[3].gy)) + 1);

    /* animated water (water_anim) and shore foam over the baked frame */
    if (q.level >= 1) {
      var water = state.art['terrain.water_anim'];
      var wf = water ? Math.floor(now * (water.fps || 6)) % (water.cols || 8) : 0;
      for (var ty = minY; ty <= maxY; ty++) {
        for (var tx = minX; tx <= maxX; tx++) {
          var tile = state.tiles[ty * state.mapN + tx];
          if (!tile.waterBits) continue;
          var tc = g.ISO.gridToWorld(tx + 0.5, ty + 0.5, state.origin);
          if (tile.waterBits === 15) { if (water && wf) blit(ctx, water, wf, 0, tc.x, tc.y, 1, true); continue; }
          var foam = state.art['terrain.foam_' + (tile.waterBits < 10 ? '0' : '') + tile.waterBits];
          if (foam) blit(ctx, foam, Math.floor(now * (foam.fps || 8) + tx) % (foam.cols || 8), 0, tc.x, tc.y, 1, true);
        }
      }
    }

    /* fog: one batched path per level (two fills per frame) */
    for (var lvl = 0; lvl < 2; lvl++) {
      ctx.beginPath();
      var any = false;
      for (var fy = minY; fy <= maxY; fy++) {
        for (var fx = minX; fx <= maxX; fx++) {
          if (state.fog[fy * state.mapN + fx] !== lvl) continue;
          var c = g.ISO.gridToWorld(fx + 0.5, fy + 0.5, state.origin);
          ctx.moveTo(c.x, c.y - 33); ctx.lineTo(c.x + 65, c.y); ctx.lineTo(c.x, c.y + 33); ctx.lineTo(c.x - 65, c.y); ctx.closePath();
          any = true;
        }
      }
      if (any) { ctx.fillStyle = lvl === 0 ? 'rgba(8,12,20,0.72)' : 'rgba(10,14,22,0.38)'; ctx.fill(); }
    }

    state.decals.forEach(function (d) {
      ctx.fillStyle = 'rgba(40,24,16,0.45)';
      ctx.beginPath();
      ctx.ellipse(d.x, d.y, d.r, d.r * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
    });

    if (state.placement) {
      var p = state.placement;
      drawFootprint(ctx, state, p.tx, p.ty, p.sw, p.sh, p.valid ? 'rgba(70,190,110,0.38)' : 'rgba(210,60,50,0.38)');
    }

    var selected = state.selected;
    var list = [];
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.remove) continue;
      var visE = seenLevel(state, e);
      if (e.cls === 'unit' && visE < 2) continue;
      if (e.cls !== 'unit' && visE < 1) continue;
      var w = g.Sim.entWorld(state, e);
      if (!onScreen(state, w.x, w.y, e.cls === 'building' ? 520 : 200)) continue;
      e._wx = w.x;
      e._wy = w.y;
      e._vis = visE;
      list.push(e);
    }
    var decor = state.decor || [];
    for (var di = 0; di < decor.length; di++) {
      var d = decor[di];
      if (state.occ[d.ty * state.mapN + d.tx] > 0) continue;
      if (state.fog[d.ty * state.mapN + d.tx] === 0) continue;
      if (!onScreen(state, d.x, d.y, 120)) continue;
      d._wx = d.x; d._wy = d.y; d.id = -1 - di; d.cls = 'decor';
      list.push(d);
    }
    list.sort(function (a, b) { return a._wy - b._wy || a.id - b.id; });

    /* 3. shadows, 4. selection circles */
    drawShadowLayer(ctx, state, list, q);
    for (var s = 0; s < list.length; s++) {
      if (list[s].cls !== 'decor' && selected.has(list[s].id)) drawSelection(ctx, state, list[s]);
    }

    /* 5. y-sorted objects */
    var glint = state.art['prop.glint'];
    for (var n = 0; n < list.length; n++) {
      var ent = list[n];
      if (ent.cls === 'decor') {
        blit(ctx, state.art[ent.key], 0, 0, ent._wx, ent._wy, ent.s, false);
        continue;
      }
      var fr = frameOf(state, ent);
      if (!fr) continue;
      var jx = 0;
      var jy = 0;
      if (ent.wiggle > 0) {
        jx = Math.sin(ent.wiggle * 48) * 3.2;
        jy = Math.cos(ent.wiggle * 48) * 1.1;
      }
      ctx.save();
      if (ent.cls === 'unit' && ent.dead) {
        var left = (ent.deathDur || 0.7) + 3.2 - (ent.dieT || 0);
        ctx.globalAlpha = Math.max(0, Math.min(1, left / 0.8));
      } else if (ent._vis === 1 && ent.fac !== 'a') ctx.globalAlpha = 0.72;
      else if (ent.constructing) ctx.globalAlpha = 0.92;
      if (q.glow && ent.kind === 'main' && ent.cls === 'building') drawCrystal(ctx, state, ent);
      blit(ctx, fr.asset, fr.col, fr.row, ent._wx + jx, ent._wy + jy, fr.extra, false);
      if (ent.kind === 'mine' && !ent.depleted && glint && q.level >= 1) {
        ctx.globalCompositeOperation = 'lighter';
        blit(ctx, glint, Math.floor(now * (glint.fps || 8)) % (glint.cols || 8), 0, ent._wx, ent._wy, 1, false);
        ctx.globalCompositeOperation = 'source-over';
      }
      if (ent.flash > 0 && ent.cls === 'unit') {
        /* hit flash: re-draw the frame additively for a short white-hot pop */
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(0.7, ent.flash / 0.16 * 0.7);
        blit(ctx, fr.asset, fr.col, fr.row, ent._wx + jx, ent._wy + jy, fr.extra, false);
        ctx.globalCompositeOperation = 'source-over';
      } else if (ent.flash > 0) {
        ctx.globalAlpha = Math.min(0.5, ent.flash / 0.16 * 0.5);
        ctx.fillStyle = '#fff8ee';
        ctx.beginPath();
        ctx.ellipse(ent._wx + jx, ent._wy + jy - 40, 60, 46, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (state.placement) {
      var ghost = state.art['building.a_' + state.placement.kind];
      var gw = g.ISO.gridToWorld(state.placement.tx + state.placement.sw / 2, state.placement.ty + state.placement.sh / 2, state.origin);
      ctx.save();
      ctx.globalAlpha = 0.55;
      blit(ctx, ghost, 0, 0, gw.x, gw.y, 1, false);
      ctx.restore();
    }

    /* 6. VFX: projectiles, building fire/smoke, sprite effects, procedural particles */
    state.projectiles.forEach(function (p) {
      var a = g.ISO.gridToWorld(p.x, p.y, state.origin);
      var b = g.ISO.gridToWorld(p.x - (p.dx || 0) * 0.12, p.y - (p.dy || 0) * 0.12, state.origin);
      a.y -= 30; b.y -= 30;
      if (q.glow) {
        var glow = p.fac === 'a' ? state.glowA : state.glowB;
        if (glow) ctx.drawImage(glow, a.x - 14, a.y - 14, 28, 28);
      }
      ctx.strokeStyle = p.fac === 'a' ? '#e7f7ff' : '#ffb15a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(a.x, a.y);
      ctx.stroke();
      if (p.how === 'firepot') {
        ctx.fillStyle = '#ffcf6a';
        ctx.beginPath();
        ctx.arc(a.x, a.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    if (q.level >= 1) {
      for (var bi = 0; bi < list.length; bi++) {
        var bd = list[bi];
        if (bd.cls !== 'building' || bd.dead || bd.constructing || !bd.maxHp) continue;
        var ratio = bd.hp / bd.maxHp;
        if (ratio > 0.6) continue;
        var fireName = ratio < 0.2 ? 'fire_large' : ratio < 0.4 ? 'fire_medium' : 'fire_small';
        var fireArt = state.art['vfx.' + fireName];
        var smoke = state.art['vfx.smoke_loop'];
        var ff = Math.floor(now * 12 + bd.id);
        var ox = (bd.id % 3 - 1) * 26 * bd.sw;
        if (smoke) drawVfxSprite(ctx, state, 'smoke_loop', Math.floor(now * (smoke.fps || 8) + bd.id), bd._wx + ox, bd._wy - 60 * bd.sw / 2, 0.9, 0.8);
        if (fireArt && ratio <= 0.5) drawVfxSprite(ctx, state, fireName, ff, bd._wx + ox, bd._wy - 22 * bd.sw / 2, 0.9, 1);
      }
    }

    var vfx = state.vfx || [];
    for (var vi = 0; vi < vfx.length; vi++) {
      var fxs = vfx[vi];
      var spec = state.art['vfx.' + fxs.n];
      if (!spec) continue;
      drawVfxSprite(ctx, state, fxs.n, Math.floor(fxs.t * (spec.fps || 10)), fxs.x, fxs.y, fxs.s, 1);
    }

    if (q.level >= 1) {
      selected.forEach(function (id) {
        var se = state.byId.get(id);
        if (!se || se.cls !== 'building' || se.fac !== 'a' || !se.rally) return;
        var rf = state.art['vfx.rally_flag'];
        if (!rf) return;
        var rw = g.ISO.gridToWorld(se.rally.x, se.rally.y, state.origin);
        drawVfxSprite(ctx, state, 'rally_flag', Math.floor(now * (rf.fps || 10)), rw.x, rw.y, 0.8, 1);
      });
    }

    drawParticles(ctx, state);

    if (state.marker) {
      var mw = g.ISO.gridToWorld(state.marker.gx, state.marker.gy, state.origin);
      ctx.strokeStyle = 'rgba(242,213,106,' + Math.max(0, state.marker.life) + ')';
      ctx.lineWidth = 2;
      diamond(ctx, mw.x, mw.y, 18, 9);
      ctx.stroke();
    }

    state.floaters.forEach(function (f) {
      ctx.globalAlpha = Math.max(0, f.life / f.max);
      ctx.fillStyle = f.color;
      ctx.font = '700 ' + Math.round(16 / (state.cam.zoom || 1)) + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(f.text, f.x, f.y);
      ctx.globalAlpha = 1;
    });

    ctx.restore();

    /* 7. health bars (screen space) */
    for (var h = 0; h < list.length; h++) {
      var ent2 = list[h];
      if (ent2.cls === 'decor') continue;
      var show = selected.has(ent2.id) || (ent2.hp != null && ent2.maxHp && ent2.hp < ent2.maxHp - 0.5) ||
        (ent2.cls === 'unit' && ent2.kind !== 'worker');
      if (ent2.dead || ent2.kind === 'tree' || ent2.kind === 'mine' || ent2.kind === 'stump') {
        if (!(selected.has(ent2.id) && ent2.kind === 'mine')) continue;
      }
      if (!show && !ent2.constructing) continue;
      var sc = worldToScreen(state, ent2._wx + shakeX / state.cam.zoom, ent2._wy + shakeY / state.cam.zoom);
      var lift = ent2.cls === 'unit' ? 84 * (state.unitScale || 1) : (ent2.sw >= 3 ? 300 : 170);
      if (ent2.cls === 'resource') lift = 120;
      var y = sc.y - lift * state.cam.zoom - 6;
      var big = ent2.cls !== 'unit';
      if (ent2.constructing) drawHP(ctx, state, sc.x, y, Math.max(0.02, ent2.progress || 0), 0, big);
      else if (ent2.hp != null && ent2.maxHp) drawHP(ctx, state, sc.x, y, Math.max(0, ent2.hp / ent2.maxHp), (ent2.hpChip || ent2.hp) / ent2.maxHp, big);
    }

    /* 8. ambient: cloud shadows, warm light, vignette */
    var cloud = state.art['ambient.cloud'];
    if (cloud && q.level >= 2) {
      var cw = cloud.img.width * state.cam.zoom * 1.6;
      var chh = cloud.img.height * state.cam.zoom * 1.6;
      var offX = -(((state.cam.x * state.cam.zoom) + now * 6 * state.cam.zoom) % cw + cw) % cw;
      var offY = -(((state.cam.y * state.cam.zoom) + now * 2.5 * state.cam.zoom) % chh + chh) % chh;
      ctx.globalAlpha = 0.55;
      for (var cy = offY; cy < state.view.h; cy += chh) {
        for (var cx = offX; cx < state.view.w; cx += cw) ctx.drawImage(cloud.img, cx, cy, cw, chh);
      }
      ctx.globalAlpha = 1;
    }
    var sun = state.art['ambient.sunlight'];
    if (sun && q.level >= 2) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.35;
      ctx.drawImage(sun.img, 0, 0, state.view.w, state.view.h);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    if (q.vignette) {
      var vimg = state.art['ambient.vignette'];
      if (vimg) ctx.drawImage(vimg.img, 0, 0, state.view.w, state.view.h);
      else {
        var vig = vignetteLayer(state);
        if (vig) ctx.drawImage(vig, 0, 0, state.view.w, state.view.h);
      }
    }

    if (state.box) {
      ctx.strokeStyle = '#f2d56a';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(state.box.x0, state.box.y0, state.box.x1 - state.box.x0, state.box.y1 - state.box.y0);
      ctx.fillStyle = 'rgba(242,213,106,0.12)';
      ctx.fillRect(state.box.x0, state.box.y0, state.box.x1 - state.box.x0, state.box.y1 - state.box.y0);
    }
  }

  /* Strict hit test on the drawn sprite, used when own units are selected so a tap on
     nearby ground issues a move instead of selecting. Units: the opaque sprite box.
     Buildings: inside the footprint diamond and not on its front (ground) half.
     Trees/mines keep the footprint test so gather taps still land. */
  var BODY = { worker: [26, 74], melee: [28, 82], ranged: [24, 80] };
  var ALPHA = {};
  function alphaOf(asset) {
    if (!asset || !asset.img || !asset.img.width) return null;
    var key = asset.key || asset.img.src;
    if (ALPHA[key] !== undefined) return ALPHA[key];
    var out = null;
    try {
      var c = document.createElement('canvas');
      c.width = asset.img.width; c.height = asset.img.height;
      var cx = c.getContext('2d', { willReadFrequently: true });
      cx.drawImage(asset.img, 0, 0);
      out = { d: cx.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
    } catch (err) { out = null; }
    ALPHA[key] = out;
    return out;
  }
  function onBody(state, e, sx, sy) {
    var w = g.Sim.entWorld(state, e);
    var p = screenToWorld(state, sx, sy);
    var dx = p.x - w.x, dy = p.y - w.y;
    var pad = 3 / (state.cam.zoom || 1);
    if (e.cls === 'unit') {
      var b = BODY[e.kind] || [26, 78];
      if (Math.abs(dx) > b[0] + pad || dy > 3 + pad || dy < -b[1] - pad) return false;
      var fr = frameOf(state, e);
      var al = fr && alphaOf(fr.asset);
      if (!al) return true;
      var ex = fr.extra || 1;
      var asc = fr.asset.scale || 1;
      var px = Math.floor((dx / ex + fr.asset.ax) * asc) + fr.col * fr.asset.frameW, py = Math.floor((dy / ex + fr.asset.ay) * asc) + (e.dir || 0) * fr.asset.frameH;
      if (px < 0 || py < 0 || px >= al.w || py >= al.h) return false;
      if (al.d[(py * al.w + px) * 4 + 3] > 40) return true;
      /* small finger tolerance: accept if an opaque pixel is within pad */
      var rp = Math.ceil(pad / ex * asc);
      for (var oy = -rp; oy <= rp; oy++) for (var ox = -rp; ox <= rp; ox++) {
        var xx = px + ox, yy = py + oy;
        if (xx < 0 || yy < 0 || xx >= al.w || yy >= al.h) continue;
        if (al.d[(yy * al.w + xx) * 4 + 3] > 40) return true;
      }
      return false;
    }
    if (e.cls === 'building') {
      var hw = (e.sw >= 3 ? 192 : 128);
      if (Math.abs(dx) > hw + pad) return false;
      if (dy > 4 + pad) return false;
      if (dy > -10 && Math.abs(dx) > hw * 0.8) return false;
      /* Back half of the footprint and the sprite above it: opaque sprite pixels are the body. */
      if (dy <= 0 || Math.abs(dx) / hw + Math.abs(dy) / (hw / 2) <= 1.0 + pad / hw || dy < -hw / 2) {
        var fb = frameOf(state, e);
        var ab = fb && alphaOf(fb.asset);
        if (ab) {
          var sb = fb.asset.scale || 1;
          var bx = Math.floor((dx + fb.asset.ax) * sb) + fb.col * fb.asset.frameW, by = Math.floor((dy + fb.asset.ay) * sb);
          var rb = Math.ceil(pad * sb);
          for (var yy2 = by - rb; yy2 <= by + rb; yy2++) for (var xx2 = bx - rb; xx2 <= bx + rb; xx2++) {
            if (xx2 < 0 || yy2 < 0 || xx2 >= ab.w || yy2 >= ab.h) continue;
            if (ab.d[(yy2 * ab.w + xx2) * 4 + 3] > 40) return true;
          }
          return false;
        }
      }
      return dy <= 0 && Math.abs(dx) <= hw * 0.8;
    }
    return true;
  }

  function pick(state, sx, sy, slop) {
    slop = slop || 1;
    var bestU = null;
    var bestD = 1.15 * slop;
    for (var i = state.ents.length - 1; i >= 0; i--) {
      var e = state.ents[i];
      if (e.cls !== 'unit' || e.dead || e.remove) continue;
      if (seenLevel(state, e) < 2) continue;
      var w = g.Sim.entWorld(state, e);
      var sc = worldToScreen(state, w.x, w.y);
      var dx = (sc.x - sx) / 30;
      var cy0 = sc.y - 20 * state.cam.zoom;
      var dy = (cy0 - sy) / 30;
      var d = Math.hypot(dx, dy);
      if (d < bestD) { bestD = d; bestU = e; }
    }
    if (bestU) return bestU;
    var grid = screenToGrid(state, sx, sy);
    var buildings = [];
    for (var b = 0; b < state.ents.length; b++) {
      var ent = state.ents[b];
      if (ent.remove || ent.dead) continue;
      if (ent.cls !== 'building' && ent.kind !== 'mine' && ent.kind !== 'tree') continue;
      if (seenLevel(state, ent) < 1 && ent.fac !== 'a') continue;
      var hit = grid.gx >= ent.tx && grid.gx < ent.tx + ent.sw && grid.gy >= ent.ty && grid.gy < ent.ty + ent.sh;
      if (!hit && ent.cls === 'building') {
        var w2 = g.Sim.entWorld(state, ent);
        var sc2 = worldToScreen(state, w2.x, w2.y);
        if (sx > sc2.x - 70 && sx < sc2.x + 70 && sy > sc2.y - 120 && sy < sc2.y + 24) hit = true;
      }
      if (hit) buildings.push(ent);
    }
    buildings.sort(function (a, b) {
      return (b.tx + b.ty) - (a.tx + a.ty);
    });
    return buildings[0] || null;
  }

  function drawMinimap(state) {
    var c = state.minimap;
    if (!c || !state.terrain) return;
    if (c.width !== 180) { c.width = 180; c.height = 180; }
    var ctx = c.getContext('2d');
    var win = { x: 0, y: 0, w: 180, h: 180 };
    ctx.clearRect(0, 0, 180, 180);
    ctx.save();
    ctx.beginPath();
    ctx.rect(win.x, win.y, win.w, win.h);
    ctx.clip();
    ctx.drawImage(state.terrain, win.x, win.y, win.w, win.h);
    var MAP = state.mapN;
    for (var y = 0; y < MAP; y++) {
      for (var x = 0; x < MAP; x++) {
        var v = state.fog[y * MAP + x];
        if (v === 2) continue;
        var wp = g.ISO.gridToWorld(x + 0.5, y + 0.5, state.origin);
        var mx = win.x + (wp.x / state.terrain.width) * win.w;
        var my = win.y + (wp.y / state.terrain.height) * win.h;
        ctx.fillStyle = v === 0 ? 'rgba(0,0,0,0.62)' : 'rgba(0,0,0,0.3)';
        ctx.fillRect(mx - 1, my - 1, 3, 3);
      }
    }
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.dead || e.remove) continue;
      if (e.cls === 'unit' && seenLevel(state, e) < 2) continue;
      if (e.cls !== 'unit' && e.fac === 'b' && seenLevel(state, e) < 1) continue;
      var anchor = g.Sim.entAnchor(e);
      var ww = g.ISO.gridToWorld(anchor.gx, anchor.gy, state.origin);
      var mx2 = win.x + (ww.x / state.terrain.width) * win.w;
      var my2 = win.y + (ww.y / state.terrain.height) * win.h;
      ctx.fillStyle = e.fac === 'a' ? '#8ee0d8' : e.fac === 'b' ? '#e07048' : '#e2c56a';
      var sz = e.cls === 'building' ? 3.2 : 2;
      ctx.fillRect(mx2 - sz / 2, my2 - sz / 2, sz, sz);
    }
    var vx = win.x + (state.cam.x / state.terrain.width) * win.w;
    var vy = win.y + (state.cam.y / state.terrain.height) * win.h;
    var vw = (state.view.w / state.cam.zoom) / state.terrain.width * win.w;
    var vh = (state.view.h / state.cam.zoom) / state.terrain.height * win.h;
    ctx.strokeStyle = '#f2d48a';
    ctx.lineWidth = 1;
    ctx.strokeRect(vx, vy, vw, vh);
    ctx.restore();
  }

  g.Render = {
    blit: blit,
    makeShadow: makeShadow,
    makeGlow: makeGlow,
    bakeTerrain: bakeTerrain,
    draw: draw,
    drawMinimap: drawMinimap,
    worldToScreen: worldToScreen,
    screenToWorld: screenToWorld,
    screenToGrid: screenToGrid,
    pick: pick,
    onBody: onBody
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
