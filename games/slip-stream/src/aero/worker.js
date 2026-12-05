// SLIP STREAM - runs the reference wind tunnel off the main thread (module worker).
// in:  { id, spec }   out: { id, progress } ... then { id, result } or { id, error }
import { runReference } from './model.js';

self.onmessage = (e) => {
  const { id, spec } = e.data;
  try {
    const t0 = performance.now();
    const result = runReference(spec, (p) => self.postMessage({ id, progress: p }));
    result.ms = Math.round(performance.now() - t0);
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
