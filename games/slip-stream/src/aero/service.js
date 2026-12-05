// SLIP STREAM - measuring designs in the background and remembering the results.
// The reference run depends only on the side view, so results are kept by simKey (in memory and in this browser).
import { simKey, aeroModel, AERO_VERSION } from './model.js';

const STORE = 'slipstream.aero.v' + AERO_VERSION;
const KEEP = 40;

export class AeroService {
  constructor() {
    this.cache = new Map();
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) || '[]');
      for (const r of saved) if (r && r.key && r.v === AERO_VERSION) this.cache.set(r.key, r);
    } catch (e) { /* start empty */ }
    this.listeners = new Set();
    this.job = null;       // { key, id, progress }
    this.worker = null;
    this.nextId = 1;
    this.timer = null;
  }
  onUpdate(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(); }

  // the stored reference result for this design, or null
  simFor(spec) { return this.cache.get(simKey(spec)) || null; }
  // the full aero numbers for this design (ready = false until the side view has been measured)
  aero(spec) { return aeroModel(spec, this.simFor(spec)); }
  // { busy, progress } for this design
  status(spec) {
    const key = simKey(spec);
    if (this.cache.has(key)) return { busy: false, progress: 1 };
    if (this.job && this.job.key === key) return { busy: true, progress: this.job.progress };
    return { busy: true, progress: 0, waiting: true };
  }

  // Ask for a measurement. Waits a moment (delay ms) so a point being dragged does not start a run for every step;
  // a newer request replaces an older one that is still running.
  request(spec, delay = 700) {
    const key = simKey(spec);
    clearTimeout(this.timer);
    if (this.cache.has(key)) return;
    if (this.job && this.job.key === key) return;
    const copy = JSON.parse(JSON.stringify({ ...spec, livery: null }));
    this.timer = setTimeout(() => this.start(key, copy), delay);
  }
  start(key, spec) {
    if (this.job) { this.worker.terminate(); this.worker = null; this.job = null; }
    if (!this.worker) {
      this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => this.message(e.data);
      this.worker.onerror = (e) => { console.error('aero worker', e.message || e); this.job = null; this.emit(); };
    }
    const id = this.nextId++;
    this.job = { key, id, progress: 0 };
    this.worker.postMessage({ id, spec });
    this.emit();
  }
  message(d) {
    if (!this.job || d.id !== this.job.id) return;
    if (d.progress !== undefined) { this.job.progress = d.progress; this.emit(); return; }
    if (d.result) {
      this.cache.set(d.result.key, d.result);
      this.lastMs = d.result.ms;
      this.persist();
    } else console.error('aero run failed', d.error);
    this.job = null;
    this.emit();
  }
  persist() {
    const all = [...this.cache.values()].slice(-KEEP);
    try { localStorage.setItem(STORE, JSON.stringify(all)); } catch (e) { /* storage full: keep in memory only */ }
  }
}
