/* Cloud formation map — the "who is where" of the sky.
 *
 * Every cumulus cloud is an individual cell generated from a world-space hash:
 * its own centre, radius, elliptical stretch and rotation, vertical
 * development (from flat fair-weather puffs to towering congestus), density,
 * and an "appearance rank" that decides at which coverage it forms. Cells come
 * in three size classes, their outlines are domain-warped (no two silhouettes
 * alike), and low-frequency "regime" fields cluster them into natural
 * landscapes: scattered puffs, dense stratocumulus seas, cloud mountains with
 * deep valleys, towering fields. A seed chosen at launch makes every flight
 * different.
 *
 * The map covers 104 km around the player (≈51 m per texel) and is streamed:
 * when the player drifts 10 km away from its centre, a new map is baked in
 * eight strips over eight frames into a back buffer and swapped in. Centres are
 * snapped to the texel grid and the content is a pure function of world
 * position, so the swap is invisible — clouds never pop.
 *
 * Channels: R = dome strength of the clouds that exist at the current coverage,
 *           G = per-cloud density character,
 *           B = vertical development of the cell, A = stratocumulus-sea potential.
 */
'use strict';

(function (ATC) {
  const RES = 2048;
  const SIZE = 104000;
  const STRIPS = 8;
  const REBAKE_DIST = 10000;

  const BAKE_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform vec2 uCenter; uniform float uSize; uniform float uSeed; uniform float uCov; uniform float uTime;

float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031 + uSeed * 0.013); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec4 h42(vec2 p){ vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099) + uSeed * 0.007); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i), h12(i + vec2(1, 0)), u.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p){
  float s = 0.0, a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = r * p * 2.03 + 17.1; a *= 0.5; }
  return s / 0.97;
}
float sat(float x){ return clamp(x, 0.0, 1.0); }

// accumulators for one size class of cells
void cells(vec2 p, float S, float lvl, float cluster, float mountains, inout float best, inout float rankW, inout float devW, inout float wsum){
  vec2 id = floor(p / S);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
    vec2 c = id + vec2(float(x), float(y));
    vec4 a = h42(c + lvl * 131.7);
    vec4 b = h42(c * 1.37 + lvl * 57.3 + 9.1);
    vec2 centre = (c + 0.12 + 0.76 * a.xy) * S;
    // size class specific radius, some cells are much bigger than their neighbours
    float r = S * (lvl == 0.0 ? 0.30 + 0.34 * a.z : (lvl == 1.0 ? 0.26 + 0.38 * a.z : 0.22 + 0.42 * a.z * a.z + 0.1));
    float ang = b.x * 3.14159;
    float stretch = 1.0 + 0.75 * b.y * b.y;
    mat2 R = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
    vec2 q = R * (p - centre);
    q /= vec2(r * stretch, r / sqrt(stretch));
    // lumpy, asymmetric outline: the cell boundary itself is noisy
    float lump = (vnoise(q * 1.8 + b.zw * 50.0) - 0.5) * 0.6;
    float d = length(q) + lump;
    float dome = sat(1.0 - d * d);
    if (dome <= 0.0) continue;
    // rank: lower = appears at lower coverage. clustered regions fill in first
    float rank = mix(b.z, 1.0 - cluster, 0.55);
    if (lvl == 0.0) rank = mix(rank, 1.0 - mountains, 0.5) + 0.06;
    // vertical development: big cells tower, small ones stay flat
    float dev;
    if (lvl == 0.0) dev = (0.2 + 0.8 * pow(b.w, 1.4)) * (0.35 + 0.65 * mountains);
    else if (lvl == 1.0) dev = (0.06 + 0.34 * b.w * b.w) * (0.75 + 0.5 * mountains);
    else dev = 0.02 + 0.1 * b.w;
    // does this cell exist at the current coverage? cells slowly form and dissolve over time
    float evo = 0.07 * sin(uTime * 0.0011 + rank * 41.0 + a.w * 6.28);
    float on = smoothstep(rank - 0.08, rank + 0.08, uCov + evo);
    float strength = lvl == 2.0 ? 0.85 : 1.0;
    float v = dome * strength * on;
    if (v <= 0.0) continue;
    float w = pow(v, 3.0) + 1e-5;
    best = max(best, v);
    rankW += b.z * w; devW += dev * w; wsum += w;
  }
}

