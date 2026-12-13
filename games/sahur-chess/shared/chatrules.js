// Chat rules shared by the page and the server (server/chat.js).
export const CHAT_MAX = 140; // characters in one message

// Quick messages in an online game. Anyone playing can send these, guests too: they are fixed words, so there is
// nothing to check. Typing your own words needs a Hub CLP account. The server only gets the number.
export const QUICK = ['Hi!', 'Good luck!', 'Have fun!', 'Thanks!', 'Good game!', 'Well played!', 'Oops!', 'Rematch?'];
