// SKIDFIRE - every move of the knife hand, as a list of moments. Only for show: none of this touches aim or rules.
// The pull-outs and the two ways of looking at the knife follow a video the user chose, worked out by eye and by hand on our own hand and knife.
//
// One moment: t     seconds (of the video the move was measured in; "from" is where the move starts)
//             r     where the middle of the ring is on the screen: [across 0-1, down 0-1, metres away], for a 16:9 picture
//             tip   where the tip of the blade is: [across, down, -1 = further away than the ring, 1 = nearer]. Or b: [x, y, z], the direction itself
//             on    what holds the knife: g = the fist, i = the ring is on the first finger, t = on the thumb
//             x     which way the flat side on the knuckle side looks (right, up, towards you)
//             f, n  i and t only: which way the hand points (wrist to knuckles) and which way the palm looks
//             h     how the fingers are held
//             spin  the knife turns this many times on the way here
//             low   1 = the other hand is out of the picture
import * as THREE from 'three';
import { FINGERS, along, rad } from './hand.js';

const TAN = Math.tan(28 * Math.PI / 180), WIDE = 16 / 9, REACH = 0.13;         // the hand camera sees 56 degrees; ring to tip in the video
const vec = (a) => new THREE.Vector3(...a);
const place = ([u, v, d]) => new THREE.Vector3((u - 0.5) * 2 * TAN * WIDE * d, (0.5 - v) * 2 * TAN * d, -d);

// Thumb [across, towards first finger, middle, end], four fingers [knuckle, middle joint], spread. See hand.js.
export const HOLDS = {
  fist: [52, 34, 30, 34, 62, 82, 70, 86, 73, 88, 74, 84, 0.05],
  loop: [46, 22, 26, 30, 34, 78, 68, 86, 73, 88, 74, 84, 0.10],
  peel: [40, 8, 8, 14, 8, 30, 34, 60, 68, 84, 74, 84, 0.25],
  lift: [44, 10, 10, 18, 22, 52, 62, 80, 72, 86, 74, 84, 0.15],
  wide: [46, -28, 0, 6, -2, 4, -6, 4, -11, 5, -14, 8, 0.95],
  flat: [70, 8, 10, 16, 4, 8, 4, 8, 4, 10, 6, 14, 1.0],
  shut1: [72, 12, 12, 18, 4, 10, 6, 16, 16, 34, 58, 72, 0.8],
  shut2: [62, 20, 18, 24, 16, 30, 44, 62, 68, 82, 74, 84, 0.4],
  palm: [6, -14, -6, -14, 44, 44, 30, 62, 34, 62, 38, 58, 0.55],
  fan: [8, -8, 0, -6, 40, 40, 12, 22, 10, 18, 8, 16, 0.95],
  flip: [40, 26, 34, 40, 36, 34, 16, 24, 12, 22, 8, 20, 0.9],
  point: [8, -12, -8, -14, 50, 8, 74, 60, 80, 62, 80, 58, 0.15],
  catch: [26, 10, 12, 16, 60, 40, 74, 74, 78, 78, 78, 74, 0.1],
  part: [30, 4, 0, 2, 44, 44, 14, 44, 16, 50, 28, 56, 0.5],
  over: [20, -2, 2, 6, 40, 66, 66, 84, 72, 88, 74, 84, 0.10],
  pinch: [40, 10, 6, 10, 46, 72, 62, 80, 70, 84, 72, 82, 0.12],
  slip: [18, 12, 0, 0, 30, 20, 34, 30, 34, 34, 30, 30, 0.3],
  slap: [6, -8, -4, -10, 40, 14, 42, 40, 46, 44, 46, 40, 0.3],
  grab: [8, -10, -6, -12, 58, 40, 72, 60, 78, 64, 78, 60, 0.12],
  press: [52, 26, 18, 18, 58, 64, 72, 82, 76, 84, 76, 82, 0.05],
  rest: [34, 14, 14, 18, 22, 26, 18, 28, 20, 30, 24, 30, 0.6],
};

// how the handle lies in the closed fist: where the ring is (from the wrist), where the blade points, where the edge looks
const GRIP = { at: vec([-0.053, -0.030, -0.095]), b: vec([-0.80, -0.10, -0.58]), x: vec([0, 1, 0]) };

