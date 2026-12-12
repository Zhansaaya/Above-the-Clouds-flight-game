/* Camera-relative particle fields. RainSystem draws velocity-stretched streaks
 * (rain and strong-wind air streaks); everything wraps in a box around the camera,
 * so the particle pool is fixed-size and never reallocated. */
'use strict';

(function (ATC) {
  const LINE_VS = `#version 300 es
layout(location = 0) in vec4 aSeed;
layout(location = 1) in float aEnd;
uniform mat4 uViewProj; uniform vec3 uCam; uniform vec3 uVel; uniform vec3 uCamVel;
uniform float uBox; uniform float uTime; uniform float uStreak; uniform float uActive;
out float vA;
void main(){
  float r = aSeed.w;
  if (r > uActive){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; return; }
  vec3 v = uVel * (0.82 + 0.36 * fract(r * 7.13));
  vec3 p = aSeed.xyz * uBox + v * uTime;
  p = mod(p - uCam, uBox) - 0.5 * uBox;
  vec3 rel = v - uCamVel;
  float sl = length(rel) * uStreak;
  vec3 tail = p - normalize(rel + 1e-4) * min(sl, uBox * 0.25);
  vec3 q = mix(p, tail, aEnd);
  float d = length(p);
  vA = (1.0 - smoothstep(uBox * 0.28, uBox * 0.5, d)) * smoothstep(0.4, 2.5, d) * (1.0 - aEnd * 0.85);
  gl_Position = uViewProj * vec4(q, 1.0);
}`;

  const LINE_FS = `#version 300 es
precision highp float;
in float vA; out vec4 o;
uniform vec3 uColor; uniform float uAlpha;
void main(){ o = vec4(uColor * vA * uAlpha, vA * uAlpha); }`;

  class StreakField {
    constructor(glc, prog, count) {
      const gl = glc.gl;
      this.glc = glc; this.prog = prog; this.count = count;
      const data = new Float32Array(count * 2 * 5);
      const rnd = ATC.M.rng(count * 13 + 7);
      for (let i = 0; i < count; i++) {
        const s = [rnd(), rnd(), rnd(), rnd()];
        for (let e = 0; e < 2; e++) {
          const o = (i * 2 + e) * 5;
          data.set(s, o); data[o + 4] = e;
        }
      }
      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);
      this.buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 20, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, 16);
      gl.bindVertexArray(null);
    }
    draw(u) {
      const gl = this.glc.gl;
      this.glc.use(this.prog, u);
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.LINES, 0, this.count * 2);
      gl.bindVertexArray(null);
    }
    dispose() { const gl = this.glc.gl; gl.deleteBuffer(this.buf); gl.deleteVertexArray(this.vao); }
  }

  class RainSystem {
    constructor(glc) {
      this.glc = glc;
      this.prog = glc.program(LINE_VS, LINE_FS, 'rain');
      this.rain = null; this.wind = null;
      this.setQuality('high');
    }
    setQuality(q) {
      const counts = { low: [3500, 300], high: [9000, 600], ultra: [16000, 900] }[q] || [9000, 600];
      if (this.rain && this.rain.count === counts[0]) return;
      if (this.rain) { this.rain.dispose(); this.wind.dispose(); }
      this.rain = new StreakField(this.glc, this.prog, counts[0]);
      this.wind = new StreakField(this.glc, this.prog, counts[1]);
    }
    /** @param {Object} f frame state */
    draw(f) {
      const w = f.weather, sky = f.sky;
      const rainAmt = w.rain * (1 - 0.55 * ATC.M.smoothstep(w.cloudTop + 300, w.cloudTop + 2500, f.cam.pos[1]));
      const light = ATC.M.add(ATC.M.scale(sky.ambTop, 1.6), ATC.M.scale(sky.lightColor, 0.12));
      const base = { uViewProj: f.viewProj, uCam: f.cam.pos, uCamVel: f.cam.vel, uTime: f.time % 4000 };
      if (rainAmt > 0.01) {
        const fall = [f.windVec[0] * 0.6, -11, f.windVec[1] * 0.6];
        this.rain.draw(Object.assign({}, base, {
          uVel: fall, uBox: 46, uStreak: 0.045, uActive: rainAmt,
          uColor: light, uAlpha: 0.55,
        }));
      }
      const speed = ATC.M.len(f.cam.vel);
      const windFx = Math.max(w.windFx, ATC.M.smoothstep(110, 320, speed) * 0.7);
      if (windFx > 0.02) {
        this.wind.draw(Object.assign({}, base, {
          uVel: [f.windVec[0], 0.0, f.windVec[1]], uBox: 140, uStreak: 0.12, uActive: windFx,
          uColor: ATC.M.add(ATC.M.scale(sky.ambTop, 1.2), ATC.M.scale(sky.lightColor, 0.25)), uAlpha: 0.10,
        }));
      }
    }
  }

  ATC.RainSystem = RainSystem;
})(window.ATC);
