// Deep Shift: authoritative game server (lobbies, mine, monsters, voice relay)
const http = require('http');
const path = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.use('/three', express.static(path.join(__dirname, 'node_modules/three/build')));
const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });

// ---------- tuning (safe to edit) ----------
const CFG = {
  radius: 180,            // mine radius in metres
  cell: 4,
  speed: 5,               // player speed, m/s
  dayLength: 300,         // seconds (5-minute shifts)
  quotaPerPlayer: 96,     // 20% lower than the original $120
  maxPlayers: 8,
  minPlayers: 2,
  hub: 14,                // safe elevator area radius
  spiderMax: 4, spiderEvery: 45, spiderLungeCd: 6, spiderSpeed: 1.3,
  followerDelay: 30, mimicDelay: 75,
  mimicFar: 30,           // mimic only claims to be someone farther than this
  hearing: 35,
};
const ORES = [
  { name: 'coal', value: 5, hp: 2, min: 0 },
  { name: 'iron', value: 10, hp: 3, min: 40 },
  { name: 'gold', value: 25, hp: 4, min: 80 },
  { name: 'crystal', value: 50, hp: 5, min: 125 },
];
const SHOP = { pistol: 60, musket: 150, ammo: 20, dynamite: 10, medkit: 30, flare: 10, steelpick: 80 };
const RELOAD = { pistol: 2500, musket: 4500 }; // muzzle loaders are slow

const rooms = new Map();
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const newId = () => Math.random().toString(36).slice(2, 9);
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
// yaw 0 looks toward -z (same as the three.js camera)
const yawTo = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));

// ---------- mine ----------
const N = Math.ceil((CFG.radius * 2) / CFG.cell) + 3;
const HALF = (N * CFG.cell) / 2;
const toCell = v => Math.floor((v + HALF) / CFG.cell);
const toWorld = c => (c + 0.5) * CFG.cell - HALF;

function makeMine() {
  const g = new Uint8Array(N * N); // 1 = floor
  const inside = (x, y) => x > 0 && y > 0 && x < N - 1 && y < N - 1 && Math.hypot(toWorld(x), toWorld(y)) < CFG.radius;
  const start = (N >> 1) | 1;
  const stack = [[start, start]];
  g[start * N + start] = 1;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const next = [[2, 0], [-2, 0], [0, 2], [0, -2]].filter(([dx, dy]) => inside(x + dx, y + dy) && !g[(y + dy) * N + x + dx]);
    if (!next.length) { stack.pop(); continue; }
    const [dx, dy] = pick(next);
    g[(y + dy / 2) * N + x + dx / 2] = 1;
    g[(y + dy) * N + x + dx] = 1;
    stack.push([x + dx, y + dy]);
  }
  // loops, so there is always another way to run
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++)
    if (!g[y * N + x] && inside(x, y) && (x + y) % 2 === 1 && Math.random() < 0.18) g[y * N + x] = 1;
  const room = (cx, cy, r) => {
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (inside(x, y)) g[y * N + x] = 1;
  };
  room(N >> 1, N >> 1, 3);
  for (let i = 0; i < 28; i++) {
    const x = Math.floor(rnd(2, N - 2)), y = Math.floor(rnd(2, N - 2));
    if (inside(x, y)) room(x, y, Math.random() < 0.3 ? 2 : 1);
  }
  return g;
}

const floorAt = (R, x, z) => {
  const cx = toCell(x), cz = toCell(z);
  return cx >= 0 && cz >= 0 && cx < N && cz < N && R.grid[cz * N + cx] === 1;
};
const fits = (R, x, z, r = 0.45) => floorAt(R, x + r, z + r) && floorAt(R, x - r, z + r) && floorAt(R, x + r, z - r) && floorAt(R, x - r, z - r);
const monsterFits = (R, x, z) => fits(R, x, z) && Math.hypot(x, z) > CFG.hub;
function los(R, a, b) {
  const d = dist(a, b), n = Math.ceil(d);
  for (let i = 1; i < n; i++) if (!floorAt(R, a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n)) return false;
  return true;
}

