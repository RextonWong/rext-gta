import * as THREE from 'three';
import { GeoBuilder } from './geobuilder.js';
import { GRID, ROADS, CURB_H } from '../config.js';
import { rand, raySphere, rayCylinder } from '../utils.js';

const C = (h) => new THREE.Color(h);
const G = {
  cyl: new THREE.CylinderGeometry(1, 1, 1, 8),
  pole: new THREE.CylinderGeometry(1, 1, 1, 6, 1, true),
  box: new THREE.BoxGeometry(1, 1, 1),
  sphere: new THREE.SphereGeometry(1, 8, 6),
  hemi: new THREE.SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2),
};

/** geometry for each kind, built once from primitives with vertex colours */
function kindGeometry(kind) {
  const b = new GeoBuilder();
  switch (kind) {
    case 'hydrant': {
      const red = C(0xc81e1e), cap = C(0xd8d8d8);
      b.geo(G.cyl, 0, 0.05, 0, red, { s: [0.2, 0.1, 0.2] });
      b.geo(G.cyl, 0, 0.38, 0, red, { s: [0.13, 0.6, 0.13] });
      b.geo(G.hemi, 0, 0.68, 0, red, { s: [0.14, 0.12, 0.14] });
      b.geo(G.cyl, 0, 0.82, 0, cap, { s: [0.04, 0.08, 0.04] });
      for (const s of [-1, 1]) b.geo(G.cyl, s * 0.17, 0.45, 0, cap, { s: [0.05, 0.1, 0.05], rz: Math.PI / 2 });
      b.geo(G.cyl, 0, 0.45, 0.16, cap, { s: [0.065, 0.1, 0.065], rx: Math.PI / 2 });
      return { geo: b.build(), r: 0.22, h: 0.9, mass: 1 };
    }
    case 'bin': {
      const green = C(0x2e5a34), dark = C(0x1e2a20);
      b.geo(G.cyl, 0, 0.45, 0, green, { s: [0.28, 0.9, 0.28] });
      b.geo(G.cyl, 0, 0.93, 0, dark, { s: [0.3, 0.06, 0.3] });
      b.geo(G.hemi, 0, 0.95, 0, green, { s: [0.24, 0.08, 0.24] });
      return { geo: b.build(), r: 0.3, h: 1, mass: 0.6 };
    }
    case 'mailbox': {
      const blue = C(0x1f3f8a), white = C(0xe8e8e8);
      b.box(-0.25, 0.25, 0, 0.12, -0.25, 0.25, C(0x222222));
      b.box(-0.25, 0.25, 0.12, 1.0, -0.25, 0.25, blue);
      b.geo(G.cyl, 0, 1.0, 0, blue, { s: [0.25, 0.5, 0.25], rx: Math.PI / 2, s2: 1 });
      b.box(-0.18, 0.18, 0.7, 0.76, 0.25, 0.27, white, { faces: 's' });
      return { geo: b.build(), r: 0.32, h: 1.2, mass: 1.2 };
    }
    case 'newsbox': {
      const col = C([0xd8a020, 0xc82a2a, 0x2a6ac8][Math.floor(Math.random() * 3)]);
      b.box(-0.24, 0.24, 0.3, 1.0, -0.2, 0.2, col);
      b.box(-0.2, 0.2, 0.55, 0.85, 0.2, 0.22, C(0xb8d0e0), { faces: 's' });
      for (const s of [-1, 1]) b.box(s * 0.2 - 0.03, s * 0.2 + 0.03, 0, 0.3, -0.15, 0.15, C(0x333333));
      return { geo: b.build(), r: 0.28, h: 1, mass: 0.8 };
    }
    case 'pump': {
      const body = C(0xe8e8e8), red = C(0xd02828), dark = C(0x2a2a2a);
      b.box(-0.45, 0.45, 0.2, 1.8, -0.3, 0.3, body);
      b.box(-0.47, 0.47, 1.5, 1.9, -0.32, 0.32, red);
      b.box(-0.3, 0.3, 0.9, 1.3, 0.3, 0.32, dark, { faces: 's' });
      b.box(0.45, 0.55, 0.8, 1.2, -0.08, 0.08, dark);
      return { geo: b.build(), r: 0.55, h: 1.9, mass: 99 };
    }
    case 'lamp': {
      const m = C(0x3a3f44);
      b.geo(G.pole, 0, 3, 0, m, { s: [0.09, 6, 0.09] });
      b.geo(G.pole, 0, 0.2, 0, m, { s: [0.16, 0.4, 0.16] });
      b.box(-0.04, 0.04, 5.96, 6.04, 0, 1.7, m);
      return { geo: b.build(), r: 0.15, h: 6, pole: true };
    }
    case 'lampHead': {
      b.box(-0.18, 0.18, 5.86, 6.0, 1.2, 1.9, C(0xffffff));
      return { geo: b.build() };
    }
    case 'signal': {
      const m = C(0x2a2c2e), y = C(0xc8a020);
      b.geo(G.pole, 0, 2.6, 0, m, { s: [0.1, 5.2, 0.1] });
      b.geo(G.pole, 0, 0.2, 0, m, { s: [0.17, 0.4, 0.17] });
      b.box(-4.1, 0, 5.0, 5.12, -0.05, 0.05, m);
      b.box(-4.25, -3.75, 4.05, 5.15, -0.14, 0.12, m);
      b.box(-4.3, -3.7, 4.0, 4.04, -0.16, 0.14, y);
      for (let i = 0; i < 3; i++) b.box(-4.18, -3.82, 4.82 - i * 0.35, 4.86 - i * 0.35, 0.12, 0.26, m);
      return { geo: b.build(), r: 0.18, h: 5.2, pole: true };
    }
  }
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);
const HASH = 10;