const HOLD = { r: [0.661, 0.765, 0.300], tip: [0.496, 0.619, -1], x: [0.30, 0.45, 0.85], on: 'g', h: 'fist' };
const DOWN = { r: [0.690, 1.22, 0.300], on: 'g', h: 'fist', x: [0.30, 0.45, 0.85] };
const PALM = { r: [0.764, 0.571, 0.300], tip: [0.779, 0.302, 0], on: 'i', h: 'palm', f: [-0.46, 0.87, -0.10], n: [-0.05, 0.10, 1], low: 1 };
const FLIP = { r: [0.686, 0.550, 0.300], tip: [0.860, 0.430, -1], on: 'i', h: 'flip', f: [-0.62, 0.72, -0.25], n: [-0.10, 0.22, 0.97], low: 1 };
const SPIN = { r: [0.632, 0.610, 0.300], on: 'i', h: 'point', f: [-0.86, 0.32, -0.40], n: [-0.42, -0.06, 0.90], x: [0.89, 0.12, -0.44], low: 1 };

const LIST = {
  hold: { from: 0, keys: [{ t: 0, ...HOLD }] },

  // ---------------------------------------------------------------- pull-outs
  // 1:47. The knife turns round the thumb while the hand comes up, the palm turns to you, the fingers close one after the other
  out1: { from: 107.22, keys: [
    { t: 107.22, r: [0.560, 1.18, 0.30], b: [0, -1, 0.1], on: 't', h: 'wide', f: [0.80, 0.50, -0.33], n: [-0.62, 0.52, -0.58], low: 1 },
    { t: 107.350, r: [0.555, 0.935, 0.30], b: [0.10, -0.99, 0.05], on: 't', h: 'wide', f: [0.80, 0.50, -0.33], n: [-0.62, 0.52, -0.58], low: 1 },
    { t: 107.383, r: [0.585, 0.880, 0.30], b: [0.93, -0.28, 0.1], on: 't', h: 'wide', f: [0.80, 0.50, -0.33], n: [-0.62, 0.52, -0.58], low: 1 },
    { t: 107.417, r: [0.602, 0.840, 0.30], b: [0.72, 0.66, -0.1], on: 't', h: 'wide', f: [0.80, 0.50, -0.33], n: [-0.62, 0.52, -0.58], low: 1 },
    { t: 107.450, r: [0.617, 0.790, 0.30], tip: [0.697, 0.450, -1], on: 't', h: 'wide', f: [0.80, 0.50, -0.33], n: [-0.62, 0.52, -0.58], low: 1 },
    { t: 107.483, r: [0.636, 0.800, 0.30], tip: [0.660, 0.410, -1], on: 't', h: 'wide', f: [0.80, 0.50, -0.33], n: [-0.62, 0.52, -0.58], low: 1 },
    { t: 107.517, r: [0.655, 0.775, 0.30], tip: [0.505, 0.573, -1], on: 't', h: 'wide', f: [0.80, 0.50, -0.33], n: [-0.62, 0.52, -0.58], low: 1 },
    { t: 107.550, r: [0.674, 0.705, 0.30], tip: [0.506, 0.905, 1], on: 't', h: 'wide', f: [0.72, 0.60, -0.34], n: [-0.74, 0.56, -0.30], low: 1 },
    { t: 107.600, r: [0.710, 0.717, 0.30], tip: [0.590, 0.960, -1], x: [0.84, -0.52, -0.10], on: 't', h: 'wide', f: [0.34, 0.90, -0.26], n: [-0.92, 0.36, 0.08], low: 1 },
    { t: 107.650, r: [0.748, 0.715, 0.29], tip: [0.636, 0.737, -1], x: [0.15, -0.70, -0.68], on: 't', h: 'flat', f: [0.02, 0.84, -0.54], n: [-0.30, 0.50, 0.80], low: 1 },
    { t: 107.700, r: [0.790, 0.715, 0.29], tip: [0.784, 0.440, -1], on: 't', h: 'flat', f: [-0.08, 0.97, -0.22], n: [-0.02, 0.22, 0.97], low: 1 },
    { t: 107.733, r: [0.812, 0.735, 0.29], tip: [0.887, 0.385, 0], on: 't', h: 'flat', f: [-0.17, 0.97, -0.15], n: [0.04, 0.16, 0.98], low: 1 },
    { t: 107.767, r: [0.812, 0.755, 0.29], tip: [0.985, 0.640, 0], on: 't', h: 'flat', f: [-0.22, 0.96, -0.15], n: [0.00, 0.16, 0.98], low: 1 },
    { t: 107.788, r: [0.806, 0.760, 0.28], b: [1.0, -0.02, 0.06], on: 't', h: 'shut1', f: [-0.26, 0.95, -0.15], n: [-0.10, 0.14, 0.98], low: 1 },
    { t: 107.820, r: [0.740, 0.755, 0.29], tip: [0.930, 0.760, 1], on: 't', h: 'shut2', f: [-0.30, 0.92, -0.24], n: [-0.55, 0.10, 0.83], low: 0.8 },
    { t: 107.848, r: [0.735, 0.765, 0.29], tip: [0.690, 0.900, 1], on: 'g', h: 'peel', x: [0.95, 0.10, 0.15], low: 0.5 },
    { t: 107.872, r: [0.700, 0.825, 0.29], tip: [0.589, 0.725, 1], on: 'g', h: 'peel', x: [0.85, 0.30, 0.30], low: 0.3 },
    { t: 107.905, r: [0.668, 0.795, 0.30], tip: [0.452, 0.707, 0], on: 'g', h: 'lift', x: [0.40, 0.45, 0.80], low: 0.15 },
    { t: 107.935, r: [0.656, 0.800, 0.30], tip: [0.466, 0.726, -1], on: 'g', h: 'loop', x: [0.32, 0.50, 0.82], low: 0.05 },
    { t: 108.000, r: [0.651, 0.795, 0.30], tip: [0.483, 0.688, -1], on: 'g', h: 'fist', x: [0.30, 0.48, 0.84] },
    { t: 108.160, ...HOLD },
  ] },
  // 1:55. The fist comes up with the blade to the left, tips it up until it nearly stands, and snaps it down
  out2: { from: 115.84, keys: [
    { t: 115.84, r: [0.600, 1.16, 0.30], b: [-0.80, -0.55, 0.10], on: 'g', h: 'fist', x: [0.25, 0.45, 0.85], low: 1 },
    { t: 115.95, r: [0.610, 0.890, 0.30], tip: [0.480, 0.985, 0], on: 'g', h: 'fist', x: [0.20, 0.45, 0.87], low: 1 },
    { t: 116.00, r: [0.610, 0.750, 0.29], tip: [0.440, 0.715, 0], on: 'g', h: 'fist', x: [0.18, 0.42, 0.89], low: 1 },
    { t: 116.05, r: [0.636, 0.660, 0.28], tip: [0.460, 0.545, 0], on: 'g', h: 'fist', x: [0.15, 0.30, 0.94], low: 1 },
    { t: 116.10, r: [0.648, 0.606, 0.27], tip: [0.468, 0.440, 0], on: 'g', h: 'loop', x: [0.14, 0.18, 0.97], low: 1 },
    { t: 116.17, r: [0.677, 0.565, 0.26], tip: [0.500, 0.355, 0], on: 'g', h: 'over', x: [0.10, 0.05, 0.99], low: 1 },
    { t: 116.25, r: [0.728, 0.584, 0.26], tip: [0.622, 0.280, 0], on: 'g', h: 'over', x: [0.00, -0.05, 0.99], low: 1 },
    { t: 116.285, r: [0.736, 0.614, 0.26], tip: [0.640, 0.345, 0], on: 'g', h: 'loop', x: [0.02, 0.00, 0.99], low: 1 },
    { t: 116.35, r: [0.689, 0.683, 0.28], tip: [0.543, 0.520, 0], on: 'g', h: 'fist', x: [0.16, 0.22, 0.95], low: 1 },
    { t: 116.385, r: [0.666, 0.712, 0.29], tip: [0.478, 0.683, 0], on: 'g', h: 'fist', x: [0.25, 0.36, 0.90], low: 0.9 },
    { t: 116.435, r: [0.640, 0.765, 0.30], tip: [0.466, 0.712, -1], on: 'g', h: 'fist', x: [0.28, 0.45, 0.86], low: 0.7 },
    { t: 116.50, r: [0.650, 0.800, 0.30], tip: [0.494, 0.668, -1], on: 'g', h: 'fist', x: [0.30, 0.45, 0.85], low: 0.4 },
    { t: 116.68, ...HOLD },
  ] },

  // ---------------------------------------------------------------- looking at it
  // 1:49. Palm up with the first finger through the ring, a flip to show the other side, and back
  look1: { from: 109.10, keys: [
    { t: 109.10, ...HOLD },
    { t: 109.20, r: [0.660, 0.760, 0.30], tip: [0.500, 0.610, -1], on: 'g', h: 'loop', x: [0.25, 0.42, 0.87], low: 0.4 },
    { t: 109.30, r: [0.672, 0.724, 0.30], tip: [0.526, 0.560, -1], on: 'g', h: 'lift', x: [0.50, 0.30, 0.80], low: 1 },
    { t: 109.40, r: [0.672, 0.670, 0.30], tip: [0.573, 0.360, -1], x: [0.80, 0.55, 0.12], on: 'i', h: 'pinch', f: [-0.52, 0.74, -0.42], n: [-0.80, -0.58, 0.00], low: 1 },
    { t: 109.50, r: [0.704, 0.600, 0.30], tip: [0.672, 0.320, -1], on: 'i', h: 'pinch', f: [-0.40, 0.82, -0.40], n: [-0.90, -0.30, 0.25], low: 1 },
    { t: 109.60, r: [0.728, 0.572, 0.30], tip: [0.738, 0.295, 0], on: 'i', h: 'part', f: [-0.34, 0.90, -0.24], n: [-0.70, -0.08, 0.70], low: 1 },
    { t: 109.70, r: [0.747, 0.562, 0.30], tip: [0.770, 0.295, 0], on: 'i', h: 'part', f: [-0.38, 0.91, -0.12], n: [-0.30, 0.05, 0.95], low: 1 },
    { t: 109.82, ...PALM, r: [0.760, 0.566, 0.30] },
    { t: 110.45, ...PALM, r: [0.762, 0.574, 0.30], tip: [0.772, 0.305, 0] },
    { t: 111.08, ...PALM },
    { t: 111.19, r: [0.736, 0.615, 0.30], tip: [0.742, 0.440, -1], on: 'i', h: 'fan', f: [-0.48, 0.84, -0.25], n: [-0.05, 0.28, 0.95], low: 1 },
    { t: 111.28, r: [0.700, 0.690, 0.30], b: [0.29, 0.02, -0.95], on: 'i', h: 'fan', f: [-0.74, 0.52, -0.42], n: [-0.12, 0.52, 0.84], low: 1 },
    { t: 111.36, r: [0.690, 0.700, 0.30], b: [0.53, -0.24, -0.81], on: 'i', h: 'flip', f: [-0.76, 0.50, -0.42], n: [-0.14, 0.52, 0.84], low: 1 },
    { t: 111.44, r: [0.680, 0.690, 0.30], b: [0.66, -0.24, -0.71], on: 'i', h: 'flip', f: [-0.74, 0.54, -0.40], n: [-0.14, 0.48, 0.86], low: 1 },
    { t: 111.53, r: [0.672, 0.650, 0.30], tip: [0.816, 0.595, -1], on: 'i', h: 'flip', f: [-0.68, 0.64, -0.34], n: [-0.12, 0.34, 0.93], low: 1 },
    { t: 111.70, ...FLIP, r: [0.684, 0.560, 0.30] },
    { t: 112.60, ...FLIP, r: [0.688, 0.556, 0.30], tip: [0.860, 0.438, -1] },
    { t: 113.60, ...FLIP },
    { t: 113.75, r: [0.720, 0.572, 0.30], tip: [0.870, 0.496, -1], x: [0.25, -0.80, -0.55], on: 'i', h: 'flip', f: [-0.52, 0.80, -0.28], n: [0.02, 0.28, 0.95], low: 1 },
    { t: 113.85, r: [0.747, 0.595, 0.30], tip: [0.827, 0.410, -1], x: [0.50, -0.60, -0.62], on: 'i', h: 'part', f: [-0.44, 0.88, -0.16], n: [0.00, 0.18, 0.98], low: 1 },
    { t: 113.97, ...PALM },
    { t: 114.64, ...PALM, r: [0.762, 0.574, 0.30] },
    { t: 114.71, r: [0.747, 0.575, 0.30], tip: [0.770, 0.300, 0], on: 'i', h: 'palm', f: [-0.38, 0.91, -0.12], n: [-0.34, 0.05, 0.94], low: 1 },
    { t: 114.76, r: [0.728, 0.585, 0.30], tip: [0.750, 0.300, 0], on: 'i', h: 'part', f: [-0.34, 0.90, -0.24], n: [-0.72, -0.08, 0.68], low: 1 },
    { t: 114.80, r: [0.704, 0.620, 0.30], tip: [0.690, 0.325, -1], on: 'i', h: 'pinch', f: [-0.40, 0.82, -0.40], n: [-0.90, -0.30, 0.25], low: 1 },
    { t: 114.86, r: [0.676, 0.680, 0.30], tip: [0.600, 0.370, -1], x: [0.80, 0.55, 0.12], on: 'i', h: 'pinch', f: [-0.52, 0.74, -0.42], n: [-0.80, -0.58, 0.00], low: 0.9 },
    { t: 114.91, r: [0.668, 0.725, 0.30], tip: [0.545, 0.500, -1], on: 'g', h: 'lift', x: [0.55, 0.30, 0.78], low: 0.5 },
    { t: 114.97, r: [0.660, 0.755, 0.30], tip: [0.500, 0.600, -1], on: 'g', h: 'loop', x: [0.32, 0.42, 0.85], low: 0.2 },
    { t: 115.12, ...HOLD },
  ] },
  // 1:57. A very fast spin on the first finger, then the hand closes on it
  look2: { from: 117.10, keys: [
    { t: 117.10, ...HOLD },
    { t: 117.20, r: [0.660, 0.640, 0.30], tip: [0.533, 0.480, -1], on: 'g', h: 'loop', x: [0.30, 0.40, 0.86], low: 0.8 },
    { t: 117.29, r: [0.705, 0.510, 0.30], tip: [0.640, 0.260, -1], x: [0.80, 0.50, 0.20], on: 'i', h: 'pinch', f: [-0.55, 0.72, -0.42], n: [-0.76, -0.62, 0.02], low: 1 },
    { t: 117.37, r: [0.700, 0.560, 0.30], tip: [0.655, 0.270, -1], on: 'i', h: 'pinch', f: [-0.66, 0.55, -0.50], n: [-0.70, -0.56, 0.40], low: 1 },
    { t: 117.44, r: [0.670, 0.670, 0.30], b: [-0.08, 0.40, -0.91], on: 'i', h: 'slip', f: [-0.86, 0.24, -0.44], n: [-0.42, -0.40, 0.80], low: 1 },
    { t: 117.51, r: [0.648, 0.740, 0.30], b: [-0.06, 0.02, -1.00], on: 'i', h: 'slip', f: [-0.92, 0.10, -0.38], n: [-0.34, -0.22, 0.90], low: 1 },
    { t: 117.60, r: [0.614, 0.745, 0.30], b: [-0.20, -0.16, -0.96], on: 'i', h: 'slap', f: [-0.90, 0.20, -0.38], n: [-0.38, -0.06, 0.90], low: 1 },
    { t: 117.67, r: [0.606, 0.690, 0.30], b: [-0.48, 0.42, -0.77], on: 'i', h: 'point', f: [-0.87, 0.30, -0.40], n: [-0.42, -0.06, 0.90], x: [0.89, 0.12, -0.44], low: 1 },
    { t: 117.735, ...SPIN, r: [0.610, 0.640, 0.30], b: [-0.02, 1.00, -0.10] },
    { t: 118.007, ...SPIN, r: [0.628, 0.612, 0.30], spin: 1 },
    { t: 121.86, ...SPIN, spin: 17.82 },
    { t: 121.905, r: [0.641, 0.625, 0.30], tip: [0.561, 0.372, -1], on: 'i', h: 'grab', f: [-0.84, 0.36, -0.42], n: [-0.46, -0.10, 0.88], low: 1 },
    { t: 121.95, r: [0.667, 0.614, 0.29], b: [0.05, 1.00, -0.02], on: 'i', h: 'press', f: [-0.76, 0.36, -0.55], n: [-0.55, -0.22, 0.80], low: 1 },
    { t: 122.03, r: [0.685, 0.636, 0.29], b: [0.14, 0.99, 0.02], on: 'i', h: 'press', f: [-0.74, 0.36, -0.57], n: [-0.55, -0.22, 0.80], low: 1 },
    { t: 122.10, r: [0.705, 0.650, 0.29], tip: [0.810, 0.330, 0], on: 'i', h: 'press', f: [-0.70, 0.40, -0.58], n: [-0.52, -0.26, 0.80], low: 1 },
    { t: 122.15, r: [0.685, 0.655, 0.29], tip: [0.734, 0.350, 0], on: 'i', h: 'press', f: [-0.72, 0.38, -0.58], n: [-0.56, -0.28, 0.78], low: 0.9 },
    { t: 122.185, r: [0.679, 0.700, 0.29], tip: [0.680, 0.370, -1], on: 'i', h: 'press', f: [-0.64, 0.50, -0.58], n: [-0.72, -0.50, 0.46], low: 0.8 },
    { t: 122.23, r: [0.680, 0.700, 0.30], tip: [0.580, 0.470, -1], x: [0.70, 0.69, 0.09], on: 'i', h: 'pinch', f: [-0.58, 0.64, -0.50], n: [-0.75, -0.64, 0.06], low: 0.6 },
    { t: 122.28, r: [0.685, 0.720, 0.30], tip: [0.534, 0.520, -1], x: [0.60, 0.72, 0.34], on: 'i', h: 'pinch', f: [-0.60, 0.62, -0.50], n: [-0.56, -0.82, -0.16], low: 0.4 },
    { t: 122.35, r: [0.667, 0.734, 0.30], tip: [0.498, 0.655, -1], on: 'g', h: 'lift', x: [0.36, 0.50, 0.78], low: 0.15 },
    { t: 122.45, r: [0.657, 0.768, 0.30], tip: [0.490, 0.632, -1], on: 'g', h: 'fist', x: [0.30, 0.46, 0.84] },
    { t: 122.58, ...HOLD },
  ] },

  // ---------------------------------------------------------------- swings
  slash0: { from: 0, keys: [                                                  // from the right to the left
    { t: 0, ...HOLD },
    { t: 0.022, r: [0.905, 0.480, 0.34], b: [0.86, 0.25, -0.45], on: 'g', h: 'fist', x: [0.10, -0.92, -0.30], low: 0.5 },
    { t: 0.070, r: [0.630, 0.610, 0.42], b: [0.40, 0.55, -0.73], on: 'g', h: 'fist', x: [0.10, -0.75, -0.55], low: 1 },
    { t: 0.110, r: [0.490, 0.660, 0.42], b: [0.34, 0.58, -0.74], on: 'g', h: 'fist', x: [0.10, -0.75, -0.55], low: 1 },
    { t: 0.150, r: [0.320, 0.750, 0.40], b: [0.30, 0.66, -0.69], on: 'g', h: 'fist', x: [0.05, -0.70, -0.60], low: 1 },
    { t: 0.215, r: [0.080, 1.150, 0.38], b: [0.28, 0.72, -0.63], on: 'g', h: 'fist', x: [0.05, -0.65, -0.65], low: 1 },
    { t: 0.300, r: [0.580, 1.350, 0.34], b: [-0.90, 0.10, -0.30], on: 'g', h: 'fist', x: [0.30, 0.45, 0.85], low: 1 },
    { t: 0.480, r: [0.625, 0.900, 0.31], b: [-0.93, 0.08, -0.30], on: 'g', h: 'fist', x: [0.30, 0.48, 0.84], low: 0.7 },
    { t: 0.800, ...HOLD },
  ] },
  slash1: { from: 0, keys: [                                                  // and back
    { t: 0, ...HOLD },
    { t: 0.028, r: [0.270, 0.720, 0.34], b: [-0.84, 0.38, -0.36], on: 'g', h: 'fist', x: [0.22, 0.50, 0.84], low: 0.5 },
    { t: 0.080, r: [0.480, 0.620, 0.40], b: [-0.76, 0.34, -0.55], on: 'g', h: 'fist', x: [0.25, 0.50, 0.83], low: 1 },
    { t: 0.135, r: [0.720, 0.670, 0.40], b: [-0.74, 0.38, -0.55], on: 'g', h: 'fist', x: [0.28, 0.50, 0.82], low: 1 },
    { t: 0.205, r: [1.060, 0.880, 0.38], b: [-0.66, 0.44, -0.60], on: 'g', h: 'fist', x: [0.35, 0.50, 0.79], low: 1 },
    { t: 0.290, r: [0.860, 1.300, 0.34], b: [-0.90, 0.10, -0.30], on: 'g', h: 'fist', x: [0.30, 0.45, 0.85], low: 1 },
    { t: 0.480, r: [0.640, 0.900, 0.31], b: [-0.93, 0.08, -0.30], on: 'g', h: 'fist', x: [0.30, 0.48, 0.84], low: 0.7 },
    { t: 0.780, ...HOLD },
  ] },
  stab: { from: 0, keys: [
    { t: 0, ...HOLD },
    { t: 0.045, r: [0.500, 0.700, 0.40], b: [0.66, 0.36, -0.66], on: 'g', h: 'fist', x: [0.05, -0.84, -0.40], low: 0.7 },
    { t: 0.105, r: [0.365, 0.590, 0.44], b: [0.52, 0.46, -0.72], on: 'g', h: 'fist', x: [0.00, -0.80, -0.50], low: 1 },
    { t: 0.160, r: [0.360, 0.605, 0.45], b: [0.50, 0.44, -0.74], on: 'g', h: 'fist', x: [0.00, -0.80, -0.50], low: 1 },
    { t: 0.270, r: [0.352, 0.610, 0.45], b: [0.49, 0.46, -0.74], on: 'g', h: 'fist', x: [0.00, -0.80, -0.50], low: 1 },
    { t: 0.320, r: [0.330, 0.690, 0.43], b: [0.46, 0.56, -0.69], on: 'g', h: 'fist', x: [0.00, -0.75, -0.55], low: 1 },
    { t: 0.400, r: [0.240, 1.150, 0.38], b: [0.40, 0.70, -0.59], on: 'g', h: 'fist', x: [0.00, -0.70, -0.60], low: 1 },
    { t: 0.540, r: [0.580, 1.350, 0.34], b: [-0.90, 0.10, -0.30], on: 'g', h: 'fist', x: [0.30, 0.45, 0.85], low: 1 },
    { t: 0.720, r: [0.625, 0.900, 0.31], b: [-0.93, 0.08, -0.30], on: 'g', h: 'fist', x: [0.30, 0.48, 0.84], low: 0.7 },
    { t: 1.000, ...HOLD },
  ] },
};