void main(){
  vec2 p = uCenter + (vUv - 0.5) * uSize;
  vec2 so = vec2(uSeed * 3.17, uSeed * 1.91) * 1000.0;
  // landscape regimes (tens of km)
  float cluster = sat((fbm((p + so) / 21000.0) - 0.5) * 2.6 + 0.5);
  float sea = fbm((p - so) / 33000.0);
  float mountains = sat((fbm((p + so.yx) / 16000.0) - 0.42) * 2.6);
  // domain warp -> no straight lines, no repeating spacing
  vec2 warp = vec2(fbm(p / 2700.0 + 3.1), fbm(p / 2700.0 + 8.7)) - 0.5;
  vec2 pw = p + warp * 1100.0;
  float best = 0.0, rankW = 0.0, devW = 0.0, wsum = 0.0;
  cells(pw, 3600.0, 0.0, cluster, mountains, best, rankW, devW, wsum);
  cells(pw, 1500.0, 1.0, cluster, mountains, best, rankW, devW, wsum);
  cells(pw + 310.0, 640.0, 2.0, cluster, mountains, best, rankW, devW, wsum);
  float wisp = wsum > 1e-6 ? rankW / wsum : 0.5;
  float dev = wsum > 1e-6 ? devW / wsum : 0.0;
  // stratocumulus sea: broad sheets broken by holes and rifts
  float sheet = fbm(pw / 5200.0) * 0.6 + fbm(pw / 1700.0 + 4.0) * 0.4;
  float seaPot = sat((sheet - 0.32) * 1.7) * sat(0.25 + sea * 1.1);
  o = vec4(best, sat(wisp), sat(dev), seaPot);
}`;

  class CloudMap {
    /** @param {ATC.GLContext} glc */
    constructor(glc, seed) {
      this.glc = glc;
      this.seed = seed;
      this.prog = glc.program(glc.FULLSCREEN_VS, BAKE_FS, 'cloud-map');
      this.maps = [this._make(), this._make()];
      this.front = 0;
      this.center = null;      // centre of the front map (cloud space)
      this.pending = null;     // {strip}
      this.baked = { cov: -1, time: -1e9 };
      this.texel = SIZE / RES;
    }

    _make() {
      const gl = this.glc.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, RES, RES, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { tex, fb, center: [0, 0], cov: 0, time: 0 };
    }

    _snap(c) { return [Math.round(c[0] / this.texel) * this.texel, Math.round(c[1] / this.texel) * this.texel]; }

    _bakeStrip(map, strip) {
      const gl = this.glc.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, map.fb);
      gl.viewport(0, 0, RES, RES);
      gl.enable(gl.SCISSOR_TEST);
      const h = RES / STRIPS;
      gl.scissor(0, strip * h, RES, h);
      this.glc.use(this.prog, { uCenter: map.center, uSize: SIZE, uSeed: this.seed, uCov: map.cov, uTime: map.time });
      gl.bindVertexArray(this.glc.emptyVAO);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    /**
     * @param {number[]} camCS camera position in cloud space [x, z]
     * @param {number} cov cumulus coverage, @param {number} time cloud time (s)
     */
    update(camCS, cov, time) {
      if (!this.center) {               // first frame: bake everything at once
        const m = this.maps[this.front];
        m.center = this._snap(camCS); m.cov = cov; m.time = time;
        for (let s = 0; s < STRIPS; s++) this._bakeStrip(m, s);
        this.center = m.center;
        return;
      }
      if (this.pending) {
        const back = this.maps[1 - this.front];
        this._bakeStrip(back, this.pending.strip++);
        if (this.pending.strip >= STRIPS) {
          this.front = 1 - this.front;
          this.center = back.center;
          this.pending = null;
        }
        return;
      }
      // re-bake when the player moved far, coverage changed, or clouds have evolved a little
      const fm = this.maps[this.front];
      const dx = camCS[0] - this.center[0], dz = camCS[1] - this.center[1];
      if (Math.hypot(dx, dz) > REBAKE_DIST || Math.abs(cov - fm.cov) > 0.012 || time - fm.time > 12) {
        const back = this.maps[1 - this.front];
        back.center = Math.hypot(dx, dz) > REBAKE_DIST ? this._snap(camCS) : this.center.slice();
        back.cov = cov; back.time = time;
        this.pending = { strip: 0 };
      }
    }

    get texture() { return this.maps[this.front].tex; }
    /** vec4: centre x, centre z, 1/size, - */
    get rect() { return [this.center[0], this.center[1], 1 / SIZE, 0]; }
  }

  ATC.CloudMap = CloudMap;
})(window.ATC);