export class Props {
  constructor(game) {
    this.game = game;
    const city = game.city;
    this.list = [];
    this.byKind = {};
    this.hash = new Map();
    this.geysers = [];

    const spots = [];
    for (const l of city.lampPositions) spots.push({ kind: 'lamp', x: l.x, z: l.z, heading: Math.atan2(l.dx, l.dz) });
    for (const p of city.propSpots) spots.push(p);
    this.signals = this.signalSpots();
    for (const s of this.signals) spots.push(s);

    const kinds = {};
    for (const s of spots) (kinds[s.kind] = kinds[s.kind] || []).push(s);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.headMat = new THREE.MeshLambertMaterial({ color: 0xcccccc, emissive: 0xffd590, emissiveIntensity: 0 });
    for (const [kind, arr] of Object.entries(kinds)) {
      const K = kindGeometry(kind);
      const mesh = new THREE.InstancedMesh(K.geo, mat, arr.length);
      mesh.castShadow = kind === 'lamp' || kind === 'signal' || kind === 'pump';
      mesh.receiveShadow = true;
      game.scene.add(mesh);
      this.byKind[kind] = { mesh, K, items: [] };
      if (kind === 'lamp') {
        this.lampHeads = new THREE.InstancedMesh(kindGeometry('lampHead').geo, this.headMat, arr.length);
        game.scene.add(this.lampHeads);
        const poolTex = (() => {
          const c = document.createElement('canvas'); c.width = c.height = 64;
          const g = c.getContext('2d');
          const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
          gr.addColorStop(0, 'rgba(255,220,150,0.9)'); gr.addColorStop(1, 'rgba(255,220,150,0)');
          g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
          return new THREE.CanvasTexture(c);
        })();
        this.poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
        this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), this.poolMat, arr.length);
        this.pools.renderOrder = 1;
        game.scene.add(this.pools);
      }
      arr.forEach((s, i) => {
        const y = city.groundHeight(s.x, s.z);
        const p = {
          kind, idx: i, x: s.x, z: s.z, heading: s.heading || 0, y, r: K.r, h: K.h, pole: !!K.pole, mass: K.mass ?? 1,
          state: 'static', pos: new THREE.Vector3(s.x, y, s.z), q: new THREE.Quaternion().setFromAxisAngle(UP, s.heading || 0),
          vel: new THREE.Vector3(), w: new THREE.Vector3(), fall: 0, fallV: 0, fallAxis: new THREE.Vector3(), hp: kind === 'pump' ? 45 : 0,
          collider: null, node: s.node, approach: s.approach, timer: 0,
        };
        p.collider = { x: s.x, z: s.z, r: K.r, lamp: true, off: false };
        city.addCircleColliderObj(p.collider);
        const self = this;
        p.shot = (dir, dmg, who) => self.shot(p, dir, dmg, who);
        this.byKind[kind].items.push(p);
        this.list.push(p);
        const key = Math.floor(s.x / HASH) + ',' + Math.floor(s.z / HASH);
        if (!this.hash.has(key)) this.hash.set(key, []);
        this.hash.get(key).push(p);
        this.writeMatrix(p);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.pools) this.pools.instanceMatrix.needsUpdate = true;
    if (this.lampHeads) this.lampHeads.instanceMatrix.needsUpdate = true;
    this.lights = new TrafficLights(game, this);
  }

