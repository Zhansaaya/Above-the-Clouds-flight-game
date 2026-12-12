/* Fully procedural Web Audio soundscape — no audio files needed:
 * altitude/speed wind, rain + droplets, thunder with distance delay, snowstorm
 * howl, a quiet night shimmer, muffling inside clouds, and generative ambient
 * music whose harmony follows the time of day and never restarts. */
'use strict';

(function (ATC) {
  const M = ATC.M;

  function noiseBuffer(ctx, type, seconds = 4) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (type === 'white') d[i] = w * 0.5;
      else if (type === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      } else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    }
    // crossfade the loop seam
    const fade = Math.floor(ctx.sampleRate * 0.05);
    for (let i = 0; i < fade; i++) { const t = i / fade; d[len - fade + i] = d[len - fade + i] * (1 - t) + d[i] * t; }
    return buf;
  }

  function impulse(ctx, seconds = 4.5, decay = 2.8) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);
  // chords as MIDI notes (pad voicings); day: D lydian-ish warmth, night: D dorian / minor colours
  const DAY = [[50, 57, 64, 66, 69], [47, 55, 62, 66, 71], [47, 54, 62, 64, 69], [49, 57, 64, 66, 71], [52, 59, 62, 66, 71], [43, 55, 62, 66, 69]];
  const NIGHT = [[50, 57, 60, 64, 65], [46, 53, 62, 65, 69], [45, 53, 60, 64, 67], [43, 50, 58, 62, 65], [45, 52, 60, 64, 67]];
  const PENT_DAY = [62, 64, 66, 69, 71, 74, 76, 78, 81];
  const PENT_NIGHT = [62, 64, 65, 69, 72, 74, 76, 77, 81];

  class AudioManager {
    constructor() {
      this.ctx = null;
      this.vol = { music: 0.55, ambient: 0.8 };
      this.nextChord = 0;
      this.chordIdx = 0;
      this.dropTimer = 0;
      this.state = { night: 0 };
      ATC.Bus.on('lightning', (e) => this.thunder(e.distance, e.power));
    }

    start() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = this.ctx = new AC();
      const master = ctx.createGain(); master.gain.value = 0.0;
      master.gain.setTargetAtTime(0.9, ctx.currentTime, 2.5);
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 3;
      master.connect(comp); comp.connect(ctx.destination);
      this.master = master;

      this.musicBus = ctx.createGain(); this.musicBus.gain.value = this.vol.music;
      this.musicFilter = ctx.createBiquadFilter(); this.musicFilter.type = 'lowpass'; this.musicFilter.frequency.value = 5000;
      this.musicBus.connect(this.musicFilter); this.musicFilter.connect(master);

      this.ambBus = ctx.createGain(); this.ambBus.gain.value = this.vol.ambient;
      this.muffle = ctx.createBiquadFilter(); this.muffle.type = 'lowpass'; this.muffle.frequency.value = 16000;
      this.ambBus.connect(this.muffle); this.muffle.connect(master);

      this.reverb = ctx.createConvolver(); this.reverb.buffer = impulse(ctx);
      this.reverbGain = ctx.createGain(); this.reverbGain.gain.value = 0.55;
      this.reverb.connect(this.reverbGain); this.reverbGain.connect(this.musicBus);

      this.buf = { white: noiseBuffer(ctx, 'white'), pink: noiseBuffer(ctx, 'pink'), brown: noiseBuffer(ctx, 'brown') };

      const layer = (type, filters, out = this.ambBus) => {
        const src = ctx.createBufferSource(); src.buffer = this.buf[type]; src.loop = true;
        src.loopStart = Math.random(); src.playbackRate.value = 0.97 + Math.random() * 0.06;
        let node = src;
        const fs = filters.map(([t, f, q]) => {
          const b = ctx.createBiquadFilter(); b.type = t; b.frequency.value = f; if (q) b.Q.value = q;
          node.connect(b); node = b; return b;
        });
        const g = ctx.createGain(); g.gain.value = 0; node.connect(g); g.connect(out);
        src.start(ctx.currentTime + Math.random() * 0.1);
        return { src, f: fs, g };
      };
      this.L = {
        wind: layer('pink', [['bandpass', 420, 0.6]]),
        whistle: layer('white', [['bandpass', 1700, 5]]),
        rain: layer('white', [['highpass', 900], ['lowpass', 7000]]),
        rainLow: layer('brown', [['lowpass', 380]]),
        howl: layer('pink', [['bandpass', 850, 7]]),
        cloud: layer('brown', [['lowpass', 260]]),
      };
      // quiet night shimmer: two very soft high sines with slow tremolo
      this.night = ctx.createGain(); this.night.gain.value = 0; this.night.connect(this.ambBus);
      [2349.3, 3135.9, 1567.9].forEach((f, i) => {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
        const g = ctx.createGain(); g.gain.value = 0.006;
        const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05 + i * 0.031;
        const lg = ctx.createGain(); lg.gain.value = 0.006; lfo.connect(lg); lg.connect(g.gain);
        o.connect(g); g.connect(this.night); o.start(); lfo.start();
      });
      this.nextChord = ctx.currentTime + 1.0;
    }

    setVolumes(music, ambient) {
      this.vol.music = music; this.vol.ambient = ambient;
      if (!this.ctx) return;
      this.musicBus.gain.setTargetAtTime(music, this.ctx.currentTime, 0.3);
      this.ambBus.gain.setTargetAtTime(ambient, this.ctx.currentTime, 0.3);
    }

    _set(param, v, tc = 0.6) { param.setTargetAtTime(v, this.ctx.currentTime, tc); }

    /** @param {Object} s {speed, altitude, inCloud, rain, snow, wind, storm, night, sunElev, paused} */
    update(dt, s) {
      if (!this.ctx) return;
      this.state = s;
      const L = this.L, t = this.ctx.currentTime;
      const spd = M.smoothstep(0, 380, s.speed);
      const alt = M.smoothstep(500, 7000, s.altitude);
      const gust = 0.75 + 0.25 * Math.sin(t * 0.31) * Math.sin(t * 0.13 + 1.2);
      const wind = (0.05 + 0.1 * alt + 0.35 * spd + 0.25 * M.smoothstep(5, 45, s.wind)) * gust;
      this._set(L.wind.g.gain, wind * 0.9);
      this._set(L.wind.f[0].frequency, 300 + 900 * spd + 200 * gust);
      this._set(L.whistle.g.gain, (0.02 * spd + 0.05 * spd * spd + 0.04 * M.smoothstep(25, 50, s.wind)) * gust);
      this._set(L.whistle.f[0].frequency, 1300 + 1400 * spd);
      this._set(L.rain.g.gain, s.rain * 0.22);
      this._set(L.rainLow.g.gain, s.rain * 0.18 + s.storm * 0.12);
      this._set(L.howl.g.gain, s.snow * 0.12 * (0.6 + 0.4 * gust) + M.smoothstep(25, 50, s.wind) * 0.05);
      this._set(L.howl.f[0].frequency, 650 + 400 * Math.sin(t * 0.17) + 200 * gust);
      this._set(L.cloud.g.gain, s.inCloud * (0.25 + 0.3 * spd));
      this._set(this.night.gain, s.night * 0.9);
      this._set(this.muffle.frequency, M.lerp(16000, 1100, M.smoothstep(0.05, 0.8, s.inCloud)), 0.4);
      const bright = 1400 + 4200 * M.smoothstep(-10, 25, s.sunElev);
      this._set(this.musicFilter.frequency, bright * (1 - 0.55 * s.inCloud), 1.5);

      // rain droplets close by
      if (s.rain > 0.05) {
        this.dropTimer -= dt;
        while (this.dropTimer <= 0) { this._drop(s.rain); this.dropTimer += 0.04 + Math.random() * 0.25 / s.rain; }
      }
      this._music();
    }

    _drop(amount) {
      const ctx = this.ctx, t = ctx.currentTime + Math.random() * 0.05;
      const src = ctx.createBufferSource(); src.buffer = this.buf.white; src.loopStart = 0;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2500 + Math.random() * 4500; bp.Q.value = 6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05 * amount * Math.random(), t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      src.connect(bp); bp.connect(g); g.connect(this.ambBus);
      src.start(t, Math.random() * 3, 0.08);
    }

    thunder(distance, power) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      const delay = M.clamp(distance / 343, 0.4, 9);
      const t = ctx.currentTime + delay;
      const near = M.smoothstep(9000, 1500, distance);
      const amp = (0.35 + 0.65 * near) * power;
      const src = ctx.createBufferSource(); src.buffer = this.buf.brown;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.setValueAtTime(700 + 900 * near, t);
      lp.frequency.exponentialRampToValueAtTime(110, t + 5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.9 * amp, t + 0.08 + (1 - near) * 0.5);
      g.gain.setTargetAtTime(0.35 * amp, t + 0.6, 0.5);
      g.gain.setTargetAtTime(0.0001, t + 2.2 + Math.random(), 1.4);
      src.connect(lp); lp.connect(g); g.connect(this.ambBus);
      src.start(t, Math.random() * 2); src.stop(t + 9);
      if (near > 0.3) {
        const c = ctx.createBufferSource(); c.buffer = this.buf.white;
        const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1500;
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.0001, t); cg.gain.exponentialRampToValueAtTime(0.25 * near * power, t + 0.01);
        cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
        c.connect(hp); hp.connect(cg); cg.connect(this.ambBus); c.start(t); c.stop(t + 0.7);
      }
    }

    /** generative ambient pad + sparse bell melody, scheduled a little ahead */
    _music() {
      const ctx = this.ctx;
      if (ctx.currentTime < this.nextChord - 0.6) return;
      const night = this.state.night > 0.5;
      const set = night ? NIGHT : DAY;
      this.chordIdx = (this.chordIdx + 1 + Math.floor(Math.random() * 2)) % set.length;
      const chord = set[this.chordIdx];
      const t = this.nextChord, dur = 10 + Math.random() * 3;
      chord.forEach((n, i) => this._padVoice(NOTE(n), t + i * 0.12, dur, i === 0 ? 0.05 : 0.032));
      const scale = night ? PENT_NIGHT : PENT_DAY;
      const notes = 1 + Math.floor(Math.random() * 4);
      for (let k = 0; k < notes; k++) {
        const n = scale[Math.floor(Math.random() * scale.length)];
        this._bell(NOTE(n), t + 1.5 + Math.random() * (dur - 3), 0.04 + Math.random() * 0.03);
      }
      this.nextChord = t + dur - 2.5; // overlap for seamless pads
    }

    _padVoice(freq, t, dur, amp) {
      const ctx = this.ctx;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(amp, t + 3.5);
      g.gain.setValueAtTime(amp, t + dur - 4);
      g.gain.linearRampToValueAtTime(0.0001, t + dur);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1200; lp.Q.value = 0.3;
      [[ 'sine', 0 ], ['triangle', 4], ['sine', -5]].forEach(([type, det], i) => {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; o.detune.value = det;
        const og = ctx.createGain(); og.gain.value = i === 1 ? 0.35 : 0.6;
        o.connect(og); og.connect(lp); o.start(t); o.stop(t + dur + 0.1);
      });
      lp.connect(g); g.connect(this.musicBus);
      const send = ctx.createGain(); send.gain.value = 0.8; g.connect(send); send.connect(this.reverb);
    }

    _bell(freq, t, amp) {
      const ctx = this.ctx;
      const out = ctx.createGain(); out.gain.value = 1;
      [[1, 1], [2.0, 0.25], [3.01, 0.1]].forEach(([m, a]) => {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq * m;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(amp * a, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5 / m);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + 4);
      });
      const dry = ctx.createGain(); dry.gain.value = 0.35; out.connect(dry); dry.connect(this.musicBus);
      const wet = ctx.createGain(); wet.gain.value = 1.0; out.connect(wet); wet.connect(this.reverb);
    }
  }

  ATC.AudioManager = AudioManager;
})(window.ATC);