// breadth first search from the goal; returns the next cell centre to walk to
function nextStep(R, from, to) {
  const s = toCell(from.z) * N + toCell(from.x), t = toCell(to.z) * N + toCell(to.x);
  if (s === t) return to;
  const prev = new Int32Array(N * N).fill(-1);
  const q = [t]; prev[t] = t;
  for (let h = 0; h < q.length; h++) {
    const c = q[h];
    if (c === s) { const n = prev[c]; return { x: toWorld(n % N), z: toWorld((n / N) | 0) }; }
    for (const d of [1, -1, N, -N]) {
      const n = c + d;
      if (n < 0 || n >= N * N || prev[n] !== -1 || !R.grid[n]) continue;
      if (n !== s && Math.hypot(toWorld(n % N), toWorld((n / N) | 0)) <= CFG.hub) continue;
      prev[n] = c; q.push(n);
    }
  }
  return null;
}
function moveMonster(R, m, goal, speed, dt) {
  const step = los(R, m, goal) && dist(m, goal) < 6 ? goal : nextStep(R, m, goal);
  if (!step) return;
  const d = dist(m, step);
  if (d < 0.05) return;
  const k = Math.min(1, speed * dt / d);
  const nx = m.x + (step.x - m.x) * k, nz = m.z + (step.z - m.z) * k;
  m.yaw = yawTo(m, step);
  if (Math.hypot(nx, nz) > CFG.hub) { m.x = nx; m.z = nz; m.moving = true; }
}
function farSpot(R, minD = 60, maxD = 999) {
  const alive = living(R);
  for (let i = 0; i < 500; i++) {
    const p = { x: toWorld(Math.floor(rnd(1, N - 1))), z: toWorld(Math.floor(rnd(1, N - 1))) };
    if (!monsterFits(R, p.x, p.z)) continue;
    const near = Math.min(...alive.map(a => dist(a, p)), 9999);
    if (near >= minD && near <= maxD) return p;
  }
  return { x: toWorld(N >> 1), z: toWorld(3) | 0 };
}

// ---------- messaging ----------
const send = (p, msg) => { if (p.ws.readyState === 1) p.ws.send(JSON.stringify(msg)); };
const all = (R, msg) => R.players.forEach(p => send(p, msg));
const living = R => [...R.players.values()].filter(p => p.alive);
const sfx = (R, name, at) => all(R, { t: 'sfx', name, x: at.x, z: at.z });

function lobbyState(R) {
  all(R, { t: 'lobby', code: R.code, host: R.host, players: [...R.players.values()].map(p => ({ id: p.id, name: p.name, ready: !!p.checkin })) });
}
function selfState(p) {
  send(p, { t: 'self', hp: p.hp, alive: p.alive, cash: p.cash, bag: p.bag, inv: p.inv });
}

