import * as THREE from 'three';
import { miner, follower, spider, faceCanvas } from './models.js';
import { buildWorld } from './world.js';
import { makeViewModel } from './viewmodel.js';
import * as A from './audio.js';

const $ = id => document.getElementById(id);
const ORE = [['coal', 0x1b1b1f, 0x222228, 5], ['iron', 0x9a5b3a, 0x2a1208, 10], ['gold', 0xe0b02a, 0x4a3300, 25], ['crystal', 0x6fe3ff, 0x1a6a80, 50]];
let ws, myId, host, G = null, checking = null;

function screen(name) {
  for (const s of ['home', 'menu', 'lobby', 'game', 'result']) $(s).hidden = s !== name;
}
function note(text) {
  $('toast').textContent = text; $('toast').classList.add('show');
  clearTimeout(note.t); note.t = setTimeout(() => $('toast').classList.remove('show'), 3000);
}
const send = m => ws?.readyState === 1 && ws.send(JSON.stringify(m));

// ---------- menus ----------

async function connect(first) {
  const name = $('name').value.trim();
  if (!name) return note('Type your name first.');
  try {
    await A.startMic(buf => ws?.readyState === 1 && ws.send(buf), text => { if (checking) checking.text = text; send({ t: 'caption', text }); });
  } catch (e) {
    return note('A microphone is required to play. ' + e.message);
  }
  ws?.close();
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => send({ ...first, name });
  ws.onmessage = e => typeof e.data === 'string' ? onMessage(JSON.parse(e.data)) : onVoice(e.data);
  ws.onclose = e => { if (e.target === ws && myId) { myId = null; stopGame(); screen('home'); note('Disconnected from the server.'); } };
}
$('create').onclick = () => connect({ t: 'create' });
$('join').onclick = () => connect({ t: 'join', code: $('code').value.trim() });
$('start').onclick = () => send({ t: 'start' });
$('check').onclick = () => {
  if (checking) return;
  checking = { text: '' };
  send({ t: 'checkStart' });
  $('check').textContent = 'Recording... speak now';
  setTimeout(() => {
    // give captions a moment to arrive
    setTimeout(() => { send({ t: 'checkEnd', text: checking.text }); checking = null; $('check').textContent = 'Redo mic check'; }, 600);
  }, 3500);
};

function onVoice(data) {
  const id = new TextDecoder().decode(new Uint8Array(data, 0, 8)).trim();
  const pcm = new Int16Array(data.slice(8));
  let vol = 1, pan = 0;
  if (G) {
    const e = G.ents.get(id);
    if (!e) return;
    [vol, pan] = hearing(e.x, e.z, 35);
    e.talk = performance.now();
  }
  A.playVoice(id, pcm, vol, pan);
}
function hearing(x, z, range) {
  const dx = x - G.pos.x, dz = z - G.pos.z, d = Math.hypot(dx, dz);
  const right = dx * Math.cos(G.yaw) - dz * Math.sin(G.yaw);
  return [Math.max(0, 1 - d / range) ** 1.3, d < 0.5 ? 0 : right / d * 0.8];
}

