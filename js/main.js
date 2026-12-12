/* Boot, loop, and the hidden test hook window.__RUSH. */
(function () {
  'use strict';

  var q = new URLSearchParams(location.search);
  var OPTS = {
    seed: Number(q.get('seed')) || 20261212,
    autotest: q.get('autotest') || '',
    scenario: q.get('scenario') || '',
    speed: q.get('speed') ? Number(q.get('speed')) : (q.get('autotest') ? 16 : 1),
    showFps: q.get('fps') === '1',
    forceProc: q.get('art') === 'proc',
    showHelp: !q.get('autotest') && !q.get('scenario') && q.get('play') !== '1',
    fxShake: q.get('shake') !== '0'
  };

  var state = null;
  /* Default landscape zoom: v2 units (~80 px tall @1x) read at ~48 pt and the v1
     3x3 main hall stays under ~60% of a 390 pt screen. */
  var DEFAULT_ZOOM = 0.6;
  var RES_TIERS = [0, 1.0, 0.75, 0.6];
  var manifestRef = null;
  var fpsFrames = 0;
  var fpsLast = 0;
  var fpsSamples = [];
  var miniAt = 0;
  var loopLast = 0;

  function entityScale() {
    if (OPTS.forceProc || q.get('scale') === '1') return 1;
    if (q.get('scale') === '2') return 2;
    /* Effective world density = backing-store DPR (capped like resize()) x default zoom.
       Phones land below 1.15, so they get the @1x sheets; tablets/desktops get @2x. */
    var raw = window.devicePixelRatio || 1;
    var cap = Math.min(window.innerWidth, window.innerHeight) < 520 ? 1.5 : 2;
    var mem = navigator.deviceMemory || 8;
    if (mem <= 2) return 1;
    return Math.min(raw, cap) * DEFAULT_ZOOM > 1.15 ? 2 : 1;
  }

  function resize() {
    if (!state) return;
    var stage = document.getElementById('stage');
    var r = stage.getBoundingClientRect();
    var raw = window.devicePixelRatio || 1;
    var cap = Math.min(r.width, r.height) < 520 ? 1.5 : 2;
    var base = Math.max(1, Math.min(raw, cap));
    var tier = state.quality ? (state.quality.res || 0) : 0;
    /* governor render-resolution tiers: backing store shrinks, CSS upscales it */
    var dpr = state.forceDpr ? state.forceDpr : (tier === 0 ? base : Math.min(base, RES_TIERS[tier]));
    var canvas = state.canvas;
    canvas.style.width = r.width + 'px';
    canvas.style.height = r.height + 'px';
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    state.view.w = r.width;
    state.view.h = r.height;
    state.view.dpr = dpr;
    state.unitScale = 1;
    if (!state.cam.userZoom) state.cam.zoom = r.height >= r.width ? 0.72 : DEFAULT_ZOOM * Math.max(0.85, Math.min(1.15, r.height / 390));
    if (manifestRef && r.width > r.height) UI.layout(manifestRef.ui.hud_layout_landscape, r.width, r.height, Math.min(window.devicePixelRatio || 1, 3));
    Input.clampCam(state);
  }

  function snapshot() {
    if (!state) return { ready: false };
    var counts = {
      a: { worker: 0, melee: 0, ranged: 0, barracks: 0, house: 0, main: 0 },
      b: { worker: 0, melee: 0, ranged: 0, barracks: 0, house: 0, main: 0 }
    };
    var halls = { a: 0, b: 0 };
    state.ents.forEach(function (e) {
      if (e.dead || e.remove) return;
      if (counts[e.fac] && counts[e.fac][e.kind] != null) counts[e.fac][e.kind]++;
      if (e.kind === 'main') halls[e.fac] = Math.ceil(e.hp);
    });
    var ids = [];
    state.selected.forEach(function (id) { ids.push(id); });
    return {
      ready: true,
      phase: state.phase,
      paused: !!state.paused,
      rotateHold: !!state.rotateHold,
      quality: state.quality ? state.quality.level : 2,
      resTier: state.quality ? (state.quality.res || 0) : 0,
      fxShake: state.fxShake !== false,
      time: state.time,
      attacking: (function () {
        var n = 0;
        state.ents.forEach(function (e) {
          if (e.fac === 'a' && (e.kind === 'melee' || e.kind === 'ranged') && !e.dead && e.order &&
            (e.order.t === 'amove' || e.order.t === 'attack')) n++;
        });
        return n;
      })(),
      speed: state.speed,
      gold: state.players.a.gold,
      wood: state.players.a.wood,
      pop: state.players.a.pop,
      cap: state.players.a.cap,
      fps: state.fps,
      fpsAvg: state.fpsAvg,
      selected: ids,
      selectMode: state.selectMode,
      camera: { x: state.cam.x, y: state.cam.y, zoom: state.cam.zoom },
      halls: halls,
      counts: counts,
      stats: state.stats,
      particles: state.particlePool ? state.particlePool.reduce(function (n, p) { return n + (p.alive ? 1 : 0); }, 0) : 0,
      floaters: state.floaters.length,
      errors: state.errors.slice(),
      log: state.log.slice(-12),
      assetMode: state.artMode,
      fallbacks: state.artFallbacks.length,
      artReport: state.artReport ? { v2: state.artReport.v2.length, fallback: state.artReport.fallback.slice() } : null,
      lateArt: !!state.lateArt,
      vfxLive: state.vfx ? state.vfx.length : 0,
      unitScale: state.unitScale,
      dpr: state.view.dpr
    };
  }

  function screenOf(id) {
    var e = state.byId.get(id);
    if (!e) return null;
    var w = Sim.entWorld(state, e);
    var s = Render.worldToScreen(state, w.x, w.y);
    var r = state.canvas.getBoundingClientRect();
    return { x: s.x, y: s.y, clientX: r.left + s.x, clientY: r.top + s.y, id: id };
  }

  function clientOfTile(tx, ty) {
    var w = ISO.gridToWorld(tx + 0.5, ty + 0.5, state.origin);
    var s = Render.worldToScreen(state, w.x, w.y);
    var r = state.canvas.getBoundingClientRect();
    return { x: s.x, y: s.y, clientX: r.left + s.x, clientY: r.top + s.y, tx: tx, ty: ty };
  }

  function entities() {
    return state.ents.filter(function (e) { return !e.remove; }).map(function (e) {
      return {
        id: e.id, fac: e.fac, kind: e.kind, cls: e.cls,
        tx: e.tx, ty: e.ty, hp: e.hp, dead: !!e.dead,
        order: e.order ? e.order.t : null
      };
    });
  }

  /* Debug/test hooks exist only with ?debug=1|true (or the test params ?autotest / ?scenario / ?fps=1). */
  var DBG = (q.get('debug') || '').toLowerCase();
  var DEBUG = DBG === '1' || DBG === 'true' || !!OPTS.autotest || !!OPTS.scenario || OPTS.showFps;
  var HOOK = { ready: false, errors: [] };
  if (DEBUG) window.__RUSH = HOOK;
  Object.assign(HOOK, {
    ready: false,
    errors: [],
    snapshot: snapshot,
    screenOf: screenOf,
    clientOfTile: clientOfTile,
    entities: entities,
    unit: function (id) {
      var e = state && state.byId.get(id);
      if (!e) return null;
      return { tx: e.tx, ty: e.ty, order: e.order, path: e.path, moving: e.moving, swinging: e.swinging, anim: e.anim, cargo: e.cargoType, walk: Sim.walkable(state, Math.floor(e.tx), Math.floor(e.ty)) };
    },
    occRow: function (y, x0, x1) {
      var o = [];
      for (var x = x0; x <= x1; x++) o.push(Sim.walkable(state, x, y) ? '.' : '#');
      return o.join('');
    },
    setSpeed: function (n) { if (state) state.speed = Number(n) || 1; },
    focus: function (gx, gy, zoom) {
      if (!state) return;
      if (zoom) { state.cam.zoom = zoom; state.cam.userZoom = true; }
      Input.focusOn(state, gx, gy);
    },
    prof: function () { return state && state.prof ? state.prof : null; },
    resetProf: function () {
      if (state && state.prof) state.prof.sim = state.prof.draw = state.prof.ui = state.prof.frame = 0;
    }
  });

  window.addEventListener('error', function (e) {
    var msg = String(e.message || e);
    HOOK.errors.push(msg);
    if (state) state.errors.push(msg);
  });

  function tickFps(now) {
    if (!fpsLast) { fpsLast = now; return; }
    fpsFrames++;
    if (now - fpsLast >= 500) {
      var fps = fpsFrames * 1000 / (now - fpsLast);
      fpsFrames = 0;
      fpsLast = now;
      state.fps = fps;
      if (state.time > 0.4 || state.scenario) fpsSamples.push(fps);
      if (fpsSamples.length > 30) fpsSamples.shift();
      var sum = 0;
      for (var i = 0; i < fpsSamples.length; i++) sum += fpsSamples[i];
      state.fpsAvg = fpsSamples.length ? sum / fpsSamples.length : fps;
      var el = document.getElementById('fps');
      if (el && state.showFps) {
        var qn = state.quality ? state.quality.level : 2;
        el.textContent = state.fps.toFixed(0) + ' FPS · Q' + qn;
      }
    }
  }

  function applyRes() {
    resize();
    if (state && state.rebakeScaled) state.rebakeScaled(state);
  }

  function applyQuality(q) {
    if (q.level >= 2) {
      q.particleMul = 1; q.shadows = true; q.vignette = true; q.glow = true; q.smooth = 'medium';
    } else if (q.level === 1) {
      q.particleMul = 0.45; q.shadows = true; q.vignette = true; q.glow = false; q.smooth = 'low';
    } else {
      q.particleMul = 0.2; q.shadows = false; q.vignette = false; q.glow = false; q.smooth = 'low';
    }
  }

  /* Quality governor with hysteresis and a cooldown on upgrades.
     Downgrade when the EMA drops under 40. An upgrade needs the EMA above 55 for
     UP_HOLD seconds in a row, and at least upWait seconds since the last downgrade
     (60s at first). If an upgrade is undone by a downgrade within 30s, the wait
     doubles (max 300s). A failed resolution upgrade also locks that resolution
     tier and everything above it for the rest of the session. */
  var UP_HOLD = 10;
  function tuneQuality(real) {
    var q = state.quality;
    if (!q) return;
    q.warm = (q.warm || 0) + real;
    /* real is the uncapped frame delta: slow phones must be able to pull the level down */
    var inst = real > 0.0008 && real < 0.5 ? Math.min(120, 1 / real) : (q.fpsEma || 60);
    q.fpsEma = q.fpsEma == null ? inst : q.fpsEma * 0.9 + inst * 0.1;
    q.cool = Math.max(0, (q.cool || 0) - real);
    if (q.fpsEma > 55) q.good = (q.good || 0) + real; else q.good = 0;
    if (q.warm < 2.5 || q.cool > 0) return;
    function down() {
      if (q.lastUp != null && q.warm - q.lastUp < 30) {
        q.upWait = Math.min(300, (q.upWait || 60) * 2);
        if (q.lastUpKind === 'res') q.resLock = Math.max(q.resLock || 0, (q.res || 0));
        if (q.lastUpKind === 'level') q.levelLock = Math.min(q.levelLock == null ? 2 : q.levelLock, q.level);
      }
      q.lastUp = null;
      q.downAt = q.warm;
      q.cool = 2.4;
      q.good = 0;
    }
    if (q.fpsEma < 40) {
      if (q.level > 0) {
        q.level--;
        applyQuality(q);
        down();
      } else if ((q.res || 0) < RES_TIERS.length - 1) {
        q.res = (q.res || 0) + 1;
        applyRes();
        down();
        q.fpsEma = 45;
      }
      return;
    }
    if (q.fpsEma <= 55 || q.good < UP_HOLD) return;
    if (q.downAt != null && q.warm - q.downAt < (q.upWait || 60)) return;
    var res = q.res || 0;
    if (res > 0) {
      if (res - 1 < (q.resLock || 0)) return;
      q.res = res - 1;
      applyRes();
      q.fpsEma = 50;
      q.lastUpKind = 'res';
    } else if (q.level < 2) {
      if (q.level + 1 > (q.levelLock == null ? 2 : q.levelLock)) return;
      q.level++;
      applyQuality(q);
      q.lastUpKind = 'level';
    } else return;
    q.lastUp = q.warm;
    /* each upgrade restarts the 60s wait, so tiers are climbed one step at a time */
    q.downAt = q.warm;
    q.cool = 3.2;
    q.good = 0;
  }

  function isLandscape() {
    return window.innerWidth > window.innerHeight;
  }

  function syncOrient() {
    var landscape = isLandscape();
    var overlay = document.getElementById('rotate');
    if (overlay) overlay.hidden = landscape;
    document.body.classList.toggle('is-portrait', !landscape);
    document.body.classList.toggle('is-landscape', landscape);
    if (state) state.rotateHold = !landscape;
  }

  function tryLockLandscape() {
    function lock() {
      try {
        if (screen.orientation && typeof screen.orientation.lock === 'function') {
          var p = screen.orientation.lock('landscape');
          if (p && typeof p.catch === 'function') p.catch(function () {});
        }
      } catch (e) { /* unsupported */ }
    }
    try {
      if (document.fullscreenEnabled && !document.fullscreenElement && document.documentElement.requestFullscreen) {
        var fs = document.documentElement.requestFullscreen();
        if (fs && typeof fs.then === 'function') fs.then(lock, lock);
        else lock();
        return;
      }
    } catch (e) { /* ignore */ }
    lock();
  }

  function frame(now) {
    if (!loopLast) loopLast = now;
    var rawDt = (now - loopLast) / 1000;
    var real = Math.min(0.05, rawDt);
    loopLast = now;
    if (state.shake > 0) state.shake = Math.max(0, state.shake - real);
    tuneQuality(rawDt);
    var hold = state.rotateHold || state.paused;
    var tSim = performance.now();
    if (!hold && state.phase === 'playing') {
      var simDt = real * (state.speed || 1);
      var guard = 0;
      while (simDt > 0 && guard++ < 24) {
        var s = Math.min(0.05, simDt);
        try {
          Sim.step(state, s);
          AI.tick(state, s);
        } catch (err) {
          state.errors.push(String(err && err.stack || err));
          HOOK.errors.push(String(err && err.message || err));
          if (state.errors.length > 8) state.paused = true;
          break;
        }
        simDt -= s;
      }
    }
    var tDraw = performance.now();
    Render.draw(state);
    if (now - miniAt > 220) {
      Render.drawMinimap(state);
      miniAt = now;
    }
    var tUi = performance.now();
    UI.sync(state, real);
    if (state.prof) {
      var drawDt = tUi - tDraw;
      state.prof.sim = Math.max(state.prof.sim, tDraw - tSim);
      state.prof.draw = Math.max(state.prof.draw, drawDt);
      state.prof.ui = Math.max(state.prof.ui, performance.now() - tUi);
      state.prof.frame = Math.max(state.prof.frame, performance.now() - tSim);
      if (drawDt > 25) {
        if (!state.prof.slow) state.prof.slow = [];
        if (state.prof.slow.length < 12) state.prof.slow.push({ t: +state.time.toFixed(1), draw: +drawDt.toFixed(1), q: state.quality.level });
      }
    }
    tickFps(now);
    requestAnimationFrame(frame);
  }

  function wireChrome() {
    document.getElementById('btn-help').addEventListener('click', function () {
      document.getElementById('help').hidden = false;
      document.getElementById('help-go').textContent = '关闭';
    });
    document.getElementById('help-go').addEventListener('click', function () {
      document.getElementById('help').hidden = true;
      if (state) state.paused = false;
      var pause = document.getElementById('pause');
      if (pause) pause.hidden = true;
    });
    document.getElementById('btn-pause').addEventListener('click', function () {
      if (!state || state.phase !== 'playing') return;
      state.paused = !state.paused;
      document.getElementById('pause').hidden = !state.paused;
    });
    document.getElementById('btn-resume').addEventListener('click', function () {
      if (!state) return;
      state.paused = false;
      document.getElementById('pause').hidden = true;
    });
    var shakeBtn = document.getElementById('btn-shake');
    function paintShake() {
      if (!shakeBtn) return;
      var on = state ? state.fxShake !== false : OPTS.fxShake;
      shakeBtn.textContent = on ? '画面震动：开' : '画面震动：关';
    }
    if (shakeBtn) {
      shakeBtn.addEventListener('click', function () {
        if (!state) return;
        state.fxShake = state.fxShake === false;
        if (!state.fxShake) state.shake = 0;
        paintShake();
      });
    }
    paintShake();
    document.getElementById('end-restart').addEventListener('click', function () { location.reload(); });
    document.getElementById('fps').hidden = !OPTS.showFps;
  }

  function pickKeyart() {
    var img = document.getElementById('load-art');
    if (!img || OPTS.forceProc) return;
    var portrait = window.innerHeight >= window.innerWidth;
    if (!img.getAttribute('src')) img.src = 'assets/keyart/keyart_1920x1080.webp';
  }

  async function boot() {
    wireChrome();
    pickKeyart();
    window.addEventListener('resize', function () {
      syncOrient();
      pickKeyart();
      resize();
      if (state && state.focus && !state.cam.userZoom) Input.focusOn(state, state.focus.gx, state.focus.gy);
    });
    window.addEventListener('orientationchange', syncOrient);
    document.addEventListener('pointerdown', function once() {
      document.removeEventListener('pointerdown', once, true);
      tryLockLandscape();
    }, true);
    var fill = document.getElementById('load-fill');
    var label = document.getElementById('load-text');
    try {
      var res = await fetch('assets/manifest.json');
      var manifest = await res.json();
      manifestRef = manifest;
      label.textContent = '正在铺开海岸…';
      var pack = await Assets.load(manifest, {
        forceProc: OPTS.forceProc,
        entityScale: entityScale()
      }, function (p) {
        fill.style.width = Math.floor(p * 100) + '%';
        label.textContent = p < 1 ? '装载画卷 ' + Math.floor(p * 100) + '%' : '集结完毕';
      });
      state = Sim.create({
        seed: OPTS.seed,
        autotest: OPTS.autotest,
        scenario: OPTS.scenario,
        speed: OPTS.speed,
        fxShake: OPTS.fxShake,
        art: pack.art,
        artMode: pack.mode,
        artFallbacks: pack.fallbacks
      });
      state.artReport = pack.report;
      pack.late.then(function () { if (state) state.lateArt = true; });
      state.canvas = document.getElementById('game');
      state.minimap = document.getElementById('minimap');
      state.showFps = OPTS.showFps;
      state.shadow = Render.makeShadow();
      state.glowA = Render.makeGlow('130,220,210');
      state.glowB = Render.makeGlow('232,126,72');
      state.prof = { sim: 0, draw: 0, ui: 0, frame: 0 };
      Render.bakeTerrain(state);
      if (OPTS.scenario === 'economy') {
        for (var i = 0; i < 10 * 30; i++) { Sim.step(state, 1 / 30); AI.tick(state, 1 / 30); }
      }
      if (OPTS.scenario === 'skirmish') {
        for (var j = 0; j < 28; j++) Sim.step(state, 1 / 30);
      }
      syncOrient();
      resize();
      Input.bind(state);
      Input.focusOn(state, state.focus.gx, state.focus.gy);
      document.getElementById('loading').hidden = true;
      if (OPTS.showHelp) {
        state.paused = true;
        document.getElementById('help').hidden = false;
        document.getElementById('help-go').textContent = '开始游戏';
      }
      HOOK.ready = true;
      document.body.dataset.phase = 'playing';
      requestAnimationFrame(frame);
    } catch (err) {
      label.textContent = '无法开始：' + (err && err.message ? err.message : err);
      HOOK.errors.push(String(err && err.stack || err));
    }
  }

  syncOrient();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
