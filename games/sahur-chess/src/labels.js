// Move label badges (our own designs): coloured circles with a symbol.

export const LABELS = {
  brilliant:  { name: 'Brilliant',  short: '!!', color: '#1fb8c9' },
  great:      { name: 'Great',      short: '!',  color: '#6276e8' },
  best:       { name: 'Best',       short: '',   color: '#4fae5c' },
  excellent:  { name: 'Excellent',  short: '',   color: '#7dbb48' },
  good:       { name: 'Good',       short: '',   color: '#8fa889' },
  book:       { name: 'Book',       short: '',   color: '#b08d64' },
  inaccuracy: { name: 'Inaccuracy', short: '?!', color: '#e9b62f' },
  mistake:    { name: 'Mistake',    short: '?',  color: '#ee8a2c' },
  miss:       { name: 'Miss',       short: '',   color: '#f06a8a' },
  blunder:    { name: 'Blunder',    short: '??', color: '#e0443a' },
  forced:     { name: 'Forced',     short: '',   color: '#8d8a9a' },
};

export const LABEL_ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder', 'forced'];

const GLYPH = {
  brilliant: '<text x="16" y="21.5" text-anchor="middle" font-size="15" font-weight="900" font-family="system-ui,sans-serif" fill="#fff" letter-spacing="-1.5">!!</text>',
  great: '<text x="16" y="22" text-anchor="middle" font-size="17" font-weight="900" font-family="system-ui,sans-serif" fill="#fff">!</text>',
  best: '<path d="M16 7.2l2.6 5.4 5.9.8-4.3 4.1 1 5.8L16 20.5l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z" fill="#fff"/>',
  excellent: '<path d="M9.5 16.5l4 4 9-9" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  good: '<path d="M16 10v12M10 16h12" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/>',
  book: '<path d="M8 10.5c3-1.2 5.5-1 8 .8 2.5-1.8 5-2 8-.8v12c-3-1.2-5.5-1-8 .8-2.5-1.8-5-2-8-.8z" fill="#fff"/><path d="M16 11.3v12" stroke="#b08d64" stroke-width="1.4"/>',
  inaccuracy: '<text x="16" y="21.5" text-anchor="middle" font-size="14" font-weight="900" font-family="system-ui,sans-serif" fill="#fff" letter-spacing="-1">?!</text>',
  mistake: '<text x="16" y="22" text-anchor="middle" font-size="17" font-weight="900" font-family="system-ui,sans-serif" fill="#fff">?</text>',
  miss: '<path d="M10.5 10.5l11 11M21.5 10.5l-11 11" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/>',
  blunder: '<text x="16" y="21.5" text-anchor="middle" font-size="14" font-weight="900" font-family="system-ui,sans-serif" fill="#fff" letter-spacing="-1">??</text>',
  forced: '<path d="M9 16h12M17 11l5 5-5 5" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
};

export function labelIcon(key) {
  const l = LABELS[key];
  if (!l) return '';
  return `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${l.name}"><circle cx="16" cy="16" r="15" fill="${l.color}" stroke="#fff" stroke-width="1.6"/>${GLYPH[key]}</svg>`;
}
