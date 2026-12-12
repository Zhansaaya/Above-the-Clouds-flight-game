/* The player's eyes. Three viewing modes:
 *  - immersive: you fly where you look (default)
 *  - cinematic: an autopilot glides over and through the cloud tops and the
 *               camera composes slow, wandering shots
 *  - free:      look anywhere while the flight direction stays locked
 * Adds banking into turns, subtle weightless floating, and speed-dependent FOV. */
'use strict';

(function (ATC) {
  const M = ATC.M;

  function basis(yaw, pitch, roll) {
    const cp = Math.cos(pitch);
    const fwd = [Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
    let right = M.norm(M.cross(fwd, [0, 1, 0]));
    let up = M.cross(right, fwd);
    if (roll) {
      const c = Math.cos(roll), s = Math.sin(roll);
      const r2 = M.add(M.scale(right, c), M.scale(up, s));
      const u2 = M.sub(M.scale(up, c), M.scale(right, s));
      right = r2; up = u2;
    }
    return { fwd, right, up };
  }

  class FirstPersonCamera {
    constructor() {
      this.yaw = 0.35; this.pitch = -0.06; this.roll = 0;
      this.tYaw = this.yaw; this.tPitch = this.pitch;
      this.hYaw = this.yaw; this.hPitch = this.pitch;     // flight heading
      this.mode = 'immersive';
      this.sensitivity = 1.0;
      this.invertY = false;
      this.fovBase = 72;
      this.motion = 1.0;          // floating / banking intensity
      this.neutral = 0;
      this.t = 0;
      this.fov = this.fovBase;
      this.cine = { t: Math.random() * 100, yaw: this.yaw };
      this._prevYaw = this.yaw;
    }

    setMode(mode) {
      if (mode === this.mode) return;
      if (mode === 'free') { this.hYaw = this.tYaw; this.hPitch = this.tPitch; }
      if (this.mode === 'free') { this.tYaw = this.hYaw; this.tPitch = this.hPitch; this.neutral = 1.5; }
      if (mode === 'cinematic') this.cine.yaw = this.yaw;
      if (this.mode === 'cinematic') { this.tYaw = this.yaw; this.tPitch = this.pitch; }
      this.mode = mode;
    }

    resetNeutral() { this.neutral = 2.0; if (this.mode === 'free') { this.tYaw = this.hYaw; } }

    /**
     * Returns autopilot axes in cinematic mode (null otherwise).
     * @param {Object} ctx {cloudTop, pos}
     */
    autopilot(ctx) {
      if (this.mode !== 'cinematic') return null;
      const c = this.cine;
      const targetAlt = ctx.cloudTop + 180 + 520 * Math.sin(c.t * 0.029) + 260 * Math.sin(c.t * 0.071 + 1.3);
      return {
        forward: 0.55, strafe: 0, boost: false, slow: false,
        vertical: M.clamp((targetAlt - ctx.pos[1]) / 260, -1, 1) * 0.7,
      };
    }

    /** heading basis used by the physics */
    heading() {
      if (this.mode === 'free') return basis(this.hYaw, this.hPitch, 0);
      if (this.mode === 'cinematic') return basis(this.cine.yaw, 0, 0);
      return basis(this.yaw, this.pitch, 0);
    }

    update(dt, look, phys, ctx) {
      this.t += dt;
      const sens = 0.0021 * this.sensitivity;
      if (this.mode === 'cinematic') {
        const c = this.cine;
        c.t += dt;
        c.yaw += (0.045 * Math.sin(c.t * 0.043) + 0.025 * Math.sin(c.t * 0.11 + 1.0)) * dt;
        this.tYaw = c.yaw + 0.38 * Math.sin(c.t * 0.019);
        this.tPitch = -0.07 + 0.09 * Math.sin(c.t * 0.016 + 0.7);
        this.yaw = M.damp(this.yaw, this.tYaw, 0.8, dt);
        this.pitch = M.damp(this.pitch, this.tPitch, 0.8, dt);
      } else {
        this.tYaw += look[0] * sens;
        this.tPitch += look[1] * sens * (this.invertY ? 1 : -1);
        if (this.neutral > 0) {
          this.neutral -= dt;
          this.tPitch = M.damp(this.tPitch, 0, 2.2, dt);
        }
        this.tPitch = M.clamp(this.tPitch, -1.5, 1.5);
        this.yaw = M.damp(this.yaw, this.tYaw, 16, dt);
        this.pitch = M.damp(this.pitch, this.tPitch, 16, dt);
      }

      // banking into turns and slides
      const yawRate = (this.yaw - this._prevYaw) / Math.max(dt, 1e-3);
      this._prevYaw = this.yaw;
      const hb = this.heading();
      const lateral = M.dot(phys.vel, hb.right);
      let targetRoll = M.clamp(-yawRate * 0.22 - lateral * 0.0016, -0.42, 0.42) * this.motion;
      if (this.neutral > 0) targetRoll *= 0.3;
      this.roll = M.damp(this.roll, targetRoll, 2.6, dt);

      // weightless floating
      const t = this.t, mo = this.motion, wf = ctx.windFx || 0;
      const fy = (Math.sin(t * 0.23) * 0.003 + Math.sin(t * 0.61) * 0.0012) * mo;
      const fp = (Math.sin(t * 0.37) * 0.0035 + Math.sin(t * 0.83 + 1) * 0.0012) * mo + (Math.sin(t * 3.1) + Math.sin(t * 4.9)) * 0.0025 * wf * mo;
      const fr = (Math.sin(t * 0.29 + 2) * 0.006) * mo + Math.sin(t * 2.3) * 0.004 * wf * mo;

      const speed = M.len(phys.vel);
      this.fov = M.damp(this.fov, this.fovBase + 11 * M.smoothstep(50, 450, speed), 1.5, dt);
      const b = basis(this.yaw + fy, this.pitch + fp, this.roll + fr);
      return { fwd: b.fwd, right: b.right, up: b.up, fov: this.fov };
    }
  }

  FirstPersonCamera.basis = basis;
  ATC.FirstPersonCamera = FirstPersonCamera;
})(window.ATC);
