/* Soft point sprites: snowflakes of varying size drifting in the wind, and large
 * mist wisps that stream past the camera while flying inside a cloud. */
'use strict';

(function (ATC) {
  const PT_VS = `#version 300 es
layout(location = 0) in vec4 aSeed;
uniform mat4 uViewProj; uniform vec3 uCam; uniform vec3 uVel;
uniform float uBox; uniform float uTime; uniform float uActive; uniform float uSize; uniform float uPxScale;
uniform float uSway;
out float vA;
void main(){
  float r = aSeed.w;
  if (r > uActive){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; gl_PointSize = 0.0; return; }
  vec3 v = uVel * (0.7 + 0.6 * fract(r * 11.7));
  vec3 p = aSeed.xyz * uBox + v * uTime;
  p.x += sin(uTime * (0.6 + r) + r * 40.0) * uSway;
  p.z += cos(uTime * (0.5 + r * 0.7) + r * 23.0) * uSway;
  p = mod(p - uCam, uBox) - 0.5 * uBox;
  float d = length(p);
  vA = (1.0 - smoothstep(uBox * 0.3, uBox * 0.5, d)) * smoothstep(0.3, 1.5, d);
  vec4 cp = uViewProj * vec4(p, 1.0);
  float size = uSize * (0.35 + 1.3 * fract(r * 37.1));
  gl_PointSize = clamp(size * uPxScale / max(cp.w, 0.2), 1.0, 96.0);
  gl_Position = cp;
}`;

  const PT_FS = `#version 300 es
precision highp float;
in float vA; out vec4 o;
uniform vec3 uColor; uniform float uAlpha; uniform float uSoft;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.5 * uSoft, d) * vA * uAlpha;
  o = vec4(uColor * a, a);
}`;

  class PointField {
    constructor(glc, prog, count, seed) {
      const gl = glc.gl;
      this.glc = glc; this.prog = prog; this.count = count;
      const rnd = ATC.M.rng(seed);
      const data = new Float32Array(count * 4);
      for (let i = 0; i < data.length; i++) data[i] = rnd();
      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);
      this.buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
      gl.bindVertexArray(null);
    }
    draw(u) {
      const gl = this.glc.gl;
      this.glc.use(this.prog, u);
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.POINTS, 0, this.count);
      gl.bindVertexArray(null);
    }
    dispose() { const gl = this.glc.gl; gl.deleteBuffer(this.buf); gl.deleteVertexArray(this.vao); }
  }

  class SnowSystem {
    constructor(glc) {
      this.glc = glc;
      this.prog = glc.program(PT_VS, PT_FS, 'snow');
      this.snow = null; this.mist = null;
      this.setQuality('high');
    }
    setQuality(q) {
      const counts = { low: [2500, 160], high: [6000, 300], ultra: [11000, 450] }[q] || [6000, 300];
      if (this.snow && this.snow.count === counts[0]) return;
      if (this.snow) { this.snow.dispose(); this.mist.dispose(); }
      this.snow = new PointField(this.glc, this.prog, counts[0], 91);
      this.mist = new PointField(this.glc, this.prog, counts[1], 53);
    }
    draw(f) {
      const M = ATC.M, w = f.weather, sky = f.sky;
      const pxScale = f.viewport[1] / (2 * Math.tan(f.cam.fov * M.DEG / 2));
      const base = { uViewProj: f.viewProj, uCam: f.cam.pos, uTime: f.time % 4000, uPxScale: pxScale };
      const light = M.add(M.scale(sky.ambTop, 1.7), M.scale(sky.lightColor, 0.2));
      if (w.snow > 0.01) {
        this.snow.draw(Object.assign({}, base, {
          uVel: [f.windVec[0] * 0.8, -1.6, f.windVec[1] * 0.8], uBox: 60, uActive: w.snow,
          uSize: 0.09, uSway: 1.2, uColor: M.mul(light, [0.95, 0.98, 1.08]), uAlpha: 0.9, uSoft: 0.15,
        }));
      }
      if (f.inCloud > 0.02) {
        this.mist.draw(Object.assign({}, base, {
          uVel: [f.windVec[0], 0.3, f.windVec[1]], uBox: 170, uActive: 1.0,
          uSize: 14.0, uSway: 3.0, uColor: M.add(M.scale(sky.ambTop, 2.2), M.scale(sky.lightColor, 0.35)),
          uAlpha: 0.05 * f.inCloud, uSoft: 0.0,
        }));
      }
    }
  }

  ATC.SnowSystem = SnowSystem;
})(window.ATC);