// ---------- round ----------
function startDay(R) {
  R.grid = makeMine();
  R.state = 'play';
  R.time = 0; R.sold = 0;
  R.quota = Math.round(CFG.quotaPerPlayer * R.players.size * (1 + 0.35 * (R.day - 1)));
  R.ores = []; R.bombs = []; R.spiders = []; R.spiderCount = 0;
  R.follower = null; R.followerAt = CFG.followerDelay;
  R.mimic = null; R.mimicAt = CFG.mimicDelay;
  const spots = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (R.grid[y * N + x]) {
    const wall = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => !R.grid[(y + dy) * N + x + dx]);
    const d = Math.hypot(toWorld(x), toWorld(y));
    if (wall.length && d > CFG.hub + 4) spots.push({ x, y, wall, d });
  }
  spots.sort(() => Math.random() - 0.5);
  for (const s of spots.slice(0, 380)) {
    const [dx, dy] = pick(s.wall);
    const type = pick(ORES.map((o, i) => i).filter(i => s.d >= ORES[i].min));
    R.ores.push({ id: R.ores.length, x: toWorld(s.x) + dx * 1.6, z: toWorld(s.y) + dy * 1.6, type, hp: ORES[type].hp });
  }
  let i = 0;
  for (const p of R.players.values()) {
    const a = (i++ / R.players.size) * Math.PI * 2;
    Object.assign(p, { x: Math.cos(a) * 3, z: Math.sin(a) * 3, yaw: 0, hp: 100, alive: true, bag: [], cool: 0 });
    p.inv.dynamite = Math.max(p.inv.dynamite, 5);
    p.inv.flare = Math.max(p.inv.flare, 2);
  }
  all(R, {
    t: 'start', day: R.day, quota: R.quota, n: N, cell: CFG.cell, speed: CFG.speed, hubR: CFG.hub,
    grid: Array.from(R.grid).join(''), ores: R.ores, shop: SHOP, dayLength: CFG.dayLength,
  });
  R.players.forEach(p => { send(p, { t: 'pos', x: p.x, z: p.z }); selfState(p); });
  spawnSpider(R);
}
function endDay(R, reason) {
  if (R.state !== 'play') return;
  const won = R.sold >= R.quota;
  R.state = 'lobby';
  all(R, { t: 'end', won, reason, sold: R.sold, quota: R.quota, day: R.day });
  if (won) R.day++;
  else {
    R.day = 1;
    R.players.forEach(p => { p.cash = 0; p.inv = freshInv(); });
  }
  lobbyState(R);
}
const freshInv = () => ({ pistol: 0, musket: 0, ammo: 0, dynamite: 5, medkit: 0, flare: 2, steelpick: 0 });

function hurt(R, p, dmg, cause) {
  if (!p.alive) return;
  p.hp = Math.max(0, p.hp - dmg);
  if (p.hp === 0) {
    p.alive = false; p.bag = [];
    send(p, { t: 'died', cause });
    sfx(R, 'die', p);
  } else send(p, { t: 'hit' });
  selfState(p);
}
function spawnSpider(R) {
  if (R.spiderCount >= CFG.spiderMax) return;
  R.spiderCount++;
  R.spiders.push({ id: 's' + R.spiderCount, ...farSpot(R), yaw: 0, hp: 60, cd: 0, lunge: 0, wander: null });
}
function damageMonster(R, m, dmg) {
  m.hp -= dmg;
  if (m.hp > 0) return;
  sfx(R, 'kill', m);
  if (m === R.follower) { R.follower = null; R.followerAt = R.time + 45; }
  else if (m === R.mimic) { R.mimic = null; R.mimicAt = R.time + 60; }
  else R.spiders = R.spiders.filter(s => s !== m);
}
const monsters = R => [...R.spiders, R.follower, R.mimic].filter(Boolean);
// A disguised mimic is not a valid combat target until its reveal animation/state begins.
const attackableMonsters = R => [...R.spiders, R.follower, R.mimic?.revealed ? R.mimic : null].filter(Boolean);

// ---------- monsters ----------
function tickSpider(R, s, dt) {
  s.moving = false;
  s.cd = Math.max(0, s.cd - dt);
  if (s.lunge > 0) {
    s.lunge -= dt;
    const nx = s.x + s.vx * dt, nz = s.z + s.vz * dt;
    if (monsterFits(R, nx, nz)) { s.x = nx; s.z = nz; } else s.lunge = 0;
    s.moving = true;
    for (const p of living(R)) if (!s.bit && dist(p, s) < 1.4) { s.bit = true; hurt(R, p, 40, 'spider'); }
    return;
  }
  const prey = living(R).filter(p => Math.hypot(p.x, p.z) > CFG.hub).sort((a, b) => dist(a, s) - dist(b, s))[0];
  if (prey && dist(prey, s) < 35) {
    const d = dist(prey, s);
    if (d < 9 && s.cd === 0 && los(R, s, prey)) {
      const v = CFG.speed * 3;
      Object.assign(s, { lunge: 0.6, cd: CFG.spiderLungeCd, bit: false, vx: (prey.x - s.x) / d * v, vz: (prey.z - s.z) / d * v, yaw: yawTo(s, prey) });
      sfx(R, 'lunge', s);
    } else if (d > 2.2) moveMonster(R, s, prey, CFG.speed * CFG.spiderSpeed, dt);
  } else {
    if (!s.wander || dist(s, s.wander) < 3) s.wander = farSpot(R, 0);
    moveMonster(R, s, s.wander, CFG.speed * CFG.spiderSpeed, dt);
  }
}

