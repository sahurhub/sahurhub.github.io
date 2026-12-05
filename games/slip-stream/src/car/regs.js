// SLIP STREAM - car regulations and fixed geometry: 2026 rules, the F226 car (Sketchfab "Formula F226" by
// CarlosCG31, CC BY; measured in blender/f226.blend by tools/blender/build_f226.py).
// Plain JavaScript (no three.js) so the server can use it too.
//
// Two frames:
// - Ground frame (three.js car frame): +X forward, +Y up, +Z right (left = -Z). Ground at y = 0, rear axle x = 0.
//   The wheels live here.
// - Drawing frame ("sprung frame"): the frame the player draws in. Same x; y measured up from the reference plane,
//   which is the flat underside of the floor (the plank); z = half-width. The ride heights place it above the
//   ground: the floor is rideR above the ground at the rear axle and rideF at the front axle (frame() in spec.js).
// The Blender parts were modelled with the floor at REF_RIDE, so Blender z = drawing y + REF_RIDE.
export const WHEELBASE = 3.385;
export const TYRE_R = 0.36;
export const TYRE_W_F = 0.28;    // tread width (2026: 25 mm narrower than 2025), used by the physics
export const TYRE_W_R = 0.375;   // (2026: 30 mm narrower)
export const WHEEL_W_F = 0.40;   // outer width of the wheel as modelled (bulging sidewall, wheel cover): rules, drawing
export const WHEEL_W_R = 0.43;
export const WHEEL_Y_F = 0.724;  // distance of the wheel centre from the car's centre line
export const WHEEL_Y_R = 0.71;
export const REF_RIDE = 0.035;

// 2026 regulations (game version). Heights are measured from the reference plane (the floor), like real
// single-seater rules, so ride height and rake do not change them.
export const REGS = {
  minX: -0.80, maxX: 4.75, maxLength: 5.55,
  maxWidth: 1.90,
  maxHeight: 0.97,
  minRideHeight: 0.02,
  minWeight: 768,
  wheelGap: 0.03,        // body, sidepods, floor and wings must stay this far from the wheels
  fwSpan: 1.80,          // front wing tip to tip (endplates included)
  rwSpan: 1.15,
  fwEls: [2, 4],         // number of front wing elements allowed
  rwEls: [2, 3],
};

// Fixed bits of the wings: endplate thickness, the front wing pylons (two, from the main element up to the nose)
// and the rear wing pylon (one, from the main element down to the gearbox).
export const WING = { plateT: 0.012, fwPylonZ: 0.11, rwPylonX: 0.12, beamSpan: 0.70 };

// Gearbox and rear crash structure side outline [x, bottom, top] (drawing frame), from the F226; the rear wing
// pylon lands on its top
export const REAR_STRUCTURE = [[0.42, 0.012, 0.39], [0.0, 0.06, 0.40], [-0.40, 0.156, 0.40], [-0.60, 0.259, 0.372],
  [-0.66, 0.262, 0.37]];
export const REAR_STRUCTURE_TOP = 0.40;
export const REAR_STRUCTURE_END = -0.66;

// Cockpit opening (plan outline) and the driver. The body is cut open here (body.js); the driver must fit:
// the body top between topMin and topMax and the body at least as wide as the opening.
export const COCKPIT = {
  xs: [1.62, 1.75, 1.95, 2.15, 2.30, 2.42],
  hw: [0.25, 0.27, 0.27, 0.25, 0.21, 0.15],
  floor: 0.36, topMin: 0.62, topMax: 0.80,
};
export const DRIVER = { helmet: [1.84, 0.775], helmetR: [0.15, 0.13, 0.125], wheel: [2.28, 0.58] };
// Roll hoop: inside the airbox; the drawn body must reach `top` between x0 and x1. The airbox intake sits at intakeX.
export const ROLLHOOP = { x0: 1.38, x1: 1.48, top: 0.93, intakeX: 1.477 };
// Halo (F226): back legs on the cockpit sides, front pillar foot on the nose, side outline (drawing frame)
export const HALO = { foot: [2.72, 0.643], back: [1.82, 0.69], top: 0.863,
  side: [[1.80, 0.70], [1.85, 0.715], [1.90, 0.785], [2.00, 0.808], [2.10, 0.824], [2.20, 0.851], [2.30, 0.863],
    [2.40, 0.836], [2.45, 0.81], [2.55, 0.73], [2.65, 0.664], [2.72, 0.643]] };
// Front suspension mounts: the nose must cover these (x, half-width, lowest and highest point, drawing frame)
export const SUSP_F = { xs: [3.10, 3.50], hw: 0.15, low: 0.29, high: 0.45 };
// Mirrors (F226): fixed heads, stalks made to reach the body or sidepods
export const MIRROR = { x: 2.15, y: 0.585, z: 0.52 };

// Slider ranges [min, max, step] for the settings that are not drawn (the garage and sanitize() both use these)
export const RANGES = {
  round: [2.0, 5.0, 0.1],
  rideF: [0.020, 0.080, 0.001], rideR: [0.020, 0.120, 0.001],
  ballastX: [0.30, 3.10, 0.01],
};
// Where drawing points may go (the regulations box shows red long before these)
export const DRAW_LIMITS = { x0: -1.2, x1: 5.0, yMax: 1.2, wMin: 0.02, wMax: 1.1, gap: 0.04 };
