/* Milky Way parameters and the special GALAXY NIGHT mode. */
'use strict';

(function (ATC) {
  const M = ATC.M;

  class GalaxySystem {
    constructor() {
      this.mode = false;       // Galaxy Night mode active
      this.blend = 0;          // smoothed 0..1
      this.drift = 0;          // slowly moving galactic dust
      this.reveal = 0;         // event: clouds open to reveal the Milky Way
    }
    update(dt) {
      this.blend = M.damp(this.blend, this.mode ? 1 : 0, 0.5, dt);
      this.drift += dt * (0.4 + this.blend * 1.6);
    }
    /** vec4: milky-way intensity, dust drift, constellation alpha, star boost */
    uniforms() {
      return [1.0 + this.blend * 0.9, this.drift, this.blend, 1.0 + this.blend * 0.5];
    }
    meteorRate() { return 1 + this.blend * 3; }
  }

  ATC.GalaxySystem = GalaxySystem;
})(window.ATC);
