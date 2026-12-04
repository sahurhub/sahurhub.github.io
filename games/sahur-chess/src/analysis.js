// Keeps engine results for positions (cache) and feeds two kinds of work to one engine:
//  - ensure(fen, depth): a position must be analysed to at least that depth (move labels, hints, review)
//  - focus(fen, cb): keep analysing the shown position deeper and deeper (eval bar, engine lines)
// "ensure" work always goes first; it interrupts the focus search.
import { Chess } from '../shared/chess.js';

export class Analyzer {
  constructor(engine, { focusDepth = 18, multipv = 2 } = {}) {
    this.engine = engine;
    this.focusDepth = focusDepth;
    this.multipv = multipv;
    this.cache = new Map();
    this.pending = [];
    this.focusFen = null;
    this.focusCb = null;
    this.current = null;
    this.running = false;
    this.dead = false;
    // While the tab is hidden, the eval bar's endless "focus" search waits (saves battery on a
    // Chromebook). Labels and reviews ("ensure" work) still finish.
    this._onVis = () => {
      if (document.hidden) { if (this.current && this.current.kind === 'focus') this._stopCurrent(); }
      else this._loop();
    };
    document.addEventListener('visibilitychange', this._onVis);
  }

  get(fen) { return this.cache.get(fen) || null; }

  terminal(fen) {
    const c = new Chess(fen);
    let t = null;
    if (c.isCheckmate()) t = c.turn();
    else if (c.isStalemate() || c.isInsufficientMaterial()) t = 'draw';
    if (!t) return null;
    return { depth: 99, terminal: true, lines: [{ terminal: t, cp: null, mate: null, pv: [], move: null, depth: 99 }] };
  }

  _store(fen, lines) {
    const clean = lines.filter(Boolean);
    if (!clean.length) return this.cache.get(fen) || null;
    const depth = Math.min(...clean.map((l) => l.depth));
    const old = this.cache.get(fen);
    if (old && old.depth > depth) return old;
    const entry = { depth, lines: clean.map((l) => ({ cp: l.cp, mate: l.mate, pv: l.pv, move: l.move, depth: l.depth })) };
    this.cache.set(fen, entry);
    return entry;
  }

  ensure(fen, depth = 12, { movetime = null } = {}) {
    const e = this.cache.get(fen);
    if (e && e.depth >= depth) return Promise.resolve(e);
    const t = this.terminal(fen);
    if (t) { this.cache.set(fen, t); return Promise.resolve(t); }
    return new Promise((resolve) => {
      this.pending.push({ fen, depth, movetime, resolve });
      if (this.current && this.current.kind === 'focus') this._stopCurrent();
      this._loop();
    });
  }

  focus(fen, cb) {
    this.focusFen = fen;
    this.focusCb = cb;
    const e = this.cache.get(fen) || this.terminal(fen);
    if (e) { if (e.terminal) this.cache.set(fen, e); cb && cb(e, fen); }
    if (this.current && this.current.kind === 'focus' && this.current.fen !== fen) this._stopCurrent();
    this._loop();
  }

  clearFocus() {
    this.focusFen = null;
    this.focusCb = null;
    if (this.current && this.current.kind === 'focus') this._stopCurrent();
  }

  destroy() {
    this.dead = true;
    document.removeEventListener('visibilitychange', this._onVis);
    this.pending = [];
    this.focusFen = null;
    this._stopCurrent();
  }

  // Stop the running search early. Marked on the job, so its unfinished result is never stored as
  // if it had reached the full depth.
  _stopCurrent() {
    if (this.current) this.current.aborted = true;
    this.engine.stop();
  }

  async _loop() {
    if (this.running || this.dead) return;
    this.running = true;
    try {
      while (!this.dead) {
        this.pending = this.pending.filter((p) => {
          const e = this.cache.get(p.fen);
          if (e && e.depth >= p.depth) { p.resolve(e); return false; }
          return true;
        });
        let job = null;
        if (this.pending.length) job = { fen: this.pending[0].fen, depth: this.pending[0].depth, movetime: this.pending[0].movetime, kind: 'need' };
        else if (this.focusFen && !document.hidden) {
          const e = this.cache.get(this.focusFen);
          if (!e || e.depth < this.focusDepth) job = { fen: this.focusFen, depth: this.focusDepth, kind: 'focus' };
        }
        if (!job) break;
        const t = this.terminal(job.fen);
        if (t) {
          this.cache.set(job.fen, t);
          if (job.kind === 'focus' && this.focusCb) this.focusCb(t, job.fen);
          continue;
        }
        const legal = new Chess(job.fen).moves().length;
        const want = Math.max(1, Math.min(this.multipv, legal));
        this.current = job;
        let stopped = false;
        const res = await this.engine.search(job.fen, {
          depth: job.depth,
          movetime: job.movetime || undefined,
          multipv: want,
          onInfo: (info, lines) => {
            // a depth is complete once its last multipv line arrives
            if (info.multipv === want) {
              const entry = this._store(job.fen, lines.slice(0, want));
              if (this.focusFen === job.fen && this.focusCb && entry) this.focusCb(entry, job.fen);
            } else if (info.multipv === 1 && this.focusFen === job.fen && this.focusCb) {
              const old = this.cache.get(job.fen);
              this.focusCb({ depth: info.depth, lines: [info, ...(old ? old.lines.slice(1) : [])], partial: true }, job.fen);
            }
            if ((job.kind === 'focus' && (this.pending.length || this.focusFen !== job.fen)) || this.dead) {
              if (!stopped) { stopped = true; this.engine.stop(); }
            }
          },
        });
        this.current = null;
        if (job.aborted) stopped = true;
        if (!stopped && res.lines.length >= want) {
          const entry = this._store(job.fen, res.lines.slice(0, want));
          if (entry && entry.depth < job.depth) entry.depth = job.depth; // finished the requested search
          if (this.focusFen === job.fen && this.focusCb && entry) this.focusCb(entry, job.fen);
        } else if (job.kind === 'need' && !stopped) {
          // engine gave fewer lines than asked (few legal moves): accept what we have
          const entry = this._store(job.fen, res.lines);
          if (entry) entry.depth = Math.max(entry.depth, job.depth);
        }
      }
    } finally {
      this.running = false;
      this.current = null;
    }
  }
}
