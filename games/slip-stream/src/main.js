// SLIP STREAM - start-up: the garage screen; the wind tunnel and the test track open from it.
// ?drive opens the test track straight away (once the wind tunnel has measured the car), ?drive=test or
// ?drive=compare picks the mode.
import { loadGLB, loadEnv } from './assets.js';
import { partLibrary } from './car/assemble.js';
import { Garage } from './garage/garage.js';

async function boot() {
  const [parts, f226, room, env] = await Promise.all([loadGLB('parts.glb'), loadGLB('f226.glb'), loadGLB('garage.glb'),
    loadEnv('env_garage.jpg')]);
  const garage = new Garage({ lib: partLibrary(parts, f226), room, env });
  window.SS_GARAGE = garage;
  const l = document.getElementById('loading');
  l.classList.add('gone');
  setTimeout(() => l.remove(), 500);
  const drive = new URLSearchParams(location.search).get('drive');
  if (drive !== null) {
    let started = false;
    const go = async () => {
      if (started || !garage.check.legal || !garage.aero.aero(garage.spec).ready) return;
      started = true;
      off();
      garage.startMode = drive === 'test' || drive === 'compare' ? drive : 'drive';
      await garage.toggleDrive();
    };
    const off = garage.aero.onUpdate(() => { go(); });
    go();
  }
}

boot().catch((e) => {
  document.querySelector('#loading p').textContent = 'Could not open the garage: ' + e.message;
  console.error(e);
});