// ---------------------------------------------------------------- from moments to numbers
// One state is a row: wrist 0-2, turn of the hand 3-6, fingers 7-19, turn of the knife in the hand 20-23, what holds it g i t 24-26, other hand down 27
export const ROW = 28;
const F0 = 7, K0 = 20, W0 = 24;
const M = new THREE.Matrix4(), P = new THREE.Vector3(), D = new THREE.Vector3(), AX = new THREE.Vector3(1, 0, 0);

// a turn from the direction something points in (-Z) and the direction its X or Y side roughly looks in
function turnFrom(fwd, hint, side) {
  const z = fwd.clone().normalize().negate(), a = hint.clone().addScaledVector(z, -hint.dot(z)).normalize();
  const x = side === 'x' ? a : new THREE.Vector3().crossVectors(a, z), y = side === 'x' ? new THREE.Vector3().crossVectors(z, a) : a;
  return new THREE.Quaternion().setFromRotationMatrix(M.makeBasis(x, y, z));
}
const GQ = turnFrom(GRIP.b, GRIP.x, 'x');                                                   // the knife in the closed fist

// where the blade points when its tip is seen at a certain place on the screen
function towards(r, tip) {
  const R = place(r), T = place([tip[0], tip[1], 1]).normalize(), k = R.dot(T), h = k * k - R.lengthSq() + REACH * REACH;
  return T.multiplyScalar(k + (h > 0 ? -tip[2] * Math.sqrt(h) : 0)).sub(R).normalize();
}