function tickFollower(R, dt) {
  const f = R.follower;
  if (!f) {
    if (R.time < R.followerAt) return;
    const out = living(R).filter(p => Math.hypot(p.x, p.z) > CFG.hub + 4);
    if (!out.length) return;
    const target = pick(out);
    R.follower = { id: 'f', ...farSpot(R, 14, 45), yaw: 0, hp: 150, target: target.id, state: 'stalk', seen: 0, still: 0, t: 0, last: { x: target.x, z: target.z } };
    return;
  }
  f.moving = false; f.t += dt;
  const p = R.players.get(f.target);
  const vanish = wait => { R.follower = null; R.followerAt = R.time + wait; };
  if (!p || !p.alive || Math.hypot(p.x, p.z) <= CFG.hub || (f.state === 'stalk' && f.t > 80)) return vanish(8);
  const d = dist(f, p);
  if (f.state === 'chase') {
    moveMonster(R, f, p, CFG.speed * 1.1, dt);
    f.chase -= dt;
    if (dist(f, p) < 1.5) { hurt(R, p, 45, 'follower'); vanish(20); }
    else if (f.chase <= 0) vanish(20);
    return;
  }
  const lookingAt = d < 18 && Math.abs(angDiff(yawTo(p, f), p.yaw)) < 0.7 && los(R, p, f);
  f.seen = lookingAt ? f.seen + dt : 0;
  if (f.seen > 0.12) {
    f.state = 'chase'; f.chase = 7;
    sfx(R, 'screech', f);
    return;
  }
  f.still = dist(p, f.last) < 0.05 ? f.still + dt : 0;
  f.last = { x: p.x, z: p.z };
  if (d > 9 || !los(R, p, f)) { moveMonster(R, f, p, CFG.speed * 0.8, dt); return; }
  // circle round to stay at the player's back, but only so fast: a quick turn catches him
  const behind = p.yaw; // world angle measured like yaw: (sin, cos) points backwards
  const cur = Math.atan2(f.x - p.x, f.z - p.z);
  const a = cur + Math.max(-2.4 * dt, Math.min(2.4 * dt, angDiff(behind, cur)));
  let r = f.still > 6 ? d - CFG.speed * 0.5 * dt : d + Math.max(-CFG.speed * 0.8 * dt, Math.min(CFG.speed * 0.8 * dt, 4.5 - d));
  while (r > 1.2 && !(monsterFits(R, p.x + Math.sin(a) * r, p.z + Math.cos(a) * r))) r -= 0.4;
  const nx = p.x + Math.sin(a) * r, nz = p.z + Math.cos(a) * r;
  if (monsterFits(R, nx, nz)) {
    f.moving = Math.hypot(nx - f.x, nz - f.z) > 0.02;
    f.x = nx; f.z = nz; f.yaw = yawTo(f, p);
  }
  if (f.still > 6 && dist(f, p) < 1.6) { hurt(R, p, 30, 'follower'); sfx(R, 'screech', f); vanish(20); }
}

