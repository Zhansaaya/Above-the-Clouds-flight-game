/* Translates weather + events + streamed world cells into the parameter block the
 * volumetric cloud shader consumes. Each altitude band has its own wind: low
 * stratus crawls, cumulus drift with the main flow, altocumulus and cirrus race
 * faster and slightly veered — exactly what you see from an aircraft. */
'use strict';

(function (ATC) {
  const M = ATC.M;
  const P = 2400000; // common multiple of every tiling noise period (30 km, 3.2 km, 2.9 km, 24 km ...)

  function rot(v, a) { const c = Math.cos(a), s = Math.sin(a); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c]; }

  class CloudGenerator {
    constructor(seed) {
      const rnd = M.rng(Math.floor(seed * 1e6) + 17);
      // every launch starts somewhere else in the infinite sky
      this.windOffset = [rnd() * P, rnd() * P];
      this.lowOffset = [rnd() * P, rnd() * P];
      this.altoOffset = [rnd() * P, rnd() * P];
      this.cirrusOffset = [rnd() * P, rnd() * P];
      this.evolution = rnd() * 50;
      this.time = rnd() * 5000;
      this.ext = 0.06;
      this.windDir = [1, 0];
      this.windSpeed = 0;
    }

    _adv(off, v, dt) { off[0] = (off[0] - v[0] * dt) % P; off[1] = (off[1] - v[1] * dt) % P; }

    update(dt, windVec) {
      this.windSpeed = Math.hypot(windVec[0], windVec[1]);
      if (this.windSpeed > 0.01) this.windDir = [windVec[0] / this.windSpeed, windVec[1] / this.windSpeed];
      this._adv(this.windOffset, windVec, dt);
      this._adv(this.lowOffset, M.scale([...rot(windVec, -0.25), 0], 0.65), dt);
      this._adv(this.altoOffset, M.scale([...rot(windVec, 0.35), 0], 1.55), dt);
      this._adv(this.cirrusOffset, M.scale([...rot(windVec, 0.6), 0], 2.4), dt);
      this.evolution += dt * (0.0011 + this.windSpeed * 0.00004);
      this.time += dt;
    }

    /** @returns parameter block for Renderer.cloudUniforms */
    build(w, ev, world) {
      let coverage = w.coverage * (1 - ev.sunBreak * 0.25) - ev.reveal * 0.35;
      coverage = M.clamp(coverage, 0.0, 1.0);
      const sea = M.clamp(w.sea * (1 - ev.sunBreak * 0.3) - ev.reveal * 0.4, 0, 1);
      const lowBase = 380;
      const cumTop = w.cloudBase + 140 + 420 + 4700 * w.develop;
      const altoBase = w.altoBase, altoThick = 260 + 240 * w.alto;
      const shearK = 0.06 + this.windSpeed * 0.003;
      const alto = w.alto * (1 - ev.reveal * 0.7);
      let slabTop = Math.max(cumTop, world.maxTop + 50, w.cloudBase + 1200);
      if (alto > 0.01) slabTop = Math.max(slabTop, altoBase + altoThick + 20);
      return {
        layer: [w.cloudBase, 0, lowBase, lowBase + 900],
        a: [coverage, w.density, w.stratus, w.lowCoverage * (1 - ev.reveal * 0.6)],
        b: [this.windOffset[0], this.windOffset[1], this.evolution, w.detail],
        c: [sea, w.develop, alto, this.time],
        d: [altoBase, altoThick, -this.windDir[0] * shearK, -this.windDir[1] * shearK],
        windL: [this.lowOffset[0], this.lowOffset[1], this.altoOffset[0], this.altoOffset[1]],
        towers: world.towers, towerK: world.towerK,
        slab: [w.lowCoverage > 0.02 ? lowBase : w.cloudBase - 200, slabTop],
        windXZ: [this.windOffset[0], this.windOffset[1]],
        cirrusXZ: [this.cirrusOffset[0], this.cirrusOffset[1]],
        cirrusDir: Math.atan2(this.windDir[1], this.windDir[0]) + 0.6,
        camCS: null,
        ext: this.ext,
      };
    }
  }

  CloudGenerator.PERIOD = P;
  ATC.CloudGenerator = CloudGenerator;
})(window.ATC);
