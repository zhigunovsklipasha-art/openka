/* Открытка — мини-студия. Логика приложения. */
(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  };

  var RATIOS = { '1:1': [1080, 1080], '4:5': [1080, 1350], '9:16': [1080, 1920] };

  var EMOJI_SET = [
    '❤️', '💖', '💌', '🌸', '🌷', '✨', '⭐', '🌟',
    '🎉', '🎂', '🎁', '🥳', '☃️', '❄️', '🍀', '🌙',
    '☀️', '🦋', '🐻', '🐱', '🌹', '💐', '🍾', '🥂',
    '💫', '🫶', '😊', '😘', '🎈', '🎀', '🍓', '🕊️'
  ];

  function uid() {
    return 'id' + Math.random().toString(36).slice(2, 9);
  }

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function pause(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms || 0); });
  }

  var state = {
    ratio: '4:5',
    bg: {
      mode: 'gradient',
      c1: '#2b1055',
      c2: '#ff7eb3',
      angle: 135,
      img: null,
      dim: 0.15,
      blur: 0
    },
    photo: null,
    texts: [{
      id: uid(),
      text: 'Самому\nлюбимому',
      x: 0.5,
      y: 0.17,
      size: 84,
      color: '#ffffff',
      font: 'serif',
      weight: 700,
      align: 'center',
      anim: 'pop',
      shadow: true
    }],
    stickers: [],
    anim: { particles: 'sparkles', density: 26, glow: true, bgMove: true },
    duration: 4,
    sound: { mode: 'none', melody: null, name: '', buffer: null, gain: 0.8, loop: true },
    selection: null
  };

  var canvas = $('#canvas');
  var ctx = canvas.getContext('2d');
  var stage = $('#stage');
  var playing = true;
  var animStart = performance.now();
  var pausedAt = 0;
  var boxes = [];
  var dragState = null;
  var toastTimer = null;

  var tg = null;
  try { tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null; } catch (e) { tg = null; }

  function haptic(kind) {
    try {
      if (!tg || !tg.HapticFeedback) return;
      if (kind === 'success' || kind === 'warning' || kind === 'error') {
        tg.HapticFeedback.notificationOccurred(kind);
      } else {
        tg.HapticFeedback.impactOccurred(kind || 'light');
      }
    } catch (e) { /* не критично */ }
  }

  function toast(message, isError) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('is-error', !!isError);
    el.hidden = false;
    requestAnimationFrame(function () { el.classList.add('is-visible'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('is-visible');
      setTimeout(function () { el.hidden = true; }, 260);
    }, 3400);
  }

  /* ── Размер канвы ─────────────────────────────────────────── */

  function fitCanvas() {
    var d = RATIOS[state.ratio];
    var rect = stage.getBoundingClientRect();
    var availW = Math.max(120, rect.width - 8);
    var availH = Math.max(120, rect.height - 8);
    var scale = Math.min(availW / d[0], availH / d[1]);
    var cssW = Math.max(80, Math.floor(d[0] * scale));
    var cssH = Math.max(80, Math.floor(d[1] * scale));
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
  }

  if (window.ResizeObserver) {
    new ResizeObserver(function () { fitCanvas(); }).observe(stage);
  }
  window.addEventListener('resize', fitCanvas);

  /* ── Цикл отрисовки ───────────────────────────────────────── */

  function tick(now) {
    var t;
    if (playing) {
      t = ((now - animStart) / 1000) % state.duration;
      if (t < 0) t += state.duration;
    } else {
      t = pausedAt;
    }
    boxes = Renderer.render(ctx, canvas.width, canvas.height, t, state, { editing: true });
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  function startSound() {
    if (!playing || !state.sound.buffer) return;
    try {
      AudioKit.play(state.sound.buffer, {
        gain: state.sound.gain,
        loop: state.sound.loop !== false
      });
    } catch (e) { /* звук не критичен */ }
  }

  function setPlaying(value) {
    if (value === playing) return;
    playing = value;
    var btn = $('#btnPlay');
    btn.classList.toggle('is-paused', !playing);
    btn.setAttribute('aria-label', playing ? 'Пауза' : 'Воспроизведение');
    if (playing) {
      animStart = performance.now() - pausedAt * 1000;
      startSound();
    } else {
      pausedAt = ((performance.now() - animStart) / 1000) % state.duration;
      if (pausedAt < 0) pausedAt += state.duration;
      AudioKit.stop();
    }
    haptic('light');
  }

  /* ── Выделение и перетаскивание ───────────────────────────── */

  function getTarget(type, id) {
    if (type === 'photo') {
      if (state.photo) {
        if (state.photo.x == null) state.photo.x = 0.5;
        if (state.photo.y == null) state.photo.y = 0.56;
      }
      return state.photo;
    }
    if (type === 'text') {
      for (var i = 0; i < state.texts.length; i++) {
        if (state.texts[i].id === id) return state.texts[i];
      }
    }
    if (type === 'sticker') {
      for (var j = 0; j < state.stickers.length; j++) {
        if (state.stickers[j].id === id) return state.stickers[j];
      }
    }
    return null;
  }

  function select(type, id, switchTab) {
    state.selection = { type: type, id: id };
    if (switchTab !== false) {
      if (type === 'photo') setTab('photo');
      else if (type === 'sticker') setTab('stickers');
      else setTab('text');
    }
    syncSelection();
  }

  function deselect() {
    state.selection = null;
    syncSelection();
  }

  function canvasPoint(e) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / Math.max(1, rect.width) * canvas.width,
      y: (e.clientY - rect.top) / Math.max(1, rect.height) * canvas.height
    };
  }

  function hitTest(pt) {
    for (var i = boxes.length - 1; i >= 0; i--) {
      var b = boxes[i];
      if (pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) {
        return b;
      }
    }
    return null;
  }

  canvas.addEventListener('pointerdown', function (e) {
    var pt = canvasPoint(e);
    var hit = hitTest(pt);
    if (!hit) {
      deselect();
      return;
    }
    select(hit.type, hit.id, false);
    var target = getTarget(hit.type, hit.id);
    if (!target) return;
    dragState = {
      type: hit.type,
      id: hit.id,
      startX: pt.x,
      startY: pt.y,
      ox: target.x == null ? 0.5 : target.x,
      oy: target.y == null ? 0.5 : target.y,
      moved: false
    };
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
    haptic('light');
  });

  canvas.addEventListener('pointermove', function (e) {
    if (!dragState) return;
    var pt = canvasPoint(e);
    var target = getTarget(dragState.type, dragState.id);
    if (!target) return;
    var dx = (pt.x - dragState.startX) / Math.max(1, canvas.width);
    var dy = (pt.y - dragState.startY) / Math.max(1, canvas.height);
    if (Math.abs(dx) + Math.abs(dy) > 0.008) dragState.moved = true;
    target.x = clamp(dragState.ox + dx, 0.04, 0.96);
    target.y = clamp(dragState.oy + dy, 0.02, 0.98);
    e.preventDefault();
  });

  function endDrag(e) {
    if (!dragState) return;
    var wasTap = !dragState.moved;
    var type = dragState.type;
    var id = dragState.id;
    dragState = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    // Короткий тап по объекту — открываем его вкладку для редактирования.
    if (wasTap) select(type, id);
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  canvas.addEventListener('wheel', function (e) {
    var sel = state.selection;
    if (!sel) return;
    e.preventDefault();
    var dir = e.deltaY > 0 ? -1 : 1;
    if (sel.type === 'photo' && state.photo) {
      state.photo.scale = clamp((state.photo.scale || 1) * (1 + dir * 0.07), 0.4, 2);
      syncPhotoControls();
    } else if (sel.type === 'sticker') {
      var st = getTarget('sticker', sel.id);
      if (st) { st.size = clamp((st.size || 90) + dir * 8, 24, 220); syncStickerControls(); }
    } else if (sel.type === 'text') {
      var tx = getTarget('text', sel.id);
      if (tx) { tx.size = clamp((tx.size || 84) + dir * 5, 28, 150); syncTextControls(); }
    }
  }, { passive: false });

  /* ── Табы ─────────────────────────────────────────────────── */

  function setTab(name) {
    $$('.tab').forEach(function (btn) {
      var on = btn.getAttribute('data-tab') === name;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('.panel').forEach(function (panel) {
      panel.classList.toggle('is-active', panel.getAttribute('data-panel') === name);
    });
  }

  $$('.tab').forEach(function (btn) {
    btn.addEventListener('click', function () {
      setTab(btn.getAttribute('data-tab'));
      haptic('light');
    });
  });

  /* ── Фон ──────────────────────────────────────────────────── */

  function syncBgControls() {
    var bg = state.bg;
    $('#bgC1').value = bg.c1 || '#2b1055';
    $('#bgC2').value = bg.c2 || '#ff7eb3';
    $('#bgAngle').value = bg.angle == null ? 135 : bg.angle;
    $('#bgAngleVal').textContent = (bg.angle == null ? 135 : bg.angle) + '°';
    var dim = Math.round((bg.dim || 0) * 100);
    $('#bgDim').value = dim;
    $('#bgDimVal').textContent = dim + '%';
    $('#bgBlur').value = bg.blur || 0;
    $('#bgBlurVal').textContent = bg.blur || 0;
    $('#bgImageOpts').hidden = !(bg.mode === 'image' && bg.img);
  }

  $$('.grad').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.bg.mode = 'gradient';
      state.bg.c1 = btn.dataset.c1;
      state.bg.c2 = btn.dataset.c2;
      state.bg.angle = parseInt(btn.dataset.angle, 10) || 135;
      syncBgControls();
      haptic('light');
    });
  });

  $('#bgC1').addEventListener('input', function (e) {
    state.bg.mode = 'gradient';
    state.bg.c1 = e.target.value;
    syncBgControls();
  });

  $('#bgC2').addEventListener('input', function (e) {
    state.bg.mode = 'gradient';
    state.bg.c2 = e.target.value;
    syncBgControls();
  });

  $('#bgAngle').addEventListener('input', function (e) {
    state.bg.angle = parseInt(e.target.value, 10) || 0;
    $('#bgAngleVal').textContent = state.bg.angle + '°';
  });

  $('#bgDim').addEventListener('input', function (e) {
    state.bg.dim = (parseInt(e.target.value, 10) || 0) / 100;
    $('#bgDimVal').textContent = e.target.value + '%';
  });

  $('#bgBlur').addEventListener('input', function (e) {
    state.bg.blur = parseInt(e.target.value, 10) || 0;
    $('#bgBlurVal').textContent = e.target.value;
  });

  $('#btnBgPhoto').addEventListener('click', function () { $('#bgFile').click(); });

  $('#btnBgClear').addEventListener('click', function () {
    state.bg.img = null;
    state.bg.mode = 'gradient';
    syncBgControls();
    toast('Фон-фото убран');
  });

  $('#bgFile').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    loadImageFile(file).then(function (img) {
      state.bg.img = img;
      state.bg.mode = 'image';
      syncBgControls();
      haptic('success');
      toast('Фото на фоне установлено');
    }).catch(function (err) {
      toast(err.message || 'Не удалось открыть изображение', true);
    });
  });

  /* ── Загрузка изображений ─────────────────────────────────── */

  function loadImageFile(file) {
    return new Promise(function (resolve, reject) {
      var isImage = (file.type && file.type.indexOf('image/') === 0) ||
        /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif|svg)$/i.test(file.name || '');
      if (!isImage) {
        reject(new Error('Это не изображение'));
        return;
      }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('Не удалось открыть изображение (формат не поддерживается браузером)'));
      };
      img.src = url;
    });
  }

  /* ── Фото ─────────────────────────────────────────────────── */

  function syncPhotoControls() {
    var p = state.photo;
    $('#photoEditor').hidden = !p;
    if (!p) return;
    var scalePct = Math.round((p.scale || 1) * 100);
    $('#photoScale').value = scalePct;
    $('#photoScaleVal').textContent = scalePct + '%';
    $('#photoRot').value = Math.round(p.rot || 0);
    $('#photoRotVal').textContent = Math.round(p.rot || 0) + '°';
    $('#photoKen').checked = p.ken !== false;
    $('#photoFrame').checked = p.frame !== false;
    $$('#shapeSeg button').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.shape === (p.shape || 'rounded'));
    });
  }

  function handlePhotoFile(file) {
    loadImageFile(file).then(function (img) {
      state.photo = {
        img: img,
        x: 0.5,
        y: 0.56,
        scale: 1,
        rot: 0,
        shape: 'rounded',
        ken: true,
        frame: true
      };
      state.selection = { type: 'photo', id: 'photo' };
      setTab('photo');
      syncSelection();
      haptic('success');
      toast('Фото добавлено — перетаскивайте его по открытке');
    }).catch(function (err) {
      toast(err.message || 'Не удалось открыть изображение', true);
    });
  }

  $('#btnPhoto').addEventListener('click', function () { $('#photoFile').click(); });

  $('#photoFile').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) handlePhotoFile(file);
  });

  $('#photoScale').addEventListener('input', function (e) {
    if (!state.photo) return;
    state.photo.scale = (parseInt(e.target.value, 10) || 100) / 100;
    $('#photoScaleVal').textContent = e.target.value + '%';
  });

  $('#photoRot').addEventListener('input', function (e) {
    if (!state.photo) return;
    state.photo.rot = parseInt(e.target.value, 10) || 0;
    $('#photoRotVal').textContent = state.photo.rot + '°';
  });

  $('#photoKen').addEventListener('change', function (e) {
    if (state.photo) state.photo.ken = e.target.checked;
  });

  $('#photoFrame').addEventListener('change', function (e) {
    if (state.photo) state.photo.frame = e.target.checked;
  });

  $$('#shapeSeg button').forEach(function (b) {
    b.addEventListener('click', function () {
      if (!state.photo) return;
      state.photo.shape = b.dataset.shape;
      syncPhotoControls();
      haptic('light');
    });
  });

  $('#btnPhotoRemove').addEventListener('click', function () {
    state.photo = null;
    if (state.selection && state.selection.type === 'photo') state.selection = null;
    syncSelection();
    toast('Фото удалено');
  });

  /* ── Текст ────────────────────────────────────────────────── */

  function selectedText() {
    var sel = state.selection;
    if (!sel || sel.type !== 'text') return null;
    return getTarget('text', sel.id);
  }

  function renderTextList() {
    var wrap = $('#textList');
    wrap.innerHTML = '';
    state.texts.forEach(function (t) {
      var chip = document.createElement('button');
      chip.type = 'button';
      var active = state.selection && state.selection.type === 'text' && state.selection.id === t.id;
      chip.className = 'text-chip' + (active ? ' is-active' : '');

      var label = document.createElement('b');
      label.textContent = (t.text || 'Надпись').replace(/\s*\n\s*/g, ' ') || 'Надпись';
      chip.appendChild(label);

      var x = document.createElement('span');
      x.className = 'x';
      x.textContent = '×';
      chip.appendChild(x);

      chip.addEventListener('click', function (e) {
        if (e.target === x) removeText(t.id);
        else select('text', t.id);
      });
      wrap.appendChild(chip);
    });
  }

  function syncTextControls() {
    var t = selectedText();
    $('#textEditor').hidden = !t;
    if (!t) return;
    $('#textInput').value = t.text || '';
    $('#textFont').value = t.font || 'serif';
    $('#textColor').value = t.color || '#ffffff';
    $('#textSize').value = t.size || 84;
    $('#textSizeVal').textContent = t.size || 84;
    $('#textAnim').value = t.anim || 'pop';
    $('#textBold').checked = (t.weight || 700) >= 700;
  }

  function removeText(id) {
    state.texts = state.texts.filter(function (t) { return t.id !== id; });
    if (state.selection && state.selection.type === 'text' && state.selection.id === id) {
      state.selection = null;
    }
    syncSelection();
  }

  $('#btnAddText').addEventListener('click', function () {
    var t = {
      id: uid(),
      text: 'Новая надпись',
      x: 0.5,
      y: 0.34 + Math.random() * 0.22,
      size: 64,
      color: '#ffffff',
      font: 'serif',
      weight: 700,
      align: 'center',
      anim: 'pop',
      shadow: true
    };
    state.texts.push(t);
    state.selection = { type: 'text', id: t.id };
    setTab('text');
    syncSelection();
    var input = $('#textInput');
    input.focus();
    try { input.select(); } catch (e) { /* ignore */ }
    haptic('light');
  });

  $('#textInput').addEventListener('input', function (e) {
    var t = selectedText();
    if (!t) return;
    t.text = e.target.value;
    renderTextList();
  });

  $('#textFont').addEventListener('change', function (e) {
    var t = selectedText();
    if (t) t.font = e.target.value;
  });

  $('#textColor').addEventListener('input', function (e) {
    var t = selectedText();
    if (t) t.color = e.target.value;
  });

  $('#textSize').addEventListener('input', function (e) {
    var t = selectedText();
    if (!t) return;
    t.size = parseInt(e.target.value, 10) || 84;
    $('#textSizeVal').textContent = t.size;
  });

  $('#textAnim').addEventListener('change', function (e) {
    var t = selectedText();
    if (t) t.anim = e.target.value;
  });

  $('#textBold').addEventListener('change', function (e) {
    var t = selectedText();
    if (t) t.weight = e.target.checked ? 700 : 400;
  });

  $('#btnTextRemove').addEventListener('click', function () {
    var t = selectedText();
    if (t) removeText(t.id);
  });

  /* ── Стикеры ──────────────────────────────────────────────── */

  function buildEmojiGrid() {
    var grid = $('#emojiGrid');
    grid.innerHTML = '';
    EMOJI_SET.forEach(function (emoji) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = emoji;
      b.setAttribute('aria-label', 'Добавить ' + emoji);
      b.addEventListener('click', function () { addSticker(emoji); });
      grid.appendChild(b);
    });
  }

  function selectedSticker() {
    var sel = state.selection;
    if (!sel || sel.type !== 'sticker') return null;
    return getTarget('sticker', sel.id);
  }

  function addSticker(emoji) {
    var st = {
      id: uid(),
      emoji: emoji,
      x: 0.5 + (Math.random() - 0.5) * 0.22,
      y: 0.5 + (Math.random() - 0.5) * 0.2,
      size: 96,
      rot: Math.round((Math.random() - 0.5) * 16)
    };
    state.stickers.push(st);
    state.selection = { type: 'sticker', id: st.id };
    setTab('stickers');
    syncSelection();
    haptic('light');
  }

  function syncStickerControls() {
    var st = selectedSticker();
    $('#stickerEditor').hidden = !st;
    if (!st) return;
    $('#stickerSize').value = st.size || 96;
    $('#stickerSizeVal').textContent = st.size || 96;
    $('#stickerRot').value = Math.round(st.rot || 0);
    $('#stickerRotVal').textContent = Math.round(st.rot || 0) + '°';
  }

  $('#stickerSize').addEventListener('input', function (e) {
    var st = selectedSticker();
    if (!st) return;
    st.size = parseInt(e.target.value, 10) || 96;
    $('#stickerSizeVal').textContent = st.size;
  });

  $('#stickerRot').addEventListener('input', function (e) {
    var st = selectedSticker();
    if (!st) return;
    st.rot = parseInt(e.target.value, 10) || 0;
    $('#stickerRotVal').textContent = st.rot + '°';
  });

  $('#btnStickerRemove').addEventListener('click', function () {
    var st = selectedSticker();
    if (!st) return;
    state.stickers = state.stickers.filter(function (s) { return s.id !== st.id; });
    state.selection = null;
    syncSelection();
  });

  /* ── Общая синхронизация выделения ────────────────────────── */

  function syncSelection() {
    renderTextList();
    syncTextControls();
    syncStickerControls();
    syncPhotoControls();
  }

  /* ── Звук ─────────────────────────────────────────────────── */

  var recTimer = null;

  function setSoundStatus(text) {
    $('#soundStatus').textContent = text;
  }

  function drawWave(buffer) {
    var c = $('#wave');
    if (!buffer) {
      c.hidden = true;
      return;
    }
    c.hidden = false;
    var g = c.getContext('2d');
    var w = c.width;
    var h = c.height;
    g.clearRect(0, 0, w, h);
    var peaks = AudioKit.peaks(buffer, 96);
    var grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#ff7a9c');
    grad.addColorStop(0.55, '#a78bfa');
    grad.addColorStop(1, '#67e8f9');
    g.fillStyle = grad;
    var bw = w / peaks.length;
    for (var i = 0; i < peaks.length; i++) {
      var bh = Math.max(3, peaks[i] * h * 0.92);
      g.fillRect(i * bw + 1, (h - bh) / 2, Math.max(1, bw - 2), bh);
    }
  }

  function updateSoundUI() {
    var s = state.sound;
    var has = !!s.buffer;
    $('#soundControls').hidden = !has;
    $$('.melody').forEach(function (m) {
      m.classList.toggle('is-active', s.mode === 'melody' && m.dataset.melody === s.melody);
    });
    if (!has) {
      setSoundStatus('Звук не выбран');
      drawWave(null);
      return;
    }
    var prefix = s.mode === 'voice' ? '🎙 ' : (s.mode === 'melody' ? '🎵 ' : '🎧 ');
    var dur = Math.round(s.buffer.duration);
    var mm = Math.floor(dur / 60);
    var ss = dur % 60;
    var len = mm + ':' + (ss < 10 ? '0' : '') + ss;
    setSoundStatus(prefix + (s.name || 'Звук') + ' · ' + len);
    var gainPct = Math.round((s.gain == null ? 0.8 : s.gain) * 100);
    $('#soundGain').value = gainPct;
    $('#soundGainVal').textContent = gainPct + '%';
    $('#soundLoop').checked = s.loop !== false;
    drawWave(s.buffer);
  }

  function useMelody(id, silent) {
    setSoundStatus('Готовим мелодию…');
    return AudioKit.buildMelody(id, state.duration).then(function (buf) {
      state.sound = {
        mode: 'melody',
        melody: id,
        name: AudioKit.melodyName(id),
        buffer: buf,
        gain: state.sound.gain == null ? 0.8 : state.sound.gain,
        loop: true
      };
      updateSoundUI();
      if (playing) startSound();
      if (!silent) {
        toast('Мелодия «' + state.sound.name + '» добавлена');
        haptic('success');
      }
    }).catch(function (e) {
      updateSoundUI();
      toast(e.message || 'Не удалось создать мелодию', true);
    });
  }

  function useAudioBlob(blob, name, mode) {
    setSoundStatus('Обрабатываем звук…');
    return blob.arrayBuffer().then(function (ab) {
      return AudioKit.decode(ab);
    }).then(function (buf) {
      state.sound = {
        mode: mode || 'file',
        melody: null,
        name: name || 'Звук',
        buffer: buf,
        gain: state.sound.gain == null ? 0.8 : state.sound.gain,
        loop: true
      };
      updateSoundUI();
      if (playing) startSound();
      haptic('success');
    }).catch(function (e) {
      updateSoundUI();
      toast('Не удалось прочитать аудио: ' + (e.message || 'формат не поддерживается'), true);
    });
  }

  function toggleRecording() {
    var label = $('#recordLabel');
    if (AudioKit.rec) {
      AudioKit.stopRecording().then(function (blob) {
        clearInterval(recTimer);
        recTimer = null;
        label.textContent = 'Записать голос';
        $('#soundStatus').classList.remove('is-recording');
        if (!blob || blob.size < 200) {
          toast('Запись слишком короткая', true);
          updateSoundUI();
          return;
        }
        return useAudioBlob(blob, 'Голос', 'voice').then(function () {
          toast('Голос записан');
        });
      }).catch(function (e) {
        toast(e.message || 'Ошибка записи', true);
      });
      return;
    }
    AudioKit.startRecording().then(function () {
      label.textContent = 'Остановить';
      $('#soundStatus').classList.add('is-recording');
      var started = Date.now();
      setSoundStatus('● Запись 0:00');
      recTimer = setInterval(function () {
        var sec = Math.floor((Date.now() - started) / 1000);
        if (sec >= 30) {
          toggleRecording();
          return;
        }
        var ss = sec % 60;
        setSoundStatus('● Запись ' + Math.floor(sec / 60) + ':' + (ss < 10 ? '0' : '') + ss);
      }, 250);
    }).catch(function (e) {
      toast('Микрофон недоступен: ' + (e.message || 'нет доступа'), true);
    });
  }

  $$('.melody').forEach(function (btn) {
    btn.addEventListener('click', function () {
      useMelody(btn.dataset.melody, false);
    });
  });

  $('#btnAudioFile').addEventListener('click', function () { $('#audioFile').click(); });

  $('#audioFile').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) useAudioBlob(file, file.name, 'file');
  });

  $('#btnRecord').addEventListener('click', toggleRecording);

  $('#soundGain').addEventListener('input', function (e) {
    var v = (parseInt(e.target.value, 10) || 0) / 100;
    state.sound.gain = v;
    $('#soundGainVal').textContent = Math.round(v * 100) + '%';
    if (AudioKit.current) {
      try { AudioKit.current.gain.gain.value = v; } catch (err) { /* ignore */ }
    }
  });

  $('#soundLoop').addEventListener('change', function (e) {
    state.sound.loop = e.target.checked;
    if (AudioKit.current) {
      try { AudioKit.current.src.loop = e.target.checked; } catch (err) { /* ignore */ }
    }
  });

  $('#btnSoundRemove').addEventListener('click', function () {
    AudioKit.stop();
    clearInterval(recTimer);
    recTimer = null;
    $('#recordLabel').textContent = 'Записать голос';
    state.sound = {
      mode: 'none', melody: null, name: '', buffer: null,
      gain: state.sound.gain == null ? 0.8 : state.sound.gain, loop: true
    };
    updateSoundUI();
    toast('Звук убран');
  });

  /* ── Анимация ─────────────────────────────────────────────── */

  function syncAnimControls() {
    $$('#particleGrid .particle').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.particles === state.anim.particles);
    });
    $('#density').value = state.anim.density;
    $('#densityVal').textContent = state.anim.density;
    $('#animGlow').checked = state.anim.glow !== false;
    $('#animBg').checked = state.anim.bgMove !== false;
    $$('#durationChips .chip').forEach(function (b) {
      b.classList.toggle('is-active', parseInt(b.dataset.duration, 10) === state.duration);
    });
    $$('#ratioChips .chip').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.ratio === state.ratio);
    });
  }

  $$('#particleGrid .particle').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.anim.particles = btn.dataset.particles;
      syncAnimControls();
      haptic('light');
    });
  });

  $('#density').addEventListener('input', function (e) {
    state.anim.density = parseInt(e.target.value, 10) || 24;
    $('#densityVal').textContent = state.anim.density;
  });

  $('#animGlow').addEventListener('change', function (e) {
    state.anim.glow = e.target.checked;
  });

  $('#animBg').addEventListener('change', function (e) {
    state.anim.bgMove = e.target.checked;
  });

  $$('#durationChips .chip').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.duration = parseInt(btn.dataset.duration, 10) || 4;
      animStart = performance.now();
      pausedAt = 0;
      syncAnimControls();
      if (state.sound.mode === 'melody' && state.sound.melody) {
        useMelody(state.sound.melody, true);
      }
      haptic('light');
    });
  });

  $$('#ratioChips .chip').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.ratio = btn.dataset.ratio;
      syncAnimControls();
      fitCanvas();
      haptic('light');
    });
  });

  /* ── Шаблоны ──────────────────────────────────────────────── */

  var TEMPLATES = {
    birthday: {
      name: 'День рождения',
      c1: '#ffd6a5', c2: '#ff9a9e', angle: 135,
      text: 'С днём\nрождения!', color: '#5b2b3a', font: 'serif', size: 74, y: 0.15,
      particles: 'confetti', density: 40, duration: 5, melody: 'party',
      sticker: '🎂', stickerY: 0.64, stickerSize: 120
    },
    love: {
      name: 'Любовь',
      c1: '#3b0d3a', c2: '#ff5f8f', angle: 145,
      text: 'Люблю\nтебя', color: '#ffffff', font: 'serif', size: 92, y: 0.16,
      particles: 'hearts', density: 26, duration: 4, melody: 'tender',
      sticker: '💌', stickerY: 0.64, stickerSize: 110
    },
    thanks: {
      name: 'Спасибо',
      c1: '#a8edea', c2: '#fed6e3', angle: 125,
      text: 'Спасибо\nза всё', color: '#3d2b45', font: 'serif', size: 78, y: 0.17,
      particles: 'sparkles', density: 28, duration: 4, melody: 'calm',
      sticker: '🤍', stickerY: 0.65, stickerSize: 100
    },
    newyear: {
      name: 'Новый год',
      c1: '#0f0c29', c2: '#6a3093', angle: 160,
      text: 'С Новым\nгодом!', color: '#ffffff', font: 'serif', size: 80, y: 0.14,
      particles: 'snow', density: 46, duration: 5, melody: 'magic',
      sticker: '❄️', stickerY: 0.64, stickerSize: 120
    },
    justbecause: {
      name: 'Просто так',
      c1: '#e0c3fc', c2: '#8ec5fc', angle: 150,
      text: 'Просто так\n🌷', color: '#33264a', font: 'serif', size: 74, y: 0.18,
      particles: 'petals', density: 30, duration: 4, melody: 'tender',
      sticker: '🦋', stickerY: 0.64, stickerSize: 110, stickerRot: 12
    }
  };

  function applyTemplate(key) {
    var tpl = TEMPLATES[key];
    if (!tpl) return;
    state.bg = {
      mode: 'gradient', c1: tpl.c1, c2: tpl.c2, angle: tpl.angle || 135,
      img: null, dim: 0.15, blur: 0
    };
    state.texts = [{
      id: uid(), text: tpl.text, x: 0.5, y: tpl.y, size: tpl.size, color: tpl.color,
      font: tpl.font || 'serif', weight: 700, align: 'center', anim: 'pop', shadow: true
    }];
    state.stickers = tpl.sticker ? [{
      id: uid(), emoji: tpl.sticker, x: 0.5, y: tpl.stickerY == null ? 0.66 : tpl.stickerY,
      size: tpl.stickerSize || 110, rot: tpl.stickerRot || 0
    }] : [];
    state.anim.particles = tpl.particles || 'none';
    state.anim.density = tpl.density || 28;
    state.duration = tpl.duration || 4;
    state.selection = null;
    animStart = performance.now();
    pausedAt = 0;
    syncAll();
    if (tpl.melody) useMelody(tpl.melody, true);
    toast('Шаблон «' + tpl.name + '» применён');
    haptic('success');
  }

  $$('.template').forEach(function (btn) {
    btn.addEventListener('click', function () { applyTemplate(btn.dataset.template); });
  });

  $('#btnTemplates').addEventListener('click', function () {
    setTab('bg');
    var el = $('#templates');
    if (el && el.scrollIntoView) {
      try { el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) { /* ignore */ }
    }
  });

  function resetAll() {
    AudioKit.stop();
    clearInterval(recTimer);
    recTimer = null;
    $('#recordLabel').textContent = 'Записать голос';
    $('#soundStatus').classList.remove('is-recording');
    state.ratio = '4:5';
    state.bg = {
      mode: 'gradient', c1: '#2b1055', c2: '#ff7eb3', angle: 135,
      img: null, dim: 0.15, blur: 0
    };
    state.photo = null;
    state.texts = [{
      id: uid(), text: 'Самому\nлюбимому', x: 0.5, y: 0.17, size: 84, color: '#ffffff',
      font: 'serif', weight: 700, align: 'center', anim: 'pop', shadow: true
    }];
    state.stickers = [];
    state.anim = { particles: 'sparkles', density: 26, glow: true, bgMove: true };
    state.duration = 4;
    state.sound = { mode: 'none', melody: null, name: '', buffer: null, gain: 0.8, loop: true };
    state.selection = null;
    animStart = performance.now();
    pausedAt = 0;
    syncAll();
    fitCanvas();
    setTab('bg');
    toast('Всё сброшено');
  }

  $('#btnReset').addEventListener('click', resetAll);

  function syncAll() {
    syncBgControls();
    syncAnimControls();
    syncSelection();
    updateSoundUI();
  }

  /* ── Перетаскивание файлов на сцену ───────────────────────── */

  stage.addEventListener('dragover', function (e) { e.preventDefault(); });
  stage.addEventListener('drop', function (e) {
    e.preventDefault();
    var files = e.dataTransfer && e.dataTransfer.files;
    if (!files || !files.length) return;
    var f = files[0];
    if (f.type && f.type.indexOf('audio/') === 0) {
      useAudioBlob(f, f.name, 'file');
    } else if ((f.type && f.type.indexOf('image/') === 0) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name || '')) {
      handlePhotoFile(f);
    } else {
      toast('Поддерживаются изображения и аудио', true);
    }
  });

  /* ── Экспорт ──────────────────────────────────────────────── */

  var exportBlob = null;
  var exportName = '';
  var exportKind = '';
  var previewUrl = null;

  function stamp() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return '' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' +
      p(d.getHours()) + p(d.getMinutes());
  }

  function extFromMime(mime) {
    if (!mime) return 'webm';
    if (mime.indexOf('mp4') >= 0) return 'mp4';
    if (mime.indexOf('webm') >= 0) return 'webm';
    if (mime.indexOf('ogg') >= 0) return 'ogg';
    return 'webm';
  }

  function pickVideoMime() {
    if (!window.MediaRecorder) return '';
    var list = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm'
    ];
    for (var i = 0; i < list.length; i++) {
      try {
        if (MediaRecorder.isTypeSupported(list[i])) return list[i];
      } catch (e) { /* ignore */ }
    }
    return '';
  }

  function exportGIF() {
    var d = RATIOS[state.ratio];
    var W = 320;
    var H = Math.round(W * d[1] / d[0] / 2) * 2;
    var fps = 10;
    var total = Math.max(2, Math.round(state.duration * fps));
    var c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    var cx = c.getContext('2d', { willReadFrequently: true });
    var frames = [];

    var chain = Promise.resolve();
    for (var i = 0; i < total; i++) {
      (function (index) {
        chain = chain.then(function () {
          var t = index / fps;
          Renderer.render(cx, W, H, t, state, { editing: false });
          frames.push({ data: cx.getImageData(0, 0, W, H).data });
          setProgress((index + 1) / total * 0.45, 'Рисуем кадр ' + (index + 1) + ' из ' + total);
          return pause(0);
        });
      })(i);
    }

    return chain.then(function () {
      setProgress(0.45, 'Строим палитру…');
      return GIF.encode({
        width: W,
        height: H,
        frames: frames,
        delay: Math.round(100 / fps),
        onProgress: function (p) {
          setProgress(0.45 + p * 0.55, 'Сжимаем GIF… ' + Math.round(p * 100) + '%');
        }
      });
    }).then(function (bytes) {
      return new Blob([bytes], { type: 'image/gif' });
    });
  }

  function exportVideo() {
    if (!window.MediaRecorder) {
      return Promise.reject(new Error('Браузер не поддерживает запись видео. Используйте GIF или PNG.'));
    }
    var d = RATIOS[state.ratio];
    var W = 540;
    var H = Math.round(W * d[1] / d[0] / 2) * 2;
    var c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    var cx = c.getContext('2d');
    var fps = 30;

    if (!c.captureStream) {
      return Promise.reject(new Error('Браузер не поддерживает захват canvas. Используйте GIF.'));
    }

    var stream = c.captureStream(fps);
    var audioCtx = null;
    var srcNode = null;
    var gainNode = null;
    var dest = null;

    if (state.sound.buffer) {
      try {
        audioCtx = AudioKit.ensure();
        dest = audioCtx.createMediaStreamDestination();
        srcNode = audioCtx.createBufferSource();
        srcNode.buffer = state.sound.buffer;
        srcNode.loop = state.sound.loop !== false;
        gainNode = audioCtx.createGain();
        gainNode.gain.value = state.sound.gain == null ? 0.8 : state.sound.gain;
        srcNode.connect(gainNode);
        gainNode.connect(dest);
        var tracks = dest.stream.getAudioTracks();
        for (var i = 0; i < tracks.length; i++) stream.addTrack(tracks[i]);
      } catch (e) {
        srcNode = null;
      }
    }

    var mime = pickVideoMime();
    var rec;
    try {
      rec = new MediaRecorder(stream, mime ? {
        mimeType: mime,
        videoBitsPerSecond: 6000000,
        audioBitsPerSecond: 128000
      } : undefined);
    } catch (e) {
      try { rec = new MediaRecorder(stream); } catch (e2) {
        return Promise.reject(new Error('Не удалось запустить запись видео'));
      }
    }

    var chunks = [];
    rec.ondataavailable = function (e) {
      if (e.data && e.data.size) chunks.push(e.data);
    };
    var stopped = new Promise(function (resolve) { rec.onstop = resolve; });

    rec.start(100);
    if (srcNode) {
      try { srcNode.start(); } catch (e) { /* ignore */ }
    }

    var start = performance.now();
    return new Promise(function (resolve) {
      function frame(now) {
        var t = (now - start) / 1000;
        if (t >= state.duration) {
          Renderer.render(cx, W, H, Math.max(0, state.duration - 0.02), state, { editing: false });
          setTimeout(resolve, 180);
          return;
        }
        Renderer.render(cx, W, H, t, state, { editing: false });
        setProgress(t / state.duration, 'Записываем видео… ' + Math.round(t / state.duration * 100) + '%');
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    }).then(function () {
      try { rec.stop(); } catch (e) { /* ignore */ }
      if (srcNode) {
        try { srcNode.stop(); } catch (e) { /* ignore */ }
      }
      stream.getTracks().forEach(function (tr) { tr.stop(); });
      return stopped;
    }).then(function () {
      var type = rec.mimeType || mime || 'video/webm';
      return new Blob(chunks, { type: type });
    });
  }

  function exportPNG() {
    var d = RATIOS[state.ratio];
    var W = 1080;
    var H = Math.round(W * d[1] / d[0]);
    var c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    var cx = c.getContext('2d');
    var t = Math.max(0, Math.min(state.duration * 0.7, state.duration - 0.05));
    Renderer.render(cx, W, H, t, state, { editing: false });
    return new Promise(function (resolve, reject) {
      if (!c.toBlob) {
        reject(new Error('Браузер не поддерживает сохранение PNG'));
        return;
      }
      c.toBlob(function (blob) {
        if (blob) resolve(blob);
        else reject(new Error('Не удалось сохранить PNG'));
      }, 'image/png');
    });
  }

  function setProgress(p, text) {
    $('#progressBar').style.width = Math.round(clamp(p, 0, 1) * 100) + '%';
    if (text) $('#progressText').textContent = text;
  }

  function showPick() {
    $('#exportPick').hidden = false;
    $('#exportProgress').hidden = true;
    $('#exportResult').hidden = true;
  }

  function showProgress() {
    $('#exportPick').hidden = true;
    $('#exportProgress').hidden = false;
    $('#exportResult').hidden = true;
    setProgress(0, 'Готовим кадры');
  }

  function canShareFiles(blob, filename) {
    try {
      if (!navigator.canShare || !window.File) return false;
      var file = new File([blob], filename, { type: blob.type });
      return navigator.canShare({ files: [file] });
    } catch (e) {
      return false;
    }
  }

  function showResult(blob, filename, kind) {
    exportBlob = blob;
    exportName = filename;
    exportKind = kind;

    $('#exportPick').hidden = true;
    $('#exportProgress').hidden = true;
    $('#exportResult').hidden = false;

    var preview = $('#resultPreview');
    preview.innerHTML = '';
    if (previewUrl) {
      try { URL.revokeObjectURL(previewUrl); } catch (e) { /* ignore */ }
      previewUrl = null;
    }
    previewUrl = URL.createObjectURL(blob);

    if (kind === 'video') {
      var v = document.createElement('video');
      v.src = previewUrl;
      v.controls = true;
      v.loop = true;
      v.muted = true;
      v.playsInline = true;
      v.autoplay = true;
      preview.appendChild(v);
      try {
        var maybe = v.play();
        if (maybe && maybe.catch) maybe.catch(function () {});
      } catch (e) { /* ignore */ }
    } else {
      var img = document.createElement('img');
      img.src = previewUrl;
      img.alt = 'Готовая открытка';
      preview.appendChild(img);
    }

    var kb = blob.size / 1024;
    var size = kb > 1024 ? (kb / 1024).toFixed(1) + ' МБ' : Math.max(1, Math.round(kb)) + ' КБ';
    $('#resultMeta').textContent = filename + ' · ' + size;

    $('#btnShareTg').hidden = false;
    $('#btnNativeShare').hidden = false;
    $('#btnDownload').hidden = false;

    var canShare = canShareFiles(blob, filename);
    var what = kind === 'gif' ? 'GIF-анимацию' : (kind === 'video' ? 'видео со звуком' : 'картинку');
    if (canShare) {
      setShareHint('Нажмите «Отправить в Telegram» — откроется меню «Поделиться». Выберите чат Telegram, WhatsApp, VK или любой другой мессенджер — ' + what + ' отправится файлом.', false);
    } else {
      setShareHint('На этом устройстве меню «Поделиться» недоступно: файл скачается в «Загрузки», после чего прикрепите его к сообщению в Telegram (📎 → Файл) или другом мессенджере.', false);
    }
    haptic('success');
  }

  function setShareHint(text, active) {
    var el = $('#shareHint');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-active', !!active);
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    try { a.click(); } catch (e) { /* ignore */ }
    setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1500);
  }

  var SHARE_CAPTION = 'Тебе открытка 💌';

  function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
      }
    } catch (e) { /* ignore */ }
    return Promise.resolve(false);
  }

  // Запасной вариант, если системное меню «Поделиться» недоступно:
  // скачиваем файл, копируем подпись и показываем, что делать дальше.
  function shareFallback(blob, filename, channel) {
    downloadBlob(blob, filename);
    haptic('warning');
    var msg = channel === 'tg'
      ? 'Файл скачан в «Загрузки». В Telegram прикрепите его к сообщению: 📎 → Файл (на компьютере можно просто перетащить в чат).'
      : 'Файл скачан в «Загрузки». Отправьте его в WhatsApp, VK, почту или любой другой мессенджер.';
    copyText(SHARE_CAPTION).then(function (ok) {
      setShareHint(msg + (ok ? ' Подпись «' + SHARE_CAPTION + '» уже скопирована в буфер обмена.' : ''), true);
      toast(ok ? 'Файл скачан, подпись скопирована' : 'Файл скачан — отправьте его в мессенджере');
    });
    return Promise.resolve();
  }

  function shareBlob(blob, filename, channel) {
    if (!blob) return Promise.resolve();
    var file = null;
    try {
      if (window.File) file = new File([blob], filename, { type: blob.type });
    } catch (e) { file = null; }

    var can = false;
    if (file && navigator.share && navigator.canShare) {
      try { can = navigator.canShare({ files: [file] }); } catch (e) { can = false; }
    }

    if (can) {
      var req;
      try {
        req = navigator.share({
          files: [file],
          title: 'Открытка',
          text: SHARE_CAPTION
        });
      } catch (e) { req = null; }
      if (req && req.then) {
        return req.then(function () {
          haptic('success');
          setShareHint('Открытка отправлена! Можно сделать ещё одну или закрыть окно.', true);
        }).catch(function (err) {
          if (err && err.name === 'AbortError') return;
          shareFallback(blob, filename, channel);
        });
      }
    }
    return shareFallback(blob, filename, channel);
  }

  function runExport(kind) {
    showProgress();
    setProgress(0, 'Готовим кадры');
    var start = Promise.resolve();
    if (document.fonts && document.fonts.ready) {
      start = document.fonts.ready.catch(function () {});
    }
    start.then(function () {
      if (kind === 'gif') return exportGIF();
      if (kind === 'video') return exportVideo();
      return exportPNG();
    }).then(function (blob) {
      if (!blob || !blob.size) throw new Error('Не удалось собрать файл');
      if (kind === 'gif') showResult(blob, 'otkrytka-' + stamp() + '.gif', 'gif');
      else if (kind === 'video') showResult(blob, 'otkrytka-' + stamp() + '.' + extFromMime(blob.type), 'video');
      else showResult(blob, 'otkrytka-' + stamp() + '.png', 'png');
    }).catch(function (e) {
      showPick();
      toast((e && e.message) || 'Не удалось собрать открытку', true);
    });
  }

  /* ── Модалка ──────────────────────────────────────────────── */

  function openModal() {
    $('#modal').hidden = false;
    showPick();
    haptic('light');
  }

  function closeModal() {
    $('#modal').hidden = true;
  }

  $('#btnShare').addEventListener('click', openModal);
  $('#modalClose').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', function (e) {
    if (e.target === $('#modal')) closeModal();
  });

  $$('.export-option').forEach(function (btn) {
    btn.addEventListener('click', function () {
      runExport(btn.dataset.format);
    });
  });

  $('#btnDownload').addEventListener('click', function () {
    if (exportBlob) downloadBlob(exportBlob, exportName);
  });

  $('#btnShareTg').addEventListener('click', function () {
    if (exportBlob) shareBlob(exportBlob, exportName, 'tg');
  });

  $('#btnNativeShare').addEventListener('click', function () {
    if (exportBlob) shareBlob(exportBlob, exportName, 'other');
  });

  $('#btnAgain').addEventListener('click', function () {
    showPick();
  });

  $('#btnPlay').addEventListener('click', function () {
    setPlaying(!playing);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
  });

  /* ── Старт ────────────────────────────────────────────────── */

  function initTelegram() {
    if (!tg) return;
    try {
      if (tg.ready) tg.ready();
      if (tg.expand) tg.expand();
      if (tg.setHeaderColor) tg.setHeaderColor('#07060d');
      if (tg.setBackgroundColor) tg.setBackgroundColor('#07060d');
      if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
      if (tg.enableClosingConfirmation) tg.enableClosingConfirmation();
    } catch (e) { /* вне Telegram */ }
  }

  buildEmojiGrid();
  syncAll();
  fitCanvas();
  setTab('bg');
  initTelegram();
  requestAnimationFrame(fitCanvas);
  setTimeout(fitCanvas, 350);

})();
