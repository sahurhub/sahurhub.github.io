// Gridline Karting - settings saved in this browser (localStorage "gridline.settings").
import { store } from './util.js';
import { Emitter } from './util.js';

const KEY = 'gridline.settings';

export const DEFAULTS = {
  v: 1,
  quality: 'auto',        // auto | low | medium | high
  renderScale: 0,         // 0 = from the quality preset, else 0.5 .. 1
  shadows: true,
  autoFallback: true,     // drop quality if the frame rate stays under ~30
  fpsCounter: false,
  volume: { master: 0.8, engine: 0.9, effects: 0.9, ambience: 0.7, pa: 0.7 },
  camera: { view: 1, fov: 72, cockpitFov: 78, distance: 1, shake: true },
  assist: 'low',          // off | low | high
  units: 'kmh',           // kmh | mph
  mirror: true,
  steerSpeed: 1,          // keyboard steering speed multiplier (0.6 .. 1.6)
  handbrake: true,
  wheelRange: 2.5,        // racing wheel: how much of the wheel's turn gives full steering (bigger = less turning)
  pedalsSwapped: false,   // racing wheel: swap throttle and brake pedals
  rubberBand: false,
  race: { laps: 5, aiCount: 7, ai: 'medium', weather: 'dry' },
  last: { mode: 'race', kart: 'outdoor', track: 'outdoor', colour: 0 },
  pa: true,               // PA announcements
};

function merge(base, over) {
  if (!over || typeof over !== 'object') return structuredClone(base);
  const out = Array.isArray(base) ? [] : {};
  for (const k of Object.keys(base)) {
    const b = base[k], o = over[k];
    if (b && typeof b === 'object' && !Array.isArray(b)) out[k] = merge(b, o);
    else out[k] = o === undefined || typeof o !== typeof b ? b : o;
  }
  return out;
}

class Settings extends Emitter {
  constructor() {
    super();
    this.data = merge(DEFAULTS, store.get(KEY));
  }
  get(path) { return path.split('.').reduce((o, k) => (o ? o[k] : undefined), this.data); }
  set(path, value) {
    const keys = path.split('.');
    let o = this.data;
    for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]];
    o[keys[keys.length - 1]] = value;
    store.set(KEY, this.data);
    this.emit('change', path, value);
  }
  reset() { this.data = structuredClone(DEFAULTS); store.set(KEY, this.data); this.emit('change', '*'); }
}

export const settings = new Settings();
