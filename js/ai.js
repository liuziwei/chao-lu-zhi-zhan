/* Economy and attack waves for both factions. The player side runs only in autotest. */
(function (g) {
  'use strict';

  function count(state, fac, kind, includeConst) {
    var n = 0;
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.fac !== fac || e.dead || e.remove || e.kind !== kind) continue;
      if (!includeConst && e.constructing) continue;
      n++;
    }
    return n;
  }

  function list(state, fac, pred) {
    var out = [];
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.fac === fac && !e.dead && !e.remove && pred(e)) out.push(e);
    }
    return out;
  }

  function closestWorker(state, fac, tx, ty) {
    var best = null;
    var bd = 1e9;
    var workers = list(state, fac, function (e) { return e.kind === 'worker' && !(e.order && e.order.t === 'build'); });
    for (var i = 0; i < workers.length; i++) {
      var d = (workers[i].tx - tx) * (workers[i].tx - tx) + (workers[i].ty - ty) * (workers[i].ty - ty);
      if (d < bd) { bd = d; best = workers[i]; }
    }
    return best;
  }

  function findSpot(state, fac, kind) {
    var mains = list(state, fac, function (e) { return e.kind === 'main'; });
    if (!mains.length) return null;
    var main = mains[0];
    var sw = g.Sim.FOOT[kind];
    for (var r = 3; r <= 8; r++) {
      for (var dy = -r; dy <= r; dy++) {
        for (var dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          var tx = main.tx + dx;
          var ty = main.ty + dy;
          if (tx >= 7 && tx <= 13 && ty >= 7 && ty <= 16) continue;
          if (g.Sim.canPlace(state, fac, tx, ty, sw, sw)) return { tx: tx, ty: ty };
        }
      }
    }
    return null;
  }

  function ensureBuilder(state, fac) {
    var sites = list(state, fac, function (e) { return e.cls === 'building' && e.constructing; });
    for (var i = 0; i < sites.length; i++) {
      var b = sites[i];
      var has = state.ents.some(function (u) {
        return u.kind === 'worker' && u.order && u.order.t === 'build' && u.order.id === b.id && !u.dead;
      });
      if (has) continue;
      var w = closestWorker(state, fac, b.tx, b.ty);
      if (w) w.order = { t: 'build', id: b.id };
    }
  }

  function assignWorkers(state, fac) {
    var workers = list(state, fac, function (e) { return e.kind === 'worker'; });
    var gold = 0;
    var wood = 0;
    workers.forEach(function (w) {
      if (w.order && w.order.t === 'gather') {
        if (w.order.res === 'gold') gold++; else wood++;
      }
    });
    workers.forEach(function (w) {
      if (w.order && (w.order.t === 'build' || w.order.t === 'gather' || w.order.t === 'move')) return;
      var res = gold < 3 ? 'gold' : 'wood';
      var node = g.Sim.nearestNode(state, w, res) || g.Sim.nearestNode(state, w, res === 'gold' ? 'wood' : 'gold');
      if (!node) return;
      if (node.kind === 'mine') gold++; else wood++;
      w.order = { t: 'gather', res: node.kind === 'mine' ? 'gold' : 'wood', id: node.id };
      w.path = null;
    });
  }

  function tryBuild(state, fac, kind) {
    var busy = false;
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.fac === fac && e.cls === 'building' && e.constructing && !e.dead) busy = true;
    }
    if (busy) return;
    var limit = kind === 'house' ? 3 : 1;
    if (kind === 'barracks' && state.autotest === 'victory' && fac === 'a') limit = 2;
    if (count(state, fac, kind, true) >= limit) return;
    var spot = findSpot(state, fac, kind);
    if (!spot) return;
    var worker = closestWorker(state, fac, spot.tx, spot.ty);
    if (!worker) return;
    g.Sim.place(state, fac, kind, spot.tx, spot.ty, worker);
  }

  function openRing(state, tx, ty, sw, sh) {
    var n = 0;
    for (var y = ty - 1; y <= ty + sh; y++) {
      for (var x = tx - 1; x <= tx + sw; x++) {
        var inside = x >= tx && x < tx + sw && y >= ty && y < ty + sh;
        if (!inside && g.Sim.walkable(state, x, y)) n++;
      }
    }
    return n;
  }

  /* Prefer a footprint the builder can actually stand beside, not one pinched against a mine. */
  function bestSpot(state, fac, kind) {
    var mains = list(state, fac, function (e) { return e.kind === 'main'; });
    if (!mains.length) return null;
    var main = mains[0];
    var sw = g.Sim.FOOT[kind];
    var best = null;
    var bestScore = -1;
    for (var r = 2; r <= 7; r++) {
      for (var dy = -r; dy <= r; dy++) {
        for (var dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          var tx = main.tx + dx;
          var ty = main.ty + dy;
          if (!g.Sim.canPlace(state, fac, tx, ty, sw, sw)) continue;
          var open = openRing(state, tx, ty, sw, sw);
          if (open < 3) continue;
          var cx = tx + sw / 2 - (main.tx + main.sw / 2);
          var cy = ty + sw / 2 - (main.ty + main.sh / 2);
          var south = fac === 'a' ? cy : -cy;
          var score = open * 4 - Math.hypot(cx, cy) + south * 1.6;
          if (score > bestScore) { bestScore = score; best = { tx: tx, ty: ty }; }
        }
      }
    }
    return best;
  }

  function nudgeStuck(state, fac) {
    var sites = list(state, fac, function (e) { return e.cls === 'building' && e.constructing; });
    for (var i = 0; i < sites.length; i++) {
      var b = sites[i];
      if (b._wp == null || b.progress > b._wp + 0.015) {
        b._wp = b.progress;
        b._wt = state.time;
        continue;
      }
      if (state.time - (b._wt || 0) < 7) continue;
      b._wt = state.time;
      b._wp = b.progress;
      var builders = list(state, fac, function (u) {
        return u.kind === 'worker' && u.order && u.order.t === 'build' && u.order.id === b.id;
      });
      var w = builders[0] || closestWorker(state, fac, b.tx, b.ty);
      if (!w) continue;
      w.path = null;
      w.pathT = 1;
      /* Step aside onto open ground, then the next think puts them back on the build. */
      w.order = { t: 'move', x: b.tx + b.sw / 2, y: b.ty + b.sh + 1.2 };
      g.Sim.log(state, fac + ' builder retask ' + b.kind);
    }
  }

  function think(state, fac) {
    ensureBuilder(state, fac);
    assignWorkers(state, fac);
    var ply = state.players[fac];
    var reserved = ply.reserved;
    var cap = ply.cap;
    var mains = list(state, fac, function (e) { return e.kind === 'main' && !e.constructing; });
    var barracks = list(state, fac, function (e) { return e.kind === 'barracks' && !e.constructing; });
    if (cap - reserved <= 2) tryBuild(state, fac, 'house');
    if (count(state, fac, 'barracks', true) < 1) tryBuild(state, fac, 'barracks');
    var housesUp = count(state, fac, 'house', false);
    var workerLimit = housesUp < 1 ? 5 : 7;
    if (mains.length && count(state, fac, 'worker', false) < workerLimit && cap - reserved > 1) {
      g.Sim.train(state, mains[0], 'worker');
    }
    nudgeStuck(state, fac);
    var army = list(state, fac, function (e) { return e.kind === 'melee' || e.kind === 'ranged'; });
    barracks.forEach(function (b, idx) {
      if (b.queue.length >= 2) return;
      if (army.length + b.queue.length >= 14) return;
      var kind = (idx + b.queue.length) % 2 === 0 ? 'melee' : 'ranged';
      g.Sim.train(state, b, kind);
    });
    var idle = army.filter(function (u) { return !u.order; });
    var thresh = (state.threshold && state.threshold[fac]) || 6;
    if (idle.length >= thresh) {
      var enemy = fac === 'a' ? 'b' : 'a';
      var hall = list(state, enemy, function (e) { return e.kind === 'main'; })[0];
      if (!hall) return;
      g.Sim.orderAttack(state, idle, hall.tx + hall.sw / 2, hall.ty + hall.sh / 2);
    }
  }

  function queuedKind(state, fac, kind) {
    var n = 0;
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.fac !== fac || !e.queue) continue;
      for (var q = 0; q < e.queue.length; q++) if (e.queue[q].kind === kind) n++;
    }
    return n;
  }

  function assignPlayerWorkers(state) {
    var workers = list(state, 'a', function (e) { return e.kind === 'worker'; });
    var woodLow = state.players.a.wood < 140;
    var goldTarget = woodLow ? 2 : 3;
    var gold = 0;
    var wood = 0;
    workers.forEach(function (w) {
      if (w.order && w.order.t === 'gather') {
        if (w.order.res === 'gold') gold++; else wood++;
      }
    });
    workers.forEach(function (w) {
      if (w.order && (w.order.t === 'build' || w.order.t === 'move')) return;
      var wantGold = gold < goldTarget;
      var wrong = w.order && w.order.t === 'gather' && ((wantGold && w.order.res !== 'gold') || (!wantGold && gold >= goldTarget && w.order.res === 'gold' && wood < 2));
      if (w.order && w.order.t === 'gather' && !wrong) return;
      var res = wantGold ? 'gold' : 'wood';
      var node = g.Sim.nearestNode(state, w, res) || g.Sim.nearestNode(state, w, res === 'gold' ? 'wood' : 'gold');
      if (!node) return;
      if (node.kind === 'mine') gold++; else wood++;
      w.order = { t: 'gather', res: node.kind === 'mine' ? 'gold' : 'wood', id: node.id };
      w.path = null;
    });
  }

  /* Scripted player. Same orders a person can issue: gather, place, train, attack-move. */
  function thinkPlayer(state) {
    var fac = 'a';
    ensureBuilder(state, fac);
    assignPlayerWorkers(state);
    nudgeStuck(state, fac);
    var ply = state.players[fac];
    var reserved = ply.reserved;
    var cap = ply.cap;
    var constructing = false;
    for (var i = 0; i < state.ents.length; i++) {
      var e = state.ents[i];
      if (e.fac === fac && e.cls === 'building' && e.constructing && !e.dead) constructing = true;
    }
    var housesUp = count(state, fac, 'house', false);
    var barracksUp = count(state, fac, 'barracks', false);
    var housesAny = count(state, fac, 'house', true);
    var barracksAny = count(state, fac, 'barracks', true);
    if (!constructing) {
      var main = list(state, fac, function (b) { return b.kind === 'main' && !b.constructing; })[0];
      if (barracksAny < 1 && main) {
        var bs = bestSpot(state, fac, 'barracks') || findSpot(state, fac, 'barracks');
        var bw = bs && closestWorker(state, fac, bs.tx, bs.ty);
        if (bw) g.Sim.place(state, fac, 'barracks', bs.tx, bs.ty, bw);
      } else if (housesAny < 1 && main) {
        var hs = bestSpot(state, fac, 'house') || findSpot(state, fac, 'house');
        var hw = hs && closestWorker(state, fac, hs.tx, hs.ty);
        if (hw) g.Sim.place(state, fac, 'house', hs.tx, hs.ty, hw);
      } else if (barracksUp >= 1 && barracksAny < 3 && ply.gold >= 330 && ply.wood >= 110 && housesAny >= 1) {
        var bs2 = bestSpot(state, fac, 'barracks') || findSpot(state, fac, 'barracks');
        var bw2 = bs2 && closestWorker(state, fac, bs2.tx, bs2.ty);
        if (bw2) g.Sim.place(state, fac, 'barracks', bs2.tx, bs2.ty, bw2);
      } else if (housesUp >= 1 && barracksUp >= 1 && cap - reserved <= 4 && housesAny < 4) {
        var hs2 = bestSpot(state, fac, 'house') || findSpot(state, fac, 'house');
        var hw2 = hs2 && closestWorker(state, fac, hs2.tx, hs2.ty);
        if (hw2) g.Sim.place(state, fac, 'house', hs2.tx, hs2.ty, hw2);
      }
    }
    var workerBodies = count(state, fac, 'worker', false) + queuedKind(state, fac, 'worker');
    if (workerBodies < 5 && cap - reserved > 1) {
      var mains = list(state, fac, function (b) { return b.kind === 'main' && !b.constructing; });
      if (mains.length) g.Sim.train(state, mains[0], 'worker');
    }
    var barracks = list(state, fac, function (b) { return b.kind === 'barracks' && !b.constructing; });
    var army = list(state, fac, function (u) { return u.kind === 'melee' || u.kind === 'ranged'; });
    var armyQueued = queuedKind(state, fac, 'melee') + queuedKind(state, fac, 'ranged');
    barracks.forEach(function (b) {
      if (b.queue.length >= 2) return;
      if (army.length + armyQueued >= 14) return;
      if (cap - reserved <= 0) return;
      var melee = count(state, fac, 'melee', false) + queuedKind(state, fac, 'melee');
      var ranged = count(state, fac, 'ranged', false) + queuedKind(state, fac, 'ranged');
      var kind = melee < 2 ? 'melee' : 'ranged';
      var res = g.Sim.train(state, b, kind);
      if (res && res.ok) armyQueued++;
    });
    var idle = army.filter(function (u) { return !u.order; });
    var hall = list(state, 'b', function (b) { return b.kind === 'main'; })[0];
    if (!hall) return;
    var hx = hall.tx + hall.sw / 2;
    var hy = hall.ty + hall.sh / 2;
    /* Defend first: an enemy near our hall pulls the home army back, as a player would. */
    var home = list(state, fac, function (b) { return b.kind === 'main' && !b.constructing; })[0];
    if (home && !state.playerAssault) {
      var cx = home.tx + home.sw / 2;
      var cy = home.ty + home.sh / 2;
      var raider = null;
      for (var r = 0; r < state.ents.length; r++) {
        var en = state.ents[r];
        if (en.fac === 'b' && en.cls === 'unit' && !en.dead && Math.hypot(en.tx - cx, en.ty - cy) < 8) { raider = en; break; }
      }
      if (raider && army.length) g.Sim.orderAttack(state, army.filter(function (u) { return !u.order || u.order.t !== 'attack'; }), raider.tx, raider.ty);
    }
    if (!state.playerAssault && army.length >= 9) {
      state.playerAssault = true;
      g.Sim.orderAttack(state, army, hx, hy);
      g.Sim.log(state, 'player attack-move ' + army.length);
    } else if (state.playerAssault && idle.length) {
      g.Sim.orderAttack(state, idle, hx, hy);
    }
    if (army.length < 3 && hall.hp > hall.maxHp * 0.45) state.playerAssault = false;
  }

  function tick(state, dt) {
    if (state.phase !== 'playing') return;
    state.aiTimer -= dt;
    if (state.aiTimer > 0) return;
    state.aiTimer = 0.45;
    if (state.ai.b) think(state, 'b');
    if (state.ai.a) think(state, 'a');
    if (state.autotest === 'full') thinkPlayer(state);
  }

  g.AI = { tick: tick };
})(typeof globalThis !== 'undefined' ? globalThis : window);
