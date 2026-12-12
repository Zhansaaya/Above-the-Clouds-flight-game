/* Volumetric cloud raymarcher (rendered at reduced resolution) and the
 * camera "probe" pass that measures how deep inside a cloud the player is. */
'use strict';

(function (ATC) {
  const COMMON = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv;
uniform vec3 uCamPos; uniform vec3 uCamRight; uniform vec3 uCamUp; uniform vec3 uCamFwd;
uniform vec2 uTanFov;
vec3 rayDir(vec2 uv){
  vec2 n = uv * 2.0 - 1.0;
  return normalize(uCamFwd + n.x * uTanFov.x * uCamRight + n.y * uTanFov.y * uCamUp);
}
float sat(float x){ return clamp(x, 0.0, 1.0); }
float remap(float x, float a, float b, float c, float d){ return c + (x - a) / (b - a) * (d - c); }
uniform vec3 uHazeGlow; uniform vec3 uSunDirH;
vec3 hazeTint(vec3 base, vec3 rd){
  vec2 sa = normalize(uSunDirH.xz + vec2(1e-5)); vec2 da = normalize(rd.xz + vec2(1e-5));
  float az = dot(sa, da) * 0.5 + 0.5;
  return base + uHazeGlow * pow(az, 4.0);
}
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

  /* Density field. Layers, bottom to top:
   *   low stratus (380–1300 m) · cumulus cells and stratocumulus seas (from the
   *   cloud-formation map) · cumulonimbus storm cells (streamed) · altocumulus
   *   (≈4.3 km). Cirrus lives in the sky shader. Each cloud's height fraction is
   *   returned so lighting can darken bases and brighten tops per cloud. */
  const DENSITY = `
uniform sampler3D uShape; uniform sampler3D uDetail; uniform sampler2D uWeather; uniform sampler2D uMap;
uniform vec4 uMapRect;  // centre x, centre z, 1/size
uniform vec4 uLayer;    // condensation level, -, lowBase, lowTop
uniform vec4 uCloudA;   // cumulus coverage, density, stratus-ness, low stratus coverage
uniform vec4 uCloudB;   // windX, windZ, evolution, detail strength
uniform vec4 uCloudC;   // stratocumulus sea, vertical development, altocumulus, time
uniform vec4 uCloudD;   // alto base, alto thickness, shear x, shear z
uniform vec4 uWindL;    // low-layer offset xz, alto-layer offset xz
uniform vec4 uQual;     // scattering octaves, detail distance, micro detail, ambient occlusion probe
uniform float uPixAng;
uniform vec4 uTowers[8];  // x, z (cloud space), radius, top
uniform vec4 uTowerK[8];  // strength, anvil, -, -

float cloudDensity(vec3 p, float lodT, out float hOut){
  hOut = 0.5;
  vec3 cs = p + vec3(uCloudB.x, 0.0, uCloudB.y);
  float base = uLayer.x;
  float above = max(p.y - base, 0.0);
  vec2 csh = cs.xz + uCloudD.zw * above;                 // wind shear: tops lean downwind
  // 3D warp: every cloud's cross-section wanders as it rises (no extruded columns)
  bool lightRay = lodT < -1.5;           // shadow rays use a cheaper density
  if (!lightRay){
    vec2 wv = textureLod(uShape, vec3(cs.x, p.y * 1.7, cs.z) * (1.0 / 2300.0) + vec3(0.21, uCloudB.z * 0.6, 0.63), 0.0).gb - 0.5;
    csh += wv * 420.0;
  }
  vec4 w = textureLod(uWeather, csh * (1.0 / 30000.0), 0.0);
  float baseL = base + (w.g - 0.5) * 280.0;              // condensation level drifts gently
  vec4 m = textureLod(uMap, (csh - uMapRect.xy) * uMapRect.z + 0.5, 0.0);
  float env = 0.0, hh = 0.5, cellDens = 1.0;

  // ---- cumulus: individual cells, rounded domes, flat bases
  float dome = m.r;                       // only the clouds that exist right now (see CloudMap)
  if (dome > 0.0){
    float depth = mix(160.0, 420.0 + 4700.0 * uCloudC.y, m.b);
    float h = (p.y - baseL) / depth;
    if (h > 0.0 && h < 1.0){
      // body of near-constant width with a rounded cap; slightly tucked-in flat base.
      // the cap starts lower on flat puffs and higher on towering cells
      float capStart = mix(0.25, 0.62, m.b);
      float k = max(h - capStart, 0.0) / (1.0 - capStart);
      float rad = sqrt(max(1.0 - k * k, 0.0)) * mix(0.82, 1.0, smoothstep(0.0, 0.12, h));
      float thr = 1.0 - rad * rad;
      // bulging lobes stacked at different heights: no two outlines alike, no straight walls
      vec3 lp = vec3(csh.x, p.y * 1.15, csh.y) * (1.0 / 1500.0) + vec3(m.g * 3.1, uCloudB.z * 0.8, m.b * 2.3);
      float lobe = textureLod(uShape, lp, 0.0).r;
      float lobe2 = lightRay ? 0.5 : textureLod(uShape, lp * 2.3 + 0.41, 0.0).g;
      float dl = dome + (lobe - 0.55) * 0.55 + (lobe2 - 0.5) * 0.25 * h;
      float c = sat((dl - thr) * 2.2) * smoothstep(0.0, 0.02, h);
      if (c > env){ env = c; hh = h; cellDens = 0.6 + 0.45 * m.b + 0.35 * m.g; }
    }
  }
  // ---- stratocumulus seas / stratus sheets
  float seaC = sat(remap(m.a, 1.0 - uCloudC.x, 1.0, 0.0, 1.0));
  if (seaC > 0.0){
    float sTop = 240.0 + 820.0 * sqrt(seaC) * (1.0 - uCloudA.z * 0.35);
    float h = (p.y - baseL + 40.0) / sTop;
    if (h > 0.0 && h < 1.0){
      float flatK = mix(1.7, 6.0, uCloudA.z);
      float c = sat((seaC - pow(h, flatK) * 0.88) * 2.4) * smoothstep(0.0, 0.07, h);
      if (c > env){ env = c; hh = h; cellDens = 0.75 + 0.35 * w.a; }
    }
  }
  // ---- cumulonimbus: towers widening into an anvil
  float tn = -1.0;
  for (int i = 0; i < 8; i++){
    float k = uTowerK[i].x;
    if (k <= 0.0) continue;
    vec4 T = uTowers[i];
    float d0 = length(csh - T.xy);
    if (d0 > T.z * 3.0) continue;
    float hy = (p.y - baseL) / (T.w - baseL);
    if (hy <= 0.0 || hy >= 1.0) continue;
    if (tn < 0.0) tn = textureLod(uShape, vec3(csh.x, p.y * 0.8, csh.y) * (1.0 / 1700.0) + vec3(0.5, uCloudB.z, 0.2), 0.0).r;
    float anvil = uTowerK[i].y;
    // a column of stacked turrets narrowing upward, ending in a rounded cauliflower
    // cap (congestus) or spreading into a flat anvil (cumulonimbus)
    float capK = max(hy - 0.7, 0.0) / 0.3;
    float capR = sqrt(max(1.0 - capK * capK, 0.0));
    float shapeR = mix(1.0, 0.5, smoothstep(0.3, 0.9, hy)) * (1.0 + 0.12 * smoothstep(0.0, 0.2, hy));
    shapeR *= mix(capR, 1.0, anvil * smoothstep(0.6, 0.75, hy));
    float anvilR = anvil * smoothstep(0.74, 0.88, hy) * 2.7;
    float r = T.z * max(shapeR, anvilR);
    // turrets climb off-centre: the column's axis wanders with height, per tower
    float sd = fract(sin(dot(T.xy, vec2(12.9898, 78.233))) * 43758.5453);
    vec2 axis = vec2(sin(hy * 4.1 + sd * 30.0), cos(hy * 3.3 + sd * 17.0)) * T.z * 0.32 * hy;
    float dd = length(csh - T.xy - axis);
    float tn2 = textureLod(uShape, vec3(csh.x, p.y * 0.9, csh.y) * (1.0 / 750.0) + vec3(sd, uCloudB.z * 1.4, 0.7), 0.0).g;
    float d = dd / r - (tn - 0.55) * 0.9 - (tn2 - 0.5) * 0.22;
    float topCut = mix(1.0, smoothstep(1.0, 0.93, hy), anvil);
    float c = sat((1.0 - d) * 3.6) * k * smoothstep(0.0, 0.02, hy) * topCut;
    if (c > env){ env = c; hh = hy; cellDens = 1.35; }
  }

  float dens = 0.0;
  if (env > 0.002){
    // two scales of billows: large lobes (1.9 km period) and smaller turrets
    vec3 sp = vec3(csh.x, cs.y, csh.y) * (1.0 / 1900.0) + vec3(0.0, uCloudB.z, 0.0);
    vec4 s = textureLod(uShape, sp, 0.0);
    float fbmS = s.g * 0.625 + s.b * 0.25 + s.a * 0.125;
    float bn = remap(s.r, fbmS - 1.0, 1.0, 0.0, 1.0);
    float big = textureLod(uShape, vec3(csh.x, cs.y * 1.3, csh.y) * (1.0 / 5200.0) + vec3(0.37, uCloudB.z * 0.5, 0.11), 0.0).g;
    bn = sat(bn * 0.8 + (big - 0.5) * 0.45 + 0.1);
    float bc = sat(remap(bn, 1.0 - env, 1.0, 0.0, 1.0)) * env;
    bc = mix(bc, env * 0.8, uCloudA.z * 0.45);          // stratus: smoother, more uniform
    if (lodT >= 0.0 && bc > 0.0 && lodT < uQual.y){
      // level of detail: finer erosion appears as you get closer
      float ld = log2(max(lodT * uPixAng / 17.5, 1.0));
      vec3 dp = vec3(csh.x, cs.y, csh.y) * (1.0 / 560.0) + vec3(uCloudB.z * 2.0, uCloudB.z * 0.6, 0.0);
      vec3 dn = textureLod(uDetail, dp, ld).rgb;
      float dfbm = dn.r * 0.625 + dn.g * 0.25 + dn.b * 0.125;
      float dmod = mix(dfbm, 1.0 - dfbm, sat(hh * 5.0));   // wispy undersides, cauliflower tops
      // fade erosion once a pixel covers more than a few detail cells (prevents grainy distant clouds)
      float foot = lodT * uPixAng;
      float fade = smoothstep(uQual.y, uQual.y * 0.55, lodT) * mix(0.25, 1.0, smoothstep(70.0, 14.0, foot));
      bc = sat(remap(bc, dmod * 0.62 * uCloudB.w * fade, 1.0, 0.0, 1.0));
      if (uQual.z > 0.5 && bc > 0.0 && lodT < 2600.0){
        float micro = textureLod(uDetail, dp * 3.7 + 0.31, 0.0).g;
        bc = sat(remap(bc, micro * 0.2 * smoothstep(2600.0, 700.0, lodT), 1.0, 0.0, 1.0));
      }
      bc = sat(bc * 1.35 - 0.015);     // firmer, sunlit cauliflower edges instead of cotton fuzz
    }
    dens = bc * cellDens;
  }

  // ---- low stratus with variable thickness and transparency
  if (uCloudA.w > 0.0){
    vec3 cl = p + vec3(uWindL.x, 0.0, uWindL.y);
    vec4 wl = textureLod(uWeather, cl.xz * (1.0 / 30000.0) + 0.5, 0.0);
    float lTop = uLayer.z + 220.0 + 650.0 * wl.g;
    if (p.y > uLayer.z && p.y < lTop){
      float lh = (p.y - uLayer.z) / (lTop - uLayer.z);
      float lc = sat(remap(wl.b, 1.0 - uCloudA.w, 1.0, 0.0, 1.0));
      if (lc > 0.0){
        vec4 s2 = textureLod(uShape, cl * (1.0 / 2400.0) + vec3(0.31, uCloudB.z * 0.7, 0.57), 0.0);
        float prof2 = smoothstep(0.0, 0.25, lh) * smoothstep(1.0, 0.45, lh);
        float b2 = sat(remap(s2.r * prof2, 1.0 - lc, 1.0, 0.0, 1.0)) * lc * (0.35 + 0.5 * wl.a);
        if (b2 > dens){ dens = b2; hh = lh; }
      }
    }
  }

  // ---- altocumulus: many small puffs of varied size, in patches with gaps
  if (uCloudC.z > 0.0){
    float ah = (p.y - uCloudD.x) / uCloudD.y;
    if (ah > 0.0 && ah < 1.0){
      vec2 ap = p.xz + uWindL.zw;
      float patchN = textureLod(uWeather, ap * (1.0 / 30000.0) + vec2(0.37, 0.71), 0.0).a;
      patchN = sat((patchN - 0.5) * 2.6 + 0.5);
      float patchC = sat(remap(patchN, 0.8 - uCloudC.z * 0.95, 0.95, 0.0, 1.0)) * smoothstep(0.0, 0.15, uCloudC.z);
      if (patchC > 0.0){
        vec4 sa = textureLod(uShape, vec3(ap.x, p.y * 2.5, ap.y) * (1.0 / 2900.0) + vec3(0.0, uCloudB.z * 1.3, 0.0), 0.0);
        float puffs = sa.b * 0.72 + sa.a * 0.28;
        float prof = 4.0 * ah * (1.0 - ah);
        float c = sat(remap(puffs, 1.0 - patchC * 0.85, 1.0, 0.0, 1.0)) * sat(prof * 1.7);
        if (lodT >= 0.0 && c > 0.0 && lodT < uQual.y){
          float dn = textureLod(uDetail, vec3(ap.x, p.y, ap.y) * (1.0 / 380.0), 0.0).r;
          c = sat(remap(c, dn * 0.45, 1.0, 0.0, 1.0));
        }
        if (c * 0.65 > dens){ dens = c * 0.65; hh = ah; }
      }
    }
  }
  hOut = hh;
  return dens * uCloudA.y;
}
`;

  const CLOUD_FS = COMMON + DENSITY + `
layout(location = 0) out vec4 outColor;
uniform vec4 uMarch;      // steps, lightSteps, grow, baseStep
uniform vec2 uSlab;       // yMin, yMax
uniform float uMaxDist;
uniform float uExt;
uniform vec3 uLightDir; uniform vec3 uLightColor;
uniform vec3 uAmbTop; uniform vec3 uAmbBottom; uniform vec3 uAmbAdd;
uniform vec3 uHazeColor; uniform float uHaze;
uniform float uDarkness;
uniform vec4 uFlash; uniform vec3 uFlashColor;
uniform float uFrame;
uniform vec2 uSub; uniform vec2 uFullSize;

float hg(float mu, float g){ float g2 = g * g; return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * mu, 1.5); }

float lightOD(vec3 p){
  float od = 0.0; float s = 60.0; vec3 q = p; float h;
  int n = int(uMarch.y);
  for (int i = 0; i < 8; i++){
    if (i >= n) break;
    q += uLightDir * s;
    od += cloudDensity(q, -2.0, h) * s;
    s *= 1.85;
  }
  return od * uExt;
}
float phaseK(float mu, float c){ return 0.3 + 0.8 * mix(hg(mu, 0.82 * c), hg(mu, -0.22 * c), 0.3); }

void main(){
  vec3 ro = uCamPos;
  vec3 rd = rayDir((gl_FragCoord.xy * 2.0 - 0.5 + uSub) / uFullSize);
  float t0, t1;
  if (abs(rd.y) < 1e-5){
    if (ro.y < uSlab.x || ro.y > uSlab.y){ outColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
    t0 = 0.0; t1 = uMaxDist;
  } else {
    float ta = (uSlab.x - ro.y) / rd.y, tb = (uSlab.y - ro.y) / rd.y;
    t0 = max(min(ta, tb), 0.0); t1 = max(ta, tb);
  }
  t1 = min(t1, uMaxDist);
  if (t1 <= t0){ outColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

  float mu = dot(rd, uLightDir);
  float albedo = 1.0 - 0.72 * uDarkness;
  int octaves = int(uQual.x);

  int steps = int(uMarch.x);
  float grow = uMarch.z, baseStep = uMarch.w;
  float t = t0;
  float dt = baseStep + t * grow;
  t += dt * fract(ign(gl_FragCoord.xy) + uFrame * 0.618034);
  vec3 col = vec3(0.0); float T = 1.0; float dAcc = 0.0, wAcc = 0.0;
  // adaptive marching: long cheap strides through clear air, then fine steps
  // (a third of the stride) once inside a cloud, so surfaces stay crisp
  bool fine = false; int emptyFine = 0; float tExit = t0;
  for (int i = 0; i < 220; i++){
    if (i >= steps || t > t1 || T < 0.008) break;
    float stride = baseStep + t * grow;
    vec3 p = ro + rd * t;
    float h;
    if (!fine){
      float dc = cloudDensity(p, -1.0, h);
      if (dc > 0.0){
        fine = true; emptyFine = 0;
        t = max(t - stride * 0.7, tExit);
        dt = stride * 0.3;
        t += dt;
        continue;
      }
      dt = stride;
      t += dt;
      continue;
    }
    dt = stride * 0.3;
    float d = cloudDensity(p, t, h);
    if (d > 0.0005){
      emptyFine = 0;
      float od = lightOD(p);
      float hh = sat(h);
      // multiple scattering approximated by octaves of attenuated extinction and
      // flattened phase (soft light deep inside, bright silver edges against the sun)
      float ms = 0.0, a = 1.0, b = 1.0, c = 1.0;
      for (int k = 0; k < 3; k++){
        if (k >= octaves) break;
        ms += a * exp(-od * b) * phaseK(mu, c);
        a *= 0.5; b *= 0.28; c *= 0.5;
      }
      ms /= 1.0 + 0.32 * float(octaves - 1);   // same overall brightness on every quality preset
      // dark creases between billows when the cloud is seen against the light
      float inscatter = mix(0.3, 1.0, sat(pow(d * 4.0, mix(0.6, 1.7, hh))));
      float powder = 1.0 - exp(-d * uExt * 120.0);
      float edgeDark = mix(1.0, mix(0.55, 1.0, powder), 0.5 + 0.5 * (1.0 - max(mu, 0.0)));
      vec3 sun = uLightColor * ms * edgeDark * mix(1.0, inscatter, 0.55);
      // sky light: bright tops, dark bases, occluded inside dense cores
      float ao = mix(0.5, 1.0, exp(-d * 1.3));
      if (uQual.w > 0.5){
        float hu; float du = cloudDensity(p + vec3(0.0, 220.0, 0.0), -2.0, hu);
        ao *= mix(0.45, 1.0, exp(-du * uExt * 260.0));
      }
      vec3 amb = (mix(uAmbBottom * 0.28, uAmbTop, smoothstep(0.0, 1.0, hh)) * ao + uAmbAdd * (0.5 + hh)) * 0.62;
      vec3 S = (sun + amb) * albedo;
      if (uFlash.w > 0.0){
        float fd = length(p - uFlash.xyz);
        S += uFlashColor * uFlash.w * exp(-fd / 1500.0) * 6.0;
      }
      float sig = d * uExt;
      float tr = exp(-sig * dt);
      col += T * S * (1.0 - tr);
      float aa = T * (1.0 - tr);
      wAcc += aa; dAcc += t * aa;
      T *= tr;
    } else if (++emptyFine > 5){
      fine = false; tExit = t + dt;
    }
    t += dt;
  }
  float depth = wAcc > 0.0 ? dAcc / wAcc : t1;
  float fog = 1.0 - exp(-depth * uHaze);
  col = mix(col, hazeTint(uHazeColor, rd) * (1.0 - T), fog);
  outColor = vec4(col, T);
}`;

  /** Measures cloud density around the camera (1×1 output, read back on the CPU). */
  const PROBE_FS = COMMON + DENSITY + `
out vec4 o;
void main(){
  float h; float s = 0.0;
  s += cloudDensity(uCamPos, 0.0, h);
  s += cloudDensity(uCamPos + uCamFwd * 40.0, 40.0, h);
  s += cloudDensity(uCamPos + uCamFwd * 90.0, 90.0, h);
  s += cloudDensity(uCamPos + uCamUp * 30.0, 30.0, h);
  float fogginess = 1.0 - exp(-s * 18.0);
  // height inside main layer relative to local top, for "emerge above" detection
  o = vec4(fogginess, sat(s * 0.25), sat(h * 0.5), 1.0);
}`;

  /** Temporal accumulation: reprojects last frame's clouds (depth estimated from
   * the cloud slab) and blends with the new noisy frame, clamped to the local
   * neighbourhood to avoid ghosting. Turns jittered low-res marching into smooth clouds. */
  const RESOLVE_FS = COMMON + `
out vec4 o;
uniform sampler2D uCur; uniform sampler2D uHist;
uniform vec3 uPrevPos; uniform vec3 uPrevRight; uniform vec3 uPrevUp; uniform vec3 uPrevFwd; uniform vec2 uPrevTan;
uniform vec2 uSlab; uniform float uReset; uniform float uBlend; uniform vec2 uSub;
void main(){
  vec3 rd = rayDir(vUv);
  float depth;
  if (uCamPos.y > uSlab.y && rd.y < 0.0) depth = (uSlab.y - uCamPos.y) / rd.y + 350.0;
  else if (uCamPos.y < uSlab.x && rd.y > 0.0) depth = (uSlab.x - uCamPos.y) / rd.y + 350.0;
  else depth = 1200.0;
  depth = min(depth, 40000.0);
  vec3 v = uCamPos + rd * depth - uPrevPos;
  float z = dot(v, uPrevFwd);
  ivec2 ip = ivec2(gl_FragCoord.xy);
  ivec2 lp = ip / 2;
  ivec2 sz = textureSize(uCur, 0) - 1;
  bool fresh = (ip.x - lp.x * 2) == int(uSub.x) && (ip.y - lp.y * 2) == int(uSub.y);
  vec4 cur = texelFetch(uCur, clamp(lp, ivec2(0), sz), 0);
  vec4 mn = cur, mx = cur;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
    vec4 c = texelFetch(uCur, clamp(lp + ivec2(x, y), ivec2(0), sz), 0);
    mn = min(mn, c); mx = max(mx, c);
  }
  vec4 bil = texture(uCur, vUv);
  if (z <= 1.0 || uReset > 0.5){ o = fresh ? cur : bil; return; }
  vec2 puv = vec2(dot(v, uPrevRight) / (z * uPrevTan.x), dot(v, uPrevUp) / (z * uPrevTan.y)) * 0.5 + 0.5;
  if (puv.x < 0.0 || puv.x > 1.0 || puv.y < 0.0 || puv.y > 1.0){ o = fresh ? cur : bil; return; }
  vec4 hist = texture(uHist, puv);
  vec4 ext = (mx - mn) * 0.3 + 0.002;
  hist = clamp(hist, mn - ext, mx + ext);
  o = fresh ? mix(hist, cur, uBlend) : hist;
}`;

  ATC.CloudShaders = { COMMON, DENSITY, CLOUD_FS, PROBE_FS, RESOLVE_FS };
})(window.ATC);
