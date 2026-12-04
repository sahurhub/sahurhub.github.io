// Small DOM helpers, modals, toasts and icons.
import * as S from './settings.js';
import { ICON_SETS } from './iconsets.js';

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function svgEl(markup) {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstElementChild;
}

let openModal = null;
export function modal(content, { onClose, wide } = {}) {
  closeModal();
  const root = document.getElementById('modal-root');
  const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' });
  if (wide) box.style.width = 'min(760px, 100%)';
  const x = h('button', { class: 'icon-btn x', 'aria-label': 'Close', html: ICONS.close });
  box.append(x, content);
  const back = h('div', { class: 'modal-back' }, box);
  let closed = false;
  const close = () => {
    if (closed || !back.isConnected) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    if (openModal === close) openModal = null;
    // Play the closing animation, then take it away (at once if the player asked for less motion).
    back.classList.add('closing');
    back.style.pointerEvents = 'none';
    setTimeout(() => back.remove(), reducedMotion() ? 0 : 190);
    onClose && onClose();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  x.addEventListener('click', close);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  document.addEventListener('keydown', onKey);
  root.append(back);
  openModal = close;
  return close;
}
export function closeModal() { if (openModal) openModal(); }

export function toast(text, ms = 2600) {
  let wrap = document.querySelector('.toast-wrap');
  if (!wrap) { wrap = h('div', { class: 'toast-wrap' }); document.getElementById('toast-root').append(wrap); }
  const t = h('div', { class: 'toast' }, text);
  wrap.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), reducedMotion() ? 0 : 220); }, ms);
}

export function reducedMotion() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function confirmBox(title, text, okText = 'OK') {
  return new Promise((resolve) => {
    let done = false;
    const ok = h('button', { class: 'btn primary' }, okText);
    const no = h('button', { class: 'btn' }, 'Cancel');
    const close = modal(h('div', {}, h('h2', {}, title), h('p', { class: 'muted' }, text), h('div', { class: 'foot' }, no, ok)), {
      onClose: () => { if (!done) resolve(false); },
    });
    ok.addEventListener('click', () => { done = true; resolve(true); close(); });
    no.addEventListener('click', () => { done = true; resolve(false); close(); });
  });
}

export function fmtClock(ms) {
  if (ms === null || ms === undefined) return '';
  ms = Math.max(0, ms);
  const totalS = Math.floor(ms / 1000);
  const m = Math.floor(totalS / 60);
  const s = totalS % 60;
  if (ms < 20000) {
    const tenths = Math.floor((ms % 1000) / 100);
    return `${m}:${String(s).padStart(2, '0')}.${tenths}`;
  }
  if (m >= 60) return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function timeAgo(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' d ago';
}

// Icons come from three open-licence sets (Lucide, Phosphor, Tabler: see iconsets.js). The player picks the
// set in Settings; ICONS.name gives that icon as an <svg> string in the chosen set. Every icon carries
// data-i="name", so swapIcons() can redraw the ones already on screen when the setting changes.
export function iconSvg(name, setId = S.get('iconSet')) {
  const set = ICON_SETS[setId] || ICON_SETS.lucide;
  const d = set.icons[name] ?? ICON_SETS.lucide.icons[name];
  if (d == null) return '';
  return `<svg class="ico ico-${set.id}" data-i="${name}" ${set.attrs} aria-hidden="true" focusable="false">${d}</svg>`;
}
export const ICONS = new Proxy({}, { get: (_, name) => (typeof name === 'string' ? iconSvg(name) : undefined) });
export function swapIcons(root = document) {
  root.querySelectorAll('svg.ico[data-i]').forEach((el) => { el.outerHTML = iconSvg(el.dataset.i); });
}
