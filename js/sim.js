/* Match simulation: economy, construction, combat, fog. No DOM. */
(function (g) {
  'use strict';

  var MAP = 26;
  var COST = {
    worker: { g: 50, w: 0, t: 12 },
    melee: { g: 85, w: 15, t: 14 },
    ranged: { g: 70, w: 30, t: 14 },
    house: { g: 80, w: 40, t: 16 },
    barracks: { g: 150, w: 80, t: 22 },
    main: { g: 400, w: 220, t: 40 }
  };
  var FOOT = { main: 3, barracks: 2, house: 2, mine: 2, tree: 1, stump: 1 };
  var FPS = { idle: 6, walk: 10, attack: 12, death: 10 };
  var HIT = 3;

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function hash(x, y) {
    var n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return (n ^ (n >>> 16)) >>> 0;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function notify(state, msg) {
    state.toast.msg = msg;
    state.toast.t = 2.4;
  }

  function log(state, msg) {
    state.log.push(state.time.toFixed(1) + ' ' + msg);
    if (state.log.length > 48) state.log.shift();
  }

  function makeWorld() {
    var minX = (0 - MAP) * 64;
    var maxX = MAP * 64;
    var maxY = (MAP + MAP) * 32;
    var pad = 220;
    return {
      mapN: MAP,
      origin: { x: -minX + pad, y: pad },
      w: (maxX - minX) + pad * 2,
      h: maxY + pad * 2
    };
  }

  function tileIndex(x, y) { return y * MAP + x; }

  function inMap(x, y) { return x >= 0 && y >= 0 && x < MAP && y < MAP; }

  function walkable(state, x, y) {
    if (!inMap(x, y)) return false;
    var t = state.tiles[tileIndex(x, y)];
    if (!t || t.blocked) return false;
    if (state.occ[tileIndex(x, y)] > 0) return false;
    return true;
  }

  function mark(state, e, delta) {
    if (!e.blocks) return;
    for (var y = e.ty; y < e.ty + e.sh; y++) {
      for (var x = e.tx; x < e.tx + e.sw; x++) {
        if (inMap(x, y)) state.occ[tileIndex(x, y)] += delta;
      }
    }
  }

  function canPlace(state, fac, tx, ty, sw, sh) {
    if (tx < 1 || ty < 1 || tx + sw > MAP - 1 || ty + sh > MAP - 1) return false;
    for (var y = ty; y < ty + sh; y++) {
      for (var x = tx; x < tx + sw; x++) {
        var t = state.tiles[tileIndex(x, y)];
        if (!t || !t.build || t.blocked) return false;
        if (state.occ[tileIndex(x, y)] > 0) return false;
        if (fac === 'a' && state.fog[tileIndex(x, y)] < 1) return false;
      }
    }
    return true;
  }

  function nearestWalk(state, x, y) {
    if (walkable(state, x, y)) return { x: x, y: y };
    for (var r = 1; r <= 6; r++) {
      for (var dy = -r; dy <= r; dy++) {
        for (var dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (walkable(state, x + dx, y + dy)) return { x: x + dx, y: y + dy };
        }
      }
    }
    return null;
  }

  function nearestAdjacent(state, ent, from) {
    var best = null;
    var bd = 1e9;
    var x0 = ent.tx - 1;
    var y0 = ent.ty - 1;
    var x1 = ent.tx + ent.sw;
    var y1 = ent.ty + ent.sh;
    for (var y = y0; y <= y1; y++) {
      for (var x = x0; x <= x1; x++) {
        var inside = x >= ent.tx && x < ent.tx + ent.sw && y >= ent.ty && y < ent.ty + ent.sh;
        if (inside) continue;
        if (!walkable(state, x, y)) continue;
        var cx = x + 0.5;
        var cy = y + 0.5;
        var d = (cx - from.tx) * (cx - from.tx) + (cy - from.ty) * (cy - from.ty);
        if (d < bd) { bd = d; best = { x: cx, y: cy }; }
      }
    }
    return best;
  }

  function distTo(unit, ent) {
    if (ent.cls === 'unit') return Math.hypot(unit.tx - ent.tx, unit.ty - ent.ty);
    var x = Math.max(ent.tx, Math.min(unit.tx, ent.tx + ent.sw));
    var y = Math.max(ent.ty, Math.min(unit.ty, ent.ty + ent.sh));
    return Math.hypot(unit.tx - x, unit.ty - y);
  }

  function astar(state, x0, y0, x1, y1) {
    var sx = Math.floor(x0);
    var sy = Math.floor(y0);
    var gx = Math.floor(x1);
    var gy = Math.floor(y1);
    if (!walkable(state, sx, sy)) {
      var ns = nearestWalk(state, sx, sy);
      if (!ns) return null;
      sx = ns.x; sy = ns.y;
    }
    if (!walkable(state, gx, gy)) {
      var ngoal = nearestWalk(state, gx, gy);
      if (!ngoal) return null;
      gx = ngoal.x; gy = ngoal.y;
    }
    if (sx === gx && sy === gy) return [{ x: x1, y: y1 }];
    var N = MAP * MAP;
    var gScore = new Float64Array(N);
    for (var i = 0; i < N; i++) gScore[i] = Infinity;
    var parent = new Int32Array(N);
    parent.fill(-1);
    var closed = new Uint8Array(N);
    var sk = sy * MAP + sx;
    gScore[sk] = 0;
    var open = [sk];
    function oct(ax, ay, bx, by) {
      var dx = Math.abs(ax - bx);
      var dy = Math.abs(ay - by);
      return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
    }
    var DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    var guard = 0;
    while (open.length && guard++ < 2200) {
      var bi = 0;
      var bf = Infinity;
      for (var oi = 0; oi < open.length; oi++) {
        var k = open[oi];
        var f = gScore[k] + oct(k % MAP, (k / MAP) | 0, gx, gy);
        if (f < bf) { bf = f; bi = oi; }
      }
      var cur = open[bi];
      open.splice(bi, 1);
      if (closed[cur]) continue;
      var cx = cur % MAP;
      var cy = (cur / MAP) | 0;
      if (cx === gx && cy === gy) {
        var path = [];
        var pk = cur;
        while (pk !== -1) {
          path.push({ x: (pk % MAP) + 0.5, y: ((pk / MAP) | 0) + 0.5 });
          pk = parent[pk];
        }
        path.reverse();
        /* the unit is already inside the start tile: do not send it to that tile's centre first
           (that can be backwards, straight into a mine or crowd) */
        if (path.length > 1 && sx === Math.floor(x0) && sy === Math.floor(y0)) path.shift();
        if (walkable(state, Math.floor(x1), Math.floor(y1))) path[path.length - 1] = { x: x1, y: y1 };
        return path;
      }
      closed[cur] = 1;
      for (var d = 0; d < DIRS.length; d++) {
        var dx = DIRS[d][0];
        var dy = DIRS[d][1];
        var nx = cx + dx;
        var ny = cy + dy;
        if (!walkable(state, nx, ny)) continue;
        if (dx && dy && (!walkable(state, cx + dx, cy) || !walkable(state, cx, cy + dy))) continue;
        var nk = ny * MAP + nx;
        if (closed[nk]) continue;
        var step = (dx && dy) ? Math.SQRT2 : 1;
        var ng = gScore[cur] + step;
        if (ng < gScore[nk]) {
          gScore[nk] = ng;
          parent[nk] = cur;
          open.push(nk);
        }
      }
    }
    return null;
  }

  function pushFloater(state, f) {
    var arr = state.floaters;
    if (arr.length >= 10) arr.shift();
    arr.push(f);
  }

  function initPool(state, n) {
    var pool = new Array(n);
    for (var i = 0; i < n; i++) pool[i] = { alive: false };
    state.particlePool = pool;
    state.particleCursor = 0;
    state.particleCap = n;
  }

  function burst(state, wx, wy, n, opt) {
    var pool = state.particlePool;
    if (!pool || n <= 0) return;
    opt = opt || {};
    var mul = state.quality && state.quality.particleMul != null ? state.quality.particleMul : 1;
    if (mul <= 0) return;
    n = Math.round(n * mul);
    if (n < 1) return;
    for (var i = 0; i < n; i++) {
      var p = pool[state.particleCursor];
      state.particleCursor = (state.particleCursor + 1) % pool.length;
      var a = Math.random() * Math.PI * 2;
      var s = (opt.speed || 40) * (0.35 + Math.random());
      p.alive = true;
      p.x = wx;
      p.y = wy;
      p.vx = Math.cos(a) * s;
      p.vy = Math.sin(a) * s * 0.55 + (opt.up || 0);
      p.life = opt.life || 0.45;
      p.max = p.life;
      p.size = opt.size || 3;
      p.color = opt.color || '#fff';
      p.grav = opt.grav == null ? 0 : opt.grav;
      p.kind = opt.kind || 'spark';
      p.rot = Math.random() * Math.PI * 2;
    }
  }

  function clipAnim(state, unit, anim) {
    var asset = state.art && state.art['unit.' + unit.fac + '_' + unit.kind + '.' + anim];
    var cols = asset && asset.cols ? asset.cols : (anim === 'idle' ? 4 : 6);
    var fps = asset && asset.fps ? asset.fps : (FPS[anim] || 8);
    var hit = asset && asset.hitFrame != null ? asset.hitFrame : Math.min(3, Math.max(0, cols - 1));
    return { cols: cols, fps: fps, hit: hit };
  }

  function addShake(state, amount) {
    if (state.fxShake === false) return;
    state.shake = Math.max(state.shake || 0, amount);
  }

  function entAnchor(e) {
    if (e.cls === 'unit') return { gx: e.tx, gy: e.ty };
    return { gx: e.tx + e.sw / 2, gy: e.ty + e.sh / 2 };
  }

  function entWorld(state, e) {
    var a = entAnchor(e);
    return g.ISO.gridToWorld(a.gx, a.gy, state.origin);
  }

  var nextId = 1;
  function pushEnt(state, e) {
    e.id = nextId++;
    state.ents.push(e);
    state.byId.set(e.id, e);
    if (e.blocks) mark(state, e, 1);
    return e;
  }

  function unitStats(kind) {
    if (kind === 'worker') return { hp: 48, dmg: 4, range: 0.9, speed: 2.05, sight: 6.2, aggro: 0 };
    if (kind === 'melee') return { hp: 130, dmg: 16, range: 0.98, speed: 1.9, sight: 7, aggro: 3.5 };
    return { hp: 72, dmg: 12, range: 4.6, speed: 1.8, sight: 8, aggro: 5.4 };
  }

  function buildingStats(kind) {
    if (kind === 'main') return { hp: 2000, supply: 12, sight: 8.5 };
    if (kind === 'barracks') return { hp: 860, supply: 0, sight: 7 };
    return { hp: 480, supply: 8, sight: 6 };
  }

  function makeUnit(fac, kind, x, y) {
    var s = unitStats(kind);
    return {
      fac: fac, cls: 'unit', kind: kind,
      tx: x, ty: y, sw: 0, sh: 0,
      hp: s.hp, maxHp: s.hp, dmg: s.dmg, range: s.range, speed: s.speed,
      sight: s.sight, aggro: s.aggro,
      blocks: false, dead: false, remove: false,
      anim: 'idle', animT: Math.random(), dir: 0,
      order: null, path: null, pathT: 0, pathGoal: null,
      swinging: false, hitDone: false, moving: false,
      cargoType: null, cargoAmt: 0, gatherT: 0,
      queue: null
    };
  }

  function makeBuilding(fac, kind, tx, ty) {
    var s = buildingStats(kind);
    var fp = FOOT[kind];
    return {
      fac: fac, cls: 'building', kind: kind,
      tx: tx, ty: ty, sw: fp, sh: fp,
      hp: s.hp, maxHp: s.hp, sight: s.sight, supply: s.supply,
      blocks: true, dead: false, remove: false,
      constructing: false, progress: 1, buildTime: 1,
      queue: [], rally: null, smokeT: 0, dir: 0, anim: 'idle', animT: 0
    };
  }

  function updateFog(state) {
    var fog = state.fog;
    for (var i = 0; i < fog.length; i++) if (fog[i] === 2) fog[i] = 1;
    for (var n = 0; n < state.ents.length; n++) {
      var e = state.ents[n];
      if (e.fac !== 'a' || e.dead || e.remove) continue;
      var c = entAnchor(e);
      var r = e.sight || 6;
      var x0 = Math.floor(c.gx - r);
      var x1 = Math.ceil(c.gx + r);
      var y0 = Math.floor(c.gy - r);
      var y1 = Math.ceil(c.gy + r);
      for (var y = y0; y <= y1; y++) {
        for (var x = x0; x <= x1; x++) {
          if (!inMap(x, y)) continue;
          var dx = x + 0.5 - c.gx;
          var dy = y + 0.5 - c.gy;
          if (dx * dx + dy * dy <= r * r) fog[tileIndex(x, y)] = 2;
        }
      }
    }
  }

  function buildTerrain(state, rng) {
    var C = MAP + 1;
    var corners = new Uint8Array(C * C);
    function setC(x, y, v) { if (x >= 0 && y >= 0 && x < C && y < C) corners[y * C + x] = v; }
    function getC(x, y) { return corners[y * C + x]; }
    for (var y = 0; y < C; y++) {
      for (var x = 0; x < C; x++) {
        setC(x, y, (x <= 1 || y <= 1 || x >= MAP - 1 || y >= MAP - 1) ? 2 : 0);
      }
    }
    var pond = [{ x: 5.2, y: 12.2, r: 3.1 }, { x: 20.5, y: 13.4, r: 2.4 }];
    for (var p = 0; p < pond.length; p++) {
      for (var yy = 0; yy < C; yy++) {
        for (var xx = 0; xx < C; xx++) {
          var dx = xx - pond[p].x;
          var dy = yy - pond[p].y;
          if (dx * dx + dy * dy < pond[p].r * pond[p].r) setC(xx, yy, 2);
        }
      }
    }
    for (var ry = 6; ry <= 17; ry++) {
      for (var rx = 9; rx <= 12; rx++) {
        if (getC(rx, ry) !== 2) setC(rx, ry, 1);
      }
    }
    state.tiles = new Array(MAP * MAP);
    for (var ty = 0; ty < MAP; ty++) {
      for (var tx = 0; tx < MAP; tx++) {
        var N = getC(tx, ty);
        var E = getC(tx + 1, ty);
        var S = getC(tx + 1, ty + 1);
        var W = getC(tx, ty + 1);
        function bits(pred) {
          return (pred(N) ? 8 : 0) + (pred(E) ? 4 : 0) + (pred(S) ? 2 : 0) + (pred(W) ? 1 : 0);
        }
        var waterBits = bits(function (v) { return v === 2; });
        var dirtBits = bits(function (v) { return v === 1; });
        var hv = hash(tx, ty) % 8;
        var img;
        if (waterBits === 15) img = 'water_anim';
        else if (waterBits > 0) img = 'shore_' + pad(waterBits);
        else if (dirtBits === 15) img = 'dirt_' + hv;
        else if (dirtBits > 0) img = 'grass_dirt_' + pad(dirtBits);
        else img = 'grass_' + hv;
        var blocked = waterBits >= 3;
        var build = waterBits === 0 && (dirtBits === 0 || dirtBits === 15) && !blocked;
        state.tiles[tileIndex(tx, ty)] = {
          img: img, blocked: blocked, build: build, waterBits: waterBits, dirtBits: dirtBits
        };
      }
    }
    void rng;
  }

  function eject(state, b) {
    for (var i = 0; i < state.ents.length; i++) {
      var u = state.ents[i];
      if (u.cls !== 'unit' || u.dead) continue;
      if (u.tx >= b.tx && u.tx < b.tx + b.sw && u.ty >= b.ty && u.ty < b.ty + b.sh) {
        var spot = nearestAdjacent(state, b, u);
        if (spot) { u.tx = spot.x; u.ty = spot.y; u.path = null; }
      }
    }
  }

  function kill(state, e, srcFac) {
    if (!e || e.dead || e.remove) return;
    if (e.kind === 'tree') {
      mark(state, e, -1);
      e.blocks = false;
      e.kind = 'stump';
      e.amount = 0;
      e.stumpT = 7;
      e.fellT = 0;
      var w = entWorld(state, e);
      burst(state, w.x, w.y - 20, 10, { color: '#6b8a3a', kind: 'leaf', speed: 50, grav: 30, life: 0.6 });
      return;
    }
    e.dead = true;
    e.hp = 0;
    e.order = null;
    e.swinging = false;
    if (e.cls === 'unit') {
      e.anim = 'death';
      e.animT = 0;
      state.stats.killed[e.fac]++;
      var wu = entWorld(state, e);
      burst(state, wu.x, wu.y - 16, 10, { color: '#f4efe4', kind: 'dust', speed: 52, life: 0.55, size: 4 });
      burst(state, wu.x, wu.y - 22, 7, { color: '#e7d7a4', kind: 'spark', speed: 78, life: 0.36, size: 2 });
      spawnVfx(state, 'death_dust', wu.x, wu.y, 1);
      spawnVfx(state, e.fac === 'a' ? 'death_splash_a' : 'death_embers_b', wu.x, wu.y, 1);
    } else {
      if (e.blocks) { mark(state, e, -1); e.blocks = false; }
      e.remove = true;
      state.stats.killed[e.fac] = (state.stats.killed[e.fac] || 0) + 1;
      var wb = entWorld(state, e);
      burst(state, wb.x, wb.y - 30, 16, { color: '#666', kind: 'smoke', speed: 30, up: -40, life: 0.8, grav: -10 });
      burst(state, wb.x, wb.y - 20, 12, { color: '#e07030', kind: 'fire', speed: 50, up: -20, life: 0.55, grav: -30 });
      state.decals.push({ x: wb.x, y: wb.y, r: 18 * e.sw, life: 999 });
      spawnVfx(state, 'building_collapse', wb.x, wb.y, e.sw >= 3 ? 1.35 : 1, true);
      if (state.decals.length > 24) state.decals.shift();
      addShake(state, e.kind === 'main' ? 0.34 : 0.2);
      log(state, 'destroyed ' + e.fac + ' ' + e.kind + (srcFac ? ' by ' + srcFac : ''));
    }
  }

  /* Sprite VFX from manifest.vfx. The quality governor caps how many run at once;
     must-show effects (collapse) evict the oldest instead of being dropped. */
  var VFX_CAP = [8, 22, 44];
  function spawnVfx(state, name, x, y, scale, must) {
    var art = state.art && state.art['vfx.' + name];
    if (!art) return false;
    var list = state.vfx || (state.vfx = []);
    var lvl = state.quality ? state.quality.level : 2;
    var cap = VFX_CAP[Math.max(0, Math.min(2, lvl))];
    if (list.length >= cap) {
      if (!must) return false;
      list.shift();
    }
    list.push({ n: name, x: x, y: y, t: 0, s: scale || 1 });
    return true;
  }

  function deal(state, fac, dmg, tgt, how) {
    if (!tgt || tgt.dead || tgt.remove || tgt.kind === 'stump') return;
    var mul = (state.mods[fac] && state.mods[fac].dmg) || 1;
    var dealt = dmg * mul;
    tgt.hp -= dealt;
    tgt.flash = 0.16;
    tgt.wiggle = 0.22;
    state.stats.hits++;
    var w = entWorld(state, tgt);
    var big = tgt.cls === 'building';
    var hx = w.x + (Math.random() - 0.5) * (big ? 50 : 10);
    var hy = w.y - (big ? 40 + Math.random() * 40 : 26);
    var shown = false;
    if (how === 'firepot') shown = spawnVfx(state, 'firepot_explosion', hx, hy + 14, big ? 0.7 : 0.5);
    else if (how === 'pierce') shown = spawnVfx(state, 'hit_pierce', hx, hy, 0.9);
    else shown = spawnVfx(state, 'hit_spark_melee', hx, hy, 0.9);
    burst(state, w.x, w.y - 18, shown ? 3 : 6, { color: fac === 'a' ? '#d7f4ff' : '#ffc56a', kind: 'spark', speed: 70, life: 0.28, grav: 20, size: 2.5 });
    pushFloater(state, {
      x: w.x + (Math.random() - 0.5) * 12,
      y: w.y - 30,
      text: String(Math.max(1, Math.round(dealt))),
      life: 0.7,
      max: 0.7,
      color: '#fff6e4'
    });
    if (tgt.kind === 'main') addShake(state, 0.16);
    if (tgt.hp <= 0) kill(state, tgt, fac);
  }

  /* A goal on a blocked tile (water, mine, tree, building) can never be reached, so the
     unit would shuffle at its edge forever. Snap it to the closest walkable tile centre. */
  function snapGoal(state, dest) {
    var gx = Math.floor(dest.x);
    var gy = Math.floor(dest.y);
    if (walkable(state, gx, gy)) return dest;
    var best = null;
    var bd = 1e9;
    for (var r = 1; r <= 8 && !best; r++) {
      for (var dy = -r; dy <= r; dy++) {
        for (var dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (!walkable(state, gx + dx, gy + dy)) continue;
          var cx = gx + dx + 0.5;
          var cy = gy + dy + 0.5;
          var d = (cx - dest.x) * (cx - dest.x) + (cy - dest.y) * (cy - dest.y);
          if (d < bd) { bd = d; best = { x: cx, y: cy }; }
        }
      }
    }
    return best;
  }

  function moveToward(state, unit, dest, dt) {
    var snapped = snapGoal(state, dest);
    if (!snapped) { unit.moving = false; return true; }
    dest = snapped;
    unit.moving = true;
    var dx = dest.x - unit.tx;
    var dy = dest.y - unit.ty;
    var dist = Math.hypot(dx, dy);
    if (dist < 0.1) { unit.moving = false; return true; }
    var goalMoved = !unit.pathGoal || Math.hypot(unit.pathGoal.x - dest.x, unit.pathGoal.y - dest.y) > 0.8;
    var urgent = !unit.path || goalMoved;
    var refresh = !urgent && unit.pathT > 0.7;
    var budget = urgent ? (state._pathUrgent || 0) : (state._pathBudget || 0);
    if ((urgent || refresh) && budget > 0) {
      if (urgent) state._pathUrgent = budget - 1;
      else state._pathBudget = budget - 1;
      unit.path = astar(state, unit.tx, unit.ty, dest.x, dest.y);
      unit.pathGoal = { x: dest.x, y: dest.y };
      unit.pathT = 0;
    }
    unit.pathT += dt;
    var wx = dest.x;
    var wy = dest.y;
    if (unit.path && unit.path.length) {
      if (Math.hypot(unit.path[0].x - unit.tx, unit.path[0].y - unit.ty) < 0.14) unit.path.shift();
      if (unit.path.length) { wx = unit.path[0].x; wy = unit.path[0].y; }
    }
    var sx = wx - unit.tx;
    var sy = wy - unit.ty;
    var sd = Math.hypot(sx, sy) || 1;
    var step = Math.min(sd, unit.speed * dt);
    var nx = unit.tx + (sx / sd) * step;
    var ny = unit.ty + (sy / sd) * step;
    var fx = Math.floor(nx);
    var fy = Math.floor(ny);
    if (walkable(state, fx, fy)) { unit.tx = nx; unit.ty = ny; }
    else if (walkable(state, Math.floor(unit.tx), fy)) unit.ty = ny;
    else if (walkable(state, fx, Math.floor(unit.ty))) unit.tx = nx;
    var dir = g.ISO.dirFromGrid(sx, sy);
    if (dir != null) unit.dir = dir;
    unit._dust = (unit._dust || 0) - dt;
    if (unit._dust <= 0) {
      unit._dust = 0.22;
      var feet = entWorld(state, unit);
      burst(state, feet.x, feet.y, 1, { kind: 'dust', color: 'rgba(92,74,48,0.55)', speed: 14, life: 0.32, size: 3, grav: 8 });
    }
    return Math.hypot(dest.x - unit.tx, dest.y - unit.ty) < 0.12;
  }

  function face(unit, ent) {
    var c = entAnchor(ent);
    var dir = g.ISO.dirFromGrid(c.gx - unit.tx, c.gy - unit.ty);
    if (dir != null) unit.dir = dir;
  }

  /* Each worker claims its own tile beside a mine, tree or hall. Sharing one tile pinned
     the middle worker between its neighbours and the mine edge, so it could not leave. */
  function approach(state, unit, ent) {
    if (ent.cls === 'unit') return { x: ent.tx, y: ent.ty };
    if (unit._spotFor === ent.id && unit._spot && walkable(state, Math.floor(unit._spot.x), Math.floor(unit._spot.y))) return unit._spot;
    var best = null;
    var bs = 1e9;
    for (var y = ent.ty - 1; y <= ent.ty + ent.sh; y++) {
      for (var x = ent.tx - 1; x <= ent.tx + ent.sw; x++) {
        if (x >= ent.tx && x < ent.tx + ent.sw && y >= ent.ty && y < ent.ty + ent.sh) continue;
        if (!walkable(state, x, y)) continue;
        var cx = x + 0.5;
        var cy = y + 0.5;
        var score = Math.hypot(cx - unit.tx, cy - unit.ty);
        for (var i = 0; i < state.ents.length; i++) {
          var o = state.ents[i];
          if (o === unit || o.cls !== 'unit' || o._spotFor !== ent.id || !o._spot) continue;
          if (Math.floor(o._spot.x) === x && Math.floor(o._spot.y) === y) score += 1.6;
        }
        if (score < bs) { bs = score; best = { x: cx, y: cy }; }
      }
    }
    if (!best) return { x: ent.tx + ent.sw / 2, y: ent.ty + ent.sh / 2 };
    unit._spotFor = ent.id;
    unit._spot = best;
    return best;
  }

  function tickCombat(state, unit, tgt, dt) {
    face(unit, tgt);
    var d = distTo(unit, tgt);
    if (d > unit.range) {
      unit.swinging = false;
      moveToward(state, unit, approach(state, unit, tgt), dt);
      return;
    }
    unit.moving = false;
    if (!unit.swinging) {
      unit.swinging = true;
      unit.anim = 'attack';
      unit.animT = 0;
      unit.hitDone = false;
    }
    var spec = clipAnim(state, unit, 'attack');
    var prev = Math.floor(unit.animT * spec.fps);
    unit.animT += dt;
    var frame = Math.floor(unit.animT * spec.fps);
    if (!unit.hitDone && prev < spec.hit && frame >= spec.hit) {
      unit.hitDone = true;
      if (unit.kind === 'ranged') {
        state.projectiles.push({
          x: unit.tx, y: unit.ty,
          fac: unit.fac, dmg: unit.dmg,
          targetId: tgt.id, speed: 11, how: unit.fac === 'b' ? 'firepot' : 'pierce',
          dx: 0, dy: 0, life: 1.6
        });
      } else {
        deal(state, unit.fac, unit.dmg, tgt, 'melee');
      }
    }
    if (frame >= spec.cols) unit.swinging = false;
  }

  function nearestFoe(state, unit, radius, wantUnits, wantBuildings) {
    var best = null;
    var bd = radius;
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.dead || e.remove || e.fac === unit.fac || e.fac === 'n') continue;
      if (e.kind === 'tree' || e.kind === 'mine' || e.kind === 'stump') continue;
      if (e.cls === 'unit' && !wantUnits) continue;
      if (e.cls === 'building' && !wantBuildings) continue;
      var d = distTo(unit, e);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  function nearestNode(state, unit, res) {
    var best = null;
    var bd = 1e9;
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.remove || e.dead) continue;
      var ok = (res === 'gold' && e.kind === 'mine' && e.amount > 0) ||
        (res === 'wood' && e.kind === 'tree' && e.amount > 0);
      if (!ok) continue;
      var d = (e.tx + e.sw / 2 - unit.tx) * (e.tx + e.sw / 2 - unit.tx) +
        (e.ty + e.sh / 2 - unit.ty) * (e.ty + e.sh / 2 - unit.ty);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  function nearestMain(state, fac, from) {
    var best = null;
    var bd = 1e9;
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.kind === 'main' && e.fac === fac && !e.dead && !e.remove && !e.constructing) {
        var d = (e.tx - from.tx) * (e.tx - from.tx) + (e.ty - from.ty) * (e.ty - from.ty);
        if (d < bd) { bd = d; best = e; }
      }
    }
    return best;
  }

  function tickGather(state, unit, dt) {
    var order = unit.order;
    if (unit.cargoType) {
      var hall = nearestMain(state, unit.fac, unit);
      if (!hall) { unit.moving = false; return; }
      var spot = approach(state, unit, hall);
      if (moveToward(state, unit, spot, dt)) {
        state.players[unit.fac][unit.cargoType === 'gold' ? 'gold' : 'wood'] += unit.cargoAmt;
        state.stats.gathered[unit.fac] += unit.cargoAmt;
        var w = entWorld(state, unit);
        pushFloater(state, {
          x: w.x, y: w.y - 30,
          text: '+' + unit.cargoAmt,
          life: 0.9, max: 0.9,
          color: unit.cargoType === 'gold' ? '#f2d56a' : '#c4a06a'
        });
        unit.cargoType = null;
        unit.cargoAmt = 0;
      }
      return;
    }
    var node = state.byId.get(order.id);
    if (!node || node.dead || node.remove || node.amount <= 0 || (order.res === 'wood' && node.kind !== 'tree') || (order.res === 'gold' && node.kind !== 'mine')) {
      node = nearestNode(state, unit, order.res);
      if (!node) { unit.order = null; unit.moving = false; return; }
      order.id = node.id;
    }
    var spot = approach(state, unit, node);
    if (!moveToward(state, unit, spot, dt)) return;
    unit.moving = false;
    unit.swinging = true;
    unit.anim = 'attack';
    var gatherMul = (state.mods[unit.fac] && state.mods[unit.fac].gather) || 1;
    unit.gatherT += dt / (1.15 * gatherMul);
    unit.chipT = (unit.chipT || 0) - dt;
    if (unit.chipT <= 0) {
      unit.chipT = 0.57;
      var cw = entWorld(state, unit);
      spawnVfx(state, order.res === 'gold' ? 'chips_gold' : 'chips_wood', (cw.x * 2 + entWorld(state, node).x) / 3, cw.y - 18, 0.8);
    }
    if (Math.random() < dt * 2) {
      var w = entWorld(state, node);
      burst(state, w.x, w.y - 10, 2, {
        color: order.res === 'gold' ? '#f2d56a' : '#8d5a32',
        kind: order.res === 'gold' ? 'spark' : 'chip',
        speed: 40, life: 0.35
      });
    }
    if (unit.gatherT >= 1) {
      unit.gatherT = 0;
      var take = Math.min(14, node.amount);
      node.amount -= take;
      unit.cargoType = order.res;
      unit.cargoAmt = take;
      if (node.kind === 'tree' && node.amount <= 0) kill(state, node);
      if (node.kind === 'mine' && node.amount <= 0) node.depleted = true;
    }
  }

  function tickBuild(state, unit, dt) {
    var b = state.byId.get(unit.order.id);
    if (!b || b.dead || b.remove) { unit.order = null; return; }
    if (!b.constructing) { unit.order = null; unit.swinging = false; return; }
    var spot = approach(state, unit, b);
    if (!moveToward(state, unit, spot, dt)) return;
    unit.moving = false;
    unit.swinging = true;
    unit.anim = 'attack';
    var mul = (state.mods[unit.fac] && state.mods[unit.fac].build) || 1;
    b.progress += dt / (b.buildTime * mul);
    b.hp = Math.min(b.maxHp, b.maxHp * (0.35 + 0.65 * Math.max(0, b.progress)));
    b.vfxT = (b.vfxT || 0) - dt;
    if (b.vfxT <= 0) {
      b.vfxT = 0.7;
      var cv = entWorld(state, b);
      spawnVfx(state, Math.random() < 0.5 ? 'construction_dust' : 'construction_sparks', cv.x + (Math.random() - 0.5) * 40 * b.sw, cv.y - 10 - Math.random() * 30, 0.8);
    }
    if (Math.random() < dt * 5) {
      var dust = entWorld(state, b);
      burst(state, dust.x + (Math.random() - 0.5) * 24, dust.y - 8, 2, {
        kind: 'dust', color: 'rgba(168,140,96,0.7)', speed: 22, life: 0.45, size: 3.5, up: -16, grav: 10
      });
    }
    if (b.progress >= 1) {
      b.progress = 1;
      b.constructing = false;
      b.hp = b.maxHp;
      unit.order = null;
      unit.swinging = false;
      state.stats.built[unit.fac]++;
      if (b.kind === 'barracks') state.stats.barracks[unit.fac]++;
      log(state, unit.fac + ' built ' + b.kind);
    }
  }

  function tickUnit(state, unit, dt) {
    unit.moving = false;
    if (unit.dead) {
      unit.anim = 'death';
      var death = clipAnim(state, unit, 'death');
      unit.animT += dt;
      unit.dieT = (unit.dieT || 0) + dt;
      unit.deathDur = death.cols / Math.max(1, death.fps);
      if (unit.dieT > unit.deathDur + 3.2) unit.remove = true;
      return;
    }
    var order = unit.order;
    if (order && order.t === 'attack') {
      var tgt = state.byId.get(order.id);
      if (!tgt || tgt.dead || tgt.remove || tgt.kind === 'stump') {
        unit.order = order.resume || null;
        unit.swinging = false;
      } else {
        tickCombat(state, unit, tgt, dt);
      }
    } else if (order && (order.t === 'amove' || order.t === 'patrol')) {
      var radius = unit.kind === 'worker' ? 2.2 : (unit.aggro || 3);
      var foe = nearestFoe(state, unit, radius, true, false);
      if (!foe) foe = nearestFoe(state, unit, unit.range + 0.2, false, true);
      if (foe) {
        unit.order = { t: 'attack', id: foe.id, resume: order };
        unit.swinging = false;
      } else if (order.t === 'patrol') {
        var dest = order.leg ? { x: order.bx, y: order.by } : { x: order.ax, y: order.ay };
        if (moveToward(state, unit, dest, dt)) order.leg = order.leg ? 0 : 1;
      } else if (moveToward(state, unit, { x: order.x, y: order.y }, dt)) {
        unit.order = null;
      }
    } else if (order && order.t === 'move') {
      if (moveToward(state, unit, { x: order.x, y: order.y }, dt)) unit.order = null;
      else {
        /* no progress for 2s (boxed in by crowd/terrain): give up instead of freezing on "move" */
        var pg = unit._prog;
        if (!pg || Math.hypot(unit.tx - pg.x, unit.ty - pg.y) > 0.25) unit._prog = { x: unit.tx, y: unit.ty, t: 0 };
        else if ((pg.t += dt) > 2) { unit.order = null; unit._prog = null; }
      }
    } else if (order && order.t === 'gather') {
      tickGather(state, unit, dt);
    } else if (order && order.t === 'build') {
      tickBuild(state, unit, dt);
    } else if (unit.aggro > 0) {
      var auto = nearestFoe(state, unit, unit.aggro, true, false);
      if (auto) unit.order = { t: 'attack', id: auto.id, resume: null };
    }
    if (unit.dead) return;
    if (unit.swinging) {
      if (unit.anim !== 'attack') { unit.anim = 'attack'; unit.animT = 0; }
      if (!order || order.t !== 'attack') unit.animT += dt;
    } else if (unit.moving) {
      if (unit.anim !== 'walk') unit.anim = 'walk';
      unit.animT += dt;
    } else {
      if (unit.anim !== 'idle') unit.anim = 'idle';
      unit.animT += dt;
    }
  }

  function tickBuilding(state, b, dt) {
    if (b.dead || b.remove) return;
    if (b.hp < b.maxHp * 0.6) {
      b.smokeT -= dt;
      if (b.smokeT <= 0) {
        b.smokeT = 0.4;
        var w = entWorld(state, b);
        burst(state, w.x + (Math.random() - 0.5) * 20, w.y - 50, 2, {
          color: 'rgba(80,80,80,0.7)', kind: 'smoke', speed: 18, up: -30, life: 0.8, grav: -12, size: 5
        });
        if (b.hp < b.maxHp * 0.3) {
          burst(state, w.x, w.y - 36, 2, { color: '#e07030', kind: 'fire', speed: 24, up: -20, life: 0.45, grav: -40, size: 4 });
        }
      }
    }
    if (b.constructing || !b.queue || !b.queue.length) return;
    var job = b.queue[0];
    var mul = (state.mods[b.fac] && state.mods[b.fac].train) || 1;
    job.t += dt;
    if (job.t < job.time * mul) return;
    var cap = supplyCap(state, b.fac);
    var pop = unitPop(state, b.fac);
    if (pop >= cap) { job.t = job.time * mul; return; }
    b.queue.shift();
    var spot = spawnPoint(state, b);
    var u = makeUnit(b.fac, job.kind, spot.x, spot.y);
    pushEnt(state, u);
    state.stats.trained[b.fac]++;
    if (b.rally) u.order = { t: 'move', x: b.rally.x, y: b.rally.y };
    log(state, b.fac + ' trained ' + job.kind);
  }

  function spawnPoint(state, b) {
    if (b.rally && walkable(state, Math.floor(b.rally.x), Math.floor(b.rally.y))) return { x: b.rally.x, y: b.rally.y };
    for (var dy = 0; dy <= 3; dy++) {
      for (var dx = -1; dx <= b.sw; dx++) {
        var x = b.tx + dx;
        var y = b.ty + b.sh + dy;
        if (walkable(state, x, y)) return { x: x + 0.5, y: y + 0.5 };
      }
    }
    var adj = nearestAdjacent(state, b, { tx: b.tx, ty: b.ty });
    return adj || { x: b.tx + b.sw / 2, y: b.ty + b.sh + 0.8 };
  }

  function unitPop(state, fac) {
    var n = 0;
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.fac === fac && e.cls === 'unit' && !e.dead && !e.remove) n++;
    }
    return n;
  }

  function reservedPop(state, fac) {
    var n = unitPop(state, fac);
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.fac === fac && e.queue) n += e.queue.length;
    }
    return n;
  }

  function supplyCap(state, fac) {
    var n = 0;
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.fac === fac && e.cls === 'building' && !e.dead && !e.remove && !e.constructing) n += e.supply || 0;
    }
    return n;
  }

  function recount(state) {
    ['a', 'b'].forEach(function (fac) {
      state.players[fac].pop = unitPop(state, fac);
      state.players[fac].reserved = reservedPop(state, fac);
      state.players[fac].cap = supplyCap(state, fac);
    });
  }

  function tickProjectiles(state, dt) {
    for (var i = state.projectiles.length - 1; i >= 0; i--) {
      var p = state.projectiles[i];
      var tgt = state.byId.get(p.targetId);
      var dest = (tgt && !tgt.dead && !tgt.remove) ? entAnchor(tgt) : null;
      var dx = dest ? dest.gx - p.x : p.dx;
      var dy = dest ? dest.gy - p.y : p.dy;
      var d = Math.hypot(dx, dy);
      var step = p.speed * dt;
      if (!dest && d < 0.05) { state.projectiles.splice(i, 1); continue; }
      if (d <= Math.max(0.18, step)) {
        if (tgt && !tgt.dead && !tgt.remove) deal(state, p.fac, p.dmg, tgt, p.how);
        state.projectiles.splice(i, 1);
        continue;
      }
      p.x += dx / d * step;
      p.y += dy / d * step;
      p.dx = dx; p.dy = dy;
      p.life -= dt;
      if (Math.random() < 0.7) {
        var w = g.ISO.gridToWorld(p.x, p.y, state.origin);
        burst(state, w.x, w.y, 1, {
          color: p.fac === 'a' ? 'rgba(200,240,255,0.8)' : 'rgba(255,190,90,0.8)',
          kind: 'trail', speed: 8, life: 0.2, size: 2, grav: 0
        });
      }
      if (p.life <= 0) state.projectiles.splice(i, 1);
    }
  }

  function tickParticles(state, dt) {
    var pool = state.particlePool;
    if (pool) {
      for (var i = 0; i < pool.length; i++) {
        var p = pool[i];
        if (!p.alive) continue;
        p.life -= dt;
        if (p.life <= 0) { p.alive = false; continue; }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += (p.grav || 0) * dt;
        p.rot += dt * 4;
      }
    }
    if (state.vfx) {
      for (var v = state.vfx.length - 1; v >= 0; v--) {
        var fx = state.vfx[v];
        fx.t += dt;
        var spec = state.art['vfx.' + fx.n];
        if (!spec || fx.t * (spec.fps || 10) >= (spec.frames || spec.cols || 1)) state.vfx.splice(v, 1);
      }
    }
    for (var e = 0; e < state.ents.length; e++) {
      var ent = state.ents[e];
      if (ent.kind === 'stump' && ent.fellT != null) ent.fellT += dt;
      if (ent.hp != null && ent.maxHp) {
        if (ent.hpChip == null || ent.hpChip < ent.hp) ent.hpChip = ent.hp;
        else if (ent.hpChip > ent.hp) ent.hpChip = Math.max(ent.hp, ent.hpChip - ent.maxHp * dt / 0.4 * Math.max(0.25, (ent.hpChip - ent.hp) / ent.maxHp));
      }
      if (ent.flash > 0) ent.flash = Math.max(0, ent.flash - dt * 3.4);
      if (ent.wiggle > 0) ent.wiggle = Math.max(0, ent.wiggle - dt * 1.6);
    }
    for (var f = state.floaters.length - 1; f >= 0; f--) {
      state.floaters[f].life -= dt;
      state.floaters[f].y -= 18 * dt;
      if (state.floaters[f].life <= 0) state.floaters.splice(f, 1);
    }
    if (state.marker) {
      state.marker.life -= dt;
      if (state.marker.life <= 0) state.marker = null;
    }
    for (var s = state.ents.length - 1; s >= 0; s--) {
      var e = state.ents[s];
      if (e.kind === 'stump') {
        e.stumpT -= dt;
        if (e.stumpT <= 0) e.remove = true;
      }
    }
  }

  function separate(state) {
    var us = [];
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.cls === 'unit' && !e.dead) us.push(e);
    }
    for (var a = 0; a < us.length; a++) {
      for (var b = a + 1; b < us.length; b++) {
        var dx = us[b].tx - us[a].tx;
        var dy = us[b].ty - us[a].ty;
        var d = Math.hypot(dx, dy);
        var min = 0.42;
        if (d < 0.0001) { us[b].tx += 0.04; continue; }
        if (d < min) {
          var push = (min - d) * 0.35;
          dx /= d; dy /= d;
          /* a walking unit shoulders through standing ones instead of being pinned by them */
          var wa = us[a].moving && !us[b].moving ? 0.15 : us[b].moving && !us[a].moving ? 1.85 : 1;
          var wb = 2 - wa;
          us[a].tx -= dx * push * wa; us[a].ty -= dy * push * wa;
          us[b].tx += dx * push * wb; us[b].ty += dy * push * wb;
        }
      }
    }
    for (var k = 0; k < us.length; k++) {
      var u = us[k];
      if (!walkable(state, Math.floor(u.tx), Math.floor(u.ty)) && u._px != null) {
        u.tx = u._px; u.ty = u._py;
      }
      u._px = u.tx; u._py = u.ty;
    }
  }

  function aliveMain(state, fac) {
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.kind === 'main' && e.fac === fac && !e.dead && !e.remove) return true;
    }
    return false;
  }

  function checkEnd(state) {
    if (state.phase !== 'playing') return;
    if (!aliveMain(state, 'a')) {
      state.phase = 'defeat';
      log(state, 'defeat');
      return;
    }
    if (!aliveMain(state, 'b')) {
      state.phase = 'victory';
      log(state, 'victory');
    }
  }

  function selectedUnits(state) {
    var out = [];
    state.selected.forEach(function (id) {
      var e = state.byId.get(id);
      if (e && e.cls === 'unit' && e.fac === 'a' && !e.dead) out.push(e);
    });
    return out;
  }

  function orderMove(state, units, gx, gy) {
    var n = units.length;
    units.forEach(function (u, i) {
      var ang = n <= 1 ? 0 : (i / n) * Math.PI * 2;
      var rad = n <= 1 ? 0 : 0.42;
      u.order = { t: 'move', x: gx + Math.cos(ang) * rad, y: gy + Math.sin(ang) * rad };
      u.path = null; u.swinging = false; u._prog = null;
    });
    state.marker = { gx: gx, gy: gy, life: 1.1 };
  }

  function orderAttackMove(state, units, gx, gy) {
    units.forEach(function (u, i) {
      var ang = (i / Math.max(1, units.length)) * Math.PI * 2;
      u.order = { t: 'amove', x: gx + Math.cos(ang) * 0.4, y: gy + Math.sin(ang) * 0.4 };
      u.path = null; u.swinging = false;
    });
    state.marker = { gx: gx, gy: gy, life: 1.1 };
  }

  function orderAttack(state, units, target) {
    units.forEach(function (u) {
      u.order = { t: 'attack', id: target.id, resume: null };
      u.path = null; u.swinging = false;
    });
  }

  function orderGather(state, units, node) {
    if (!node) { notify(state, '附近没有资源'); return; }
    var res = node.kind === 'mine' ? 'gold' : 'wood';
    units.forEach(function (u) {
      if (u.kind !== 'worker') return;
      u.order = { t: 'gather', res: res, id: node.id };
      u.path = null; u.swinging = false;
    });
  }

  function orderGatherSmart(state, units) {
    var goldN = 0;
    var woodN = 0;
    state.ents.forEach(function (e) {
      if (e.kind === 'worker' && e.fac === 'a' && e.order && e.order.t === 'gather') {
        if (e.order.res === 'gold') goldN++; else woodN++;
      }
    });
    units.forEach(function (u) {
      if (u.kind !== 'worker') return;
      var res = goldN <= woodN ? 'gold' : 'wood';
      var node = nearestNode(state, u, res) || nearestNode(state, u, res === 'gold' ? 'wood' : 'gold');
      if (!node) return;
      if (res === 'gold' && node.kind === 'mine') goldN++; else woodN++;
      u.order = { t: 'gather', res: node.kind === 'mine' ? 'gold' : 'wood', id: node.id };
      u.path = null;
    });
  }

  function orderPatrol(state, units, gx, gy) {
    units.forEach(function (u) {
      u.order = { t: 'patrol', ax: u.tx, ay: u.ty, bx: gx, by: gy, leg: 1 };
      u.path = null; u.swinging = false;
    });
  }

  function orderStop(state, units) {
    units.forEach(function (u) { u.order = null; u.path = null; u.swinging = false; });
    state.arm = null;
  }

  function place(state, fac, kind, tx, ty, worker) {
    var cost = COST[kind];
    var sw = FOOT[kind];
    if (!canPlace(state, fac, tx, ty, sw, sw)) return { ok: false, reason: '这里不能建造' };
    var ply = state.players[fac];
    if (ply.gold < cost.g || ply.wood < cost.w) return { ok: false, reason: '资源不足' };
    ply.gold -= cost.g;
    ply.wood -= cost.w;
    var b = makeBuilding(fac, kind, tx, ty);
    b.constructing = true;
    b.progress = 0;
    b.hp = b.maxHp * 0.35;
    b.buildTime = cost.t;
    pushEnt(state, b);
    eject(state, b);
    if (worker) {
      worker.order = { t: 'build', id: b.id };
      worker.path = null;
    }
    log(state, fac + ' placing ' + kind);
    return { ok: true, ent: b };
  }

  function train(state, building, kind) {
    if (!building || building.constructing || building.dead) return { ok: false, reason: '建筑未完成' };
    var allowed = (building.kind === 'main' && kind === 'worker') ||
      (building.kind === 'barracks' && (kind === 'melee' || kind === 'ranged'));
    if (!allowed) return { ok: false, reason: '不能在这里训练' };
    var cost = COST[kind];
    var fac = building.fac;
    if (reservedPop(state, fac) + 1 > supplyCap(state, fac)) return { ok: false, reason: '人口不足' };
    var ply = state.players[fac];
    if (ply.gold < cost.g || ply.wood < cost.w) return { ok: false, reason: '资源不足' };
    if (building.queue.length >= 5) return { ok: false, reason: '队列已满' };
    ply.gold -= cost.g;
    ply.wood -= cost.w;
    building.queue.push({ kind: kind, time: cost.t, t: 0 });
    return { ok: true };
  }

  function bootEconomy(state, fac) {
    var workers = state.ents.filter(function (e) { return e.fac === fac && e.kind === 'worker' && !e.dead; });
    workers.forEach(function (u, i) {
      var res = i < 3 ? 'gold' : 'wood';
      var node = nearestNode(state, u, res) || nearestNode(state, u, res === 'gold' ? 'wood' : 'gold');
      if (node) u.order = { t: 'gather', res: node.kind === 'mine' ? 'gold' : 'wood', id: node.id };
    });
  }

  function spawnWave(state) {
    var hall = null;
    for (var i = 0; i < state.ents.length; i++) {
      if (state.ents[i].kind === 'main' && state.ents[i].fac === 'a') hall = state.ents[i];
    }
    if (!hall) return;
    var spots = [];
    for (var y = hall.ty - 2; y <= hall.ty + hall.sh + 1; y++) {
      for (var x = hall.tx - 2; x <= hall.tx + hall.sw + 1; x++) {
        var inside = x >= hall.tx && x < hall.tx + hall.sw && y >= hall.ty && y < hall.ty + hall.sh;
        if (inside) continue;
        if (y >= hall.ty + hall.sh) continue;
        if (walkable(state, x, y)) spots.push({ x: x + 0.5, y: y + 0.5 });
      }
    }
    var n = Math.max(8, spots.length);
    for (var k = 0; k < 10; k++) {
      var spot = spots[k % Math.max(1, spots.length)] || { x: hall.tx + hall.sw / 2, y: hall.ty - 1 };
      var u = makeUnit('b', k < 8 ? 'melee' : 'ranged', spot.x + (k % 3) * 0.05, spot.y);
      u.order = { t: 'attack', id: hall.id, resume: null };
      pushEnt(state, u);
    }
    log(state, 'defeat wave');
  }

  function create(opts) {
    nextId = 1;
    var rng = mulberry32(opts.seed || 7);
    var world = makeWorld();
    var autotest = opts.autotest || '';
    var scenario = opts.scenario || '';
    var mods = {
      a: { train: 1, build: 1, dmg: 1, gather: 1 },
      b: { train: 1, build: 1, dmg: 1, gather: 1 }
    };
    var start = {
      a: { gold: 280, wood: 160 },
      b: { gold: 280, wood: 160 }
    };
    if (autotest === 'victory') {
      mods.a = { train: 0.28, build: 0.28, dmg: 2.8, gather: 0.4 };
      mods.b = { train: 1.5, build: 1.4, dmg: 0.6, gather: 1.1 };
      start.a = { gold: 980, wood: 640 };
      start.b = { gold: 120, wood: 50 };
    }
    var state = {
      mapN: MAP,
      origin: world.origin,
      world: world,
      tiles: [],
      occ: new Int16Array(MAP * MAP),
      fog: new Uint8Array(MAP * MAP),
      ents: [],
      byId: new Map(),
      players: {
        a: { gold: start.a.gold, wood: start.a.wood, pop: 0, cap: 0, reserved: 0 },
        b: { gold: start.b.gold, wood: start.b.wood, pop: 0, cap: 0, reserved: 0 }
      },
      particles: [],
      projectiles: [],
      floaters: [],
      decals: [],
      vfx: [],
      particleCap: 220,
      marker: null,
      selected: new Set(),
      selectMode: false,
      arm: null,
      placement: null,
      hover: null,
      phase: 'playing',
      time: 0,
      speed: opts.speed || 1,
      paused: false,
      autotest: autotest,
      scenario: scenario,
      mods: mods,
      ai: {
        a: autotest === 'victory',
        b: scenario !== 'skirmish'
      },
      aiTimer: 0.2,
      fogTimer: 0,
      stats: {
        built: { a: 0, b: 0 },
        barracks: { a: 0, b: 0 },
        trained: { a: 0, b: 0 },
        gathered: { a: 0, b: 0 },
        killed: { a: 0, b: 0 },
        hits: 0
      },
      log: [],
      errors: [],
      toast: { msg: '', t: 0 },
      shake: 0,
      fxShake: opts.fxShake !== false,
      rotateHold: false,
      quality: opts.quality || {
        level: 2, particleMul: 1, shadows: true, vignette: true, glow: true,
        smooth: 'medium', fpsEma: 60, warm: 0, cool: 0
      },
      cam: { x: 0, y: 0, zoom: 0.72, userZoom: false },
      view: { w: 390, h: 700, dpr: 1 },
      unitScale: 1.45,
      art: opts.art || {},
      artMode: opts.artMode || 'files',
      artFallbacks: opts.artFallbacks || [],
      fps: 0,
      fpsAvg: 0,
      threshold: { a: autotest === 'victory' ? 3 : 6, b: autotest === 'victory' ? 16 : 6 },
      seed: opts.seed || 7,
      opts: opts
    };
    initPool(state, 220);
    if (scenario === 'skirmish' || scenario === 'battle') { state.ai.a = false; state.ai.b = false; }
    buildTerrain(state, rng);

    function addMain(fac, tx, ty) {
      var b = makeBuilding(fac, 'main', tx, ty);
      if (autotest === 'victory') b.maxHp = b.hp = fac === 'a' ? 1700 : 560;
      if (autotest === 'defeat' && fac === 'a') b.maxHp = b.hp = 480;
      return pushEnt(state, b);
    }
    function addMine(tx, ty) {
      var m = {
        fac: 'n', cls: 'resource', kind: 'mine',
        tx: tx, ty: ty, sw: 2, sh: 2,
        hp: 1, maxHp: 1, amount: 9000, depleted: false,
        blocks: true, dead: false, remove: false, sight: 0, dir: 0, anim: 'idle', animT: 0
      };
      if (!canPlace(state, 'b', tx, ty, 2, 2) && state.occ[tileIndex(tx, ty)] === 0) {
        /* still place if the tile is walkable enough */
      }
      return pushEnt(state, m);
    }
    var mainA = addMain('a', 8, 18);
    var mainB = addMain('b', 8, 3);
    addMine(12, 21);
    addMine(5, 16);
    addMine(4, 4);
    addMine(16, 4);

    function tryTree(tx, ty, variant) {
      if (!inMap(tx, ty)) return;
      var t = state.tiles[tileIndex(tx, ty)];
      if (!t || t.blocked || t.waterBits || t.dirtBits) return;
      if (state.occ[tileIndex(tx, ty)] > 0) return;
      var near = false;
      [mainA, mainB].forEach(function (m) {
        var dx = tx + 0.5 - (m.tx + 1.5);
        var dy = ty + 0.5 - (m.ty + 1.5);
        if (dx * dx + dy * dy < 4.4 * 4.4) near = true;
      });
      if (near) return;
      pushEnt(state, {
        fac: 'n', cls: 'resource', kind: 'tree',
        tx: tx, ty: ty, sw: 1, sh: 1, variant: variant % 6,
        hp: 1, maxHp: 1, amount: 90, blocks: true,
        dead: false, remove: false, sight: 0, dir: 0, anim: 'idle', animT: 0
      });
    }
    for (var y = 2; y < MAP - 2; y++) {
      for (var x = 2; x < MAP - 2; x++) {
        if (hash(x, y) % 100 < 16) tryTree(x, y, hash(x + 3, y));
      }
    }
    tryTree(14, 21, 0);
    tryTree(15, 16, 1);
    tryTree(6, 16, 2);

    function addWorkers(fac, hall) {
      var spots = [[0.5, 0.4], [1.5, 0.4], [2.5, 0.4], [-0.4, 1.2], [3.2, 1.2]];
      for (var i = 0; i < 5; i++) {
        var x = hall.tx + spots[i][0];
        var y = hall.ty + hall.sh + spots[i][1];
        if (!walkable(state, Math.floor(x), Math.floor(y))) {
          var nw = nearestWalk(state, Math.floor(x), Math.floor(y));
          if (nw) { x = nw.x + 0.5; y = nw.y + 0.5; }
        }
        pushEnt(state, makeUnit(fac, 'worker', x, y));
      }
    }
    addWorkers('a', mainA);
    addWorkers('b', mainB);
    updateFog(state);
    if (autotest !== 'defeat') bootEconomy(state, 'a');
    bootEconomy(state, 'b');
    if (autotest === 'defeat') spawnWave(state);
    if (autotest === 'victory') launchVictoryStrike(state);
    if (scenario === 'skirmish' || scenario === 'battle') spawnSkirmish(state);
    recount(state);
    state.focus = (scenario === 'skirmish' || scenario === 'battle') ? { gx: 13.2, gy: 12.2 }
      : scenario === 'economy' ? { gx: 11.1, gy: 20.4 }
      : { gx: mainA.tx + 1.5, gy: mainA.ty + 1.5 };
    var probe = g.ISO.gridToWorld(3, 5, { x: 0, y: 0 });
    var back = g.ISO.worldToGrid(probe.x, probe.y, { x: 0, y: 0 });
    if (Math.abs(back.gx - 3) > 1e-4 || Math.abs(back.gy - 5) > 1e-4) {
      state.errors.push('iso inverse failed');
    }
    return state;
  }

  function launchVictoryStrike(state) {
    var hall = null;
    for (var i = 0; i < state.ents.length; i++) {
      if (state.ents[i].kind === 'main' && state.ents[i].fac === 'b') hall = state.ents[i];
    }
    if (!hall) return;
    var n = 0;
    for (var y = hall.ty - 2; y <= hall.ty + hall.sh + 1 && n < 8; y++) {
      for (var x = hall.tx - 2; x <= hall.tx + hall.sw + 1 && n < 8; x++) {
        var inside = x >= hall.tx && x < hall.tx + hall.sw && y >= hall.ty && y < hall.ty + hall.sh;
        if (inside || !walkable(state, x, y)) continue;
        var u = makeUnit('a', n < 6 ? 'melee' : 'ranged', x + 0.5, y + 0.5);
        u.order = { t: 'attack', id: hall.id, resume: null };
        pushEnt(state, u);
        n++;
      }
    }
    log(state, 'victory strike ' + n);
  }

  function reinforceBattle(state) {
    ['a', 'b'].forEach(function (fac) {
      if (countArmy(state, fac) >= 6) return;
      for (var i = 0; i < 3; i++) {
        var x = (fac === 'a' ? 11.2 : 14.2) + (i % 2) * 0.7;
        var y = 12.2 + i * 0.45;
        var u = makeUnit(fac, i === 2 ? 'ranged' : 'melee', x, y);
        u.order = { t: 'amove', x: fac === 'a' ? 14.5 : 11.2, y: 12.2 };
        pushEnt(state, u);
      }
    });
  }

  function spawnSkirmish(state) {
    var kinds = ['melee', 'melee', 'melee', 'melee', 'melee', 'ranged', 'ranged', 'ranged'];
    kinds.forEach(function (kind, i) {
      var ax = 11.2 + (i % 4) * 1.05;
      var ay = 13.5 + Math.floor(i / 4) * 0.85;
      var bx = 13.4 + (i % 4) * 1.05;
      var by = 11.15 + Math.floor(i / 4) * 0.75;
      var ua = makeUnit('a', kind, ax, ay);
      var ub = makeUnit('b', kind, bx, by);
      ua.hp = ua.maxHp * (0.62 + (i % 3) * 0.12);
      ub.hp = ub.maxHp * (0.55 + (i % 4) * 0.1);
      pushEnt(state, ua);
      pushEnt(state, ub);
      ua.order = { t: 'amove', x: bx, y: by };
      ub.order = { t: 'amove', x: ax, y: ay };
    });
    updateFog(state);
  }

  function step(state, dt) {
    if (state.phase !== 'playing') {
      tickParticles(state, dt);
      return;
    }
    state.time += dt;
    state._pathUrgent = 2;
    state._pathBudget = 1;
    state.fogTimer -= dt;
    if (state.fogTimer <= 0) {
      state.fogTimer = 0.25;
      updateFog(state);
    }
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.remove) continue;
      if (e.cls === 'unit') tickUnit(state, e, dt);
      else if (e.cls === 'building') tickBuilding(state, e, dt);
    }
    tickProjectiles(state, dt);
    tickParticles(state, dt);
    separate(state);
    var keep = [];
    for (var k = 0; k < state.ents.length; k++) {
      var ent = state.ents[k];
      if (ent.remove) state.byId.delete(ent.id);
      else keep.push(ent);
    }
    state.ents = keep;
    recount(state);
    if (state.scenario === 'battle') {
      state._battleT = (state._battleT || 0) + dt;
      if (state._battleT > 4) {
        state._battleT = 0;
        reinforceBattle(state);
      }
    }
    checkEnd(state);
    if (state.autotest && Math.floor(state.time) !== Math.floor(state.time - dt) && Math.floor(state.time) % 3 === 0) {
      var ha = 0; var hb = 0;
      state.ents.forEach(function (e) {
        if (e.kind === 'main' && e.fac === 'a') ha = Math.ceil(e.hp);
        if (e.kind === 'main' && e.fac === 'b') hb = Math.ceil(e.hp);
      });
      log(state, 'a ' + state.players.a.gold + 'g pop ' + state.players.a.pop + '/' + state.players.a.cap +
        ' hall ' + ha + ' | b hall ' + hb + ' armyA ' + countArmy(state, 'a'));
    }
  }

  function countArmy(state, fac) {
    var n = 0;
    state.ents.forEach(function (e) {
      if (e.fac === fac && (e.kind === 'melee' || e.kind === 'ranged') && !e.dead) n++;
    });
    return n;
  }

  function confirmPlace(state) {
    var p = state.placement;
    if (!p) return;
    if (!p.valid) { notify(state, '这里不能建造'); return; }
    var workers = selectedUnits(state).filter(function (u) { return u.kind === 'worker'; });
    if (!workers.length) { notify(state, '请先选中劳工'); return; }
    var best = workers[0];
    var bd = 1e9;
    workers.forEach(function (u) {
      var d = (u.tx - p.tx) * (u.tx - p.tx) + (u.ty - p.ty) * (u.ty - p.ty);
      if (d < bd) { bd = d; best = u; }
    });
    var res = place(state, 'a', p.kind, p.tx, p.ty, best);
    if (!res.ok) { notify(state, res.reason); return; }
    state.placement = null;
    state.selected = new Set([res.ent.id]);
  }

  g.Sim = {
    MAP: MAP,
    COST: COST,
    FOOT: FOOT,
    FPS: FPS,
    create: create,
    step: step,
    canPlace: canPlace,
    place: place,
    train: train,
    orderMove: orderMove,
    orderAttack: orderAttackMove,
    orderAttackTarget: orderAttack,
    orderGather: orderGather,
    orderGatherSmart: orderGatherSmart,
    orderPatrol: orderPatrol,
    orderStop: orderStop,
    confirmPlace: confirmPlace,
    selectedUnits: selectedUnits,
    entWorld: entWorld,
    entAnchor: entAnchor,
    walkable: walkable,
    notify: notify,
    log: log,
    nearestNode: nearestNode,
    updateFog: updateFog,
    vfx: spawnVfx
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
