// The 1850s mine: rough rock, timber supports, rails, cobwebs, bones and lanterns
import * as THREE from 'three';

function canvas(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size); return c;
}
function texture(c, color = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const speckle = (x, size, n, shade, rMax) => {
  for (let i = 0; i < n; i++) {
    x.fillStyle = shade();
    const px = Math.random() * size, py = Math.random() * size, rx = 1 + Math.random() * rMax, ry = 1 + Math.random() * rMax * 0.6, a = Math.random() * 3;
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) { x.beginPath(); x.ellipse(px + ox, py + oy, rx, ry, a, 0, 7); x.fill(); }
  }
};
export function rockMaps(r, g, b) {
  const paint = color => canvas(512, (x, s) => {
    x.fillStyle = color ? `rgb(${r},${g},${b})` : '#777'; x.fillRect(0, 0, s, s);
    const tone = () => { const k = 0.45 + Math.random(); return color ? `rgba(${r * k | 0},${g * k | 0},${b * k | 0},.6)` : `rgba(${k * 160 | 0},${k * 160 | 0},${k * 160 | 0},.5)`; };
    speckle(x, s, 500, tone, 22); speckle(x, s, 2500, tone, 5);
    x.strokeStyle = color ? 'rgba(8,5,4,.6)' : '#111';
    for (let i = 0; i < 26; i++) { let px = Math.random() * s, py = Math.random() * s; x.lineWidth = 1 + Math.random() * 2; x.beginPath(); x.moveTo(px, py);
      for (let j = 0; j < 6; j++) x.lineTo(px += Math.random() * 50 - 25, py += Math.random() * 30 - 8); x.stroke(); }
  });
  return { map: texture(paint(true)), bumpMap: texture(paint(false), false) };
}
export function woodTexture() {
  return texture(canvas(256, (x, s) => {
    x.fillStyle = '#5a3d24'; x.fillRect(0, 0, s, s);
    for (let i = 0; i < 420; i++) { x.strokeStyle = `rgba(${Math.random() < 0.5 ? '20,10,4' : '130,95,60'},.45)`; x.lineWidth = Math.random() * 3; const px = Math.random() * s;
      x.beginPath(); x.moveTo(px, 0); x.bezierCurveTo(px + 6, s * 0.3, px - 6, s * 0.6, px + 2, s); x.stroke(); }
    speckle(x, s, 8, () => 'rgba(15,8,3,.8)', 7);
  }));
}
function cobwebTexture() {
  return texture(canvas(256, x => {
    x.strokeStyle = 'rgba(210,210,210,.55)'; x.lineWidth = 1;
    const spokes = Array.from({ length: 9 }, (_, i) => i / 8 * Math.PI / 2);
    for (const a of spokes) { x.beginPath(); x.moveTo(0, 0); x.lineTo(Math.cos(a) * 250, Math.sin(a) * 250); x.stroke(); }
    for (let r = 25; r < 240; r += 18 + Math.random() * 14) { x.beginPath(); spokes.forEach((a, i) => { const k = r * (0.9 + Math.random() * 0.2); x[i ? 'quadraticCurveTo' : 'moveTo'](...(i ? [Math.cos(a - 0.1) * k * 0.85, Math.sin(a - 0.1) * k * 0.85] : []), Math.cos(a) * k, Math.sin(a) * k); }); x.stroke(); }
  }));
}

// a lumpy wall block. The noise repeats every 4 m so neighbouring blocks join up
function rockBlock(cell) {
  const geo = new THREE.BoxGeometry(cell, 4.4, cell, 6, 6, 6).toNonIndexed();
  const p = geo.attributes.position, k = Math.PI * 2 / cell;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(k * x + y * 2.3) * Math.sin(k * z - y * 1.7) * 0.22 + Math.sin(2 * k * x - y * 3.1 + 1) * 0.12 + Math.cos(2 * k * z + y * 4.2) * 0.12 + Math.sin(y * 5 + k * (x + z)) * 0.07;
    const len = Math.hypot(x, z) || 1;
    p.setXYZ(i, x + x / len * n, y, z + z / len * n);
  }
  geo.computeVertexNormals();
  return geo;
}