// the middle of the ring in the space of the hand, for a row
export function ringAt(s, out) {
  const f = s.slice(F0, F0 + FINGERS); out.set(0, 0, 0);
  if (s[W0] > 0) out.addScaledVector(GRIP.at, s[W0]);
  if (s[W0 + 1] > 0) { along(1, 1.45, f, P, D); out.addScaledVector(P, s[W0 + 1]); }
  if (s[W0 + 2] > 0) { along(0, 1.75, f, P, D); out.addScaledVector(P, s[W0 + 2]); }
  return out;
}

function compile(move) {
  const rows = [], times = [], spins = [];
  move.keys.forEach((k, i) => {
    const s = new Float64Array(ROW), fingers = rad(HOLDS[k.h]), r = place(k.r); let hand, knife;
    s.set(fingers, F0); s[W0 + 'git'.indexOf(k.on)] = 1; s[27] = k.low || 0;
    const b = k.b ? vec(k.b) : k.tip ? towards(k.r, k.tip) : null;
    if (k.on === 'g') {                                                                    // the fist goes where the knife goes
      hand = turnFrom(b || towards(HOLD.r, HOLD.tip), vec(k.x), 'x').multiply(GQ.clone().invert()); knife = GQ.clone();
    } else {                                                                               // the ring sits on a finger
      hand = turnFrom(vec(k.f), vec(k.n).negate(), 'y');
      if (k.spin) knife = new THREE.Quaternion().fromArray(rows[i - 1], K0).multiply(new THREE.Quaternion().setFromAxisAngle(AX, (k.spin % 1) * Math.PI * 2));
      else { along(k.on === 'i' ? 1 : 0, 1.6, fingers, P, D); knife = hand.clone().invert().multiply(turnFrom(b, k.x ? vec(k.x) : D.clone().negate().applyQuaternion(hand), 'x')); }
    }
    r.sub(ringAt(s, new THREE.Vector3()).applyQuaternion(hand));
    s.set([r.x, r.y, r.z], 0); s.set(hand.toArray(), 3); s.set(knife.toArray(), K0);
    if (i) for (const o of [3, K0]) { let d = 0; for (let n = 0; n < 4; n++) d += s[o + n] * rows[i - 1][o + n]; if (d < 0) for (let n = 0; n < 4; n++) s[o + n] *= -1; }      // the short way round
    rows.push(s); times.push(k.t - move.from); spins.push(k.spin || 0);
  });
  // how fast every number changes at each moment, so that it glides through without stopping and never shoots past
  const fast = rows.map((s, i) => { const o = new Float64Array(ROW); if (i && i < rows.length - 1) for (let n = 0; n < ROW; n++) { const h0 = times[i] - times[i - 1], h1 = times[i + 1] - times[i], a = (s[n] - rows[i - 1][n]) / h0, b = (rows[i + 1][n] - s[n]) / h1; if (a * b > 0) { const w1 = 2 * h1 + h0, w2 = h1 + 2 * h0; o[n] = (w1 + w2) / (w1 / a + w2 / b); } } return o; });
  return { rows, times, fast, spins, len: times[times.length - 1] };
}
export const MOVES = Object.fromEntries(Object.entries(LIST).map(([n, m]) => [n, compile(m)]));

const Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion();
// The row of a move at a moment
export function sample(name, t, out) {
  const m = MOVES[name]; if (t >= m.len || m.rows.length < 2) { out.set(m.rows[m.rows.length - 1]); return out; }
  let i = 1; while (i < m.times.length - 1 && m.times[i] < t) i++;
  const h = m.times[i] - m.times[i - 1], x = Math.max(0, (t - m.times[i - 1]) / h), A = m.rows[i - 1], B = m.rows[i], a = m.fast[i - 1], b = m.fast[i];
  const x2 = x * x, x3 = x2 * x, h00 = 2 * x3 - 3 * x2 + 1, h10 = x3 - 2 * x2 + x, h01 = 3 * x2 - 2 * x3, h11 = x3 - x2;
  for (let n = 0; n < ROW; n++) out[n] = h00 * A[n] + h10 * h * a[n] + h01 * B[n] + h11 * h * b[n];
  if (m.spins[i]) Q.fromArray(A, K0).multiply(Q2.setFromAxisAngle(AX, x * m.spins[i] * Math.PI * 2)).toArray(out, K0);
  return out;
}
// Change over from one row to another (0-1)
export function mixRows(a, b, k, out) {
  for (const o of [3, K0]) { let d = 0; for (let n = 0; n < 4; n++) d += a[o + n] * b[o + n]; if (d < 0) for (let n = 0; n < 4; n++) a[o + n] *= -1; }
  for (let n = 0; n < ROW; n++) out[n] = a[n] + (b[n] - a[n]) * k;
  return out;
}

// the left hand, which only guards: same numbers without a knife
export const GUARD = { at: place([0.345, 0.955, 0.36]), turn: turnFrom(vec([0.52, 0.28, -0.80]), vec([-0.25, 0.95, 0.15]), 'y'), hold: rad(HOLDS.rest), elbow: vec([-0.34, -0.30, 0.02]) };
export const ELBOW = vec([0.30, -0.36, 0.06]), RING = place(HOLD.r);
