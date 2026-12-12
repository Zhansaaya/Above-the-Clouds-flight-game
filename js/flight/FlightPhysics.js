/* Weightless flight model: thrust along the view, inertia and long glides,
 * gentle drift with the wind, soft altitude limits and smooth hovering. */
'use strict';

(function (ATC) {
  const M = ATC.M;

  class FlightPhysics {
    constructor() {
      this.pos = [0, 3500, 0];
      this.vel = [0, 0, -45];
      this.cruise = 1.0;          // mouse-wheel cruise multiplier
      this.unrestricted = false;  // FREE FLIGHT mode
      this.updraft = 0;
    }

    get speed() { return M.len(this.vel); }

    limits() {
      return this.unrestricted ? { min: 40, max: 18000, speed: 420 } : { min: 160, max: 9500, speed: 170 };
    }

    /**
     * @param {number} dt
     * @param {{forward:number,strafe:number,vertical:number,boost:boolean,slow:boolean}} ax
     * @param {{fwd:number[],right:number[]}} basis heading basis
     * @param {number} speedSetting user flight-speed multiplier
     * @param {number[]} windVec [x, z] m/s
     */
    update(dt, ax, basis, speedSetting, windVec) {
      const L = this.limits();
      let top = L.speed * speedSetting * this.cruise;
      if (ax.boost) top *= 2.4;
      if (ax.slow) top *= 0.3;
      const vTop = Math.max(25, top * 0.32);

      let desired = [0, 0, 0];
      desired = M.add(desired, M.scale(basis.fwd, ax.forward * top));
      desired = M.add(desired, M.scale(basis.right, ax.strafe * top * 0.55));
      desired[1] += ax.vertical * vTop;
      const active = ax.forward !== 0 || ax.strafe !== 0 || ax.vertical !== 0;

      // carried by the wind when idle
      const drift = active ? 0.08 : 0.25;
      desired[0] += windVec[0] * drift; desired[2] += windVec[1] * drift;
      desired[1] += this.updraft;

      // soft altitude limits
      const y = this.pos[1];
      if (y < L.min + 250) desired[1] = Math.max(desired[1], (L.min + 250 - y) * 0.25);
      if (y > L.max) desired[1] = Math.min(desired[1], -(y - L.max) * 0.25);

      // inertia: accelerate a little faster than we coast
      const accel = active ? (ax.boost ? 1.1 : 0.85) : 0.32;
      for (let i = 0; i < 3; i++) this.vel[i] = M.damp(this.vel[i], desired[i], accel, dt);
      for (let i = 0; i < 3; i++) this.pos[i] += this.vel[i] * dt;
      if (this.pos[1] < L.min) { this.pos[1] = L.min; this.vel[1] = Math.max(0, this.vel[1]); }
    }
  }

  ATC.FlightPhysics = FlightPhysics;
})(window.ATC);
