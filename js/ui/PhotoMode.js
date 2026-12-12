/* Photo mode: freezes the world (clouds, sky, weather, time), detaches a free
 * camera, lets the player adjust FOV / exposure / roll, hides the HUD and saves
 * PNG screenshots. Leaving restores the flight exactly where it was. */
'use strict';

(function (ATC) {
  const M = ATC.M;

  class PhotoMode {
    constructor() {
      this.active = false;
      this.yaw = 0; this.pitch = 0; this.roll = 0;
      this.pos = [0, 0, 0];
      this.fov = 60; this.exposure = 1.0;
      this.pendingCapture = false;
    }

    enter(cam, phys) {
      this.active = true;
      this.yaw = cam.yaw; this.pitch = cam.pitch; this.roll = 0;
      this.pos = phys.pos.slice();
      this.fov = cam.fov;
      this.exposure = 1.0;
    }

    exit() { this.active = false; }

    update(dt, input) {
      const look = input.consumeLook();
      this.yaw += look[0] * 0.0016;
      this.pitch = M.clamp(this.pitch - look[1] * 0.0016, -1.5, 1.5);
      const w = input.consumeWheel();
      if (w) this.fov = M.clamp(this.fov + w * 2.5, 15, 110);
      const b = ATC.FirstPersonCamera.basis(this.yaw, this.pitch, this.roll);
      const ax = input.axes();
      const sp = (ax.boost ? 140 : 30) * dt;
      this.pos = M.add(this.pos, M.scale(b.fwd, ax.forward * sp));
      this.pos = M.add(this.pos, M.scale(b.right, ax.strafe * sp));
      this.pos[1] += ax.vertical * sp;
      return { fwd: b.fwd, right: b.right, up: b.up, fov: this.fov };
    }
  }

  ATC.PhotoMode = PhotoMode;
})(window.ATC);
