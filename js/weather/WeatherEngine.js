/* Weather simulation: nine weather states, every parameter blended continuously,
 * with an automatic mode that drifts between plausible neighbouring states. */
'use strict';

(function (ATC) {
  const M = ATC.M;

  const BASE = {
    coverage: 0.58, density: 1.0, cloudBase: 1300, cloudTop: 2750, stratus: 0.0, lowCoverage: 0.32,
    darkness: 0, sunDim: 0, haze: 1.0, fog: 0, rain: 0, snow: 0, storm: 0, wind: 7, windFx: 0,
    cirrus: 0.28, highDeck: 0, towers: 0.22, rainbow: 0, aurora: 0, godrays: 1.0, cold: 0, detail: 1.0,
    sea: 0.2,        // stratocumulus seas
    develop: 0.5,    // vertical development of cumulus (flat puffs -> towering congestus)
    alto: 0.2,       // altocumulus patches at ~4.3 km
    altoBase: 4300,
  };

  const PRESETS = {
    sunny:        { label: 'Sunny', coverage: 0.56, sea: 0.22, develop: 0.55, alto: 0.25, cirrus: 0.32, towers: 0.3, godrays: 1.0 },
    overcast:     { label: 'Overcast', coverage: 0.7, sea: 0.95, develop: 0.35, alto: 0.7, density: 1.1, cloudTop: 3100, stratus: 0.55, lowCoverage: 0.6,
                    darkness: 0.22, sunDim: 0.62, haze: 1.6, cirrus: 0.15, highDeck: 0.78, towers: 0.08, godrays: 0.45, wind: 9 },
    rain:         { label: 'Rain', coverage: 0.78, sea: 0.9, develop: 0.7, alto: 0.55, density: 1.25, cloudTop: 3300, stratus: 0.4, lowCoverage: 0.7, darkness: 0.45,
                    sunDim: 0.76, haze: 2.6, highDeck: 0.92, rain: 1.0, wind: 12, towers: 0.3, godrays: 0.3, cirrus: 0.0 },
    thunderstorm: { label: 'Thunderstorm', coverage: 0.72, sea: 0.45, develop: 1.0, alto: 0.35, density: 1.45, cloudTop: 3500, stratus: 0.12, lowCoverage: 0.5,
                    darkness: 0.72, sunDim: 0.86, haze: 2.3, highDeck: 0.82, rain: 0.85, storm: 1.0, wind: 20, windFx: 0.35,
                    towers: 1.0, godrays: 0.35, cirrus: 0.0 },
    snow:         { label: 'Snow', coverage: 0.6, sea: 0.88, develop: 0.3, alto: 0.5, density: 1.0, cloudTop: 3000, stratus: 0.62, lowCoverage: 0.6, darkness: 0.12,
                    sunDim: 0.5, haze: 2.4, highDeck: 0.7, snow: 1.0, wind: 9, cold: 1.0, towers: 0.05, godrays: 0.5, cirrus: 0.1 },
    fog:          { label: 'Fog', coverage: 0.6, sea: 1.0, develop: 0.25, alto: 0.2, density: 0.75, cloudTop: 3000, stratus: 1.0, lowCoverage: 1.0, darkness: 0.08,
                    sunDim: 0.55, haze: 9.0, fog: 0.75, highDeck: 0.45, wind: 3, towers: 0.0, godrays: 0.7, cirrus: 0.0, detail: 0.6 },
    rainbow:      { label: 'Rainbow', coverage: 0.62, sea: 0.15, develop: 0.75, alto: 0.2, density: 1.05, lowCoverage: 0.4, rain: 0.22, rainbow: 1.0, haze: 1.25,
                    highDeck: 0.08, towers: 0.35, godrays: 1.0, cirrus: 0.25, wind: 8 },
    wind:         { label: 'Strong Wind', coverage: 0.5, sea: 0.25, develop: 0.4, alto: 0.55, stratus: 0.1, wind: 46, windFx: 1.0, cirrus: 0.65, towers: 0.15,
                    haze: 1.2, godrays: 0.9, detail: 1.15 },
    aurora:       { label: 'Aurora', coverage: 0.42, sea: 0.25, develop: 0.4, alto: 0.12, lowCoverage: 0.15, aurora: 1.0, cold: 0.55, haze: 0.8, cirrus: 0.05,
                    towers: 0.1, wind: 5 },
  };
  for (const k in PRESETS) PRESETS[k] = Object.assign({}, BASE, PRESETS[k]);

  // which states can follow which (automatic mode)
  const NEXT = {
    sunny: ['sunny', 'overcast', 'wind', 'rainbow', 'fog'],
    overcast: ['sunny', 'rain', 'snow', 'fog', 'thunderstorm'],
    rain: ['overcast', 'thunderstorm', 'rainbow'],
    thunderstorm: ['rain', 'overcast'],
    snow: ['overcast', 'fog', 'sunny'],
    fog: ['sunny', 'overcast'],
    rainbow: ['sunny', 'overcast'],
    wind: ['sunny', 'overcast'],
    aurora: ['sunny', 'overcast'],
  };

  const NUMERIC = Object.keys(BASE);

  class WeatherEngine {
    constructor() {
      this.current = 'sunny';
      this.params = Object.assign({}, PRESETS.sunny);
      this.auto = true;
      this.rate = 0.05;         // blend speed (1/s)
      this.timer = 200 + Math.random() * 120;
      this.windAngle = Math.random() * Math.PI * 2;
    }

    set(name, manual = true) {
      if (!PRESETS[name]) return;
      this.current = name;
      this.rate = manual ? 0.16 : 0.035;
      this.timer = 180 + Math.random() * 200;
      ATC.Bus.emit('weather', { name, manual });
    }

    /** @param {number} dt @param {boolean} isNight */
    update(dt, isNight) {
      if (this.auto) {
        this.timer -= dt;
        if (this.timer <= 0) {
          let opts = NEXT[this.current].slice();
          if (isNight && Math.random() < 0.35) opts.push('aurora');
          if (isNight) opts = opts.filter((o) => o !== 'rainbow');
          this.set(opts[Math.floor(Math.random() * opts.length)], false);
        }
      }
      const tgt = PRESETS[this.current];
      for (const k of NUMERIC) {
        // precipitation and aurora fade a little slower than cloud cover builds
        const r = (k === 'rain' || k === 'snow' || k === 'aurora') ? this.rate * 0.7 : this.rate;
        this.params[k] = M.damp(this.params[k], tgt[k], r, dt);
      }
      this.windAngle += dt * 0.004;
    }

    get label() { return PRESETS[this.current].label; }

    windVector() {
      const s = this.params.wind;
      return [Math.cos(this.windAngle) * s, Math.sin(this.windAngle) * s];
    }
  }

  WeatherEngine.PRESETS = PRESETS;
  ATC.WeatherEngine = WeatherEngine;
})(window.ATC);