  /** traffic signal poles at the near-right corner of every approach to every junction */
  signalSpots() {
    const out = [];
    const o = 9.6;
    for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) {
      const x = ROADS[i], z = ROADS[j];
      if (j > 0) out.push({ kind: 'signal', x: x - o, z: z - o, heading: Math.PI, node: [i, j], approach: 'ns' });       // southbound
      if (j < GRID) out.push({ kind: 'signal', x: x + o, z: z + o, heading: 0, node: [i, j], approach: 'ns' });          // northbound
      if (i > 0) out.push({ kind: 'signal', x: x - o, z: z + o, heading: -Math.PI / 2, node: [i, j], approach: 'ew' }); // eastbound
      if (i < GRID) out.push({ kind: 'signal', x: x + o, z: z - o, heading: Math.PI / 2, node: [i, j], approach: 'ew' }); // westbound
    }
    return out;
  }

  writeMatrix(p) {
    const k = this.byKind[p.kind];
    _m.compose(p.pos, p.q, _s);
    k.mesh.setMatrixAt(p.idx, _m);
    k.mesh.instanceMatrix.needsUpdate = true;
    if (p.kind === 'lamp') {
      this.lampHeads.setMatrixAt(p.idx, _m);
      this.lampHeads.instanceMatrix.needsUpdate = true;
      // the pool of light on the road only exists while the lamp stands
      const lx = Math.sin(p.heading), lz = Math.cos(p.heading);
      const pm = new THREE.Matrix4().compose(new THREE.Vector3(p.x + lx * 1.6, 0.03, p.z + lz * 1.6), new THREE.Quaternion(), p.state === 'static' ? _s : new THREE.Vector3(0, 0, 0));
      this.pools.setMatrixAt(p.idx, pm);
      this.pools.instanceMatrix.needsUpdate = true;
    }
    if (p.kind === 'signal' && this.lights) this.lights.placeBulbs(p);
  }

  near(x, z, r, fn) {
    const i0 = Math.floor((x - r) / HASH), i1 = Math.floor((x + r) / HASH);
    const j0 = Math.floor((z - r) / HASH), j1 = Math.floor((z + r) / HASH);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const l = this.hash.get(i + ',' + j);
      if (l) for (const p of l) fn(p);
    }
  }

  setNight(f) {
    this.headMat.emissiveIntensity = f * 2.0;
    if (this.poolMat) this.poolMat.opacity = f * 0.55;
  }

  // ------------------------------------------------------------------ interactions
  knock(p, vel, src = 'car') {
    if (p.state !== 'static') return;
    const g = this.game;
    p.collider.off = true;
    if (p.kind === 'pump') { this.explodePump(p); return; }
    if (p.kind === 'hydrant') this.geysers.push({ x: p.x, z: p.z, t: 14 });
    if (p.pole) {
      p.state = 'falling';
      const d = _v.set(vel.x, 0, vel.z);
      if (d.lengthSq() < 0.01) d.set(rand(-1, 1), 0, rand(-1, 1));
      d.normalize();
      p.fallAxis.set(d.z, 0, -d.x); // rotate around this horizontal axis to fall along d
      p.fall = 0.05; p.fallV = 0.6;
      p.baseQ = p.q.clone();
      g.audio.clang(p.pos, 1.3);
      if (p.kind === 'lamp') g.effects.sparks(_v.set(p.x, 5.8, p.z), 14, d.x, -0.5, d.z);
    } else {
      p.state = 'flying';
      p.vel.set(vel.x * 1.15 + rand(-1, 1), 3.5 + Math.min(8, vel.length() * 0.35) + rand(0, 2), vel.z * 1.15 + rand(-1, 1));
      p.w.set(rand(-12, 12), rand(-6, 6), rand(-12, 12));
      p.pos.y += 0.05;
      g.audio.clang(p.pos, 0.8);
    }
    p.timer = 0;
  }

  shot(p, dir, dmg, who = null) {
    if (p.kind === 'pump') {
      p.hp -= dmg;
      this.game.effects.sparks(_v.set(p.x, 1.2, p.z), 6, -dir.x, 0.2, -dir.z);
      if (p.hp <= 0 && p.state === 'static') this.explodePump(p, who);
      return;
    }
    if (p.pole) return;
    if (p.kind === 'hydrant' && p.state === 'static') { p.collider.off = true; p.state = 'down'; this.geysers.push({ x: p.x, z: p.z, t: 12 }); p.vel.set(dir.x * 4, 6, dir.z * 4); p.state = 'flying'; p.w.set(rand(-8, 8), 0, rand(-8, 8)); return; }
    if (p.state === 'static') this.knock(p, _v.set(dir.x * 3, 0, dir.z * 3), 'bullet');
    else if (p.state === 'down') { p.state = 'flying'; p.vel.set(dir.x * 3, 3, dir.z * 3); p.w.set(rand(-8, 8), rand(-4, 4), rand(-8, 8)); }
  }

  explodePump(p, who = null) {
    const g = this.game;
    if (p.state === 'gone') return;
    p.state = 'gone';
    p.collider.off = true;
    p.pos.y = -50;
    this.writeMatrix(p);
    p.fireT = 18;
    this.fires = this.fires || [];
    this.fires.push({ x: p.x, z: p.z, t: 18 });
    g.combat.explode(new THREE.Vector3(p.x, 1, p.z), 9, 220, who);
  }

  blast(pos, radius) {
    this.near(pos.x, pos.z, radius, (p) => {
      if (p.state === 'gone') return;
      const dx = p.x - pos.x, dz = p.z - pos.z, d = Math.hypot(dx, dz);
      if (d > radius) return;
      const f = 1 - d / radius;
      if (p.kind === 'pump') { setTimeout(() => this.explodePump(p), 150 + Math.random() * 300); return; }
      const v = _v.set((dx / (d || 1)) * f * 16, 0, (dz / (d || 1)) * f * 16);
      if (p.state === 'static') this.knock(p, v, 'blast');
      else if (!p.pole && p.state === 'down') { p.state = 'flying'; p.vel.set(v.x, 5 + f * 8, v.z); }
      if (p.state === 'flying') p.vel.y = Math.max(p.vel.y, 5 + f * 9);
    });
  }

  /** bullets vs hydrants, bins, pumps... */
  raycast(o, d, maxT) {
    let best = maxT, hit = null;
    const steps = Math.min(maxT, 120);
    // walk the hash cells along the ray
    const seen = new Set();
    for (let t = 0; t <= steps; t += HASH * 0.5) {
      const x = o.x + d.x * t, z = o.z + d.z * t;
      const key = Math.floor(x / HASH) + ',' + Math.floor(z / HASH);
      if (seen.has(key)) continue;
      seen.add(key);
      const l = this.hash.get(key);
      if (!l) continue;
      for (const p of l) {
        if (p.pole || p.state === 'gone' || p.state === 'flying') continue;
        const r = p.state === 'down' ? p.r * 1.4 : p.r;
        const h = p.state === 'down' ? 0.6 : p.h;
        const tt = rayCylinder(o.x, o.y, o.z, d.x, d.y, d.z, p.pos.x, p.pos.z, r, p.pos.y, p.pos.y + h, best);
        if (tt >= 0 && tt < best) { best = tt; hit = { t: tt, prop: p }; }
      }
      if (hit && t > best) break;
    }
    return hit;
  }

  // ------------------------------------------------------------------ simulation
  update(dt) {
    const g = this.game;
    const pl = g.player;
    const pp = pl.vehicle ? pl.vehicle.pos : pl.pos;

    // vehicles ploughing through street furniture
    for (const v of g.vehicles) {
      const sp = v.speed;
      if (sp < 2.2 || v.exploded) continue;
      this.near(v.pos.x, v.pos.z, v.hl + 1.5, (p) => {
        if (p.state !== 'static') return;
        const l = v.worldToLocal(p.x, p.z);
        if (Math.abs(l.x) < v.hw + p.r && Math.abs(l.z) < v.hl + p.r) {
          this.knock(p, _v.set(v.vx, 0, v.vz));
          if (p.kind !== 'pump') {
            const slow = p.pole ? 0.86 : 0.96;
            v.vx *= slow; v.vz *= slow;
            if (p.pole && !v.def.tracked) v.takeDamage(3, null, g);
            if (v.driver && v.driver.isPlayer) g.cameraShake(p.pole ? 0.35 : 0.12);
          }
        }
      });
    }

    for (const p of this.list) {
      if (p.state === 'static') continue;
      if (p.state === 'falling') {
        p.fallV += dt * 4.5;
        p.fall = Math.min(1.5, p.fall + p.fallV * dt);
        _q2.setFromAxisAngle(p.fallAxis, p.fall);
        p.q.copy(_q2).multiply(p.baseQ);
        if (p.fall >= 1.5) { p.state = 'down'; g.audio.clang(_v.set(p.x + p.fallAxis.z * -4, 0, p.z + p.fallAxis.x * 4), 1); g.effects.dust(_v, 8); }
        this.writeMatrix(p);
      } else if (p.state === 'flying') {
        p.vel.y -= 22 * dt;
        p.pos.addScaledVector(p.vel, dt);
        const gy = g.city.groundHeight(p.pos.x, p.pos.z);
        if (p.pos.y < gy) {
          p.pos.y = gy;
          if (p.vel.y < -3) { p.vel.y *= -0.3; g.audio.clang(p.pos, 0.3); } else p.vel.y = 0;
          p.vel.x *= 0.6; p.vel.z *= 0.6; p.w.multiplyScalar(0.55);
          if (p.vel.lengthSq() < 0.3) {
            p.state = 'down';
            // come to rest lying on its side
            const yaw = Math.atan2(p.vel.x, p.vel.z) + rand(-1, 1);
            p.q.setFromEuler(new THREE.Euler(Math.PI / 2, yaw, 0, 'YXZ'));
            p.pos.y = gy + p.r * 0.8;
          }
        }
        const hit = g.city.resolveCircle(p.pos, p.r, p.pos.y, 0);
        if (hit) { const vn = p.vel.x * hit.nx + p.vel.z * hit.nz; if (vn < 0) { p.vel.x -= 1.6 * vn * hit.nx; p.vel.z -= 1.6 * vn * hit.nz; } }
        if (p.state === 'flying') {
          _q2.setFromEuler(new THREE.Euler(p.w.x * dt, p.w.y * dt, p.w.z * dt));
          p.q.multiply(_q2);
        }
        this.writeMatrix(p);
      }
      // put things back when nobody is looking
      p.timer += dt;
      if (p.timer > 30 && p.state !== 'falling' && p.state !== 'flying') {
        const d = Math.hypot(p.x - pp.x, p.z - pp.z);
        if (d > 140) this.reset(p);
      }
    }

    // fire hydrant geysers: water column, and it'll launch you if you stand on it
    for (let i = this.geysers.length - 1; i >= 0; i--) {
      const gz = this.geysers[i];
      gz.t -= dt;
      if (gz.t <= 0) { this.geysers.splice(i, 1); continue; }
      const strength = Math.min(1, gz.t / 3);
      if (Math.hypot(gz.x - pp.x, gz.z - pp.z) < 120) for (let k = 0; k < 3; k++) g.effects.water(_v.set(gz.x, CURB_H + 0.3, gz.z), 11 * strength);
      const who = [pl, ...g.peds];
      for (const h of who) {
        if (h.vehicle || h.dead) continue;
        if (Math.hypot(h.pos.x - gz.x, h.pos.z - gz.z) < 0.7) {
          if (h.isPlayer) { if (!h.ragdoll) { h.vy = 10 * strength; h.onGround = false; h.pos.y += 0.1; } }
          else if (!h.ragdoll) { h.vel.set(rand(-1, 1), 9 * strength, rand(-1, 1)); h.launchSoft(); h.flee(h.pos); }
        }
      }
      for (const v of g.vehicles) {
        if (Math.hypot(v.pos.x - gz.x, v.pos.z - gz.z) < v.hw + 0.5 && !v.def.tracked) { v.vy = Math.max(v.vy, 4 * strength); v.airborne = true; }
      }
    }
    if (this.fires) {
      for (let i = this.fires.length - 1; i >= 0; i--) {
        const f = this.fires[i];
        f.t -= dt;
        if (f.t <= 0) { this.fires.splice(i, 1); continue; }
        if (Math.hypot(f.x - pp.x, f.z - pp.z) < 150) {
          g.effects.fire(_v.set(f.x + rand(-0.8, 0.8), 0.3, f.z + rand(-0.8, 0.8)), 1.5);
          if (Math.random() < 0.4) g.effects.smoke(_v.set(f.x, 1.5, f.z), true, 1.5);
        }
        if (!pl.vehicle && Math.hypot(f.x - pl.pos.x, f.z - pl.pos.z) < 1.6) pl.takeDamage(40 * dt, { type: 'fire' });
      }
    }
    this.lights.update(dt);
  }

  reset(p) {
    p.state = 'static';
    p.pos.set(p.x, p.y, p.z);
    p.q.setFromAxisAngle(UP, p.heading);
    p.collider.off = false;
    p.timer = 0;
    p.fall = 0;
    if (p.kind === 'pump') p.hp = 45;
    this.writeMatrix(p);
  }
}