function tickMimic(R, dt) {
  const m = R.mimic;
  if (!m) {
    if (R.time < R.mimicAt || living(R).length < 2) return;
    R.mimic = { id: newId(), ...farSpot(R, 30, 60), yaw: 0, hp: 80,
      victim: null, as: null, near: 0, talk: rnd(3, 6), claimed: false,
      followSide: Math.random() < 0.5 ? -1 : 1 };
    return;
  }

  m.moving = false;
  const alive = living(R);
  let v = R.players.get(m.victim), as = R.players.get(m.as);

  // Pick a player to quietly accompany and a different, distant player to imitate.
  if (!v || !v.alive || !as || !as.alive || v.id === as.id) {
    m.victim = m.as = null;
    const pairs = [];
    for (const a of alive) for (const b of alive) {
      if (a !== b && dist(a, b) > CFG.mimicFar && Math.hypot(a.x, a.z) > CFG.hub)
        pairs.push([a, b]);
    }
    if (pairs.length) {
      [v, as] = pick(pairs);
      m.victim = v.id;
      m.as = as.id;
      m.followSide = Math.random() < 0.5 ? -1 : 1;
    } else {
      if (!m.wander || dist(m, m.wander) < 2.5) m.wander = farSpot(R, 0);
      moveMonster(R, m, m.wander, CFG.speed * 0.45, dt);
      return;
    }
  }

  // Walk alongside the chosen player like an ordinary teammate; never sprint directly at them.
  const side = m.followSide || 1;
  const desired = {
    x: v.x + Math.cos(v.yaw) * 2.2 + Math.sin(v.yaw) * side * 1.35,
    z: v.z - Math.sin(v.yaw) * 2.2 + Math.cos(v.yaw) * side * 1.35
  };
  const gap = dist(m, desired);
  if (gap > 1.15) moveMonster(R, m, desired, CFG.speed * 0.62, dt);
  else {
    m.moving = false;
    m.yaw = yawTo(m, v);
  }

  // The mimic borrows snippets from a different player. Voice is spatially relayed
  // from the mimic, so the distant original speaker cannot be heard from here.
  m.talk -= dt;
  if (m.talk <= 0 && !m.speaking) {
    speakAsMimic(R, m, as);
    m.talk = rnd(7, 13);
  }

  // Keep the disguise intact while it behaves like a companion. It only reveals
  // after it has accompanied the player for a while and then gets unusually close.
  const separation = dist(m, v);
  if (separation < 3.2) m.near += dt;
  else m.near = Math.max(0, m.near - dt * 0.5);
  if (m.near > 18 && separation < 2.2 && !m.revealed) {
    m.revealed = true;
    sfx(R, 'screech', m);
  }
}
// replay things the real player actually said, through the same voice channel
function speakAsMimic(R, m, as) {
  let clip = null;
  if (!m.claimed && as.checkin) { clip = as.checkin; m.claimed = true; }
  else if (as.clips.length) clip = pick(as.clips);
  else clip = as.checkin;
  if (!clip) return;
  m.speaking = { frames: clip.frames, i: 0, next: Date.now() };
  if (clip.text) for (const p of living(R)) if (dist(p, m) < CFG.hearing) send(p, { t: 'caption', from: m.id, text: clip.text });
}
function pumpMimicVoice(R) {
  const m = R.mimic;
  if (!m || !m.speaking) return;
  const s = m.speaking;
  while (s.i < s.frames.length && s.next <= Date.now()) {
    relayVoice(R, m.id, m, s.frames[s.i++]);
    s.next += 40;
  }
  if (s.i >= s.frames.length) m.speaking = null;
}

// ---------- voice ----------
function relayVoice(R, speakerId, at, frame) {
  const head = Buffer.alloc(8);
  head.write(speakerId.padEnd(8).slice(0, 8), 'ascii');
  const packet = Buffer.concat([head, frame]);
  for (const p of R.players.values()) {
    if (p.id === speakerId) continue;
    if (R.state === 'play' && (!p.alive || dist(p, at) > CFG.hearing)) continue;
    if (p.ws.readyState === 1 && p.ws.bufferedAmount < 200000) p.ws.send(packet);
  }
}
function onVoice(R, p, frame) {
  if (frame.length !== 1280) return; // 40 ms of 16 kHz mono
  if (p.recording) { if (p.recording.length < 125) p.recording.push(Buffer.from(frame)); }
  if (R.state === 'play' && !p.alive) return;
  relayVoice(R, p.id, p, frame);
  if (R.state !== 'play') return;
  const now = Date.now();
  if (p.seg && now - p.seg.last > 500) closeSegment(p);
  if (!p.seg) p.seg = { frames: [], last: now, text: '' };
  p.seg.frames.push(Buffer.from(frame)); p.seg.last = now;
  if (p.seg.frames.length >= 150) closeSegment(p);
}
function closeSegment(p) {
  const s = p.seg; p.seg = null;
  if (!s || s.frames.length < 15) return;
  p.clips.push(s);
  if (p.clips.length > 12) p.clips.shift();
}

