/* Endless world streaming. The cloud field itself is procedural and therefore
 * infinite; on top of it the world is split into 9 km cells that are generated
 * deterministically as the player approaches (towering cumulus / storm cells)
 * and recycled into a pool when they fall behind. Strengths fade in and out,
 * so there are never visible generation boundaries or popping. */
'use strict';

(function (ATC) {
  const M = ATC.M;
  const CELL = 9000;
  const RADIUS = 3;
  const SLOTS = 8;

  class InfiniteWorld {
    constructor(seed = 0) {
      this.seed = Math.floor(seed * 100000) + 911;
      this.cells = new Map();     // key -> cell
      this.pool = [];
      this.towers = new Float32Array(SLOTS * 4);
      this.towerK = new Float32Array(SLOTS * 4);
      this.extra = null;          // event-driven tower (distant storm / cloud passage)
      this.maxTop = 0;
      this.activeCount = 0;
    }

    _make(ix, iz) {
      const c = this.pool.pop() || {};
      const h = (k) => M.hash2(ix * 7 + k, iz * 13 - k, this.seed);
      c.key = ix + ',' + iz;
      c.has = h(1) < 0.62;
      c.x = (ix + 0.2 + 0.6 * h(2)) * CELL;
      c.z = (iz + 0.2 + 0.6 * h(3)) * CELL;
      c.radius = 1500 + 2000 * h(4);
      c.top = 4600 + 4200 * h(5);
      c.threshold = h(6) * 0.85;   // appears once weather "towers" exceeds this
      c.anvil = h(7);
      c.fade = -1; // initialised on first update (cells are born beyond the visible range)
      return c;
    }

    /**
     * @param {number[]} camPos world position
     * @param {number[]} windOffset cloud-space offset [x, z]
     * @param {number} towersParam 0..1 from weather
     * @param {number} storm 0..1
     */
    update(dt, camPos, windOffset, towersParam, storm, cloudBase) {
      const cx = camPos[0] + windOffset[0], cz = camPos[2] + windOffset[1];
      const icx = Math.floor(cx / CELL), icz = Math.floor(cz / CELL);
      const seen = new Set();
      for (let dz = -RADIUS; dz <= RADIUS; dz++)
        for (let dx = -RADIUS; dx <= RADIUS; dx++) {
          const key = (icx + dx) + ',' + (icz + dz);
          seen.add(key);
          if (!this.cells.has(key)) this.cells.set(key, this._make(icx + dx, icz + dz));
        }
      for (const [key, c] of this.cells) if (!seen.has(key)) { this.cells.delete(key); this.pool.push(c); }

      const cand = [];
      for (const c of this.cells.values()) {
        if (!c.has) continue;
        const want = M.smoothstep(c.threshold, c.threshold + 0.15, towersParam);
        c.fade = c.fade < 0 ? want : M.damp(c.fade, want, 0.08, dt);
        const d = Math.hypot(c.x - cx, c.z - cz);
        const s = c.fade * M.smoothstep(26000, 19000, d);
        if (s > 0.01) cand.push({ c, d, s });
      }
      cand.sort((a, b) => a.d - b.d);
      this.towers.fill(0); this.towerK.fill(0);
      let n = 0; this.maxTop = 0;
      if (this.extra && this.extra.s > 0.01) {
        const e = this.extra;
        this.towers.set([e.x, e.z, e.radius, e.top], 0);
        this.towerK.set([e.s, e.anvil, 0, 0], 0);
        this.maxTop = e.top; n = 1;
      }
      for (const t of cand) {
        if (n >= SLOTS) break;
        const top = M.lerp(cloudBase + 2600, t.c.top + storm * 1200, 0.5 + 0.5 * towersParam);
        this.towers.set([t.c.x, t.c.z, t.c.radius * (0.8 + storm * 0.35), top], n * 4);
        this.towerK.set([t.s, M.clamp(storm * 0.9 + Math.max(t.c.anvil - 0.8, 0) * 3.0 * (1 - storm), 0, 1), 0, 0], n * 4);
        this.maxTop = Math.max(this.maxTop, top);
        n++;
      }
      this.activeCount = n;
    }

    /** random active tower (cloud space) — used by the storm system for lightning */
    randomTower() {
      const list = [];
      for (let i = 0; i < SLOTS; i++) if (this.towerK[i * 4] > 0.3) list.push(i);
      if (!list.length) return null;
      const i = list[Math.floor(Math.random() * list.length)];
      return { x: this.towers[i * 4], z: this.towers[i * 4 + 1], r: this.towers[i * 4 + 2], top: this.towers[i * 4 + 3] };
    }
  }

  ATC.InfiniteWorld = InfiniteWorld;
})(window.ATC);
