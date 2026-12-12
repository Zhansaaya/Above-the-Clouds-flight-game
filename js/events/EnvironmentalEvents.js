/* Occasional cinematic moments that arise from the current sky: sunlight
 * breaking through, a rainbow, shooting stars, the moon emerging, a distant
 * thunderstorm, the Milky Way revealed, aurora, a golden horizon, and bursting
 * out of a cloud into sunlight. Spaced out so they never overwhelm. */
'use strict';

(function (ATC) {
  const M = ATC.M;

  const DEFS = {
    sunBreak: {
      dur: 55, text: 'Sunlight breaks through the clouds',
      ok: (s) => s.sunElev > 6 && (s.w.coverage > 0.7 || s.w.highDeck > 0.35) && s.w.storm < 0.5,
      mods: { sunBreak: 1, godrays: 0.8 },
    },
    rainbow: {
      dur: 75, text: 'A rainbow appears in the distance',
      ok: (s) => s.sunElev > 3 && s.w.storm < 0.3 && s.w.snow < 0.3 && s.w.fog < 0.3 && s.w.rainbow < 0.5,
      mods: { rainbow: 1 },
    },
    shootingStars: {
      dur: 9, text: 'Shooting stars',
      ok: (s) => s.night > 0.6 && s.w.highDeck < 0.6,
      start: (s) => { s.stars.spawnMeteor(s.starRot, 1.4); s.stars.spawnMeteor(s.starRot, 1.0); },
      tick: (s, e, dt) => { if (Math.random() < dt * 0.35) s.stars.spawnMeteor(s.starRot, 1.1); },
      mods: {},
    },
    moonEmerge: {
      dur: 60, text: 'The Moon emerges from behind the clouds',
      ok: (s) => s.night > 0.4 && s.moonElev > 8 && (s.w.highDeck > 0.3 || s.w.coverage > 0.7),
      mods: { reveal: 0.8 },
    },
    distantStorm: {
      dur: 90, text: 'A thunderstorm rumbles on the horizon',
      ok: (s) => s.w.storm < 0.3 && s.w.fog < 0.3,
      start: (s, e) => {
        const f = s.camFwd, h = Math.hypot(f[0], f[2]) || 1;
        const ang = Math.atan2(f[2] / h, f[0] / h) + (Math.random() - 0.5) * 1.2;
        const d = 15000 + Math.random() * 6000;
        e.tower = {
          x: s.camPos[0] + Math.cos(ang) * d + s.windOffset[0], z: s.camPos[2] + Math.sin(ang) * d + s.windOffset[1],
          radius: 3200, top: 8600, anvil: 1, s: 0,
        };
        s.world.extra = e.tower;
      },
      tick: (s, e) => { e.tower.s = e.env; },
      end: (s, e) => { if (s.world.extra === e.tower) s.world.extra = null; },
      mods: { storm: 1 },
    },
    milkyWayReveal: {
      dur: 70, text: 'The clouds part to reveal the Milky Way',
      ok: (s) => s.night > 0.7 && (s.w.coverage > 0.6 || s.w.highDeck > 0.3),
      mods: { reveal: 1 },
    },
    aurora: {
      dur: 110, text: 'An aurora begins to glow',
      ok: (s) => s.night > 0.7 && s.w.fog < 0.3 && s.w.aurora < 0.5,
      mods: { aurora: 1 },
    },
    goldenHorizon: {
      dur: 50, text: 'The horizon turns to gold',
      ok: (s) => s.sunElev > -3 && s.sunElev < 7,
      mods: { horizonBoost: 1, godrays: 0.5 },
    },
  };

  class EnvironmentalEvents {
    constructor() {
      this.active = [];
      this.timer = 50;
      this.enabled = true;
      this.mods = this._zero();
      this.cloudTime = 0;
      this.breakthrough = 0;   // updraft carrying the player out of a cloud
    }
    _zero() { return { sunBreak: 0, rainbow: 0, reveal: 0, aurora: 0, horizonBoost: 0, storm: 0, godrays: 0 }; }

    trigger(name, s) {
      const d = DEFS[name];
      if (!d || this.active.some((a) => a.name === name)) return;
      const e = { name, t: 0, dur: d.dur, env: 0 };
      if (d.start) d.start(s, e);
      this.active.push(e);
      ATC.Bus.emit('toast', d.text);
    }

    /** @param {Object} s snapshot of the world (see main.js) */
    update(dt, s) {
      if (this.enabled) {
        this.timer -= dt;
        if (this.timer <= 0) {
          const ok = Object.keys(DEFS).filter((k) => DEFS[k].ok(s) && !this.active.some((a) => a.name === k));
          if (ok.length) this.trigger(ok[Math.floor(Math.random() * ok.length)], s);
          this.timer = 75 + Math.random() * 95;
        }
      }
      const m = this._zero();
      this.active = this.active.filter((e) => {
        e.t += dt;
        const x = e.t / e.dur;
        e.env = M.smoothstep(0, 0.18, x) * M.smoothstep(1, 0.7, x);
        const d = DEFS[e.name];
        if (d.tick) d.tick(s, e, dt);
        for (const k in d.mods) m[k] = Math.max(m[k], d.mods[k] * e.env);
        if (x >= 1) { if (d.end) d.end(s, e); return false; }
        return true;
      });

      // flying inside a cloud by day for a while -> gentle updraft into the sunlight
      if (s.inCloud > 0.45 && s.sunElev > 4) this.cloudTime += dt; else this.cloudTime = Math.max(0, this.cloudTime - dt * 2);
      if (this.cloudTime > 5 && this.breakthrough === 0 && this.enabled && s.allowUpdraft) {
        this.breakthrough = 1;
        ATC.Bus.emit('toast', 'An updraft lifts you toward the light');
      }
      if (this.breakthrough > 0) {
        if (s.inCloud < 0.04) {
          this.breakthrough = Math.max(0, this.breakthrough - dt * 0.35);
          m.sunBreak = Math.max(m.sunBreak, this.breakthrough * 0.8);
          m.godrays = Math.max(m.godrays, this.breakthrough);
          if (this.breakthrough === 0) this.cloudTime = 0;
        }
      }
      this.mods = m;
    }

    /** extra vertical velocity (m/s) while breaking through */
    updraft(inCloud) { return this.breakthrough > 0 && inCloud > 0.04 ? 9 : 0; }
  }

  EnvironmentalEvents.DEFS = DEFS;
  ATC.EnvironmentalEvents = EnvironmentalEvents;
})(window.ATC);
