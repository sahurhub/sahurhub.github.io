// Gridline Karting - track surfaces and tyre compounds.
// grip: multiplies the tyre's own grip. roll: rolling resistance (fraction of wheel load).
// drag: extra slowing on soft ground (fraction of wheel load). rumble: kerb / gravel shake.
export const SURFACES = {
  asphalt: { grip: 1.00, roll: 0.016, drag: 0.00, rumble: 0, dust: null, wets: true, label: 'Tarmac' },
  resin: { grip: 1.00, roll: 0.012, drag: 0.00, rumble: 0, dust: null, wets: false, label: 'Resin floor' },
  concrete: { grip: 0.86, roll: 0.014, drag: 0.00, rumble: 0, dust: null, wets: true, label: 'Concrete' },
  pitlane: { grip: 0.95, roll: 0.016, drag: 0.00, rumble: 0, dust: null, wets: true, label: 'Pit lane' },
  kerb: { grip: 0.90, roll: 0.020, drag: 0.01, rumble: 1, dust: null, wets: true, label: 'Kerb' },
  grass: { grip: 0.46, roll: 0.060, drag: 0.30, rumble: 0.35, dust: 'grass', wets: true, label: 'Grass' },
  gravel: { grip: 0.42, roll: 0.090, drag: 0.60, rumble: 0.8, dust: 'gravel', wets: false, label: 'Gravel' },
};

// How well each tyre works on each surface, dry and wet (multiplies SURFACES.grip).
// slick = outdoor dry tyre, wet = treaded rain tyre, indoor = hard indoor tyre, allround = hybrid kart's dry tyre.
const DRY = {
  slick: { asphalt: 1.00, resin: 0.80, concrete: 0.92, pitlane: 1, kerb: 1, grass: 1, gravel: 1 },
  wet: { asphalt: 0.80, resin: 0.72, concrete: 0.82, pitlane: 0.85, kerb: 0.9, grass: 1.05, gravel: 1.05 },
  indoor: { asphalt: 0.84, resin: 1.00, concrete: 0.95, pitlane: 0.9, kerb: 0.95, grass: 0.95, gravel: 1 },
  allround: { asphalt: 0.96, resin: 0.95, concrete: 0.95, pitlane: 1, kerb: 1, grass: 1, gravel: 1 },
};
const WET = {
  slick: { asphalt: 0.52, concrete: 0.48, pitlane: 0.52, kerb: 0.40, grass: 0.70 },
  wet: { asphalt: 0.80, concrete: 0.76, pitlane: 0.80, kerb: 0.66, grass: 0.85 },
  indoor: { asphalt: 0.46, concrete: 0.44, pitlane: 0.46, kerb: 0.36, grass: 0.65 },
  allround: { asphalt: 0.58, concrete: 0.55, pitlane: 0.58, kerb: 0.45, grass: 0.72 },
};

export const COMPOUND_NAMES = { slick: 'Slicks', wet: 'Wets', indoor: 'Indoor tyres', allround: 'All-round tyres' };

/** Grip multiplier for a tyre compound on a surface, with wetness 0 (dry) .. 1 (soaked). */
export function compoundGrip(compound, surface, wetness) {
  const s = SURFACES[surface] || SURFACES.asphalt;
  const dry = (DRY[compound] && DRY[compound][surface]) || 1;
  let g = s.grip * dry;
  if (wetness > 0 && s.wets) {
    const wetVal = (WET[compound] && WET[compound][surface]);
    if (wetVal !== undefined) g = g + (s.grip * wetVal - g) * Math.min(1, wetness);
  }
  return g;
}
