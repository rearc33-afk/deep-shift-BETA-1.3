// First-person hands: lantern on the left, pickaxe / flintlock pistol / musket on the right
import * as THREE from 'three';
import { woodTexture } from './world.js';

export function makeViewModel() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
  const wood = new THREE.MeshPhongMaterial({ map: woodTexture(), shininess: 25 });
  const iron = new THREE.MeshPhongMaterial({ color: 0x55565a, specular: 0x999999, shininess: 45 });
  const brass = new THREE.MeshPhongMaterial({ color: 0xa67c36, specular: 0xffe0a0, shininess: 60 });
  const skin = new THREE.MeshPhongMaterial({ color: 0xa97a5c, shininess: 8 });
  const linen = new THREE.MeshPhongMaterial({ color: 0x8b7d66, shininess: 2 });
  const add = (g, geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const tube = (r, len, seg = 10) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2); // runs along z

  // a fist with fingers, plus a linen sleeve running back to the shoulder
  function hand(parent, x, y, z, side) {
    const h = new THREE.Group(); h.position.set(x, y, z); parent.add(h);
    add(h, box(0.075, 0.09, 0.09), skin, 0, 0, 0);
    for (let i = 0; i < 4; i++) add(h, new THREE.CapsuleGeometry(0.012, 0.055, 3, 6), skin, -side * 0.035, 0.032 - i * 0.022, -0.035, 0, 0, Math.PI / 2);
    add(h, new THREE.CapsuleGeometry(0.014, 0.05, 3, 6), skin, -side * 0.02, 0.055, -0.01, 1.1);
    add(h, new THREE.CylinderGeometry(0.042, 0.07, 0.4, 8), linen, side * 0.06, -0.12, 0.18, -1.0, 0, side * 0.3);
    return h;
  }

  const left = new THREE.Group(); left.position.set(-0.36, -0.03, -0.66); scene.add(left);
  hand(left, 0, 0.05, 0, -1);
  add(left, new THREE.TorusGeometry(0.05, 0.006, 6, 16), iron, 0, -0.01, 0);
  add(left, new THREE.ConeGeometry(0.085, 0.06, 8), iron, 0, -0.08, 0);
  add(left, new THREE.CylinderGeometry(0.06, 0.06, 0.14, 8), new THREE.MeshBasicMaterial({ color: 0xffb75a, transparent: true, opacity: 0.35, depthWrite: false }), 0, -0.18, 0);
  const flame = add(left, new THREE.SphereGeometry(0.018, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd58a }), 0, -0.19, 0);
  for (let i = 0; i < 4; i++) add(left, box(0.008, 0.15, 0.008), iron, Math.cos(i * 1.57 + 0.78) * 0.062, -0.18, Math.sin(i * 1.57 + 0.78) * 0.062);
  add(left, new THREE.CylinderGeometry(0.075, 0.08, 0.035, 8), brass, 0, -0.27, 0);

  const pickaxe = new THREE.Group();
  add(pickaxe, new THREE.CylinderGeometry(0.022, 0.027, 0.62, 8), wood, 0, 0.12, 0);
  const headShape = new THREE.TorusGeometry(0.28, 0.022, 6, 20, 1.7);
  add(pickaxe, headShape, iron, 0, 0.14, 0, 0, Math.PI / 2, Math.PI / 2 - 0.85);
  add(pickaxe, box(0.06, 0.08, 0.07), iron, 0, 0.42, 0);
  hand(pickaxe, 0.005, -0.1, 0, 1);

  function lockwork(g, z) { // flint, cock and trigger guard
    add(g, box(0.008, 0.045, 0.12), iron, 0.034, 0.005, z);
    add(g, box(0.014, 0.065, 0.02), iron, 0.038, 0.05, z + 0.04, -0.5);
    add(g, box(0.016, 0.018, 0.022), new THREE.MeshPhongMaterial({ color: 0x222222 }), 0.038, 0.085, z + 0.022);
    add(g, box(0.012, 0.04, 0.012), iron, 0.036, 0.04, z - 0.04, 0.3);
    add(g, new THREE.TorusGeometry(0.03, 0.005, 6, 12, Math.PI), brass, 0, -0.04, z + 0.02, 0, Math.PI / 2, Math.PI);
  }
  const pistol = new THREE.Group();
  add(pistol, tube(0.022, 0.34), iron, 0, 0.035, -0.17);
  add(pistol, box(0.045, 0.045, 0.3), wood, 0, 0.002, -0.08);
  add(pistol, box(0.048, 0.16, 0.065), wood, 0, -0.075, 0.09, 0.55);
  add(pistol, new THREE.SphereGeometry(0.038, 10, 8), brass, 0, -0.145, 0.135);
  add(pistol, tube(0.026, 0.02), brass, 0, 0.035, -0.32);
  lockwork(pistol, 0.01);
  hand(pistol, 0.01, -0.07, 0.11, 1);

  const musket = new THREE.Group();
  add(musket, tube(0.021, 0.98), iron, 0, 0.035, -0.52);
  add(musket, box(0.05, 0.05, 0.72), wood, 0, -0.003, -0.32);
  add(musket, box(0.055, 0.1, 0.3), wood, 0, -0.045, 0.18, 0.22);
  add(musket, box(0.06, 0.13, 0.04), brass, 0, -0.085, 0.34, 0.22);
  for (const z of [-0.35, -0.65, -0.92]) add(musket, tube(0.03, 0.025), brass, 0, 0.018, z);
  add(musket, box(0.01, 0.025, 0.012), brass, 0, 0.066, -0.97);
  lockwork(musket, 0.0);
  hand(musket, 0.01, -0.06, 0.09, 1);
  hand(musket, -0.025, -0.045, -0.36, -1);

  const weapons = [pickaxe, pistol, musket];
  const rest = [[0.27, -0.24, -0.6], [0.2, -0.19, -0.55], [0.17, -0.2, -0.45]];
  for (const w of weapons) scene.add(w);

  // muzzle flash and black powder smoke
  const flash = new THREE.PointLight(0xffb060, 0, 3, 1.5); flash.position.set(0.15, -0.05, -1); scene.add(flash);
  const puff = document.createElement('canvas'); puff.width = puff.height = 64;
  const px = puff.getContext('2d'), grad = px.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,.8)'); grad.addColorStop(1, 'rgba(255,255,255,0)'); px.fillStyle = grad; px.fillRect(0, 0, 64, 64);
  const puffTex = new THREE.CanvasTexture(puff);
  const smoke = Array.from({ length: 14 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: 0x9a948a, transparent: true, opacity: 0, depthWrite: false })); scene.add(s); return s; });

  scene.add(new THREE.AmbientLight(0x665550, 0.9));
  const glow = new THREE.PointLight(0xffb060, 0.7, 3, 1.5); glow.position.set(-0.3, -0.18, -0.45); scene.add(glow);
  const fill = new THREE.DirectionalLight(0xffe0c0, 0.7); fill.position.set(0.3, 1, 0.6); scene.add(fill);

  let shotAt = -1e9, reload = 1, swingAt = -1e9, bob = 0;
  return {
    scene, camera,
    swing(now) { swingAt = now; },
    fire(now, gun, ms) {
      shotAt = now; reload = ms;
      smoke.forEach((s, i) => { s.position.set(0.14 + (Math.random() - 0.5) * 0.06, -0.12, gun === 'musket' ? -1.45 : -0.9);
        s.userData = { vx: (Math.random() - 0.5) * 0.25, vy: 0.05 + Math.random() * 0.18, vz: -Math.random() * 0.5 }; s.scale.setScalar(0.06); s.material.opacity = 0.55; });
    },
    reloading: now => now - shotAt < reload,
    update(now, dt, slot, moving, flicker) {
      if (moving) bob += dt * 9;
      const by = Math.sin(bob * 2) * 0.008, bx = Math.sin(bob) * 0.012, breathe = Math.sin(now / 900) * 0.004;
      weapons.forEach((w, i) => w.visible = i === slot);
      const w = weapons[slot];
      w.position.set(rest[slot][0] + bx, rest[slot][1] + by + breathe, rest[slot][2]);
      w.rotation.set(slot ? 0.02 : -0.25, slot ? 0.06 : -1.05, slot ? 0 : -0.15);
      const s = (now - swingAt) / 380;
      if (slot === 0 && s < 1) { const k = s < 0.3 ? s / 0.3 : 1 - (s - 0.3) / 0.7; w.rotation.x -= k * 1.3; w.position.z -= k * 0.15; }
      const since = now - shotAt;
      if (slot && since < reload) {
        const kick = Math.max(0, 1 - since / 250);
        w.position.z += kick * 0.12; w.rotation.x += kick * 0.45;
        // tip the muzzle up, pour, ram, and bring it back
        const k = Math.min(1, Math.max(0, (since - 250) / 350), (reload - since) / 350);
        w.rotation.x += k * 0.95; w.rotation.z += k * 0.35; w.position.y -= k * 0.08;
        w.position.y += k * Math.max(0, Math.sin(since / 110)) * 0.025;
      }
      flash.intensity = since < 70 ? 14 : 0;
      for (const p of smoke) if (p.material.opacity > 0) {
        p.position.x += p.userData.vx * dt; p.position.y += p.userData.vy * dt; p.position.z += p.userData.vz * dt;
        p.userData.vz *= 0.95; p.scale.addScalar(dt * 0.3); p.material.opacity -= dt * 0.28;
      }
      left.position.set(-0.36 - bx, -0.03 + by + breathe, -0.66);
      left.rotation.z = Math.sin(bob) * 0.08 + Math.sin(now / 1100) * 0.02;
      flame.scale.set(flicker, 1.3 + flicker * 0.6, flicker);
      glow.intensity = 0.7 * flicker;
    },
  };
}