// ------------------------------------------------------------------ traffic lights
const PERIOD = 20;
const ON = { r: C(0xff2a1a), y: C(0xffc21a), g: C(0x2aff6a) };
const OFF = { r: C(0x2a0806), y: C(0x2a2006), g: C(0x062a10) };

export class TrafficLights {
  constructor(game, props) {
    this.game = game;
    this.props = props;
    this.poles = props.byKind.signal ? props.byKind.signal.items : [];
    const n = this.poles.length * 3;
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.24, 0.24, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, n));
    for (let i = 0; i < n; i++) this.mesh.setColorAt(i, OFF.r);
    game.scene.add(this.mesh);
    this.offsets = [new THREE.Vector3(-4, 4.84, 0.2), new THREE.Vector3(-4, 4.49, 0.2), new THREE.Vector3(-4, 4.14, 0.2)];
    this.last = new Map();
    for (const p of this.poles) this.placeBulbs(p);
    this.time = 0;
  }

  nodeOffset(i, j) { return ((i * 3 + j * 7) % 10) * 2; }

  /** 'green' | 'yellow' | 'red' for an axis ('ns' or 'ew') at junction i,j */
  state(i, j, axis) {
    const t = (this.time + this.nodeOffset(i, j)) % PERIOD;
    if (axis === 'ns') return t < 8 ? 'green' : t < 10 ? 'yellow' : 'red';
    return t >= 10 && t < 18 ? 'green' : t >= 18 ? 'yellow' : 'red';
  }

  /** for a pedestrian at a kerb about to cross along `axis` ('x' or 'z') */
  canCross(x, z, axis) {
    const [i, j] = this.game.city.nearestNode(x, z);
    // walking along x crosses the north-south road: wait until east-west traffic has the green
    return this.state(i, j, axis === 'x' ? 'ew' : 'ns') === 'green';
  }

  /** speed limit for a car approaching a junction; Infinity if it may go */
  stopLimit(v) {
    const fx = v.fx, fz = v.fz;
    const axis = Math.abs(fx) > Math.abs(fz) ? 'ew' : 'ns';
    if (Math.max(Math.abs(fx), Math.abs(fz)) < 0.85) return Infinity; // mid-turn
    const [i, j] = this.game.city.nearestNode(v.pos.x + fx * 14, v.pos.z + fz * 14);
    const nx = ROADS[i], nz = ROADS[j];
    const along = (nx - v.pos.x) * fx + (nz - v.pos.z) * fz;
    if (along < 10.5 || along > 32) return Infinity;
    const st = this.state(i, j, axis);
    if (st === 'green') return Infinity;
    const stopAt = along - 12.2 - v.hl;
    if (st === 'yellow' && stopAt < 4) return Infinity; // too late to stop
    return Math.max(0, stopAt * 0.9);
  }

  placeBulbs(p) {
    if (!this.mesh) return;
    const m = new THREE.Matrix4().compose(p.pos, p.q, new THREE.Vector3(1, 1, 1));
    const bm = new THREE.Matrix4();
    for (let k = 0; k < 3; k++) {
      bm.makeTranslation(this.offsets[k].x, this.offsets[k].y, this.offsets[k].z).premultiply(m);
      this.mesh.setMatrixAt(p.idx * 3 + k, bm);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt) {
    this.time += dt;
    let dirty = false;
    for (const p of this.poles) {
      const st = p.state === 'static' ? this.state(p.node[0], p.node[1], p.approach) : 'off';
      if (this.last.get(p) === st) continue;
      this.last.set(p, st);
      dirty = true;
      const b = p.idx * 3;
      this.mesh.setColorAt(b, st === 'red' ? ON.r : OFF.r);
      this.mesh.setColorAt(b + 1, st === 'yellow' ? ON.y : OFF.y);
      this.mesh.setColorAt(b + 2, st === 'green' ? ON.g : OFF.g);
    }
    if (dirty) this.mesh.instanceColor.needsUpdate = true;
  }
}
