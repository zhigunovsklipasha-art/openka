/* Визуальный движок открытки. Рисует один кадр в произвольном размере
   для заданного времени t — одинаково для превью и экспорта. */
(function (global) {
  'use strict';

  var FONTS = {
    serif: '"Playfair Display", Georgia, "Times New Roman", serif',
    sans: 'Inter, "Segoe UI", Roboto, Arial, sans-serif',
    hand: 'Caveat, "Segoe Print", "Comic Sans MS", cursive',
    round: 'Comfortaa, "Trebuchet MS", "Segoe UI", sans-serif',
    mono: '"Courier New", monospace'
  };

  var EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Segoe UI Symbol",sans-serif';
  var CONFETTI = ['#ff6b9d', '#ffd166', '#7c5cff', '#4ecdc4', '#ff9f68', '#ffffff', '#a8edea'];

  var particleCache = { key: '', items: [] };

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function easeOutCubic(p) { return 1 - Math.pow(1 - p, 3); }
  function easeOutBack(p) {
    var c = 1.70158;
    return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2);
  }

  function hexToRgb(hex) {
    var m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
    if (!m) return [255, 255, 255];
    return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
  }
  function rgba(hex, a) {
    var c = hexToRgb(hex);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
  }
  function lighten(hex, amt) {
    var c = hexToRgb(hex);
    return 'rgb(' +
      Math.round(c[0] + (255 - c[0]) * amt) + ',' +
      Math.round(c[1] + (255 - c[1]) * amt) + ',' +
      Math.round(c[2] + (255 - c[2]) * amt) + ')';
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function archPath(ctx, x, y, w, h) {
    var r = w / 2;
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + r);
    ctx.arc(x + r, y + r, r, Math.PI, 0);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
  }

  function heartPath(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.45);
    ctx.bezierCurveTo(x - s * 1.05, y - s * 0.15, x - s * 0.45, y - s * 0.95, x, y - s * 0.28);
    ctx.bezierCurveTo(x + s * 0.45, y - s * 0.95, x + s * 1.05, y - s * 0.15, x, y + s * 0.45);
    ctx.closePath();
    ctx.fill();
  }

  function starPath(ctx, x, y, r, points, inner) {
    ctx.beginPath();
    for (var i = 0; i < points * 2; i++) {
      var rad = (i % 2) ? r * inner : r;
      var a = -Math.PI / 2 + i * Math.PI / points;
      var px = x + Math.cos(a) * rad;
      var py = y + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  function sparklePath(ctx, x, y, r) {
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x + r * 0.14, y - r * 0.14, x + r, y);
    ctx.quadraticCurveTo(x + r * 0.14, y + r * 0.14, x, y + r);
    ctx.quadraticCurveTo(x - r * 0.14, y + r * 0.14, x - r, y);
    ctx.quadraticCurveTo(x - r * 0.14, y - r * 0.14, x, y - r);
    ctx.closePath();
    ctx.fill();
  }

  function drawCover(ctx, img, x, y, w, h, zoom, ox, oy) {
    var ir = img.width / img.height;
    var br = w / h;
    var dw, dh;
    if (ir > br) {
      dh = h * zoom;
      dw = dh * ir;
    } else {
      dw = w * zoom;
      dh = dw / ir;
    }
    ctx.drawImage(img, x + (w - dw) / 2 + (ox || 0), y + (h - dh) / 2 + (oy || 0), dw, dh);
  }

  function hashString(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function seeded(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function getParticles(type, density) {
    var key = type + ':' + density;
    if (particleCache.key === key) return particleCache.items;
    var rnd = seeded(hashString(key));
    var items = [];
    for (var i = 0; i < density; i++) {
      items.push({
        x: rnd(),
        y: rnd(),
        size: 0.45 + rnd() * 0.9,
        speed: 0.1 + rnd() * 0.24,
        phase: rnd() * Math.PI * 2,
        rot: rnd() * Math.PI * 2,
        spin: (rnd() - 0.5) * 1.6,
        hue: rnd()
      });
    }
    particleCache.key = key;
    particleCache.items = items;
    return items;
  }

  function drawBackground(ctx, W, H, t, st) {
    var bg = st.bg || {};
    if (bg.mode === 'image' && bg.img) {
      ctx.save();
      if (bg.blur > 0) ctx.filter = 'blur(' + (bg.blur * W / 1080) + 'px)';
      drawCover(ctx, bg.img, 0, 0, W, H, 1.05 + 0.03 * Math.sin(t * 0.4), 0, 0);
      ctx.restore();
      if (bg.dim > 0) {
        ctx.fillStyle = 'rgba(10, 8, 20, ' + bg.dim + ')';
        ctx.fillRect(0, 0, W, H);
      }
      return;
    }

    var angle = (bg.angle || 0) * Math.PI / 180;
    if (st.anim && st.anim.bgMove) angle += Math.sin(t * 0.5) * 0.06;
    var cx = W / 2;
    var cy = H / 2;
    var L = Math.sqrt(W * W + H * H) / 2;
    var grad = ctx.createLinearGradient(
      cx - Math.cos(angle) * L, cy - Math.sin(angle) * L,
      cx + Math.cos(angle) * L, cy + Math.sin(angle) * L
    );
    grad.addColorStop(0, bg.c1 || '#2b1055');
    grad.addColorStop(1, bg.c2 || '#ff7eb3');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    if (!st.anim || st.anim.glow !== false) {
      var p1 = 0.5 + 0.16 * Math.sin(t * 0.45);
      var p2 = 0.5 + 0.16 * Math.cos(t * 0.35);
      var r1 = Math.max(W, H) * 0.72;
      var g1 = ctx.createRadialGradient(W * p1, H * 0.16, 0, W * p1, H * 0.16, r1);
      g1.addColorStop(0, rgba(lighten(bg.c1 || '#ffffff', 0.45), 0.5));
      g1.addColorStop(1, rgba(bg.c1 || '#ffffff', 0));
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, W, H);

      var g2 = ctx.createRadialGradient(W * (1 - p2), H * 0.86, 0, W * (1 - p2), H * 0.86, r1);
      g2.addColorStop(0, rgba(lighten(bg.c2 || '#ffffff', 0.35), 0.45));
      g2.addColorStop(1, rgba(bg.c2 || '#ffffff', 0));
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function photoBox(p, W, H) {
    var scale = p.scale || 1;
    var bw = W * 0.64 * scale;
    var bh = bw * (p.img.height / p.img.width);
    var capH = H * 0.55 * scale;
    if (bh > capH) {
      bh = capH;
      bw = bh * (p.img.width / p.img.height);
    }
    if (p.shape === 'circle') {
      var d = Math.min(W * 0.56, H * 0.42) * scale;
      bw = d;
      bh = d;
    }
    if (p.shape === 'arch' && bh < bw * 0.9) {
      bh = bw * 0.9;
    }
    return { w: bw, h: bh };
  }

  function drawPhoto(ctx, W, H, t, st, boxes, opts) {
    var p = st.photo;
    if (!p || !p.img) {
      if (opts && opts.editing) drawPhotoPlaceholder(ctx, W, H);
      return;
    }
    var s = W / 1080;
    var box = photoBox(p, W, H);
    var bw = box.w;
    var bh = box.h;
    var pad = p.frame ? 14 * s : 0;
    var x = (p.x == null ? 0.5 : p.x) * W;
    var y = (p.y == null ? 0.56 : p.y) * H;
    var rad = (p.rot || 0) * Math.PI / 180;
    var duration = st.duration || 4;
    var kb = p.ken ? 1 + 0.075 * clamp(t / duration, 0, 1) : 1;
    var panX = p.ken ? Math.sin(t * 0.6) * bw * 0.012 : 0;
    var panY = p.ken ? Math.cos(t * 0.5) * bh * 0.012 : 0;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rad);

    ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
    ctx.shadowBlur = 46 * s;
    ctx.shadowOffsetY = 18 * s;
    ctx.fillStyle = '#ffffff';
    if (p.shape === 'circle') {
      ctx.beginPath();
      ctx.arc(0, 0, bw / 2 + pad, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.shape === 'arch') {
      archPath(ctx, -bw / 2 - pad, -bh / 2 - pad, bw + pad * 2, bh + pad * 2);
      ctx.fill();
    } else {
      roundRect(ctx, -bw / 2 - pad, -bh / 2 - pad, bw + pad * 2, bh + pad * 2, 28 * s);
      ctx.fill();
    }
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    ctx.save();
    if (p.shape === 'circle') {
      ctx.beginPath();
      ctx.arc(0, 0, bw / 2, 0, Math.PI * 2);
      ctx.clip();
    } else if (p.shape === 'arch') {
      archPath(ctx, -bw / 2, -bh / 2, bw, bh);
      ctx.clip();
    } else {
      roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 20 * s);
      ctx.clip();
    }
    drawCover(ctx, p.img, -bw / 2, -bh / 2, bw, bh, kb, panX, panY);
    ctx.restore();

    ctx.restore();

    boxes.push({
      type: 'photo',
      id: 'photo',
      x: x - bw / 2 - pad,
      y: y - bh / 2 - pad,
      w: bw + pad * 2,
      h: bh + pad * 2
    });
  }

  function drawPhotoPlaceholder(ctx, W, H) {
    var s = W / 1080;
    var w = W * 0.56;
    var h = w * 0.78;
    var x = W / 2 - w / 2;
    var y = H * 0.56 - h / 2;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 3 * s;
    ctx.setLineDash([14 * s, 12 * s]);
    roundRect(ctx, x, y, w, h, 30 * s);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.font = '600 ' + Math.round(46 * s) + 'px Inter, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('＋', W / 2, y + h / 2 - 22 * s);
    ctx.font = '500 ' + Math.round(26 * s) + 'px Inter, "Segoe UI", sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.fillText('Добавьте фото', W / 2, y + h / 2 + 26 * s);
    ctx.restore();
  }

  function wrapText(ctx, text, maxWidth) {
    var paragraphs = String(text).split('\n');
    var lines = [];
    for (var p = 0; p < paragraphs.length; p++) {
      var para = paragraphs[p];
      if (!para) { lines.push(''); continue; }
      var words = para.split(' ');
      var line = '';
      for (var i = 0; i < words.length; i++) {
        var test = line ? line + ' ' + words[i] : words[i];
        if (ctx.measureText(test).width > maxWidth && line) {
          lines.push(line);
          line = words[i];
        } else {
          line = test;
        }
      }
      if (line) lines.push(line);
    }
    return lines.length ? lines : [''];
  }

  function drawTexts(ctx, W, H, t, st, boxes) {
    var s = W / 1080;
    var list = st.texts || [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var size = Math.max(8, (item.size || 84) * s);
      var weight = item.weight || 700;
      var fontStack = FONTS[item.font] || FONTS.sans;
      var font = weight + ' ' + size + 'px ' + fontStack;
      var delay = 0.12 + i * 0.18;
      var p = clamp((t - delay) / 0.7, 0, 1);
      var alpha = 1;
      var scale = 1;
      var dy = 0;
      var text = item.text || '';

      if (item.anim === 'pop') {
        scale = 0.72 + 0.28 * easeOutBack(p);
        alpha = clamp(p * 2.4, 0, 1);
      } else if (item.anim === 'fade') {
        alpha = easeOutCubic(p);
      } else if (item.anim === 'up') {
        dy = (1 - easeOutCubic(p)) * 48 * s;
        alpha = p;
      } else if (item.anim === 'type') {
        text = text.slice(0, Math.ceil(text.length * p));
      }
      if (!text) continue;

      ctx.save();
      ctx.font = font;
      var lines = wrapText(ctx, text, W * 0.86);
      var maxLine = 0;
      for (var m = 0; m < lines.length; m++) {
        maxLine = Math.max(maxLine, ctx.measureText(lines[m]).width);
      }
      var lh = size * 1.16;
      var totalH = lh * lines.length;
      var x = (item.x == null ? 0.5 : item.x) * W;
      var y = (item.y == null ? 0.2 : item.y) * H + dy;

      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = item.color || '#ffffff';
      if (item.shadow) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
        ctx.shadowBlur = size * 0.22;
        ctx.shadowOffsetY = size * 0.06;
      }
      for (var l = 0; l < lines.length; l++) {
        ctx.fillText(lines[l], 0, -totalH / 2 + lh * (l + 0.5));
      }
      ctx.restore();

      boxes.push({
        type: 'text',
        id: item.id,
        x: x - maxLine / 2,
        y: y - totalH / 2,
        w: maxLine,
        h: totalH
      });
    }
  }

  function drawStickers(ctx, W, H, t, st, boxes) {
    var s = W / 1080;
    var list = st.stickers || [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var size = Math.max(10, (item.size || 90) * s);
      var x = (item.x == null ? 0.5 : item.x) * W;
      var y = (item.y == null ? 0.5 : item.y) * H;
      var float = Math.sin(t * 1.7 + i * 1.9) * 5 * s;
      var rad = (item.rot || 0) * Math.PI / 180;

      ctx.save();
      ctx.translate(x, y + float);
      ctx.rotate(rad);
      ctx.font = size + 'px ' + EMOJI_FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
      ctx.shadowBlur = size * 0.12;
      ctx.shadowOffsetY = size * 0.04;
      ctx.fillText(item.emoji || '✨', 0, 0);
      ctx.restore();

      boxes.push({
        type: 'sticker',
        id: item.id,
        x: x - size * 0.55,
        y: y - size * 0.55 + float,
        w: size * 1.1,
        h: size * 1.1
      });
    }
  }

  function drawParticles(ctx, W, H, t, st) {
    var type = (st.anim && st.anim.particles) || 'none';
    if (type === 'none') return;
    var density = (st.anim && st.anim.density) || 24;
    var items = getParticles(type, density);
    var unit = Math.min(W, H);

    ctx.save();
    for (var i = 0; i < items.length; i++) {
      var p = items[i];
      var x = p.x * W;
      var y = p.y * H;
      var size;
      var prog;

      ctx.save();
      if (type === 'hearts') {
        prog = (p.y + t * p.speed) % 1.25;
        y = H * (1.12 - prog);
        x = p.x * W + Math.sin(t * 1.4 + p.phase) * W * 0.035;
        size = unit * 0.032 * p.size;
        ctx.globalAlpha = 0.6 * Math.min(1, prog * 3);
        ctx.fillStyle = p.hue > 0.5 ? '#ff8fb3' : '#ffd0dd';
        ctx.translate(x, y);
        ctx.rotate(Math.sin(t * 1.2 + p.phase) * 0.25);
        heartPath(ctx, 0, 0, size);
      } else if (type === 'stars') {
        size = unit * 0.014 * p.size;
        var tw = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * 2.2 + p.phase));
        ctx.globalAlpha = tw * 0.9;
        ctx.fillStyle = '#fff7d6';
        starPath(ctx, x, y, size, 5, 0.42);
      } else if (type === 'snow') {
        prog = (p.y + t * p.speed * 0.7) % 1.2;
        y = H * (prog - 0.1);
        x = p.x * W + Math.sin(t * 0.8 + p.phase) * W * 0.02;
        size = unit * 0.009 * p.size;
        ctx.globalAlpha = 0.78;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x, y, size, 0, Math.PI * 2);
        ctx.fill();
      } else if (type === 'confetti') {
        prog = (p.y + t * p.speed) % 1.2;
        y = H * (prog - 0.1);
        x = p.x * W + Math.sin(t * 1.6 + p.phase) * W * 0.02;
        var cw = unit * 0.012 * p.size;
        var ch = unit * 0.02 * p.size;
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = CONFETTI[Math.floor(p.hue * CONFETTI.length) % CONFETTI.length];
        ctx.translate(x, y);
        ctx.rotate(t * p.spin + p.rot);
        ctx.fillRect(-cw / 2, -ch / 2, cw, ch);
      } else if (type === 'bubbles') {
        prog = (p.y + t * p.speed * 0.6) % 1.2;
        y = H * (1.1 - prog);
        x = p.x * W + Math.sin(t * 1.1 + p.phase) * W * 0.03;
        size = unit * 0.02 * p.size;
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1, unit * 0.0025);
        ctx.beginPath();
        ctx.arc(x, y, size, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 0.1;
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      } else if (type === 'sparkles') {
        size = unit * 0.016 * p.size;
        var tw2 = 0.18 + 0.82 * Math.pow(0.5 + 0.5 * Math.sin(t * 2.6 + p.phase), 2);
        ctx.globalAlpha = tw2;
        ctx.fillStyle = p.hue > 0.6 ? '#ffd9e6' : '#fff3c4';
        ctx.translate(x, y);
        ctx.rotate(p.rot + t * 0.3);
        sparklePath(ctx, 0, 0, size);
      } else if (type === 'petals') {
        prog = (p.y + t * p.speed * 0.8) % 1.2;
        y = H * (prog - 0.1);
        x = p.x * W + Math.sin(t * 1.3 + p.phase) * W * 0.04;
        size = unit * 0.014 * p.size;
        ctx.globalAlpha = 0.75;
        ctx.fillStyle = p.hue > 0.5 ? '#ffc2d6' : '#ffd9c2';
        ctx.translate(x, y);
        ctx.rotate(t * p.spin * 0.6 + p.rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, size * 0.55, size, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawVignette(ctx, W, H) {
    var g = ctx.createRadialGradient(
      W / 2, H / 2, Math.min(W, H) * 0.34,
      W / 2, H / 2, Math.max(W, H) * 0.78
    );
    g.addColorStop(0, 'rgba(6, 4, 14, 0)');
    g.addColorStop(1, 'rgba(6, 4, 14, 0.3)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  function drawSelection(ctx, W, H, st, boxes) {
    var sel = st.selection;
    if (!sel) return;
    var box = null;
    for (var i = 0; i < boxes.length; i++) {
      if (boxes[i].type === sel.type && boxes[i].id === sel.id) { box = boxes[i]; break; }
    }
    if (!box) return;
    var s = W / 1080;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2.4 * s;
    ctx.setLineDash([10 * s, 8 * s]);
    roundRect(ctx, box.x - 8 * s, box.y - 8 * s, box.w + 16 * s, box.h + 16 * s, 14 * s);
    ctx.stroke();
    ctx.restore();
  }

  function render(ctx, W, H, t, st, opts) {
    opts = opts || {};
    var boxes = [];
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    drawBackground(ctx, W, H, t, st);
    drawPhoto(ctx, W, H, t, st, boxes, opts);
    drawTexts(ctx, W, H, t, st, boxes);
    drawStickers(ctx, W, H, t, st, boxes);
    drawParticles(ctx, W, H, t, st);
    drawVignette(ctx, W, H);
    if (opts.editing) drawSelection(ctx, W, H, st, boxes);
    ctx.restore();
    return boxes;
  }

  global.Renderer = {
    render: render,
    fonts: FONTS,
    emojiFont: EMOJI_FONT,
    photoBox: photoBox
  };
})(typeof window !== 'undefined' ? window : globalThis);
