// Position keys used by the openings book (same code in the browser, the server and the build script).
// A position is identified by the first four FEN fields (pieces, side to move, castling, en passant).

export function epdOf(fen) {
  return fen.split(' ').slice(0, 4).join(' ');
}

// FNV-1a 32-bit hash of the EPD, written in base 36 (short keys keep the data file small).
export function posKey(fen) {
  const epd = epdOf(fen);
  let h = 0x811c9dc5;
  for (let i = 0; i < epd.length; i++) {
    h ^= epd.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
