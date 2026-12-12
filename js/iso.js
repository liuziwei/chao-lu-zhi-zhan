/* 2:1 isometric helpers. Grid point (gx, gy) maps to the tile-corner vertex:
   sx = (gx - gy) * 64, sy = (gx + gy) * 32, then plus the world origin.
   Tile art is anchored at the tile center, which is grid point (tx+0.5, ty+0.5). */
(function (g) {
  'use strict';
  var HW = 64;
  var HH = 32;

  function gridToWorld(gx, gy, origin) {
    return {
      x: (gx - gy) * HW + origin.x,
      y: (gx + gy) * HH + origin.y
    };
  }

  function worldToGrid(wx, wy, origin) {
    var x = wx - origin.x;
    var y = wy - origin.y;
    var a = y / HH;
    var b = x / HW;
    return { gx: (a + b) / 2, gy: (a - b) / 2 };
  }

  /* Screen-space facing. atan2(dy, dx), y down.
     Octant 0=E … then row index in the sheet: S SE E NE N NW W SW. */
  var ROW_FOR_OCT = { 0: 2, 1: 1, 2: 0, 3: 7, 4: 6, 5: 5, 6: 4, 7: 3 };

  function dirFromGrid(dgx, dgy) {
    var dx = dgx - dgy;
    var dy = (dgx + dgy) * 0.5;
    if (dx * dx + dy * dy < 1e-8) return null;
    var oct = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
    oct = ((oct % 8) + 8) % 8;
    return ROW_FOR_OCT[oct];
  }

  g.ISO = {
    HW: HW,
    HH: HH,
    TW: 128,
    TH: 64,
    gridToWorld: gridToWorld,
    worldToGrid: worldToGrid,
    dirFromGrid: dirFromGrid
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
