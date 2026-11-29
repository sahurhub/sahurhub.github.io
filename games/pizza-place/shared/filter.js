// Pizza Place Simulator - basic chat word filter (shared by browser and server).
// Replaces rude words with stars. Symbols, numbers-for-letters and repeated letters are ignored when
// matching, so "f.u.c.k", "sh1t" and "shiiit" are caught. Mild words like "damn" are allowed.
// SEVERE words are also caught inside longer words; the rest only as whole words (so "grape" is fine).
const SEVERE = ['fuck', 'fuk', 'shit', 'cunt', 'bitch', 'asshole', 'whore', 'slut', 'porn', 'nigga', 'nigger', 'faggot'];
const WHOLE = ['fck', 'sht', 'dick', 'cock', 'pussy', 'arsehole', 'bastard', 'wanker', 'twat', 'prick', 'fag',
  'retard', 'spastic', 'bollocks', 'tits', 'penis', 'vagina', 'sex', 'rape', 'kys', 'btch'];
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };

function normalise(word) {
  let out = '';
  for (const ch of word.toLowerCase()) {
    const c = LEET[ch] || ch;
    if (c >= 'a' && c <= 'z' && out[out.length - 1] !== c) out += c; // drop symbols + repeated letters
  }
  return out;
}
const SEVERE_N = SEVERE.map(normalise);
const WHOLE_N = new Set(WHOLE.map(normalise).concat(SEVERE_N));

export function filterText(text) {
  text = String(text).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 140);
  return text.replace(/[^\s]+/g, (token) => {
    const n = normalise(token);
    if (!n) return token;
    if (WHOLE_N.has(n) || SEVERE_N.some(b => n.includes(b))) return '*'.repeat(Math.min(token.length, 8));
    return token;
  });
}

// Usernames: letters, numbers, underscore, 3-16 characters, and no rude words.
export function nameProblem(name) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9_]{3,16}$/.test(name)) return 'Use 3-16 letters, numbers or _';
  if (filterText(name.replace(/_/g, ' ')) !== name.replace(/_/g, ' ') || filterText(name) !== name) return 'Please pick a different name';
  return null;
}
