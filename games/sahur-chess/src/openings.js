// Opening names and book positions (data from lichess-org/chess-openings, CC0), loaded on demand.
import { posKey } from '../shared/poshash.js';

let data = null;
let loading = null;

export function load() {
  if (!loading) {
    loading = fetch(new URL('../data/openings.json?v=1', import.meta.url))
      .then((r) => r.json())
      .then((d) => { data = d; return d; })
      .catch(() => { loading = null; return null; });
  }
  return loading;
}
export function isReady() { return !!data; }

// { name, book } for a position. name is null for book positions that have no name of their own.
export function lookup(fen) {
  if (!data) return { name: null, book: false };
  const v = data.pos[posKey(fen)];
  if (v === undefined) return { name: null, book: false };
  return { name: v >= 0 ? data.names[v] : null, book: true };
}

// The name to show for a game: the last named position reached so far.
export function nameForFens(fens) {
  if (!data) return null;
  let name = null;
  for (let i = 1; i < fens.length; i++) {
    const r = lookup(fens[i]);
    if (r.name) name = r.name;
    else if (!r.book && i > 30) break;
  }
  return name;
}

// Splits "C50 Italian Game: Giuoco Piano" into { eco, name }.
export function splitName(full) {
  if (!full) return { eco: '', name: '' };
  const i = full.indexOf(' ');
  return { eco: full.slice(0, i), name: full.slice(i + 1) };
}

// Next book moves after the moves played so far (UCI list). filter: RegExp on the opening name.
// Returns [{ move, weight }] - weight = number of known lines that continue this way.
export function continuations(uciMoves, filter = null) {
  if (!data) return [];
  const prefix = uciMoves.join(' ');
  const counts = new Map();
  for (const [ni, line] of data.lines) {
    if (filter && !filter.test(data.names[ni])) continue;
    let rest;
    if (!prefix) rest = line;
    else if (line.startsWith(prefix + ' ')) rest = line.slice(prefix.length + 1);
    else continue;
    const next = rest.split(' ')[0];
    if (next) counts.set(next, (counts.get(next) || 0) + 1);
  }
  return [...counts].map(([move, weight]) => ({ move, weight }));
}

export function pickWeighted(list, power = 1) {
  if (!list.length) return null;
  const total = list.reduce((s, x) => s + Math.pow(x.weight, power), 0);
  let r = Math.random() * total;
  for (const x of list) { r -= Math.pow(x.weight, power); if (r <= 0) return x; }
  return list[list.length - 1];
}