function onMessage(m) {
  if (m.t === 'joined') { myId = m.id; screen('lobby'); $('check').textContent = 'Start mic check'; }
  else if (m.t === 'error') note(m.text);
  else if (m.t === 'lobby') {
    host = m.host;
    $('roomCode').textContent = m.code;
    $('crew').replaceChildren(...m.players.map(p => {
      const li = document.createElement('li');
      li.textContent = `${p.name}${p.id === m.host ? ' (host)' : ''} ${p.ready ? '✅ mic checked' : '🎙️ needs mic check'}`;
      return li;
    }));
    $('start').hidden = myId !== host;
    $('wait').hidden = myId === host;
    $('myName').textContent = m.players.find(p => p.id === myId)?.name || '';
  }
  else if (m.t === 'checked') note('Mic check done. Your clear radio voice is ready.');
  else if (m.t === 'start') startGame(m);
  else if (!G) return;
  else if (m.t === 'pos') { G.pos.x = m.x; G.pos.z = m.z; }
  else if (m.t === 'self') { G.self = m; drawHud(); }
  else if (m.t === 'state') applyState(m);
  else if (m.t === 'quotaProgress') { G.sold = m.sold; G.quota = m.quota; drawHud(); }
  else if (m.t === 'note') note(m.text);
  else if (m.t === 'fired') { const now = performance.now(); vm.fire(now, m.gun, m.ms); G.shake = m.gun === 'musket' ? 0.45 : 0.25; setTimeout(() => A.sound('click', 0.7), m.ms - 200); }
  else if (m.t === 'oreGone') { const o = G.ores.get(m.id); if (o) { G.scene.remove(o); G.ores.delete(m.id); } }
  else if (m.t === 'sfx') {
    const [v, p] = hearing(m.x, m.z, m.name === 'boom' ? 90 : m.name === 'screech' ? 60 : 30);
    A.sound(m.name, v, p);
    if (m.name === 'boom') { G.flash.position.set(m.x, 2, m.z); G.flash.intensity = 300; G.shake = v; }
  }
  else if (m.t === 'flare') { const f = G.flares[G.flareI++ % G.flares.length]; f.position.set(m.x, 0.4, m.z); f.intensity = 40; f.userData.until = performance.now() + 30000; f.children[0].visible = true; }
  else if (m.t === 'caption') { const e = G.ents.get(m.from); if (e) { const d = document.createElement('div'); d.textContent = `⛏️ “${m.text}”`; $('captions').append(d); setTimeout(() => d.remove(), 6000); } }
  else if (m.t === 'hit') { $('hurt').classList.add('show'); setTimeout(() => $('hurt').classList.remove('show'), 300); }
  else if (m.t === 'died') { jumpscare(m.cause); $('dead').hidden = false; $('deadWhy').textContent = 'Killed by ' + (m.cause === 'spider' ? 'a spider' : m.cause === 'follower' ? 'the Follower' : m.cause); document.exitPointerLock(); $('shop').hidden = true; }
  else if (m.t === 'end') {
    stopGame(); screen('result');
    $('resTitle').textContent = m.won ? `Day ${m.day} quota met` : 'Quota failed';
    $('resText').textContent = `${m.reason} The crew sold $${m.sold} of $${m.quota}.` + (m.won ? ' Your cash and gear carry over.' : ' Cash and gear are lost.');
  }
}
$('again').onclick = () => { screen('lobby'); };

// ---------- world ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = true;
renderer.autoClear = false;
const vm = makeViewModel();

// film grain over everything
const grain = document.createElement('canvas'); grain.width = grain.height = 160;
{ const x = grain.getContext('2d'), img = x.createImageData(160, 160);
  for (let i = 0; i < img.data.length; i += 4) { const v = Math.random() * 255; img.data.set([v, v, v, 255], i); }
  x.putImageData(img, 0, 0); $('grain').style.backgroundImage = `url(${grain.toDataURL()})`; }

function jumpscare(cause) {
  const c = $('scare'), x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256);
  if (cause === 'spider') {
    for (const [px, py, r] of [[92, 110, 26], [164, 110, 26], [112, 70, 13], [144, 70, 13], [50, 130, 12], [206, 130, 12]]) { x.fillStyle = '#e01408'; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); x.fillStyle = '#fff'; x.fillRect(px - r / 3, py - r / 3, 4, 4); }
    x.fillStyle = '#d8c8a4'; for (const [px, dir] of [[96, 1], [160, -1]]) { x.beginPath(); x.moveTo(px - 17, 160); x.lineTo(px + 17, 160); x.lineTo(px + dir * 14, 245); x.fill(); }
  } else if (cause !== 'black powder' && cause !== 'a gunshot' && cause !== 'a pickaxe') {
    x.save(); x.beginPath(); x.ellipse(128, 128, 98, 126, 0.12, 0, 7); x.clip(); x.drawImage(faceCanvas(), 0, 0); x.restore();
  } else return;
  c.hidden = false; A.sound('screech', 0.8);
  setTimeout(() => { c.hidden = true; }, 900);
}

