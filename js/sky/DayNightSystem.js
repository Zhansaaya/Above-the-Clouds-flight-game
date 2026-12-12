/* Continuous day-night cycle: clock, sun & moon positions, sidereal rotation of
 * the star sphere, and smooth "travel" to a chosen time of day. */
'use strict';

(function (ATC) {
  const M = ATC.M;
  const LAT = 38 * M.DEG;
  const DECL = 6 * M.DEG;
  const SUN_RA = 5.9 * 15 * M.DEG; // season chosen so the Milky Way core rises at night

  /** local East-North-Up from hour angle / declination -> world (x=E, y=U, z=-N) */
  function equatorialToWorld(H, dec) {
    const E = -Math.cos(dec) * Math.sin(H);
    const N = Math.sin(dec) * Math.cos(LAT) - Math.cos(dec) * Math.cos(H) * Math.sin(LAT);
    const U = Math.sin(dec) * Math.sin(LAT) + Math.cos(dec) * Math.cos(H) * Math.cos(LAT);
    return [E, U, -N];
  }

  class DayNightSystem {
    constructor() {
      this.hour = 15.6;
      this.auto = true;
      this.dayLengthMin = 24;   // real minutes per full day
      this.travel = null;       // {from, delta, t, dur}
      this.frozen = false;
    }

    /** Smoothly moves the clock to `h` along the shortest way round. */
    setTime(h, dur = 6) {
      let delta = ((h - this.hour) % 24 + 36) % 24 - 12;
      if (Math.abs(delta) < 0.01) return;
      this.travel = { from: this.hour, delta, t: 0, dur: Math.max(2, dur * Math.min(1, Math.abs(delta) / 6 + 0.35)) };
    }

    update(dt) {
      if (this.frozen) return;
      if (this.travel) {
        const tr = this.travel;
        tr.t += dt / tr.dur;
        const s = tr.t >= 1 ? 1 : tr.t * tr.t * (3 - 2 * tr.t);
        this.hour = ((tr.from + tr.delta * s) % 24 + 24) % 24;
        if (tr.t >= 1) this.travel = null;
      } else if (this.auto) {
        this.hour = (this.hour + dt * 24 / (this.dayLengthMin * 60)) % 24;
      }
    }

    get hourAngle() { return (this.hour - 12) / 24 * 2 * Math.PI; }

    sunDir() { return equatorialToWorld(this.hourAngle, DECL); }

    moonDir() { return M.norm(equatorialToWorld(this.hourAngle + Math.PI + 0.55, -DECL + 12 * M.DEG)); }

    /** 3x3 column-major matrix taking world directions into the celestial frame. */
    starRotation() {
      const L = SUN_RA + this.hourAngle; // local sidereal angle
      const cL = Math.cos(L), sL = Math.sin(L), sp = Math.sin(LAT), cp = Math.cos(LAT);
      // world = A * celestial where columns are images of celestial x, y, z axes
      // E = -(sL cx - cL cy) ; U = cz sp + cp (cL cx + sL cy) ; N = cz cp - sp (cL cx + sL cy)
      const col = (cx, cy, cz) => {
        const E = -(sL * cx - cL * cy);
        const U = cz * sp + cp * (cL * cx + sL * cy);
        const N = cz * cp - sp * (cL * cx + sL * cy);
        return [E, U, -N];
      };
      const X = col(1, 0, 0), Y = col(0, 1, 0), Z = col(0, 0, 1);
      // inverse (transpose) maps world -> celestial; column-major storage of transpose
      return new Float32Array([X[0], Y[0], Z[0], X[1], Y[1], Z[1], X[2], Y[2], Z[2]]);
    }

    /** true while the sun is climbing (morning half of the day) */
    get rising() { return this.hour < 12; }

    phaseName(sunElevDeg) {
      const h = this.hour;
      if (sunElevDeg < -12) return 'Night';
      if (sunElevDeg < -0.8) return this.rising ? 'Dawn' : 'Twilight';
      if (sunElevDeg < 5) return this.rising ? 'Dawn' : 'Sunset';
      if (sunElevDeg < 14) return this.rising ? 'Morning' : 'Golden Hour';
      if (h >= 10.5 && h <= 14.5) return 'Midday';
      return this.rising ? 'Morning' : 'Afternoon';
    }

    /** celestial unit vector from RA (hours) / Dec (degrees) */
    static celestial(raH, decD) {
      const a = raH * 15 * M.DEG, d = decD * M.DEG;
      return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
    }
  }

  ATC.DayNightSystem = DayNightSystem;
})(window.ATC);
