/* Lightning: flickering in-cloud discharges that light the storm towers from
 * inside, brighten the sky briefly and trigger thunder after a distance delay. */
'use strict';

(function (ATC) {
  const M = ATC.M;

  class StormSystem {
    constructor() {
      this.timer = 3;
      this.pulses = [];       // {t, dur, amp}
      this.pos = [0, 0, 0];
      this.intensity = 0;
      this.flash = { cloud: [0, 0, 0, 0], sky: [0, 1, 0, 0], color: [0.75, 0.8, 1.0] };
      this.localRate = 0;     // event-driven distant storm
    }

    strike(camPos, windOffset, world, w, forced) {
      let x, z, y;
      const t = forced || world.randomTower();
      if (t && Math.random() < 0.85) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * t.r * 0.6;
        x = t.x + Math.cos(a) * r - windOffset[0];
        z = t.z + Math.sin(a) * r - windOffset[1];
        y = M.lerp(w.cloudBase + 400, t.top - 600, Math.random());
      } else {
        const a = Math.random() * Math.PI * 2, r = 2500 + Math.random() * 12000;
        x = camPos[0] + Math.cos(a) * r; z = camPos[2] + Math.sin(a) * r;
        y = M.lerp(w.cloudBase + 200, w.cloudTop, Math.random());
      }
      this.pos = [x, y, z];
      const n = 2 + Math.floor(Math.random() * 3);
      let t0 = 0;
      for (let i = 0; i < n; i++) {
        this.pulses.push({ t: -t0, dur: 0.05 + Math.random() * 0.12, amp: (0.5 + Math.random() * 0.7) * (i === 0 ? 1 : 0.8) });
        t0 += 0.06 + Math.random() * 0.2;
      }
      const dist = M.len(M.sub(this.pos, camPos));
      ATC.Bus.emit('lightning', { distance: dist, power: 0.6 + Math.random() * 0.4 });
    }

    update(dt, camPos, windOffset, world, w, eventStorm) {
      const rate = w.storm + eventStorm * 0.6;
      if (rate > 0.05) {
        this.timer -= dt * rate;
        if (this.timer <= 0) {
          this.strike(camPos, windOffset, world, w, eventStorm > 0.1 && world.extra ? { x: world.extra.x, z: world.extra.z, r: world.extra.radius, top: world.extra.top } : null);
          this.timer = 2.5 + Math.random() * 9;
        }
      }
      let I = 0;
      this.pulses = this.pulses.filter((p) => {
        p.t += dt;
        if (p.t < 0) return true;
        if (p.t > p.dur) return false;
        I = Math.max(I, p.amp * Math.sin(Math.PI * p.t / p.dur));
        return true;
      });
      this.intensity = I;
      const d = M.sub(this.pos, camPos), L = M.len(d) || 1;
      this.flash.cloud = [this.pos[0], this.pos[1], this.pos[2], I];
      this.flash.sky = [d[0] / L, d[1] / L, d[2] / L, I * M.smoothstep(30000, 3000, L)];
    }
  }

  ATC.StormSystem = StormSystem;
})(window.ATC);
