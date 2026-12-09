// SKIDFIRE - every movement number, in one place. Change a number, save, reload the page.
// The browser and (from step 4) the server both read this file, so they always agree.
// Distances are in metres, times in seconds, speeds in metres a second.

export const MOVE = {
  tick: 1 / 64,          // length of one movement step. Leave this alone.

  // ---- speeds
  run: 6.2,              // running speed. Everything below that says "x running speed" follows this number.
  walk: 0.5,             // holding Shift (quiet): x running speed
  crouch: 0.42,          // crouching: x running speed
  accel: 62,             // how quickly you get up to speed and change direction on the ground
  stop: 44,              // how quickly you stop when you let go of the keys
  crouchDrag: 10,        // how gently you slow down when you keep holding C after a slide has run out
  lateDrag: 3,           // ... even gentler in the first moment (slide.keep), so letting go of C a bit late does not spoil a chain
  airAccel: 13,          // steering while in the air. It can never add speed above what you have earned by sliding.

  // ---- jumping and falling
  gravity: 20,
  jump: 7.0,             // take-off speed. Jump height = jump * jump / (2 * gravity) = 1.2 m
  jumpBuffer: 0.1,       // pressing Space this long before you land still jumps
  maxFall: 40,

  // ---- SLIDING
  slide: {
    time: 0.7,           // how long a slide lasts on flat ground
    cooldown: 0.2,       // wait between the end of one slide and the start of the next
    gain: 0.10,          // extra speed from each slide: x running speed
    cap: 1.5,            // hard limit: x running speed. Nothing can go past it.
    softFrom: 1.3,       // above this (x running speed) each slide gives less and less, down to nothing at the cap
    minSpeed: 0.8,       // you need at least this much speed (x running speed) to slide. Slower than this, C just crouches.
    keep: 0.3,           // after a slide you keep all your extra speed this long: the moment to slide again
    fade: 1.0,           // then the extra speed fades away over this long
    turn: 1.8,           // how quickly you can steer a slide (1.57 = a quarter turn every second)
    downhill: 2.2,       // how much a slope stretches a slide. 0 = slopes make no difference.
    slowest: 0.25,       // ... but at most 1 / 0.25 = 4 times as long
    fastest: 2,          // going uphill a slide runs out up to 2 times as quickly
  },

  // ---- size of the player (this is also what bullets can hit)
  radius: 0.36,          // half the width
  height: { stand: 1.83, crouch: 1.3, slide: 1.0 },
  eye: { stand: 1.66, crouch: 1.14, slide: 0.8 },     // camera height
  eyeSpeed: 7.5,         // how quickly the camera goes up and down
  step: 0.45,            // you walk up steps of this height without jumping
  steepest: 0.7,         // slopes steeper than about 45 degrees can not be walked on
};

// Keys, as one number per movement step
export const K = { F: 1, B: 2, L: 4, R: 8, JUMP: 16, C: 32, WALK: 64, FIRE: 128, RELOAD: 256, ALT: 512, SLOT1: 1024, SLOT2: 2048, SLOT3: 4096, INSPECT: 8192, USE: 16384 };

// Things that happened during a movement step (for sounds and pictures)
export const EV = { JUMP: 1, LAND: 2, SLIDE: 4, SLIDE_END: 8 };
