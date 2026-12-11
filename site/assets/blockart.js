/* SHRINCS block art: lays out a block's transactions exactly as the SHRINCSnet explorer
   (mempool v3.3.2, block page: resolution 86, orientation 'top', no flip, block order, colour by
   each transaction's own fee rate) so a coin's picture can be previewed before it is mined.
   Works in the browser (window.BlockArt) and in Node (module.exports). */
(function (root) {
  'use strict';

  var FEE_LEVELS = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 40, 50, 60, 70, 80, 90, 100, 125, 150, 175, 200,
    250, 300, 350, 400, 500, 600, 700, 800, 900, 1000, 1200, 1400, 1600, 1800, 2000];
  var FEE_COLORS = ['007d3d', '557d00', '5d7d01', '637d02', '6d7d04', '757d05', '7d7d06', '867d08', '8c7d09', '957d0b',
    '9b7d0c', 'a67d0e', 'aa7d0f', 'b27d10', 'bb7d11', 'bf7d12', 'bf7815', 'bf7319', 'be6c1e', 'be6820', 'bd6125',
    'bd5c28', 'bc552d', 'bc4f30', 'bc4a34', 'bb4339', 'bb3d3c', 'bb373f', 'ba3243', 'b92b48', 'b9254b', 'b8214d',
    'b71d4f', 'b61951', 'b41453', 'b30e55', 'b10857', 'b00259', 'ae005b'];

  function level(rate) {
    var i = FEE_LEVELS.findIndex(function (l) { return Math.max(0, rate) < l; }) - 1;
    if (i < 0) i = FEE_COLORS.length - 1; // findIndex -1 means above every level
    return Math.min(i, FEE_COLORS.length - 1);
  }
  function color(rate) { return '#' + FEE_COLORS[level(rate)]; }

  function Slot(l, r) { this.l = l; this.r = r; this.w = r - l; }
  Slot.prototype.intersects = function (s) { return !((s.r <= this.l) || (s.l >= this.r)); };
  Slot.prototype.subtract = function (s) {
    if (!this.intersects(s)) return [this];
    if (s.l > this.l && s.r < this.r) return [new Slot(this.l, s.l), new Slot(s.r, this.r)];
    if (s.l <= this.l && s.r >= this.r) return [];
    if (s.l <= this.l) return s.r === this.r ? [] : [new Slot(s.r, this.r)];
    return s.l === this.l ? [] : [new Slot(this.l, s.l)];
  };

  function Row(width) { this.slots = [new Slot(0, width)]; }
  Row.prototype.insert = function (x, w) {
    var n = new Slot(x, x + w);
    for (var i = 0; i < this.slots.length; i++) {
      if (n.intersects(this.slots[i])) {
        var diff = this.slots[i].subtract(n);
        this.slots.splice.apply(this.slots, [i, 1].concat(diff));
        i += diff.length - 1;
      }
    }
  };

  function Layout(width) { this.width = width; this.rows = [new Row(width)]; }
  Layout.prototype.findFit = function (left, right, row, start, size) {
    if ((row - start) >= size || row >= this.rows.length) return { x: left, y: start };
    var slots = this.rows[row].slots;
    for (var i = 0; i < slots.length; i++) {
      var l = Math.max(left, slots[i].l), r = Math.min(right, slots[i].r);
      if (r - l >= size) {
        var fit = this.findFit(l, r, row + 1, start, size);
        if (fit) return fit;
      }
    }
    return null;
  };
  Layout.prototype.insert = function (size) {
    var fit = null;
    for (var y = 0; y < this.rows.length && !fit; y++) fit = this.findFit(0, this.width, y, y, size);
    if (!fit) fit = { x: 0, y: this.rows.length };
    for (var yy = fit.y; yy < fit.y + size; yy++) {
      if (yy >= this.rows.length) this.rows.push(new Row(this.width));
      this.rows[yy].insert(fit.x, size);
    }
    return { x: fit.x, y: fit.y, s: size };
  };

  /* txs: [{vsize, fee | rate}] in block order (coinbase first).
     Returns {grid, squares:[{x, y, s, color, rate}]} with y counted from the bottom, in grid units. */
  function layout(txs, opts) {
    opts = opts || {};
    var grid = opts.resolution || 86;
    var blockVSize = opts.blockVSize || 1000000;
    var vbytesPerUnit = blockVSize / Math.pow(grid / 1.02, 2);
    var L = new Layout(grid);
    var out = [];
    txs.forEach(function (tx) {
      var scale = Math.max(1, Math.round(Math.sqrt(1.1 * tx.vsize / vbytesPerUnit)));
      var size = Math.min(grid, Math.max(1, scale));
      var p = L.insert(size);
      // the explorer colours by the single transaction's own fee rate (utils.ts defaultColorFunction), never the package rate
      var rate = (tx.fee != null && tx.vsize) ? tx.fee / tx.vsize : (tx.rate || 0);
      out.push({ x: p.x, y: p.y, s: size, rate: rate, color: color(rate) });
    });
    return { grid: grid, squares: out };
  }

  function tileSize(vsize, opts) {
    opts = opts || {};
    var grid = opts.resolution || 86;
    var vbytesPerUnit = (opts.blockVSize || 1000000) / Math.pow(grid / 1.02, 2);
    return Math.max(1, Math.round(Math.sqrt(1.1 * vsize / vbytesPerUnit)));
  }

  /* Draws a layout on a canvas the way the explorer does: square cells with a padding of
     floor(cell/5) units' worth of pixels, y from the bottom. */
  function draw(canvas, lay, bg) {
    var ctx = canvas.getContext('2d');
    var W = canvas.width, H = canvas.height;
    var g = W / lay.grid;
    var pad = Math.max(1, Math.floor(g / 5));
    ctx.fillStyle = bg || '#11131f';
    ctx.fillRect(0, 0, W, H);
    lay.squares.forEach(function (q) {
      var size = q.s * g - pad * 2;
      var x = q.x * g + pad;
      var y = H - (q.y + q.s) * g + pad;
      ctx.fillStyle = q.color;
      ctx.fillRect(x, y, size, size);
    });
  }

  var api = { FEE_LEVELS: FEE_LEVELS, FEE_COLORS: FEE_COLORS, level: level, color: color, layout: layout, tileSize: tileSize, draw: draw };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BlockArt = api;
})(typeof window !== 'undefined' ? window : this);
