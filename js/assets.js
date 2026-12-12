/* Data-driven loader. Manifest paths win. Missing files become procedural
   sheets with the same frame size, anchor, columns and direction rows. */
(function (g) {
  'use strict';

  function loadImage(src) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = src;
    });
  }

  function pathFor(p, scale) {
    if (!p) return null;
    return scale === 1 ? p.replace('@2x', '@1x') : p.replace('@1x', '@2x');
  }

  async function loadScaled(primary2x, preferred) {
    var order = preferred === 2 ? [2, 1] : [1, 2];
    for (var i = 0; i < order.length; i++) {
      var s = order[i];
      var rel = pathFor(primary2x, s);
      if (!rel) continue;
      var img = await loadImage('assets/' + rel);
      if (img) return { img: img, scale: s, rel: rel };
      var alt = await loadImage(rel);
      if (alt) return { img: alt, scale: s, rel: rel };
    }
    return null;
  }

  function makeRecord(img, source, scale, frame, frame1, anchor1, cols, rows) {
    var fr = scale === 2 ? frame : frame1;
    return {
      img: img,
      source: source,
      scale: scale,
      frameW: fr[0],
      frameH: fr[1],
      destW: frame1[0],
      destH: frame1[1],
      ax: anchor1[0],
      ay: anchor1[1],
      cols: cols,
      rows: rows
    };
  }

  function blank(w, h, cols, rows, ax, ay, draw) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * cols));
    c.height = Math.max(1, Math.round(h * rows));
    var ctx = c.getContext('2d');
    draw(ctx, w, h, cols, rows);
    return {
      img: c, source: 'proc', scale: 1,
      frameW: w, frameH: h, destW: w, destH: h,
      ax: ax, ay: ay, cols: cols, rows: rows
    };
  }

  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.max(0, Math.min(255, ((n >> 16) & 255) + amt));
    var gg = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
    var b = Math.max(0, Math.min(255, (n & 255) + amt));
    return 'rgb(' + r + ',' + gg + ',' + b + ')';
  }

  function diamond(ctx, cx, cy, hw, hh) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - hh);
    ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx - hw, cy);
    ctx.closePath();
  }

  function procTerrain(id) {
    var name = id.slice('terrain.'.length);
    return blank(128, 64, 1, 1, 64, 32, function (ctx) {
      var water = name.indexOf('water') === 0 || name.indexOf('shore') === 0;
      var dirt = name.indexOf('dirt') === 0 || name.indexOf('grass_dirt') === 0;
      var base = water ? '#2a6d86' : dirt ? '#8d6b3e' : '#3f7a34';
      var light = water ? '#6ec4d4' : dirt ? '#c4a06a' : '#7dad45';
      var grd = ctx.createLinearGradient(20, 4, 108, 60);
      grd.addColorStop(0, light);
      grd.addColorStop(0.55, base);
      grd.addColorStop(1, shade(base, -28));
      diamond(ctx, 64, 32, 64, 32);
      ctx.fillStyle = grd;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      for (var i = 0; i < 8; i++) {
        ctx.fillRect(30 + ((i * 47) % 70), 16 + ((i * 19) % 28), 2, 2);
      }
    });
  }

  var PAL = {
    a: { cloth: '#1f7f86', cloth2: '#e7d7a4', metal: '#d5dde4', skin: '#e0b08a', accent: '#f2d56a' },
    b: { cloth: '#b84324', cloth2: '#3a2926', metal: '#8d9490', skin: '#e0a888', accent: '#ffb15a' }
  };

  function drawFigure(ctx, w, h, fac, kind, anim, frame, frames, dir) {
    var pal = PAL[fac] || PAL.a;
    var ang = [90, 45, 0, 315, 270, 225, 180, 135][dir] * Math.PI / 180;
    var faceX = Math.cos(ang);
    var faceY = Math.sin(ang);
    var phase = frames > 1 ? frame / frames : 0;
    var bob = anim === 'walk' ? Math.sin(phase * Math.PI * 2) * 1.4 : 0;
    var swing = anim === 'attack' ? Math.sin(Math.min(1, phase) * Math.PI) : anim === 'walk' ? Math.sin(phase * Math.PI * 2) : 0;
    var fall = anim === 'death' ? phase : 0;
    var cx = w / 2;
    var feet = h - 6;
    ctx.save();
    ctx.translate(cx, feet);
    ctx.rotate(fall * 1.15 * (faceX >= 0 ? 1 : -1));
    ctx.translate(-cx, -feet + fall * 8);
    ctx.globalAlpha = 1 - fall * 0.25;
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(cx, feet - 1, 10, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    function limb(x1, y1, x2, y2, width, color) {
      var a = Math.atan2(y2 - y1, x2 - x1);
      var px = Math.cos(a + Math.PI / 2) * width * 0.5;
      var py = Math.sin(a + Math.PI / 2) * width * 0.5;
      ctx.beginPath();
      ctx.moveTo(x1 + px, y1 + py);
      ctx.lineTo(x2 + px, y2 + py);
      ctx.lineTo(x2 - px, y2 - py);
      ctx.lineTo(x1 - px, y1 - py);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(20,12,8,0.65)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    var leg = swing * 3.5;
    limb(cx - 3, feet - 16 + bob, cx - 4 - leg, feet - 1, 3.2, shade(pal.cloth2, 10));
    limb(cx + 3, feet - 16 + bob, cx + 4 + leg, feet - 1, 3.2, shade(pal.cloth2, -15));
    var bh = kind === 'worker' ? 14 : 16;
    var bw = kind === 'ranged' ? 9 : 11;
    var body = ctx.createLinearGradient(cx - bw, feet - 30, cx + bw, feet);
    body.addColorStop(0, shade(pal.cloth, 28));
    body.addColorStop(1, shade(pal.cloth, -22));
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.roundRect(cx - bw, feet - 18 - bh + bob, bw * 2, bh, 3);
    ctx.fill();
    ctx.stroke();
    if (kind === 'melee') {
      ctx.fillStyle = pal.accent;
      ctx.fillRect(cx - 2, feet - 18 - bh + bob, 4, 4);
    }
    var hy = feet - 20 - bh + bob;
    var hg = ctx.createRadialGradient(cx - 2, hy - 2, 1, cx, hy, 7);
    hg.addColorStop(0, shade(pal.skin, 30));
    hg.addColorStop(1, pal.skin);
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(cx + faceX * 1.5, hy, kind === 'worker' ? 6.2 : 6.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (faceY > -0.2) {
      ctx.fillStyle = '#2a211c';
      var ex = faceX * 2;
      if (Math.abs(faceX) > 0.6) ctx.fillRect(cx + ex + (faceX > 0 ? 1 : -3), hy - 1, 2, 2);
      else {
        ctx.fillRect(cx - 3, hy - 1, 2, 2);
        ctx.fillRect(cx + 2, hy - 1, 2, 2);
      }
    }
    if (kind === 'worker') {
      ctx.fillStyle = '#d7b15a';
      ctx.beginPath();
      ctx.ellipse(cx, hy - 5, 8, 2.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(cx - 3, hy - 10, 6, 5);
    } else if (kind === 'melee') {
      ctx.fillStyle = shade(pal.metal, -10);
      ctx.beginPath();
      ctx.arc(cx, hy - 2, 7.2, Math.PI, 0);
      ctx.fill();
    } else {
      ctx.fillStyle = shade(pal.cloth2, -10);
      ctx.beginPath();
      ctx.moveTo(cx - 6, hy - 1);
      ctx.lineTo(cx, hy - 10);
      ctx.lineTo(cx + 6, hy - 1);
      ctx.fill();
    }
    var wx = cx + faceX * 12;
    var wy = hy + 6 + bob;
    var wa = -0.8 + swing * 1.6;
    if (kind === 'ranged') {
      ctx.strokeStyle = '#6b4228';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(wx, wy, 7, wa, wa + 1.4);
      ctx.stroke();
    } else {
      ctx.strokeStyle = kind === 'worker' ? '#8a5a32' : '#d7dde2';
      ctx.lineWidth = kind === 'worker' ? 2 : 2.2;
      ctx.beginPath();
      ctx.moveTo(cx + faceX * 6, hy + 4);
      ctx.lineTo(wx + Math.cos(wa) * 10, wy + Math.sin(wa) * 10);
      ctx.stroke();
    }
    ctx.restore();
  }

  function procUnit(fac, kind, anim, frames) {
    var dirs = 8;
    var unique = [0, 1, 2, 3, 4];
    var mirror = { 5: 3, 6: 2, 7: 1 };
    return blank(64, 64, frames, dirs, 32, 59, function (ctx, w, h) {
      unique.forEach(function (dir) {
        for (var f = 0; f < frames; f++) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(f * w, dir * h, w, h);
          ctx.clip();
          ctx.translate(f * w, dir * h);
          drawFigure(ctx, w, h, fac, kind, anim, f, frames, dir);
          ctx.restore();
        }
      });
      var tmp = document.createElement('canvas');
      tmp.width = ctx.canvas.width;
      tmp.height = ctx.canvas.height;
      tmp.getContext('2d').drawImage(ctx.canvas, 0, 0);
      Object.keys(mirror).forEach(function (dest) {
        var src = mirror[dest];
        for (var f = 0; f < frames; f++) {
          ctx.save();
          ctx.translate((f + 1) * w, dest * h);
          ctx.scale(-1, 1);
          ctx.drawImage(tmp, f * w, src * h, w, h, 0, 0, w, h);
          ctx.restore();
        }
      });
    });
  }

  function procBuilding(fac, kind) {
    var fp = kind === 'main' ? 3 : 2;
    var sizes = {
      a_main: [400, 564, 200, 462],
      a_barracks: [272, 260, 136, 190],
      a_house: [272, 258, 136, 188],
      b_main: [400, 374, 200, 272],
      b_barracks: [272, 249, 136, 179],
      b_house: [272, 232, 136, 162]
    };
    var key = fac + '_' + kind;
    var s = sizes[key] || [272, 240, 136, 180];
    var pal = fac === 'a'
      ? { wall: '#d7cbb8', wall2: '#b7a894', roof: '#2f8f96', trim: '#e07a8a' }
      : { wall: '#8a4030', wall2: '#5c2c24', roof: '#3a241c', trim: '#e0a050' };
    return blank(s[0], s[1], 2, 1, s[2], s[3], function (ctx, w, h) {
      for (var col = 0; col < 2; col++) {
        ctx.save();
        ctx.translate(col * w, 0);
        var cx = s[2];
        var cy = s[3];
        var hw = fp * 64;
        var hh = fp * 32;
        diamond(ctx, cx, cy, hw, hh);
        ctx.fillStyle = col === 0 ? '#9a7b52' : pal.wall2;
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.stroke();
        var lift = kind === 'main' ? 70 : 46;
        if (col === 1) {
          ctx.fillStyle = pal.wall;
          ctx.beginPath();
          ctx.moveTo(cx - hw * 0.72, cy - hh * 0.2);
          ctx.lineTo(cx, cy - hh - lift);
          ctx.lineTo(cx + hw * 0.72, cy - hh * 0.2);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = pal.roof;
          ctx.beginPath();
          ctx.moveTo(cx, cy - hh - lift - (kind === 'main' ? 36 : 16));
          ctx.lineTo(cx + hw * 0.55, cy - hh * 0.15);
          ctx.lineTo(cx, cy + 6);
          ctx.lineTo(cx - hw * 0.55, cy - hh * 0.15);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = pal.trim;
          ctx.fillRect(cx - 8, cy - 10, 16, 22);
        } else {
          ctx.strokeStyle = '#6b4a2a';
          ctx.lineWidth = 3;
          ctx.strokeRect(cx - hw * 0.35, cy - lift, hw * 0.7, lift);
          ctx.beginPath();
          ctx.moveTo(cx - hw * 0.4, cy - lift);
          ctx.lineTo(cx, cy - lift - 28);
          ctx.lineTo(cx + hw * 0.4, cy - lift);
          ctx.stroke();
        }
        ctx.restore();
      }
    });
  }

  function procTrees() {
    return blank(128, 160, 4, 1, 64, 147, function (ctx, w, h) {
      for (var i = 0; i < 4; i++) {
        ctx.save();
        ctx.translate(i * w, 0);
        var cx = 64;
        var base = 147;
        if (i === 3) {
          ctx.fillStyle = '#6b4a2e';
          ctx.fillRect(cx - 14, base - 10, 28, 12);
          ctx.restore();
          continue;
        }
        var grd = ctx.createLinearGradient(cx, base - 20, cx, base);
        grd.addColorStop(0, '#8a5a32');
        grd.addColorStop(1, '#3e2918');
        ctx.fillStyle = grd;
        ctx.fillRect(cx - 6, base - 36, 12, 36);
        var greens = ['#2f7a34', '#1e5c40', '#3d6a28'];
        for (var k = 0; k < 3; k++) {
          var rg = ctx.createRadialGradient(cx - 6, base - 70 - k * 8, 4, cx, base - 60 - k * 10, 28);
          rg.addColorStop(0, '#b6d96a');
          rg.addColorStop(1, greens[i % 3]);
          ctx.fillStyle = rg;
          ctx.beginPath();
          ctx.ellipse(cx + (i - 1) * 4, base - 48 - k * 16, 26 - k * 4, 16 - k, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    });
  }

  function procMine() {
    return blank(270, 220, 2, 1, 135, 151, function (ctx, w, h) {
      for (var col = 0; col < 2; col++) {
        ctx.save();
        ctx.translate(col * w, 0);
        var cx = 135;
        var cy = 151;
        diamond(ctx, cx, cy, 120, 52);
        ctx.fillStyle = '#6a624f';
        ctx.fill();
        ctx.fillStyle = col === 0 ? '#e2b34a' : '#8a8070';
        ctx.beginPath();
        ctx.moveTo(cx - 40, cy - 20);
        ctx.lineTo(cx - 10, cy - 70);
        ctx.lineTo(cx + 30, cy - 40);
        ctx.lineTo(cx + 50, cy - 10);
        ctx.lineTo(cx + 10, cy + 10);
        ctx.fill();
        ctx.fillStyle = '#4e4638';
        ctx.fillRect(cx - 16, cy - 8, 32, 22);
        ctx.restore();
      }
    });
  }

  function procUI(kind) {
    if (kind === 'button') {
      return blank(48, 48, 1, 1, 24, 24, function (ctx) {
        ctx.fillStyle = '#c6a15a';
        ctx.fillRect(0, 0, 48, 48);
        ctx.fillStyle = 'rgba(16,40,48,0.9)';
        ctx.fillRect(8, 8, 32, 32);
      });
    }
    if (kind === 'select') {
      return blank(64, 32, 1, 1, 32, 16, function (ctx) {
        ctx.strokeStyle = '#7dffa0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(32, 16, 26, 12, 0, 0, Math.PI * 2);
        ctx.stroke();
      });
    }
    if (kind === 'hpframe') {
      return blank(56, 10, 1, 1, 0, 0, function (ctx) {
        ctx.fillStyle = '#2a241c';
        ctx.fillRect(0, 0, 56, 10);
        ctx.strokeStyle = '#c6a15a';
        ctx.strokeRect(0.5, 0.5, 55, 9);
      });
    }
    if (kind === 'hpfill') {
      return blank(50, 4, 1, 1, 0, 0, function (ctx) {
        ctx.fillStyle = '#7dba6a';
        ctx.fillRect(0, 0, 50, 4);
      });
    }
    if (kind === 'minimap') {
      return blank(180, 180, 1, 1, 0, 0, function (ctx) {
        ctx.strokeStyle = '#c6a15a';
        ctx.lineWidth = 8;
        ctx.strokeRect(4, 4, 172, 172);
      });
    }
    return blank(64, 64, 1, 1, 32, 32, function (ctx) {
      ctx.fillStyle = '#e2b34a';
      ctx.beginPath();
      ctx.arc(32, 32, 18, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function procedural(id) {
    if (id.indexOf('terrain.') === 0) return procTerrain(id);
    if (id.indexOf('unit.') === 0) {
      var parts = id.split('.');
      var who = parts[1].split('_');
      var frames = { idle: 6, walk: 8, attack: 8, death: 8 }[parts[2]] || 8;
      return procUnit(who[0], who[1], parts[2], frames);
    }
    if (id.indexOf('building.') === 0) {
      var bk = id.slice('building.'.length).split('_');
      return procBuilding(bk[0], bk[1]);
    }
    if (id.indexOf('tree.') === 0) return procTrees();
    if (id === 'prop.goldmine') return procMine();
    if (id.indexOf('ui.button') === 0) return procUI('button');
    if (id.indexOf('ui.select') === 0) return procUI('select');
    if (id === 'ui.hp.frame') return procUI('hpframe');
    if (id.indexOf('ui.hp.') === 0) return procUI('hpfill');
    if (id === 'ui.minimap') return procUI('minimap');
    return procUI('icon');
  }

  function adopt(id, loaded, frame2, frame1, anchor1, cols, rows, fallbacks) {
    if (loaded) {
      return makeRecord(loaded.img, 'file', loaded.scale, frame2, frame1, anchor1, cols, rows);
    }
    fallbacks.push(id);
    return procedural(id);
  }

  /* v2 manifest (WebP). World sprites pick @1x or @2x from the effective
     pixel density (backing-store DPR x camera zoom); HUD art is DOM/CSS. */
  async function load(manifest, opts, onProgress) {
    var force = opts.forceProc;
    var worldScale = opts.entityScale || 1;
    var art = {};
    var fallbacks = [];
    var report = { v2: [], fallback: [] };
    var core = [];
    var late = [];

    function job(list, id, f2, f1, frame2, frame1, anchor1, cols, rows, meta, noProc) {
      list.push({ id: id, f2: f2, f1: f1, frame2: frame2, frame1: frame1, anchor1: anchor1,
        cols: cols || 1, rows: rows || 1, meta: meta || null, noProc: !!noProc });
    }
    function half(v) { return [v[0] / 2, v[1] / 2]; }

    var T = manifest.terrain;
    Object.keys(T.tiles).forEach(function (name) {
      var t = T.tiles[name];
      job(core, 'terrain.' + name, t['file@2x'], t['file@1x'], t['size@2x'], t['size@1x'], [64, 32], 1, 1);
    });
    var wa = T.water_anim;
    job(core, 'terrain.water_anim', wa['file@2x'], wa['file@1x'], wa['frame_size@2x'], half(wa['frame_size@2x']), [64, 32], wa.cols || wa.frames, 1, { fps: wa.fps });
    Object.keys(T.shore_foam.files).forEach(function (k) {
      var f = T.shore_foam.files[k];
      job(late, 'terrain.foam_' + k, f['file@2x'], f['file@1x'], T.shore_foam['frame_size@2x'], T.shore_foam['frame_size@1x'], [64, 32], T.shore_foam.frames, 1, { fps: T.shore_foam.fps }, true);
    });
    Object.keys(T.decals).forEach(function (name) {
      var d = T.decals[name];
      job(core, 'decal.' + name, d['file@2x'], d['file@1x'], d['size@2x'], half(d['size@2x']), half(d['anchor@2x']), 1, 1, { ground: d.ground }, true);
    });
    Object.keys(T.trees).forEach(function (name) {
      var t = T.trees[name];
      job(core, 'tree.' + name + '.sway', t['sway@2x'], t['sway@1x'], t['frame_size@2x'], t['frame_size@1x'], t['anchor@1x'], t.sway.frames, 1, { fps: t.sway.fps });
      job(core, 'tree.' + name + '.fell', t['fell@2x'], t['fell@1x'], t['frame_size@2x'], t['frame_size@1x'], t['anchor@1x'], t.fell.frames, 1, { fps: t.fell.fps });
    });
    var gm = T.goldmine;
    job(core, 'prop.goldmine', gm['sheet@2x'], gm['sheet@1x'], gm['frame_size@2x'], gm['frame_size@1x'], gm['anchor@1x'], gm.cols, gm.rows);
    job(late, 'prop.glint', gm.glint['file@2x'], gm.glint['file@1x'], gm['frame_size@2x'], gm['frame_size@1x'], gm['anchor@1x'], gm.glint.frames, 1, { fps: gm.glint.fps, additive: true }, true);
    Object.keys(T.ambient).forEach(function (k) {
      var a = T.ambient[k];
      job(late, 'ambient.' + k, a.file, a.file, [1, 1], [1, 1], [0, 0], 1, 1, { raw: true }, true);
    });
    Object.keys(manifest.buildings).forEach(function (name) {
      var b = manifest.buildings[name];
      job(core, 'building.' + name, b['sheet@2x'], b['sheet@1x'], b['frame_size@2x'], b['frame_size@1x'], b['anchor@1x'], b.cols, b.rows);
    });
    var items = manifest.units.items;
    Object.keys(items).forEach(function (name) {
      var u = items[name];
      Object.keys(u.animations).forEach(function (anim) {
        var a = u.animations[anim];
        var hit = a.release_frame != null ? a.release_frame : a.hit_frame;
        job(core, 'unit.' + name + '.' + anim, a['file@2x'], a['file@1x'], a['frame@2x'], a['frame@1x'], a['anchor@1x'], a.cols, a.rows, {
          hitFrame: Array.isArray(hit) ? hit : hit, fps: a.fps, loop: !!a.loop
        }, anim.indexOf('gather') === 0 || anim.indexOf('carry') === 0);
      });
    });
    Object.keys(manifest.vfx).forEach(function (name) {
      var v = manifest.vfx[name];
      job(name.indexOf('shadow') === 0 ? core : late, 'vfx.' + name, v['file@2x'], v['file@1x'], v['frame_size@2x'], v['frame_size@1x'], v['anchor@1x'], v.cols || v.frames || 1, v.rows || 1, {
        fps: v.fps || 10, additive: !!v.additive, loop: !!v.loop, frames: v.frames || 1
      }, true);
    });
    var hb = manifest.ui.health_bar;
    ['unit', 'building'].forEach(function (k) {
      var h = hb[k];
      ['frame', 'green', 'yellow', 'red', 'chip'].forEach(function (part) {
        job(core, 'ui.hb.' + k + '.' + part, h[part]['@2x'], h[part]['@1x'], [1, 1], [1, 1], [0, 0], 1, 1, { raw: true, size: h['size@1x'], fill: h['fill_rect@1x'] }, true);
      });
    });

    var total = core.length + late.length;
    var done = 0;
    async function run(j) {
      var loaded = null;
      if (!force) {
        var order = worldScale === 2 ? [[j.f2, 2], [j.f1, 1]] : [[j.f1, 1], [j.f2, 2]];
        for (var i = 0; i < order.length && !loaded; i++) {
          if (!order[i][0]) continue;
          var img = await loadImage('assets/' + order[i][0]);
          if (img) loaded = { img: img, scale: order[i][1], rel: order[i][0] };
        }
      }
      var rec;
      if (loaded && j.meta && j.meta.raw) {
        rec = { img: loaded.img, source: 'file', scale: loaded.scale, rel: loaded.rel };
      } else if (loaded) {
        rec = makeRecord(loaded.img, 'file', loaded.scale, j.frame2, j.frame1, j.anchor1, j.cols, j.rows);
        rec.rel = loaded.rel;
      } else if (j.noProc) {
        rec = null;
        fallbacks.push(j.id);
      } else {
        rec = adopt(j.id, null, j.frame2, j.frame1, j.anchor1, j.cols, j.rows, fallbacks);
      }
      if (rec && j.meta) {
        if (j.meta.hitFrame != null) rec.hitFrame = j.meta.hitFrame;
        if (j.meta.fps) rec.fps = j.meta.fps;
        if (j.meta.loop != null) rec.loop = j.meta.loop;
        rec.additive = !!j.meta.additive;
        if (j.meta.frames) rec.frames = j.meta.frames;
        if (j.meta.ground != null) rec.ground = j.meta.ground;
        if (j.meta.size) { rec.size = j.meta.size; rec.fill = j.meta.fill; }
      }
      if (rec) art[j.id] = rec;
      (rec && rec.source === 'file' ? report.v2 : report.fallback).push(j.id);
      done++;
      if (onProgress) onProgress(done / total, j.id);
    }
    async function pool(list, width) {
      var next = 0;
      async function worker() {
        while (next < list.length) await run(list[next++]);
      }
      var ws = [];
      for (var i = 0; i < width; i++) ws.push(worker());
      await Promise.all(ws);
    }
    await pool(core, 8);
    /* Late art (foam, glint, VFX sheets, ambient) streams in after the match starts;
       the renderer and procedural particles cover until each sheet lands. */
    var latePromise = pool(late, 4);

    var fileCount = report.v2.length;
    return {
      art: art,
      fallbacks: fallbacks,
      report: report,
      late: latePromise,
      mode: fileCount === 0 ? 'procedural' : (fallbacks.length ? 'mixed' : 'files'),
      fileCount: fileCount,
      entityScale: worldScale
    };
  }

  async function loadKeyart(forceProc) {
    if (forceProc) return { portrait: null, landscape: null };
    var l = await loadImage('assets/keyart/keyart_1920x1080.webp');
    return { portrait: null, landscape: l };
  }

  g.Assets = { load: load, loadKeyart: loadKeyart, procedural: procedural };
})(typeof globalThis !== 'undefined' ? globalThis : window);
