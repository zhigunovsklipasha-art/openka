/* GIF89a-энкодер без внешних зависимостей.
   Квантование в 256 цветов (median cut + LUT), дизеринг Байера, LZW. */
(function (global) {
  'use strict';

  var MAX_COLORS = 256;
  var DICT_SIZE = 1 << 20;
  var DITHER = 14;

  function clamp8(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : v);
  }

  function ByteWriter() {
    this.buf = new Uint8Array(1 << 16);
    this.len = 0;
  }
  ByteWriter.prototype.ensure = function (n) {
    if (this.len + n <= this.buf.length) return;
    var size = this.buf.length * 2;
    while (size < this.len + n) size *= 2;
    var next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  };
  ByteWriter.prototype.byte = function (v) {
    this.ensure(1);
    this.buf[this.len++] = v & 0xff;
  };
  ByteWriter.prototype.bytes = function (arr) {
    this.ensure(arr.length);
    this.buf.set(arr, this.len);
    this.len += arr.length;
  };
  ByteWriter.prototype.u16 = function (v) {
    this.byte(v & 0xff);
    this.byte((v >> 8) & 0xff);
  };
  ByteWriter.prototype.ascii = function (s) {
    for (var i = 0; i < s.length; i++) this.byte(s.charCodeAt(i));
  };
  ByteWriter.prototype.result = function () {
    return this.buf.slice(0, this.len);
  };

  /* ── LZW ──────────────────────────────────────────────────── */

  var dictCode = new Int32Array(DICT_SIZE);
  var dictStamp = new Int32Array(DICT_SIZE);
  var dictStampValue = 0;

  function lzwEncode(indices, minCodeSize, out) {
    var clear = 1 << minCodeSize;
    var eoi = clear + 1;
    var codeSize = minCodeSize + 1;
    var next = eoi + 1;
    var acc = 0;
    var bits = 0;
    var stamp = ++dictStampValue;

    function put(code) {
      acc |= code << bits;
      bits += codeSize;
      while (bits >= 8) {
        out.byte(acc & 0xff);
        acc >>>= 8;
        bits -= 8;
      }
    }

    put(clear);
    var prefix = indices[0];
    for (var i = 1; i < indices.length; i++) {
      var k = indices[i];
      var key = (prefix << 8) | k;
      if (dictStamp[key] === stamp) {
        prefix = dictCode[key];
        continue;
      }
      put(prefix);
      if (next >= (1 << codeSize) && codeSize < 12) codeSize++;
      if (next < 4096) {
        dictCode[key] = next;
        dictStamp[key] = stamp;
        next++;
      } else {
        put(clear);
        stamp = ++dictStampValue;
        next = eoi + 1;
        codeSize = minCodeSize + 1;
      }
      prefix = k;
    }
    put(prefix);
    put(eoi);
    if (bits > 0) out.byte(acc & 0xff);
  }

  /* ── Палитра ──────────────────────────────────────────────── */

  function makeBox(samples, idx, start, count) {
    var rmin = 255, rmax = 0, gmin = 255, gmax = 0, bmin = 255, bmax = 0;
    var rs = 0, gs = 0, bs = 0;
    for (var i = start; i < start + count; i++) {
      var p = idx[i] * 3;
      var r = samples[p], g = samples[p + 1], b = samples[p + 2];
      if (r < rmin) rmin = r;
      if (r > rmax) rmax = r;
      if (g < gmin) gmin = g;
      if (g > gmax) gmax = g;
      if (b < bmin) bmin = b;
      if (b > bmax) bmax = b;
      rs += r; gs += g; bs += b;
    }
    var dr = rmax - rmin, dg = gmax - gmin, db = bmax - bmin;
    var channel = 0, range = dr;
    if (dg > range) { range = dg; channel = 1; }
    if (db > range) { range = db; channel = 2; }
    return {
      start: start,
      count: count,
      channel: channel,
      range: range,
      avg: [Math.round(rs / count), Math.round(gs / count), Math.round(bs / count)]
    };
  }

  function medianCut(samples, maxColors) {
    var count = samples.length / 3 | 0;
    if (count === 0) return [[0, 0, 0]];
    var idx = new Uint32Array(count);
    for (var i = 0; i < count; i++) idx[i] = i;
    var boxes = [makeBox(samples, idx, 0, count)];

    while (boxes.length < maxColors) {
      var bi = -1;
      var best = 0;
      for (var j = 0; j < boxes.length; j++) {
        var b = boxes[j];
        if (b.count < 2 || b.range === 0) continue;
        var score = b.range * Math.sqrt(b.count);
        if (score > best) { best = score; bi = j; }
      }
      if (bi < 0) break;

      var box = boxes[bi];
      var sub = idx.subarray(box.start, box.start + box.count);
      var ch = box.channel;
      sub.sort(function (a, b2) {
        return samples[a * 3 + ch] - samples[b2 * 3 + ch];
      });
      var mid = box.count >> 1;
      boxes.splice(bi, 1,
        makeBox(samples, idx, box.start, mid),
        makeBox(samples, idx, box.start + mid, box.count - mid));
    }
    return boxes.map(function (b) { return b.avg; });
  }

  function collectSamples(frames, maxSamples) {
    var total = 0;
    for (var i = 0; i < frames.length; i++) total += frames[i].data.length >> 2;
    var stride = Math.max(1, Math.floor(total / maxSamples));
    var buf = new Uint8Array(Math.ceil(total / stride) * 3);
    var n = 0;
    for (var f = 0; f < frames.length; f++) {
      var d = frames[f].data;
      var step = 4 * stride;
      for (var p = 0; p < d.length; p += step) {
        buf[n++] = d[p];
        buf[n++] = d[p + 1];
        buf[n++] = d[p + 2];
      }
    }
    return buf.subarray(0, n);
  }

  function buildLUT(palette) {
    var lut = new Uint8Array(32768);
    var len = palette.length;
    for (var r = 0; r < 32; r++) {
      var rr = (r << 3) | 4;
      for (var g = 0; g < 32; g++) {
        var gg = (g << 3) | 4;
        for (var b = 0; b < 32; b++) {
          var bb = (b << 3) | 4;
          var best = 0;
          var bestD = Infinity;
          for (var i = 0; i < len; i++) {
            var dr = rr - palette[i][0];
            var dg = gg - palette[i][1];
            var db = bb - palette[i][2];
            var d = dr * dr * 3 + dg * dg * 6 + db * db;
            if (d < bestD) { bestD = d; best = i; }
          }
          lut[(r << 10) | (g << 5) | b] = best;
        }
      }
    }
    return lut;
  }

  var BAYER = new Uint8Array(64);
  (function () {
    var m = [
      [0, 32, 8, 40, 2, 34, 10, 42],
      [48, 16, 56, 24, 50, 18, 58, 26],
      [12, 44, 4, 36, 14, 46, 6, 38],
      [60, 28, 52, 20, 62, 30, 54, 22],
      [3, 35, 11, 43, 1, 33, 9, 41],
      [51, 19, 59, 27, 49, 17, 57, 25],
      [15, 47, 7, 39, 13, 45, 5, 37],
      [63, 31, 55, 23, 61, 29, 53, 21]
    ];
    for (var y = 0; y < 8; y++) {
      for (var x = 0; x < 8; x++) BAYER[(y << 3) | x] = m[y][x];
    }
  })();

  function quantizeFrame(data, out, lut, width, height) {
    var o = 0;
    for (var y = 0; y < height; y++) {
      var row = (y & 7) << 3;
      for (var x = 0; x < width; x++) {
        var p = o << 2;
        var d = (BAYER[row | (x & 7)] / 64 - 0.5) * DITHER;
        var r = clamp8(data[p] + d) >> 3;
        var g = clamp8(data[p + 1] + d) >> 3;
        var b = clamp8(data[p + 2] + d) >> 3;
        out[o] = lut[(r << 10) | (g << 5) | b];
        o++;
      }
    }
  }

  /* ── Сборка файла ─────────────────────────────────────────── */

  function writeHeader(w, width, height, palette) {
    w.ascii('GIF89a');
    w.u16(width);
    w.u16(height);
    w.byte(0xf7); /* глобальная палитра 256 цветов */
    w.byte(0);
    w.byte(0);
    for (var i = 0; i < 256; i++) {
      var c = palette[i];
      w.byte(c[0]);
      w.byte(c[1]);
      w.byte(c[2]);
    }
    /* Netscape: бесконечный цикл */
    w.byte(0x21);
    w.byte(0xff);
    w.byte(0x0b);
    w.ascii('NETSCAPE2.0');
    w.byte(0x03);
    w.byte(0x01);
    w.u16(0);
    w.byte(0);
  }

  async function encode(opts) {
    var frames = opts.frames || [];
    if (!frames.length) throw new Error('Нет кадров для GIF');
    var width = opts.width | 0;
    var height = opts.height | 0;
    if (width <= 0 || height <= 0) throw new Error('Неверный размер GIF');
    var delay = Math.max(2, Math.round(opts.delay || 8));
    var onProgress = opts.onProgress || function () {};

    onProgress(0);
    await new Promise(function (r) { setTimeout(r, 0); });

    var palette = opts.palette;
    if (!palette) {
      palette = medianCut(collectSamples(frames, 120000), MAX_COLORS);
    }
    if (palette.length === 0) palette = [[0, 0, 0]];
    while (palette.length < 256) palette.push(palette[palette.length - 1]);
    if (palette.length > 256) palette = palette.slice(0, 256);

    var lut = buildLUT(palette);
    var w = new ByteWriter();
    writeHeader(w, width, height, palette);

    var indices = new Uint8Array(width * height);
    for (var i = 0; i < frames.length; i++) {
      quantizeFrame(frames[i].data, indices, lut, width, height);

      /* Graphic Control Extension: disposal 1, задержка кадра */
      w.byte(0x21);
      w.byte(0xf9);
      w.byte(0x04);
      w.byte(0x04);
      w.u16(delay);
      w.byte(0);
      w.byte(0);

      /* Image Descriptor */
      w.byte(0x2c);
      w.u16(0);
      w.u16(0);
      w.u16(width);
      w.u16(height);
      w.byte(0);

      /* LZW-данные, нарезанные на субблоки по 255 байт */
      w.byte(8);
      var lzw = new ByteWriter();
      lzwEncode(indices, 8, lzw);
      var data = lzw.result();
      for (var p = 0; p < data.length; p += 255) {
        var n = Math.min(255, data.length - p);
        w.byte(n);
        w.bytes(data.subarray(p, p + n));
      }
      w.byte(0);

      onProgress((i + 1) / frames.length);
      if (i % 2 === 0) await new Promise(function (r) { setTimeout(r, 0); });
    }

    w.byte(0x3b);
    return w.result();
  }

  global.GIF = {
    encode: encode,
    medianCut: medianCut,
    collectSamples: collectSamples
  };
})(typeof window !== 'undefined' ? window : globalThis);
