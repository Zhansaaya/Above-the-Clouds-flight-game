/* GPU-baked tileable noise: Perlin-Worley cloud shapes (128³), erosion detail (32³)
 * and a 2D weather map (coverage / height / low layer / type). */
'use strict';

(function (ATC) {
  const NOISE_LIB = `
vec3 hash33(vec3 p){
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float worley(vec3 p, float F){
  vec3 q = p * F; vec3 id = floor(q); vec3 f = q - id; float md = 10.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++){
    vec3 o = vec3(float(x), float(y), float(z));
    vec3 c = mod(id + o, F);
    vec3 h = hash33(c + uSeed * 17.13 + F * 3.7);
    vec3 d = o + h - f;
    md = min(md, dot(d, d));
  }
  return 1.0 - clamp(sqrt(md), 0.0, 1.0);
}
vec3 grad3(vec3 c, float F){ return normalize(hash33(mod(c, F) + uSeed * 9.1 + F) * 2.0 - 1.0); }
float gnoise(vec3 p, float F){
  vec3 q = p * F; vec3 i = floor(q); vec3 f = q - i;
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n000 = dot(grad3(i + vec3(0,0,0), F), f - vec3(0,0,0));
  float n100 = dot(grad3(i + vec3(1,0,0), F), f - vec3(1,0,0));
  float n010 = dot(grad3(i + vec3(0,1,0), F), f - vec3(0,1,0));
  float n110 = dot(grad3(i + vec3(1,1,0), F), f - vec3(1,1,0));
  float n001 = dot(grad3(i + vec3(0,0,1), F), f - vec3(0,0,1));
  float n101 = dot(grad3(i + vec3(1,0,1), F), f - vec3(1,0,1));
  float n011 = dot(grad3(i + vec3(0,1,1), F), f - vec3(0,1,1));
  float n111 = dot(grad3(i + vec3(1,1,1), F), f - vec3(1,1,1));
  return mix(mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
             mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y), u.z);
}
float pfbm(vec3 p, float F, int oct){
  float s = 0.0, a = 0.5, n = 0.0;
  for (int i = 0; i < 8; i++){ if (i >= oct) break; s += a * gnoise(p, F); n += a; a *= 0.5; F *= 2.0; }
  return s / n;
}
float remap(float x, float a, float b, float c, float d){ return c + (x - a) / (b - a) * (d - c); }
`;

  const HEADER = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform float uZ; uniform float uSeed;
`;

  const SHAPE_FS = HEADER + NOISE_LIB + `
void main(){
  vec3 p = vec3(vUv, uZ);
  float pf = pfbm(p, 4.0, 6) * 0.5 + 0.5;
  pf = clamp((pf - 0.5) * 1.9 + 0.5, 0.0, 1.0);
  float w1 = worley(p, 4.0), w2 = worley(p, 8.0), w3 = worley(p, 16.0), w4 = worley(p, 32.0);
  float wf = w1 * 0.625 + w2 * 0.25 + w3 * 0.125;
  float pw = clamp(remap(pf, 0.0, 1.0, wf, 1.0), 0.0, 1.0);
  o = vec4(pw, wf, w2 * 0.625 + w3 * 0.25 + w4 * 0.125, w3 * 0.75 + w4 * 0.25);
}`;

  const DETAIL_FS = HEADER + NOISE_LIB + `
void main(){
  vec3 p = vec3(vUv, uZ);
  float w1 = worley(p, 2.0), w2 = worley(p, 4.0), w3 = worley(p, 8.0), w4 = worley(p, 16.0);
  o = vec4(w1 * 0.625 + w2 * 0.25 + w3 * 0.125, w2 * 0.625 + w3 * 0.25 + w4 * 0.125, w3 * 0.75 + w4 * 0.25, 1.0);
}`;

  const WEATHER_FS = HEADER + NOISE_LIB + `
void main(){
  vec3 p = vec3(vUv, uZ);
  // coverage: billowy fields broken by worley "valleys"
  float n = pfbm(p, 3.0, 6) * 0.5 + 0.5;
  n = clamp((n - 0.5) * 2.0 + 0.5, 0.0, 1.0);
  float w = worley(p, 7.0) * 0.6 + worley(p, 14.0) * 0.4;
  float cov = smoothstep(0.2, 0.72, n * 0.72 + w * 0.48 - 0.16);
  // top-height variation (towering vs flat regions)
  float h = pfbm(p + 0.37, 2.0, 4) * 0.5 + 0.5;
  h = clamp((h - 0.5) * 2.2 + 0.5, 0.0, 1.0);
  // low stratus layer coverage
  float low = pfbm(p + 0.71, 4.0, 5) * 0.5 + 0.5;
  low = clamp((low - 0.5) * 1.8 + 0.5, 0.0, 1.0);
  float typ = pfbm(p + 0.13, 2.0, 3) * 0.5 + 0.5;
  o = vec4(cov, h, low, typ);
}`;

  ATC.NoiseTextures = {
    create(glc, seed = 1.0) {
      return {
        shape: glc.bake3D(128, SHAPE_FS, { uSeed: seed }),
        detail: glc.bake3D(32, DETAIL_FS, { uSeed: seed + 3.0 }),
        weather: glc.bake2D(512, WEATHER_FS, { uSeed: seed + 7.0 }),
      };
    },
  };
})(window.ATC);
