/* Orchestrates every GPU pass of a frame and manages graphics quality presets
 * (LOW / HIGH / ULTRA) plus adaptive resolution scaling. */
'use strict';

(function (ATC) {
  const M = ATC.M;

  const PRESETS = {
    // qual: [scattering octaves, erosion-detail distance, micro detail, ambient-occlusion probe]
    low:   { cloudScale: 0.4, steps: 64,  lightSteps: 3, grow: 0.085, baseStep: 36, bloomLevels: 4, rays: 24, sceneScale: 1.0, dprCap: 1.0, qual: [1, 7000, 0, 0] },
    high:  { cloudScale: 0.6,  steps: 110,  lightSteps: 4, grow: 0.052, baseStep: 24, bloomLevels: 5, rays: 40, sceneScale: 1.0, dprCap: 1.25, qual: [2, 18000, 0, 0] },
    ultra: { cloudScale: 0.8, steps: 170, lightSteps: 6, grow: 0.035, baseStep: 16, bloomLevels: 6, rays: 56, sceneScale: 1.0, dprCap: 2.0, qual: [3, 32000, 1, 1] },
  };

  class Renderer {
    constructor(canvas, seed = Math.random()) {
      this.canvas = canvas;
      this.glc = new ATC.GLContext(canvas);
      const glc = this.glc, VS = glc.FULLSCREEN_VS, CS = ATC.CloudShaders, PS = ATC.PostShaders;
      this.noise = ATC.NoiseTextures.create(glc, 1.0 + seed * 40.0);
      this.cloudMap = new ATC.CloudMap(glc, seed * 997.0);
      this.p = {
        cloud: glc.program(VS, CS.CLOUD_FS, 'clouds'),
        probe: glc.program(VS, CS.PROBE_FS, 'probe'),
        resolve: glc.program(VS, CS.RESOLVE_FS, 'cloud-resolve'),
        sky: glc.program(VS, ATC.SkyShaders.SKY_FS, 'sky'),
        bright: glc.program(VS, PS.BRIGHT_FS, 'bright'),
        down: glc.program(VS, PS.DOWN_FS, 'down'),
        up: glc.program(VS, PS.UP_FS, 'up'),
        rays: glc.program(VS, PS.RAYS_FS, 'rays'),
        final: glc.program(VS, PS.FINAL_FS, 'final'),
      };
      this.rain = new ATC.RainSystem(glc);
      this.snow = new ATC.SnowSystem(glc);
      this.cloudRT = glc.target(4, 4);
      this.hist = [glc.target(4, 4), glc.target(4, 4)];
      this.histIdx = 0;
      this.prevCam = null;
      this.histReset = true;
      this.hdrRT = glc.target(4, 4);
      this.raysRT = glc.target(4, 4, 'ldr');
      this.probeRT = glc.target(1, 1, 'ldr');
      this.down = []; this.up = [];
      for (let i = 0; i < 7; i++) { this.down.push(glc.target(4, 4)); this.up.push(glc.target(4, 4)); }
      this.probePixel = new Uint8Array(4);
      this.probePBO = glc.gl.createBuffer();
      glc.gl.bindBuffer(glc.gl.PIXEL_PACK_BUFFER, this.probePBO);
      glc.gl.bufferData(glc.gl.PIXEL_PACK_BUFFER, 4, glc.gl.STREAM_READ);
      glc.gl.bindBuffer(glc.gl.PIXEL_PACK_BUFFER, null);
      this.probeFence = null;
      this.sub = [0, 0];
      this.inCloud = 0;
      this.frame = 0;
      this.dyn = 1.0;               // adaptive resolution factor
      this.adaptive = true;
      this.frameMs = 16;
      this._slow = 0; this._fast = 0;
      this.setQuality('high');
    }

    setQuality(q) {
      this.quality = PRESETS[q] ? q : 'high';
      this.q = PRESETS[this.quality];
      this.dyn = 1.0;
      this.rain.setQuality(this.quality);
      this.snow.setQuality(this.quality);
      this.resize();
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, this.q.dprCap);
      const w = Math.floor(window.innerWidth * dpr), h = Math.floor(window.innerHeight * dpr);
      if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
      // the sky, stars and HUD always render at full resolution; adaptive quality
      // only scales the cloud buffer, so the picture stays sharp on slower GPUs
      const s = this.q.sceneScale;
      this.sceneW = Math.max(64, Math.floor(w * s)); this.sceneH = Math.max(64, Math.floor(h * s));
      const cs = this.q.cloudScale * this.dyn;
      const glc = this.glc;
      glc.resizeTarget(this.hdrRT, this.sceneW, this.sceneH);
      // clouds: full cloud-resolution history, but each frame marches only one pixel
      // of every 2x2 block (quarter of the rays); the rest is rebuilt over 4 frames
      this.cloudW = Math.max(16, Math.round(this.sceneW * cs / 2) * 2);
      this.cloudH = Math.max(16, Math.round(this.sceneH * cs / 2) * 2);
      glc.resizeTarget(this.cloudRT, this.cloudW / 2, this.cloudH / 2);
      glc.resizeTarget(this.hist[0], this.cloudW, this.cloudH);
      glc.resizeTarget(this.hist[1], this.cloudW, this.cloudH);
      this.histReset = true;
      glc.resizeTarget(this.raysRT, this.sceneW * 0.25, this.sceneH * 0.25);
      let bw = this.sceneW / 2, bh = this.sceneH / 2;
      for (let i = 0; i < 7; i++) {
        glc.resizeTarget(this.down[i], bw, bh); glc.resizeTarget(this.up[i], bw, bh);
        bw /= 2; bh /= 2;
      }
    }

    /** Adaptive quality: lowers internal resolution when frames get slow. */
    trackPerformance(dtMs) {
      this.frameMs = M.lerp(this.frameMs, dtMs, 0.05);
      if (!this.adaptive) return;
      if (this.frameMs > 24) { this._slow += dtMs; this._fast = 0; }
      else if (this.frameMs < 15.5) { this._fast += dtMs; this._slow = 0; }
      else { this._slow = 0; this._fast = 0; }
      if (this._slow > 1800 && this.dyn > 0.6) { this.dyn = Math.max(0.6, this.dyn - 0.1); this._slow = 0; this.resize(); }
      if (this.dyn > 0.6) this._slowMin = 0;
      if (this._slow > 4000 && this.dyn <= 0.6 && this.quality !== 'low') {
        this._slow = 0;
        ATC.Bus.emit('autoquality', this.quality === 'ultra' ? 'high' : 'low');
      }
      if (this._fast > 5000 && this.dyn < 1.0) { this.dyn = Math.min(1.0, this.dyn + 0.1); this._fast = 0; this.resize(); }
    }

    cloudUniforms(f) {
      const c = f.clouds, cam = f.cam, sky = f.sky;
      return {
        uCamPos: cam.pos, uCamRight: cam.right, uCamUp: cam.up, uCamFwd: cam.fwd, uTanFov: f.tanFov,
        uShape: this.noise.shape, uDetail: this.noise.detail, uWeather: this.noise.weather,
        uLayer: c.layer, uCloudA: c.a, uCloudB: c.b, uCloudC: c.c, uCloudD: c.d, uWindL: c.windL,
        uMap: this.cloudMap.texture, uMapRect: this.cloudMap.rect, uQual: this.q.qual,
        uPixAng: 2 * f.tanFov[1] / Math.max(this.cloudH || 1, 1),
        uTowers: c.towers, uTowerK: c.towerK,
        uMarch: [this.q.steps, this.q.lightSteps, this.q.grow, this.q.baseStep],
        uSlab: c.slab, uMaxDist: 42000, uExt: c.ext,
        uLightDir: sky.lightDir, uLightColor: sky.lightColor, uAmbTop: sky.ambTop, uAmbBottom: sky.ambBottom,
        uAmbAdd: sky.ambAdd, uHazeGlow: sky.hazeGlow, uSunDirH: sky.sunDir, uHazeColor: sky.hazeColor, uHaze: sky.haze, uDarkness: f.weather.darkness,
        uFlash: f.flash.cloud, uFlashColor: f.flash.color, uFrame: this.frame % 64,
        uSub: this.sub, uFullSize: [this.cloudW, this.cloudH],
      };
    }

    render(f) {
      const gl = this.glc.gl, glc = this.glc;
      this.frame++;
      const SUB = [[0, 0], [1, 1], [1, 0], [0, 1]];
      this.sub = SUB[this.frame % 4];
      // stream the cloud-formation map around the player (cloud space)
      this.cloudMap.update([f.cam.pos[0] + f.clouds.windXZ[0], f.cam.pos[2] + f.clouds.windXZ[1]], f.clouds.a[0], f.clouds.c[3]);
      const cu = this.cloudUniforms(f);

      // 1. volumetric clouds (reduced resolution)
      glc.pass(this.p.cloud, cu, this.cloudRT);
      const prev = this.prevCam || { pos: f.cam.pos, right: f.cam.right, up: f.cam.up, fwd: f.cam.fwd, tan: f.tanFov };
      const histOut = this.hist[this.histIdx], histIn = this.hist[1 - this.histIdx];
      glc.pass(this.p.resolve, {
        uCamPos: f.cam.pos, uCamRight: f.cam.right, uCamUp: f.cam.up, uCamFwd: f.cam.fwd, uTanFov: f.tanFov,
        uCur: this.cloudRT.tex, uHist: histIn.tex, uPrevPos: prev.pos, uPrevRight: prev.right, uPrevUp: prev.up,
        uPrevFwd: prev.fwd, uPrevTan: prev.tan, uSlab: f.clouds.slab, uReset: this.histReset ? 1 : 0,
        uBlend: ATC.debugNoTAA ? 1.0 : (f.inCloud > 0.3 ? 0.55 : 0.35), uSub: this.sub,
      }, histOut);
      this.histIdx = 1 - this.histIdx;
      this.histReset = false;
      this.prevCam = { pos: f.cam.pos.slice(), right: f.cam.right, up: f.cam.up, fwd: f.cam.fwd, tan: f.tanFov.slice() };
      const clouds = histOut;

      // 2. camera probe (how foggy is it around me?)
      // read back asynchronously (pixel buffer + fence) so the GPU never stalls
      if (this.probeFence) {
        if (gl.getSyncParameter(this.probeFence, gl.SYNC_STATUS) === gl.SIGNALED) {
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.probePBO);
          gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.probePixel);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          gl.deleteSync(this.probeFence); this.probeFence = null;
          this.probe = this.probePixel[0] / 255;
        }
      } else if (this.frame % 4 === 0) {
        glc.pass(this.p.probe, cu, this.probeRT);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.probePBO);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, 0);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        this.probeFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      }
      this.inCloud = M.damp(this.inCloud, this.probe || 0, 3.0, f.dt);

      // 3. sky + composite (full resolution, HDR)
      const sky = f.sky;
      glc.pass(this.p.sky, {
        uCamPos: f.cam.pos, uCamRight: f.cam.right, uCamUp: f.cam.up, uCamFwd: f.cam.fwd, uTanFov: f.tanFov,
        uClouds: clouds.tex, uShape: this.noise.shape,
        uSunDir: sky.sunDir, uMoonDir: sky.moonDir, uZenith: sky.zenith, uHorizon: sky.horizon,
        uHorizonGlow: sky.horizonGlow, uSunGlow: sky.sunGlow, uSunDisk: sky.sunDisk, uMoonColor: sky.moonColor,
        uLightColor: sky.lightColor, uAmbTop: sky.ambTop, uHazeColor: sky.hazeColor, uHazeGlow: sky.hazeGlow, uSunDirH: sky.sunDir, uHaze: sky.haze,
        uNight: sky.night, uStarRot: sky.starRot, uGalaxy: f.galaxy, uAurora: f.aurora, uRainbow: f.rainbow,
        uHigh: f.high, uWind: f.clouds.cirrusXZ, uCirrusDir: f.clouds.cirrusDir, uFlashSky: f.flash.sky, uFlashColor: f.flash.color,
        uMeteorA: f.meteors.a, uMeteorB: f.meteors.b, uConStars: f.stars.con, uConA: f.stars.la, uConB: f.stars.lb,
        uPixelAngle: 2 * f.tanFov[1] / this.sceneH, uTime: f.time, uFog: f.fog, uFogColor: sky.fogColor,
      }, this.hdrRT);

      // 4. particles (rain, snow, wind streaks, in-cloud mist)
      f.viewport = [this.sceneW, this.sceneH];
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.rain.draw(f);
      this.snow.draw(f);
      gl.disable(gl.BLEND);

      // 5. crepuscular rays from the sun (or moon) through cloud gaps
      let rayStr = 0, sunUV = [0.5, 2.0];
      const L = sky.sunVisible > 0.01 ? sky.sunDir : sky.moonDir;
      const lc = sky.sunVisible > 0.01 ? M.scale(sky.lightColor, 0.35) : M.scale(sky.moonColor, 0.4);
      const fz = M.dot(L, f.cam.fwd);
      if (fz > 0.05) {
        const x = M.dot(L, f.cam.right) / fz / f.tanFov[0], y = M.dot(L, f.cam.up) / fz / f.tanFov[1];
        sunUV = [0.5 + 0.5 * x, 0.5 + 0.5 * y];
        const off = Math.max(Math.abs(x), Math.abs(y));
        rayStr = M.smoothstep(2.2, 0.9, off) * M.smoothstep(0.05, 0.3, fz) * f.godrays;
      }
      if (rayStr > 0.001) {
        glc.pass(this.p.rays, { uClouds: clouds.tex, uSunUV: sunUV, uAspect: this.sceneW / this.sceneH, uSamples: this.q.rays }, this.raysRT);
      } else {
        glc.bindTarget(this.raysRT); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      }

      // 6. bloom chain
      const N = this.q.bloomLevels;
      glc.pass(this.p.bright, { uSrc: this.hdrRT.tex, uTexel: [1 / this.hdrRT.w, 1 / this.hdrRT.h], uExposure: f.grade.exposure, uThreshold: 1.25 }, this.down[0]);
      for (let i = 1; i < N; i++) {
        const s = this.down[i - 1];
        glc.pass(this.p.down, { uSrc: s.tex, uTexel: [1 / s.w, 1 / s.h] }, this.down[i]);
      }
      for (let i = N - 2; i >= 0; i--) {
        const src = i === N - 2 ? this.down[N - 1] : this.up[i + 1];
        glc.pass(this.p.up, { uSrc: src.tex, uBase: this.down[i].tex, uTexel: [1 / src.w, 1 / src.h], uMix: 1.0 }, this.up[i]);
      }

      // 7. tone mapping + grading to screen
      const g = f.grade;
      glc.pass(this.p.final, {
        uHDR: this.hdrRT.tex, uBloom: this.up[0].tex, uRays: this.raysRT.tex,
        uExposure: g.exposure, uBloomStr: g.bloom, uRayColor: lc, uRayStr: rayStr,
        uGrade: [g.saturation, g.contrast, g.vignette, g.grain], uTint: g.tint, uLift: g.lift,
        uLetterbox: f.letterbox, uTime: f.time, uInCloud: this.inCloud, uRes: [this.canvas.width, this.canvas.height],
      }, null);
    }

    /** Must be called right after render() in the same task (no preserveDrawingBuffer). */
    capture(filename) {
      this.canvas.toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }, 'image/png');
    }
  }

  Renderer.PRESETS = PRESETS;
  ATC.Renderer = Renderer;
})(window.ATC);
