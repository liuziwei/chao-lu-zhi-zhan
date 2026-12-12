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
    if (mains.length && count(state, fac, 'worker', false) < 7) {
      g.Sim.train(state, mains[0], 'worker');
    }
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

  function tick(state, dt) {
    if (state.phase !== 'playing') return;
    state.aiTimer -= dt;
    if (state.aiTimer > 0) return;
    state.aiTimer = 0.45;
    if (state.ai.b) think(state, 'b');
    if (state.ai.a) think(state, 'a');
  }

  g.AI = { tick: tick };
})(typeof globalThis !== 'undefined' ? globalThis : window);