export function buildWorld(scene, grid, n, cell) {
  const half = n * cell / 2;
  const floor = (x, y) => x >= 0 && y >= 0 && x < n && y < n && grid[y * n + x] === '1';
  const at = c => (c + 0.5) * cell - half;
  // same pseudo random decoration on every player's screen
  const rand = (x, y, s) => { const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
  const chunks = new Map();
  const bucket = (x, y) => {
    const key = (x >> 3) + ',' + (y >> 3);
    if (!chunks.has(key)) chunks.set(key, { cx: at((x >> 3) * 8 + 3.5), cz: at((y >> 3) * 8 + 3.5), lists: {} });
    return chunks.get(key);
  };
  const add = (x, y, kind, pos, rot = [0, 0, 0], scale = [1, 1, 1]) => (bucket(x, y).lists[kind] ||= []).push({ pos, rot, scale });
  const lanterns = [];

  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const wx = at(x), wz = at(y);
    if (!floor(x, y)) {
      if (floor(x + 1, y) || floor(x - 1, y) || floor(x, y + 1) || floor(x, y - 1)) add(x, y, 'rock', [wx, 2.1, wz]);
      continue;
    }
    const ew = floor(x - 1, y) && floor(x + 1, y) && !floor(x, y - 1) && !floor(x, y + 1);
    const ns = floor(x, y - 1) && floor(x, y + 1) && !floor(x - 1, y) && !floor(x + 1, y);
    if ((ew || ns) && (x + y) % 2 === 0) { // timber frame across the tunnel
      const turn = ew ? Math.PI / 2 : 0;
      for (const side of [-1.55, 1.55]) add(x, y, 'post', [wx + (ns ? side : 0), 1.8, wz + (ew ? side : 0)], [0, turn, side * (rand(x, y, 1) - 0.5) * 0.05]);
      add(x, y, 'beam', [wx, 3.7, wz], [0, turn, (rand(x, y, 2) - 0.5) * 0.09]);
      if (rand(x, y, 3) < 0.16) { const pos = [wx + (ns ? 1.3 : 0), 2.5, wz + (ew ? 1.3 : 0)]; add(x, y, 'cage', pos); add(x, y, 'flame', pos); lanterns.push({ x: pos[0], z: pos[2] }); }
    }
    if (ew || ns) { // cart rails
      const turn = ew ? Math.PI / 2 : 0;
      for (const side of [-0.45, 0.45]) add(x, y, 'rail', [wx + (ns ? side : 0), 0.09, wz + (ew ? side : 0)], [0, turn, 0]);
      for (const o of [-1.5, -0.5, 0.5, 1.5]) add(x, y, 'tie', [wx + (ew ? o : 0), 0.03, wz + (ns ? o : 0)], [0, turn + (rand(x, y, o) - 0.5) * 0.2, 0]);
    }
    for (let i = 0; i < 3; i++) if (rand(x, y, 10 + i) < 0.55)
      add(x, y, 'spike', [wx + (rand(x, y, 20 + i) - 0.5) * 3.4, 4.2, wz + (rand(x, y, 30 + i) - 0.5) * 3.4], [Math.PI, 0, 0], [1, 0.4 + rand(x, y, 40 + i) * 1.5, 1]);
    for (let i = 0; i < 4; i++) if (rand(x, y, 50 + i) < 0.5) { const s = 0.4 + rand(x, y, 60 + i);
      add(x, y, 'rubble', [wx + (rand(x, y, 70 + i) - 0.5) * 3.4, 0.05, wz + (rand(x, y, 80 + i) - 0.5) * 3.4], [i, i * 2, 0], [s, s * 0.6, s]); }
    for (const [dx, dz, turn] of [[-1, -1, 0], [1, -1, -Math.PI / 2], [1, 1, Math.PI], [-1, 1, Math.PI / 2]])
      if (!floor(x + dx, y) && !floor(x, y + dz) && rand(x, y, dx * 3 + dz) < 0.3)
        add(x, y, 'web', [wx + dx * 1.25, 2.9, wz + dz * 1.25], [0, dx * dz > 0 ? -Math.PI / 4 : Math.PI / 4, -Math.PI / 2 * (dx > 0 ? 0 : 1)]);
    if (rand(x, y, 90) < 0.035) {
      const bx = wx + (rand(x, y, 91) - 0.5) * 2.4, bz = wz + (rand(x, y, 92) - 0.5) * 2.4;
      add(x, y, 'skull', [bx, 0.14, bz], [-0.3, rand(x, y, 93) * 6, 0.3]);
      for (let i = 0; i < 6; i++) add(x, y, 'bone', [bx + (rand(x, y, 94 + i) - 0.5) * 1.2, 0.05, bz + (rand(x, y, 100 + i) - 0.5) * 1.2], [Math.PI / 2, 0, rand(x, y, 106 + i) * 6]);
    }
  }

  const rock = rockMaps(92, 74, 60), wood = woodTexture();
  const phong = o => new THREE.MeshPhongMaterial({ shininess: 6, specular: 0x14100c, ...o });
  const timber = phong({ map: wood }), iron = new THREE.MeshPhongMaterial({ color: 0x4a3a30, shininess: 40 }), bone = phong({ color: 0xb8ad90 });
  const stone = phong({ ...rock, bumpScale: 3, flatShading: true });
  const kinds = {
    rock: [rockBlock(cell), stone, true], post: [new THREE.BoxGeometry(0.28, 3.6, 0.28), timber, true],
    beam: [new THREE.BoxGeometry(3.6, 0.32, 0.34), timber, true], rail: [new THREE.BoxGeometry(0.07, 0.09, 4), iron],
    tie: [new THREE.BoxGeometry(1.4, 0.06, 0.22), timber], spike: [new THREE.ConeGeometry(0.16, 0.8, 5).translate(0, 0.4, 0), stone],
    rubble: [new THREE.DodecahedronGeometry(0.22, 0), stone],
    web: [new THREE.PlaneGeometry(1.8, 1.8), new THREE.MeshLambertMaterial({ map: cobwebTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, emissive: 0x151515 })],
    skull: [new THREE.SphereGeometry(0.15, 8, 6).scale(1, 0.85, 1.2), bone], bone: [new THREE.CylinderGeometry(0.03, 0.03, 0.55, 5), bone],
    cage: [new THREE.CylinderGeometry(0.13, 0.16, 0.34, 6, 1, true), new THREE.MeshBasicMaterial({ color: 0x1a120a, wireframe: true })],
    flame: [new THREE.SphereGeometry(0.06, 8, 6).scale(1, 1.6, 1), new THREE.MeshBasicMaterial({ color: 0xffa640 })],
  };
  const tmp = new THREE.Object3D();
  const groups = [...chunks.values()].map(chunk => {
    const group = new THREE.Group(); group.userData = { x: chunk.cx, z: chunk.cz };
    for (const [kind, list] of Object.entries(chunk.lists)) {
      const [geo, material, shadow] = kinds[kind];
      const mesh = new THREE.InstancedMesh(geo, material, list.length);
      list.forEach((it, i) => { tmp.position.set(...it.pos); tmp.rotation.set(...it.rot); tmp.scale.set(...it.scale); tmp.updateMatrix(); mesh.setMatrixAt(i, tmp.matrix); });
      mesh.castShadow = !!shadow; mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
    scene.add(group); return group;
  });

  for (const [h, rot, tint] of [[0, -Math.PI / 2, [70, 56, 44]], [4.25, Math.PI / 2, [52, 42, 35]]]) {
    const maps = rockMaps(...tint);
    for (const t of Object.values(maps)) t.repeat.set(n, n);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(n * cell, n * cell), phong({ ...maps, bumpScale: 3, shininess: h ? 6 : 14 }));
    plane.rotation.x = rot; plane.position.y = h; plane.receiveShadow = true; scene.add(plane);
  }

  // drifting dust in the lantern light
  const pts = new Float32Array(600 * 3);
  for (let i = 0; i < pts.length; i += 3) pts.set([Math.random() * 16 - 8, Math.random() * 4, Math.random() * 16 - 8], i);
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xcbb694, size: 0.018, transparent: true, opacity: 0.5 }));
  dust.frustumCulled = false; scene.add(dust);

  return { groups, lanterns, dust, wood };
}
