/* STRATOVANT — loading screens and hangar radio (menu music). */
(() => {
  const $ = id => document.getElementById(id);
  /* ---------- loading screen ---------- */
  const SHOTS = [
    ['load/l1.jpg', 'North American T-6 Texan · flight-line pin-up'],
    ['load/l2.jpg', 'SR-71 Blackbird taking on fuel from a KC-135Q'],
    ['load/l3.jpg', 'YF-22 prototype over the desert'],
    ['load/l4.jpg', 'P-51D Mustang over the clouds'],
    ['load/l5.jpg', 'A pair of Mirage III fighters'],
    ['load/l6.jpg', 'Panavia Tornado'],
    ['load/l7.jpg', 'Shuttle carrier model at a press briefing'],
    ['load/l8.jpg', 'Ed White, first American spacewalk, Gemini 4, 1965']
  ];
  const TIPS = [
    'The P-51 has no afterburner. Manage your energy and never dive past Mach 0.75.',
    'Press V to cycle cameras: cockpit, chase, wing and fly-by.',
    'Only the SR-72 and the Shuttle can super boost. Hold full afterburner to build up.',
    'Press P in space to autopilot to the Moon or a planet.',
    'Flaps (F) give you extra lift for short take-offs. Raise them once you are climbing.',
    'In Total War, Q drops flares. Use them when the missile warning sounds.',
    'The Mirage is a tailless delta. It turns hard but bleeds speed quickly.',
    'Gear up with G once you are climbing, or you will tear it off.'
  ];
  const ld = $('loader');
  let pick = 0;
  try { const last = +(localStorage.getItem('strv_ld') || -1); do { pick = Math.floor(Math.random() * SHOTS.length); } while (pick === last && SHOTS.length > 1); localStorage.setItem('strv_ld', pick); } catch (e) { pick = Math.floor(Math.random() * SHOTS.length); }
  const show = () => {
    $('ldImg').style.backgroundImage = 'url("' + SHOTS[pick][0] + '")';
    $('ldCap').textContent = SHOTS[pick][1];
    $('ldTip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
  };
  show();
  const t0 = performance.now();
  let done = false, tipT = 0;
  const poll = setInterval(() => {
    const bar = $('loadBar'), st = $('loadStatus');
    if (bar) $('ldBar').style.width = bar.style.width || '2%';
    if (st) $('ldStat').textContent = st.textContent;
    if (++tipT % 40 === 0) $('ldTip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
    const ready = !$('choices').classList.contains('hidden'), err = st && /^Error/.test(st.textContent);
    if (!done && (ready || err) && performance.now() - t0 > 1400) { done = true; ld.classList.add('out'); }
    if (done && st && /^Travelling/.test(st.textContent)) { done = false; pick = (pick + 1) % SHOTS.length; show(); ld.classList.remove('out'); }
  }, 100);

  /* ---------- hangar radio ---------- */
  const au = new Audio(); au.loop = true; au.preload = 'auto';
  let want = 0, cur = 0, muted = false, hasTrack = false, unlocked = false;
  try { muted = localStorage.getItem('strv_mute') === '1'; au.volume = 0; } catch (e) { }
  const vol = () => +$('musicVol').value;
  try { const v = localStorage.getItem('strv_vol'); if (v != null) $('musicVol').value = v; } catch (e) { }
  const db = () => new Promise((res, rej) => { const r = indexedDB.open('stratovant', 1); r.onupgradeneeded = () => r.result.createObjectStore('music'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const put = async (blob, name) => { const d = await db(); return new Promise((res, rej) => { const tx = d.transaction('music', 'readwrite'); tx.objectStore('music').put({ blob, name }, 'menu'); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); };
  const get = async () => { const d = await db(); return new Promise((res, rej) => { const tx = d.transaction('music'); const q = tx.objectStore('music').get('menu'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); };
  const load = (blob, name) => {
    if (au.src) URL.revokeObjectURL(au.src);
    au.src = URL.createObjectURL(blob); hasTrack = true;
    $('musicName').textContent = '♪ ' + name.replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ');
    sync();
  };
  const menuOpen = () => !$('menu').classList.contains('hidden');
  function sync() {
    $('musicToggle').textContent = muted ? 'Unmute' : 'Mute';
    want = hasTrack && !muted && menuOpen() ? vol() : 0;
    if (want > 0 && unlocked && au.paused) au.play().catch(() => { });
  }
  setInterval(() => {   // smooth fades
    cur += Math.sign(want - cur) * Math.min(Math.abs(want - cur), 0.03);
    try { au.volume = Math.max(0, Math.min(1, cur)); } catch (e) { }
    if (cur <= 0.001 && want === 0 && !au.paused) au.pause();
  }, 50);
  const unlock = () => { if (unlocked) return; unlocked = true; sync(); };
  addEventListener('pointerdown', unlock, true); addEventListener('keydown', unlock, true);
  $('musicPick').onclick = () => $('musicFile').click();
  $('musicFile').onchange = async e => {
    const fl = e.target.files && e.target.files[0]; if (!fl) return;
    load(fl, fl.name);
    try { await put(fl, fl.name); } catch (err) { $('musicName').textContent += ' (could not be saved for next time)'; }
  };
  $('musicToggle').onclick = () => { muted = !muted; try { localStorage.setItem('strv_mute', muted ? '1' : '0'); } catch (e) { } sync(); };
  $('musicVol').oninput = () => { try { localStorage.setItem('strv_vol', vol()); } catch (e) { } sync(); };
  new MutationObserver(sync).observe($('menu'), { attributes: true, attributeFilter: ['class'] });
  get().then(r => { if (r && r.blob) load(r.blob, r.name || 'Menu music'); }).catch(() => { });
})();
