/* Minimal interface: small HUD, mode buttons, settings drawer, photo panel,
 * event toasts. DOM is only touched a few times per second. */
'use strict';

(function (ATC) {
  const M = ATC.M;
  const $ = (id) => document.getElementById(id);

  class GameUI {
    /** @param {Object} game the Game instance (main.js) */
    constructor(game) {
      this.game = game;
      this.s = game.settings;
      this._acc = 1;
      this._toastTimer = null;
      this.hudVisible = true;

      // weather chips
      const wc = $('weatherChips');
      Object.entries(ATC.WeatherEngine.PRESETS).forEach(([key, p], i) => {
        const b = document.createElement('button');
        b.textContent = p.label; b.dataset.w = key; b.title = 'Key ' + (i + 1);
        b.onclick = () => game.setWeather(key);
        wc.appendChild(b);
      });
      $('timeChips').querySelectorAll('button').forEach((b) => { b.onclick = () => game.setTime(parseFloat(b.dataset.time)); });
      $('qualityChips').querySelectorAll('button').forEach((b) => { b.onclick = () => this.s.set('quality', b.dataset.q); });

      $('sTime').addEventListener('input', (e) => game.setTime(parseFloat(e.target.value), true));
      const bindRange = (id, key) => $(id).addEventListener('input', (e) => this.s.set(key, parseFloat(e.target.value)));
      bindRange('sSpeed', 'flightSpeed'); bindRange('sSens', 'sensitivity'); bindRange('sFov', 'fov');
      bindRange('sMotion', 'camMotion'); bindRange('sMusic', 'music'); bindRange('sAmb', 'ambient');
      const bindCheck = (id, key) => $(id).addEventListener('change', (e) => this.s.set(key, e.target.checked));
      bindCheck('sAutoTime', 'autoTime'); bindCheck('sAutoWeather', 'autoWeather'); bindCheck('sInvert', 'invertY');
      bindCheck('sAdaptive', 'adaptive'); bindCheck('sEvents', 'events');
      $('sDayLength').addEventListener('change', (e) => this.s.set('dayLength', parseFloat(e.target.value)));
      $('sView').addEventListener('change', (e) => this.s.set('viewMode', e.target.value));

      $('settingsBtn').onclick = () => this.toggleSettings();
      document.querySelectorAll('[data-close="settings"]').forEach((b) => { b.onclick = () => this.toggleSettings(false); });
      document.querySelectorAll('#topbar .mode').forEach((b) => { b.onclick = () => game.toggleMode(b.dataset.mode); });

      // photo panel
      $('pFov').addEventListener('input', (e) => { game.photo.fov = parseFloat(e.target.value); });
      $('pExp').addEventListener('input', (e) => { game.photo.exposure = parseFloat(e.target.value); });
      $('pRoll').addEventListener('input', (e) => { game.photo.roll = parseFloat(e.target.value) * M.DEG; });
      $('pCapture').onclick = () => { game.photo.pendingCapture = true; };
      $('pHide').onclick = () => this.togglePhotoPanel();
      $('photoExit').onclick = () => game.toggleMode('photo');

      // keep panels from stealing flight clicks
      ['settings', 'photoPanel', 'topbar'].forEach((id) => $(id).addEventListener('mousedown', (e) => e.stopPropagation()));

      this.s.onChange(() => this.syncSettings());
      ATC.Bus.on('toast', (t) => this.toast(t));
      ATC.Bus.on('weather', (e) => { if (e.manual) this.toast(ATC.WeatherEngine.PRESETS[e.name].label); });
      this.syncSettings();
    }

    syncSettings() {
      const v = this.s.values;
      $('sSpeed').value = v.flightSpeed; $('oSpeed').textContent = v.flightSpeed.toFixed(2) + '×';
      $('sSens').value = v.sensitivity; $('oSens').textContent = v.sensitivity.toFixed(2) + '×';
      $('sFov').value = v.fov; $('oFov').textContent = v.fov + '°';
      $('sMotion').value = v.camMotion; $('oMotion').textContent = Math.round(v.camMotion * 100) + '%';
      $('sMusic').value = v.music; $('oMusic').textContent = Math.round(v.music * 100) + '%';
      $('sAmb').value = v.ambient; $('oAmb').textContent = Math.round(v.ambient * 100) + '%';
      $('sAutoTime').checked = v.autoTime; $('sAutoWeather').checked = v.autoWeather;
      $('sInvert').checked = v.invertY; $('sAdaptive').checked = v.adaptive; $('sEvents').checked = v.events;
      $('sDayLength').value = String(v.dayLength); $('sView').value = v.viewMode;
      $('qualityChips').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.q === v.quality));
    }

    toggleSettings(force) {
      const el = $('settings');
      const show = force === undefined ? el.classList.contains('hidden') : force;
      el.classList.toggle('hidden', !show);
      if (show) { this.game.input.releaseLock(); this.syncSettings(); }
    }
    get settingsOpen() { return !$('settings').classList.contains('hidden'); }

    showPhotoPanel(show) {
      $('photoPanel').classList.toggle('hidden', !show);
      if (show) {
        const p = this.game.photo;
        $('pFov').value = p.fov; $('pExp').value = p.exposure; $('pRoll').value = 0;
      }
    }
    togglePhotoPanel() { $('photoPanel').classList.toggle('hidden'); }

    setHudHidden(hidden) { document.body.classList.toggle('ui-hidden', hidden); }

    centerHint(text) {
      const el = $('centerHint');
      if (!text) { el.classList.add('hidden'); return; }
      el.textContent = text; el.classList.remove('hidden');
    }

    toast(text) {
      const el = $('toast');
      el.textContent = text;
      el.classList.add('show');
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => el.classList.remove('show'), 4200);
    }

    showIntro() {
      $('loading').classList.add('hidden');
      $('intro').classList.remove('hidden');
    }
    hideIntro() {
      $('intro').classList.add('hidden');
      $('hud').classList.remove('hidden');
      $('topbar').classList.remove('hidden');
    }

    /** called every frame; DOM writes are throttled */
    update(dt, st) {
      this._acc += dt;
      if (this._acc < 0.2) return;
      this._acc = 0;
      $('hTime').textContent = M.fmtTime(st.hour);
      $('hPhase').textContent = st.phase;
      $('hWeather').textContent = st.weather + (st.inCloud > 0.35 ? ' · in cloud' : '');
      $('hSpeed').textContent = Math.round(st.speed * 3.6).toLocaleString('en-US');
      $('hAlt').textContent = Math.round(st.altitude).toLocaleString('en-US');
      $('hDur').textContent = M.fmtDuration(st.duration);
      if (this.settingsOpen) {
        if (document.activeElement !== $('sTime')) $('sTime').value = st.hour.toFixed(2);
        $('oTime').textContent = M.fmtTime(st.hour) + '  ' + st.phase;
        $('oWeather').textContent = st.weather;
        $('oFps').textContent = Math.round(1000 / Math.max(st.frameMs, 1)) + ' fps' + (st.dyn < 0.99 ? ' · clouds ' + Math.round(st.dyn * 100) + '%' : '');
        $('weatherChips').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.w === st.weatherKey));
      }
      document.querySelectorAll('#topbar .mode').forEach((b) => b.classList.toggle('on', !!st.modes[b.dataset.mode]));
    }
  }

  ATC.GameUI = GameUI;
})(window.ATC);
