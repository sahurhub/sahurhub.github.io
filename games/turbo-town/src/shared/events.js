// TURBO TOWN - admin abuse events (shared by the game and the server).
// An admin starts an event from the Admin panel; everyone online sees a big ADMIN ABUSE
// banner and a countdown, and the event runs for everyone until its time is up.
//   reward events: the server pays more (Coin Rush, XP Boost) or pays straight away (Gift Drop)
//   race events:   change the racing for everyone (never in Time Trials, so records stay fair)
//   Coin Rain:     coins fall in Turbo City; first to drive through one gets it
// The server decides who is an admin, which events run and pays every coin.

export const EVENTS = {
  coinRush: { id: 'coinRush', name: 'Coin Rush', type: 'reward', color: '#ffb02e', desc: 'Every lap and race pays more coins.', values: [2, 3], unit: 'x' },
  xpBoost: { id: 'xpBoost', name: 'XP Boost', type: 'reward', color: '#7b5cff', desc: 'Races give more XP, so you level up faster.', values: [2, 3], unit: 'x' },
  giftDrop: { id: 'giftDrop', name: 'Gift Drop', type: 'gift', color: '#3ddc84', desc: 'Everyone online right now gets coins at once.', values: [100, 250, 500, 1000, 2500], unit: 'coins' },
  coinRain: { id: 'coinRain', name: 'Coin Rain', type: 'city', color: '#ffd23f', desc: 'Coins fall from the sky in Turbo City. Drive through them first!' },
  itemFrenzy: { id: 'itemFrenzy', name: 'Item Frenzy', type: 'race', color: '#ff4f9a', desc: 'Item boxes come back at once and give the best items.' },
  rainbowRush: { id: 'rainbowRush', name: 'Rainbow Rush', type: 'race', color: '#ff6fd0', desc: 'Every racer goes rainbow every 15 seconds.' },
  moonGravity: { id: 'moonGravity', name: 'Moon Gravity', type: 'race', color: '#9fe8ff', desc: 'Karts are floaty and fly much further off jumps.' },
  speedMadness: { id: 'speedMadness', name: 'Speed Madness', type: 'race', color: '#ff4757', desc: 'Everyone is about 30% faster.' },
};
export const EVENT_IDS = Object.keys(EVENTS);
// events that run for a while (Gift Drop happens once, straight away)
export const TIMED_IDS = EVENT_IDS.filter((id) => EVENTS[id].type !== 'gift');
export const EVENT_MINUTES = [5, 10, 15, 30];
export const MAX_MINUTES = 60;
export const MAX_GIFT = 10000;

// numbers the game and the server share
export const EV = {
  speedMul: 1.3,         // Speed Madness: top speed and boost speed
  gravityMul: 0.4,       // Moon Gravity: gravity in the air
  rainbowEvery: 15,      // Rainbow Rush: seconds between rainbows (race clock)
  frenzyRespawn: 0.5,    // Item Frenzy: seconds before a box comes back
  coinValue: 5,          // Coin Rain: a normal coin
  bigCoinValue: 25,      // Coin Rain: a big gold coin (about 1 in 10)
  coinRadius: 2.6,       // Coin Rain: pickup distance (metres)
  coinLife: 40,          // Coin Rain: seconds before an untaken coin goes away
  coinFall: 1.1,         // Coin Rain: seconds a coin takes to fall from the sky
  minTimeRelax: 0.7,     // race events can make races quicker: the server's minimum race
                         // time is multiplied by this when one ran during the race
};

// Item Frenzy odds: lots of rockets, mystery boxes and speed (same for every place)
export const FRENZY_ODDS = { speed: 18, shield: 6, sticky: 8, rocket: 24, trail: 14, spring: 6, freeze: 10, mystery: 22 };
export function rollFrenzyItem(rnd = Math.random) {
  let total = 0;
  for (const id in FRENZY_ODDS) total += FRENZY_ODDS[id];
  let r = rnd() * total;
  for (const id in FRENZY_ODDS) { r -= FRENZY_ODDS[id]; if (r <= 0) return id; }
  return 'rocket';
}

// list: [{ id, value, until, by }] -> { id: event } for the ones still running at `now`
export function activeMap(list, now) {
  const out = {};
  for (const e of list || []) if (e && EVENTS[e.id] && e.until > now) out[e.id] = e;
  return out;
}

// what the running events do to a race: { speed, grav, frenzy, rainbow }
// ctx: { tt (Time Trial: no race events), roam (Turbo City: only Moon Gravity) }
export const NO_MODS = Object.freeze({ speed: 1, grav: 1, frenzy: false, rainbow: false });
export function raceMods(list, now, ctx = {}) {
  if (ctx.tt) return NO_MODS;
  const on = activeMap(list, now);
  if (!on.moonGravity && !on.speedMadness && !on.itemFrenzy && !on.rainbowRush) return NO_MODS;
  return {
    speed: on.speedMadness && !ctx.roam ? EV.speedMul : 1,
    grav: on.moonGravity ? EV.gravityMul : 1,
    frenzy: !!on.itemFrenzy && !ctx.roam,
    rainbow: !!on.rainbowRush && !ctx.roam,
  };
}

// coin and XP multipliers from the running reward events
export function rewardMuls(list, now) {
  const on = activeMap(list, now);
  return { coin: on.coinRush ? on.coinRush.value || 2 : 1, xp: on.xpBoost ? on.xpBoost.value || 2 : 1 };
}

// Adds the event bonus to race rewards (rw from raceRewards). muls: { coin, xp }.
// lapBonus: extra coins already paid for laps during the race (Coin Rush was on then).
// The bonus is one extra line, so the results list adds up to what was really paid.
export function boostRewards(rw, muls, lapBonus = 0) {
  const coinMul = Math.max(1, muls && muls.coin || 1), xpMul = Math.max(1, muls && muls.xp || 1);
  lapBonus = Math.max(0, Math.floor(lapBonus || 0));
  if (coinMul === 1 && xpMul === 1 && !lapBonus) return rw;
  const lines = [...rw.lines];
  // laps already paid while racing (prepaid) got their bonus then (lapBonus); everything
  // else, including a lap that was not paid (lost connection), gets it now
  const extra = Math.round((rw.coins - (rw.prepaid || 0)) * (coinMul - 1)) + lapBonus;
  if (extra > 0) lines.push({ key: 'event', label: coinMul > 1 ? 'Coin Rush x' + coinMul : 'Coin Rush bonus', coins: extra });
  const xp = Math.round(rw.xp * xpMul);
  return { ...rw, lines, coins: rw.coins + Math.max(0, extra), xp, prepaid: (rw.prepaid || 0) + lapBonus, xpBoost: xpMul > 1 ? xpMul : 0 };
}

// "Coin Rush x2" / "Moon Gravity" / "Gift Drop: 500 coins"
export function eventLabel(e) {
  const d = EVENTS[e && e.id];
  if (!d) return 'Event';
  if (d.unit === 'x' && e.value) return d.name + ' x' + e.value;
  if (d.unit === 'coins' && e.value) return d.name + ': ' + Number(e.value).toLocaleString('en-GB') + ' coins';
  return d.name;
}
