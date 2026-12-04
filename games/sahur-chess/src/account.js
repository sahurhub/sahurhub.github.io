// The account button in the top bar and the SahurHub sign-in window.
import { h, ICONS, modal, closeModal, toast } from './ui.js';
import { net, signedIn, cachedMe, chatLogin, chatSignup, signOut } from './net.js';

const root = document.getElementById('account');

export function paintAccount() {
  if (!root) return;
  root.innerHTML = '';
  const me = (net.me && net.me.me) || (signedIn() ? cachedMe() : null);
  if (signedIn() && !me) { root.append(h('span', { class: 'faint' }, '...')); net.ready(); return; }
  if (signedIn() && me && !me.guest) {
    const best = me.ratings ? Object.entries(me.ratings).filter(([p]) => p !== 'bot').sort((a, b) => b[1].games - a[1].games)[0] : null;
    const btn = h('button', { class: 'acct-btn', title: 'Your account', onclick: (e) => { e.stopPropagation(); toggleMenu(btn, me); } },
      h('span', { class: 'acct-av' }, me.display ? me.display[0].toUpperCase() : '?'),
      h('span', { class: 'acct-name' }, me.display || me.name),
      best && best[1].games ? h('span', { class: 'acct-rt' }, `${best[1].rating}${best[1].prov ? '?' : ''}`) : null);
    root.append(btn);
  } else {
    root.append(h('button', { class: 'btn small primary', onclick: () => signInModal() }, 'Sign in'));
  }
}

let menuEl = null;
function toggleMenu(anchor, me) {
  if (menuEl) { menuEl.remove(); menuEl = null; return; }
  const r = anchor.getBoundingClientRect();
  menuEl = h('div', { class: 'acct-menu', style: { top: r.bottom + 6 + 'px', right: Math.max(8, window.innerWidth - r.right) + 'px' } },
    h('a', { href: '#/u/' + encodeURIComponent(me.name), onclick: () => closeMenu(), html: ICONS.user + '<span>Your profile</span>' }),
    h('a', { href: '#/history', onclick: () => closeMenu(), html: ICONS.chart + '<span>Your games</span>' }),
    h('button', { onclick: () => { closeMenu(); signOut(); paintAccount(); toast('Signed out. You can still play as a guest.'); }, html: ICONS.close + '<span>Sign out</span>' }));
  document.body.append(menuEl);
  setTimeout(() => document.addEventListener('click', closeMenu, { once: true }), 0);
}
function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }

// Sign in or create a SahurHub account. reason: optional line shown at the top.
export function signInModal(reason = '') {
  let mode = 'in';
  const name = h('input', { type: 'text', maxlength: 20, autocomplete: 'username', placeholder: 'Name' });
  const pass = h('input', { type: 'password', maxlength: 100, autocomplete: 'current-password', placeholder: 'Password' });
  const err = h('div', { class: 'form-err' });
  const go = h('button', { class: 'btn primary', type: 'submit' }, 'Sign in');
  const swap = h('button', { class: 'btn ghost small', type: 'button', onclick: () => { mode = mode === 'in' ? 'up' : 'in'; paint(); } });
  const title = h('h2', {});
  const paint = () => {
    title.textContent = mode === 'in' ? 'Sign in to SahurHub' : 'Create a SahurHub account';
    go.textContent = mode === 'in' ? 'Sign in' : 'Create account';
    swap.textContent = mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in';
    pass.autocomplete = mode === 'in' ? 'current-password' : 'new-password';
    err.textContent = '';
  };
  const form = h('form', { class: 'signin', onsubmit: async (e) => {
    e.preventDefault();
    err.textContent = '';
    if (!name.value.trim() || !pass.value) { err.textContent = 'Type your name and password.'; return; }
    go.disabled = true;
    try {
      if (mode === 'in') await chatLogin(name.value.trim(), pass.value);
      else await chatSignup(name.value.trim(), pass.value);
      closeModal();
      toast('Signed in. Rated games are open to you now.');
      paintAccount();
    } catch (ex) { err.textContent = ex.message; } finally { go.disabled = false; }
  } },
  title,
  reason ? h('p', { class: 'muted' }, reason) : null,
  h('p', { class: 'faint', style: { fontSize: '13px' } }, 'Sahur Chess uses your SahurHub account, the same one as SahurHub Chat. Your password goes only to SahurHub, never to the chess server.'),
  name, pass, err,
  h('div', { class: 'foot', style: { justifyContent: 'space-between' } }, swap, go));
  paint();
  modal(form);
  setTimeout(() => name.focus(), 50);
}

net.on('welcome', paintAccount);
net.on('signedout', () => { paintAccount(); toast('Your SahurHub sign-in ran out. Please sign in again.'); });
paintAccount();