function startGame(m) {
  stopGame();
  screen('game');
  $('dead').hidden = true; $('shop').hidden = true; $('scare').hidden = true; $('captions').replaceChildren();
  const n = m.n, cell = m.cell, half = n * cell / 2;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020202);
  scene.fog = new THREE.FogExp2(0x020203, 0.075);
  const camera = new THREE.PerspectiveCamera(75, 1, 0.08, 70);
  camera.rotation.order = 'YXZ'; scene.add(camera);
  scene.add(new THREE.AmbientLight(0x3c3c52, 0.3));
  // the lantern in your left hand: a soft glow all round and a stronger throw ahead, with shadows
  const lamp = new THREE.SpotLight(0xffbd70, 75, 36, 0.78, 0.8, 1.35);
  lamp.position.set(-0.4, -0.25, 0); lamp.target.position.set(0, -0.08, -1);
  lamp.castShadow = true; lamp.shadow.mapSize.set(1024, 1024); lamp.shadow.bias = -0.003; lamp.shadow.camera.near = 0.3;
  camera.add(lamp, lamp.target);
  const halo = new THREE.PointLight(0xff9a48, 9, 11, 1.5); halo.position.set(-0.35, -0.3, -0.3); camera.add(halo);

  const G0 = { n, cell, half, grid: m.grid, scene, camera, pos: { x: 0, z: 0 }, yaw: 0, pitch: 0, keys: {}, ents: new Map(), ores: new Map(),
    speed: m.speed, hubR: m.hubR, shop: m.shop, self: null, flares: [], flareI: 0, shake: 0, step: 0, bombs: [], quota: m.quota, sold: 0,
    lamp, halo, heart: 0, eerie: 8, gutter: 0, slow: 0, frames: 0 };
  G0.world = buildWorld(scene, m.grid, n, cell);

  // the hoist and company store
  const wood = new THREE.MeshPhongMaterial({ map: G0.world.wood });
  const beam = (w, h, d, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wood); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; scene.add(o); };
  for (const x of [-2.7, 2.7]) for (const z of [-9, -5]) beam(0.34, 4.2, 0.34, x, 2.1, z);
  for (const z of [-9, -5]) beam(5.9, 0.34, 0.34, 0, 3.95, z);
  beam(2.2, 1, 0.9, 4.3, 0.5, -6); beam(0.9, 0.9, 0.9, -4.3, 0.45, -5.5); beam(0.7, 0.7, 0.7, -4.2, 1.25, -5.5);
  const sign = document.createElement('canvas'); sign.width = 512; sign.height = 160;
  const s = sign.getContext('2d'); s.fillStyle = '#3a2714'; s.fillRect(0, 0, 512, 160); s.strokeStyle = '#120a04'; s.lineWidth = 10; s.strokeRect(8, 8, 496, 144);
  s.fillStyle = '#d9b876'; s.textAlign = 'center'; s.font = 'bold 46px Georgia, serif'; s.fillText('COMPANY STORE', 256, 72); s.font = '30px Georgia, serif'; s.fillText('ORE BOUGHT • EST. 1851', 256, 122);
  const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.12), new THREE.MeshLambertMaterial({ map: new THREE.CanvasTexture(sign), emissive: 0x161008 }));
  signMesh.position.set(0, 3.15, -8.8); scene.add(signMesh);
  const hubLight = new THREE.PointLight(0xffa24a, 28, 22, 1.5); hubLight.position.set(0, 3.3, -5); scene.add(hubLight);

  const oreGeo = new THREE.OctahedronGeometry(0.4, 0);
  const oreMats = ORE.map((o, i) => new THREE.MeshPhongMaterial({ color: o[1], emissive: o[2], flatShading: true, specular: i ? 0xbbbbbb : 0x666666, shininess: 70 }));
  for (const o of m.ores) {
    const g = new THREE.Group();
    for (let i = 0; i < 6; i++) { const r = new THREE.Mesh(oreGeo, oreMats[o.type]); r.position.set((Math.random() - 0.5) * 0.8, 0.15 + Math.random() * 0.8, (Math.random() - 0.5) * 0.8); r.scale.set(0.3 + Math.random() * 0.4, 0.5 + Math.random() * 0.8, 0.3 + Math.random() * 0.4); r.rotation.set(Math.random() - 0.5, Math.random() * 3, Math.random() - 0.5); g.add(r); }
    g.position.set(o.x, 0, o.z); g.visible = false; scene.add(g); G0.ores.set(o.id, g);
  }
  // fixed pools of lights (changing the light count would stall the renderer)
  for (let i = 0; i < 3; i++) {
    const l = new THREE.PointLight(0xff3020, 0, 18, 1.4);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.5), new THREE.MeshBasicMaterial({ color: 0xff7030 })); stick.visible = false; stick.rotation.z = 1.5; stick.position.y = -0.33;
    l.add(stick); scene.add(l); G0.flares.push(l);
  }
  G0.flash = new THREE.PointLight(0xffa040, 0, 40, 1.4); scene.add(G0.flash);
  G0.lamps = Array.from({ length: 3 }, () => { const l = new THREE.PointLight(0xffb060, 0, 9, 1.5); scene.add(l); return l; });
  G0.wallLights = Array.from({ length: 3 }, () => { const l = new THREE.PointLight(0xff8a30, 0, 11, 1.5); scene.add(l); return l; });
  // powder kegs with a burning fuse
  const kegMat = new THREE.MeshPhongMaterial({ map: G0.world.wood, color: 0xaa8866 }), hoop = new THREE.MeshPhongMaterial({ color: 0x333333 }), spark = new THREE.MeshBasicMaterial({ color: 0xffd060 });
  G0.bombMeshes = Array.from({ length: 24 }, () => {
    const b = new THREE.Group();
    b.add(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.44, 10), kegMat));
    for (const y of [-0.14, 0.14]) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.015, 4, 14), hoop); h.rotation.x = Math.PI / 2; h.position.y = y; b.add(h); }
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.035), spark); f.position.y = 0.3; b.add(f);
    b.visible = false; scene.add(b); return b;
  });
  G = G0;
  weapon = 0;
  resize();
  A.ambience(true);
  drawShop();
  note(`Day ${m.day}: sell $${m.quota} worth of ore. Click to look around.`);
}
function stopGame() {
  if (!G) return;
  G.scene.traverse(o => { if (o.isInstancedMesh) o.dispose(); if (o.isLight) o.shadow?.dispose(); o.geometry?.dispose(); for (const mt of [].concat(o.material || [])) { mt.map?.dispose(); mt.dispose(); } });
  G = null;
  document.exitPointerLock();
  A.ambience(false);
}

