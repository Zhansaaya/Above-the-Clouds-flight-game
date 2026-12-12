/* Aurora borealis: slowly moving curtains (drawn in the sky shader) and the
 * coloured light they throw onto the clouds. */
'use strict';

(function (ATC) {
  const M = ATC.M;

  class AuroraSystem {
    constructor() { this.level = 0; this.time = 0; }
    update(dt, target) {
      this.level = M.damp(this.level, target, 0.25, dt);
      this.time += dt;
    }
    uniforms(night) { return [this.level * night, this.time, 0, 0]; }
    /** green-ish light the aurora throws onto cloud tops */
    tint(night) {
      const k = this.level * night;
      return [0.004 * k, 0.03 * k, 0.018 * k];
    }
  }

  ATC.AuroraSystem = AuroraSystem;
})(window.ATC);
