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
    state.terrain = c;
  }

  function frameOf(state, e) {
    if (e.cls === 'unit') {
      var anim = e.anim || 'idle';
      var asset = state.art['unit.' + e.fac + '_' + e.kind + '.' + anim] ||
        state.art['unit.' + e.fac + '_' + e.kind + '.idle'];
      if (!asset) return null;
      var n = asset.cols || 1;
      var fps = asset.fps || g.Sim.FPS[anim] || 6;
      var loop = anim === 'idle' || anim === 'walk';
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
      var trees = state.art['prop.trees'];
      if (!trees) return null;
      var col = e.kind === 'stump' ? 3 : (e.variant || 0) % 3;
      return { asset: trees, col: col, row: 0, extra: 1 };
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
    var key = e.fac === 'a' ? 'ui.select.friendly' : e.fac === 'b' ? 'ui.select.enemy' : 'ui.select.neutral';
    var asset = state.art[key];
    var w = g.Sim.entWorld(state, e);
    var extra = 1;
    if (e.cls === 'unit') extra = state.unitScale || 1;
    else if ((e.sw || 1) >= 3) extra = 2.2;
    else if ((e.sw || 1) >= 2) extra = 1.5;
    blit(ctx, asset, 0, 0, w.x, w.y, extra, false);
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
    var x = ent._wx;
    var y = ent._wy - (ent.sw >= 3 ? 58 : 40);
    var pulse = 0.62 + Math.sin((state.time || 0) * 3.1 + ent.id) * 0.22;
    var rgb = ent.fac === 'a' ? '130,220,210' : '232,126,72';
    var grd = ctx.createRadialGradient(x, y, 1, x, y, 30);
    grd.addColorStop(0, 'rgba(' + rgb + ',' + (0.9 * pulse) + ')');
    grd.addColorStop(1, 'rgba(' + rgb + ',0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(x, y, 30, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawParticle(ctx, state, p) {
    var alpha = Math.max(0, p.life / (p.max || 0.001));
    var asset = state.art && state.art['fx.' + p.kind];
    if (asset && asset.source === 'file' && asset.img) {
      var cols = asset.cols || 1;
      var col = Math.min(cols - 1, Math.floor((1 - alpha) * cols));
      ctx.globalAlpha = alpha;
      blit(ctx, asset, col, 0, p.x, p.y, 1, false);
      ctx.globalAlpha = 1;
      return;
    }
    var z = state.cam.zoom || 1;
    var sz = Math.max(p.size, 4.5 / z);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    if (p.kind === 'smoke') {
      ctx.beginPath();
      ctx.arc(p.x, p.y, sz * (1.55 - alpha * 0.35), 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'fire') {
      ctx.beginPath();
      ctx.arc(p.x, p.y, sz, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = alpha * 0.9;
      ctx.fillStyle = 'rgba(255,220,140,0.95)';
      ctx.beginPath();
      ctx.arc(p.x, p.y - 1 / z, Math.max(1.5 / z, sz * 0.45), 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'dust') {
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, sz * 1.5, sz * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'chip' || p.kind === 'leaf') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot || 0);
      ctx.fillRect(-sz, -sz * 0.35, sz * 2, sz * 0.7);
      ctx.restore();
    } else if (p.kind === 'trail') {
      ctx.fillRect(p.x - sz * 0.5, p.y - sz * 0.5, sz, sz);
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(2 / z, sz * 0.7), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawHP(ctx, state, x, y, ratio) {
    var s = 1.35;
    var frame = state.art['ui.hp.frame'];
    var color = ratio > 0.6 ? 'green' : ratio >= 0.3 ? 'yellow' : 'red';
    var fill = state.art['ui.hp.' + color];
    var fw = 56 * s;
    var fh = 10 * s;
    var dx = x - fw / 2;
    var dy = y;
    if (frame) ctx.drawImage(frame.img, dx, dy, fw, fh);
    else {
      ctx.fillStyle = 'rgba(20,16,12,0.85)';
      ctx.fillRect(dx, dy, fw, fh);
    }
    var ox = 3 * s;
    var oy = 3 * s;
    var rw = 50 * s * Math.max(0, Math.min(1, ratio));
    var rh = 4 * s;
    if (fill && rw > 0.5) {
      var srcW = Math.max(0.01, fill.frameW * ratio);
      ctx.drawImage(fill.img, 0, 0, srcW, fill.frameH, dx + ox, dy + oy, rw, rh);
    } else if (rw > 0.5) {
      ctx.fillStyle = color === 'green' ? '#7dba6a' : color === 'yellow' ? '#e2c15a' : '#d85a4a';
      ctx.fillRect(dx + ox, dy + oy, rw, rh);
    }
  }

  function draw(state) {
    var canvas = state.canvas;
    if (!canvas) return;
    var ctx = canvas.getContext('2d', { alpha: false });
    var dpr = state.view.dpr || 1;
    var q = qualityOf(state);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = q.smooth || 'medium';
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
    ctx.translate(-state.cam.x * state.cam.zoom, -state.cam.y * state.cam.zoom);
    ctx.scale(state.cam.zoom, state.cam.zoom);

    if (state.terrain) {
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
    var minX = Math.floor(Math.min(corners[0].gx, corners[1].gx, corners[2].gx, corners[3].gx)) - 1;
    var maxX = Math.ceil(Math.max(corners[0].gx, corners[1].gx, corners[2].gx, corners[3].gx)) + 1;
    var minY = Math.floor(Math.min(corners[0].gy, corners[1].gy, corners[2].gy, corners[3].gy)) - 1;
    var maxY = Math.ceil(Math.max(corners[0].gy, corners[1].gy, corners[2].gy, corners[3].gy)) + 1;
    for (var fy = minY; fy <= maxY; fy++) {
      for (var fx = minX; fx <= maxX; fx++) {
        if (fx < 0 || fy < 0 || fx >= state.mapN || fy >= state.mapN) continue;
        var vis = state.fog[fy * state.mapN + fx];
        if (vis === 2) continue;
        var c = g.ISO.gridToWorld(fx + 0.5, fy + 0.5, state.origin);
        diamond(ctx, c.x, c.y, 64, 32);
        ctx.fillStyle = vis === 0 ? 'rgba(8,12,20,0.72)' : 'rgba(10,14,22,0.38)';
        ctx.fill();
      }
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
      if (!onScreen(state, w.x, w.y, e.cls === 'building' ? 520 : 160)) continue;
      e._wx = w.x;
      e._wy = w.y;
      e._vis = visE;
      list.push(e);
    }
    list.sort(function (a, b) { return a._wy - b._wy || a.id - b.id; });

    for (var s = 0; s < list.length; s++) {
      if (selected.has(list[s].id)) drawSelection(ctx, state, list[s]);
    }

    for (var n = 0; n < list.length; n++) {
      var ent = list[n];
      var fr = frameOf(state, ent);
      var rx = ent.cls === 'unit' ? 16 * (state.unitScale || 1) : 22 * (ent.sw || 1);
      drawShadow(ctx, state, { x: ent._wx, y: ent._wy }, rx, rx * 0.42);
      if (!fr) continue;
      var jx = 0;
      var jy = 0;
      if (ent.wiggle > 0) {
        jx = Math.sin(ent.wiggle * 48) * 3.2;
        jy = Math.cos(ent.wiggle * 48) * 1.1;
      }
      ctx.save();
      if (ent.cls === 'unit' && ent.dead) ctx.globalAlpha = Math.max(0, 1 - (ent.dieT || 0) / 1.05);
      else if (ent._vis === 1 && ent.fac !== 'a') ctx.globalAlpha = 0.72;
      else if (ent.constructing) ctx.globalAlpha = 0.92;
      if (q.glow && ent.kind === 'main' && ent.cls === 'building') drawCrystal(ctx, state, ent);
      blit(ctx, fr.asset, fr.col, fr.row, ent._wx + jx, ent._wy + jy, fr.extra, false);
      if (ent.flash > 0) {
        ctx.globalAlpha = Math.min(0.85, ent.flash / 0.16);
        ctx.fillStyle = '#fff8ee';
        ctx.beginPath();
        ctx.ellipse(ent._wx + jx, ent._wy + jy - 18, rx * 0.55, rx * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      if (ent.cargoType) {
        ctx.fillStyle = ent.cargoType === 'gold' ? '#f2d56a' : '#8a5a32';
        ctx.beginPath();
        if (ent.cargoType === 'gold') ctx.arc(ent._wx - 10, ent._wy - 28, 5, 0, Math.PI * 2);
        else ctx.fillRect(ent._wx - 14, ent._wy - 32, 10, 6);
        if (ent.cargoType === 'gold') ctx.fill();
        else ctx.fill();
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

    state.projectiles.forEach(function (p) {
      var a = g.ISO.gridToWorld(p.x, p.y, state.origin);
      var b = g.ISO.gridToWorld(p.x - (p.dx || 0) * 0.12, p.y - (p.dy || 0) * 0.12, state.origin);
      if (q.glow) {
        var glow = ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, 12);
        glow.addColorStop(0, p.fac === 'a' ? 'rgba(210,245,255,0.85)' : 'rgba(255,190,110,0.85)');
        glow.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(a.x, a.y, 12, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = p.fac === 'a' ? '#e7f7ff' : '#ffb15a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(a.x, a.y);
      ctx.stroke();
    });

    var pool = state.particlePool;
    if (pool) {
      for (var pi = 0; pi < pool.length; pi++) {
        if (pool[pi].alive) drawParticle(ctx, state, pool[pi]);
      }
    }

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

    if (q.vignette) {
      var vig = vignetteLayer(state);
      if (vig) ctx.drawImage(vig, 0, 0, state.view.w, state.view.h);
      var day = ((state.time || 0) % 160) / 160;
      var warm = Math.sin(day * Math.PI);
      ctx.fillStyle = warm > 0.45 ? 'rgba(255, 206, 140, 0.045)' : 'rgba(70, 120, 150, 0.06)';
      ctx.fillRect(0, 0, state.view.w, state.view.h);
    }

    /* Screen-space bars */
    for (var h = 0; h < list.length; h++) {
      var ent2 = list[h];
      var show = selected.has(ent2.id) || (ent2.hp != null && ent2.maxHp && ent2.hp < ent2.maxHp - 0.5) ||
        (ent2.cls === 'unit' && ent2.kind !== 'worker');
      if (ent2.dead || ent2.kind === 'tree' || ent2.kind === 'mine' || ent2.kind === 'stump') {
        if (!(selected.has(ent2.id) && ent2.kind === 'mine')) continue;
      }
      if (!show && !ent2.constructing) continue;
      var sc = worldToScreen(state, ent2._wx, ent2._wy);
      var fr2 = frameOf(state, ent2);
      var lift = 36;
      if (fr2) lift = fr2.asset.ay * fr2.extra * state.cam.zoom + 8;
      if (ent2.constructing) drawHP(ctx, state, sc.x, sc.y - lift, Math.max(0.02, ent2.progress || 0));
      else if (ent2.hp != null && ent2.maxHp) drawHP(ctx, state, sc.x, sc.y - lift, Math.max(0, ent2.hp / ent2.maxHp));
    }

    if (state.box) {
      ctx.strokeStyle = '#f2d56a';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(state.box.x0, state.box.y0, state.box.x1 - state.box.x0, state.box.y1 - state.box.y0);
      ctx.fillStyle = 'rgba(242,213,106,0.12)';
      ctx.fillRect(state.box.x0, state.box.y0, state.box.x1 - state.box.x0, state.box.y1 - state.box.y0);
    }

    if (state.showFps) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(8, 52, 108, 22);
      ctx.fillStyle = '#f6edd4';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText((state.fps || 0).toFixed(0) + ' FPS Q' + (q.level == null ? 2 : q.level), 14, 67);
    }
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
      var dx = (sc.x - sx) / (22 * (state.unitScale || 1));
      var dy = (sc.y - sy) / 16;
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
    var win = { x: 12, y: 12, w: 156, h: 156 };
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
    var frame = state.art['ui.minimap'];
    if (frame) ctx.drawImage(frame.img, 0, 0, 180, 180);
  }

  g.Render = {
    blit: blit,
    makeShadow: makeShadow,
    bakeTerrain: bakeTerrain,
    draw: draw,
    drawMinimap: drawMinimap,
    worldToScreen: worldToScreen,
    screenToWorld: screenToWorld,
    screenToGrid: screenToGrid,
    pick: pick
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
