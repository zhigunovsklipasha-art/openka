/* Аудио-движок: синтез встроенных мелодий, импорт любых форматов,
   запись голоса, проигрывание и волна для интерфейса. */
(function (global) {
  'use strict';

  /* Мелодии описаны нотами MIDI: [нота, доля начала, длительность в долях].
     Всё синтезируется локально — никаких платных сервисов и загрузок. */
  var MELODIES = {
    tender: {
      name: 'Нежность',
      bpm: 120,
      pad: [[48, 52, 55, 59], [45, 48, 52, 55]],
      lead: [[72, 0, 1], [76, 1, 1], [79, 2, 1.5], [76, 3.5, 0.5], [74, 4, 1], [72, 5, 2], [79, 7, 1]],
      leadLen: 8,
      padWave: 'triangle',
      leadWave: 'sine'
    },
    party: {
      name: 'Праздник',
      bpm: 120,
      pad: [[48, 52, 55, 60], [53, 57, 60, 65]],
      lead: [[72, 0, 0.5], [76, 0.5, 0.5], [79, 1, 0.5], [84, 1.5, 1], [79, 2.5, 0.5], [76, 3, 0.5], [79, 3.5, 0.5], [84, 4, 0.5], [81, 4.5, 0.5], [79, 5, 0.5], [76, 5.5, 0.5], [72, 6, 1], [74, 7, 1]],
      leadLen: 8,
      padWave: 'triangle',
      leadWave: 'triangle',
      kick: true
    },
    magic: {
      name: 'Волшебство',
      bpm: 100,
      pad: [[60, 64, 67, 71], [57, 60, 64, 67]],
      lead: [[84, 0, 1], [88, 1, 1], [91, 2, 2], [88, 4, 1], [86, 5, 1], [84, 6, 2]],
      leadLen: 8,
      padWave: 'sine',
      leadWave: 'sine',
      sparkle: true
    },
    calm: {
      name: 'Тёплый вечер',
      bpm: 90,
      pad: [[45, 52, 57, 60], [41, 48, 53, 57]],
      lead: [[69, 0, 2], [72, 2, 2], [76, 4, 2], [74, 6, 2]],
      leadLen: 8,
      padWave: 'sine',
      leadWave: 'triangle'
    }
  };

  var cache = {};

  function midiToFreq(n) {
    return 440 * Math.pow(2, (n - 69) / 12);
  }

  function renderMelody(id, duration) {
    var def = MELODIES[id];
    if (!def) return Promise.reject(new Error('Неизвестная мелодия'));

    var Offline = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    if (!Offline) return Promise.reject(new Error('Браузер не поддерживает Web Audio'));

    var sampleRate = 44100;
    var length = Math.max(1, Math.ceil(duration * sampleRate));
    var ctx = new Offline(2, length, sampleRate);

    var master = ctx.createGain();
    master.gain.value = 0.8;

    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    master.connect(comp);
    comp.connect(ctx.destination);

    /* мягкая задержка вместо реверба */
    var delay = ctx.createDelay(1.0);
    delay.delayTime.value = 0.34;
    var feedback = ctx.createGain();
    feedback.gain.value = 0.3;
    var wet = ctx.createGain();
    wet.gain.value = 0.22;
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(master);

    var send = ctx.createGain();
    send.gain.value = 0.4;
    send.connect(delay);

    var padBus = ctx.createGain();
    padBus.gain.value = 1;
    var padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 2200;
    padBus.connect(padFilter);
    padFilter.connect(master);

    var leadBus = ctx.createGain();
    leadBus.gain.value = 1;
    leadBus.connect(master);
    leadBus.connect(send);

    var beat = 60 / def.bpm;
    var chordDur = beat * 4;

    function padVoice(midi, start, dur, vol) {
      if (start >= duration) return;
      var t0 = start;
      var t1 = Math.min(duration + 0.4, start + dur);
      var oscA = ctx.createOscillator();
      var oscB = ctx.createOscillator();
      oscA.type = def.padWave;
      oscB.type = def.padWave;
      oscA.frequency.value = midiToFreq(midi);
      oscB.frequency.value = midiToFreq(midi);
      oscA.detune.value = -5;
      oscB.detune.value = 5;
      var gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.45, (t1 - t0) * 0.3));
      gain.gain.setValueAtTime(vol, Math.max(t0 + 0.5, t1 - 0.5));
      gain.gain.linearRampToValueAtTime(0.0001, t1);
      oscA.connect(gain);
      oscB.connect(gain);
      gain.connect(padBus);
      oscA.start(t0);
      oscB.start(t0);
      oscA.stop(t1 + 0.05);
      oscB.stop(t1 + 0.05);
    }

    function leadVoice(midi, start, dur, vol, wave) {
      if (start >= duration) return;
      var t0 = start;
      var t1 = Math.min(duration + 0.3, start + Math.max(0.12, dur));
      var osc = ctx.createOscillator();
      osc.type = wave;
      osc.frequency.value = midiToFreq(midi);
      var gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t1);
      osc.connect(gain);
      gain.connect(leadBus);
      osc.start(t0);
      osc.stop(t1 + 0.05);
    }

    function bassVoice(midi, start, dur) {
      if (start >= duration) return;
      var t0 = start;
      var t1 = Math.min(duration + 0.4, start + dur);
      var osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = midiToFreq(midi);
      var gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(0.12, t0 + 0.12);
      gain.gain.linearRampToValueAtTime(0.0001, t1);
      osc.connect(gain);
      gain.connect(master);
      osc.start(t0);
      osc.stop(t1 + 0.05);
    }

    function kickVoice(start) {
      if (start >= duration) return;
      var t0 = start;
      var osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(130, t0);
      osc.frequency.exponentialRampToValueAtTime(45, t0 + 0.16);
      var gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
      osc.connect(gain);
      gain.connect(master);
      osc.start(t0);
      osc.stop(t0 + 0.24);
    }

    /* аккорды и бас */
    var chordIndex = 0;
    for (var start = 0; start < duration; start += chordDur) {
      var chord = def.pad[chordIndex % def.pad.length];
      for (var i = 0; i < chord.length; i++) {
        padVoice(chord[i], start, chordDur * 1.02, 0.05);
      }
      bassVoice(chord[0] - 12, start, chordDur);
      if (def.kick) {
        kickVoice(start);
        kickVoice(start + beat * 2);
      }
      chordIndex++;
    }

    /* ведущая линия */
    var leadLen = (def.leadLen || 8) * beat;
    var offset = 0;
    var guard = 0;
    while (offset < duration && guard++ < 64) {
      for (var j = 0; j < def.lead.length; j++) {
        var ev = def.lead[j];
        var t = offset + ev[1] * beat;
        if (t >= duration) break;
        leadVoice(ev[0], t, ev[2] * beat, 0.15, def.leadWave);
        if (def.sparkle) {
          leadVoice(ev[0] + 12, t + 0.01, ev[2] * beat * 0.8, 0.05, 'sine');
        }
      }
      offset += leadLen;
    }

    return ctx.startRendering();
  }

  var AudioKit = {
    ctx: null,
    current: null,
    rec: null,

    ensure: function () {
      if (!this.ctx) {
        var AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) throw new Error('Браузер не поддерживает Web Audio');
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(function () {});
      }
      return this.ctx;
    },

    decode: function (arrayBuffer) {
      var ctx = this.ensure();
      return new Promise(function (resolve, reject) {
        var maybe = ctx.decodeAudioData(arrayBuffer, resolve, reject);
        if (maybe && typeof maybe.then === 'function') {
          maybe.then(resolve, reject);
        }
      });
    },

    buildMelody: function (id, duration) {
      var key = id + ':' + duration;
      if (cache[key]) return Promise.resolve(cache[key]);
      return renderMelody(id, duration).then(function (buffer) {
        cache[key] = buffer;
        return buffer;
      });
    },

    melodyName: function (id) {
      return MELODIES[id] ? MELODIES[id].name : '';
    },

    play: function (buffer, opts) {
      opts = opts || {};
      this.stop();
      var ctx = this.ensure();
      var src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = opts.loop !== false;
      var gain = ctx.createGain();
      gain.gain.value = opts.gain == null ? 1 : opts.gain;
      src.connect(gain);
      gain.connect(opts.destination || ctx.destination);
      src.start(0);
      this.current = { src: src, gain: gain };
      return this.current;
    },

    stop: function () {
      var cur = this.current;
      if (!cur) return;
      this.current = null;
      try {
        var now = this.ctx.currentTime;
        cur.gain.gain.cancelScheduledValues(now);
        cur.gain.gain.setValueAtTime(cur.gain.gain.value, now);
        cur.gain.gain.linearRampToValueAtTime(0, now + 0.06);
        cur.src.stop(now + 0.09);
      } catch (e) { /* уже остановлен */ }
    },

    peaks: function (buffer, count) {
      var data = buffer.getChannelData(0);
      var block = Math.max(1, Math.floor(data.length / count));
      var out = new Float32Array(count);
      for (var i = 0; i < count; i++) {
        var start = i * block;
        var end = Math.min(data.length, start + block);
        var max = 0;
        for (var j = start; j < end; j += 3) {
          var v = Math.abs(data[j]);
          if (v > max) max = v;
        }
        out[i] = max;
      }
      return out;
    },

    startRecording: function () {
      if (!global.navigator || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return Promise.reject(new Error('Микрофон недоступен'));
      }
      if (!global.MediaRecorder) {
        return Promise.reject(new Error('Браузер не поддерживает запись'));
      }
      var self = this;
      return navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        var candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
        var mime = '';
        for (var i = 0; i < candidates.length; i++) {
          if (MediaRecorder.isTypeSupported(candidates[i])) { mime = candidates[i]; break; }
        }
        var rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        var chunks = [];
        rec.ondataavailable = function (e) {
          if (e.data && e.data.size) chunks.push(e.data);
        };
        rec.start();
        self.rec = { rec: rec, stream: stream, chunks: chunks, startedAt: Date.now() };
        return self.rec;
      });
    },

    stopRecording: function () {
      var r = this.rec;
      if (!r) return Promise.reject(new Error('Запись не начата'));
      this.rec = null;
      return new Promise(function (resolve) {
        function finish() {
          r.stream.getTracks().forEach(function (t) { t.stop(); });
          resolve(new Blob(r.chunks, { type: r.rec.mimeType || 'audio/webm' }));
        }
        r.rec.onstop = finish;
        try { r.rec.stop(); } catch (e) { finish(); }
      });
    },

    cancelRecording: function () {
      var r = this.rec;
      this.rec = null;
      if (!r) return;
      try { r.rec.stop(); } catch (e) {}
      r.stream.getTracks().forEach(function (t) { t.stop(); });
    }
  };

  global.AudioKit = AudioKit;
  global.MELODIES = MELODIES;
})(typeof window !== 'undefined' ? window : globalThis);
