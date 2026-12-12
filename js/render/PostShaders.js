/* Post-processing: bloom chain, crepuscular rays, ACES filmic tone mapping,
 * colour grading, vignette, grain and cinematic letterbox. */
'use strict';

(function (ATC) {
  const H = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
`;

  const BRIGHT_FS = H + `
uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uExposure; uniform float uThreshold;
void main(){
  vec3 c = vec3(0.0);
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2( 1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0,  1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
  c = c * 0.25 * uExposure;
  float l = max(c.r, max(c.g, c.b));
  float knee = uThreshold * 0.6;
  float soft = clamp(l - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  float w = max(soft, l - uThreshold) / max(l, 1e-4);
  o = vec4(min(c * w, vec3(40.0)), 1.0);
}`;

  const DOWN_FS = H + `
uniform sampler2D uSrc; uniform vec2 uTexel;
void main(){
  vec3 c = texture(uSrc, vUv).rgb * 4.0;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2( 1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0,  1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
  o = vec4(c / 8.0, 1.0);
}`;

  const UP_FS = H + `
uniform sampler2D uSrc; uniform sampler2D uBase; uniform vec2 uTexel; uniform float uMix;
void main(){
  vec3 c = vec3(0.0);
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, 0.0)).rgb * 2.0;
  c += texture(uSrc, vUv + uTexel * vec2( 1.0, 0.0)).rgb * 2.0;
  c += texture(uSrc, vUv + uTexel * vec2(0.0, -1.0)).rgb * 2.0;
  c += texture(uSrc, vUv + uTexel * vec2(0.0,  1.0)).rgb * 2.0;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2( 1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0,  1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
  c /= 12.0;
  o = vec4(texture(uBase, vUv).rgb + c * uMix, 1.0);
}`;

  const RAYS_FS = H + `
uniform sampler2D uClouds; uniform vec2 uSunUV; uniform float uAspect; uniform int uSamples;
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main(){
  vec2 delta = uSunUV - vUv;
  vec2 stepv = delta / float(uSamples);
  vec2 s = vUv + stepv * ign(gl_FragCoord.xy);
  float acc = 0.0, decay = 1.0, wsum = 0.0;
  for (int i = 0; i < 64; i++){
    if (i >= uSamples) break;
    vec2 dd = (s - uSunUV) * vec2(uAspect, 1.0);
    float m = exp(-dot(dd, dd) * 5.0);
    float T = (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) ? 1.0 : texture(uClouds, s).a;
    acc += T * m * decay;
    wsum += decay;
    decay *= 0.97;
    s += stepv;
  }
  vec2 d0 = (vUv - uSunUV) * vec2(uAspect, 1.0);
  float falloff = exp(-dot(d0, d0) * 3.0);
  o = vec4(acc / wsum * falloff, 0.0, 0.0, 1.0);
}`;

  const FINAL_FS = H + `
uniform sampler2D uHDR; uniform sampler2D uBloom; uniform sampler2D uRays;
uniform float uExposure; uniform float uBloomStr; uniform vec3 uRayColor; uniform float uRayStr;
uniform vec4 uGrade;      // saturation, contrast, vignette, grain
uniform vec3 uTint;       // white balance multiplier
uniform vec3 uLift;
uniform float uLetterbox; uniform float uTime; uniform float uInCloud; uniform vec2 uRes;

vec3 RRTAndODTFit(vec3 v){
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}
vec3 aces(vec3 c){
  const mat3 ACESIn = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 ACESOut = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  c = ACESIn * c; c = RRTAndODTFit(c); c = ACESOut * c;
  return clamp(c, 0.0, 1.0);
}
vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

void main(){
  vec3 c = texture(uHDR, vUv).rgb;
  c += texture(uBloom, vUv).rgb * uBloomStr / max(uExposure, 1e-3);
  c += uRayColor * texture(uRays, vUv).r * uRayStr;
  c *= uExposure * uTint;
  c = aces(c * 1.25);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uGrade.x * (1.0 - uInCloud * 0.25));
  c = clamp((c - 0.5) * uGrade.y + 0.5, 0.0, 1.0);
  c = c + uLift * (1.0 - c);
  vec2 q = vUv - 0.5;
  float vig = 1.0 - uGrade.z * smoothstep(0.25, 0.85, length(q * vec2(uRes.x / uRes.y, 1.0)) * 0.9);
  c *= vig;
  c = toSRGB(c);
  c += (hash12(gl_FragCoord.xy + fract(uTime) * 1000.0) - 0.5) * uGrade.w;
  float lb = uLetterbox * 0.11;
  if (vUv.y < lb || vUv.y > 1.0 - lb) c = vec3(0.0);
  o = vec4(c, 1.0);
}`;

  ATC.PostShaders = { BRIGHT_FS, DOWN_FS, UP_FS, RAYS_FS, FINAL_FS };
})(window.ATC);