function applyState(m) {
  const seen = new Set();
  for (const e of m.ents) {
    if (e.id === myId) continue;
    seen.add(e.id);
    let o = G.ents.get(e.id);
    if (!o) {
      o = { mesh: e.k === 'miner' ? miner() : e.k === 'spider' ? spider() : follower(), x: e.x, z: e.z, walk: 0, stepT: 0, talk: 0 };
      o.mesh.position.set(e.x, 0, e.z); G.scene.add(o.mesh); G.ents.set(e.id, o);
    }
    if (o.k !== e.k) {
      G.scene.remove(o.mesh);
      o.mesh = e.k === 'mimic' ? follower() : e.k === 'spider' ? spider() : miner();
      G.scene.add(o.mesh);
    }
    Object.assign(o, { x: e.x, z: e.z, yaw: e.yaw, moving: e.m, k: e.k });
  }
  for (const [id, o] of G.ents) if (!seen.has(id)) { G.scene.remove(o.mesh); G.ents.delete(id); }
  G.left = m.left; G.sold = m.sold; G.quota = m.quota;
  G.bombMeshes.forEach((b, i) => { b.visible = !!m.bombs[i]; if (m.bombs[i]) b.position.set(m.bombs[i].x, 0.25, m.bombs[i].z); });
  drawHud();
}

