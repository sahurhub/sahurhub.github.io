// Gridline Karting - weather: Dry, Wet, or Changing (rain arrives during the session and may stop).
// Driven by a seed so every PC in an online room sees the same rain at the same race time.
import { rng } from '../core/util.js';

export class Weather {
  constructor(mode, seed = 1, expectMs = 300000) {
    this.mode = mode;
    const r = rng(seed);
    this.rain = 0;        // how hard it is raining now (0..1)
    this.wetness = 0;     // how wet the track is (0..1)
    this.target = 0;
    this.events = [];
    if (mode === 'wet') { this.rain = 0.75; this.wetness = 1; this.target = 0.75; }
    if (mode === 'changing') {
      this.startAt = expectMs * (0.2 + r() * 0.3);
      this.stopAt = r() < 0.5 ? this.startAt + expectMs * (0.25 + r() * 0.25) : Infinity;
      this.peak = 0.55 + r() * 0.4;
    }
    this.announced = '';
  }

  /** t = session time in ms. */
  update(dt, t) {
    if (this.mode === 'changing') {
      const raining = t >= this.startAt && t < this.stopAt;
      this.target = raining ? this.peak : 0;
      if (raining && this.announced !== 'rain') { this.announced = 'rain'; this.events.push('rain'); }
      if (!raining && this.announced === 'rain') { this.announced = 'stop'; this.events.push('stop'); }
    }
    this.rain += Math.sign(this.target - this.rain) * Math.min(Math.abs(this.target - this.rain), dt / 6);
    if (this.rain > 0.05) this.wetness = Math.min(1, this.wetness + dt * this.rain / 35);
    else this.wetness = Math.max(0, this.wetness - dt / 110);
  }

  takeEvents() { const e = this.events; this.events = []; return e; }
  get label() { return this.wetness > 0.6 ? 'Wet' : this.wetness > 0.15 ? 'Damp' : this.rain > 0.05 ? 'Light rain' : 'Dry'; }
}
