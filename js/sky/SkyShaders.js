/* Full-resolution sky + composite pass: atmosphere gradient, sun, moon, stars,
 * constellations, Milky Way, meteors, aurora, cirrus, overcast deck, ocean,
 * rain curtains, rainbow, lightning glow — then the cloud buffer on top. */
'use strict';

(function (ATC) {
  const SKY_FS = ATC.CloudShaders.COMMON + `
out vec4 outColor;
uniform sampler2D uClouds; uniform sampler3D uShape;
uniform vec3 uSunDir; uniform vec3 uMoonDir;
uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uHorizonGlow; uniform vec3 uSunGlow;
uniform vec3 uSunDisk; uniform vec3 uMoonColor; uniform vec3 uLightColor; uniform vec3 uAmbTop;
uniform vec3 uHazeColor; uniform float uHaze;
uniform float uNight;          // star visibility 0..1
uniform mat3 uStarRot;         // world -> celestial
uniform vec4 uGalaxy;          // milky way intensity, dust drift, constellation alpha, star boost
uniform vec4 uAurora;          // intensity, time, -, -
uniform float uRainbow;
uniform vec4 uHigh;            // cirrus coverage, deck coverage, time, deck darkness
uniform vec2 uWind; uniform float uCirrusDir;
uniform vec4 uFlashSky;        // dir, intensity
uniform vec3 uFlashColor;
uniform vec4 uMeteorA[4];      // head-start dir, progress
uniform vec4 uMeteorB[4];      // end dir, brightness
uniform vec4 uConStars[32];    // celestial dir, brightness
uniform vec4 uConA[24];        // line start (celestial), alpha
uniform vec4 uConB[24];        // line end
uniform float uPixelAngle;
uniform float uTime;
uniform vec2 uFog;             // weather fog amount, rain curtains
uniform vec3 uFogColor;

const vec3 GAL_N = vec3(-0.8676, -0.1981, 0.4560);  // galactic north pole (celestial xyz)
const vec3 GAL_C = vec3(-0.0548, -0.8734, -0.4838); // galactic centre

vec3 skyBase(vec3 d){
  float h = d.y;
  float hp = max(h, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(hp, 0.36));
  vec2 sa = normalize(uSunDir.xz + vec2(1e-5));
  vec2 da = normalize(d.xz + vec2(1e-5));
  float az = dot(sa, da) * 0.5 + 0.5;
  col += uHorizonGlow * pow(az, 3.0) * exp(-abs(h) * 7.0);
  float mu = max(dot(d, uSunDir), 0.0);
  col += uSunGlow * (pow(mu, 24.0) * 0.28 + pow(mu, 220.0) * 0.8 + pow(mu, 2500.0) * 2.2);
  float mm = max(dot(d, uMoonDir), 0.0);
  col += uMoonColor * (pow(mm, 60.0) * 0.06 + pow(mm, 900.0) * 0.25) * uNight;
  if (h < 0.0) col = mix(col, uHorizon * 0.55, smoothstep(0.0, -0.25, h));
  return col;
}

vec3 hash33(vec3 p){
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// ---------- stars (cube-face grid, 3x3 neighbourhood) ----------
vec2 cubeUV(vec3 d, out float face){
  vec3 a = abs(d);
  if (a.x >= a.y && a.x >= a.z){ face = d.x > 0.0 ? 0.0 : 1.0; return d.zy / a.x; }
  if (a.y >= a.z){ face = d.y > 0.0 ? 2.0 : 3.0; return d.xz / a.y; }
  face = d.z > 0.0 ? 4.0 : 5.0; return d.xy / a.z;
}
vec3 starColor(float t){
  return mix(mix(vec3(0.65, 0.75, 1.0), vec3(1.0, 0.98, 0.95), smoothstep(0.0, 0.5, t)),
             vec3(1.0, 0.78, 0.55), smoothstep(0.6, 1.0, t));
}
vec3 starLayer(vec3 c, float res, float prob, float seed, float boost){
  float face; vec2 uv = cubeUV(c, face);
  vec2 g = (uv * 0.5 + 0.5) * res;
  vec2 id = floor(g);
  vec3 acc = vec3(0.0);
  float pxUV = uPixelAngle * res * 0.5;     // one pixel in grid units (approx.)
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
    vec2 cid = id + vec2(float(x), float(y));
    vec3 h = hash33(vec3(cid, face * 31.0 + seed));
    if (h.x > prob * boost) continue;
    vec2 sp = cid + 0.15 + 0.7 * h.yz;
    float dd = length(g - sp) / max(pxUV, 1e-4);
    float b = pow(fract(h.x * 13.7 + h.y * 7.3), 11.0) * 0.45 + 0.006;
    float tw = 0.75 + 0.25 * sin(uTime * (2.0 + h.z * 4.0) + h.y * 40.0);
    acc += starColor(h.z) * b * tw * exp(-dd * dd * 1.3);
  }
  return acc;
}

float mwBand(vec3 c){
  float b = dot(c, GAL_N);
  vec3 inPlane = normalize(c - GAL_N * b + 1e-5);
  float lon = acos(clamp(dot(inPlane, GAL_C), -1.0, 1.0));
  float core = exp(-lon * lon / 0.55);
  float width = 0.10 + 0.13 * core;
  return exp(-b * b / (width * width)) * (0.45 + 0.75 * core);
}

vec3 milkyWay(vec3 c){
  float b = dot(c, GAL_N);
  vec3 inPlane = normalize(c - GAL_N * b + 1e-5);
  float lon = acos(clamp(dot(inPlane, GAL_C), -1.0, 1.0));
  float core = exp(-lon * lon / 0.55);
  float band = mwBand(c);
  if (band < 0.002) return vec3(0.0);
  vec3 q = c * 1.6 + vec3(uGalaxy.y * 0.01, 0.0, 0.0);
  float n1 = textureLod(uShape, q, 0.0).r;
  float n2 = textureLod(uShape, c * 4.3 + 0.37, 0.0).g;
  float n3 = textureLod(uShape, c * 9.0 + 0.71, 0.0).b;
  float clumps = 0.35 + 0.9 * n1 * (0.6 + 0.6 * n2) + 0.25 * n3;
  float lanes = smoothstep(0.42, 0.78, textureLod(uShape, c * 2.4 + vec3(0.13, uGalaxy.y * 0.004, 0.5), 0.0).r);
  float laneMask = exp(-b * b / 0.012) * (0.35 + 0.65 * core);
  vec3 warm = vec3(1.0, 0.84, 0.66), cool = vec3(0.62, 0.72, 1.0);
  vec3 col = mix(cool, warm, core * 0.9 + n2 * 0.2) * band * clumps;
  col *= 1.0 - lanes * laneMask * 0.9;
  float neb = smoothstep(0.62, 0.92, textureLod(uShape, c * 5.5 + 1.7, 0.0).r) * band;
  col += vec3(1.0, 0.32, 0.5) * neb * 0.55;
  col += vec3(0.3, 0.55, 1.0) * smoothstep(0.66, 0.95, textureLod(uShape, c * 3.1 + 2.3, 0.0).g) * band * 0.3;
  col += vec3(0.9, 0.9, 1.0) * exp(-b * b / 0.25) * 0.06;   // faint galactic glow
  return col;
}

float segDist(vec3 p, vec3 a, vec3 b){
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
  return length(pa - ba * h);
}

vec3 constellations(vec3 c){
  vec3 acc = vec3(0.0);
  float px = uPixelAngle;
  for (int i = 0; i < 32; i++){
    vec4 s = uConStars[i];
    if (s.w <= 0.0) continue;
    float a = length(c - s.xyz) / px;
    acc += vec3(0.95, 0.97, 1.0) * s.w * (exp(-a * a * 0.9) * 0.35 + exp(-a * 0.55) * 0.012);
  }
  if (uGalaxy.z > 0.0){
    float line = 0.0;
    for (int i = 0; i < 24; i++){
      if (uConA[i].w <= 0.0) continue;
      float d = segDist(c, uConA[i].xyz, uConB[i].xyz) / px;
      line = max(line, smoothstep(1.3, 0.2, d));
    }
    acc += vec3(0.45, 0.6, 1.0) * line * uGalaxy.z * 0.012;
  }
  return acc;
}

vec3 meteors(vec3 d){
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 4; i++){
    float prog = uMeteorA[i].w;
    float br = uMeteorB[i].w;
    if (br <= 0.0) continue;
    vec3 s = uMeteorA[i].xyz, e = uMeteorB[i].xyz;
    vec3 head = normalize(mix(s, e, prog));
    vec3 tail = normalize(mix(s, e, max(prog - 0.35, 0.0)));
    vec3 pa = d - tail, ba = head - tail;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
    float dist = length(pa - ba * h) / uPixelAngle;
    float fade = sin(3.14159 * clamp(prog, 0.0, 1.0));
    acc += vec3(0.85, 0.92, 1.0) * exp(-dist * dist * 0.6) * h * h * br * fade * 0.6;
  }
  return acc;
}

vec3 aurora(vec3 d){
  if (uAurora.x <= 0.0 || d.y < 0.01) return vec3(0.0);
  vec3 acc = vec3(0.0);
  float t = uAurora.y;
  float jit = ign(gl_FragCoord.xy);
  for (int i = 0; i < 22; i++){
    float fi = (float(i) + jit) / 22.0;
    float hh = 1.0 + fi * 1.4;
    vec2 p = d.xz / (d.y + 0.05) * hh * 0.22;
    p.y += 0.9;
    float n = textureLod(uShape, vec3(p.x * 0.35 + t * 0.006, p.y * 0.12, t * 0.004 + 0.5), 0.0).r;
    float n2 = textureLod(uShape, vec3(p.x * 0.9 - t * 0.01, p.y * 0.3, fi * 0.1), 0.0).g;
    float rib = abs(sin((n * 6.0 + p.y * 2.0 + n2 * 1.5) * 3.14159));
    float curtain = pow(1.0 - rib, 7.0) * (0.4 + n2);
    vec3 c = mix(vec3(0.1, 1.0, 0.45), vec3(0.15, 0.85, 0.9), smoothstep(0.1, 0.45, fi));
    c = mix(c, vec3(0.55, 0.25, 1.0), smoothstep(0.45, 1.0, fi));
    acc += c * curtain * (1.0 - fi) * (1.0 - fi);
  }
  acc *= 0.05 * smoothstep(0.01, 0.2, d.y) * (0.6 + 0.4 * smoothstep(-0.4, 0.6, -d.z));
  return acc * uAurora.x;
}

vec3 moonDisk(vec3 d){
  vec3 m = uMoonDir;
  float r = 0.0135;
  vec3 t1 = normalize(cross(m, vec3(0.0, 1.0, 0.0)));
  vec3 t2 = cross(t1, m);
  vec2 uv = vec2(dot(d, t1), dot(d, t2)) / r;
  float l = length(uv);
  if (l > 1.05 || dot(d, m) < 0.0) return vec3(0.0);
  float z = sqrt(max(1.0 - l * l, 0.0));
  vec3 n = normalize(t1 * uv.x + t2 * uv.y + m * z);
  vec3 sp = vec3(uv * 0.5, z * 0.5);
  float maria = smoothstep(0.45, 0.7, textureLod(uShape, sp * 0.9 + 0.2, 0.0).r);
  float crat = textureLod(uShape, sp * 3.0 + 0.6, 0.0).b;
  float alb = 0.78 - maria * 0.32 + (crat - 0.5) * 0.18;
  vec3 ld = normalize(uSunDir + m * 0.35);
  float lit = smoothstep(-0.05, 0.25, dot(n, ld)) * 0.9 + 0.05;
  float edge = smoothstep(1.0, 0.93, l);
  return uMoonColor * alb * lit * edge * 9.0;
}

vec3 rainbowSpec(float t){
  t = clamp(t, 0.0, 1.0);
  return vec3(smoothstep(0.45, 0.85, t) + smoothstep(0.18, 0.0, t) * 0.45,
              smoothstep(0.15, 0.5, t) * smoothstep(0.98, 0.62, t),
              smoothstep(0.58, 0.18, t));
}

void main(){
  vec3 rd = rayDir(vUv);
  vec3 col;
  float horizonFade = smoothstep(-0.03, 0.12, rd.y);

  if (rd.y < 0.0 && uCamPos.y > 0.0){
    // ocean far below
    float t = -uCamPos.y / rd.y;
    vec3 rf = reflect(rd, vec3(0.0, 1.0, 0.0));
    float fres = 0.02 + 0.98 * pow(1.0 - max(-rd.y, 0.0), 5.0);
    vec3 deep = vec3(0.004, 0.018, 0.032) * (0.3 + 1.6 * length(uAmbTop));
    vec3 ocean = mix(deep, skyBase(rf) * 0.75, fres);
    float gl = pow(max(dot(rf, uSunDir), 0.0), 300.0);
    ocean += uSunDisk * gl * 0.02;
    float fogT = 1.0 - exp(-t * uHaze * 0.5);
    vec3 hz = mix(hazeTint(uHazeColor, rd), skyBase(normalize(vec3(rd.x, 0.0005, rd.z))), smoothstep(-0.12, 0.0, rd.y));
    col = mix(ocean, hz, fogT);
  } else {
    col = skyBase(rd);
    if (uNight > 0.001){
      vec3 c = uStarRot * rd;
      float mw = mwBand(c);
      vec3 night = vec3(0.0);
      float boost = uGalaxy.w * (1.0 + mw * 4.0);
      night += starLayer(c, 240.0, 0.075, 1.0, boost);
      night += starLayer(c, 520.0, 0.06, 7.0, boost) * 0.5;
      night += starLayer(c, 90.0, 0.10, 13.0, 1.0) * 1.8;
      night += milkyWay(c) * uGalaxy.x * 0.015;
      night += constellations(c);
      night += meteors(c) ;
      col += night * uNight * horizonFade * (1.0 - uHigh.y * 0.95);
    }
    col += aurora(rd) * (1.0 - uHigh.y * 0.9);
    // sun disk
    float sd = dot(rd, uSunDir);
    float disk = smoothstep(0.99995, 0.999985, sd);
    col += uSunDisk * disk * (1.0 - uHigh.y * 0.92);
    col += moonDisk(rd) * horizonFade * (1.0 - uHigh.y * 0.85);
    col = mix(col, hazeTint(uHazeColor, rd), (1.0 - smoothstep(0.0, 0.08, rd.y)) * 0.35);
  }

  // distant rain curtains
  if (uFog.y > 0.0){
    float az = atan(rd.z, rd.x);
    float n = textureLod(uShape, vec3(az * 0.6, 0.2, uTime * 0.002), 0.0).r;
    float streak = textureLod(uShape, vec3(az * 4.0, rd.y * 0.6 + uTime * 0.02, 0.4), 0.0).g;
    float band = exp(-pow((rd.y + 0.01) / 0.07, 2.0));
    float c = smoothstep(0.45, 0.8, n) * band * (0.6 + 0.4 * streak) * uFog.y;
    col = mix(col, uHazeColor * 0.45, c * 0.7);
  }

  // cirrus & overcast deck
  float camY = uCamPos.y;
  if (uHigh.x > 0.0 || uHigh.y > 0.0){
    float planeY = 8600.0;
    float tP = (planeY - camY) / rd.y;
    if (tP > 0.0){
      // cirrus: thin, fibrous, wind-combed filaments with curling "mares' tails"
      vec2 wp = uCamPos.xz + rd.xz * tP + uWind;
      float ca = cos(uCirrusDir), sa = sin(uCirrusDir);
      vec2 q = mat2(ca, sa, -sa, ca) * wp / 24000.0;
      float lodC = log2(max(tP * uPixelAngle / 24000.0 * 128.0 / max(abs(rd.y), 0.04), 1.0));
      vec2 warp = vec2(textureLod(uShape, vec3(q * 0.3, 0.13), lodC).r, textureLod(uShape, vec3(q * 0.3 + 0.5, 0.41), lodC).g) - 0.5;
      q += warp * vec2(0.8, 0.3);
      float hookC = warp.x * 0.25;
      float patchM = textureLod(uShape, vec3(q * 0.42, 0.21), lodC).r;
      float fib = textureLod(uShape, vec3(q.x * 0.55, (q.y + hookC) * 6.5, 0.63), lodC + 0.5).g;
      float fib2 = textureLod(uShape, vec3(q.x * 1.6, (q.y - hookC) * 15.0, 0.12), lodC + 1.0).b;
      float strands = pow(sat(fib * 0.8 + fib2 * 0.3), 1.6);
      float cover = smoothstep(1.0 - uHigh.x * 0.7, 1.05, patchM * 0.9 + 0.1);
      float cir = cover * (0.3 + 0.7 * strands) * exp(-tP / 95000.0);
      float mu = dot(rd, uSunDir);
      vec3 cc = uLightColor * (0.2 + 1.1 * pow(max(mu, 0.0), 8.0)) + uAmbTop * 0.95;
      col = mix(col, cc, cir * 0.5);
    }
    float deckY = 6400.0;
    float tD = (deckY - camY) / rd.y;
    if (tD > 0.0 && uHigh.y > 0.0){
      vec2 pp = (uCamPos.xz + rd.xz * tD + uWind) / 30000.0;
      float lodD = log2(max(tD * uPixelAngle / 30000.0 * 128.0 / max(abs(rd.y), 0.04), 1.0));
      float n = textureLod(uShape, vec3(pp, 0.6), lodD).r * 0.7 + textureLod(uShape, vec3(pp * 3.0, 0.2), lodD + 1.5).g * 0.3;
      float deck = smoothstep(1.0 - uHigh.y * 1.1, 1.0, n + uHigh.y * 0.45) * smoothstep(0.0, 0.03, abs(rd.y));
      vec3 dc = (uAmbTop * 1.4 + uLightColor * 0.12) * (1.0 - uHigh.w * 0.6);
      col = mix(col, mix(dc, uHazeColor, 1.0 - exp(-tD / 60000.0)), deck * 0.92);
    }
  }

  col = mix(col, uFogColor, uFog.x * 0.9);

  // clouds
  // 4-tap tent filter while upscaling the cloud buffer: hides residual ray-march grain
  vec2 ct = 0.5 / vec2(textureSize(uClouds, 0));
  vec4 cl = (texture(uClouds, vUv + vec2(ct.x, ct.y)) + texture(uClouds, vUv + vec2(-ct.x, ct.y)) +
             texture(uClouds, vUv + vec2(ct.x, -ct.y)) + texture(uClouds, vUv + vec2(-ct.x, -ct.y))) * 0.25;
  col = col * cl.a + cl.rgb;

  // rainbow (primary + secondary, can form full circles below the horizon when flying high)
  if (uRainbow > 0.0){
    float ang = acos(clamp(dot(rd, -uSunDir), -1.0, 1.0)) * 57.29578;
    float x1 = (ang - 40.0) / 2.9;          // 0 = violet (inner) .. 1 = red (outer)
    float x2 = (53.8 - ang) / 3.4;          // secondary bow, colours reversed
    vec3 rb = rainbowSpec(x1) * smoothstep(-0.25, 0.12, x1) * smoothstep(1.25, 0.9, x1);
    rb += rainbowSpec(x2) * smoothstep(-0.25, 0.12, x2) * smoothstep(1.25, 0.9, x2) * 0.32;
    rb += vec3(0.05) * smoothstep(40.0, 30.0, ang) * smoothstep(5.0, 25.0, ang);   // brighter sky inside the bow
    col += rb * uRainbow * length(uLightColor) * 0.085 * (0.55 + 0.45 * cl.a);
  }

  // lightning
  if (uFlashSky.w > 0.0){
    float f = pow(max(dot(rd, uFlashSky.xyz), 0.0), 6.0);
    col += uFlashColor * uFlashSky.w * (0.03 + f * 0.6);
  }
  outColor = vec4(col, 1.0);
}`;

  ATC.SkyShaders = { SKY_FS };
})(window.ATC);