// ---------- HUD, shop, input ----------
const inHub = () => Math.hypot(G.pos.x, G.pos.z) <= G.hubR;
function drawHud() {
  if (!G?.self) return;
  const s = G.self, value = s.bag.reduce((a, t) => a + ORE[t][3], 0);
  const t = G.left ?? 0;
  $('quota').textContent = `Quota $${G.sold} / $${G.quota}   ⏱ ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  $('hp').style.width = s.hp + '%';
  $('stats').textContent = `Bag ${s.bag.length}/20 ($${value})   Cash $${s.cash}`;
  $('inv').textContent = `[1] Pickaxe  [2] Flintlock${s.inv.pistol ? '' : ' (none)'}  [3] Musket${s.inv.musket ? '' : ' (none)'}\nPowder & ball ${s.inv.ammo}   [G] Powder keg ${s.inv.dynamite}   [F] Torch ${s.inv.flare}   [H] Tonic ${s.inv.medkit}`;
  $('cash').textContent = s.cash;
}
const ITEMS = { pistol: 'Flintlock pistol + 6 shots', musket: 'Musket + 6 shots', ammo: 'Powder & ball (8)', dynamite: 'Black powder keg', medkit: 'Bandages & tonic (+60)', flare: 'Signal torch', steelpick: 'Forged steel pickaxe' };
function drawShop() {
  $('items').replaceChildren(...Object.entries(G.shop).map(([k, price]) => {
    const b = document.createElement('button');
    b.textContent = `${ITEMS[k]}  $${price}`;
    b.onclick = () => send({ t: 'act', a: 'buy', item: k });
    return b;
  }));
}
$('sell').onclick = () => send({ t: 'act', a: 'sell' });
$('deposit').onclick = () => send({ t: 'act', a: 'deposit' });
$('leave').onclick = () => send({ t: 'act', a: 'leave' });
$('closeShop').onclick = () => { $('shop').hidden = true; lock(); };
const lock = () => { try { $('view').requestPointerLock()?.catch?.(() => {}); } catch {} };

let weapon = 0; // 0 pickaxe, 1 flintlock, 2 musket
addEventListener('keydown', e => {
  if (!G || e.target.tagName === 'INPUT') return;
  G.keys[e.code] = true;
  if (e.repeat || !G.self?.alive) return;
  const slot = { Digit1: 0, Digit2: 1, Digit3: 2 }[e.code];
  if (slot !== undefined && !vm.reloading(performance.now())) {
    if (slot && !G.self.inv[slot === 1 ? 'pistol' : 'musket']) note('You do not own that yet. Visit the company store.');
    else weapon = slot;
  }
  const a = { KeyG: 'dynamite', KeyF: 'flare', KeyH: 'medkit' }[e.code];
  if (a) send({ t: 'act', a });
  if (e.code === 'KeyE') {
    if (!$('shop').hidden) { $('shop').hidden = true; lock(); }
    else if (inHub()) { $('shop').hidden = false; document.exitPointerLock(); }
    else note('The company store is back at the hoist.');
  }
});
addEventListener('keyup', e => { if (G) G.keys[e.code] = false; });
$('view').addEventListener('mousedown', () => {
  if (!G) return;
  if (document.pointerLockElement !== $('view')) return lock();
  if (!G.self?.alive) return;
  send({ t: 'move', x: G.pos.x, z: G.pos.z, yaw: G.yaw });
  const now = performance.now();
  if (weapon === 0) { send({ t: 'act', a: 'swing' }); vm.swing(now); }
  else if (!vm.reloading(now)) send({ t: 'act', a: 'shoot', gun: weapon === 1 ? 'pistol' : 'musket' });
});
addEventListener('mousemove', e => {
  if (!G || document.pointerLockElement !== $('view')) return;
  G.yaw -= e.movementX * 0.0025;
  G.pitch = Math.max(-1.3, Math.min(1.3, G.pitch - e.movementY * 0.0025));
});
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  for (const c of [G?.camera, vm.camera]) if (c) { c.aspect = innerWidth / innerHeight; c.updateProjectionMatrix(); }
}
addEventListener('resize', resize);

// ---------- frame loop ----------
const walkable = (x, z) => [[0.45, 0.45], [-0.45, 0.45], [0.45, -0.45], [-0.45, -0.45]].every(([a, b]) =>
  G.grid[Math.floor((z + b + G.half) / G.cell) * G.n + Math.floor((x + a + G.half) / G.cell)] === '1');
let prev = performance.now(), sendT = 0, dripT = 3;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
  if (!G) return;
  const alive = G.self?.alive;
  if (alive) {
    const k = G.keys;
    const f = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
    const r = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0);
    if (k.ArrowLeft) G.yaw += 2.2 * dt;
    if (k.ArrowRight) G.yaw -= 2.2 * dt;
    if (f || r) {
      const l = Math.hypot(f, r), v = G.speed * dt;
      const dx = (-Math.sin(G.yaw) * f + Math.cos(G.yaw) * r) / l * v;
      const dz = (-Math.cos(G.yaw) * f - Math.sin(G.yaw) * r) / l * v;
      if (walkable(G.pos.x + dx, G.pos.z)) G.pos.x += dx;
      if (walkable(G.pos.x, G.pos.z + dz)) G.pos.z += dz;
      if ((G.step += dt) > 0.42) { G.step = 0; A.sound('step', 0.5); }
    }
    if ((sendT += dt) > 0.05) { sendT = 0; send({ t: 'move', x: G.pos.x, z: G.pos.z, yaw: G.yaw }); }
  }
  // the dead watch over a living miner's shoulder
  let eye = { x: G.pos.x, z: G.pos.z, yaw: G.yaw };
  if (!alive) { const o = [...G.ents.values()].find(o => o.k === 'miner'); if (o) eye = { x: o.x + Math.sin(o.yaw) * 2, z: o.z + Math.cos(o.yaw) * 2, yaw: o.yaw }; }
  G.shake = Math.max(0, G.shake - dt);
  G.camera.position.set(eye.x + (Math.random() - 0.5) * G.shake * 0.3, 1.7 + (Math.random() - 0.5) * G.shake * 0.3, eye.z);
  G.camera.rotation.set(G.pitch + G.shake * 0.08, eye.yaw, 0);

  for (const o of G.ents.values()) {
    const p = o.mesh.position, ease = Math.min(1, dt * 14);
    p.x += (o.x - p.x) * ease; p.z += (o.z - p.z) * ease;
    o.mesh.rotation.y += Math.atan2(Math.sin(o.yaw - o.mesh.rotation.y), Math.cos(o.yaw - o.mesh.rotation.y)) * ease;
    const u = o.mesh.userData;
    if (o.moving) o.walk += dt * (u.spider ? 20 : 8);
    const swing = o.moving ? Math.sin(o.walk) * 0.55 : 0;
    if (u.spider) u.legs.forEach((l, i) => { l.rotation.z = o.moving ? Math.sin(o.walk + i * 1.7) * 0.18 : 0; });
    else { u.legs[0].rotation.x = swing; u.legs[1].rotation.x = -swing; u.arms[0].rotation.x = -swing * 0.7; u.arms[1].rotation.x = swing * 0.7; }
    if (u.head) { u.head.rotation.z = 0.33 + (Math.random() < 0.025 ? (Math.random() - 0.5) * 1.4 : Math.sin(now / 700) * 0.08); }
    if (o.moving && (o.stepT -= dt) <= 0) {
      const wet = o.k === 'follower';
      o.stepT = wet ? 0.55 : u.spider ? 0.3 : 0.42;
      const [v, pan] = hearing(o.x, o.z, wet ? 24 : 18);
      A.sound(wet ? 'wet' : u.spider ? 'skitter' : 'step', v * (wet ? 1.2 : 0.6), pan);
    }
  }
  const near = (list, pos) => list.slice().sort((a, b) => Math.hypot(pos(a).x - eye.x, pos(a).z - eye.z) - Math.hypot(pos(b).x - eye.x, pos(b).z - eye.z));
  const others = near([...G.ents.values()].filter(o => o.k === 'miner'), o => o);
  G.lamps.forEach((l, i) => {
    const o = others[i];
    l.intensity = o ? (now - o.talk < 150 ? 8 : 4.5) : 0;
    if (o) l.position.set(o.mesh.position.x - Math.sin(o.yaw) * 0.6, 2.1, o.mesh.position.z - Math.cos(o.yaw) * 0.6);
  });
  const lanterns = near(G.world.lanterns, l => l);
  G.wallLights.forEach((l, i) => {
    const w = lanterns[i];
    l.intensity = w ? 8 + Math.sin(now / 90 + w.x) * 1.2 + Math.random() * 1.5 : 0;
    if (w) l.position.set(w.x, 2.5, w.z);
  });
  for (const f of G.flares) if (f.userData.until) {
    if (now > f.userData.until) { f.intensity = 0; f.children[0].visible = false; f.userData.until = 0; }
    else f.intensity = 30 + Math.random() * 20;
  }
  G.flash.intensity *= Math.exp(-6 * dt);

  // dread: only real monsters stir the lantern and your pulse (never anything that passes for a miner)
  const threat = Math.min(18, ...[...G.ents.values()].filter(o => o.k !== 'miner').map(o => Math.hypot(o.x - eye.x, o.z - eye.z)));
  const fear = inHub() || !alive ? 0 : 1 - threat / 18;
  if (fear > 0.05 && (G.heart -= dt) <= 0) { G.heart = 1.15 - fear * 0.75; A.sound('heart', 0.25 + fear); }
  $('vignette').style.opacity = 0.8 + fear * 0.2;
  G.gutter -= dt;
  if (G.gutter <= 0 && Math.random() < dt * (0.02 + fear * 0.5)) G.gutter = 0.1 + Math.random() * (0.2 + fear * 0.5);
  const flicker = (G.gutter > 0 ? 0.25 + Math.random() * 0.5 : 0.93 + Math.random() * 0.1);
  G.lamp.intensity = 62 * flicker; G.halo.intensity = 6 * flicker;
  if ((G.eerie -= dt) < 0) {
    G.eerie = 9 + Math.random() * 18;
    if (!inHub()) A.sound(['whisper', 'knock', 'creak', 'moan', 'clink'][Math.random() * 5 | 0], 0.25 + Math.random() * 0.35, Math.random() * 2 - 1);
  }
  if ((dripT -= dt) < 0) { dripT = 2 + Math.random() * 6; A.sound('drip', Math.random(), Math.random() * 2 - 1); }

  // only draw what the fog lets you see
  for (const g of G.world.groups) g.visible = Math.hypot(g.userData.x - eye.x, g.userData.z - eye.z) < 75;
  for (const o of G.ores.values()) o.visible = Math.hypot(o.position.x - eye.x, o.position.z - eye.z) < 45;
  const d = G.world.dust; d.position.set(Math.round(eye.x / 16) * 16, Math.sin(now / 4000) * 0.15, Math.round(eye.z / 16) * 16);
  if (Math.abs(eye.x - d.position.x) > 4 || Math.abs(eye.z - d.position.z) > 4) d.position.set(eye.x, d.position.y, eye.z);
  $('hint').textContent = !alive ? '' : inHub() ? 'Press E to sell, deposit quota cash, and shop' : '';
  // The company store sign is at the hoist, near the center of the hub.
  const shopDx = -eye.x, shopDz = -8 - eye.z;
  const shopDistance = Math.round(Math.hypot(shopDx, shopDz));
  const shopBearing = Math.atan2(-shopDx, -shopDz);
  const shopRelative = Math.atan2(Math.sin(shopBearing - eye.yaw), Math.cos(shopBearing - eye.yaw));
  $('shopArrow').style.transform = `rotate(${shopRelative}rad)`;
  $('shopMarkerText').textContent = inHub() ? 'SHOP NEARBY' : `SHOP · ${shopDistance}m`;
  $('shopMarker').classList.toggle('near', inHub());
  $('shopMarker').hidden = !alive;
  if (!inHub()) $('shop').hidden = true;
  renderer.clear();
  renderer.render(G.scene, G.camera);
  if (alive) {
    const k = G.keys, moving = k.KeyW || k.KeyA || k.KeyS || k.KeyD || k.ArrowUp || k.ArrowDown;
    vm.update(now, dt, weapon, moving, flicker);
    renderer.clearDepth();
    renderer.render(vm.scene, vm.camera);
  }
  // slow computer: give up shadows and some sharpness
  if (++G.frames > 60 && G.slow >= 0) {
    G.slow += dt > 0.04 ? 1 : -0.5; G.slow = Math.max(0, G.slow);
    if (G.slow > 90) { G.slow = -1; G.lamp.castShadow = false; renderer.setPixelRatio(1); resize(); }
  }
}
requestAnimationFrame(frame);
screen('home');
if (new URLSearchParams(location.search).has('debug')) window.__game = () => G;