// ---------- player actions ----------
function inFront(R, p, range, cone) {
  // Friendly fire is disabled: miners are never targets. Only revealed monsters can be hit.
  const targets = attackableMonsters(R);
  return targets
    .filter(o => dist(p, o) < range && Math.abs(angDiff(yawTo(p, o), p.yaw)) < Math.max(cone, Math.atan2(0.7, dist(p, o))) && los(R, p, o))
    .sort((a, b) => dist(p, a) - dist(p, b))[0];
}
function damage(R, o, dmg, cause) {
  if (o.ws) hurt(R, o, dmg, cause); else damageMonster(R, o, dmg);
}
function action(R, p, m) {
  if (R.state !== 'play' || !p.alive) return;
  const now = Date.now();
  if (m.a === 'swing' && now > p.cool) {
    p.cool = now + 450;
    sfx(R, 'swing', p);
    const o = inFront(R, p, 2.6, 0.5);
    if (o) return damage(R, o, p.inv.steelpick ? 30 : 15, 'a pickaxe');
    const ore = R.ores.filter(o => o.hp > 0 && dist(p, o) < 2.8 && Math.abs(angDiff(yawTo(p, o), p.yaw)) < 0.8)[0];
    if (ore) {
      if (p.bag.length >= 20) return send(p, { t: 'note', text: 'Bag full. Sell at the hoist.' });
      ore.hp -= p.inv.steelpick ? 2 : 1;
      sfx(R, 'clink', ore);
      if (ore.hp <= 0) { p.bag.push(ore.type); all(R, { t: 'oreGone', id: ore.id }); selfState(p); }
    }
  } else if (m.a === 'shoot' && now > p.cool) {
    const gun = m.gun === 'musket' ? 'musket' : 'pistol';
    if (!p.inv[gun]) return send(p, { t: 'note', text: `You have no ${gun === 'musket' ? 'musket' : 'flintlock pistol'}. The company store sells them.` });
    if (p.inv.ammo <= 0) return send(p, { t: 'note', text: 'Out of powder and ball.' });
    p.inv.ammo--; p.cool = now + RELOAD[gun];
    sfx(R, gun, p);
    send(p, { t: 'fired', gun, ms: RELOAD[gun] });
    const o = gun === 'musket' ? inFront(R, p, 40, 0.06) : inFront(R, p, 18, 0.08);
    if (o) damage(R, o, gun === 'musket' ? 100 : 45, 'a gunshot');
    selfState(p);
  } else if (m.a === 'dynamite' && p.inv.dynamite > 0) {
    p.inv.dynamite--;
    let x = p.x, z = p.z;
    for (let i = 0; i < 12; i++) {
      const nx = x - Math.sin(p.yaw) * 0.5, nz = z - Math.cos(p.yaw) * 0.5;
      if (!floorAt(R, nx, nz)) break;
      x = nx; z = nz;
    }
    R.bombs.push({ x, z, fuse: 3, by: p.id });
    sfx(R, 'fuse', p); selfState(p);
  } else if (m.a === 'flare' && p.inv.flare > 0) {
    p.inv.flare--; all(R, { t: 'flare', x: p.x, z: p.z }); selfState(p);
  } else if (m.a === 'medkit' && p.inv.medkit > 0 && p.hp < 100) {
    p.inv.medkit--; p.hp = Math.min(100, p.hp + 60); selfState(p);
  } else if (Math.hypot(p.x, p.z) <= CFG.hub) {
    if (m.a === 'sell') {
      const total = p.bag.reduce((s, t) => s + ORES[t].value, 0);
      if (!total) return send(p, { t: 'note', text: 'Nothing to sell.' });
      p.bag = []; p.cash += total;
      sfx(R, 'cash', p); selfState(p);
      send(p, { t: 'note', text: `Sold $${total}. Your personal cash is now $${p.cash}. Deposit cash at the hoist to contribute to the shared quota.` });
    } else if (m.a === 'deposit') {
      const amount = Math.min(p.cash, Math.max(0, Math.floor(Number(m.amount) || p.cash)));
      if (!amount) return send(p, { t: 'note', text: 'You have no cash to deposit.' });
      p.cash -= amount; R.sold += amount;
      sfx(R, 'cash', p); selfState(p);
      all(R, { t: 'quotaProgress', sold: R.sold, quota: R.quota });
      all(R, { t: 'note', text: `${p.name} deposited $${amount}. Shared quota: $${R.sold} / $${R.quota}.` });
      if (R.sold >= R.quota) endDay(R, 'The crew rode the hoist up.');
    } else if (m.a === 'buy' && Object.hasOwn(SHOP, m.item)) {
      if (p.cash < SHOP[m.item]) return send(p, { t: 'note', text: 'Not enough cash.' });
      if (['pistol', 'musket', 'steelpick'].includes(m.item) && p.inv[m.item]) return send(p, { t: 'note', text: 'You already own that.' });
      p.cash -= SHOP[m.item];
      p.inv[m.item] += m.item === 'ammo' ? 8 : 1;
      if (m.item === 'pistol' || m.item === 'musket') p.inv.ammo += 6;
      sfx(R, 'cash', p); selfState(p);
    } else if (m.a === 'leave') {
      if (R.sold >= R.quota) endDay(R, 'The crew rode the hoist up.');
      else send(p, { t: 'note', text: 'The hoist stays down until the quota is met.' });
    }
  }
}

