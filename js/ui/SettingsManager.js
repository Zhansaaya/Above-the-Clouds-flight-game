/* Persistent user settings (localStorage when available) with change listeners. */
'use strict';

(function (ATC) {
  const DEFAULTS = {
    quality: 'high', adaptive: true,
    flightSpeed: 1.0, sensitivity: 1.0, invertY: false,
    fov: 72, camMotion: 1.0, viewMode: 'immersive',
    music: 0.55, ambient: 0.8,
    autoWeather: true, autoTime: true, dayLength: 24,
    events: true,
  };
  const KEY = 'above-the-clouds-settings-v1';

  class SettingsManager {
    constructor() {
      this.values = Object.assign({}, DEFAULTS);
      try {
        const raw = window.localStorage.getItem(KEY);
        if (raw) Object.assign(this.values, JSON.parse(raw));
      } catch (e) { /* storage unavailable (private mode / file://): settings stay in memory */ }
      this.listeners = [];
    }
    get(k) { return this.values[k]; }
    set(k, v) {
      if (this.values[k] === v) return;
      this.values[k] = v;
      try { window.localStorage.setItem(KEY, JSON.stringify(this.values)); } catch (e) { /* ignore */ }
      this.listeners.forEach((fn) => fn(k, v));
    }
    onChange(fn) { this.listeners.push(fn); }
    /** pushes every current value to listeners (used at start-up) */
    applyAll() { for (const k in this.values) this.listeners.forEach((fn) => fn(k, this.values[k])); }
  }

  SettingsManager.DEFAULTS = DEFAULTS;
  ATC.SettingsManager = SettingsManager;
})(window.ATC);
