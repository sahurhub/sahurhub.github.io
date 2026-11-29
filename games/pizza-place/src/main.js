// Pizza Place Simulator - start-up: title screen, SahurHub sign-in (online) or offline play,
// loading the Blender models and Poly Haven textures, then starting the game.
// URL flags: ?mute (no sound at all), ?offline&auto (skip the title, play offline), ?nosave (offline
// save stays in memory), ?test (debug keys), ?server=ws://... (pick a server), ?quality=low|medium|high,
// ?as=Name (localhost + test server only: play as a test account).
import { Assets } from './render/assets.js';
import { Game } from './game.js';
import { OnlineNet, LocalNet, defaultServer, chatSession, chatLogin, chatSignup } from './net.js';

const q = new URLSearchParams(location.search);
const flags = { mute: q.has('mute'), test: q.has('test'), nosave: q.has('nosave'), auto: q.has('auto'), offline: q.has('offline') };
const NAME_KEY = 'pizzaplace.lastName';

function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem('pizzaplace.settings')) || {}; } catch { s = {}; }
  const weak = (navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 4) <= 4;
  const def = { quality: 'auto', view: 0, volume: 0.7, sfx: 0.8, sens: 1, invertY: false, names: true, fps: false, minimap: innerWidth > 700, weak };
  s = Object.assign(def, s);
  if (q.get('quality')) s.quality = q.get('quality');
  if (weak && !localStorage.getItem('pizzaplace.settings') && s.quality === 'auto') s.view = 140;
  return s;
}
const lastName = () => { try { return localStorage.getItem(NAME_KEY); } catch { return null; } };
const $ = (s) => document.querySelector(s);

async function boot() {
  const settings = loadSettings();
  const scr = $('#screens');
  scr.innerHTML = `
    <div class="title">
      <div class="title-card">
        <div class="logo"><svg class="slice" viewBox="0 0 64 64" aria-hidden="true"><path d="M8 14 Q32 2 56 14 L32 60Z" fill="#e7a94a"/><path d="M13 19 Q32 10 51 19 L32 52Z" fill="#ffd34e"/><circle cx="26" cy="22" r="4.5" fill="#c8321f"/><circle cx="39" cy="25" r="4.5" fill="#c8321f"/><circle cx="32" cy="37" r="4.5" fill="#c8321f"/></svg><div><h1>Pizza Place</h1><h2>Simulator</h2></div></div>
        <p class="tagline">Take orders, bake pizzas, box them, drive them across town and keep the kitchen stocked. Work together, get paid, decorate your own house.</p>
        <div class="load"><i id="loadbar"></i></div>
        <div class="login">
          <div id="onlinebox"></div>
          <button class="btn big" id="offline">Play offline (solo)</button>
          <div class="msg" id="msg"></div>
        </div>
        <div class="credits">Original game made for SahurHub. Textures: Poly Haven (CC0).</div>
      </div>
    </div>`;
  const msg = (t, bad = true) => { $('#msg').textContent = t; $('#msg').className = 'msg' + (bad ? ' bad' : ''); };
  const fonts = (document.fonts ? Promise.all([document.fonts.load('700 20px Fredoka'), document.fonts.load('600 20px Fredoka')]) : Promise.resolve()).catch(() => {});
  const assets = Assets.load((p) => { $('#loadbar').style.width = Math.round(p * 100) + '%'; });
  const ready = Promise.all([fonts, assets]).then(() => { $('#loadbar').parentElement.classList.add('done'); });

  let busy = false;
  const start = async (net) => {
    await ready;
    if (!Assets.ok) { msg('Could not load the game models. Check your connection and refresh.'); busy = false; return; }
    scr.innerHTML = '';
    try { new Game(net, settings, flags); }
    catch (e) { console.error(e); scr.innerHTML = `<div class="title"><div class="title-card"><h2>Something went wrong</h2><p>${String(e.message || e)}</p></div></div>`; }
  };

  // Online box: one button when already signed in to SahurHub, otherwise the sign-in form.
  const renderOnline = (forceForm = false) => {
    const box = $('#onlinebox');
    if (chatSession() && !forceForm) {
      box.innerHTML = `<button class="btn go big" id="online">Play online</button>
        <p class="small">Signed in with your SahurHub account.</p>`;
      $('#online').onclick = () => online();
      return;
    }
    box.innerHTML = `<div class="fields">
        <p class="small"><b>Online play uses your SahurHub account</b> (the same one as SahurHub Chat).</p>
        <label>SahurHub name<input id="nm" maxlength="20" autocomplete="username" placeholder="your @name"></label>
        <label>Password<input id="pw" type="password" maxlength="200" autocomplete="current-password"></label>
        <div class="two"><button class="btn go big" id="signin">Sign in</button><button class="btn big" id="signup">Create account</button></div>
        <p class="small">New to SahurHub? Pick a name and password and press Create account. One account per device.</p>
      </div>`;
    const go = async (signup) => {
      if (busy) return;
      const name = $('#nm').value.trim(), pw = $('#pw').value;
      if (!name || !pw) return msg('Type your SahurHub name and password.');
      busy = true;
      msg(signup ? 'Creating your account...' : 'Signing in...', false);
      try { await (signup ? chatSignup(name, pw) : chatLogin(name, pw)); }
      catch (e) { busy = false; return msg(e.message); }
      busy = false;
      online();
    };
    $('#signin').onclick = () => go(false);
    $('#signup').onclick = () => go(true);
    $('#pw').onkeydown = (e) => { if (e.key === 'Enter') go(false); };
  };

  const online = () => {
    if (busy) return;
    const session = chatSession();
    if (!session) return renderOnline();
    busy = true;
    msg('Connecting...', false);
    const net = new OnlineNet(defaultServer());
    net.onOpen = () => net.send({ t: 'hello', token: session.token, device: session.device });
    net.onClose = () => { if (busy) { msg(net.closeReason || 'Could not reach the game server. Try again or play offline.'); busy = false; } };
    const wait = setInterval(() => {
      const list = net.poll();
      const i = list.findIndex((m) => m.t === 'auth');
      if (i < 0) { net.queue = list.concat(net.queue); return; }
      clearInterval(wait);
      const a = list[i];
      net.queue = list.slice(i + 1).concat(net.queue);
      if (!a.ok) {
        busy = false; net.onClose = null; net.close();
        // signing in again replaces the old session (we never delete the chat's own sign-in here)
        if (a.signin) { renderOnline(true); msg('Your SahurHub sign-in ran out. Please sign in again.'); }
        else msg(a.err || 'Could not join.');
        return;
      }
      try { localStorage.setItem(NAME_KEY, a.name); } catch { /* blocked */ }
      net.onClose = null;
      busy = false;
      start(net);
    }, 50);
  };

  renderOnline();
  $('#offline').addEventListener('click', () => {
    if (busy) return;
    busy = true;
    start(new LocalNet({ name: lastName() || 'Chef', dev: flags.test, nosave: flags.nosave }));
  });
  if (flags.auto && flags.offline) $('#offline').click();
  else if (flags.auto && chatSession()) online();
}

boot();
