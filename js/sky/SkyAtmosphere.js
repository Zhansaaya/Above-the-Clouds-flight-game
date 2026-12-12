/* Turns sun/moon positions + weather into every colour the renderer needs:
 * sky gradient, sunlight through the atmosphere (air-mass extinction, so golden
 * hour and sunset colours appear naturally), ambient light, haze, exposure and
 * colour grading. Dawn and dusk use separate palettes. */
'use strict';

(function (ATC) {
  const M = ATC.M;
  const K = M.keyframes;

  const ZENITH = [[-18, .0014, .0022, .0068], [-11, .006, .009, .03], [-6, .016, .024, .085], [-2, .032, .058, .19],
    [2, .055, .12, .34], [8, .08, .2, .54], [20, .09, .245, .70], [60, .07, .22, .72]];
  const HORIZON_AM = [[-18, .004, .007, .018], [-11, .02, .022, .055], [-6, .16, .11, .2], [-2, .42, .3, .36],
    [2, .62, .52, .5], [8, .74, .72, .72], [20, .58, .69, .86], [60, .50, .64, .86]];
  const HORIZON_PM = [[-18, .004, .007, .018], [-11, .026, .02, .06], [-6, .2, .1, .19], [-2, .45, .27, .32],
    [2, .6, .44, .42], [8, .78, .68, .6], [20, .58, .69, .86], [60, .50, .64, .86]];
  const GLOW_AM = [[-18, 0, 0, 0], [-11, .03, .015, .04], [-6, .36, .15, .2], [-2, 1.0, .5, .3], [3, 1.25, .72, .38],
    [10, .5, .42, .32], [25, .12, .1, .08], [60, .04, .04, .04]];
  const GLOW_PM = [[-18, 0, 0, 0], [-11, .05, .015, .06], [-6, .42, .1, .14], [-2, 1.15, .36, .12], [3, 1.45, .58, .2],
    [10, .65, .42, .22], [25, .12, .1, .08], [60, .04, .04, .04]];
  const EXPOSURE = [[-18, 7.0], [-11, 6.0], [-6, 3.6], [-2, 1.6], [2, 1.02], [8, 0.98], [25, 0.95], [60, 0.9]];
  const SATURATION = [[-18, 0.85], [-8, 1.05], [-2, 1.25], [6, 1.22], [20, 1.1], [60, 1.08]];
  const TINT = [[-18, .9, .97, 1.12], [-6, .94, .97, 1.07], [-1, 1.06, 1.0, .94], [8, 1.04, 1.0, .96], [25, 1, 1, 1], [60, 1, 1, 1]];

  const BETA = [0.045, 0.10, 0.235];

  function airmass(elevDeg) {
    const e = Math.max(elevDeg, -2.5);
    return 1 / (Math.sin(Math.max(e, 0.0) * M.DEG) + 0.15 * Math.pow(e + 3.885, -1.253));
  }

  class SkyAtmosphere {
    /**
     * @param {ATC.DayNightSystem} dn
     * @param {Object} w blended weather params
     * @param {Object} ev environmental-event modifiers
     * @param {number} galaxy galaxy-mode blend 0..1
     */
    compute(dn, w, ev, galaxy) {
      const sunDir = dn.sunDir(), moonDir = dn.moonDir();
      const e = Math.asin(M.clamp(sunDir[1], -1, 1)) / M.DEG;
      const me = Math.asin(M.clamp(moonDir[1], -1, 1)) / M.DEG;
      const am = airmass(e);
      const pm = dn.rising ? 0 : 1;
      const pick = (A, B) => M.mix3(K(A, e), K(B, e), pm);

      // weather influence
      const oc = M.clamp(Math.max(w.highDeck * 0.9, (w.coverage - 0.7) * 2.5) * (1 - ev.sunBreak * 0.8), 0, 1);
      const dim = M.clamp(w.sunDim * (1 - ev.sunBreak * 0.85), 0, 1);

      // sunlight through the air
      const trans = BETA.map((b) => Math.exp(-b * am));
      const sunVis = M.smoothstep(-1.8, 2.0, e);
      const sunLight = M.scale(trans, 2.45 * sunVis * (1 - dim * 0.82));
      const sunDisk = M.scale(trans, 260 * M.smoothstep(-1.2, 0.6, e));

      const moonUp = M.smoothstep(-3, 6, me);
      const moonLight = M.scale([0.5, 0.62, 0.92], 0.07 * moonUp * (1 - dim * 0.65) * (1 + galaxy * 0.7));
      const moonColor = M.scale([0.9, 0.93, 1.0], moonUp * 0.06 * (1 + galaxy * 0.3));

      const wSun = M.smoothstep(-6, -1.5, e);
      const lightDirRaw = wSun > 0.5 ? sunDir : moonDir;
      const lightDir = M.norm([lightDirRaw[0], Math.max(lightDirRaw[1], -0.06), lightDirRaw[2]]);
      const lightColor = M.add(M.scale(sunLight, wSun), M.scale(moonLight, 1 - wSun));

      // sky colours
      let zenith = K(ZENITH, e);
      let horizon = pick(HORIZON_AM, HORIZON_PM);
      let horizonGlow = pick(GLOW_AM, GLOW_PM);
      horizonGlow = M.scale(horizonGlow, 1 + ev.horizonBoost * 0.9);
      if (galaxy > 0) {
        zenith = M.mix3(zenith, M.mul(zenith, [0.75, 0.9, 1.15]), galaxy);
        horizon = M.mix3(horizon, M.mul(horizon, [0.6, 0.8, 1.3]), galaxy);
      }
      const gray = (c, k) => { const l = M.lum(c) * k; return [l * 0.9, l * 0.95, l * 1.05]; };
      zenith = M.mix3(zenith, gray(zenith, 0.85), oc * 0.85);
      horizon = M.mix3(horizon, gray(horizon, 0.9), oc * 0.75);
      horizonGlow = M.scale(horizonGlow, 1 - oc * 0.75);
      const darkK = 1 - w.darkness * 0.55;
      zenith = M.scale(zenith, darkK); horizon = M.scale(horizon, darkK);
      if (w.cold > 0) {
        zenith = M.mix3(zenith, M.mul(zenith, [0.85, 0.95, 1.15]), w.cold);
        horizon = M.mix3(horizon, M.mul(horizon, [0.88, 0.96, 1.12]), w.cold);
      }
      const sunGlow = M.scale(M.mul(trans, [1.0, 0.92, 0.8]), 1.1 * sunVis * (1 - dim * 0.9));

      // ambient for clouds
      let ambTop = M.add(M.scale(zenith, 1.05), M.scale(horizon, 0.3));
      let ambBottom = M.add(M.scale(horizon, 0.32), M.scale(horizonGlow, 0.18 * (1 - oc)));
      ambTop = M.add(ambTop, M.scale(moonLight, 0.25));
      ambBottom = M.add(ambBottom, M.scale(moonLight, 0.12));
      // overcast light becomes diffuse: a bit more ambient, less direct
      ambTop = M.scale(ambTop, 1 + oc * 0.6);

      const night = M.smoothstep(-3, -13, e) * (1 - w.fog * 0.9);
      let hazeColor = M.mix3(horizon, zenith, 0.3);
      const hazeGlow = M.scale(horizonGlow, 0.55);
      const fogColor = M.add(M.scale(ambTop, 1.1), M.scale(lightColor, 0.12));

      let exposure = K(EXPOSURE, e)[0] * (1 + oc * 0.25 - w.darkness * 0.15) * (1 + galaxy * 0.15);
      if (e < -6) exposure *= 1 - moonUp * 0.25;
      const tint = K(TINT, e);
      const coldTint = M.mix3(tint, M.mul(tint, [0.94, 0.98, 1.06]), w.cold);

      return {
        sunDir, moonDir, sunElev: e, moonElev: me, lightDir, lightColor, sunDisk, sunVisible: sunVis,
        moonColor, zenith, horizon, horizonGlow, sunGlow, ambTop, ambBottom,
        ambAdd: [0, 0, 0], hazeColor, hazeGlow, haze: 0.000032 * w.haze, fogColor, night,
        starRot: dn.starRotation(), overcast: oc,
        grade: {
          exposure, bloom: 0.07 + galaxy * 0.04, saturation: K(SATURATION, e)[0] * (1 - oc * 0.2),
          contrast: 1.08 + w.darkness * 0.08, vignette: 0.28, grain: 0.012, tint: coldTint,
          lift: [0.003 * night, 0.005 * night, 0.012 * night],
        },
      };
    }
  }

  ATC.SkyAtmosphere = SkyAtmosphere;
})(window.ATC);
