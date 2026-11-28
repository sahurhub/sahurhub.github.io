// Gridline Karting - lap timing for one kart: progress round the lap, laps, sectors, best / last lap,
// track-limit checks, and a "time at distance" table for the live delta against the best lap.
export class LapTimer {
  constructor(geom, sectors) {
    this.geom = geom;
    this.L = geom.length;
    this.sectorD = (sectors || []).map((i) => geom.lapS(geom.main.S[i])).sort((a, b) => a - b);
    this.progress = null;       // metres from the start line, counting laps
    this.lastLapS = 0;
    this.lapsDone = 0;
    this.lapStart = null;       // race time when this lap started
    this.sectorStart = null;
    this.sector = 0;
    this.sectors = [];          // this lap's sector times
    this.lastSectors = [];
    this.bestSectors = [];
    this.lastLap = null; this.bestLap = null;
    this.laps = [];             // { ms, valid }
    this.valid = true;
    this.offDist = 0;           // metres gained while off the track this lap
    this.trace = [];            // [lapDist, ms] every ~5 m for deltas
    this.bestTrace = null;
    this.delta = null;
    this.events = [];
  }

  /** Set where the kart is at the start (no lap counted). */
  place(s) {
    const ls = this.geom.lapS(s);
    this.lastLapS = ls;
    this.progress = ls > this.L / 2 ? ls - this.L : ls;
  }

  /** s = main-track distance; t = race time (ms); off = all four wheels off the track. */
  update(s, t, off) {
    const ls = this.geom.lapS(s);
    let d = ls - this.lastLapS;
    if (d > this.L / 2) d -= this.L;
    if (d < -this.L / 2) d += this.L;
    this.lastLapS = ls;
    if (this.progress === null) { this.progress = ls; return; }
    if (Math.abs(d) > 25) { this.valid = false; d = Math.sign(d) * 0.5; }    // a jump (reset or a big cut)
    const before = this.progress;
    this.progress += d;
    if (off && d > 0) { this.offDist += d; if (this.offDist > 6) this.valid = false; }
    const lapBefore = Math.floor(before / this.L), lapNow = Math.floor(this.progress / this.L);
    // crossed the start line forwards
    if (lapNow > lapBefore && this.progress >= 0) {
      if (this.lapStart !== null && lapNow > this.lapsDone) {
        const ms = t - this.lapStart;
        this.finishSector(t);
        this.lapsDone = lapNow;
        this.lastLap = ms;
        const rec = { ms, valid: this.valid, sectors: this.lastSectors.slice() };
        this.laps.push(rec);
        const best = this.valid && (this.bestLap === null || ms < this.bestLap);
        if (best) { this.bestLap = ms; this.bestTrace = this.trace; }
        this.events.push({ type: 'lap', ms, valid: this.valid, best, lap: this.lapsDone });
      } else if (this.lapStart === null) {
        this.lapsDone = Math.max(this.lapsDone, lapNow);
      }
      this.lapStart = t; this.sectorStart = t; this.sector = 0; this.sectors = [];
      this.valid = true; this.offDist = 0; this.trace = [];
    } else if (this.lapStart !== null) {
      const lapDist = this.progress - lapNow * this.L;
      // sector splits
      while (this.sector < this.sectorD.length && lapDist >= this.sectorD[this.sector]) this.finishSector(t);
      // trace for deltas
      const last = this.trace.length ? this.trace[this.trace.length - 1][0] : -10;
      if (lapDist - last >= 5) this.trace.push([lapDist, t - this.lapStart]);
      if (this.bestTrace && this.bestTrace.length > 2) this.delta = (t - this.lapStart) - this.timeAt(this.bestTrace, lapDist);
    }
  }

  finishSector(t) {
    if (this.sectorStart === null) return;
    const ms = t - this.sectorStart;
    this.sectors.push(ms);
    const k = this.sector;
    const best = this.valid && (this.bestSectors[k] == null || ms < this.bestSectors[k]);
    if (best) this.bestSectors[k] = ms;
    this.events.push({ type: 'sector', index: k, ms, best });
    this.sectorStart = t;
    this.sector++;
    if (this.sector > this.sectorD.length) { this.lastSectors = this.sectors.slice(); }
  }

  timeAt(trace, dist) {
    let lo = 0, hi = trace.length - 1;
    if (dist <= trace[0][0]) return trace[0][1];
    if (dist >= trace[hi][0]) return trace[hi][1];
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (trace[m][0] <= dist) lo = m; else hi = m; }
    const a = trace[lo], b = trace[hi];
    return a[1] + (b[1] - a[1]) * ((dist - a[0]) / (b[0] - a[0]));
  }

  current(t) { return this.lapStart === null ? null : t - this.lapStart; }
  lapDistance() { return this.progress === null ? 0 : this.progress - Math.floor(this.progress / this.L) * this.L; }
  takeEvents() { const e = this.events; this.events = []; return e; }
}
