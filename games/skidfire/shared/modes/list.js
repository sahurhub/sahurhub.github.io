// SKIDFIRE - the modes in the Play menu, in this order. text: one line for the menu. bots: bots fill the empty places.
export const MODE_LIST = [
  { id: 'ffa', name: 'Free-for-all', text: 'Everybody against everybody. Most kills in 10 minutes wins.', bots: true },
  { id: 'tdm', name: 'Team Deathmatch', text: 'Five against five. First team to 75 kills, or most after 10 minutes.', bots: true, teams: true },
  { id: 'gungame', name: 'Gun Game', text: 'Every kill gives you the next gun. Finish with a knife kill to win.', bots: true },
  { id: 'oneshot', name: 'One Shot', text: 'One bullet, any hit kills, a bullet back for each kill. 3 lives each, six players, last one in wins.', bots: true },
  { id: 'bomb', name: 'Bomb Defusal', text: 'Five against five on Dry Dock. Plant the bomb at A or B, or stop it. Buy weapons with your money. First to 13 rounds.', bots: true, teams: true, map: 'drydock' },
  { id: 'practice', name: 'Practice', text: 'Targets to shoot and things to try. Nobody shoots back.', bots: false, offline: true },
];
export const modeInfo = (id) => MODE_LIST.find((m) => m.id === id) || MODE_LIST[0];
