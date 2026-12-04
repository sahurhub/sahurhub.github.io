// Cartoon avatars for the bots, drawn in code (SVG) for this game.

const HAIR = {
  spiky: (c) => `<path d="M17 33c-1-9 4-16 15-16s16 7 15 16l-3-6-3 4-2-7-4 5-3-7-3 7-4-5-2 7-3-4z" fill="${c}"/>`,
  bun: (c) => `<circle cx="32" cy="15" r="6.5" fill="${c}"/><path d="M17 34c-1-10 5-16 15-16s16 6 15 16c-3-5-8-8-15-8s-12 3-15 8z" fill="${c}"/>`,
  curly: (c) => `<g fill="${c}"><circle cx="20" cy="27" r="6"/><circle cx="26" cy="21" r="6.5"/><circle cx="33" cy="19" r="7"/><circle cx="40" cy="21" r="6.5"/><circle cx="45" cy="27" r="6"/></g>`,
  long: (c) => `<path d="M15 50c-3-14-2-33 17-33s20 19 17 33c-2-6-3-14-4-20-4 3-9 4-13 4s-9-1-13-4c-1 6-2 14-4 20z" fill="${c}"/>`,
  short: (c) => `<path d="M17 32c-1-9 5-15 15-15s16 6 15 15c-2-4-6-7-11-7-2 2-6 3-10 2-4 0-7 2-9 5z" fill="${c}"/>`,
  bob: (c) => `<path d="M15 41c-2-14 3-24 17-24s19 10 17 24h-5c0-6 0-11-2-14-5 3-12 4-20 3-2 3-2 6-2 11z" fill="${c}"/>`,
  slick: (c) => `<path d="M17 31c0-9 6-14 15-14 8 0 14 4 15 12-6-4-14-5-22-3-4 1-6 3-8 5z" fill="${c}"/>`,
  cap: (c) => `<path d="M16 30c0-9 7-14 16-14s16 5 16 14z" fill="${c}"/><rect x="14" y="28" width="36" height="4" rx="2" fill="${c}"/><circle cx="32" cy="16" r="2" fill="#fff" opacity=".6"/>`,
  silver: (c) => `<path d="M14 52c-3-16-1-35 18-35s21 19 18 35c-2-7-3-15-5-22-3 2-8 3-13 3s-10-1-13-3c-2 7-3 15-5 22z" fill="${c}"/>`,
};

