/* Pointer controls.
   Touch: one-finger drag pans; tap selects or orders; the 框选 button turns the
   next one-finger drag into a box select. Two-finger drag always pans.
   Mouse: left click selects/orders, left drag box-selects, right click orders,
   middle drag pans, wheel zooms. */
(function (g) {
  'use strict';

  var ptrs = new Map();

  function clampCam(state) {
    var vw = state.view.w / state.cam.zoom;
    var vh = state.view.h / state.cam.zoom;
    var maxX = Math.max(0, state.world.w - vw);
    var maxY = Math.max(0, state.world.h - vh);
    state.cam.x = Math.max(0, Math.min(maxX, state.cam.x));
    state.cam.y = Math.max(0, Math.min(maxY, state.cam.y));
  }

  function focusOn(state, gx, gy) {
    var w = g.ISO.gridToWorld(gx, gy, state.origin);
    var portrait = state.view.h >= state.view.w;
    var cx = portrait ? state.view.w * 0.5 : state.view.w * 0.42;
    var cy = portrait ? state.view.h * 0.4 : state.view.h * 0.48;
    state.cam.x = w.x - cx / state.cam.zoom;
    state.cam.y = w.y - cy / state.cam.zoom;
    clampCam(state);
  }

  function canvasPos(canvas, e) {
    var r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function unitsOf(state) {
    return g.Sim.selectedUnits(state);
  }

  function workersOf(state) {
    return unitsOf(state).filter(function (u) { return u.kind === 'worker'; });
  }

  function setPlacement(state, kind) {
    var workers = workersOf(state);
    if (!workers.length) { g.Sim.notify(state, '请先选中劳工'); return; }
    var sw = g.Sim.FOOT[kind];
    var w = workers[0];
    var tx = Math.floor(w.tx);
    var ty = Math.floor(w.ty);
    var found = null;
    for (var r = 1; r <= 8 && !found; r++) {
      for (var dy = -r; dy <= r && !found; dy++) {
        for (var dx = -r; dx <= r && !found; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (g.Sim.canPlace(state, 'a', tx + dx, ty + dy, sw, sw)) found = { tx: tx + dx, ty: ty + dy };
        }
      }
    }
    state.placement = {
      kind: kind, sw: sw, sh: sw,
      tx: found ? found.tx : tx, ty: found ? found.ty : ty,
      valid: !!(found)
    };
    state.arm = null;
  }

  function footprintOrigin(gx, gy, sw) {
    return { tx: Math.round(gx - sw / 2), ty: Math.round(gy - sw / 2) };
  }

  function updatePlacement(state, sx, sy) {
    if (!state.placement) return;
    var grid = g.Render.screenToGrid(state, sx, sy);
    var o = footprintOrigin(grid.gx, grid.gy, state.placement.sw);
    state.placement.tx = o.tx;
    state.placement.ty = o.ty;
    state.placement.valid = g.Sim.canPlace(state, 'a', o.tx, o.ty, state.placement.sw, state.placement.sh);
  }

  function command(state, button, sx, sy) {
    var grid = g.Render.screenToGrid(state, sx, sy);
    var touch = state.lastPointer === 'touch';
    var picked = g.Render.pick(state, sx, sy, touch ? 1.35 : 1);
    if (state.placement && button === 2) { state.placement = null; return; }
    if (state.placement && button === 0) {
      var o = footprintOrigin(grid.gx, grid.gy, state.placement.sw);
      if (o.tx === state.placement.tx && o.ty === state.placement.ty) g.Sim.confirmPlace(state);
      else updatePlacement(state, sx, sy);
      return;
    }
    if (state.arm === 'attack' || button === 2) {
      var us = unitsOf(state);
      if (!us.length) { g.Sim.notify(state, '请先选中部队'); state.arm = null; return; }
      if (picked && picked.fac === 'b' && (picked.cls === 'unit' || picked.cls === 'building')) {
        g.Sim.orderAttackTarget(state, us, picked);
      } else g.Sim.orderAttack(state, us, grid.gx, grid.gy);
      state.arm = null;
      return;
    }
    if (state.arm === 'patrol') {
      g.Sim.orderPatrol(state, unitsOf(state), grid.gx, grid.gy);
      state.arm = null;
      return;
    }
    /* With own units selected, only a tap clearly on an own sprite body selects it;
       a tap on the ground beside or in front of it moves the selection there. */
    if (picked && picked.fac === 'a' && (picked.cls === 'unit' || picked.cls === 'building') &&
      unitsOf(state).length && !g.Render.onBody(state, picked, sx, sy)) {
      var grid2 = grid;
      var under = null;
      for (var k = 0; k < state.ents.length; k++) {
        var re = state.ents[k];
        if (re.remove || re.dead || (re.kind !== 'tree' && re.kind !== 'mine')) continue;
        if (grid2.gx >= re.tx && grid2.gx < re.tx + re.sw && grid2.gy >= re.ty && grid2.gy < re.ty + re.sh) under = re;
      }
      picked = under;
    }
    if (picked && picked.fac === 'a' && (picked.cls === 'unit' || picked.cls === 'building')) {
      state.selected = new Set([picked.id]);
      state.placement = null;
      return;
    }
    var sel = unitsOf(state);
    if (picked && picked.fac === 'b' && sel.length && (picked.cls === 'unit' || picked.cls === 'building')) {
      g.Sim.orderAttackTarget(state, sel, picked);
      return;
    }
    if (picked && (picked.kind === 'tree' || picked.kind === 'mine')) {
      var ws = workersOf(state);
      if (ws.length) { g.Sim.orderGather(state, ws, picked); return; }
    }
    if (sel.length && button === 0) {
      g.Sim.orderMove(state, sel, grid.gx, grid.gy);
      return;
    }
    var onlyB = [];
    state.selected.forEach(function (id) {
      var e = state.byId.get(id);
      if (e && e.cls === 'building') onlyB.push(e);
    });
    if (!sel.length && onlyB.length === 1 && !picked) {
      onlyB[0].rally = { x: grid.gx, y: grid.gy };
      g.Sim.notify(state, '集结点已设置');
      return;
    }
    state.selected = new Set();
    state.placement = null;
  }

  function boxSelect(state, x0, y0, x1, y1) {
    var minX = Math.min(x0, x1);
    var maxX = Math.max(x0, x1);
    var minY = Math.min(y0, y1);
    var maxY = Math.max(y0, y1);
    if (maxX - minX < 8 && maxY - minY < 8) return;
    var ids = [];
    state.ents.forEach(function (e) {
      if (e.cls !== 'unit' || e.fac !== 'a' || e.dead) return;
      var w = g.Sim.entWorld(state, e);
      var s = g.Render.worldToScreen(state, w.x, w.y);
      if (s.x >= minX && s.x <= maxX && s.y >= minY && s.y <= maxY) ids.push(e.id);
    });
    if (ids.length) {
      state.selected = new Set(ids);
      state.placement = null;
    }
  }

  function centroid() {
    var x = 0; var y = 0; var n = 0;
    ptrs.forEach(function (p) { x += p.x; y += p.y; n++; });
    return { x: x / n, y: y / n, n: n };
  }

  function bind(state) {
    var canvas = state.canvas;
    state.box = null;

    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    var pinchD = 0;
    var pinchZ = 1;

    function fingerDist() {
      var pts = [];
      ptrs.forEach(function (p) { pts.push(p); });
      if (pts.length < 2) return 0;
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }

    canvas.addEventListener('pointerdown', function (e) {
      if (state.rotateHold) return;
      if (state.phase !== 'playing' && state.phase !== 'victory' && state.phase !== 'defeat') return;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointers */ }
      e.preventDefault();
      var p = canvasPos(canvas, e);
      ptrs.set(e.pointerId, {
        x: p.x, y: p.y, sx: p.x, sy: p.y,
        moved: false, button: e.button, type: e.pointerType, box: false
      });
      state.lastPointer = e.pointerType;
      if (ptrs.size >= 2) {
        state.box = null;
        pinchD = fingerDist();
        pinchZ = state.cam.zoom;
      }
    }, { passive: false });

    canvas.addEventListener('pointermove', function (e) {
      var rec = ptrs.get(e.pointerId);
      var p = canvasPos(canvas, e);
      state.hover = g.Render.screenToGrid(state, p.x, p.y);
      if (!rec) {
        if (state.placement && e.pointerType === 'mouse') updatePlacement(state, p.x, p.y);
        return;
      }
      var dx = p.x - rec.x;
      var dy = p.y - rec.y;
      if (Math.hypot(p.x - rec.sx, p.y - rec.sy) > 10) rec.moved = true;
      if (ptrs.size >= 2) {
        var c0 = centroid();
        rec.x = p.x; rec.y = p.y;
        var c1 = centroid();
        state.cam.x -= (c1.x - c0.x) / state.cam.zoom;
        state.cam.y -= (c1.y - c0.y) / state.cam.zoom;
        var dist = fingerDist();
        if (pinchD > 16 && dist > 16) {
          var before = g.Render.screenToWorld(state, c1.x, c1.y);
          state.cam.zoom = Math.max(0.45, Math.min(1.35, pinchZ * (dist / pinchD)));
          state.cam.userZoom = true;
          var after = g.Render.screenToWorld(state, c1.x, c1.y);
          state.cam.x += before.x - after.x;
          state.cam.y += before.y - after.y;
        }
        clampCam(state);
        state.box = null;
        return;
      }
      if (state.placement && rec.button === 0) {
        updatePlacement(state, p.x, p.y);
      } else if (rec.button === 1 || rec.button === 2 || (rec.type === 'touch' && !state.selectMode && !state.placement)) {
        state.cam.x -= dx / state.cam.zoom;
        state.cam.y -= dy / state.cam.zoom;
        clampCam(state);
      } else if (rec.button === 0 && rec.moved && (rec.type === 'mouse' || state.selectMode)) {
        rec.box = true;
        state.box = { x0: rec.sx, y0: rec.sy, x1: p.x, y1: p.y };
      } else if (state.placement && rec.type === 'mouse') {
        updatePlacement(state, p.x, p.y);
      }
      rec.x = p.x; rec.y = p.y;
    }, { passive: false });

    function endPtr(e) {
      var rec = ptrs.get(e.pointerId);
      ptrs.delete(e.pointerId);
      if (!rec) return;
      if (rec.box && state.box) {
        boxSelect(state, state.box.x0, state.box.y0, state.box.x1, state.box.y1);
        state.box = null;
        return;
      }
      state.box = null;
      if (!rec.moved) command(state, rec.button, rec.sx, rec.sy);
    }
    canvas.addEventListener('pointerup', endPtr);
    canvas.addEventListener('pointercancel', endPtr);

    canvas.addEventListener('wheel', function (e) {
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      var p = canvasPos(canvas, e);
      var before = g.Render.screenToWorld(state, p.x, p.y);
      var z = state.cam.zoom * (e.deltaY > 0 ? 0.9 : 1.1);
      state.cam.zoom = Math.max(0.45, Math.min(1.25, z));
      state.cam.userZoom = true;
      var after = g.Render.screenToWorld(state, p.x, p.y);
      state.cam.x += before.x - after.x;
      state.cam.y += before.y - after.y;
      clampCam(state);
    }, { passive: false });

    state.minimap.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      e.stopPropagation();
      jumpMinimap(state, e);
    });
    state.minimap.addEventListener('pointermove', function (e) {
      if (e.buttons) jumpMinimap(state, e);
    });

    window.addEventListener('keydown', function (e) {
      var step = 80 / state.cam.zoom;
      if (e.key === 'ArrowLeft' || e.key === 'a') state.cam.x -= step;
      else if (e.key === 'ArrowRight' || e.key === 'd') state.cam.x += step;
      else if (e.key === 'ArrowUp' || e.key === 'w') state.cam.y -= step;
      else if (e.key === 'ArrowDown' || e.key === 's') state.cam.y += step;
      else if (e.key === 'Escape') { state.placement = null; state.arm = null; }
      else return;
      clampCam(state);
    });

    state.inputApi = { setPlacement: setPlacement, clampCam: clampCam, focusOn: focusOn };
  }

  function jumpMinimap(state, e) {
    var r = state.minimap.getBoundingClientRect();
    var x = (e.clientX - r.left) * (state.minimap.width / r.width);
    var y = (e.clientY - r.top) * (state.minimap.height / r.height);
    var win = { x: 0, y: 0, w: 180, h: 180 };
    var u = (x - win.x) / win.w;
    var v = (y - win.y) / win.h;
    if (u < 0 || v < 0 || u > 1 || v > 1 || !state.terrain) return;
    var wx = u * state.terrain.width;
    var wy = v * state.terrain.height;
    state.cam.x = wx - state.view.w / state.cam.zoom * 0.5;
    state.cam.y = wy - state.view.h / state.cam.zoom * 0.5;
    clampCam(state);
  }

  g.Input = { bind: bind, clampCam: clampCam, focusOn: focusOn };
})(typeof globalThis !== 'undefined' ? globalThis : window);
