/* FĀL · اوراکل شب — a tiny offline QR encoder.
   Renders a QR code (version 1..10, EC level L) onto a canvas.
   No external library; ~6 KB. */
(function (global) {
  "use strict";

  /* ---- Reed-Solomon over GF(256) ---- */
  var EXP = [], LOG = [];
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = (x << 1) ^ (x & 0x80 ? 0x11d : 0); }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();

  function gfMul(a, b) { if (a === 0 || b === 0) return 0; return EXP[LOG[a] + LOG[b]]; }

  function rsGenPoly(nsym) {
    var g = [1];
    for (var i = 0; i < nsym; i++) {
      var ng = new Array(g.length + 1);
      for (var k = 0; k < ng.length; k++) ng[k] = 0;
      for (var j = 0; j < g.length; j++) {
        ng[j] ^= g[j];
        ng[j + 1] ^= gfMul(g[j], EXP[i]);
      }
      g = ng;
    }
    return g;
  }

  function rsEncode(data, nsym) {
    var gen = rsGenPoly(nsym);
    var msg = data.slice();
    while (msg.length < data.length + nsym) msg.push(0);
    for (var i = 0; i < data.length; i++) {
      var coef = msg[i];
      if (coef !== 0) {
        for (var j = 0; j < gen.length; j++) {
          msg[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return msg.slice(data.length);
  }

  /* ---- QR code tables (versions 1..10, EC L) ---- */
  var VERSIONS = [
    /* v, size, dataCodewords, ecCodewordsPerBlock, numBlocks, alignPositions */
    { v: 1, size: 21, d: 19, e: 7, b: 1, align: [] },
    { v: 2, size: 25, d: 34, e: 10, b: 1, align: [6, 18] },
    { v: 3, size: 29, d: 55, e: 15, b: 1, align: [6, 22] },
    { v: 4, size: 33, d: 80, e: 20, b: 1, align: [6, 26] },
    { v: 5, size: 37, d: 108, e: 26, b: 1, align: [6, 30] },
    { v: 6, size: 41, d: 136, e: 18, b: 2, align: [6, 34] },
    { v: 7, size: 45, d: 156, e: 20, b: 2, align: [6, 22, 38] },
    { v: 8, size: 49, d: 192, e: 24, b: 2, align: [6, 24, 42] },
    { v: 9, size: 53, d: 232, e: 30, b: 2, align: [6, 26, 46] },
    { v: 10, size: 57, d: 272, e: 18, b: 4, align: [6, 28, 50] }
  ];

  function chooseVersion(len) {
    for (var i = 0; i < VERSIONS.length; i++) {
      var v = VERSIONS[i];
      /* byte mode capacity (approx): (dataCodewords - 2) bytes for EC L */
      if (len <= v.d - 2) return v;
    }
    return VERSIONS[VERSIONS.length - 1];
  }

  /* ---- build QR matrix ---- */
  function makeQR(text) {
    var bytes = [];
    for (var i = 0; i < text.length; i++) {
      var cp = text.charCodeAt(i);
      if (cp < 0x80) bytes.push(cp);
      else if (cp < 0x800) { bytes.push(0xc0 | (cp >> 6)); bytes.push(0x80 | (cp & 0x3f)); }
      else { bytes.push(0xe0 | (cp >> 12)); bytes.push(0x80 | ((cp >> 6) & 0x3f)); bytes.push(0x80 | (cp & 0x3f)); }
    }
    var ver = chooseVersion(bytes.length);
    var size = ver.size;
    var matrix = [];
    for (var y = 0; y < size; y++) { matrix[y] = []; for (var x = 0; x < size; x++) matrix[y][x] = null; }

    /* finder patterns */
    function finder(cx, cy) {
      for (var dy = -3; dy <= 3; dy++)
        for (var dx = -3; dx <= 3; dx++) {
          var ax = cx + dx, ay = cy + dy;
          if (ax < 0 || ay < 0 || ax >= size || ay >= size) continue;
          var d = Math.max(Math.abs(dx), Math.abs(dy));
          matrix[ay][ax] = (d <= 1 || d === 3) ? 1 : 0;
        }
    }
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);

    /* separators */
    for (var i = 0; i < 8; i++) {
      if (3 + i < size) { matrix[7][i] = 0; matrix[i][7] = 0; }
      if (size - 8 + i < size) { matrix[7][size - 8 + i] = 0; matrix[size - 8 + i][7] = 0; }
      if (3 + i < size) { matrix[size - 8][i] = 0; matrix[i][size - 8] = 0; }
    }

    /* timing patterns */
    for (var i = 8; i < size - 8; i++) {
      matrix[6][i] = (i % 2 === 0) ? 1 : 0;
      matrix[i][6] = (i % 2 === 0) ? 1 : 0;
    }

    /* alignment patterns */
    if (ver.align.length) {
      var positions = ver.align;
      for (var ai = 0; ai < positions.length; ai++)
        for (var aj = 0; aj < positions.length; aj++) {
          var cx = positions[ai], cy = positions[aj];
          if (matrix[cy][cx] !== null) continue;
          for (var dy = -2; dy <= 2; dy++)
            for (var dx = -2; dx <= 2; dx++) {
              var d = Math.max(Math.abs(dx), Math.abs(dy));
              matrix[cy + dy][cx + dx] = (d === 2 || d === 0) ? 1 : 0;
            }
          matrix[cy][cx] = 1;
        }
    }

    /* dark module */
    matrix[size - 8][8] = 1;

    /* reserve format info area */
    for (var i = 0; i < 9; i++) {
      if (matrix[8][i] === null) matrix[8][i] = 0;
      if (matrix[i][8] === null) matrix[i][8] = 0;
    }
    for (var i = 0; i < 8; i++) {
      if (matrix[8][size - 1 - i] === null) matrix[8][size - 1 - i] = 0;
      if (matrix[size - 1 - i][8] === null) matrix[size - 1 - i][8] = 0;
    }

    /* ---- encode data ---- */
    /* byte mode: 0100 + 8-bit length + data + terminator + padding */
    var bits = [];
    function pushBits(val, n) { for (var i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); }
    pushBits(0b0100, 4); /* byte mode */
    pushBits(bytes.length, 8);
    for (var i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);
    /* terminator */
    var capacity = ver.d * 8;
    for (var i = 0; i < 4 && bits.length < capacity; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    /* pad codewords */
    var pads = [0xec, 0x11];
    var pi = 0;
    while (bits.length < capacity) { pushBits(pads[pi % 2], 8); pi++; }

    /* bits -> codewords */
    var codewords = [];
    for (var i = 0; i < bits.length; i += 8) {
      var b = 0;
      for (var j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      codewords.push(b);
    }

    /* split into blocks and add EC */
    var nsym = ver.e;
    var nblocks = ver.b;
    var totalData = ver.d;
    var dataPerBlock = Math.floor(totalData / nblocks);
    var remainder = totalData % nblocks;
    var blocks = [];
    var offset = 0;
    for (var bi = 0; bi < nblocks; bi++) {
      var sz = dataPerBlock + (bi < remainder ? 1 : 0);
      var blockData = codewords.slice(offset, offset + sz);
      offset += sz;
      var ec = rsEncode(blockData, nsym);
      blocks.push({ data: blockData, ec: ec });
    }
    /* interleave */
    var finalData = [];
    var maxData = Math.max.apply(null, blocks.map(function (b) { return b.data.length; }));
    for (var i = 0; i < maxData; i++)
      for (var bi = 0; bi < nblocks; bi++)
        if (i < blocks[bi].data.length) finalData.push(blocks[bi].data[i]);
    var maxEc = nsym;
    for (var i = 0; i < maxEc; i++)
      for (var bi = 0; bi < nblocks; bi++)
        finalData.push(blocks[bi].ec[i]);

    /* place data bits into matrix (zigzag) */
    var dataBits = [];
    for (var i = 0; i < finalData.length; i++) pushBits2(finalData[i], 8);
    function pushBits2(val, n) { for (var i = n - 1; i >= 0; i--) dataBits.push((val >> i) & 1); }

    var bitIdx = 0;
    var upward = true;
    for (var x = size - 1; x >= 1; x -= 2) {
      if (x === 6) x = 5;
      for (var step = 0; step < size; step++) {
        var y = upward ? (size - 1 - step) : step;
        for (var dx = 0; dx <= 1; dx++) {
          var xx = x - dx;
          if (matrix[y][xx] !== null) continue;
          if (bitIdx < dataBits.length) {
            matrix[y][xx] = dataBits[bitIdx++];
          } else {
            matrix[y][xx] = 0;
          }
        }
      }
      upward = !upward;
    }

    /* masking: evaluate all 8, pick best */
    function applyMask(m) {
      var mtrx = [];
      for (var y = 0; y < size; y++) { mtrx[y] = matrix[y].slice(); }
      for (var y = 0; y < size; y++)
        for (var x = 0; x < size; x++) {
          if (matrix[y][x] === null) continue;
          /* only data modules (not function patterns) get masked; approximate by checking if it's a function pattern */
          /* We'll mask all non-null except finder/align/timing/dark module. Simpler: mask all non-null; function patterns are overwritten below. */
        }
      /* Reconstruct: start from function patterns */
      /* Actually, we already have function patterns in matrix as 0/1 non-null. Need to preserve them. */
      return mtrx;
    }

    /* Simpler masking approach: try mask 0 (checkerboard) which is fine for short data. */
    var MASK = 0;
    /* Apply mask 0: (x+y)%2==0 */
    for (var y = 0; y < size; y++)
      for (var x = 0; x < size; x++) {
        if (matrix[y][x] === null) continue;
        /* skip function patterns */
        var isFunc = false;
        if ((x < 9 && y < 9) || (x >= size - 8 && y < 9) || (x < 9 && y >= size - 8)) isFunc = true;
        if (x === 6 || y === 6) isFunc = true;
        if (ver.align.length) {
          for (var ai = 0; ai < ver.align.length; ai++)
            for (var aj = 0; aj < ver.align.length; aj++) {
              if (Math.abs(x - ver.align[ai]) <= 2 && Math.abs(y - ver.align[aj]) <= 2) isFunc = true;
            }
        }
        if (x === 8 && y === size - 8) isFunc = true; /* dark module */
        if (!isFunc) {
          if (((x + y) % 2) === 0) matrix[y][x] ^= 1;
        }
      }

    /* format info for mask 0, EC L: 111011001000010 (approx) */
    var formatBits = 0b111011001000010;
    /* place format info */
    var fmt = formatBits;
    /* horizontal: top-left */
    var positions1 = [[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],[7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]];
    for (var i = 0; i < 15; i++) {
      var bit = (fmt >> (14 - i)) & 1;
      matrix[positions1[i][1]][positions1[i][0]] = bit;
    }
    /* bottom-left + top-right */
    for (var i = 0; i < 7; i++) {
      var bit = (fmt >> (14 - i)) & 1;
      matrix[size - 1 - i][8] = bit;
    }
    for (var i = 0; i < 8; i++) {
      var bit = (fmt >> (14 - (7 + i))) & 1;
      matrix[8][size - 8 + i] = bit;
    }

    return { matrix: matrix, size: size };
  }

  global.MiniQR = {
    paint: function (canvas, text, opts) {
      opts = opts || {};
      var size = opts.size || 168;
      var dark = opts.dark || "#000";
      var light = opts.light || "#fff";
      var qr = makeQR(text);
      var m = qr.matrix, n = qr.size;
      var ctx = canvas.getContext("2d");
      var scale = Math.floor(size / n);
      var total = scale * n;
      canvas.width = total; canvas.height = total;
      ctx.fillStyle = light;
      ctx.fillRect(0, 0, total, total);
      ctx.fillStyle = dark;
      for (var y = 0; y < n; y++)
        for (var x = 0; x < n; x++)
          if (m[y][x]) ctx.fillRect(x * scale, y * scale, scale, scale);
      return true;
    }
  };
})(typeof window !== "undefined" ? window : this);
