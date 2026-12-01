/* F-22 sandbox: flight model, weapons and targets.
   World: x east, y up, z south (north = -z). Units SI.
   Model frame: x right, y up, z aft (nose points -z).
   Std body frame (aero convention): x fwd, y right, z down. */
(function (root) {
'use strict';
let GROUNDV = null, WATER = null;
let GROUND = (x, z) => 0;
let WIND = null;   // (pos) -> air velocity [m/s], set by the game's weather
const G0 = 9.80665, D2R = Math.PI / 180, R2D = 180 / Math.PI;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = len(a); return l > 1e-9 ? scl(a, 1 / l) : [0, 0, 0]; };
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qconj = q => [-q[0], -q[1], -q[2], q[3]];
const qnorm = q => { const l = Math.hypot(q[0], q[1], q[2], q[3]); return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
const qaxis = (ax, an) => { const s = Math.sin(an / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(an / 2)]; };
function qrot(q, v) {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}
const toStd = m => [-m[2], m[0], -m[1]];
const fromStd = s => [s[1], -s[2], -s[0]];
function interp(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x < xs[i]) return lerp(ys[i - 1], ys[i], (x - xs[i - 1]) / (xs[i] - xs[i - 1]));
  return ys[ys.length - 1];
}
// heading (deg, 0 = north, clockwise), pitch, roll -> quaternion (model frame -> world)
function qFromEuler(hdg, pit, rol) {
  const qh = qaxis([0, 1, 0], -hdg * D2R), qp = qaxis([1, 0, 0], pit * D2R), qr = qaxis([0, 0, 1], -rol * D2R);
  return qmul(qmul(qh, qp), qr);
}
function eulerOf(q) {
  const f = qrot(q, [0, 0, -1]), u = qrot(q, [0, 1, 0]), r = qrot(q, [1, 0, 0]);
  const pitch = Math.asin(clamp(f[1], -1, 1));
  let hdg = Math.atan2(f[0], -f[2]); if (hdg < 0) hdg += 2 * Math.PI;
  // roll: angle of right wing below horizon
  const roll = Math.atan2(-r[1], u[1]);
  return { hdg, pitch, roll, f, u, r };
}

/* ---------- ISA atmosphere ---------- */
function atm(h) {
  h = clamp(h, -500, 3e7);
  let T, p;
  if (h < 11000) { T = 288.15 - 0.0065 * h; p = 101325 * Math.pow(T / 288.15, 5.25588); }
  else { T = 216.65; p = 22632.1 * Math.exp(-G0 * (h - 11000) / (287.053 * T)); }
  const rho = Math.max(p / (287.053 * T), 1e-30);
  return { T, p, rho, a: Math.sqrt(1.4 * 287.053 * T), sigma: rho / 1.225 };
}
const RE = 6.371e6;
function gravAt(h) {
  const r = RE / (RE + Math.max(h, 0));
  return G0 * r * r;   // real inverse-square gravity: orbits work (the game adds the curvature term)
}

/* ---------- F-22A data ---------- */
const F22 = {
  name: 'F-22A Raptor',
  massEmpty: 19700, fuelMax: 8200, S: 78.04, b: 13.56, c: 5.9,
  I: [36000, 205000, 230000],
  cg: [0, 0.55, 0.6],
  Tmil: 232000, Tab: 312000,
  nzMax: 9, nzMin: -3, alphaLim: 26 * D2R, alphaLimPS: 62 * D2R,
  pMax: 4.0, tvcMax: 20 * D2R, tvcArm: 6.2, hasAB: true, flapsOK: true, fuelStart: 0.65,
  ctrl: { la: 0.042, me: 0.30, nr: 0.075, nda: -0.012, ldr: 0.008 },
  stab: { clb: -0.07, clp: -0.34, cmaSub: -0.06, cmaSup: -0.42, cmq: -4.2, cnb: 0.11, cnr: -0.32, cm0: 0.004 },
  dragAdd: { gear: 0.024, flaps: 0.035, brake: 0.075, flapCL: 0.32 },
  weapons: ['aim120', 'aim9'], loadout: { aim120: 6, aim9: 2 }, ammo: 480, airSpeed: 240, rwyZ: 1300,
  gearSpeed: 128, flapSpeed: 128,
  // lift curve (deg -> CL), positive side; negative side is mirrored and scaled
  clA: [0, 10, 20, 26, 32, 38, 45, 60, 75, 90],
  clV: [0, 0.62, 1.20, 1.45, 1.58, 1.47, 1.27, 0.97, 0.52, 0],
  cd0M: [0, 0.8, 0.95, 1.05, 1.2, 1.5, 2.0, 2.6],
  cd0V: [0.0175, 0.0185, 0.027, 0.043, 0.041, 0.033, 0.0285, 0.031],
  kM: [0, 0.85, 1.2, 2.0, 2.6], kV: [0.165, 0.175, 0.30, 0.40, 0.44],
  // gear contact points (model frame, wheel bottoms)
  gear: [
    { p: [0, -1.59, -4.38], k: 2.6e5, c: 4.5e4, nose: true },
    { p: [-1.90, -1.48, 1.54], k: 7.2e5, c: 1.1e5 },
    { p: [1.90, -1.48, 1.54], k: 7.2e5, c: 1.1e5 }],
  // airframe points that must never touch the ground
  hard: [[0, -0.42, -4.0], [0, -0.42, 2.5], [0, 0.0, -10.2], [-6.8, 0.6, 2.6], [6.8, 0.6, 2.6], [0, 0.55, 7.5], [-2.6, 1.1, 6.6], [2.6, 1.1, 6.6]],
  gun: [1.66, 0.86, -1.25], 
  stations: {
    aim120: [[-0.75, -0.55, -2.4], [0.75, -0.55, -2.4], [-0.45, -0.55, -1.2], [0.45, -0.55, -1.2], [-0.75, -0.55, 0.0], [0.75, -0.55, 0.0]],
    aim9: [[-1.95, 0.15, -1.6], [1.95, 0.15, -1.6]]
  }
};


const B2 = {
  name: 'B-2A Spirit', massEmpty: 71700, fuelMax: 75000, S: 478, b: 52.4, c: 12.0,
  I: [1.6e7, 4.6e6, 2.0e7], cg: [0, 0.3, -0.3],
  Tmil: 308000, Tab: 308000, nzMax: 2.5, nzMin: -1.0, alphaLim: 15 * D2R, alphaLimPS: 19 * D2R,
  pMax: 0.85, tvcMax: 0, tvcArm: 0, hasAB: false, flapsOK: false, fuelStart: 0.6,
  ctrl: { la: 0.026, me: 0.11, nr: 0.028, nda: -0.002, ldr: 0 },
  stab: { clb: -0.03, clp: -0.48, cmaSub: -0.09, cmaSup: -0.2, cmq: -7.0, cnb: 0.03, cnr: -0.16, cm0: 0.0 },
  dragAdd: { gear: 0.010, flaps: 0, brake: 0.02, flapCL: 0 },
  gearSpeed: 118, flapSpeed: 0,
  clA: [0, 5, 10, 14, 17, 20, 30, 45, 60, 90], clV: [0, 0.40, 0.78, 1.0, 1.08, 1.0, 0.86, 0.92, 0.78, 0],
  cd0M: [0, 0.7, 0.8, 0.88, 0.95, 1.0, 1.2, 2.0], cd0V: [0.0085, 0.0088, 0.0096, 0.0135, 0.028, 0.045, 0.06, 0.07],
  kM: [0, 0.8, 1.0, 2.0], kV: [0.063, 0.066, 0.12, 0.2],
  gear: [
    { p: [0, -3.10, -8.30], k: 2.2e6, c: 3.0e5, nose: true },
    { p: [-6.05, -3.07, 1.13], k: 6.4e6, c: 9.0e5 },
    { p: [6.05, -3.07, 1.13], k: 6.4e6, c: 9.0e5 }],
  hard: [[0, -1.4, -2], [0, -1.3, 3], [0, 0, -9.5], [-26, 0.2, 4.5], [26, 0.2, 4.5], [0, 0, 11.6], [-12, -0.6, 5], [12, -0.6, 5]],
  gun: null,
  stations: {
    gbu31: [[-1.6, -1.2, -3], [1.6, -1.2, -3], [-1.6, -1.2, -1.5], [1.6, -1.2, -1.5], [-1.6, -1.2, 0], [1.6, -1.2, 0], [-1.6, -1.2, 1.5], [1.6, -1.2, 1.5]],
    gbu57: [[0, -1.3, -1]],
    b61: [[-1.6, -1.2, -1], [1.6, -1.2, -1]]
  },
  weapons: ['gbu31', 'gbu57', 'b61'], loadout: { gbu31: 8, gbu57: 1, b61: 2 }, ammo: 0, airSpeed: 210, rwyZ: 1250
};
const BOMBS = {
  gbu31: { name: 'GBU-31 JDAM', mass: 925, area: 0.166, cd: 0.24, len: 3.88, r: 0.23, yield: 2.6 },
  gbu57: { name: 'GBU-57 MOP', mass: 13600, area: 0.50, cd: 0.22, len: 6.2, r: 0.4, yield: 6 },
  b61: { name: 'B61 nuclear (340 kt)', mass: 320, area: 0.11, cd: 0.25, len: 3.6, r: 0.17, yield: 8, nuke: true, airburst: 550 }
};

const F35 = Object.assign({}, F22, {
  name: 'F-35A Lightning II', massEmpty: 13290, fuelMax: 8278, S: 42.7, b: 10.7, c: 4.6,
  I: [26000, 165000, 185000], cg: [0, 0.2, -0.9],
  Tmil: 125000, Tab: 191000, nzMax: 9, alphaLim: 25 * D2R, alphaLimPS: 50 * D2R, pMax: 3.4, tvcMax: 0, tvcArm: 0,
  ctrl: { la: 0.040, me: 0.28, nr: 0.07, nda: -0.01, ldr: 0.006 },
  stab: { clb: -0.07, clp: -0.34, cmaSub: -0.08, cmaSup: -0.5, cmq: -4.5, cnb: 0.10, cnr: -0.3, cm0: 0.004 },
  clV: [0, 0.6, 1.15, 1.35, 1.42, 1.3, 1.12, 0.9, 0.5, 0],
  cd0V: [0.021, 0.022, 0.032, 0.054, 0.052, 0.044, 0.04, 0.042],
  gear: [
    { p: [0, -2.56, -5.95], k: 1.7e5, c: 3.2e4, nose: true },
    { p: [-2.17, -2.53, -0.11], k: 4.6e5, c: 7.5e4 },
    { p: [2.17, -2.53, -0.11], k: 4.6e5, c: 7.5e4 }],
  hard: [[0, -1.2, -5], [0, -1.2, 2], [0, 0, -10], [-6.4, 0.2, 2.2], [6.4, 0.2, 2.2], [0, 0.4, 5.6]],
  gun: [-1.1, 0.75, -4.6],
  stations: { aim120: [[-0.6, -1.0, -2.2], [0.6, -1.0, -2.2], [-0.6, -1.0, -0.8], [0.6, -1.0, -0.8]], aim9: [[-4.6, -0.2, 0.8], [4.6, -0.2, 0.8]] },
  weapons: ['aim120', 'aim9'], loadout: { aim120: 4, aim9: 2 }, ammo: 182, airSpeed: 230, rwyZ: 1300
});

const SHUTTLE = Object.assign({}, F22, {
  name: 'Space Shuttle', massEmpty: 100000, fuelMax: 1000, S: 250, b: 23.8, c: 12.1,
  I: [1.1e6, 8.5e6, 9.0e6], cg: [0, 0.8, 3.6],
  Tmil: 2.1e6, Tab: 2.1e6, rocket: true, noFuel: true, hasAB: false, flapsOK: false,
  nzMax: 3.5, nzMin: -1.5, alphaLim: 42 * D2R, alphaLimPS: 50 * D2R, pMax: 0.7, tvcMax: 6 * D2R, tvcArm: 12,
  ctrl: { la: 0.02, me: 0.07, nr: 0.018, nda: -0.003, ldr: 0 },
  stab: { clb: -0.05, clp: -0.4, cmaSub: -0.05, cmaSup: -0.12, cmq: -5, cnb: 0.06, cnr: -0.25, cm0: 0.0 },
  rcs: [1.5e6, 4e6, 3.5e6],
  dragAdd: { gear: 0.02, flaps: 0, brake: 0.08, flapCL: 0 },
  clA: [0, 10, 20, 30, 40, 50, 60, 90], clV: [0, 0.38, 0.72, 0.95, 1.05, 1.0, 0.85, 0],
  cd0M: [0, 0.8, 1.0, 1.3, 3, 10, 25], cd0V: [0.06, 0.07, 0.12, 0.13, 0.09, 0.08, 0.08],
  kM: [0, 1, 3, 25], kV: [0.2, 0.3, 0.45, 0.6],
  gearSpeed: 200,
  gear: [
    { p: [0, -3.2, -14.4], k: 1.2e6, c: 2.4e5, nose: true },
    { p: [-3.6, -3.2, 5.2], k: 3.6e6, c: 6e5 },
    { p: [3.6, -3.2, 5.2], k: 3.6e6, c: 6e5 }],
  hard: [[0, -0.9, -10], [0, -0.9, 4], [0, 0.2, -18.4], [-11.8, -0.3, 12], [11.8, -0.3, 12], [0, 0.6, 18.2], [0, 13, 18.4]],
  gun: null, stations: {}, weapons: [], loadout: {}, ammo: 0, airSpeed: 220, rwyZ: 1350, fuelStart: 1
});
const CFG = { realistic: false };   // Realistic mode: structural failures and part damage
const P51 = Object.assign({}, F22, {
  name: 'P-51D Mustang', massEmpty: 3470, fuelMax: 690, fuelStart: 0.8, S: 21.65, b: 11.28, c: 2.0,
  I: [9000, 16000, 23000], cg: [0, -0.05, -1.4],
  Tmil: 16000, Tab: 16000, hasAB: false, flapsOK: true,
  propPower: 1.25e6, propStatic: 17500, critAlt: 7600,   // Packard V-1650-7 Merlin, ~1,700 hp with water injection
  nzMax: 7, nzMin: -3.5, alphaLim: 16 * D2R, alphaLimPS: 22 * D2R, pMax: 2.4, tvcMax: 0, tvcArm: 0,
  ctrl: { la: 0.05, me: 0.42, nr: 0.09, nda: -0.006, ldr: 0.006 },
  stab: { clb: -0.08, clp: -0.45, cmaSub: -0.6, cmaSup: -0.8, cmq: -11, cnb: 0.07, cnr: -0.12, cm0: 0.01 },
  dragAdd: { gear: 0.018, flaps: 0.05, brake: 0, flapCL: 0.55 },
  clA: [0, 6, 12, 15, 17, 20, 26, 45, 60, 90], clV: [0.18, 0.72, 1.22, 1.45, 1.52, 1.3, 1.0, 0.98, 0.78, 0],
  cd0M: [0, 0.4, 0.55, 0.65, 0.72, 0.78, 0.85, 1.0, 1.4], cd0V: [0.0163, 0.0164, 0.0168, 0.0185, 0.026, 0.045, 0.085, 0.13, 0.13],
  kM: [0, 0.6, 0.8, 1.2], kV: [0.065, 0.068, 0.1, 0.16],
  gearSpeed: 76, flapSpeed: 72,
  gear: [
    { p: [0, -0.86, 3.2], k: 6e4, c: 1.2e4, nose: true },
    { p: [-1.86, -1.78, -1.5], k: 1.6e5, c: 3.0e4 },
    { p: [1.86, -1.78, -1.5], k: 1.6e5, c: 3.0e4 }],
  hard: [[0, -1.0, -1.0], [0, -0.2, 4.6], [0, 0.45, -4.6], [-5.5, -0.4, -1.4], [5.5, -0.4, -1.4], [0, 1.55, 5.1], [0, -0.85, -4.2]],
  gun: [2.3, -0.15, -1.9], stations: {}, weapons: [], loadout: {}, ammo: 1880, airSpeed: 150, rwyZ: 1300
});
/* UH-60M Black Hawk: a helicopter, flown with a separate rotorcraft model (stepHeli) instead of the fixed-wing aerodynamics.
   Collective = throttle, cyclic = pitch/roll, pedals = yaw. */
const UH60 = Object.assign({}, P51, {
  name: 'UH-60M Black Hawk', heli: true, massEmpty: 5675, fuelMax: 1100, fuelStart: 0.8, S: 210, b: 16.36, c: 2,
  I: [10600, 54200, 50600], cg: [0, 1.65, -2.6], hub: [0, 3.96, -2.67], rotorR: 8.18,
  Tmax: 106000, hasAB: false, flapsOK: false, nzMax: 3.5, nzMin: -0.5,
  gear: [
    { p: [0, 0, 6.0], k: 1.2e5, c: 2.0e4, nose: true },
    { p: [-1.55, 0, -4.4], k: 2.4e5, c: 3.2e4 },
    { p: [1.55, 0, -4.4], k: 2.4e5, c: 3.2e4 }],
  hard: [[0, 0.75, -7.6], [0, 1.4, 9.6], [-8.0, 4.05, -2.67], [8.0, 4.05, -2.67], [0, 4.05, -10.8], [0, 4.4, 9.9], [0, 0.35, 1.5]],
  gun: null, stations: {}, weapons: [], loadout: {}, ammo: 0, airSpeed: 60, rwyZ: 1300, gearSpeed: 999, fixedGear: true
});
/* SpaceX Starship. Stage 1 = Super Heavy + Ship stacked (121 m), stage 2 = Ship alone (50 m). Real thrust and Isp; flown with stepRocket:
   throttle = engines, pitch/yaw/roll = gimbal + RCS (rate command, attitude hold when you let go). Model: nose toward -Z, ship base at z = 0, booster below to z = +71. */
const SS_LEGS2 = [[4.3, 0, 0.2], [-4.3, 0, 0.2], [0, 4.3, 0.2], [0, -4.3, 0.2]];
const STARSHIP = Object.assign({}, SHUTTLE, {
  name: 'Starship (Super Heavy + Ship)', vertical: true, starship: 1, rocket: true, noFuel: false,
  dry: 300000, prop0: 3400000, prop20: 1200000, carry: true, massEmpty: 300000, fuelMax: 3400000,
  Tsl: 7.4e7, Tvac: 8.0e7, ispSl: 327, ispVac: 355, cg: [0, 0, 30], len: 121, rateK: [0.35, 0.22, 0.22],
  legs: [[4.5, 0, 71.3], [-4.5, 0, 71.3], [0, 4.5, 71.3], [0, -4.5, 71.3]],
  hard: [[0, 0, -49.6], [4.6, 0, -20], [-4.6, 0, -20], [0, 4.6, 30], [0, -4.6, 30], [4.6, 0, 50], [-4.6, 0, 50]],
  rockets: [[0, 0, 71.3], [2.9, 0, 71.3], [-2.9, 0, 71.3], [0, 2.9, 71.3], [0, -2.9, 71.3], [2.05, 2.05, 71.3], [-2.05, 2.05, 71.3], [2.05, -2.05, 71.3], [-2.05, -2.05, 71.3]], rocketScale: 2.4,
  gear: [{ p: [0, 4.5, 71.3], k: 1e7, c: 1e6, nose: true }, { p: [-4.5, -2, 71.3], k: 1e7, c: 1e6 }, { p: [4.5, -2, 71.3], k: 1e7, c: 1e6 }],
  I: [6e9, 6e9, 1e8], airSpeed: 300
});
const STARSHIP2 = Object.assign({}, STARSHIP, {
  name: 'Starship', starship: 2, dry: 100000, prop0: 1200000, prop20: 0, carry: false, massEmpty: 100000, fuelMax: 1200000,
  Tsl: 6.9e6, Tvac: 1.47e7, ispSl: 330, ispVac: 378, cg: [0, 0, -19], len: 50, rateK: [0.5, 0.3, 0.3],
  legs: SS_LEGS2, hard: [[0, 0, -49.6], [4.6, 0, -25], [-4.6, 0, -25], [0, 4.6, -25], [0, -4.6, -25], [9.8, 0, -40], [-9.8, 0, -40], [9.8, 0, -4], [-9.8, 0, -4]],
  rockets: [[1.3, 0, 0.2], [-0.65, 1.12, 0.2], [-0.65, -1.12, 0.2], [-2.9, 0, 0.2], [1.45, 2.5, 0.2], [1.45, -2.5, 0.2]], rocketScale: 1.25,
  gear: [{ p: [0, 4.3, 0.2], k: 1e7, c: 1e6, nose: true }, { p: [-4.3, -2, 0.2], k: 1e7, c: 1e6 }, { p: [4.3, -2, 0.2], k: 1e7, c: 1e6 }]
});
// the Tesla Roadster that SpaceX sent into space in 2018, here with little cold-gas thrusters bolted on (for fun)
const ROADSTER = Object.assign({}, SHUTTLE, {
  name: 'Tesla Roadster', spacecar: true, rocket: true, noFuel: true, dry: 1300, prop0: 0, massEmpty: 1300, fuelMax: 1,
  Tsl: 9000, Tvac: 9000, ispSl: 1e9, ispVac: 1e9, cg: [0, 0.55, 0], len: 4.2, rateK: [1.4, 1.0, 1.0],
  legs: [[0.82, 0, -1.4], [-0.82, 0, -1.4], [0.82, 0, 1.25], [-0.82, 0, 1.25]], hard: [[0, 0.6, -2.1], [0, 0.6, 2.1], [0, 1.1, 0]],
  rockets: [[0.5, 0.45, 2.1], [-0.5, 0.45, 2.1]], rocketScale: 0.12,
  gear: [{ p: [0, 0, -1.4], k: 3e5, c: 3e4, nose: true }, { p: [-0.8, 0, 1.25], k: 3e5, c: 3e4 }, { p: [0.8, 0, 1.25], k: 3e5, c: 3e4 }],
  I: [1500, 2500, 2500], airSpeed: 30
});
const M2000 = Object.assign({}, F22, {
  name: 'Mirage 2000-5', massEmpty: 7500, fuelMax: 3200, fuelStart: 0.8, S: 41, b: 9.13, c: 6.6,
  I: [14000, 75000, 85000], cg: [0, 1.95, -2.4],
  Tmil: 64300, Tab: 95100, hasAB: true, flapsOK: false,
  nzMax: 9, nzMin: -3.2, alphaLim: 29 * D2R, alphaLimPS: 32 * D2R, pMax: 4.2, tvcMax: 0, tvcArm: 0,
  ctrl: { la: 0.045, me: 0.24, nr: 0.06, nda: -0.01, ldr: 0.006 },
  stab: { clb: -0.09, clp: -0.32, cmaSub: -0.03, cmaSup: -0.25, cmq: -3.0, cnb: 0.1, cnr: -0.3, cm0: 0.0 },
  dragAdd: { gear: 0.022, flaps: 0, brake: 0.06, flapCL: 0 },
  clA: [0, 10, 20, 28, 34, 40, 50, 60, 75, 90], clV: [0, 0.45, 0.92, 1.25, 1.35, 1.3, 1.15, 0.95, 0.5, 0],
  cd0M: [0, 0.8, 0.95, 1.05, 1.2, 1.5, 2.0, 2.4], cd0V: [0.019, 0.0195, 0.026, 0.042, 0.04, 0.033, 0.03, 0.031],
  kM: [0, 0.85, 1.2, 2.0, 2.4], kV: [0.2, 0.21, 0.33, 0.45, 0.5],
  gearSpeed: 125, flapSpeed: 0,
  gear: [
    { p: [0, 0.0, -6.9], k: 2.0e5, c: 3.5e4, nose: true },
    { p: [-1.72, 0.0, -1.55], k: 4.5e5, c: 7.0e4 },
    { p: [1.72, 0.0, -1.55], k: 4.5e5, c: 7.0e4 }],
  hard: [[0, 1.0, -7.5], [0, 1.0, 1.5], [0, 2.0, -10.5], [-4.5, 1.6, 1.2], [4.5, 1.6, 1.2], [0, 1.5, 3.7], [0, 5.2, 2.6]],
  gun: [0.55, 1.45, -6.4],
  stations: { aim120: [[-0.65, 1.0, -3.6], [0.65, 1.0, -3.6], [-1.6, 1.15, -2.0], [1.6, 1.15, -2.0]], aim9: [[-3.3, 1.25, -0.6], [3.3, 1.25, -0.6]] },
  weapons: ['aim120', 'aim9'], loadout: { aim120: 4, aim9: 2 }, ammo: 250, airSpeed: 230, rwyZ: 1300
});
const YF23 = Object.assign({}, F22, {
  name: 'YF-23 Black Widow II', massEmpty: 13100, fuelMax: 10800, fuelStart: 0.6, S: 88.3, b: 13.3, c: 7.6,
  I: [32000, 195000, 220000], cg: [0, 0.3, 1.2],
  Tmil: 214000, Tab: 312000, hasAB: true, flapsOK: true,
  nzMax: 9, nzMin: -3, alphaLim: 25 * D2R, alphaLimPS: 40 * D2R, pMax: 3.6, tvcMax: 0, tvcArm: 0,
  ctrl: { la: 0.04, me: 0.27, nr: 0.07, nda: -0.01, ldr: 0.008 },
  stab: { clb: -0.07, clp: -0.34, cmaSub: -0.05, cmaSup: -0.4, cmq: -4.0, cnb: 0.10, cnr: -0.3, cm0: 0.004 },
  clA: [0, 10, 20, 25, 30, 36, 45, 60, 75, 90], clV: [0, 0.6, 1.16, 1.36, 1.44, 1.35, 1.2, 0.95, 0.5, 0],
  cd0M: [0, 0.8, 0.95, 1.05, 1.2, 1.5, 2.0, 2.6], cd0V: [0.0165, 0.0172, 0.024, 0.037, 0.035, 0.029, 0.0265, 0.03],   // slicker than the F-22: better supercruise
  kM: [0, 0.85, 1.2, 2.0, 2.6], kV: [0.17, 0.18, 0.30, 0.40, 0.44],
  gearSpeed: 128, flapSpeed: 128,
  gear: [
    { p: [0, -2.28, -7.6], k: 2.6e5, c: 4.5e4, nose: true },
    { p: [-2.2, -2.28, 2.6], k: 7.2e5, c: 1.1e5 },
    { p: [2.2, -2.28, 2.6], k: 7.2e5, c: 1.1e5 }],
  hard: [[0, -0.6, -6], [0, -0.6, 4], [0, 0.2, -10.8], [-6.6, 0.4, 4.5], [6.6, 0.4, 4.5], [0, 0.6, 9.6], [-3, 2.2, 7.5], [3, 2.2, 7.5]],
  gun: [1.0, 0.9, -6.0],
  stations: { aim120: [[-0.6, -0.6, -1.5], [0.6, -0.6, -1.5], [-0.6, -0.6, 0], [0.6, -0.6, 0]], aim9: [[-1.3, -0.5, -2.5], [1.3, -0.5, -2.5]] },
  weapons: ['aim120', 'aim9'], loadout: { aim120: 4, aim9: 2 }, ammo: 480, airSpeed: 240, rwyZ: 1300
});
const EFA = Object.assign({}, F22, {
  name: 'Eurofighter Typhoon', massEmpty: 11000, fuelMax: 4996, fuelStart: 0.8, S: 51.2, b: 10.95, c: 5.2,
  I: [16000, 110000, 120000], cg: [0, 0.4, -2.0],
  Tmil: 120000, Tab: 180000, hasAB: true, flapsOK: false,
  nzMax: 9, nzMin: -3, alphaLim: 27 * D2R, alphaLimPS: 34 * D2R, pMax: 4.6, tvcMax: 0, tvcArm: 0,
  ctrl: { la: 0.045, me: 0.28, nr: 0.065, nda: -0.01, ldr: 0.006 },
  stab: { clb: -0.08, clp: -0.33, cmaSub: -0.02, cmaSup: -0.3, cmq: -3.6, cnb: 0.10, cnr: -0.3, cm0: 0.0 },
  dragAdd: { gear: 0.022, flaps: 0, brake: 0.07, flapCL: 0 },
  clA: [0, 10, 20, 27, 33, 40, 50, 60, 75, 90], clV: [0, 0.5, 1.0, 1.32, 1.42, 1.35, 1.18, 0.95, 0.5, 0],
  cd0M: [0, 0.8, 0.95, 1.05, 1.2, 1.5, 2.0, 2.4], cd0V: [0.018, 0.0185, 0.025, 0.04, 0.038, 0.031, 0.029, 0.031],
  kM: [0, 0.85, 1.2, 2.0, 2.4], kV: [0.19, 0.2, 0.32, 0.43, 0.48],
  gearSpeed: 128, flapSpeed: 0,
  gear: [
    { p: [0, -2.41, -5.3], k: 2.2e5, c: 3.8e4, nose: true },
    { p: [-1.3, -2.41, -1.1], k: 5.5e5, c: 8.5e4 },
    { p: [1.3, -2.41, -1.1], k: 5.5e5, c: 8.5e4 }],
  hard: [[0, -1.0, -5], [0, -1.0, 2.5], [0, 0.3, -10.6], [-5.4, -0.1, 1.5], [5.4, -0.1, 1.5], [0, 0.1, 5.2], [0, 3.4, 4.6]],
  gun: [0.8, 0.5, -6.0],
  stations: { aim120: [[-0.7, -0.95, -4], [0.7, -0.95, -4], [-0.7, -0.95, -1], [0.7, -0.95, -1], [-3, -0.55, -0.5], [3, -0.55, -0.5]], aim9: [[-5.0, -0.3, 0.5], [5.0, -0.3, 0.5]] },
  weapons: ['aim120', 'aim9'], loadout: { aim120: 6, aim9: 2 }, ammo: 150, airSpeed: 235, rwyZ: 1300
});
const F15 = Object.assign({}, F22, {
  name: 'F-15E Strike Eagle', massEmpty: 14300, fuelMax: 13600, fuelStart: 0.6, S: 56.5, b: 13.05, c: 4.9,
  I: [30000, 210000, 235000], cg: [0, 0.4, -3.2],
  Tmil: 158000, Tab: 258000, hasAB: true, flapsOK: true,
  nzMax: 9, nzMin: -3, alphaLim: 28 * D2R, alphaLimPS: 34 * D2R, pMax: 4.2, tvcMax: 0, tvcArm: 0,
  ctrl: { la: 0.042, me: 0.29, nr: 0.07, nda: -0.01, ldr: 0.008 },
  stab: { clb: -0.07, clp: -0.34, cmaSub: -0.07, cmaSup: -0.42, cmq: -4.4, cnb: 0.11, cnr: -0.32, cm0: 0.004 },
  clA: [0, 10, 20, 26, 32, 38, 45, 60, 75, 90], clV: [0, 0.6, 1.15, 1.38, 1.48, 1.38, 1.2, 0.95, 0.5, 0],
  cd0M: [0, 0.8, 0.95, 1.05, 1.2, 1.5, 2.0, 2.6], cd0V: [0.021, 0.022, 0.031, 0.048, 0.046, 0.038, 0.033, 0.035],
  kM: [0, 0.85, 1.2, 2.0, 2.6], kV: [0.16, 0.17, 0.29, 0.39, 0.43],
  gearSpeed: 128, flapSpeed: 128,
  gear: [
    { p: [0, -2.41, -9.6], k: 3.0e5, c: 5.0e4, nose: true },
    { p: [-1.4, -2.41, -2.2], k: 8.5e5, c: 1.3e5 },
    { p: [1.4, -2.41, -2.2], k: 8.5e5, c: 1.3e5 }],
  hard: [[0, -1.4, -9], [0, -1.4, 1.5], [0, 0.3, -14.1], [-6.5, 0.1, -0.5], [6.5, 0.1, -0.5], [0, 0.3, 5.1], [0, 3.4, 4.2]],
  gun: [1.6, 0.9, -4.5],
  stations: { aim120: [[-1.1, -1.35, -5], [1.1, -1.35, -5], [-1.1, -1.35, -1], [1.1, -1.35, -1]], aim9: [[-3.4, -0.95, -2.5], [3.4, -0.95, -2.5]], gbu31: [[-1.8, -1.45, -3.5], [1.8, -1.45, -3.5], [-1.8, -1.45, -1], [1.8, -1.45, -1]] },
  weapons: ['aim120', 'aim9', 'gbu31'], loadout: { aim120: 4, aim9: 2, gbu31: 4 }, ammo: 510, airSpeed: 240, rwyZ: 1300
});
const AF1 = Object.assign({}, B2, {
  name: 'VC-25A Air Force One', massEmpty: 185000, fuelMax: 150000, fuelStart: 0.35, S: 511, b: 59.6, c: 8.3,
  I: [2.6e7, 4.8e7, 7.2e7], cg: [0, 0.8, 0.6],
  Tmil: 1.0e6, Tab: 1.0e6, hasAB: false, flapsOK: true,
  nzMax: 2.5, nzMin: -1.0, alphaLim: 14 * D2R, alphaLimPS: 18 * D2R, pMax: 0.45, tvcMax: 0, tvcArm: 0,
  ctrl: { la: 0.022, me: 0.2, nr: 0.03, nda: -0.002, ldr: 0 },
  stab: { clb: -0.06, clp: -0.45, cmaSub: -0.3, cmaSup: -0.6, cmq: -14, cnb: 0.08, cnr: -0.25, cm0: 0.0 },
  dragAdd: { gear: 0.02, flaps: 0.06, brake: 0.04, flapCL: 0.85 },
  clA: [0, 4, 8, 12, 15, 18, 25, 45, 60, 90], clV: [0.25, 0.6, 0.95, 1.25, 1.4, 1.3, 1.0, 0.95, 0.75, 0],
  cd0M: [0, 0.6, 0.8, 0.86, 0.9, 0.95, 1.05, 1.5], cd0V: [0.023, 0.0232, 0.024, 0.028, 0.04, 0.065, 0.085, 0.095],
  kM: [0, 0.8, 1.0, 2.0], kV: [0.045, 0.047, 0.08, 0.15],
  gearSpeed: 140, flapSpeed: 120,
  gear: [
    { p: [0, -3.91, -26.1], k: 2.4e6, c: 4.0e5, nose: true },
    { p: [-4.0, -4.09, 1.8], k: 1.6e7, c: 2.6e6 },
    { p: [4.0, -4.09, 1.8], k: 1.6e7, c: 2.6e6 }],
  hard: [[0, -3.2, -20], [0, -3.2, 6], [0, 0.3, 31], [0, 0, -32.7], [-32, 1.8, 12], [32, 1.8, 12], [-19.8, -2.5, 0], [19.8, -2.5, 0], [-11.3, -3.4, -8], [11.3, -3.4, -8], [0, 13.6, 36]],
  gun: null, stations: {}, weapons: [], loadout: {}, ammo: 0, airSpeed: 240, rwyZ: 1200
});
const DARKSTAR = Object.assign({}, F22, {
  name: 'SR-72 Darkstar', massEmpty: 30000, fuelMax: 20000, fuelStart: 1, noFuel: true, S: 150, b: 14.4, c: 14,
  I: [3.2e5, 2.3e6, 2.5e6], cg: [0, 0.2, 1.5],
  Tmil: 380000, Tab: 600000, hasAB: true, flapsOK: false,
  // combined cycle: turbines to ~M3.5, scramjet M3-12, rocket mode high up (full afterburner)
  hyper: true, Tscram: 1.15e6, Trocket: 750000,
  nzMax: 6, nzMin: -2.5, alphaLim: 20 * D2R, alphaLimPS: 26 * D2R, pMax: 2.2, tvcMax: 0, tvcArm: 0,
  ctrl: { la: 0.03, me: 0.16, nr: 0.04, nda: -0.006, ldr: 0 },
  stab: { clb: -0.06, clp: -0.36, cmaSub: -0.07, cmaSup: -0.2, cmq: -5, cnb: 0.09, cnr: -0.3, cm0: 0.0 },
  rcs: [4e5, 2.5e6, 2.5e6],
  dragAdd: { gear: 0.02, flaps: 0, brake: 0.06, flapCL: 0 },
  clA: [0, 10, 20, 30, 40, 60, 90], clV: [0, 0.48, 0.92, 1.12, 1.1, 0.8, 0],
  cd0M: [0, 0.8, 1.0, 1.2, 2, 4, 7, 10, 15], cd0V: [0.012, 0.013, 0.021, 0.027, 0.022, 0.017, 0.014, 0.013, 0.013],
  kM: [0, 1, 3, 10], kV: [0.22, 0.28, 0.42, 0.55],
  gearSpeed: 200,
  gear: [
    { p: [0, -3.0, -8], k: 1.2e6, c: 2.2e5, nose: true },
    { p: [-2.6, -3.0, 4], k: 2.4e6, c: 4e5 },
    { p: [2.6, -3.0, 4], k: 2.4e6, c: 4e5 }],
  hard: [[0, -1.0, -12], [0, -1.0, 10], [0, 0, -15.4], [-7.1, -0.2, 11], [7.1, -0.2, 11], [0, 0.5, 15]],
  gun: null, stations: {}, weapons: [], loadout: {}, ammo: 0, airSpeed: 320, rwyZ: 1300
});
/* ---------- Weapons data ---------- */
const MISSILES = {
  aim9: { name: 'AIM-9X', mass: 85, prop: 28, thrust: 12000, burn: 5.0, area: 0.0127, cd: 0.38, k: 0.018, gmax: 50, clmax: 18, life: 45, fov: 90 * D2R, lockCone: 32 * D2R, range: 16000, ir: true, fuze: 9, delay: 0.05, len: 3.0, r: 0.064 },
  aim120: { name: 'AIM-120D', mass: 157, prop: 52, thrust: 16500, burn: 7.5, area: 0.0249, cd: 0.33, k: 0.02, gmax: 40, clmax: 16, life: 90, fov: 60 * D2R, lockCone: 60 * D2R, range: 90000, ir: false, fuze: 13, delay: 0.35, len: 3.66, r: 0.089 }
};

/* ================= Jet ================= */
class Jet {
  constructor(d = F22) { this.d = d; this.reset('runway'); }
  get alt() { return this.orb ? Math.hypot(this.pos[0], this.pos[1] + 6360000, this.pos[2]) - 6360000 : this.pos[1]; }
  rearm() { this.ammo = this.d.ammo; this.loadout = {}; for (const k in this.d.loadout) this.loadout[k] = new Array(this.d.loadout[k]).fill(1); }
  reset(mode) {
    const d = this.d; this.orb = false; this.hp = 10; this.flares = 60;
    this.fuel = d.fuelMax * d.fuelStart;
    this.ammo = d.ammo;
    this.loadout = {}; for (const k in d.loadout) this.loadout[k] = new Array(d.loadout[k]).fill(1);
    this.throttle = 0; this.spool = 0.62; this.ab = 0; this.abT = 0;
    this.gear = 1; this.gearCmd = 1; this.flaps = 0; this.flapCmd = 0; this.brake = 0; this.airbrake = 0; this.airbrakeCmd = 0;
    this.srf = { e: 0, a: 0, r: 0, tvc: 0, lef: 0 };
    this.w = [0, 0, 0];
    this.crashed = false; this.crashReason = ''; this.onGround = false; this.gearBroken = false;
    this.nz = 1; this.nzF = 1; this.alpha = 0; this.beta = 0; this.mach = 0; this.V = 0; this.qbar = 0; this.thrust = 0;
    this.gloc = 0; this.wheelSpin = [0, 0, 0]; this.gearComp = [0, 0, 0]; this.bayMain = 0; this.baySide = [0, 0];
    this.overG = 0; this.stall = false; this.time = 0; this.maxG = 1; this.gearWarn = false;
    this.dmg = { engine: 0, wingL: 0, wingR: 0, tail: 0, leak: 0, fire: 0 }; this.lost = { wingL: false, wingR: false, tail: false }; this.gearLeg = [false, false, false]; this.impact = null; this.fx = []; this.ice = 0;
    this.prop = d.prop0 || 0; this.prop2 = d.prop20 || 0; this.onPad = false;
    this.mode = this.mode || 'normal'; this.rotor = 1; this.rotA = this.rotA || 0;
    if (mode === 'air') {
      this.pos = [0, 4000, 0]; this.q = qFromEuler(0, 0, 0); this.vel = [0, 0, -d.airSpeed];
      this.gear = 0; this.gearCmd = 0; this.throttle = 0.88; this.spool = 0.95;
      if (d.heli) { this.pos[1] = 900; this.gear = this.gearCmd = 1; this.throttle = 0.63; }
    } else {
      const mg = this.d.gear[1].p, ng = this.d.gear[0].p;
      const h = this.d.cg[1] - mg[1] - 0.12;
      const pit = Math.atan2(ng[1] - mg[1], Math.abs(mg[2] - ng[2])) * R2D * (ng[2] > mg[2] ? -1 : 1);   // works for nose-wheel and tail-wheel aircraft
      this.pos = [0, h + GROUND(0, d.rwyZ), d.rwyZ]; this.q = qFromEuler(0, -pit, 0); this.vel = [0, 0, 0];
      if (d.flapsOK) { this.flapCmd = 0.5; this.flaps = 0.5; }
    }
  }
  get mass() {
    let m = this.d.massEmpty + this.fuel + this.ammo * 0.26;
    for (const k in this.loadout) { const w = (MISSILES[k] || BOMBS[k]).mass; for (const v of this.loadout[k]) m += v * w; }
    return m;
  }
  worldPoint(pm) { return add(this.pos, qrot(this.q, sub(pm, this.d.cg))); }
  // velocity of a model-frame point in world
  pointVel(pm) { const r = qrot(this.q, sub(pm, this.d.cg)); const wm = qrot(this.q, fromStd(this.w)); return add(this.vel, cross(wm, r)); }

  aeroCoefs(alpha, beta, M) {
    const d = this.d, ad = alpha * R2D;
    let cl;
    const aa = Math.abs(ad);
    if (aa <= 90) cl = Math.sign(ad) * interp(d.clA, d.clV, aa) * (ad < 0 ? 0.72 : 1);
    else cl = -Math.sign(ad) * interp(d.clA, d.clV, 180 - aa) * 0.6;
    // compressibility on the linear part
    let fM = M < 1 ? 1 + 0.22 * M * M : 1.22 / Math.sqrt(1 + 1.4 * (M - 1));
    const lin = smooth(30, 18, aa);
    cl *= lerp(1, fM, lin);
    cl += d.dragAdd.flapCL * this.flaps * smooth(0, 0.6, Math.cos(alpha));
    cl *= Math.cos(beta);
    const sa = Math.sin(alpha);
    let cd = interp(d.cd0M, d.cd0V, M) + interp(d.kM, d.kV, M) * Math.min(cl * cl, 2.6)
      + 1.75 * sa * sa * smooth(0.3, 0.75, Math.abs(alpha)) + 0.5 * Math.sin(beta) ** 2;
    cd += this.gear * d.dragAdd.gear + this.flaps * d.dragAdd.flaps + this.airbrake * d.dragAdd.brake + this.bayMain * 0.012 + (this.baySide[0] + this.baySide[1]) * 0.003;
    if (this.gearBroken) cd += 0.02;
    const cy = -0.95 * beta;
    return { cl, cd, cy };
  }

  /* FCS: dynamic inversion; returns surface commands */
  fcs(inp, st) {
    const d = this.d, sp = inp.pitch, sr = inp.roll, sy = inp.yaw;
    if (this.mode === 'direct') {
      const ex = x => Math.sign(x) * (0.35 * Math.abs(x) + 0.65 * x * x);
      return { e: ex(sp), a: ex(sr), r: sy, tvc: ex(sp) * d.tvcMax * 0.6 };
    }
    const { V, qbar, alpha, beta, thrust, eu } = st;
    const Vs = Math.max(V, 40), g = G0;
    const nzg = Math.cos(eu.pitch) * Math.cos(eu.roll);
    const aLim = this.mode === 'post' ? d.alphaLimPS : d.alphaLim;
    let nzc;
    if (sp >= 0) nzc = nzg + sp * (d.nzMax - nzg); else nzc = nzg + sp * (nzg - d.nzMin);
    let qc = g * (nzc - nzg) / Vs;
    // alpha / G limiting (alpha_dot ~ q - g(nz-nzg)/V)
    const aDotBase = g * (this.nz - nzg) / Vs;
    qc = Math.min(qc, aDotBase + 2.6 * (aLim - alpha), g * (d.nzMax + 0.2 - nzg) / Vs + 0.6 * (d.nzMax - this.nz));
    qc = Math.max(qc, aDotBase + 2.6 * (-0.26 - alpha), g * (d.nzMin - 0.2 - nzg) / Vs + 0.6 * (d.nzMin - this.nz));
    qc = clamp(qc, -1.0, this.mode === 'post' ? 1.3 : 1.0);
    // power-approach mode with gear down: gentle pitch rates
    if (this.gear > 0.5) qc = clamp(qc, -0.2, this.onGround ? 0.1 : 0.25);
    // velocity-vector roll
    const ps = sr * d.pMax * lerp(1, 0.35, smooth(0.35, 1.0, Math.abs(alpha)));
    const ca = Math.cos(alpha), sa = Math.sin(alpha);
    let pc = ps * ca;
    let betaC = -sy * (V < 120 ? 0.25 : 0.12);
    let rc = ps * sa + g * Math.sin(eu.roll) * Math.cos(eu.pitch) / Vs * ca + 2.5 * (beta - betaC);
    if (this.onGround) { rc = 0; pc = sr * 0.5; }
    const [Ix, Iy, Iz] = d.I, w = this.w;
    const tp = 0.14, tq = 0.16, tr = 0.3;
    const dp = (pc - w[0]) / tp, dq = (qc - w[1]) / tq, dr = (rc - w[2]) / tr;
    // required moments incl. gyroscopic terms
    const Lr = Ix * dp - (Iy - Iz) * w[1] * w[2];
    const Mr = Iy * dq - (Iz - Ix) * w[2] * w[0];
    const Nr = Iz * dr - (Ix - Iy) * w[0] * w[1];
    const m0 = st.m0, S = d.S, qS = Math.max(qbar, 1) * S;
    const C = d.ctrl;
    let a = (Lr - m0[0]) / (qS * d.b * C.la);
    let e = (Mr - m0[1]) / (qS * d.c * C.me);
    let r = (Nr - m0[2] - qS * d.b * C.nda * clamp(a, -1, 1)) / (qS * d.b * C.nr);
    a = clamp(a, -1, 1); r = clamp(r, -1, 1);
    if (this.onGround && sp > 0) e = Math.max(e, sp * 0.9);   // on the wheels the pilot rotates with raw elevator (FBW can't see the gear reaction)
    const eSat = clamp(e, -1, 1);
    // thrust vectoring takes the remaining pitch moment
    let tvc = 0;
    const Mrem = Mr - m0[1] - qS * d.c * C.me * eSat;
    if (thrust > 1000 && d.tvcMax > 0) tvc = clamp(Math.asin(clamp(Mrem / (thrust * d.tvcArm), -1, 1)), -d.tvcMax, d.tvcMax);
    // also blend a little TVC with stabilator at low q
    tvc = clamp(tvc + eSat * d.tvcMax * 0.25 * smooth(20000, 4000, qbar), -d.tvcMax, d.tvcMax);
    return { e: eSat, a, r, tvc };
  }

  step(dt, inp) {
    if (this.crashed) return;
    const d = this.d; this.time += dt;
    if (d.heli) return this.stepHeli(dt, inp);
    if (d.vertical || d.spacecar) return this.stepRocket(dt, inp);
    // ---- systems ----
    this.gear = moveTo(this.gear, this.gearCmd, dt / 6.5);
    this.flaps = moveTo(this.flaps, this.flapCmd, dt / 3);
    this.airbrake = moveTo(this.airbrake, this.airbrakeCmd, dt / 1.2);
    this.brake = inp.brake ? 1 : 0;
    this.throttle = clamp(this.throttle, 0, 1.1);
    const run = this.fuel > 0 && this.engineOn !== false;
    const thr = run ? this.throttle : 0;
    const nT = 0.62 + 0.38 * Math.min(thr, 1);
    if (d.rocket) this.spool = 1;
    if (this.engineStart > 0) this.spool = moveTo(this.spool, 0.62, dt * 0.05);   // starter turning the engine up to idle
    this.spool = moveTo(this.spool, run ? nT : (this.engineStart > 0 ? this.spool : 0), dt * (nT > this.spool ? lerp(0.06, 0.2, (this.spool - 0.6) / 0.4) : 0.22));
    const abWant = d.hasAB && thr > 1.0 && this.spool > 0.97 ? (thr - 1.0) / 0.1 : 0;
    if (abWant > 0) this.abT += dt; else this.abT = 0;
    this.ab = moveTo(this.ab, this.abT > 0.7 ? abWant : 0, dt * 1.6);

    const ALT = this.orb ? 5e6 : this.pos[1];
    const A = atm(ALT);
    const qi = qconj(this.q);
    const wv = !this.orb && WIND ? WIND(this.pos) : null; this.windV = wv;
    const vb = toStd(qrot(qi, wv ? sub(this.vel, wv) : this.vel));
    const V = len(vb);
    const alpha = V > 2 ? Math.atan2(vb[2], vb[0]) : 0;
    const beta = V > 2 ? Math.asin(clamp(vb[1] / V, -1, 1)) : 0;
    const M = V / A.a, qbar = 0.5 * A.rho * V * V;
    this.alpha = alpha; this.beta = beta; this.mach = M; this.V = V; this.qbar = qbar;

    // engine thrust
    const sig = Math.pow(A.sigma, 0.78);
    const dryF = Math.pow(clamp((this.spool - 0.62) / 0.38, 0, 1), 1.6) * 0.95 + (this.spool > 0.55 ? 0.05 : 0);
    const lapD = sig * Math.max(0.2, 1 + 0.36 * M - 0.1 * M * M);
    const lapA = sig * Math.max(0.2, 1 + 0.52 * M - 0.155 * M * M);
    let T = dryF * d.Tmil * lapD + this.ab * (d.Tab - d.Tmil) * lapA;
    if (this.engFrac != null && !d.rocket && !d.propPower) T *= this.engFrac;   // twin-engine jets: only the engines that are running push
    if (d.rocket) T = this.fuel > 0 ? clamp(thr, 0, 1) * d.Tmil * (1 + 0.12 * (1 - Math.min(A.sigma, 1))) : 0;
    if (d.propPower) {   // piston engine + propeller: constant power to the critical altitude, propeller efficiency collapses near Mach 0.75
      const sc = atm(d.critAlt).sigma, pw = d.propPower * clamp(thr, 0, 1) * (ALT < d.critAlt ? 1 : Math.min(1, A.sigma / sc));
      const eta = 0.84 * (1 - smooth(0.6, 0.82, M));
      T = (this.fuel > 0 || d.noFuel) && this.engineOn !== false ? Math.min(d.propStatic * clamp(thr, 0, 1) * Math.min(1, A.sigma * 1.1), eta * pw / Math.max(V, 1)) : 0;
    }
    if (d.hyper) {
      const alt = ALT, air = 1 - smooth(45000, 65000, alt);
      T *= (1 + 0.35 * Math.min(M, 3)) * (1 - smooth(3.2, 4.6, M)) * Math.min(3, Math.pow(Math.max(Math.min(A.sigma, 1), 1e-6), -0.33)) * air;  // ram-boosted turbines (hold thrust better with altitude), then inlets close
      T += d.Tscram * smooth(1.6, 3.4, M) * (1 - smooth(11, 14, M)) * Math.pow(Math.min(A.sigma, 1), 0.3) * dryF * air; // scramjet
      T += d.Trocket * this.ab * smooth(11000, 24000, alt);           // rocket mode in thin air (afterburner detent)
    }
    const dm = this.dmg || { engine: 0, wingL: 0, wingR: 0, tail: 0, leak: 0, fire: 0 }, lost = this.lost || {};
    if (dm.fire > 0) { dm.fire += dt; dm.engine = Math.min(1, dm.engine + dt * 0.02); }
    T *= 1 - dm.engine * 0.92; if (dm.engine >= 1) T = 0;
    if (this.iceRate != null) this.ice = clamp((this.ice || 0) + this.iceRate * dt, 0, 1);
    this.thrust = T;
    const ff = d.propPower ? d.propPower * clamp(thr, 0, 1) * 8e-8 : dryF * d.Tmil * lapD * 2.12e-5 + this.ab * (d.Tab - d.Tmil) * lapA * 5.9e-5;
    this.fuelFlow = ff;
    if (!inp.infFuel && !d.noFuel) this.fuel = Math.max(0, this.fuel - ff * dt);
    if (dm.leak > 0 && !d.noFuel) this.fuel = Math.max(0, this.fuel - dm.leak * dt);

    const eu = eulerOf(this.q);
    // moment coefficients without controls
    const w = this.w, b = d.b, c = d.c, S = d.S;
    const Vd = Math.max(V, 15);
    const ph = w[0] * b / (2 * Vd), qh = w[1] * c / (2 * Vd), rh = w[2] * b / (2 * Vd);
    const supers = smooth(0.9, 1.3, M);
    const aa = Math.abs(alpha);
    const SB = d.stab;
    const Clb = SB.clb * Math.cos(alpha), Clp = SB.clp, Clr = 0.08 + 0.25 * Math.sin(alpha);
    const Cma = lerp(SB.cmaSub, SB.cmaSup, supers), Cmq = SB.cmq;
    const Cmdeep = -0.28 * Math.sin(alpha) * smooth(0.55, 1.1, aa) * Math.sign(1);
    const Cnb = SB.cnb * clamp(1.6 * Math.cos(alpha) - 0.6, -0.3, 1) * lerp(1, 0.55, smooth(1.2, 2.2, M));
    const Cnr = SB.cnr, Cnp = -0.04;
    const qSb = qbar * S * b, qSc = qbar * S * c;
    const tailK = lost.tail ? 0.08 : 1 - 0.6 * dm.tail;
    const m0 = lost.tail ? [qSb * (Clb * beta + Clp * ph), qSc * (0.04 + 0.06 * alpha + Cmq * 0.1 * qh), qSb * (-0.01 * beta + Cnr * 0.15 * rh)] : [
      qSb * (Clb * beta + Clp * ph + Clr * rh),
      qSc * (SB.cm0 + Cma * alpha + Cmq * qh + Cmdeep - 0.02 * this.flaps),
      qSb * (Cnb * beta + Cnr * rh + Cnp * ph)];

    const cmd = this.fcs(inp, { V, qbar, alpha, beta, thrust: T, eu, m0 });
    const rate = dt * 3.2;
    this.srf.e = moveTo(this.srf.e, cmd.e, rate);
    this.srf.a = moveTo(this.srf.a, cmd.a, rate);
    this.srf.r = moveTo(this.srf.r, cmd.r, rate);
    this.srf.tvc = moveTo(this.srf.tvc, cmd.tvc, dt * 1.4);
    this.srf.lef = moveTo(this.srf.lef, clamp(alpha / (25 * D2R), 0, 1), dt);
    const se = this.srf;
    // control effectiveness falls off deep in the stall
    const eff = lerp(1, 0.45, smooth(0.5, 1.1, aa));
    const mom = [
      m0[0] + qSb * (d.ctrl.la * se.a * eff + d.ctrl.ldr * se.r),
      m0[1] + qSc * d.ctrl.me * se.e * eff * tailK,
      m0[2] + qSb * (d.ctrl.nr * se.r * eff * tailK + d.ctrl.nda * se.a)];
    // aero forces (std body)
    const co = this.aeroCoefs(alpha, beta, M);
    let F = [0, 0, 0];
    if (V > 1) {
      const vh = scl(vb, 1 / V);
      const liftDir = norm(cross([0, 1, 0], vh));
      F = add(F, scl(vh, -co.cd * qbar * S));
      // each wing carries half the lift; a damaged or missing wing rolls the aircraft hard toward it
      const fL = lost.wingL ? 0 : 1 - 0.45 * dm.wingL, fR = lost.wingR ? 0 : 1 - 0.45 * dm.wingR;
      const iceK = 1 - 0.32 * (this.ice || 0);
      F = add(F, scl(liftDir, co.cl * qbar * S * (fL + fR) / 2 * iceK));
      if (this.ice > 0.01) F = add(F, scl(vh, -0.028 * this.ice * qbar * S));
      mom[0] += (fL - fR) / 2 * co.cl * qbar * S * b * 0.24;
      if (fL + fR < 2) F = add(F, scl(vh, -(2 - fL - fR) * 0.03 * qbar * S));
      F = add(F, [0, co.cy * qbar * S, 0]);
    }
    // thrust with vectoring
    const tv = se.tvc;
    F = add(F, [T * Math.cos(tv), 0, -T * Math.sin(tv)]);
    mom[1] += T * Math.sin(tv) * d.tvcArm;
    // reaction control: rate command, strongest where the air is thin
    if (d.rcs) {
      const rw = smooth(4000, 150, qbar);
      if (rw > 0) {
        const want = [inp.roll * 0.6, inp.pitch * 0.35, inp.yaw * 0.25];
        for (let k = 0; k < 3; k++) mom[k] += rw * clamp(d.I[k] * (want[k] - w[k]) / 0.6, -d.rcs[k], d.rcs[k]);
      }
      this.rcsW = rw;
    }

    // load factor (body -z accel excluding gravity)
    const mass = this.mass;
    this.nz = -F[2] / (mass * G0);
    // to world
    let Fw = qrot(this.q, fromStd(F));
    const gA = this.orb ? 0 : gravAt(ALT); this.g = gA;
    Fw[1] -= mass * gA;
    let Mw = mom.slice();

    // ---- ground contact ----
    this.onGround = false;
    if (this.gear > 0.97 && !this.gearBroken) {
      const steer = (Math.abs(inp.yaw) > 0.02 ? inp.yaw : 0) * lerp(0.6, 0.06, smooth(8, 45, V));
      const fwd = qrot(this.q, [0, 0, -1]);
      for (let i = 0; i < 3; i++) {
        const gp = d.gear[i];
        const wp = this.worldPoint(gp.p);
        const pen = GROUND(wp[0], wp[2]) - wp[1];
        if (this.gearLeg[i]) continue;
        if (pen <= 0) { this.gearComp[i] *= 0.9; continue; }
        this.onGround = true;
        let pv = this.pointVel(gp.p); if (GROUNDV) { const gv = GROUNDV(wp[0], wp[2]); if (gv) pv = sub(pv, gv); }
        if (pen > 0.5 || pv[1] < -5.5) { this.gearLeg[i] = true; this.fx.push({ type: 'gearBreak', leg: i, pos: wp }); continue; }
        this.gearComp[i] = pen;
        let Nf = Math.max(0, gp.k * pen - gp.c * pv[1]);
        // wheel rolling direction
        let rd = norm([fwd[0], 0, fwd[2]]);
        if (gp.nose) { const cs = Math.cos(steer), sn = Math.sin(steer); rd = [rd[0] * cs - rd[2] * sn, 0, rd[0] * sn + rd[2] * cs]; }
        const ld = [-rd[2], 0, rd[0]];
        const vr = dot(pv, rd), vl = dot(pv, ld);
        const mu = gp.nose ? 0.025 : 0.025 + this.brake * 0.55;
        const fr = -mu * Nf * clamp(vr / 0.4, -1, 1);
        const fl = -0.85 * Nf * clamp(vl / 0.35, -1, 1);
        const fg = [rd[0] * fr + ld[0] * fl, Nf, rd[2] * fr + ld[2] * fl];
        Fw = add(Fw, fg);
        const r = qrot(this.q, sub(gp.p, d.cg));
        const tw = cross(r, fg);
        Mw = add(Mw, toStd(qrot(qi, tw)));
        this.wheelSpin[i] += vr * dt / (gp.nose ? 0.32 : 0.5);
      }
    }
    // broken gear legs leave the strut stub to scrape along
    const hardPts = d.hard.concat(d.gear.filter((g, i) => this.gearLeg[i] || this.gear < 0.97).map(g => [g.p[0], g.p[1] + (d.cg[1] - g.p[1]) * 0.55, g.p[2]]));
    for (const hp of hardPts) {
      const wp = this.worldPoint(hp);
      if (wp[1] < GROUND(wp[0], wp[2])) {
        let pv = this.pointVel(hp); if (GROUNDV) { const gv = GROUNDV(wp[0], wp[2]); if (gv) pv = sub(pv, gv); } const vn = -pv[1];
        const fwdW = qrot(this.q, [0, 0, -1]), pitchDn = -fwdW[1];
        let sev, why;
        if (vn < 5 && V < 110 && Math.abs(eu.roll) < 0.7 && pitchDn < 0.3) {
          sev = 'slide';
          why = this.gearLeg.some(x => x) ? 'Gear collapsed — slid to a stop' : this.gear < 0.97 ? 'Belly landing' : 'Wingtip strike — slid off the runway';
        } else if (vn < 13 && V < 175 && pitchDn < 0.55) { sev = 'break'; why = 'Crash landing — the airframe broke apart'; }
        else { sev = 'destroy'; why = V > 200 && pitchDn > 0.3 ? 'Flew into the ground' : 'Crashed — the aircraft broke up on impact'; }
        this.crash(why, { sev, point: hp, vn, V, side: hp[0] < -0.5 ? 'L' : hp[0] > 0.5 ? 'R' : null });
        return;
      }
    }
    if (this.pos[1] < GROUND(this.pos[0], this.pos[2]) - 2) { this.crash('Crashed into the ground', { sev: 'destroy', vn: 50, V }); return; }

    // structural limits
    this.overG = this.nz > d.nzMax + 0.3 ? this.overG + dt : Math.max(0, this.overG - dt);
    if (CFG.realistic && !this.onGround) {
      const over = this.nz > d.nzMax * 1.5 || this.nz < d.nzMin * 2 || (this.overG > 2.5 && this.nz > d.nzMax * 1.22);
      if (over && !lost.wingL && !lost.wingR) {
        // the more loaded wing fails first: rolling adds lift to one side
        const side = Math.abs(w[0]) > 0.15 ? (w[0] > 0 ? 'L' : 'R') : (Math.random() < 0.5 ? 'L' : 'R');
        this.loseWing(side, 'Over-stressed — the ' + (side === 'L' ? 'left' : 'right') + ' wing tore off');
      }
      if (this.gear > 0.35 && V > d.gearSpeed * 1.45 && !this.gearBroken) { this.gearBroken = true; this.gearWarn = true; }
    }
    this.maxG = Math.max(this.maxG, this.nz);

    // ---- integrate ----
    const accW = scl(Fw, 1 / mass);
    this.vel = add(this.vel, scl(accW, dt));
    this.pos = add(this.pos, scl(this.vel, dt));
    const [Ix, Iy, Iz] = d.I;
    const dw = [
      (Mw[0] + (Iy - Iz) * w[1] * w[2]) / Ix,
      (Mw[1] + (Iz - Ix) * w[2] * w[0]) / Iy,
      (Mw[2] + (Ix - Iy) * w[0] * w[1]) / Iz];
    this.w = [w[0] + dw[0] * dt, w[1] + dw[1] * dt, w[2] + dw[2] * dt];
    const wm = fromStd(this.w);
    const dq = qmul(this.q, [wm[0], wm[1], wm[2], 0]);
    this.q = qnorm([this.q[0] + 0.5 * dq[0] * dt, this.q[1] + 0.5 * dq[1] * dt, this.q[2] + 0.5 * dq[2] * dt, this.q[3] + 0.5 * dq[3] * dt]);

    // pilot G tolerance (blackout/redout)
    this.nzF = lerp(this.nzF, this.nz, Math.min(1, dt * 4));
    const gx = this.nzF;
    this.gloc = 0;   // G-LOC blackout disabled
    this.stall = !this.orb && !this.onGround && qbar > 300 && (Math.abs(alpha) > (d.rcs ? 0.9 : 0.56) || (V < 60 && this.pos[1] > 5));
    // aerodynamic heating, plus a hypersonic term so the glow also builds on the way up (sandbox look)
    const flux = this.orb ? 0 : Math.min(8, Math.sqrt(A.rho) * Math.min(V, 2e4) ** 3 / 1.6e9) * (1 - smooth(120000, 160000, ALT)) + 1.5 * smooth(1000, 3000, V) * (1 - smooth(75000, 115000, ALT));
    this.heat = lerp(this.heat || 0, clamp(flux, 0, 1.6), Math.min(1, dt / 2.5));
  }
  /* ---------------- rocket model (Starship, Roadster) ---------------- */
  stepRocket(dt, inp) {
    const d = this.d, rz = CFG.realistic;
    this.gear = 1; this.gearCmd = 1; this.flaps = 0; this.ab = 0; this.spool = 1;
    if (this.prop == null) { this.prop = d.prop0 || 0; this.prop2 = d.prop20 || 0; }
    const ALT = this.orb ? 5e6 : this.pos[1], A = atm(ALT), qi = qconj(this.q);
    const thr = clamp(this.throttle, 0, 1); this.throttle = Math.min(this.throttle, 1);
    const vac = this.orb ? 1 : 1 - Math.min(A.sigma, 1);
    const run = this.engineOn !== false && (this.prop > 0 || inp.infFuel || d.noFuel);
    const T = run ? thr * (d.Tsl + (d.Tvac - d.Tsl) * vac) : 0, isp = d.ispSl + (d.ispVac - d.ispSl) * vac;
    if (T > 0 && !inp.infFuel && !d.noFuel) this.prop = Math.max(0, this.prop - T / (isp * 9.81) * dt);
    this.fuel = d.noFuel ? 1 : this.prop; this.thrust = T;
    const m = d.dry + this.prop + (d.carry ? this.prop2 : 0); this.massNow = m;
    const g = this.orb ? 0 : gravAt(ALT); this.g = g;
    const nose = qrot(this.q, [0, 0, -1]);
    // launch clamps: held on the mount until thrust exceeds weight
    if (this.onPad) {
      if (T > m * g * 1.02) { this.onPad = false; this.fx.push({ type: 'liftoff' }); }
      else { this.vel = [0, 0, 0]; this.w = [0, 0, 0]; this.onGround = true; this.V = 0; this.nz = 1; this.mach = 0; this.qbar = 0; this.alpha = 0; return; }
    }
    const wv = !this.orb && WIND ? WIND(this.pos) : null, va = wv ? sub(this.vel, wv) : this.vel, V = len(va);
    let F = scl(nose, T); F[1] -= m * g;
    const vb = qrot(qi, va), q5 = 0.5 * A.rho, side = d.len * 9 * 0.55, axial = d.spacecar ? 1.6 : 64 * 0.35;
    F = add(F, qrot(this.q, [-q5 * Math.abs(vb[0]) * vb[0] * side, -q5 * Math.abs(vb[1]) * vb[1] * side, -q5 * Math.abs(vb[2]) * vb[2] * axial]));
    // attitude: gimbal + RCS rates; holds attitude when the stick is centred
    const auth = (d.spacecar ? 1 : 0.35 + 0.65 * (T > 0 ? 1 : 0)) * (rz ? 0.8 : 1), k = d.rateK;
    const wDes = [inp.roll * k[0] * auth, inp.pitch * k[1] * auth, inp.yaw * k[2] * auth];
    // ---- landing legs ----
    this.onGround = false; let Mc = [0, 0, 0];
    for (const lp of d.legs) {
      const wp = this.worldPoint(lp), pen = GROUND(wp[0], wp[2]) - wp[1];
      if (pen <= 0) continue;
      if (WATER && WATER(wp[0], wp[2]) && !d.spacecar) { this.crash('Splashdown — the vehicle sank', { sev: 'break', vn: 5, V }); return; }
      this.onGround = true;
      let pv = this.pointVel(lp); if (GROUNDV) { const gv = GROUNDV(wp[0], wp[2]); if (gv) pv = sub(pv, gv); }
      if (pv[1] < (rz ? -7 : -12)) { this.crash(pv[1] < -25 ? 'Crashed into the ground' : 'Hard landing — the legs collapsed', { sev: pv[1] < -25 ? 'destroy' : 'break', vn: -pv[1], V }); return; }
      const kk = m * 9.81 / 0.25 / d.legs.length, cc = 2 * Math.sqrt(kk * m / d.legs.length);
      const N = Math.max(0, kk * pen - cc * pv[1]);
      const ph = [pv[0], 0, pv[2]], sp = len(ph), fr = sp > 1e-4 ? scl(ph, -Math.min(0.7 * N, sp / 0.3 * 0.7 * N) / sp) : [0, 0, 0];
      const fg = [fr[0], N, fr[2]];
      F = add(F, fg); Mc = add(Mc, cross(qrot(this.q, sub(lp, d.cg)), fg));
    }
    if (this.onGround && !d.spacecar && nose[1] < Math.cos(0.45)) { this.crash('Toppled over', { sev: 'break', vn: 3, V }); return; }
    for (const hp of d.hard) {
      const wp = this.worldPoint(hp);
      if (wp[1] < GROUND(wp[0], wp[2])) { const pv = this.pointVel(hp); this.crash(V > 80 ? 'Crashed — the vehicle broke up on impact' : 'Crash landing', { sev: V > 80 ? 'destroy' : 'break', point: hp, vn: -pv[1], V }); return; }
    }
    // ---- integrate ----
    const acc = scl(F, 1 / m);
    this.nz = dot(add(acc, [0, g, 0]), nose) / 9.81;
    this.vel = add(this.vel, scl(acc, dt)); this.pos = add(this.pos, scl(this.vel, dt));
    const Ib = [m * d.len * d.len / 12, m * d.len * d.len / 12, m * 4.5 * 4.5 / 2];   // long thin cylinder
    const Mstd = toStd(qrot(qi, Mc)), Is = [Ib[2], Ib[0], Ib[1]];
    let w = this.w.map((v, i) => v + (wDes[i] - v) * (1 - Math.exp(-dt * (this.onGround ? 1 : 2.5))));
    w = w.map((v, i) => v + Mstd[i] / Is[i] * dt);
    if (this.onGround) w = w.map(v => v * Math.exp(-dt * 3));
    this.w = w;
    const wm = fromStd(this.w), dq = qmul(this.q, [wm[0], wm[1], wm[2], 0]);
    this.q = qnorm([this.q[0] + 0.5 * dq[0] * dt, this.q[1] + 0.5 * dq[1] * dt, this.q[2] + 0.5 * dq[2] * dt, this.q[3] + 0.5 * dq[3] * dt]);
    this.V = V; this.mach = V / A.a; this.qbar = q5 * V * V; this.stall = false; this.gloc = 0;
    this.alpha = V > 5 ? Math.acos(clamp(dot(norm(va), nose), -1, 1)) : 0; this.beta = 0;
    this.nzF = lerp(this.nzF, this.nz, Math.min(1, dt * 4)); this.maxG = Math.max(this.maxG, this.nz);
    const flux = this.orb ? 0 : Math.min(8, Math.sqrt(A.rho) * Math.min(V, 2e4) ** 3 / 1.6e9) * (1 - smooth(120000, 160000, ALT));
    this.heat = lerp(this.heat || 0, clamp(flux, 0, 1.6), Math.min(1, dt / 2.5));
  }
  /* ---------------- rotorcraft model ---------------- */
  stepHeli(dt, inp) {
    const d = this.d, m = this.mass, rz = CFG.realistic;
    this.gear = 1; this.gearCmd = 1; this.flaps = 0; this.ab = 0;
    this.brake = inp.brake ? 1 : 0;
    const coll = clamp(this.throttle, 0, 1); this.throttle = Math.min(this.throttle, 1);
    const run = this.fuel > 0 && this.engineOn !== false && this.dmg.engine < 0.95;
    if (this.rotor == null) this.rotor = 1;
    const ALT = this.pos[1], A = atm(ALT), qi = qconj(this.q);
    const wv = WIND ? WIND(this.pos) : null; this.windV = wv;
    const va = wv ? sub(this.vel, wv) : this.vel, V = len(va), vh = Math.hypot(va[0], va[2]);
    // rotor speed: the engines hold 100 %; without power it decays unless the descent drives it (autorotation)
    const dscnt = Math.max(0, -va[1]);
    if (run) this.rotor = moveTo(this.rotor, 1, dt * (this.engineStart > 0 ? 0.04 : 0.12));
    else this.rotor = clamp(this.rotor + dt * (0.0045 * dscnt * (1 - coll * 0.6) - 0.03 * (0.25 + coll)), 0, 1.08);
    this.spool = this.engineOn === false && this.engineStart <= 0 ? 0.62 * Math.min(this.rotor, 1) : 0.62 + 0.38 * Math.min(this.rotor, 1);
    const up = qrot(this.q, [0, 1, 0]), eu = eulerOf(this.q);
    const hub = this.worldPoint(d.hub), agl = hub[1] - GROUND(hub[0], hub[2]);
    // rotor thrust: collective × rotor speed², with translational lift, ground cushion and vortex-ring loss
    let T = d.Tmax * coll * this.rotor * this.rotor * Math.pow(A.sigma, 0.9);
    T *= 1 + 0.15 * smooth(5, 20, vh) - 0.1 * smooth(70, 100, V);
    T *= 1 + 0.17 * (1 - smooth(3, 17, agl));
    if (rz && dscnt > 6 && vh < 14) T *= 1 - 0.45 * smooth(6, 12, dscnt) * (1 - smooth(6, 14, vh));
    this.thrust = T;
    let F = scl(up, T);
    F[1] -= m * gravAt(ALT);
    // fuselage drag (body frame: x side, y vertical, z fore-aft) and rotor heave damping
    const vb = qrot(qi, va), q5 = 0.5 * A.rho, CdA = [11, 6, 4.0];
    const Fb = [-q5 * Math.abs(vb[0]) * vb[0] * CdA[0], -q5 * Math.abs(vb[1]) * vb[1] * CdA[1] - m * 0.6 * vb[1] * this.rotor * (1 - smooth(8, 35, vh)), -q5 * Math.abs(vb[2]) * vb[2] * CdA[2]];
    F = add(F, qrot(this.q, Fb));
    // ---- attitude: cyclic and pedals command rates; in Sandbox a stability system levels the aircraft when you let go ----
    const lev = rz ? 0.35 : 1.6, sp = Math.abs(inp.pitch) > 0.05, sr = Math.abs(inp.roll) > 0.05;
    // Realistic: the cyclic commands rates with only a weak stability augmentation. Sandbox: the cyclic commands an attitude (full forward ≈ 24° nose down, full bank ≈ 35°)
    let qP = rz ? inp.pitch * 0.85 + (sp ? 0 : -(eu.pitch - 0.005) * lev) : (inp.pitch * 0.32 - eu.pitch) * 2.4;
    let qR = rz ? inp.roll * 1.35 + (sr ? 0 : -eu.roll * lev) : (inp.roll * 0.62 - eu.roll) * 2.6;
    if (!rz) { if (eu.pitch > 0.6) qP = Math.min(qP, -(eu.pitch - 0.6) * 4); if (eu.pitch < -0.6) qP = Math.max(qP, (-0.6 - eu.pitch) * 4); if (Math.abs(eu.roll) > 1.0) qR = -Math.sign(eu.roll) * (Math.abs(eu.roll) - 1.0) * 4; }
    const coord = smooth(15, 35, vh) * gravAt(ALT) * Math.tan(clamp(eu.roll, -1.2, 1.2)) / Math.max(V, 15);
    let qY = inp.yaw * lerp(1.1, 0.4, smooth(10, 50, vh)) + coord + (vh > 12 ? clamp(vb[0] / Math.max(V, 1), -1, 1) * 0.6 : 0);
    if (rz) { qY += ((coll - (this.collPrev ?? coll)) / Math.max(dt, 1e-3)) * 0.25; if (V > 88) qR -= 0.5 * smooth(88, 102, V); }   // torque kick; retreating blade stall rolls left
    this.collPrev = coll;
    const auth = Math.min(1, this.rotor * 1.15);
    const wDes = [qR * auth, qP * auth, qY * auth];
    // ---- ground contact on the three wheels ----
    this.onGround = false; let Mc = [0, 0, 0], wet = false;
    const fwdH = norm([qrot(this.q, [0, 0, -1])[0], 0, qrot(this.q, [0, 0, -1])[2]]), ldH = [-fwdH[2], 0, fwdH[0]];
    for (let i = 0; i < 3; i++) {
      const gp = d.gear[i], wp = this.worldPoint(gp.p), pen = GROUND(wp[0], wp[2]) - wp[1];
      if (pen <= 0) { this.gearComp[i] *= 0.9; continue; }
      if (WATER && WATER(wp[0], wp[2])) { wet = true; continue; }
      this.onGround = true; this.gearComp[i] = pen;
      let pv = this.pointVel(gp.p); if (GROUNDV) { const gv = GROUNDV(wp[0], wp[2]); if (gv) pv = sub(pv, gv); }
      if (pv[1] < (rz ? -5 : -7.5) || pen > 0.6) { this.crash(pv[1] < -10 ? 'Crashed — came down far too hard' : 'Hard landing — the landing gear collapsed', { sev: pv[1] < -10 ? 'destroy' : 'break', vn: -pv[1], V }); return; }
      const N = Math.max(0, gp.k * pen - gp.c * pv[1]);
      const vr = dot(pv, fwdH), vl = dot(pv, ldH);
      const mu = gp.nose ? 0.04 : 0.04 + Math.max(this.brake, coll < 0.25 ? 0.8 : 0) * 0.5;
      const fg = [fwdH[0] * -mu * N * clamp(vr / 0.4, -1, 1) + ldH[0] * -0.6 * N * clamp(vl / 0.35, -1, 1), N, fwdH[2] * -mu * N * clamp(vr / 0.4, -1, 1) + ldH[2] * -0.6 * N * clamp(vl / 0.35, -1, 1)];
      F = add(F, fg);
      Mc = add(Mc, cross(qrot(this.q, sub(gp.p, d.cg)), fg));
      this.wheelSpin[i] += vr * dt / 0.35;
    }
    if (wet && !this.onGround) { this.crash('Ditched in the sea', { sev: 'break', vn: dscnt, V }); return; }
    if (this.onGround && (Math.abs(eu.roll) > 0.55 || Math.abs(eu.pitch) > 0.5)) { this.crash('Dynamic rollover — the rotor blades hit the ground', { sev: 'break', vn: 2, V }); return; }
    for (const hp of d.hard) {
      const wp = this.worldPoint(hp);
      if (wp[1] < GROUND(wp[0], wp[2])) {
        let pv = this.pointVel(hp); if (GROUNDV) { const gv = GROUNDV(wp[0], wp[2]); if (gv) pv = sub(pv, gv); }
        const vn = -pv[1], rotorHit = hp[1] > 3.5;
        this.crash(rotorHit ? 'The rotor blades struck the ground' : vn > 9 || V > 40 ? 'Crashed — the helicopter broke up on impact' : 'Crash landing', { sev: vn > 12 || V > 50 ? 'destroy' : 'break', point: hp, vn, V });
        return;
      }
    }
    // ---- integrate ----
    const acc = scl(F, 1 / m);
    this.nz = dot(add(acc, [0, gravAt(ALT), 0]), up) / 9.81;
    this.vel = add(this.vel, scl(acc, dt));
    this.pos = add(this.pos, scl(this.vel, dt));
    const ground = this.onGround ? clamp(1 - T / (m * 9.81), 0, 1) : 0;
    const Mstd = toStd(qrot(qi, Mc)), Ib = d.I;
    let w = this.w.map((v, k) => v + (wDes[k] - v) * (1 - Math.exp(-dt * 5)) * (1 - ground * (k < 2 ? 1 : 0.9)));
    w = w.map((v, k) => v + Mstd[k] / Ib[k] * dt);
    if (ground > 0.3) w = w.map(v => v * Math.exp(-dt * 6 * ground));
    this.w = w;
    const wm = fromStd(this.w), dq = qmul(this.q, [wm[0], wm[1], wm[2], 0]);
    this.q = qnorm([this.q[0] + 0.5 * dq[0] * dt, this.q[1] + 0.5 * dq[1] * dt, this.q[2] + 0.5 * dq[2] * dt, this.q[3] + 0.5 * dq[3] * dt]);
    // instruments
    this.V = V; this.mach = V / A.a; this.qbar = q5 * V * V; this.g = gravAt(ALT);
    this.alpha = V > 15 ? Math.atan2(-vb[1], -vb[2]) : 0; this.beta = V > 3 ? Math.asin(clamp(vb[0] / V, -1, 1)) : 0;
    this.stall = false; this.gloc = 0; this.heat = 0; this.nzF = lerp(this.nzF, this.nz, Math.min(1, dt * 4)); this.maxG = Math.max(this.maxG, this.nz);
    this.fuel = Math.max(0, this.fuel - dt * (run ? 0.06 + 0.12 * coll : 0) * (inp.infFuel ? 0 : 1));
    this.rotA = ((this.rotA || 0) + dt * 27 * this.rotor) % (Math.PI * 2);
  }
  crash(why, info) {
    this.crashed = true; this.crashReason = why;
    this.impact = Object.assign({ sev: 'destroy', vn: 20, V: this.V || 0 }, info || {}, { vel: this.vel.slice(), w: this.w.slice() });
  }
  loseWing(side, why) {
    const k = side === 'L' ? 'wingL' : 'wingR';
    if (this.lost[k]) return;
    this.lost[k] = true; this.dmg.leak = Math.max(this.dmg.leak, 6);
    this.fx.push({ type: 'wingOff', side, why, vel: this.vel.slice(), w: this.w.slice() });
  }
  loseTail(why) { if (this.lost.tail) return; this.lost.tail = true; this.fx.push({ type: 'tailOff', why, vel: this.vel.slice() }); }
  // weapon damage: hull points plus, in Realistic mode, damage to a random part
  takeHit(n) {
    this.hp -= n;
    if (!CFG.realistic) return;
    const r = Math.random(), dm = this.dmg;
    if (r < 0.3) { dm.engine = Math.min(1, dm.engine + n * 0.18); if (dm.engine > 0.6 && !dm.fire && Math.random() < 0.5) dm.fire = 0.01; }
    else if (r < 0.75) { const k = r < 0.52 ? 'wingL' : 'wingR'; dm[k] += n * 0.22; dm.leak = Math.max(dm.leak, 1.5 + dm[k] * 6); if (dm[k] >= 1) this.loseWing(k === 'wingL' ? 'L' : 'R', 'The ' + (k === 'wingL' ? 'left' : 'right') + ' wing was shot off'); }
    else { dm.tail += n * 0.2; if (dm.tail >= 1) this.loseTail('The tail was shot off'); }
  }
}
function moveTo(x, t, r) { return x < t ? Math.min(t, x + r) : Math.max(t, x - r); }

/* ================= Missile ================= */
let MID = 1;
class Missile {
  constructor(type, pos, vel, dir, target, owner) {
    this.id = MID++; this.t = 0; this.d = MISSILES[type]; this.type = type;
    this.pos = pos.slice(); this.vel = vel.slice(); this.dir = norm(dir); this.target = target; this.owner = owner;
    this.mass = this.d.mass; this.alive = true; this.motor = false; this.g = 0; this.trail = []; this.lostReason = '';
  }
  step(dt, world) {
    const d = this.d; this.t += dt;
    const A = atm(this.pos[1]);
    const V = len(this.vel);
    const vh = V > 1 ? scl(this.vel, 1 / V) : this.dir;
    const M = V / A.a, q = 0.5 * A.rho * V * V;
    let thrust = 0;
    this.motor = this.t > d.delay && this.t < d.delay + d.burn;
    if (this.motor) { thrust = d.thrust; this.mass -= d.prop / d.burn * dt; }
    // guidance (no target: seeker searches its cone — 'maddog')
    let acmd = [0, 0, 0];
    if (!this.target && world && !(this.owner instanceof Drone) && this.t > d.delay + 0.25 && !this.lostReason) {
      this.search = (this.search || 0) - dt;
      if (this.search <= 0) {
        this.search = 0.25; let best = null;
        const rng = d.ir ? 7000 : 22000, cone = d.ir ? 40 * D2R : 30 * D2R;
        for (const dr of world.drones) { if (!dr.alive || dr.side === 'blue') continue; const r = sub(dr.pos, this.pos), R = len(r); if (R > rng) continue; const c = dot(scl(r, 1 / R), vh); if (c > Math.cos(cone) && (!best || c > best.c)) best = { dr, c }; }
        if (best) { this.target = best.dr; world.emit({ type: 'acquired', m: this }); }
      }
    }
    const tgt = this.target;
    if (this.t > d.delay + 0.15 && tgt && tgt.alive !== false) {
      const tp = tgt.pos, tv = tgt.vel;
      const r = sub(tp, this.pos), R = len(r);
      // seeker gimbal limit
      if (dot(norm(r), vh) < Math.cos(d.fov)) { this.target = null; this.lostReason = 'gimbal'; }
      else {
        const vr = sub(tv, this.vel);
        const Om = scl(cross(r, vr), 1 / (R * R));
        const Vc = -dot(vr, r) / R;
        // augmented true PN, N=4
        acmd = scl(cross(Om, vh), 4 * Math.max(Vc, 150));
        // gravity compensation perpendicular to velocity
        const gc = sub([0, G0, 0], scl(vh, vh[1] * G0));
        acmd = add(acmd, gc);
        acmd = sub(acmd, scl(vh, dot(acmd, vh)));
      }
    }
    const nmax = Math.min(d.gmax, d.clmax * q * d.area / (this.mass * G0));
    const am = len(acmd);
    if (am > nmax * G0) acmd = scl(acmd, nmax * G0 / am);
    this.g = len(acmd) / G0;
    const cl = len(acmd) * this.mass / Math.max(q * d.area, 1);
    const cdM = M < 0.9 ? d.cd : M < 1.2 ? d.cd * lerp(1, 1.75, (M - 0.9) / 0.3) : d.cd * lerp(1.75, 1.1, clamp((M - 1.2) / 2.3, 0, 1));
    const cdT = cdM * (this.motor ? 0.75 : 1) + d.k * cl * cl;
    const drag = cdT * q * d.area;
    let acc = add(acmd, scl(vh, (thrust - drag) / this.mass));
    acc[1] -= G0;
    if (this.t < d.delay) { acc = [0, -G0 * 0.4, 0]; }
    const p0 = this.pos.slice();
    this.vel = add(this.vel, scl(acc, dt));
    this.pos = add(this.pos, scl(this.vel, dt));
    this.dir = norm(this.vel);
    // fuze: closest approach this step
    if (this.target && this.target.alive !== false) {
      const tp = this.target.pos;
      const seg = sub(this.pos, p0), sl = dot(seg, seg);
      const tt = sl > 0 ? clamp(dot(sub(tp, p0), seg) / sl, 0, 1) : 0;
      const cp = add(p0, scl(seg, tt));
      if (len(sub(tp, cp)) < d.fuze) { this.alive = false; this.hit = this.target; this.detonate = cp; return; }
    }
    { const gh = GROUND(this.pos[0], this.pos[2]); if (this.pos[1] < gh) { this.alive = false; this.detonate = [this.pos[0], gh, this.pos[2]]; this.groundHit = true; return; } }
    if (this.t > d.life || (this.t > d.delay + d.burn + 2 && V < 180)) { this.alive = false; this.detonate = this.pos.slice(); this.selfDestruct = true; }
  }
}


/* ================= Bomb ================= */
class Bomb {
  constructor(type, pos, vel, q) { this.id = MID++; this.type = type; this.d = BOMBS[type]; this.pos = pos.slice(); this.vel = vel.slice(); this.dir = norm(vel); this.t = 0; this.alive = true; this.isBomb = true; this.q = q; }
  step(dt) {
    const d = this.d; this.t += dt;
    const A = atm(this.pos[1]); const V = len(this.vel);
    const drag = 0.5 * A.rho * V * V * d.cd * d.area;
    const vh = V > 1 ? scl(this.vel, 1 / V) : [0, -1, 0];
    this.vel = add(this.vel, scl(vh, -drag / d.mass * dt)); this.vel[1] -= G0 * dt;
    this.pos = add(this.pos, scl(this.vel, dt));
    this.dir = norm(this.vel);
    const gh = GROUND(this.pos[0], this.pos[2]);
    if (this.d.airburst && this.vel[1] < 0 && this.pos[1] - Math.max(gh, 0) < this.d.airburst) { this.alive = false; this.detonate = this.pos.slice(); this.airburst = true; }
    else if (this.pos[1] < gh) { this.alive = false; this.detonate = [this.pos[0], gh, this.pos[2]]; this.groundHit = true; }
    if (this.t > 200) this.alive = false;
  }
}
function predictImpact(pos, vel, type) {
  const d = BOMBS[type]; let p = pos.slice(), v = vel.slice(), t = 0;
  const dt = 0.1;
  for (let i = 0; i < 1500; i++) {
    const A = atm(p[1]); const V = len(v);
    const k = 0.5 * A.rho * V * d.cd * d.area / d.mass;
    v = [v[0] - v[0] * k * dt, v[1] - v[1] * k * dt - G0 * dt, v[2] - v[2] * k * dt];
    p = [p[0] + v[0] * dt, p[1] + v[1] * dt, p[2] + v[2] * dt]; t += dt;
    if (p[1] < GROUND(p[0], p[2])) return { p: [p[0], GROUND(p[0], p[2]), p[2]], t };
  }
  return null;
}
/* ================= Target drone ================= */
let DID = 1;
class Drone {
  constructor(seedPos, o = {}) { this.id = DID++; this.side = o.side || 'red'; this.kind = o.kind || 'su35'; this.combat = !!o.combat; this.respawn(seedPos); }
  respawn(around) {
    const a = Math.random() * Math.PI * 2, r = 9000 + Math.random() * 16000;
    this.center = [around[0] + Math.sin(a) * r, 0, around[2] - Math.cos(a) * r];
    this.center[1] = Math.max(2500 + Math.random() * 5000, GROUND(this.center[0], this.center[2]) + 1500);
    this.orbitR = 2500 + Math.random() * 4000;
    this.dirSign = Math.random() < 0.5 ? 1 : -1;
    this.ang = Math.random() * Math.PI * 2;
    this.speed = 210 + Math.random() * 60;
    this.pos = [this.center[0] + Math.cos(this.ang) * this.orbitR, this.center[1], this.center[2] + Math.sin(this.ang) * this.orbitR];
    this.hdg = this.ang + this.dirSign * Math.PI / 2;
    this.vel = [0, 0, 0]; this.q = [0, 0, 0, 1]; this.bank = 0; this.alive = true; this.hp = 9; this.dead = 0; this.flareT = 0; this.evade = 0; this.climb = 0;
    this.burn = false; this.wreck = false; this.missiles = this.side === 'blue' ? 4 : 3; this.fireT = this.side === 'blue' ? 4 + Math.random() * 6 : 9 + Math.random() * 8; this.gunT = 0; this.tgt = null; this.tgtT = 0; this.gone = false;
  }
  step(dt, world) {
    if (!this.alive) {
      this.dead += dt;
      this.vel[1] -= G0 * dt; this.vel = scl(this.vel, 1 - 0.15 * dt);
      this.pos = add(this.pos, scl(this.vel, dt));
      this.q = qnorm(qmul(this.q, qaxis([0, 0, 1], 2.2 * dt)));
      { const gh = GROUND(this.pos[0], this.pos[2]); if (this.pos[1] < gh) { if (this.vel[1] < -5 && !this.wreck) world.emit({ type: 'boom', pos: [this.pos[0], gh, this.pos[2]], size: 1.4, air: false }); this.pos[1] = gh; this.vel = [0, 0, 0]; } }
      if (this.dead > 14) { if (this.combat) this.gone = true; else this.respawn(world.player.pos); }
      return;
    }
    // ---------- decision ----------
    if (this.skill == null) this.skill = this.side === 'blue' ? 0.75 : 0.35 + Math.random() * 0.55;   // 0 rookie .. 1 ace
    const sk = this.skill, gh = GROUND(this.pos[0], this.pos[2]), agl = this.pos[1] - gh;
    let threat = null;
    for (const m of world.missiles) if (m.target === this && m.alive) { const R = len(sub(m.pos, this.pos)); if (R < 10000 && (!threat || R < threat.R)) threat = { m, R }; }
    let wantHdg = this.hdg, turnG = 2.2, wantClimb = (this.center[1] - this.pos[1]) * 0.002, thr = 0.42;
    this.state = 'patrol';
    if (threat && Math.random() < dt / (0.15 + 1.2 * (1 - sk)) + (this.reacted ? 1 : 0)) this.reacted = true;
    if (!threat) this.reacted = false;
    if (threat && this.reacted) {
      // missile defence: beam (notch) radar missiles while diving, break hard into IR missiles and dump flares
      this.state = 'defend-missile';
      const tm = sub(threat.m.pos, this.pos), mh = Math.atan2(tm[0], -tm[2]);
      if (!threat.m.d.ir) {
        const o1 = mh + Math.PI / 2, o2 = mh - Math.PI / 2;
        wantHdg = angDiff(o1, this.hdg) < angDiff(o2, this.hdg) ? o1 : o2;
        wantClimb = agl > 1500 ? -0.35 : 0; turnG = 5 + 3 * sk; thr = 1;
        // a good beam inside 6 km can break the radar lock (no chaff model: a skill roll while notching)
        const asp = Math.abs(wrapPi(mh - this.hdg)); if (threat.R < 6000 && Math.abs(asp - Math.PI / 2) < 0.35 && Math.random() < dt * 0.2 * sk) { threat.m.target = null; threat.m.lostReason = 'notched'; world.emit({ type: 'notched', pos: this.pos.slice() }); }
      } else {
        wantHdg = threat.R < 3500 ? mh + (wrapPi(mh - this.hdg) > 0 ? -1 : 1) * 1.2 : mh + Math.PI; turnG = 7.5 + 1.5 * sk; wantClimb = -0.15; thr = threat.R < 3500 ? 0.4 : 1;
        this.flareT -= dt;
        if (this.flareT <= 0 && threat.R < 6000) { this.flareT = 0.35 + (1 - sk) * 0.4; world.spawnFlare(this); }
      }
    } else if (this.route && this.route.length) {
      // scripted route (escorted bomber, transports): fly waypoint to waypoint at a set speed
      const wp = this.route[0], r = sub(wp, this.pos), hz = Math.hypot(r[0], r[2]);
      wantHdg = Math.atan2(r[0], -r[2]); wantClimb = clamp(Math.atan2(r[1], Math.max(hz, 500)), -0.2, 0.2); turnG = 1.6; thr = -1;
      this.speed = lerp(this.speed, this.routeSpeed || 230, Math.min(1, dt * 0.3));
      if (hz < 900) { this.route.shift(); world.emit({ type: 'routePoint', drone: this, left: this.route.length }); }
      this.state = 'route';
    } else if (this.combat && this.fight(dt, world)) {
      wantHdg = this.wHdg; wantClimb = this.wClimb; turnG = this.wG; thr = this.wThr; this.state = this.fState;
    } else if (this.side === 'blue' && world.wingOrder === 'form' && world.player && !world.player.crashed) {
      // formation on the player
      const P = world.player, slot = this.form || [-30 - 20 * (this.id % 3), 0, 20 + 15 * (this.id % 3)];
      const want = add(add(P.pos, qrot(P.q, slot)), scl(P.vel, 1.5)), r = sub(want, this.pos), hz = Math.hypot(r[0], r[2]);
      wantHdg = Math.atan2(r[0], -r[2]); wantClimb = clamp(Math.atan2(r[1], Math.max(hz, 50)), -0.4, 0.4);
      const close = len(sub(add(P.pos, qrot(P.q, slot)), this.pos));
      this.speed = lerp(this.speed, clamp(len(P.vel) + (close > 60 ? clamp(close * 0.25, -40, 90) * Math.sign(dot(r, P.vel) || 1) : 0), 120, 420), Math.min(1, dt * 0.8)); turnG = 5; thr = -1;
      this.state = 'form';
    } else {
      // orbit
      const tc = sub(this.pos, this.center);
      const ang = Math.atan2(tc[2], tc[0]);
      const tangent = ang + this.dirSign * Math.PI / 2;
      const rerr = (Math.hypot(tc[0], tc[2]) - this.orbitR) / this.orbitR;
      const tx = Math.cos(tangent) - Math.cos(ang) * rerr * 2, tz = Math.sin(tangent) - Math.sin(ang) * rerr * 2;
      wantHdg = Math.atan2(tx, -tz);
    }
    // terrain: never let the fight drag it into the ground
    if (agl < 900 && (wantClimb < 0.1 || this.climb < 0)) { wantClimb = Math.max(wantClimb, 0.25 + (900 - agl) / 1500); turnG = Math.min(turnG, 4); }
    // ---------- energy-based flight ----------
    // available G grows with speed (corner speed ~ 160 m/s); pulling G costs speed through induced drag
    const V = this.speed, gAero = Math.max(1.2, 9 * (V / 165) ** 2);
    const g = Math.min(turnG, gAero, 9);
    const dh = wrapPi(wantHdg - this.hdg);
    const maxRate = G0 * Math.sqrt(Math.max(0, g * g - 1)) / V;
    const rate = clamp(dh * 1.8, -maxRate, maxRate);
    const n = Math.sqrt(1 + (rate * V / G0) ** 2);
    this.hdg += rate * dt;
    if (thr >= 0) {
      const T = (this.kind === 'su35' ? 12.5 : 13.5) * (0.35 + 0.65 * thr);
      const acc = T - 4.6e-5 * V * V - (V > 310 ? 1.3e-4 * (V - 310) ** 2 : 0) - 9000 * n * n / Math.max(V * V, 1e3) - G0 * Math.sin(this.climb);
      this.speed = clamp(V + acc * dt, 95, 560);
    }
    const bankT = Math.atan(rate * V / G0);
    this.bank = lerp(this.bank, bankT, Math.min(1, dt * (2 + 2 * sk)));
    this.climb = lerp(this.climb, clamp(wantClimb, -0.7, 0.7), Math.min(1, dt * 1.2));
    const ch = Math.cos(this.climb);
    this.vel = [Math.sin(this.hdg) * this.speed * ch, Math.sin(this.climb) * this.speed, -Math.cos(this.hdg) * this.speed * ch];
    this.pos = add(this.pos, scl(this.vel, dt));
    if (this.pos[1] < gh + 120) { this.pos[1] = gh + 120; this.climb = 0.3; }
    this.q = qFromEuler(this.hdg * R2D, this.climb * R2D, this.bank * R2D);
    this.g = n;
  }
  /* dogfight AI (basic fighter manoeuvres):
     - picks a target (or follows wingman orders), reads the geometry: range, aspect, angle-off, who is behind whom
     - defensive when the bandit sits behind it: hard break toward the attacker, jinks (scissors) when close, unloads to regain speed
     - offensive: lead pursuit for guns, pure pursuit to point missiles, lag pursuit to avoid overshooting when closing fast
     - manages energy: extends to rebuild speed when slow, climbs when fast and neutral
     returns false when there is nothing to fight */
  fight(dt, world) {
    this.tgtT -= dt;
    const valid = t => t && (t === world.player ? !t.crashed && !t.orb : t.alive);
    if (this.tgtT <= 0 || !valid(this.tgt)) { this.tgt = world.pickTarget(this); this.tgtT = 2 + (1 - (this.skill || 0.5)) * 2; }
    const t = this.tgt; if (!valid(t)) return false;
    const sk = this.skill || 0.5;
    const r = sub(t.pos, this.pos), R = len(r), rn = scl(r, 1 / R);
    const fwd = norm(this.vel), tv = t.vel, tSpd = Math.max(1, len(tv)), tf = scl(tv, 1 / tSpd);
    const ata = Math.acos(clamp(dot(fwd, rn), -1, 1));            // my nose to the target
    const aot = Math.acos(clamp(dot(tf, scl(rn, -1)), -1, 1));    // target's nose to me (0 = pointing at me)
    const behindMe = dot(rn, fwd) < -0.2;
    const closure = -dot(sub(tv, this.vel), rn);
    let aim, G = 4.5 + 4 * sk, thr = 1, state = 'pursue';
    if (behindMe && aot < 0.7 && R < 3500) {
      // defensive: break into the attacker; jink when he is close and in gun range
      state = 'defend';
      const bh = Math.atan2(r[0], -r[2]);
      this.jink = (this.jink || 0) - dt;
      if (this.jink <= 0) { this.jinkDir = Math.random() < 0.5 ? -1 : 1; this.jink = 0.8 + Math.random() * 1.6; }
      const wh = R < 1000 && sk > 0.4 ? this.hdg + this.jinkDir * 1.5 : bh;
      this.wHdg = wh; this.wClimb = this.speed < 170 ? -0.3 : R < 1000 ? this.jinkDir * 0.3 : 0.1; this.wG = 9; this.wThr = 1;
      this.fState = state; this.fireLogic(dt, world, t, R, ata, fwd);
      return true;
    }
    if (this.speed < 150) this.extending = true; else if (this.speed > 230) this.extending = false;
    if (this.extending && !(R < 1500 && ata < 0.4)) {
      // too slow to fight: unload and extend
      state = 'extend'; G = 2; this.wClimb = -0.25;
      aim = add(this.pos, scl(fwd, 1000));
    } else {
      let lead;
      if (R < 1300 && closure > 60) { state = 'lag'; lead = -0.6; }       // lag pursuit: don't overshoot
      else if (R < 1500) { state = 'guns'; lead = clamp(R / 900, 0.3, 1.4) * (0.6 + 0.4 * sk); }
      else { state = R < 13000 ? 'pursue' : 'intercept'; lead = clamp(R / 700, 0, 6) * 0.5; }
      aim = add(t.pos, scl(tv, lead));
      if (R > 3000) aim = add(aim, scl(norm(cross(rn, [0, 1, 0])), ((this.id % 3) - 1) * Math.min(1500, R * 0.15)));   // wingmen spread out instead of stacking
      if (state === 'lag') aim = add(aim, scl(tf, -250));
      if (state === 'intercept' && this.speed > 260 && this.pos[1] < t.pos[1] + 1500) aim = add(aim, [0, 2500, 0]);   // climb for an altitude advantage
      if (aot > 2.5 && R < 2500) { state = 'merge'; aim = add(t.pos, scl(tf, -1500)); }   // head-on: aim for the bandit's tail after the pass (two-circle)
      // throttle for a good turning speed once the fight is close; full power to close the distance
      thr = state === 'lag' ? 0.3 : R < 9000 ? clamp((285 - this.speed) / 50 + 0.5, 0.15, 1) : 1;
    }
    const ra = sub(aim, this.pos), hz = Math.hypot(ra[0], ra[2]);
    this.wHdg = Math.atan2(ra[0], -ra[2]);
    if (state !== 'extend') this.wClimb = clamp(Math.atan2(ra[1], Math.max(hz, 200)), -0.55, 0.6);
    this.wG = G; this.wThr = thr; this.fState = state;
    this.fireLogic(dt, world, t, R, ata, fwd);
    return true;
  }
  fireLogic(dt, world, t, R, ata, fwd) {
    const sk = this.skill || 0.5;
    this.fireT -= dt; this.gunT -= dt;
    if (this.missiles > 0 && this.fireT <= 0 && R < 12000 && R > 1300 && ata < 0.3) {
      const type = R < 4500 ? 'aim9' : 'aim120';
      world.missiles.push(new Missile(type, add(this.pos, scl(fwd, 6)), this.vel, fwd, t, this));
      this.missiles--; this.fireT = 8 + Math.random() * 8 * (1.3 - sk);
      world.emit({ type: 'aiLaunch', side: this.side, target: t, pos: this.pos.slice(), kind: type, by: this });
    }
    if (R < 1100 && ata < 0.1 && this.gunT <= 0) {
      this.gunT = 0.08;
      const spread = 0.025 - sk * 0.012;
      const dir = norm(add(fwd, [(Math.random() - .5) * spread, (Math.random() - .5) * spread, (Math.random() - .5) * spread]));
      world.bullets.push({ pos: add(this.pos, scl(fwd, 8)), vel: add(this.vel, scl(dir, 1000)), sv: this.vel.slice(), t: 0, tracer: Math.random() < 0.5, ai: true });
      if (Math.random() < (0.12 + 0.2 * sk) * (1 - R / 1200) * (1 - ata / 0.12) * ((t.nz || t.g || 1) > 6 ? 0.5 : 1)) world.hitTarget(t, 0.7, this);
    }
  }
  damage(n, world, by) {
    if (!this.alive) return;
    this.hp -= n;
    if (this.hp <= 0) { this.alive = false; this.dead = 0; this.burn = true; world.onKill(this, by); }
  }
}
const wrapPi = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const angDiff = (a, b) => Math.abs(wrapPi(a - b));

/* ================= World ================= */
class World {
  constructor() {
    this.player = new Jet();
    this.bombs = [];
    this.missiles = []; this.bullets = []; this.flares = []; this.drones = []; this.events = [];
    this.lock = null; this.irTarget = null; this.weapon = 'aim120'; this.gunHeat = 0; this.gunAcc = 0; this.kills = 0;
    this.infAmmo = false; this.infFuel = false; this.time = 0; this.fireQueue = [];
    for (let i = 0; i < 4; i++) this.drones.push(new Drone(this.player.pos));
  }
  setPlane(data) { const m = this.player.mode; this.player = new Jet(data); this.player.mode = m; this.weapon = data.weapons[0]; this.lock = null; }
  reset(mode) {
    this.player.reset(mode); this.weapon = this.player.d.weapons[0]; this.bombs = []; this.missiles = []; this.bullets = []; this.flares = []; this.lock = null; this.fireQueue = [];
    for (const d of this.drones) d.respawn(this.player.pos);
  }
  emit(e) { this.events.push(e); }
  spawnFlare(dr) { this.flares.push({ pos: dr.pos.slice(), vel: add(scl(dr.vel, 0.6), [(Math.random() - 0.5) * 30, -20, (Math.random() - 0.5) * 30]), t: 0, heat: 1 }); this.emit({ type: 'flare', pos: dr.pos.slice() }); }
  onKill(dr, by) {
    const mine = !by || by === this.player;
    if (mine && dr.side !== 'blue') this.kills++;
    this.emit({ type: 'kill', drone: dr, pos: dr.pos.slice(), id: dr.id, side: dr.side, mine, by: by && by.kind });
  }
  pickTarget(dr) {
    if (dr.side === 'blue') {
      if (this.wingOrder === 'form') return null;
      if (this.wingOrder === 'attack' && this.lock && this.lock.alive) return this.lock;
      if (this.wingOrder === 'cover' && !this.player.crashed) {   // whoever threatens the player, else whoever is nearest to the player
        let b = null, bd2 = 1e12; for (const o of this.drones) if (o.alive && o.side === 'red') { const d = len(sub(o.pos, this.player.pos)) * (o.tgt === this.player ? 0.4 : 1); if (d < bd2) { bd2 = d; b = o; } }
        if (b) return b;
      }
    }
    let best = null, bd = 1e12;
    const consider = (t, w) => { const d = len(sub(t.pos, dr.pos)) * w; if (d < bd) { bd = d; best = t; } };
    if (dr.side === 'red') for (const o of this.drones) if (o.alive && o.vip && o.side !== dr.side) consider(o, 0.55);   // bombers are the priority target
    if (dr.side === 'red' && !this.player.crashed && !this.player.orb) consider(this.player, 0.9);
    for (const o of this.drones) if (o.alive && o.side !== dr.side && o.combat) consider(o, 1);
    return best;
  }
  hitTarget(t, n, by) { if (t === this.player) this.damagePlayer(n, by); else if (t.damage) t.damage(n, this, by); }
  damagePlayer(n, by) {
    const p = this.player; if (p.crashed) return;
    p.takeHit(n); this.emit({ type: 'playerHit', n, pos: p.pos.slice() });
    if (p.hp <= 0) { p.crash('Shot down' + (by && by.kind ? ' by a ' + (by.kind === 'su35' ? 'Su-35' : by.kind.toUpperCase()) : ''), { sev: 'air' }); this.emit({ type: 'boom', pos: p.pos.slice(), size: 0.9, air: true }); }
  }
  playerFlares() {
    const p = this.player; if (((p.flares || 0) <= 0 && !this.infAmmo) || (this.flareCd || 0) > 0) return false;
    this.flareCd = 0.35; if (!this.infAmmo) p.flares -= 2;
    for (let i = 0; i < 2; i++) this.flares.push({ pos: p.pos.slice(), vel: add(scl(p.vel, 0.6), [(Math.random() - 0.5) * 40, -25, (Math.random() - 0.5) * 40]), t: 0, heat: 1 });
    this.emit({ type: 'flare', pos: p.pos.slice() });
    return true;
  }
  targetsInCone(cone, range) {
    const p = this.player, f = qrot(p.q, [0, 0, -1]);
    let best = null;
    for (const d of this.drones) {
      if (!d.alive || d.side === 'blue') continue;
      const r = sub(d.pos, p.pos), R = len(r);
      if (R > range) continue;
      const c = dot(scl(r, 1 / R), f);
      if (c < Math.cos(cone)) continue;
      if (!best || c > best.c) best = { d, c, R };
    }
    return best;
  }
  cycleLock() {
    const p = this.player, f = qrot(p.q, [0, 0, -1]);
    const list = this.drones.filter(d => d.alive && d.side !== 'blue').map(d => { const r = sub(d.pos, p.pos), R = len(r); return { d, R, c: dot(scl(r, 1 / R), f) }; })
      .filter(o => o.R < 120000 && o.c > Math.cos(60 * D2R)).sort((a, b) => b.c - a.c);
    if (!list.length) { this.lock = null; return; }
    const i = list.findIndex(o => o.d === this.lock);
    this.lock = list[(i + 1) % list.length].d;
  }
  fireMissile() {
    const p = this.player, type = this.weapon;
    const slots = p.loadout[type];
    if (!slots) return false;
    let idx = slots.findIndex(v => v > 0);
    if (idx < 0 && !this.infAmmo) { this.emit({ type: 'empty' }); return false; }
    if (idx < 0) idx = 0;
    if (BOMBS[type]) {
      if ((this.lastDrop || -9) > this.time - 0.35) return false;
      this.lastDrop = this.time;
      if (!this.infAmmo) slots[idx] = 0;
      p.bayMainT = 2.5;
      this.fireQueue.push({ t: p.bayMain > 0.9 ? 0.05 : 0.6, type, idx, bomb: true });
      return true;
    }
    let tgt = null;
    if (type === 'aim120') { if (this.lock && this.lock.alive && this.inRadarCone(this.lock)) tgt = this.lock; }
    else tgt = this.irTarget;
    if (!tgt) this.emit({ type: 'maddog' });
    if (!this.infAmmo) slots[idx] = 0;
    if (type === 'aim120') p.bayMainT = 1.6; else { p.baySideT = p.baySideT || [0, 0]; p.baySideT[idx % 2] = 1.8; }
    this.fireQueue.push({ t: type === 'aim120' ? 0.32 : 0.55, type, idx, tgt });
    return true;
  }
  inRadarCone(t) { const p = this.player, r = sub(t.pos, p.pos), R = len(r); return R < 120000 && dot(scl(r, 1 / R), qrot(p.q, [0, 0, -1])) > Math.cos(70 * D2R); }
  launch(type, idx, tgt, bomb) {
    const p = this.player;
    const sts = p.d.stations[type] || [[0, -1.2, 0]]; const st = sts[idx % sts.length];
    if (bomb) {
      const b = new Bomb(type, p.worldPoint(st), add(p.vel, scl(qrot(p.q, [0, -1, 0]), 2.5)), p.q.slice());
      this.bombs.push(b); this.emit({ type: 'drop', bomb: b }); return;
    }
    const pos = p.worldPoint(st);
    const dirF = qrot(p.q, [0, 0, -1]);
    const down = qrot(p.q, [0, -1, 0]);
    const vel = add(p.vel, scl(down, type === 'aim120' ? 7 : 2));
    const m = new Missile(type, pos, vel, dirF, tgt, p);
    this.missiles.push(m);
    this.emit({ type: 'launch', missile: m });
  }
  gun(dt, firing) {
    const p = this.player;
    if (!firing || (p.ammo <= 0 && !this.infAmmo)) { this.gunSpin = Math.max(0, (this.gunSpin || 0) - dt * 3); return; }
    this.gunSpin = Math.min(1, (this.gunSpin || 0) + dt * 4);
    this.gunAcc += dt * 100 * this.gunSpin;
    const muzzle = p.worldPoint(p.d.gun);
    const f = qrot(p.q, [0, 0, -1]);
    while (this.gunAcc >= 1) {
      this.gunAcc -= 1;
      if (!this.infAmmo) p.ammo--;
      const disp = [(Math.random() - 0.5) * 0.007, (Math.random() - 0.5) * 0.007, (Math.random() - 0.5) * 0.007];
      const dir = norm(add(f, disp));
      this.bullets.push({ pos: add(muzzle, scl(p.vel, Math.random() * dt)), vel: add(p.vel, scl(dir, 1050)), sv: p.vel.slice(), t: 0, tracer: (this.bulletN = (this.bulletN || 0) + 1) % 3 === 0 });
      if (p.ammo <= 0 && !this.infAmmo) break;
    }
  }
  step(dt, inp) {
    this.time += dt;
    const p = this.player;
    if (this.preStep) this.preStep(dt);
    p.step(dt, Object.assign({ infFuel: this.infFuel }, inp));
    if (p.fx && p.fx.length) { for (const e of p.fx) this.emit(e); p.fx.length = 0; }
    if (p.crashed && !this.crashEmitted) { this.crashEmitted = true; this.emit({ type: 'crash', pos: p.pos.slice() }); }
    if (!p.crashed) this.crashEmitted = false;
    // bay doors
    p.bayMainT = Math.max(0, (p.bayMainT || 0) - dt);
    p.bayMain = moveTo(p.bayMain, p.bayMainT > 0 ? 1 : 0, dt / 0.35);
    p.baySideT = p.baySideT || [0, 0];
    for (let i = 0; i < 2; i++) { p.baySideT[i] = Math.max(0, p.baySideT[i] - dt); p.baySide[i] = moveTo(p.baySide[i], p.baySideT[i] > 0 ? 1 : 0, dt / 0.4); }
    for (let i = this.fireQueue.length - 1; i >= 0; i--) { const f = this.fireQueue[i]; f.t -= dt; if (f.t <= 0) { this.launch(f.type, f.idx, f.tgt, f.bomb); this.fireQueue.splice(i, 1); } }
    if (!p.crashed && p.d.gun) this.gun(dt, inp.gun); else this.gunSpin = 0;
    for (const b of this.bombs) { b.step(dt); if (!b.alive && b.detonate && b.d.nuke) { this.emit({ type: 'nuke', pos: b.detonate }); continue; } if (!b.alive && b.detonate) { this.emit({ type: 'boom', pos: b.detonate, size: b.d.yield, air: false, bomb: true }); for (const dr of this.drones) if (dr.alive && len(sub(dr.pos, b.detonate)) < 60 * b.d.yield) dr.damage(99, this); } }
    this.bombs = this.bombs.filter(b => b.alive);
    // IR seeker search
    const ir = this.weapon === 'aim9' ? (this.lock && this.lock.alive && this.coneOf(this.lock) < MISSILES.aim9.lockCone && len(sub(this.lock.pos, p.pos)) < MISSILES.aim9.range ? { d: this.lock } : this.targetsInCone(MISSILES.aim9.lockCone, MISSILES.aim9.range)) : null;
    this.irTarget = ir ? ir.d : null;
    if (this.lock && !this.lock.alive) this.lock = null;
    this.flareCd = Math.max(0, (this.flareCd || 0) - dt);
    for (const d of this.drones) d.step(dt, this);
    if (this.drones.some(d => d.gone)) this.drones = this.drones.filter(d => !d.gone);
    // flares
    for (const f of this.flares) { f.t += dt; f.vel[1] -= G0 * dt; f.vel = scl(f.vel, 1 - 0.8 * dt); f.pos = add(f.pos, scl(f.vel, dt)); f.heat = Math.max(0, 1 - f.t / 4); }
    this.flares = this.flares.filter(f => f.t < 4.5);
    // missiles
    for (const m of this.missiles) {
      // IR decoy
      if (m.target && ((m.d.ir && m.target instanceof Drone) || m.target === p)) {
        for (const f of this.flares) {
          if (f.t < 0.15 || f.t > 0.4 || f.seen === m.id) continue;
          f.seen = m.id;
          const fr = sub(f.pos, m.pos);
          if (len(fr) < 7000 && Math.random() < (m.target === p ? (m.d.ir ? 0.22 : 0.12) : 0.09)) { m.target = f; f.alive = true; this.emit({ type: 'decoyed' }); break; }
        }
      }
      m.step(dt, this);
      if (!m.alive) {
        if (m.hit && m.hit instanceof Drone) m.hit.damage(99, this, m.owner);
        else if (m.hit && m.hit === p) this.damagePlayer(m.type === 'aim9' ? 6 : 8, m.owner);
        this.emit({ type: 'boom', pos: m.detonate || m.pos, size: m.type === 'aim120' ? 1 : 0.8, air: (m.detonate || m.pos)[1] > 2 });
      }
    }
    this.missiles = this.missiles.filter(m => m.alive);
    // bullets
    const k = 0.00042;
    for (const b of this.bullets) {
      b.t += dt; const p0 = b.pos;
      const V = len(b.vel), rho = atm(b.pos[1]).rho / 1.225;
      b.vel = add(b.vel, scl(b.vel, -k * rho * V * dt)); b.vel[1] -= G0 * dt;
      b.pos = add(b.pos, scl(b.vel, dt));
      if (!b.ai) for (const d of this.drones) {
        if (!d.alive || d.side === 'blue') continue;
        const seg = sub(b.pos, p0), sl = dot(seg, seg);
        const tt = clamp(dot(sub(d.pos, p0), seg) / sl, 0, 1);
        if (len(sub(d.pos, add(p0, scl(seg, tt)))) < 6.5) { d.damage(1, this); b.dead = true; this.emit({ type: 'hit', pos: d.pos.slice() }); break; }
      }
      { const gh = GROUND(b.pos[0], b.pos[2]); if (b.pos[1] < gh) { b.dead = true; if (Math.random() < 0.35) this.emit({ type: 'impact', pos: [b.pos[0], gh, b.pos[2]] }); } }
    }
    this.bullets = this.bullets.filter(b => !b.dead && b.t < 4);
  }
  coneOf(t) { const p = this.player, r = norm(sub(t.pos, p.pos)); return Math.acos(clamp(dot(r, qrot(p.q, [0, 0, -1])), -1, 1)); }
  // crude launch zone estimate (m)
  dlz(type, t) {
    const p = this.player, d = MISSILES[type];
    const alt = (p.pos[1] + t.pos[1]) / 2;
    const base = type === 'aim120' ? 26000 : 7000;
    const r = sub(t.pos, p.pos), R = len(r);
    const closing = -dot(sub(t.vel, p.vel), scl(r, 1 / R));
    return Math.min(d.range, base * (1 + alt / 7000) * clamp(0.5 + p.V / 500, 0.5, 1.8) * clamp(1 + closing / 600, 0.45, 1.6));
  }
}

root.FM = { EFA, F15, YF23, AF1, setWind: f => { WIND = f; }, CFG, SHUTTLE, DARKSTAR, P51, M2000, gravAt, RE, F35, B2, BOMBS, Bomb, predictImpact, setGround: f => { GROUND = f; }, setGroundVel: f => { GROUNDV = f; }, setWater: f => { WATER = f; }, UH60, STARSHIP, STARSHIP2, ROADSTER, ground: (x, z) => GROUND(x, z), Jet, World, Missile, Drone, F22, MISSILES, atm, qrot, qmul, qconj, qnorm, qaxis, qFromEuler, eulerOf, add, sub, scl, dot, cross, len, norm, clamp, lerp, smooth, toStd, fromStd, D2R, R2D, G0 };
})(typeof window !== 'undefined' ? window : globalThis);
