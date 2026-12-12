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

  function btn(label, sub, act, extra) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'cmd';
    b.dataset.act = act;
    if (extra) Object.keys(extra).forEach(function (k) { b.dataset[k] = extra[k]; });
    var strong = document.createElement('b');
    strong.textContent = label;
    b.appendChild(strong);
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
    box.querySelectorAll('.cmd').forEach(function (el) {
      el.addEventListener('click', function () { onCmd(state, el); });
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

  g.UI = { sync: sync, resetSig: resetSig, NAMES: NAMES };
})(typeof globalThis !== 'undefined' ? globalThis : window);