// ---------- loop ----------
function tick(R, dt) {
  R.time += dt;
  if (R.spiderCount < CFG.spiderMax && R.time >= R.spiderCount * CFG.spiderEvery) spawnSpider(R);
  for (const s of R.spiders) tickSpider(R, s, dt);
  tickFollower(R, dt);
  tickMimic(R, dt);
  for (const b of R.bombs) {
    b.fuse -= dt;
    if (b.fuse > 0) continue;
    sfx(R, 'boom', b);
    // Powder blasts damage monsters and ore, never other players (no friendly fire).
    for (const m of attackableMonsters(R)) if (dist(m, b) < 7) damageMonster(R, m, 100);
    const owner = R.players.get(b.by);
    for (const o of R.ores) if (o.hp > 0 && dist(o, b) < 6) {
      o.hp = 0; all(R, { t: 'oreGone', id: o.id });
      if (owner && owner.alive && owner.bag.length < 20) owner.bag.push(o.type);
    }
    if (owner) selfState(owner);
  }
  R.bombs = R.bombs.filter(b => b.fuse > 0);

  const r2 = v => Math.round(v * 100) / 100;
  const ent = (e, k) => ({ id: e.id, k, x: r2(e.x), z: r2(e.z), yaw: r2(e.yaw), m: !!e.moving });
  // the mimic is sent as an ordinary miner so it cannot be spotted in network data
  const miners = living(R).map(p => ent(p, 'miner'));
  if (R.mimic) miners.splice(Math.floor(Math.random() * (miners.length + 1)), 0, ent(R.mimic, R.mimic.revealed ? 'mimic' : 'miner'));
  const ents = [...miners, ...R.spiders.map(s => ent(s, 'spider'))];
  if (R.follower) ents.push(ent(R.follower, 'follower'));
  all(R, { t: 'state', ents, left: Math.max(0, Math.round(CFG.dayLength - R.time)), sold: R.sold, quota: R.quota, bombs: R.bombs.map(b => ({ x: b.x, z: b.z })) });

  if (!living(R).length) endDay(R, 'Nobody made it back up.');
  else if (R.time >= CFG.dayLength) endDay(R, 'The shift is over.');
}
let last = Date.now();
setInterval(() => {
  const now = Date.now(), dt = Math.min(0.2, (now - last) / 1000); last = now;
  for (const R of rooms.values()) if (R.state === 'play') tick(R, dt);
}, 50);
setInterval(() => rooms.forEach(pumpMimicVoice), 20);

