/* ABOVE THE CLOUDS — game bootstrap and main loop. Wires every system together. */
'use strict';

(function (ATC) {
  const M = ATC.M;
  const WEATHER_KEYS = Object.keys(ATC.WeatherEngine.PRESETS);

  class Game {
    constructor(canvas) {
      this.canvas = canvas;
      this.settings = new ATC.SettingsManager();
      // a new sky every launch (index.html?seed=0.42 reproduces one)
      const qs = new URLSearchParams(window.location.search);
      this.seed = qs.has('seed') ? (parseFloat(qs.get('seed')) || 0.5) : Math.random();
      this.renderer = new ATC.Renderer(canvas, this.seed);
      this.input = new ATC.FlightController(canvas);
      this.phys = new ATC.FlightPhysics();
      this.cam = new ATC.FirstPersonCamera();
      this.day = new ATC.DayNightSystem();
      this.weather = new ATC.WeatherEngine();
      this.atmo = new ATC.SkyAtmosphere();
      this.clouds = new ATC.CloudGenerator(this.seed);
      this.world = new ATC.InfiniteWorld(this.seed);
      this.storm = new ATC.StormSystem();
      this.stars = new ATC.StarField();
      this.galaxy = new ATC.GalaxySystem();
      this.aurora = new ATC.AuroraSystem();
      this.events = new ATC.EnvironmentalEvents();
      this.audio = new ATC.AudioManager();
      this.photo = new ATC.PhotoMode();
      this.ui = new ATC.GameUI(this);

      this.time = 0;
      this.duration = 0;
      this.started = false;
      this.letterbox = 0;
      this.cinematicMode = false;
      this.hudHidden = false;
      this._preGalaxy = null;
      this.windVec = [0, 0];
      this.lastSky = null;

      this.settings.onChange((k, v) => this.applySetting(k, v));
      this.settings.applyAll();
      this.cam.setMode('cinematic');           // gentle drifting shot behind the title screen

      this.input.onShortcut = (code, e) => this.shortcut(code, e);
      this.input.onLockChange = (locked) => {
        if (!this.started) return;
        this.ui.centerHint(!locked && !this.ui.settingsOpen && !this.cinematicMode && !this.photo.active
          ? 'Click to keep flying  ·  or drag to steer' : null);
      };
      canvas.addEventListener('click', () => {
        if (!this.started || this.ui.settingsOpen) return;
        this.input.requestLock();
        this.ui.centerHint(null);
      });
      document.getElementById('centerHint').addEventListener('click', () => { this.input.requestLock(); this.ui.centerHint(null); });
      window.addEventListener('resize', () => this.renderer.resize());
      ATC.Bus.on('autoquality', (q) => {
        if (!this.settings.get('adaptive')) return;
        this.settings.set('quality', q);
        ATC.Bus.emit('toast', 'Graphics set to ' + q.toUpperCase() + ' for smoother flight');
      });
    }

    applySetting(k, v) {
      switch (k) {
        case 'quality': this.renderer.setQuality(v); break;
        case 'adaptive': this.renderer.adaptive = v; if (!v) { this.renderer.dyn = 1; this.renderer.resize(); } break;
        case 'sensitivity': this.cam.sensitivity = v; break;
        case 'invertY': this.cam.invertY = v; break;
        case 'fov': this.cam.fovBase = v; break;
        case 'camMotion': this.cam.motion = v; break;
        case 'viewMode': if (this.started && !this.cinematicMode) this.cam.setMode(v); break;
        case 'music': case 'ambient': this.audio.setVolumes(this.settings.get('music'), this.settings.get('ambient')); break;
        case 'autoWeather': this.weather.auto = v; break;
        case 'autoTime': this.day.auto = v; break;
        case 'dayLength': this.day.dayLengthMin = v; break;
        case 'events': this.events.enabled = v; break;
        default: break;
      }
    }

    start() {
      if (this.started) return;
      this.started = true;
      this.audio.start();
      this.audio.setVolumes(this.settings.get('music'), this.settings.get('ambient'));
      this.ui.hideIntro();
      this.cam.setMode(this.settings.get('viewMode'));
      this.input.requestLock();
    }

    // ------------------------------------------------------------------ actions
    setWeather(key) {
      this.settings.set('autoWeather', false);
      this.weather.set(key, true);
      if ((key === 'aurora') && this.lastSky && this.lastSky.sunElev > -10) {
        this.setTime(23.4);
        ATC.Bus.emit('toast', 'Night falls for the aurora');
      }
    }

    setTime(h, immediate = false) {
      this.settings.set('autoTime', false);
      if (immediate) { this.day.travel = null; this.day.hour = h; } else this.day.setTime(h);
    }

    toggleMode(mode) {
      const s = this.settings;
      switch (mode) {
        case 'autosky': {
          const on = !(s.get('autoWeather') && s.get('autoTime'));
          s.set('autoWeather', on); s.set('autoTime', on);
          ATC.Bus.emit('toast', on ? 'Auto Sky — the sky will change on its own' : 'Auto Sky off');
          break;
        }
        case 'freeflight':
          this.phys.unrestricted = !this.phys.unrestricted;
          if (this.phys.unrestricted && this.cinematicMode) this.toggleMode('cinematic');
          if (this.phys.unrestricted && this.cam.mode === 'cinematic') s.set('viewMode', 'immersive');
          ATC.Bus.emit('toast', this.phys.unrestricted ? 'Free Flight — no limits on speed or altitude' : 'Free Flight off');
          break;
        case 'galaxy': this.setGalaxy(!this.galaxy.mode); break;
        case 'cinematic':
          this.cinematicMode = !this.cinematicMode;
          this.cam.setMode(this.cinematicMode ? 'cinematic' : this.settings.get('viewMode'));
          this.ui.setHudHidden(this.cinematicMode || this.hudHidden);
          if (this.cinematicMode) { this.ui.toggleSettings(false); this.ui.centerHint(null); this.ui.toast('Cinematic mode — press C to return'); }
          break;
        case 'photo':
          if (this.photo.active) {
            this.photo.exit();
            this.ui.showPhotoPanel(false);
            this.ui.setHudHidden(this.cinematicMode || this.hudHidden);
          } else {
            this.photo.enter(this.cam, this.phys);
            this.ui.toggleSettings(false);
            this.ui.showPhotoPanel(true);
            this.ui.setHudHidden(true);
            this.ui.centerHint(null);
          }
          break;
        default: break;
      }
    }

    setGalaxy(on) {
      if (on === this.galaxy.mode) return;
      this.galaxy.mode = on;
      const s = this.settings;
      if (on) {
        this._preGalaxy = { autoTime: s.get('autoTime'), autoWeather: s.get('autoWeather'), weather: this.weather.current };
        s.set('autoTime', false); s.set('autoWeather', false);
        this.day.setTime(0.6, 7);
        if (['rain', 'thunderstorm', 'snow', 'fog', 'overcast'].includes(this.weather.current)) this.weather.set('sunny', true);
        ATC.Bus.emit('toast', 'Galaxy Night');
      } else if (this._preGalaxy) {
        s.set('autoTime', this._preGalaxy.autoTime); s.set('autoWeather', this._preGalaxy.autoWeather);
        ATC.Bus.emit('toast', 'Galaxy Night off');
      }
    }

    shortcut(code, e) {
      if (!this.started) { if (code === 'Enter' || code === 'Space') this.start(); return; }
      if (this.photo.active) {
        if (code === 'Enter' || code === 'KeyK') { this.photo.pendingCapture = true; return; }
        if (code === 'KeyP' || code === 'Escape') { this.toggleMode('photo'); return; }
        if (code === 'KeyH') { this.ui.togglePhotoPanel(); return; }
        return;
      }
      switch (code) {
        case 'KeyR': this.cam.resetNeutral(); break;
        case 'KeyF': this.settings.set('viewMode', this.settings.get('viewMode') === 'free' ? 'immersive' : 'free'); this.ui.toast(this.cam.mode === 'free' ? 'Free look' : 'Immersive first person'); break;
        case 'KeyV': {
          const order = ['immersive', 'cinematic', 'free'];
          const next = order[(order.indexOf(this.settings.get('viewMode')) + 1) % 3];
          this.settings.set('viewMode', next);
          this.ui.toast({ immersive: 'Immersive first person', cinematic: 'Cinematic camera', free: 'Free look' }[next]);
          break;
        }
        case 'KeyC': this.toggleMode('cinematic'); break;
        case 'KeyP': this.toggleMode('photo'); break;
        case 'KeyG': this.toggleMode('galaxy'); break;
        case 'KeyT': this.toggleMode('autosky'); break;
        case 'KeyL': this.toggleMode('freeflight'); break;
        case 'KeyH': this.hudHidden = !this.hudHidden; this.ui.setHudHidden(this.hudHidden || this.cinematicMode); break;
        case 'Tab': this.ui.toggleSettings(); break;
        case 'Escape': if (this.ui.settingsOpen) this.ui.toggleSettings(false); else if (this.cinematicMode) this.toggleMode('cinematic'); break;
        default:
          if (/^Digit[1-9]$/.test(code)) {
            const k = WEATHER_KEYS[parseInt(code.slice(5), 10) - 1];
            if (k) this.setWeather(k);
          }
      }
      void e;
    }

    // ------------------------------------------------------------------ frame
    /** effective weather = blended weather + event modifiers */
    effectiveWeather() {
      const w = Object.assign({}, this.weather.params);
      const ev = this.events.mods;
      w.highDeck *= 1 - ev.reveal * 0.85;
      w.rainbow = Math.max(w.rainbow, ev.rainbow);
      w.godrays = Math.min(1.6, w.godrays + ev.godrays);
      return w;
    }

    step(dt) {
      const frozen = this.photo.active;
      const r = this.renderer;
      if (!frozen) {
        this.time += dt;
        if (this.started) this.duration += dt;
        this.day.update(dt);
      }
      const prevNight = this.lastSky ? this.lastSky.night : 0;
      if (!frozen) this.weather.update(dt, prevNight > 0.5);
      const w = this.effectiveWeather();
      const ev = this.events.mods;
      const sky = this.atmo.compute(this.day, w, ev, this.galaxy.blend);
      this.lastSky = sky;

      if (!frozen) {
        this.windVec = this.weather.windVector();
        this.clouds.update(dt, this.windVec);
        this.world.update(dt, this.phys.pos, this.clouds.windOffset, w.towers, w.storm, w.cloudBase);
        this.storm.update(dt, this.phys.pos, this.clouds.windOffset, this.world, w, ev.storm);
        this.galaxy.update(dt);
        this.stars.update(dt, this.galaxy.meteorRate(), sky.night, sky.starRot);
        this.aurora.update(dt, Math.max(w.aurora, ev.aurora, this.galaxy.blend * 0.0));
        const camFwd = this.cam.heading().fwd;
        this.events.update(dt, {
          w, sunElev: sky.sunElev, moonElev: sky.moonElev, night: sky.night, inCloud: r.inCloud,
          stars: this.stars, starRot: sky.starRot, camPos: this.phys.pos, camFwd, windOffset: this.clouds.windOffset,
          world: this.world, allowUpdraft: this.started && this.cam.mode !== 'cinematic',
        });
      }
      sky.ambAdd = this.aurora.tint(sky.night);

      // flight & camera
      let view;
      if (this.photo.active) {
        view = this.photo.update(dt, this.input);
      } else {
        const look = this.input.consumeLook();
        const wheel = this.input.consumeWheel();
        if (wheel) {
          this.phys.cruise = M.clamp(this.phys.cruise * (wheel > 0 ? 0.88 : 1.14), 0.15, 3);
          this.ui.toast('Cruise speed ' + Math.round(this.phys.cruise * 100) + '%');
        }
        const auto = this.cam.autopilot({ cloudTop: w.cloudTop, pos: this.phys.pos });
        const ax = auto || this.input.axes();
        this.phys.updraft = this.events.updraft(r.inCloud);
        this.phys.update(dt, ax, this.cam.heading(), this.settings.get('flightSpeed'), this.windVec);
        view = this.cam.update(dt, (this.started && !this.ui.settingsOpen) ? look : [0, 0], this.phys, { windFx: w.windFx });
      }
      const pos = this.photo.active ? this.photo.pos : this.phys.pos;

      // frame description for the renderer
      const aspect = r.sceneW / r.sceneH;
      const tanY = Math.tan(view.fov * M.DEG / 2);
      const proj = M.perspective(view.fov * M.DEG, aspect, 0.3, 4000);
      const viewM = M.viewFromBasis(view.right, view.up, view.fwd);
      this.letterbox = M.damp(this.letterbox, this.cinematicMode ? 1 : 0, 2.5, dt);
      const grade = Object.assign({}, sky.grade);
      if (this.photo.active) grade.exposure *= this.photo.exposure;
      const f = {
        dt, time: this.time,
        cam: { pos, right: view.right, up: view.up, fwd: view.fwd, fov: view.fov, vel: this.photo.active ? [0, 0, 0] : this.phys.vel },
        tanFov: [tanY * aspect, tanY], viewProj: M.mat4mul(proj, viewM),
        clouds: this.clouds.build(w, ev, this.world), sky, weather: w, windVec: this.windVec,
        flash: this.storm.flash, galaxy: this.galaxy.uniforms(), aurora: this.aurora.uniforms(sky.night),
        rainbow: w.rainbow * M.smoothstep(-2, 4, sky.sunElev) * (1 - sky.overcast * 0.7),
        high: [w.cirrus, w.highDeck, this.time, w.darkness],
        meteors: { a: this.stars.mA, b: this.stars.mB },
        stars: { con: this.stars.con, la: this.stars.la, lb: this.stars.lb },
        fog: [w.fog, Math.max(w.rain - 0.15, 0) * 0.8 + w.storm * 0.4],
        grade, letterbox: this.letterbox, godrays: w.godrays * (1 - w.fog), inCloud: r.inCloud,
      };
      r.render(f);
      if (this.photo.pendingCapture) {
        this.photo.pendingCapture = false;
        const d = new Date();
        r.capture('above-the-clouds-' + d.toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.png');
        ATC.Bus.emit('toast', 'Screenshot saved');
      }

      const speed = this.photo.active ? 0 : M.len(this.phys.vel);
      this.audio.update(dt, {
        speed, altitude: pos[1], inCloud: r.inCloud, rain: Math.min(1, w.rain * 1.1), snow: w.snow, wind: w.wind,
        storm: w.storm, night: sky.night, sunElev: sky.sunElev,
      });
      this.ui.update(dt, {
        hour: this.day.hour, phase: this.day.phaseName(sky.sunElev), weather: this.weather.label, weatherKey: this.weather.current,
        speed, altitude: pos[1], duration: this.duration, inCloud: r.inCloud, frameMs: r.frameMs, dyn: r.dyn,
        modes: {
          autosky: this.settings.get('autoWeather') && this.settings.get('autoTime'), freeflight: this.phys.unrestricted,
          galaxy: this.galaxy.mode, cinematic: this.cinematicMode, photo: this.photo.active,
        },
      });
    }

    run() {
      let last = performance.now();
      const loop = (now) => {
        const ms = now - last;
        last = now;
        const dt = Math.min(ms / 1000, 0.1);
        try {
          this.step(dt);
        } catch (err) {
          showError('Something went wrong while rendering:\n' + (err && err.message ? err.message : err));
          console.error(err);
          return;
        }
        this.renderer.trackPerformance(ms);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
  }

  function showError(msg) {
    const el = document.getElementById('error');
    el.textContent = msg;
    el.classList.remove('hidden');
    document.getElementById('loading').classList.add('hidden');
  }

  function boot() {
    const canvas = document.getElementById('view');
    // let the loading screen paint before the noise textures are baked
    setTimeout(() => {
      let game;
      try {
        game = new Game(canvas);
      } catch (err) {
        console.error(err);
        showError('ABOVE THE CLOUDS needs WebGL2 with a modern GPU driver.\nPlease open it in an up-to-date Chrome, Edge or Firefox.\n\n' + (err && err.message ? err.message : err));
        return;
      }
      ATC.game = game;
      // optional URL parameters, e.g. index.html?t=19.2&w=rain&q=ultra
      const qs = new URLSearchParams(window.location.search);
      if (qs.has('t')) { game.day.hour = parseFloat(qs.get('t')) || 0; game.day.auto = false; }
      if (qs.has('w') && ATC.WeatherEngine.PRESETS[qs.get('w')]) {
        game.weather.set(qs.get('w'), false);
        game.weather.params = Object.assign({}, ATC.WeatherEngine.PRESETS[qs.get('w')]);
        game.weather.auto = false;
      }
      if (qs.has('q')) game.renderer.setQuality(qs.get('q'));
      if (qs.has('alt')) game.phys.pos[1] = parseFloat(qs.get('alt')) || 3150;
      if (qs.has('galaxy')) { game.setGalaxy(true); game.day.travel = null; game.day.hour = 0.6; game.galaxy.blend = 1; }
      game.ui.showIntro();
      const intro = document.getElementById('intro');
      intro.addEventListener('click', () => game.start());
      game.run();
    }, 60);
  }

  ATC.Game = Game;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window.ATC);
