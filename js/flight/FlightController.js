/* Keyboard + mouse input. Pointer lock for mouse-look, click-drag as an
 * alternative way to steer, mouse wheel for cruise speed, and single-press
 * shortcuts forwarded to the game. */
'use strict';

(function (ATC) {
  class FlightController {
    constructor(canvas) {
      this.canvas = canvas;
      this.keys = new Set();
      this.look = [0, 0];          // accumulated mouse delta since last read
      this.wheel = 0;
      this.locked = false;
      this.dragging = false;
      this.enabled = true;
      this.onShortcut = null;      // (code, event) => void
      this.onLockChange = null;

      window.addEventListener('keydown', (e) => {
        const tg = e.target;
        if (tg && tg.tagName === 'SELECT') return;
        if (tg && tg.tagName === 'INPUT') {
          if (tg.type !== 'range' && tg.type !== 'checkbox') return;
          tg.blur();   // sliders/checkboxes must not swallow flight keys
        }
        if (tg && tg.tagName === 'BUTTON') tg.blur();
        if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
        if (!this.keys.has(e.code) && this.onShortcut) this.onShortcut(e.code, e);
        this.keys.add(e.code);
      });
      window.addEventListener('keyup', (e) => this.keys.delete(e.code));
      window.addEventListener('blur', () => this.keys.clear());

      document.addEventListener('pointerlockchange', () => {
        this.locked = document.pointerLockElement === canvas;
        if (this.onLockChange) this.onLockChange(this.locked);
      });
      document.addEventListener('mousemove', (e) => {
        if (this.locked || this.dragging) { this.look[0] += e.movementX || 0; this.look[1] += e.movementY || 0; }
      });
      canvas.addEventListener('mousedown', (e) => {
        if (e.button === 0 && !this.locked) this.dragging = true;
      });
      window.addEventListener('mouseup', () => { this.dragging = false; });
      canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.wheel += Math.sign(e.deltaY); }, { passive: false });
    }

    requestLock() {
      if (this.locked) return;
      try {
        const p = this.canvas.requestPointerLock();
        if (p && p.catch) p.catch(() => {});
      } catch (err) { /* pointer lock unavailable: drag-to-look still works */ }
    }
    releaseLock() { if (document.pointerLockElement) document.exitPointerLock(); }

    down(...codes) { return this.enabled && codes.some((c) => this.keys.has(c)); }

    /** movement axes in [-1, 1] */
    axes() {
      return {
        forward: (this.down('KeyW', 'ArrowUp') ? 1 : 0) - (this.down('KeyS', 'ArrowDown') ? 1 : 0),
        strafe: (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0),
        vertical: (this.down('Space') ? 1 : 0) - (this.down('ShiftLeft', 'ShiftRight') ? 1 : 0),
        boost: this.down('KeyE'),
        slow: this.down('KeyQ'),
      };
    }

    consumeLook() { const l = this.look; this.look = [0, 0]; return this.enabled ? l : [0, 0]; }
    consumeWheel() { const w = this.wheel; this.wheel = 0; return w; }
  }

  ATC.FlightController = FlightController;
})(window.ATC);
