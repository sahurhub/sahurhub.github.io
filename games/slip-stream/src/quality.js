// SLIP STREAM - the graphics quality setting, shared by the wind tunnel and the track: 'auto', 'low', 'medium' or
// 'high', kept in the browser. It only ever changes the picture, never how the car drives or its numbers.
export const QKEY = 'slipstream.quality';

// the quality the computer can probably manage
export function autoQuality() {
  const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 8;
  if (cores >= 8 && mem >= 8) return 'high';
  if (cores >= 4 && mem >= 4) return 'medium';
  return 'low';
}

export const qualityPick = () => localStorage.getItem(QKEY) || 'auto';
export const qualityFor = (pick) => (pick === 'auto' ? autoQuality() : pick);
