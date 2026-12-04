/* Game layer: loop, input, cameras, effects, HUD, audio, menus. */
(function () {
'use strict';
const { qrot, qmul, qconj, qnorm, qaxis, eulerOf, add, sub, scl, dot, cross, len, norm, clamp, lerp, smooth, D2R, R2D, atm, MISSILES } = FM;
const M4 = R.M4;
const $ = id => document.getElementById(id);
const canvas = $('gl'), hud = $('hud'), ctx = hud.getContext('2d');
const DEBUG = /debug/.test(location.search);
const ON_GH = /github\.io$/.test(location.hostname) || /^\/Stratovant\//i.test(location.pathname);   // GitHub Pages copy

/* ---------------- settings ---------------- */
const QUAL = {
  low: { scale: 4, steps: 64, shadow: 0, bloom: 0, res: 0.8, trees: 30, label: 'Low' },
  medium: { scale: 3, steps: 96, shadow: 1, bloom: 1, res: 1.0, trees: 60, label: 'Medium' },
  high: { scale: 2, steps: 140, shadow: 1, bloom: 1, res: 1.0, trees: 100, label: 'High' },
  ultra: { scale: 2, steps: 200, shadow: 1, bloom: 1, res: 1.0, trees: 160, label: 'Ultra' }
};
const S = Object.assign({ quality: 'medium', coverage: 0.55, tod: 15.0, fcs: 'normal', units: 'metric', mouseStick: true, invert: false, infFuel: false, infAmmo: false, cirrus: 0.8, sens: 1 }, load());
function load() { try { return JSON.parse(localStorage.getItem('f22sbx') || '{}'); } catch (e) { return {}; } }
function save() { try { localStorage.setItem('f22sbx', JSON.stringify(S)); } catch (e) { } }

/* ---------------- world ---------------- */
const world = new FM.World();
let jet = world.player;
const FLAT = true;   // STRATOVANT 2: blank white floor (with open sea to the west for the fleet)
let started = false, paused = true, camMode = 'chase', time = 0;
let msgs = [], helpOn = false;
function msg(t, c) { msgs.push({ t, c: c || '#fff', a: 4 }); if (msgs.length > 5) msgs.shift(); }

/* ---------------- planes ---------------- */
const PLANES = {
  f22: { key: 'f22', data: FM.F22, label: 'F-22A Raptor', eye: [0, 1.66, -5.75], nozzles: [[-0.62, 0.3, 6.95], [0.62, 0.3, 6.95]], tips: [[-6.7, 0.6, 3.0], [6.7, 0.6, 3.0]], chase: [21, 2.6], shadowR: 15, muzzle: [1.66, 0.86, -1.6] },
  f35: { key: 'f35', data: FM.F35, label: 'F-35A Lightning II', eye: [0, 0.88, -6.75], nozzles: [[0, 0.15, 5.55]], tips: [[-6.4, 0.2, 2.0], [6.4, 0.2, 2.0]], chase: [19, 2.4], shadowR: 13, muzzle: [-1.1, 0.75, -5.0] },
  shuttle: { key: 'shuttle', data: FM.SHUTTLE, label: 'Space Shuttle', eye: [-0.62, 4.35, -11.4], nozzles: [], rockets: [[0, 3.7, 18.3], [-1.45, 1.5, 18.1], [1.45, 1.5, 18.1]], tips: [[-11.8, -0.3, 12], [11.8, -0.3, 12]], chase: [50, 7], shadowR: 26, muzzle: null },
  darkstar: { key: 'darkstar', data: FM.DARKSTAR, label: 'SR-72 Darkstar', legs: [{ nose: 1, p: [0, -3.0, -8], len: 2.42 }, { p: [-2.6, -3.0, 4], len: 1.77 }, { p: [2.6, -3.0, 4], len: 1.77 }], eye: [0, 1.04, -9.1], nozzles: [[-1.6, -0.45, 14.7], [1.6, -0.45, 14.7]], tips: [[-7.1, -0.2, 11], [7.1, -0.2, 11]], chase: [32, 3.6], shadowR: 18, muzzle: null },
  starship: { key: 'starship', data: FM.STARSHIP, label: 'Starship', gunName: '—', vertical: true, eye: [0, 3.2, -41], nozzles: [], tips: [[-9.8, 0, -40], [9.8, 0, -40]], chase: [190, 0], shadowR: 40, muzzle: [0, 0, -50] },
  roadster: { key: 'roadster', data: FM.ROADSTER, label: 'Tesla Roadster', gunName: '—', eye: [-0.38, 1.12, 0.25], nozzles: [], tips: [[-0.9, 0.5, 0], [0.9, 0.5, 0]], chase: [9, 1.4], shadowR: 3, muzzle: [0, 0.5, -2] },
  uh60: { key: 'uh60', data: FM.UH60, label: 'UH-60M Black Hawk', gunName: '—', heli: true, eye: [0.62, 2.3, -5.3], nozzles: [], tips: [[-8.0, 4.05, -2.67], [8.0, 4.05, -2.67]], chase: [24, 4.5], shadowR: 11, muzzle: [0, 1, -6] },
  p51: { key: 'p51', data: FM.P51, label: 'P-51D Mustang', gunName: '6× M2 .50 cal', eye: [0, 0.9, -0.45], nozzles: [], tips: [[-5.5, -0.4, -1.4], [5.5, -0.4, -1.4]], chase: [15, 2.4], shadowR: 9, muzzle: [2.3, -0.15, -1.9] },
  m2000: { key: 'm2000', data: FM.M2000, label: 'Mirage 2000-5', gunName: '2× DEFA 554 30 mm', eye: [0, 2.78, -6.55], nozzles: [[0, 2.05, 3.6]], tips: [[-4.5, 1.6, 1.2], [4.5, 1.6, 1.2]], chase: [19, 3.6], shadowR: 11, muzzle: [0.55, 1.5, -5.6] },
  efa: { key: 'efa', data: FM.EFA, label: 'Eurofighter Typhoon', gunName: 'BK-27 27 mm', eye: [0, 1.15, -6.6], nozzles: [[-0.55, 0.0, 4.95], [0.55, 0.0, 4.95]], tips: [[-5.4, 0, 1.5], [5.4, 0, 1.5]], chase: [18, 2.6], shadowR: 11, muzzle: [0.8, 0.5, -6.0] },
  f15: { key: 'f15', data: FM.F15, label: 'F-15E Strike Eagle', gunName: 'M61A1 20 mm', eye: [0, 1.32, -9.45], nozzles: [[-0.65, 0.25, 5.0], [0.65, 0.25, 5.0]], tips: [[-6.5, 0.2, -0.5], [6.5, 0.2, -0.5]], chase: [21, 2.8], shadowR: 13, muzzle: [1.6, 0.9, -4.5] },
  yf23: { key: 'yf23', data: FM.YF23, label: 'YF-23 Black Widow II', eye: [0, 1.05, -6.65], nozzles: [[-1.3, 0.7, 8.4], [1.3, 0.7, 8.4]], tips: [[-6.6, 0.4, 4.5], [6.6, 0.4, 4.5]], chase: [21, 2.6], shadowR: 14, muzzle: [1.0, 0.9, -6.0] },
  af1: { key: 'af1', data: FM.AF1, label: 'VC-25A Air Force One', eye: [-0.55, 4.35, -26.6], nozzles: [], tips: [[-32, 1.8, 12], [32, 1.8, 12]], chase: [105, 16], shadowR: 50, muzzle: null },
  b2: { key: 'b2', data: FM.B2, label: 'B-2A Spirit', eye: [-0.55, 1.05, -5.6], nozzles: [], tips: [[-26, 0.2, 4.2], [26, 0.2, 4.2]], chase: [62, 9], shadowR: 32, muzzle: null }
};
let plane = PLANES[S.plane] || PLANES.f22;
const GEN = { efa: { m: null, lift: 1.9 }, f15: { m: null, lift: 1.9 } };   // models with gearDown/gearUp nodes
let p51Model = null, m2kModel = null, yfModel = null, afModel = null, propAng = 0, fanAng = 0;
let ssModel = null, wakeModel = null, zrhModel = null, ZRH_PL = null, lastSunW = null, issModel = null, astroModel = null, uhModel = null, ddgModel = null;
let b2Model = null, su35Model = null, cvnModel = null, f35Model = null, stsModel = null, dsModel = null, gearModel = null, propsModel = null;
const WNAME = { aim120: 'AIM-120D AMRAAM', aim9: 'AIM-9X Sidewinder', gbu31: 'GBU-31 JDAM (900 kg)', gbu57: 'GBU-57 MOP (13.6 t)', b61: 'B61 NUCLEAR BOMB (340 kt)' };
const fetchAsset = async (urls) => { for (const u of urls) { try { const r = await fetch(u); if (r.ok) return r; } catch (e) { } } return null; };
const PLANE_ORDER = ['uh60', 'p51', 'f15', 'f22', 'yf23', 'f35', 'efa', 'm2000', 'b2', 'af1', 'darkstar', 'shuttle', 'starship'].filter(k => k === 'f22' || k === 'f35' || k === 'b2');
const PLANE_INFO = {
  starship: { role: 'Super heavy-lift launch vehicle', year: 2023, crew: '0–100', speed: 'orbital: 7.8 km/s', ceiling: 'Earth orbit, the Moon, Mars', engine: '33 Raptors on Super Heavy (74 MN) · 6 on Ship', arms: 'none', note: 'Launches from the Starbase pad. Shift = engines, W/S A/D Q/E steer. Space separates the stages; the booster flies back to the tower. P on the pad = launch autopilot into orbit.' },
  uh60: { role: 'Utility helicopter', year: 1974, crew: 4, speed: '294 km/h cruise · 357 km/h never-exceed', ceiling: '5,790 m', engine: '2× GE T700-GE-701D turboshaft, 2,000 shp each', arms: 'none (troop and cargo transport)', note: 'Helicopter: Shift / Z raise and lower the collective (about 62% to hover), W/S and A/D tilt the rotor (cyclic), Q/E pedals. In Sandbox it levels itself when you let go.' },
  p51: { role: 'Long-range escort fighter', year: 1940, crew: 1, speed: '703 km/h at 7,600 m', ceiling: '12,800 m', engine: 'Packard V-1650-7 Merlin, 1,490 hp', arms: '6× .50 cal M2 machine guns', note: 'Propeller fighter — it cannot go supersonic. Dive past Mach 0.75 and it starts to shake.' },
  f22: { role: 'Air superiority', year: 1997, crew: 1, speed: 'Mach 2.25 · 2,410 km/h', ceiling: '19,800 m', engine: '2× P&W F119, 156 kN with afterburner', arms: 'M61A2 20 mm, AIM-120D, AIM-9X', note: 'Thrust vectoring and supercruise.' },
  efa: { role: 'Swing-role canard delta', year: 1994, crew: 1, speed: 'Mach 2.0 · supercruise Mach 1.5', ceiling: '16,765 m', engine: '2× Eurojet EJ200, 90 kN with afterburner', arms: 'BK-27 27 mm, 6× AIM-120, 2× AIM-9', note: 'Unstable by design: snappy roll and very quick to point the nose.' },
  f15: { role: 'Dual-role strike fighter', year: 1986, crew: 2, speed: 'Mach 2.5 · 2,650 km/h', ceiling: '18,200 m', engine: '2× P&W F100-229, 129 kN with afterburner', arms: 'M61A1 20 mm, 4× AIM-120, 2× AIM-9, 4× GBU-31', note: 'Heavy hitter: air-to-air and bombs. Lots of fuel, lots of thrust.' },
  yf23: { role: 'Stealth air superiority prototype', year: 1990, crew: 1, speed: 'Mach 2.2 · supercruise Mach 1.6', ceiling: '19,800 m', engine: '2× P&W YF119, 156 kN with afterburner', arms: 'M61A1 20 mm, 4× AIM-120, 2× AIM-9 (internal)', note: 'Lost the ATF fly-off to the YF-22 — faster and stealthier, but no thrust vectoring.' },
  af1: { role: 'Presidential transport', year: 1987, crew: 26, speed: 'Mach 0.92 · 1,015 km/h', ceiling: '13,700 m', engine: '4× GE CF6-80C2, 252 kN each', arms: 'None (flares and jammers)', note: 'Heavy: plan your turns, use flaps (F) for takeoff and landing, and fly the ILS.' },
  f35: { role: 'Stealth multirole', year: 2006, crew: 1, speed: 'Mach 1.6 · 1,930 km/h', ceiling: '15,240 m', engine: 'P&W F135, 191 kN with afterburner', arms: 'GAU-22/A 25 mm, AIM-120D, AIM-9X', note: 'Also starts from the carrier.' },
  m2000: { role: 'Delta-wing multirole', year: 1978, crew: 1, speed: 'Mach 2.2 · 2,336 km/h', ceiling: '17,060 m', engine: 'SNECMA M53-P2, 95 kN with afterburner', arms: '2× DEFA 554 30 mm, 4 radar + 2 IR missiles', note: 'Tailless delta: bleeds speed fast in hard turns.' },
  b2: { role: 'Stealth strategic bomber', year: 1989, crew: 2, speed: '1,010 km/h', ceiling: '15,200 m', engine: '4× GE F118, 77 kN each', arms: 'GBU-31, GBU-57, B61 nuclear', note: 'Heavy and slow to respond. Plan your turns.' },
  darkstar: { role: 'Hypersonic demonstrator (concept)', year: 2022, crew: 1, speed: 'Mach 10+ · to orbit', ceiling: 'Space', engine: 'Turbine, scramjet and rocket', arms: 'None', note: 'Hold full afterburner to build to super boost.' },
  shuttle: { role: 'Orbiter', year: 1981, crew: 7, speed: '28,000 km/h in orbit', ceiling: 'Orbit', engine: '3× RS-25, 2.1 MN each', arms: 'None', note: 'Starts from the space station too.' }
};
const WSHORT = { aim120: 'AIM-120D', aim9: 'AIM-9X', gbu31: 'GBU-31', gbu57: 'GBU-57', b61: 'B61 NUKE' };
function selectWeapon(i) { const w = jet.d.weapons[i]; if (!w) return; world.weapon = w; msg(WNAME[w] + ' selected'); audio.click(); }
/* ---------------- showroom (menu plane carousel) ---------------- */
const SHOW = { on: true, t: 0, tr: null, base: null, cam: null };
function showroomBase() {
  if (!SHOW.base) { const x = 260, z = 1150; SHOW.base = [x, FM.ground(x, z) + 1700, z]; }
  return SHOW.base;
}
function showDist() { return Math.max(15, plane.chase[0] * 1.3); }
function showAxes() { const dir = norm([-0.62, 0.17, -0.77]), fwd = scl(dir, -1); return { dir, rt: norm(cross(fwd, [0, 1, 0])) }; }
function showroomStep(dt) {
  if (!jet) return;
  SHOW.t += dt;
  const B = showroomBase(), T = SHOW.t;
  let off = 0;
  if (SHOW.tr) {
    const tr = SHOW.tr; tr.k += Math.min(dt, 0.06) / 0.42;
    const e = x => x * x * (3 - 2 * x);
    if (tr.phase === 0) { off = -tr.dir * e(Math.min(tr.k, 1)); if (tr.k >= 1) { setPlane(tr.to); tr.phase = 1; tr.k = 0; updateShowUI(); off = tr.dir; } }
    else { off = tr.dir * (1 - e(Math.min(tr.k, 1))); if (tr.k >= 1) SHOW.tr = null; }
  }
  const d = showDist(), aspect = innerWidth / Math.max(1, innerHeight);
  const P = add(B, scl(showAxes().rt, off * d * 1.3 * aspect));
  jet.pos = P.slice(); jet.vel = [0, 0, 0]; jet.gear = 0; jet.gearCmd = 0; jet.throttle = 0.8; jet.ab = 0;
  jet.q = qFromEuler(0.06 * Math.sin(T * 0.37), 0.03 + 0.02 * Math.sin(T * 0.23), 0.035 * Math.sin(T * 0.29));
}
function qFromEuler(roll, pitch, yaw) { return FM.qFromEuler(yaw / D2R, pitch / D2R, roll / D2R); }
function showroomCam() {
  const B = showroomBase(), d = showDist(), aspect = innerWidth / Math.max(1, innerHeight);
  const { dir, rt } = showAxes();
  const C = add(B, scl(dir, d));
  const wide = innerWidth > 820, panel = wide ? 490 / innerWidth : 0, lift = wide ? -0.17 : -0.3;
  const tgt = add(B, add(scl(rt, -panel * d * Math.tan(31 * D2R) * aspect), [0, lift * d, 0]));
  camPos = C; camQ = quatFromDir(norm(sub(tgt, C)));
}
function showStep(dir) {
  if (SHOW.tr) return;
  const i = PLANE_ORDER.indexOf(S.plane || 'f22'), n = PLANE_ORDER.length;
  let j = i, guard = 0;
  do { j = (j + dir + n) % n; guard++; } while (!planeReady(PLANE_ORDER[j]) && guard < n);
  if (j === i) return;
  S.plane = PLANE_ORDER[j]; save();
  if (started) { updateShowUI(); audio.click && audio.click(); return; }   // paused mid-flight: pick now, it is used for the next start
  SHOW.tr = { dir, to: S.plane, phase: 0, k: 0 };
  audio.click && audio.click();
}
function planeReady(k) { if (GEN[k]) return !!GEN[k].m; return ({ starship: ssModel, roadster: rdModel, uh60: uhModel, yf23: yfModel, af1: afModel, p51: p51Model, m2000: m2kModel, f35: f35Model, b2: b2Model, darkstar: dsModel, shuttle: stsModel })[k] !== null || k === 'f22'; }
function updateShowUI() {
  const k = S.plane || 'f22', p = PLANES[k], I = PLANE_INFO[k] || {};
  const el = $('showroom'); if (!el) return;
  const i = PLANE_ORDER.indexOf(k);
  $('srIdx').textContent = String(i + 1).padStart(2, '0') + ' / ' + String(PLANE_ORDER.length).padStart(2, '0');
  $('srName').textContent = p.label; $('srRole').textContent = I.role + ' · ' + I.year;
  $('srPlate').innerHTML = [['Top speed', I.speed], ['Ceiling', I.ceiling], ['Powerplant', I.engine], ['Armament', I.arms], ['Crew', I.crew]].map(r => '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>').join('');
  $('srNote').textContent = started && k !== plane.key ? 'Choose a start in the Sortie list (or Campaign) to fly the ' + p.label + '. Resume keeps your ' + plane.label + '.' : (I.note || '');
  $('srDots').innerHTML = PLANE_ORDER.map((q, n) => '<i class="' + (n === i ? 'on' : '') + '"></i>').join('');
  el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap');
}
function setPlane(key) {
  plane = PLANES[key] || PLANES.f22; S.plane = plane.key; save();
  world.setPlane(plane.data); jet = world.player; jet.mode = S.fcs;
}

/* ---------------- input ---------------- */
const keys = {};
const inp = { pitch: 0, roll: 0, yaw: 0, brake: 0, gun: false };
const kb = { pitch: 0, roll: 0, yaw: 0 };
let mstick = [0, 0], look = { yaw: 0, pitch: 0, active: false }, zoom = 1, mouseDown = { l: false, r: false };
let thrHold = 0, absMouse = false;
document.addEventListener('pointerlockerror', () => { absMouse = true; });
function lockRaw() {   // raw (unaccelerated) mouse input where the browser offers it, plain pointer lock otherwise
  if (!canvas.requestPointerLock) return null;
  try { const r = canvas.requestPointerLock({ unadjustedMovement: true }); if (r && r.catch) return r.catch(() => canvas.requestPointerLock()); return r; } catch (e) { return canvas.requestPointerLock(); }
}
addEventListener('keydown', e => {
  if (e.__wpn) return;
  if (e.repeat && !['ShiftLeft', 'ShiftRight', 'KeyZ'].includes(e.code)) { keys[e.code] = true; return; }
  keys[e.code] = true;
  if (war && war.intro != null && ['Space', 'Enter', 'Escape', 'KeyV'].includes(e.code)) { e.preventDefault(); endIntro(); return; }
  if ((!started || paused) && !$('menu').classList.contains('hidden') && $('campaign').classList.contains('hidden') && !/INPUT|SELECT/.test((document.activeElement || {}).tagName || '') && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) { e.preventDefault(); showStep(e.code === 'ArrowLeft' ? -1 : 1); return; }
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  if (!started) return;
  if (e.code === 'Escape') { togglePause(); return; }
  if (paused) return;
  audio.resume();
  switch (e.code) {
    case 'KeyP': if (!e.shiftKey && (LAP || (jet.d.vertical && !jet.orb && jet.alt < 150000))) { lapToggle(); break; } autoNavToggle(e.shiftKey); break;
    case 'KeyO': if (AUTODOCK) { AUTODOCK = false; msg('Auto-dock off'); } else if (STA.pos && !STA.docked && !jet.orb && jet.alt > 100000 && dockGeom(jet).D < 4000) { AUTODOCK = true; autoNav = null; msg('Auto-dock engaged — lining up with the forward port', '#9fd4ff'); } else msg('Auto-dock works within 4 km of the space station', '#ffb04a'); break;
    case 'KeyY': atcRequest(); break;
    case 'Digit5': wingOrder('attack'); break;
    case 'Digit6': wingOrder('cover'); break;
    case 'Digit7': wingOrder('form'); break;
    case 'Digit8': if (!AST.on) wingOrder('free'); break;
    case 'KeyJ': if (world.playerFlares()) audio.click(); else if ((jet.flares || 0) <= 0) msg('Out of flares', '#ffb04a'); break;
    case 'KeyG': jet.gearCmd = jet.gearCmd > 0.5 ? 0 : 1; if (jet.onGround && jet.gearCmd === 0) { jet.gearCmd = 1; msg('Gear locked — weight on wheels', '#ffb04a'); } else msg(jet.gearCmd ? 'Gear down' : 'Gear up'); audio.click(); break;
    case 'KeyF': if (AST.on) { plantFlag(); break; } jet.flapCmd = jet.flapCmd >= 1 ? 0 : jet.flapCmd + 0.5; msg('Flaps ' + ['up', 'takeoff', 'landing'][jet.flapCmd * 2]); audio.click(); break;
    case 'KeyB': if (jet.alt > 100000) break; jet.airbrakeCmd = jet.airbrakeCmd ? 0 : 1; msg(jet.airbrakeCmd ? 'Speed brake out' : 'Speed brake in'); audio.click(); break;
    case 'Space': if (EJ && !AST.on) { ejPull(); break; } if (AST.on || EJ) break; if (!jet.crashed) { if (jet.d.starship === 1) { if (!doStage()) msg(jet.onPad ? 'Light the engines first (Shift)' : 'Cannot stage now', '#ffb04a'); break; } if (isF22() && !F22C.arm) { msg('Master arm is SAFE — flip MASTER ARM on the left console', '#ffb04a'); break; } if (world.fireMissile()) { } } break;
    case 'Digit1': selectWeapon(0); break;
    case 'Digit2': selectWeapon(1); break;
    case 'Digit3': if (jet.d.weapons.length > 2) selectWeapon(2); break;
    case 'Tab': selectWeapon((jet.d.weapons.indexOf(world.weapon) + 1) % jet.d.weapons.length); break;
    case 'KeyT': world.cycleLock(); if (world.lock) { msg('Radar lock'); audio.lockBeep(); } else msg('No target in radar cone', '#ffb04a'); break;
    case 'KeyV': if (AST.on) { camMode = camMode === 'cockpit' ? 'chase' : 'cockpit'; look.yaw = look.pitch = 0; zoom = 1; msg(camMode === 'cockpit' ? 'First person (helmet view)' : 'Third person'); break; } { const i = (CAMS.indexOf(camMode) + (e.shiftKey ? CAMS.length - 1 : 1)) % CAMS.length; camMode = CAMS[i]; look.yaw = look.pitch = 0; zoom = 1; flyby = null; msg('Camera: ' + CAMNAME[camMode]); } break;
    case 'KeyL': if (AST.on) { AST.lampMan = !helmetLampOn(); msg('Helmet lights ' + (AST.lampMan ? 'on' : 'off')); audio.click(); break; } S.fcs = jet.mode = { normal: 'post', post: 'direct', direct: 'normal' }[jet.mode]; save(); syncUI(); msg('Flight control: ' + fcsName(jet.mode)); break;
    case 'KeyM': S.ctrl = (S.ctrl || 'kbm') === 'kbm' ? 'kb' : 'kbm'; S.mouseStick = S.ctrl === 'kbm'; msg('Controls: ' + CTRL_NAME[S.ctrl]); if (false) S.mouseStick = !S.mouseStick; save(); syncUI(); msg('Mouse joystick ' + (S.mouseStick ? 'on' : 'off')); if (!S.mouseStick && document.pointerLockElement) document.exitPointerLock(); break;
    case 'KeyH': helpOn = !helpOn; break;
    case 'KeyR': if (jet.crashed || EJ) respawn(lastSpawn); break;
    case 'KeyU': if (!STA.docked) ejectPress(); break;
    case 'KeyK': evaToggle(); break;
    case 'Backspace': mstick = [0, 0]; break;
    case 'Digit0': jet.throttle = 0; break;
    case 'Digit9': if (!AST.on) jet.throttle = 1.1; break;
  }
});
addEventListener('keyup', e => { keys[e.code] = false; });
const CTRL_NAME = { kbm: 'Keyboard + mouse joystick', kb: 'Keyboard (mouse looks around)', pad: 'Gamepad', hotas: 'Flight stick (HOTAS)' };
const fcsName = m => ({ normal: 'Normal (G/AoA limited)', post: 'Post-stall (AoA limiter off)', direct: 'Direct (no FBW)' })[m];
canvas.addEventListener('mousedown', e => {
  if (!started || paused) return;
  audio.resume();
  if (e.button === 0) { mouseDown.l = true; if (!document.pointerLockElement) { try { const r = lockRaw(); if (r && r.catch) r.catch(() => { if (S.mouseStick) absMouse = true; }); } catch (err) { if (S.mouseStick) absMouse = true; } setTimeout(() => { if (!document.pointerLockElement && S.mouseStick) absMouse = true; }, 400); } }
  if (e.button === 2) mouseDown.r = true;
  if (e.button === 1) { mouseDown.m = true; e.preventDefault(); }   // middle button (scroll wheel press): free look on foot
});
addEventListener('mouseup', e => { if (e.button === 0) mouseDown.l = false; if (e.button === 2) mouseDown.r = false; if (e.button === 1) mouseDown.m = false; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
hud.addEventListener('contextmenu', e => e.preventDefault());
// mouse deltas without the spikes some browsers send with a captured mouse (one huge jump that snaps the view)
let mAvg = 8;
function mouseDelta(e) {
  const dx = e.movementX || 0, dy = e.movementY || 0, m = Math.hypot(dx, dy);
  if (e.__md) return e.__md;
  if (document.pointerLockElement && m > 120 && m > mAvg * 8) return (e.__md = [0, 0]);   // spike: ignore it
  mAvg = mAvg * 0.85 + Math.max(4, m) * 0.15; return (e.__md = [dx, dy]);
}
addEventListener('mousemove', e => {
  if (!started || paused) return;
  const locked = document.pointerLockElement === canvas;
  const freeLook = mouseDown.r || mouseDown.m || keys.KeyC || ((!S.mouseStick || AST.on || EJ) && locked);   // captured mouse looks around on foot, under the parachute, or without mouse flying
  if (freeLook && (locked || mouseDown.r || mouseDown.m)) {
    const [mdx, mdy] = mouseDelta(e); look.yaw -= mdx * 0.004; look.pitch -= mdy * 0.004;
    look.pitch = clamp(look.pitch, -1.4, 1.4); look.active = true;
  } else if (S.mouseStick && !locked && absMouse && !mouseDown.r) {
    mstick[0] = clamp((e.clientX - innerWidth / 2) / (innerWidth * 0.3) * S.sens, -1, 1);
    mstick[1] = clamp((e.clientY - innerHeight / 2) / (innerHeight * 0.3) * S.sens * (S.invert ? -1 : 1), -1, 1);
  } else if (S.mouseStick && locked) {
    mstick[0] = clamp(mstick[0] + e.movementX * 0.0022 * S.sens, -1, 1);
    mstick[1] = clamp(mstick[1] + e.movementY * 0.0022 * S.sens * (S.invert ? -1 : 1), -1, 1);
  }
});
addEventListener('wheel', e => { if (!started || paused) return; const space = jet.alt > 60000 && camMode === 'chase'; const k = zoom > 2 ? 1.3 : 1.1; zoom = clamp(zoom * (e.deltaY > 0 ? k : 1 / k), 0.35, space ? 4e5 : 1.6); }, { passive: true });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && started && !paused && S.mouseStick) { mstick = [0, 0]; } });

function readInput(dt) {
  const k = c => keys[c] ? 1 : 0;
  const tp = (k('KeyS') + k('ArrowDown')) - (k('KeyW') + k('ArrowUp'));
  const tr = (k('KeyD') + k('ArrowRight')) - (k('KeyA') + k('ArrowLeft'));
  const ty = k('KeyE') - k('KeyQ');
  const ramp = (v, t, up, dn) => t !== 0 ? clamp(v + Math.sign(t - v) * Math.min(Math.abs(t - v), up * dt), -1, 1) : v - Math.sign(v) * Math.min(Math.abs(v), dn * dt);
  kb.pitch = ramp(kb.pitch, clamp(tp, -1, 1), 2.6, 4); kb.roll = ramp(kb.roll, clamp(tr, -1, 1), 4, 6); kb.yaw = ramp(kb.yaw, ty, 3, 4);
  if (!absMouse || document.pointerLockElement) mstick = [mstick[0] * Math.exp(-dt * 0.8), mstick[1] * Math.exp(-dt * 0.8)];
  let gp = { p: 0, r: 0, y: 0 };
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const scheme = S.ctrl || 'kbm';
  for (const g of (scheme === 'pad' || scheme === 'hotas') ? pads : []) {
    if (!g || !g.connected) continue;
    const dz = v => Math.abs(v) < 0.08 ? 0 : (v - Math.sign(v) * 0.08) / 0.92;
    if (scheme === 'hotas') {
      // flight stick: X/Y = roll/pitch, chosen axes for rudder (twist or pedals) and the throttle lever
      const b = i => g.buttons[i] && g.buttons[i].pressed;
      gp.r = dz(g.axes[0] || 0); gp.p = dz(g.axes[1] || 0) * (S.invert ? -1 : 1);
      const ra = +(S.hRud != null ? S.hRud : 5), ta = +(S.hThr != null ? S.hThr : 2);
      if (ra >= 0 && g.axes[ra] != null) gp.y = dz(g.axes[ra]);
      if (ta >= 0 && g.axes[ta] != null) { let v = (1 - g.axes[ta]) / 2; if (S.hThrInv) v = 1 - v; jet.throttle = v > 0.93 ? 1 + (v - 0.93) / 0.07 * 0.1 : v / 0.93; }
      gp.gun = b(0);
      padEdge(g, 1, () => world.fireMissile()); padEdge(g, 2, () => { if (world.playerFlares()) audio.click(); }); padEdge(g, 3, () => world.cycleLock());
      padEdge(g, 4, () => selectWeapon((jet.d.weapons.indexOf(world.weapon) + 1) % jet.d.weapons.length)); padEdge(g, 5, () => { jet.gearCmd = jet.gearCmd > 0.5 ? 0 : 1; });
      padEdge(g, 6, () => cycleCam()); padEdge(g, 7, () => { jet.flapCmd = jet.flapCmd >= 1 ? 0 : jet.flapCmd + 0.5; });
      // hat switch (POV) usually arrives as axis 9 on Windows, or buttons 12-15: look around
      const hat = g.axes[9];
      if (hat != null && hat <= 1.01) { const k = Math.round((hat + 1) / 2 * 7) & 7, d = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]][k]; look.yaw -= d[0] * dt * 1.8; look.pitch = clamp(look.pitch + d[1] * dt * 1.8, -1.4, 1.4); look.active = true; }
      else { const hb = i => g.buttons[i] && g.buttons[i].pressed; const hx = (hb(15) ? 1 : 0) - (hb(14) ? 1 : 0), hy = (hb(12) ? 1 : 0) - (hb(13) ? 1 : 0); if (hx || hy) { look.yaw -= hx * dt * 1.8; look.pitch = clamp(look.pitch + hy * dt * 1.8, -1.4, 1.4); look.active = true; } }
      break;
    }
    gp.r = dz(g.axes[0]); gp.p = dz(g.axes[1]) * (S.invert ? -1 : 1);
    const b = i => g.buttons[i] && g.buttons[i].pressed;
    gp.y = (b(5) ? 1 : 0) - (b(4) ? 1 : 0);
    const lt = g.buttons[6] ? g.buttons[6].value : 0, rt = g.buttons[7] ? g.buttons[7].value : 0;
    jet.throttle = clamp(jet.throttle + (rt - lt) * dt * 0.5, 0, 1.1);
    if (Math.abs(g.axes[2] || 0) > 0.15 || Math.abs(g.axes[3] || 0) > 0.15) { look.yaw -= dz(g.axes[2]) * dt * 2; look.pitch = clamp(look.pitch - dz(g.axes[3]) * dt * 2, -1.4, 1.4); look.active = true; }
    padEdge(g, 0, () => world.fireMissile()); padEdge(g, 1, () => { jet.gearCmd = jet.gearCmd > 0.5 ? 0 : 1; }); padEdge(g, 3, () => { camMode = camMode === 'chase' ? 'cockpit' : 'chase'; });
    padEdge(g, 12, () => world.cycleLock()); padEdge(g, 8, () => selectWeapon((jet.d.weapons.indexOf(world.weapon) + 1) % jet.d.weapons.length));
    padEdge(g, 9, () => togglePause());
    gp.gun = b(2);
    break;
  }
  const ex = v => Math.sign(v) * Math.pow(Math.abs(v), 1.5);
  const ms = scheme === 'kbm' ? mstick : [0, 0];
  inp.pitch = clamp(kb.pitch + ex(ms[1]) + gp.p, -1, 1);
  inp.roll = clamp(kb.roll + ex(ms[0]) + gp.r, -1, 1);
  inp.yaw = clamp(kb.yaw + gp.y, -1, 1);
  inp.brake = keys.KeyN ? 1 : 0;
  inp.gun = mouseDown.l || keys.ControlLeft || !!gp.gun;
  if (isF22() && !F22C.arm) inp.gun = false;
  if (war && war.intro != null) { inp.pitch = inp.roll = inp.yaw = 0; inp.gun = false; jet.throttle = 0.9; return; }
  // throttle with afterburner detent
  const up = keys.ShiftLeft || keys.ShiftRight, dn = keys.KeyZ;
  if (up) {
    if (jet.throttle < 1) { jet.throttle = Math.min(1, jet.throttle + dt * 0.45); thrHold = 0; }
    else { thrHold += dt; if (thrHold > 0.35) jet.throttle = Math.min(1.1, jet.throttle + dt * 0.25); }
  } else thrHold = 0;
  if (dn) jet.throttle = Math.max(0, jet.throttle - dt * 0.5);
  if (!jet.d.hasAB && !jet.d.rocket && jet.throttle > 1) jet.throttle = 1;   // no afterburner on this aircraft
  const holdLook = (AST.on || EJ) && (document.pointerLockElement === canvas || (AST.on && camMode !== 'cockpit'));   // on foot / under the chute the captured mouse aims: the view stays where it is put
  if (!(mouseDown.r || keys.KeyC) && !holdLook && look.active && !padLooking()) { look.yaw *= Math.exp(-dt * 6); look.pitch *= Math.exp(-dt * 6); if (Math.abs(look.yaw) + Math.abs(look.pitch) < 0.002) { look.yaw = look.pitch = 0; look.active = false; } }
}
const padPrev = {};
function padEdge(g, i, fn) { const p = !!(g.buttons[i] && g.buttons[i].pressed); if (p && !padPrev[i]) fn(); padPrev[i] = p; }
function padLooking() { const pads = navigator.getGamepads ? navigator.getGamepads() : []; for (const g of pads) if (g && g.connected && (Math.abs(g.axes[2] || 0) > 0.15 || Math.abs(g.axes[3] || 0) > 0.15)) return true; return false; }

/* ---------------- part animation ---------------- */
const H = (p, ax, an) => M4.hinge(p, norm(ax), an);
const PIV = (() => {
  const L = (a, b) => ({ p: a, ax: sub(b, a) });
  const mir = o => ({ p: [-o.p[0], o.p[1], o.p[2]], ax: [-o.ax[0], o.ax[1], o.ax[2]] });
  const AL = L([-4.57, 0.61, 3.98], [-5.96, 0.57, 3.56]), FL = L([-2.07, 0.65, 4.23], [-4.57, 0.62, 3.42]), RL = L([-1.7, 1.23, 5.8], [-3.19, 3.8, 4.77]);
  return { AL, AR: mir(AL), FL, FR: mir(FL), RL, RR: mir(RL) };
})();
function partsFor(st) {
  // st: {e,a,r,tvc,flap,ab,gear,gearDoor,bayMain,baySide:[l,r],gunDoor,gunRot,wheel:[n,l,r],stick:[p,r]}
  const g = st.gear, gu = 1 - g;
  const noseR = H([0, 0.14, -4.47], [1, 0, 0], gu * 1.72);
  const mainL = H([-1.55, 0.1, 1.45], [1.1, -0.34, 0.33], gu * 1.75);
  const mainR = H([1.55, 0.1, 1.45], [1.1, 0.34, -0.33], gu * 1.75);
  const door = st.gearDoor;
  const map = {
    elevator_l: () => H([0, 0.82, 6.15], [1, 0, 0], -st.e * 0.42),
    elevator_r: () => H([0, 0.26, 5.47], [1, 0, 0], -st.tvc * 0.9),
    aileron_l: () => H(PIV.AL.p, PIV.AL.ax, -st.a * 0.44 + st.ab * 0.55),
    aileron_r: () => H(PIV.AR.p, PIV.AR.ax, -(st.a * 0.44 + st.ab * 0.55)),
    wingflap_l: () => H(PIV.FL.p, PIV.FL.ax, -st.flap * 0.6 - st.a * 0.3 - st.ab * 0.45),
    wingflap_r: () => H(PIV.FR.p, PIV.FR.ax, -(-st.flap * 0.6 + st.a * 0.3 - st.ab * 0.45)),
    rudder: () => H(PIV.RL.p, PIV.RL.ax, st.r * 0.5 - st.ab * 0.42),
    'rudder.001': () => H(PIV.RR.p, PIV.RR.ax, st.r * 0.5 + st.ab * 0.42),
    gear_f: () => noseR,
    'wheel_lf.child.001': () => M4.mul(noseR, H([0, -1.27, -4.38], [1, 0, 0], -st.wheel[0])),
    gear_lm1: () => mainL,
    gear_rm1: () => mainR,
    'wheel_lr.child.002': () => M4.mul(mainL, H([-1.92, -0.98, 1.54], [1, 0, 0], -st.wheel[1])),
    'wheel_lr.child.003': () => M4.mul(mainR, H([1.88, -0.98, 1.54], [1, 0, 0], -st.wheel[2])),
    gear_door_fl: () => H([-0.3, -0.15, -4.9], [0, 0, 1], (1 - door) * 1.5),
    gear_door_fr: () => H([0.3, -0.15, -4.9], [0, 0, 1], -(1 - door) * 1.5),
    gear_door_rl1: () => H([-2.29, 0.45, 1.5], [0, 0, 1], (1 - door) * 1.45),
    gear_door_rr1: () => H([2.29, 0.45, 1.5], [0, 0, 1], -(1 - door) * 1.45),
    door_hatch_l: () => H([-1.2, -0.35, 0], [0, 0, 1], -st.bayMain * 1.65),
    door_hatch_r: () => H([1.2, -0.35, 0], [0, 0, 1], st.bayMain * 1.65),
    door_dside_r: () => H([-1.81, 0.36, 0], [0, 0, 1], -st.baySide[0] * 1.75),
    door_pside_r: () => H([1.81, 0.36, 0], [0, 0, 1], st.baySide[1] * 1.75),
    bonnet: () => M4.trans([-st.baySide[0] * 0.55, -st.baySide[0] * 0.22, 0]),
    door_pside_f: () => M4.trans([st.baySide[1] * 0.55, -st.baySide[1] * 0.22, 0]),
    boot: () => H([1.55, 0.93, 0], [0, 0, 1], st.gunDoor * 0.9),
    weapon_1a_rot: () => H([1.64, 0.845, 0], [0, 0, 1], st.gunRot),
    steeringwheel: () => M4.mul(H([0.325, 1.03, -6.2], [1, 0, 0], st.stick[0] * 0.25), H([0.325, 1.03, -6.2], [0, 0, 1], -st.stick[1] * 0.25))
  };
  return n => { const f = map[n.name]; return f ? M4.mul(f(), n.base) : n.base; };
}
const HIDE = new Set(['airbrake_r', 'break_extra_1', 'break_extra_6']);

/* ---------------- effects ---------------- */
const MAXV = 120000;
const partBuf = new Float32Array(MAXV * 12), ribBuf = new Float32Array(MAXV * 12);
let pc = 0, rc = 0;
let camPos = [0, 0, 0];
const parts = [];   // simulated billboard particles {p,v,s,g,life,age,c:[r,g,b,a],k,rot,drag,rise}
const trails = [];  // {pts:[{p,t,w,a}], life, color, width, src}
function spawn(o) { if (parts.length < 4000) parts.push(Object.assign({ v: [0, 0, 0], s: 1, g: 0, life: 1, age: 0, c: [1, 1, 1, 1], k: 0, rot: Math.random() * 6.28, drag: 1, rise: 0, fade: 1 }, o)); }
function billboard(p, s, c, k, rot) {
  if (pc + 6 > MAXV) return;
  const r = sub(p, camPos);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
  for (const [x, y] of corners) { const o = pc * 12; partBuf.set([r[0], r[1], r[2], s, c[0], c[1], c[2], c[3], x, y, k, rot || 0], o); pc++; }
}
function quad(a, b, w0, w1, c0, c1, k, v0, v1) {
  // camera-facing strip segment from a to b
  if (rc + 6 > MAXV) return;
  const ra = sub(a, camPos), rb = sub(b, camPos);
  const d = sub(rb, ra);
  let sd = norm(cross(d, add(ra, rb)));
  if (!isFinite(sd[0]) || len(sd) < 0.5) sd = [0, 1, 0];
  const A0 = add(ra, scl(sd, -w0)), A1 = add(ra, scl(sd, w0)), B0 = add(rb, scl(sd, -w1)), B1 = add(rb, scl(sd, w1));
  const V = (p, c, u, v) => { const o = rc * 12; ribBuf.set([p[0], p[1], p[2], 0, c[0], c[1], c[2], c[3], u, v, k, 0], o); rc++; };
  V(A0, c0, -1, v0); V(A1, c0, 1, v0); V(B1, c1, 1, v1); V(A0, c0, -1, v0); V(B1, c1, 1, v1); V(B0, c1, -1, v1);
}
function newTrail(color, width, life, grow) { const t = { pts: [], life, color, width, grow: grow || 3, dead: false }; trails.push(t); return t; }
function trailPush(t, p, a) { t.pts.push({ p: p.slice(), t: time, a: a == null ? 1 : a }); if (t.pts.length > 700) t.pts.shift(); }
function explosion(p, size, air) {
  const R_ = (k) => (Math.random() - .5) * k;
  spawn({ p, s: 45 * size, g: 60, life: 0.22, k: 1, c: [1, .75, .5, 1] });
  for (let i = 0; i < 8; i++) spawn({ p: add(p, [R_(7 * size), R_(7 * size) + (air ? 0 : 3 * size), R_(7 * size)]), v: [R_(20), R_(14) + (air ? 0 : 8), R_(20)], s: (4 + Math.random() * 3) * size, g: (16 + Math.random() * 10) * size, life: 1.3 + Math.random() * 0.9, k: 2, seed: Math.random(), drag: 2.5, c: [0, 0, 0, 1] });
  for (let i = 0; i < 14; i++) spawn({ p: add(p, [R_(9 * size), R_(6 * size), R_(9 * size)]), v: [R_(16), Math.random() * (air ? 6 : 14), R_(16)], s: (6 + Math.random() * 4) * size, g: (5 + Math.random() * 3) * size, life: 9 + Math.random() * 9, k: 0, c: [.16, .15, .14, .9], drag: 0.5, rise: air ? 0.4 : 2.5 });
  if (air) spawn({ p, s: 6, g: 340 * size, life: 0.32, k: 6, c: [1, 1, 1, 1] });
  else for (let i = 0; i < 12; i++) spawn({ p: add(p, [R_(6), 1, R_(6)]), v: [R_(30), 25 + Math.random() * 45, R_(30)], s: 4 * size, g: 7 * size, life: 4 + Math.random() * 4, k: 0, c: [.32, .27, .2, .85], drag: 0.9, grav: 0.6 });
  for (let i = 0; i < 10 * size; i++) {
    const v = norm([R_(1), Math.random() * 0.8 - 0.2, R_(1)]);
    spawn({ p: p.slice(), v: scl(v, 70 + Math.random() * 120), s: 0.9, g: -0.3, life: 1.2 + Math.random() * 1.6, k: 1, c: [1, .55, .2, 1], drag: 0.8, grav: 1, debris: newTrail([0.18, 0.17, 0.16, 0.7], 0.5, 3.5, 2.5) });
  }
  for (let i = 0; i < 25; i++) { const v = norm([R_(1), R_(1), R_(1)]); spawn({ p, v: scl(v, 100 + Math.random() * 150), s: 0.35, g: -0.1, life: 0.4 + Math.random() * 0.5, k: 1, c: [1, .7, .35, 1], drag: 2, grav: 1 }); }
}
/* ---------------- astronaut (EVA): step out of the vehicle, walk on the Moon, Mars or Earth, or fly a jetpack in orbit ----------------
   K steps out when the vehicle is stopped (on the ground, landed on a body, docked, or in orbit) and boards again when you are next to it.
   W/S walk · A/D turn · Q/E side-step · Space jump (or thrust up in space) · Shift run (or thrust down in space) · V helmet/third person · RMB drag look */
const AST = { on: false, pos: [0, 0, 0], rel: [0, 0, 0], vel: [0, 0, 0], yaw: 0, mode: 'surface', body: null, walk: 0, o2: 1, grounded: true };
function evaUp(p) {   // surface normal and gravity where the astronaut is
  if (AST.body) { const n = norm(sub(p, AST.body.W)); return { up: n, g: AST.body.GM / (AST.body.R * AST.body.R), sphere: true }; }
  return { up: [0, 1, 0], g: 9.81, sphere: false };
}
function evaReach() { return jet.d.len ? 8 + jet.d.len * 0.5 : 6 + (jet.d.b || 10) * 0.35; }
function evaToggle() {
  if (!started || paused || jet.crashed) return;
  if (AST.on) {
    const P0 = evaWorld();
    if (jet.orb && RD.pos && !RD.flown && len(sub(P0, RD.pos)) < 9) { boardRoadster(); return; }
    if (PARK && PARK.orb === jet.orb && len(sub(P0, PARK.pos)) < 10 + (PARK.d.len || 20) * 0.45) { boardParked(); return; }
    const d = len(sub(evaWorld(), jet.pos));
    if (d < evaReach()) { AST.on = false; msg('Back on board', '#9fd4ff'); audio.click(); }
    else msg('Too far from the ' + plane.label + ' (' + Math.round(d) + ' m) — go back to it to board', '#ffb04a');
    return;
  }
  let lowBody = onBody; if (!lowBody && jet.orb) for (const B of BODIES) if (B.surf === 'land' && len(sub(jet.pos, B.W)) - B.R < 400) lowBody = B;
  const onDk = TER && TER.deckH(jet.pos[0], jet.pos[2]) > -1e8, stillGround = jet.onGround && len(sub(jet.vel, onDk ? CARRIER.vel : [0, 0, 0])) < 2.5 && !lowBody, landed = !!lowBody && len(jet.vel) < 6, inSpace = jet.alt > 100000 && !lowBody;
  if (!(stillGround || landed || STA.docked || inSpace)) { msg('Stop first — you can step out on the ground, after landing on the Moon or Mars, docked, or in orbit', '#ffb04a'); return; }
  const right = norm(qrot(jet.q, [1, 0, 0])), fwd = qrot(jet.q, [0, 0, -1]), side = scl(right, -(4 + (jet.d.b || 10) * 0.28));
  AST.on = true; AST.o2 = 1; AST.walk = 0; AST.vel = [0, 0, 0]; AST.yaw = 0; AST.fwd0 = fwd; AST.grounded = true;
  if (stillGround) { AST.mode = 'surface'; AST.body = null; const p = add(jet.pos, side); p[1] = FM.ground(p[0], p[2]); AST.pos = p; }
  else if (landed) { AST.mode = 'surface'; AST.body = lowBody; const p = add(jet.pos, side), n = norm(sub(p, lowBody.W)); AST.pos = add(lowBody.W, scl(n, lowBody.R)); }
  else { AST.mode = 'space'; AST.body = null; AST.rel = add(scl(qrot(jet.q, [0, 1, 0]), 4), scl(side, 0.4)); }
  jet.throttle = 0; jet.brake = 1; jet.ab = 0;
  if (useOp() && AST.mode !== 'space') msgs.length = 0;   // the jet's hints are not needed on foot
  msg(AST.mode === 'space' ? 'EVA — jetpack: W/S forward/back, Q/E sideways, Space/Shift up/down · K to board' : (useOp() && !AST.body ? 'On foot' : 'EVA on ' + (AST.body ? (AST.body.name === 'Moon' ? 'the Moon' : AST.body.name) : 'the ground'))  + ' — WASD + mouse (click to capture), Space jump, Shift run · K to board', '#9fe0a0');
  audio.click();
}
function evaBasis(up, yaw = AST.yaw) {   // forward/right along the surface from the astronaut's heading (or another yaw)
  let ref = AST.fwd0 || [0, 0, -1]; ref = sub(ref, scl(up, dot(ref, up))); if (len(ref) < 1e-3) ref = cross(up, [1, 0, 0]); ref = norm(ref);
  const rt0 = cross(ref, up), c = Math.cos(yaw), s = Math.sin(yaw);
  const f = norm(add(scl(ref, c), scl(rt0, -s))), r = cross(f, up);
  return { f, r };
}
function evaUpNow() { return AST.mode === 'space' ? qrot(jet.q, [0, 1, 0]) : evaUp(AST.pos).up; }
function evaStep(dt) {
  const k = c => keys[c] ? 1 : 0;
  const armed = WS.out && useOp() && AST.mode !== 'space';
  const tp = camMode !== 'cockpit' && AST.mode !== 'space';   // third person: camera-relative movement, the character turns to face where he goes
  let tpMv = null;
  if (tp) {
    // middle mouse held: orbit 360° around him; he keeps running the way he was going, the camera does not follow his turns
    if (mouseDown.m) { if (!AST.orb) { AST.orb = true; AST.orbH = AST.yaw + (look.yaw || 0); } }
    else if (AST.orb) AST.orb = false;   // let go: the camera stays where you left it
    const H = AST.orb ? AST.orbH : AST.yaw + (look.yaw || 0), fi = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown'), si = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft');
    const tgt = armed ? H : (fi || si) ? H + Math.atan2(-si, fi) : null;
    if (tgt != null) { let dYaw = tgt - AST.yaw; dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw)); const st = dYaw * (1 - Math.exp(-dt * (armed ? 16 : 11))); AST.yaw += st; look.yaw -= st; }
    const upN = evaUpNow(), B = evaBasis(upN, H); tpMv = add(scl(B.f, fi), scl(B.r, si));
  }
  const mTurn = !tp && (armed || (AST.mode !== 'space' && document.pointerLockElement === canvas));   // first person: captured mouse turns the body (A/D strafe)
  if (tp) { if (AST.fl) AST.fl = false; }
  else if (mTurn && (WS.adsHold || WS.ads > 0.3) && WS.out && (AST.fl || look.yaw)) {   // aiming: the body and rifle swing round to where you look (no free look while aiming)
    const st = (look.yaw || 0) * (1 - Math.exp(-dt * 18)); AST.yaw += st; look.yaw -= st; if (Math.abs(look.yaw) < 0.002) { AST.yaw += look.yaw; look.yaw = 0; AST.fl = false; } }
  else if (mTurn && mouseDown.m) AST.fl = true;   // free look: the head turns, body and rifle keep facing forward
  else if (mTurn && AST.fl) { look.yaw *= Math.exp(-dt * 12); if (Math.abs(look.yaw) < 0.003) { look.yaw = 0; AST.fl = false; } }   // let go: the view swings back
  else if (mTurn) { AST.yaw += look.yaw || 0; look.yaw = 0; } else AST.yaw += (k('KeyA') + k('ArrowLeft') - k('KeyD') - k('ArrowRight')) * dt * 1.8;
  AST.o2 = Math.max(0, AST.o2 - dt / 3600);
  if (AST.mode === 'space') {
    const up = evaUpNow(), { f, r } = evaBasis(up);
    const th = add(add(scl(f, k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown')), scl(r, k('KeyE') - k('KeyQ'))), scl(up, k('Space') - k('ShiftLeft')));
    AST.vel = add(AST.vel, scl(th, dt * 1.2));                       // jetpack: about 0.12 g
    if (!len(th)) AST.vel = scl(AST.vel, Math.exp(-dt * 0.15));       // attitude system slowly nulls drift
    AST.rel = add(AST.rel, scl(AST.vel, dt));
    if (len(AST.rel) > 400) { AST.rel = scl(norm(AST.rel), 400); AST.vel = [0, 0, 0]; msg('Tether limit — 400 m', '#ffb04a'); }
    AST.walk += dt * 0.5; AST.spdS = 0;
    return;
  }
  const prevPos = AST.pos.slice();
  const E = evaUp(AST.pos), up = E.up, { f, r } = evaBasis(up);
  const run = k('ShiftLeft') ? (E.g > 5 ? 3.1 : 2.4) : 1;   // walk 1.9 m/s, sprint ~5.9 m/s on Earth
  const mv = tpMv || add(scl(f, k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown')), scl(r, mTurn ? k('KeyD') - k('KeyA') : k('KeyE') - k('KeyQ')));
  const spd = (E.g > 5 ? 1.9 : 1.55) * run * (armed ? (WS.ads > 0.5 ? 0.6 : 0.95) : 1);
  const vUp = dot(AST.vel, up), vTan = sub(AST.vel, scl(up, vUp));
  const want = len(mv) ? scl(norm(mv), spd) : [0, 0, 0];
  const ctl = AST.grounded ? 8 : 0.6;
  const nt = add(vTan, scl(sub(want, vTan), 1 - Math.exp(-dt * ctl)));
  let nu = vUp - E.g * dt;
  if (AST.grounded && k('Space') && !AST.jumpHeld) { nu = E.g < 5 ? 2.6 : 3.2; AST.jumpHeld = true; }
  if (!k('Space')) AST.jumpHeld = false;
  if (AST.grounded && len(mv) && E.g < 5 && nu <= 0) nu = 0.9;   // low gravity: walking turns into a bounding lope
  AST.vel = add(nt, scl(up, nu));
  AST.pos = add(AST.pos, scl(AST.vel, dt));
  let gh;
  if (E.sphere) { gh = len(sub(AST.pos, AST.body.W)) - AST.body.R; if (gh < 0) AST.pos = add(AST.body.W, scl(norm(sub(AST.pos, AST.body.W)), AST.body.R)); }
  else { const g0 = FM.ground(AST.pos[0], AST.pos[2]); gh = AST.pos[1] - g0; if (gh < 0) AST.pos[1] = g0;
    if (TER) { const dh = TER.deckH(AST.pos[0], AST.pos[2]); if (dh > -1e8 && AST.pos[1] - dh < 3) AST.pos = add(AST.pos, scl(CARRIER.vel, dt)); } }   // the carrier deck carries you along
  AST.grounded = gh <= 0.02;
  if (AST.body) { const np = habCollide(prevPos, AST.pos); if (np === prevPos) { AST.pos = prevPos; AST.vel = scl(up, Math.min(0, dot(AST.vel, up))); } }
  if (AST.inside) AST.o2 = Math.min(1, AST.o2 + dt * 0.05);
  if (AST.grounded && dot(AST.vel, up) < 0) AST.vel = sub(AST.vel, scl(up, dot(AST.vel, up)));
  { const sp = len(nt), stride = E.g < 2 ? 2.3 : E.g < 5 ? 1.9 : (k('ShiftLeft') ? 2.9 : 1.6);
    AST.spdS = lerp(AST.spdS || 0, sp, 1 - Math.exp(-dt * 6)); AST.walk += dt * 2 * Math.PI * AST.spdS / stride; AST.run = k('ShiftLeft') && sp > 2;
    AST.airS = lerp(AST.airS || 0, AST.grounded ? 0 : 1, 1 - Math.exp(-dt * 8)); AST.lowG = E.g < 2 ? 1 : 0; }
}
function evaWorld() { return AST.mode === 'space' ? add(jet.pos, AST.rel) : AST.pos; }
function evaLookQ(f, up) { const r = norm(cross(f, up)), u = cross(r, f); return qFromCols(r, u, scl(f, -1)); }
function evaQuat() { const up = evaUpNow(), { f, r } = evaBasis(up); return qFromCols(r, up, scl(f, -1)); }
function evaCam() {
  const P = evaWorld(), up = evaUpNow(), { f, r } = evaBasis(up);
  const ly = look.yaw || 0, lp = look.pitch || 0;
  const f2 = norm(add(scl(f, Math.cos(ly)), scl(r, -Math.sin(ly))));
  const dir = norm(add(scl(f2, Math.cos(lp)), scl(up, Math.sin(lp))));
  if (camMode === 'cockpit') {
    const armed = WS.out && useOp(), ln = armed ? WS.leanE : 0;
    camPos = add(add(P, scl(up, useOp() ? 1.598 - 0.04 * Math.abs(ln) : 1.62)), scl(r, 0.3 * ln));
    if (useOp()) {   // the eyes ride on the animated body (run lean, bob, twist), so the camera never ends up inside the chest
      const B = astroPartM(astroPose(), OPSK, 0.97, 0.04)({ name: 'op_body_0', base: M4.ident() });
      const e = M4.xf(B, [0.02, 1.656, -0.075], 1), e0 = [0.02, 1.656, -0.075];
      const d = scl(sub(e.slice(0, 3), e0), OP_NORM);   // how far the pose moved the eyes (model frame: x right, y up, -z forward)
      camPos = add(camPos, add(add(scl(r, d[0]), scl(up, d[1])), scl(f, 0.07 - d[2])));
    }
    if (AST.mode !== 'space') { const ph = AST.walk || 0, m = Math.min(1.3, (AST.spdS || 0) / 2.2) * (AST.grounded ? 1 : 0) * (1 - 0.7 * easeIO(WS.ads || 0));   // head bob
      camPos = add(camPos, add(scl(up, (Math.cos(2 * ph) - 1) * 0.011 * m), scl(r, Math.sin(ph) * 0.007 * m))); }
    camQ = evaLookQ(dir, up);
    if (ln) camQ = qnorm(qmul(qaxis(dir, -0.24 * ln), camQ));
    EYE = { pos: camPos.slice(), q: camQ.slice() };
    if (CAMX && (!useOp() || AST.mode === 'space' || (CAMX === 'weapon' && !WS.out))) CAMX = null;
    if (CAMX === 'helmet') {   // on the right side of the helmet, a little up and forward, looking where the head looks
      const cr = qrot(camQ, [1, 0, 0]), cu = qrot(camQ, [0, 1, 0]), cf = qrot(camQ, [0, 0, -1]);
      camPos = add(camPos, add(add(scl(cr, 0.135), scl(cu, 0.1)), scl(cf, 0.02)));
    } else if (CAMX === 'weapon' && wpnModel) {   // clamped to the right side of the handguard, looking down the barrel
      const A = wpnAnim(), lp = look.pitch || 0, ly = AST.fl ? look.yaw || 0 : 0;
      const FL = ly ? M4.mul(M4.axisAngle([1, 0, 0], -lp), M4.mul(M4.axisAngle([0, 1, 0], -ly), M4.axisAngle([1, 0, 0], lp))) : M4.ident();
      const W = M4.mul(M4.fromQT(camQ, [0, 0, 0]), M4.mul(FL, A.M)), p = M4.xf(W, [0.045, -0.035, -0.16], 1);
      const wx = norm(M4.xf(W, [1, 0, 0], 0).slice(0, 3)), wy = norm(M4.xf(W, [0, 1, 0], 0).slice(0, 3)), wz = norm(M4.xf(W, [0, 0, 1], 0).slice(0, 3));
      camPos = add(camPos, p.slice(0, 3)); camQ = qnorm(qFromCols(wx, wy, wz));
    }
  }
  else { const zd = clamp(zoom, 0.25, 6); camPos = sub(add(P, scl(up, 0.6 + 1.4 * Math.min(1, zd))), scl(dir, 5.5 * zd)); if (AST.mode === 'surface') { if (AST.body) { const rv = sub(camPos, AST.body.W), h = len(rv) - AST.body.R; if (h < 1) camPos = add(AST.body.W, scl(rv, (AST.body.R + 1) / len(rv))); } else { const gh = FM.ground(camPos[0], camPos[2]) + 1; if (camPos[1] < gh) camPos[1] = gh; } }
    camQ = evaLookQ(norm(sub(add(P, scl(up, 1.2)), camPos)), up); }
  if (window.__camOrbit && camMode !== 'cockpit') {   // test hook: orbit camera around the character
    const o = window.__camOrbit, d = norm(add(add(scl(f, Math.cos(o.a)), scl(r, Math.sin(o.a))), scl(up, o.e || 0)));
    camPos = add(add(P, scl(up, o.h)), scl(d, o.d)); camQ = evaLookQ(scl(d, -1), up);
  }
}
/* astronaut skeleton: hips, knees, shoulders and elbows (metres, model space; the model faces -Z, its "L" limbs are at -x) */
const SK0 = { hipL: [-0.14, 0.80, -0.09], hipR: [0.14, 0.80, -0.09], kneeL: [-0.18, 0.40, -0.11], kneeR: [0.18, 0.40, -0.11],
  shL: [-0.43, 1.36, -0.12], shR: [0.43, 1.36, -0.12], elL: [-0.47, 1.05, -0.15], elR: [0.47, 1.05, -0.15] };
const X_ = [1, 0, 0], Z_ = [0, 0, 1];
/* playable character: the astronaut, or the operator (German soldier in Flecktarn or Multitarn) */
let opModel = null, opMats = [], opTex = {};
const OPSK = { hipL: [-0.114, 0.966, -0.002], hipR: [0.108, 0.966, -0.002], kneeL: [-0.123, 0.55, 0.016], kneeR: [0.118, 0.55, 0.018], shL: [-0.208, 1.425, 0.032], shR: [0.208, 1.441, 0.042], elL: [-0.306, 1.193, 0.025], elR: [0.306, 1.209, 0.035] };
const OPSK_WR = { L: [-0.364, 0.899, -0.022], R: [0.365, 0.916, -0.012] };   // wrists in the rest pose (for arm IK)
const OP_NORM = 0.965;   // scales the 1.86 m operator (with helmet) so his eyes sit where the astronaut's do (1.6 m)
const useOp = () => S.char === 'operator' && !!opModel;
const charModel = () => useOp() ? opModel : astroModel;
function charPartM(p, armedPose = false) {
  if (!useOp()) return astroPartM(p);
  const f = astroPartM(p, OPSK, 0.97, 0.04), Sc = M4.scale([OP_NORM, OP_NORM, OP_NORM]), Z0 = M4.scale([0, 0, 0]);
  return n => (n.name.startsWith('op_aim') && !(armedPose && n.name.startsWith('op_aimsh'))) || (armedPose && n.name.startsWith('op_shoulder')) ? Z0 : M4.mul(Sc, f(n));   // rifle out: shoulders in the matching (raised-arm) shape   // the shooting-stance arms are only drawn with the rifle
}
function applyCamo() {   // swap the jacket and trouser colour maps between Flecktarn and Multitarn
  for (const m of opMats) { const k = m.name === 'op_jaket' ? 'jacket' : m.name === 'op_pants' ? 'pants' : null; if (!k) continue;
    if (!opTex[k + 'fleck']) opTex[k + 'fleck'] = m.tex;
    const t = S.camo === 'multi' ? opTex[k + 'multi'] : opTex[k + 'fleck']; if (t) m.tex = t; }
}
async function loadOperator(fetchAny) {
  try {
    const r = await fetchAny(ASSET.operator); if (!r) return;
    const mdl = await R.loadGLB(await r.arrayBuffer(), null, false);
    opMats = []; for (const n of mdl.nodes) for (const p of n.prims) if (!opMats.includes(p.mat)) opMats.push(p.mat);
    const img = async a => { const x = await fetchAny(a); return x ? createImageBitmap(await x.blob()) : null; };
    const [jm, pm] = await Promise.all([img(ASSET.opJacketMulti), img(ASSET.opPantsMulti)]);
    if (jm) opTex.jacketmulti = R.makeTexture(jm); if (pm) opTex.pantsmulti = R.makeTexture(pm);
    opModel = mdl; applyCamo();
    buildRangeModels(); setupRange();
    const wr = await fetchAny(ASSET.weapon); if (wr) wpnModel = await R.loadGLB(await wr.arrayBuffer(), null, false);
  } catch (e) { console.warn('operator model', e); }
}
// pose: { hipL, hipR, kneeL, kneeR (negative = bend), shL, shR (forward swing), abL, abR (outward), elL, elR (bend), lean, dy, twist }
function astroPartM(p, SK = SK0, bodyY = 0.8, elZ = 0.32) {
  const body = M4.mul(M4.trans([0, p.dy || 0, 0]), M4.mul(M4.hinge([0, bodyY, 0], X_, -(p.lean || 0)), M4.hinge([0, bodyY, 0], [0, 1, 0], p.twist || 0)));
  const legM = (s) => { const hip = M4.mul(M4.trans([0, p.dy || 0, 0]), M4.hinge(SK['hip' + s], X_, p['hip' + s])); return [hip, M4.mul(hip, M4.hinge(SK['knee' + s], X_, p['knee' + s]))]; };
  const armM = (s) => { const up = M4.mul(body, M4.mul(M4.hinge(SK['sh' + s], X_, p['sh' + s]), M4.hinge(SK['sh' + s], Z_, (s === 'L' ? 1 : -1) * (p['ab' + s] || 0))));
    return [up, M4.mul(up, M4.mul(M4.hinge(SK['el' + s], X_, p['el' + s]), M4.hinge(SK['el' + s], Z_, (s === 'L' ? 1 : -1) * elZ)))]; };
  const L = legM('L'), R_ = legM('R'), A = armM('L'), B = armM('R');
  return n => { const k = n.name.split('_')[1];
    const M = k === 'thighL' ? L[0] : k === 'shinL' ? L[1] : k === 'thighR' ? R_[0] : k === 'shinR' ? R_[1] : k === 'uarmL' ? A[0] : k === 'farmL' ? A[1] : k === 'uarmR' ? B[0] : k === 'farmR' ? B[1] : body;
    return M4.mul(M, n.base); };
}
const legY = (h, k) => 0.40 * Math.cos(h) + 0.40 * Math.cos(h + k);   // hip height above the foot
function astroPose() {   // blends idle, walk, run, low-gravity lope, airborne and zero-g floating
  const t = time, ph = AST.walk || 0, mv = clamp((AST.spdS || 0) / 1.4, 0, 1), air = AST.airS || 0;
  if (AST.mode === 'space') {   // neutral body posture of weightlessness: knees and hips flexed, arms floating forward
    const b = Math.sin(t * 0.7) * 0.05;
    return { hipL: 0.45 + b, hipR: 0.38 - b, kneeL: -0.75, kneeR: -0.68, shL: 0.55 + b, shR: 0.5 - b, abL: 0.25, abR: 0.25, elL: 0.75, elR: 0.7, lean: 0.12, dy: 0 };
  }
  const idleB = Math.sin(t * 1.6) * 0.012, sway = Math.sin(t * 0.45) * 0.03;
  let P;
  if (AST.lowG) {   // Apollo-style bunny hop: both legs together, knees soaking up each landing
    const s = Math.sin(ph), land = Math.max(0, -Math.cos(ph));
    const h = 0.12 + 0.28 * s * mv, kn = -(0.15 + 0.75 * land * mv);
    P = { hipL: h + 0.04, hipR: h - 0.04, kneeL: kn, kneeR: kn * 0.92, shL: 0.25 * mv + 0.1, shR: 0.25 * mv + 0.1, abL: 0.25 + 0.15 * mv, abR: 0.25 + 0.15 * mv, elL: 0.55, elR: 0.55, lean: 0.06 + 0.16 * mv };
  } else {
    const run = AST.run ? 1 : 0, A = 0.42 + 0.22 * run, sL = Math.sin(ph), sR = Math.sin(ph + Math.PI);
    const swing = c => Math.max(0, Math.cos(c - 0.35));                    // knee folds while the leg swings forward
    const stance = c => Math.max(0, Math.sin(c + 0.6)) * 0.18;             // and gives a little at heel strike
    P = { hipL: (A * sL + 0.05) * mv + sway * (1 - mv), hipR: (A * sR + 0.05) * mv - sway * (1 - mv),
      kneeL: -((0.95 + 0.7 * run) * Math.pow(swing(ph), 1.4) + stance(ph)) * mv - 0.06, kneeR: -((0.95 + 0.7 * run) * Math.pow(swing(ph + Math.PI), 1.4) + stance(ph + Math.PI)) * mv - 0.06,
      shL: -(0.38 + 0.3 * run) * sL * mv + 0.08, shR: -(0.38 + 0.3 * run) * sR * mv + 0.08, abL: 0.12, abR: 0.12,
      elL: 0.3 + (0.25 + 0.9 * run) * mv + 0.12 * Math.max(0, -sL) * mv, elR: 0.3 + (0.25 + 0.9 * run) * mv + 0.12 * Math.max(0, -sR) * mv,
      lean: (0.05 + 0.13 * run) * mv, twist: 0.06 * sL * mv };
  }
  // airborne (jumping): tuck the legs a little, arms out for balance
  if (air > 0.01) { const a = air; P.hipL = lerp(P.hipL, 0.35, a); P.hipR = lerp(P.hipR, 0.25, a); P.kneeL = lerp(P.kneeL, -0.7, a); P.kneeR = lerp(P.kneeR, -0.6, a); P.abL = lerp(P.abL, 0.55, a); P.abR = lerp(P.abR, 0.55, a); P.shL = lerp(P.shL, 0.3, a); P.shR = lerp(P.shR, 0.3, a); }
  // keep the planted foot on the ground: lower the hips by however much the legs are bent
  P.dy = (Math.max(legY(P.hipL, P.kneeL), legY(P.hipR, P.kneeR)) - 0.80) * (1 - air) + idleB * (1 - mv);
  return P;
}
const PILOT = { hipL: 1.5, hipR: 1.5, kneeL: -1.25, kneeR: -1.25, shL: 0.85, shR: 0.95, abL: 0.0, abR: 0.0, elL: 0.75, elR: 0.6, lean: -0.05, dy: 0 };
const SEATED = { hipL: 1.45, hipR: 1.45, kneeL: -1.35, kneeR: -1.35, shL: 0.75, shR: 0.35, abL: 0.05, abR: 0.6, elL: 0.6, elR: 0.25, lean: -0.08, dy: 0 };
function evaEntry(rel, jets) {
  if (!AST.on || !astroModel) return;
  const fp = camMode === 'cockpit';
  if (fp && (AST.mode === 'space' || !useOp())) return;   // the astronaut's helmet view shows no body
  const P = evaWorld(), q = evaQuat();
  const armed = WS.out && useOp() && wpnModel;
  // true first person: the whole body is drawn and the camera sits in the head; only the head, face and helmet are hidden.
  // (the clip box is all-enclosing: it only switches on the dark shading of the inside of the collar)
  jets.push({ M: M4.fromQT(q, rel(P)), model: charModel(), shadow: true, partM: charPartM(astroPose(), !!armed), clip: fp ? [[-9, -9, -9], [9, 9, 9]] : null,
    hide: n => (fp && CAMX !== 'weapon' && n.startsWith('op_head')) || (armed ? /^op_(uarm|farm|aimL|aimR)/.test(n) : useOp() && n.startsWith('op_aim')) });
}
function drawEvaHUD(VP) {
  const w = hud.width / DPR, h = hud.height / DPR;
  if (CAMX && camMode === 'cockpit') {   // body-cam look: dark lens vignette, REC, clock
    ctx.save(); const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * (CAMX === 'helmet' ? 0.42 : 0.5), w / 2, h / 2, Math.hypot(w, h) / 2);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, CAMX === 'helmet' ? 'rgba(0,0,0,0.75)' : 'rgba(0,0,0,0.5)'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.font = '700 16px ui-monospace, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    if (Math.floor(time * 1.6) % 2 === 0) { ctx.fillStyle = '#ff3b30'; ctx.beginPath(); ctx.arc(30, 32, 6, 0, 7); ctx.fill(); }
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; const d = new Date();
    ctx.fillText('REC  ' + (CAMX === 'helmet' ? 'HELMET CAM' : 'WEAPON CAM') + '   ' + d.toISOString().slice(0, 10) + ' ' + d.toTimeString().slice(0, 8), 44, 24);
    ctx.restore();
  }
  drawWeaponHUD(w, h);
  { // markers: your vehicle, the Roadster, a parked vehicle, the stranded astronaut
    const toScr = c => (c[3] <= 1e-6 ? null : [(c[0] / c[3] * 0.5 + 0.5) * w, (1 - (c[1] / c[3] * 0.5 + 0.5)) * h]);
    const mk = (p, label, col) => { const s = toScr(M4.xf(VP, sub(p, camPos), 1)); if (!s || s[0] < 0 || s[0] > w || s[1] < 0 || s[1] > h) return; const D = len(sub(p, evaWorld()));
      ctx.save(); ctx.strokeStyle = ctx.fillStyle = col; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(s[0], s[1], 7, 0, 7); ctx.stroke(); ctx.font = '600 13px "Barlow Condensed", sans-serif'; ctx.textAlign = 'left'; ctx.fillText(label + ' · ' + (D < 1000 ? Math.round(D) + ' m' : (D / 1000).toFixed(1) + ' km'), s[0] + 11, s[1] + 4); ctx.restore(); };
    if (AST.mode === 'space' || len(sub(jet.pos, evaWorld())) > 25) mk(jet.pos, plane.label.toUpperCase(), 'rgba(140,220,255,0.95)');
    if (jet.orb && RD.pos && !RD.flown && len(sub(RD.pos, evaWorld())) < 5e4) mk(RD.pos, 'TESLA ROADSTER', 'rgba(255,120,120,0.95)');
    if (PARK && PARK.orb === jet.orb) mk(PARK.pos, PLANES[PARK.key].label.toUpperCase(), 'rgba(140,220,255,0.95)');
    if (STRAND && !STRAND.held) mk(add(jet.pos, STRAND.rel), 'STRANDED ASTRONAUT', 'rgba(255,210,120,0.95)');
    if (STRAND && STRAND.held && STA.pos && !jet.orb) { const pr = sub(staPort(), jet.pos); pr[0] = wrapDx(pr[0]); mk(add(jet.pos, pr), 'STATION AIRLOCK', 'rgba(120,255,160,0.95)'); }
  }
  ctx.save(); ctx.shadowBlur = 0; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const opGround = useOp() && AST.mode !== 'space' && !AST.body;   // the operator on Earth: no info panel, just a prompt near the aircraft
  if (opGround) {
    const d0 = len(sub(evaWorld(), jet.pos));
    if (d0 < evaReach()) { const t = 'K · board ' + plane.label; ctx.font = '600 16px "Barlow Condensed", sans-serif'; const tw = ctx.measureText(t).width + 28; ctx.fillStyle = 'rgba(8,14,20,0.55)'; roundRect(w / 2 - tw / 2, h - 120, tw, 30, 8); ctx.fill(); ctx.fillStyle = '#e8f1ec'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, w / 2, h - 105); ctx.textAlign = 'left'; }
  } else {
    ctx.fillStyle = 'rgba(8,14,20,0.6)'; roundRect(16, h - 220, 320, 132, 10); ctx.fill();
    ctx.fillStyle = '#e8f1ec'; ctx.font = '700 18px "Barlow Condensed", sans-serif';
    ctx.fillText((useOp() && AST.mode !== 'space' && !AST.body ? 'OPERATOR · ' : 'EVA · ') + (AST.mode === 'space' ? 'JETPACK' : AST.body ? (AST.body.name === 'Moon' ? 'LUNAR SURFACE' : AST.body.name.toUpperCase() + ' SURFACE') : 'ON FOOT'), 30, h - 198);
    ctx.font = '500 15px "Barlow Condensed", sans-serif';
    const P = evaWorld(), d = len(sub(P, jet.pos)), E = AST.mode === 'space' ? null : evaUp(AST.pos);
    ctx.fillText((useOp() && AST.mode !== 'space' && !AST.body ? '' : 'O₂ ' + Math.round(AST.o2 * 100) + '% · ') + (E ? (E.g / 9.81).toFixed(2) + ' g' : 'zero g') + ' · ' + (AST.mode === 'space' ? 'drift ' : 'speed ') + len(AST.vel).toFixed(1) + ' m/s', 30, h - 174);
    ctx.fillText(plane.label + ' ' + Math.round(d) + ' m' + (d < evaReach() ? ' · press K to board' : ''), 30, h - 152);
    ctx.fillStyle = 'rgba(200,215,210,0.75)'; ctx.font = '500 13px "Barlow Condensed", sans-serif';
    ctx.fillText(AST.mode === 'space' ? 'W/S fwd/back · Q/E side · Space/Shift up/down · A/D turn' : WS.out ? 'WASD move · mouse aim · Q/E lean · Shift sprint · 1 holster' : (document.pointerLockElement === canvas ? 'WASD move · mouse look · Space jump · Shift sprint' : 'W/S walk · A/D turn · Q/E side-step · Space jump · Shift run · click to capture mouse') + (useOp() ? ' · 1 rifle' : ''), 30, h - 128);
    ctx.fillText('V first / third person · K board' + (AST.body && (AST.body === BODIES[0] || AST.body === BODIES[3]) ? ' · F plant a flag' : ''), 30, h - 108);
    { const K = STORM.k * STORM.zone; if (K > 0.15) { ctx.fillStyle = '#ffb04a'; ctx.font = '700 16px "Barlow Condensed", sans-serif'; ctx.fillText('DUST STORM · visibility ' + Math.round(90 + 1400 * (1 - K)) + ' m', 30, h - 286); } }
    ctx.fillStyle = 'rgba(200,215,210,0.75)'; ctx.font = '500 13px "Barlow Condensed", sans-serif'; ctx.fillText('L helmet lights: ' + (helmetLampOn() ? 'ON' : 'off'), 236, h - 128 - 70 + 0);
  }
  if (AST.inside) { ctx.fillStyle = '#9fe0a0'; ctx.font = '600 15px "Barlow Condensed", sans-serif'; ctx.fillText('Inside ' + AST.inside + ' · pressurised · O₂ refilling', 30, h - 262); }
  const sites = [].concat(MOONF && AST.body === BODIES[0] ? MOONF.sites : [], MARSF && AST.body === BODIES[3] ? MARSF.sites : []);
  let best = null, bd = 1e12; for (const s of sites) { const dd = len(sub(s.W, P)); if (dd < bd) { bd = dd; best = s; } }
  if (best) { ctx.fillStyle = '#ffd27a'; ctx.font = '600 15px "Barlow Condensed", sans-serif'; ctx.fillText(best.name + ' · ' + (bd > 2000 ? (bd / 1000).toFixed(1) + ' km' : Math.round(bd) + ' m'), 30, h - 242); }
  drawRadio(w, h);
  ctx.textAlign = 'center'; ctx.font = '600 16px "Barlow Condensed", sans-serif';
  msgs.forEach((m, i) => { ctx.fillStyle = m.c; ctx.globalAlpha = clamp(m.a, 0, 1); ctx.fillText(m.t, w / 2, 40 + i * 21); });
  ctx.restore();
}
/* ================= SPACE 2: Starship, the Roadster, docking, satellites, asteroids, comet, flags, base interiors ================= */
// ---- Starbase pad (placed near the airfield) ----
const PAD = { x: 3200, z: -1800, p: null };
function padPos() { if (!PAD.p || !TER) PAD.p = [PAD.x, TER ? Math.max(FM.ground(PAD.x, PAD.z), 0) : 0, PAD.z]; return PAD.p; }
function spawnStarshipPad() {
  const j = jet, P = padPos();
  j.q = FM.qFromEuler(0, 90, 0);
  const base = sub(j.worldPoint(j.d.legs[0]), j.pos);
  j.pos = [P[0] - base[0] + 0 * base[0] + 0, P[1] + 23 - base[1], P[2] - base[2]]; j.pos[0] = P[0]; j.pos[2] = P[2];
  j.vel = [0, 0, 0]; j.w = [0, 0, 0]; j.throttle = 0; j.onPad = true; j.prop = j.d.prop0; j.prop2 = j.d.prop20;
  BST = null; LAP = null;
}
// ---- stage separation and the Super Heavy booster's return to the tower ----
let BST = null, BELT_SAID = false;
function doStage() {
  const j = jet;
  if (!j.d.starship || j.d.starship !== 1 || j.crashed || j.onPad) return false;
  const bc = j.worldPoint([0, 0, 35.6]);
  BST = { pos: bc, q: j.q.slice(), vel: j.vel.slice(), prop: Math.max(j.prop, 160000), phase: 'flip', t: 0, burn: 0, caught: false, dead: false };
  const shipCg = j.worldPoint(FM.STARSHIP2.cg);
  j.d = FM.STARSHIP2; j.pos = shipCg; j.prop = j.prop2; j.prop2 = 0;
  j.vel = add(j.vel, scl(qrot(j.q, [0, 0, -1]), 3));
  msg('Stage separation! Hot-staging — the Ship is on its own. The booster is heading back to the tower.', '#9fd4ff');
  audio.boom(0.5); radio('STARBASE', 'Stage sep confirmed. Booster boostback burn startup.');
  return true;
}
function boosterStep(dt) {
  const B = BST; if (!B || B.dead || B.caught) return;
  if (jet.orb) { B.dead = true; return; }
  B.t += dt;
  const P = padPos(), catchPt = [P[0], P[1] + 72.4, P[2]], g = gravAt(B.pos[1]);
  const A = atm(Math.max(0, B.pos[1]));
  let acc = [0, -g, 0];
  const v = B.vel, V = len(v);
  acc = add(acc, scl(v, -0.5 * A.rho * V * 14 / 200000));   // falls tail-first: drag
  const toP = sub(catchPt, B.pos), hd = [toP[0], 0, toP[2]], dh = len(hd);
  let thrustDir = null, aT = 0;
  const tFall = (v[1] + Math.sqrt(Math.max(0, v[1] * v[1] + 2 * g * Math.max(B.pos[1] - catchPt[1], 0)))) / g;
  if (B.phase === 'flip') { if (B.t > 6) B.phase = 'boostback'; }
  else if (B.phase === 'boostback') {
    const vh = [v[0], 0, v[2]], want = scl(hd, 1 / Math.max(tFall + 25, 30)), err = sub(want, vh);
    if (len(err) < 15 || B.t > 70) { B.phase = 'coast'; radio('STARBASE', 'Boostback shutdown. Booster on course for the catch.'); }
    else { thrustDir = norm(err); aT = 28; }
  } else if (B.phase === 'coast') {
    const hgt = B.pos[1] - catchPt[1], stop = (v[1] * v[1]) / (2 * 26);
    if (v[1] < 0 && hgt < stop + 60) { B.phase = 'landing'; radio('STARBASE', 'Landing burn startup.'); }
    const vh = [v[0], 0, v[2]], want = scl(hd, 1 / Math.max(tFall, 8)), err = sub(want, vh);   // grid fins steer while falling
    acc = add(acc, scl(err, Math.min(1, 6 / Math.max(len(err), 1e-3)) * 0.5 * Math.min(1, A.rho * 4)));
  } else if (B.phase === 'landing') {
    const hgt = B.pos[1] - catchPt[1];
    const vyDes = -Math.max(1.0, Math.sqrt(2 * 22 * Math.max(hgt, 0)) * 0.95);
    const ay = clamp((vyDes - v[1]) * 2.2 + g, 0, 45), ah = add(scl(hd, 0.25), scl([v[0], 0, v[2]], -1.2));
    const a = [clamp(ah[0], -8, 8), ay, clamp(ah[2], -8, 8)];
    aT = len(a); thrustDir = scl(a, 1 / Math.max(aT, 1e-3)); acc[1] += g;
    if (hgt < 3 && Math.abs(v[1]) < 4 && dh < 6) { B.caught = true; B.pos = catchPt.slice(); B.vel = [0, 0, 0]; B.q = FM.qFromEuler(0, 90, 0); msg('The booster was caught by the tower’s chopsticks!', '#6dff9a'); radio('STARBASE', 'Tower catch! The booster is secured on the chopsticks.'); audio.boom(0.3); return; }
  }
  if (thrustDir && aT > 0) { acc = add(acc, scl(thrustDir, aT)); B.burn = 1; } else B.burn = 0;
  B.vel = add(B.vel, scl(acc, dt)); B.pos = add(B.pos, scl(B.vel, dt));
  // attitude: engines toward the thrust (or tail-first into the airflow)
  const want = thrustDir ? scl(thrustDir, 1) : (V > 50 ? scl(norm(v), -1) : [0, 1, 0]);
  B.q = slerp(B.q, quatFromDir(want), 1 - Math.exp(-dt * 0.8));
  const gh = FM.ground(B.pos[0], B.pos[2]);
  if (B.pos[1] - 35 < gh) { B.dead = true; explosion([B.pos[0], gh, B.pos[2]], 4, false); msg('The booster missed the tower and crashed', '#ffb04a'); }
}
// ---- launch autopilot: gravity turn east into a 200 km orbit (Starship) ----
let LAP = null;
function lapToggle() {
  if (LAP) { LAP = null; msg('Launch autopilot off'); return true; }
  if (!jet.d.vertical || jet.orb || jet.alt > 150000) return false;
  LAP = { phase: 'ascent' }; msg('Launch autopilot: gravity turn into a 200 km orbit · P again to take over', '#9fd4ff');
  if (jet.onPad) radio('STARBASE', 'Starship, Starbase. You are go for launch. Ignition in three, two, one.');
  return true;
}
function lapStep(dt) {
  const j = jet; if (!LAP || j.crashed) { LAP = null; return; }
  const alt = j.alt, oi = orbitInfo(j) || {};
  let want, thr = 1;
  if (LAP.phase === 'ascent') {
    const th = alt < 800 ? 0 : clamp(Math.pow((alt - 800) / 110000, 0.55), 0, 1) * 1.45;   // angle from vertical
    want = [Math.sin(th), Math.cos(th), 0];
    thr = alt > 9000 && alt < 16000 && j.d.starship === 1 ? 0.78 : 1;
    if (j.d.starship === 1 && j.prop <= 1) doStage();
    if (j.d.starship === 2 && oi.ap > 205000) { LAP.phase = 'coast'; msg('Main engine cut-off · coasting to apoapsis', '#9fd4ff'); }
  } else if (LAP.phase === 'coast') {
    const h = norm([j.vel[0], 0, j.vel[2]]); want = h; thr = 0;
    if (j.vel[1] < 25 && alt > 150000) { LAP.phase = 'circ'; msg('Circularisation burn', '#9fd4ff'); }
  } else if (LAP.phase === 'circ') {
    const h = norm([j.vel[0], 0, j.vel[2]]); want = h; thr = oi.pe > 185000 || oi.esc ? 0 : 1;
    if (oi.pe > 185000) { LAP = null; j.throttle = 0; msg('Orbit achieved! ' + Math.round(oi.ap / 1000) + ' × ' + Math.round(oi.pe / 1000) + ' km · P for the travel autopilot', '#6dff9a'); radio('STARBASE', 'Starship, you are in orbit. Welcome to space.'); return; }
  }
  j.throttle = thr;
  const nose = qrot(j.q, [0, 0, -1]), e = cross(nose, norm(want)), eb = toStdG(qrot(qconjG(j.q), e));
  inp.pitch = clamp(eb[1] * 5, -1, 1); inp.yaw = clamp(eb[2] * 5, -1, 1); inp.roll = clamp(-j.w[0] * 2, -1, 1);
}
const toStdG = m => [-m[2], m[0], -m[1]];
const qconjG = q => [-q[0], -q[1], -q[2], q[3]];
// ---- ISS docking: the port is the forward module (PMA-2) at the station's -Z end, facing the direction of travel ----
let AUTODOCK = false;
const STA_PORT_Z = -43.4;
function noseDist(d) { let mz = 0; for (const h of d.hard) mz = Math.min(mz, h[2]); return (d.cg[2] - mz); }
function dockGeom(j) {   // nose position relative to the port, along the approach axis and sideways
  const vdir = qrot(STA.q, [0, 0, -1]), port = staPort(), nose = j.worldPoint([0, 0, j.d.cg[2] - noseDist(j.d)]);
  const d = sub(nose, port); d[0] = wrapDx(d[0]);
  const s = dot(d, vdir), lat = sub(d, scl(vdir, s)), nd = qrot(j.q, [0, 0, -1]);
  return { vdir, s, lat, latL: len(lat), D: len(d), align: Math.acos(clamp(dot(nd, scl(vdir, -1)), -1, 1)), cl: -dot(sub(j.vel, STA.vel), norm(d)), rv: len(sub(j.vel, STA.vel)) };
}
function autoDockStep(j, dt) {
  const G = dockGeom(j);
  if (G.D > 4000) { AUTODOCK = false; msg('Auto-dock off — too far from the station', '#ffb04a'); return; }
  const vApp = clamp(G.s * 0.04, 0.25, 12) * (G.latL > 6 ? 0.2 : 1), vLat = scl(G.lat, -Math.min(0.25, 2 / Math.max(G.latL, 1)));
  const behind = G.s < 0;   // nose is behind the port plane: back off along the axis first
  const vc = add(STA.vel, add(scl(G.vdir, behind ? 3 : -vApp), vLat));
  j.vel = add(j.vel, scl(sub(vc, j.vel), 1 - Math.exp(-dt * 1.5)));
  j.q = slerp(j.q, quatFromDir(scl(G.vdir, -1)), 1 - Math.exp(-dt * 1.2)); j.w = scl(j.w, Math.exp(-dt * 4)); j.throttle = 0;
}
function tryDock(j) {
  if (STA.docked) return;
  const G = dockGeom(j), rz = FM.CFG.realistic;
  if (G.D < (rz ? 2.5 : 4.5) && G.rv < (rz ? 0.8 : 2.5) && G.align < (rz ? 0.3 : 0.6)) {
    STA.docked = true; AUTODOCK = false; j.throttle = 0;
    msg('DOCKED at the International Space Station · U to undock · K for a spacewalk', '#9fe0a0'); radio('HOUSTON', 'Capture confirmed. Welcome aboard the station.'); audio.burst(0.3, 300, 60, 0.4);
  }
}
function dockedPose(j) {
  const vdir = qrot(STA.q, [0, 0, -1]), port = staPort();
  j.q = quatFromDir(scl(vdir, -1)); j.pos = add(port, scl(vdir, noseDist(j.d) - 0.2)); j.pos[0] = STA.pos[0] + (j.pos[0] - STA.pos[0]);
}
function drawDockHUD(w, h) {
  if (STA.docked || !STA.pos || jet.orb || jet.alt < 100000) return;
  const G = dockGeom(jet); if (G.D > 2500) return;
  const x0 = w - 300, y0 = h * 0.38, rz = FM.CFG.realistic;
  ctx.save(); ctx.fillStyle = 'rgba(6,14,18,0.62)'; roundRect(x0, y0, 280, 170, 10); ctx.fill();
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#9fe0ff'; ctx.font = '700 16px "Barlow Condensed", sans-serif';
  ctx.fillText('DOCKING · ISS FORWARD PORT' + (AUTODOCK ? ' · AUTO' : ''), x0 + 14, y0 + 18);
  const ok = (v, a, b) => v < a ? '#6dff9a' : v < b ? '#ffd27a' : '#ff7a6a';
  ctx.font = '500 15px "Barlow Condensed", sans-serif';
  const rows = [['Range', G.D.toFixed(G.D < 100 ? 1 : 0) + ' m', '#e8f1ec'], ['Closing', (G.cl >= 0 ? '+' : '') + G.cl.toFixed(2) + ' m/s', ok(Math.abs(G.cl) - (G.D < 50 ? 0 : 3), rz ? 0.8 : 2.5, 4)],
    ['Offset', G.latL.toFixed(1) + ' m', ok(G.latL, rz ? 1.5 : 3, 8)], ['Alignment', (G.align * R2D).toFixed(0) + '°', ok(G.align, rz ? 0.3 : 0.6, 1)]];
  rows.forEach((r, i) => { ctx.fillStyle = 'rgba(200,215,210,0.8)'; ctx.fillText(r[0], x0 + 14, y0 + 46 + i * 22); ctx.fillStyle = r[2]; ctx.textAlign = 'right'; ctx.fillText(r[1], x0 + 160, y0 + 46 + i * 22); ctx.textAlign = 'left'; });
  // target cross: where the port is relative to your nose, sideways
  const cx = x0 + 222, cy = y0 + 95, R0 = 44;
  ctx.strokeStyle = 'rgba(160,220,255,0.6)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, R0, 0, 7); ctx.moveTo(cx - R0, cy); ctx.lineTo(cx + R0, cy); ctx.moveTo(cx, cy - R0); ctx.lineTo(cx, cy + R0); ctx.stroke();
  const up = qrot(jet.q, [0, 1, 0]), rt = qrot(jet.q, [1, 0, 0]), sc = R0 / Math.max(10, G.latL * 1.4);
  const px = clamp(-dot(G.lat, rt) * sc, -R0, R0), py = clamp(dot(G.lat, up) * sc, -R0, R0);
  ctx.fillStyle = ok(G.latL, rz ? 1.5 : 3, 8); ctx.beginPath(); ctx.arc(cx + px, cy + py, 5, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(200,215,210,0.75)'; ctx.font = '500 13px "Barlow Condensed", sans-serif';
  ctx.fillText(AUTODOCK ? 'O — cancel auto-dock' : 'O — auto-dock · nose to the port, slow', x0 + 14, y0 + 152);
  ctx.restore();
}
// ---- satellites: Hubble and a Starlink train in low orbit (flat frame), GPS in medium orbit (globe frame) ----
const SATS = [
  { name: 'HUBBLE', pre: 'hubble', alt: 540000, z: 52000, x0: -260000, hd: 0.0 },
  ...Array.from({ length: 24 }, (_, i) => ({ name: i === 0 ? 'STARLINK TRAIN' : null, pre: 'starlink', alt: 330000, z: -38000 + i * 40, x0: -150000 - i * 2200, hd: 0.0, link: true }))];
function satPos(s) { const v = Math.sqrt(GM_E / (RE_F + s.alt)); return [wrapDx(s.x0 + v * time), s.alt, s.z]; }
function gpsSats() {
  if (!HOME_B) return [];
  const R = RE_F + 20200000, w = 2 * Math.PI / 43080, out = [];
  for (let k = 0; k < 6; k++) {
    const inc = 55 * D2R, raan = k * 60 * D2R, ph = time * w + k * 1.3;
    const a = [Math.cos(raan), 0, Math.sin(raan)], b = [-Math.sin(raan) * Math.cos(inc), Math.sin(inc), Math.cos(raan) * Math.cos(inc)];
    const g = add(scl(a, Math.cos(ph)), scl(b, Math.sin(ph)));
    out.push({ name: 'GPS IIF-' + (k + 1), pos: add(EC, scl(m3world(HOME_B, g), R)), dir: m3world(HOME_B, add(scl(a, -Math.sin(ph)), scl(b, Math.cos(ph)))) });
  }
  return out;
}
// ---- the Tesla Roadster with Starman, drifting 20,000 km above Earth ----
const RD = { pos: null, q: [0, 0, 0, 1], spin: [0.02, 0.05, 0.013], found: false, flown: false, hint: false };
let rdModel = null, rdLoading = false;
function rdInit() {
  if (RD.pos || !HOME_B) return;
  const md = norm(sub(MOON_W, EC)), side = norm(cross(md, m3world(HOME_B, [0, 0, 1])));
  RD.pos = add(EC, scl(norm(add(scl(md, 0.8), scl(side, 0.6))), RE_F + 20000000));
  try { RD.found = localStorage.getItem('stv_roadster') === '1'; } catch (e) { }
  if (RD.found && !DESTS.includes('roadster')) DESTS.push('roadster');
}
function rdStep(dt) {
  if (!jet.orb) return; rdInit(); if (!RD.pos) return;
  if (!RD.flown) { const wq = RD.spin; RD.q = qnorm(qmul(RD.q, [wq[0] * dt * 0.5, wq[1] * dt * 0.5, wq[2] * dt * 0.5, 1])); }
  const d = len(sub(RD.pos, jet.pos));
  if (!rdModel && !rdLoading && d < 5e7) { rdLoading = true; fetchAsset(ASSET.roadster).then(async r => { if (r) rdModel = await R.loadGLB(await r.arrayBuffer(), null, false); }); }
  if (!RD.hint && jet.alt > 3e6) { RD.hint = true; radio('HOUSTON', 'Be advised, unidentified red object on long-range radar, about twenty thousand kilometres up. It looks like… a car?'); }
  if (!RD.found && d < 3000) { RD.found = true; try { localStorage.setItem('stv_roadster', '1'); } catch (e) { } if (!DESTS.includes('roadster')) DESTS.push('roadster');
    msg('You found the Tesla Roadster and Starman! Don’t panic. Step out (K) and float into it to take it for a drive.', '#ff8a8a'); radio('HOUSTON', 'Confirmed: a cherry-red Roadster with a dummy in a spacesuit at the wheel. Don’t panic.'); }
}
let PARK = null;   // your own vehicle, parked while you drive the Roadster
function boardRoadster() {
  PARK = { key: plane.key, d: jet.d, pos: jet.pos.slice(), q: jet.q.slice(), vel: jet.vel.slice(), orb: jet.orb, prop: jet.prop, prop2: jet.prop2 };
  plane = PLANES.roadster; world.setPlane(FM.ROADSTER); jet = world.player; jet.orb = true;
  jet.pos = RD.pos.slice(); jet.q = RD.q.slice(); jet.vel = PARK.vel.slice(); jet.w = [0, 0, 0]; jet.throttle = 0; RD.flown = true;
  AST.on = false; msg('You are driving the Roadster in space. W/S A/D Q/E steer, Shift thrust. Starman rides along.', '#ff8a8a');
}
function boardParked() {
  RD.pos = jet.pos.slice(); RD.q = jet.q.slice(); RD.flown = false;
  const P = PARK; PARK = null; plane = PLANES[P.key]; world.setPlane(P.d); jet = world.player;
  jet.orb = P.orb; jet.pos = P.pos; jet.q = P.q; jet.vel = P.vel; jet.w = [0, 0, 0]; jet.prop = P.prop; jet.prop2 = P.prop2; jet.throttle = 0;
  AST.on = false; msg('Back in the ' + plane.label, '#9fd4ff');
}
// ---- asteroid field around Ceres ----
function hash3(a, b, c) { let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function asteroidsNear(cam) {
  const C = BODIES.find(b => b.name === 'Ceres'); if (!C || !jet.orb) return [];
  if (len(sub(cam, C.W)) > 6e7) return [];
  const cs = 40000, out = [], ci = cam.map(v => Math.floor(v / cs));
  for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) for (let c = -3; c <= 3; c++) {
    const i = ci[0] + a, j = ci[1] + b, k = ci[2] + c, h = hash3(i, j, k); if (h > 0.4) continue;
    const p = [(i + hash3(j, k, i)) * cs, (j + hash3(k, i, j)) * cs, (k + hash3(i + 7, j, k)) * cs];
    if (len(sub(p, C.W)) < C.R * 1.3) continue;
    const r = 60 + Math.pow(hash3(k, j + 3, i), 3) * 2500;
    out.push({ p, r, v: Math.floor(h * 7.5) % 3, q: qnorm([hash3(i, 1, k) - .5, hash3(2, j, k) - .5, hash3(i, j, 3) - .5, 1]) });
  }
  return out;
}
// ---- flags: plant the US flag on the Moon or Mars (F during a moonwalk) ----
let FLAGS = [];
try { FLAGS = JSON.parse(localStorage.getItem('stv_flags') || '[]'); } catch (e) { FLAGS = []; }
function plantFlag() {
  if (!AST.on || AST.mode !== 'surface' || !AST.body) { msg('Plant a flag during a moonwalk — step out on the Moon or Mars first', '#ffb04a'); return; }
  const B = AST.body, bi = BODIES.indexOf(B);
  if (bi !== 0 && bi !== 3) { msg('Flags are for the Moon and Mars', '#ffb04a'); return; }
  const up = evaUp(AST.pos).up, { f } = evaBasis(up), p = add(AST.pos, scl(f, 1.4)), n = norm(sub(p, B.W));
  FLAGS.push({ b: bi, n: m3geo(HOME_B, n), f: m3geo(HOME_B, f) }); if (FLAGS.length > 40) FLAGS.shift();
  try { localStorage.setItem('stv_flags', JSON.stringify(FLAGS)); } catch (e) { }
  AST.flagT = 1.5; audio.click();
  msg('You planted the flag on ' + (bi === 0 ? 'the Moon' : 'Mars') + '! 🇺🇸', '#9fe0a0'); radio('HOUSTON', bi === 0 ? 'That’s one small step. Beautiful flag, Stratovant.' : 'First flag on Mars. History made today.');
  if (MISSION) MISSION.flag = bi;
}
// ---- habitat interiors: domes you can walk into through the airlock on their +X side ----
const HAB = { 'Artemis Base': [{ c: [0, 0], r: 8, door: 0.26 }, { c: [22, 6], r: 6 }, { c: [-18, 10], r: 6 }], 'Ares Station': [{ c: [0, 0], r: 11, door: 0.2 }, { c: [28, 4], r: 8 }, { c: [-26, 8], r: 8 }, { c: [6, -30], r: 7 }] };
function siteFrame(s, body) { const up = norm(sub(s.W, body.W)); let rt = norm(cross(m3world(HOME_B, [0, 0, 1]), up)); if (len(rt) < 0.1) rt = [1, 0, 0]; return { o: s.W, up, rt, bk: cross(rt, up) }; }
function habSiteNear(p) {
  const B = AST.body; if (!B) return null;
  const sites = B === BODIES[0] ? MOONF.sites : B === BODIES[3] ? MARSF.sites : [];
  for (const s of sites) if (HAB[s.name] && len(sub(s.W, p)) < 300) return s;
  return null;
}
function habCollide(prev, next) {   // returns the corrected position; sets AST.inside
  const s = habSiteNear(next); AST.inside = null; if (!s) return next;
  const Fr = siteFrame(s, AST.body), L = p => { const d = sub(p, Fr.o); return [dot(d, Fr.rt), dot(d, Fr.up), dot(d, Fr.bk)]; };
  const a = L(prev), b = L(next);
  for (const H of HAB[s.name]) {
    const da = Math.hypot(a[0] - H.c[0], Math.max(a[1], 0), a[2] - H.c[1]), db = Math.hypot(b[0] - H.c[0], Math.max(b[1] + 1.7, 0), b[2] - H.c[1]);
    const ra = Math.hypot(a[0] - H.c[0], a[2] - H.c[1]), dbh = Math.hypot(b[0] - H.c[0], b[2] - H.c[1]);
    const ang = Math.atan2(b[2] - H.c[1], b[0] - H.c[0]), inDoor = H.door && Math.abs(ang) < H.door * 0.8 && b[1] < 1.2;
    const wasIn = ra < H.r - 0.35, isIn = dbh < H.r - 0.35;
    if (wasIn !== isIn && !inDoor && Math.abs(dbh - H.r) < 1.2) return prev;   // walls: only through the airlock
    if (isIn && db > H.r - 0.2) return prev;                                       // ceiling
    if (isIn && H.door) AST.inside = s.name;
  }
  // airlock tunnel walls
  const H0 = HAB[s.name][0]; if (b[0] > H0.r - 0.8 && b[0] < H0.r + 3.4 && Math.abs(b[2]) > 1.25 && Math.abs(b[2]) < 1.8 && b[1] < 2.6) return prev;
  return next;
}
// ---- stranded astronaut (campaign) ----
let STRAND = null;
// ---- comet tail ----
function cometFX() {
  const C = BODIES.find(b => b.name === 'Comet'); if (!C || !jet.orb || !lastSunW) return;
  const d = len(sub(C.W, camPos)); if (d > 6e9) return;
  const away = scl(lastSunW, -1), side = norm(cross(away, [0, 1, 0]));
  billboard(C.W, 6.5e4, [0.75, 0.9, 1.0, 0.55], 1, 0);
  for (let i = 0; i < 14; i++) {
    const t0 = i / 14, t1 = (i + 1) / 14, L = 4.5e7;
    const p0 = add(C.W, add(scl(away, L * t0), scl(side, L * 0.12 * t0 * t0))), p1 = add(C.W, add(scl(away, L * t1), scl(side, L * 0.12 * t1 * t1)));
    quad(p0, p1, 2e4 + 2.2e6 * t0, 2e4 + 2.2e6 * t1, [1, .97, .9, 0.32 * (1 - t0)], [1, .97, .9, 0.32 * (1 - t1)], 3, 0, 1);   // curved dust tail
    const q0 = add(C.W, scl(away, L * 1.3 * t0)), q1 = add(C.W, scl(away, L * 1.3 * t1));
    quad(q0, q1, 1e4 + 4e5 * t0, 1e4 + 4e5 * t1, [0.45, 0.7, 1, 0.4 * (1 - t0)], [0.45, 0.7, 1, 0.4 * (1 - t1)], 5, 0, 1);   // straight blue ion tail
  }
}
// ---- Earth at night: city lights painted onto a texture from a list of the world's big cities and the land mask ----
const WORLD_CITIES = [[40.7,-74,9],[34.05,-118.2,8],[41.9,-87.6,6],[29.8,-95.4,5],[33.7,-84.4,4],[25.8,-80.2,4],[32.8,-96.8,5],[47.6,-122.3,4],[37.8,-122.4,5],[39.0,-77.0,5],[42.4,-71.1,5],[39.95,-75.2,4],[45.5,-73.6,4],[43.7,-79.4,5],[49.3,-123.1,3],[19.4,-99.1,8],[20.7,-103.3,4],[25.7,-100.3,4],[23.1,-82.4,3],[4.7,-74.1,5],[-12.0,-77.0,5],[-33.4,-70.6,5],[-34.6,-58.4,7],[-23.5,-46.6,9],[-22.9,-43.2,7],[-15.8,-47.9,3],[-3.1,-60,2],[10.5,-66.9,4],[51.5,-0.1,8],[48.9,2.35,8],[52.5,13.4,5],[40.4,-3.7,6],[41.4,2.2,5],[41.9,12.5,5],[45.5,9.2,5],[47.4,8.5,3],[48.2,16.4,4],[50.1,8.7,4],[52.4,4.9,4],[50.8,4.4,4],[53.6,10.0,4],[48.1,11.6,4],[55.7,12.6,3],[59.3,18.1,3],[60.2,24.9,2],[59.9,10.8,2],[52.2,21.0,4],[50.1,14.4,3],[47.5,19.0,4],[44.4,26.1,4],[37.98,23.7,4],[41.0,29.0,8],[39.9,32.9,4],[55.75,37.6,9],[59.9,30.3,5],[50.45,30.5,5],[53.9,27.6,3],[38.7,-9.1,3],[53.3,-6.3,3],[55.9,-3.2,2],[53.5,-2.2,4],[30.0,31.2,8],[31.2,29.9,4],[33.6,-7.6,4],[36.8,3.1,4],[36.8,10.2,3],[6.5,3.4,7],[9.1,7.5,3],[5.6,-0.2,3],[14.7,-17.4,3],[-1.3,36.8,4],[9.0,38.7,4],[-6.8,39.3,4],[-26.2,28.0,6],[-33.9,18.4,4],[-4.3,15.3,5],[15.6,32.5,4],[24.7,46.7,5],[21.5,39.2,4],[25.2,55.3,5],[24.5,54.4,3],[25.3,51.5,3],[29.4,48.0,3],[33.3,44.4,5],[35.7,51.4,7],[32.6,51.7,3],[33.9,35.5,3],[32.1,34.8,4],[31.95,35.9,3],[24.9,67.0,8],[31.5,74.3,7],[33.7,73.0,3],[28.6,77.2,9],[19.1,72.9,9],[13.1,80.3,6],[12.97,77.6,7],[22.6,88.4,8],[17.4,78.5,6],[23.0,72.6,5],[18.5,73.9,5],[26.9,80.9,4],[26.9,75.8,4],[23.8,90.4,8],[27.7,85.3,3],[6.9,79.9,3],[16.8,96.2,4],[13.75,100.5,7],[21.0,105.8,5],[10.8,106.7,6],[3.1,101.7,5],[1.35,103.8,5],[-6.2,106.8,8],[-7.25,112.75,4],[14.6,121.0,8],[22.3,114.2,7],[23.1,113.3,8],[22.5,114.1,7],[31.2,121.5,9],[39.9,116.4,9],[39.1,117.2,6],[30.6,114.3,6],[30.6,104.1,6],[29.6,106.5,6],[34.3,108.9,5],[32.1,118.8,5],[30.3,120.2,5],[36.1,120.4,4],[38.0,114.5,4],[41.8,123.4,5],[45.75,126.6,4],[43.8,125.3,4],[25.0,121.5,5],[37.6,127.0,8],[35.1,129.0,5],[35.7,139.7,10],[34.7,135.5,8],[35.2,136.9,5],[43.1,141.3,3],[33.6,130.4,4],[39.0,125.75,2],[-33.9,151.2,5],[-37.8,145.0,5],[-27.5,153.0,3],[-31.95,115.9,3],[-34.9,138.6,2],[-36.85,174.8,3],[21.3,-157.9,2],[61.2,-149.9,1],[64.1,-21.9,1],[43.2,76.9,3],[41.3,69.3,4],[51.2,71.4,2],[55.0,82.9,3],[56.8,60.6,3],[43.1,131.9,2],[52.3,104.3,2],[-8.8,13.2,4],[-18.9,47.5,3],[-25.9,32.6,2],[12.0,8.5,3],[-17.8,31.0,2],[18.5,-69.9,3],[18.0,-76.8,2],[9.0,-79.5,2],[14.6,-90.5,3],[-0.2,-78.5,3],[-16.5,-68.1,3],[-25.3,-57.6,2],[-34.9,-56.2,3]];
function buildNightLights(mask) {
  const W = 2048, H = 1024, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  const px = (la, lo) => [(lo / 360 + 0.5) * W, (0.5 - la / 180) * H];
  // scattered towns on land, denser in the temperate belts and the busy regions
  const dense = [[25, 50, -10, 40, 1.0], [25, 48, -100, -70, 1.0], [8, 35, 68, 92, 1.1], [20, 42, 100, 122, 1.2], [31, 43, 128, 142, 1.0], [-35, -15, -60, -40, 0.5], [30, 38, 30, 50, 0.6], [-10, 15, -10, 40, 0.3]];
  const MD = mask ? mask.getContext('2d').getImageData(0, 0, mask.width, mask.height).data : null;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 60000; n++) {
    const la = (rnd() - 0.5) * 150, lo = (rnd() - 0.5) * 360;
    if (MD) { const u = Math.floor((lo / 360 + 0.5) * mask.width), v = Math.floor((0.5 - la / 180) * mask.height); if (MD[(v * mask.width + u) * 4] < 128) continue; }
    let w = Math.abs(la) > 62 ? 0.02 : 0.08; for (const [a0, a1, o0, o1, k] of dense) if (la > a0 && la < a1 && lo > o0 && lo < o1) w += k;
    if (rnd() > w) continue;
    const [x, y] = px(la, lo); c.fillStyle = 'rgba(255,190,110,' + (0.18 + rnd() * 0.35) + ')'; c.fillRect(x, y, 1, 1);
  }
  for (const [la, lo, s] of WORLD_CITIES) {
    const [x, y] = px(la, lo), r = 1.2 + s * 0.9;
    const g = c.createRadialGradient(x, y, 0, x, y, r * 2.6); g.addColorStop(0, 'rgba(255,220,160,1)'); g.addColorStop(0.35, 'rgba(255,170,80,0.55)'); g.addColorStop(1, 'rgba(255,140,60,0)');
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 2.6, 0, 7); c.fill();
    for (let k = 0; k < s * 4; k++) { const a = rnd() * 6.28, d = r * (1 + rnd() * 3.5); c.fillStyle = 'rgba(255,190,110,0.5)'; c.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, 1, 1); }
  }
  return cv;
}

function modelOf(k) { if (GEN[k] && GEN[k].m) return GEN[k].m; return ({ shuttle: stsModel, starship: ssModel, darkstar: dsModel, f35: f35Model, b2: b2Model, yf23: yfModel, af1: afModel, p51: p51Model, m2000: m2kModel, uh60: uhModel })[k] || null; }
function starman(Mcar, jets) {   // Starman at the wheel: seated, one arm on the door
  if (!astroModel) return;
  const M = M4.mul(Mcar, M4.trans([-0.38, -0.36, 0.42]));
  jets.push({ M, model: astroModel, shadow: false, partM: astroPartM(SEATED) });
}
function strandStep(dt) {
  const S_ = STRAND; if (!S_) return;
  if (!STA.pos || jet.orb) return;
  if (!S_.held) { S_.srel = add(S_.srel, scl(S_.v, dt)); S_.q = qnorm(qmul(S_.q, [0.05 * dt, 0.11 * dt, 0.03 * dt, 1])); }
  if (AST.on && AST.mode === 'space') {
    const me = sub(evaWorld(), STA.pos); me[0] = wrapDx(me[0]);
    if (!S_.held && len(sub(me, S_.srel)) < 3.5) { S_.held = true; msg('Got him! Bring him back to the station airlock', '#6dff9a'); radio('ASTRONAUT', 'Oh thank goodness. My tether snapped. Take me home!'); }
    if (S_.held) { S_.srel = add(me, qrot(jet.q, [0.9, -0.4, 0.6])); S_.q = slerp(S_.q, evaQuat(), 1 - Math.exp(-dt * 2)); }
  }
  S_.rel = sub(add(STA.pos, S_.srel), jet.pos); S_.rel[0] = wrapDx(S_.rel[0]);   // relative to you, for drawing
}
/* ---------------- Mars dust storms and the astronaut's helmet lights ----------------
   Storms come and go while you are near Mars: the sky turns to brown murk, the sun fades to a dim disc and visibility drops to a few hundred metres. */
const STORM = { k: 0, target: 0, t: 0, next: -1, dur: 0, zone: 0, said: 0 };
function stormStep(dt) {
  const M = BODIES && BODIES[3];
  if (!jet.orb || !M) { STORM.k = Math.max(0, STORM.k - dt * 0.1); STORM.zone = 0; return; }
  const P = AST.on ? evaWorld() : jet.pos, h = len(sub(P, M.W)) - M.R;
  STORM.zone = 1 - smooth(8000, 45000, h);
  if (h < 400000) {
    if (STORM.next < 0) STORM.next = Math.random() < 0.5 ? 15 + Math.random() * 30 : 150 + Math.random() * 200;   // first visit: often a storm soon
    STORM.t += dt;
    if (STORM.target === 0 && STORM.t > STORM.next) { STORM.target = 0.65 + Math.random() * 0.35; STORM.t = 0; STORM.dur = 150 + Math.random() * 200; radio('ARES STATION', 'Dust storm rolling in from the south. Visibility is going to drop to almost nothing — get your helmet lights on.'); }
    else if (STORM.target > 0 && STORM.t > STORM.dur) { STORM.target = 0; STORM.t = 0; STORM.next = 120 + Math.random() * 300; radio('ARES STATION', 'The storm is blowing over. Skies clearing.'); }
  }
  STORM.k += (STORM.target - STORM.k) * (1 - Math.exp(-dt / 12));
  // blowing dust around you
  const K = STORM.k * STORM.zone;
  if (K > 0.15) {
    const up = norm(sub(P, M.W)), wd = norm(cross(up, m3world(HOME_B, [0, 0, 1])));
    for (let i = 0; i < Math.ceil(K * 7); i++) {
      const o = [(Math.random() - .5) * 80, (Math.random() - .5) * 30, (Math.random() - .5) * 80], v = 14 + Math.random() * 22;
      spawn({ p: add(camPos, o), v: add(scl(wd, v), scl(up, (Math.random() - .5) * 3)), s: 2 + Math.random() * 5, g: 1.5, life: 1.8 + Math.random() * 1.5, k: 0, c: [.42, .25, .14, .32 * K], drag: 0 });
    }
  }
}
function dustFS() {
  const K = STORM.k * STORM.zone; if (K < 0.01) return null;
  return { k: Math.min(1, K * 1.05), dens: 1 / (90 + 1400 * (1 - K)), c: [0.62, 0.36, 0.2], b: 0.05 + 0.05 * (1 - K), sky: 0.98 };
}
function helmetLampOn() { return AST.on && !!AST.lampMan; }   // L switches them on and off
function helmetSpot() {
  if (!helmetLampOn()) return null;
  const P = evaWorld(), up = evaUpNow(), { f } = evaBasis(up);
  const head = add(add(P, scl(up, 1.68)), scl(f, 0.2));
  const d = camMode === 'cockpit' ? qrot(camQ, [0, 0, -1]) : norm(sub(scl(f, Math.cos(0.32)), scl(up, Math.sin(0.32))));
  return { p: sub(head, camPos), d, i: 1.7 };
}
/* ---------------- Zurich landmark placement (real coordinates) ---------------- */
function llxz(la, lo) { return [(lo - GEO0.lon) * D2R * 6371000 * Math.cos(GEO0.lat * D2R), (GEO0.lat - la) * D2R * 6371000]; }
function zrhBlocked(x, z) {   // keep generic city blocks out of the landmark footprints and the track yard
  if (!TER) return false;
  if (!ZRH_PL) ZRH_PL = zurichPlacements();
  const R = { lm1_: 45, lm2_: 35, lm3_: 30, lm4_: 45, lm5_: 30, lm6_: 110, lm7_: 75, lm8_: 50, lm9_: 40, lm20_: 165 };
  for (const L of ZRH_PL) { const r = R[L.pre]; if (r && Math.hypot(x - L.p[0], z - L.p[2]) < r) return true; }
  return false;
}
function zurichPlacements() {
  const out = [], put = (id, la, lo, rotDeg, bridge, len) => {
    const [x, z] = llxz(la, lo), r = -rotDeg * D2R;
    let y = TER.H(x, z);
    if (bridge) { const ux = Math.cos(r) * len / 2, uz = -Math.sin(r) * len / 2; y = Math.min(TER.H(x + ux, z + uz), TER.H(x - ux, z - uz)) + 0.6; }
    out.push({ pre: 'lm' + id + '_', p: [x, y, z], r });
  };
  put(1, 47.3700, 8.5441, 0); put(2, 47.3697, 8.5413, 0); put(3, 47.3712, 8.5409, 0);   // Grossmünster, Fraumünster, St. Peter
  put(4, 47.3861, 8.5173, 32); put(5, 47.3843, 8.5289, 0);                              // Prime Tower, Josefstrasse chimney
  put(6, 47.3779, 8.5403, 20); put(7, 47.3764, 8.5481, 90); put(8, 47.3742, 8.5486, 0); put(9, 47.3650, 8.5468, 0);   // HB, ETH, University, Opera
  put(10, 47.3497, 8.4915, 0);                                                         // Uetliberg tower
  put(11, 47.3667, 8.5432, 8, true, 125); put(12, 47.3770, 8.5432, 22, true, 80); put(13, 47.3698, 8.5427, 0, true, 60); put(14, 47.3717, 8.5426, 5, true, 46);
  // track yard from the station hall west towards Altstetten
  const [ax, az] = llxz(47.3784, 8.5352), [bx, bz] = llxz(47.3858, 8.5085), L = Math.hypot(bx - ax, bz - az), rot = Math.atan2(-(bz - az), bx - ax);
  for (let s = 150; s < L; s += 300) { const x = ax + (bx - ax) * s / L, z = az + (bz - az) * s / L; out.push({ pre: 'lm20_', p: [x, TER.H(x, z) + 0.15, z], r: rot }); }
  return out;
}
/* ---------------- radio: on-screen transcript + speech ---------------- */
const RADIO = { lines: [], voice: null, q: [] };
function pickVoice() {
  try { const vs = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)); RADIO.voice = vs.find(v => /US|GB/.test(v.lang) && /male|David|Daniel|Guy|Google UK English Male/i.test(v.name)) || vs[0] || null; } catch (e) { }
}
try { speechSynthesis.onvoiceschanged = pickVoice; pickVoice(); } catch (e) { }
function radio(who, text, spoken) {
  RADIO.lines.push({ who, text, t: 9 }); if (RADIO.lines.length > 4) RADIO.lines.shift();
  audio.squelch(0.05);
  return;   // no text-to-speech: radio calls are shown as text only
  try {
    const u = new SpeechSynthesisUtterance(spoken || text);
    if (RADIO.voice) u.voice = RADIO.voice;
    u.rate = who === 'AWACS' ? 1.12 : 1.05; u.pitch = who === 'TOWER' ? 0.85 : who === 'WINGMAN' ? 1.1 : 0.95; u.volume = 0.9;
    u.onend = () => audio.squelch(0.04);
    speechSynthesis.speak(u);
  } catch (e) { }
}
function callout(text) { return; try { const u = new SpeechSynthesisUtterance(text); u.rate = 1.25; u.pitch = 0.7; if (RADIO.voice) u.voice = RADIO.voice; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) { } }
function drawRadio(w, h) {
  RADIO.lines.forEach(l => l.t -= 1 / 60);
  RADIO.lines = RADIO.lines.filter(l => l.t > 0);
  if (!RADIO.lines.length) return;
  ctx.save(); ctx.shadowBlur = 0; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const bw = Math.min(560, w - 520), bx = (w - bw) / 2, by = h - 34 - RADIO.lines.length * 22;
  ctx.fillStyle = 'rgba(8,14,20,0.6)'; roundRect(bx - 10, by - 14, bw + 20, RADIO.lines.length * 22 + 10, 8); ctx.fill();
  RADIO.lines.forEach((l, i) => {
    ctx.globalAlpha = clamp(l.t, 0, 1);
    ctx.font = '700 14px "Barlow Condensed", sans-serif'; ctx.fillStyle = l.who === 'TOWER' ? '#9fe0a0' : l.who === 'AWACS' ? '#ffd27a' : l.who === 'WINGMAN' ? '#9fd4ff' : '#e8f1ec';
    ctx.fillText(l.who, bx, by + i * 22);
    ctx.font = '500 15px "Barlow Condensed", sans-serif'; ctx.fillStyle = '#eef4f1';
    ctx.fillText(l.text, bx + 70, by + i * 22, bw - 70);
  });
  ctx.restore();
}
/* ---------------- wingmen orders and AWACS ---------------- */
function wingOrder(o) {
  const wing = world.drones.filter(d => d.side === 'blue' && d.alive);
  if (!wing.length) { msg('No wingmen', '#ffb04a'); return; }
  if (o === 'attack' && !(world.lock && world.lock.alive)) { radio('WINGMAN', 'Two, no target — lock one up first.'); return; }
  world.wingOrder = o;
  wing.forEach((d, i) => { d.tgtT = 0; d.form = [-28 - 22 * i, -2 + i * 2, 18 + 16 * i]; });
  const said = { attack: ['PILOT', CALLSIGN + ', engage my target.', 'WINGMAN', 'Two, engaging your target.'], cover: ['PILOT', CALLSIGN + ', cover me.', 'WINGMAN', 'Two, moving to cover. I have your six.'], form: ['PILOT', 'Flight, form up on me.', 'WINGMAN', 'Two, rejoining.'], free: ['PILOT', 'Flight, engage at will.', 'WINGMAN', 'Two, weapons free.'] }[o];
  radio(said[0], said[1]); setTimeout(() => radio(said[2], said[3]), 1500);
}
function braa(group) {
  const c = group.reduce((a, d) => add(a, d.pos), [0, 0, 0]).map(v => v / group.length), r = sub(c, jet.pos);
  const brg = Math.round(((Math.atan2(r[0], -r[2]) * R2D) + 360) % 360), nm = Math.round(len(r) / 1852), ang = Math.round(c[1] * 3.281 / 1000);
  const v = group.reduce((a, d) => add(a, d.vel), [0, 0, 0]), toMe = dot(norm(v), norm(scl(r, -1)));
  const asp = toMe > 0.7 ? 'hot' : toMe < -0.5 ? 'cold' : 'flanking';
  return { txt: (group.length > 1 ? group.length + '-ship group' : 'single') + ', BRAA ' + String(brg).padStart(3, '0') + ', ' + nm + ' miles, angels ' + ang + ', ' + asp, say: (group.length > 1 ? group.length + ' ship group' : 'single') + ', bra, ' + say(String(brg).padStart(3, '0')) + ', ' + nm + ' miles, angels ' + ang + ', ' + asp };
}
const AWACS = { t: 30, lastN: 0 };
function awacsStep(dt) {
  if (!war || war.intro != null || jet.crashed) return;
  AWACS.t -= dt;
  const reds = world.drones.filter(d => d.side === 'red' && d.alive);
  if (reds.length > AWACS.lastN) { AWACS.t = 0; }   // new contacts: call them right away
  if (!reds.length && AWACS.lastN) { radio('AWACS', 'Magic, picture clean.', 'Picture clean.'); AWACS.t = 60; }
  AWACS.lastN = reds.length;
  if (AWACS.t <= 0 && reds.length) {
    AWACS.t = 45;
    const b = braa(reds);
    radio('AWACS', CALLSIGN + ', Magic, ' + b.txt + ', hostile.', CALLSIGN + ', Magic, ' + b.say + ', hostile.');
  }
}
/* ---------------- air traffic control, ILS, runway lights, landing score ---------------- */
const CALLSIGN = 'Stratovant one-one';
const say = s => s.replace(/(\d)/g, ' $1 ').replace(/ 9 /g, ' niner ').replace(/\s+/g, ' ').trim();
function airports() {
  if (IS_ZRH()) return [{ name: 'Zurich', tower: 'Zurich Tower', elev: null, rwys: LSZH.rwy.map(r => ({ a: r.ends[0], b: r.ends[1], w: 60 })) }];
  return [{ name: 'Oregon coast airfield', tower: 'Coast Tower', rwys: [{ a: [0, -1540], b: [0, 1540], w: 45 }] }];
}
// each runway can be landed in two directions; a "landing end" has a threshold, a direction and a number
let LE_CACHE = null;
function landingEnds() {
  if (LE_CACHE && LE_CACHE.site === S.site && TER) return LE_CACHE.out;
  const out = [];
  for (const ap of airports()) for (const r of ap.rwys) {
    for (const [t, f] of [[r.b, r.a], [r.a, r.b]]) {
      const v = [f[0] - t[0], f[1] - t[1]], L = Math.hypot(v[0], v[1]), u = [v[0] / L, v[1] / L];
      const hdg = (Math.atan2(u[0], -u[1]) * R2D + 360) % 360;
      let num = Math.round(hdg / 10) % 36; if (num === 0) num = 36;
      out.push({ ap, thr: t, end: f, u, L, w: r.w, hdg, num: String(num).padStart(2, '0'), elev: FM.ground(t[0], t[1]) });
    }
  }
  LE_CACHE = { site: S.site, out };
  return out;
}
function activeEnd() {   // tower picks the landing direction with the most headwind
  const wb = wxWindBase();
  let best = null, bs = -1e9;
  for (const e of landingEnds()) { const s = -(wb[0] * e.u[0] + wb[2] * e.u[1]); if (s > bs + 0.5) { bs = s; best = e; } }
  return best;
}
function rwyRel(e, p) {   // along: metres past the threshold, cross: metres right of centreline
  const dx = p[0] - e.thr[0], dz = p[2] - e.thr[1];
  return { along: dx * e.u[0] + dz * e.u[1], cross: dx * -e.u[1] + dz * e.u[0] };
}
const ATC = { state: 'idle', t: 0, end: null, said: {}, air: 0, touch: null, score: null, lastCall: 99999, minFt: 1e9 };
function atcReset(mode) {
  Object.assign(ATC, { state: mode === 'runway' ? 'lineup' : mode === 'air' ? 'enroute' : 'off', t: 0, said: {}, air: 0, touch: null, score: null, lastCall: 99999, end: activeEnd(), sink: 0 });
}
function windPhrase() { const wb = wxWindBase(), kt = Math.round(len(wb) / 0.5144), dir = Math.round(((Math.atan2(-wb[0], wb[2]) * R2D) + 720) % 360 / 10) * 10 || 360; return kt < 3 ? ['wind calm', 'wind calm'] : ['wind ' + String(dir).padStart(3, '0') + ' at ' + kt, 'wind ' + say(String(dir).padStart(3, '0')) + ' at ' + say(String(kt))]; }
function atcStep(dt) {
  if (ATC.state === 'off' || jet.orb || war || !started) return;
  ATC.t += dt;
  const e = ATC.end || (ATC.end = activeEnd()); if (!e) return;
  const ap = e.ap, agl = jet.pos[1] - FM.ground(jet.pos[0], jet.pos[2]) - 2, R_ = rwyRel(e, jet.pos);
  const dist = Math.hypot(jet.pos[0] - e.thr[0], jet.pos[2] - e.thr[1]);
  if (!jet.onGround) ATC.air += dt; 
  const [wTxt, wSay] = windPhrase();
  const once = (k, who, txt, sp) => { if (!ATC.said[k]) { ATC.said[k] = true; radio(who, txt, sp); } };
  if (jet.crashed) { if (!ATC.said.crash && ATC.state !== 'off') { ATC.said.crash = true; setTimeout(() => radio('TOWER', 'Crash, crash, crash. All stations, ' + ap.tower + ', runway closed.'), 1500); } return; }
  if (ATC.state === 'lineup') {
    // the departure runway is the one we were placed on
    let dep = null, bd = 1e9; for (const le of landingEnds()) { const r = rwyRel(le, jet.pos); if (Math.abs(r.cross) < le.w && r.along > -50 && r.along < le.L && Math.abs(r.along) < bd) { bd = Math.abs(r.along); dep = le; } }
    if (ATC.t > 1.8) { const n = dep ? dep.num : e.num; once('to', 'TOWER', CALLSIGN + ', ' + ap.tower + ', runway ' + n + ', ' + wTxt + ', cleared for takeoff.', CALLSIGN + ', ' + ap.tower + ', runway ' + say(n) + ', ' + wSay + ', cleared for takeoff.'); }
    if (!jet.onGround && agl > 250) { ATC.state = 'departure'; ATC.t = 0; }
  } else if (ATC.state === 'departure') {
    if (ATC.t > 2) once('dep', 'TOWER', CALLSIGN + ', contact departure. Good day.');
    if (ATC.t > 30 || dist > 15000) { ATC.state = 'enroute'; ATC.t = 0; }
  } else if (ATC.state === 'enroute') {
    // inbound: close in, low, and either slow or dirty
    if (dist < 22000 && agl < 2600 && (jet.gear > 0.5 || jet.V < 130) && ATC.t > 6) {
      ATC.end = e; ATC.state = 'approach'; ATC.t = 0; ATC.said = {}; ATC.minFt = 1e9; ATC.lastCall = 99999;
      radio('TOWER', CALLSIGN + ', ' + ap.tower + ', runway ' + e.num + ', ' + wTxt + ', cleared to land. ILS ' + e.num + ' is on the HUD.', CALLSIGN + ', ' + ap.tower + ', runway ' + say(e.num) + ', ' + wSay + ', cleared to land.');
    }
  } else if (ATC.state === 'approach') {
    const ft = agl * 3.281;
    if (R_.along < 0 && dist < 6000 && agl < 350 && jet.gear < 0.5) once('gear', 'TOWER', CALLSIGN + ', check gear down.');
    // unstable: way off the glide path or the centreline close in
    const ils = ilsDev(e);
    if (R_.along < -400 && R_.along > -3500 && agl < 220 && (Math.abs(ils.gs) > 1.2 || Math.abs(ils.loc) > 2.2)) { once('ga', 'TOWER', CALLSIGN + ', unstable — go around, climb runway heading to three thousand.', CALLSIGN + ', go around.'); }
    // radio-altimeter callouts with the gear down
    if (jet.gear > 0.9 && R_.along > -6000 && R_.along < e.L) {
      for (const c of [1000, 500, 100, 50, 40, 30, 20, 10]) if (ft <= c && ATC.lastCall > c && jet.vel[1] < 0) { ATC.lastCall = c; callout(c >= 100 ? (c === 1000 ? 'one thousand' : c === 500 ? 'five hundred' : 'one hundred') : String(c)); break; }
      if (jet.vel[1] < 0) ATC.sink = -jet.vel[1];
    }
    if (jet.onGround && !ATC.touch && ATC.air > 8) {
      ATC.touch = { along: R_.along, cross: R_.cross, sink: ATC.sink, V: jet.V, bank: Math.abs(eulerOf(jet.q).roll) * R2D, on: Math.abs(R_.cross) < e.w / 2 && R_.along > -30 && R_.along < e.L, crab: 0 };
      { const f = qrot(jet.q, [0, 0, -1]); ATC.touch.crab = Math.abs(Math.asin(clamp(f[0] * -e.u[1] + f[2] * e.u[0], -1, 1))) * R2D; }
      ATC.score = scoreLanding(ATC.touch, e); ATC.scoreT = 12;
      saveLanding(ATC.score);
    }
    if (ATC.touch && jet.onGround && jet.V < 25) { once('vac', 'TOWER', CALLSIGN + ', ' + (ATC.score.grade <= 'B' ? 'nice landing. ' : '') + 'Welcome to ' + ap.name + ', vacate the runway when able.'); }
    if (!jet.onGround && ATC.touch && agl > 60) { ATC.touch = null; ATC.state = 'enroute'; ATC.t = 0; ATC.said = {}; once('tg', 'TOWER', CALLSIGN + ', roger, closed pattern approved.'); }
    if (dist > 30000) { ATC.state = 'enroute'; ATC.t = 0; ATC.said = {}; }
  }
}
function atcRequest() {
  if (jet.orb || war) { radio('TOWER', 'No tower on this frequency.'); return; }
  const e = activeEnd(); if (!e) return;
  const dist = Math.hypot(jet.pos[0] - e.thr[0], jet.pos[2] - e.thr[1]);
  radio('PILOT', e.ap.tower + ', ' + CALLSIGN + ', ' + (dist / 1852).toFixed(0) + ' miles out, request landing.');
  setTimeout(() => {
    if (dist > 90000) { radio('TOWER', CALLSIGN + ', you are too far out. Call again inside fifty miles.'); return; }
    ATC.end = e; ATC.state = 'approach'; ATC.t = 0; ATC.said = {}; ATC.lastCall = 99999; ATC.touch = null;
    const hdg = Math.round(((Math.atan2(e.thr[0] - e.u[0] * 9000 - jet.pos[0], -(e.thr[1] - e.u[1] * 9000 - jet.pos[2])) * R2D) + 360) % 360);
    const [wTxt, wSay] = windPhrase();
    radio('TOWER', CALLSIGN + ', ' + e.ap.tower + ', fly heading ' + String(hdg).padStart(3, '0') + ' to join the ILS runway ' + e.num + ', ' + wTxt + ', cleared to land.', CALLSIGN + ', fly heading ' + say(String(hdg).padStart(3, '0')) + ', join the I L S runway ' + say(e.num) + ', ' + wSay + ', cleared to land.');
  }, 2600);
}
function ilsDev(e) {   // degrees: loc > 0 means we are right of course; gs > 0 means above the 3 degree slope
  const R_ = rwyRel(e, jet.pos), toLoc = e.L + 300 - R_.along;   // localizer antenna past the far end
  const loc = Math.atan2(R_.cross, toLoc) * R2D;
  const toGs = 300 - R_.along, h = jet.pos[1] - e.elev - 2;
  const gs = Math.atan2(h, Math.max(1, toGs)) * R2D - 3;
  return { loc, gs, dist: Math.max(0, -R_.along), along: R_.along };
}
function scoreLanding(T, e) {
  const fpm = T.sink * 196.85;
  let s = 100, notes = [];
  if (!T.on) { s -= 60; notes.push('missed the runway'); }
  if (fpm > 600) { s -= 45; notes.push('very hard (' + Math.round(fpm) + ' fpm)'); } else if (fpm > 360) { s -= 22; notes.push('firm (' + Math.round(fpm) + ' fpm)'); } else if (fpm > 180) { s -= 8; notes.push(Math.round(fpm) + ' fpm'); } else notes.push('butter, ' + Math.round(fpm) + ' fpm');
  if (T.along < 150) { s -= 15; notes.push('short of the touchdown zone'); } else if (T.along > 900) { s -= Math.min(30, (T.along - 900) / 30); notes.push('long, ' + Math.round(T.along) + ' m in'); } else notes.push('in the touchdown zone');
  const c = Math.abs(T.cross); if (c > 4) { s -= Math.min(20, c * 1.5); notes.push(c.toFixed(0) + ' m off centre'); }
  if (T.bank > 4) { s -= Math.min(15, T.bank * 1.5); notes.push('wing low ' + T.bank.toFixed(0) + '°'); }
  if (T.crab > 5) { s -= Math.min(12, T.crab); notes.push('crabbed ' + T.crab.toFixed(0) + '°'); }
  s = Math.max(0, Math.round(s));
  const grade = s >= 90 ? 'A' : s >= 78 ? 'B' : s >= 62 ? 'C' : s >= 45 ? 'D' : 'F';
  return { s, grade, notes, fpm: Math.round(fpm), rwy: e.num, ap: e.ap.name, plane: plane.label };
}
function saveLanding(sc) { try { const L = JSON.parse(localStorage.getItem('strv_landings') || '[]'); L.push(Object.assign({ at: Date.now() }, sc)); localStorage.setItem('strv_landings', JSON.stringify(L.slice(-50))); } catch (e) { } }
function drawLandingCard(w, h) {
  if (!ATC.score || !(ATC.scoreT > 0)) return;
  ATC.scoreT -= 1 / 60;
  const sc = ATC.score, cw = 300, ch = 150, x = w - cw - 24, y = 90;
  ctx.save(); ctx.globalAlpha = clamp(ATC.scoreT, 0, 1); ctx.shadowBlur = 0;
  ctx.fillStyle = '#e9dfc6'; ctx.fillRect(x, y, cw, ch);
  ctx.fillStyle = '#2a241b'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = '13px "Special Elite", monospace'; ctx.fillText('LANDING REPORT · RWY ' + sc.rwy, x + 14, y + 22);
  ctx.font = '700 46px Oswald, "Barlow Condensed", sans-serif'; ctx.fillStyle = sc.grade <= 'B' ? '#2f5a2a' : sc.grade <= 'C' ? '#7a5a12' : '#a33a26'; ctx.fillText(sc.grade, x + 14, y + 72);
  ctx.font = '600 22px "Barlow Condensed", sans-serif'; ctx.fillStyle = '#2a241b'; ctx.fillText(sc.s + ' / 100', x + 64, y + 66);
  ctx.font = '13px "Special Elite", monospace'; ctx.fillStyle = '#5e5442';
  sc.notes.slice(0, 4).forEach((n, i) => ctx.fillText('· ' + n, x + 14, y + 94 + i * 15));
  ctx.restore();
}
function drawILS(w, h, cock) {
  if (ATC.state !== 'approach' || !ATC.end || jet.onGround) return;
  const e = ATC.end, d = ilsDev(e); if (d.dist > 25000 || d.along > 0) return;
  const cx = w / 2, cy = h / 2, R0 = Math.min(w, h) * 0.16;
  const lx = clamp(-d.loc / 2.5, -1, 1), gy = clamp(d.gs / 0.7, -1, 1);
  ctx.save(); ctx.shadowBlur = 0; ctx.lineWidth = 2;
  const col = cock ? 'rgba(90,255,140,0.9)' : 'rgba(255,215,120,0.95)';
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  for (let i = -2; i <= 2; i++) { if (!i) continue; ctx.beginPath(); ctx.arc(cx + i * R0 / 2, cy + R0 + 18, 3, 0, 6.28); ctx.stroke(); ctx.beginPath(); ctx.arc(cx + R0 + 18, cy + i * R0 / 2, 3, 0, 6.28); ctx.stroke(); }
  ctx.strokeStyle = col;
  ctx.beginPath(); ctx.moveTo(cx + lx * R0, cy - R0 * 0.6); ctx.lineTo(cx + lx * R0, cy + R0 * 0.6); ctx.stroke();   // localizer needle: fly toward it
  ctx.beginPath(); ctx.moveTo(cx - R0 * 0.6, cy + gy * R0); ctx.lineTo(cx + R0 * 0.6, cy + gy * R0); ctx.stroke();   // glide-slope needle
  ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(cx + lx * R0, cy + R0 + 10); ctx.lineTo(cx + lx * R0 + 6, cy + R0 + 18); ctx.lineTo(cx + lx * R0, cy + R0 + 26); ctx.lineTo(cx + lx * R0 - 6, cy + R0 + 18); ctx.fill();
  ctx.beginPath(); ctx.moveTo(cx + R0 + 10, cy + gy * R0); ctx.lineTo(cx + R0 + 18, cy + gy * R0 - 6); ctx.lineTo(cx + R0 + 26, cy + gy * R0); ctx.lineTo(cx + R0 + 18, cy + gy * R0 + 6); ctx.fill();
  ctx.font = '600 14px "Barlow Condensed", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('ILS ' + e.num + ' · ' + (d.dist / 1000).toFixed(1) + ' km · ' + (Math.abs(d.gs) < 0.25 && Math.abs(d.loc) < 0.5 ? 'ON GLIDEPATH' : (d.gs > 0.25 ? 'HIGH' : d.gs < -0.25 ? 'LOW' : '') + (Math.abs(d.loc) > 0.5 ? (d.gs > 0.25 || d.gs < -0.25 ? ' · ' : '') + (d.loc > 0 ? 'FLY LEFT' : 'FLY RIGHT') : '')), cx, cy + R0 + 44);
  ctx.restore();
}
// runway, approach and PAPI lights (billboards); edge lights only when it is dark or the weather is poor
function runwayLights() {
  if (jet.orb || camPos[1] > 12000) return;
  const sd = sunDir(), dark = smooth(0.12, -0.02, sd[1]), poor = wxP().rain > 0 ? 0.7 : 0;
  const lit = Math.max(dark, poor);
  const act = ATC.end || activeEnd();
  for (const e of landingEnds()) {
    const dc = Math.hypot(camPos[0] - e.thr[0], camPos[2] - e.thr[1]); if (dc > 16000) continue;
    const P = (al, cr, y = 0.6) => { const x = e.thr[0] + e.u[0] * al - e.u[1] * cr, z = e.thr[1] + e.u[1] * al + e.u[0] * cr; return [x, FM.ground(x, z) + y, z]; };
    const sz = p => clamp(len(sub(p, camPos)) * 0.0022, 0.35, 9);
    const isAct = e === act;
    if (lit > 0.05) {
      const a = lit;
      if (isAct) for (let al = 0; al <= e.L * 2; al += 60) for (const s of [-1, 1]) { const p = P(al, s * (e.w / 2 + 1.5)); billboard(p, sz(p), al > e.L * 2 - 600 ? [1, 0.75, 0.3, a] : [1, 0.92, 0.75, a], 1); }
      if (isAct) for (let cr = -e.w / 2; cr <= e.w / 2; cr += 4) { const p = P(-3, cr); billboard(p, sz(p), [0.35, 1, 0.45, a], 1); const q = P(e.L * 2 + 3, cr); billboard(q, sz(q), [1, 0.2, 0.15, a], 1); }
      if (isAct) {   // approach lighting with sequenced flashers
        for (let al = 30; al <= 900; al += 30) { const p = P(-al, 0, 1.5); billboard(p, sz(p) * 1.2, [1, 0.95, 0.85, a], 1); if (al === 300) for (let cr = -15; cr <= 15; cr += 3) { const q = P(-al, cr, 1.5); billboard(q, sz(q), [1, 0.95, 0.85, a], 1); } }
        const k = 900 - ((time * 2 % 1) * 900); const r = P(-Math.round(k / 30) * 30, 0, 1.8); billboard(r, sz(r) * 3, [1, 1, 1, a], 1);
      }
    }
    if (isAct) {   // PAPI: four lights left of the runway; white above each light's angle, red below
      const ang = Math.atan2(camPos[1] - e.elev, Math.max(1, 300 - rwyRel(e, camPos).along)) * R2D;
      [3.5, 3.17, 2.83, 2.5].forEach((th, i) => { const p = P(300, -(e.w / 2 + 15 + i * 9), 0.8); billboard(p, sz(p) * 1.5, ang > th ? [1, 1, 0.95, 1] : [1, 0.12, 0.1, 1], 1); });
    }
  }
}
/* ---------------- weather: wind, gusts, turbulence, rain, thunderstorms, icing ---------------- */
const WX_PRESETS = {
  clear: { name: 'Clear', kt: 5, gust: 0, turb: 0.15, rain: 0, storm: 0, cov: 0.3, cold: 0 },
  breezy: { name: 'Windy', kt: 18, gust: 10, turb: 1.1, rain: 0, storm: 0, cov: 0.45, cold: 0 },
  rain: { name: 'Overcast, rain', kt: 12, gust: 6, turb: 0.9, rain: 0.75, storm: 0, cov: 0.88, cold: 0 },
  storm: { name: 'Thunderstorm', kt: 24, gust: 20, turb: 2.4, rain: 1, storm: 1, cov: 0.97, cold: 0 },
  winter: { name: 'Winter, icing', kt: 10, gust: 5, turb: 0.7, rain: 0, storm: 0, cov: 0.9, cold: 18 }
};
const WX = { u: [0, 0, 0], g: 0, gT: 0, flash: 0, nextBolt: 8, bolts: [], drops: [], inCloud: false };
function wxP() { return WX_PRESETS[S.weather || 'clear'] || WX_PRESETS.clear; }
function wxWindBase() {   // wind blows FROM S.windDir (degrees, map north = -z)
  const kt = S.windKt != null ? S.windKt : wxP().kt, a = (S.windDir != null ? S.windDir : 250) * D2R;
  return scl([-Math.sin(a), 0, Math.cos(a)], kt * 0.5144);
}
function hash2(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, z) { const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hash2(ix, iz), hash2(ix + 1, iz), sx), lerp(hash2(ix, iz + 1), hash2(ix + 1, iz + 1), sx), sz); }
function cloudAt(p) {   // rough CPU stand-in for the volumetric cloud layer: are we inside a cloud?
  const cov = war && war.cov != null ? war.cov : S.coverage, base = 2800, top = base + 6400 * (0.25 + 0.75 * cov);
  if (p[1] < base + 150 || p[1] > top) return 0;
  const n = vnoise(p[0] / 2600 + 0.3 * time / 60, p[2] / 2600) * 0.65 + vnoise(p[0] / 900, p[2] / 900) * 0.35;
  return smooth(1 - cov - 0.05, 1 - cov + 0.12, n);
}
function windAt(p) {
  const P = wxP(), h = Math.max(1, p[1] - FM.ground(p[0], p[2]));
  const prof = h < 600 ? 0.55 + 0.45 * Math.log(1 + h / 6) / Math.log(101) : 1 + Math.min(1.2, (h - 600) / 9000);   // slower near the ground (boundary layer)
  const base = wxWindBase(), gk = (S.windKt != null ? Math.max(1, S.windKt) : P.kt) > 0 ? P.gust / Math.max(4, P.kt) : 0;
  const w = scl(base, prof * (1 + gk * WX.g));
  return add(w, WX.u);
}
FM.setWind(p => windAt(p));
function stepWeather(dt) {
  const P = wxP();
  // gusts: a slow random swell between steady and the gust speed
  WX.gT -= dt; if (WX.gT <= 0) { WX.gTarget = Math.random() < 0.45 ? Math.random() : Math.random() * 0.25; WX.gT = 2 + Math.random() * 7; }
  WX.g = lerp(WX.g, WX.gTarget || 0, 1 - Math.exp(-dt / 1.6));
  // turbulence: filtered noise, stronger low over terrain, in cloud and much stronger in storms
  const p = jet.pos, h = p[1] - FM.ground(p[0], p[2]), cl = jet.orb ? 0 : cloudAt(p);
  WX.inCloud = cl > 0.3;
  const sig = jet.orb || h > 16000 ? 0 : P.turb * (0.6 + 0.9 * smooth(1500, 50, h) + 1.4 * cl * (P.storm ? 2.2 : 0.6)) * (P.kt > 0 ? 1 : 0.5);
  const tau = 1.3;
  for (let k = 0; k < 3; k++) { const gn = (Math.random() + Math.random() + Math.random() - 1.5) * 2; WX.u[k] += (-WX.u[k] / tau + sig * (k === 1 ? 1.2 : 0.8) * Math.sqrt(2 / tau) * gn / Math.sqrt(dt)) * dt; }
  // icing: visible moisture between 0 and -20 C
  const tC = 15 - 6.5 * p[1] / 1000 - (P.cold || 0);
  const moist = Math.max(cl, P.rain * smooth(3200, 2600, p[1]) * 0.6);
  jet.iceRate = moist > 0.25 && tC < 1 && tC > -22 ? (jet.d.hasAB && !jet.d.propPower ? 0.012 : 0.02) * moist : -0.01;
  if (jet.ice > 0.35 && !WX.iceWarned) { WX.iceWarned = true; msg('Ice building on the wings — descend or leave the cloud', '#9fd4ff'); }
  if (jet.ice < 0.1) WX.iceWarned = false;
  // lightning
  WX.flash = Math.max(0, WX.flash - dt * 4);
  if (P.storm && !jet.orb && jet.alt < 20000) {
    WX.nextBolt -= dt;
    if (WX.nextBolt <= 0) {
      WX.nextBolt = 3 + Math.random() * 9;
      const a = Math.random() * 6.283, r = 1500 + Math.random() * 9000;
      const x = camPos[0] + Math.cos(a) * r, z = camPos[2] + Math.sin(a) * r, gy = FM.ground(x, z);
      const pts = []; let px = x, pz = z;
      for (let y = 3000; y > gy; y -= 120 + Math.random() * 120) { pts.push([px, y, pz]); px += (Math.random() - .5) * 140; pz += (Math.random() - .5) * 140; }
      pts.push([px, gy, pz]);
      WX.bolts.push({ pts, t: 0 });
      WX.flash = Math.max(WX.flash, clamp(4000 / r, 0.25, 1));
      audio.thunder && audio.thunder(r);
    }
  }
  WX.bolts = WX.bolts.filter(b => (b.t += dt) < 0.35);
}
function drawWeather(proj, w, h) {
  const P = wxP();
  // lightning bolts
  for (const b of WX.bolts) {
    ctx.save(); ctx.strokeStyle = 'rgba(235,240,255,' + (1 - b.t / 0.35) + ')'; ctx.lineWidth = 2.2; ctx.shadowColor = '#cfe0ff'; ctx.shadowBlur = 14;
    ctx.beginPath(); let on = false;
    for (const q of b.pts) { const s = proj(q); if (!s) { on = false; continue; } if (on) ctx.lineTo(s[0], s[1]); else ctx.moveTo(s[0], s[1]); on = true; }
    ctx.stroke(); ctx.restore();
  }
  if (!P.rain || jet.orb || camPos[1] > 3400) return;
  const cock = camMode === 'cockpit' && !AST.on, inten = P.rain * (WX.inCloud ? 1 : 0.85);
  ctx.save();
  if (cock) {
    // droplets on the canopy: they bead up, then run back along the glass with airspeed
    const spd = clamp(jet.V / 90, 0, 3);
    while (WX.drops.length < 140 * inten) WX.drops.push({ x: Math.random() * w, y: Math.random() * h * 0.75, r: 1.5 + Math.random() * 3.5, a: 0 });
    for (const d of WX.drops) {
      d.a = Math.min(1, d.a + 0.05);
      const cx = w / 2, cy = h * 0.35;
      d.x += (d.x - cx) * 0.012 * spd + (Math.random() - .5) * 0.6; d.y += (d.y - cy) * 0.012 * spd - spd * 1.2 + (spd < 0.2 ? 0.6 : 0);
      if (d.x < 0 || d.x > w || d.y < 0 || d.y > h * 0.8 || Math.random() < 0.002) { d.x = Math.random() * w; d.y = Math.random() * h * 0.75; d.a = 0; }
      const sp2 = spd > 0.6;
      ctx.strokeStyle = 'rgba(220,232,240,' + 0.35 * d.a + ')'; ctx.fillStyle = 'rgba(200,214,224,' + 0.18 * d.a + ')'; ctx.lineWidth = d.r * 0.7;
      if (sp2) { ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - (d.x - cx) * 0.03 * spd, d.y - (d.y - cy) * 0.03 * spd + spd * 3); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 6.283); ctx.fill(); ctx.stroke(); }
    }
  } else {
    // falling streaks, slanted by the wind and the camera's own motion
    const vrel = sub(windAt(camPos), add(jet.crashed ? [0, 0, 0] : jet.vel, [0, 9, 0])), n = Math.floor(260 * inten);
    ctx.strokeStyle = 'rgba(205,215,225,0.38)'; ctx.lineWidth = 1.2; ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const o = [(hash2(i, 1) - .5) * 60, (((hash2(i, 2) * 40 - time * 40) % 40) + 40) % 40 - 20, (hash2(i, 3) - .5) * 60];
      const a = add(camPos, o), b = add(a, scl(vrel, 0.035));
      const sa = proj(a), sb = proj(b); if (!sa || !sb) continue;
      ctx.moveTo(sa[0], sa[1]); ctx.lineTo(sb[0], sb[1]);
    }
    ctx.stroke();
  }
  ctx.restore();
}
/* ---------------- damage model: aircraft break into pieces instead of exploding ----------------
   Each piece is the aircraft model drawn through a model-space clip box (fuselage, rear fuselage + tail, left wing, right wing),
   simulated as a tumbling rigid body that scrapes, bounces and slides along the ground. */
const DEBRIS = [];
const SPLIT = { efa: 1.4, f15: 1.9, yf23: 1.8, af1: 3.8, f22: 1.7, f35: 1.6, p51: 0.75, m2000: 1.25, b2: 5.5, darkstar: 2.3, shuttle: 3.3, su35: 1.9 };
const boxCache = new WeakMap();
function modelBox(model) {
  model = model || R.model; if (!model) return [[-5, -2, -9], [5, 3, 9]];
  if (boxCache.has(model)) return boxCache.get(model);
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (const n of model.nodes) {
    if (!n.bmin || n.bmin[0] > 1e8) continue;
    for (let i = 0; i < 8; i++) {
      const c = [i & 1 ? n.bmax[0] : n.bmin[0], i & 2 ? n.bmax[1] : n.bmin[1], i & 4 ? n.bmax[2] : n.bmin[2]], b = n.base;
      const p = [b[0] * c[0] + b[4] * c[1] + b[8] * c[2] + b[12], b[1] * c[0] + b[5] * c[1] + b[9] * c[2] + b[13], b[2] * c[0] + b[6] * c[1] + b[10] * c[2] + b[14]];
      for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); }
    }
  }
  const r = [mn, mx]; boxCache.set(model, r); return r;
}
// clip boxes (model space) for the pieces of an aircraft
function pieceBoxes(model, key, which) {
  const [mn, mx] = modelBox(model), fw = SPLIT[key] || (mx[0] - mn[0]) * 0.13, zm = (mn[2] + mx[2]) / 2 + (mx[2] - mn[2]) * 0.08, B = 1e3;
  const all = {
    whole: [[-B, -B, -B], [B, B, B]],
    fus: [[-fw, -B, -B], [fw, B, B]],
    front: [[-fw, -B, -B], [fw, B, zm]],
    rear: [[-fw, -B, zm], [fw, B, B]],
    wingL: [[-B, -B, -B], [-fw, B, B]],
    wingR: [[fw, -B, -B], [B, B, B]]
  };
  return which.map(k => ({ k, clip: all[k], ctr: [(Math.max(all[k][0][0], mn[0]) + Math.min(all[k][1][0], mx[0])) / 2, (mn[1] + mx[1]) / 2, (Math.max(all[k][0][2], mn[2]) + Math.min(all[k][1][2], mx[2])) / 2],
    half: [(Math.min(all[k][1][0], mx[0]) - Math.max(all[k][0][0], mn[0])) / 2, (mx[1] - mn[1]) / 2, (Math.min(all[k][1][2], mx[2]) - Math.max(all[k][0][2], mn[2])) / 2] }));
}
/* src: { ent (draw entry: model, partM, hide, tint), key, t (model->body offset translation), pos, q, vel, w (body rates, std axes ignored -> world spin), hard (model-space contact points), owner }
   kinds: list of piece names; opts: { kick, fire, main } */
function breakApart(src, kinds, opts) {
  opts = opts || {};
  const out = [];
  for (const P of pieceBoxes(src.ent.model, src.key, kinds)) {
    const bodyC = add(P.ctr, src.t);
    const pos = add(src.pos, qrot(src.q, bodyC));
    const outward = qrot(src.q, [Math.sign(P.ctr[0]) * (P.k.startsWith('wing') ? 1 : 0.2), 0.4, 0]);
    const kick = opts.kick || 0;
    const vel = add(src.vel, add(scl(outward, kick * (0.6 + Math.random() * 0.6)), [(Math.random() - .5) * kick, Math.random() * kick * 0.5, (Math.random() - .5) * kick]));
    const spin = P.k.startsWith('wing') ? 1.6 : 0.5;
    const w = add(src.w || [0, 0, 0], [(Math.random() - .5) * kick * 0.08 * spin, (Math.random() - .5) * kick * 0.06 * spin, (Math.random() - .5) * kick * 0.08 * spin]);
    const ext = P.half, isWing = P.k.startsWith('wing');
    // contact points: the aircraft's hard points inside this piece, otherwise the corners of its box
    let pts = (src.hard || []).filter(h => h[0] >= P.clip[0][0] && h[0] <= P.clip[1][0] && h[2] >= P.clip[0][2] && h[2] <= P.clip[1][2]).map(h => sub(h, P.ctr));
    if (pts.length < 3 || isWing) { pts = []; for (let i = 0; i < 8; i++) pts.push([(i & 1 ? 1 : -1) * ext[0] * 0.9, (i & 2 ? 1 : -1) * ext[1] * (isWing ? 0.25 : 0.6), (i & 4 ? 1 : -1) * ext[2] * 0.85]); }
    const p = { ent: src.ent, clip: P.k === 'whole' ? null : P.clip, ctr: P.ctr, pos, q: src.q.slice(), vel, w, pts, k: P.k, wing: isWing, owner: src.owner,
      fire: opts.fire ? opts.fire * (0.5 + Math.random() * 0.8) * (P.k === 'front' || P.k === 'fus' || P.k === 'whole' ? 1.6 : 1) : 0, smoke: opts.fire ? 60 : (opts.smoke || 0),
      age: 0, rest: false, main: opts.main && (P.k === 'front' || P.k === 'fus' || P.k === 'whole'), scrape: 0 };
    DEBRIS.push(p); out.push(p);
  }
  while (DEBRIS.length > 70) DEBRIS.shift();
  return out;
}
function stepDebris(dt) {
  for (let i = DEBRIS.length - 1; i >= 0; i--) {
    const p = DEBRIS[i]; p.age += dt;
    if (p.age > 150 && !p.main) { DEBRIS.splice(i, 1); continue; }
    if (p.rest) { emitDebrisFx(p, dt, 0); continue; }
    p.vel[1] -= 9.81 * dt;
    const sp = len(p.vel);
    const k = (p.wing ? 0.0016 : 0.0005) * sp;
    p.vel = scl(p.vel, Math.max(0, 1 - k * dt));
    if (p.wing && sp > 25) p.w = add(p.w, [(Math.random() - .5) * dt * 3, 0, (Math.random() - .5) * dt * 3]);   // a loose wing flutters
    p.pos = add(p.pos, scl(p.vel, dt));
    const wl = len(p.w);
    if (wl > 1e-4) p.q = qnorm(qmul(qaxisW(p.w, wl * dt), p.q));
    // ground contact
    let deep = 0, dp = null;
    for (const c of p.pts) {
      const wp = add(p.pos, qrot(p.q, c)); const pen = FM.ground(wp[0], wp[2]) - wp[1];
      if (pen > deep) { deep = pen; dp = wp; }
    }
    let speedH = Math.hypot(p.vel[0], p.vel[2]);
    p.scrape = 0;
    if (deep > 0) {
      p.pos[1] += deep;
      const vn = -p.vel[1];
      if (vn > 0) {
        p.vel[1] = vn > 8 ? vn * 0.22 : 0;
        if (vn > 6) { spawn({ p: dp, v: [0, 4, 0], s: 3 + vn * 0.15, g: 6, life: 2.5, k: 0, c: [.5, .44, .36, .6] }); if (p.main && vn > 10) audio.burst(Math.min(0.9, vn / 40), 900, 80, 0.7); }
        // impact on one end makes it tumble or cartwheel
        const r = sub(dp, p.pos), tq = cross(r, [0, vn * 0.12, 0]);
        p.w = add(scl(p.w, 0.6), tq);
      }
      const mu = 0.42;
      if (speedH > 0.05) { const dec = Math.min(speedH, mu * 9.81 * dt * 1.6); p.vel[0] -= p.vel[0] / speedH * dec; p.vel[2] -= p.vel[2] / speedH * dec; }
      p.w = scl(p.w, Math.max(0, 1 - 2.2 * dt));
      // gravity tips the piece over its contact point, so it ends up lying flat instead of balancing on an end
      const rc = sub(p.pos, dp), rl = Math.max(1, dot(rc, rc));
      p.w = add(p.w, scl(cross(rc, [0, -1, 0]), dt * 9.81 * 1.2 / rl));
      const up = qrot(p.q, [0, 1, 0]);
      if (speedH < 6) { const ax = cross(up, up[1] >= 0 ? [0, 1, 0] : [0, -1, 0]); p.w = add(p.w, scl(ax, dt * 4)); }
      p.scrape = speedH;
      if (speedH < 0.4 && Math.abs(p.vel[1]) < 0.5 && wl < 0.15 && Math.abs(up[1]) > 0.8) { p.rest = true; p.vel = [0, 0, 0]; p.w = [0, 0, 0]; }
    }
    emitDebrisFx(p, dt, p.scrape);
  }
}
function qaxisW(w, an) { const l = len(w), s = Math.sin(an / 2) / l; return [w[0] * s, w[1] * s, w[2] * s, Math.cos(an / 2)]; }
function emitDebrisFx(p, dt, scrape) {
  if (len(sub(p.pos, camPos)) > 15000) return;
  if (p.fire > 0) {
    p.fire -= dt;
    if (Math.random() < dt * (p.wing ? 12 : 22)) spawn({ p: add(p.pos, [(Math.random() - .5) * 2, Math.random(), (Math.random() - .5) * 2]), v: [0, 3, 0], s: (p.wing ? 1.2 : 1.8) + Math.random() * 1.5, g: 2, life: 0.7 + Math.random() * 0.5, k: 2, c: [Math.random(), Math.random(), 0, 1], rise: 3 });
  }
  if (p.smoke > 0) { p.smoke -= dt; if (Math.random() < dt * (p.fire > 0 ? 9 : 3)) spawn({ p: add(p.pos, [0, 1, 0]), v: [1.5, 4 + Math.random() * 3, 0.5], s: 3, g: 4.5, life: 9, k: 0, c: p.fire > 0 ? [.12, .11, .1, .7] : [.35, .33, .3, .45], rise: 1 }); }
  if (scrape > 4) {
    if (Math.random() < dt * 40) spawn({ p: add(p.pos, [(Math.random() - .5) * 2, -0.5, (Math.random() - .5) * 2]), v: [(Math.random() - .5) * 8 + p.vel[0] * 0.5, 2 + Math.random() * 4, (Math.random() - .5) * 8 + p.vel[2] * 0.5], s: 0.25, g: -0.05, life: 0.35, k: 1, c: [1, .7, .3, 1], grav: 1 });
    if (Math.random() < dt * 10) spawn({ p: add(p.pos, [0, -0.5, 0]), v: [0, 1.5, 0], s: 2, g: 5, life: 2.5, k: 0, c: [.55, .5, .44, .4] });
  }
}
function debrisEntries(rel, jets) {
  for (const p of DEBRIS) {
    if (len(sub(p.pos, camPos)) > 20000) continue;
    const e = p.ent;
    jets.push({ M: M4.mul(M4.fromQT(p.q, rel(p.pos)), M4.trans([-p.ctr[0], -p.ctr[1], -p.ctr[2]])), model: e.model, partM: e.partM, hide: e.hide, shadow: !!p.main, clip: p.clip, tint: p.fire > 0 || p.age > 1 ? [0.55, 0.52, 0.5, 1] : e.tint });
  }
}
// called when the player's aircraft is destroyed
let lastPlayerEnt = null;
function playerSrc() {
  const e = lastPlayerEnt || { model: R.model };
  return { ent: { model: e.model, partM: e.partM, hide: e.hide, tint: e.tint }, key: plane.key, t: scl(jet.d.cg, -1), pos: jet.pos.slice(), q: jet.q.slice(), vel: (jet.impact && jet.impact.vel) || jet.vel.slice(), w: worldRates(jet), hard: jet.d.hard, owner: 'player' };
}
function worldRates(j) { const w = j.w || [0, 0, 0]; return qrot(j.q, [w[1], -w[2], -w[0]]); }
function playerBreakUp() {
  const im = jet.impact || { sev: 'destroy' }, src = playerSrc(), fuel = jet.fuel > 40;
  for (let i = DEBRIS.length - 1; i >= 0; i--) if (DEBRIS[i].owner === 'player' && DEBRIS[i].main) DEBRIS[i].main = false;
  let kinds, kick, fire;
  const lostKinds = [jet.lost.wingL ? 'wingL' : null, jet.lost.wingR ? 'wingR' : null].filter(Boolean);
  const keep = k => !lostKinds.includes(k);
  if (im.sev === 'slide') { kinds = ['whole']; kick = 0; fire = 0; }
  else if (im.sev === 'break') { kinds = im.side === 'L' ? ['fus', 'wingL', 'wingR'].filter(keep) : im.side === 'R' ? ['fus', 'wingR', 'wingL'].filter(keep) : ['front', 'rear', 'wingL', 'wingR'].filter(keep); kick = 6; fire = fuel ? 14 : 0; }
  else if (im.sev === 'air') { kinds = ['front', 'rear', 'wingL', 'wingR'].filter(keep); kick = 18; fire = fuel ? 9 : 0; }
  else { kinds = ['front', 'rear', 'wingL', 'wingR'].filter(keep); kick = 14 + Math.min(30, (im.vn || 10) * 0.6); fire = fuel ? 22 : 0; }
  if (im.sev === 'break' && im.side) { kinds = kinds.slice(0, 2); }
  if (im.sev === 'slide' && (jet.lost.wingL || jet.lost.wingR)) kinds = ['fus'];
  const ps = breakApart(src, kinds, { kick, fire, main: true, smoke: im.sev === 'slide' ? 25 : 0 });
  if (im.sev === 'slide') { audio.burst(0.6, 1500, 120, 2.5); }
  else if (im.sev === 'break') { audio.burst(0.9, 1200, 60, 2.2); if (fuel) explosion(add(jet.pos, [0, 1, 0]), 0.5, false); }
  else if (im.sev === 'destroy') { audio.burst(1, 1800, 40, 3); if (fuel) explosion(add(jet.pos, [0, 1, 0]), 1.1, false); else spawn({ p: jet.pos.slice(), v: [0, 8, 0], s: 10, g: 12, life: 4, k: 0, c: [.5, .44, .36, .7] }); }
  return ps;
}
function playerMainPiece() { return DEBRIS.find(p => p.owner === 'player' && p.main); }
function dmgClip() {
  const L = jet.lost || {}; if (!L.wingL && !L.wingR) return null;
  const fw = SPLIT[plane.key] || 1.5, B = 1e3;
  return [[L.wingL ? -fw : -B, -B, -B], [L.wingR ? fw : B, B, B]];
}
function damageFx(dt) {
  if (jet.crashed || !jet.dmg) return;
  const dm = jet.dmg, tail = jet.worldPoint(plane.nozzles && plane.nozzles[0] ? plane.nozzles[0] : [0, 0, 4]);
  if (dm.fire > 0 && Math.random() < dt * 40) spawn({ p: tail, v: scl(jet.vel, 0.85), s: 1.6 + Math.random(), g: 1.5, life: 0.45, k: 2, c: [Math.random(), Math.random(), 0, 1] });
  if ((dm.engine > 0.3 || dm.fire > 0) && Math.random() < dt * 25) spawn({ p: tail, v: scl(jet.vel, 0.7), s: 1.5, g: 5, life: 5, k: 0, c: [.1, .1, .1, .55] });
  if (dm.leak > 0 && jet.fuel > 0 && !world.infFuel && Math.random() < dt * 30) { const side = dm.wingL >= dm.wingR ? -1 : 1; spawn({ p: jet.worldPoint([side * (jet.d.b * 0.3), 0, 1]), v: scl(jet.vel, 0.8), s: 0.8, g: 3, life: 1.6, k: 0, c: [.9, .9, .92, .35] }); }
}
function drawDamagePanel(x, y) {
  const dm = jet.dmg, L = jet.lost; if (!dm) return;
  const any = dm.engine > 0 || dm.wingL > 0 || dm.wingR > 0 || dm.tail > 0 || dm.leak > 0 || L.wingL || L.wingR || L.tail || jet.gearLeg.some(v => v) || jet.gearBroken;
  if (!any && !FM.CFG.realistic) return;
  ctx.save();
  ctx.fillStyle = 'rgba(8,14,20,0.55)'; roundRect(x - 8, y - 12, 236, 96, 8); ctx.fill();
  const col = (v, lost) => lost ? 'rgba(255,90,72,0.25)' : v <= 0.02 ? 'rgba(120,220,140,0.85)' : v < 0.5 ? 'rgba(255,190,80,0.9)' : 'rgba(255,90,72,0.95)';
  const cx = x + 44, cy = y + 32;
  const poly = (pts, c, lost) => { ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(cx + p[0], cy + p[1]) : ctx.moveTo(cx + p[0], cy + p[1])); ctx.closePath(); ctx.fillStyle = c; ctx.fill(); if (lost) { ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(255,90,72,0.9)'; ctx.stroke(); ctx.setLineDash([]); } };
  poly([[-4, -6], [-36, 8], [-36, 13], [-4, 9]], col(dm.wingL, L.wingL), L.wingL);
  poly([[4, -6], [36, 8], [36, 13], [4, 9]], col(dm.wingR, L.wingR), L.wingR);
  poly([[-3, 20], [-14, 30], [14, 30], [3, 20]], col(dm.tail, L.tail), L.tail);
  poly([[-4, -28], [4, -28], [5, 30], [-5, 30]], 'rgba(200,215,210,0.55)');
  ctx.beginPath(); ctx.arc(cx, cy + 16, 4, 0, 6.3); ctx.fillStyle = dm.fire > 0 ? (Math.floor(time * 6) % 2 ? '#ff5a30' : '#ffd060') : col(dm.engine); ctx.fill();
  ctx.font = '500 13px "Barlow Condensed", sans-serif'; ctx.textAlign = 'left';
  const t = (s, yy, c) => { ctx.fillStyle = c || 'rgba(200,215,210,0.85)'; ctx.fillText(s, x + 96, y + yy); };
  t('DAMAGE' + (FM.CFG.realistic ? ' · REALISTIC' : ''), 2, 'rgba(200,215,210,0.6)');
  const pc = v => Math.round((1 - Math.min(1, v)) * 100) + '%';
  t('Engine ' + (dm.engine >= 1 ? 'FAILED' : pc(dm.engine)) + (dm.fire > 0 ? ' · FIRE' : ''), 20, dm.fire > 0 || dm.engine > 0.5 ? '#ff6a55' : null);
  t('Wings ' + (L.wingL ? 'L LOST' : pc(dm.wingL)) + ' · ' + (L.wingR ? 'R LOST' : pc(dm.wingR)), 38, L.wingL || L.wingR ? '#ff6a55' : null);
  t('Tail ' + (L.tail ? 'LOST' : pc(dm.tail)) + (dm.leak > 0 ? ' · FUEL LEAK' : ''), 56, dm.leak > 0 ? '#ffb04a' : null);
  const gl = jet.gearLeg.map((b, i) => b ? ['N', 'L', 'R'][i] : null).filter(Boolean);
  t('Gear ' + (jet.gearBroken ? 'JAMMED' : gl.length ? 'BROKEN ' + gl.join(' ') : 'OK'), 74, gl.length || jet.gearBroken ? '#ff6a55' : null);
  ctx.restore();
}
/* ---------------- nuclear detonation: flash, fireball, Wilson cloud, shock wave, base surge, mushroom cloud ----------------
   Time is compressed (the cloud climbs to ~12 km in about a minute instead of several). */
const nukes = [], craters = [];
const shockR = t => 340 * t + 900 * (1 - Math.exp(-t / 0.7));
function nukeDetonate(p) {
  const gh = Math.max(0, FM.ground(p[0], p[2]));
  nukes.push({ p: p.slice(), g: gh, t: 0, seed: Math.random() * 100, heard: false, hitDrones: new Set(), hitPlayer: false });
  craters.push([p[0], p[2]]); if (craters.length > 4) craters.shift(); bldAt = null;
  msg('NUCLEAR DETONATION — 340 kt airburst', '#ffd090');
}
function updateNukes(dt) {
  for (let i = nukes.length - 1; i >= 0; i--) {
    const n = nukes[i]; n.t += dt;
    const Rs = shockR(n.t);
    // the shock front destroys aircraft as it passes (overpressure falls off with range)
    if (Rs < 12000) {
      for (const d of world.drones) if (d.alive && !n.hitDrones.has(d) && len(sub(d.pos, n.p)) < Rs) { n.hitDrones.add(d); if (len(sub(d.pos, n.p)) < 10000) d.damage(99, world); }
      const dp = len(sub(jet.pos, n.p));
      if (!n.hitPlayer && dp < Rs) { n.hitPlayer = true; if (!jet.crashed) { if (dp < 5000) { jet.crash('Destroyed by the nuclear blast'); world.emit({ type: 'boom', pos: jet.pos.slice(), size: 2, air: true }); } else if (dp < 12000) { shake = Math.max(shake || 0, 3); jet.w = add(jet.w, [(Math.random() - .5) * 2, (Math.random() - .5) * 1, (Math.random() - .5) * 2]); if (war) world.damagePlayer((12000 - dp) / 1000); } } }
    }
    const dc = len(sub(camPos, n.p));
    if (!n.heard && Rs >= dc) { n.heard = true; const g0 = clamp(1.4 - dc / 40000, 0.25, 1.4); audio.boom(g0); audio.boom(g0 * 0.8, 0.25); audio.boom(g0 * 0.6, 0.8); if (dc < 25000) shake = Math.max(shake || 0, 2.5 * (1 - dc / 25000)); }
    if (n.t > 150) nukes.splice(i, 1);
  }
}
function nukeFlash() { let f = 0; for (const n of nukes) { const d = len(sub(n.p, camPos)); const vis = dot(norm(sub(n.p, camPos)), qrot(camQ, [0, 0, -1])) > -0.2 ? 1 : 0.35; f = Math.max(f, vis * clamp(1 - n.t / 1.2, 0, 1) ** 2 * clamp(1.5 - d / 60000, 0, 1)); } return f; }
function drawNukes() {
  for (const n of nukes) {
    const t = n.t, H0 = n.p[1], rnd = k => { const s = Math.sin(n.seed * 91.7 + k * 12.9898) * 43758.5453; return s - Math.floor(s); };
    const gz = n.g, life = clamp((170 - t) / 50, 0, 1);
    const cy = H0 + 10500 * (1 - Math.exp(-t / 22));                         // rising fireball / cap centre
    const Rf = 950 * Math.min(1, Math.pow(t / 0.8, 0.4)) * (1 + 0.5 * Math.min(1, t / 15));
    const Rc = 950 + 5800 * (1 - Math.exp(-t / 28));
    // 1. the flash and the first second: a blinding sphere of light
    if (t < 2) billboard(n.p, 4500 + t * 5000, [1, 0.97, 0.9, Math.pow(1 - t / 2, 1.3)], 1, 0);
    if (t < 12) billboard([n.p[0], cy, n.p[2]], Rf * 2.6, [1, 0.62, 0.28, 0.75 * (1 - t / 12)], 1, 0);
    // 2. the fireball: boiling white-yellow plasma that cools to orange and red as it climbs
    if (t < 28) { const age = clamp(t / 28, 0, 1); for (let k = 0; k < 70; k++) { const a = rnd(k) * 6.283, b = rnd(k + 50) * 2 - 1, r = Rf * 0.62 * Math.cbrt(rnd(k + 90)), sq = Math.sqrt(1 - b * b);
      billboard([n.p[0] + Math.cos(a) * r * sq, cy + b * r * (t > 6 ? 0.55 : 0.85), n.p[2] + Math.sin(a) * r * sq], Rf * (0.55 + 0.4 * rnd(k + 7)), [age * 0.95, rnd(k + 3), 0, 1], 2, rnd(k + 11) * 6.28); } }
    // 3. Wilson condensation sphere riding the shock front
    if (t > 0.3 && t < 5) { const Rs = shockR(t), fa = clamp((t - 0.3) / 0.5, 0, 1) * clamp((5 - t) / 2.5, 0, 1);
      for (let k = 0; k < 70; k++) { const a = rnd(k + 200) * 6.283, b = rnd(k + 260), sq = Math.sqrt(1 - b * b); billboard([n.p[0] + Math.cos(a) * Rs * sq, H0 + b * Rs * 0.9 - 300, n.p[2] + Math.sin(a) * Rs * sq], Rs * 0.4, [0.96, 0.96, 0.98, 0.55 * fa], 0, rnd(k) * 6); } }
    // 4. ground: blast-lifted dust dome under the fireball and the base surge racing outward
    if (t > 0.8) { const fa = clamp((t - 0.8) / 1.5, 0, 1) * life;
      const Rd = Math.min(2600, 600 + t * 90);
      for (let k = 0; k < 50; k++) { const a = rnd(k + 300) * 6.283, r = Rd * Math.sqrt(rnd(k + 330)), x = n.p[0] + Math.cos(a) * r, z = n.p[2] + Math.sin(a) * r;
        billboard([x, Math.max(0, FM.ground(x, z)) + 250 + rnd(k + 360) * 500, z], 700 + rnd(k + 390) * 500, [0.47, 0.40, 0.32, 0.85 * fa], 0, rnd(k) * 6); }
      if (t < 95) { const Rs = Math.min(shockR(t) * 0.9, 11000), fs = fa * clamp((95 - t) / 35, 0, 1), m = 150;
        for (let k = 0; k < m; k++) { const a = (k / m) * 6.283 + rnd(k + 400) * 0.05, rr = Rs * (0.9 + 0.12 * rnd(k + 420)), x = n.p[0] + Math.cos(a) * rr, z = n.p[2] + Math.sin(a) * rr;
          billboard([x, Math.max(0, FM.ground(x, z)) + 150 + rnd(k + 500) * 350, z], 450 + Rs * 0.05, [0.50, 0.44, 0.36, 0.75 * fs], 0, rnd(k) * 6); } }
    }
    // 5. firestorm: thousands of fires lit by the thermal pulse across the city below
    if (t > 0.5) { const fa = clamp((t - 0.5) / 2, 0, 1) * clamp((150 - t) / 60, 0, 1);
      for (let k = 0; k < 110; k++) { const a = rnd(k + 2000) * 6.283, r = 4200 * Math.sqrt(rnd(k + 2100)), x = n.p[0] + Math.cos(a) * r, z = n.p[2] + Math.sin(a) * r, gy = Math.max(0, FM.ground(x, z));
        const fl = 0.7 + 0.3 * Math.sin(time * (6 + 5 * rnd(k)) + k);
        billboard([x, gy + 25, z], 70 + 90 * rnd(k + 2200), [1, 0.45, 0.12, fa * fl], 1, 0);
        if (k % 3 === 0 && t > 6) billboard([x, gy + 200 + (t * 6 % 400), z], 260 + 200 * rnd(k + 2300), [0.12, 0.11, 0.10, 0.6 * fa], 0, rnd(k) * 6); } }
    // 6. the stem: a thick column of dust and debris sucked up into the cloud, flaring at the base
    if (t > 2.5) { const top = cy - Rc * 0.3, fa = clamp((t - 2.5) / 5, 0, 1) * life, m = 70;
      for (let k = 0; k < m; k++) { const f = rnd(k + 600), y = gz + (top - gz) * f;
        const rr = (420 + Rc * 0.11) * (0.75 + 1.4 * Math.pow(1 - f, 6) + 0.45 * f * f) * (0.85 + 0.3 * rnd(k + 650));
        const a = rnd(k + 700) * 6.283, off = rr * 0.35 * rnd(k + 800);
        const warm = clamp(1 - t / 30, 0, 1) * f;
        billboard([n.p[0] + Math.cos(a) * off, y, n.p[2] + Math.sin(a) * off], rr * 1.25, [lerp(0.46, 0.9, warm), lerp(0.39, 0.45, warm), lerp(0.31, 0.2, warm), 0.92 * fa], 0, rnd(k) * 6); } }
    // 7. the mushroom cap: a huge rolling torus, glowing from inside early on, dirty sunlit grey-brown later
    if (t > 1.2) { const fa = clamp((t - 1.2) / 3, 0, 1) * life, Rmaj = Rc * 0.6, rmin = Rc * 0.36, m = 330;
      for (let k = 0; k < m; k++) { const th = rnd(k + 1000) * 6.283, ph = rnd(k + 1100) * 6.283 + t * 0.06;
        const R2 = Rmaj + Math.cos(ph) * rmin * (0.85 + 0.25 * rnd(k + 1150)), y = cy + Math.sin(ph) * rmin * 0.72;
        const inner = clamp(-Math.sin(ph) * 0.7 + 0.3, 0, 1), warm = clamp(1 - t / 32, 0, 1) * (0.4 + 0.6 * inner);
        const sh = 0.5 + 0.5 * clamp(Math.sin(ph) * 0.9 + 0.45, 0, 1);
        billboard([n.p[0] + Math.cos(th) * R2, y, n.p[2] + Math.sin(th) * R2], rmin * (0.55 + 0.5 * rnd(k + 1300)),
          [lerp(0.66 * sh, 1.0, warm), lerp(0.57 * sh, 0.5, warm), lerp(0.48 * sh, 0.18, warm), 0.95 * fa], 0, rnd(k + 1400) * 6.28); }
      for (let k = 0; k < 70; k++) { const a = rnd(k + 1500) * 6.283, r = Rmaj * 0.85 * Math.sqrt(rnd(k + 1600)); billboard([n.p[0] + Math.cos(a) * r, cy + rmin * (0.45 + 0.4 * rnd(k + 1700)), n.p[2] + Math.sin(a) * r], rmin * 0.85, [0.7, 0.64, 0.58, 0.9 * fa], 0, rnd(k) * 6); }
      // condensation collar around the stem and an ice cap spreading at the tropopause
      if (t > 5 && t < 60) { const f2 = clamp((t - 5) / 4, 0, 1) * clamp((60 - t) / 20, 0, 1), yc = gz + (cy - gz) * 0.45, rcol = Rc * 0.55;
        for (let k = 0; k < 48; k++) { const a = k / 48 * 6.283; billboard([n.p[0] + Math.cos(a) * rcol, yc, n.p[2] + Math.sin(a) * rcol], Rc * 0.16, [0.95, 0.95, 0.97, 0.45 * f2], 0, a); } }
      if (t > 25) { const f3 = clamp((t - 25) / 20, 0, 1) * life, Ri = Rc * (1.2 + 0.5 * clamp((t - 25) / 80, 0, 1));
        for (let k = 0; k < 60; k++) { const a = k / 60 * 6.283 + rnd(k + 1800) * 0.1; billboard([n.p[0] + Math.cos(a) * Ri, cy + rmin * 0.6, n.p[2] + Math.sin(a) * Ri], Rc * 0.3, [0.85, 0.85, 0.88, 0.4 * f3], 0, a); } }
    }
  }
}
function splash(p, size) {
  const R_ = k => (Math.random() - .5) * k;
  for (let i = 0; i < 26 * size; i++) spawn({ p: add(p, [R_(6 * size), 0.5, R_(6 * size)]), v: [R_(14 * size), 25 + Math.random() * 55 * Math.sqrt(size), R_(14 * size)], s: 2.5 * size, g: 5 * size, life: 3 + Math.random() * 3, k: 0, c: [.92, .94, .96, .75], drag: 0.5, grav: 1 });
  for (let i = 0; i < 10; i++) spawn({ p: add(p, [R_(12 * size), 1, R_(12 * size)]), v: [R_(8), 2, R_(8)], s: 6 * size, g: 7 * size, life: 6 + Math.random() * 4, k: 0, c: [.9, .92, .95, .5], drag: 1 });
  spawn({ p, s: 8, g: 120 * size, life: 0.6, k: 6, c: [1, 1, 1, .8] });
}
function updateParticles(dt) {
  for (const q of parts) {
    q.age += dt; q.s += q.g * dt; if (q.s < 0.05) q.s = 0.05;
    q.v = scl(q.v, Math.exp(-q.drag * dt)); if (q.grav) q.v[1] -= 9.8 * dt; q.v[1] += q.rise * dt;
    q.p = add(q.p, scl(q.v, dt));
    if (q.debris) { trailPush(q.debris, q.p, 1 - q.age / q.life); if (q.age + dt > q.life) q.debris.dead = true; }
    const gh = FM.ground(q.p[0], q.p[2]); if (q.p[1] < gh) { q.p[1] = gh; q.v[1] = Math.abs(q.v[1]) * 0.2; }
  }
  for (let i = parts.length - 1; i >= 0; i--) if (parts[i].age > parts[i].life) parts.splice(i, 1);
  for (const t of trails) { while (t.pts.length && time - t.pts[0].t > t.life) t.pts.shift(); }
  for (let i = trails.length - 1; i >= 0; i--) if (trails[i].dead && !trails[i].pts.length) trails.splice(i, 1);
}
function buildEffects() {
  pc = 0; rc = 0;
  wpnBillboards();
  if (started) { const p0 = pc; try { runwayLights(); } catch (e) { window.__rlErr = String(e); } window.__rl = pc - p0; }
  // trails
  for (const t of trails) {
    const P = t.pts; if (P.length < 2) continue;
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i];
      const agA = (time - a.t) / t.life, agB = (time - b.t) / t.life;
      const wA = t.width * (1 + agA * t.grow * 8), wB = t.width * (1 + agB * t.grow * 8);
      const aa = Math.pow(1 - agA, 1.6) * a.a * t.color[3], ab = Math.pow(1 - agB, 1.6) * b.a * t.color[3];
      if (aa < 0.005 && ab < 0.005) continue;
      quad(a.p, b.p, wA, wB, [t.color[0], t.color[1], t.color[2], aa], [t.color[0], t.color[1], t.color[2], ab], t.kind || 3, (time - a.t) * 0.3, (time - b.t) * 0.3);
    }
  }
  // tracers
  for (const b of world.bullets) {
    if (!b.tracer) continue;
    const rel = sub(b.vel, b.sv || [0, 0, 0]);
    const L = Math.min(b.t * len(rel), 16);
    if (L < 1) continue;
    const tail = sub(b.pos, scl(norm(rel), L));
    quad(tail, b.pos, 0.16, 0.1, [1, .5, .18, .0], [1, .72, .35, 1], 4, 0, 1);
  }
  // afterburner + engine
  if (!jet.crashed) {
    const back = qrot(jet.q, [0, Math.sin(jet.srf.tvc * 0.9), Math.cos(jet.srf.tvc * 0.9)]);
    const ab = jet.ab, dry = clamp((jet.spool - 0.85) / 0.15, 0, 1);
    for (const nz of plane.nozzles) {
      const n0 = jet.worldPoint(nz);
      if (ab > 0.02) {
        const L = 2.2 + ab * 2.8 + Math.random() * 0.25;
        quad(n0, add(n0, scl(back, L)), 0.34, 0.2 + ab * 0.1, [1, 1, 1, ab], [1, 1, 1, ab], 5, 0, 1);
        billboard(n0, 0.7 + ab * 0.3, [1, .55, .25, ab * 0.7], 1, 0);
      } else if (dry > 0) billboard(add(n0, scl(back, 0.1)), 0.5, [1, .45, .2, 0.08 * dry], 1, 0);
    }
  }
  // rocket engines (shuttle)
  const RKT = jet.d.rockets || plane.rockets;
  if (!jet.crashed && RKT && jet.thrust > 1000) {
    const back = qrot(jet.q, [0, 0, 1]);
    const vac = smooth(20000, 70000, jet.alt), sc = jet.d.rocketScale || 1;
    const t = clamp(jet.throttle, 0, 1);
    for (const rp of RKT) {
      const n0 = jet.worldPoint(rp);
      quad(n0, add(n0, scl(back, (6 + 16 * t + vac * 30) * sc)), (1.1 + vac * 1.5) * sc, (1.6 + vac * 9) * sc, [1, 1, 1, t * (1 - vac * 0.6)], [1, 1, 1, t * (1 - vac * 0.6)], 5, 0, 1);
      billboard(n0, (2.2 + 1.5 * t) * sc, [1, .8, .55, t], 1, 0);
    }
    // the launch-pad steam and dust cloud
    if (jet.d.starship && !jet.orb && Math.random() < 0.9) { const P = padPos(), agl = jet.pos[1] - P[1]; if (agl < 450) { for (let k = 0; k < 3; k++) { const a = Math.random() * 6.28, s = 8 + Math.random() * 30;
      spawn({ p: [P[0] + Math.cos(a) * 18, P[1] + 4 + Math.random() * 6, P[2] + Math.sin(a) * 18], v: [Math.cos(a) * s, 3 + Math.random() * 6, Math.sin(a) * s], s: 14 + Math.random() * 10, g: 9 + Math.random() * 6, life: 8 + Math.random() * 8, k: 0, c: [.86, .85, .83, .75], drag: 0.35, rise: 1.5 }); } } }
  }
  if (BST && !BST.dead && !BST.caught && BST.burn && !jet.orb) { const back = qrot(BST.q, [0, 0, 1]); for (const rp of FM.STARSHIP.rockets.slice(0, 3)) { const n0 = add(BST.pos, qrot(BST.q, sub(rp, [0, 0, 35.6]))); quad(n0, add(n0, scl(back, 40)), 2.5, 5, [1, 1, 1, .9], [1, 1, 1, .9], 5, 0, 1); billboard(n0, 6, [1, .8, .55, 1], 1, 0); } }
  cometFX();
  if (helmetLampOn() && camMode !== 'cockpit') { const P = evaWorld(), up = evaUpNow(), { f, r } = evaBasis(up); for (const s of [-0.13, 0.13]) billboard(add(add(add(P, scl(up, 1.7)), scl(f, 0.24)), scl(r, s)), 0.09, [1, .97, .9, 1], 1, 0); }
  if (STA.pos && !STA.docked && !jet.orb && jet.alt > 100000) { const pr = sub(staPort(), camPos); pr[0] = wrapDx(pr[0]); if (len(pr) < 6000) { const on = (time % 1.2) < 0.25; const P0 = add(camPos, pr); billboard(P0, 1.4, [0.4, 1, 0.5, 1], 1, 0); if (on) billboard(add(P0, qrot(STA.q, [0, 2.2, 0])), 0.8, [1, 0.3, 0.2, 1], 1, 0); } }
  // re-entry plasma
  if (!jet.crashed && (jet.heat || 0) > 0.04 && jet.V > 300) {
    const h = jet.heat, vd = norm(jet.vel);
    const nose = add(jet.worldPoint(jet.d.cg), scl(vd, plane.key === 'shuttle' ? 17 : 8));
    const sc = plane.key === 'shuttle' ? 1 : 0.55;
    billboard(nose, (3 + 4 * h) * sc, [1, .42, .18, Math.min(.7, h * 0.45)], 1, Math.random() * 6);
    for (let i = 1; i < 6; i++) billboard(add(nose, scl(vd, -i * 5 * sc)), (3.5 + 3 * h) * sc * (1 + i * 0.15), [1, .3, .45, Math.min(.35, h * 0.2) * (1 - i / 7)], 1, Math.random() * 6);
    for (const tp of plane.tips) { const w0 = jet.worldPoint(tp); quad(w0, sub(w0, scl(vd, 25 + 70 * h)), 0.5 + 0.8 * h, 2.5 + 4 * h, [1, 1, 1, Math.min(.8, h * 0.45)], [1, 1, 1, 0], 5, 0, 1); }
  }
  // transonic vapor cone (Prandtl-Glauert condensation) in dense, humid air
  if (!jet.crashed && jet.V > 200) {
    const mm = jet.mach;
    const vc = smooth(0.9, 0.975, mm) * (1 - smooth(1.0, 1.07, mm)) * (1 - smooth(5000, 11000, jet.alt)) * clamp(jet.qbar / 18000, 0, 1);
    if (vc > 0.02) {
      const vd = norm(jet.vel), u = norm(cross(vd, Math.abs(vd[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), w = cross(vd, u);
      const Rr = plane.shadowR * 0.62, c0 = jet.worldPoint(jet.d.cg);
      for (let i = 0; i < 7; i++) {
        const t = i / 6, r = Rr * (0.32 + 0.55 * t), ctr = add(c0, scl(vd, Rr * (0.15 - 0.95 * t)));
        const n = 18;
        for (let k = 0; k < n; k++) {
          const an = (k + Math.random() * 0.6) / n * 6.283, rr = r * (0.92 + Math.random() * 0.16);
          billboard(add(ctr, add(scl(u, Math.cos(an) * rr), scl(w, Math.sin(an) * rr))), Rr * (0.16 + 0.1 * t), [1, 1, 1, vc * 0.3 * (1 - t * 0.6)], 0, Math.random() * 6.28);
        }
      }
    }
  }
  // missiles motor
  for (const m of world.missiles) if (m.motor) {
    const tail = sub(m.pos, scl(m.dir, m.d.len * 0.55));
    billboard(tail, 0.8 + Math.random() * 0.3, [1, .7, .4, 1], 1, 0);
    quad(tail, sub(tail, scl(m.dir, 3)), 0.25, 0.1, [1, 1, 1, .9], [1, 1, 1, .9], 5, 0, 1);
  }
  drawNukes();
  // flares
  for (const f of world.flares) billboard(f.pos, 3 + 2 * f.heat, [1, .85, .6, f.heat], 1, 0);
  // muzzle
  if (inp.gun && plane.muzzle && !jet.crashed && (jet.ammo > 0 || world.infAmmo)) billboard(jet.worldPoint(plane.muzzle || [0, 0, 0]), 0.8 + Math.random() * 0.8, [1, .7, .35, 1], 1, Math.random() * 6);
  // drones burning
  for (const d of world.drones) if (!d.alive && d.dead < 12 && d.pos[1] > 1) billboard(d.pos, 4 + Math.random() * 2, [1, .45, .15, 1], 1, 0);
  // particles
  for (const q of parts) {
    const f = q.age / q.life;
    let a = q.c[3];
    if (q.k === 0) a *= Math.min(1, q.age * 4) * Math.pow(1 - f, 1.3);
    else if (q.k === 2) { billboard(q.p, q.s, [f, q.seed || 0, 0, Math.min(1, (1 - f) * 2.5)], 2, q.rot); continue; }
    else a *= 1 - f;
    billboard(q.p, q.s, [q.c[0], q.c[1], q.c[2], a], q.k, q.rot);
  }
}

/* ---------------- audio ---------------- */
const audio = (() => {
  /* Synthesised sound, built in layers:
     jet: core rumble, turbine whine (two harmonics), intake hiss (loud in front), exhaust roar (loud behind), afterburner roar + crackle
     piston: firing-frequency saw + sub-harmonic, exhaust pops
     world: wind, buffet, tyre rumble, touchdown screech, gear and flap motors, rain, thunder, other aircraft flying past (with Doppler)
     In the cockpit everything outside is muffled; outside, volume and pitch follow distance and Doppler. */
  let ac = null, nodes = {}, noiseSrcs = [], prevCam = null, lastT = 0, crackT = 0, popT = 0, prevGround = false, prevGear = 1, prevFlap = 0;
  const A = {
    init() {
      if (ac) return;
      try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
      const master = ac.createGain(); master.gain.value = 0.55;
      const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; master.connect(comp); comp.connect(ac.destination);
      const muff = ac.createBiquadFilter(); muff.type = 'lowpass'; muff.frequency.value = 12000; muff.connect(master);
      const noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noiseBuf.getChannelData(0);
      let last = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5 * 0.6 + w * 0.4; }
      const noise = (track) => { const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.loopStart = Math.random(); s.start(0, Math.random() * 1.9); if (track) noiseSrcs.push(s); return s; };
      const chain = (src, type, f, q, g, dest) => { const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q || 0.7; const gn = ac.createGain(); gn.gain.value = g || 0; src.connect(fl); fl.connect(gn); gn.connect(dest || muff); return { fl, gn, src }; };
      const osc = (type, f) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; o.start(); return o; };
      // own aircraft
      nodes.rumble = chain(noise(true), 'lowpass', 300, 0.5, 0);
      nodes.roar = chain(noise(true), 'bandpass', 500, 0.6, 0);
      nodes.exhaust = chain(noise(true), 'lowpass', 900, 0.4, 0);
      nodes.intake = chain(noise(true), 'bandpass', 3800, 1.2, 0);
      nodes.wind = chain(noise(), 'bandpass', 800, 0.4, 0);
      nodes.buffet = chain(noise(), 'lowpass', 70, 2, 0);
      nodes.tyre = chain(noise(), 'lowpass', 160, 1, 0);
      nodes.rain = chain(noise(), 'highpass', 2200, 0.5, 0);
      nodes.whineOsc = osc('triangle', 1200); nodes.whine = chain(nodes.whineOsc, 'bandpass', 2000, 2, 0);
      nodes.whine2Osc = osc('sawtooth', 600); nodes.whine2 = chain(nodes.whine2Osc, 'bandpass', 1100, 3, 0);
      nodes.motorOsc = osc('sawtooth', 160); nodes.motor = chain(nodes.motorOsc, 'bandpass', 420, 2, 0);
      const po = osc('sawtooth', 90), po2 = osc('square', 45);
      nodes.piston = chain(po, 'lowpass', 500, 1.2, 0); nodes.pistonO = po; nodes.piston2 = chain(po2, 'lowpass', 220, 1, 0); nodes.piston2O = po2;
      const lfo = osc('sine', 7); const lg = ac.createGain(); lg.gain.value = 0; lfo.connect(lg); lg.connect(nodes.piston.gn.gain); nodes.pistonLfo = lg; nodes.lfo = lfo;
      const gunO = osc('square', 100); nodes.gun = chain(gunO, 'lowpass', 1100, 1, 0); nodes.gunO = gunO;
      nodes.gunN = chain(noise(), 'bandpass', 1500, 0.8, 0);
      // other aircraft (nearest one gets a voice)
      nodes.other = chain(noise(true), 'lowpass', 700, 0.6, 0, master); nodes.otherSrc = nodes.other.src;
      nodes.otherWOsc = osc('triangle', 1500); nodes.otherW = chain(nodes.otherWOsc, 'bandpass', 1800, 3, 0, master);
      // cockpit tones (not muffled)
      const tone = osc('square', 800); const tg = ac.createGain(); tg.gain.value = 0; tone.connect(tg); tg.connect(master); nodes.tone = { o: tone, g: tg };
      const warn = osc('square', 1000); const wg = ac.createGain(); wg.gain.value = 0; warn.connect(wg); wg.connect(master); nodes.warn = { o: warn, g: wg };
      nodes.master = master; nodes.muff = muff; nodes.noise = noise;
    },
    resume() { if (!ac) A.init(); if (ac && ac.state === 'suspended') ac.resume(); },
    set(n, v, t = 0.08) { if (ac && n) n.setTargetAtTime(v, ac.currentTime, t); },
    update(st) {
      if (!ac) return;
      const now = ac.currentTime, dt = Math.min(0.1, Math.max(0.001, now - lastT)); lastT = now;
      const on = st.on ? 1 : 0, cock = camMode === 'cockpit' && !AST.on, crashed = jet.crashed;
      // listener geometry: distance, which side of the aircraft, Doppler
      const camV = prevCam ? scl(sub(camPos, prevCam), 1 / dt) : [0, 0, 0]; prevCam = camPos.slice();
      const rel = sub(camPos, jet.pos), dist = Math.max(1, len(rel)), dir = scl(rel, 1 / dist);
      const fwd = qrot(jet.q, [0, 0, -1]), front = cock ? 0 : dot(dir, fwd);   // +1 in front of the nose, -1 behind
      const att = cock ? 1 : clamp(28 / dist, 0.02, 1) ** 0.9;
      const vs = dot(jet.vel, dir), vl = dot(camV, dir);
      const dop = cock ? 1 : clamp((340 + vl * 0) / (340 - vs + vl), 0.5, 2.2);
      for (const s of noiseSrcs) if (s !== nodes.otherSrc) A.set(s.playbackRate, dop, 0.05);
      const eng = on && !crashed && jet.engineOn !== false && !(jet.fuel <= 0 && !world.infFuel && !jet.d.noFuel) && !(jet.dmg && jet.dmg.engine >= 1) ? 1 : 0;
      const pist = !!jet.d.propPower, rocket = !!jet.d.rocket, heli = !!jet.d.heli;
      const t = heli ? 0.15 + 0.35 * clamp(jet.throttle, 0, 1) : clamp(jet.thrust / Math.max(1, jet.d.Tab || 312000), 0, 1), sp = clamp((jet.spool - 0.6) / 0.4, 0, 1);
      const air = jet.orb ? 0 : clamp(atm(jet.alt).sigma * 1.2, 0, 1);   // no sound carries outside in vacuum
      const outside = cock ? 1 : air;
      // jet layers
      const J = pist ? 0 : eng * (heli ? 0.45 : 1);
      A.set(nodes.rumble.gn.gain, outside * att * J * (0.12 + 0.42 * t) * (cock ? 0.55 : 1));
      A.set(nodes.rumble.fl.frequency, 140 + 480 * t);
      A.set(nodes.exhaust.gn.gain, outside * att * J * t * (cock ? 0.05 : 0.35 * (0.35 + 0.65 * smooth(0.2, -0.8, front))));
      A.set(nodes.exhaust.fl.frequency, 500 + 900 * t);
      A.set(nodes.intake.gn.gain, outside * att * J * sp * (cock ? 0.02 : 0.11 * smooth(-0.3, 0.8, front)));
      A.set(nodes.whine.gn.gain, outside * att * J * sp * (cock ? 0.035 : 0.05 * (0.4 + 0.6 * smooth(-0.5, 0.9, front))));
      A.set(nodes.whineOsc.frequency, (700 + 2300 * sp) * dop);
      A.set(nodes.whine2.gn.gain, outside * att * J * sp * (cock ? 0.02 : 0.03));
      A.set(nodes.whine2Osc.frequency, (360 + 1100 * sp) * dop);
      const rk = rocket ? clamp(jet.throttle, 0, 1) * eng : 0;
      A.set(nodes.roar.gn.gain, outside * att * Math.max(jet.ab * J, rk * 1.1) * (cock ? 0.3 : 0.75 * (0.5 + 0.5 * smooth(0.3, -0.7, front))));
      A.set(nodes.roar.fl.frequency, 320 + 280 * jet.ab);
      // afterburner crackle: short random pops, mostly heard from behind
      if (!cock && J && jet.ab > 0.3 && dist < 900) { crackT -= dt; while (crackT < 0) { crackT += 0.02 + Math.random() * 0.07; A.burst(att * outside * 0.22 * jet.ab * (0.4 + Math.random()), 3500, 400, 0.025 + Math.random() * 0.03, Math.random() * 0.05); } }
      // piston
      const pt = clamp(jet.throttle, 0, 1), rotS = heli ? clamp((jet.spool - 0.62) / 0.38, 0, 1) : 0, P_ = pist ? eng * outside * att : heli ? rotS * outside * att * 1.4 : 0;
      A.set(nodes.piston.gn.gain, P_ * (0.05 + 0.14 * pt) * (cock ? 1.3 : 1));
      A.set(nodes.piston2.gn.gain, P_ * (0.04 + 0.09 * pt));
      if (heli) { A.set(nodes.pistonO.frequency, 17.2 * rotS * dop); A.set(nodes.piston2O.frequency, 34.4 * rotS * dop); }   // main rotor blade-pass thump (4 blades × 4.3 rev/s)
      else { A.set(nodes.pistonO.frequency, (70 + 230 * pt) * dop); A.set(nodes.piston2O.frequency, (35 + 115 * pt) * dop); }
      A.set(nodes.pistonLfo.gain, P_ * 0.03);
      if (pist && P_ > 0 && jet.throttle < 0.25 && jet.V > 40) { popT -= dt; if (popT < 0) { popT = 0.15 + Math.random() * 0.6; A.burst(P_ * 0.18, 900, 120, 0.06); } }   // exhaust pops on a closed throttle
      if (pist) A.set(nodes.rumble.gn.gain, P_ * (0.1 + 0.25 * pt));
      // airflow
      const q = jet.qbar || 0;
      A.set(nodes.wind.gn.gain, on * air * clamp(q / 50000, 0, 1) * (cock ? 0.28 : 0.4) * (cock ? 1 : att));
      A.set(nodes.wind.fl.frequency, 500 + jet.V * 2);
      const buf = on && !crashed && !jet.onGround ? clamp((Math.abs(jet.alpha) - (jet.d.alphaLim || 0.4) * 0.75) / 0.25, 0, 1) * clamp(q / 15000, 0, 1) + clamp((jet.mach - 0.92) / 0.06, 0, 1) * clamp(1 - (jet.mach - 1.0) / 0.08, 0, 1) * 0.6 : 0;
      A.set(nodes.buffet.gn.gain, buf * 0.7 * (cock ? 1 : att), 0.05);
      // tyres
      const gsp = jet.onGround ? Math.hypot(jet.vel[0], jet.vel[2]) : 0;
      A.set(nodes.tyre.gn.gain, on * clamp(gsp / 60, 0, 1) * 0.35 * (cock ? 1 : att), 0.05);
      if (on && jet.onGround && !prevGround && jet.V > 25 && !crashed) { A.screech(clamp(-jet.vel[1] / 3, 0.25, 1) * (cock ? 0.6 : att)); }
      prevGround = jet.onGround;
      // gear and flap motors, gear lock thunk
      const gm = Math.abs(jet.gear - prevGear) > 1e-4, fm = Math.abs(jet.flaps - prevFlap) > 1e-4;
      if (prevGear > 0.02 && prevGear < 0.98 && (jet.gear >= 0.999 || jet.gear <= 0.001)) A.burst(cock ? 0.35 : 0.2 * att, 600, 60, 0.25);
      prevGear = jet.gear; prevFlap = jet.flaps;
      A.set(nodes.motor.gn.gain, on && !crashed && (gm || fm) ? (cock ? 0.035 : 0.015 * att) : 0, 0.1);
      A.set(nodes.motorOsc.frequency, gm ? 150 : 210);
      // gun: buzz + noise
      A.set(nodes.gun.gn.gain, on && st.gun ? 0.3 : 0, 0.01); A.set(nodes.gunN.gn.gain, on && st.gun ? 0.25 : 0, 0.01);
      A.set(nodes.gunO.frequency, pist ? 14 : 100);
      { const P = wxP(), rn = jet.orb || camPos[1] > 3400 ? 0 : P.rain; A.set(nodes.rain.gn.gain, on * rn * (cock ? 0.16 : 0.07), 0.5); }
      A.set(nodes.muff.frequency, cock ? 2600 : 12000, 0.2);
      // nearest other aircraft flying past
      let best = null, bd = 2500;
      for (const d of world.drones) { if (!d.alive) continue; const dd = len(sub(d.pos, camPos)); if (dd < bd) { bd = dd; best = d; } }
      if (best && on) {
        const r2 = norm(sub(camPos, best.pos)), vs2 = dot(best.vel, r2), dp2 = clamp(340 / (340 - vs2 + dot(camV, r2)), 0.5, 2.2), a2 = clamp(40 / bd, 0, 1) * air;
        A.set(nodes.other.gn.gain, a2 * (cock ? 0.25 : 0.55), 0.05); A.set(nodes.otherSrc.playbackRate, dp2, 0.05); A.set(nodes.other.fl.frequency, 300 + 900 * a2);
        A.set(nodes.otherW.gn.gain, a2 * 0.04 * (cock ? 0.3 : 1), 0.05); A.set(nodes.otherWOsc.frequency, 1600 * dp2, 0.05);
      } else { A.set(nodes.other.gn.gain, 0); A.set(nodes.otherW.gn.gain, 0); }
      // seeker / warning tones
      let tg = 0, tf = 800;
      if (on && world.weapon === 'aim9' && !crashed) { if (world.irTarget) { tg = 0.05; tf = 1650; } else { tg = 0.02; tf = 780; } }
      A.set(nodes.tone.g.gain, tg, 0.03); A.set(nodes.tone.o.frequency, tf, 0.02);
      let wg = 0;
      if (on && st.warn && Math.floor(time * 6) % 2 === 0) wg = 0.04;
      A.set(nodes.warn.g.gain, wg, 0.01); A.set(nodes.warn.o.frequency, st.warnF || 1000, 0.01);
    },
    screech(g) {
      if (!ac) return;
      const s = nodes.noise(), fl = ac.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = 2400; fl.Q.value = 3;
      const gn = ac.createGain(), t0 = ac.currentTime; gn.gain.setValueAtTime(0.0001, t0); gn.gain.linearRampToValueAtTime(0.25 * g, t0 + 0.03); gn.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
      fl.frequency.exponentialRampToValueAtTime(900, t0 + 0.5);
      s.connect(fl); fl.connect(gn); gn.connect(nodes.master); s.stop(t0 + 0.6);
      A.burst(0.3 * g, 300, 40, 0.3);
    },
    squelch(gain = 0.06) { if (!ac) return; const s = nodes.noise(), fl = ac.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = 1800; fl.Q.value = 0.8; const g = ac.createGain(), t0 = ac.currentTime; g.gain.setValueAtTime(gain, t0); g.gain.setValueAtTime(0.0001, t0 + 0.12); s.connect(fl); fl.connect(g); g.connect(nodes.master); s.stop(t0 + 0.15); },
    beep(f = 1000, dur = 0.1, gain = 0.05, delay = 0) { if (!ac) return; const o = ac.createOscillator(); o.frequency.value = f; const g = ac.createGain(); g.gain.value = gain; o.connect(g); g.connect(nodes.master); o.start(ac.currentTime + delay); o.stop(ac.currentTime + delay + dur); },
    thunder(dist) {
      if (!ac) return;
      const d = dist / 340, g = clamp(2500 / dist, 0.15, 1);
      A.burst(0.5 * g, 2200 * Math.min(1, 1500 / dist), 60, 0.5, d);
      A.burst(0.9 * g, 400, 30, 4 + Math.random() * 3, d + 0.15);
      A.burst(0.5 * g, 250, 25, 3, d + 1.2 + Math.random());
    },
    burst(gain, f0, f1, dur, delay = 0) {
      if (!ac) return;
      const s = nodes.noise(); const fl = ac.createBiquadFilter(); fl.type = 'lowpass';
      const g = ac.createGain(); const t0 = ac.currentTime + delay;
      fl.frequency.setValueAtTime(f0, t0); fl.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t0 + dur);
      g.gain.setValueAtTime(0, ac.currentTime); g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(Math.max(gain, 0.0002), t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      s.connect(fl); fl.connect(g); g.connect(nodes.master); s.stop(t0 + dur + 0.1);
    },
    click() { A.burst(0.08, 3000, 800, 0.05); },
    /* rifle: pre-rendered layered gunshots (several variants) through an outdoor reverb with hangar slap-backs */
    _gun: null,
    _gunInit() {
      const sr = ac.sampleRate, G = A._gun = { shots: [], mech: {} };
      const rnd = () => Math.random() * 2 - 1;
      const shot = () => {
        const n = Math.floor(sr * 0.32), b = ac.createBuffer(2, n, sr);
        const L = b.getChannelData(0), Rr = b.getChannelData(1);
        let y1 = 0, y2 = 0, ph = 0; const tw = 0.9 + Math.random() * 0.2, ring = [2650 + Math.random() * 300, 4100 + Math.random() * 400, 6300 + Math.random() * 500];
        for (let i = 0; i < n; i++) {
          const t = i / sr, x = rnd();
          let v = 0;
          if (t < 0.0016) v += (t < 0.0007 ? 1 : -0.85) * 1.15;                                   // supersonic N-wave crack
          const a = 0.04 + 0.86 * Math.exp(-t / 0.012);                                             // blast: bright first, darker as it decays
          y1 += a * (x - y1); y2 += 0.35 * a * (y1 - y2);
          v += (y1 * 0.75 + y2 * 0.9) * (Math.exp(-t / 0.011) * 1.1 + Math.exp(-t / 0.055) * 0.32);
          const f = 45 + 105 * Math.exp(-t / 0.025) * tw; ph += 2 * Math.PI * f / sr;               // low chest thump
          v += Math.sin(ph) * 0.85 * Math.exp(-t / 0.045) * Math.min(1, t / 0.0008);
          for (const [t0, g] of [[0.042, 0.13], [0.072, 0.1]]) if (t > t0) { const u = t - t0;     // bolt carrier back / forward
            v += g * Math.exp(-u / 0.006) * (Math.sin(2 * Math.PI * ring[0] * u) + 0.7 * Math.sin(2 * Math.PI * ring[1] * u) + 0.4 * Math.sin(2 * Math.PI * ring[2] * u) + 0.6 * rnd() * Math.exp(-u / 0.0015)); }
          const s_ = Math.tanh(1.5 * v) * 0.95;
          L[i] = s_; Rr[i] = s_ * (0.96 + 0.04 * rnd());
        }
        return b;
      };
      for (let k = 0; k < 5; k++) G.shots.push(shot());
      // reverb: open field + slap-backs off hangars and the tree line
      const n = Math.floor(sr * 2.6), ir = ac.createBuffer(2, n, sr);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let y = 0;
        for (let i = 0; i < n; i++) { const t = i / sr, a = Math.max(0.015, 0.5 * Math.exp(-t / 0.35)); y += a * (rnd() - y);
          let v = y * 0.55 * Math.exp(-t / 0.55) * Math.min(1, t / 0.012);
          for (const [t0, g] of [[0.16 + c * 0.013, 0.55], [0.38 - c * 0.02, 0.4], [0.66 + c * 0.03, 0.26], [1.1, 0.14]]) if (t > t0 && t < t0 + 0.25) v += g * y * Math.exp(-(t - t0) / 0.05);
          d[i] = v; } }
      G.conv = ac.createConvolver(); G.conv.buffer = ir; G.wet = ac.createGain(); G.wet.gain.value = 0.42; G.conv.connect(G.wet); G.wet.connect(nodes.master);
      G.dry = ac.createGain(); G.dry.gain.value = 1; G.dry.connect(nodes.master);
      // mechanical sounds: short metallic transients with resonances
      const mech = (parts, len) => { const nn = Math.floor(sr * len), b = ac.createBuffer(1, nn, sr), d = b.getChannelData(0);
        for (const p of parts) for (let i = Math.floor(p.t * sr); i < nn; i++) { const u = i / sr - p.t; if (u > p.d * 6) break;
          let v = p.n * rnd() * Math.exp(-u / (p.d * 0.3)); for (const f of p.f) v += Math.sin(2 * Math.PI * f * u) / p.f.length; d[i] += p.g * v * Math.exp(-u / p.d); }
        return b; };
      G.mech.magOut = mech([{ t: 0, g: 0.5, d: 0.006, n: 1, f: [3200, 5100] }, { t: 0.02, g: 0.25, d: 0.03, n: 0.6, f: [900, 1700] }], 0.25);
      G.mech.magIn = mech([{ t: 0, g: 0.45, d: 0.01, n: 1, f: [1400, 2600] }, { t: 0.07, g: 0.7, d: 0.008, n: 1, f: [3000, 4700, 7000] }], 0.3);
      G.mech.bolt = mech([{ t: 0, g: 0.35, d: 0.004, n: 1, f: [5200] }, { t: 0.035, g: 0.9, d: 0.012, n: 1, f: [2300, 3700, 5900] }], 0.35);
      G.mech.dry = mech([{ t: 0, g: 0.35, d: 0.004, n: 1, f: [4300, 6100] }], 0.1);
      G.mech.flip = mech([{ t: 0, g: 0.3, d: 0.006, n: 0.8, f: [2100, 3900] }, { t: 0.05, g: 0.35, d: 0.005, n: 1, f: [3300, 5200] }], 0.2);
      G.mech.drop = mech([{ t: 0, g: 0.4, d: 0.02, n: 1, f: [600, 1500, 2900] }, { t: 0.09, g: 0.15, d: 0.015, n: 1, f: [900, 2200] }], 0.4);
    },
    gunshot(gain = 1) {
      if (!ac) return; if (!A._gun) A._gunInit(); const G = A._gun;
      const s = ac.createBufferSource(); s.buffer = G.shots[Math.floor(Math.random() * G.shots.length)]; s.playbackRate.value = 0.96 + Math.random() * 0.08;
      const g = ac.createGain(); g.gain.value = gain; s.connect(g); g.connect(G.dry); g.connect(G.conv); s.start();
    },
    mech(name, gain = 1) {
      if (!ac) return; if (!A._gun) A._gunInit(); const G = A._gun;
      const s = ac.createBufferSource(); s.buffer = G.mech[name]; s.playbackRate.value = 0.95 + Math.random() * 0.1;
      const g = ac.createGain(); g.gain.value = gain; s.connect(g); g.connect(G.dry); const w = ac.createGain(); w.gain.value = 0.15; g.connect(w); w.connect(G.conv); s.start();
    },
    boom(gain, delay = 0) { A.burst(gain, 1800, 45, 0.9, delay); A.burst(gain * 0.85, 1500, 40, 1.1, delay + 0.13); A.burst(gain * 0.35, 220, 25, 2.4, delay + 0.05); },
    lockBeep() { A.beep(1300, 0.12, 0.05); },
    get ok() { return !!ac; }
  };
  return A;
})();

/* ---------------- camera ---------------- */
let camQ = [0, 0, 0, 1], camSm = null, shake = 0;
function slerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map(x => -x); d = -d; }
  if (d > 0.9995) return qnorm(a.map((x, i) => x + (b[i] - x) * t));
  const th = Math.acos(d), s = Math.sin(th);
  const wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return a.map((x, i) => x * wa + b[i] * wb);
}
function lookQ(yaw, pitch) { return qmul(qaxis([0, 1, 0], yaw), qaxis([1, 0, 0], pitch)); }
const CAMS = ['chase', 'cockpit', 'wingL', 'wingR', 'tail', 'belly', 'nose', 'flyby'];
const CAMNAME = { chase: 'Chase', cockpit: 'Cockpit', wingL: 'Left wing', wingR: 'Right wing', tail: 'Tail fin', belly: 'Belly', nose: 'Nose (looking back)', flyby: 'Fly-by' };
let flyby = null;
// hull-mounted cameras, placed from each aircraft's size and wingtip positions: [position, yaw, pitch]
function camMount(mode) {
  const L = plane.shadowR, tp = plane.tips, cg = jet.d.cg;
  switch (mode) {
    case 'wingL': return [[tp[0][0] * 0.92, tp[0][1] + 0.09 * L, tp[0][2] - 0.1 * L], -0.6, -0.14];
    case 'wingR': return [[tp[1][0] * 0.92, tp[1][1] + 0.09 * L, tp[1][2] - 0.1 * L], 0.6, -0.14];
    case 'tail': return [[0, cg[1] + 0.26 * L, cg[2] + 0.52 * L], 0, -0.12];
    case 'belly': return [[0, cg[1] - 0.12 * L, cg[2] + 0.08 * L], 0, -0.04];
    case 'nose': return [[0, cg[1] + 0.07 * L, cg[2] - 0.68 * L], Math.PI, -0.1];
  }
  return null;
}
function updateCamera(dt) {
  if (AST.on && started) { evaCam(); return; }
  if (EJ && started) { ejCam(); return; }
  if (!started && SHOW.on) { showroomCam(); return; }
  const eye = plane.eye;
  const mt = jet.crashed ? null : camMount(camMode);
  if (camMode === 'intro' && war && war.intro != null) {
    const t = war.intro, ease = x => x * x * (3 - 2 * x), W = p => add(jet.pos, qrot(jet.q, p));
    const wing = world.drones.find(d => d.side === 'blue' && d.slot && d.slot[0] < 0 && d.slot[2] < 20) || world.drones[0];
    let cp, tgt;
    if (t < 3.6) { const k = ease(t / 3.6); const s = wing.slot; cp = W([s[0] + lerp(30, 11, k), s[1] + lerp(7, 2.2, k), s[2] + lerp(-95, 30, k)]); tgt = add(wing.pos, qrot(jet.q, [0, 0, -6])); }
    else if (t < 7.2) { const k = ease((t - 3.6) / 3.6), a = lerp(-2.5, -0.5, k); cp = W([Math.sin(a) * 24, 2.5 + 3 * k, Math.cos(a) * 24]); tgt = W([0, 0, -2]); }
    else { const k = ease(Math.min(1, (t - 7.2) / 3.8)); cp = W([lerp(34, 10, k), lerp(5, 15, k), lerp(40, 115, k)]); tgt = W([0, 0, 25]); }
    camPos = cp; camQ = quatFromDir(norm(sub(tgt, cp)));
    return;
  }
  if (mt) {
    camQ = qmul(jet.q, lookQ(mt[1] + look.yaw, mt[2] + look.pitch));
    camPos = jet.worldPoint(mt[0]);
    if (!jet.orb) { const gh = FM.ground(camPos[0], camPos[2]) + 0.3; if (camPos[1] < gh) camPos[1] = gh; }
  } else if (camMode === 'flyby' && !jet.crashed) {
    const vd = len(jet.vel) > 20 ? norm(jet.vel) : qrot(jet.q, [0, 0, -1]);
    if (!flyby || len(sub(flyby, jet.pos)) > Math.max(2500, plane.shadowR * 120) || (len(jet.vel) > 20 && dot(sub(flyby, jet.pos), vd) < -Math.max(900, len(jet.vel) * 4))) {
      const side = norm(cross(vd, [0, 1, 0])), lead = clamp(len(jet.vel) * 2, 80, 900);
      flyby = add(jet.pos, add(scl(vd, lead), add(scl(side, plane.shadowR * (2 + Math.random() * 2)), [0, plane.shadowR * (0.3 + Math.random() * 0.6), 0])));
      if (!jet.orb) { const gh = FM.ground(flyby[0], flyby[2]) + 2; if (flyby[1] < gh) flyby[1] = gh; }
    }
    camPos = flyby;
    camQ = quatFromDir(norm(sub(jet.worldPoint(jet.d.cg), camPos)));
  } else if (camMode === 'cockpit') {
    camQ = qmul(jet.q, lookQ(look.yaw, look.pitch));
    camPos = jet.worldPoint(eye);
    // head moves with G slightly
    const gpush = clamp((jet.nzF - 1) * 0.006, -0.03, 0.05);
    camPos = add(camPos, qrot(jet.q, [0, -gpush, 0]));
  } else {
    const jq = jet.d.vertical ? qmul(jet.q, qaxis([1, 0, 0], -Math.PI / 2)) : jet.q;   // rockets: the nose is 'up' for the chase camera
    if (!camSm) camSm = jq.slice();
    camSm = slerp(camSm, jq, 1 - Math.exp(-dt * 5));
    const base = jet.crashed ? qaxis([0, 1, 0], time * 0.2) : camSm;
    camQ = qmul(base, lookQ(look.yaw, look.pitch - 0.07));
    const dist = plane.chase[0] * zoom * (jet.crashed ? 3 : 1);
    camPos = add(jet.crashed ? jet.pos : jet.worldPoint(jet.d.cg), qrot(camQ, [0, plane.chase[1] * Math.min(zoom, 3), dist]));
    { const gh = FM.ground(camPos[0], camPos[2]) + 1.5; if (camPos[1] < gh) camPos[1] = gh; }
  }
  // shake: gun, afterburner at low alt, high q buffet, stall
  const s = Math.min(1.5, (jet.heat || 0) * 1.2) + (jet.d.rocket && jet.thrust > 1e5 && jet.alt < 30000 ? 0.35 : 0) + (inp.gun && !jet.crashed ? 0.4 : 0) + (jet.stall ? 0.6 : 0) + clamp((jet.qbar - 60000) / 60000, 0, 0.5) + (jet.onGround ? clamp(jet.V / 80, 0, 0.3) : 0);
  shake = lerp(shake, s, 1 - Math.exp(-dt * 8));
  if (shake > 0.01) { const a = shake * (camMode === 'cockpit' ? 0.004 : 0.002); camQ = qnorm(qmul(camQ, [(Math.random() - .5) * a, (Math.random() - .5) * a, (Math.random() - .5) * a, 1])); }
}

/* ---------------- sun ---------------- */
function moonDir() { const s = sunDir(); const az = Math.atan2(s[0], -s[2]) + 2.0, el = 0.5; return [Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az)]; }
// real solar position for the site's latitude/longitude and the computer's clock (NOAA approximation)
function realSun(date) {
  const lat = GEO0.lat * Math.PI / 180, lon = GEO0.lon;
  const start = Date.UTC(date.getUTCFullYear(), 0, 0), n = (date - start) / 864e5;
  const g = 2 * Math.PI / 365 * (n - 1 + (date.getUTCHours() - 12) / 24);
  const eot = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const utcMin = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const tst = utcMin + eot + 4 * lon, H = (tst / 4 - 180) * Math.PI / 180;
  const se = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H), el = Math.asin(clamp(se, -1, 1));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat)) + Math.PI;   // from north, clockwise
  return { el, az, solarH: ((tst / 60) % 24 + 24) % 24 };
}
function sunDir() {
  if (S.realTime) {
    const s = realSun(new Date()), el = Math.max(s.el, -5 * D2R);   // keep at least civil twilight so the world never goes pitch black
    S.tod = clamp(s.solarH, 0, 23.99);
    return [Math.cos(el) * Math.sin(s.az), Math.sin(el), -Math.cos(el) * Math.cos(s.az)];
  }
  const t = S.tod; // hours
  const dayF = (t - 6) / 14;
  const elev = Math.max(-0.05, Math.sin(Math.PI * clamp(dayF, 0, 1))) * 58 * D2R + 2 * D2R;
  const az = lerp(80, 280, clamp(dayF, 0, 1)) * D2R;
  return [Math.cos(elev) * Math.sin(az), Math.sin(elev), -Math.cos(elev) * Math.cos(az)];
}

/* ---------------- HUD ---------------- */
let DPR = 1;
const fmtSpd = v => S.units === 'metric' ? Math.round(v * 3.6) : Math.round(v * 1.94384);
const fmtAlt = v => S.units === 'metric' ? Math.round(v) : Math.round(v * 3.28084);
const uSpd = () => S.units === 'metric' ? 'km/h' : 'kt', uAlt = () => S.units === 'metric' ? 'm' : 'ft';
function drawHUD(VP) {
  const [Wc, Hc] = [hud.width, hud.height];
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, Wc, Hc);
  if (!started) return;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (AST.on) { drawEvaHUD(VP); if (helpOn) { ctx.setTransform(DPR, 0, 0, DPR, 0, 0); drawHelp(Wc / DPR, Hc / DPR); } return; }
  if (EJ) { const w = Wc / DPR, h = Hc / DPR; drawEjectHUD(w, h); ctx.textAlign = 'center'; ctx.font = '600 16px "Barlow Condensed", sans-serif'; msgs.forEach((m, i) => { ctx.fillStyle = m.c; ctx.globalAlpha = clamp(m.a, 0, 1); ctx.fillText(m.t, w / 2, 40 + i * 21); }); ctx.globalAlpha = 1; if (helpOn) drawHelp(w, h); return; }
  if (camMode === 'intro' && war && war.intro != null) {
    const w = Wc / DPR, h = Hc / DPR, t = war.intro, bar = h * 0.11;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, bar); ctx.fillRect(0, h - bar, w, bar);
    const fade = (a, b) => clamp(Math.min((t - a) / 0.8, (b - t) / 0.8), 0, 1);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let f = fade(0.6, 4.6); if (f > 0) { ctx.fillStyle = 'rgba(255,255,255,' + f + ')'; ctx.font = '800 ' + Math.round(h * 0.09) + 'px "Barlow Condensed", sans-serif'; ctx.fillText('TOTAL WAR', w / 2, h * 0.42); ctx.font = '500 ' + Math.round(h * 0.028) + 'px "Barlow Condensed", sans-serif'; ctx.fillStyle = 'rgba(220,230,240,' + f * 0.9 + ')'; ctx.fillText('RAPTOR FLIGHT · 4 SHIPS · ' + GEO0.name.toUpperCase(), w / 2, h * 0.51); }
    f = fade(4.2, 7.4); if (f > 0) { ctx.fillStyle = 'rgba(230,235,240,' + f * 0.9 + ')'; ctx.font = '500 ' + Math.round(h * 0.026) + 'px "Barlow Condensed", sans-serif'; ctx.fillText('Hostile Su-35s detected · weapons free', w / 2, h - bar * 1.6); }
    f = fade(7.6, 11.2); if (f > 0) { ctx.fillStyle = 'rgba(255,140,110,' + f + ')'; ctx.font = '700 ' + Math.round(h * 0.05) + 'px "Barlow Condensed", sans-serif'; ctx.fillText('WAVE 1 INBOUND', w / 2, h * 0.45); }
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = '500 13px "Barlow Condensed", sans-serif'; ctx.textAlign = 'right'; ctx.fillText('Space — skip', w - 20, h - bar / 2);
    return;
  }
  const w = Wc / DPR, h = Hc / DPR;
  // project into CSS pixels of the HUD (independent of the 3D render resolution)
  const toScr = c => (c[3] <= 1e-6 ? null : [(c[0] / c[3] * 0.5 + 0.5) * w, (1 - (c[1] / c[3] * 0.5 + 0.5)) * h, c[3]]);
  const proj = v => toScr(M4.xf(VP, sub(v, camPos), 1));
  const projD = d => toScr(M4.xf(VP, d, 0));
  const cock = camMode === 'cockpit';
  ctx.save(); drawWeather(proj, w, h); ctx.restore();
  const G = cock ? 'rgba(90,255,140,0.92)' : 'rgba(235,245,240,0.95)';
  ctx.lineWidth = 1.5; ctx.strokeStyle = G; ctx.fillStyle = G;
  ctx.font = '600 14px "Barlow Condensed", "Arial Narrow", sans-serif'; ctx.textBaseline = 'middle';
  if (!cock) { ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 3; }
  const eu = eulerOf(jet.q);
  const f = qrot(jet.q, [0, 0, -1]);
  const eas = jet.V * Math.sqrt(atm(jet.alt).sigma);

  if (S.miniMap !== false) drawMiniMap(ctx, w, h);
  if (!jet.orb && jet.alt < 30000) {   // wind readout (from-direction, steady + gust)
    const P = wxP(), wb = wxWindBase(), kt = len(wb) / 0.5144, dir = ((Math.atan2(-wb[0], wb[2]) * R2D) + 720) % 360;
    ctx.save(); ctx.shadowBlur = 0; ctx.font = '600 13px "Barlow Condensed", sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(225,235,230,0.85)';
    ctx.fillText('WIND ' + String(Math.round(dir)).padStart(3, '0') + '° / ' + Math.round(kt) + ' kt' + (P.gust > 0 ? ' G' + Math.round(kt + P.gust) : '') + ' · ' + P.name.toUpperCase() + (jet.ice > 0.05 ? ' · ICE ' + Math.round(jet.ice * 100) + '%' : ''), 18, 18);
    ctx.restore();
  }
  if (war) {
    ctx.save(); ctx.shadowBlur = 0; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    const red = world.drones.filter(d => d.side === 'red' && d.alive).length, blue = world.drones.filter(d => d.side === 'blue' && d.alive).length;
    ctx.fillStyle = 'rgba(8,14,20,0.62)'; ctx.fillRect(w - 272, 34, 262, 58);
    ctx.font = '700 17px "Barlow Condensed", sans-serif'; ctx.fillStyle = '#ffd9a0'; ctx.fillText('TOTAL WAR · WAVE ' + war.wave + (war.pending != null && !war.over ? ' · next in ' + Math.ceil(war.pending) + 's' : ''), w - 18, 50);
    ctx.font = '600 14px "Barlow Condensed", sans-serif'; ctx.fillStyle = 'rgba(230,235,230,0.95)';
    ctx.fillText('Bandits ' + red + ' · Wingmen ' + blue + ' · Kills ' + world.kills + ' · Hull ' + Math.max(0, Math.round(jet.hp * 10)) + '% · Flares ' + (jet.flares || 0), w - 18, 74);
    ctx.restore();
  }
  // ---- markers for the Moon, planets, the station and lunar landmarks ----
  if (jet.alt > 1500 && !onBody) {
    const fmtD = m => m > 1e9 ? (m / 1e9).toFixed(1) + ' million km' : m > 1e6 ? Math.round(m / 1e3).toLocaleString() + ' km' : m > 1e4 ? (m / 1e3).toFixed(0) + ' km' : Math.round(m) + ' m';
    const mark = (dir, rr, label, col, dist) => { const p = projD(dir); if (!p || p[0] < 0 || p[0] > w || p[1] < 0 || p[1] > h) return; ctx.save(); ctx.strokeStyle = ctx.fillStyle = col; ctx.beginPath(); ctx.arc(p[0], p[1], rr, 0, 6.283); ctx.stroke(); ctx.textAlign = 'left'; ctx.fillText(label + ' · ' + fmtD(dist), p[0] + rr + 6, p[1]); ctx.restore(); };
    if (jet.alt > 60000 && lastSunW) { const sd = lastSunW; mark(sd, 14, 'SUN', 'rgba(255,214,120,0.95)', 1.496e11); }
    lastBodies.forEach((b, i) => { const D = len(b.rel), dist = (D - b.R) * 1000; if (i > 0 && jet.alt < 100000) return; const tgt = autoNav && autoNav.to === BODIES[i].name.toLowerCase();
      mark(scl(b.rel, 1 / D), Math.max(10, Math.atan(b.R / D) / (VPfov || 1) * h + 8), BODIES[i].name.toUpperCase(), tgt ? 'rgba(255,200,90,0.95)' : 'rgba(216,210,196,0.85)', dist); });
    if (STA.pos && !STA.docked && jet.alt > 100000 && !jet.orb) { const d = sub(STA.pos, jet.pos); d[0] = wrapDx(d[0]); const D = len(d); const cl = -dot(sub(STA.vel, jet.vel), scl(d, 1 / D));
      mark(scl(d, 1 / D), 10, 'STATION' + (D < 5000 ? ' · ' + (cl >= 0 ? '+' : '') + cl.toFixed(1) + ' m/s' : ''), 'rgba(140,220,255,0.95)', D);
      if (D < 400) { const pr = sub(staPort(), jet.pos); pr[0] = wrapDx(pr[0]); mark(scl(pr, 1 / len(pr)), 6, 'PORT', 'rgba(140,255,170,0.95)', len(pr)); } }
    if (!jet.orb && jet.alt > 100000) for (const s of SATS) { if (!s.name) continue; const d = sub(satPos(s), jet.pos); d[0] = wrapDx(d[0]); const D = len(d); if (D < 6e5) mark(scl(d, 1 / D), 6, s.name, 'rgba(200,220,255,0.9)', D); }
    if (jet.orb) { for (const s of gpsSats()) { const d = sub(s.pos, jet.pos), D = len(d); if (D < 3e6) mark(scl(d, 1 / D), 5, s.name, 'rgba(200,220,255,0.85)', D); }
      if (RD.pos && !RD.flown) { const d = sub(RD.pos, jet.pos), D = len(d); if (D < 4e6) mark(scl(d, 1 / D), 6, RD.found || D < 60000 ? 'TESLA ROADSTER' : '?', 'rgba(255,120,120,0.95)', D); }
      if (PARK) { const d = sub(PARK.pos, jet.pos), D = len(d); mark(scl(d, 1 / Math.max(D, 1)), 7, PLANES[PARK.key].label.toUpperCase() + ' (PARKED)', 'rgba(140,220,255,0.95)', D); }
      const Ce = BODIES.find(b => b.name === 'Ceres'); if (Ce && len(sub(jet.pos, Ce.W)) < 6e7 && !BELT_SAID) { BELT_SAID = true; msg('Entering the asteroid belt — watch out for rocks!', '#ffd27a'); } }
    if (STRAND) { const d = sub(add(jet.pos, STRAND.rel), AST.on ? evaWorld() : jet.pos), D = len(d); mark(scl(d, 1 / Math.max(D, 1)), 6, STRAND.held ? 'ASTRONAUT (WITH YOU)' : 'STRANDED ASTRONAUT', 'rgba(255,210,120,0.95)', D); }
    if (jet.orb && MOONF) { const dm = len(sub(jet.pos, MOON_W)) - MOON_R; if (dm < 1.5e6) for (const s of MOONF.sites) { const d = sub(s.W, jet.pos), D = len(d); if (dot(d, sub(s.W, MOON_W)) > 0) continue; mark(scl(d, 1 / D), 5, s.name.toUpperCase(), 'rgba(255,230,150,0.9)', D); } }
    if (jet.orb && MARSF) { const M = BODIES[3], dm = len(sub(jet.pos, M.W)) - M.R; if (dm < 3e6) for (const s of MARSF.sites) { const d = sub(s.W, jet.pos), D = len(d); if (dot(d, sub(s.W, M.W)) > 0) continue; mark(scl(d, 1 / D), 6, s.name.toUpperCase(), 'rgba(255,170,120,0.95)', D); } }
  }
  // warp streaks at extreme speed
  { const V = len(jet.vel); if (V > 2e5) { const k = clamp(Math.log10(V / 2e5) / 4, 0, 1); ctx.save(); ctx.strokeStyle = 'rgba(200,220,255,' + (0.15 + 0.35 * k) + ')'; ctx.lineWidth = 1;
    const fp = projD(norm(jet.vel)) || [w / 2, h / 2]; for (let i = 0; i < 40 + 80 * k; i++) { const a = (i * 2.399 + time * 0.3) % 6.283, r0 = 40 + ((i * 97.3 + time * 900 * (0.3 + k)) % (Math.max(w, h))), r1 = r0 + 30 + 220 * k; ctx.beginPath(); ctx.moveTo(fp[0] + Math.cos(a) * r0, fp[1] + Math.sin(a) * r0); ctx.lineTo(fp[0] + Math.cos(a) * r1, fp[1] + Math.sin(a) * r1); ctx.stroke(); }
    ctx.restore(); } }
  // ---- targets ----
  for (const d of world.drones) {
    if (!d.alive) continue;
    const p = proj(d.pos); const R_ = len(sub(d.pos, jet.pos));
    if (d.side === 'blue') {
      if (p && p[0] > -20 && p[0] < w + 20 && p[1] > -20 && p[1] < h + 20) { ctx.save(); ctx.strokeStyle = ctx.fillStyle = 'rgba(110,200,255,0.9)'; ctx.beginPath(); ctx.moveTo(p[0], p[1] - 9); ctx.lineTo(p[0] + 8, p[1] + 6); ctx.lineTo(p[0] - 8, p[1] + 6); ctx.closePath(); ctx.stroke(); ctx.textAlign = 'left'; ctx.fillText((d.kind === 'f35' ? 'F-35' : d.kind === 'b2' ? 'B-2' : 'F-22') + ' · ' + (R_ / 1000).toFixed(1) + ' km', p[0] + 12, p[1] - 4); ctx.restore(); }
      continue;
    }
    const locked = world.lock === d;
    if (p && p[0] > -20 && p[0] < w + 20 && p[1] > -20 && p[1] < h + 20) {
      const s = locked ? 14 : 9;
      ctx.strokeStyle = locked ? 'rgba(255,80,60,0.95)' : (cock ? G : 'rgba(255,255,255,0.75)');
      ctx.beginPath();
      if (locked) { ctx.moveTo(p[0], p[1] - s); ctx.lineTo(p[0] + s, p[1]); ctx.lineTo(p[0], p[1] + s); ctx.lineTo(p[0] - s, p[1]); ctx.closePath(); }
      else ctx.rect(p[0] - s, p[1] - s, s * 2, s * 2);
      ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle; ctx.textAlign = 'left';
      ctx.fillText((R_ / 1000).toFixed(1) + ' km', p[0] + s + 4, p[1] - 6);
      if (locked) { const cl = -dot(sub(d.vel, jet.vel), norm(sub(d.pos, jet.pos))); ctx.fillText((cl >= 0 ? '+' : '') + fmtSpd(cl) + ' ' + uSpd(), p[0] + s + 4, p[1] + 9); }
    } else if (locked) {
      // arrow toward off-screen lock
      const dl = sub(d.pos, camPos); const cr = qrot(qconj(camQ), dl);
      const ang = Math.atan2(-cr[1], cr[0]);
      const cx = w / 2 + Math.cos(ang) * Math.min(w, h) * 0.38, cy = h / 2 + Math.sin(ang) * Math.min(w, h) * 0.38;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(ang); ctx.fillStyle = 'rgba(255,80,60,0.95)';
      ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-6, -8); ctx.lineTo(-6, 8); ctx.fill(); ctx.restore();
    }
  }
  ctx.strokeStyle = G; ctx.fillStyle = G;
  // missiles in flight markers
  for (const m of world.missiles) { const p = proj(m.pos); if (p) { ctx.beginPath(); ctx.arc(p[0], p[1], 3, 0, 7); ctx.stroke(); } }

  const fpm = len(jet.vel) > 20 ? projD(norm(jet.vel)) : null;
  const bore = projD(f);
  if (cock && jet.d.propPower) {
    // ---- K-14 style reflector gunsight: no HUD in a 1944 fighter ----
    const cx = bore ? bore[0] : w / 2, cy = bore ? bore[1] : h / 2, rr = Math.min(w, h) * 0.085;
    ctx.save(); ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,170,90,0.85)'; ctx.fillStyle = ctx.strokeStyle; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(cx, cy, rr, 0, 6.283); ctx.stroke();
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 2.2, 0, 6.283); ctx.fill(); }
    ctx.beginPath(); ctx.arc(cx, cy, 2.5, 0, 6.283); ctx.fill();
    ctx.restore();
  } else if (cock && isF22() && !f22Bus()) {
    // no electrical power: no HUD
  } else if (cock) {
    // ---- conformal HUD ----
    const HB = isF22() ? f22HudBox(proj) : null;
    let cx = bore ? bore[0] : w / 2, cy = bore ? bore[1] : h / 2;
    const R0 = HB ? (HB.r - HB.l) / 2 : Math.min(w, h) * 0.36, kk = HB ? R0 / (Math.min(w, h) * 0.36) : 1;
    if (HB) { ctx.save(); ctx.beginPath(); ctx.rect(HB.l, HB.t, HB.r - HB.l, HB.b - HB.t); ctx.clip(); }
    ctx.save(); ctx.beginPath(); ctx.rect(cx - R0, cy - R0 * 1.05, R0 * 2, R0 * 2.0); ctx.clip();
    const vh = Math.atan2(jet.vel[0], -jet.vel[2]);
    const hd = len(jet.vel) > 20 ? vh : eu.hdg;
    const right = [Math.cos(hd), 0, Math.sin(hd)];
    ctx.font = '600 13px "Barlow Condensed", sans-serif';
    for (let pd = -85; pd <= 85; pd += 5) {
      if (pd === 0) continue;
      const pr = pd * D2R;
      const dir = [Math.sin(hd) * Math.cos(pr), Math.sin(pr), -Math.cos(hd) * Math.cos(pr)];
      const a = projD(add(dir, scl(right, -0.085))), b = projD(add(dir, scl(right, 0.085)));
      const a2 = projD(add(dir, scl(right, -0.03))), b2 = projD(add(dir, scl(right, 0.03)));
      if (!a || !b || !a2 || !b2) continue;
      ctx.setLineDash(pd < 0 ? [6, 5] : []);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(a2[0], a2[1]); ctx.moveTo(b2[0], b2[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = 'right'; ctx.fillText(Math.abs(pd), a[0] - 4, a[1]); ctx.textAlign = 'left'; ctx.fillText(Math.abs(pd), b[0] + 4, b[1]);
    }
    // horizon
    const hA = projD(add([Math.sin(hd), 0, -Math.cos(hd)], scl(right, -0.5))), hB = projD(add([Math.sin(hd), 0, -Math.cos(hd)], scl(right, 0.5)));
    if (hA && hB) { ctx.beginPath(); ctx.moveTo(hA[0], hA[1]); ctx.lineTo(hB[0], hB[1]); ctx.stroke(); }
    // waterline W
    ctx.beginPath(); ctx.moveTo(cx - 22, cy); ctx.lineTo(cx - 11, cy); ctx.lineTo(cx - 5, cy + 7); ctx.lineTo(cx, cy); ctx.lineTo(cx + 5, cy + 7); ctx.lineTo(cx + 11, cy); ctx.lineTo(cx + 22, cy); ctx.stroke();
    // FPM
    if (fpm) { ctx.beginPath(); ctx.arc(fpm[0], fpm[1], 7, 0, 7); ctx.moveTo(fpm[0] - 7, fpm[1]); ctx.lineTo(fpm[0] - 17, fpm[1]); ctx.moveTo(fpm[0] + 7, fpm[1]); ctx.lineTo(fpm[0] + 17, fpm[1]); ctx.moveTo(fpm[0], fpm[1] - 7); ctx.lineTo(fpm[0], fpm[1] - 13); ctx.stroke(); }
    ctx.restore();
    // heading tape
    ctx.textAlign = 'center'; ctx.font = '600 14px "Barlow Condensed", sans-serif';
    const hdg = eu.hdg * R2D, tapeY = HB ? HB.t + 22 * kk + 8 : cy - R0 * 0.98;
    for (let k = -30; k <= 30; k += 5) {
      const v = Math.round(hdg / 5) * 5 + k, x = cx + (v - hdg) * 7;
      if (Math.abs(x - cx) > R0 * 0.75) continue;
      ctx.beginPath(); ctx.moveTo(x, tapeY); ctx.lineTo(x, tapeY + (v % 10 === 0 ? 9 : 5)); ctx.stroke();
      if (v % 10 === 0) ctx.fillText(String(((v % 360) + 360) % 360 / 10 | 0).padStart(2, '0'), x, tapeY - 9);
    }
    ctx.beginPath(); ctx.moveTo(cx, tapeY + 12); ctx.lineTo(cx - 5, tapeY + 19); ctx.lineTo(cx + 5, tapeY + 19); ctx.closePath(); ctx.stroke();
    // speed / altitude boxes
    ctx.font = '700 19px "Barlow Condensed", sans-serif';
    const bx = cx - R0 * 0.8, ax = cx + R0 * 0.8;
    if (HB) ctx.font = '700 ' + Math.round(19 * Math.max(kk, 0.7)) + 'px "Barlow Condensed", sans-serif';
    ctx.strokeRect(bx - 34, cy - 14, 68, 28); ctx.strokeRect(ax - 40, cy - 14, 80, 28);
    ctx.textAlign = 'center'; ctx.fillText(fmtSpd(eas), bx, cy + 1); ctx.fillText(fmtAlt(jet.alt), ax, cy + 1);
    ctx.font = '600 14px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'left';
    const lx = bx - 34;
    if (HB) ctx.font = '600 ' + Math.round(14 * Math.max(kk, 0.75)) + 'px "Barlow Condensed", sans-serif';
    const k2 = HB ? Math.max(kk, 0.62) : 1;
    ctx.fillText('M ' + jet.mach.toFixed(2), lx, cy + 34 * k2); ctx.fillText('G ' + jet.nz.toFixed(1), lx, cy + 52 * k2); ctx.fillText('α ' + (jet.alpha * R2D).toFixed(1), lx, cy + 70 * k2);
    ctx.fillText('MAX ' + jet.maxG.toFixed(1), lx, cy + 88 * k2);
    ctx.textAlign = 'right';
    const vs = jet.vel[1];
    ctx.fillText('VS ' + (S.units === 'metric' ? Math.round(vs) + ' m/s' : Math.round(vs * 196.85) + ' fpm'), ax + 40, cy + 34 * k2);
    ctx.fillText((jet.throttle > 1 ? 'AB ' : 'THR ') + Math.round(Math.min(jet.throttle, 1) * 100) + '%', ax + 40, cy + 52 * k2);
    if (world.weapon) ctx.fillText(WSHORT[world.weapon] + ' ' + count(world.weapon), ax + 40, cy + 70 * k2);
    if (plane.muzzle) ctx.fillText('GUN ' + (world.infAmmo ? '∞' : jet.ammo), ax + 40, cy + 88 * k2);
    drawWeaponSymbology(proj, projD, cx, cy, R0, G);
    if (HB) ctx.restore();
  } else {
    // ---- chase view symbology ----
    if (bore) {
      const gp = gunPipper(800); const p = gp ? proj(gp) : null;
      const c = p || bore;
      ctx.beginPath(); ctx.arc(c[0], c[1], 14, 0, 7); ctx.moveTo(c[0] - 22, c[1]); ctx.lineTo(c[0] - 14, c[1]); ctx.moveTo(c[0] + 14, c[1]); ctx.lineTo(c[0] + 22, c[1]); ctx.moveTo(c[0], c[1] - 22); ctx.lineTo(c[0], c[1] - 14); ctx.stroke();
      ctx.beginPath(); ctx.arc(c[0], c[1], 1.5, 0, 7); ctx.fill();
    }
    if (fpm) { ctx.beginPath(); ctx.arc(fpm[0], fpm[1], 6, 0, 7); ctx.moveTo(fpm[0] - 6, fpm[1]); ctx.lineTo(fpm[0] - 14, fpm[1]); ctx.moveTo(fpm[0] + 6, fpm[1]); ctx.lineTo(fpm[0] + 14, fpm[1]); ctx.moveTo(fpm[0], fpm[1] - 6); ctx.lineTo(fpm[0], fpm[1] - 11); ctx.stroke(); }
    drawWeaponSymbology(proj, projD, w / 2, h / 2, Math.min(w, h) * 0.36, G);
    // instrument panel
    ctx.shadowBlur = 0;
    const px = 18, py = h - 196;
    ctx.fillStyle = 'rgba(8,14,20,0.55)'; roundRect(px - 8, py - 12, 236, 188, 8); ctx.fill();
    ctx.fillStyle = '#e8f1ec'; ctx.textAlign = 'left';
    const row = (lab, val, y, col) => { ctx.font = '500 13px "Barlow Condensed", sans-serif'; ctx.fillStyle = 'rgba(200,215,210,0.8)'; ctx.fillText(lab, px, py + y); ctx.font = '700 17px "Barlow Condensed", sans-serif'; ctx.fillStyle = col || '#f1f7f3'; ctx.textAlign = 'right'; ctx.fillText(val, px + 218, py + y); ctx.textAlign = 'left'; };
    row('Airspeed (IAS)', fmtSpd(eas) + ' ' + uSpd(), 0);
    row('True / Mach', jet.V > 1500 ? (jet.V / 1000).toFixed(2) + ' km/s · M' + jet.mach.toFixed(1) : fmtSpd(jet.V) + ' · M' + jet.mach.toFixed(2), 20);
    let nbb = null, nbd = 1e30; if (jet.orb) for (const b of BODIES) { const d = len(sub(jet.pos, b.W)) - b.R; if (d < nbd) { nbd = d; nbb = b; } }
    if (nbb && nbd < jet.alt) { const dmc = nbd + nbb.R, hm = nbd, GM_MOON = nbb.GM; row(nbb.name + ' alt · gravity', (hm > 2e4 ? (hm / 1000).toFixed(hm > 1e6 ? 0 : 1) + ' km' : Math.round(hm).toLocaleString() + ' m') + ' · ' + (GM_MOON / (dmc * dmc) / 9.81).toFixed(2) + ' g', 40); }
    else if (jet.alt > 20000) row('Altitude · gravity', (jet.alt / 1000).toFixed(jet.alt > 1e6 ? 0 : 1) + ' km · ' + ((jet.g != null ? jet.g : 9.81) / 9.81).toFixed(2) + ' g', 40);
    else row('Altitude · Radar', fmtAlt(jet.alt) + ' · R' + fmtAlt(Math.max(0, jet.alt - FM.ground(jet.pos[0], jet.pos[2]) - 1.9)) + ' ' + uAlt(), 40);
    row('G-load / AoA', jet.nz.toFixed(1) + ' G · ' + (jet.alpha * R2D).toFixed(0) + '°', 60, jet.nz > 9 || jet.nz < -3 ? '#ff6a55' : null);
    if (jet.d.vertical || jet.d.spacecar) row(jet.d.vertical ? 'Engines · Stage' : 'Thrusters', Math.round(clamp(jet.throttle, 0, 1) * 100) + '%' + (jet.d.vertical ? ' · ' + (jet.d.starship === 1 ? 'Super Heavy' : 'Ship') : '') + (jet.onPad ? ' · CLAMPED' : ''), 80, jet.onPad ? '#ffd27a' : null);
    else if (jet.d.heli) row('Collective · Rotor', Math.round(clamp(jet.throttle, 0, 1) * 100) + '% · ' + Math.round((jet.rotor ?? 1) * 100) + '%', 80, (jet.rotor ?? 1) < 0.9 ? '#ff6a55' : null);
    else row('Throttle', (jet.throttle > 1.0 ? (jet.ab > 0.02 ? 'AB ' + Math.round(jet.ab * 100) + '%' : 'AB lighting…') : Math.round(jet.throttle * 100) + '%'), 80, jet.ab > 0.05 ? '#ffb04a' : null);
    if (jet.d.vertical) row('Propellant', world.infFuel ? '∞' : (jet.prop / 1000).toFixed(0) + ' t' + (jet.d.carry ? ' (+' + (jet.prop2 / 1000).toFixed(0) + ' t ship)' : ''), 100, jet.prop < jet.d.prop0 * 0.08 && !world.infFuel ? '#ff6a55' : null);
    else row('Fuel', (world.infFuel || jet.d.noFuel ? '∞' : Math.round(jet.fuel) + ' kg'), 100, jet.fuel < Math.min(1200, jet.d.fuelMax * 0.2) && !world.infFuel && !jet.d.noFuel ? '#ff6a55' : null);
    if (jet.d.vertical || jet.d.spacecar) { const oi = !jet.orb && jet.alt > 20000 ? orbitInfo(jet) : null; row(oi ? 'Apoapsis · Periapsis' : 'Vertical speed', oi ? (oi.esc ? 'ESCAPE' : Math.round(oi.ap / 1000) + ' · ' + Math.round(oi.pe / 1000) + ' km') : (jet.vel[1] >= 0 ? '+' : '') + jet.vel[1].toFixed(1) + ' m/s', 120, oi && oi.pe > 150000 ? '#6dff9a' : null); }
    else if (jet.d.heli) row('Vertical speed', (jet.vel[1] >= 0 ? '+' : '') + jet.vel[1].toFixed(1) + ' m/s', 120, jet.vel[1] < -4 && jet.alt - FM.ground(jet.pos[0], jet.pos[2]) < 60 ? '#ff6a55' : null);
    else row('Gear · Flaps', (jet.gear > 0.99 ? 'DOWN' : jet.gear < 0.01 ? 'UP' : 'TRANSIT') + ' · ' + ['UP', 'T/O', 'LDG'][Math.round(jet.flaps * 2)], 120, jet.gear > 0.01 && jet.gear < 0.99 ? '#ffb04a' : null);
    row('Brakes', (jet.airbrake > 0.5 ? 'SPEEDBRAKE ' : '') + (inp.brake ? 'WHEEL' : (jet.airbrake > 0.5 ? '' : 'off')), 140);
    row('Flight control', ({ normal: 'NORMAL', post: 'POST-STALL', direct: 'DIRECT' })[jet.mode], 160, jet.mode !== 'normal' ? '#ffb04a' : null);
    drawDamagePanel(px, py - 112);
    // weapons panel
    const nW = Math.max(1, jet.d.weapons.length) + 1, extra = Math.max(0, nW - 3) * 20;
    const wx = w - 262, wy = h - 136 - extra;
    ctx.fillStyle = 'rgba(8,14,20,0.55)'; roundRect(wx - 8, wy - 12, 252, 128 + extra, 8); ctx.fill();
    ctx.textAlign = 'left';
    const wrow = (lab, val, y, sel, col) => { ctx.font = (sel ? '700 ' : '500 ') + '15px "Barlow Condensed", sans-serif'; ctx.fillStyle = sel ? '#ffffff' : 'rgba(200,215,210,0.75)'; ctx.fillText((sel ? '▸ ' : '  ') + lab, wx, wy + y); ctx.textAlign = 'right'; ctx.fillStyle = col || ctx.fillStyle; ctx.fillText(val, wx + 234, wy + y); ctx.textAlign = 'left'; };
    jet.d.weapons.forEach((wk, i) => wrow('[' + (i + 1) + '] ' + WSHORT[wk], world.infAmmo ? '∞' : count(wk) + ' / ' + jet.d.loadout[wk], i * 20, world.weapon === wk));
    if (!jet.d.weapons.length) wrow('No weapons', '', 0, false);
    const yb = Math.max(1, jet.d.weapons.length) * 20;
    if (plane.muzzle) wrow(plane.gunName || 'M61A2 20mm', world.infAmmo ? '∞' : String(jet.ammo), yb, false); else wrow('Space — release', '', yb, false);
    const st = weaponStatus();
    wrow('Status', st.t, yb + 24, true, st.c);
    wrow('Kills', String(world.kills), yb + 48, false);
  }
  ctx.shadowBlur = 0;
  // mouse stick indicator
  if (S.mouseStick && (document.pointerLockElement === canvas || absMouse)) {
    const cx = w / 2, cy = h / 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.arc(cx, cy, 60, 0, 7); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.beginPath(); ctx.arc(cx + mstick[0] * 60, cy + mstick[1] * 60, 3.5, 0, 7); ctx.fill();
  }
  // warnings
  const warns = warnings();
  ctx.textAlign = 'center'; ctx.font = '700 26px "Barlow Condensed", sans-serif';
  warns.forEach((wn, i) => { if (wn.blink && Math.floor(time * 4) % 2) return; ctx.fillStyle = wn.c; ctx.fillText(wn.t, w / 2, h * 0.22 + i * 30); });
  drawILS(w, h, cock); drawRadio(w, h); drawLandingCard(w, h); drawMissionHUD(proj, w, h); drawDockHUD(w, h); { const K = STORM.k * STORM.zone; if (K > 0.15) { ctx.save(); ctx.fillStyle = '#ffb04a'; ctx.font = '700 18px "Barlow Condensed", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('DUST STORM · visibility ' + Math.round(90 + 1400 * (1 - K)) + ' m', w / 2, h * 0.2); ctx.restore(); } }
  // messages
  ctx.font = '600 16px "Barlow Condensed", sans-serif';
  msgs.forEach((m, i) => { ctx.fillStyle = m.c; ctx.globalAlpha = clamp(m.a, 0, 1); ctx.fillText(m.t, w / 2, 40 + i * 21); });
  ctx.globalAlpha = 1;
  if (jet.crashed) {
    const by = h * 0.2;
    ctx.fillStyle = 'rgba(0,0,0,0.42)'; ctx.fillRect(0, by - 46, w, 82);
    ctx.fillStyle = '#ff6a55'; ctx.font = '700 32px "Barlow Condensed", sans-serif'; ctx.fillText(jet.crashReason || 'Crashed', w / 2, by - 6);
    ctx.fillStyle = '#fff'; ctx.font = '500 17px "Barlow Condensed", sans-serif'; ctx.fillText('Press R to respawn · Esc for menu · V to change camera', w / 2, by + 22);
  }
  if (helpOn) drawHelp(w, h);
  else { ctx.font = '500 13px "Barlow Condensed", sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.textAlign = 'right'; ctx.fillText('H — controls · V — cameras · Esc — menu', w - 16, 18); }
}
function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
const count = t => (jet.loadout[t] || []).reduce((a, b) => a + b, 0);
let ipCache = null, ipFrame = -1;
function impactPred() { if (ipFrame !== frameNo) { ipFrame = frameNo; ipCache = FM.BOMBS[world.weapon] ? FM.predictImpact(jet.pos, jet.vel, world.weapon) : null; } return ipCache; }
function weaponStatus() {
  if (FM.BOMBS[world.weapon]) { const ip = impactPred(); return ip ? { t: 'IMPACT ' + ip.t.toFixed(0) + ' s', c: '#6dff9a' } : { t: 'NO SOLUTION', c: '#ffb04a' }; }
  if (world.weapon === 'aim120') {
    if (!world.lock) return { t: 'MADDOG · T to lock', c: '#ffb04a' };
    const R_ = len(sub(world.lock.pos, jet.pos)), dl = world.dlz('aim120', world.lock);
    if (!world.inRadarCone(world.lock)) return { t: 'OUTSIDE RADAR', c: '#ffb04a' };
    return R_ < dl ? { t: 'SHOOT · ' + (R_ / 1000).toFixed(1) + ' km', c: '#6dff9a' } : { t: 'RANGE ' + (R_ / 1000).toFixed(0) + '/' + (dl / 1000).toFixed(0) + ' km', c: '#ffb04a' };
  }
  if (world.irTarget) { const R_ = len(sub(world.irTarget.pos, jet.pos)); return { t: 'TONE · ' + (R_ / 1000).toFixed(1) + ' km', c: '#6dff9a' }; }
  return { t: 'NO TONE · maddog', c: '#ffb04a' };
}
function gunPipper(range) {
  const f = qrot(jet.q, [0, 0, -1]);
  const t = range / 980;
  const v = add(jet.vel, scl(f, 1050));
  return add(add(jet.worldPoint(FM.F22.gun), scl(v, t * 0.93)), [0, -4.9 * t * t, 0]);
}
function drawWeaponSymbology(proj, projD, cx, cy, R0, G) {
  ctx.strokeStyle = G; ctx.fillStyle = G;
  if (FM.BOMBS[world.weapon]) {
    const ip = impactPred();
    if (ip) { const p = proj(ip.p); if (p) { ctx.beginPath(); ctx.arc(p[0], p[1], 16, 0, 7); ctx.moveTo(p[0] - 26, p[1]); ctx.lineTo(p[0] - 16, p[1]); ctx.moveTo(p[0] + 16, p[1]); ctx.lineTo(p[0] + 26, p[1]); ctx.stroke(); ctx.beginPath(); ctx.arc(p[0], p[1], 2, 0, 7); ctx.fill(); ctx.textAlign = 'left'; ctx.font = '600 13px "Barlow Condensed", sans-serif'; ctx.fillText('CCIP ' + ip.t.toFixed(0) + 's', p[0] + 22, p[1] + 16);
      const fp = len(jet.vel) > 20 ? projD(norm(jet.vel)) : null; if (fp) { ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(fp[0], fp[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); ctx.setLineDash([]); } } }
    return;
  }
  if (world.weapon === 'aim9') {
    const t = world.irTarget;
    const p = t ? proj(t.pos) : [cx, cy];
    if (p) { ctx.beginPath(); ctx.arc(p[0], p[1], t ? 20 : 26, 0, 7); ctx.stroke(); }
  } else if (world.lock) {
    const R_ = len(sub(world.lock.pos, jet.pos)), dl = world.dlz('aim120', world.lock);
    ctx.beginPath(); ctx.arc(cx, cy, R0 * 0.42, 0, 7); ctx.stroke();
    const p = proj(world.lock.pos);
    if (R_ < dl && world.inRadarCone(world.lock)) { ctx.textAlign = 'center'; ctx.font = '700 20px "Barlow Condensed", sans-serif'; ctx.fillText('SHOOT', cx, cy + R0 * 0.55); }
  }
  // gun lead pipper when locked & close
  if (world.lock && len(sub(world.lock.pos, jet.pos)) < 1800) {
    const R_ = len(sub(world.lock.pos, jet.pos));
    const gp = gunPipper(R_), p = proj(gp);
    const tp = proj(add(world.lock.pos, scl(world.lock.vel, R_ / 980)));
    if (p) { ctx.beginPath(); ctx.arc(p[0], p[1], 18, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.arc(p[0], p[1], 2, 0, 7); ctx.fill(); }
    if (tp) { ctx.beginPath(); ctx.arc(tp[0], tp[1], 4, 0, 7); ctx.stroke(); }
  }
}
function warnings() {
  const w = [];
  if (jet.crashed) return w;
  const vs = jet.vel[1], alt = jet.alt;
  if (!jet.onGround && jet.gear < 0.5) { let pu = false; for (const t of [1.5, 3, 4.5, 6]) { const p = add(jet.pos, scl(jet.vel, t)); if (p[1] < FM.ground(p[0], p[2]) + 40) { pu = true; break; } } if (pu) w.push({ t: 'PULL UP', c: '#ff5a48', blink: true }); }
  if (jet.stall && !jet.onGround) w.push({ t: 'STALL', c: '#ff5a48', blink: true });
  if (jet.nz > 9.2) w.push({ t: 'OVER-G', c: '#ff5a48', blink: true });
  if (jet.gear > 0.02 && jet.V > jet.d.gearSpeed && !jet.gearBroken) w.push({ t: 'GEAR OVERSPEED', c: '#ffb04a', blink: true });
  if (jet.gearBroken) w.push({ t: 'GEAR DAMAGED', c: '#ff5a48' });
  { let mr = 1e9; for (const m of world.missiles) if (m.alive && m.target === jet) mr = Math.min(mr, len(sub(m.pos, jet.pos))); if (mr < 25000) w.push({ t: 'MISSILE ' + (mr / 1000).toFixed(1) + ' km — Q FLARES', c: '#ff5a48', blink: true }); }
  if (jet.gear < 0.5 && alt < 250 && jet.V < 110 && vs < -2) w.push({ t: 'GEAR', c: '#ffb04a', blink: true });
  if (!world.infFuel && !jet.d.noFuel && jet.fuel < Math.min(1200, jet.d.fuelMax * 0.15)) w.push({ t: jet.fuel <= 0 ? 'FLAMEOUT — NO FUEL' : 'BINGO FUEL', c: '#ffb04a' });
  if ((jet.heat || 0) > 0.35) w.push({ t: 'RE-ENTRY HEATING', c: '#ffb04a', blink: jet.heat > 0.9 });
  if (autoNav) w.push({ t: 'AUTOPILOT → ' + DNAME[autoNav.to].toUpperCase() + ' · ' + (len(jet.vel) > 3e5 ? Math.round(len(jet.vel) / 3e5 * 100) / 100 + '× light speed' : Math.round(len(jet.vel) / 1000).toLocaleString() + ' km/s') + ' · P next · Shift+P stop', c: '#9fd4ff' });
  if (superBoost && jet.alt <= 100000) w.push({ t: 'SUPER BOOST · ' + (jet.V > 10000 ? Math.round(jet.V / 1000) + ' km/s' : 'Mach ' + jet.mach.toFixed(1)), c: '#ffb04a' });
  if (jet.alt > 80000 && !jet.orb && !STA.docked) { const oi = orbitInfo(jet); if (oi) w.push({ t: oi.esc ? 'ESCAPE TRAJECTORY' : (oi.pe > 100000 ? 'STABLE ORBIT' : 'SUBORBITAL') + ' · Ap ' + Math.round(oi.ap / 1000).toLocaleString() + ' km · Pe ' + Math.round(oi.pe / 1000).toLocaleString() + ' km', c: oi.pe > 100000 ? '#9fe0a0' : '#d8d2c4' }); }
  if (onBody) w.push({ t: 'ON ' + (onBody.name === 'Moon' ? 'THE MOON' : onBody.name.toUpperCase()) + ' · ' + (onBody.GM / (onBody.R * onBody.R) / 9.81).toFixed(2) + ' g · full throttle to lift off', c: '#e6dfcf' });
  if (STA.docked) w.push({ t: 'DOCKED AT THE SPACE STATION · U to undock', c: '#9fe0a0' });
  if (jet.alt > 100000) w.push({ t: spaceBoost > 0.02 ? (superBoost ? 'SUPER BOOST · ' : 'SPACE BOOST · ') + (len(jet.vel) > 10000 ? Math.round(len(jet.vel) / 1000).toLocaleString() + ' km/s' : Math.round(len(jet.vel) * 3.6).toLocaleString() + ' km/h') : (jet.d.hyper || jet.d.rocket ? 'SPACE · P autopilot (Moon, planets, station) · X boost · B super boost · N brake' : 'SPACE · P autopilot · RCS attitude control'), c: '#9fd4ff' });
  return w;
}
/* ---------------- the one list of controls: the in-game help (H) and the menu both draw from this ---------------- */
const CONTROLS = [
  ['Flight', ''],
  ['W / S  (↑ / ↓)', 'Nose down / nose up'], ['A / D  (← / →)', 'Roll left / right'], ['Q / E', 'Rudder and nose-wheel steering'],
  ['Shift / Z', 'Throttle up / down — hold Shift at 100% to light the afterburner'], ['9 / 0', 'Full afterburner / idle'],
  ['Mouse', 'Virtual stick (click to capture it) · M switches mouse stick on/off'], ['Backspace', 'Centre the mouse stick'],
  ['G · F · B', 'Gear · flaps (up / take-off / landing) · speed brake'], ['N (hold)', 'Wheel brakes'],
  ['L', 'Flight-control mode (normal / post-stall / direct)'], ['X · I', 'Automatic engine start-up · cockpit cursor for clicking switches (F-22 / F-35 ground starts are cold and dark)'],
  ['U  (press twice)', 'EJECT — canopy off, seat rocket, parachute'],
  ['Weapons', ''],
  ['Left mouse · Left Ctrl', 'Gun'], ['Space', 'Fire missile'], ['1 / 2 / 3 · Tab', 'Select weapon'], ['T', 'Radar lock (cycles targets)'], ['J', 'Flares'],
  ['Radio', ''],
  ['Y', 'Call the tower (request landing)'], ['5 · 6 · 7 · 8', 'Wingmen: attack my target · cover me · form up · engage at will'],
  ['View', ''],
  ['V / Shift+V', 'Next / previous camera (chase, cockpit, wings, tail, belly, nose, fly-by)'], ['Right mouse drag · C + mouse', 'Look around'], ['Mouse wheel', 'Zoom'],
  ['H · Esc · R', 'This help · menu · respawn after a crash or ejection'],
  ['Parachute', ''],
  ['Space', 'Open the parachute (in free fall it also opens itself at 1,000 m)'], ['A / D · W', 'Steer left / right · drive forward'], ['V · right mouse drag', 'Helmet / outside view · look around (look up at the canopy)'], ['R', 'Respawn'],
  ['Rifle (operator on foot)', ''],
  ['1 · Left mouse · Right mouse', 'Draw / holster the AR-15 · fire · aim down the sights'], ['R · F · B', 'Reload (tactical or empty) · semi / auto · flip the G33 magnifier (3×)'], ['X · Q / E · I', 'High ready · lean left / right · inspect'], ['WASD · mouse · Shift', 'Move · turn · sprint (low ready)'], ['Middle mouse (hold)', 'Free look: turn your head, body and rifle stay put'], ['8 · 9', 'Helmet cam (side of the helmet) · weapon cam (on the rail) — press again for your eyes'],
  ['On foot', ''],
  ['K', 'Climb out / board again (when stopped)'], ['WASD · mouse (click to capture)', 'Walk · turn · strafe'], ['Middle mouse (hold)', 'Free look (first person) · 360° view around him (third person)'], ['Space · Shift', 'Jump · run'], ['V · L', 'First / third person · helmet lights'],
  ['Gamepad', ''],
  ['Left stick · triggers', 'Fly · throttle (LB / RB rudder)'], ['A · X · B · Y', 'Missile · gun · gear · cockpit view'], ['Right stick · Start', 'Look around · menu'],
];
(function fillKeys() { const el = document.querySelector('#menu .keys'); if (!el) return; el.innerHTML = CONTROLS.map(([k, v]) => v ? '<b>' + k + '</b><span>' + v + '</span>' : '<b style="grid-column:1/-1;color:#9fd4ff;margin-top:6px">' + k + '</b>').join(''); })();
function drawHelp(w, h) {
  const L = CONTROLS;
  const lh = Math.min(21, (h - 60) / L.length), bw = 560, bh = L.length * lh + 30, x = w / 2 - bw / 2, y = h / 2 - bh / 2;
  ctx.fillStyle = 'rgba(8,14,20,0.82)'; roundRect(x, y, bw, bh, 10); ctx.fill();
  ctx.textAlign = 'left';
  L.forEach(([k, v], i) => {
    const yy = y + 24 + i * lh;
    if (!v) { ctx.font = '700 15px "Barlow Condensed", sans-serif'; ctx.fillStyle = '#9fd4ff'; ctx.fillText(k.toUpperCase(), x + 20, yy); return; }
    ctx.font = '700 15px "Barlow Condensed", sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText(k, x + 20, yy);
    ctx.font = '500 15px "Barlow Condensed", sans-serif'; ctx.fillStyle = 'rgba(220,230,226,0.85)'; ctx.fillText(v, x + 210, yy);
  });
}

/* ---------------- events from world ---------------- */
const missileTrails = new Map();
function handleEvents() {
  for (const e of world.events) {
    missionEvent(e);
    if (e.type === 'kill' && e.drone && !e.drone.wreck) {
      const d = e.drone; d.wreck = true;
      if (d._ent) breakApart({ ent: d._ent, key: d.kind === 'b2' ? 'b2' : d.kind === 'f35' ? 'f35' : d.kind === 'f22' ? 'f22' : 'su35', t: d._t || [0, 0, 0], pos: d.pos.slice(), q: d.q.slice(), vel: d.vel.slice(), w: [0, 0, 0], hard: null, owner: 'drone' }, Math.random() < 0.5 ? ['front', 'rear', 'wingL', 'wingR'] : ['fus', Math.random() < 0.5 ? 'wingL' : 'wingR'], { kick: 16, fire: 12 });
    }
    if (e.type === 'launch') { const t = newTrail([0.93, 0.93, 0.92, 0.75], 0.45, 14, 2.2); missileTrails.set(e.missile, t); audio.burst(0.45, 2500, 300, 1.6); msg(e.missile.d.name + ' away — ' + (e.missile.type === 'aim120' ? 'Fox 3' : 'Fox 2'), '#9fd4ff'); }
    else if (e.type === 'nuke') nukeDetonate(e.pos);
    else if (e.type === 'boom') { if (TER && !e.air && TER.H(e.pos[0], e.pos[2]) < 0.5 && e.pos[1] < 3) splash(e.pos, e.size || 1); else explosion(e.pos, e.size || 1, e.air); if (e.bomb) { const d0 = len(sub(e.pos, camPos)); shake = Math.max(shake, clamp(3000 / (d0 + 300), 0, 2.5)); } const d = len(sub(e.pos, camPos)); audio.burst(clamp(1.2 / (1 + d / 1500), 0.02, 0.9), 900, 60, 2.5, Math.min(d / 340, 6)); }
    if (e.type === 'kill') { if (war && Math.random() < 0.7) setTimeout(() => radio(e.side === 'blue' ? 'WINGMAN' : 'AWACS', e.side === 'blue' ? 'Two is hit, I\'m going down! Ejecting!' : e.mine ? 'Good kill, good kill.' : 'Splash one.'), 600); if (e.side === 'blue') msg('Wingman down!', '#ff8a6a'); else if (!e.mine) msg('Wingman splashed a Su-35', '#7fd4ff'); else msg('Target destroyed', '#6dff9a'); }
    else if (e.type === 'aiLaunch') {
      if (e.target === jet) {
        msg('MISSILE LAUNCH — break and flare (J)!', '#ff5a48'); audio.click();
        if (world.drones.some(d => d.side === 'blue' && d.alive) && Math.random() < 0.8) {
          const r = sub(e.pos, jet.pos), right = qrot(jet.q, [1, 0, 0]), side = dot(r, right) > 0 ? 'right' : 'left', behind = dot(r, qrot(jet.q, [0, 0, -1])) < 0;
          radio('WINGMAN', 'Stratovant, missile launch, ' + (behind ? 'your six' : side + ' side') + ', break ' + side + '!');
        }
      } else if (e.side === 'blue' && Math.random() < 0.5) radio('WINGMAN', e.kind === 'aim9' ? 'Fox two.' : 'Fox three.');
    }
    else if (e.type === 'playerHit') { shake = Math.max(shake || 0, 1.2); msg(jet.hp > 0 ? 'HIT — hull ' + Math.max(0, Math.round(jet.hp * 10)) + '%' : 'HIT', '#ff5a48'); }
    else if (e.type === 'nolock') { msg(world.weapon === 'aim120' ? 'No radar lock — press T' : 'No IR tone — point the nose at a target', '#ffb04a'); }
    else if (e.type === 'empty') msg('Out of ' + MISSILES[world.weapon].name, '#ffb04a');
    else if (e.type === 'hit') { if (Math.random() < 0.3) spawn({ p: e.pos, s: 2, g: 6, life: 0.3, k: 1, c: [1, .7, .3, 1] }); }
    else if (e.type === 'impact') spawn({ p: e.pos, v: [0, 6, 0], s: 1.5, g: 4, life: 1.5, k: 0, c: [.75, .75, .75, .5] });
    else if (e.type === 'wingOff' || e.type === 'tailOff') {
      if (e.type === 'wingOff') { const src = playerSrc(); breakApart(src, [e.side === 'L' ? 'wingL' : 'wingR'], { kick: 8, fire: 0, smoke: 8 }); }
      audio.burst(1, 2500, 90, 1.4); shake = Math.max(shake || 0, 2); msg(e.why, '#ff5a48');
    }
    else if (e.type === 'gearBreak') { audio.burst(0.7, 1400, 100, 0.8); shake = Math.max(shake || 0, 1); msg(['Nose', 'Left main', 'Right main'][e.leg] + ' gear collapsed', '#ff8a6a'); }
    else if (e.type === 'crash') {
      if (TER && TER.H(jet.pos[0], jet.pos[2]) < 0 && jet.pos[1] < 5) { jet.crashReason = 'Crashed into the sea'; splash(jet.pos, 2); audio.burst(0.8, 600, 60, 2.5); }
      else playerBreakUp();
    }
    else if (e.type === 'drop') { msg(e.bomb.d.name + ' released', '#9fd4ff'); audio.burst(0.2, 600, 200, 0.6); }
    else if (e.type === 'maddog') msg('No lock — missile fired maddog, seeker will search ahead', '#ffb04a');
    else if (e.type === 'acquired') msg('Missile seeker acquired a target', '#6dff9a');
    else if (e.type === 'decoyed') msg('Missile decoyed by flares', '#ffb04a');
  }
  world.events.length = 0;
}
// per-frame trail feeding
const droneTrails = new Map(), flareTrails = new Map();
let vortexL = null, vortexR = null, lastVort = 0, prevGround = [false, false, false];
function feedTrails(dt) {
  for (const [m, t] of missileTrails) {
    if (!m.alive || !world.missiles.includes(m)) { t.dead = true; missileTrails.delete(m); continue; }
    if (m.motor) trailPush(t, sub(m.pos, scl(m.dir, m.d.len * 0.6)), 1);
    else if (t.pts.length) trailPush(t, sub(m.pos, scl(m.dir, m.d.len * 0.6)), 0.0);
  }
  for (const d of world.drones) {
    let t = droneTrails.get(d);
    if (!d.alive && d.dead < 12 && d.pos[1] > 1) { if (!t) { t = newTrail([0.14, 0.13, 0.12, 0.8], 1.2, 12, 1.5); droneTrails.set(d, t); } trailPush(t, d.pos, 1); }
    else if (t) { t.dead = true; droneTrails.delete(d); }
  }
  for (const f of world.flares) {
    let t = flareTrails.get(f); if (!t) { t = newTrail([0.9, 0.9, 0.9, 0.5], 0.4, 5, 2); flareTrails.set(f, t); }
    trailPush(t, f.pos, f.heat);
  }
  for (const [f, t] of flareTrails) if (!world.flares.includes(f)) { t.dead = true; flareTrails.delete(f); }
  // wingtip vortices & LERX vapor
  if (!jet.crashed) {
    const vap = clamp((jet.nz - 4.5) / 4, 0, 1) * smooth(120, 200, jet.V) * smooth(9000, 3000, jet.alt);
    if (vap > 0.02) {
      if (!vortexL || vortexL.dead) { vortexL = newTrail([1, 1, 1, 0.5], 0.12, 0.7, 1.0); vortexR = newTrail([1, 1, 1, 0.5], 0.12, 0.7, 1.0); }
      trailPush(vortexL, jet.worldPoint(plane.tips[0]), vap); trailPush(vortexR, jet.worldPoint(plane.tips[1]), vap);
    } else if (vortexL) { vortexL.dead = true; vortexR.dead = true; vortexL = vortexR = null; }
    const lerx = smooth(0.2, 0.45, jet.alpha) * smooth(80, 160, jet.V) * smooth(9000, 2000, jet.alt);
    if (lerx > 0.05 && Math.random() < 0.8) for (const sx of [-1, 1]) spawn({ p: jet.worldPoint([sx * (1.4 + Math.random() * 2.2), 1.15 + Math.random() * 0.3, -1 + Math.random() * 3.5]), v: scl(jet.vel, 0.92), s: 1 + Math.random(), g: 3, life: 0.25, k: 0, c: [1, 1, 1, 0.35 * lerx], drag: 0 });
    // tire smoke at touchdown
    for (let i = 0; i < 3; i++) {
      const g = jet.gearComp[i] > 0.01 && jet.onGround;
      if (g && !prevGround[i] && jet.V > 40) for (let k = 0; k < 6; k++) spawn({ p: jet.worldPoint(jet.d.gear[i].p), v: add(scl(jet.vel, 0.3), [(Math.random() - .5) * 4, 2, (Math.random() - .5) * 4]), s: 1.2, g: 3, life: 2.5, k: 0, c: [.9, .9, .9, .6], drag: 1.5 });
      prevGround[i] = g;
    }
    // afterburner heat haze / smoke at full throttle on ground
    if (jet.onGround && jet.ab > 0.3 && Math.random() < 0.3) spawn({ p: jet.worldPoint([0, 0, 9]), v: add(qrot(jet.q, [0, 0, 30]), [0, 2, 0]), s: 2, g: 5, life: 1.5, k: 0, c: [.85, .85, .85, .12], drag: 1 });
  }
}



/* ---------------- Earth: real coastlines (Natural Earth via amCharts geodata) ---------------- */
const SITES = { oregon: { lat: 45.50, lon: -123.88, name: 'Oregon coast airfield' }, zurich: { lat: 47.4580, lon: 8.5555, name: 'Zurich Airport (LSZH)' } };
const GEO0 = Object.assign({}, SITES[S.site] || SITES.oregon);   // the home airfield
const D2Rg = Math.PI / 180;
function geoBasis() {
  const f = GEO0.lat * D2Rg, l = GEO0.lon * D2Rg;
  const E = [-Math.sin(l), Math.cos(l), 0], N = [-Math.sin(f) * Math.cos(l), -Math.sin(f) * Math.sin(l), Math.cos(f)], U = [Math.cos(f) * Math.cos(l), Math.cos(f) * Math.sin(l), Math.sin(f)];
  return [E[0], E[1], E[2], U[0], U[1], U[2], -N[0], -N[1], -N[2]];   // columns: local x, y, z -> ECEF
}
let LAND = null, LANDHI = null;
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
function decodeEcharts(json) {
  const scale = json.UTF8Scale || 1024;
  const ring = (c, off) => { if (typeof c !== 'string') return c; const r = []; let px = off[0], py = off[1]; for (let i = 0; i < c.length; i += 2) { let x = c.charCodeAt(i) - 64, y = c.charCodeAt(i + 1) - 64; x = (x >> 1) ^ (-(x & 1)); y = (y >> 1) ^ (-(y & 1)); x += px; y += py; px = x; py = y; r.push([x / scale, y / scale]); } return r; };
  for (const f of json.features) {
    const g = f.geometry; if (!g) continue; const enc = g.encodeOffsets || [];
    if (g.type === 'Polygon') g.coordinates = g.coordinates.map((r, i) => ring(r, enc[i] || [0, 0]));
    else if (g.type === 'MultiPolygon') g.coordinates = g.coordinates.map((p, i) => p.map((r, j) => ring(r, (enc[i] || [])[j] || [0, 0])));
  }
  return json;
}
async function loadGeodata() {
  // 1) ECharts 4 world map (Natural-Earth based country outlines), loaded as a plain script with a stub registerMap
  const stub = !window.echarts; if (stub) window.echarts = { registerMap: (n, j) => { window.__echWorld = j; } };
  for (const u of ['https://cdn.jsdelivr.net/npm/echarts@4.9.0/map/js/world.js', 'https://unpkg.com/echarts@4.9.0/map/js/world.js']) {
    try { await Promise.race([loadScript(u), new Promise((_, r) => setTimeout(r, 12000))]); if (window.__echWorld) return decodeEcharts(window.__echWorld); } catch (e) { }
  }
  // 2) amCharts geodata as a second source
  for (const u of ['https://cdn.jsdelivr.net/npm/@amcharts/amcharts4-geodata@4.1.30/dist/script/worldLow.js']) {
    try { await Promise.race([loadScript(u), new Promise((_, r) => setTimeout(r, 9000))]); if (window.am4geodata_worldLow) return window.am4geodata_worldLow; } catch (e) { }
  }
  return window.__testGeo || null;
}
function drawLandMask(geo) {
  const W = 4096, H = 2048, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, W, H); c.fillStyle = '#fff';
  const ring = (pts) => {
    let prev = null, off = 0; const xs = [], ys = [];
    for (const [lon, lat] of pts) { let L = lon + off; if (prev != null) { if (L - prev > 180) { off -= 360; L -= 360; } else if (L - prev < -180) { off += 360; L += 360; } } prev = L; xs.push((L + 180) / 360 * W); ys.push((90 - lat) / 180 * H); }
    for (const dx of [-W, 0, W]) { c.moveTo(xs[0] + dx, ys[0]); for (let i = 1; i < xs.length; i++) c.lineTo(xs[i] + dx, ys[i]); c.closePath(); }
  };
  if (geo) {
    for (const ft of geo.features) {
      const g = ft.geometry; if (!g) continue;
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      for (const poly of polys) { c.beginPath(); for (const r of poly) ring(r); c.fill('evenodd'); }
    }
  } else {
    // fallback: no coastline data available — synthetic continents
    const im = c.getImageData(0, 0, W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = vnoiseP(x / 128, y / 128, 32) * 0.7 + vnoiseP(x / 32, y / 32, 128) * 0.3; const o = (y * W + x) * 4; const l = v > 0.55 ? 255 : 0; im.data[o] = im.data[o + 1] = im.data[o + 2] = l; im.data[o + 3] = 255; }
    c.putImageData(im, 0, 0);
  }
  // high-resolution regional mask around the home base (Pacific Northwest)
  const HB = { lat0: GEO0.lat - 4, lat1: GEO0.lat + 4, lon0: GEO0.lon - 6, lon1: GEO0.lon + 6 }, HW = 2048, HH = 2048;
  const hc = document.createElement('canvas'); hc.width = HW; hc.height = HH; const h2c = hc.getContext('2d');
  h2c.fillStyle = '#000'; h2c.fillRect(0, 0, HW, HH); h2c.fillStyle = '#fff';
  if (geo) for (const ft of geo.features) {
    const g = ft.geometry; if (!g) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const poly of polys) { h2c.beginPath(); for (const r of poly) { r.forEach(([lon, lat], i) => { const x = (lon - HB.lon0) / (HB.lon1 - HB.lon0) * HW, y = (HB.lat1 - lat) / (HB.lat1 - HB.lat0) * HH; if (i) h2c.lineTo(x, y); else h2c.moveTo(x, y); }); h2c.closePath(); } h2c.fill('evenodd'); }
  }
  if (geo) { const hd = h2c.getImageData(0, 0, HW, HH).data, hm = new Uint8Array(HW * HH); for (let i = 0; i < HW * HH; i++) hm[i] = hd[i * 4]; LANDHI = { data: hm, w: HW, h: HH, box: HB }; R.setLandHi(hc, [HB.lat0 * D2Rg, HB.lat1 * D2Rg, HB.lon0 * D2Rg, HB.lon1 * D2Rg]); }
  const d = c.getImageData(0, 0, W, H).data, m = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) m[i] = d[i * 4];
  LAND = { data: m, w: W, h: H };
  // coloured copy for the HUD mini map, and country outlines for "where am I"
  { const mc = document.createElement('canvas'); mc.width = 2048; mc.height = 1024; const x2 = mc.getContext('2d'); x2.drawImage(cv, 0, 0, 2048, 1024);
    const im = x2.getImageData(0, 0, 2048, 1024), p = im.data;
    for (let i = 0; i < p.length; i += 4) { const l = p[i] / 255; p[i] = 16 + l * 96; p[i + 1] = 38 + l * 92; p[i + 2] = 62 + l * 18; p[i + 3] = 235; }
    x2.putImageData(im, 0, 0); MINI.cv = mc; }
  // normalise every geometry to a list of polygons, each a list of rings of [lon, lat] (data sources nest differently)
  const isPt = p => Array.isArray(p) && typeof p[0] === 'number';
  const toPolys = c => { if (!Array.isArray(c) || !c.length) return []; if (isPt(c[0])) return [[c]]; if (isPt(c[0][0])) return [c]; return c.flatMap(toPolys); };
  if (geo) try {
    MINI.feats = geo.features.filter(f => f && f.geometry && f.geometry.coordinates).map(f => {
      const polys = toPolys(f.geometry.coordinates).filter(po => po[0] && po[0].length > 2); let b = [999, 999, -999, -999];
      for (const po of polys) for (const p of po[0]) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }
      return { name: (f.properties && (f.properties.name || f.properties.NAME)) || '', polys, b };
    }).filter(f => f.polys.length);
  } catch (e) { console.warn('country outlines unavailable', e); MINI.feats = null; }
  return cv;
}
const MINI = { cv: null, feats: null, where: '', whereT: -9 };
function inRing(r, lo, la) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > la) !== (yj > la) && lo < (xj - xi) * (la - yi) / (yj - yi) + xi) c = !c; } return c; }
function countryAt(latD, lonD) {
  if (!MINI.feats) return '';
  for (const f of MINI.feats) {
    if (latD < f.b[1] || latD > f.b[3] || lonD < f.b[0] || lonD > f.b[2]) continue;
    for (const po of f.polys) if (inRing(po[0], lonD, latD) && !po.slice(1).some(h => inRing(h, lonD, latD))) return f.name;
  }
  return '';
}
// the point on Earth directly below the player (degrees) and heading over the ground
function subPoint() {
  if (jet.orb) { const gq = m3geo(HOME_B, sub(jet.pos, EC)), r = len(gq); return { lat: Math.asin(gq[2] / r) / D2Rg, lon: Math.atan2(gq[1], gq[0]) / D2Rg, hdg: null }; }
  const [la, lo] = geoOf(jet.pos[0], jet.pos[2]), f = qrot(jet.q, [0, 0, -1]);
  return { lat: la / D2Rg, lon: ((lo / D2Rg + 540) % 360) - 180, hdg: Math.hypot(f[0], f[2]) > 0.05 ? Math.atan2(f[0], -f[2]) : null };
}
function drawMiniMap(ctx, w, h) {
  const bw = 250, bh = 125, x0 = w - bw - 16, y0 = Math.max(200, h - 335);
  ctx.save(); ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(8,14,20,0.62)'; ctx.fillRect(x0 - 6, y0 - 6, bw + 12, bh + 34);
  let nb = null, dMoon = 1e12; if (jet.orb) for (const b of BODIES) { const d = len(sub(jet.pos, b.W)) - b.R; if (d < dMoon) { dMoon = d; nb = b; } }
  const label = (t, c) => { ctx.fillStyle = c || 'rgba(225,235,230,0.95)'; ctx.font = '600 13px "Barlow Condensed", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(t, x0, y0 + bh + 14); };
  const fmtLL = (la, lo) => Math.abs(la).toFixed(1) + '°' + (la >= 0 ? 'N' : 'S') + ' ' + Math.abs(lo).toFixed(1) + '°' + (lo >= 0 ? 'E' : 'W');
  if (nb && dMoon < jet.alt) {
    // near the Moon: Earth–Moon diagram
    ctx.fillStyle = '#05080c'; ctx.fillRect(x0, y0, bw, bh);
    const eM = sub(nb.W, EC), D = len(eM), t = clamp(dot(sub(jet.pos, EC), eM) / (D * D), 0, 1.15);
    const ex = x0 + 24, mx = x0 + bw - 30, cy = y0 + bh / 2;
    ctx.fillStyle = '#3d7bd0'; ctx.beginPath(); ctx.arc(ex, cy, 12, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#bdb8ad'; ctx.beginPath(); ctx.arc(mx, cy, 5, 0, 6.283); ctx.fill();
    ctx.strokeStyle = 'rgba(200,200,200,0.25)'; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(ex + 14, cy); ctx.lineTo(mx - 7, cy); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#ffb04a'; ctx.beginPath(); ctx.arc(ex + (mx - ex) * t, cy - 12, 3.5, 0, 6.283); ctx.fill();
    label(onBody ? 'ON ' + nb.name.toUpperCase() : 'NEAR ' + (nb.name === 'Moon' ? 'THE MOON' : nb.name.toUpperCase()) + ' · ' + (dMoon > 1e5 ? Math.round(dMoon / 1000).toLocaleString() + ' km' : Math.round(dMoon).toLocaleString() + ' m') + ' up', '#e6dfcf');
    ctx.restore(); return;
  }
  const sp = subPoint();
  if (!MINI.cv) { ctx.restore(); return; }
  const regional = jet.alt < 250000;
  let lon0, lat0, sLon, sLat;
  if (regional) { sLat = 16; sLon = Math.min(360, sLat * 2 / Math.max(0.2, Math.cos(sp.lat * D2Rg))); lat0 = clamp(sp.lat + sLat / 2, -90 + sLat, 90); lon0 = sp.lon - sLon / 2; }
  else { sLat = 180; sLon = 360; lat0 = 90; lon0 = -180; }
  const CW = MINI.cv.width, CH = MINI.cv.height, sx = (lon0 + 180) / 360 * CW, sy = (90 - lat0) / 180 * CH, sw = sLon / 360 * CW, sh = sLat / 180 * CH;
  ctx.beginPath(); ctx.rect(x0, y0, bw, bh); ctx.clip();
  for (const dx of [-CW, 0, CW]) ctx.drawImage(MINI.cv, sx + dx, sy, sw, sh, x0, y0, bw, bh);
  // you are here
  const px = x0 + (((sp.lon - lon0) % 360 + 360) % 360) / sLon * bw, py = y0 + (lat0 - sp.lat) / sLat * bh;
  ctx.fillStyle = '#ffb04a'; ctx.strokeStyle = '#ffb04a'; ctx.lineWidth = 1.5;
  if (sp.hdg != null) { ctx.save(); ctx.translate(px, py); ctx.rotate(sp.hdg); ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5, 6); ctx.closePath(); ctx.fill(); ctx.restore(); }
  else { ctx.beginPath(); ctx.arc(px, py, 4, 0, 6.283); ctx.fill(); ctx.beginPath(); ctx.arc(px, py, 8 + 3 * Math.sin(time * 4), 0, 6.283); ctx.stroke(); }
  if (!regional) { ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x0, y0 + bh / 2); ctx.lineTo(x0 + bw, y0 + bh / 2); ctx.stroke(); }
  ctx.restore(); ctx.save();
  if (time - MINI.whereT > 1) { MINI.where = countryAt(sp.lat, sp.lon); MINI.whereT = time; }
  const ll = LAND ? LAND.data[Math.min(LAND.h - 1, Math.max(0, Math.floor((90 - sp.lat) / 180 * LAND.h))) * LAND.w + Math.floor(((sp.lon + 180) % 360 + 360) % 360 / 360 * LAND.w)] : 0;
  const over = MINI.where || (ll > 127 ? (Math.abs(sp.lat) > 62 ? 'ice' : 'land') : 'open ocean');
  label((jet.alt > 1.5e6 ? 'ABOVE ' : 'OVER ') + over.toUpperCase() + ' · ' + fmtLL(sp.lat, sp.lon));
  ctx.restore();
}
const GB = geoBasis();
function geoOf(x, z) { const lat = GEO0.lat * D2Rg - z / 6371000; return [lat, GEO0.lon * D2Rg + x / (6371000 * Math.cos(GEO0.lat * D2Rg))]; }
function landAtJS(x, z) {
  if (!LAND) return 1;
  const [lat, lon] = geoOf(x, z);
  if (LANDHI) { const B = LANDHI.box; const qx = (lon / D2Rg - B.lon0) / (B.lon1 - B.lon0) * LANDHI.w - 0.5, qy = (B.lat1 - lat / D2Rg) / (B.lat1 - B.lat0) * LANDHI.h - 0.5;
    if (qx > 0 && qy > 0 && qx < LANDHI.w - 1 && qy < LANDHI.h - 1) { const ix = Math.floor(qx), iy = Math.floor(qy), fx = qx - ix, fy = qy - iy, A = (i, j) => LANDHI.data[j * LANDHI.w + i] / 255; return lerp(lerp(A(ix, iy), A(ix + 1, iy), fx), lerp(A(ix, iy + 1), A(ix + 1, iy + 1), fx), fy); } }
  const u = (lon / (2 * Math.PI) + 0.5) * LAND.w - 0.5, v = (0.5 - lat / Math.PI) * LAND.h - 0.5;
  const ix = Math.floor(u), iy = Math.floor(v), fx = u - ix, fy = v - iy;
  const at = (i, j) => LAND.data[clamp(j, 0, LAND.h - 1) * LAND.w + pmod(i, LAND.w)] / 255;
  return lerp(lerp(at(ix, iy), at(ix + 1, iy), fx), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), fx), fy);
}
function basisAt(lat, lon) {
  const E = [-Math.sin(lon), Math.cos(lon), 0], N = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)], U = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  return [E[0], E[1], E[2], U[0], U[1], U[2], -N[0], -N[1], -N[2]];
}
function finalHJS(h, x, z, hShift) {
  if (FLAT) { const t = clamp((x + 11400) / 400, 0, 1), s = t * t * (3 - 2 * t); return -40 + 42 * s; }
  if (REAL && Math.abs(x) < REAL.E2 / 2 && Math.abs(z) < REAL.E2 / 2) { const f = smooth(26500, 31500, Math.max(Math.abs(x), Math.abs(z))); return f > 0 ? lerp(h, realFarJS(x, z), f) : h; }
  if (!LAND) return h;
  const fx = pmod(x, TILE) / TILE;
  const wB = smooth(0.49, 0.53, fx) * (1 - smooth(0.96, 1, fx));
  const hL = hShift ? lerp(h, hShift, wB) : h;
  const land = landAtJS(x, z);
  const sea = -14 - 60 * clamp((0.5 - land) * 2, 0, 1);
  const hl = lerp(sea, Math.max(hL * clamp((land - 0.5) * 3, 0, 1), 1.5 + 3 * clamp((land - 0.5) * 2, 0, 1)), smooth(0.38, 0.62, land));
  const f = smooth(14000, 22000, Math.hypot(x, z));
  return lerp(h, hl, f);
}

/* ---------------- terrain & trees (CPU mirror of the GPU functions) ---------------- */
const TILE = 65536, HRES = 2048;
let TER = null, treeModel = null, aim9Model = null;
function hashu(x) { x ^= x >>> 16; x = Math.imul(x, 0x7feb352d); x ^= x >>> 15; x = Math.imul(x, 0x846ca68b | 0); x ^= x >>> 16; return x >>> 0; }
function h2(cx, cy) { const a = (Math.imul(cx, 1597334677) ^ Math.imul(cy, 3812015801 | 0)) >>> 0; return (hashu(a) & 0xffffff) / 16777216; }
const pmod = (a, n) => ((a % n) + n) % n;
function vnoiseP(x, y, per) {
  const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = h2(pmod(ix, per), pmod(iy, per)), b = h2(pmod(ix + 1, per), pmod(iy, per)), c = h2(pmod(ix, per), pmod(iy + 1, per)), d = h2(pmod(ix + 1, per), pmod(iy + 1, per));
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}
function forestMask(x, z) { const n = vnoiseP(x / 1024, z / 1024, TILE / 1024) * 0.65 + vnoiseP(x / 256, z / 256, TILE / 256) * 0.35; return smooth(0.40, 0.58, n); }
function airfieldClear(x, z) { const ax = Math.abs(pmod(x + TILE / 2, TILE) - TILE / 2), az = Math.abs(pmod(z + TILE / 2, TILE) - TILE / 2); return 1 - (1 - smooth(450, 800, ax)) * (1 - smooth(2200, 2700, az)); }
/* ---------------- real terrain: Terrarium elevation tiles (AWS Open Data / Mapzen) ---------------- */
const TERRA_URLS = location.hostname === 'localhost' ? ['/tiles/'] : ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/', 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/'];
let TERRA_URL = TERRA_URLS[0], TERRA_MODE = 'fetch';
let REAL = null;   // { L1, L2, N1, N2, E1, E2, lake }
const LAKES = [   // lake level (m) and centre-line [lat, lon], width (km) — Swiss plateau and nearby
  // Lake Zurich lower basin: real shoreline as a filled polygon (west shore north to south, then east shore back north)
  { lvl: 406, poly: [[47.3667, 8.5418], [47.3652, 8.5405], [47.3630, 8.5380], [47.3600, 8.5362], [47.3560, 8.5355], [47.3520, 8.5362], [47.3470, 8.5372], [47.3420, 8.5395], [47.3370, 8.5430],
    [47.3300, 8.5470], [47.3220, 8.5530], [47.3140, 8.5550], [47.3070, 8.5570], [47.2990, 8.5630], [47.2930, 8.5680], [47.2850, 8.5730], [47.2760, 8.5790], [47.2680, 8.5880], [47.2590, 8.5980],
    [47.2530, 8.6150], [47.2480, 8.6380], [47.2440, 8.6530], [47.2350, 8.6650], [47.2300, 8.6720], [47.2230, 8.6900], [47.2150, 8.7020], [47.2100, 8.7150], [47.2140, 8.7350], [47.2200, 8.7700], [47.2230, 8.7980], [47.2250, 8.8150],
    [47.2310, 8.8150], [47.2330, 8.7900], [47.2390, 8.7600], [47.2410, 8.7280], [47.2480, 8.7100], [47.2550, 8.6920], [47.2620, 8.6750], [47.2680, 8.6530], [47.2730, 8.6380], [47.2800, 8.6250], [47.2880, 8.6130],
    [47.2960, 8.6020], [47.3030, 8.5930], [47.3110, 8.5880], [47.3190, 8.5830], [47.3270, 8.5770], [47.3350, 8.5710], [47.3420, 8.5650], [47.3480, 8.5610], [47.3510, 8.5570], [47.3545, 8.5525], [47.3580, 8.5495],
    [47.3620, 8.5475], [47.3650, 8.5462], [47.3668, 8.5450]] },
  { lvl: 406, w: 1.6, pts: [[47.222, 8.830], [47.208, 8.880], [47.198, 8.940], [47.196, 8.975]] },
  { lvl: 419, w: 1.5, pts: [[47.123, 9.105], [47.122, 9.170], [47.125, 9.230], [47.130, 9.268]] },
  { lvl: 413, w: 2.8, pts: [[47.175, 8.480], [47.135, 8.495], [47.095, 8.495], [47.065, 8.500]] },
  { lvl: 434, w: 2.2, pts: [[47.052, 8.310], [47.025, 8.360], [47.000, 8.410], [46.990, 8.480], [46.975, 8.560], [46.965, 8.600], [46.935, 8.615], [46.905, 8.620]] },
  { lvl: 434, w: 1.4, pts: [[47.000, 8.410], [47.060, 8.420], [47.085, 8.450]] },
  { lvl: 435, w: 1.4, pts: [[47.372, 8.680], [47.350, 8.695], [47.330, 8.715]] },
  { lvl: 402, w: 0.06, pts: [[47.3667, 8.5434], [47.3690, 8.5428], [47.3712, 8.5424], [47.3735, 8.5428], [47.3762, 8.5437], [47.3788, 8.5428], [47.3810, 8.5408], [47.3825, 8.5380], [47.3850, 8.5330], [47.3880, 8.5270], [47.3915, 8.5210], [47.3945, 8.5120], [47.3975, 8.5020], [47.4005, 8.4930], [47.4040, 8.4840], [47.4080, 8.4740]] },
  { lvl: 405, w: 0.05, pts: [[47.3820, 8.5395], [47.3785, 8.5345], [47.3740, 8.5300], [47.3690, 8.5260], [47.3640, 8.5240], [47.3580, 8.5225], [47.3510, 8.5195], [47.3430, 8.5160], [47.3350, 8.5130]] },
  { lvl: 360, w: 0.06, pts: [[47.4080, 8.4740], [47.4130, 8.4620], [47.4190, 8.4500], [47.4260, 8.4380]] },
  { lvl: 410, w: 0.03, pts: [[47.4655, 8.6100], [47.4600, 8.5900], [47.4560, 8.5750], [47.4520, 8.5650], [47.4480, 8.5600]] },
  { lvl: 537, w: 1.0, pts: [[47.360, 8.775], [47.345, 8.785]] },
  { lvl: 395, w: 9.0, pts: [[47.700, 9.170], [47.640, 9.330], [47.590, 9.450], [47.540, 9.580], [47.505, 9.690]] },
  { lvl: 395, w: 3.0, pts: [[47.780, 9.040], [47.735, 9.110], [47.695, 9.175]] },
  { lvl: 429, w: 3.5, pts: [[46.950, 7.060], [46.900, 6.950], [46.840, 6.830], [46.790, 6.700]] },
  { lvl: 372, w: 9.0, pts: [[46.230, 6.200], [46.330, 6.300], [46.440, 6.420], [46.480, 6.600], [46.440, 6.800], [46.390, 6.900]] },
  { lvl: 558, w: 2.5, pts: [[46.740, 7.640], [46.700, 7.720], [46.690, 7.800]] },
  { lvl: 193, w: 2.5, pts: [[45.800, 9.080], [45.900, 9.200], [46.000, 9.250], [46.150, 9.300]] },
  { lvl: 193, w: 4.0, pts: [[46.000, 8.650], [45.900, 8.600], [45.750, 8.580]] },
];
// Zurich Airport (LSZH) layout in local metres (x east, z south), traced from the official airport map
const LSZH = {
  rwy: [[[-1478, -2017], [103, 1324]], [[-1583, -2897], [650, -469]], [[-1338, -143], [1123, 102]]].map(([a, b]) => { const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], v = [a[0] - b[0], a[1] - b[1]], L = Math.hypot(v[0], v[1]); return { c, u: [v[0] / L, v[1] / L], L: L / 2, ends: [a, b] }; }),
  apr: [[194, 476, 359, 294], [-34, -338, 391, 163], [568, 1471, 245, 440], [700, 620, 140, 120]],
  bld: [[243, 434, 424, 26, 18, -0.115], [292, 737, 330, 26, 16, -0.1], [-34, -397, 490, 30, 20, -0.133], [487, 574, 90, 150, 26, 0], [976, 379, 780, 60, 15, 0.12], [618, 737, 120, 120, 20, 0], [700, 1300, 160, 90, 22, 0.3], [430, 1650, 200, 110, 24, 0.3]],
};
function airDist(x, z) {   // distance to the paved airport (Zurich site)
  let d = 1e9;
  for (const r of LSZH.rwy) { const px = x - r.c[0], pz = z - r.c[1], al = px * r.u[0] + pz * r.u[1], ac = px * r.u[1] - pz * r.u[0]; d = Math.min(d, Math.hypot(Math.max(0, Math.abs(ac) - 230), Math.max(0, Math.abs(al) - r.L - 250))); }
  for (const a of LSZH.apr) d = Math.min(d, Math.hypot(Math.max(0, Math.abs(x - a[0]) - a[2]), Math.max(0, Math.abs(z - a[1]) - a[3])));
  return d;
}
const IS_ZRH = () => (S.site || 'oregon') === 'zurich';
if (IS_ZRH()) R.air = { rwy: new Float32Array(LSZH.rwy.flatMap(r => [r.c[0], r.c[1], Math.atan2(r.u[0], r.u[1]), r.L])), apr: new Float32Array(LSZH.apr.flat()) };
async function fetchTile(z, x, y) {
  const n = 1 << z; x = ((x % n) + n) % n; if (y < 0 || y >= n) return null;
  const url = TERRA_URL + z + '/' + x + '/' + y + '.png';
  let bmp;
  if (TERRA_MODE === 'fetch') { const r = await fetch(url, { mode: 'cors' }); if (!r.ok) throw new Error('HTTP ' + r.status); bmp = await createImageBitmap(await r.blob()); }
  else bmp = await new Promise((ok, no) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => ok(im); im.onerror = () => no(new Error('image blocked')); im.src = url; });
  const c = document.createElement('canvas'); c.width = c.height = 256; const x2 = c.getContext('2d', { willReadFrequently: true }); x2.drawImage(bmp, 0, 0);
  const d = x2.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
  for (let i = 0; i < 65536; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  return h;
}
const mercPx = (latR, lonR, z) => { const n = 256 * (1 << z), s = Math.sin(latR); return [(lonR / D2Rg + 180) / 360 * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]; };
// sample a mosaic of Terrarium tiles onto a local metric grid (x east, z south, centred on the home base)
async function realGrid(z, N, ext, wrapTile, onTile) {
  const pts = []; for (const sx of [-0.5, 0, 0.5]) for (const sz of [-0.5, 0, 0.5]) { const [la, lo] = geoOf(sx * ext, sz * ext); pts.push(mercPx(la, lo, z)); }
  const tx0 = Math.floor(Math.min(...pts.map(p => p[0])) / 256) - 0, tx1 = Math.floor(Math.max(...pts.map(p => p[0])) / 256);
  const ty0 = Math.floor(Math.min(...pts.map(p => p[1])) / 256), ty1 = Math.floor(Math.max(...pts.map(p => p[1])) / 256);
  const tiles = new Map(), jobs = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) jobs.push([tx, ty]);
  let k = 0;
  await Promise.all(Array.from({ length: 10 }, async () => { while (k < jobs.length) { const [tx, ty] = jobs[k++]; tiles.set(tx + ',' + ty, await fetchTile(z, tx, ty)); onTile && onTile(); } }));
  const at = (px, py) => { const tx = Math.floor(px / 256), ty = Math.floor(py / 256), t = tiles.get(tx + ',' + ty); if (!t) return 0; return t[(py - ty * 256) * 256 + (px - tx * 256)]; };
  const grid = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let x = (i + 0.5) / N * ext, zz = (j + 0.5) / N * ext;
    if (wrapTile) { x = pmod(x + ext / 2, ext) - ext / 2; zz = pmod(zz + ext / 2, ext) - ext / 2; } else { x -= ext / 2; zz -= ext / 2; }
    const [la, lo] = geoOf(x, zz); const [px, py] = mercPx(la, lo, z);
    const ix = Math.floor(px - 0.5), iy = Math.floor(py - 0.5), fx = px - 0.5 - ix, fy = py - 0.5 - iy;
    grid[j * N + i] = lerp(lerp(at(ix, iy), at(ix + 1, iy), fx), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), fx), fy);
  }
  return grid;
}
function lakeCanvas(N, ext) {
  const c = document.createElement('canvas'); c.width = c.height = N; const x2 = c.getContext('2d', { willReadFrequently: true });
  x2.fillStyle = '#000'; x2.fillRect(0, 0, N, N); x2.lineCap = x2.lineJoin = 'round';
  const toPx = (la, lo) => { const x = (lo - GEO0.lon) * D2Rg * 6371000 * Math.cos(GEO0.lat * D2Rg), z = (GEO0.lat - la) * D2Rg * 6371000; return [(x / ext + 0.5) * N, (z / ext + 0.5) * N]; };
  for (const L of LAKES) if (L.poly) { x2.fillStyle = 'rgb(255,' + clamp(L.lvl - 300, 0, 255) + ',0)'; x2.beginPath(); L.poly.forEach((p, i) => { const q = toPx(p[0], p[1]); if (i) x2.lineTo(q[0], q[1]); else x2.moveTo(q[0], q[1]); }); x2.closePath(); x2.fill(); }
  for (const L of LAKES) if (L.pts) { x2.strokeStyle = 'rgb(255,' + clamp(L.lvl - 300, 0, 255) + ',0)'; x2.lineWidth = L.w * 1000 / ext * N; x2.beginPath(); L.pts.forEach((p, i) => { const q = toPx(p[0], p[1]); if (i) x2.lineTo(q[0], q[1]); else x2.moveTo(q[0], q[1]); }); x2.stroke(); }
  return { cv: c, data: x2.getImageData(0, 0, N, N).data };
}
async function probeTerrain() {   // find a way to reach the elevation tiles from this page
  const errs = [];
  for (const u of TERRA_URLS) for (const m of ['fetch', 'img']) {
    TERRA_URL = u; TERRA_MODE = m;
    try { await fetchTile(4, 8, 5); return true; } catch (e) { errs.push(m + ' ' + u.split('/')[2] + ': ' + e.message); }
  }
  throw new Error(errs.join(' | '));
}
// offline stand-in for Switzerland: Swiss plateau hills, the Jura, the Alps to the south, Black Forest to the north
function swissH(latD, lonD) {
  const hsh2 = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy); return lerp(lerp(hsh2(i, j), hsh2(i + 1, j), ux), lerp(hsh2(i, j + 1), hsh2(i + 1, j + 1), ux), uy); };
  const fbm = (x, y, o) => { let s = 0, a = 0.5; for (let k = 0; k < o; k++) { s += a * vn(x, y); x *= 2.03; y *= 2.03; a *= 0.5; } return s; };
  const rid = (x, y, o) => { let s = 0, a = 0.5, w = 1; for (let k = 0; k < o; k++) { let n = 1 - Math.abs(vn(x, y) * 2 - 1); n *= n; s += n * a * w; w = clamp(n * 1.8, 0, 1); x *= 2.1; y *= 2.1; a *= 0.5; } return s; };
  const X = lonD * 60, Y = latD * 85;   // ~1.3 km per unit
  let h = 410 + 260 * fbm(X * 0.35, Y * 0.35, 5) - 60;
  const alpsEdge = 47.03 + 0.08 * Math.sin((lonD - 8) * 2.2) + (lonD > 9 ? (lonD - 9) * 0.22 : 0);   // northern edge of the Prealps, Säntis bulge in the east
  const a = smooth(0, 0.45, alpsEdge - latD + 0.05);
  h += a * (700 + 2900 * rid(X * 0.28, Y * 0.28, 6) * smooth(0, 0.5, alpsEdge - latD + 0.1));
  const jura = Math.exp(-Math.pow((latD - (47.0 + (lonD - 6.6) * 0.38)) / 0.09, 2)) * smooth(8.35, 7.9, lonD) * smooth(6.0, 6.5, lonD);
  h += jura * (450 + 500 * rid(X * 0.5 + 3, Y * 0.5, 4));
  h += smooth(47.62, 47.85, latD) * smooth(9.1, 8.6, lonD) * (350 + 400 * fbm(X * 0.4 + 9, Y * 0.4, 4));
  return h;
}
function swissGrid(N, ext, wrapTile) {
  const grid = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let x = (i + 0.5) / N * ext, zz = (j + 0.5) / N * ext;
    if (wrapTile) { x = pmod(x + ext / 2, ext) - ext / 2; zz = pmod(zz + ext / 2, ext) - ext / 2; } else { x -= ext / 2; zz -= ext / 2; }
    const [la, lo] = geoOf(x, zz); grid[j * N + i] = swissH(la / D2Rg, lo / D2Rg);
  }
  return grid;
}
async function loadRealTerrain(status, offline) {
  const N1 = 1024, N2 = 1024, E1 = 262144, E2 = 1310720;
  let hm, L1, L2;
  if (offline) { status.textContent = 'Building Swiss terrain…'; await new Promise(r => setTimeout(r, 20)); hm = swissGrid(HRES, TILE, true); L1 = swissGrid(N1, E1, false); L2 = swissGrid(N2, E2, false); }
  else {
    if (location.hostname !== 'localhost') await probeTerrain();
    let got = 0; const tick = () => { got++; status.textContent = 'Downloading real terrain… ' + got + ' tiles'; };
    [hm, L1, L2] = await Promise.all([realGrid(11, HRES, TILE, true, tick), realGrid(9, N1, E1, false, tick), realGrid(6, N2, E2, false, tick)]);
  }
  const lake = lakeCanvas(N1, E1), lakeHi = lakeCanvas(2048, TILE);
  const lakeHiAt = (x, z) => { const u = Math.floor((x / TILE + 0.5) * 2048), v = Math.floor((z / TILE + 0.5) * 2048); if (u < 0 || v < 0 || u >= 2048 || v >= 2048) return 0; const o = (v * 2048 + u) * 4; return lakeHi.data[o] > 127 ? 300 + lakeHi.data[o + 1] : 0; };
  const lakeAt = (x, z) => { const u = Math.floor((x / E1 + 0.5) * N1), v = Math.floor((z / E1 + 0.5) * N1); if (u < 0 || v < 0 || u >= N1 || v >= N1) return 0; const o = (v * N1 + u) * 4; return lake.data[o] > 127 ? 300 + lake.data[o + 1] : 0; };
  // lakes become flat water surfaces; the airfield is levelled
  const e0 = TILE / HRES; let elev = [];
  for (let j = -20; j <= 20; j += 4) for (let i = -20; i <= 20; i += 4) elev.push(hm[pmod(j, HRES) * HRES + pmod(i, HRES)]);
  if (IS_ZRH()) elev = elev.map(() => 0).concat([]), elev = (() => { const a = []; for (const r of LSZH.rwy) for (let t = -1; t <= 1; t += 0.25) { const x = r.c[0] + r.u[0] * r.L * t, z = r.c[1] + r.u[1] * r.L * t; a.push(hm[pmod(Math.floor(z / e0), HRES) * HRES + pmod(Math.floor(x / e0), HRES)]); } return a; })();
  elev.sort((a, b) => a - b); const afH = Math.max(2, elev[elev.length >> 1]);
  for (let j = 0; j < HRES; j++) for (let i = 0; i < HRES; i++) {
    const x = pmod((i + 0.5) * e0 + TILE / 2, TILE) - TILE / 2, z = pmod((j + 0.5) * e0 + TILE / 2, TILE) - TILE / 2, k = j * HRES + i;
    const lv = lakeHiAt(x, z) || lakeAt(x, z); if (lv && (offline || hm[k] < lv + 25)) hm[k] = lv - 0.5;
    const dd = IS_ZRH() ? airDist(x, z) : Math.hypot(Math.max(0, Math.abs(x) - 450), Math.max(0, Math.abs(z) - 2300)), f = smooth(150, 1800, dd);
    hm[k] = lerp(afH, hm[k], f);
  }
  for (let j = 0; j < N1; j++) for (let i = 0; i < N1; i++) { const x = ((i + 0.5) / N1 - 0.5) * E1, z = ((j + 0.5) / N1 - 0.5) * E1, lv = lakeAt(x, z), k = j * N1 + i; if (lv && (offline || L1[k] < lv + 25)) L1[k] = lv - 0.5; }
  REAL = { L1, L2, N1, N2, E1, E2, lakeAt: (x, z) => lakeHiAt(x, z) || lakeAt(x, z), afH };
  R.setReal(hm, L1, L2, N1, N2, [E1, E2], lake.cv, lakeHi.cv);
}
const bilin = (A, N, u, v) => { const x = u * N - 0.5, y = v * N - 0.5, ix = clamp(Math.floor(x), 0, N - 2), iy = clamp(Math.floor(y), 0, N - 2), fx = clamp(x - ix, 0, 1), fy = clamp(y - iy, 0, 1); return lerp(lerp(A[iy * N + ix], A[iy * N + ix + 1], fx), lerp(A[(iy + 1) * N + ix], A[(iy + 1) * N + ix + 1], fx), fy); };
function realFarJS(x, z) {
  const u1 = x / REAL.E1 + 0.5, v1 = z / REAL.E1 + 0.5, u2 = x / REAL.E2 + 0.5, v2 = z / REAL.E2 + 0.5;
  const h2 = bilin(REAL.L2, REAL.N2, u2, v2), h1 = bilin(REAL.L1, REAL.N1, clamp(u1, 0, 1), clamp(v1, 0, 1));
  const k = smooth(0, 0.04, Math.min(u1, 1 - u1, v1, 1 - v1)); return lerp(h2, h1, k);
}
/* ---------------- cities: real locations, urban fabric in the terrain shader + instanced buildings ---------------- */
const CITIES = [
  ['Zürich', 47.3769, 8.5417, 6.5, .75], ['Winterthur', 47.4988, 8.7241, 3.2, .35], ['Kloten', 47.4515, 8.5849, 1.4, .15], ['Bülach', 47.5196, 8.5408, 1.3, .12], ['Dübendorf', 47.3972, 8.6187, 1.6, .15], ['Uster', 47.3486, 8.7179, 1.6, .15],
  ['Baden', 47.4733, 8.3064, 1.8, .2], ['Zug', 47.1662, 8.5155, 2.2, .3], ['Luzern', 47.0502, 8.3093, 3.2, .35], ['Basel', 47.5596, 7.5886, 5.5, .55], ['Bern', 46.948, 7.4474, 4.2, .4],
  ['St. Gallen', 47.4245, 9.3767, 3.0, .3], ['Schaffhausen', 47.6973, 8.6349, 2.0, .2], ['Konstanz', 47.6603, 9.1758, 2.6, .25], ['Rapperswil', 47.2266, 8.8184, 1.4, .15], ['Aarau', 47.3925, 8.0444, 1.8, .2],
  ['Olten', 47.3505, 7.9032, 1.6, .15], ['Wädenswil', 47.2303, 8.6716, 1.3, .12], ['Frauenfeld', 47.5536, 8.8987, 1.6, .15], ['Chur', 46.8508, 9.532, 2.0, .2],
  ['Geneva', 46.2044, 6.1432, 5.5, .55], ['Lausanne', 46.5197, 6.6323, 4.2, .4], ['Milan', 45.4642, 9.19, 10, .85], ['Munich', 48.1351, 11.582, 10, .8], ['Stuttgart', 48.7758, 9.1829, 7, .6],
  ['Strasbourg', 48.5734, 7.7521, 5, .5], ['Freiburg', 47.999, 7.8421, 4, .4], ['Lyon', 45.764, 4.8357, 8, .7], ['Turin', 45.0703, 7.6869, 8, .7], ['Innsbruck', 47.2692, 11.4041, 3.5, .35], ['Vienna', 48.2082, 16.3738, 10, .85],
  ['London', 51.5074, -0.1278, 20, 1], ['Paris', 48.8566, 2.3522, 15, 1], ['Berlin', 52.52, 13.405, 15, .9], ['Madrid', 40.4168, -3.7038, 12, .9], ['Rome', 41.9028, 12.4964, 11, .8], ['Amsterdam', 52.3676, 4.9041, 8, .7],
  ['Brussels', 50.8503, 4.3517, 7, .65], ['Hamburg', 53.5511, 9.9937, 10, .75], ['Barcelona', 41.3874, 2.1686, 10, .85], ['Prague', 50.0755, 14.4378, 8, .7], ['Warsaw', 52.2297, 21.0122, 10, .8], ['Stockholm', 59.3293, 18.0686, 8, .7],
  ['Moscow', 55.7558, 37.6173, 22, 1], ['Istanbul', 41.0082, 28.9784, 20, 1], ['Athens', 37.9838, 23.7275, 10, .75], ['Cairo', 30.0444, 31.2357, 18, .95], ['Dubai', 25.2048, 55.2708, 15, 1], ['Mumbai', 19.076, 72.8777, 16, 1],
  ['Delhi', 28.6139, 77.209, 20, 1], ['Beijing', 39.9042, 116.4074, 22, 1], ['Shanghai', 31.2304, 121.4737, 22, 1], ['Hong Kong', 22.3193, 114.1694, 11, 1], ['Tokyo', 35.6762, 139.6503, 28, 1], ['Seoul', 37.5665, 126.978, 18, 1],
  ['Singapore', 1.3521, 103.8198, 12, 1], ['Bangkok', 13.7563, 100.5018, 16, .9], ['Sydney', -33.8688, 151.2093, 18, .9], ['Melbourne', -37.8136, 144.9631, 16, .85], ['Johannesburg', -26.2041, 28.0473, 16, .85], ['Lagos', 6.5244, 3.3792, 16, .85],
  ['Nairobi', -1.2864, 36.8172, 10, .7], ['New York', 40.7128, -74.006, 22, 1], ['Chicago', 41.8781, -87.6298, 20, 1], ['Los Angeles', 34.0522, -118.2437, 28, .9], ['San Francisco', 37.7749, -122.4194, 9, .9], ['Seattle', 47.6062, -122.3321, 11, .85],
  ['Portland', 45.5152, -122.6784, 10, .7], ['Vancouver', 49.2827, -123.1207, 10, .8], ['Toronto', 43.6532, -79.3832, 16, .9], ['Miami', 25.7617, -80.1918, 13, .8], ['Washington', 38.9072, -77.0369, 13, .75], ['Houston', 29.7604, -95.3698, 20, .85],
  ['Mexico City', 19.4326, -99.1332, 22, .95], ['São Paulo', -23.5505, -46.6333, 24, 1], ['Rio de Janeiro', -22.9068, -43.1729, 15, .85], ['Buenos Aires', -34.6037, -58.3816, 20, .9], ['Lima', -12.0464, -77.0428, 15, .8], ['Bogotá', 4.711, -74.0721, 13, .8],
  ['Tillamook', 45.4562, -123.8440, 1.6, .1], ['Salem', 44.9429, -123.0351, 5, .4], ['Eugene', 44.0521, -123.0868, 5, .4], ['Astoria', 46.1879, -123.8313, 1.6, .12],
].map(([name, lat, lon, rk, big]) => ({ name, lat, lon, r: rk * 1000, big, x: (lon - GEO0.lon) * D2Rg * 6371000 * Math.cos(GEO0.lat * D2Rg), z: (GEO0.lat - lat) * D2Rg * 6371000, seed: (lat * 13.7 + lon * 7.1) % 97 }));
let cityNear = [], bldAt = null, bldBuf = new Float32Array(8 * 30000);
function citiesNear(cx, cz, R0) { return CITIES.filter(c => Math.hypot(c.x - cx, c.z - cz) < R0 + c.r); }
const hsh = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
function regenBuildings(cx, cz) {
  bldAt = [cx, cz];
  const near = citiesNear(cx, cz, 7000); let n = 0; const B = 90, RAD = 6500;
  for (const c of near) {
    const x0 = Math.max(c.x - c.r, cx - RAD), x1 = Math.min(c.x + c.r, cx + RAD), z0 = Math.max(c.z - c.r, cz - RAD), z1 = Math.min(c.z + c.r, cz + RAD);
    for (let bz = Math.floor(z0 / B); bz <= Math.floor(z1 / B); bz++) for (let bx = Math.floor(x0 / B); bx <= Math.floor(x1 / B); bx++) {
      const mx = (bx + 0.5) * B, mz = (bz + 0.5) * B, dd = Math.hypot(mx - c.x, mz - c.z);
      const u = smooth(c.r, c.r * 0.55, dd); if (u <= 0 || hsh(bx, bz) > u * 0.95) continue;
      if (IS_ZRH() ? airDist(mx, mz) < 250 || zrhBlocked(mx, mz) : (Math.abs(mx) < 700 && Math.abs(mz) < 2700)) continue;            // keep the airfield clear
      if (OSM.ready && inOSMCore(mx, mz)) continue;
      const core = smooth(c.r * 0.35, 0, dd);
      const k = 1 + Math.floor(hsh(bx + 3, bz) * 3);
      for (let q = 0; q < k && n < 30000; q++) {
        const sx = k === 1 ? 64 : 34, ox = k === 1 ? 0 : ((q & 1) - 0.5) * 38, oz = k === 1 ? 0 : (q < 2 ? -18 : 18);
        const px = bx * B + 12 + 39 + ox + (hsh(bx, bz + q) - 0.5) * 6, pz = bz * B + 12 + 39 + oz + (hsh(bx + q, bz) - 0.5) * 6;
        if (craters.some(c => Math.hypot(px - c[0], pz - c[1]) < 3800 * (0.75 + 0.5 * hsh(bx, bz)))) continue;
        const gh = TER.H(px, pz); if (gh < 1 || (REAL && REAL.lakeAt(px, pz) && gh < REAL.lakeAt(px, pz) + 1.5)) continue;
        const r1 = hsh(bx * 3 + q, bz * 5);
        const hgt = 7 + r1 * 14 + core * c.big * Math.pow(hsh(bx + 9, bz + q), 3) * 160 * (c.big > 0.6 ? 1 : 0.35);
        const w = sx * (0.7 + 0.3 * hsh(bx + q, bz + 2)), dpt = (k === 1 ? 60 : 30) * (0.7 + 0.3 * hsh(bx, bz + 4 + q));
        bldBuf.set([px, pz, w, hgt, gh - 1.5, dpt, 0, (bx * 7 + bz * 13 + q) % 1000], n * 8); n++;
      }
    }
  }
  if (OSM.ready) for (const b of OSM.blds) { if (n >= 30000) break; if (IS_ZRH() && zrhBlocked(b[0], b[1])) continue; if (Math.abs(b[0] - cx) > 7000 || Math.abs(b[1] - cz) > 7000) continue; if (craters.some(c => Math.hypot(b[0] - c[0], b[1] - c[1]) < 3800)) continue; const gh = TER.H(b[0], b[1]); bldBuf.set([b[0], b[1], b[2], b[3], gh - 1.5, b[5], b[6], b[7]], n * 8); n++; }
  if (IS_ZRH() && !OSM.ready && Math.hypot(cx, cz) < 12000) for (const b of LSZH.bld) { if (n >= 30000) break; bldBuf.set([b[0], b[1], b[2], b[4], TER.H(b[0], b[1]) - 1.5, b[3], b[5], 7 + n % 5], n * 8); n++; }
  R.setBuildings(bldBuf, n);
}
/* ---------------- OpenStreetMap detail for Zurich: real streets, rivers, land use and building footprints ---------------- */
const OSM = { box: { cx: -1000, cz: 5000, E: 16000, N: 4096 }, ready: false, blds: [] };
async function loadOSM() {
  if (!IS_ZRH()) return;
  const q = '[out:json][timeout:90];(' +
    'way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|motorway_link|trunk_link|primary_link|service)$"](47.345,8.47,47.42,8.60);' +
    'way["waterway"~"^(river|canal)$"](47.33,8.43,47.47,8.65);way["natural"="water"](47.33,8.43,47.47,8.65);' +
    'way["landuse"~"^(residential|commercial|retail|industrial|railway)$"](47.345,8.47,47.42,8.60);way["leisure"~"^(park|garden|pitch)$"](47.345,8.47,47.42,8.60);way["landuse"~"^(forest|grass|meadow)$"](47.345,8.47,47.42,8.60);' +
    'way["building"](47.360,8.512,47.393,8.566);way["building"](47.443,8.540,47.462,8.580);way["railway"="rail"](47.345,8.47,47.47,8.60););out geom;';
  let js = null;
  if (location.hostname === 'localhost') { try { js = await (await fetch('/osm_mock.json')).json(); } catch (e) { } }
  else for (const ep of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
    try { const r = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }); if (r.ok) { js = await r.json(); break; } } catch (e) { console.warn('overpass', ep, e); }
  }
  if (!js || !js.elements) { console.warn('OSM unavailable'); return; }
  const B = OSM.box, cv = document.createElement('canvas'); cv.width = cv.height = B.N; const x2 = cv.getContext('2d');
  x2.fillStyle = 'rgba(0,0,0,0)'; x2.clearRect(0, 0, B.N, B.N); x2.lineCap = x2.lineJoin = 'round';
  const loc = (lat, lon) => [(lon - GEO0.lon) * D2Rg * 6371000 * Math.cos(GEO0.lat * D2Rg), (GEO0.lat - lat) * D2Rg * 6371000];
  const px = (lat, lon) => { const [x, z] = loc(lat, lon); return [(x - B.cx) / B.E * B.N + B.N / 2, (z - B.cz) / B.E * B.N + B.N / 2]; };
  const mpp = B.N / B.E;
  const path = (geom, close) => { x2.beginPath(); geom.forEach((p, i) => { const q2 = px(p.lat, p.lon); if (i) x2.lineTo(q2[0], q2[1]); else x2.moveTo(q2[0], q2[1]); }); if (close) x2.closePath(); };
  const els = js.elements.filter(e => e.type === 'way' && e.geometry && e.geometry.length > 1), T = e => e.tags || {};
  // channels: R = road, G = park/green, B = water, A = built-up land use (drawn with additive colour per layer)
  x2.globalCompositeOperation = 'lighter';
  for (const e of els) { const t = T(e); if (t.landuse && /residential|commercial|retail|industrial|railway/.test(t.landuse)) { path(e.geometry, true); x2.fillStyle = 'rgba(0,0,0,1)'; } }
  x2.globalCompositeOperation = 'source-over';
  const fillCh = (pred, col) => { for (const e of els) if (pred(T(e))) { path(e.geometry, true); x2.fillStyle = col; x2.fill(); } };
  fillCh(t => t.landuse && /residential|commercial|retail|industrial|railway/.test(t.landuse), 'rgba(0,0,0,1)');
  fillCh(t => (t.leisure && /park|garden|pitch/.test(t.leisure)) || (t.landuse && /grass|meadow/.test(t.landuse)), 'rgba(0,255,0,1)');
  fillCh(t => t.landuse === 'forest', 'rgba(0,128,0,1)');
  fillCh(t => t.natural === 'water', 'rgba(0,0,255,1)');
  for (const e of els) { const t = T(e); if (t.waterway) { path(e.geometry, false); x2.strokeStyle = 'rgba(0,0,255,1)'; x2.lineWidth = (t.waterway === 'river' ? 55 : 14) * mpp; x2.stroke(); } }
  const RW = { motorway: 26, trunk: 22, primary: 16, secondary: 13, tertiary: 11, residential: 8, unclassified: 7, living_street: 6, service: 4.5, motorway_link: 9, trunk_link: 8, primary_link: 8 };
  for (const e of els) { const t = T(e); if (t.highway && RW[t.highway]) { path(e.geometry, false); x2.strokeStyle = 'rgba(' + (t.highway.startsWith('motor') || t.highway.startsWith('trunk') ? 255 : 200) + ',0,0,1)'; x2.lineWidth = Math.max(1, RW[t.highway] * mpp); x2.stroke(); }
    else if (t.railway === 'rail') { path(e.geometry, false); x2.strokeStyle = 'rgba(120,0,0,1)'; x2.lineWidth = Math.max(1, 9 * mpp); x2.stroke(); } }
  // building footprints -> oriented boxes
  const blds = [];
  for (const e of els) { const t = T(e); if (!t.building || e.geometry.length < 4) continue;
    const pts = e.geometry.map(p => loc(p.lat, p.lon)); let best = 0, ang = 0;
    for (let i = 0; i < pts.length - 1; i++) { const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], l = dx * dx + dz * dz; if (l > best) { best = l; ang = Math.atan2(dz, dx); } }
    const c = Math.cos(ang), s = Math.sin(ang); let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (const [x, z] of pts) { const a = x * c + z * s, b = -x * s + z * c; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const am = (a0 + a1) / 2, bm = (b0 + b1) / 2, cx = am * c - bm * s, cz = am * s + bm * c;
    const lv = parseFloat(t['building:levels']), ht = parseFloat(t.height);
    const hgt = isFinite(ht) ? ht : isFinite(lv) ? lv * 3.2 + 2 : (t.building === 'church' || t.building === 'cathedral' ? 30 : 14 + (blds.length * 7919 % 9));
    if (a1 - a0 < 3 || b1 - b0 < 3) continue;
    blds.push([cx, cz, a1 - a0, hgt, 0, b1 - b0, -ang, blds.length % 997]);
  }
  OSM.blds = blds; OSM.canvas = cv; OSM.ready = true;
  R.setCityMap(cv, [B.cx, B.cz, B.E]);
  bldAt = null;   // rebuild the instanced buildings around the camera
  console.log('OSM: ' + els.length + ' ways, ' + blds.length + ' buildings');
}
const inOSMCore = (x, z) => { const [la, lo] = geoOf(x, z).map(v => v / D2Rg); return (la > 47.360 && la < 47.393 && lo > 8.512 && lo < 8.566) || (la > 47.443 && la < 47.462 && lo > 8.540 && lo < 8.580); };
function setupTerrain() {
  const hm = R.initTerrain(HRES, TILE);
  const hT = (i, j) => hm[pmod(j, HRES) * HRES + pmod(i, HRES)];
  const Ht = (x, z) => { const tx = x / TILE * HRES - 0.5, tz = z / TILE * HRES - 0.5, ix = Math.floor(tx), iz = Math.floor(tz), fx = tx - ix, fz = tz - iz; return lerp(lerp(hT(ix, iz), hT(ix + 1, iz), fx), lerp(hT(ix, iz + 1), hT(ix + 1, iz + 1), fx), fz); };
  const H = (x, z) => finalHJS(Ht(x, z), x, z, Ht(x + TILE / 2, z));
  const e = TILE / HRES;
  const ny = (x, z) => { const dx = H(x - e, z) - H(x + e, z), dz = H(x, z - e) - H(x, z + e); return 2 * e / Math.hypot(dx, 2 * e, dz); };
  const dk = DECK, dkb = atob(dk.data), CV = CARRIER;
  const deckH = (x, z) => { const [lx, lz] = cvToLocal(x, z); const ix = Math.floor((lx - dk.x0) / dk.cs), iz = Math.floor((lz - dk.z0) / dk.cs); if (ix < 0 || iz < 0 || ix >= dk.nx || iz >= dk.nz) return -1e9; const q = dkb.charCodeAt(iz * dk.nx + ix); return q ? q / 40 + 30 + CV.pos[1] : -1e9; };
  FM.setGround((x, z) => jet && jet.orb ? -1e15 : Math.max(H(x, z), 0, deckH(x, z)));
  FM.setWater((x, z) => H(x, z) < 0 && deckH(x, z) < -1e8 && !(typeof onLakeZurich === 'function' && false));
  FM.setGroundVel((x, z) => { const dh = deckH(x, z); return dh > -1e8 && dh >= H(x, z) - 0.01 ? CARRIER.vel : null; });
  TER = { H, ny, deckH };
}
const CELL = 21, RIMP = 2600, NEARD = 160;
const DECK = {"x0": -52, "z0": -168, "cs": 2.0, "nx": 48, "nz": 173, "data": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAANTU1ADU1NTgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOGg4ADhodDgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAO2g4QTtoaDsAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQnRAAEI/aEIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAASXRHAEhHaEcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFtbW3RbW1tbaFdXWQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAV1dZV3RXV1lXdFdXWVcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAzM4CAgICAgH9/f39/f1FRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAzM4CAgICAgH9/f39/f1FRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAzM4CAgICAgH9/f39/f1FRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAICAgICAgH9/f39/f1EAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUoCAgICAgH9/f39/f1EAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSUoCAgICAgH9/f39/f1EAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSUoCAgICAgIB/f39/f1FRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSUoCAgICAgIB/f39/f1FRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB4gICAgICAgIB/f39/f1FRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEJ4gICAgICAgIB/f39/f39RQUYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSgICAgICAgIB/f39/f39ReAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSgICAgICAgIB/f39/f39RAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSgICAgICAgIB/f39/f39RAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSgICAgICAgIB/f39/f39RAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSgICAgICAgIB/f39/f39RAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSgICAgICAgIB/f39/f39RAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSgICAgICAgIB/f39/f39RAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSgICAgICAgIB/f39/f39RUQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSgICAgICAgIB/f39/f39RUQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPkJSgICAgICAgICAf39/f39RUUEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFKAgICAgICAgICAf39/f39/UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeFKAgICAgICAgICAf39/f39/UXgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeFKAgICAgICAgICAf39/f39/UXgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUlKAgICAgICAgICAf39/f39/UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFKAgICAgICAgICAf39/f39/UVEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFKAgICAgICAgICAf39/f39/UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHyAgICAgICAgICAf39/f39/UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFKAgICAgICAgICAf39/f39/UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFKAgICAgICAgICAf39/f39/gwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHyAgICAgICAgICAf39/f39/UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeFKAgICAgICAgICAgH9/f39/UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUlKAgICAgICAgICAgH9/f39/f3hRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUoCAgICAgICAgICAgH9/f39/f1FRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUoCAgICAgICAgICAgH9/f39/f1FRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABcUoCAgICAgICAgICAgH9/f39/f1FRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABhUoCAgICAgICAgICAgH9/f39/f1FRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABhUoCAgICAgICAgICAgH9/f39/f1FRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSUoCAgICAgICAgICAgH9/f39/f1FRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSUoCAgICAgICAgICAgH9/f39/f1EAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSUoCAgICAgICAgICAgH9/f39/f1EAUQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSUoCAgICAgICAgICAgH9/f39/f1FRUVEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUoCAgICAgICAgICAgIB/f39/f39RUQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUoCAgICAgICAgICAgIB/f39/f39RUVEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHlSUoCAgICAgICAgICAgIB/f39/f39/UVFRUQAAAAAAAAAAAAAAAAAAAAAAAAAAAHlSgICAgICAgICAgICAgIB/f39/f39/f1FRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSgICAgICAgICAgICAgIB/f39/f39/f39RAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFpSgICAgICAgICAgICAgIB/f39/f39/f39/UQAAAAAAAAAAAAAAAAAAAAAAAFpaWlqAgICAgICAgICAgICAgIB/f39/f39/f39/UVEAAAAAAAAAAAAAAAAAAF1cWlqAgICAgH+AgH9/f4CAgICAgIB/f39/f39/f39/f1FRUQAAAAAAAAAAAABaWlqAgICAgICAgH9/f39/f4CAgICAgIB+fn5+fn9/f39/f39RUQAAAAAAAAAAAFpcgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39/f39/UQAAAAAAAAAAAF1agICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39/q39/AHgAAAAAAAAAAABagICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/q39/fwAAAAAAAAAAAABagICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/rH9/f39fAAAAAAAAAABagICAgICAgICAgICAgICAgICAgICAgICAgICAgH9/f39/f39/f39fAAAAAAAAAABagICAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39UAAAAAAAAAAAAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAAABSgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39UAAAAAAAAAABSgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf3+qqn9/f39VAAAAAAAAAABSgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/qqp/f39VAAAAAAAAAABSgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAAABSgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAAABSgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAAFpagICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAWoCAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f3+rf39VAAAAAAAAWoCAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAEVFXICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAXICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39KAAAAAAAAWlqAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f38AAAAAAAAAAFqAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f38AAAAAAAAAAFqAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f38AAAAAAAAAAF1agICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39BAAAAAAAAAABagICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39BAAAAAAAAAABagICAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f38AAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f38AAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f38AAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f38AAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f38AAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAAAA7U4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAABN2U4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39ZAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39ZAAAAAFFRUdGrU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAUVFRU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f38AAAAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39PAAAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39PeAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39PeAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39PeAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39PAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f38AAAAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/p38AAAAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/p39/fwAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/p71rAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/p71rawAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/p71rawAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/p71rawAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/p6enp8kAAAAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f38AAAAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39PAAAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39PeAAAAAAAAABCdYCAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39PTwAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39PTwAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgH9/f39/f39/f39PTwAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39PAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39PQQAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39VAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39VAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39VAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39VAAAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39VAAAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39VAAAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39VAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39VAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39VAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39VAAAAAAAAAABTU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39VAAAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39/f39VAAAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgICAf39/f39/f39NAAAAAAAAAAAAU4CAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f38MDAwLAAAAAAAAAAAAVoGAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f38AAAAAAAAAAAAAAAAAVoGBgYCAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39PAAAAAAAAAAAAAAAAVoGBgYCAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39PAAAAAAAAAAAAAAAAVoGBgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39PTwAAAAAAAAAAAAAAVoGBgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39PTwAAAAAAAAAAAAAAVoGBgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39PTwAAAAAAAAAAAAAAW4GBgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39PTwAAAAAAAAAAAAAAVoGAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39PTwAAAAAAAAAAAAAAW4GAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39PTwAAAAAAAAAAAAAAVoGAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39PAAAAAAAAAAAAAAAAVoGAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f39PAAAAAAAAAAAAAAAAVoCAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f39/f3+yAAAAAAAAAAAAAAAAAIGBgYGBgICAgICAgICAgICAgICAgICAgICAgIB/f39/f3+yAAAAAAAAAAAAAABRgYGBgYGBgYGAgICAgICAgICAgICAgICAgICAgIBQUFBQT09PAAAAAAAAAAAAAABRgYGBgYCAgICAgICAgICAgICAgICAgICAgICAgIBQAAAAAAAAAAAAAAAAAAAAAABRgICAgICAgICAgICAgICAgICAgICAgICAgICAgIBQAAAAAAAAAAAAAAAAAAAAAAAAUVGAgICAgICAgICAgICAgICAgICAgICAgICAgIBQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAgICAgICAgICAgICAgICAgICAgICAgIBQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAgICAgICAgICAgICAgICAgICAgICAgICAUAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAgICAgICAgICAgICAgICAgICAgICAgICAUHgAAAAAAAAAAAAAAAAAAAAAAAAAAACAgICAgICAgICAgICAgICAgICAgICAgICAUFAAAAAAAAAAAAAAAAAAAAAAAAAAAACAgICAgICAgICAgICAgICAgICAgICAgICAUFAAAAAAAAAAAAAAAAAAAAAAAAAAAACAgICAgICAgICAgICAgICAgICAgICAgICAUFAAAAAAAAAAAAAAAAAAAAAAAAAAAFGAgICAgICAgICAgICAgICAgICAgICAgICAgFAAAAAAAAAAAAAAAAAAAAAAAAAAAHmAgICAgICAgICAgICAgICAgICAgICAgICAgFAAAAAAAAAAAAAAAAAAAAAAAAAAAHmAgICAUICAgICAgICAgICAgICAgICAgICAgFAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUICAgICAgICAgICAgICAgICAgICAgFBQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUICAgICAgICAgICAgICAgICAgICAgH9QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUICAgICAgICAgICAgICAgICAgICAgH9QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUICAgICAgICAgICAgICAgICAgICAf39QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUICAgICAgICAgICAgICAgICAgICAf39QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUACAgICAgICAgICAgICAgICAgICAf39QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUFCAgICAgICAgICAgICAgICAgICAf39/eAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUFCAgICAgICAgICAgICAgICAgIB/f39/UAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUFCAgICAgICAgICAgICAgIB/f39/f39/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUFCAgICAgICAgICAgIB+fn5+fnx7eXd3AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAgIB/f35+fnx7eXcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB8eXkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"};
const CARRIER = { pos: [-14500, -14, -2500], p0: [-14500, -14, -2500], hdg: 0, vel: [0, 0, 0], th: 0, R: 22000, spd: 8.2 };
// the carrier steams at about 16 knots on a very wide circle (22 km radius) out to sea, turning slowly to port; its escorts keep station around it
function cvLocal(lx, ly, lz) { const c = Math.cos(CARRIER.hdg), s = Math.sin(CARRIER.hdg); return [CARRIER.pos[0] + lx * c - lz * s, CARRIER.pos[1] + ly, CARRIER.pos[2] + lx * s + lz * c]; }
function cvToLocal(x, z) { const dx = x - CARRIER.pos[0], dz = z - CARRIER.pos[2], c = Math.cos(CARRIER.hdg), s = Math.sin(CARRIER.hdg); return [dx * c + dz * s, -dx * s + dz * c]; }
function cvQ(extra) { return FM.qFromEuler((CARRIER.hdg + (extra || 0)) * R2D, 0, 0); }
function cvStep(dt) {
  const C = CARRIER, w = -C.spd / C.R; C.th += w * dt;
  const cx = C.p0[0] - C.R, cz = C.p0[2];
  C.pos = [cx + C.R * Math.cos(C.th), C.p0[1], cz + C.R * Math.sin(C.th)];
  C.vel = [-C.R * w * Math.sin(C.th), 0, C.R * w * Math.cos(C.th)];
  C.hdg = Math.atan2(C.vel[0], -C.vel[2]);
  for (const e of ESCORTS) { e.bob = Math.sin(time * 0.6 + e.ph) * 0.25; }
}
const ESCORTS = [   // DDG-51 destroyers in a screen around the carrier (local metres: x starboard, z aft)
  { lx: -1100, lz: -1700, ph: 0.3 }, { lx: 1300, lz: -1300, ph: 1.7 }, { lx: -1500, lz: 900, ph: 2.6 }, { lx: 1200, lz: 1500, ph: 4.1 }, { lx: 0, lz: -3400, ph: 5.0 }];
const DECK_PARK = [ // parked aircraft: [type, local x, local z, heading offset (rad)]
  ['f35', 27, 56, -2.4],
  ['f35', 27, 74, -2.4], ['f35', 27, 92, -2.4], ['f35', 25, 110, -2.4],
  ['uh60', 16, 138, 0.15], ['uh60', 12, 160, 0.15], ['uh60', -20, 110, 0.6]];
let treeInst = [], treeOrig = [0, 0, 0], treeBuf = new Float32Array(1), treeAt = null;
let treeJob = null;
function regenTrees(c) { if (!treeJob) treeJob = regenTreesGen(c); }
function stepTreeJob() { if (!treeJob) return; const t0 = performance.now(); while (performance.now() - t0 < 4) { const r = treeJob.next(); if (r.done) { treeJob = null; break; } } }
function* regenTreesGen(c) {
  if (!TER) return;
  const ox = Math.round(c[0] / 512) * 512, oz = Math.round(c[2] / 512) * 512;
  treeAt = [c[0], c[2]];
  const R2 = RIMP * RIMP, list = [];
  const g0x = Math.floor((c[0] - RIMP) / CELL), g1x = Math.ceil((c[0] + RIMP) / CELL);
  const g0z = Math.floor((c[2] - RIMP) / CELL), g1z = Math.ceil((c[2] + RIMP) / CELL);
  const maxN = 70000 * 6;
  for (let iz = g0z; iz <= g1z && list.length < maxN; iz++) {
    if ((iz & 3) === 0) yield;
    const cz = (iz + 0.5) * CELL, dz = cz - c[2];
    for (let ix = g0x; ix <= g1x; ix++) {
      const cx = (ix + 0.5) * CELL, dx = cx - c[0];
      if (dx * dx + dz * dz > R2) continue;
      const wx = pmod(cx, TILE), wz = pmod(cz, TILE);
      const fm = forestMask(wx, wz); if (fm <= 0.01) continue;
      const r = h2(pmod(ix, 1 << 20) * 3 + 1, pmod(iz, 1 << 20) * 7 + 2);
      if (r > fm * 0.92) continue;
      const af = airfieldClear(wx, wz); if (af < 0.5) continue;
      const jx = (h2(ix + 11, iz + 5) - 0.5) * CELL * 0.85, jz = (h2(ix + 3, iz + 17) - 0.5) * CELL * 0.85;
      const px = cx + jx, pz = cz + jz;
      const h = TER.H(px, pz);
      const d = smooth(1950, 1650, h) * smooth(5, 18, h) * smooth(0.72, 0.86, TER.ny(px, pz));
      if (r > fm * 0.92 * d) continue;
      const s = h2(ix + 7, iz + 31);
      const type = h < 900 && s < 0.35 ? 2 : (s < 0.68 ? 0 : 1);
      const ht = type === 2 ? 11 + s * 14 : 15 + h2(ix + 19, iz + 2) * 15;
      list.push(px, h - 0.4, pz, ht, type, s);
    }
  }
  treeOrig = [ox, 0, oz];
  const n = list.length / 6;
  if (treeBuf.length < list.length) treeBuf = new Float32Array(list.length + 6000);
  treeInst = list;
  for (let i = 0; i < n; i++) { const o = i * 6; treeBuf[o] = list[o] - ox; treeBuf[o + 1] = list[o + 1]; treeBuf[o + 2] = list[o + 2] - oz; treeBuf[o + 3] = list[o + 3]; treeBuf[o + 4] = list[o + 4]; treeBuf[o + 5] = list[o + 5]; }
  R.setTreeInstances(treeBuf, n);
}
const TREE_NAMES = ['pineA', 'pineB', 'aspen'];
function nearTreeProps(c) {
  const out = [], L = treeInst, N2 = (NEARD + 40) ** 2, cand = [];
  for (let i = 0; i < L.length; i += 6) { const dx = L[i] - c[0], dz = L[i + 2] - c[2]; const d2 = dx * dx + dz * dz; if (d2 < N2) cand.push([d2, i]); }
  cand.sort((a, b) => a[0] - b[0]);
  for (const [d2, i] of cand.slice(0, QUAL[S.quality].trees || 60)) {
    const ty = L[i + 4], s = L[i + 5], H = L[i + 3];
    const M = M4.mul(M4.mul(M4.trans([L[i] - c[0], L[i + 1] - c[1], L[i + 2] - c[2]]), M4.axisAngle([0, 1, 0], s * 6.28)), M4.scale([H, H, H]));
    const nm = TREE_NAMES[ty];
    out.push({ M, model: treeModel, hide: n => !n.startsWith(nm), tint: [0.9 + s * 0.2, 0.95 + s * 0.1, 0.9, 1] });
  }
  return out;
}

/* ---------------- main loop ---------------- */
let superBoost = false, superHold = 0, airT = 0, VPfov = 1, lastMoonRel = null, lastBodies = [], spaceBoost = 0, prevMach = null, lastBoom = -9;
let last = performance.now(), acc = 0, fpsT = 0, fpsN = 0, fps = 60, autoQ = 0, VPlast = null, lastSpawn = 'runway';
const PH = 1 / 240;
const ASSET = { weapon: ['/_blob/5d5b70652ba052656a73521308cdf0ca', 'weapon.glb'], operator: ['/_blob/ade7e831b7be8960b2703e72741af67c', 'operator.glb'], opJacketMulti: ['/_blob/aa26b2f20bd7f5910ab647e1bf239f62', 'op_jacket_multi.jpg'], opPantsMulti: ['/_blob/a39f09b277b0dbc9eb75f6f189ce61a8', 'op_pants_multi.jpg'], starship: ['/_blob/36eb5312830c9e61a4141755d57558e1', 'starship.glb'], roadster: ['/_blob/be822f6f89b4ac0d74bd73ad41579fd9', 'roadster.glb'], wake: ['/_blob/07e1c72979197ff288b57aa133af6679', 'wake.glb'], zrh: ['/_blob/6330c7417d2f1faca346d97cde90e129', 'zurich.glb'], efa: ['/_blob/c49ae9ad625135155f6592f7a2d6b0a4', 'efa.glb'], f15: ['/_blob/8f4b3059d95efb6e091ba1bb0a34a164', 'f15.glb'], yf23: ['/_blob/6c6c2beb9e6e5209327ea8c224c5877e', 'yf23.glb'], af1: ['/_blob/f28ca7e2e5fcb058d859afc2839890a0', 'af1.glb'], p51: ['/_blob/dff8c9d86e05d479dad8fba2b04a3238', 'p51.glb'], m2k: ['/_blob/eed6b8bf30f11f0ab970cb5f454515f0', 'm2k.glb'], props: ['/_blob/95848eecf1ae15a39418055e6de1f0d7', 'props.glb'], gear: ['/_blob/434981bc7a5a655a0992671900afc6c0', 'gear.glb'], ds: ['/_blob/0de2b4a7da2c28f1a8b67379347dd585', 'darkstar.glb'], sts: ['/_blob/929e9e7421811820f06d2b5ab1cfa3cf', 'sts2.glb'], iss: ['/_blob/2468ecf5a5d458e23b7875e60134d120', 'iss.glb'], astro: ['/_blob/d6eb4c6a7eed2d776585720472032b10', 'astro.glb'], uh60: ['/_blob/28ec8502af65edbc6d3bd7ece17a106b', 'uh60.glb'], ddg: ['/_blob/ef813eead2411b2901ead27e1af43878', 'ddg.glb'], f35: ['/_blob/5f75e178b2e5d521ca359c3269266176', 'f35.glb'], su35: ['/_blob/178f8344e0b44a103fd6e63dba43a8a1', 'su35.glb'], cvn: ['/_blob/b97dc1f6873927418a6544c3665c8f62', 'cvn.glb'], b2: ['/_blob/42f62a47df534f0315a10dc9513e29e1', 'b2.glb'], trees: ['/_blob/d64c7dc2e6d4149e29f57a003bb23d5e', 'trees.glb'], aim9: ['/_blob/8bd86b5f4f6a0a4d9d2cc46697a0e982', 'aim9.glb'], concrete: ['concrete.jpg'] };
let frameNo = 0;
function frame(now) {
  requestAnimationFrame(frame); frameNo++;
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  fpsT += dt; fpsN++; if (fpsT > 1) { fps = fpsN / fpsT; fpsT = 0; fpsN = 0; autoQuality(); }
  if (started && !paused) {
    time += dt;
    readInput(dt);
    if (LAP) lapStep(dt);
    boosterStep(dt); rdStep(dt); strandStep(dt); stormStep(dt);
    if (EJ) { ejStep(dt); if (!jet.crashed) jet.throttle = EJ.thr; inp.pitch = 0; inp.roll = 0; inp.yaw = 0; inp.gun = false; }   // nobody is flying the jet any more
    if (AST.on) { inp.pitch = 0; inp.roll = 0; inp.yaw = 0; inp.gun = false; evaStep(dt); }
    wpnStep(dt);
    world.infFuel = S.infFuel; world.infAmmo = S.infAmmo || (S.realism || 'sandbox') !== 'realistic';   // Sandbox mode: unlimited missiles, bullets and flares
    acc += dt;
    let n = 0;
    while (acc >= PH && n < 20) { if (!window.__freeze) { world.step(PH, inp); warStep(PH); } acc -= PH; n++; }
    stepWeather(dt); atcStep(dt); awacsStep(dt); if (typeof ckStep === 'function') ckStep(dt); missionStep(dt); handleEvents(); stepDebris(dt); damageFx(dt); feedTrails(dt); updateParticles(dt); updateNukes(dt);
    if (jet.crashed) { const mp = playerMainPiece(); if (mp) { jet.pos = sub(mp.pos, qrot(mp.q, add(mp.ctr, scl(jet.d.cg, -1)))); jet.q = mp.q.slice(); jet.vel = mp.vel.slice(); } }
    msgs.forEach(m => m.a -= dt); msgs = msgs.filter(m => m.a > 0);
  } else if (!started) time += dt * 0.3;
  if (plane.key === 'p51') { const run = !started ? 1 : (jet.crashed || (jet.fuel <= 0 && !world.infFuel)) ? 0 : jet.engineOn === false ? (jet.engineStart > 0 ? 0.12 : 0) : 1; propAng = (propAng + dt * run * (14 + 34 * clamp(jet.throttle, 0, 1))) % (Math.PI * 2); }
  if (plane.key === 'uh60' && !started) jet.rotA = ((jet.rotA || 0) + dt * 3) % (Math.PI * 2);
  if (plane.key === 'af1') fanAng = (fanAng + dt * (!started ? 9 : jet.engineOn === false ? (jet.engineStart > 0 ? 3 : 0) : 6 + 30 * clamp((jet.spool - 0.55) / 0.45, 0, 1))) % (Math.PI * 2);
  if (!started) showroomStep(dt);
  updateCamera(dt);
  renderFrame(dt);
}
function renderFrame(dt) {
  const st = jetState(jet, true);
  const camTrue = camPos;
  const rel = p => sub(p, camTrue);
  const cg = FM.F22.cg;
  const jM = (q, pos) => M4.mul(M4.fromQT(q, rel(pos)), M4.trans([-cg[0], -cg[1], -cg[2]]));
  const jets = [];
  const cgp = jet.d.cg;
  const jMp = (q, pos) => M4.mul(M4.fromQT(q, rel(pos)), M4.trans([-cgp[0], -cgp[1], -cgp[2]]));
  const i0 = jets.length;
  if (!jet.crashed) {
    // landing gear borrowed from the B-2 model for aircraft whose models have none
    if (plane.legs && gearModel && jet.gear > 0.04) {
      const gd = jet.gear, base = jMp(jet.q, jet.pos);
      for (let i = 0; i < plane.legs.length; i++) {
        const L = plane.legs[i], s = L.len / 3.11, comp = (jet.gearComp && jet.gearComp[i]) || 0;
        const M = M4.mul(base, M4.mul(M4.trans([L.p[0], L.p[1] + comp + (1 - gd) * L.len, L.p[2]]), M4.scale([s, s * (1 - comp / L.len), s])));
        const pre = L.nose ? 'nose' : 'main';
        jets.push({ M, model: gearModel, shadow: true, hide: n => !n.startsWith(pre) });
      }
    }
    if (plane.key === 'darkstar' && dsModel) { jets.push({ M: jMp(jet.q, jet.pos), model: dsModel, shadow: true, heat: jet.heat || 0, vdir: len(jet.vel) > 1 ? norm(jet.vel) : [0, 0, -1] }); }
    else if (plane.key === 'shuttle' && stsModel) { const gd = jet.gear; jets.push({ M: jMp(jet.q, jet.pos), model: stsModel, shadow: true, heat: jet.heat || 0, vdir: len(jet.vel) > 1 ? norm(jet.vel) : [0, 0, -1],
      partM: n => n.name.startsWith('gearN') || n.name.startsWith('gearM') ? M4.mul(M4.trans([0, (1 - gd) * 2.6, 0]), n.base) : n.base,
      hide: n => (n.startsWith('gearN') || n.startsWith('gearM') || n.startsWith('gearDoor')) && gd < 0.2 }); }
    else if (plane.key === 'f35' && f35Model) { const gd = jet.gear;
      // landing gear: slides up into the bays; anything that has gone up inside the airframe is clipped so it never pokes out through the wing
      if (gd >= 0.05) jets.push({ M: jMp(jet.q, jet.pos), model: f35Model, shadow: true, partM: n => M4.mul(M4.trans([0, (1 - gd) * 2.0, 0]), n.base), hide: n => !n.startsWith('gearDown'), clip: [[-9, -9, -12], [9, -0.15, 9]] });
      jets.push({ M: jMp(jet.q, jet.pos), model: f35Model, shadow: true, hide: n => n.startsWith('gearDown') || (n.startsWith('gearLight') && gd < 0.5) || (n.startsWith('gearUp') && gd >= 0.05) || ((camMode !== 'cockpit' || AST.on) && n.startsWith('cockpit') && false) }); }
    else if (plane.key === 'starship' && ssModel) {
      const st2 = jet.d.starship === 2;
      jets.push({ M: jMp(jet.q, jet.pos), model: ssModel, shadow: true, heat: jet.heat || 0, vdir: len(jet.vel) > 1 ? norm(jet.vel) : [0, 0, -1], hide: n => st2 && n.startsWith('booster') });
    }
    else if (plane.key === 'roadster' && rdModel) { const M = jMp(jet.q, jet.pos); jets.push({ M, model: rdModel, shadow: false }); starman(M, jets); }
    else if (plane.key === 'uh60' && uhModel) {
      const ra = jet.rotA || 0;
      jets.push({ M: jMp(jet.q, jet.pos), model: uhModel, shadow: true,
        partM: n => n.name.startsWith('mrotor') ? M4.mul(M4.hinge([0, 3.96, -2.67], [0, 1, 0], -ra), n.base) : n.name.startsWith('trotor') ? M4.mul(M4.hinge([0.46, 4.4, 8.81], [1, 0, 0], ra * 4.6), n.base) : n.base });
    }
    else if (plane.key === 'p51' && p51Model) {
      const gd = jet.gear, hub = [0, 0.545, -4.23], pa = propAng;
      jets.push({ M: jMp(jet.q, jet.pos), model: p51Model, shadow: true,
        partM: n => n.name.startsWith('prop') ? M4.mul(M4.hinge(hub, [0, 0, 1], pa), n.base) : n.name.startsWith('gear') ? M4.mul(M4.trans([0, (1 - gd) * (n.name.startsWith('gearT') ? 0.6 : 1.2), 0]), n.base) : n.base,
        hide: n => n.startsWith('gear') && gd < 0.05 });
    }
    else if (plane.key === 'm2000' && m2kModel) {
      const gd = jet.gear;
      jets.push({ M: jMp(jet.q, jet.pos), model: m2kModel, shadow: true, heat: jet.heat || 0, vdir: len(jet.vel) > 1 ? norm(jet.vel) : [0, 0, -1],
        partM: n => n.name.startsWith('gearDown') || n.name.startsWith('gearLight') ? M4.mul(M4.trans([0, (1 - gd) * 1.5, 0]), n.base) : n.base,
        hide: n => ((n.startsWith('gearDown') || n.startsWith('gearLight')) && gd < 0.3) || (n.startsWith('gearUp') && gd >= 0.3) });
    }
    else if (GEN[plane.key] && GEN[plane.key].m) {
      const gd = jet.gear, G_ = GEN[plane.key];
      jets.push({ M: jMp(jet.q, jet.pos), model: G_.m, shadow: true, heat: jet.heat || 0, vdir: len(jet.vel) > 1 ? norm(jet.vel) : [0, 0, -1],
        partM: n => n.name.startsWith('gearDown') || n.name.startsWith('gearLight') ? M4.mul(M4.trans([0, (1 - gd) * G_.lift, 0]), n.base) : n.base,
        hide: n => ((n.startsWith('gearDown') || n.startsWith('gearLight')) && gd < 0.3) || (n.startsWith('gearUp') && gd >= 0.3) });
    }
    else if (plane.key === 'yf23' && yfModel) {
      const gd = jet.gear;
      jets.push({ M: jMp(jet.q, jet.pos), model: yfModel, shadow: true, heat: jet.heat || 0, vdir: len(jet.vel) > 1 ? norm(jet.vel) : [0, 0, -1],
        partM: n => n.name.startsWith('gearDown') ? M4.mul(M4.trans([0, (1 - gd) * 1.8, 0]), n.base) : n.base,
        hide: n => (n.startsWith('gearDown') && gd < 0.3) || (n.startsWith('gearUp') && gd >= 0.3) });
    }
    else if (plane.key === 'af1' && afModel) {
      const gd = jet.gear, fa = fanAng, FC = { fan1: [-19.77, -0.84, 2.0], fan2: [-11.3, -1.8, -6.05], fan3: [11.3, -1.8, -6.05], fan4: [19.76, -0.84, 2.0] };
      jets.push({ M: jMp(jet.q, jet.pos), model: afModel, shadow: true,
        partM: n => { const k = n.name.slice(0, 4); if (FC[k]) return M4.mul(M4.hinge(FC[k], [0, 0, 1], fa * (k === 'fan1' || k === 'fan2' ? 1 : -1)), n.base); return n.name.startsWith('gear') ? M4.mul(M4.trans([0, (1 - gd) * 3.6, 0]), n.base) : n.base; },
        hide: n => n.startsWith('rev') || (n.startsWith('gear') && gd < 0.05) || (n.startsWith('doorsOpen') && gd < 0.3) || (n.startsWith('doorsClosed') && gd >= 0.3) });
    }
    else if (plane.key === 'b2') { const gd = jet.gear; jets.push({ M: jMp(jet.q, jet.pos), model: b2Model, shadow: true, partM: n => n.name.startsWith('gear') ? M4.mul(M4.trans([0, (1 - gd) * 2.6, 0]), n.base) : n.base, hide: n => (n.startsWith('gear') && gd < 0.04) || (n.startsWith('doorsOpen') && gd < 0.02) || (n.startsWith('doorsClosed') && gd >= 0.02) }); }
    else jets.push({ M: jMp(jet.q, jet.pos), partM: partsFor(st), shadow: true, hide: camMode === 'cockpit' && !AST.on ? (n => HIDE.has(n)) : (n => HIDE.has(n) || n === 'dials' || n === 'steeringwheel') });
  }
  if (!jet.crashed && jets.length > i0) { lastPlayerEnt = jets[jets.length - 1]; const dc = dmgClip(); if (dc) lastPlayerEnt.clip = dc;
    if (EJ && EJ.phase !== 'canopy' || EJ && EJ.t > 0.02) { const h0 = lastPlayerEnt.hide, cn = CANOPY_NODES[EJ.plane] || []; lastPlayerEnt.hide = n => cn.includes(n) || (h0 ? h0(n) : false); } }   // canopy gone after ejection
  debrisEntries(rel, jets);
  if (typeof cockpitEntries === 'function' && !AST.on) cockpitEntries(jMp, jets);
  evaEntry(rel, jets);
  ejEntries(rel, jets);
  wpnEntries(rel, jets); rangeEntries(rel, jets);
  const dState = { e: 0, a: 0, r: 0, tvc: 0, flap: 0, ab: 0, gear: 0, gearDoor: 0, bayMain: 0, baySide: [0, 0], gunDoor: 0, gunRot: 0, wheel: [0, 0, 0], stick: [0, 0] };
  const dParts = partsFor(dState);
  for (const d of world.drones) {
    if ((d.pos[1] <= 0.5 && !d.alive) || d.wreck) continue;
    if (len(sub(d.pos, camTrue)) > 30000) continue;
    d._t = d.kind === 'b2' ? scl(FM.B2.cg, -1) : d.kind === 'f35' ? scl(FM.F35.cg, -1) : d.kind === 'f22' || !su35Model ? scl(FM.F22.cg, -1) : [0, -0.6, 2.8];
    const push = e => { jets.push(e); d._ent = e; };
    if (d.kind === 'b2' && b2Model) { push({ M: M4.mul(M4.fromQT(d.q, rel(d.pos)), M4.trans([-FM.B2.cg[0], -FM.B2.cg[1], -FM.B2.cg[2]])), model: b2Model, shadow: false, tint: d.alive ? [1, 1, 1, 1] : [0.2, 0.18, 0.16, 1], hide: n => n.startsWith('gear') || n.startsWith('doorsOpen') }); continue; }
    if (d.kind === 'f35' && f35Model) { push({ M: M4.mul(M4.fromQT(d.q, rel(d.pos)), M4.trans([-FM.F35.cg[0], -FM.F35.cg[1], -FM.F35.cg[2]])), model: f35Model, shadow: false, tint: d.alive ? [1, 1, 1, 1] : [0.2, 0.18, 0.16, 1], hide: n => n.startsWith('gearDown') || n.startsWith('gearLight') }); continue; }
    if (d.kind === 'f22') { push({ M: jM(d.q, d.pos), partM: dParts, shadow: false, tint: d.alive ? [1, 1, 1, 1] : [0.18, 0.17, 0.16, 1], hide: n => HIDE.has(n) }); continue; }
    if (su35Model) push({ M: M4.mul(M4.fromQT(d.q, rel(d.pos)), M4.trans([0, -0.6, 2.8])), model: su35Model, shadow: false, tint: d.alive ? [1, 1, 1, 1] : [0.2, 0.18, 0.16, 1], hide: n => n.startsWith('gearDown') || n.startsWith('gearLight') });
    else push({ M: jM(d.q, d.pos), partM: dParts, shadow: false, tint: d.alive ? [0.6, 0.62, 0.66, 1] : [0.18, 0.17, 0.16, 1], hide: n => HIDE.has(n) });
  }
  // Zurich landmarks (churches, Prime Tower, main station, ETH, bridges, track yard)
  if (zrhModel && IS_ZRH() && !jet.orb) {
    if (!ZRH_PL) ZRH_PL = zurichPlacements();
    for (const L of ZRH_PL) {
      const d = Math.hypot(L.p[0] - camTrue[0], L.p[2] - camTrue[2]); if (d > 22000) continue;
      jets.push({ M: M4.mul(M4.trans(rel(L.p)), M4.axisAngle([0, 1, 0], L.r)), model: zrhModel, shadow: d < 3000, hide: n => !n.startsWith(L.pre) });
    }
  }
  // space station, lunar base and Apollo landers
  if (propsModel) {
    const pm = (q, p, pre) => jets.push({ M: M4.fromQT(q, p), model: propsModel, shadow: false, hide: n => !n.startsWith(pre) });
    if (STA.pos) {
      let sp = null, sq = STA.q;
      if (!jet.orb) { const d = sub(STA.pos, camTrue); d[0] = wrapDx(d[0]); if (len(d) < 300000) sp = d; }
      else { const ts = staTrueState(); const d = sub(ts.pos, camTrue); if (len(d) < 300000) { sp = d; const Q = v => m3world(HOME_B, m3geo(ts.B, v)); sq = qmul(qFromCols(Q([1, 0, 0]), Q([0, 1, 0]), Q([0, 0, 1])), STA.q); } }
      if (sp) { if (issModel) jets.push({ M: M4.fromQT(sq, sp), model: issModel, shadow: false }); else pm(sq, sp, 'station'); }
    }
    if (!jet.orb && TER && !FLAT) { const P = padPos(), d = sub(P, camTrue); if (len(d) < 90000) pm([0, 0, 0, 1], d, 'pad'); }
    if (!jet.orb && jet.alt > 60000) for (const s of SATS) {
      const p = satPos(s), d = sub(p, camTrue); d[0] = wrapDx(d[0]); if (len(d) > 400000) continue;
      pm(FM.qFromEuler(90, 0, s.link ? 0 : 12), d, s.pre);
    }
    if (jet.orb) { for (const s of gpsSats()) { const d = sub(s.pos, camTrue); if (len(d) < 3e5) pm(quatFromDir(s.dir), d, 'gps'); }
      for (const a of asteroidsNear(camTrue)) { const d = sub(a.p, camTrue); if (len(d) > 2.5e5) continue; jets.push({ M: M4.mul(M4.fromQT(a.q, d), M4.scale([a.r, a.r, a.r])), model: propsModel, shadow: false, hide: n => !n.startsWith('rock' + a.v) }); }
      for (const f of FLAGS) { const B = BODIES[f.b]; if (!B) continue; const n = m3world(HOME_B, f.n), p = add(B.W, scl(n, B.R)), d = sub(p, camTrue); if (len(d) > 60000) continue;
        const fw = norm(m3world(HOME_B, f.f)), rt = norm(cross(fw, n)); pm(qFromCols(rt, n, cross(rt, n)), d, 'flag'); } }
    if (jet.orb && MOONF) for (const s of MOONF.sites) {
      const d = sub(s.W, camTrue); if (len(d) > 400000) continue;
      const up = norm(m3world(HOME_B, s.geo)); let rt = norm(cross([0, 0, 1], up)); if (len(rt) < 0.1) rt = [1, 0, 0]; const bk = cross(rt, up);
      pm(qFromCols(rt, up, bk), d, s.name === 'Artemis Base' ? 'base' : 'lm');
    }
    if (jet.orb && MARSF) for (const s of MARSF.sites) {
      const d = sub(s.W, camTrue); if (len(d) > 400000) continue;
      const up = norm(m3world(HOME_B, s.geo)); let rt = norm(cross([0, 0, 1], up)); if (len(rt) < 0.1) rt = [1, 0, 0]; const bk = cross(rt, up);
      pm(qFromCols(rt, up, bk), d, 'mars');
    }
  }
  if (astroModel && !AST.on && !EJ && !jet.crashed && camMode !== 'cockpit' && plane.eye && plane.key !== 'roadster' && started) {
    const big = ['af1', 'b2', 'shuttle', 'starship', 'uh60', 'darkstar'].includes(plane.key), s = big ? 0.95 : 0.84, e = plane.eye;
    const M = M4.mul(jMp(jet.q, jet.pos), M4.mul(M4.trans([e[0], e[1] - 1.6 * s, e[2] + 0.06]), M4.scale([s, s, s])));
    jets.push({ M, model: charModel(), shadow: false, partM: charPartM(PILOT), clip: [[big ? -0.48 : -0.34, 0.32, -0.95], [big ? 0.48 : 0.34, 1.84, 0.42]] });
  }
  if (BST && !BST.dead && ssModel && !jet.orb) jets.push({ M: M4.mul(M4.fromQT(BST.q, rel(BST.pos)), M4.trans([0, 0, -35.6])), model: ssModel, shadow: true, hide: n => n.startsWith('ship') });
  if (jet.orb && RD.pos && !RD.flown && rdModel && len(sub(RD.pos, camTrue)) < 2e5) { const M = M4.fromQT(RD.q, rel(RD.pos)); jets.push({ M, model: rdModel, shadow: false }); starman(M, jets); }
  if (PARK && PARK.orb === jet.orb) { const mdl = modelOf(PARK.key); if (mdl) jets.push({ M: M4.mul(M4.fromQT(PARK.q, rel(PARK.pos)), M4.trans(scl(PARK.d.cg, -1))), model: mdl, shadow: false, hide: n => PARK.d.starship === 2 && n.startsWith('booster') }); }
  if (STRAND && astroModel) { const p = add(jet.pos, STRAND.rel), b = Math.sin(time * 2.1); jets.push({ M: M4.fromQT(STRAND.q, rel(p)), model: astroModel, shadow: false, partM: astroPartM(STRAND.held ? { hipL: .5, hipR: .4, kneeL: -.8, kneeR: -.7, shL: .4, shR: 1.6, abL: .3, abR: .1, elL: .6, elR: .2, lean: .1 } : { hipL: .3 + b * .4, hipR: .5 - b * .4, kneeL: -.4 - b * .3, kneeR: -.9, shL: 2.2 + b * .5, shR: 1.9 - b * .5, abL: .9, abR: .8, elL: .3, elR: .5, lean: -.1 }) }); }
  let missiles = [];
  const props = [];
  for (const m of world.missiles) {
    const q = quatFromDir(m.dir);
    if (aim9Model) props.push({ M: M4.mul(M4.fromQT(q, rel(m.pos)), M4.scale([m.d.len * (m.type === 'aim120' ? 0.95 : 1), m.d.len * (m.type === 'aim120' ? 0.95 : 1), m.d.len])), model: aim9Model, tint: m.type === 'aim120' ? [0.92, 0.93, 0.95, 1] : [1, 1, 1, 1] });
    else missiles.push({ M: M4.mul(M4.fromQT(q, rel(m.pos)), M4.scale([m.d.r, m.d.r, m.d.len])) });
  }
  if (!jet.orb && Math.hypot(CARRIER.pos[0] - camTrue[0], CARRIER.pos[2] - camTrue[2]) < 60000) {
    const q = cvQ();
    if (cvnModel) props.push({ M: M4.fromQT(q, rel(CARRIER.pos)), model: cvnModel });
    if (wakeModel) props.push({ M: M4.mul(M4.fromQT(q, rel(cvLocal(0, 14, 40))), M4.scale([1.35, 1, 2.1])), model: wakeModel });
    for (const e of ESCORTS) {
      const p = cvLocal(e.lx, 14 + e.bob, e.lz);
      if (ddgModel) props.push({ M: M4.fromQT(q, rel(p)), model: ddgModel });
      if (wakeModel) props.push({ M: M4.fromQT(q, rel([p[0], 0, p[2]])), model: wakeModel });
    }
    if (Math.hypot(CARRIER.pos[0] - camTrue[0], CARRIER.pos[2] - camTrue[2]) < 8000 && TER) for (const [k, lx, lz, ho] of DECK_PARK) {
      const p = cvLocal(lx, 0, lz), dy = TER.deckH(p[0], p[2]); if (dy < -1e8) continue; const qq = cvQ(ho);
      if (k === 'f35' && f35Model) jets.push({ M: M4.fromQT(qq, rel([p[0], dy + 2.53, p[2]])), model: f35Model, shadow: false, hide: n => n.startsWith('gearUp') });
      else if (k === 'uh60' && uhModel) jets.push({ M: M4.fromQT(qq, rel([p[0], dy, p[2]])), model: uhModel, shadow: false });
    }
  }
  for (const b of world.bombs) { const q = quatFromDir(b.dir); props.push({ M: M4.mul(M4.fromQT(q, rel(b.pos)), M4.scale([b.d.r, b.d.r, b.d.len])), model: R.bombModel, tint: [0.42, 0.44, 0.36, 1] }); }
  const VG = viewGeo(camTrue), camAlt = VG.alt;
  // sun and moon are fixed in Earth coordinates; near the ground the sun stays the home sun
  const sunGeo = m3geo(HOME_B, sunDir());
  const sB = jet.orb ? HOME_B : (camAlt > 1e5 ? flatBasis(camTrue[0] * smooth(1e5, 1.5e6, camAlt), camTrue[2] * smooth(1e5, 1.5e6, camAlt)) : HOME_B);
  const sunW = norm(m3world(sB, sunGeo)); lastSunW = sunW;
  const moonRel = scl(m3world(VG.B, sub(MOON_GEO, VG.camECEF)), 1e-3);
  // from far away (e.g. from Earth) the Moon and planets are drawn larger than true scale, the way the eye perceives them;
  // up close they shrink back to their real size so you can still fly to them and land
  const bodiesFS = BODIES.map(b => { const rel = scl(m3world(VG.B, sub(b.geo, VG.camECEF)), 1e-3), D = len(rel), Rk = b.R / 1000; return { rel, R: Rk * (1 + (S.bigSky === false ? 0 : 3) * smooth(12 * Rk, 70 * Rk, D)), type: b.type }; });
  lastBodies = bodiesFS;
  const mareFS = new Float32Array(64); MOONF.mare.forEach(([d, r], i) => mareFS.set([...norm(m3world(VG.B, d)), r], i * 4));
  const cratFS = new Float32Array(32); MOONF.crat.forEach(([d, r], i) => cratFS.set([...norm(m3world(VG.B, d)), r], i * 4));
  lastMoonRel = moonRel;
  const homeDir = jet.orb ? norm(m3world(HOME_B, m3geo(HOME_B, [0, 1, 0]))) : null;
  const high = jet.orb || camTrue[1] > 4e6;
  if (TER && !jet.orb && camTrue[1] < 20000) {
    if (!bldAt || Math.hypot(camTrue[0] - bldAt[0], camTrue[2] - bldAt[1]) > 1200) regenBuildings(camTrue[0], camTrue[2]);
    stepTreeJob();
    if (treeModel) props.push(...nearTreeProps(camTrue));
  }
  const cS = [Math.round(camTrue[0] / 512) * 512, Math.round(camTrue[2] / 512) * 512];
  buildEffects();
  const qq = QUAL[S.quality];
  const fs = {
    cam: { pos: camTrue, q: camQ, fov: (VPfov = (AST.on && CAMX === 'helmet' && camMode === 'cockpit' ? 104 : AST.on && CAMX === 'weapon' && camMode === 'cockpit' ? 74 : camMode === 'cockpit' ? 78 : 62) * D2R * Math.min(zoom, 1.6) * (WS.out && AST.on && camMode === 'cockpit' && !CAMX ? lerp(1, WS.mag3 > 0.5 ? 0.36 : 0.82, easeIO(WS.ads)) : 1)), near: WS.out && AST.on && camMode === 'cockpit' ? 0.015 : AST.on && camMode === 'cockpit' ? 0.03 : camMode === 'cockpit' ? 0.08 : camMount(camMode) ? 0.12 : Math.max(0.5, plane.chase[0] * zoom * 0.004) },
    bodies: bodiesFS, mare: mareFS, craters: cratFS, ringN: norm(m3world(VG.B, RING_GEO)),
    camTrue, camWrap: jet.orb ? [camTrue[0], camAlt, camTrue[2]] : camTrue, camAlt, camKm: scl(m3world(VG.B, VG.camECEF), 1e-3), homeDir, moonRel, sun: sunW, sunIllum: 1, jets, missiles, props,
    terrain: TER && !high && !window.__noTerr ? { cRel: [cS[0] - camTrue[0], cS[1] - camTrue[2]], cTex: [pmod(cS[0], TILE), pmod(cS[1], TILE)], cWorld: cS } : null,
    globeMix: smooth(9000, 20000, camAlt), terrFade: 0, geoBasis: VG.B, geo0: [GEO0.lat * D2Rg, GEO0.lon * D2Rg], cloudFade: 1 - smooth(14000, 30000, camAlt),
    scorch: craters.map(c => [c[0], c[1], 5200, 1]),
    cities: jet.orb ? [] : citiesNear(camTrue[0], camTrue[2], 70000).sort((a, b) => Math.hypot(a.x - camTrue[0], a.z - camTrue[2]) - a.r - Math.hypot(b.x - camTrue[0], b.z - camTrue[2]) + b.r).slice(0, 8).map(c => [c.x, c.z, c.r, c.seed]),
    buildings: camAlt > 40000 || jet.orb ? null : { orig: [-camTrue[0], -camTrue[1], -camTrue[2]] },
    trees: true ? null : { orig: [treeOrig[0] - camTrue[0], -camTrue[1], treeOrig[2] - camTrue[2]], near: NEARD },
    parts: partBuf, partCount: pc, ribbons: ribBuf, ribbonCount: rc,
    q: { steps: qq.steps, shadow: qq.shadow, bloom: qq.bloom }, cov: war && war.cov != null ? war.cov : S.coverage, cirrus: S.cirrus, wind: [time * 6, time * 2.5], cloudBase: 2800, cloudTop: 9200, time,
    shadowCenter: jet.crashed ? null : rel(jet.pos), shadowR: plane.shadowR,
    sunSize: S.bigSky === false ? 0.0047 : jet.orb || camTrue[1] > 80000 ? 0.0047 * 2.5 : 0.0047 * 4,
    post: { expo: 4.5 * (1 - 0.22 * wxP().rain - 0.16 * wxP().storm), gloc: 0, red: 0, flash: flashAmt(), cockpit: camMode === 'cockpit' && !AST.on }
  };
  fs.spot = helmetSpot(); fs.dust = dustFS(); if (fs.dust) fs.sunIllum = 1 - 0.88 * fs.dust.k;
  VPlast = R.render(fs);
  drawHUD(VPlast);
  // sonic boom when crossing Mach 1 (the shock cone sweeps past the chase camera; muffled in the cockpit)
  if (started && !paused && !jet.crashed) {
    const m = jet.mach, dense = 1 - smooth(20000, 45000, jet.alt);
    if (prevMach != null && dense > 0.05 && ((prevMach < 1 && m >= 1) || (prevMach >= 1 && m < 1)) && time - lastBoom > 1.5) {
      lastBoom = time; audio.boom((camMode === 'cockpit' ? 0.25 : 1.0) * dense);
      if (camMode !== 'cockpit') shake = Math.max(shake || 0, 0.6 * dense);
    }
    prevMach = m;
  } else prevMach = null;
  for (const d of world.drones) if (d.alive) {
    const dm = len(d.vel) / atm(d.pos[1]).a, dist = len(sub(d.pos, camPos));
    if (d._pm != null && d._pm < 1 && dm >= 1 && dist < 8000) audio.boom(0.7 * (1 - dist / 9000), dist / 340);
    d._pm = dm;
  }
  audio.update({ on: started && !paused && !jet.crashed, gun: inp.gun && !jet.crashed && (jet.ammo > 0 || world.infAmmo), warn: warnings().some(w => w.blink), warnF: jet.stall ? 700 : 1100 });
}
function flashAmt() { let f = Math.max(nukeFlash(), WX.flash); for (const q of parts) if (q.k === 1 && q.s > 30) { const d = len(sub(q.p, camPos)); f = Math.max(f, (1 - q.age / q.life) * clamp(400 / (d + 1), 0, 0.25)); } return f; }
function jetState(j, player) {
  const p = j;
  j._wheelAng = j.wheelSpin;
  j._gunRot = (j._gunRot || 0) + (world.gunSpin || 0) * 0.6;
  j._gunDoor = moveTo(j._gunDoor || 0, (world.gunSpin || 0) > 0 ? 1 : 0, 0.08);
  return { e: p.srf.e, a: p.srf.a, r: p.srf.r, tvc: p.srf.tvc, flap: p.flaps, ab: p.airbrake, gear: p.gear, gearDoor: smooth(0, 0.12, p.gear), bayMain: p.bayMain, baySide: p.baySide, gunDoor: j._gunDoor, gunRot: j._gunRot, wheel: p.wheelSpin, stick: [inp.pitch, inp.roll] };
}
function moveTo(x, t, r) { return x < t ? Math.min(t, x + r) : Math.max(t, x - r); }
function quatFromDir(d) {
  // rotate -Z to d with world-up roll reference
  const z = scl(d, -1); let x = cross([0, 1, 0], z); if (len(x) < 1e-4) x = [1, 0, 0]; x = norm(x); const y = cross(z, x);
  const m00 = x[0], m11 = y[1], m22 = z[2], tr = m00 + m11 + m22;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, 0.25 * s]; }
  if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; return [0.25 * s, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; return [(y[0] + x[1]) / s, 0.25 * s, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2; return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, 0.25 * s, (x[1] - y[0]) / s];
}
let dynRes = 1;
function autoQuality() {
  if (!started || paused) return;
  if (fps < 45 && dynRes > 0.56) { dynRes = Math.max(0.55, dynRes - 0.1); resize(); }
  else if (fps > 58 && dynRes < 1) { dynRes = Math.min(1, dynRes + 0.05); resize(); }
  if (autoQ > 3) return;
  if (fps < 34) { autoQ++; const order = ['ultra', 'high', 'medium', 'low']; const i = order.indexOf(S.quality); if (i < 3) { S.quality = order[i + 1]; applyQuality(); syncUI(); msg('Lowered cloud quality to ' + QUAL[S.quality].label + ' for smoother frame rate', '#9fd4ff'); } }
  else if (fps > 55) autoQ = 4;
}

/* ---------------- resize / quality ---------------- */
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  // render at the screen's real pixel density (high-DPI laptops included), capped so very large screens stay fast
  const w = innerWidth, h = innerHeight, cap = S.quality === 'ultra' ? 5.0e6 : S.quality === 'high' ? 3.0e6 : S.quality === 'medium' ? 2.1e6 : 1.4e6;
  let rs = DPR * (QUAL[S.quality].res || 1); if (w * h * rs * rs > cap) rs = Math.sqrt(cap / (w * h));
  rs *= dynRes;   // dynamic resolution: drops when the frame rate falls, climbs back when there is headroom (FXAA keeps edges smooth)
  canvas.width = Math.round(w * rs); canvas.height = Math.round(h * rs);
  hud.width = Math.round(w * DPR); hud.height = Math.round(h * DPR);
  R.resize(canvas.width, canvas.height, QUAL[S.quality].scale);
}
function applyQuality() { resize(); }
addEventListener('resize', resize);

/* ---------------- menus ---------------- */
function togglePause() {
  paused = !paused;
  if (paused) updateShowUI();
  $('menu').classList.toggle('hidden', !paused);
  $('resumeBtn').hidden = !started;
  if (paused && document.pointerLockElement) document.exitPointerLock();
  if (!paused) audio.resume();
}

/* ---------------- deep space: Earth-centred frame, Moon, planets, station ----------------
   Near Earth the world is a local flat frame above the point geoOf(x, z) (with the curvature term added so orbits work).
   Past 1,500 km the player moves into an Earth-centred frame aligned with the home base. */
const RE_F = 6360000, EC = [0, -RE_F, 0], GM_E = 3.986e14, MOON_R = 1737400, GM_MOON = 4.9048e12;
let MARSF = null;
let HOME_B = null, MOON_GEO = null, MOON_W = null, onMoon = false, onBody = null, RING_GEO = null, MOONF = null;
// name, radius, distance from Earth (shrunk for gameplay), GM, render type, azimuth from the Sun (deg), elevation (deg), arrival altitude, surface
const BODY_DEF = [
  ['Moon', 1737400, 384400000, 4.9048e12, 0, 180, 35, 60000, 'land'],
  ['Mercury', 2439700, 6e9, 2.2032e13, 1, 28, 6, 80000, 'land'],
  ['Venus', 6051800, 8e9, 3.2486e14, 2, -42, 12, 250000, 'crush', 60000],
  ['Mars', 3389500, 1.2e10, 4.2828e13, 3, 150, 24, 120000, 'land'],
  ['Jupiter', 69911000, 4e10, 1.26687e17, 4, 205, 16, 60000000, 'crush', 0],
  ['Saturn', 58232000, 6e10, 3.7931e16, 5, 255, 9, 150000000, 'crush', 0],
  // Jupiter's Galilean moons (real distances from Jupiter), Ceres in the asteroid belt, and a comet
  ['Io', 1821600, 421700000, 5.959e12, 6, 0, 0, 60000, 'land', 0, 'Jupiter', [0.9, 0.1, 0.42]],
  ['Europa', 1560800, 671000000, 3.203e12, 7, 0, 0, 60000, 'land', 0, 'Jupiter', [-0.6, 0.15, 0.78]],
  ['Ganymede', 2634100, 1070400000, 9.887e12, 8, 0, 0, 80000, 'land', 0, 'Jupiter', [0.2, -0.1, -0.97]],
  ['Callisto', 2410300, 1882700000, 7.179e12, 9, 0, 0, 80000, 'land', 0, 'Jupiter', [-0.95, 0.05, -0.3]],
  ['Ceres', 473000, 2.4e10, 6.26e10, 10, 178, 14, 30000, 'land'],
  ['Comet', 2500, 3.2e9, 700, 11, 120, 30, 6000, 'land'],
];
let BODIES = [];
const m3geo = (B, v) => [B[0] * v[0] + B[3] * v[1] + B[6] * v[2], B[1] * v[0] + B[4] * v[1] + B[7] * v[2], B[2] * v[0] + B[5] * v[1] + B[8] * v[2]];
const m3world = (B, g) => [B[0] * g[0] + B[1] * g[1] + B[2] * g[2], B[3] * g[0] + B[4] * g[1] + B[5] * g[2], B[6] * g[0] + B[7] * g[1] + B[8] * g[2]];
function qFromCols(c0, c1, c2) {
  const m00 = c0[0], m10 = c0[1], m20 = c0[2], m01 = c1[0], m11 = c1[1], m21 = c1[2], m02 = c2[0], m12 = c2[1], m22 = c2[2];
  const tr = m00 + m11 + m22; let x, y, z, w;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; w = 0.25 * s; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s; }
  return qnorm([x, y, z, w]);
}

const MARIA = [[32.8, -15.6, 17], [28, 17.5, 9.5], [8.5, 31.4, 12], [17, 59.1, 7.5], [-7.8, 51.3, 9], [-15.2, 35.5, 5], [-21.3, -16.6, 9], [-24.4, -38.6, 5], [18, -57, 17], [-2, -45, 12], [56, -30, 6], [56, 0, 6], [58, 30, 6], [13.3, 3.6, 4], [-10, -23, 6], [5, -10, 6]];
const CRATERS = [[-43.3, -11.2, 43], [9.6, -20.1, 46], [8.1, -38, 16], [51.6, -9.4, 50], [-58.4, -14.4, 112], [23.7, -47.4, 20], [-11.4, -1.0, 75], [27.3, -26.9, 30]];
const LUNAR_SITES = [['Apollo 11 · Tranquility Base', 0.674, 23.473], ['Apollo 12', -3.01, -23.42], ['Apollo 14', -3.65, -17.47], ['Apollo 15', 26.13, 3.63], ['Apollo 16', -8.97, 15.5], ['Apollo 17', 20.19, 30.77], ['Artemis Base', 1.2, 24.6]];
function spaceInit() {
  if (HOME_B) return;
  HOME_B = basisAt(GEO0.lat * D2Rg, GEO0.lon * D2Rg);
  const s = sunDir(), saz = Math.atan2(s[0], -s[2]);
  BODIES = [];
  BODY_DEF.forEach(([name, R, D, GM, type, daz, el, appr, surf, crush, parent, pdir]) => {
    const az = saz + daz * D2R, e = el * D2R, md = [Math.cos(e) * Math.sin(az), Math.sin(e), -Math.cos(e) * Math.cos(az)];
    const P = parent && BODIES.find(b => b.name === parent);
    const geo = P ? add(P.geo, scl(m3geo(HOME_B, norm(pdir)), D)) : scl(m3geo(HOME_B, md), D);
    BODIES.push({ name, R, D: P ? len(geo) : D, GM, type, appr, surf, crush: crush || 0, geo, W: add(EC, m3world(HOME_B, geo)), parent: P || null });
  });
  MOON_GEO = BODIES[0].geo; MOON_W = BODIES[0].W;
  RING_GEO = norm(m3geo(HOME_B, norm([0.35, 0.9, 0.25])));
  // selenographic frame (geo axes): 0°,0° faces Earth, north roughly along Earth's axis
  const e0 = norm(scl(MOON_GEO, -1)), nN = norm(sub([0, 0, 1], scl(e0, e0[2]))), eE = cross(nN, e0);
  const sel = (la, lo) => { la *= D2R; lo *= D2R; return add(add(scl(e0, Math.cos(la) * Math.cos(lo)), scl(eE, Math.cos(la) * Math.sin(lo))), scl(nN, Math.sin(la))); };
  MOONF = { sel, mare: MARIA.map(([la, lo, r]) => [sel(la, lo), r * D2R]), crat: CRATERS.map(([la, lo, r]) => [sel(la, lo), r * 1000 / 1000]),
    sites: LUNAR_SITES.map(([name, la, lo]) => { const d = sel(la, lo); return { name, geo: d, W: add(MOON_W, scl(m3world(HOME_B, d), MOON_R)) }; }) };
  // Mars: areographic frame like the Moon's; Ares Station sits on the side that faces arriving ships (18.4 N)
  { const M = BODIES[3], m0 = norm(scl(M.geo, -1)), mN = norm(sub([0, 0, 1], scl(m0, m0[2]))), mE = cross(mN, m0);
    const msel = (la, lo) => { la *= D2R; lo *= D2R; return add(add(scl(m0, Math.cos(la) * Math.cos(lo)), scl(mE, Math.cos(la) * Math.sin(lo))), scl(mN, Math.sin(la))); };
    const d = msel(18.4, 17.5); MARSF = { sites: [{ name: 'Ares Station', geo: d, W: add(M.W, scl(m3world(HOME_B, d), M.R)) }] }; }
}
const flatBasis = (x, z) => basisAt(...geoOf(x, z));
function frameRot(j, Bfrom, Bto) {   // re-express the jet's state from one frame's axes into another's
  const Q = v => m3world(Bto, m3geo(Bfrom, v));
  j.vel = Q(j.vel);
  j.q = qmul(qFromCols(Q([1, 0, 0]), Q([0, 1, 0]), Q([0, 0, 1])), j.q);
}
function toOrb(j) {
  const B = flatBasis(j.pos[0], j.pos[2]);
  const up = m3world(HOME_B, m3geo(B, [0, 1, 0]));
  frameRot(j, B, HOME_B);
  j.pos = add(EC, scl(up, RE_F + j.pos[1])); j.orb = true;
  camSm = null; R.histReset = true; trails.length = 0; parts.length = 0;
}
function toFlat(j) {
  const g = m3geo(HOME_B, sub(j.pos, EC)), r = len(g);
  const lat = Math.asin(g[2] / r); let lon = Math.atan2(g[1], g[0]);
  let dl = lon - GEO0.lon * D2Rg; dl = Math.atan2(Math.sin(dl), Math.cos(dl));
  const x = dl * 6371000 * Math.cos(GEO0.lat * D2Rg), z = (GEO0.lat * D2Rg - lat) * 6371000;
  const B = flatBasis(x, z);
  frameRot(j, HOME_B, B);
  j.pos = [x, r - RE_F, z]; j.orb = false;
  camSm = null; R.histReset = true; trails.length = 0; parts.length = 0;
}
// the frame the renderer draws in, plus camera position in Earth-fixed coordinates
function viewGeo(cam) {
  spaceInit();
  if (jet.orb) return { B: HOME_B, camECEF: m3geo(HOME_B, sub(cam, EC)), alt: len(sub(cam, EC)) - RE_F };
  const B = flatBasis(cam[0], cam[2]);
  return { B, camECEF: m3geo(B, [0, RE_F + cam[1], 0]), alt: cam[1] };
}
/* ---------------- the space station: a 420 km circular orbit, integrated in the flat frame like the player ---------------- */
const STA = { pos: null, vel: null, q: [0, 0, 0, 1], docked: false };
const WRAPC = () => 2 * Math.PI * 6371000 * Math.cos(GEO0.lat * D2Rg);
const wrapDx = dx => { const C = WRAPC(); return dx - C * Math.round(dx / C); };
function staInit() { const r = RE_F + 420000; STA.pos = [-60000, 420000, -3000]; STA.vel = [Math.sqrt(GM_E / r), 0, 0]; STA.docked = false; }
function staStep(dt) {
  if (!STA.pos) staInit();
  const r = RE_F + STA.pos[1], vh2 = STA.vel[0] * STA.vel[0] + STA.vel[2] * STA.vel[2];
  STA.vel[1] += (-GM_E / (r * r) + vh2 / r) * dt; STA.pos = add(STA.pos, scl(STA.vel, dt));
  STA.q = quatFromDir(norm(STA.vel));
}
const staRel = p => { const d = sub(STA.pos, p); d[0] = wrapDx(d[0]); return d; };           // station minus p (flat frame)
const staPort = () => add(STA.pos, qrot(STA.q, [0, 0.6, -43.4]));                               // forward docking port (PMA-2), facing the direction of travel
function staTrueState() { const B = flatBasis(STA.pos[0], STA.pos[2]); const up = m3world(HOME_B, m3geo(B, [0, 1, 0])); return { pos: add(EC, scl(up, RE_F + STA.pos[1])), B }; }

// travel autopilot: P cycles destinations, Shift+P stops
const DESTS = ['moon', 'artemis', 'mars', 'ares', 'venus', 'mercury', 'ceres', 'comet', 'jupiter', 'io', 'europa', 'ganymede', 'callisto', 'saturn', 'station', 'earth', 'deep'];
const DNAME = { land: 'land right here', io: 'Io (Jupiter)', europa: 'Europa (Jupiter)', ganymede: 'Ganymede (Jupiter)', callisto: 'Callisto (Jupiter)', ceres: 'Ceres and the asteroid belt', comet: 'the comet', roadster: 'the Tesla Roadster', artemis: 'Artemis Base (Moon)', ares: 'Ares Station (Mars)', moon: 'the Moon', mars: 'Mars', venus: 'Venus', mercury: 'Mercury', jupiter: 'Jupiter', saturn: 'Saturn', station: 'the space station', earth: 'Earth orbit (home)', deep: 'interstellar space' };
let autoNav = null;
function autoNavToggle(stop) {
  if (stop) { if (autoNav) msg('Autopilot off'); autoNav = null; return; }
  if (jet.alt < 100000 && !autoNav) { msg('Autopilot works in space — climb above 100 km first', '#ffb04a'); return; }
  spaceInit();
  const nb = jet.orb ? nearLandable(jet.pos, 250000) : null, list = nb ? ['land', ...DESTS] : DESTS;
  const i = autoNav ? (list.indexOf(autoNav.to) + 1) % list.length : 0;
  autoNav = { to: list[i], body: list[i] === 'land' ? nb : null };
  msg('Autopilot → ' + (autoNav.to === 'land' ? 'land right here on ' + bodyName(nb) : DNAME[autoNav.to]) + ' · P next destination · Shift+P stop', '#9fd4ff');
}
function bodyName(b) { return b === BODIES[0] ? 'the Moon' : b.name; }
function nearLandable(p, maxAlt) { let best = null, bh = maxAlt; for (const b of BODIES) { if (b.surf !== 'land') continue; const h = len(sub(p, b.W)) - b.R; if (h < bh) { bh = h; best = b; } } return best; }
function basePad(to) {   // landing pad of a base, in world coordinates
  const body = to === 'ares' ? BODIES[3] : BODIES[0], site = to === 'ares' ? MARSF.sites[0] : MOONF.sites.find(s => s.name === 'Artemis Base');
  const Fr = siteFrame(site, body), off = to === 'ares' ? [70, -60] : [0, -45];
  return { body, site, p: add(add(Fr.o, scl(Fr.rt, off[0])), scl(Fr.bk, off[1])) };
}
// steer around any planet or moon that lies between you and where the autopilot is heading
function avoidBodies(p, T) {
  const d = sub(T, p), L = len(d); if (L < 1) return T;
  const u = scl(d, 1 / L);
  for (const b of BODIES) {
    const t = clamp(dot(sub(b.W, p), u), 0, L); if (t > L * 0.995) continue;
    const Q = add(p, scl(u, t)), dq = len(sub(Q, b.W)), Rm = b.R + Math.max(3000, Math.min(b.R * 0.05, 60000));
    if (dq < Rm) {   // swing around the body in ~20° steps at a safe height, toward the side the target is on
      const dirP = norm(sub(p, b.W)); let ax = cross(dirP, norm(sub(T, b.W)));
      if (len(ax) < 1e-3) ax = cross(dirP, [0, 1, 0]); if (len(ax) < 1e-3) ax = cross(dirP, [1, 0, 0]); ax = norm(ax);
      const a = 0.35, wdir = add(scl(dirP, Math.cos(a)), scl(cross(ax, dirP), Math.sin(a)));
      const rw = Math.max(len(sub(p, b.W)), Rm + Math.max(b.appr * 0.5, 15000)) / Math.cos(a / 2) * 1.01;
      return add(b.W, scl(wdir, rw));
    }
  }
  return T;
}
// automatic landing: descend straight down onto a point, slowing to a walking pace for touchdown
function autoLandStep(j, dt, body, pad, name) {
  const n = norm(sub(pad, body.W)), clr = j.d.vertical ? j.d.legs[0][2] - j.d.cg[2] + 0.1 : j.d.spacecar ? 0.6 : 3.2;
  const hgt = dot(sub(j.pos, pad), n) - clr, lat = sub(add(pad, scl(n, hgt + clr)), j.pos), latL = len(lat);
  const vdesc = clamp(hgt * 0.12 + 0.6, 1.4, 200) * clamp(1.2 - latL / 400, 0.15, 1);
  const vlat = latL > 0.3 ? scl(lat, Math.min(60, latL * 0.25) / latL) : [0, 0, 0];
  j.vel = add(j.vel, scl(sub(add(scl(n, -vdesc), vlat), j.vel), 1 - Math.exp(-dt * 2)));
  if (j.d.vertical) j.q = slerp(j.q, quatFromDir(n), 1 - Math.exp(-dt * 2));
  else { let f = qrot(j.q, [0, 0, -1]); f = sub(f, scl(n, dot(f, n))); if (len(f) < 0.1) f = cross(n, [1, 0, 0]); f = norm(f); const r = cross(f, n); j.q = slerp(j.q, qFromCols(r, n, scl(f, -1)), 1 - Math.exp(-dt * 2)); }
  j.w = scl(j.w, Math.exp(-dt * 4)); j.throttle = 0;
  if (hgt < 0.4) { autoNav = null; j.vel = [0, 0, 0]; msg('Touchdown' + (name ? ' at ' + name : ' on ' + bodyName(body)) + ' · K to step outside', '#6dff9a'); radio('HOUSTON', 'We copy touchdown. Nice landing.'); return true; }
  return false;
}
function autoNavStep(j, dt) {
  if (autoNav.to === 'land') { const b = autoNav.body; if (!b || !j.orb) { autoNav = null; return false; }
    if (!autoNav.pad) autoNav.pad = add(b.W, scl(norm(sub(j.pos, b.W)), b.R));
    autoLandStep(j, dt, b, autoNav.pad, null); onMoon = false; onBody = null; return true; }
  const to = autoNav.to, bi = BODIES.findIndex(b => b.name.toLowerCase() === to);
  let T, vBase = [0, 0, 0], vcap = 2e9, done = false, arrive = null;
  if (bi >= 0 || to === 'deep') {
    if (!j.orb) { T = [j.pos[0], 2e6, j.pos[2]]; vcap = 40000; }
    else if (to === 'deep') { const s = m3world(HOME_B, m3geo(HOME_B, sunDir())); T = add(EC, scl(s, -3e13)); vcap = 3e10; }
    else { const b = BODIES[bi], n = norm(sub(j.pos, b.W)); T = add(b.W, scl(n, b.R + b.appr)); vcap = 2e9;
      if (len(sub(T, j.pos)) < Math.max(3000, b.appr * 0.002)) { done = true; const r = b.R + b.appr; let t = cross(n, [0, 1, 0]); if (len(t) < 0.1) t = cross(n, [1, 0, 0]); arrive = () => { j.vel = scl(norm(t), Math.sqrt(b.GM / r)); msg('In orbit around ' + b.name + ' · ' + Math.round(b.appr / 1000).toLocaleString() + ' km up', '#9fe0a0'); }; } }
  } else if (to === 'artemis' || to === 'ares') {
    if (!j.orb) { T = [j.pos[0], 2e6, j.pos[2]]; vcap = 40000; }
    else {
      const B = basePad(to), body = B.body, n = norm(sub(B.p, body.W)), far = len(sub(j.pos, body.W)) > body.R + body.appr * 1.6;
      if (autoNav.land) { autoLandStep(j, dt, body, B.p, B.site.name); onMoon = false; onBody = null; return true; }
      T = far ? add(body.W, scl(n, body.R + body.appr)) : add(B.p, scl(n, 1500));   // approach from directly above the base, never through the planet
      vcap = far ? 2e9 : Math.max(4000, len(sub(T, j.pos)) / 25);
      if (!far && len(sub(T, j.pos)) < 120) { autoNav.land = true; msg('Over ' + B.site.name + ' · final descent to the landing pad, landing automatically', '#9fe0a0'); }
    }
  } else if (to === 'earth' || (to === 'station' && j.orb)) {
    T = j.orb ? add(EC, [0, RE_F + 400000, 0]) : [j.pos[0], 400000, j.pos[2]];
    if (to === 'earth' && !j.orb && Math.abs(j.pos[1] - 400000) < 3000) { done = true; arrive = () => { const v = Math.sqrt(GM_E / (RE_F + 400000)); const h = norm([j.vel[0], 0, j.vel[2]]); j.vel = len(h) > 0.5 ? scl(h, v) : [v, 0, 0]; j.vel[1] = 0; msg('In Earth orbit · 400 km', '#9fe0a0'); }; }
  } else if (to === 'station') {
    const vdir = qrot(STA.q, [0, 0, -1]), pr = sub(staPort(), j.pos); pr[0] = wrapDx(pr[0]); T = add(j.pos, add(pr, scl(vdir, 150))); vBase = STA.vel; vcap = 40000;
    if (len(sub(T, j.pos)) < 40) { done = true; arrive = () => { j.vel = STA.vel.slice(); j.q = quatFromDir(scl(vdir, -1)); msg('Holding 150 m in front of the docking port · fly in gently, or O for auto-dock', '#9fe0a0'); }; }
  } else if (to === 'roadster') {
    rdInit(); if (!j.orb) { T = [j.pos[0], 2e6, j.pos[2]]; vcap = 40000; } else { T = add(RD.pos, [0, 0, 60]); vcap = 2e9; if (len(sub(T, j.pos)) < 30) { done = true; arrive = () => { j.vel = [0, 0, 0]; j.q = quatFromDir(norm(sub(RD.pos, j.pos))); msg('Parked next to the Roadster · K to step out and float over', '#ff8a8a'); }; } }
  }
  if (done) { autoNav = null; arrive && arrive(); return true; }
  if (j.orb) { T = avoidBodies(j.pos, T); const nb = nearLandable(j.pos, 1e12) || BODIES[0]; let hmin = 1e15; for (const b of BODIES) hmin = Math.min(hmin, len(sub(j.pos, b.W)) - b.R); vcap = Math.min(vcap, Math.max(1500, hmin * 0.8)); }
  const d = sub(T, j.pos), D = len(d), vdes = Math.min(vcap, D / 1.5);
  const vd = add(vBase, scl(d, vdes / Math.max(D, 1)));
  j.vel = add(j.vel, scl(sub(vd, j.vel), 1 - Math.exp(-dt * 2.5)));
  const rv = sub(j.vel, vBase);
  if (len(rv) > 1) j.q = slerp(j.q, quatFromDir(norm(rv)), 1 - Math.exp(-dt * 2));
  j.w = scl(j.w, Math.exp(-dt * 3));
  onMoon = false; onBody = null;
  return true;
}
function orbitInfo(j) {   // Earth orbit apsides from the flat-frame state
  if (j.orb) return null;
  const r = RE_F + j.alt, vr = j.vel[1], vt = Math.hypot(j.vel[0], j.vel[2]), v2 = vr * vr + vt * vt, E = v2 / 2 - GM_E / r;
  if (E >= 0) return { esc: true };
  const a = -GM_E / (2 * E), h = r * vt, e = Math.sqrt(Math.max(0, 1 - h * h / (GM_E * a)));
  return { ap: a * (1 + e) - RE_F, pe: a * (1 - e) - RE_F };
}
function spaceStep(j, dt) {
  spaceInit();
  staStep(dt);
  if (j.crashed) return;
  // docked at the station: ride along
  if (STA.docked) {
    if (keys.KeyU || (j.throttle > 0.6 && keys.ShiftLeft)) { STA.docked = false; j.vel = add(STA.vel, qrot(STA.q, [0, 0, -1.5])); msg('Undocked — backing away from the station', '#9fd4ff'); }
    else { dockedPose(j); j.vel = STA.vel.slice(); j.w = [0, 0, 0]; return; }
  }
  if (!j.onGround && j.gearCmd > 0.5 && j.gear > 0.05 && !j.gearBroken && j.V > j.d.gearSpeed * 0.85 && !j.orb && j.pos[1] - FM.ground(j.pos[0], j.pos[2]) > 12 && j.vel[1] > -2) { j.gearCmd = 0; msg('Gear up (auto)'); }
  if (!j.orb && j.pos[1] > 1.5e6) toOrb(j);
  else if (j.orb && len(sub(j.pos, EC)) - RE_F < 1.2e6) toFlat(j);
  const alt = j.alt;
  // super boost in the atmosphere: keep holding throttle-up at full afterburner (SR-72 and Shuttle only)
  const thrUp = keys.ShiftLeft || keys.ShiftRight;
  airT = j.onGround ? 0 : airT + dt;
  const canBoost = !!(j.d.hyper || j.d.rocket);
  superHold = canBoost && thrUp && j.throttle >= 1.09 && airT > 2 ? superHold + dt : 0;
  if (alt <= 100000) {
    if (superHold > 1) {
      if (j.gearCmd > 0.5) { j.gearCmd = 0; msg('Gear up (auto)'); }
      superBoost = true; spaceBoost = Math.min(spaceBoost + dt * 0.8, 1);
      j.vel = add(j.vel, scl(qrot(j.q, [0, 0, -1]), (30 + 170 * spaceBoost * spaceBoost * (0.4 + 0.6 * smooth(10000, 60000, alt))) * dt));
    } else { superBoost = false; spaceBoost = Math.max(0, spaceBoost - dt * 2); }
  }
  // gravity: Earth (flat frame gets the curvature term; the deep-space frame gets the full vector) and the bodies
  if (!j.orb) { const r = RE_F + alt; j.vel[1] += (j.vel[0] * j.vel[0] + j.vel[2] * j.vel[2]) / r * dt; }
  else { const re = sub(j.pos, EC), r = len(re); j.vel = add(j.vel, scl(re, -GM_E / (r * r * r) * dt)); }
  let near = null, dNear = alt;
  if (j.orb) for (const b of BODIES) { const rv = sub(j.pos, b.W), r = len(rv); if (r < b.R * 60 || r < 6e7) j.vel = add(j.vel, scl(rv, -b.GM / (r * r * r) * dt)); const d = r - b.R; if (d < dNear) { dNear = d; near = b; } }
  // boost: X, B, or full afterburner / full rocket throttle; stronger the farther you are from everything
  if (alt > 100000 && (j.d.hyper || j.d.rocket)) {
    const autoB = (j.d.hyper && j.ab > 0.9) || (j.d.rocket && j.throttle >= 0.99);
    superBoost = !!keys.KeyB || superHold > 1;
    if (keys.KeyX || autoB || superBoost) { spaceBoost = Math.min(spaceBoost + dt * (superBoost ? 1.5 : 0.6), 1); const a = (30 + 2970 * spaceBoost * spaceBoost) * Math.max(1, dNear / 1.5e6) * (superBoost ? 30 : 1); j.vel = add(j.vel, scl(qrot(j.q, [0, 0, -1]), a * dt)); }
    else spaceBoost = Math.max(spaceBoost - dt * 2, 0);
    if (keys.KeyN) j.vel = scl(j.vel, Math.exp(-dt * 1.2));
  }
  if (autoNav && autoNavStep(j, dt)) return;
  if (!j.orb) {
    onMoon = false; onBody = null;
    if (alt > 100000) { const vc = -j.vel[1], vmax = 1500 + 0.03 * alt; if (vc > vmax) j.vel[1] = -Math.max(vmax, vc * Math.exp(-dt * 2.5)); }
    // docking
    if (!STA.docked && alt > 300000) { if (AUTODOCK) autoDockStep(j, dt); tryDock(j); }
    return;
  }
  // approach governor for the nearest body, so you arrive instead of splatting
  if (near) { const rv = sub(j.pos, near.W), rh = norm(rv), vc = -dot(j.vel, rh), vmax = 45 + 0.03 * Math.max(dNear, 0); if (vc > vmax) j.vel = add(j.vel, scl(rh, vc - Math.max(vmax, vc * Math.exp(-dt * 2.5)))); }
  { const rh = norm(sub(j.pos, EC)), vc = -dot(j.vel, rh), vmax = 4000 + 0.03 * alt; if (vc > vmax) j.vel = add(j.vel, scl(rh, vc - Math.max(vmax, vc * Math.exp(-dt * 2.5)))); }
  // surfaces
  if (near) {
    const rv = sub(j.pos, near.W), dmc = len(rv), n = scl(rv, 1 / dmc), hgt = dmc - near.R;
    if (near.surf === 'crush' && hgt < near.crush) { j.crash(near.name === 'Venus' ? 'Crushed and melted in the atmosphere of Venus' : 'Crushed in the clouds of ' + near.name); world.emit({ type: 'boom', pos: j.pos.slice(), size: 2.5, air: true }); return; }
    const clr = j.d.vertical ? j.d.legs[0][2] - j.d.cg[2] + 0.1 : j.d.spacecar ? 0.6 : 3.2;
    if (near.surf === 'land' && hgt < clr) {
      const vn = dot(j.vel, n);
      if (vn < -22) { j.crash('Crashed into ' + (near.name === 'Moon' ? 'the Moon' : near.name)); world.emit({ type: 'boom', pos: j.pos.slice(), size: 2.5, air: true }); return; }
      j.pos = add(near.W, scl(n, near.R + clr));
      if (vn < 0) j.vel = sub(j.vel, scl(n, vn));
      j.vel = scl(j.vel, Math.exp(-dt * 2.5)); j.w = scl(j.w, Math.exp(-dt * 4));
      const up = qrot(j.q, j.d.vertical ? [0, 0, -1] : [0, 1, 0]), ax = cross(up, n), s = len(ax);
      if (s > 1e-4) j.q = qnorm(qmul(qaxis(scl(ax, 1 / s), Math.min(Math.asin(Math.min(s, 1)), dt * 1.5)), j.q));
      if (onBody !== near) msg('Touchdown on ' + (near.name === 'Moon' ? 'the Moon' : near.name) + ' — ' + (near.GM / (near.R * near.R) / 9.81).toFixed(2) + ' g', '#9fd4ff');
      onBody = near; onMoon = near === BODIES[0];
    } else if (hgt > 50) { onBody = null; onMoon = false; }
  }
}
let cat = null, trapped = false;
world.preStep = (dt) => {
  const j = jet;
  cvStep(dt);
  spaceStep(j, dt);
  if (cat) {
    if (cat.state === 'armed') {
      j.w = [0, 0, 0]; j.pos = cvLocal(cat.hold[0], cat.hold[1], cat.hold[2]); j.q = qmul(cvQ(), cat.q); j.vel = CARRIER.vel.slice(); cat.dir = qrot(cvQ(), [0, 0, -1]);
      if (j.throttle >= 0.98 && j.spool > 0.96) { cat.state = 'launch'; cat.dist = 0; msg('Catapult launch!', '#9fd4ff'); audio.burst(0.5, 1500, 200, 2.2); }
    } else {
      const V = len(sub(j.vel, CARRIER.vel));
      j.vel = add(j.vel, scl(cat.dir, 34 * dt)); cat.dist += V * dt;
      if (cat.dist > 96 || V > 92) cat = null;
    }
  }
  if (TER && j.onGround && !cat && j.gear > 0.9) {
    const onDeck = TER.deckH(j.pos[0], j.pos[2]) > 0;
    const lz = cvToLocal(j.pos[0], j.pos[2])[1];
    const rv = onDeck ? sub(j.vel, CARRIER.vel) : j.vel, V = len(rv);
    if (onDeck && !trapped && V > 20 && lz > -30 && lz < 175) { trapped = true; msg('Wire caught — trap!', '#6dff9a'); audio.burst(0.4, 400, 80, 1.2); }
    if (trapped && V > 0.5) j.vel = add(onDeck ? CARRIER.vel : [0, 0, 0], scl(rv, Math.max(0, V - Math.min(V * V / 140 + 6, 48) * dt) / V));
    if (!onDeck) trapped = false;
  } else if (!j.onGround) trapped = false;
};
function spawnCarrier() {
  const j = jet, d = j.d;
  cvStep(0);
  if (d.heli) {
    const [wx, , wz] = cvLocal(-24, 0, 30), h = TER.deckH(wx, wz) + d.cg[1] - d.gear[1].p[1] + 0.02;
    j.pos = [wx, h, wz]; j.q = cvQ(); j.vel = CARRIER.vel.slice(); j.w = [0, 0, 0]; j.throttle = 0; cat = null; trapped = false; return;
  }
  const lx = -2, lz = -48;
  const [wx, , wz] = cvLocal(lx, 0, lz);
  const mg = d.gear[1].p, ng = d.gear[0].p;
  const h = TER.deckH(wx, wz) + d.cg[1] - mg[1] - 0.1;
  const pit = Math.atan2(ng[1] - mg[1], mg[2] - ng[2]) * R2D;
  const qL = FM.qFromEuler(0, -pit, 0);
  j.pos = [wx, h, wz]; j.q = qmul(cvQ(), qL); j.vel = CARRIER.vel.slice(); j.gear = j.gearCmd = 1;
  if (d.flapsOK) j.flaps = j.flapCmd = 0.5;
  cat = { state: 'armed', hold: [lx, h - CARRIER.pos[1], lz], q: qL, dir: qrot(cvQ(), [0, 0, -1]), dist: 0 };
  trapped = false;
}
/* ---------------- game mode: Total War ---------------- */
let war = null;
function placeDrone(d, pos, hdg, spd) { d.pos = pos.slice(); d.hdg = hdg; d.speed = spd; d.center = pos.slice(); d.vel = [Math.sin(hdg) * spd, 0, -Math.cos(hdg) * spd]; d.q = FM.qFromEuler(hdg * R2D, 0, 0); }
function setupWar() {
  war = { wave: 0, pending: 3, allyKills: 0, lost: 0, over: false };
  world.drones = [];
  const e = eulerOf(jet.q), hd = e.hdg * D2R, right = [Math.cos(hd), 0, Math.sin(hd)], back = [-Math.sin(hd), 0, Math.cos(hd)];
  const slots = [[-26, 14], [26, 14], [-52, 30], [52, 30]];
  for (let i = 0; i < 3; i++) {
    const d = new FM.Drone(jet.pos, { side: 'blue', kind: i === 1 ? 'f35' : i === 2 ? 'f35' : 'f22', combat: true });
    placeDrone(d, add(jet.pos, add(scl(right, slots[i][0]), scl(back, slots[i][1]))), hd, Math.max(220, jet.V));
    d.slot = [slots[i][0], (i - 1) * 1.5, slots[i][1]];
    world.drones.push(d);
  }
  war.intro = 0; war.pending = null; camMode = 'intro'; war.cov = Math.max(S.coverage, 0.86); jet.pos[1] = Math.max(10800, FM.ground(jet.pos[0], jet.pos[2]) + 3000); jet.vel = scl(norm(jet.vel), 250);
}
function spawnWave() {
  war.wave++;
  const n = Math.min(10, 1 + war.wave), base = Math.random() * 6.283;
  for (let i = 0; i < n; i++) {
    const a = base + (Math.random() - 0.5) * 0.9, R0 = 20000 + Math.random() * 8000;
    const pos = [jet.pos[0] + Math.sin(a) * R0, clamp(jet.pos[1] + (Math.random() - 0.4) * 3000, 3000, 13500), jet.pos[2] - Math.cos(a) * R0];
    const d = new FM.Drone(jet.pos, { side: 'red', kind: 'su35', combat: true });
    placeDrone(d, add(pos, [(i % 3) * 300, 0, Math.floor(i / 3) * 300]), a + Math.PI, 270);
    d.missiles = Math.min(4, 2 + Math.floor(war.wave / 2)); d.hp = 9 + war.wave;
    world.drones.push(d);
  }
  // reinforcements every third wave
  const allies = world.drones.filter(d => d.side === 'blue' && d.alive).length;
  if (war.wave > 1 && war.wave % 3 === 1 && allies < 4) {
    const d = new FM.Drone(jet.pos, { side: 'blue', kind: Math.random() < 0.5 ? 'f22' : 'f35', combat: true });
    placeDrone(d, add(jet.pos, [(Math.random() - 0.5) * 3000, 300, (Math.random() - 0.5) * 3000]), eulerOf(jet.q).hdg * D2R, 260); world.drones.push(d);
    msg('Reinforcements: a wingman joins you', '#7fd4ff');
  }
  jet.rearm(); jet.flares = 60; jet.hp = Math.min(10, jet.hp + 3);
  msg('WAVE ' + war.wave + ' — ' + n + ' Su-35' + (n > 1 ? 's' : '') + ' inbound · rearmed', '#ff8a6a');
}
function endIntro() {
  if (!war || war.intro == null) return;
  war.intro = null; camMode = 'chase'; camSm = null; war.pending = 3;
  for (const d of world.drones) if (d.side === 'blue') { d.slot = null; d.center = d.pos.slice(); }
  msg('TOTAL WAR — you and 3 wingmen against waves of Su-35s. Survive!', '#ffb04a');
  msg('T lock · Space fire · Q flares · stay alive', '#9fd4ff');
}
function warStep(dt) {
  if (!war || war.over) return;
  if (war.intro == null && war.cov != null) { war.cov = lerp(war.cov, S.coverage, 1 - Math.exp(-dt / 25)); if (Math.abs(war.cov - S.coverage) < 0.005) war.cov = null; }
  if (war.intro != null) {
    war.intro += dt;
    const e = eulerOf(jet.q);
    for (const d of world.drones) if (d.side === 'blue' && d.slot) {
      const t = war.intro, bob = [Math.sin(t * 0.9 + d.id) * 1.2, Math.sin(t * 1.3 + d.id * 2) * 0.8, Math.sin(t * 0.7 + d.id) * 1.5];
      d.pos = add(jet.pos, qrot(jet.q, add([d.slot[0], d.slot[1], d.slot[2]], bob))); d.vel = jet.vel.slice(); d.q = jet.q.slice();
      d.hdg = e.hdg * D2R; d.speed = Math.max(200, jet.V); d.climb = 0; d.bank = 0;
    }
    if (war.intro > 11) endIntro();
    return;
  }
  if (jet.crashed) { war.over = true; msg('SHOT DOWN — you survived to wave ' + war.wave + ' with ' + world.kills + ' kill' + (world.kills === 1 ? '' : 's') + ' · R to restart', '#ff5a48'); return; }
  const red = world.drones.filter(d => d.side === 'red' && d.alive).length;
  if (red === 0) { if (war.pending == null) { war.pending = war.wave ? 7 : 3; if (war.wave) msg('Wave ' + war.wave + ' cleared!', '#9fe0a0'); } war.pending -= dt; if (war.pending <= 0) { war.pending = null; spawnWave(); } }
}
function respawn(mode) {
  EJ = null;
  AST.on = false; LAP = null; BST = null; AUTODOCK = false; STRAND = null;
  if (PARK || plane.key === 'roadster') { PARK = null; RD.flown = false; plane = PLANES[S.plane] || PLANES.f22; }
  if (jet.d !== plane.data) { world.setPlane(plane.data); jet = world.player; jet.mode = S.fcs; }
  autoNav = null; world.wingOrder = 'free'; AWACS.t = 20; AWACS.lastN = 0; atcReset(mode); RADIO.lines.length = 0; try { speechSynthesis.cancel(); } catch (e) { }
  for (let i = DEBRIS.length - 1; i >= 0; i--) if (DEBRIS[i].owner === 'player') DEBRIS.splice(i, 1);
  if (mode !== 'war') war = null;
  lastSpawn = mode;
  world.reset(mode === 'carrier' ? 'runway' : (mode === 'war' || mode === 'station') ? 'air' : mode); jet.mode = S.fcs; cat = null; trapped = false;
  if (mode === 'carrier' && TER && !jet.d.vertical) spawnCarrier();
  if (jet.d.vertical && mode !== 'station' && mode !== 'moon' && mode !== 'war' && TER) spawnStarshipPad();
  if (typeof ckColdStart === 'function') ckColdStart();
  if (mode === 'runway' && IS_ZRH()) { const r = LSZH.rwy[0], th = r.ends[1], hOff = jet.pos[1] - FM.ground(jet.pos[0], jet.pos[2]); const sx = th[0] + r.u[0] * 160, sz = th[1] + r.u[1] * 160; const e = eulerOf(jet.q); jet.pos = [sx, FM.ground(sx, sz) + hOff, sz]; jet.q = qmul(qaxis([0, 1, 0], Math.atan2(-r.u[0], -r.u[1])), FM.qFromEuler(0, e.pitch, 0)); }
  trails.length = 0; parts.length = 0; missileTrails.clear(); droneTrails.clear(); flareTrails.clear();
  camSm = null; mstick = [0, 0]; kb.pitch = kb.roll = kb.yaw = 0; R.histReset = true;
  if (window.__noGeo) msg('Could not load real coastline data — the globe uses placeholder continents', '#ffb04a');
  if (mode === 'war') { world.kills = 0; setupWar(); return; }
  if (mode === 'station') { spaceInit(); if (!STA.pos) staInit(); STA.docked = false; if (jet.d.starship === 1) { jet.d = FM.STARSHIP2; jet.prop = FM.STARSHIP2.prop0; }
    const vdir = qrot(STA.q, [0, 0, -1]); jet.pos = add(staPort(), scl(vdir, 260)); jet.vel = STA.vel.slice(); jet.q = quatFromDir(scl(vdir, -1)); jet.w = [0, 0, 0]; jet.throttle = 0; jet.gear = 0; jet.gearCmd = 0;
    msg('In orbit, 260 m in front of the space station’s docking port · nose toward it, come in slowly · O = auto-dock', '#9fd4ff'); return; }
  if (mode === 'moon') { spaceInit(); if (jet.d.starship === 1) { jet.d = FM.STARSHIP2; jet.prop = FM.STARSHIP2.prop0; }
    const site = MOONF.sites.find(s => s.name === 'Artemis Base'), n = norm(sub(site.W, MOON_W)), Fr = siteFrame(site, BODIES[0]);
    jet.orb = true; jet.pos = add(add(site.W, scl(n, 1500)), scl(Fr.rt, 600)); jet.vel = [0, 0, 0]; jet.w = [0, 0, 0]; jet.throttle = 0;
    jet.q = jet.d.vertical ? quatFromDir(n) : quatFromDir(norm(sub(site.W, jet.pos)));
    msg('1.5 km above Artemis Base on the Moon · land gently near the domes', '#9fd4ff'); return; }
  else if (world.drones.some(d => d.combat)) { world.drones = []; for (let i = 0; i < 4; i++) world.drones.push(new FM.Drone(jet.pos)); }
  if (window.__noReal && mode !== 'station' && !FLAT) msg(IS_ZRH() ? 'Elevation data could not be downloaded — using a built-in Swiss terrain model' : 'Real terrain could not be downloaded — using generated mountains', '#ffb04a');
  if (jet.d.heli) msg(mode === 'air' ? 'Air start — raise the collective (Shift) to about 62% to hold altitude' : (mode === 'carrier' ? 'On the carrier deck' : 'On the pad') + ' — raise the collective with Shift to about 62% to lift off, W/S A/D to move, Q/E to turn', '#9fd4ff');
  else msg(mode === 'air' ? 'Air start' : mode === 'carrier' ? 'On the catapult — go to full throttle (Shift) to launch' : 'On the runway — Shift for throttle, hold at 100% for afterburner', '#9fd4ff');
}
function start(mode) {
  if (typeof mode === 'string' && mode.startsWith('mission:')) { startMission(mode.slice(8)); return; }
  if (MISSION) missionLeave();
  const want = mode === 'zurich' ? 'zurich' : (mode === 'runway' || mode === 'carrier') ? 'oregon' : (S.site || 'oregon');
  if ((S.site || 'oregon') !== want) { S.site = want; S.pending = mode; save(); $('loadStatus') && ($('loadStatus').textContent = 'Travelling to ' + SITES[want].name + '…'); location.reload(); return; }
  if (mode === 'zurich') mode = 'runway';
  if (mode === 'carrier' && S.plane !== 'uh60') { S.plane = 'f35'; syncPlaneUI(); }
  if ((mode === 'station' || mode === 'moon') && S.plane !== 'shuttle' && S.plane !== 'darkstar' && S.plane !== 'starship') { S.plane = 'shuttle'; syncPlaneUI(); }
  if (S.plane === 'f35' && !f35Model) { S.plane = 'f22'; msg('F-35 model could not be loaded', '#ffb04a'); }
  if (S.plane === 'darkstar' && !dsModel) { S.plane = 'f22'; msg('Darkstar model could not be loaded', '#ffb04a'); }
  if (S.plane === 'shuttle' && !stsModel) { S.plane = 'f22'; msg('Shuttle model could not be loaded', '#ffb04a'); }
  if (S.plane === 'starship' && !ssModel) { S.plane = 'f22'; msg('Starship model could not be loaded', '#ffb04a'); }
  if (S.plane === 'uh60' && !uhModel) { S.plane = 'f22'; msg('Black Hawk model could not be loaded', '#ffb04a'); }
  if (S.plane === 'p51' && !p51Model) { S.plane = 'f22'; msg('P-51 model could not be loaded', '#ffb04a'); }
  if (GEN[S.plane] && !GEN[S.plane].m) { msg(PLANES[S.plane].label + ' model could not be loaded', '#ffb04a'); S.plane = 'f22'; }
  if (S.plane === 'yf23' && !yfModel) { S.plane = 'f22'; msg('YF-23 model could not be loaded', '#ffb04a'); }
  if (S.plane === 'af1' && !afModel) { S.plane = 'f22'; msg('Air Force One model could not be loaded', '#ffb04a'); }
  if (S.plane === 'm2000' && !m2kModel) { S.plane = 'f22'; msg('Mirage model could not be loaded', '#ffb04a'); }
  if (S.plane === 'b2' && !b2Model) { S.plane = 'f22'; msg('B-2 model could not be loaded', '#ffb04a'); }
  setPlane(S.plane || 'f22');
  started = true; paused = false; respawn(mode); document.body.classList.add('started');
  $('menu').classList.add('hidden'); $('resumeBtn').hidden = false;
  audio.init(); audio.resume();
}
function syncPlaneUI() { if (!started && jet && plane.key !== (S.plane || 'f22')) setPlane(S.plane || 'f22'); updateShowUI(); }
function ctrlDetect() {
  const el = $('ctrlInfo'); if (!el) return;
  const pads = (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter(p => p && p.connected);
  const s = S.ctrl || 'kbm';
  el.textContent = s === 'kbm' ? 'Mouse moves the stick (click the view to capture it), keyboard works too.' : s === 'kb' ? 'Fly with W/A/S/D and the arrow keys; hold the right mouse button to look around.' :
    pads.length ? 'Detected: ' + pads[0].id.replace(/\(.*?\)/g, '').trim().slice(0, 48) + ' · ' + pads[0].axes.length + ' axes. Keyboard still works.' : 'No ' + (s === 'pad' ? 'gamepad' : 'stick') + ' detected yet: plug it in and press a button.';
}
function cycleCam() { dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV' })); keys.KeyV = false; }
function syncUI() {
  $('wxSel').value = S.weather || 'clear'; $('windDir').value = S.windDir != null ? S.windDir : 250; $('windKt').value = S.windKt != null ? S.windKt : wxP().kt; $('windDirVal').textContent = Math.round($('windDir').value) + '°'; $('windKtVal').textContent = Math.round($('windKt').value) + ' kt';
  $('voiceChk').checked = S.voice !== false; $('realTimeChk').checked = !!S.realTime; $('bigSkyChk').checked = S.bigSky !== false; $('tod').disabled = !!S.realTime;
  $('realSel').value = S.realism || 'sandbox'; FM.CFG.realistic = S.realism === 'realistic';
  $('qSel').value = S.quality; $('cov').value = S.coverage; $('tod').value = S.tod; $('fcsSel').value = S.fcs; $('unitSel').value = S.units;
  $('ctrlSel').value = S.ctrl || (S.mouseStick === false ? 'kb' : 'kbm'); S.ctrl = $('ctrlSel').value; S.mouseStick = S.ctrl === 'kbm';
  $('hotasRow').hidden = S.ctrl !== 'hotas'; $('hThr').value = S.hThr != null ? S.hThr : 2; $('hRud').value = S.hRud != null ? S.hRud : 5; $('hThrInv').checked = !!S.hThrInv; ctrlDetect(); $('invChk').checked = S.invert; $('fuelChk').checked = S.infFuel; $('ammoChk').checked = S.infAmmo;
  $('todVal').textContent = fmtTod(S.tod); $('covVal').textContent = Math.round(S.coverage * 100) + '%';
}
const fmtTod = t => String(Math.floor(t)).padStart(2, '0') + ':' + String(Math.round((t % 1) * 60)).padStart(2, '0');
function bindUI() {
  $('wxSel').onchange = e => { S.weather = e.target.value; const P = wxP(); S.windKt = P.kt; S.coverage = P.cov; save(); syncUI(); };
  $('windDir').oninput = e => { S.windDir = +e.target.value; $('windDirVal').textContent = Math.round(S.windDir) + '°'; save(); };
  $('windKt').oninput = e => { S.windKt = +e.target.value; $('windKtVal').textContent = Math.round(S.windKt) + ' kt'; save(); };
  $('voiceChk').onchange = e => { S.voice = e.target.checked; save(); };
  $('realTimeChk').onchange = e => { S.realTime = e.target.checked; save(); syncUI(); };
  $('bigSkyChk').onchange = e => { S.bigSky = e.target.checked; save(); };
  $('charSel').value = S.char || 'astro'; $('camoSel').value = S.camo || 'fleck';
  $('charSel').onchange = e => { S.char = e.target.value; save(); };
  $('camoSel').onchange = e => { S.camo = e.target.value; save(); applyCamo(); };
  $('realSel').onchange = e => { S.realism = e.target.value; FM.CFG.realistic = S.realism === 'realistic'; save(); };
  $('qSel').onchange = e => { S.quality = e.target.value; autoQ = 3; applyQuality(); save(); };
  $('cov').oninput = e => { S.coverage = +e.target.value; $('covVal').textContent = Math.round(S.coverage * 100) + '%'; save(); };
  $('tod').oninput = e => { S.tod = +e.target.value; $('todVal').textContent = fmtTod(S.tod); save(); };
  $('tod').onchange = () => R.computeTerrainLight(sunDir(), DEBUG ? 256 : 1024);
  $('fcsSel').onchange = e => { S.fcs = jet.mode = e.target.value; save(); };
  $('unitSel').onchange = e => { S.units = e.target.value; save(); };
  $('ctrlSel').onchange = e => { S.ctrl = e.target.value; S.mouseStick = S.ctrl === 'kbm'; if (!S.mouseStick && document.pointerLockElement) document.exitPointerLock(); save(); syncUI(); };
  $('hThr').onchange = e => { S.hThr = +e.target.value; save(); }; $('hRud').onchange = e => { S.hRud = +e.target.value; save(); }; $('hThrInv').onchange = e => { S.hThrInv = e.target.checked; save(); };
  addEventListener('gamepadconnected', ctrlDetect); addEventListener('gamepaddisconnected', ctrlDetect);
  $('invChk').onchange = e => { S.invert = e.target.checked; save(); };
  $('fuelChk').onchange = e => { S.infFuel = e.target.checked; save(); };
  $('ammoChk').onchange = e => { S.infAmmo = e.target.checked; save(); };
  $('campBtn').onclick = () => { buildCampaignUI(); $('campaign').classList.remove('hidden'); $('brief').classList.add('hidden'); $('campList').classList.remove('hidden'); };
  $('campClose').onclick = () => $('campaign').classList.add('hidden');
  $('briefBack').onclick = () => { $('brief').classList.add('hidden'); $('campList').classList.remove('hidden'); };
  $('mEndRetry').onclick = () => { $('mEnd').classList.add('hidden'); const id = MISSION && MISSION.def.id; if (id) startMission(id); };
  $('mEndNext').onclick = () => { $('mEnd').classList.add('hidden'); const i = MISSIONS.indexOf(MISSION.def); if (MISSIONS[i + 1]) startMission(MISSIONS[i + 1].id); };
  $('mEndMenu').onclick = () => { $('mEnd').classList.add('hidden'); missionLeave(); paused = true; $('menu').classList.remove('hidden'); };
  $('prevPlane').onclick = () => showStep(-1); $('nextPlane').onclick = () => showStep(1);
  if (!planeReady(S.plane || 'f22')) S.plane = 'f22';
  setPlane(S.plane || 'f22'); updateShowUI();
  syncPlaneUI();
  $('runwayBtn').onclick = () => start('runway');
  $('airBtn').onclick = () => start('air');
  $('carrierBtn').onclick = () => start('carrier');
  $('warBtn').onclick = () => start('war');
  $('zurichBtn').onclick = () => start('zurich');
  $('stationBtn').onclick = () => start('station');
  $('resumeBtn').onclick = () => togglePause();
}

/* ---------------- boot ---------------- */
async function boot() {
  const status = $('loadStatus'), bar = $('loadBar');
  try {
    R.init(canvas);
    resize();
    status.textContent = 'Loading F-22 model…';
    let res = ON_GH ? await fetch('f22.glb').catch(() => null) : await fetch('/_blob/e12663d1f123407ced32e54bec520a1a').catch(() => null);
    if (!res || !res.ok) res = await fetch(ON_GH ? '/_blob/e12663d1f123407ced32e54bec520a1a' : 'f22.glb');
    if (!res.ok) throw new Error('Could not load the F-22 model (' + res.status + ')');
    const total = +res.headers.get('content-length') || 14886344;
    const reader = res.body.getReader(); const chunks = []; let got = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; bar.style.width = (got / total * 60) + '%'; }
    const buf = new Uint8Array(got); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
    status.textContent = 'Preparing textures…';
    await R.loadGLB(buf.buffer, p => { bar.style.width = (60 + p * 25) + '%'; });
    status.textContent = 'Generating volumetric clouds…';
    await new Promise(r => setTimeout(r, 30));
    R.genNoise(DEBUG ? 64 : 128, 32);
    status.textContent = 'Loading Earth coastlines…';
    const geo = await loadGeodata();
    { const mk = drawLandMask(geo); R.buildEarth(mk, GB); try { R.setNightLights(buildNightLights(mk)); window.__nl = 1; } catch (e) { window.__nl = String(e); } }
    if (!geo) { console.warn('coastline data unavailable — synthetic continents'); window.__noGeo = true; }
    status.textContent = 'Downloading real terrain…';
    R.coast = (S.site || 'oregon') === 'oregon' ? 1 : 0;
    R.flat = FLAT;
    if (!FLAT) loadOSM().catch(e => console.warn('OSM failed', e));
    if (FLAT) { REAL = null; R.realHM = null; window.__terrainInfo = 'flat white floor'; } else try { await loadRealTerrain(status); window.__terrainInfo = 'real elevation data'; } catch (e) {
      console.warn('real terrain unavailable', e); REAL = null; R.realHM = null; window.__noReal = true; window.__terrainInfo = 'download failed — ' + e.message;
      if (IS_ZRH()) { try { await loadRealTerrain(status, true); window.__terrainInfo = 'elevation download failed, using a built-in Swiss terrain model (lakes, rivers and cities are real) — ' + e.message; } catch (e2) { console.warn(e2); } }
    }
    status.textContent = 'Building mountains…';
    await new Promise(r => setTimeout(r, 30));
    setupTerrain();
    R.computeTerrainLight(sunDir(), DEBUG ? 256 : 1024);
    status.textContent = 'Planting forests…';
    try {
      const fetchAny = async (urls) => { if (ON_GH) urls = urls.slice().sort((a, b) => a.startsWith('/_blob') - b.startsWith('/_blob')); for (const u of urls) { try { const r = await fetch(u); if (r.ok) return r; } catch (e) { } } return null; };
      const [tr, am, cc, bb] = await Promise.all([Promise.resolve(null), fetchAny(ASSET.aim9), fetchAny(ASSET.concrete), fetchAny(ASSET.b2)]);
      if (bb) b2Model = await R.loadGLB(await bb.arrayBuffer(), null, false);
      const [sr, cr, fr] = await Promise.all([fetchAny(ASSET.su35), fetchAny(ASSET.cvn), fetchAny(ASSET.f35)]);
      if (fr) f35Model = await R.loadGLB(await fr.arrayBuffer(), null, false);
      const st2 = FLAT ? null : await fetchAny(ASSET.sts); if (st2) stsModel = await R.loadGLB(await st2.arrayBuffer(), null, false);
      const pp2 = await fetchAny(ASSET.props); if (pp2) propsModel = await R.loadGLB(await pp2.arrayBuffer(), null, false);
      { const [a1, a2, a3, a4, a5] = await Promise.all([FLAT ? null : fetchAny(ASSET.iss), fetchAny(ASSET.astro), fetchAny(ASSET.uh60), fetchAny(ASSET.ddg), fetchAny(ASSET.wake)]);
        if (a5) wakeModel = await R.loadGLB(await a5.arrayBuffer(), null, false);
        const a6 = FLAT ? null : await fetchAny(ASSET.starship); if (a6) ssModel = await R.loadGLB(await a6.arrayBuffer(), null, false);
        if (a1) issModel = await R.loadGLB(await a1.arrayBuffer(), null, false);
        if (a2) astroModel = await R.loadGLB(await a2.arrayBuffer(), null, false);
        loadOperator(fetchAny);   // in the background: the 11 MB operator must not hold up the start
        if (a3) uhModel = await R.loadGLB(await a3.arrayBuffer(), null, false);
        if (a4) ddgModel = await R.loadGLB(await a4.arrayBuffer(), null, false); }
      if (IS_ZRH()) { const zz = await fetchAny(ASSET.zrh); if (zz) zrhModel = await R.loadGLB(await zz.arrayBuffer(), null, false); }
      const gm2 = await fetchAny(ASSET.gear); if (gm2) gearModel = await R.loadGLB(await gm2.arrayBuffer(), null, false);
      const [p5, m2] = FLAT ? [null, null] : await Promise.all([fetchAny(ASSET.p51), fetchAny(ASSET.m2k)]);
      if (p5) p51Model = await R.loadGLB(await p5.arrayBuffer(), null, false);
      if (m2) m2kModel = await R.loadGLB(await m2.arrayBuffer(), null, false);
      const [y2, a1] = FLAT ? [null, null] : await Promise.all([fetchAny(ASSET.yf23), fetchAny(ASSET.af1)]);
      if (y2) yfModel = await R.loadGLB(await y2.arrayBuffer(), null, false);
      if (a1) afModel = await R.loadGLB(await a1.arrayBuffer(), null, false);
      for (const k of Object.keys(GEN)) { if (FLAT && !PLANE_ORDER.includes(k)) continue; const r2 = await fetchAny(ASSET[k]); if (r2) GEN[k].m = await R.loadGLB(await r2.arrayBuffer(), null, false); }
      const ds2 = FLAT ? null : await fetchAny(ASSET.ds); if (ds2) dsModel = await R.loadGLB(await ds2.arrayBuffer(), null, false);
      if (sr) su35Model = await R.loadGLB(await sr.arrayBuffer(), null, false);
      if (cr) cvnModel = await R.loadGLB(await cr.arrayBuffer(), null, false);
      if (cc) R.setConcrete(await R.loadTexture(await cc.blob()));
      if (am) aim9Model = await R.loadGLB(await am.arrayBuffer(), null, false);
      if (tr) {
        treeModel = await R.loadGLB(await tr.arrayBuffer(), null, false);
        const node = n => treeModel.nodes.find(x => x.name === n);
        const types = TREE_NAMES.map(nm => {
          const leaf = node(nm + '_leaf'), bark = node(nm + '_bark');
          const acc = treeModel.json.accessors[treeModel.json.meshes[treeModel.json.nodes.find(x => x.name === nm + '_leaf').mesh].primitives[0].attributes.POSITION];
          const asp = 2 * Math.max(Math.abs(acc.min[0]), Math.abs(acc.max[0]), Math.abs(acc.min[2]), Math.abs(acc.max[2]));
          return { leaf, bark, asp };
        });
        R.bakeTrees(treeModel, types);
      }
    } catch (e) { console.warn('optional assets failed', e); }
    bar.style.width = '100%';
    jet.mode = S.fcs;
    camPos = [30, 6, 1280];
    $('loading').classList.add('hidden'); $('choices').classList.remove('hidden');
    syncUI(); bindUI();
    requestAnimationFrame(frame);
    $('siteName') && ($('siteName').textContent = GEO0.name);
    if ($('terrainInfo')) { $('terrainInfo').textContent = GEO0.name + ' · terrain: ' + window.__terrainInfo; $('terrainInfo').style.color = window.__noReal ? '#ffb04a' : '#9fe0a0'; }
    if (S.pending) { const pm = S.pending; delete S.pending; save(); setTimeout(() => start(pm), 50); }
    window.__game = { get EJ() { return EJ; }, get sunW() { return lastSunW; }, get zrh() { return [!!zrhModel, ZRH_PL && ZRH_PL.slice(3,5).map(l=>[l.pre,l.p.map(v=>v|0), FM.ground(l.p[0],l.p[2])|0]), zrhModel && zrhModel.nodes.length, camPos.map(v=>v|0)]; }, startMission, get MISSION() { return MISSION; }, ATC, activeEnd, atcRequest, DEBRIS, nukeDetonate, nukes, get war() { return war; }, get BODIES() { return BODIES; }, get MOONF() { return MOONF; }, get CARRIER() { return CARRIER; }, switchPlane(k) { setPlane(k); respawn('runway'); }, STORM, get autoNav() { return autoNav; }, PLANES, ESCORTS, cvLocal, get MARSF() { return MARSF; }, get AST() { return AST; }, get propsModel() { return propsModel; }, get b2Model() { return !!b2Model; }, STA, warSpawn: () => spawnWave(), space: { get MOON_W() { return MOON_W; }, sunDir, quatFromDir, get moonRel() { return lastMoonRel; }, get onMoon() { return onMoon; }, get sb() { return [superBoost, superHold, spaceBoost]; }, toOrb, toFlat, MOON_R }, landAtJS, geoOf, world, get jet() { return jet; }, S, setZoom: z => zoom = z, ter: () => ({ TER, forestMask, treeInst }), explosion, get camMode() { return camMode; }, set camMode(v) { camMode = v; }, start, keys, inp, look, setTime: t => time = t, R };
  } catch (e) {
    console.error(e);
    status.textContent = 'Error: ' + e.message; status.style.color = '#ff8a7a';
  }
}
/* STRATOVANT — cockpits: a live instrument panel drawn into the 3D cockpit, clickable switches and engine start-up.
   Jets get three glass displays (engine, flight, radar/stores); the P-51 gets round steam gauges and a switch strip.
   In Realistic mode a runway start is a cold start: work the switches in order, or press X to run the start-up for you. */
const CK = {
  canvas: document.createElement('canvas'), model: null, frame: 0, sw: {}, hold: null, seq: null, coolant: 80, oil: 70, primed: 0, jfs: 0, msg: '', msgT: 0,
  spec: {
    p51: { c: [0, 1.26, -0.3], w: 0.36, h: 0.168, tilt: 10, style: 'steam', emis: 0.0 },
    f35: { c: [0, 0.6, -7.38], w: 0.6, h: 0.2, tilt: 22, style: 'glass', emis: 0.04 },
    m2000: { c: [0, 2.5, -7.22], w: 0.5, h: 0.19, tilt: 22, style: 'glass', emis: 0.04 },
    efa: { c: [0, 0.88, -7.1], w: 0.48, h: 0.17, tilt: 22, style: 'glass', emis: 0.04 },
    f15: { c: [0, 1.05, -10.02], w: 0.5, h: 0.18, tilt: 22, style: 'glass', emis: 0.04 },
    yf23: { c: [0, 0.78, -7.18], w: 0.5, h: 0.18, tilt: 22, style: 'glass', emis: 0.04 },
    // af1: the 747 model has its own detailed flight deck, so no overlay panel
    b2: { c: [-0.55, 0.77, -6.2], w: 0.5, h: 0.18, tilt: 22, style: 'glass', emis: 0.04 },
    darkstar: { c: [0, 0.93, -9.42], w: 0.34, h: 0.12, tilt: 22, style: 'glass', emis: 0.04 },
    // shuttle: the orbiter model has its own instrument panels
  }
};
CK.canvas.width = 1024; CK.canvas.height = 384;
const cx2 = CK.canvas.getContext('2d');

/* ---------- engine state ---------- */
function ckColdStart() {   // called on respawn
  if (isF22()) { if (lastSpawn === 'runway') f22Cold(); else f22Hot(); CK.seq = null; return; }
  jet.engFrac = null;
  CK.sw = { batt: false, pump: false, mags: false, jfs: false };
  CK.primed = 0; CK.jfs = 0; CK.seq = null; CK.coolant = 80; CK.oil = 70;
  const cold = FM.CFG.realistic && lastSpawn === 'runway' && !jet.d.rocket;
  jet.engineOn = !cold; jet.engineStart = 0;
  if (cold && jet.d.heli) jet.rotor = 0;
  if (cold) { jet.spool = 0; jet.throttle = 0; CK.sw = { batt: false, pump: false, mags: false, jfs: false }; ckSay('Cold and dark. Start the engine: click the switches left to right, or press X.'); }
  else CK.sw = { batt: true, pump: true, mags: true, jfs: false };
}
function ckSay(s) { CK.msg = s; CK.msgT = 7; msg(s, '#ffd27a'); }
function ckSwitch(id, down) {
  const pist = !!jet.d.propPower;
  audio.click();
  if (id === 'batt' && down) { CK.sw.batt = !CK.sw.batt; if (CK.sw.batt) audio.beep(400, 0.25, 0.02); }
  else if (id === 'pump' && down) CK.sw.pump = !CK.sw.pump;
  else if (id === 'mags' && down) CK.sw.mags = !CK.sw.mags;
  else if (id === 'primer') CK.hold = down ? 'primer' : null;
  else if (id === 'starter') CK.hold = down ? 'starter' : null;
  else if (id === 'jfs' && down) { if (!CK.sw.batt) { ckSay('No power — battery first'); return; } CK.sw.jfs = !CK.sw.jfs; }
  else if (id === 'eng' && down) {
    if (!CK.sw.batt) { ckSay('No power — battery first'); return; }
    if (!pist && CK.jfs < 1) { ckSay('JFS not ready yet — start the jet fuel starter first'); return; }
    if (!jet.engineOn) { jet.engineStart = 1; ckSay('Engine start — spooling up'); }
  }
}
function ckAutoStart() {
  if (isF22()) { f22Auto(); return; }
  if (jet.engineOn || CK.seq) return;
  const pist = !!jet.d.propPower;
  CK.seq = pist ? [['batt', 0.6], ['pump', 0.8], ['mags', 0.8], ['primer', 2.2, true], ['starter', 3.5, true]] : [['batt', 0.6], ['jfs', 4.5], ['eng', 1]];
  CK.seqT = 0; CK.seqI = 0;
  ckSay('Running the start-up checklist…');
}
function ckStep(dt) {
  if (!started || paused) return;
  if (isF22()) { f22Step(dt); if (CK.msgT > 0) CK.msgT -= dt; return; }
  const pist = !!jet.d.propPower;
  // scripted checklist (X)
  if (CK.seq) {
    CK.seqT -= dt;
    if (CK.seqT <= 0) {
      if (CK.held) { ckSwitch(CK.held, false); CK.held = null; }
      const s = CK.seq[CK.seqI++];
      if (!s) CK.seq = null;
      else { ckSwitch(s[0], true); CK.seqT = s[1]; if (s[2]) CK.held = s[0]; }
    }
  }
  if (pist) {
    if (CK.hold === 'primer' && CK.sw.batt && CK.sw.pump) CK.primed = Math.min(1.5, CK.primed + dt / 1.5);
    if (CK.hold === 'starter' && !jet.engineOn) {
      if (!CK.sw.batt) { if (!CK.warned) { ckSay('Starter dead — battery is off'); CK.warned = true; } }
      else {
        jet.engineStart = 0.5; CK.crank = (CK.crank || 0) + dt;
        if (Math.random() < dt * 9) audio.burst(0.12, 500, 80, 0.08);
        if (CK.crank > 2.2) {
          if (CK.sw.mags && CK.sw.pump && CK.primed > 0.5) { jet.engineOn = true; jet.engineStart = 0; jet.throttle = Math.max(jet.throttle, 0.12); audio.boom(0.35); ckSay('Engine running — Merlin caught'); CK.crank = 0; }
          else if (CK.crank > 6) { ckSay(!CK.sw.mags ? 'Won\'t fire — magnetos are off' : !CK.sw.pump ? 'Won\'t fire — no fuel pressure, boost pump off' : 'Won\'t fire — prime the engine first'); CK.crank = 0; CK.hold = null; }
        }
      }
    } else { CK.crank = 0; if (!jet.engineOn) jet.engineStart = 0; CK.warned = false; }
    // shutting the magnetos or the fuel off kills the engine
    if (jet.engineOn && (!CK.sw.mags || (!CK.sw.pump && jet.alt > 2000 && FM.CFG.realistic))) { if (!CK.sw.mags) { jet.engineOn = false; ckSay('Engine stopped — magnetos off'); } }
    // coolant: hot at high power and low airspeed (long ground runs overheat a Merlin)
    const tgt = jet.engineOn ? 75 + 55 * clamp(jet.throttle, 0, 1) * (1 - clamp(jet.V / 110, 0, 0.8)) : 15 + (CK.coolant - 15) * 0.999;
    CK.coolant += (tgt - CK.coolant) * Math.min(1, dt / 25);
    CK.oil = jet.engineOn ? 70 + 10 * jet.throttle : Math.max(0, CK.oil - dt * 20);
    if (FM.CFG.realistic && CK.coolant > 121 && jet.engineOn) { jet.dmg.engine = Math.min(1, jet.dmg.engine + dt * 0.01); if (!CK.hotWarn) { CK.hotWarn = true; ckSay('Coolant over 121 °C — the engine is cooking. Get some airflow or reduce power'); } }
    if (CK.coolant < 110) CK.hotWarn = false;
  } else {
    if (CK.sw.jfs) CK.jfs = Math.min(1, CK.jfs + dt / 4); else CK.jfs = Math.max(0, CK.jfs - dt / 3);
    if (jet.engineStart > 0 && !jet.engineOn) {
      if (Math.random() < dt * 3) audio.beep(300 + jet.spool * 1500, 0.15, 0.01);
      if (jet.spool >= 0.6) { jet.engineOn = true; jet.engineStart = 0; CK.sw.jfs = false; ckSay('Engine at idle — JFS off. Ready for takeoff'); }
    }
  }
  if (CK.msgT > 0) CK.msgT -= dt;
}

/* ---------- drawing helpers ---------- */
const C2 = cx2;
function dial(x, y, r, v, a0, a1, lo, hi, label, ticks, sub) {
  const g = C2;
  g.save(); g.translate(x, y);
  g.fillStyle = '#0c0d0e'; g.beginPath(); g.arc(0, 0, r + 6, 0, 6.283); g.fill();
  g.strokeStyle = '#6a6c6e'; g.lineWidth = 3; g.stroke();
  g.fillStyle = '#121416'; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
  g.strokeStyle = '#e8e4d8'; g.fillStyle = '#e8e4d8'; g.lineWidth = 2; g.font = '600 ' + Math.round(r * 0.2) + 'px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const A = t => a0 + (a1 - a0) * t;
  (ticks || []).forEach(([t, lab]) => { const a = A(t); g.beginPath(); g.moveTo(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86); g.lineTo(Math.cos(a) * r * 0.98, Math.sin(a) * r * 0.98); g.stroke(); if (lab != null) g.fillText(lab, Math.cos(a) * r * 0.68, Math.sin(a) * r * 0.68); });
  g.font = '600 ' + Math.round(r * 0.17) + 'px "Barlow Condensed", sans-serif'; g.fillStyle = '#bdb8a8'; g.fillText(label, 0, r * 0.36);
  if (sub) { g.font = '500 ' + Math.round(r * 0.14) + 'px "Barlow Condensed", sans-serif'; g.fillText(sub, 0, -r * 0.34); }
  const a = A(clamp((v - lo) / (hi - lo), 0, 1));
  g.strokeStyle = '#f2efe6'; g.lineWidth = 3.5; g.beginPath(); g.moveTo(-Math.cos(a) * r * 0.15, -Math.sin(a) * r * 0.15); g.lineTo(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85); g.stroke();
  g.fillStyle = '#333'; g.beginPath(); g.arc(0, 0, r * 0.08, 0, 6.283); g.fill();
  g.restore();
}
const tk = (n, labs) => Array.from({ length: n + 1 }, (_, i) => [i / n, labs ? labs(i) : null]);
function horizon(x, y, w, h, pitch, roll, round) {
  const g = C2; g.save(); g.beginPath(); if (round) g.arc(x, y, w / 2, 0, 6.283); else g.rect(x - w / 2, y - h / 2, w, h); g.clip();
  g.translate(x, y); g.rotate(-roll);
  const ppd = h / 50, off = pitch * R2D * ppd;
  g.fillStyle = '#2f7bc8'; g.fillRect(-w * 2, -h * 3 + off, w * 4, h * 3); g.fillStyle = '#7a5532'; g.fillRect(-w * 2, off, w * 4, h * 3);
  g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-w * 2, off); g.lineTo(w * 2, off); g.stroke();
  g.fillStyle = '#fff'; g.font = '600 13px "Barlow Condensed", sans-serif'; g.textAlign = 'right'; g.textBaseline = 'middle';
  for (let p = -30; p <= 30; p += 10) { if (!p) continue; const yy = off - p * ppd; g.beginPath(); g.moveTo(-w * 0.18, yy); g.lineTo(w * 0.18, yy); g.stroke(); g.fillText(Math.abs(p), -w * 0.2, yy); }
  g.restore();
  g.save(); g.strokeStyle = '#ffd34a'; g.lineWidth = 4; g.beginPath(); g.moveTo(x - w * 0.3, y); g.lineTo(x - w * 0.08, y); g.lineTo(x - w * 0.05, y + 8); g.moveTo(x + w * 0.3, y); g.lineTo(x + w * 0.08, y); g.lineTo(x + w * 0.05, y + 8); g.stroke(); g.restore();
}

/* ---------- switch hit boxes (canvas pixels) ---------- */
function ckSwitches() {
  if (jet.d.propPower) return [
    { id: 'batt', x: 40, y: 318, w: 120, h: 52, label: 'BATTERY', on: CK.sw.batt },
    { id: 'pump', x: 180, y: 318, w: 120, h: 52, label: 'FUEL BOOST', on: CK.sw.pump },
    { id: 'mags', x: 320, y: 318, w: 120, h: 52, label: 'MAGNETOS', on: CK.sw.mags },
    { id: 'primer', x: 460, y: 318, w: 120, h: 52, label: 'PRIMER', on: CK.hold === 'primer', btn: true },
    { id: 'starter', x: 600, y: 318, w: 120, h: 52, label: 'STARTER', on: CK.hold === 'starter', btn: true }];
  return [
    { id: 'batt', x: 28, y: 340, w: 100, h: 36, label: 'BATT', on: CK.sw.batt },
    { id: 'jfs', x: 140, y: 340, w: 100, h: 36, label: 'JFS', on: CK.sw.jfs || CK.jfs >= 1 },
    { id: 'eng', x: 252, y: 340, w: 110, h: 36, label: 'ENG START', on: jet.engineStart > 0 || jet.engineOn }];
}
function drawSwitch(s) {
  const g = C2;
  g.fillStyle = '#1a1b1c'; g.fillRect(s.x, s.y, s.w, s.h); g.strokeStyle = '#55585a'; g.lineWidth = 2; g.strokeRect(s.x, s.y, s.w, s.h);
  g.fillStyle = s.on ? (s.btn ? '#ffb43a' : '#6dff8a') : '#3a3c3e'; g.beginPath(); g.arc(s.x + 16, s.y + s.h / 2, 7, 0, 6.283); g.fill();
  g.fillStyle = '#e8e4d8'; g.font = '600 ' + (s.h > 40 ? 17 : 15) + 'px "Barlow Condensed", sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText(s.label, s.x + 30, s.y + s.h / 2 - (s.btn ? 0 : 0));
  if (!s.btn) { g.font = '500 12px "Barlow Condensed", sans-serif'; g.fillStyle = '#9a968a'; g.fillText(s.on ? 'ON' : 'OFF', s.x + s.w - 30, s.y + s.h / 2); }
}

/* ---------- P-51 steam gauges ---------- */
function drawSteam() {
  const g = C2, W = 1024, H = 384;
  g.fillStyle = '#1b1c1d'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#232425'; for (let i = 0; i < 8; i++) g.fillRect(0, i * 48, W, 1);
  const eas = jet.V * Math.sqrt(atm(jet.alt).sigma), mph = eas * 2.237, ft = jet.alt * 3.281, eu = eulerOf(jet.q);
  const rpm = jet.engineOn ? 1200 + 1800 * clamp(jet.throttle, 0, 1) : (jet.engineStart > 0 ? 300 + Math.random() * 100 : 0);
  const map = jet.engineOn ? (14 + 47 * clamp(jet.throttle, 0, 1)) * (jet.alt < 7600 ? 1 : atm(jet.alt).sigma / atm(7600).sigma) : 29.9 * atm(jet.alt).sigma ** 0.9;
  const R0 = 62, y1 = 82, y2 = 236;
  dial(90, y1, R0, mph, 2.36, 2.36 + 5.5, 0, 500, 'AIRSPEED', tk(10, i => i % 2 ? null : i * 50), 'MPH');
  horizon(250, y1, 124, 124, eu.pitch, eu.roll, true); g.strokeStyle = '#6a6c6e'; g.lineWidth = 6; g.beginPath(); g.arc(250, y1, 66, 0, 6.283); g.stroke();
  dial(410, y1, R0, (ft % 1000), -Math.PI / 2, Math.PI * 1.5, 0, 1000, 'ALTITUDE', tk(10, i => i < 10 ? i : null), Math.round(ft).toLocaleString() + ' FT');
  dial(570, y1, R0, rpm, 2.36, 2.36 + 4.7, 0, 3500, 'TACHOMETER', tk(7, i => i * 5), 'RPM ×100');
  dial(730, y1, R0, map, 2.36, 2.36 + 4.7, 10, 75, 'MANIFOLD', tk(13, i => i % 2 ? null : 10 + i * 5), 'IN. HG');
  // second row
  const turn = (jet.w ? -jet.w[2] : 0);
  dial(90, y2, R0, clamp(turn * 8, -1, 1), Math.PI * 1.25, Math.PI * 1.75, -1, 1, 'TURN', [[0, 'L'], [0.5, null], [1, 'R']]);
  g.fillStyle = '#e8e4d8'; g.beginPath(); g.arc(90 + clamp(jet.beta * 400, -40, 40), y2 + 28, 8, 0, 6.283); g.fill();
  const fq = qrot(jet.q, [0, 0, -1]), hdg = (Math.atan2(fq[0], -fq[2]) * R2D + 360) % 360;
  dial(250, y2, R0, 0, -Math.PI / 2, -Math.PI / 2, 0, 1, 'DIRECTIONAL', [], String(Math.round(hdg)).padStart(3, '0') + '°');
  g.save(); g.translate(250, y2); g.rotate(-hdg * D2R); g.fillStyle = '#e8e4d8'; g.font = '600 13px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; for (let i = 0; i < 12; i++) { g.save(); g.rotate(i * Math.PI / 6); g.fillText(['N', '3', '6', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33'][i], 0, -46); g.restore(); } g.restore();
  dial(410, y2, R0, clamp(jet.vel[1] * 196.85, -6000, 6000), Math.PI, Math.PI * 3, -6000, 6000, 'CLIMB', tk(12, i => i % 2 ? null : Math.abs(i - 6)), 'FT/MIN ×1000');
  dial(570, y2, R0, CK.coolant, 2.36, 2.36 + 4.7, 0, 150, 'COOLANT', tk(6, i => i * 25), '°C');
  dial(730, y2, R0, (world.infFuel ? jet.d.fuelMax : jet.fuel) / 0.72 / 3.785, 2.36, 2.36 + 4.7, 0, 270, 'FUEL', tk(6, i => i * 45), 'U.S. GAL');
  // right column: oil, gear, flaps
  dial(890, y1, R0 * 0.8, CK.oil, 2.36, 2.36 + 4.7, 0, 120, 'OIL', tk(6, i => i * 20), 'PSI');
  g.fillStyle = '#121416'; g.fillRect(830, 180, 120, 110); g.strokeStyle = '#55585a'; g.strokeRect(830, 180, 120, 110);
  g.fillStyle = '#bdb8a8'; g.font = '600 15px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.fillText('GEAR', 890, 198);
  const gl = (x, on, tr) => { g.fillStyle = tr ? '#ff5a3a' : on ? '#5dff7a' : '#333'; g.beginPath(); g.arc(x, 222, 9, 0, 6.283); g.fill(); };
  const tr = jet.gear > 0.02 && jet.gear < 0.98;
  gl(860, jet.gear > 0.98 && !jet.gearLeg[1], tr || jet.gearLeg[1]); gl(890, jet.gear > 0.98 && !jet.gearLeg[0], tr || jet.gearLeg[0]); gl(920, jet.gear > 0.98 && !jet.gearLeg[2], tr || jet.gearLeg[2]);
  g.fillStyle = '#bdb8a8'; g.fillText('FLAPS ' + Math.round(jet.flaps * 50) + '°', 890, 258);
  g.fillText(jet.engineOn ? 'ENGINE RUN' : 'ENGINE OFF', 890, 280);
  ckSwitches().forEach(drawSwitch);
  g.fillStyle = '#9a968a'; g.font = '500 14px "Barlow Condensed", sans-serif'; g.textAlign = 'left'; g.fillText('X — auto start-up', 760, 344); g.fillText('Hold PRIMER, then hold STARTER', 760, 364);
}

/* ---------- glass cockpit ---------- */
function mfdFrame(x, y, w, h, title) {
  const g = C2;
  g.fillStyle = '#16181a'; g.fillRect(x - 10, y - 10, w + 20, h + 20);
  g.fillStyle = '#05080a'; g.fillRect(x, y, w, h);
  g.fillStyle = '#9ab'; g.font = '600 13px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(title, x + w / 2, y + 10);
  for (let i = 0; i < 5; i++) { g.fillStyle = '#2a2d30'; g.fillRect(x + 20 + i * (w - 40) / 4 - 12, y + h + 2, 24, 7); }
}
function drawGlass() {
  const g = C2, W = 1024, H = 384;
  g.fillStyle = '#25282b'; g.fillRect(0, 0, W, H);
  const powered = jet.engineOn || CK.sw.batt;
  const mw = 312, mh = 300, ys = 14;
  const xs = [26, 356, 686];
  mfdFrame(xs[0], ys, mw, mh, 'ENGINE · FUEL'); mfdFrame(xs[1], ys, mw, mh, 'PRIMARY FLIGHT'); mfdFrame(xs[2], ys, mw, mh, 'RADAR · STORES');
  if (!powered) { ckSwitches().forEach(drawSwitch); g.fillStyle = '#9a968a'; g.font = '500 15px "Barlow Condensed", sans-serif'; g.textAlign = 'left'; g.fillText('X — auto start-up · BATT → JFS → ENG START', 380, 358); return; }
  // --- engine page
  let x = xs[0], y = ys;
  const rpm = jet.spool * 100, egt = jet.engineOn ? 380 + 420 * clamp((jet.spool - 0.6) / 0.4, 0, 1) + 250 * jet.ab : 60 + jet.spool * 300;
  const bar = (bx, lab, v, max, col, txt) => { g.fillStyle = '#1c2228'; g.fillRect(bx, y + 40, 34, 170); g.fillStyle = col; const hh = 170 * clamp(v / max, 0, 1); g.fillRect(bx, y + 210 - hh, 34, hh); g.fillStyle = '#cfe'; g.font = '600 14px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.fillText(lab, bx + 17, y + 226); g.fillStyle = '#fff'; g.fillText(txt, bx + 17, y + 30); };
  bar(x + 20, 'RPM', rpm, 105, rpm > 101 ? '#ff6a4a' : '#5ad6ff', rpm.toFixed(0) + '%');
  bar(x + 72, 'EGT', egt, 1100, egt > 950 ? '#ffb43a' : '#5ad6ff', Math.round(egt) + '°');
  bar(x + 124, 'NOZ', jet.ab * 100, 100, '#ffb43a', jet.ab > 0.02 ? 'AB' : 'MIL');
  g.textAlign = 'left'; g.font = '600 17px "Barlow Condensed", sans-serif';
  const row = (lab, val, yy, c) => { g.fillStyle = '#8ab'; g.fillText(lab, x + 180, y + yy); g.fillStyle = c || '#fff'; g.fillText(val, x + 236, y + yy); };
  row('FUEL', world.infFuel ? '∞' : Math.round(jet.fuel) + ' kg', 54, jet.fuel < jet.d.fuelMax * 0.15 ? '#ffb43a' : null);
  row('FLOW', Math.round((jet.fuelFlow || 0) * 3600) + ' kg/h', 78);
  row('THR', (jet.thrust / 1000).toFixed(0) + ' kN', 102);
  row('ICE', jet.ice > 0.05 ? Math.round(jet.ice * 100) + '%' : 'NONE', 126, jet.ice > 0.2 ? '#9fd4ff' : null);
  row('GEAR', jet.gear > 0.98 ? 'DOWN' : jet.gear < 0.02 ? 'UP' : 'TRANS', 150, jet.gear > 0.02 && jet.gear < 0.98 ? '#ffb43a' : '#5dff7a');
  const dm = jet.dmg;
  const warn = []; if (dm.fire > 0) warn.push('ENG FIRE'); if (dm.engine > 0.4) warn.push('ENG FAIL'); if (dm.leak > 0) warn.push('FUEL LEAK'); if (jet.lost.wingL || jet.lost.wingR) warn.push('WING'); if (jet.gearBroken || jet.gearLeg.some(v => v)) warn.push('GEAR'); if (jet.stall) warn.push('STALL');
  warn.forEach((wn, i) => { g.fillStyle = '#5a1810'; g.fillRect(x + 176 + (i % 2) * 64, y + 176 + Math.floor(i / 2) * 30, 60, 24); g.fillStyle = '#ff7a5a'; g.font = '700 13px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.fillText(wn, x + 206 + (i % 2) * 64, y + 189 + Math.floor(i / 2) * 30); });
  if (!jet.engineOn) { g.fillStyle = '#ffb43a'; g.font = '700 18px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.fillText(jet.engineStart > 0 ? 'STARTING ' + Math.round(jet.spool / 0.6 * 100) + '%' : CK.jfs >= 1 ? 'JFS READY' : CK.sw.jfs ? 'JFS SPOOLING' : 'ENGINE OFF', x + mw / 2, y + 268); }
  // --- primary flight display
  x = xs[1];
  const eu = eulerOf(jet.q), eas = jet.V * Math.sqrt(atm(jet.alt).sigma);
  horizon(x + mw / 2, y + 150, 200, 230, eu.pitch, eu.roll, false);
  g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x + 6, y + 40, 50, 220); g.fillRect(x + mw - 64, y + 40, 58, 220);
  g.fillStyle = '#fff'; g.font = '700 18px "Barlow Condensed", sans-serif'; g.textAlign = 'center';
  g.fillText(Math.round(eas * (S.units === 'imperial' ? 1.944 : 3.6)), x + 31, y + 150); g.fillText(Math.round(S.units === 'imperial' ? jet.alt * 3.281 : jet.alt), x + mw - 35, y + 150);
  g.font = '500 12px "Barlow Condensed", sans-serif'; g.fillStyle = '#8ab'; g.fillText(S.units === 'imperial' ? 'KIAS' : 'KM/H', x + 31, y + 172); g.fillText(S.units === 'imperial' ? 'FT' : 'M', x + mw - 35, y + 172);
  g.fillText('M ' + jet.mach.toFixed(2), x + 31, y + 250); g.fillText((jet.vel[1] * (S.units === 'imperial' ? 196.85 : 1)).toFixed(0) + (S.units === 'imperial' ? ' FPM' : ' M/S'), x + mw - 35, y + 250);
  const f = qrot(jet.q, [0, 0, -1]), hdg = (Math.atan2(f[0], -f[2]) * R2D + 360) % 360;
  g.fillStyle = '#000'; g.fillRect(x + 60, y + 266, mw - 120, 28); g.fillStyle = '#fff'; g.font = '700 17px "Barlow Condensed", sans-serif'; g.fillText('HDG ' + String(Math.round(hdg)).padStart(3, '0') + '°', x + mw / 2, y + 281);
  g.font = '600 14px "Barlow Condensed", sans-serif'; g.fillStyle = '#5dff7a'; g.textAlign = 'left'; g.fillText(jet.nz.toFixed(1) + ' G', x + 62, y + 34); g.textAlign = 'right'; g.fillText('α ' + (jet.alpha * R2D).toFixed(0) + '°', x + mw - 66, y + 34);
  if (ATC.state === 'approach' && ATC.end && !jet.onGround) {
    const d = ilsDev(ATC.end); g.strokeStyle = '#ff5ad6'; g.lineWidth = 3;
    const lx = clamp(-d.loc / 2.5, -1, 1) * 80, gy = clamp(d.gs / 0.7, -1, 1) * 80;
    g.beginPath(); g.moveTo(x + mw / 2 + lx, y + 80); g.lineTo(x + mw / 2 + lx, y + 220); g.moveTo(x + mw / 2 - 70, y + 150 + gy); g.lineTo(x + mw / 2 + 70, y + 150 + gy); g.stroke();
    g.fillStyle = '#ff5ad6'; g.textAlign = 'center'; g.fillText('ILS ' + ATC.end.num + ' ' + (d.dist / 1000).toFixed(1) + ' KM', x + mw / 2, y + 60);
  }
  // --- radar / stores
  x = xs[2];
  const RR = 40000, cxr = x + mw / 2, cyr = y + 250, sc = 200 / RR;
  g.strokeStyle = '#1e5a3a'; g.lineWidth = 1.5;
  for (const k of [0.25, 0.5, 0.75, 1]) { g.beginPath(); g.arc(cxr, cyr, 200 * k, Math.PI * 1.2, Math.PI * 1.8); g.stroke(); }
  g.beginPath(); g.moveTo(cxr, cyr); g.lineTo(cxr + Math.cos(Math.PI * 1.2) * 200, cyr + Math.sin(Math.PI * 1.2) * 200); g.moveTo(cxr, cyr); g.lineTo(cxr + Math.cos(Math.PI * 1.8) * 200, cyr + Math.sin(Math.PI * 1.8) * 200); g.stroke();
  const fl = Math.hypot(f[0], f[2]) || 1, fx0 = f[0] / fl, fz0 = f[2] / fl;
  for (const d of world.drones) {
    if (!d.alive) continue;
    const r = sub(d.pos, jet.pos), fx = r[0] * fx0 + r[2] * fz0, rx = r[0] * -fz0 + r[2] * fx0;
    const lx = rx * sc, ly = -fx * sc;
    if (Math.hypot(lx, ly) > 200 || ly > 0 || Math.abs(Math.atan2(lx, -ly)) > 0.95) continue;
    const blue = d.side === 'blue';
    g.fillStyle = blue ? '#5ab4ff' : '#ff5a4a'; g.strokeStyle = g.fillStyle;
    if (blue) { g.beginPath(); g.arc(cxr + lx, cyr + ly, 6, Math.PI, 0); g.stroke(); } else { g.fillRect(cxr + lx - 5, cyr + ly - 5, 10, 10); }
    if (world.lock === d) { g.strokeStyle = '#ffd34a'; g.lineWidth = 2; g.strokeRect(cxr + lx - 10, cyr + ly - 10, 20, 20); g.lineWidth = 1.5; }
  }
  g.fillStyle = '#7fd'; g.font = '600 13px "Barlow Condensed", sans-serif'; g.textAlign = 'left'; g.fillText('40 KM', x + 10, y + 30);
  g.textAlign = 'right';
  const ws = jet.d.weapons;
  ws.forEach((wk, i) => { const n = (jet.loadout[wk] || []).reduce((a, b) => a + b, 0); g.fillStyle = world.weapon === wk ? '#fff' : '#7a8a90'; g.fillText((world.weapon === wk ? '▸ ' : '') + (WSHORT[wk] || wk) + ' ' + (world.infAmmo ? '∞' : n), x + mw - 10, y + 30 + i * 18); });
  if (plane.muzzle) { g.fillStyle = '#7a8a90'; g.fillText('GUN ' + (world.infAmmo ? '∞' : jet.ammo), x + mw - 10, y + 30 + ws.length * 18); }
  ckSwitches().forEach(drawSwitch);
}

/* ---------- placement and update ---------- */
function ckPanelLocal() {
  const s = CK.spec[plane.key]; if (!s) return null;
  return M4.mul(M4.trans(s.c), M4.mul(M4.axisAngle([1, 0, 0], -s.tilt * D2R), M4.scale([s.w, s.h, 1])));
}
function cockpitEntries(jMp, jets) {
  if (camMode !== 'cockpit' || AST.on || jet.crashed || jet.orb && jet.alt > 2e5 && false) return;
  if (isF22()) { f22Entries(jMp, jets); return; }
  const s = CK.spec[plane.key]; if (!s) return;
  if (!CK.model) CK.model = R.makePanel(CK.canvas, s.emis);
  CK.model.mat.emis = s.emis;
  if ((CK.frame++ & 1) === 0) { if (s.style === 'steam') drawSteam(); else drawGlass(); R.updatePanel(CK.model, CK.canvas); }
  jets.push({ M: M4.mul(jMp(jet.q, jet.pos), ckPanelLocal()), model: CK.model, shadow: false, tint: s.style === 'steam' ? [0.75, 0.75, 0.75, 1] : [0.5, 0.5, 0.52, 1] });
}
// clicks on switches: project the switch rectangle into screen space and test the mouse
function ckHit(mx, my) {
  if (camMode !== 'cockpit' || AST.on || !VPlast || jet.crashed) return null;
  const L = ckPanelLocal(); if (!L) return null;
  const cgp = jet.d.cg, base = M4.mul(M4.fromQT(jet.q, [0, 0, 0]), M4.trans([-cgp[0], -cgp[1], -cgp[2]]));
  const M = M4.mul(base, L), w = hud.clientWidth, h = hud.clientHeight;
  const scr = (u, v) => { const lp = [u - 0.5, 0.5 - v, 0]; const wp = M4.xf(M, lp, 1); const p = add(wp, sub(jet.pos, camPos)); const c = M4.xf(VPlast, p, 1); if (c[3] <= 0) return null; return [(c[0] / c[3] * 0.5 + 0.5) * w, (1 - (c[1] / c[3] * 0.5 + 0.5)) * h]; };
  for (const s of ckSwitches()) {
    const a = scr(s.x / 1024, s.y / 384), b = scr((s.x + s.w) / 1024, (s.y + s.h) / 384);
    if (!a || !b) continue;
    if (mx >= Math.min(a[0], b[0]) && mx <= Math.max(a[0], b[0]) && my >= Math.min(a[1], b[1]) && my <= Math.max(a[1], b[1])) return s;
  }
  return null;
}
canvas.addEventListener('mousedown', e => {
  if (!started || paused || e.button !== 0) return;
  const s = ckHit(e.clientX, e.clientY);
  if (s) { e.stopImmediatePropagation(); e.preventDefault(); ckSwitch(s.id, true); CK.mouseSw = s.id; }
}, true);
addEventListener('mouseup', () => { if (CK.mouseSw) { if (CK.mouseSw === 'primer' || CK.mouseSw === 'starter') ckSwitch(CK.mouseSw, false); CK.mouseSw = null; } });
addEventListener('keydown', e => { if (e.code === 'KeyX' && started && !paused && !e.repeat) ckAutoStart(); });


/* ================= F-22 COCKPIT =================
   Live displays drawn onto the model's real display faces (PMFD, two MFDs, SMFD, two up-front displays),
   a start panel on the left console with switches you click, a two-engine start sequence, and a HUD confined to the HUD glass. */
const F22C = {
  power: false, apu: 0, apuRun: false, apuStart: false, arm: false, hover: null, cursor: false, frame: 0, msgT: 0,
  eng: { L: { sw: false, n: 0, run: false, lit: false }, R: { sw: false, n: 0, run: false, lit: false } },
  disp: {
    sd: { c: [0, 1.269, -6.536], w: 0.19, h: 0.193, tilt: 8, px: [512, 520] },
    adi: { c: [-0.231, 1.272, -6.549], w: 0.15, h: 0.153, tilt: 8, px: [400, 408] },
    eng: { c: [0.228, 1.272, -6.549], w: 0.15, h: 0.153, tilt: 8, px: [400, 408] },
    sto: { c: [0, 1.020, -6.437], w: 0.15, h: 0.153, tilt: 38, px: [400, 408] },
    ufdl: { c: [-0.193, 1.451, -6.568], w: 0.097, h: 0.08, tilt: 8, px: [388, 320] },
    ufdr: { c: [0.194, 1.451, -6.568], w: 0.097, h: 0.08, tilt: 8, px: [388, 320] },
  },
  sp: { c: [-0.41, 1.08, -6.0], w: 0.24, h: 0.3, px: [480, 606] },   // start panel, lying on the left console, tipped toward the pilot
};
for (const k in F22C.disp) { const d = F22C.disp[k]; d.cv = document.createElement('canvas'); d.cv.width = d.px[0]; d.cv.height = d.px[1]; d.g = d.cv.getContext('2d'); }
F22C.sp.cv = document.createElement('canvas'); F22C.sp.cv.width = F22C.sp.px[0]; F22C.sp.cv.height = F22C.sp.px[1]; F22C.sp.g = F22C.sp.cv.getContext('2d');
const isF22 = () => plane.key === 'f22' || plane.key === 'f35';   // jets with the clickable glass cockpit
const isRaptor = () => plane.key === 'f22';
const engKeys = () => isRaptor() ? ['L', 'R'] : ['C'];
const ipp = () => isRaptor() ? 'APU' : 'IPP';   // F-35: integrated power package instead of an APU
// F-35: one panoramic cockpit display (four portals) on the instrument panel face, start panel on the left console top
F22C.disp35 = { pcd: { c: [0, 0.5035, -7.3275], w: 0.548, h: 0.225, tilt: 10, px: [1200, 492] } };
F22C.sp35 = { c: [-0.49, 0.305, -6.952], w: 0.2, h: 0.24, rz: 0, rx: -0.29 };   // lies on the sloped left console, beside the throttle
F22C.eng.C = { sw: false, n: 0, run: false, lit: false };
{ const d = F22C.disp35.pcd; d.cv = document.createElement('canvas'); d.cv.width = d.px[0]; d.cv.height = d.px[1]; d.g = d.cv.getContext('2d');
  d.portals = [0, 1, 2, 3].map(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 492; return { cv: c, g: c.getContext('2d'), px: [300, 492] }; }); }
const curDisp = () => isRaptor() ? F22C.disp : F22C.disp35;
window.__F22C = F22C;
function f22Local(d) { return M4.mul(M4.trans([d.c[0], d.c[1], d.c[2] + 0.004]), M4.mul(M4.axisAngle([1, 0, 0], -d.tilt * D2R), M4.scale([d.w, d.h, 1]))); }
function f22SpLocal() { const s = isRaptor() ? F22C.sp : F22C.sp35, rz = isRaptor() ? 0.42 : s.rz, rx = isRaptor() ? 0.6 : s.rx; return M4.mul(M4.trans(s.c), M4.mul(M4.axisAngle([0, 0, 1], -rz), M4.mul(M4.axisAngle([1, 0, 0], -Math.PI / 2 + rx), M4.scale([s.w, s.h, 1])))); }
const f22Gen = () => engKeys().some(k => F22C.eng[k].run);            // a running engine drives the generators
const f22Bus = () => F22C.power && (F22C.apuRun || f22Gen());      // main bus: displays, HUD
// ---- switches on the start panel (canvas pixels) ----
function f22Switches() {
  const E = F22C.eng;
  return [
    { id: 'batt', x: 40, y: 92, w: 120, h: 150, label: 'BATTERY', on: F22C.power, kind: 'toggle' },
    { id: 'apu', x: 180, y: 92, w: 120, h: 150, label: ipp() + ' START', on: F22C.apuStart || F22C.apuRun, kind: 'push', lamp: F22C.apuRun ? 'RUN' : F22C.apuStart ? 'START' : null },
    { id: 'arm', x: 320, y: 92, w: 120, h: 150, label: 'MASTER ARM', on: F22C.arm, kind: 'toggle', guard: true },
  ].concat(isRaptor() ? [
    { id: 'engL', x: 60, y: 330, w: 160, h: 190, label: 'ENG L', on: E.L.sw, kind: 'toggle', guard: true, lamp: E.L.run ? 'RUN' : E.L.sw ? 'START' : null },
    { id: 'engR', x: 260, y: 330, w: 160, h: 190, label: 'ENG R', on: E.R.sw, kind: 'toggle', guard: true, lamp: E.R.run ? 'RUN' : E.R.sw ? 'START' : null }] : [
    { id: 'engC', x: 160, y: 330, w: 160, h: 190, label: 'ENG START', on: E.C.sw, kind: 'toggle', guard: true, lamp: E.C.run ? 'RUN' : E.C.sw ? 'START' : null }]);
}
function f22Click(id) {
  audio.click();
  const E = F22C.eng;
  if (id === 'batt') { F22C.power = !F22C.power; if (F22C.power) { audio.beep(420, 0.25, 0.02); ckSay(isRaptor() ? 'Battery on — up-front displays powered. Next: APU START' : 'Battery on. Next: IPP START'); } else { F22C.apuStart = false; F22C.apuRun = false; } }
  else if (id === 'arm') { F22C.arm = !F22C.arm; msg('Master arm ' + (F22C.arm ? 'ARM' : 'SAFE'), F22C.arm ? '#ff8a6a' : '#9fd4ff'); }
  else if (id === 'apu') { if (!F22C.power) { ckSay('No power — battery first'); return; } if (!F22C.apuRun && !F22C.apuStart) { F22C.apuStart = true; ckSay(ipp() + ' starting…'); } else if (F22C.apuRun && f22Gen()) { F22C.apuRun = false; ckSay(ipp() + ' off'); } }
  else if (id === 'engL' || id === 'engR' || id === 'engC') {
    const e = E[id.slice(3)];
    if (e.sw) { e.sw = false; if (e.run) { e.run = false; ckSay((id === 'engC' ? 'Engine' : 'Engine ' + id.slice(3)) + ' shut down'); } return; }
    if (!F22C.power) { ckSay('No power — battery first'); return; }
    if (!F22C.apuRun && !f22Gen()) { ckSay('No start air — start the ' + ipp() + ' first'); return; }
    e.sw = true; ckSay((id === 'engC' ? 'Engine' : 'Engine ' + id.slice(3)) + ' start — motoring, watch N2');
  }
}
function f22Cold() {   // cold and dark
  F22C.power = false; F22C.apu = 0; F22C.apuRun = false; F22C.apuStart = false; F22C.arm = false;
  for (const k of ['L', 'R', 'C']) Object.assign(F22C.eng[k], { sw: false, n: 0, run: false, lit: false });
  jet.engineOn = false; jet.engineStart = 0; jet.spool = 0; jet.throttle = 0; jet.engFrac = 0;
  F22C.cursor = true; try { document.exitPointerLock && document.exitPointerLock(); } catch (e) { }
  ckSay(isRaptor() ? 'Cold and dark — look down-left (right-drag) and click BATTERY → APU START → ENG R → ENG L  ·  X = auto start' : 'Cold and dark — look down-left (right-drag) and click BATTERY → IPP START → ENG START  ·  X = auto start');
}
function f22Hot() {
  F22C.power = true; F22C.apu = 0; F22C.apuRun = false; F22C.apuStart = false; F22C.arm = true; F22C.cursor = false;
  for (const k of ['L', 'R', 'C']) Object.assign(F22C.eng[k], { sw: true, n: 1, run: true, lit: true });
  jet.engFrac = 1;
}
function f22Auto() {
  if (engKeys().every(k => F22C.eng[k].run)) return;
  CK.seq = (isRaptor() ? [['batt', 0.8], ['apu', 9.5], ['engR', 17], ['engL', 16]] : [['batt', 0.8], ['apu', 9.5], ['engC', 17]]).filter(s => !(s[0] === 'batt' && F22C.power) && !(s[0] === 'apu' && (F22C.apuRun || f22Gen())) && !(s[0].startsWith('eng') && F22C.eng[s[0].slice(3)].sw));
  CK.seqT = 0; CK.seqI = 0; CK.f22seq = true; ckSay('Running the start-up checklist…');
}
function f22Step(dt) {
  const E = F22C.eng;
  if (CK.seq && CK.f22seq) { CK.seqT -= dt; if (CK.seqT <= 0) { const s = CK.seq[CK.seqI++]; if (!s) { CK.seq = null; CK.f22seq = false; } else { f22Click(s[0]); CK.seqT = s[1]; } } }
  // APU: spools in ~8 s on battery power, provides start air and electrical power
  if (F22C.apuStart && F22C.power) { F22C.apu = Math.min(1, F22C.apu + dt / 8); if (F22C.apu >= 1) { F22C.apuStart = false; F22C.apuRun = true; audio.beep(600, 0.2, 0.02); ckSay(isRaptor() ? 'APU running — start the right engine (ENG R)' : 'IPP running — ENG START'); } }
  else if (!F22C.apuRun) F22C.apu = Math.max(0, F22C.apu - dt / 5);
  if (!F22C.power && !f22Gen()) { F22C.apuRun = false; F22C.apuStart = false; }
  // engines: motoring on start air to ~20% N2, light-off, accelerate to idle (~60%), then follow the throttle through the jet's own spool
  for (const k of engKeys()) {
    const e = E[k];
    if (e.sw && !e.run) {
      const air = F22C.apuRun || (f22Gen() && (k === 'L' ? E.R.run : k === 'R' ? E.L.run : false));
      if (air) e.n = Math.min(e.lit ? 0.62 : 0.22, e.n + dt * (e.lit ? 0.035 : 0.06));
      if (!e.lit && e.n >= 0.2 && (jet.fuel > 0 || world.infFuel)) { e.lit = true; audio.burst(0.25, 220, 50, 0.6); ckSay((k === 'C' ? 'Engine' : 'ENG ' + k) + ' light-off — temperatures rising'); }
      if (e.lit && e.n >= 0.6) { e.run = true; audio.beep(520, 0.15, 0.02); ckSay(k === 'R' ? 'Right engine at idle — now ENG L' : k === 'C' ? 'Engine at idle — ready to taxi' : 'Both engines at idle — APU can go off. Ready to taxi'); }
    } else if (!e.sw) { e.run = false; e.lit = false; e.n = Math.max(0, e.n - dt * 0.08); }
    if (e.run && !e.wasRun) jet.spool = Math.max(jet.spool, e.n);
    e.wasRun = e.run;
    if (e.run) e.n = jet.spool;
    if (jet.fuel <= 0 && !world.infFuel && e.run) { e.run = false; e.lit = false; ckSay((k === 'C' ? 'Engine' : 'ENG ' + k) + ' flame-out — no fuel'); }
  }
  const ek = engKeys(), want = ek.filter(k => E[k].run).length / ek.length;
  jet.engFrac = (jet.engFrac == null ? want : jet.engFrac + (want - jet.engFrac) * Math.min(1, dt * 0.6));
  jet.engineOn = f22Gen();
  jet.engineStart = !jet.engineOn && ek.some(k => E[k].sw && E[k].lit) ? 1 : 0;
  if (F22C.apuRun && ek.every(k => E[k].run)) { F22C.apuOffT = (F22C.apuOffT || 0) + dt; if (F22C.apuOffT > 25) { F22C.apuRun = false; F22C.apuOffT = 0; ckSay(ipp() + ' shut down automatically'); } } else F22C.apuOffT = 0;
}
// ---- drawing ----
const GRN = '#5dff8a', CYN = '#6fe6ff', AMB = '#ffbf3a', RED = '#ff5040', WHT = '#e8f0ec';
function f22Off(d) { const g = d.g; g.fillStyle = '#050607'; g.fillRect(0, 0, d.px[0], d.px[1]); }
function f22Frame(g, W, H, title) { g.fillStyle = '#020403'; g.fillRect(0, 0, W, H); g.strokeStyle = '#1d2a22'; g.lineWidth = 2; g.strokeRect(4, 4, W - 8, H - 8); if (title) { g.fillStyle = CYN; g.font = '600 20px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.fillText(title, W / 2, 26); } }
function drawSD(d) {   // tactical situation display: heading-up, own ship low in the frame, range rings, contacts
  const g = d.g, W = d.px[0], H = d.px[1]; f22Frame(g, W, H, 'SD');
  const ox = W / 2, oy = H * 0.74, R = H * 0.62, rng = F22C.sdRange || 80000, eu = eulerOf(jet.q), hd = eu.hdg;
  g.save(); g.beginPath(); g.rect(6, 34, W - 12, H - 40); g.clip();
  g.strokeStyle = 'rgba(111,230,255,0.35)'; g.lineWidth = 1.5;
  for (const f of [0.25, 0.5, 0.75, 1]) { g.beginPath(); g.arc(ox, oy, R * f, Math.PI * 1.05, Math.PI * 1.95); g.stroke(); }
  g.fillStyle = 'rgba(111,230,255,0.7)'; g.font = '500 15px "Barlow Condensed", sans-serif'; g.textAlign = 'left';
  for (const f of [0.5, 1]) g.fillText(Math.round(rng * f / 1000) + '', ox + 4, oy - R * f + 14);
  // compass marks
  g.textAlign = 'center'; g.fillStyle = WHT;
  for (let a = 0; a < 360; a += 30) { const r = a * D2R - hd; const x = ox + Math.sin(r) * R, y = oy - Math.cos(r) * R; if (y > oy) continue; g.fillText(a === 0 ? 'N' : a === 90 ? 'E' : a === 180 ? 'S' : a === 270 ? 'W' : String(a / 10), x, y - 6); }
  // contacts
  for (const dr of world.drones) {
    if (!dr.alive) continue;
    const dx = dr.pos[0] - jet.pos[0], dz = dr.pos[2] - jet.pos[2], dist = Math.hypot(dx, dz); if (dist > rng * 1.05) continue;
    const brg = Math.atan2(dx, -dz) - hd, x = ox + Math.sin(brg) * dist / rng * R, y = oy - Math.cos(brg) * dist / rng * R;
    const red = dr.side === 'red', col = red ? RED : GRN, dh = Math.atan2(dr.vel[0], -dr.vel[2]) - hd;
    g.strokeStyle = g.fillStyle = col; g.lineWidth = 2.5;
    g.beginPath(); if (red) { g.moveTo(x, y - 9); g.lineTo(x + 8, y + 6); g.lineTo(x - 8, y + 6); g.closePath(); } else g.arc(x, y, 7, 0, 7); g.stroke();
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.sin(dh) * 18, y - Math.cos(dh) * 18); g.stroke();
    g.font = '600 14px "Barlow Condensed", sans-serif'; g.fillText(Math.round(dr.pos[1] / 300), x + 14, y + 4);
    if (world.lock === dr) { g.strokeStyle = WHT; g.strokeRect(x - 13, y - 13, 26, 26); }
  }
  for (const m of world.missiles) { if (!m.alive || m.target !== jet) continue; const dx = m.pos[0] - jet.pos[0], dz = m.pos[2] - jet.pos[2], dist = Math.hypot(dx, dz); if (dist > rng) continue; const brg = Math.atan2(dx, -dz) - hd; g.fillStyle = RED; g.font = '700 18px "Barlow Condensed", sans-serif'; g.fillText('M', ox + Math.sin(brg) * dist / rng * R, oy - Math.cos(brg) * dist / rng * R); }
  g.restore();
  // own ship
  g.strokeStyle = WHT; g.lineWidth = 3; g.beginPath(); g.moveTo(ox, oy - 14); g.lineTo(ox + 11, oy + 10); g.lineTo(ox, oy + 4); g.lineTo(ox - 11, oy + 10); g.closePath(); g.stroke();
  g.fillStyle = WHT; g.font = '600 18px "Barlow Condensed", sans-serif'; g.textAlign = 'left'; g.fillText(String(Math.round(((eu.hdg * R2D) % 360 + 360) % 360)).padStart(3, '0') + '°', 14, H - 16);
  g.textAlign = 'right'; g.fillText((world.lock ? 'LOCK ' + (len(sub(world.lock.pos, jet.pos)) / 1000).toFixed(1) + ' km' : 'NO LOCK'), W - 14, H - 16);
}
function drawADI(d) {   // attitude, speed and altitude
  const g = d.g, W = d.px[0], H = d.px[1]; f22Frame(g, W, H, 'ATT');
  const eu = eulerOf(jet.q), cx = W / 2, cy = H / 2 + 8, r = W * 0.34;
  g.save(); g.beginPath(); g.arc(cx, cy, r, 0, 7); g.clip(); g.translate(cx, cy); g.rotate(-eu.roll);
  const off = eu.pitch * R2D * (r / 40);
  g.fillStyle = '#2a6fb5'; g.fillRect(-r * 2, -r * 3 + off, r * 4, r * 3); g.fillStyle = '#6b4a2a'; g.fillRect(-r * 2, off, r * 4, r * 3);
  g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-r * 2, off); g.lineTo(r * 2, off); g.stroke();
  g.fillStyle = '#fff'; g.font = '600 14px "Barlow Condensed", sans-serif'; g.textAlign = 'right';
  for (let p = -30; p <= 30; p += 10) { if (!p) continue; const yy = off - p * (r / 40); g.beginPath(); g.moveTo(-r * 0.22, yy); g.lineTo(r * 0.22, yy); g.stroke(); g.fillText(Math.abs(p), -r * 0.26, yy + 5); }
  g.restore();
  g.strokeStyle = AMB; g.lineWidth = 4; g.beginPath(); g.moveTo(cx - r * 0.45, cy); g.lineTo(cx - r * 0.12, cy); g.lineTo(cx - r * 0.06, cy + 9); g.moveTo(cx + r * 0.45, cy); g.lineTo(cx + r * 0.12, cy); g.lineTo(cx + r * 0.06, cy + 9); g.stroke();
  const eas = jet.V * Math.sqrt(atm(jet.alt).sigma);
  g.fillStyle = '#000'; g.fillRect(8, cy - 18, 70, 36); g.fillRect(W - 92, cy - 18, 84, 36);
  g.strokeStyle = WHT; g.lineWidth = 2; g.strokeRect(8, cy - 18, 70, 36); g.strokeRect(W - 92, cy - 18, 84, 36);
  g.fillStyle = WHT; g.font = '700 22px "Barlow Condensed", sans-serif'; g.textAlign = 'center';
  g.fillText(Math.round(eas * 1.944), 43, cy + 8); g.fillText(Math.round(jet.alt * 3.281 / 10) * 10, W - 50, cy + 8);
  g.font = '500 14px "Barlow Condensed", sans-serif'; g.fillStyle = CYN; g.fillText('KCAS', 43, cy - 24); g.fillText('FT', W - 50, cy - 24);
  g.fillText('M ' + jet.mach.toFixed(2) + '   G ' + jet.nz.toFixed(1) + '   α ' + (jet.alpha * R2D).toFixed(0) + '°', cx, H - 14);
}
function drawENG(d) {   // two engines: N2, temperature, nozzle, fuel flow; APU; fuel
  const g = d.g, W = d.px[0], H = d.px[1]; f22Frame(g, W, H, 'ENG');
  const E = F22C.eng;
  (isRaptor() ? [['L', W * 0.28], ['R', W * 0.72]] : [['C', W * 0.5]]).forEach(([k, x]) => {
    const e = E[k], n2 = e.run ? jet.spool * 100 : e.n * 100, ab = e.run ? jet.ab : 0;
    const ftit = e.lit || e.run ? 380 + 520 * Math.max(0, (n2 - 55) / 45) + 180 * ab : 20;
    const noz = e.run ? (ab > 0.05 ? 40 + 55 * ab : n2 > 90 ? 15 : 40 - (n2 - 60) * 0.6) : 0;
    const ff = e.run ? (600 + 9000 * Math.max(0, (n2 - 60) / 40) + 25000 * ab) * Math.sqrt(atm(jet.alt).sigma) : 0;
    g.fillStyle = WHT; g.font = '700 22px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.fillText(k === 'C' ? 'F135' : k, x, 58);
    const bar = (y, v, max, lab, col, txt) => { g.strokeStyle = '#3a4a40'; g.lineWidth = 2; g.strokeRect(x - 55, y, 110, 20); g.fillStyle = col; g.fillRect(x - 54, y + 1, 108 * clamp(v / max, 0, 1), 18); g.fillStyle = CYN; g.font = '500 14px "Barlow Condensed", sans-serif'; g.textAlign = 'left'; g.fillText(lab, x - 55, y - 4); g.fillStyle = WHT; g.textAlign = 'right'; g.fillText(txt, x + 55, y - 4); };
    bar(84, n2, 110, 'N2 %', n2 > 102 ? AMB : GRN, n2.toFixed(0));
    bar(144, ftit, 1200, 'FTIT °C', ftit > 1000 ? RED : ftit > 900 ? AMB : GRN, ftit.toFixed(0));
    bar(204, noz, 100, 'NOZ %', CYN, noz.toFixed(0));
    bar(264, ff, 40000, 'FF kg/h', GRN, Math.round(ff / 10) * 10 + '');
    g.textAlign = 'center'; g.font = '700 16px "Barlow Condensed", sans-serif'; g.fillStyle = e.run ? GRN : e.lit ? AMB : e.sw ? AMB : '#556';
    g.fillText(e.run ? (ab > 0.05 ? 'A/B' : 'RUN') : e.lit ? 'LIGHT-OFF' : e.sw ? 'MOTOR' : 'OFF', x, 312);
  });
  g.fillStyle = CYN; g.font = '500 16px "Barlow Condensed", sans-serif'; g.textAlign = 'left';
  g.fillText(ipp() + ' ' + (F22C.apuRun ? 'RUN' : F22C.apuStart ? Math.round(F22C.apu * 100) + '%' : 'OFF'), 16, H - 46);
  g.fillText('FUEL ' + (world.infFuel ? '∞' : Math.round(jet.fuel * 2.2046 / 10) * 10 + ' LB'), 16, H - 22);
  g.textAlign = 'right'; g.fillText('THR ' + Math.round(Math.min(jet.throttle, 1) * 100) + '%' + (jet.throttle > 1 ? ' MAX' : ''), W - 16, H - 22);
}
function drawSTO(d) {   // stores: planform, weapon bays, gun, flares, master arm
  const g = d.g, W = d.px[0], H = d.px[1]; f22Frame(g, W, H, 'SMS');
  const cx = W / 2;
  g.strokeStyle = '#7fa69a'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, 50); g.lineTo(cx + 30, 140); g.lineTo(cx + 150, 230); g.lineTo(cx + 150, 255); g.lineTo(cx + 40, 250); g.lineTo(cx + 55, 330); g.lineTo(cx, 320); g.lineTo(cx - 55, 330); g.lineTo(cx - 40, 250); g.lineTo(cx - 150, 255); g.lineTo(cx - 150, 230); g.lineTo(cx - 30, 140); g.closePath(); g.stroke();
  const ws = jet.d.weapons;
  g.font = '600 16px "Barlow Condensed", sans-serif'; g.textAlign = 'center';
  ws.forEach((wk, i) => { const n = (jet.loadout[wk] || []).reduce((a, b) => a + b, 0), sel = world.weapon === wk, y = 180 + i * 30;
    g.fillStyle = sel ? '#0b2a1a' : '#000'; g.fillRect(cx - 70, y - 18, 140, 24); g.strokeStyle = sel ? GRN : '#3a4a40'; g.strokeRect(cx - 70, y - 18, 140, 24);
    g.fillStyle = sel ? GRN : WHT; g.fillText((WSHORT[wk] || wk) + '  ×' + (world.infAmmo ? '∞' : n), cx, y); });
  g.textAlign = 'left'; g.fillStyle = WHT; g.fillText('GUN ' + (world.infAmmo ? '∞' : jet.ammo), 16, H - 46); g.fillText('FLR ' + (world.infAmmo ? '∞' : jet.flares != null ? jet.flares : '—'), 16, H - 22);
  g.textAlign = 'right'; g.fillStyle = F22C.arm ? RED : CYN; g.font = '700 18px "Barlow Condensed", sans-serif'; g.fillText(F22C.arm ? 'MASTER ARM' : 'SAFE', W - 16, H - 22);
}
function drawUFDL(d) {   // ICAWS: warnings, cautions, advisories
  const g = d.g, W = d.px[0], H = d.px[1]; f22Frame(g, W, H, null);
  const E = F22C.eng, L = [];
  for (const k of engKeys()) { const e = E[k], nm = k === 'C' ? 'ENG' : 'ENG ' + k; if (!e.run) L.push([e.sw ? nm + ' START' : nm + ' OFF', e.sw ? AMB : RED]); }
  if (!f22Gen()) L.push(['GEN OFF', AMB]);
  if (F22C.apuRun) L.push([ipp() + ' ON', CYN]);
  if (jet.fuel < Math.min(1200, jet.d.fuelMax * 0.15) && !world.infFuel) L.push(['BINGO FUEL', AMB]);
  if (jet.gear > 0.5 && !jet.onGround && jet.V > jet.d.gearSpeed) L.push(['GEAR SPEED', AMB]);
  if (jet.dmg && jet.dmg.fire) L.push(['FIRE', RED]);
  if (!F22C.arm) L.push(['ARM SAFE', CYN]);
  if (jet.airbrake > 0.1) L.push(['SPD BRK', CYN]);
  g.font = '700 30px "Barlow Condensed", sans-serif'; g.textAlign = 'left';
  L.slice(0, 7).forEach(([t, c], i) => { g.fillStyle = c; g.fillText(t, 18, 48 + i * 38); });
  if (!L.length) { g.fillStyle = GRN; g.fillText('ICAWS', 18, 48); }
}
function drawUFDR(d) {   // CNI: comms, navigation, fuel, time
  const g = d.g, W = d.px[0], H = d.px[1]; f22Frame(g, W, H, null);
  g.font = '700 28px "Barlow Condensed", sans-serif'; g.textAlign = 'left';
  const t = new Date(), row = (y, a, b, c) => { g.fillStyle = CYN; g.fillText(a, 18, y); g.fillStyle = c || WHT; g.textAlign = 'right'; g.fillText(b, W - 18, y); g.textAlign = 'left'; };
  row(48, 'COM1', 'TWR 124.3');
  row(88, 'COM2', 'AWACS 251.0');
  row(128, 'TCN', '45X');
  row(168, 'FUEL', world.infFuel ? '∞' : Math.round(jet.fuel * 2.2046 / 100) * 100 + ' LB', jet.fuel < 1500 ? AMB : GRN);
  row(208, 'BINGO', '2800 LB');
  row(248, 'TIME', String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0'));
  row(288, 'MODE', fcsName(jet.mode).split(' ')[0].toUpperCase());
}
function drawPCD(d) {   // F-35 panoramic cockpit display: engine · attitude · situation · stores/cautions
  const g = d.g, W = d.px[0], H = d.px[1];
  const fns = [drawENG, drawADI, drawSD, drawSTO];
  d.portals.forEach((p, i) => { fns[i](p); g.drawImage(p.cv, i * 300, 0); });
  // caution strip across the bottom of the stores portal
  const E = F22C.eng, L = [];
  if (!E.C.run) L.push(E.C.sw ? 'ENG START' : 'ENG OFF');
  if (jet.fuel < Math.min(1200, jet.d.fuelMax * 0.15) && !world.infFuel) L.push('BINGO');
  if (jet.gear > 0.5 && !jet.onGround && jet.V > jet.d.gearSpeed) L.push('GEAR SPD');
  if (L.length) { g.fillStyle = 'rgba(0,0,0,0.85)'; g.fillRect(900, 60, 300, 26 * L.length + 10); g.fillStyle = AMB; g.font = '700 22px "Barlow Condensed", sans-serif'; g.textAlign = 'left'; L.forEach((t, j) => g.fillText(t, 912, 82 + j * 26)); }
  g.strokeStyle = '#0d1410'; g.lineWidth = 6; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(i * 300, 0); g.lineTo(i * 300, H); g.stroke(); }
}
function drawStartPanel() {
  const s = F22C.sp, g = s.g, W = s.px[0], H = s.px[1];
  g.fillStyle = '#2b2e30'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#34383a'; for (let y = 0; y < H; y += 6) g.fillRect(0, y, W, 1);
  g.strokeStyle = '#191b1c'; g.lineWidth = 6; g.strokeRect(3, 3, W - 6, H - 6);
  for (const [x, y] of [[16, 16], [W - 16, 16], [16, H - 16], [W - 16, H - 16]]) { g.fillStyle = '#5b5f61'; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); }
  g.fillStyle = '#e9e6dc'; g.font = '700 24px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.fillText('ELEC · APU · ARM', W / 2, 60); g.fillText('ENGINE START', W / 2, 300);
  for (const sw of f22Switches()) {
    const cx = sw.x + sw.w / 2, hov = F22C.hover === sw.id;
    g.fillStyle = hov ? '#4a5258' : '#202325'; g.fillRect(sw.x, sw.y, sw.w, sw.h); g.strokeStyle = hov ? '#ffd27a' : '#111'; g.lineWidth = hov ? 4 : 2; g.strokeRect(sw.x, sw.y, sw.w, sw.h);
    g.fillStyle = '#e9e6dc'; g.font = '700 ' + (sw.h > 160 ? 24 : 20) + 'px "Barlow Condensed", sans-serif'; g.fillText(sw.label, cx, sw.y + sw.h - 14);
    const by = sw.y + sw.h * 0.45;
    if (sw.kind === 'push') {   // illuminated push button
      g.fillStyle = sw.lamp === 'RUN' ? '#3cff7a' : sw.lamp === 'START' ? '#ffbf3a' : '#3a3d3f'; g.fillRect(cx - 38, by - 34, 76, 56);
      g.strokeStyle = '#0c0d0e'; g.lineWidth = 3; g.strokeRect(cx - 38, by - 34, 76, 56);
      g.fillStyle = sw.lamp ? '#102010' : '#777'; g.font = '700 20px "Barlow Condensed", sans-serif'; g.fillText(sw.lamp || 'APU', cx, by + 2);
    } else {   // toggle lever (up = on), optional red guard
      g.fillStyle = '#121314'; g.beginPath(); g.arc(cx, by, 20, 0, 7); g.fill();
      g.strokeStyle = '#d8d6d0'; g.lineWidth = 10; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx, by); g.lineTo(cx, by + (sw.on ? -42 : 42)); g.stroke(); g.lineCap = 'butt';
      g.fillStyle = '#efeee8'; g.beginPath(); g.arc(cx, by + (sw.on ? -44 : 44), 9, 0, 7); g.fill();
      g.fillStyle = '#9a968a'; g.font = '600 15px "Barlow Condensed", sans-serif'; g.fillText('ON', cx + 34, by - 32); g.fillText('OFF', cx + 34, by + 40);
      if (sw.guard && !sw.on) { g.strokeStyle = 'rgba(200,30,30,0.9)'; g.lineWidth = 5; g.strokeRect(cx - 30, by - 56, 60, 112); }
      if (sw.lamp) { g.fillStyle = sw.lamp === 'RUN' ? '#3cff7a' : '#ffbf3a'; g.beginPath(); g.arc(cx - 40, by - 40, 9, 0, 7); g.fill(); }
    }
  }
}
// ---- 3D entries ----
function f22Entries(jMp, jets) {
  const base = jMp(jet.q, jet.pos), bus = f22Bus(), fr = F22C.frame++;
  const draws = { sd: drawSD, adi: drawADI, eng: drawENG, sto: drawSTO, ufdl: drawUFDL, ufdr: drawUFDR, pcd: drawPCD };
  let i = 0;
  const DSP = curDisp();
  for (const k in DSP) {
    const d = DSP[k];
    if (!d.panel) d.panel = R.makePanel(d.cv, 0.12);
    const on = k === 'ufdl' || k === 'ufdr' ? F22C.power : bus;
    if (k === 'pcd' && d.cv.width !== d.px[0]) { d.cv.width = d.px[0]; }
    if ((fr + i) % 3 === 0 || d.wasOn !== on) { if (on) draws[k](d); else f22Off(d); R.updatePanel(d.panel, d.cv); d.wasOn = on; }
    d.panel.mat.emis = on ? 0.12 : 0;
    jets.push({ M: M4.mul(base, f22Local(d)), model: d.panel, shadow: false, tint: on ? [1, 1, 1, 1] : [0.2, 0.2, 0.2, 1] });
    i++;
  }
  const s = F22C.sp;
  if (!s.panel) s.panel = R.makePanel(s.cv, 0.1);
  if (fr % 2 === 0) { drawStartPanel(); R.updatePanel(s.panel, s.cv); }
  jets.push({ M: M4.mul(base, f22SpLocal()), model: s.panel, shadow: false, tint: [0.2, 0.2, 0.2, 1] });
}
function f22Hit(mx, my) {
  if (camMode !== 'cockpit' || AST.on || !VPlast || jet.crashed || !isF22()) return null;
  const cgp = jet.d.cg, base = M4.mul(M4.fromQT(jet.q, [0, 0, 0]), M4.trans([-cgp[0], -cgp[1], -cgp[2]]));
  const M = M4.mul(base, f22SpLocal()), w = hud.clientWidth, h = hud.clientHeight, P = F22C.sp.px;
  const scr = (u, v) => { const wp = M4.xf(M, [u - 0.5, 0.5 - v, 0], 1); const c = M4.xf(VPlast, add(wp, sub(jet.pos, camPos)), 1); if (c[3] <= 0) return null; return [(c[0] / c[3] * 0.5 + 0.5) * w, (1 - (c[1] / c[3] * 0.5 + 0.5)) * h]; };
  for (const s of f22Switches()) {
    const q = [scr(s.x / P[0], s.y / P[1]), scr((s.x + s.w) / P[0], s.y / P[1]), scr((s.x + s.w) / P[0], (s.y + s.h) / P[1]), scr(s.x / P[0], (s.y + s.h) / P[1])];
    if (q.some(p => !p)) continue;
    let inside = false;   // point in the projected quadrilateral
    for (let a = 0, b = 3; a < 4; b = a++) if (((q[a][1] > my) !== (q[b][1] > my)) && (mx < (q[b][0] - q[a][0]) * (my - q[a][1]) / (q[b][1] - q[a][1]) + q[a][0])) inside = !inside;
    if (inside) return s;
  }
  return null;
}
// HUD glass outline in screen space (the HUD only draws inside it)
function f22HudBox(proj) {
  const pts = (isRaptor() ? [[-0.15, 1.57, -6.47], [0.15, 1.57, -6.47], [-0.15, 1.86, -6.47], [0.15, 1.86, -6.47]] : [[-0.34, 0.66, -7.55], [0.34, 0.66, -7.55], [-0.34, 1.12, -7.55], [0.34, 1.12, -7.55]]).map(p => proj(jet.worldPoint(p)));
  if (pts.some(p => !p)) return null;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) };
}
// mouse: the cockpit cursor clicks switches; while it is on, the left button does not fire or grab the stick
canvas.addEventListener('mousedown', e => {
  if (!started || paused || e.button !== 0 || !isF22() || camMode !== 'cockpit') return;
  const s = F22C.cursor ? f22Hit(e.clientX, e.clientY) : null;
  if (s) { e.stopImmediatePropagation(); e.preventDefault(); f22Click(s.id); return; }
  if (F22C.cursor) { F22C.cursor = false; F22C.hover = null; canvas.style.cursor = ''; msg('Mouse captured — press I for the cockpit cursor again', '#9fd4ff'); e.stopImmediatePropagation(); e.preventDefault(); try { lockRaw(); } catch (err) { } }
}, true);
addEventListener('mousemove', e => { if (F22C.cursor && isF22() && camMode === 'cockpit' && started && !paused) { const s = f22Hit(e.clientX, e.clientY); F22C.hover = s ? s.id : null; canvas.style.cursor = s ? 'pointer' : 'default'; } else if (F22C.hover) { F22C.hover = null; canvas.style.cursor = ''; } });
addEventListener('keydown', e => {
  if (!started || paused || e.repeat) return;
  if (e.code === 'KeyI' && isF22() && !AST.on) { F22C.cursor = !F22C.cursor; if (F22C.cursor) { try { document.exitPointerLock && document.exitPointerLock(); } catch (err) { } } msg(F22C.cursor ? 'Cockpit cursor on — click switches (I to fly with the mouse again)' : 'Cockpit cursor off', '#9fd4ff'); }
});

/* ================= EJECTION SEAT =================
   U twice: the canopy is blown off, the seat's rocket fires the pilot clear of the jet, the parachute opens (above 4,500 m a
   drogue stabilises the free fall first), you steer it down (A/D turn, W drives forward) and land on foot; in the sea you float. */
let EJ = null, ejArmT = 0, seatModel = null, chuteModel = null;
const CANOPY_NODES = { f22: ['door_dside_f', 'window_lf'], f35: ['canopy_1'], b2: ['canopy_B-2-canopy_1'] };
function ejBuildModels() {
  if (seatModel) return;
  // ---- seat (ACES II style), metres in the pilot's frame: origin under the feet, -Z forward ----
  const parts = {};
  const P = (col) => (parts[col] = parts[col] || { pos: [], nrm: [], idx: [], color: col.split(',').map(Number) });
  const box = (col, cx, cy, cz, sx, sy, sz) => {
    const p = P(col), F = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]];
    for (const [n, u, v] of F) {
      const b = p.pos.length / 3, h = [sx / 2, sy / 2, sz / 2], c = [cx + n[0] * h[0], cy + n[1] * h[1], cz + n[2] * h[2]];
      for (const [a, bb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { p.pos.push(c[0] + (u[0] * h[0] * a + v[0] * h[0] * bb), c[1] + (u[1] * h[1] * a + v[1] * h[1] * bb), c[2] + (u[2] * h[2] * a + v[2] * h[2] * bb)); p.nrm.push(...n); }
      p.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  };
  const tube = (col, a, b, r) => {   // thin 4-sided strut between two points
    const p = P(col), d = norm(sub(b, a)), t1 = norm(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), t2 = cross(d, t1), base = p.pos.length / 3;
    for (let i = 0; i < 4; i++) { const an = i * Math.PI / 2, o = add(scl(t1, Math.cos(an) * r), scl(t2, Math.sin(an) * r)); p.pos.push(...add(a, o), ...add(b, o)); const n = norm(o); p.nrm.push(...n, ...n); }
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, A = base + i * 2, B = base + j * 2; p.idx.push(A, B, A + 1, B, B + 1, A + 1); }
  };
  const G = '0.16,0.17,0.16,1', D = '0.08,0.08,0.085,1', Y = '0.92,0.72,0.08,1', K = '0.05,0.05,0.05,1', M = '0.45,0.46,0.47,1';
  box(G, 0, 0.50, 0.0, 0.46, 0.12, 0.48);          // seat bucket / survival kit
  box(D, 0, 0.58, 0.02, 0.42, 0.05, 0.42);         // cushion
  box(G, 0, 0.98, 0.25, 0.48, 0.86, 0.12);         // back
  box(D, 0, 0.98, 0.19, 0.40, 0.76, 0.04);         // back pad
  box(G, 0, 1.52, 0.24, 0.30, 0.26, 0.16);         // headrest / parachute container
  box(M, -0.25, 0.95, 0.22, 0.04, 0.98, 0.10); box(M, 0.25, 0.95, 0.22, 0.04, 0.98, 0.10);   // side rails
  box(K, 0, 0.47, 0.34, 0.16, 0.20, 0.10);         // rocket catapult
  for (let i = 0; i < 4; i++) box(i % 2 ? K : Y, 0, 0.42 - i * 0.025, -0.28, 0.22, 0.025, 0.035);   // yellow-and-black ejection handle
  box(Y, -0.18, 0.40, -0.26, 0.03, 0.12, 0.03); box(Y, 0.18, 0.40, -0.26, 0.03, 0.12, 0.03);
  seatModel = R.makeMesh(Object.values(parts));
  // ---- parachute: 24-gore round canopy (olive drab) on suspension lines; origin where the risers meet ----
  const gores = 24, rings = 9, Rd = 3.7, ys = 5.6, Hd = 2.5, amax = 80 * D2R, ca = Math.cos(amax);
  const orange = { pos: [], nrm: [], idx: [], color: [0.29, 0.32, 0.17, 1] }, white = { pos: [], nrm: [], idx: [], color: [0.36, 0.39, 0.22, 1] };   // olive drab gores, two shades
  for (let gI = 0; gI < gores; gI++) {
    const p = gI % 2 ? white : orange, b = p.pos.length / 3, sub3 = 3;
    for (let i = 0; i <= rings; i++) {
      const a = 0.06 + (amax - 0.06) * i / rings, r0 = Rd * Math.sin(a), y = ys + Hd * (Math.cos(a) - ca) / (1 - ca);
      for (let s = 0; s <= sub3; s++) {
        const f = s / sub3, ph = (gI + f) / gores * Math.PI * 2, bulge = 1 + 0.05 * Math.sin(Math.PI * f) * Math.sin(a);
        const x = Math.cos(ph) * r0 * bulge, z = Math.sin(ph) * r0 * bulge;
        p.pos.push(x, y, z); const n = norm([Math.cos(ph) * Math.sin(a), Math.cos(a) * 1.4, Math.sin(ph) * Math.sin(a)]); p.nrm.push(...n);
      }
    }
    for (let i = 0; i < rings; i++) for (let s = 0; s < sub3; s++) { const A = b + i * (sub3 + 1) + s, B = A + sub3 + 1; p.idx.push(A, B, A + 1, A + 1, B, B + 1); }
  }
  const lines = { pos: [], nrm: [], idx: [], color: [0.82, 0.8, 0.74, 1] };
  parts['l'] = lines;
  for (let gI = 0; gI < gores; gI++) { const ph = gI / gores * Math.PI * 2, r0 = Rd * Math.sin(amax); const sk = [Math.cos(ph) * r0, ys, Math.sin(ph) * r0], base = [Math.cos(ph) * 0.22, 0.05, Math.sin(ph) * 0.12];
    tube('0.82,0.8,0.74,1', base, sk, 0.008); }
  tube('0.3,0.3,0.28,1', [-0.2, 0.05, 0], [-0.22, -0.05, 0.02], 0.02); tube('0.3,0.3,0.28,1', [0.2, 0.05, 0], [0.22, -0.05, 0.02], 0.02);
  const lineParts = Object.keys(parts).filter(k => k.startsWith('0.82') || k.startsWith('0.3,')).map(k => parts[k]);
  chuteModel = R.makeMesh([orange, white].concat(lineParts));
}
const EJ_SEATED = { hipL: 1.45, hipR: 1.45, kneeL: -1.4, kneeR: -1.4, shL: 0.35, shR: 0.35, abL: 0.1, abR: 0.1, elL: 0.9, elR: 0.9, lean: -0.05, dy: 0 };
const EJ_HANG = { hipL: 0.25, hipR: 0.15, kneeL: -0.35, kneeR: -0.25, shL: 2.75, shR: 2.75, abL: 0.25, abR: 0.25, elL: 0.35, elR: 0.35, lean: 0.05, dy: 0 };
const EJ_FALL = { hipL: 0.6, hipR: 0.6, kneeL: -1.0, kneeR: -1.0, shL: 1.2, shR: 1.2, abL: 1.0, abR: 1.0, elL: 0.6, elR: 0.6, lean: 0.3, dy: 0 };
function ejectPress() {
  if (!started || paused || AST.on || EJ || jet.crashed || !CANOPY_NODES[plane.key]) return;
  if (time - ejArmT > 1.5) { ejArmT = time; msg('EJECT? Press U again to pull the handle', '#ff6a55'); audio.beep(900, 0.12, 0.03); return; }
  eject();
}
function eject() {
  ejBuildModels();
  const big = plane.key === 'b2', s = big ? 0.95 : 0.84, e = plane.eye, up = qrot(jet.q, [0, 1, 0]);
  EJ = { phase: 'canopy', t: 0, s, q: jet.q.slice(), pos: jet.worldPoint([e[0], e[1] - 1.6 * s, e[2] + 0.06]), vel: jet.vel.slice(), thr: jet.throttle, inflate: 0, yaw: eulerOf(jet.q).hdg, swing: 0, swingV: 0,
    can: { pos: jet.pos.slice(), q: jet.q.slice(), vel: add(jet.vel, scl(up, 14)), w: 2.6 + Math.random(), axis: qrot(jet.q, [1, 0, 0]) }, seat: null, plane: plane.key, model: plane.key === 'f22' ? null : plane.key === 'f35' ? f35Model : b2Model };
  audio.burst(0.6, 900, 120, 0.5); spawn({ p: jet.worldPoint([e[0], e[1] + 0.3, e[2]]), s: 2.5, g: 8, life: 0.4, k: 0, c: [0.75, 0.73, 0.7, 0.7] });
  msg('Canopy jettisoned', '#ffb04a');
  if (camMode !== 'cockpit') { zoom = 1; }
}
function ejDrag(v, k) { const sp = len(v); return scl(v, -k * sp); }
function ejStep(dt) {
  if (!EJ) return;
  const E = EJ, g = [0, -9.81, 0], wind = windAt(E.pos), k = c => keys[c] ? 1 : 0;
  E.t += dt;
  // flying canopy: thrown up and back, tumbling, falls to the ground
  if (E.can) { const c = E.can; c.vel = add(c.vel, scl(add(g, ejDrag(sub(c.vel, wind), 0.012)), dt)); c.pos = add(c.pos, scl(c.vel, dt)); c.q = qnorm(qmul(qaxis(c.axis, -c.w * dt), c.q));
    const gh = Math.max(FM.ground(c.pos[0], c.pos[2]), 0); if (c.pos[1] < gh + 0.3) { c.pos[1] = gh + 0.3; c.vel = [0, 0, 0]; c.w = 0; } }
  // separated seat falls away on its own
  if (E.seat) { const st = E.seat; if (!st.down) { st.vel = add(st.vel, scl(add(g, ejDrag(sub(st.vel, wind), 0.006)), dt)); st.pos = add(st.pos, scl(st.vel, dt)); st.q = qnorm(qmul(qaxis(st.axis, st.w * dt), st.q));
    const gh = Math.max(FM.ground(st.pos[0], st.pos[2]), 0); if (st.pos[1] < gh) { st.pos[1] = gh; st.down = true; } } }
  if (E.phase === 'canopy') { E.pos = jet.worldPoint([plane.eye[0], plane.eye[1] - 1.6 * E.s, plane.eye[2] + 0.06]); E.vel = jet.vel.slice(); E.q = jet.q.slice(); if (E.t > 0.3) { E.phase = 'seat'; E.t = 0; audio.boom(0.55); msg('EJECT · EJECT · EJECT', '#ff6a55'); } return; }
  const up = [0, 1, 0], alt = E.pos[1], sig = atm(Math.max(0, alt)).sigma;
  if (E.phase === 'seat') {   // catapult + rocket: ~14 g along the seat's spine for 0.4 s, then windblast drag
    const spine = qrot(E.q, [0, 1, 0]);
    let a = add(g, ejDrag(sub(E.vel, wind), 0.0027 * sig));
    if (E.t < 0.42) { a = add(a, add(scl(spine, 135), scl(qrot(E.q, [0, 0, 1]), 8))); for (let i = 0; i < 3; i++) spawn({ p: add(E.pos, add(scl(spine, 0.3), qrot(E.q, [0, 0, 0.35]))), v: add(E.vel, add(scl(spine, -60 - Math.random() * 30), [Math.random() * 6 - 3, 0, Math.random() * 6 - 3])), s: 0.5, g: 2.2, life: 0.18 + Math.random() * 0.12, k: 1, c: [1, 0.7, 0.35, 1] });
      spawn({ p: E.pos.slice(), v: add(E.vel, scl(spine, -30)), s: 1.2, g: 5, life: 2.5, k: 0, c: [0.8, 0.78, 0.75, 0.55] }); }
    E.vel = add(E.vel, scl(a, dt)); E.pos = add(E.pos, scl(E.vel, dt));
    E.q = qnorm(qmul(qaxis(qrot(E.q, [1, 0, 0]), 0.5 * dt), E.q));   // the seat pitches back a little as it stabilises
    const spd = len(sub(E.vel, wind)), agl = alt - Math.max(FM.ground(E.pos[0], E.pos[2]), 0);
    if (E.t > 1.6 && agl > 1000) { E.phase = 'free'; E.t = 0; ejSeparate(); msg('Seat away — free fall. SPACE opens the parachute (it opens itself at 1,000 m)', '#9fd4ff'); }
    else if (E.t > 1.8 && spd < 150) { ejSeparate(); ejChute(); }
  } else if (E.phase === 'free') {   // stabilised free fall: A/D turn, W tracks forward; SPACE pulls the ripcord, the automatic opener fires at 1,000 m
    E.yaw += (k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft')) * dt * 1.2;
    const f = [Math.sin(E.yaw), 0, -Math.cos(E.yaw)];
    E.vel = add(E.vel, scl(add(add(g, ejDrag(sub(E.vel, wind), 0.0034 * sig)), scl(f, (k('KeyW') || k('ArrowUp')) ? 9 : 0)), dt)); E.pos = add(E.pos, scl(E.vel, dt));
    if (alt - Math.max(FM.ground(E.pos[0], E.pos[2]), 0) < 1000) { msg('Automatic opener — 1,000 m', '#ffb04a'); ejChute(); }
  } else if (E.phase === 'chute') {   // round canopy: ~6.5 m/s descent at sea level, drifts with the wind, A/D turn, W drives forward
    E.inflate = Math.min(1, E.inflate + dt / 1.6);
    E.yaw += (k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft')) * dt * 0.55;
    const f = [Math.sin(E.yaw), 0, -Math.cos(E.yaw)], drive = k('KeyW') || k('ArrowUp') ? 3.2 : 1.0;
    const tgt = add(add(wind, scl(f, drive)), [0, -6.5 / Math.sqrt(sig), 0]);
    const rate = 0.5 + 3.2 * E.inflate * E.inflate;
    E.vel = add(E.vel, scl(sub(tgt, E.vel), 1 - Math.exp(-rate * dt)));
    E.pos = add(E.pos, scl(E.vel, dt));
    E.swingV += (-E.swing * 2.6 - E.swingV * 0.6 + (k('KeyA') - k('KeyD')) * 0.4) * dt; E.swing += E.swingV * dt;   // pendulum under the canopy
    const gl = FM.ground(E.pos[0], E.pos[2]), water = gl < 0, gh = Math.max(gl, 0);
    if (E.pos[1] <= gh) { E.pos[1] = gh; ejLand(water); }
  } else if (E.phase === 'landed' || E.phase === 'water') {
    E.inflate = Math.max(0, E.inflate - dt / 2.5); E.lay = Math.min(1, (E.lay || 0) + dt / 2.5);
    if (E.phase === 'water') { E.pos[1] = Math.sin(time * 1.3) * 0.25 - 0.9; }
    else if (!AST.on && E.t > 1.2 && !E.walked) { E.walked = true; ejToFoot(); }
  }
}
function ejPull() {   // SPACE: open the parachute now (after the seat has fired)
  const E = EJ; if (!E) return;
  if (E.phase === 'free') ejChute();
  else if (E.phase === 'seat' && E.t > 0.8) { ejSeparate(); ejChute(); }
  else if (E.phase === 'chute') msg('Parachute already open', '#9fd4ff');
}
function ejSeparate() {
  const E = EJ; E.seat = { pos: E.pos.slice(), q: E.q.slice(), vel: add(E.vel, [0, -2, 0]), axis: qrot(E.q, [1, 0, 0]), w: 1.5 };
}
function ejChute() {
  const E = EJ; E.phase = 'chute'; E.t = 0; E.inflate = 0.05; E.yaw = Math.atan2(E.vel[0], -E.vel[2]) || E.yaw;
  audio.burst(0.35, 400, 80, 1.2); msg('Parachute open — A/D steer · W drive forward · V camera', '#9fe0a0');
}
function ejLand(water) {
  const E = EJ; E.phase = water ? 'water' : 'landed'; E.t = 0; E.vel = [0, 0, 0]; E.landYaw = E.yaw;
  audio.burst(0.3, 300, 60, 0.6);
  msg(water ? 'Splashdown — you are in the sea. R to respawn' : 'Touchdown! Parachute landing fall. R to respawn', water ? '#9fd4ff' : '#9fe0a0');
}
function ejToFoot() {   // walk away from the landing as the astronaut-style on-foot character
  const E = EJ;
  AST.on = true; AST.mode = 'surface'; AST.body = null; AST.o2 = 1; AST.walk = 0; AST.vel = [0, 0, 0]; AST.yaw = 0; AST.grounded = true;
  AST.fwd0 = [Math.sin(E.yaw), 0, -Math.cos(E.yaw)]; AST.pos = [E.pos[0], FM.ground(E.pos[0], E.pos[2]), E.pos[2]];
  msg('On the ground — W/A/S/D walk · Shift run · R to respawn', '#9fe0a0');
}
// orientation of the pilot: in the seat it follows the seat; under the canopy it hangs upright, facing the drive direction, swinging
function ejPilotQ() {
  const E = EJ;
  if (E.phase === 'canopy' || E.phase === 'seat') return E.q;
  const f = [Math.sin(E.yaw), 0, -Math.cos(E.yaw)], r = [Math.cos(E.yaw), 0, Math.sin(E.yaw)];
  let q = qFromCols(r, [0, 1, 0], scl(f, -1));
  if (E.phase === 'free') q = qmul(qaxis(r, -1.2), q);   // belly to earth
  else q = qmul(qaxis(f, E.swing * 0.35), qmul(qaxis(r, Math.sin(time * 0.9) * 0.04), q));
  return q;
}
function ejEntries(rel, jets) {
  if (!EJ || !astroModel) return;
  const E = EJ;
  if (E.can) jets.push({ M: M4.mul(M4.fromQT(E.can.q, rel(E.can.pos)), M4.trans(scl(jet.d.cg, -1))), model: E.model || undefined, shadow: true, hide: n => !CANOPY_NODES[E.plane].includes(n) });
  if (E.seat) jets.push({ M: M4.mul(M4.fromQT(E.seat.q, rel(E.seat.pos)), M4.scale([1, 1, 1])), model: seatModel, shadow: true });
  if (AST.on) { ejChuteOnGround(rel, jets); return; }
  const q = ejPilotQ(), s = E.s;
  const firstP = camMode === 'cockpit';
  if (E.phase === 'canopy' || E.phase === 'seat') {
    jets.push({ M: M4.fromQT(q, rel(E.pos)), model: seatModel, shadow: true });
    if (!firstP) jets.push({ M: M4.mul(M4.fromQT(q, rel(E.pos)), M4.scale([s, s, s])), model: charModel(), shadow: true, partM: charPartM(EJ_SEATED) });
    return;
  }
  const pose = E.phase === 'free' ? EJ_FALL : E.phase === 'chute' ? EJ_HANG : E.phase === 'water' ? EJ_HANG : SEATED;
  if (!firstP) jets.push({ M: M4.mul(M4.fromQT(q, rel(E.pos)), M4.scale([s, s, s])), model: charModel(), shadow: true, partM: charPartM(pose) });
  if (E.phase === 'free') {   // small drogue streaming above
    const dq = qFromCols([1, 0, 0], [0, 1, 0], [0, 0, 1]);
    jets.push({ M: M4.mul(M4.fromQT(dq, rel(add(E.pos, [0, 3.2, 0]))), M4.scale([0.18, 0.3, 0.18])), model: chuteModel, shadow: false });
  } else ejChuteOnGround(rel, jets);
}
function ejChuteOnGround(rel, jets) {   // inflating, flying, and finally collapsing canopy
  const E = EJ; if (E.phase !== 'chute' && E.phase !== 'landed' && E.phase !== 'water') return;
  const inf = E.inflate, wob = Math.sin(time * 1.7) * 0.02 * inf;
  let sx = 0.08 + 0.92 * Math.pow(inf, 0.7) * (1 + wob), sy = 1.6 - 0.6 * Math.min(1, inf * 1.3);
  const conf = add(E.pos, [0, 1.45 * E.s, 0]);
  let q = ejPilotQ();
  if (E.phase === 'chute') q = qmul(qaxis(qrot(q, [0, 0, 1]), -E.swing * 0.12), q);
  if (E.phase !== 'chute') {   // collapses and lies down downwind
    const lay = E.lay || 0, wd = windAt(E.pos), dir = len([wd[0], 0, wd[2]]) > 0.3 ? norm([wd[0], 0, wd[2]]) : [Math.sin(E.yaw), 0, -Math.cos(E.yaw)];
    const ax = norm(cross([0, 1, 0], dir));
    q = qmul(qaxis(ax, lay * 1.45), qFromCols([1, 0, 0], [0, 1, 0], [0, 0, 1]));
    sx = Math.max(sx, 0.35 + 0.4 * (1 - lay)); sy = 1 - 0.85 * lay;
    jets.push({ M: M4.mul(M4.fromQT(q, rel(add([E.pos[0], Math.max(FM.ground(E.pos[0], E.pos[2]), 0) + (E.phase === 'water' ? -0.6 : 0.05), E.pos[2]], scl(dir, 1.0)))), M4.scale([sx, sy, sx])), model: chuteModel, shadow: true });
    return;
  }
  jets.push({ M: M4.mul(M4.fromQT(q, rel(conf)), M4.scale([sx, sy, sx])), model: chuteModel, shadow: true });
}
function ejCam() {
  const E = EJ, up = [0, 1, 0];
  const base = E.phase === 'canopy' || E.phase === 'seat' ? E.pos : E.pos;
  const ly = look.yaw || 0, lp = look.pitch || 0, h = E.phase === 'canopy' || E.phase === 'seat' ? eulerOf(E.q).hdg : E.yaw;
  const f = [Math.sin(h), 0, -Math.cos(h)], r = [Math.cos(h), 0, Math.sin(h)];
  const f2 = norm(add(scl(f, Math.cos(ly)), scl(r, -Math.sin(ly))));
  const dir = norm(add(scl(f2, Math.cos(lp)), scl(up, Math.sin(lp))));
  if (camMode === 'cockpit') {   // helmet view: look up (right-drag) to see the canopy above you
    camPos = E.phase === 'canopy' || E.phase === 'seat' ? add(E.pos, qrot(E.q, [0, 1.6 * E.s, -0.05])) : add(base, [0, 1.6 * E.s, 0]);
    camQ = evaLookQ(dir, up);
  } else {
    const zd = clamp(zoom, 0.25, 6), dist = (E.phase === 'chute' ? 14 : 9) * zd;
    camPos = sub(add(base, [0, 2.5 + (E.phase === 'chute' ? 2.5 : 0), 0]), scl(dir, dist));
    const gh = Math.max(FM.ground(camPos[0], camPos[2]), 0) + 1; if (camPos[1] < gh) camPos[1] = gh;
    camQ = evaLookQ(norm(sub(add(base, [0, E.phase === 'chute' ? 2.5 : 1.0, 0]), camPos)), up);
  }
}
function drawEjectHUD(w, h) {
  const E = EJ, agl = E.pos[1] - Math.max(FM.ground(E.pos[0], E.pos[2]), 0);
  ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(10,14,18,0.6)'; ctx.fillRect(16, h - 150, 300, 134);
  ctx.fillStyle = '#ffd27a'; ctx.font = '700 18px "Barlow Condensed", sans-serif';
  ctx.fillText({ canopy: 'CANOPY JETTISON', seat: 'SEAT ROCKET', free: 'FREE FALL — SPACE TO OPEN', chute: 'UNDER CANOPY', landed: 'ON THE GROUND', water: 'IN THE WATER' }[E.phase], 30, h - 124);
  ctx.fillStyle = '#e8f0ec'; ctx.font = '600 16px "Barlow Condensed", sans-serif';
  ctx.fillText('Height ' + Math.round(agl) + ' m   ·   descent ' + Math.max(0, -E.vel[1]).toFixed(1) + ' m/s', 30, h - 98);
  ctx.fillText('Speed ' + Math.round(len(E.vel) * 3.6) + ' km/h', 30, h - 76);
  ctx.fillStyle = '#9fb4c4'; ctx.font = '500 14px "Barlow Condensed", sans-serif';
  ctx.fillText(E.phase === 'chute' ? 'A/D steer · W drive forward · V camera · right-drag look' : E.phase === 'free' || E.phase === 'seat' ? 'SPACE open parachute · A/D turn · W track forward · V camera' : 'V camera · right-drag look · R respawn', 30, h - 52);
  ctx.fillText(jet.crashed ? 'Your ' + (PLANES[E.plane] ? PLANES[E.plane].label : 'jet') + ' crashed' : 'Your jet is flying on without you', 30, h - 30);
}

/* ================= RIFLE: AR-15 with EOTech XPS3 and G33 magnifier (operator on foot) =================
   1 draw / holster · left mouse fire · right mouse aim · R reload (tactical or empty, with bolt release) · B flip the magnifier ·
   X high ready · Q/E lean · I inspect · F semi / auto · Shift run (low ready). First person: V. */
let wpnModel = null, rangeModel = null, plateModel = null;
const WPP = { muzzle: [0, -0.0744, -0.394], grip: [0, -0.1927, 0.2158], foregrip: [0, -0.1387, -0.1838], magwell: [0, -0.1327, 0.025], ejection: [0.036, -0.0787, 0.0418],
  hinge: [0.026, -0.02, 0.0982], g33rear: [0, 0, 0.1486], eye: [0, 0, 0.2206], bcg: 0.085 };
const WPN_T = [0.0289, 1.6562, -0.2956];   // weapon frame -> operator body frame (both face -Z), from the converter
const RIFLE = { rpm: 800, mag: 30, mv: 870, spreadHip: 0.016, spreadAds: 0.0012 };
const WS = { leanE: 0, spr: { p: [0, 0, 0], v: [0, 0, 0], r: [0, 0, 0], w: [0, 0, 0] }, rec: { p: [0, 0, 0], v: [0, 0, 0], r: [0, 0, 0], w: [0, 0, 0] }, out: false, draw: 0, ammo: 29, chamber: true, auto: true, ads: 0, adsHold: false, magOn: false, mag3: 0, hrOn: false, hr: 0, lean: 0, sprint: 0,
  insp: -1, rel: -1, relEmpty: false, relDone: {}, trig: false, cd: 0, kick: 0, kickRoll: 0, bcg: 0, sx: 0, sy: 0, mdx: 0, mdy: 0, hits: 0, shots: 0, dropped: [], flash: 0 };
window.__WS = WS;
const wpnOK = () => started && !paused && AST.on && AST.mode !== 'space';
const wpnArmed = () => WS.out && wpnOK();
function wpnToggle() {
  if (!useOp()) { msg('Pick the Operator as your character in the menu to carry the rifle', '#ffb04a'); return; }
  if (WS.rel >= 0 || WS.insp >= 0) return;
  WS.out = !WS.out; WS.draw = 0; WS.ads = 0; WS.adsHold = false; WS.trig = false; WS.lean = 0;
  audio.burst(0.12, 1200, 300, 0.12);
  if (WS.out) msg('AR-15 · ' + (WS.chamber ? WS.ammo + 1 : WS.ammo) + ' rounds · ' + (WS.auto ? 'AUTO' : 'SEMI') + ' — right mouse aim, R reload, B magnifier, X high ready, Q/E lean, I inspect', '#9fe0a0');
}
function wpnReload() {
  if (!wpnArmed() || WS.rel >= 0 || WS.draw < 1) return;
  if (WS.ammo >= RIFLE.mag - 1 && WS.chamber) { msg('Magazine full', '#9fd4ff'); return; }
  WS.rel = 0; WS.relEmpty = !WS.chamber; WS.relDone = {}; WS.adsHold = false; WS.insp = -1;
}
function wpnInspect() { if (!wpnArmed() || WS.rel >= 0 || WS.draw < 1) return; WS.insp = 0; WS.ads = Math.min(WS.ads, 0.3); }
function wpnMagnifier() { if (!wpnArmed()) return; WS.magOn = !WS.magOn; audio.mech('flip', 0.8); msg('G33 magnifier ' + (WS.magOn ? 'in — 3×' : 'flipped to the side — 1×'), '#9fd4ff'); }
// body cameras: 8 = helmet cam (GoPro on the side of the helmet), 9 = weapon cam (on the rifle's rail); press again to go back
let CAMX = null, EYE = null;
function bodyCam(k) {
  if (k === 'weapon' && !WS.out) { msg('Weapon cam: draw the rifle first (1)', '#ffb04a'); return; }
  CAMX = CAMX === k ? null : k; camMode = 'cockpit'; look.yaw = 0;
  msg(CAMX === 'helmet' ? 'Helmet cam · 8 to go back' : CAMX === 'weapon' ? 'Weapon cam · 9 to go back' : 'Eyes', '#9fd4ff');
}
function wpnMode() { if (!wpnArmed()) return; WS.auto = !WS.auto; audio.click(); msg('Selector: ' + (WS.auto ? 'AUTO' : 'SEMI'), '#9fd4ff'); }
// keys: captured before the flight controls so R does not respawn, I does not toggle the cockpit cursor, and so on
addEventListener('keydown', e => {
  if (!wpnOK() || e.repeat) return;
  const c = e.code; let used = true;
  if (c === 'Digit1') wpnToggle();
  else if (c === 'Digit8' || c === 'Digit9') bodyCam(c === 'Digit8' ? 'helmet' : 'weapon');
  else if (!WS.out) used = false;
  else if (c === 'KeyR') wpnReload();
  else if (c === 'KeyB') wpnMagnifier();
  else if (c === 'KeyX') { WS.hrOn = !WS.hrOn; }
  else if (c === 'KeyI') wpnInspect();
  else if (c === 'KeyF') wpnMode();
  else used = false;
  if (used) { e.__wpn = true; e.stopImmediatePropagation(); e.preventDefault(); }
}, true);
addEventListener('mousedown', e => { if (!wpnArmed()) return; if (e.button === 0 && document.pointerLockElement) WS.trig = true; if (e.button === 2) WS.adsHold = true; }, true);
addEventListener('mouseup', e => { if (e.button === 0) WS.trig = false; if (e.button === 2) WS.adsHold = false; });
addEventListener('mousemove', e => { if (wpnArmed() && document.pointerLockElement) { const [a, b] = mouseDelta(e); WS.mdx += a; WS.mdy += b; } });
// ---- steel targets beside the runway ----
const TARGETS = [];
function setupRange() {
  if (TARGETS.length) return;
  const base = [0, 0, 1300];
  [[22, -2], [35, 6], [50, -6], [70, 3], [95, -4], [130, 5], [180, 0]].forEach(([d, s], i) => {
    const x = base[0] + 55 + s, z = base[2] - d;   // a steel range east of the runway, 22 to 180 m out TARGETS.push({ pos: [x, 0, z], r: i < 3 ? 0.22 : 0.3, sw: 0, sv: 0, t: 0 });
  });
}
function buildRangeModels() {
  if (plateModel) return;
  const parts = {};
  const P = (col) => (parts[col] = parts[col] || { pos: [], nrm: [], idx: [], color: col.split(',').map(Number) });
  const box = (col, cx, cy, cz, sx, sy, sz) => { const p = P(col);
    for (const [n, u, v] of [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]]) {
      const b = p.pos.length / 3, h = [sx / 2, sy / 2, sz / 2], c = [cx + n[0] * h[0], cy + n[1] * h[1], cz + n[2] * h[2]];
      for (const [a, bb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { p.pos.push(c[0] + (u[0] * h[0] * a + v[0] * h[0] * bb), c[1] + (u[1] * h[1] * a + v[1] * h[1] * bb), c[2] + (u[2] * h[2] * a + v[2] * h[2] * bb)); p.nrm.push(...n); }
      p.idx.push(b, b + 1, b + 2, b, b + 2, b + 3); } };
  const disc = (col, r, th) => { const p = P(col), n = 24, b = p.pos.length / 3;
    for (const zf of [th / 2, -th / 2]) { p.pos.push(0, 0, zf); p.nrm.push(0, 0, Math.sign(zf)); for (let i = 0; i < n; i++) { const a = i / n * 6.2832; p.pos.push(Math.cos(a) * r, Math.sin(a) * r, zf); p.nrm.push(0, 0, Math.sign(zf)); } }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; p.idx.push(b, b + 1 + i, b + 1 + j); p.idx.push(b + n + 1, b + n + 2 + j, b + n + 2 + i); } };
  box('0.22,0.2,0.18,1', 0, 0.6, 0, 0.08, 1.2, 0.08); box('0.22,0.2,0.18,1', 0, 1.22, 0, 0.5, 0.06, 0.08); box('0.3,0.3,0.3,1', -0.22, 1.16, 0, 0.03, 0.12, 0.03); box('0.3,0.3,0.3,1', 0.22, 1.16, 0, 0.03, 0.12, 0.03);
  box('0.25,0.24,0.22,1', 0, 0.03, 0, 0.7, 0.06, 0.5);
  rangeModel = R.makeMesh(Object.values(parts));
  for (const k in parts) delete parts[k];
  disc('0.92,0.9,0.86,1', 1, 0.02); box('0.3,0.3,0.3,1', 0, 1.1, 0, 0.05, 0.25, 0.05);   // plate (scaled to its radius) and its hanger
  plateModel = R.makeMesh(Object.values(parts));
}
function rangeEntries(rel, jets) {
  if (!FLAT || !plateModel) return;
  for (const t of TARGETS) {
    const g = FM.ground(t.pos[0], t.pos[2]); t.pos[1] = g;
    const yaw = Math.atan2(t.pos[0] - 0, t.pos[2] - 1300 - 0) * 0;
    const q = qaxis([0, 1, 0], yaw);
    jets.push({ M: M4.fromQT(q, rel(t.pos)), model: rangeModel, shadow: true });
    // the plate hangs 0.95 m under the crossbar hinge and swings back when hit
    const hp = add(t.pos, [0, 1.2, 0]);
    jets.push({ M: M4.mul(M4.fromQT(qmul(q, qaxis([1, 0, 0], t.sw)), rel(hp)), M4.mul(M4.trans([0, -1.1 + 0.95 - t.r, 0]), M4.scale([t.r, t.r, 1]))), model: plateModel, shadow: true, partM: n => n.base });
  }
}
function plateCenter(t) { const hp = add(t.pos, [0, 1.2, 0]); return add(hp, [0, -Math.cos(t.sw) * (0.25 + t.r), Math.sin(t.sw) * (0.25 + t.r)]); }
// ---- shooting ----
function wpnFire() {
  const C = camFrame();
  const ads = WS.ads > 0.7, moving = (AST.spdS || 0) > 0.4;
  const spread = (ads ? RIFLE.spreadAds : RIFLE.spreadHip) * (moving ? 2.2 : 1) * (WS.hr > 0.3 ? 4 : 1);
  const a = Math.random() * 6.283, s = Math.sqrt(Math.random()) * spread;
  const f0 = camMode === 'cockpit' && WVM ? norm(M4.xf(WVM, [0, 0, -1], 0).slice(0, 3)) : C.f;   // first person: along the sight's axis, where the reticle is
  const dir = norm(add(f0, add(scl(C.r, Math.cos(a) * s), scl(C.u, Math.sin(a) * s))));
  const from = C.pos;
  // hitscan: steel plates (spheres around the plate centre), then the ground
  let best = 1e9, hitT = null;
  for (const t of TARGETS) { const c = plateCenter(t), oc = sub(c, from), tc = dot(oc, dir); if (tc < 0) continue; const d2 = dot(oc, oc) - tc * tc; if (d2 < t.r * t.r && tc < best) { best = tc; hitT = t; } }
  let gp = null;
  for (let d = 1; d < 900; d += d < 60 ? 0.5 : 2) { const p = add(from, scl(dir, d)); if (p[1] <= Math.max(FM.ground(p[0], p[2]), -50)) { gp = p; break; } }
  const gd = gp ? len(sub(gp, from)) : 1e9;
  const muzzle = wpnMuzzleWorld();
  if (hitT && best < gd) {
    hitT.sv += 2.5 + Math.random(); WS.hits++;
    const p = add(from, scl(dir, best)), dl = best / 343;
    audio.beep(1650 + Math.random() * 300, 0.35, 0.05, dl + best / RIFLE.mv); audio.beep(2480, 0.2, 0.02, dl + best / RIFLE.mv);
    for (let i = 0; i < 6; i++) spawn({ p, v: [(Math.random() - .5) * 6, Math.random() * 4, (Math.random() - .5) * 6], s: 0.05, g: 0.2, life: 0.25, k: 1, c: [1, .8, .4, 1] });
    msg('HIT · ' + Math.round(best) + ' m', '#9fe0a0');
  } else if (gp) {
    spawn({ p: gp, v: [0, 1.2, 0], s: 0.35, g: 1.2, life: 1.1, k: 0, c: [.62, .6, .56, .7] });
    for (let i = 0; i < 4; i++) spawn({ p: gp, v: [(Math.random() - .5) * 3, 2 + Math.random() * 3, (Math.random() - .5) * 3], s: 0.04, g: 0.1, life: 0.6, k: 0, c: [.5, .48, .45, .9] });
  }
  // tracer every 5th round, muzzle flash, brass
  WS.shots++;
  if (WS.shots % 5 === 0) spawn({ p: add(muzzle, scl(dir, 2)), v: scl(dir, 700), s: 0.08, g: 0.1, life: Math.min(1, (Math.min(best, gd) - 2) / 700), k: 1, c: [1, .55, .25, 1], drag: 1 });
  WS.flash = 1; WS.flashT = time; WS.flashFr = 0; WS.flashS = [Math.random(), Math.random(), Math.random()];
  { const mz = wpnMuzzleWorld(); for (let i = 0; i < 2; i++) spawn({ p: add(mz, scl(dir, 0.1 + i * 0.1)), v: add(scl(dir, 1.2 + Math.random()), [(Math.random() - .5) * 0.4, 0.3 + Math.random() * 0.3, (Math.random() - .5) * 0.4]), s: 0.05, g: 0.5, life: 1.0 + Math.random() * 0.6, k: 0, c: [.72, .72, .7, .22], drag: 2.5, rise: 0.25 }); }   // gun smoke
  const ej = wpnPointWorld(WPP.ejection);
  spawn({ p: ej, v: add(scl(C.r, 3 + Math.random()), add(scl(C.u, 1.5 + Math.random()), scl(C.f, -0.8))), s: 0.02, g: 0.06, life: 0.9, k: 0, c: [.85, .65, .25, 1], drag: 0.2, rise: -9.8 });
  // sound: supersonic crack, muzzle blast, echo off the open field
  audio.gunshot(1);
  // recoil
  WS.kick = Math.min(1.6, WS.kick + 1); WS.kickRoll = (Math.random() - 0.5) * 2; WS.bcg = 1;
  { const Rc = WS.rec, am = ads ? 0.6 : 1;   // impulse into the recoil spring: straight back, muzzle up, a little random yaw/roll
    Rc.v[2] += 2.0 * am; Rc.v[1] += 0.25 * am; Rc.w[0] += (4.8 + Math.random() * 1.4) * am; Rc.w[1] += (Math.random() - 0.5) * 1.8 * am; Rc.w[2] += WS.kickRoll * 2.0 * am; }
  look.pitch = clamp((look.pitch || 0) + (ads ? 0.013 : 0.018) * (0.8 + Math.random() * 0.4), -1.4, 1.4);   // muzzle climb (harder recoil)
  AST.yaw += (Math.random() - 0.45) * (ads ? 0.006 : 0.01);
}
function camFrame() { const f = qrot(camQ, [0, 0, -1]), u = qrot(camQ, [0, 1, 0]), r = qrot(camQ, [1, 0, 0]); return { pos: camPos.slice(), f, u, r }; }
let WVM = null;   // last weapon matrix (world-relative-to-camera) for muzzle / ejection points
function wpnPointWorld(p) { if (!WVM) return camPos.slice(); return add(M4.xf(WVM, p, 1).slice(0, 3), camPos); }
function wpnMuzzleWorld() { return wpnPointWorld(WPP.muzzle); }
function wpnStep(dt) {
  if (!AST.on || !useOp()) { if (WS.out && !AST.on) { WS.out = false; } return; }
  if (!WS.out) { WS.ads = Math.max(0, WS.ads - dt * 5); return; }
  const k = c => keys[c] ? 1 : 0;
  WS.draw = Math.min(1, WS.draw + dt / 0.55);
  const sprinting = k('ShiftLeft') && (AST.spdS || 0) > 1.8 && WS.rel < 0;
  const mt = (x, t, sec) => x + clamp(t - x, -dt / sec, dt / sec);   // linear progress, eased where it is used: smooth S-curves
  WS.sprint = mt(WS.sprint, sprinting ? 1 : 0, 0.3);
  const canAds = WS.adsHold && WS.rel < 0 && WS.insp < 0 && !sprinting && WS.draw >= 1;
  WS.ads = mt(WS.ads, canAds ? 1 : 0, 0.24);
  if (canAds && WS.hrOn) WS.hrOn = false;
  WS.hr = mt(WS.hr, WS.hrOn && !canAds ? 1 : 0, 0.38);
  WS.mag3 = mt(WS.mag3, WS.magOn ? 1 : 0, 0.32);
  WS.lean = mt(WS.lean, k('KeyE') - k('KeyQ'), 0.34); WS.leanE = Math.sign(WS.lean) * easeIO(Math.abs(WS.lean));
  // mouse sway (the rifle lags behind fast turns)
  WS.sx += (clamp(WS.mdx * 0.0025, -0.12, 0.12) - WS.sx) * Math.min(1, dt * 10); WS.sy += (clamp(WS.mdy * 0.0025, -0.12, 0.12) - WS.sy) * Math.min(1, dt * 10); WS.mdx = 0; WS.mdy = 0;
  { // springs: weapon inertia (mouse sway, strafe tilt, movement lag) and recoil, integrated in small steps
    const up = evaUpNow(), { r } = evaBasis(up), lat = dot(AST.vel, r), fw = dot(AST.vel, evaBasis(up).f), ad = easeIO(WS.ads);
    const S_ = WS.spr, rT = [-WS.sy, -WS.sx, -lat * 0.03 * (1 - ad * 0.6)], pT = [WS.sx * 0.05 - lat * 0.005, WS.sy * 0.04 - Math.min(0, AST.airS ? -AST.airS * 0.01 : 0), clamp(fw, -6, 6) * 0.0025];
    const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) {
      S_.w[a] += (140 * (rT[a] - S_.r[a]) - 17 * S_.w[a]) * h; S_.r[a] += S_.w[a] * h;
      S_.v[a] += (110 * (pT[a] - S_.p[a]) - 16 * S_.v[a]) * h; S_.p[a] += S_.v[a] * h;
      const Rc = WS.rec; Rc.w[a] += (-300 * Rc.r[a] - 19 * Rc.w[a]) * h; Rc.r[a] += Rc.w[a] * h;
      Rc.v[a] += (-420 * Rc.p[a] - 26 * Rc.v[a]) * h; Rc.p[a] += Rc.v[a] * h;
    }
  }
  WS.kick = Math.max(0, WS.kick - dt * 9); WS.bcg = Math.max(0, WS.bcg - dt * 18); WS.flash = Math.max(0, WS.flash - dt * 30);
  for (const t of TARGETS) { t.sv += (-t.sw * 30 - t.sv * 3.5) * dt; t.sw += t.sv * dt; }
  // dropped magazines fall and stay on the ground
  for (const m of WS.dropped) { if (m.rest) continue; m.v[1] -= 9.8 * dt; m.p = add(m.p, scl(m.v, dt)); m.q = qnorm(qmul(qaxis([1, 0, 0], m.w * dt), m.q)); const g = FM.ground(m.p[0], m.p[2]) + 0.03; if (m.p[1] < g) { m.p[1] = g; m.rest = true; audio.mech('drop', 0.6); } }
  // inspect
  if (WS.insp >= 0) { WS.insp += dt / 3.4; if (WS.insp >= 1) WS.insp = -1; }
  // reload: tactical 2.2 s (round still chambered) or empty 2.8 s (bolt locked back, bolt release at the end)
  if (WS.rel >= 0) {
    const T = WS.relEmpty ? 2.8 : 2.2; WS.rel += dt / T; const t = WS.rel * T, D = WS.relDone;
    if (t > 0.42 && !D.out) { D.out = true; audio.mech('magOut'); const p = wpnPointWorld([WPP.magwell[0], WPP.magwell[1] - 0.12, WPP.magwell[2]]);
      WS.dropped.push({ p, v: [0, -1, 0], q: camQ.slice(), w: 2 + Math.random() * 2, rest: false }); if (WS.dropped.length > 12) WS.dropped.shift(); }
    if (t > 1.25 && !D.in) { D.in = true; audio.mech('magIn'); }
    if (WS.relEmpty && t > 2.05 && !D.bolt) { D.bolt = true; audio.mech('bolt'); WS.bcg = 1; }
    if (WS.rel >= 1) { WS.rel = -1; WS.ammo = RIFLE.mag - 1; WS.chamber = true; msg('Loaded · ' + (WS.ammo + (WS.chamber ? 1 : 0)) + ' rounds', '#9fd4ff'); }
  }
  // trigger
  WS.cd -= dt;
  if (WS.trig && WS.cd <= 0) {
    const ready = WS.draw >= 1 && WS.rel < 0 && WS.insp < 0 && WS.hr < 0.35 && WS.sprint < 0.3;
    if (ready) {
      if (WS.chamber) { wpnFire(); WS.cd = 60 / RIFLE.rpm; if (WS.ammo > 0) WS.ammo--; else WS.chamber = false; if (!WS.auto) WS.trig = false; }
      else { audio.mech('dry'); WS.trig = false; msg('Empty — R to reload', '#ffb04a'); }
    }
  }
}
// ---- animation: everything is a transform of the weapon frame relative to the camera ----
const easeIO = t => t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t);
const seg = (t, a, b) => easeIO((t - a) / (b - a));
function rotAbout(p, axis, ang) { return M4.mul(M4.trans(p), M4.mul(M4.axisAngle(axis, ang), M4.trans(scl(p, -1)))); }
function wpnAnim() {
  // returns { M: weapon frame -> camera frame, armL: extra transform for the left arm (weapon frame), mag: magazine offset, bcg }
  const ads = easeIO(WS.ads), t = time;
  const bobA = (1 - ads * 0.85) * Math.min(1, (AST.spdS || 0) / 1.5), ph = AST.walk || 0;
  // hip vs aim offsets (camera space): aim puts the eye point on the camera
  const hip = [0.115 - 0.01 * WS.leanE, -0.095, -0.03], aim = [0, 0, -0.05 * easeIO(WS.mag3)];   // magnifier in: a little more eye relief behind the G33
  let off = [lerp(hip[0], aim[0], ads), lerp(hip[1], aim[1], ads), lerp(hip[2], aim[2], ads)];
  // walk bob: smooth figure-8 (sideways once per stride, down twice), plus slow breathing
  const br = Math.sin(t * 1.35) * (0.0015 * (1 - ads) + 0.0004 * ads);
  off = add(off, [Math.sin(ph) * 0.008 * bobA, (Math.cos(2 * ph) - 1) * 0.0055 * bobA + br, 0]);
  let M = M4.trans(add(off, scl(WPP.eye, -1)));
  // hip cant and a slight inward yaw
  M = M4.mul(M, rotAbout(WPP.grip, [0, 0, 1], (1 - ads) * 0.05));
  // inertia (spring): lags behind mouse turns and movement, tilts when strafing
  const S_ = WS.spr, Rc = WS.rec, am = 1 - ads * 0.7;
  M = M4.mul(M, M4.trans([S_.p[0] * am, S_.p[1] * am, S_.p[2] * am]));
  M = M4.mul(M, rotAbout(WPP.grip, [0, 1, 0], S_.r[1] * am));
  M = M4.mul(M, rotAbout(WPP.grip, [1, 0, 0], S_.r[0] * am));
  M = M4.mul(M, rotAbout(WPP.grip, [0, 0, 1], S_.r[2]));
  // recoil (spring): straight back into the shoulder, muzzle climbs, settles with a small overshoot
  M = M4.mul(M, M4.trans([0, Rc.p[1] * 0.05, Rc.p[2] * 0.05]));
  M = M4.mul(M, rotAbout([0, WPP.grip[1], WPP.grip[2] + 0.12], [1, 0, 0], Rc.r[0] * 0.05));
  M = M4.mul(M, rotAbout(WPP.grip, [0, 1, 0], Rc.r[1] * 0.05));
  M = M4.mul(M, rotAbout(WPP.grip, [0, 0, 1], Rc.r[2] * 0.05));
  // draw: comes up from below
  const dr = 1 - easeIO(WS.draw);
  M = M4.mul(M4.trans([0, -0.25 * dr, 0.05 * dr]), M4.mul(M, rotAbout(WPP.grip, [1, 0, 0], -0.9 * dr)));
  // high ready: muzzle up, rifle pulled in and lowered
  if (WS.hr > 0.001) { const h = easeIO(WS.hr); M = M4.mul(M4.trans([0.03 * h, -0.2 * h, -0.06 * h]), M4.mul(M, M4.mul(rotAbout(WPP.grip, [1, 0, 0], 0.85 * h), rotAbout(WPP.grip, [0, 0, 1], 0.45 * h)))); }
  // sprint: low ready, rifle turned across the body
  if (WS.sprint > 0.001) { const s = easeIO(WS.sprint); M = M4.mul(M4.trans([-0.03 * s, -0.05 * s, 0.02 * s]), M4.mul(M, M4.mul(rotAbout(WPP.grip, [0, 1, 0], 0.7 * s), rotAbout(WPP.grip, [1, 0, 0], -0.45 * s)))); }
  // lean: the rifle stays with the head, a touch of extra cant
  M = M4.mul(M, rotAbout(WPP.grip, [0, 0, 1], -WS.leanE * 0.06 * (1 - ads)));
  let armL = M4.ident(), mag = [0, 0, 0], magHide = false;
  // inspect: tilt to show the left side, then roll over to show the ejection port side
  if (WS.insp >= 0) {
    const s = WS.insp, a1 = seg(s, 0.0, 0.18) - seg(s, 0.45, 0.6), a2 = seg(s, 0.5, 0.65) - seg(s, 0.85, 1.0);
    M = M4.mul(M4.trans([-0.05 * (a1 + a2), 0.03 * (a1 + a2), -0.04 * (a1 + a2)]), M);
    M = M4.mul(M, M4.mul(rotAbout(WPP.magwell, [0, 1, 0], 0.55 * a1 - 0.45 * a2), M4.mul(rotAbout(WPP.magwell, [0, 0, 1], 0.75 * a1 - 0.85 * a2), rotAbout(WPP.magwell, [1, 0, 0], 0.15 * (a1 + a2)))));
  }
  // reload: rifle cants right, left hand leaves the foregrip, strips the magazine, fetches a new one, seats it, (bolt release)
  if (WS.rel >= 0) {
    const T = WS.relEmpty ? 2.8 : 2.2, s = WS.rel * T;
    const cant = seg(s, 0, 0.3) - seg(s, T - 0.35, T);
    M = M4.mul(M4.trans([-0.02 * cant, -0.03 * cant, 0.02 * cant]), M4.mul(M, M4.mul(rotAbout(WPP.magwell, [0, 0, 1], -0.5 * cant), rotAbout(WPP.magwell, [1, 0, 0], 0.18 * cant))));
    const toMag = sub(add(WPP.magwell, [0, -0.06, 0.03]), WPP.foregrip);
    const pouch = [-0.12, -0.45, 0.25];
    const h1 = seg(s, 0.15, 0.4) - seg(s, 0.45, 0.7);              // to the magazine and away with it
    const h2 = seg(s, 0.45, 0.75) - seg(s, 0.85, 1.15);            // down to the pouch
    const h3 = seg(s, 0.85, 1.15) * (1 - seg(s, 1.3, 1.55));       // back up with the new magazine, seat it
    const hb = WS.relEmpty ? seg(s, 1.75, 1.95) - seg(s, 2.1, 2.35) : 0;   // slap the bolt release
    const hEnd = 1 - seg(s, T - 0.55, T - 0.1);
    let d = add(scl(toMag, Math.max(h1, h3) * hEnd), scl(pouch, h2));
    d = add(d, scl(sub([-0.035, -0.07, 0.02], WPP.foregrip), hb * 0.0));
    if (hb > 0) d = add(d, scl(sub(add(WPP.magwell, [-0.04, 0.03, -0.01]), WPP.foregrip), hb));
    if (s > 1.55 && s < T - 0.55) d = add(d, scl(sub(WPP.magwell, WPP.foregrip), 1 - hEnd));
    armL = M4.trans(d);
    // magazine: out with the hand, gone while the hand is at the pouch, comes back up with the hand and seats
    if (s > 0.42 && s < 0.9) magHide = true;
    else if (s >= 0.9 && s < 1.25) mag = add(scl(pouch, h2), [0, -0.05 * (1 - seg(s, 1.0, 1.25)), 0]);
  }
  return { M, armL, mag, magHide, bcg: WS.relEmpty && WS.rel >= 0 && WS.rel * 2.8 < 2.05 ? 1 : (!WS.chamber ? 1 : WS.bcg) };
}
function wpnPartM(A) {
  const flip = (1 - easeIO(WS.mag3)) * Math.PI / 2;
  return n => {
    const nm = n.name;
    if (nm === 'w_mag') return A.magHide ? M4.scale([0, 0, 0]) : M4.mul(M4.trans(A.mag), n.base);
    if (nm === 'w_bcg') return M4.mul(M4.trans([0, 0, WPP.bcg * A.bcg]), n.base);
    if (nm === 'w_g33') return M4.mul(rotAbout(WPP.hinge, [0, 0, -1], flip), n.base);
    return n.base;
  };
}
function wpnEntries(rel, jets) {
  for (const m of WS.dropped) jets.push({ M: M4.fromQT(m.q, rel(m.p)), model: wpnModel, shadow: true, hide: n => n !== 'w_mag', partM: n => M4.mul(M4.trans(scl(WPP.magwell, -1)), n.base) });
  if (!wpnModel || !WS.out || !AST.on || !opModel) { WVM = null; return; }
  const A = wpnAnim();
  if (camMode === 'cockpit') {   // first person: rifle and arms in front of the eye
    const Mc = EYE && CAMX ? M4.fromQT(EYE.q, sub(EYE.pos, camPos)) : M4.fromQT(camQ, [0, 0, 0]);   // body cams: the rifle stays where the eyes hold it
    const lp = look.pitch || 0, ly = AST.fl ? look.yaw || 0 : 0;   // free look: the rifle stays pointing where the body faces
    const FL = ly ? M4.mul(M4.axisAngle([1, 0, 0], -lp), M4.mul(M4.axisAngle([0, 1, 0], -ly), M4.axisAngle([1, 0, 0], lp))) : M4.ident();
    WVM = M4.mul(Mc, M4.mul(FL, A.M));
    if (window.__vmDbg) { const d = window.__vmDbg; WVM = M4.mul(Mc, M4.mul(M4.trans([d.x || 0, d.y || 0, -d.z]), M4.mul(M4.axisAngle([0, 1, 0], d.a), M4.mul(M4.axisAngle([1, 0, 0], d.p || 0), M4.mul(M4.trans([0, 0.15, 0.15]), A.M))))); }   // test hook: turn the viewmodel to inspect the hands
    WS.vm = M4.mul(FL, A.M);   // camera-space weapon matrix, for the holographic reticle
    jets.push({ M: WVM, model: wpnModel, shadow: false, partM: wpnPartM(A) });
    const armBase = M4.mul(WVM, M4.trans(scl(WPN_T, -1)));
    jets.push({ M: armBase, model: opModel, shadow: false, hide: n => !n.startsWith('op_aimR') });
    jets.push({ M: M4.mul(WVM, M4.mul(A.armL, M4.trans(scl(WPN_T, -1)))), model: opModel, shadow: false, hide: n => !n.startsWith('op_aimL') });
  } else {   // third person: rifle and shooting-stance arms on the body
    const P = evaWorld(), q = evaQuat(), Sc = M4.scale([OP_NORM, OP_NORM, OP_NORM]);
    const pose = astroPose(), body = astroPartM(pose, OPSK, 0.97, 0.04)({ name: 'op_body_0', base: M4.ident() });
    const B = M4.mul(M4.fromQT(q, rel(P)), M4.mul(Sc, body));
    const hr = easeIO(WS.hr), sp = easeIO(WS.sprint);
    const lift = M4.mul(rotAbout(OPSK.shR, [1, 0, 0], 0.8 * hr - 0.5 * sp), M4.trans([0, 0, 0]));
    const Mw = M4.mul(B, M4.mul(lift, M4.trans(WPN_T)));
    WVM = M4.mul(M4.trans(sub(camPos, camPos)), Mw);
    jets.push({ M: Mw, model: wpnModel, shadow: true, partM: wpnPartM(A) });
    jets.push({ M: M4.mul(B, lift), model: opModel, shadow: true, hide: n => !n.startsWith('op_aimR') });
    const dL = [A.armL[12], A.armL[13], A.armL[14]];
    if (len(dL) < 0.03) jets.push({ M: M4.mul(B, M4.mul(lift, M4.mul(M4.trans(WPN_T), M4.mul(A.armL, M4.trans(scl(WPN_T, -1)))))), model: opModel, shadow: true, hide: n => !n.startsWith('op_aimL') });
    else {   // reloading: the left hand leaves the rifle, so the real arm bends at shoulder and elbow to reach it (two-hinge IK) instead of floating as one piece
      const T = M4.xf(M4.mul(body, lift), add(add(WPN_T, WPP.foregrip), add(dL, [-0.05, -0.01, 0.06])), 1).slice(0, 3);
      const ik = WS.ikL || (WS.ikL = { shL: 0.9, abL: 0.2, elL: 1.4 });
      const fk = (v) => { const pp = Object.assign({}, pose, v); return M4.xf(astroPartM(pp, OPSK, 0.97, 0.04)({ name: 'op_farmL_0', base: M4.ident() }), OPSK_WR.L, 1).slice(0, 3); };
      const err = v => { const w = fk(v); return len(sub(w, T)); };
      for (let it = 0; it < 6; it++) for (const key of ['shL', 'abL', 'elL']) {
        const e0 = err(ik), h = 0.02, o = Object.assign({}, ik); o[key] += h; const g = (err(o) - e0) / h;
        ik[key] = clamp(ik[key] - g * Math.min(0.6, e0 * 3), key === 'elL' ? 0.05 : -1.2, key === 'shL' ? 2.6 : key === 'abL' ? 1.2 : 2.5);
      }
      const poseIK = Object.assign({}, pose, ik);
      jets.push({ M: M4.mul(M4.fromQT(q, rel(P)), Sc), model: opModel, shadow: true, partM: n => astroPartM(poseIK, OPSK, 0.97, 0.04)(n), hide: n => !/^op_(uarmL|farmL)_/.test(n) });
    }
  }
}
function wpnBillboards() {
  // muzzle flash: ~60 ms (always at least 2 frames), a bright core, a flame cone along the bore and side jets out of the brake's ports
  const age = time - (WS.flashT == null ? -9 : WS.flashT);
  if (WVM && (age < 0.065 || (WS.flashFr || 0) < 2) && age < 0.2) {
    WS.flashFr = (WS.flashFr || 0) + 1;
    const ag = Math.max(0, age), a = Math.max(0.35, Math.exp(-ag / 0.028)), m = wpnMuzzleWorld(), S_ = WS.flashS || [0.5, 0.5, 0.5];
    const f = norm(M4.xf(WVM, [0, 0, -1], 0).slice(0, 3)), rt = norm(M4.xf(WVM, [1, 0, 0], 0).slice(0, 3)), upv = norm(M4.xf(WVM, [0, 1, 0], 0).slice(0, 3));
    const sz = (0.8 + 0.45 * S_[0]) * 1.9, R_ = (k) => { const x = Math.sin((k + 1) * 12.9898 + S_[1] * 78.233) * 43758.5453; return x - Math.floor(x); };   // stable per-shot randomness
    // a streak of small hot dots: reads as a thin flame tongue, not a round blob
    const streak = (p0, d, L, s0, s1, c0, c1, n) => { for (let i = 0; i < n; i++) { const u = i / (n - 1); billboard(add(p0, scl(d, L * u)), s0 + (s1 - s0) * u, [c0[0] + (c1[0] - c0[0]) * u, c0[1] + (c1[1] - c0[1]) * u, c0[2] + (c1[2] - c0[2]) * u, a * (1 - 0.7 * u)], 1, u * 3); } };
    billboard(add(m, scl(f, 0.01)), 0.06 * sz, [1, .6, .3, a * 0.12], 1, 0);                                  // faint glow
    billboard(add(m, scl(f, 0.015)), 0.028 * sz, [1, .95, .8, a], 1, 0);                                    // white-hot core
    // forward flame tongue (slightly bent, different every shot)
    const bend = add(scl(rt, (R_(1) - 0.5) * 0.25), scl(upv, (R_(2) - 0.5) * 0.25));
    streak(add(m, scl(f, 0.02)), norm(add(f, bend)), 0.17 * sz * (0.7 + 0.6 * R_(3)), 0.026 * sz, 0.006, [1, .9, .6], [1, .45, .15], 14);
    // star petals around the muzzle, in the plane across the bore
    const np_ = 4 + Math.floor(R_(4) * 3);
    for (let k = 0; k < np_; k++) { const ang = (k / np_) * 6.283 + R_(5) * 6.283 + (R_(10 + k) - 0.5) * 0.6, dir = norm(add(scl(add(scl(rt, Math.cos(ang)), scl(upv, Math.sin(ang))), 1), scl(f, 0.45)));
      streak(add(m, scl(f, 0.02)), dir, (0.04 + 0.06 * R_(20 + k)) * sz, 0.014 * sz, 0.004, [1, .85, .5], [1, .4, .12], 7); }
    // muzzle brake: jets out of the side ports (three per side), angled slightly forward
    for (const sd of [-1, 1]) for (let q = 0; q < 3; q++) { const base = add(m, scl(f, -0.012 - q * 0.012)), dir = norm(add(scl(rt, sd), add(scl(f, 0.25), scl(upv, (R_(30 + q) - 0.5) * 0.3))));
      streak(base, dir, (0.05 + 0.04 * R_(40 + q + (sd > 0 ? 3 : 0))) * sz, 0.012 * sz, 0.003, [1, .8, .45], [1, .35, .1], 6); }
  }
}
// holographic reticle (68 MOA ring + 1 MOA dot), seen through the XPS3 window; with the magnifier in, an eyepiece vignette
function drawWeaponHUD(w, h) {
  if (!wpnArmed()) return;
  ctx.save();
  const fov = VPfov || 1.2, px = a => Math.tan(a) / Math.tan(fov / 2) * h / 2;
  if (camMode === 'cockpit' && WS.ads > 0.6 && !CAMX) {
    const a = clamp((WS.ads - 0.6) / 0.4, 0, 1); let cx = w / 2, cy = h / 2;
    // G33 magnifier in: just a 3× zoom of the normal view (no black eyepiece edge)
    // holographic reticle: projected along the sight's axis (it moves with the rifle) and only visible through the XPS3 window
    let clipped = false;
    if (WS.vm) {
      const k = h / 2 / Math.tan(fov / 2), scr = v => v[2] < -1e-4 ? [w / 2 + v[0] / -v[2] * k, h / 2 - v[1] / -v[2] * k] : null;
      const d = M4.xf(WS.vm, [0, 0, -1], 0), c = scr(d); if (c) { cx = c[0]; cy = c[1]; }
      if (WS.mag3 > 0.5) {   // through the G33: the reticle shows inside its eyepiece lens
        const c0 = scr(M4.xf(WS.vm, WPP.g33rear, 1)), c1 = scr(M4.xf(WS.vm, add(WPP.g33rear, [0.0165, 0, 0]), 1));
        if (c0 && c1) { ctx.save(); clipped = true; ctx.beginPath(); ctx.arc(c0[0], c0[1], Math.hypot(c1[0] - c0[0], c1[1] - c0[1]), 0, 7); ctx.clip(); }
      }
      const q = [[-0.0165, -0.0137], [0.0165, -0.0137], [0.0165, 0.0137], [-0.0165, 0.0137]].map(([x, y]) => scr(M4.xf(WS.vm, [x, y, 0], 1)));
      if (!(WS.mag3 > 0.5) && q.every(Boolean)) { ctx.save(); clipped = true; ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); for (const v of q.slice(1)) ctx.lineTo(v[0], v[1]); ctx.closePath(); ctx.clip(); }
    }
    ctx.globalAlpha = a; ctx.strokeStyle = ctx.fillStyle = 'rgba(255,45,40,0.95)'; ctx.shadowColor = 'rgba(255,40,30,0.9)'; ctx.shadowBlur = 6;
    const R = px(34 / 60 * D2R), dot = Math.max(1.6, px(0.5 / 60 * D2R));
    ctx.lineWidth = Math.max(1.4, px(1.2 / 60 * D2R)); ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.stroke();
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) { ctx.beginPath(); ctx.moveTo(cx + dx * R, cy + dy * R); ctx.lineTo(cx + dx * (R - px(4 / 60 * D2R)), cy + dy * (R - px(4 / 60 * D2R))); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(cx, cy, dot, 0, 7); ctx.fill();
    if (clipped) ctx.restore();
  }
  ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  // ammo counter
  ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(10,14,18,0.55)'; ctx.fillRect(w - 230, h - 92, 214, 76);
  ctx.fillStyle = '#e8f0ec'; ctx.font = '700 30px "Barlow Condensed", sans-serif'; ctx.fillText((WS.chamber ? WS.ammo + 1 : WS.ammo) + ' / ' + RIFLE.mag, w - 30, h - 52);
  ctx.font = '600 14px "Barlow Condensed", sans-serif'; ctx.fillStyle = '#9fb4c4';
  ctx.fillText('AR-15 · ' + (WS.auto ? 'AUTO' : 'SEMI') + (WS.magOn ? ' · 3×' : ' · 1×') + (WS.hrOn ? ' · HIGH READY' : '') + (WS.rel >= 0 ? ' · RELOADING' : ''), w - 30, h - 28);
  ctx.restore();
}

/* ================= CAMPAIGN =================
   Seven missions. Each: aircraft, site, start, time of day, weather, a briefing, ordered objectives and failure checks.
   Progress (stars, best score) is saved in this browser. */
const MISSIONS = [
  { id: 'm1', title: 'Check Ride', plane: 'p51', site: 'zurich', start: 'runway', tod: 10.5, weather: 'clear',
    brief: 'Your first flight in the Mustang. Take off from Zurich, fly south over the city to Lake Zurich, then come home and land. Stay below 1,500 m above the ground. The examiner grades your landing.',
    setup() { world.drones = []; MISSION.wps = [{ p: [-1150, 0, 8900], name: 'Zurich main station' }, { p: [2000, 0, 15500], name: 'Lake Zurich' }]; },
    obj: [
      { t: 'Take off', ok: () => !jet.onGround && agl() > 60 },
      { t: 'Fly over Zurich main station', wp: 0, ok: () => wpNear(0, 900) },
      { t: 'Fly over Lake Zurich', wp: 1, ok: () => wpNear(1, 1100) },
      { t: 'Land at Zurich (grade C or better)', ok: () => ATC.score && ATC.score.grade <= 'C' && jet.onGround && jet.V < 30 }],
    fail: () => agl() > 1500 && !jet.onGround ? 'Busted altitude — you climbed above 1,500 m' : null },
  { id: 'm2', title: 'Scramble', plane: 'f22', site: 'oregon', start: 'runway', tod: 14, weather: 'breezy',
    brief: 'Two Su-35s are coming in low over the coast. Scramble, intercept and destroy both, then recover at the airfield.',
    setup() { world.drones = []; for (let i = 0; i < 2; i++) { const d = new FM.Drone(jet.pos, { side: 'red', kind: 'su35', combat: true }); placeDrone(d, [-38000 + i * 400, 1800, -26000 + i * 300], 2.2, 250); d.skill = 0.45; d.missiles = 2; world.drones.push(d); } },
    obj: [
      { t: 'Take off', ok: () => !jet.onGround && agl() > 60 },
      { t: 'Destroy both Su-35s', ok: () => redsLeft() === 0, prog: () => (2 - redsLeft()) + ' / 2' },
      { t: 'Land at the airfield', ok: () => ATC.touch && jet.onGround && jet.V < 30 }] },
  { id: 'm3', title: 'Escort', plane: 'f35', site: 'oregon', start: 'air', tod: 16.5, weather: 'rain',
    brief: 'A B-2 is flying a strike 45 km inland. Stay with it. Su-35s will try to get to the bomber; it must survive until it reaches its release point.',
    setup() {
      world.drones = [];
      const b = new FM.Drone(jet.pos, { side: 'blue', kind: 'b2', combat: false }); b.vip = true; b.hp = 14;
      placeDrone(b, add(jet.pos, [60, -150, 300]), 0, 230); b.route = [[jet.pos[0] + 2000, 4200, jet.pos[2] - 15000], [jet.pos[0] + 6000, 4200, jet.pos[2] - 30000], [jet.pos[0] + 9000, 4200, jet.pos[2] - 45000]]; b.routeSpeed = 230;
      world.drones.push(b); MISSION.vip = b; MISSION.waves = [[40, 2], [110, 2], [180, 3]];
    },
    step(dt) { for (const w of MISSION.waves) if (!w.done && MISSION.t > w[0]) { w.done = true; for (let i = 0; i < w[1]; i++) { const v = MISSION.vip, a = Math.random() * 6.283, d = new FM.Drone(jet.pos, { side: 'red', kind: 'su35', combat: true }); placeDrone(d, add(v.pos, [Math.sin(a) * 22000, 600 + Math.random() * 1500, -Math.cos(a) * 22000]), a + Math.PI, 270); d.skill = 0.4 + Math.random() * 0.4; world.drones.push(d); } radio('AWACS', CALLSIGN + ', Magic, bandits inbound on the package, ' + w[1] + ' ship.'); } },
    obj: [{ t: 'Protect the B-2 to its release point', ok: () => MISSION.vip && MISSION.vip.route && MISSION.vip.route.length === 0 && MISSION.vip.alive, prog: () => MISSION.vip ? 'B-2 hull ' + Math.max(0, Math.round(MISSION.vip.hp / 14 * 100)) + '%' : '' }],
    fail: () => MISSION.vip && !MISSION.vip.alive ? 'The B-2 was shot down' : null },
  { id: 'm4', title: 'Deep Strike', plane: 'b2', site: 'oregon', start: 'air', tod: 19.6, weather: 'clear',
    brief: 'Put one GBU-31 on the command bunker marked by the smoke column 25 km ahead. It has to land within 120 m of the target. Fly level and release when the bomb pipper crosses the target.',
    setup() { world.drones = []; jet.pos[1] = 9000; MISSION.target = (() => { const f = qrot(jet.q, [0, 0, -1]); const x = jet.pos[0] + f[0] * 25000, z = jet.pos[2] + f[2] * 25000; return [x, FM.ground(x, z), z]; })(); MISSION.wps = [{ p: MISSION.target, name: 'TARGET' }]; },
    step(dt) { const T = MISSION.target; if (T && Math.random() < dt * 6) spawn({ p: [T[0], T[1] + 4, T[2]], v: [2, 9, 1], s: 6, g: 9, life: 14, k: 0, c: [.22, .2, .18, .6], rise: 1 }); },
    obj: [{ t: 'Hit the bunker with a GBU-31', wp: 0, ok: () => MISSION.hit, prog: () => MISSION.miss != null ? 'last bomb ' + Math.round(MISSION.miss) + ' m off' : '' }] },
  { id: 'm5', title: 'Carrier Qualification', plane: 'f35', site: 'oregon', start: 'carrier', tod: 19.4, weather: 'breezy',
    brief: 'Catapult off the carrier at dusk, fly a circuit at least 6 km out, then come back aboard and catch a wire. Gear and hook down, slow, and fly the meatball.',
    setup() { world.drones = []; },
    obj: [
      { t: 'Launch from the catapult', ok: () => !jet.onGround && agl() > 40 },
      { t: 'Fly out at least 6 km from the carrier', ok: () => Math.hypot(jet.pos[0] - CARRIER.pos[0], jet.pos[2] - CARRIER.pos[2]) > 6000 },
      { t: 'Trap aboard the carrier', ok: () => trapped && jet.V < 5 }] },
  { id: 'm6', title: 'Edge of Space', plane: 'darkstar', site: 'oregon', start: 'runway', tod: 12, weather: 'clear',
    brief: 'The SR-72 record run. Take off, go hypersonic, climb above 100 km — the edge of space — and bring it home to the airfield.',
    setup() { world.drones = []; },
    obj: [
      { t: 'Take off', ok: () => !jet.onGround && agl() > 60 },
      { t: 'Reach Mach 5', ok: () => jet.mach >= 5 },
      { t: 'Climb above 100 km', ok: () => jet.alt > 100000 },
      { t: 'Return and land at the airfield', ok: () => ATC.touch && jet.onGround && jet.V < 30 }] },
  { id: 'm7', title: 'Alpine Furball', plane: 'm2000', site: 'zurich', start: 'air', tod: 13, weather: 'clear',
    brief: 'Four veteran Su-35 pilots are over the Alps. You and two wingmen in Mirages. Clear the sky. Use 5, 6, 7 and 8 to command your wingmen.',
    setup() {
      world.drones = []; const f = qrot(jet.q, [0, 0, -1]), hd = Math.atan2(f[0], -f[2]);
      for (let i = 0; i < 2; i++) { const d = new FM.Drone(jet.pos, { side: 'blue', kind: 'f22', combat: true }); placeDrone(d, add(jet.pos, [i ? 60 : -60, 0, 60]), hd, 240); d.skill = 0.7; world.drones.push(d); }
      for (let i = 0; i < 4; i++) { const d = new FM.Drone(jet.pos, { side: 'red', kind: 'su35', combat: true }); placeDrone(d, add(jet.pos, [f[0] * 26000 + (i - 1.5) * 500, 800, f[2] * 26000]), hd + Math.PI, 260); d.skill = 0.65 + Math.random() * 0.3; d.missiles = 3; world.drones.push(d); }
    },
    obj: [{ t: 'Destroy all four Su-35s', ok: () => redsLeft() === 0, prog: () => (4 - redsLeft()) + ' / 4' }] },
  { id: 'm8', title: 'Orbital Rendezvous', plane: 'starship', site: 'oregon', start: 'runway', tod: 7.5, weather: 'clear',
    brief: 'Launch Starship from the Starbase pad, separate the booster (Space) and watch it fly home to the tower, reach orbit, then dock with the International Space Station. Tip: P on the pad flies the launch for you; in orbit P cycles destinations (pick the station), and O docks automatically.',
    setup() { world.drones = []; MISSION.lift = false; },
    obj: [{ t: 'Lift off from the pad', ok: () => !jet.onPad && jet.alt - padPos()[1] > 200 },
      { t: 'Separate the booster', ok: () => jet.d.starship === 2 },
      { t: 'Reach a stable orbit (periapsis above 150 km)', ok: () => { const o = orbitInfo(jet); return o && !o.esc && o.pe > 150000; }, prog: () => { const o = orbitInfo(jet); return o && !o.esc ? 'Pe ' + Math.round(o.pe / 1000) + ' km' : ''; } },
      { t: 'Dock with the space station', ok: () => STA.docked }] },
  { id: 'm9', title: 'Magnificent Desolation', plane: 'starship', site: 'oregon', start: 'moon', tod: 12, weather: 'clear',
    brief: 'You are hovering above Artemis Base on the Moon. Land Starship near the domes, step outside (K), walk in through the airlock of the main habitat, then come back out and plant the flag (F).',
    setup() { world.drones = []; MISSION.flag = -1; MISSION.wasIn = false; },
    step() { if (AST.inside) MISSION.wasIn = true; },
    obj: [{ t: 'Land within 400 m of Artemis Base', ok: () => { const s = MOONF.sites.find(x => x.name === 'Artemis Base'); return onBody === BODIES[0] && len(jet.vel) < 1 && len(sub(jet.pos, s.W)) < 400; } },
      { t: 'Step outside (K)', ok: () => AST.on && AST.mode === 'surface' },
      { t: 'Walk into the habitat through its airlock', ok: () => !!AST.inside || MISSION.wasIn },
      { t: 'Plant the flag on the Moon (F)', ok: () => MISSION.flag === 0 }] },
  { id: 'm10', title: 'Lost in Space', plane: 'shuttle', site: 'oregon', start: 'station', tod: 12, weather: 'clear',
    brief: 'An astronaut’s tether snapped during a spacewalk and he is drifting away from the station. Dock (or use O for auto-dock), go on a spacewalk (K), fly the jetpack out to him (W/S Q/E Space/Shift), grab him and bring him back to the station’s airlock before he drifts out of reach.',
    setup() { world.drones = []; STA.docked = false; const vdir = qrot(STA.q, [0, 0, -1]), side = qrot(STA.q, [1, 0, 0]);
      STRAND = { srel: add(scl(vdir, -60), add(scl(side, 170), [0, 70, 0])), rel: [0, 0, 0], v: scl(norm(add(side, [0, 0.3, 0])), 0.12), q: [0, 0, 0, 1], held: false }; },
    fail() { return STRAND && !STRAND.held && len(STRAND.srel) > 1500 ? 'He drifted out of reach' : null; },
    obj: [{ t: 'Dock with the space station', ok: () => STA.docked },
      { t: 'Go on a spacewalk (K)', ok: () => AST.on && AST.mode === 'space' },
      { t: 'Reach the stranded astronaut', ok: () => STRAND && STRAND.held },
      { t: 'Bring him back to the station airlock', ok: () => { if (!STRAND || !STRAND.held || jet.orb) return false; const pr = sub(staPort(), evaWorld()); pr[0] = wrapDx(pr[0]); return len(pr) < 30; } }] }
];
for (let i = MISSIONS.length - 1; i >= 0; i--) if (!['f22', 'f35', 'b2'].includes(MISSIONS[i].plane) || MISSIONS[i].site !== 'oregon') MISSIONS.splice(i, 1);
let MISSION = null;
const agl = () => jet.pos[1] - FM.ground(jet.pos[0], jet.pos[2]) - 2;
const redsLeft = () => world.drones.filter(d => d.side === 'red' && d.alive).length;
const wpNear = (i, r) => { const w = MISSION.wps && MISSION.wps[i]; return w && Math.hypot(jet.pos[0] - w.p[0], jet.pos[2] - w.p[2]) < r; };
function campProgress() { try { return JSON.parse(localStorage.getItem('strv_campaign') || '{}'); } catch (e) { return {}; } }
function campSave(id, stars, score) { const P = campProgress(); const o = P[id] || {}; P[id] = { done: true, stars: Math.max(o.stars || 0, stars), best: Math.max(o.best || 0, score) }; try { localStorage.setItem('strv_campaign', JSON.stringify(P)); } catch (e) { } }
function missionUnlocked(i) { if (i === 0) return true; const P = campProgress(); return !!(P[MISSIONS[i - 1].id] && P[MISSIONS[i - 1].id].done) || !!(P[MISSIONS[i].id]); }
function startMission(id) {
  const def = MISSIONS.find(m => m.id === id); if (!def) return;
  if (!S.mBackup) S.mBackup = { weather: S.weather, tod: S.tod, coverage: S.coverage, plane: S.plane, windKt: S.windKt };
  if ((S.site || 'oregon') !== def.site) { S.site = def.site; S.pending = 'mission:' + id; save(); $('loadStatus') && ($('loadStatus').textContent = 'Travelling to ' + SITES[def.site].name + '…'); location.reload(); return; }
  S.weather = def.weather; S.windKt = WX_PRESETS[def.weather].kt; S.coverage = WX_PRESETS[def.weather].cov; S.tod = def.tod; S.plane = def.plane; save();
  MISSION = { def, t: 0, i: 0, done: false, failed: null, endT: 0, hit: false, miss: null, wps: null };
  setPlane(def.plane);
  started = true; paused = false;
  respawn(def.start);
  document.body.classList.add('started'); $('menu').classList.add('hidden'); $('resumeBtn').hidden = false; $('campaign').classList.add('hidden');
  audio.init(); audio.resume();
  def.setup();
  radio('PILOT', def.title + ' — ' + def.obj[0].t + '.');
}
function missionStep(dt) {
  if (!MISSION || MISSION.done) return;
  const M = MISSION, def = M.def; M.t += dt;
  if (def.step) def.step(dt);
  if (jet.crashed && !M.failed) M.failed = jet.crashReason;
  if (!M.failed && def.fail) { const f = def.fail(); if (f) M.failed = f; }
  if (M.failed) { M.endT += dt; if (M.endT > 3) missionEnd(false); return; }
  const o = def.obj[M.i];
  if (o && o.ok()) {
    M.i++; audio.beep(880, 0.12, 0.05); audio.beep(1320, 0.18, 0.05, 0.13);
    if (M.i >= def.obj.length) { M.endT = 0.01; }
    else msg('Objective complete — next: ' + def.obj[M.i].t, '#6dff9a');
  }
  if (M.i >= def.obj.length) { M.endT += dt; if (M.endT > 2.5) missionEnd(true); }
}
function missionEvent(e) {
  if (!MISSION) return;
  if (e.type === 'boom' && e.bomb && MISSION.target) {
    const d = Math.hypot(e.pos[0] - MISSION.target[0], e.pos[2] - MISSION.target[2]);
    MISSION.miss = MISSION.miss == null ? d : Math.min(MISSION.miss, d);
    if (d < 120) { MISSION.hit = true; radio('AWACS', 'Shack! Direct hit on the bunker.'); } else radio('AWACS', 'Miss, ' + Math.round(d) + ' metres. Re-attack.');
  }
}
function missionEnd(ok) {
  const M = MISSION; M.done = true;
  const hull = Math.max(0, jet.hp / 10), dmg = jet.dmg ? (jet.dmg.engine + jet.dmg.wingL + jet.dmg.wingR + jet.dmg.tail) : 0;
  let stars = 0, score = 0;
  if (ok) {
    stars = 1; score = 1000;
    const landed = ATC.score && M.def.obj.some(o => /Land/.test(o.t));
    if (landed) { score += ATC.score.s * 5; if (ATC.score.grade <= 'B') stars++; } else if (hull >= 0.8 && dmg < 0.3) stars++;
    const par = { m1: 420, m2: 360, m3: 330, m4: 240, m5: 420, m6: 600, m7: 300 }[M.def.id] || 400;
    if (M.t < par && hull >= 0.6) { stars++; score += Math.round((par - M.t) * 2); }
    score += Math.round(hull * 300);
    stars = Math.min(3, stars);
    campSave(M.def.id, stars, score);
  }
  const el = $('mEnd'); if (!el) return;
  $('mEndTitle').textContent = ok ? 'Mission complete' : 'Mission failed';
  $('mEndName').textContent = M.def.title;
  $('mEndStars').textContent = ok ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '';
  $('mEndBody').textContent = ok ? 'Time ' + fmtT(M.t) + ' · score ' + score + (ATC.score && M.def.obj.some(o => /Land/.test(o.t)) ? ' · landing ' + ATC.score.grade : '') + ' · hull ' + Math.round(hull * 100) + '%' : (M.failed || 'Failed');
  const idx = MISSIONS.indexOf(M.def);
  $('mEndNext').hidden = !ok || idx >= MISSIONS.length - 1;
  el.classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  paused = true;
}
const fmtT = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
function missionLeave() { MISSION = null; if (S.mBackup) { Object.assign(S, S.mBackup); delete S.mBackup; save(); } }
function drawMissionHUD(proj, w, h) {
  if (!MISSION) return;
  const M = MISSION, def = M.def, o = def.obj[Math.min(M.i, def.obj.length - 1)];
  ctx.save(); ctx.shadowBlur = 0; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const x = 18, y = 40, bw = 320;
  ctx.fillStyle = 'rgba(233,223,198,0.92)'; ctx.fillRect(x - 6, y - 6, bw, 30 + def.obj.length * 20);
  ctx.fillStyle = '#2a241b'; ctx.font = '600 14px Oswald, "Barlow Condensed", sans-serif'; ctx.fillText(def.title.toUpperCase() + '  ·  ' + fmtT(M.t), x + 4, y + 8);
  def.obj.forEach((ob, i) => {
    ctx.font = (i === M.i ? '700 ' : '500 ') + '14px "Barlow Condensed", sans-serif';
    ctx.fillStyle = i < M.i ? '#4a6a3a' : i === M.i ? '#2a241b' : '#8a8070';
    ctx.fillText((i < M.i ? '✓ ' : i === M.i ? '▸ ' : '· ') + ob.t + (i === M.i && ob.prog && ob.prog() ? '  (' + ob.prog() + ')' : ''), x + 4, y + 30 + i * 20, bw - 14);
  });
  // waypoint marker
  if (o && o.wp != null && M.wps && M.wps[o.wp]) {
    const wp = M.wps[o.wp], p3 = [wp.p[0], (wp.p[1] || FM.ground(wp.p[0], wp.p[2])) + 300, wp.p[2]], s = proj(p3), d = Math.hypot(jet.pos[0] - wp.p[0], jet.pos[2] - wp.p[2]);
    if (s && s[0] > 0 && s[0] < w && s[1] > 0 && s[1] < h) {
      ctx.strokeStyle = '#ffd34a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(s[0], s[1] - 12); ctx.lineTo(s[0] + 12, s[1]); ctx.lineTo(s[0], s[1] + 12); ctx.lineTo(s[0] - 12, s[1]); ctx.closePath(); ctx.stroke();
      ctx.fillStyle = '#ffd34a'; ctx.textAlign = 'center'; ctx.font = '600 13px "Barlow Condensed", sans-serif'; ctx.fillText(wp.name + ' · ' + (d / 1000).toFixed(1) + ' km', s[0], s[1] - 22);
    } else {
      const r = sub(p3, jet.pos), f = qrot(jet.q, [0, 0, -1]), rt = qrot(jet.q, [1, 0, 0]), side = dot(r, rt) > 0 ? 1 : -1;
      ctx.fillStyle = '#ffd34a'; ctx.textAlign = 'center'; ctx.font = '600 14px "Barlow Condensed", sans-serif'; ctx.fillText((side > 0 ? '' : '◀ ') + wp.name + ' ' + (d / 1000).toFixed(1) + ' km' + (side > 0 ? ' ▶' : ''), w / 2 + side * w * 0.3, h * 0.5);
    }
  }
  if (M.failed) { ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, h * 0.4 - 30, w, 60); ctx.fillStyle = '#ff6a55'; ctx.font = '700 28px "Barlow Condensed", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('MISSION FAILED — ' + M.failed, w / 2, h * 0.4); }
  ctx.restore();
}
function buildCampaignUI() {
  const list = $('campList'); if (!list) return;
  const P = campProgress();
  list.innerHTML = '';
  MISSIONS.forEach((m, i) => {
    const open = missionUnlocked(i), pr = P[m.id];
    const b = document.createElement('button');
    b.className = 'mcard' + (open ? '' : ' locked'); b.disabled = !open;
    b.innerHTML = '<span class="mnum">' + String(i + 1).padStart(2, '0') + '</span><span class="mtitle">' + m.title + '<small>' + PLANES[m.plane].label + ' · ' + SITES[m.site].name + '</small></span><span class="mstars">' + (pr ? '★'.repeat(pr.stars) + '☆'.repeat(3 - pr.stars) : open ? 'NEW' : 'LOCKED') + '</span>';
    b.onclick = () => showBrief(m.id);
    list.appendChild(b);
  });
}
function showBrief(id) {
  const m = MISSIONS.find(x => x.id === id), P = campProgress()[id];
  $('briefTitle').textContent = m.title;
  $('briefMeta').textContent = PLANES[m.plane].label + ' · ' + SITES[m.site].name + ' · ' + fmtTod(m.tod) + ' · ' + WX_PRESETS[m.weather].name + (P ? ' · best ' + P.best : '');
  $('briefText').textContent = m.brief;
  $('briefObj').innerHTML = m.obj.map(o => '<li>' + o.t + '</li>').join('');
  $('brief').classList.remove('hidden'); $('campList').classList.add('hidden');
  $('briefFly').onclick = () => startMission(id);
}

boot();
})();
