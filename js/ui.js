/* DOM command card. Rebuilt only when the selection signature changes. */
(function (g) {
  'use strict';

  var NAMES = {
    worker: '劳工', melee: '戟卫', ranged: '弓手',
    main: '主城', barracks: '兵营', house: '民居',
    tree: '林木', mine: '金矿', stump: '树桩',
    a: '潮汐城邦', b: '炉岩氏族'
  };

  var sig = '';

  function costText(kind) {
    var c = g.Sim.COST[kind];
    if (!c) return '';
    var s = c.g + '金';
    if (c.w) s += ' ' + c.w + '木';
    return s;
  }

  function orderText(u) {
    if (!u.order) return '待命';
    if (u.order.t === 'gather') return u.order.res === 'gold' ? '采集金矿' : '采集林木';
    if (u.order.t === 'build') return '建造中';
    if (u.order.t === 'attack') return '攻击';
    if (u.order.t === 'amove') return '进攻';
    if (u.order.t === 'patrol') return '巡逻';
    if (u.order.t === 'move') return '移动';
    return '';
  }

  var ICON = {
    'train.worker': 'unit_a_worker', 'train.melee': 'unit_a_melee', 'train.ranged': 'unit_a_ranged',
    'build.house': 'building_a_house', 'build.barracks': 'building_a_barracks', 'build.main': 'building_a_main',
    gather: 'cmd_gather', stop: 'cmd_stop', attack: 'cmd_attack', patrol: 'cmd_patrol',
    selectmode: 'cmd_move', confirm: 'cmd_build', cancel: 'cmd_stop'
  };
  var TIPS = {
    'train.worker': ['劳工', '采集金矿与林木，建造建筑。'],
    'train.melee': ['戟卫', '近战步兵，血厚，适合顶在前排。'],
    'train.ranged': ['弓手', '远程射手，站在戟卫身后输出。'],
    'build.house': ['民居', '提高人口上限 8。'],
    'build.barracks': ['兵营', '训练戟卫与弓手。'],
    'build.main': ['主城', '新的资源回收点，人口 +12。'],
    gather: ['采集', '让劳工去最近的金矿或林木。'],
    stop: ['停止', '取消当前命令。'],
    attack: ['攻击', '点敌人集火，点地面进攻推进，途中遇敌会自动交战。'],
    patrol: ['巡逻', '在两点之间往返，顺路交战。'],
    selectmode: ['框选', '打开后单指拖动拉框多选，双指仍可平移。'],
    confirm: ['确认', '在绿色位置放下建筑。'],
    cancel: ['取消', '放弃放置。']
  };
  var tipT = 0;
  var LAYOUT = null;

  function btn(label, sub, act, extra) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'cmd';
    b.dataset.act = act;
    if (extra) Object.keys(extra).forEach(function (k) { b.dataset[k] = extra[k]; });
    var key = extra && extra.kind ? act + '.' + extra.kind : act;
    b.dataset.tip = key;
    var ic = ICON[key];
    if (ic) {
      var img = document.createElement('img');
      img.alt = '';
      img.src = 'assets/ui/icons/' + ic + '_64.webp';
      b.appendChild(img);
    }
    var strong = document.createElement('b');
    strong.textContent = label;
    b.appendChild(strong);
    if (!sub) b.classList.add('nosub');
    if (sub) {
      var small = document.createElement('small');
      small.textContent = sub;
      b.appendChild(small);
    }
    return b;
  }

  function rebuild(state) {
    var box = document.getElementById('cmds');
    box.textContent = '';
    var units = g.Sim.selectedUnits(state);
    var buildings = [];
    state.selected.forEach(function (id) {
      var e = state.byId.get(id);
      if (e && e.cls === 'building' && !e.dead) buildings.push(e);
    });
    var workers = units.filter(function (u) { return u.kind === 'worker'; });
    var military = units.filter(function (u) { return u.kind !== 'worker'; });

    function add(node) { box.appendChild(node); }

    if (state.placement) {
      add(btn('确认', '放下建筑', 'confirm'));
      add(btn('取消', '', 'cancel'));
      add(btn(state.selectMode ? '框选中' : '框选', '', 'selectmode'));
      var confirm = box.querySelector('[data-act="confirm"]');
      if (confirm) confirm.id = 'btn-confirm';
    } else if (buildings.length === 1 && units.length === 0) {
      var bld = buildings[0];
      if (bld.kind === 'main' && !bld.constructing) {
        add(btn('劳工', costText('worker'), 'train', { kind: 'worker', g: 50, w: 0, pop: 1 }));
      }
      if (bld.kind === 'barracks' && !bld.constructing) {
        add(btn('戟卫', costText('melee'), 'train', { kind: 'melee', g: 85, w: 15, pop: 1 }));
        add(btn('弓手', costText('ranged'), 'train', { kind: 'ranged', g: 70, w: 30, pop: 1 }));
      }
      add(btn('停止', '', 'stop'));
      add(btn(state.selectMode ? '框选中' : '框选', '', 'selectmode'));
    } else if (workers.length && !military.length) {
      add(btn('民居', costText('house'), 'build', { kind: 'house', g: 80, w: 40 }));
      add(btn('兵营', costText('barracks'), 'build', { kind: 'barracks', g: 150, w: 80 }));
      add(btn('主城', costText('main'), 'build', { kind: 'main', g: 400, w: 220 }));
      add(btn('采集', '', 'gather'));
      add(btn('停止', '', 'stop'));
      add(btn(state.selectMode ? '框选中' : '框选', '', 'selectmode'));
    } else if (military.length) {
      add(btn('攻击', state.arm === 'attack' ? '请点地面' : '', 'attack'));
      add(btn('巡逻', '', 'patrol'));
      add(btn('停止', '', 'stop'));
      add(btn(state.selectMode ? '框选中' : '框选', '', 'selectmode'));
      if (workers.length) add(btn('采集', '', 'gather'));
    } else {
      add(btn(state.selectMode ? '框选中' : '框选', '多选', 'selectmode'));
    }
    var selBtn = box.querySelector('[data-act="selectmode"]');
    if (selBtn) {
      selBtn.id = 'btn-select';
      if (state.selectMode) selBtn.classList.add('on');
    }
    var cells = LAYOUT ? LAYOUT.cells : [];
    box.querySelectorAll('.cmd').forEach(function (el, i) {
      var c = cells[i];
      if (c) {
        el.style.left = c[0] + 'px'; el.style.top = c[1] + 'px';
        el.style.width = c[2] + 'px'; el.style.height = c[3] + 'px';
      } else el.hidden = true;
      el.addEventListener('click', function () { showTip(el.dataset.tip); onCmd(state, el); });
    });
  }

  function onCmd(state, el) {
    var act = el.dataset.act;
    var kind = el.dataset.kind;
    if (act === 'selectmode') {
      state.selectMode = !state.selectMode;
      return;
    }
    if (act === 'stop') {
      g.Sim.orderStop(state, g.Sim.selectedUnits(state));
      state.placement = null;
      state.arm = null;
      return;
    }
    if (act === 'cancel') { state.placement = null; state.arm = null; return; }
    if (act === 'confirm') { g.Sim.confirmPlace(state); return; }
    if (act === 'build') {
      if (state.inputApi) state.inputApi.setPlacement(state, kind);
      return;
    }
    if (act === 'train') {
      var bld = null;
      state.selected.forEach(function (id) {
        var e = state.byId.get(id);
        if (e && e.cls === 'building') bld = e;
      });
      var res = g.Sim.train(state, bld, kind);
      if (res && !res.ok) g.Sim.notify(state, res.reason);
      return;
    }
    if (act === 'gather') {
      g.Sim.orderGatherSmart(state, g.Sim.selectedUnits(state));
      return;
    }
    if (act === 'attack') {
      state.arm = 'attack';
      g.Sim.notify(state, '点敌人，或点地面进攻');
      return;
    }
    if (act === 'patrol') {
      state.arm = 'patrol';
      g.Sim.notify(state, '点一个地点开始巡逻');
    }
  }

  function selectionLine(state) {
    var units = g.Sim.selectedUnits(state);
    var buildings = [];
    state.selected.forEach(function (id) {
      var e = state.byId.get(id);
      if (e && !e.dead && e.cls === 'building') buildings.push(e);
    });
    if (state.placement) return '拖动放置' + NAMES[state.placement.kind] + (state.placement.valid ? '（可以建造）' : '（不能建造）');
    if (buildings.length === 1 && !units.length) {
      var b = buildings[0];
      var extra = b.constructing ? ' 建造 ' + Math.floor(b.progress * 100) + '%' : ' ' + Math.ceil(b.hp) + '/' + b.maxHp;
      if (b.queue && b.queue.length) extra += ' 队列' + b.queue.length;
      return NAMES[b.kind] + extra;
    }
    if (units.length === 1) return NAMES[units[0].kind] + ' · ' + orderText(units[0]) + ' ' + Math.ceil(units[0].hp) + '/' + units[0].maxHp;
    if (units.length > 1) return '已选 ' + units.length;
    return '点选劳工、建筑或部队';
  }

  function signature(state) {
    var ids = [];
    state.selected.forEach(function (id) { ids.push(id); });
    ids.sort(function (a, b) { return a - b; });
    return ids.join(',') + '|' + (state.arm || '') + '|' + (state.placement ? state.placement.kind : '') +
      '|' + (state.selectMode ? 1 : 0) + '|' + state.phase;
  }

  function sync(state, realDt) {
    var gold = document.getElementById('n-gold');
    var wood = document.getElementById('n-wood');
    var pop = document.getElementById('n-pop');
    var ply = state.players.a;
    if (gold) gold.textContent = String(ply.gold | 0);
    if (wood) wood.textContent = String(ply.wood | 0);
    if (pop) {
      pop.textContent = ply.pop + '/' + ply.cap;
      pop.style.color = ply.pop >= ply.cap ? '#e07070' : '';
    }
    var next = signature(state);
    if (next !== sig) {
      sig = next;
      rebuild(state);
    }
    document.querySelectorAll('#cmds .cmd').forEach(function (el) {
      var needG = +el.dataset.g || 0;
      var needW = +el.dataset.w || 0;
      var needP = +el.dataset.pop || 0;
      var lack = ply.gold < needG || ply.wood < needW || (needP && ply.reserved + needP > ply.cap && el.dataset.act === 'train');
      if (el.dataset.act === 'confirm') el.disabled = !(state.placement && state.placement.valid);
      else if (needG || needW || needP) el.disabled = lack;
    });
    var line = document.getElementById('sel-line');
    if (line) line.textContent = selectionLine(state);
    var toast = document.getElementById('toast');
    if (toast) {
      if (state.toast.t > 0) {
        toast.hidden = false;
        toast.textContent = state.toast.msg;
        state.toast.t -= realDt;
      } else toast.hidden = true;
    }
    var end = document.getElementById('end');
    if (end) {
      var show = state.phase === 'victory' || state.phase === 'defeat';
      end.hidden = !show;
      if (show) {
        document.getElementById('end-title').textContent = state.phase === 'victory' ? '胜利' : '战败';
        document.getElementById('end-sub').textContent = state.phase === 'victory'
          ? '炉岩氏族的主城已经倒下。潮汐城邦守住了海岸。'
          : '潮汐城邦的主城被摧毁了。炉火吞没了灯塔。';
        document.body.dataset.phase = state.phase;
      } else if (document.body.dataset.phase !== 'playing') {
        document.body.dataset.phase = 'playing';
      }
    }
  }

  function resetSig() { sig = ''; }

  function showTip(key) {
    var t = TIPS[key];
    var el = document.getElementById('tooltip');
    if (!t || !el) return;
    document.getElementById('tip-title').textContent = t[0];
    document.getElementById('tip-body').textContent = t[1];
    el.hidden = false;
    tipT = 2.2;
  }

  /* Place the HUD from manifest.ui.hud_layout_landscape (844x390 logical). The
     scale s fits the base screen; the spare width/height goes between left-,
     centre- and right-anchored groups so every element keeps its edge. */
  function layout(spec, vw, vh, dpr) {
    if (!spec) return;
    var base = spec.screen;
    var s = Math.min(vw / base[0], vh / base[1]);
    var W = vw / s;
    var Hh = vh / s;
    var ex = W - base[0];
    var ey = Hh - base[1];
    function place(id, r, ax, ay) {
      var el = document.getElementById(id);
      if (!el) return null;
      var x = r[0] + ex * ax;
      var y = r[1] + ey * ay;
      el.style.left = (x * s) + 'px';
      el.style.top = (y * s) + 'px';
      el.style.width = (r[2] * s) + 'px';
      el.style.height = (r[3] * s) + 'px';
      return el;
    }
    var hud = document.getElementById('hud');
    hud.style.setProperty('--s', s.toFixed(4));
    var k = s * dpr > 2.2 ? 3 : s * dpr > 1.2 ? 2 : 1;
    var root = document.documentElement.style;
    var sfx = '@' + k + 'x.webp")';
    root.setProperty('--btn', 'url("assets/ui/button_normal' + sfx);
    root.setProperty('--btn-pressed', 'url("assets/ui/button_pressed' + sfx);
    root.setProperty('--btn-disabled', 'url("assets/ui/button_disabled' + sfx);
    root.setProperty('--btn-slice', String(16 * k));
    root.setProperty('--round', 'url("assets/ui/button_round_normal' + sfx);
    root.setProperty('--round-pressed', 'url("assets/ui/button_round_pressed' + sfx);
    root.setProperty('--round-slice', String(19 * k));
    root.setProperty('--panel', 'url("assets/ui/panel_normal' + sfx);
    root.setProperty('--panel-slice', String(18 * k));
    place('resbar', spec.resource_bar, 0, 0);
    place('btn-pause', spec.pause_button, 1, 0);
    place('btn-help', spec.menu_button, 1, 0);
    var mm = spec.minimap_window;
    var frame = spec.minimap;
    place('minimap-wrap', [frame[0], frame[1], frame[2], frame[3]], 0, 1);
    place('info', spec.info_panel, 0.5, 1);
    var grid = spec.command_grid;
    place('cmds', grid, 1, 1);
    place('tooltip', spec.tooltip, 1, 1);
    LAYOUT = {
      s: s,
      cells: spec.command_cells.map(function (c) { return [(c[0] - grid[0]) * s, (c[1] - grid[1]) * s, c[2] * s, c[3] * s]; }),
      minimapInset: (mm[0] - frame[0]) * s
    };
    resetSig();
  }

  function syncInfo(state, realDt) {
    var img = document.getElementById('portrait');
    var fill = document.getElementById('info-hp-fill');
    var sub = document.getElementById('info-sub');
    var first = null;
    var count = 0;
    state.selected.forEach(function (id) {
      var e = state.byId.get(id);
      if (e && !e.dead && !e.remove) { count++; if (!first || (first.cls !== 'unit' && e.cls === 'unit')) first = e; }
    });
    var src = '';
    if (first && (first.cls === 'unit' || first.cls === 'building')) src = 'assets/ui/icons/' + first.cls + '_' + first.fac + '_' + first.kind + '_128.webp';
    if (img && img.dataset.src !== src) { img.dataset.src = src; img.hidden = !src; if (src) img.src = src; }
    if (fill) fill.style.width = first && first.maxHp ? Math.max(0, Math.min(100, first.hp / first.maxHp * 100)) + '%' : '0%';
    if (sub) {
      var txt = '';
      if (first && first.cls === 'unit') txt = (first.fac === 'a' ? NAMES.a : NAMES.b) + (count > 1 ? ' · 共 ' + count + ' 个单位' : ' · 攻击 ' + first.dmg);
      else if (first && first.kind === 'mine') txt = '剩余黄金 ' + Math.max(0, Math.floor(first.amount));
      else if (first && first.cls === 'building') txt = first.fac === 'a' ? NAMES.a : NAMES.b;
      sub.textContent = txt;
    }
    if (tipT > 0) {
      tipT -= realDt;
      if (tipT <= 0) document.getElementById('tooltip').hidden = true;
    }
  }

  g.UI = { sync: function (state, dt) { sync(state, dt); syncInfo(state, dt); }, resetSig: resetSig, layout: layout, NAMES: NAMES };
})(typeof globalThis !== 'undefined' ? globalThis : window);
