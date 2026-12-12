/* Bright named stars and constellation lines (real RA/Dec), plus the shooting
 * star pool. The dense procedural star field itself lives in the sky shader. */
'use strict';

(function (ATC) {
  const M = ATC.M;
  // [name, RA hours, Dec degrees, visual magnitude]
  const STARS = [
    ['Dubhe', 11.062, 61.75, 1.8], ['Merak', 11.031, 56.38, 2.4], ['Phecda', 11.897, 53.69, 2.4],
    ['Megrez', 12.257, 57.03, 3.3], ['Alioth', 12.900, 55.96, 1.8], ['Mizar', 13.399, 54.93, 2.2],
    ['Alkaid', 13.792, 49.31, 1.9],
    ['Caph', 0.153, 59.15, 2.3], ['Schedar', 0.675, 56.54, 2.2], ['Navi', 0.945, 60.72, 2.5],
    ['Ruchbah', 1.430, 60.24, 2.7], ['Segin', 1.907, 63.67, 3.4],
    ['Deneb', 20.690, 45.28, 1.25], ['Sadr', 20.370, 40.26, 2.2], ['Gienah', 20.770, 33.97, 2.5],
    ['Fawaris', 19.750, 45.13, 2.9], ['Albireo', 19.512, 27.96, 3.1],
    ['Vega', 18.616, 38.78, 0.03], ['Altair', 19.846, 8.87, 0.77],
    ['Betelgeuse', 5.919, 7.41, 0.5], ['Rigel', 5.242, -8.20, 0.13], ['Bellatrix', 5.419, 6.35, 1.6],
    ['Saiph', 5.796, -9.67, 2.1], ['Alnitak', 5.679, -1.94, 1.8], ['Alnilam', 5.604, -1.20, 1.7],
    ['Mintaka', 5.533, -0.30, 2.2],
    ['Antares', 16.490, -26.43, 1.0], ['Dschubba', 16.006, -22.62, 2.3], ['Shaula', 17.560, -37.10, 1.6],
    ['Sargas', 17.622, -43.00, 1.9],
    ['Polaris', 2.530, 89.26, 2.0], ['Arcturus', 14.261, 19.18, -0.05],
  ];
  const LINES = [
    ['Dubhe', 'Merak'], ['Merak', 'Phecda'], ['Phecda', 'Megrez'], ['Megrez', 'Dubhe'], ['Megrez', 'Alioth'],
    ['Alioth', 'Mizar'], ['Mizar', 'Alkaid'],
    ['Caph', 'Schedar'], ['Schedar', 'Navi'], ['Navi', 'Ruchbah'], ['Ruchbah', 'Segin'],
    ['Deneb', 'Sadr'], ['Sadr', 'Albireo'], ['Gienah', 'Sadr'], ['Sadr', 'Fawaris'],
    ['Betelgeuse', 'Bellatrix'], ['Betelgeuse', 'Alnitak'], ['Bellatrix', 'Mintaka'], ['Mintaka', 'Alnilam'],
    ['Alnilam', 'Alnitak'], ['Alnitak', 'Saiph'], ['Mintaka', 'Rigel'],
    ['Dschubba', 'Antares'], ['Antares', 'Shaula'],
  ];

  class StarField {
    constructor() {
      const C = ATC.DayNightSystem.celestial;
      this.con = new Float32Array(32 * 4);
      const idx = {};
      STARS.forEach((s, i) => {
        const v = C(s[1], s[2]);
        idx[s[0]] = v;
        this.con.set([v[0], v[1], v[2], Math.pow(2.512, -(s[3] - 0.0)) * 1.4 + 0.12], i * 4);
      });
      this.la = new Float32Array(24 * 4);
      this.lb = new Float32Array(24 * 4);
      LINES.forEach((l, i) => {
        const a = idx[l[0]], b = idx[l[1]];
        // shorten lines so they don't touch the stars
        const a2 = M.norm(M.mix3(a, b, 0.12)), b2 = M.norm(M.mix3(a, b, 0.88));
        this.la.set([a2[0], a2[1], a2[2], 1], i * 4);
        this.lb.set([b2[0], b2[1], b2[2], 1], i * 4);
      });
      this.meteors = [];
      this.mA = new Float32Array(16);
      this.mB = new Float32Array(16);
      this._timer = 6;
    }

    /** Spawns a shooting star somewhere in the upper sky (celestial frame). */
    spawnMeteor(worldToCel, bright = 1) {
      if (this.meteors.length >= 4) return;
      const az = Math.random() * Math.PI * 2, el = (20 + Math.random() * 50) * M.DEG;
      const start = [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)];
      const dirAz = az + (Math.random() - 0.5) * 1.2 + Math.PI * (Math.random() < 0.5 ? 0.5 : -0.5);
      const len = (8 + Math.random() * 22) * M.DEG;
      const end = M.norm([start[0] + Math.cos(dirAz) * len, start[1] - len * (0.2 + Math.random() * 0.5), start[2] + Math.sin(dirAz) * len]);
      const toCel = (v) => {
        const m = worldToCel;
        return [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
      };
      this.meteors.push({ s: toCel(start), e: toCel(end), t: 0, dur: 0.6 + Math.random() * 0.9, b: (0.5 + Math.random()) * bright });
    }

    update(dt, rate, night, worldToCel) {
      this._timer -= dt * rate * night;
      if (this._timer <= 0) {
        this.spawnMeteor(worldToCel, 1);
        this._timer = 4 + Math.random() * 18;
      }
      this.mA.fill(0); this.mB.fill(0);
      this.meteors = this.meteors.filter((m) => (m.t += dt / m.dur) < 1);
      this.meteors.forEach((m, i) => {
        this.mA.set([m.s[0], m.s[1], m.s[2], m.t], i * 4);
        this.mB.set([m.e[0], m.e[1], m.e[2], m.b], i * 4);
      });
    }
  }

  ATC.StarField = StarField;
})(window.ATC);
