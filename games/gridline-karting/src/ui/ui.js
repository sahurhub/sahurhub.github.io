// Gridline Karting - small DOM helpers for the menus.
import { esc } from '../core/util.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** el('div.class#id', { attrs, on: { click } }, children...) */
export function el(spec, props = {}, ...kids) {
  const m = spec.match(/^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i);
  const e = document.createElement((m && m[1]) || 'div');
  if (m && m[2]) for (const part of m[2].match(/[.#][\w-]+/g)) { if (part[0] === '.') e.classList.add(part.slice(1)); else e.id = part.slice(1); }
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}

export function toast(text, kind = '', secs = 2.6) {
  const box = document.getElementById('toasts');
  const t = el('div.toast' + (kind ? '.' + kind : ''), { text });
  box.append(t);
  setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 320); }, secs * 1000);
}

/** Segmented control: options = [[value, label], ...] */
export function seg(options, value, onChange) {
  const box = el('div.seg');
  for (const [v, label] of options) {
    const b = el('button', { text: label, type: 'button', on: { click: () => { $$('button', box).forEach((x) => x.classList.remove('on')); b.classList.add('on'); onChange(v); } } });
    if (v === value) b.classList.add('on');
    box.append(b);
  }
  return box;
}

export function field(label, control) { return el('div.field', {}, el('label', { text: label }), control); }

export function slider(min, max, step, value, fmt, onChange) {
  const val = el('span.val', { text: fmt(value) });
  const r = el('input', { type: 'range', min, max, step, value });
  r.addEventListener('input', () => { val.textContent = fmt(Number(r.value)); onChange(Number(r.value)); });
  return el('div.row', {}, el('div.grow', {}, r), val);
}

export { esc };