function face(a) {
  const skin = a.skin || '#f2c9a0';
  let s = '';
  s += `<path d="M10 64c2-11 10-15 22-15s20 4 22 15z" fill="${a.shirt || '#5a5470'}"/>`;
  if (a.hair === 'long' || a.hair === 'silver') s += HAIR[a.hair](a.hairColor);
  s += `<circle cx="17.5" cy="37" r="3" fill="${skin}"/><circle cx="46.5" cy="37" r="3" fill="${skin}"/>`;
  s += `<ellipse cx="32" cy="36" rx="14.5" ry="15.5" fill="${skin}"/>`;
  if (a.hair && a.hair !== 'long' && a.hair !== 'silver' && a.hair !== 'bald') s += HAIR[a.hair](a.hairColor);
  if (a.hair === 'long' || a.hair === 'silver') s += `<path d="M18 32c2-8 7-12 14-12s12 4 14 12c-5-3-9-6-14-6s-9 3-14 6z" fill="${a.hairColor}"/>`;
  // eyes
  if (a.eyes === 'happy') s += `<path d="M23.5 36q2.5-3 5 0M35.5 36q2.5-3 5 0" stroke="#2b2230" stroke-width="2" fill="none" stroke-linecap="round"/>`;
  else if (a.eyes === 'sleepy') s += `<path d="M23.5 36h5M35.5 36h5" stroke="#2b2230" stroke-width="2" stroke-linecap="round"/>`;
  else s += `<circle cx="26" cy="36" r="2.1" fill="#2b2230"/><circle cx="38" cy="36" r="2.1" fill="#2b2230"/>`;
  if (a.glasses) s += `<g stroke="${a.glasses}" stroke-width="1.6" fill="none"><circle cx="26" cy="36" r="4.6"/><circle cx="38" cy="36" r="4.6"/><path d="M30.6 36h2.8"/></g>`;
  if (a.brows) s += `<path d="M22.5 31.5l6-1M35.5 30.5l6 1" stroke="#2b2230" stroke-width="1.6" stroke-linecap="round"/>`;
  // cheeks + mouth
  s += `<circle cx="22.5" cy="41.5" r="2.6" fill="#ff8a8a" opacity=".3"/><circle cx="41.5" cy="41.5" r="2.6" fill="#ff8a8a" opacity=".3"/>`;
  if (a.mustache) s += `<path d="M26 43.5q3-2.5 6-.5q3-2 6 .5q-3 1.5-6 0q-3 1.5-6 0z" fill="${a.hairColor}"/>`;
  const m = a.mouth || 'smile';
  if (m === 'smile') s += `<path d="M27.5 44q4.5 4 9 0" stroke="#2b2230" stroke-width="1.8" fill="none" stroke-linecap="round"/>`;
  else if (m === 'grin') s += `<path d="M26.5 43.5h11q-1 5.5-5.5 5.5t-5.5-5.5z" fill="#fff" stroke="#2b2230" stroke-width="1.5" stroke-linejoin="round"/>`;
  else if (m === 'flat') s += `<path d="M28 45.5h8" stroke="#2b2230" stroke-width="1.8" stroke-linecap="round"/>`;
  else if (m === 'smirk') s += `<path d="M28 45.5q5 1.5 8-1.5" stroke="#2b2230" stroke-width="1.8" fill="none" stroke-linecap="round"/>`;
  else if (m === 'o') s += `<ellipse cx="32" cy="45.5" rx="2.2" ry="2.6" fill="#2b2230"/>`;
  if (a.freckles) s += `<g fill="#b9774d" opacity=".7"><circle cx="21" cy="40" r=".8"/><circle cx="23.5" cy="41.5" r=".8"/><circle cx="43" cy="40" r=".8"/><circle cx="40.5" cy="41.5" r=".8"/></g>`;
  // accessories
  if (a.acc === 'headband') s += `<rect x="17" y="25" width="30" height="4.5" rx="2" fill="#e5484d"/>`;
  if (a.acc === 'headphones') s += `<path d="M16 37a16 16 0 0132 0" stroke="#2f2b3a" stroke-width="3" fill="none"/><rect x="12.5" y="33" width="6" height="10" rx="3" fill="#f4b740"/><rect x="45.5" y="33" width="6" height="10" rx="3" fill="#f4b740"/>`;
  if (a.acc === 'bow') s += `<path d="M27 56l5 3 5-3v6l-5-3-5 3z" fill="#e5484d"/>`;
  if (a.acc === 'scarf') s += `<path d="M18 52q14 6 28 0l1 5q-15 6-30 0z" fill="#3fa79a"/>`;
  if (a.acc === 'earrings') s += `<circle cx="17.5" cy="42" r="1.6" fill="#f4b740"/><circle cx="46.5" cy="42" r="1.6" fill="#f4b740"/>`;
  if (a.acc === 'star') s += `<path d="M47 40l1 2 2 .3-1.5 1.4.4 2.1-1.9-1-1.9 1 .4-2.1-1.5-1.4 2-.3z" fill="#ffd987"/>`;
  return s;
}

function robot(a) {
  const body = a.body || '#5d7bd6';
  const eye = a.eye || '#9ff3ff';
  let s = '';
  s += `<path d="M12 64c2-10 9-13 20-13s18 3 20 13z" fill="${a.shirt || '#3a3550'}"/>`;
  s += `<line x1="32" y1="12" x2="32" y2="19" stroke="${body}" stroke-width="2.5"/><circle cx="32" cy="11" r="3" fill="${eye}"/>`;
  s += `<rect x="15" y="19" width="34" height="30" rx="9" fill="${body}"/>`;
  s += `<rect x="19" y="26" width="26" height="12" rx="6" fill="#141220"/>`;
  s += `<circle cx="26" cy="32" r="3" fill="${eye}"/><circle cx="38" cy="32" r="3" fill="${eye}"/>`;
  s += `<g stroke="#141220" stroke-width="1.6" stroke-linecap="round"><path d="M25 43h14M28 41v4M32 41v4M36 41v4"/></g>`;
  s += `<rect x="11.5" y="29" width="4" height="9" rx="2" fill="${body}"/><rect x="48.5" y="29" width="4" height="9" rx="2" fill="${body}"/>`;
  if (a.crown) s += `<path d="M21 19l2-8 5 5 4-7 4 7 5-5 2 8z" fill="#f4b740" stroke="#c98a1c" stroke-width="1"/>`;
  return s;
}

export function avatarSvg(a, { round = 14 } = {}) {
  const inner = a.robot ? robot(a) : face(a);
  return `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="64" height="64" rx="${round}" fill="${a.bg || '#3a3550'}"/>${inner}</svg>`;
}

// Avatar for a person (not a bot): first letter on a colour picked from the name.
export function letterAvatar(name, { round = 14 } = {}) {
  const colors = ['#7c6ae6', '#e0794a', '#3fa79a', '#d65a8b', '#5b8ad6', '#c9a227', '#6aa84f', '#b0605c'];
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const c = colors[h % colors.length];
  const letter = String(name || '?').replace(/^@/, '').charAt(0).toUpperCase() || '?';
  return `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="64" height="64" rx="${round}" fill="${c}"/><text x="32" y="43" text-anchor="middle" font-family="system-ui,sans-serif" font-size="30" font-weight="800" fill="#fff">${letter.replace(/[<>&"]/g, '')}</text></svg>`;
}
