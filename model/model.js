/* Interactive house model with the findings pinned on it.
   Needs three.min.js, GLTFLoader.js and house.js (the GLB as base64). Model axes: x from the street to the rear, y up, z = offset from wall A minus 3.9. */
window.startHouse = ({box, bar, say, tip, issues, under, onPick, t}) => {
  const V = (x, a, z) => new THREE.Vector3(x, z, a - 3.9), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const bytes = Uint8Array.from(atob(window.HOUSE_GLB), c => c.charCodeAt(0)); window.HOUSE_GLB = null;
  const gl = new THREE.WebGLRenderer({antialias: true, alpha: true});
  gl.setPixelRatio(Math.min(devicePixelRatio, 2));
  gl.outputEncoding = THREE.sRGBEncoding; gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = .8;
  gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap; gl.shadowMap.autoUpdate = false;
  const el = gl.domElement; el.tabIndex = 0; el.setAttribute('role', 'img');
  box.prepend(el);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, .3, 260);
  const sky = new THREE.Scene(), lit = (c, x, y, z, w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({color: c, side: 2})); m.position.set(x, y, z); m.lookAt(0, 0, 0); sky.add(m); };
  sky.background = new THREE.Color(.24, .25, .27); lit(0xffffff, 0, 9, 0, 13, 13); lit(0xfff1dd, -9, 3, -4, 8, 6); lit(0x6a665f, 0, -9, 0, 20, 20);
  const pm = new THREE.PMREMGenerator(gl); scene.environment = pm.fromScene(sky, .05).texture;
  const sun = new THREE.DirectionalLight(0xfff0dc, 2.3); sun.position.set(-18, 42, -34); sun.target.position.set(11, 8, -2);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .03;
  Object.assign(sun.shadow.camera, {left: -22, right: 22, top: 20, bottom: -20, near: 5, far: 95});
  scene.add(sun, sun.target);

  // ---- what is shown: floor is 'all', a level, or 'F' for the foundations without the house
  const parts = [], base = {G: 0, M: 3.8, 2: 7, 3: 10.4, 4: 13.8, 5: 17.2}, next = {G: 3.8, M: 7, 2: 10.4, 3: 13.8, 4: 17.2, 5: 20.4};
  const DEEP = -4.2, FOOT = 56;
  let floor = 'all', cut = true, found = true, pinned = true, every = false, sel = 0; // every: false shows only the high findings and the open one
  const seen = lvl => lvl === 'F' ? found && (floor === 'all' || floor === 'F') : floor === 'all' || lvl === floor;
  function show() {
    for (const p of parts) {
      const wall = p.side === 'A' || p.side === 'fA';
      p.o.visible = seen(p.lvl) && !(cut && wall) && (p.side !== 'CUT' || cut) && !(floor !== 'all' && p.mat === 'glow');
    }
    for (const b of bar.querySelectorAll('[data-f]')) b.setAttribute('aria-pressed', b.dataset.f === floor);
    for (const [k, v] of [['cut', cut], ['found', seen('F')], ['pins', pinned]]) bar.querySelector('[data-' + k + ']').setAttribute('aria-pressed', v);
    gl.shadowMap.needsUpdate = true; wake();
  }

  // ---- foundations, from KC01 and KT09A (millimetres in, metres out)
  function foundations() {
    const mat = (c, o = 1) => new THREE.MeshStandardMaterial({color: new THREE.Color(c).convertSRGBToLinear(), roughness: .85, transparent: o < 1, opacity: o, depthWrite: o === 1});
    const cap = mat(0x6b5f53), pile = mat(0x43484c), drain = mat(0x0c6b54, .75), clash = mat(0xd0140c), pit = mat(0x5c7a99);
    const add = (m, x0, a0, x1, a1, z0, z1) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry((x1 - x0) / 1e3, (z1 - z0) / 1e3, (a1 - a0) / 1e3), m);
      o.position.copy(V((x0 + x1) / 2e3, (a0 + a1) / 2e3, (z0 + z1) / 2e3)); scene.add(o); parts.push({o, lvl: 'F', side: '', mat: 'base'});
    };
    for (const [x0, a0, x1, a1, top] of under.caps) add(cap, x0, a0, x1, a1, top - under.capDepth, top);
    for (const [x, a, top] of under.piles) add(pile, x - 125, a - 125, x + 125, a + 125, DEEP * 1e3, top);
    for (const [x0, a0, x1, a1, z] of under.stubs) add(cap, x0, a0, x1, a1, z, -200);
    for (const [x0, a0, x1, a1, z0] of under.drains) add(drain, x0, a0, x1, a1, z0, -40);
    for (const [x0, a0, x1, a1, top] of under.clashes) add(clash, x0, a0, x1, a1, top - 30, top - 5); // just under the floor finish
    for (const b of under.pit) add(pit, ...b);
    const plot = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(under.plot.map(([x, a]) => V(x / 1e3, a / 1e3, 0))), new THREE.LineBasicMaterial({color: 0x222222}));
    scene.add(plot); parts.push({o: plot, lvl: 'F', side: '', mat: 'base'});
  }

  // ---- camera: "goal" is where it should be, "cur" eases towards it
  const FOV = Math.tan(cam.fov * Math.PI / 360), still = matchMedia('(prefers-reduced-motion: reduce)');
  const cur = {th: 0, ph: 1, d: 60, t: new THREE.Vector3()}, goal = {th: 0, ph: 1, d: 60, t: new THREE.Vector3()};
  let home = {d: 60, t: new THREE.Vector3()}, rate = 14, raf = 0, last = 0, moved = false;
  const out = (s, d = 1) => new THREE.Vector3().setFromSphericalCoords(d, s.ph, s.th);
  function place() { cam.position.copy(cur.t).add(out(cur, cur.d)); cam.lookAt(cur.t); cam.updateMatrixWorld(); }
  function wake() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } }
  function tick(now) {
    const k = still.matches ? 1 : 1 - Math.exp(-rate * clamp((now - last) / 1000, 0, .05)); last = now;
    for (const q of ['th', 'ph', 'd']) cur[q] += (goal[q] - cur[q]) * k;
    cur.t.lerp(goal.t, k);
    const rest = Math.abs(goal.th - cur.th) + Math.abs(goal.ph - cur.ph) + Math.abs(goal.d - cur.d) / goal.d + goal.t.distanceTo(cur.t) / goal.d;
    if (rest < 4e-4) { cur.th = goal.th; cur.ph = goal.ph; cur.d = goal.d; cur.t.copy(goal.t); }
    place(); gl.render(scene, cam); pins();
    raf = rest < 4e-4 ? 0 : requestAnimationFrame(tick);
  }
  const span = () => {
    const y0 = seen('F') ? DEEP : floor === 'all' ? -.25 : base[floor] - .3;
    const y1 = floor === 'all' ? 21.9 : floor === 'F' ? 0 : next[floor];
    return new THREE.Box3(new THREE.Vector3(floor === 'G' || floor === 'M' ? 0 : -1.4, y0, -3.9), new THREE.Vector3(['all', 'F', 'G'].includes(floor) ? 25 : 22.35, y1, 0));
  };
  function aim(dir) { // point the camera along dir, far enough back that everything shown fits
    const f = dir.clone().normalize(), r = new THREE.Vector3(0, 1, 0).cross(f).normalize(), u = f.clone().cross(r), b = span(), c = b.getCenter(new THREE.Vector3());
    let d = 0;
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).sub(c), v = FOV * .92;
      d = Math.max(d, Math.abs(p.dot(r)) / (v * cam.aspect) + p.dot(f), Math.abs(p.dot(u)) / v + p.dot(f));
    }
    const s = new THREE.Spherical().setFromVector3(f); home = {d, t: c};
    fly(s.theta, s.phi, d, c);
  }
  function fly(th, ph, d, t) { goal.th = cur.th + Math.atan2(Math.sin(th - cur.th), Math.cos(th - cur.th)); goal.ph = clamp(ph, .03, 1.75); goal.d = d; goal.t.copy(t); rate = 5; wake(); }
  const LOOK = {front: [-1, .1, -.12], side: [0, .06, -1], top: [0, 1, -.03]};
  const start = () => floor === 'F' ? [-.45, .8, -1] : floor === 'all' ? (cam.aspect < 1 ? [-30, 12, -36] : [-17, 11, -43]) : [-3, 23, -18];
  const look = k => { moved = false; aim(new THREE.Vector3(...(LOOK[k] || start()))); };
  function zoom(k, p) { // p is the spot that must stay where it is on screen
    const d = clamp(goal.d * k, 1.6, home.d * 1.5), q = d / goal.d;
    if (q < 1 && p) goal.t.sub(p).multiplyScalar(q).add(p);
    else if (q > 1) goal.t.lerp(home.t, goal.d >= home.d ? 1 : clamp((d - goal.d) / (home.d - goal.d), 0, 1)); // zooming out drifts back to the house
    goal.d = d; moved = true; keep(); wake();
  }
  function slide(dx, dy) {
    const s = 2 * goal.d * FOV / (box.clientHeight - FOOT), m = cam.matrixWorld.elements;
    goal.t.add(new THREE.Vector3(m[0], m[1], m[2]).multiplyScalar(-dx * s)).add(new THREE.Vector3(m[4], m[5], m[6]).multiplyScalar(dy * s));
    moved = true; keep(); wake();
  }
  function turn(dx, dy) { goal.th -= dx; goal.ph = clamp(goal.ph - dy, .03, found ? 1.75 : 1.6); moved = true; wake(); }
  const keep = () => goal.t.clamp(new THREE.Vector3(-3, DEEP, -6), new THREE.Vector3(27, 23, 2));
  const ray = new THREE.Raycaster();
  function hit(cx, cy) { // the point of the model under a screen position
    const r = box.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2((cx - r.left) / r.width * 2 - 1, 1 - (cy - r.top) / r.height * 2), cam);
    const h = ray.intersectObjects(parts.filter(p => p.o.visible && p.o.isMesh).map(p => p.o), false)[0];
    if (h) return h.point;
    const flat = new THREE.Plane().setFromNormalAndCoplanarPoint(out(cur), cur.t), at = new THREE.Vector3();
    return ray.ray.intersectPlane(flat, at) || cur.t.clone();
  }

  // ---- mouse, touch, keyboard
  const full = () => box.closest('.full'), fingers = new Map();
  let armed = false, drag = null, tapped = null, grip = null, spot = null, hush = 0;
  const arm = v => { armed = v; box.classList.toggle('armed', v); };
  const hint = s => { tip.textContent = s; tip.classList.add('on'); clearTimeout(hush); hush = setTimeout(() => tip.classList.remove('on'), 1500); };
  const pair = () => { const [a, b] = [...fingers.values()]; return {x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, gap: Math.hypot(a[0] - b[0], a[1] - b[1])}; };
  box.addEventListener('pointerdown', e => {
    if (e.target.closest('.over')) return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (e.pointerType === 'mouse') { arm(true); if (e.button === 1) e.preventDefault(); }
    if (fingers.size === 1) drag = {x: e.clientX, y: e.clientY, live: false, slide: e.button > 0 || e.shiftKey || e.ctrlKey || e.metaKey, touch: e.pointerType !== 'mouse'};
    if (fingers.size === 2) { grip = pair(); grip.at = hit(grip.x, grip.y); drag = null; for (const id of fingers.keys()) box.setPointerCapture(id); }
  });
  box.addEventListener('pointermove', e => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 2 && grip) {
      const g = pair(); rate = 24;
      slide(g.x - grip.x, g.y - grip.y); if (g.gap > 10 && grip.gap > 10) zoom(grip.gap / g.gap, grip.at);
      Object.assign(grip, g); return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.live) { if (Math.hypot(dx, dy) < (drag.touch ? 8 : 4)) return; drag.live = true; box.setPointerCapture(e.pointerId); box.classList.add('drag'); }
    drag.x = e.clientX; drag.y = e.clientY; rate = 18;
    if (drag.slide) slide(dx, dy); else { const s = drag.touch ? 3.6 / Math.min(box.clientWidth, 700) : .0052; turn(dx * s, dy * s); }
  });
  const lift = e => {
    if (!fingers.delete(e.pointerId)) return;
    if (e.type === 'pointerup' && drag && !drag.live && !e.target.closest('.pin') && e.button === 0) {
      const now = performance.now();
      if (tapped && now - tapped.t < 350 && Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) < 24) { const p = hit(e.clientX, e.clientY); moved = true; fly(goal.th, goal.ph, clamp(goal.d * .5, 5, 60), p); tapped = null; }
      else tapped = {t: now, x: e.clientX, y: e.clientY};
    }
    grip = null; drag = null; box.classList.remove('drag');
  };
  box.addEventListener('pointerup', lift); box.addEventListener('pointercancel', lift);
  box.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !fingers.size) arm(false); });
  box.addEventListener('contextmenu', e => e.preventDefault());
  // every touch that starts on the model belongs to it (touch-action in page.html); this stops iOS from pinching the page
  for (const n of ['touchstart', 'touchmove']) box.addEventListener(n, e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, {passive: false});
  box.addEventListener('wheel', e => {
    if (!armed && !full() && !e.ctrlKey) { hint(t('u_hint')); return; }
    e.preventDefault();
    if (!spot || e.timeStamp - spot.t > 400 || Math.hypot(e.clientX - spot.x, e.clientY - spot.y) > 6) spot = {at: hit(e.clientX, e.clientY), x: e.clientX, y: e.clientY};
    spot.t = e.timeStamp; rate = 14;
    zoom(Math.exp(clamp(e.deltaY * (e.deltaMode ? 16 : 1), -160, 160) * (e.ctrlKey && Math.abs(e.deltaY) < 40 ? .01 : .0014)), spot.at);
  }, {passive: false});
  el.addEventListener('keydown', e => {
    const a = {ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1]}[e.key], z = {'+': .8, '=': .8, '-': 1.25, _: 1.25}[e.key];
    if (e.ctrlKey || e.metaKey || !a && !z) return;
    e.preventDefault(); rate = 14;
    if (z) zoom(z, goal.t.clone()); else if (e.shiftKey) slide(a[0] * 50, a[1] * 50); else turn(a[0] * .14, a[1] * .1);
  });
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.v) look(b.dataset.v);
    else if (b.dataset.z) { rate = 9; const r = box.getBoundingClientRect(); zoom(+b.dataset.z, hit(r.left + r.width / 2, r.top + r.height / 2)); }
  });
  bar.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.f) { floor = b.dataset.f; pick(0); show(); look(); }
    else if ('cut' in b.dataset) { cut = !cut; show(); }
    else if ('pins' in b.dataset) { pinned = !pinned; show(); }
    else { found = !seen('F'); floor = 'all'; if (sel && !seen(spotOf(sel).lvl)) pick(0); show(); if (!moved && !sel) look(); }
  };

  // ---- pins
  const lines = box.querySelector('svg'), list = issues.filter(i => i.spot).map(i => {
    const b = document.createElement('button'), at = V(...i.spot.at); b.className = 'pin ' + i.severity; b.dataset.i = i.id; b.innerHTML = '<span>' + i.id + '</span>';
    b.onclick = () => go(i.id); box.append(b);
    const l = document.createElementNS('http://www.w3.org/2000/svg', 'path'); lines.append(l);
    return {id: i.id, high: i.severity === 'high', at, spot: i.spot, el: b, l};
  });
  const rename = () => { el.setAttribute('aria-label', t('u_canvas')); for (const p of list) p.el.setAttribute('aria-label', t('u_finding') + ' ' + p.id + ': ' + t('i' + p.id + '.short')); };
  rename();
  const spotOf = id => list.find(p => p.id === id).spot;
  const screen = p => { const v = p.clone().project(cam); return [(v.x + 1) / 2 * box.clientWidth, (1 - v.y) / 2 * box.clientHeight, v.z]; };
  function pins() {
    const w = box.clientWidth, h = box.clientHeight, gap = 30, on = [], near = list.find(p => p.id === sel)?.spot.lvl; // with a finding open, only its own level keeps numbers
    for (const p of list) {
      const [x, y, z] = screen(p.at); p.on = pinned && (every || p.high || p.id === sel) && seen(p.spot.lvl) && (!near || near === p.spot.lvl) && z < 1 && x > -4 && y > -4 && x < w + 4 && y < h + 4;
      p.el.hidden = !p.on; p.l.style.display = p.on ? '' : 'none';
      if (p.on) { p.ax = x; p.ay = y; p.x = x; p.y = y - (p.id === sel ? 0 : 1); on.push(p); }
    }
    for (let n = 0; n < 24; n++) for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) { // push overlapping numbers apart
      const a = on[i], b = on[j]; let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); if (d >= gap) continue;
      if (d < .5) { dx = 1; dy = (j % 3) - 1; d = Math.hypot(dx, dy); }
      const s = (gap - d) / d / 2; if (a.id !== sel) { a.x -= dx * s; a.y -= dy * s; } if (b.id !== sel) { b.x += dx * s; b.y += dy * s; }
    }
    for (const p of on) {
      p.x = clamp(p.x, 16, w - 16); p.y = clamp(p.y, 16, h - 16);
      p.el.style.transform = 'translate(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px)';
      p.l.setAttribute('d', Math.hypot(p.x - p.ax, p.y - p.ay) > 9 ? 'M' + p.ax.toFixed(1) + ' ' + p.ay.toFixed(1) + 'L' + p.x.toFixed(1) + ' ' + p.y.toFixed(1) : '');
    }
  }
  function pick(id) { sel = id; box.classList.toggle('picked', !!id); for (const p of list) p.el.classList.toggle('on', p.id === id); onPick(id); }
  function go(id) {
    const p = list.find(p => p.id === id);
    if (!p) { floor = 'all'; pick(id); show(); look(); return; }
    const s = p.spot; floor = s.show; cut = true; pinned = true; if (s.lvl === 'F') found = true;
    pick(id); show(); moved = false;
    aim(new THREE.Vector3(...s.dir)); fly(goal.th, goal.ph, s.dist / Math.min(1, cam.aspect), p.at);
  }

  const fit = () => {
    const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return;
    gl.setSize(w, h, false); cam.aspect = w / (h - FOOT); cam.setViewOffset(w, h - FOOT, 0, 0, w, h); // centre above the buttons
    if (!moved) { if (sel && list.some(p => p.id === sel)) go(sel); else look(); }
    wake();
  };
  return new Promise((ok, no) => new THREE.GLTFLoader().parse(bytes.buffer, '', g => {
    g.scene.traverse(o => {
      if (!o.isMesh) return;
      const m = o.material, [lvl, side] = (o.userData.name || o.name).split('|');
      parts.push({o, lvl, side, mat: m.name});
      if (m.name === 'glass' || m.name === 'frost') { m.transparent = true; m.opacity = m.name === 'glass' ? .22 : .6; m.depthWrite = false; m.roughness = .05; }
      else { o.castShadow = m.name !== 'glow'; o.receiveShadow = true; }
      if (m.name === 'glow' || m.name === 'strip') { m.emissive.setRGB(1, .8, .55); m.emissiveIntensity = 1.2; }
    });
    scene.add(g.scene); foundations(); show(); fit(); Object.assign(cur, {th: goal.th, ph: goal.ph, d: goal.d}); cur.t.copy(goal.t);
    say.hidden = true; box.dataset.ready = parts.length; new ResizeObserver(fit).observe(box);
    const abs = p => { const r = box.getBoundingClientRect(), s = screen(p); return [s[0] + r.left, s[1] + r.top]; };
    ok(window.house3d = {go, rename, clear: () => { floor = floor === 'F' ? 'all' : floor; pick(0); show(); look(); }, arm: () => arm(true), all: v => { every = v; pinned = true; show(); },
      // read-only views of the state, used by .verify/checks/check_house_3d.py
      state: () => ({th: goal.th, ph: goal.ph, d: goal.d, t: goal.t.toArray().join()}), pick: (x, y) => hit(x, y).toArray(), screen: p => abs(new THREE.Vector3(...p)),
      shown: () => ({F: parts.filter(p => p.lvl === 'F' && p.o.visible).length, house: parts.filter(p => p.lvl !== 'F' && p.o.visible).length, pins: list.filter(p => !p.el.hidden).length}),
      sees: id => {
        const p = list.find(p => p.id === id), [x, y] = screen(p.at), far = cam.position.distanceTo(p.at);
        ray.set(cam.position, p.at.clone().sub(cam.position).normalize());
        const h = ray.intersectObjects(parts.filter(q => q.o.visible && q.o.isMesh && !q.o.material.transparent).map(q => q.o), false)[0];
        return {inside: x > 20 && y > 20 && x < box.clientWidth - 20 && y < box.clientHeight - 20 && p.on, clear: !h || h.distance > far - .35, by: h && h.object.name, short: h && far - h.distance};
      }});
  }, no));
};
