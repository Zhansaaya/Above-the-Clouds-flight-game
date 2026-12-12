/* ABOVE THE CLOUDS — global namespace, math helpers and shared type definitions.
 * All modules register themselves on window.ATC so the game runs straight from
 * index.html (file://) without a build step or a local server. */
'use strict';

window.ATC = window.ATC || {};

(function (ATC) {
  /**
   * @typedef {number[]} Vec3  [x, y, z]
   *
   * @typedef {Object} CameraState
   * @property {Vec3} pos      world position (m)
   * @property {Vec3} right
   * @property {Vec3} up
   * @property {Vec3} fwd
   * @property {number} fov    vertical field of view (deg)
   * @property {Vec3} vel      world velocity (m/s)
   *
   * @typedef {Object} WeatherParams  blended weather state (see WeatherEngine.PRESETS)
   *
   * @typedef {Object} SkyState  output of SkyAtmosphere.compute()
   */

  const M = {
    DEG: Math.PI / 180,
    clamp: (x, a, b) => Math.min(b, Math.max(a, x)),
    sat: (x) => Math.min(1, Math.max(0, x)),
    lerp: (a, b, t) => a + (b - a) * t,
    smoothstep(a, b, x) {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    },
    /** frame-rate independent exponential approach */
    damp: (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt)),
    v3: (x = 0, y = 0, z = 0) => [x, y, z],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    mul: (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2]],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
    norm(a) {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    mix3: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
    lum: (c) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722,
    /** deterministic integer hash -> [0,1) */
    hash2(ix, iy, seed = 0) {
      let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      h ^= h >>> 16;
      return (h >>> 0) / 4294967296;
    },
    /** small seeded PRNG */
    rng(seed) {
      let a = seed >>> 0;
      return function () {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
    /** piecewise-linear interpolation of colour keyframes [[x, r, g, b], ...] */
    keyframes(table, x) {
      if (x <= table[0][0]) return table[0].slice(1);
      for (let i = 1; i < table.length; i++) {
        if (x <= table[i][0]) {
          const a = table[i - 1], b = table[i];
          const t = (x - a[0]) / (b[0] - a[0]);
          const s = t * t * (3 - 2 * t);
          const out = [];
          for (let k = 1; k < a.length; k++) out.push(a[k] + (b[k] - a[k]) * s);
          return out;
        }
      }
      return table[table.length - 1].slice(1);
    },
    /** column-major perspective matrix */
    perspective(fovyRad, aspect, near, far) {
      const f = 1 / Math.tan(fovyRad / 2);
      const nf = 1 / (near - far);
      return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
    },
    /** view matrix with the eye at the origin (camera-relative rendering) */
    viewFromBasis(r, u, f) {
      return new Float32Array([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, 0, 0, 0, 1]);
    },
    mat4mul(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++)
        for (let r = 0; r < 4; r++) {
          let s = 0;
          for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
          o[c * 4 + r] = s;
        }
      return o;
    },
    fmtTime(h) {
      h = ((h % 24) + 24) % 24;
      const hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
      return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
    },
    fmtDuration(sec) {
      sec = Math.floor(sec);
      const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
      return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    },
  };

  ATC.M = M;

  /** tiny event bus used between systems (lightning -> audio, events -> UI, ...) */
  ATC.Bus = {
    _h: {},
    on(name, fn) { (this._h[name] = this._h[name] || []).push(fn); },
    emit(name, data) { (this._h[name] || []).forEach((fn) => fn(data)); },
  };
})(window.ATC);