// ---------- connections ----------
wss.on('connection', ws => {
  let R = null, p = null;
  ws.on('message', (data, binary) => {
    if (binary) { if (R) onVoice(R, p, data); return; }
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if ((m.t === 'create' || m.t === 'join') && !R) {
      const name = String(m.name || '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 14) || 'Miner';
      let room;
      if (m.t === 'create') {
        const code = Array.from({ length: 4 }, () => pick('ABCDEFGHJKLMNPQRSTUVWXYZ')).join('');
        room = { code, players: new Map(), state: 'lobby', day: 1 };
        rooms.set(code, room);
      } else room = rooms.get(String(m.code || '').toUpperCase());
      const fail = text => send({ ws }, { t: 'error', text });
      if (!room) return fail('No lobby with that code.');
      if (room.state !== 'lobby') return fail('That crew is already underground.');
      if (room.players.size >= CFG.maxPlayers) return fail('That lobby is full.');
      R = room;
      p = { id: newId(), ws, name, cash: 0, inv: freshInv(), clips: [], checkin: null, x: 0, z: 0, yaw: 0, at: Date.now() };
      R.players.set(p.id, p);
      R.host ||= p.id;
      send(p, { t: 'joined', id: p.id });
      lobbyState(R);
    } else if (!R) return;
    else if (m.t === 'start') {
      if (p.id !== R.host || R.state !== 'lobby') return;
      if (R.players.size < CFG.minPlayers) return send(p, { t: 'error', text: 'Deep Shift needs at least 2 players.' });
      if ([...R.players.values()].some(o => !o.checkin)) return send(p, { t: 'error', text: 'Everyone needs to finish the mic check first.' });
      startDay(R);
    } else if (m.t === 'checkStart') p.recording = [];
    else if (m.t === 'checkEnd') {
      const frames = p.recording || []; p.recording = null;
      if (frames.length < 10) return send(p, { t: 'error', text: 'We did not hear you. Check your mic and try again.' });
      p.checkin = { frames, text: String(m.text || '').slice(0, 120) };
      send(p, { t: 'checked' }); lobbyState(R);
    } else if (m.t === 'move' && R.state === 'play' && p.alive) {
      const { x, z, yaw } = m;
      if (![x, z, yaw].every(Number.isFinite)) return;
      const now = Date.now(), dt = Math.min(0.5, (now - p.at) / 1000); p.at = now;
      p.yaw = yaw;
      if (Math.hypot(x - p.x, z - p.z) <= CFG.speed * dt * 1.6 + 0.5 && fits(R, x, z, 0.35)) { p.x = x; p.z = z; }
      else send(p, { t: 'pos', x: p.x, z: p.z });
    } else if (m.t === 'act') action(R, p, m);
    else if (m.t === 'caption') {
      const text = String(m.text || '').slice(0, 120);
      if (p.seg) p.seg.text = text;
      else if (p.clips.length) p.clips[p.clips.length - 1].text = text;
      for (const o of R.players.values())
        if (o !== p && (R.state !== 'play' || (p.alive && o.alive && dist(o, p) < CFG.hearing))) send(o, { t: 'caption', from: p.id, text });
    }
  });
  ws.on('close', () => {
    if (!R) return;
    R.players.delete(p.id);
    if (!R.players.size) return rooms.delete(R.code);
    if (R.host === p.id) R.host = R.players.keys().next().value;
    if (R.state === 'play' && R.players.size < CFG.minPlayers) endDay(R, 'Your crew left.');
    else lobbyState(R);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Deep Shift is running. Open ${url} and keep this window open while you play.`);
  if (process.argv.includes('--open')) {
    const cmd = process.platform === 'win32' ? `start "" ${url}` : process.platform === 'darwin' ? `open ${url}` : `xdg-open ${url}`;
    require('child_process').exec(cmd);
  }
});
server.on('error', e => console.log(e.code === 'EADDRINUSE' ? `The game is already running. Open http://localhost:${PORT}` : e.message));
