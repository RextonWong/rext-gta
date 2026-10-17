import * as THREE from 'three';
import { clamp, damp, rand, pick, angleDiff } from '../utils.js';
import { GRAVITY } from '../config.js';
import { textDecal } from '../world/textures.js';

export const CAR_TYPES = {
  sedan: { name: 'Cruiser', L: 4.6, W: 1.9, bodyH: 0.62, cabH: 0.58, cabL: 2.3, cabZ: -0.2, wheelR: 0.36, maxSpeed: 36, accel: 11, grip: 9, mass: 1300, health: 100, colors: [0x8a1c1c, 0x1c3f8a, 0x2a2a2a, 0xc8c8c8, 0x5a6a3a, 0xe8e8e8, 0x6a3a8a, 0x1a5a5a] },
  sports: { name: 'Veloce GT', L: 4.4, W: 2.0, bodyH: 0.5, cabH: 0.44, cabL: 1.9, cabZ: -0.35, wheelR: 0.35, maxSpeed: 54, accel: 18, grip: 11, mass: 1200, health: 90, colors: [0xd01818, 0xf0c020, 0x1a1a1a, 0x18a0d0, 0xf0f0f0, 0x30c030] },
  muscle: { name: 'Bruiser', L: 4.8, W: 2.0, bodyH: 0.66, cabH: 0.5, cabL: 2.0, cabZ: -0.55, wheelR: 0.38, maxSpeed: 46, accel: 15, grip: 7, mass: 1500, health: 110, colors: [0x101010, 0xa01010, 0x2040a0, 0xe08020, 0x606060] },
  taxi: { name: 'Cabbie', L: 4.7, W: 1.9, bodyH: 0.62, cabH: 0.6, cabL: 2.3, cabZ: -0.2, wheelR: 0.36, maxSpeed: 37, accel: 11, grip: 9, mass: 1300, health: 100, colors: [0xf2c214] },
  van: { name: 'Hauler', L: 5.3, W: 2.1, bodyH: 0.75, cabH: 1.25, cabL: 1.3, cabZ: 1.55, wheelR: 0.4, maxSpeed: 30, accel: 8, grip: 8, mass: 2200, health: 140, cargo: true, colors: [0xf0f0f0, 0x3a5a8a, 0x8a6a3a, 0x3a6a3a] },
  police: { name: 'Interceptor', L: 4.8, W: 2.0, bodyH: 0.62, cabH: 0.56, cabL: 2.3, cabZ: -0.2, wheelR: 0.37, maxSpeed: 47, accel: 15, grip: 10, mass: 1450, health: 140, colors: [0x111111] },
  pickup: { name: 'Rancher', L: 5.1, W: 2.05, bodyH: 0.72, cabH: 0.62, cabL: 1.7, cabZ: 0.75, wheelR: 0.42, maxSpeed: 38, accel: 12, grip: 8, mass: 1900, health: 130, bed: true, colors: [0x8a1c1c, 0x2a3a5a, 0xd8d0c0, 0x3a4a2a, 0x1a1a1a, 0x7a5a3a] },
  bus: { name: 'Metro Bus', L: 10.5, W: 2.55, bodyH: 1.2, cabH: 1.25, cabL: 9.6, cabZ: 0.1, wheelR: 0.5, maxSpeed: 24, accel: 5.5, grip: 7, mass: 9000, health: 260, bus: true, colors: [0xe8b020, 0xd83a2a, 0x2a6ad0, 0xe8e8e8] },
  tank: { name: 'Rhino Tank', L: 7.0, W: 3.4, bodyH: 1.05, cabH: 1.0, cabL: 2.6, cabZ: -0.4, wheelR: 0.38, maxSpeed: 15, accel: 7, grip: 22, mass: 32000, health: 900, tracked: true, armor: 0.05, blastArmor: 0.38, colors: [0xffffff] },
};

export const CIVILIAN_TYPES = ['sedan', 'sedan', 'sedan', 'sports', 'muscle', 'taxi', 'van', 'sedan', 'pickup', 'pickup', 'bus'];

// shared materials
const MATS = {
  glass: new THREE.MeshPhongMaterial({ color: 0x1a2530, shininess: 120, specular: 0x8899aa }),
  tire: new THREE.MeshLambertMaterial({ color: 0x141414 }),
  hub: new THREE.MeshPhongMaterial({ color: 0xb0b0b0, shininess: 80 }),
  trim: new THREE.MeshLambertMaterial({ color: 0x1a1a1a }),
  head: new THREE.MeshLambertMaterial({ color: 0xeeeeee, emissive: 0xfff4d0, emissiveIntensity: 0.2 }),
  charred: new THREE.MeshLambertMaterial({ color: 0x1c1a18 }),
  white: new THREE.MeshPhongMaterial({ color: 0xf0f0f0, shininess: 60 }),
  taxiSign: new THREE.MeshLambertMaterial({ color: 0xffe080, emissive: 0xffd040, emissiveIntensity: 0.3 }),
};
export const CAR_SHARED = MATS;

const wheelGeo = {};
function getWheelGeo(r) {
  if (!wheelGeo[r]) {
    wheelGeo[r] = {
      tire: new THREE.CylinderGeometry(r, r, 0.26, 14).rotateZ(Math.PI / 2),
      hub: new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.28, 8).rotateZ(Math.PI / 2),
    };
    wheelGeo[r].tire.userData.shared = wheelGeo[r].hub.userData.shared = true;
  }
  return wheelGeo[r];
}

let policeTex = null;

function taperedCabin(w, h, l, front = 0.2, back = 0.12, narrow = 0.86) {
  const g = new THREE.BoxGeometry(w, h, l);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 0) {
      p.setX(i, p.getX(i) * narrow);
      const z = p.getZ(i);
      p.setZ(i, z > 0 ? z - l * front : z + l * back);
    }
  }
  g.computeVertexNormals();
  return g;
}

let camoTex = null, treadSide = null, treadTop = null;
function tankTextures() {
  if (camoTex) return;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#5c6438'; g.fillRect(0, 0, 256, 256);
  const cols = ['#424a28', '#7a7448', '#2e3420', '#6a6e40'];
  for (let i = 0; i < 70; i++) {
    g.fillStyle = cols[i % cols.length];
    g.beginPath();
    g.ellipse(Math.random() * 256, Math.random() * 256, 10 + Math.random() * 30, 6 + Math.random() * 16, Math.random() * 3, 0, Math.PI * 2);
    g.fill();
  }
  camoTex = new THREE.CanvasTexture(c);
  camoTex.colorSpace = THREE.SRGBColorSpace;
  camoTex.wrapS = camoTex.wrapT = THREE.RepeatWrapping;
  const tread = (vertical) => {
    const t = document.createElement('canvas'); t.width = t.height = 64;
    const q = t.getContext('2d');
    q.fillStyle = '#26261f'; q.fillRect(0, 0, 64, 64);
    q.fillStyle = '#4a4a40';
    for (let i = 0; i < 4; i++) vertical ? q.fillRect(i * 16 + 2, 0, 7, 64) : q.fillRect(0, i * 16 + 2, 64, 7);
    const tx = new THREE.CanvasTexture(t);
    tx.colorSpace = THREE.SRGBColorSpace;
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
    return tx;
  };
  treadSide = tread(true);
  treadTop = tread(false);
}

function buildTank(def) {
  tankTextures();
  const g = new THREE.Group();
  const paint = new THREE.MeshLambertMaterial({ map: camoTex });
  const dark = new THREE.MeshLambertMaterial({ color: 0x24261e });
  const steel = new THREE.MeshLambertMaterial({ color: 0x3a3c34 });
  const parts = { paint, paintMeshes: [], glassMeshes: [], wheels: [], roadWheels: [], tail: new THREE.MeshLambertMaterial({ color: 0x550000, emissive: 0xff1010, emissiveIntensity: 0.2 }) };
  const add = (geo, mat, x, y, z, parent = g, rx = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.x = rx;
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
    if (mat === paint) parts.paintMeshes.push(m);
    return m;
  };
  parts.treads = [];
  for (const s of [-1, 1]) {
    const side = treadSide.clone(); side.needsUpdate = true; side.repeat.set(10, 1);
    const top = treadTop.clone(); top.needsUpdate = true; top.repeat.set(1, 10);
    const sm = new THREE.MeshLambertMaterial({ map: side }), tm = new THREE.MeshLambertMaterial({ map: top });
    add(new THREE.BoxGeometry(0.78, 0.92, 7.0), [sm, sm, tm, tm, dark, dark], s * 1.33, 0.48, 0);
    parts.treads.push({ side, top, s });
    for (let i = 0; i < 6; i++) {
      const w = add(new THREE.CylinderGeometry(0.34, 0.34, 0.12, 12).rotateZ(Math.PI / 2), steel, s * 1.74, 0.4, -2.75 + i * 1.1);
      parts.roadWheels.push(w);
    }
    add(new THREE.BoxGeometry(0.9, 0.08, 7.3), paint, s * 1.33, 1.0, 0);
  }
  add(new THREE.BoxGeometry(2.0, 0.7, 6.6), paint, 0, 0.75, 0);
  add(new THREE.BoxGeometry(3.3, 0.45, 6.0), paint, 0, 1.22, -0.2);
  add(new THREE.BoxGeometry(3.2, 0.12, 1.5), paint, 0, 1.15, 3.2, g, -0.45);
  add(new THREE.BoxGeometry(2.4, 0.06, 1.4), dark, 0, 1.47, -2.4);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.22, 0.14, 0.1), MATS.head, s * 1.2, 1.25, 3.0);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.2, 0.12, 0.08), parts.tail, s * 1.3, 1.25, -3.2);

  const turret = new THREE.Group();
  turret.position.set(0, 1.44, -0.35);
  g.add(turret);
  add(new THREE.BoxGeometry(2.3, 0.72, 2.9), paint, 0, 0.36, 0, turret);
  add(new THREE.BoxGeometry(1.9, 0.56, 0.7), paint, 0, 0.33, 1.65, turret);
  add(new THREE.BoxGeometry(2.0, 0.5, 0.7), paint, 0, 0.38, -1.75, turret);
  add(new THREE.CylinderGeometry(0.36, 0.38, 0.3, 12), paint, 0.55, 0.86, -0.45, turret);
  add(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 12), dark, 0.55, 1.03, -0.45, turret);
  add(new THREE.BoxGeometry(0.06, 0.07, 0.8), dark, 0.55, 1.12, -0.05, turret);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.25, 0.35, 1.4), paint, s * 1.25, 0.38, -0.3, turret);
  const pivot = new THREE.Group();
  pivot.position.set(0, 0.4, 1.95);
  turret.add(pivot);
  add(new THREE.BoxGeometry(0.85, 0.5, 0.4), paint, 0, 0, 0.05, pivot);
  const slide = new THREE.Group();
  pivot.add(slide);
  add(new THREE.CylinderGeometry(0.1, 0.12, 4.2, 12).rotateX(Math.PI / 2), paint, 0, 0, 2.2, slide);
  add(new THREE.CylinderGeometry(0.16, 0.16, 0.38, 12).rotateX(Math.PI / 2), dark, 0, 0, 4.35, slide);
  const tip = new THREE.Object3D(); tip.position.z = 4.6; slide.add(tip);
  const mg = new THREE.Object3D(); mg.position.set(0.38, 0.12, 0.4); pivot.add(mg);
  add(new THREE.BoxGeometry(0.06, 0.06, 0.5), dark, 0.38, 0.12, 0.25, pivot);
  Object.assign(parts, { turret, pivot, slide, tip, mg, seatY: 0.6 });
  return { group: g, parts };
}

function buildModel(def, color, kind) {
  if (def.tracked) return buildTank(def);
  const g = new THREE.Group();
  const { L, W, bodyH, cabH, cabL, cabZ, wheelR } = def;
  const clear = 0.28;
  const paint = new THREE.MeshPhongMaterial({ color, shininess: 70, specular: 0x555555 });
  const parts = { paint, glassMeshes: [], paintMeshes: [] };

  const add = (geo, mat, x, y, z, shadow = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    g.add(m);
    if (mat === paint) parts.paintMeshes.push(m);
    return m;
  };

  // lower body with a slightly lower hood / trunk
  add(new THREE.BoxGeometry(W, bodyH, L), paint, 0, clear + bodyH / 2, 0);
  // bumpers
  add(new THREE.BoxGeometry(W + 0.04, 0.18, 0.18), MATS.trim, 0, clear + 0.12, L / 2, false);
  add(new THREE.BoxGeometry(W + 0.04, 0.18, 0.18), MATS.trim, 0, clear + 0.12, -L / 2, false);

  const topY = clear + bodyH;
  if (def.bus) {
    // long window band, roof, destination sign
    const band = add(new THREE.BoxGeometry(W * 0.98, cabH * 0.72, L * 0.96), MATS.glass, 0, topY + cabH * 0.36, 0);
    parts.glassMeshes.push(band);
    add(new THREE.BoxGeometry(W, cabH * 0.3, L), paint, 0, topY + cabH * 0.85, 0);
    add(new THREE.BoxGeometry(W * 0.7, 0.25, 0.05), new THREE.MeshLambertMaterial({ color: 0x111111, emissive: 0xffa020, emissiveIntensity: 0.6 }), 0, topY + cabH * 0.78, L / 2 + 0.01, false);
    for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(W + 0.02, cabH * 0.72, 0.08), paint, 0, topY + cabH * 0.36, -L / 2 + 1 + i * 2.1, false);
  } else if (def.bed) {
    const cab = add(taperedCabin(W * 0.92, cabH, cabL, 0.22, 0.02, 0.9), MATS.glass, 0, topY + cabH / 2, cabZ);
    parts.glassMeshes.push(cab);
    add(new THREE.BoxGeometry(W * 0.92 * 0.88, 0.06, cabL * 0.78), paint, 0, topY + cabH + 0.01, cabZ - 0.02);
    const bedL = L / 2 + cabZ - cabL / 2 - 0.15;
    const bz = -L / 2 + bedL / 2 + 0.05;
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.08, 0.45, bedL), paint, s * (W / 2 - 0.04), topY + 0.22, bz);
    add(new THREE.BoxGeometry(W, 0.45, 0.08), paint, 0, topY + 0.22, -L / 2 + 0.06);
    add(new THREE.BoxGeometry(W - 0.16, 0.04, bedL), MATS.trim, 0, topY + 0.02, bz, false);
  } else if (def.cargo) {
    const cargoL = L - cabL - 0.4;
    add(new THREE.BoxGeometry(W, cabH, cargoL), paint, 0, topY + cabH / 2, -L / 2 + cargoL / 2 + 0.05);
    const cab = add(taperedCabin(W * 0.98, cabH, cabL, 0.25, 0, 0.95), MATS.glass, 0, topY + cabH / 2, cabZ - 0.2);
    parts.glassMeshes.push(cab);
  } else {
    const cab = add(taperedCabin(W * 0.88, cabH, cabL), MATS.glass, 0, topY + cabH / 2, cabZ);
    parts.glassMeshes.push(cab);
    // roof panel
    const topL = cabL * (1 - 0.2 - 0.12), topW = W * 0.88 * 0.86;
    add(new THREE.BoxGeometry(topW + 0.04, 0.06, topL + 0.04), kind === 'police' ? MATS.white : paint, 0, topY + cabH + 0.01, cabZ + cabL * (0.12 - 0.2) / 2);
  }

  // lights
  const tail = new THREE.MeshLambertMaterial({ color: 0x550000, emissive: 0xff1010, emissiveIntensity: 0.25 });
  parts.tail = tail;
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.38, 0.13, 0.06), MATS.head, s * (W / 2 - 0.3), clear + bodyH - 0.17, L / 2 + 0.01, false);
    add(new THREE.BoxGeometry(0.36, 0.13, 0.06), tail, s * (W / 2 - 0.3), clear + bodyH - 0.17, -L / 2 - 0.01, false);
  }

  // wheels
  const wg = getWheelGeo(wheelR);
  parts.wheels = [];
  const wz = L / 2 - 0.85 - (def.cargo ? 0.1 : 0);
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * (W / 2 - 0.12), wheelR, sz * wz);
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(wg.tire, MATS.tire);
    tire.castShadow = true;
    spin.add(tire, new THREE.Mesh(wg.hub, MATS.hub));
    pivot.add(spin);
    g.add(pivot);
    parts.wheels.push({ pivot, spin, front: sz > 0, sx, sz: sz * wz });
  }

  if (kind === 'police') {
    // white doors + light bar + decals
    for (const s of [-1, 1]) {
      const door = add(new THREE.BoxGeometry(0.02, bodyH * 0.8, L * 0.42), MATS.white, s * (W / 2 + 0.005), clear + bodyH * 0.55, 0.1, false);
      door.castShadow = false;
    }
    if (!policeTex) policeTex = textDecal('POLICE', '#14306e', null, 256, 64, 'bold 48px Rubik, Arial');
    const dm = new THREE.MeshBasicMaterial({ map: policeTex, transparent: true });
    for (const s of [-1, 1]) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.38), dm);
      d.position.set(s * (W / 2 + 0.02), clear + bodyH * 0.55, 0.1);
      d.rotation.y = s * Math.PI / 2;
      g.add(d);
    }
    parts.red = new THREE.MeshLambertMaterial({ color: 0x500000, emissive: 0xff0000, emissiveIntensity: 0.2 });
    parts.blue = new THREE.MeshLambertMaterial({ color: 0x000050, emissive: 0x0040ff, emissiveIntensity: 0.2 });
    const by = topY + cabH + 0.1;
    const bz = cabZ;
    add(new THREE.BoxGeometry(0.55, 0.13, 0.28), parts.red, 0.3, by, bz, false);
    add(new THREE.BoxGeometry(0.55, 0.13, 0.28), parts.blue, -0.3, by, bz, false);
  }
  if (kind === 'taxi') {
    add(new THREE.BoxGeometry(0.7, 0.2, 0.3), MATS.taxiSign, 0, topY + cabH + 0.13, cabZ, false);
    const chk = new THREE.MeshLambertMaterial({ color: 0x111111 });
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.02, 0.1, L * 0.7), chk, s * (W / 2 + 0.005), clear + bodyH * 0.6, 0, false);
  }
  if (kind === 'sports') {
    add(new THREE.BoxGeometry(W * 0.9, 0.06, 0.35), paint, 0, topY + 0.28, -L / 2 + 0.3, false); // spoiler
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.08, 0.28, 0.08), MATS.trim, s * 0.6, topY + 0.12, -L / 2 + 0.3, false);
  }
  if (kind === 'muscle') {
    add(new THREE.BoxGeometry(0.7, 0.14, 1.1), MATS.trim, 0, topY + 0.07, L / 2 - 0.9, false); // hood scoop
    const stripe = new THREE.MeshLambertMaterial({ color: 0xf0f0f0 });
    add(new THREE.BoxGeometry(0.25, 0.01, L * 0.98), stripe, 0.18, topY + 0.005, 0, false);
    add(new THREE.BoxGeometry(0.25, 0.01, L * 0.98), stripe, -0.18, topY + 0.005, 0, false);
  }
  parts.seatY = clear + 0.12;
  return { group: g, parts };
}

let nextId = 1;

export class Vehicle {
  constructor(kind = 'sedan', color) {
    this.id = nextId++;
    this.kind = kind;
    this.def = CAR_TYPES[kind];
    this.name = this.def.name;
    this.color = color ?? pick(this.def.colors);
    const { group, parts } = buildModel(this.def, this.color, kind);
    this.group = group;
    this.parts = parts;
    this.pos = group.position;
    this.heading = 0;
    this.vx = 0; this.vz = 0; this.vy = 0;
    this.angVel = 0;
    this.steer = 0;
    this.roll = 0; this.pitch = 0;
    this.ctrl = { throttle: 0, steer: 0, handbrake: false };
    this.health = this.def.health;
    this.maxHealth = this.def.health;
    this.burnTimer = -1;
    this.exploded = false;
    this.deadTime = 0;
    this.driver = null;
    this.passenger = null;
    this.isPolice = kind === 'police';
    this.siren = false;
    this.sirenT = 0;
    this.ai = null;
    this.hw = this.def.W / 2;
    this.hl = this.def.L / 2;
    this.height = this.def.bodyH + this.def.cabH + 0.3;
    this.radius = this.hw;
    const n = 3, span = this.hl - this.radius;
    this.circleOffsets = [];
    for (let i = 0; i < n; i++) this.circleOffsets.push(-span + (2 * span * i) / (n - 1));
    this.wheelSpin = 0;
    this.lastSkid = [null, null];
    this.slip = 0;
    this.airborne = false;
    this.flip = 0;
    this.lastAttacker = null;
    this.crashCooldown = 0;
    if (this.def.tracked) {
      this.height = 2.6;
      this.turretYaw = 0;
      this.barrelPitch = 0;
      this.cannonCD = 0;
      this.mgCD = 0;
      this.recoilT = 0;
      this.treadL = 0; this.treadR = 0;
      this.turretFly = null;
    }
    this.crush = 0;
  }

  get speed() { return Math.hypot(this.vx, this.vz); }
  get forwardSpeed() { return this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading); }
  get fx() { return Math.sin(this.heading); }
  get fz() { return Math.cos(this.heading); }

  place(x, z, heading) {
    this.pos.set(x, 0, z);
    this.heading = heading;
    this.group.rotation.y = heading;
  }

  /** world position of a local point (x right-handed local: +x = car's left) */
  localToWorld(lx, ly, lz, out = new THREE.Vector3()) {
    const s = Math.sin(this.heading), c = Math.cos(this.heading);
    return out.set(this.pos.x + lx * c + lz * s, this.pos.y + ly, this.pos.z - lx * s + lz * c);
  }

  worldToLocal(x, z) {
    const dx = x - this.pos.x, dz = z - this.pos.z;
    const s = Math.sin(this.heading), c = Math.cos(this.heading);
    return { x: dx * c - dz * s, z: dx * s + dz * c };
  }

  doorPos(side = 1) {
    // side 1 = driver (left), -1 = passenger (right)
    return this.localToWorld(side * (this.hw + 0.7), 0, 0.3);
  }

  seat(occupant, passenger = false) {
    const h = occupant.model;
    this.group.add(h.root);
    h.root.visible = !this.def.tracked; // tank crews sit inside the hull
    const cabTop = 0.28 + this.def.bodyH + this.def.cabH;
    // sink the occupant so their head stays under the roof (a standing humanoid is ~1.85 m tall)
    h.root.position.set(passenger ? -0.42 : 0.42, Math.min(cabTop - 1.9 * h.root.scale.y, 0.1), this.def.cargo ? 1.4 : this.def.cabZ + 0.15);
    h.root.rotation.set(0, 0, 0);
    h.body.rotation.set(0, 0, 0);
    h.fall = 0;
    if (passenger) this.passenger = occupant; else this.driver = occupant;
  }

  unseat(occupant, scene) {
    if (this.driver === occupant) this.driver = null;
    if (this.passenger === occupant) this.passenger = null;
    occupant.model.root.visible = true;
    scene.add(occupant.model.root);
  }

  // ---------------------------------------------------------------- tank weapons
  /** swing the turret towards a world yaw / barrel pitch at a limited traverse speed */
  aimTurret(worldYaw, pitch, dt, rate = 1.3) {
    if (!this.def.tracked || this.exploded) return 0;
    const rel = angleDiff(this.heading, worldYaw);
    const d = angleDiff(this.turretYaw, rel);
    this.turretYaw += clamp(d, -rate * dt, rate * dt);
    this.barrelPitch = damp(this.barrelPitch, clamp(pitch, -0.12, 0.42), 4, dt);
    this.parts.turret.rotation.y = this.turretYaw;
    this.parts.pivot.rotation.x = -this.barrelPitch;
    return Math.abs(d);
  }

  barrelRay(outPos, outDir) {
    this.group.updateMatrixWorld(true);
    this.parts.tip.getWorldPosition(outPos);
    this.parts.tip.getWorldDirection(outDir);
  }

  fireCannon(game, shooter) {
    if (!this.def.tracked || this.cannonCD > 0 || this.exploded) return false;
    this.cannonCD = shooter.isPlayer ? 1.5 : 4.5;
    const p = new THREE.Vector3(), d = new THREE.Vector3();
    this.barrelRay(p, d);
    game.combat.spawnShell(shooter, p, d, this);
    this.recoilT = 1;
    this.pitch -= 0.05;
    const fx = game.effects;
    fx.muzzle(p, d, 3.4);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      fx.norm.emit(p.x, p.y, p.z, Math.cos(a) * 4 + d.x * 3, Math.sin(a) * 2 + 1, Math.sin(a) * 4 + d.z * 3, rand(1, 2), 0.4, 1.4, new THREE.Color(0xb0aa98), new THREE.Color(0x77736a), 0.5, -0.3, 2.5);
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      fx.norm.emit(this.pos.x + Math.cos(a) * 3, this.pos.y + 0.2, this.pos.z + Math.sin(a) * 3, Math.cos(a) * 5, 0.6, Math.sin(a) * 5, rand(0.8, 1.4), 0.5, 1.2, new THREE.Color(0xb0a28c), new THREE.Color(0x80786a), 0.45, 0, 3);
    }
    game.audio.shot('cannon', p, !!shooter.isPlayer);
    if (shooter.isPlayer) { game.rig.kick(0.09, 0, 0.8, 6); game.cameraShake(0.95); }
    else game.cameraShake(Math.max(0, 0.5 - game.camera.position.distanceTo(p) / 120));
    return true;
  }

  fireMG(game, shooter, dir) {
    if (!this.def.tracked || this.mgCD > 0 || this.exploded) return;
    this.mgCD = 0.085;
    this.group.updateMatrixWorld(true);
    const p = this.parts.mg.getWorldPosition(new THREE.Vector3());
    game.combat.fire(shooter, game.combat.mgDef, p, dir, { ignoreVehicle: this, damageMul: shooter.isPlayer ? 1 : 0.25, spreadMul: shooter.isPlayer ? 1 : 1.6 });
    if (shooter.isPlayer) { game.rig.kick(0.01, (Math.random() - 0.5) * 0.01, 0, 0.3); game.cameraShake(0.12); }
  }

  takeDamage(amount, attacker, game) {
    if (this.exploded) return;
    this.health -= amount;
    if (attacker) this.lastAttacker = attacker;
    if (this.health <= 0 && this.burnTimer < 0) {
      this.burnTimer = 4 + Math.random() * 2;
    }
    if (this.health < -60) this.explode(game);
  }

  explode(game) {
    if (this.exploded) return;
    this.exploded = true;
    this.health = 0;
    this.burnTimer = -1;
    this.deadTime = 0;
    for (const m of this.parts.paintMeshes) m.material = MATS.charred;
    for (const m of this.parts.glassMeshes) m.material = MATS.charred;
    this.parts.tail.emissiveIntensity = 0;
    this.siren = false;
    this.vy = 7 + Math.random() * 3;
    this.angVel += rand(-2, 2);
    this.airborne = true;
    this.flip = rand(-0.6, 0.6);
    if (this.def.tracked) {
      this.vy = 2; this.flip = rand(-0.1, 0.1);
      const t = this.parts.turret;
      const wp = t.getWorldPosition(new THREE.Vector3());
      this.group.remove(t);
      t.position.copy(wp);
      t.rotation.set(0, this.heading + this.turretYaw, 0);
      game.scene.add(t);
      this.turretFly = { obj: t, v: new THREE.Vector3(rand(-4, 4), 16, rand(-4, 4)), w: new THREE.Vector3(rand(-3, 3), 0, rand(-3, 3)) };
      this.disposables = [t];
      game.combat.explode(this.pos.clone().setY(1.2), 11, 260, this.lastAttacker, this);
    } else game.combat.explode(this.pos.clone().setY(0.8), 7, 140, this.lastAttacker, this);
    // nobody walks away from that
    for (const o of [this.driver, this.passenger]) {
      if (o && !o.dead) o.takeDamage(o.isPlayer ? 250 : 500, { type: 'explosion', attacker: this.lastAttacker });
    }
  }

  repair() {
    this.health = this.maxHealth;
    this.burnTimer = -1;
  }

  /** arcade driving physics */
  physics(dt, game) {
    const def = this.def;
    const c = this.exploded ? { throttle: 0, steer: 0, handbrake: true } : this.ctrl;
    const s = Math.sin(this.heading), co = Math.cos(this.heading);
    const fx = s, fz = co, rx = -co, rz = s;
    let vf = this.vx * fx + this.vz * fz;
    let vr = this.vx * rx + this.vz * rz;
    const onGround = !this.airborne;

    if (onGround) {
      const thr = c.throttle;
      if (thr > 0) {
        if (vf < -0.5) vf += 24 * thr * dt;
        else vf += def.accel * thr * dt * Math.max(0, 1 - (vf / def.maxSpeed) ** 2);
      } else if (thr < 0) {
        if (vf > 0.5) vf += 24 * thr * dt;
        else if (vf > -12) vf += def.accel * 0.6 * thr * dt;
      } else {
        vf -= Math.sign(vf) * Math.min(Math.abs(vf), 2.2 * dt);
      }
      vf -= vf * 0.04 * dt;
      if (c.handbrake) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 7 * dt);
      const grip = this.exploded ? 6 : c.handbrake ? 1.1 : def.grip * (Math.abs(vr) > 6 ? 0.55 : 1);
      vr *= Math.exp(-grip * dt);
      this.slip = Math.abs(vr);
    }

    let yaw;
    if (def.tracked) {
      // tracks: turn on the spot, reversed steering when backing up like a car
      yaw = c.steer * (0.85 - Math.min(0.35, Math.abs(vf) * 0.025)) * (vf < -0.5 ? -1 : 1);
      this.steer = damp(this.steer, c.steer, 6, dt);
      if (onGround) this.angVel = damp(this.angVel, yaw, 5, dt);
    } else {
      const maxSteer = 0.62 / (1 + Math.abs(vf) / 22);
      this.steer = damp(this.steer, c.steer * maxSteer, 9, dt);
      const wheelbase = def.L * 0.62;
      yaw = (vf / wheelbase) * Math.tan(this.steer);
      if (c.handbrake && Math.abs(vf) > 4) yaw *= 1.6;
      if (onGround) this.angVel = damp(this.angVel, yaw, 9, dt);
    }
    this.heading -= this.angVel * dt;

    this.vx = fx * vf + rx * vr;
    this.vz = fz * vf + rz * vr;
    this.pos.x += this.vx * dt;
    this.pos.z += this.vz * dt;

    // vertical
    const gh = game.city.groundHeight(this.pos.x, this.pos.z);
    if (this.airborne) {
      this.vy -= GRAVITY * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= gh) {
        this.pos.y = gh;
        if (this.vy < -4) { this.vy *= -0.3; game.audio.crash(this.pos, 0.6); }
        else { this.vy = 0; this.airborne = false; }
      }
    } else {
      this.pos.y = damp(this.pos.y, gh, 20, dt);
    }

    // body lean
    const tRoll = clamp(vr * 0.02 + this.angVel * vf * 0.004, -0.09, 0.09);
    const tPitch = clamp(-(c.throttle * 0.02) + (c.throttle < 0 && vf > 1 ? 0.035 : 0), -0.05, 0.05);
    this.roll = damp(this.roll, this.exploded ? this.flip : tRoll, 6, dt);
    this.pitch = damp(this.pitch, this.exploded ? this.flip * 0.3 : tPitch, 6, dt);
    this.group.rotation.set(0, 0, 0);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.y = this.heading;
    this.group.rotation.x = this.pitch;
    this.group.rotation.z = this.roll;

    // wheels
    this.wheelSpin += (vf * dt) / def.wheelR;
    for (const w of this.parts.wheels) {
      w.spin.rotation.x = this.wheelSpin;
      if (w.front) w.pivot.rotation.y = -this.steer;
    }
    if (def.tracked) {
      const vl = vf + this.angVel * this.hw, vr = vf - this.angVel * this.hw;
      this.treadL += vl * dt; this.treadR += vr * dt;
      for (const t of this.parts.treads) {
        const off = (t.s > 0 ? this.treadL : this.treadR) / 7 * 10;
        t.side.offset.x = -off; t.top.offset.y = off;
      }
      for (const w of this.parts.roadWheels) w.rotation.x = ((w.position.x > 0 ? this.treadL : this.treadR) / 0.34);
    }

    this.collideWorld(game);
  }

  collideWorld(game) {
    const city = game.city;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const p = this._p || (this._p = { x: 0, z: 0 });
    for (const off of this.circleOffsets) {
      p.x = this.pos.x + fx * off; p.z = this.pos.z + fz * off;
      const ox = p.x, oz = p.z;
      const hit = city.resolveCircle(p, this.radius, this.pos.y, 2);
      if (!hit) continue;
      this.pos.x += p.x - ox;
      this.pos.z += p.z - oz;
      const vn = this.vx * hit.nx + this.vz * hit.nz;
      if (vn < 0) {
        const e = 0.25;
        const jx = -(1 + e) * vn * hit.nx, jz = -(1 + e) * vn * hit.nz;
        this.vx += jx; this.vz += jz;
        // scrape friction
        this.vx *= 0.97; this.vz *= 0.97;
        // torque from off-centre impacts
        const rxo = fx * off, rzo = fz * off;
        this.angVel -= (rzo * jx - rxo * jz) * 0.12;
        const impact = -vn;
        if (impact > 5 && this.crashCooldown <= 0) {
          this.takeDamage((impact - 5) * 2.4, null, game);
          game.audio.crash(this.pos, impact / 14);
          game.effects.sparks({ x: p.x - hit.nx * this.radius, y: this.pos.y + 0.6, z: p.z - hit.nz * this.radius }, 10, hit.nx, 0.5, hit.nz);
          if (impact > 12) game.effects.glass({ x: this.pos.x, y: this.pos.y + 1.2, z: this.pos.z }, 8);
          this.crashCooldown = 0.25;
          if (this.driver && this.driver.isPlayer) game.cameraShake(Math.min(1, impact / 20));
        }
      }
    }
  }

  update(dt, game) {
    this.crashCooldown -= dt;
    this.physics(dt, game);
    if (this.def.tracked) {
      this.cannonCD -= dt; this.mgCD -= dt;
      this.recoilT = Math.max(0, this.recoilT - dt * 2.2);
      this.parts.slide.position.z = -Math.sin(Math.min(1, this.recoilT) * Math.PI * 0.5) * 0.7;
      const tf = this.turretFly;
      if (tf) {
        tf.v.y -= 22 * dt;
        tf.obj.position.addScaledVector(tf.v, dt);
        tf.obj.rotation.x += tf.w.x * dt; tf.obj.rotation.z += tf.w.z * dt;
        const gy = game.city.groundHeight(tf.obj.position.x, tf.obj.position.z) + 0.4;
        if (tf.obj.position.y < gy) { tf.obj.position.y = gy; tf.v.set(tf.v.x * 0.4, Math.abs(tf.v.y) * 0.25, tf.v.z * 0.4); tf.w.multiplyScalar(0.4); if (!tf.landed) { tf.landed = true; game.audio.crash(tf.obj.position, 1.2); } }
      }
    }

    // lights
    const braking = (this.ctrl.throttle < 0 && this.forwardSpeed > 0.5) || this.ctrl.handbrake;
    if (!this.exploded) this.parts.tail.emissiveIntensity = (braking ? 1.6 : 0.25) + game.sky.night * 0.5;

    if (this.isPolice && this.parts.red) {
      if (this.siren && !this.exploded) {
        this.sirenT += dt;
        const ph = Math.floor(this.sirenT * 6) % 2;
        this.parts.red.emissiveIntensity = ph ? 3 : 0.1;
        this.parts.blue.emissiveIntensity = ph ? 0.1 : 3;
      } else {
        this.parts.red.emissiveIntensity = this.parts.blue.emissiveIntensity = 0.15;
      }
    }

    // skid marks
    const sp = this.speed;
    const skidding = !this.def.tracked && !this.airborne && !this.exploded && ((this.slip > 3.5 && sp > 6) || (this.ctrl.handbrake && sp > 5) || (this.ctrl.throttle > 0.5 && this.forwardSpeed < 6 && this.forwardSpeed > 0.5 && this.def.accel > 14));
    for (let i = 0; i < 2 && this.parts.wheels.length; i++) {
      const w = this.parts.wheels[2 + i];
      const wp = this.localToWorld(w.pivot.position.x, 0, w.sz);
      if (skidding && this.lastSkid[i]) game.effects.skid(this.lastSkid[i].x, this.lastSkid[i].z, wp.x, wp.z);
      this.lastSkid[i] = skidding ? { x: wp.x, z: wp.z } : null;
    }
    if (skidding && Math.random() < 0.3) {
      const w = this.parts.wheels[2];
      game.effects.norm.emit(...this.localToWorld(0, 0.2, w.sz).toArray(), 0, 0.5, 0, 1, 0.5, 1.5, new THREE.Color(0xcccccc), new THREE.Color(0x999999), 0.25, -0.2, 1);
    }
    this.skidding = skidding;

    // damage effects
    if (!this.exploded) {
      const hood = this.def.cargo ? this.localToWorld(0, 1.0, this.hl - 0.6) : this.localToWorld(0, this.def.bodyH + 0.35, this.hl - 0.8);
      if (this.health < 40 && Math.random() < (this.health < 20 ? 0.6 : 0.25)) game.effects.smoke(hood, this.health < 20, 0.8);
      if (this.burnTimer >= 0) {
        this.burnTimer -= dt;
        game.effects.fire(hood, 1.1);
        if (Math.random() < 0.5) game.effects.smoke(hood, true, 1);
        if (this.burnTimer <= 0) this.explode(game);
      }
    } else {
      this.deadTime += dt;
      if (this.deadTime < 12) {
        const c = this.localToWorld(rand(-0.5, 0.5), 0.9, rand(-1, 1));
        if (Math.random() < 0.6) game.effects.fire(c, 1.2);
        if (Math.random() < 0.4) game.effects.smoke(c, true, 1.3);
      } else if (Math.random() < 0.1) game.effects.smoke(this.localToWorld(0, 1, 0), true, 1);
    }
  }

  /** ray (world) vs this vehicle's oriented box; returns t or -1 */
  raycast(ox, oy, oz, dx, dy, dz, maxT, rayAABB) {
    const s = Math.sin(this.heading), c = Math.cos(this.heading);
    const px = ox - this.pos.x, pz = oz - this.pos.z;
    const lox = px * c - pz * s, loz = px * s + pz * c;
    const ldx = dx * c - dz * s, ldz = dx * s + dz * c;
    return rayAABB(lox, oy - this.pos.y, loz, ldx, dy, ldz, -this.hw, 0.15, -this.hl, this.hw, this.height, this.hl, maxT);
  }

  dispose(scene) {
    scene.remove(this.group);
    if (this.turretFly) { scene.remove(this.turretFly.obj); this.group.add(this.turretFly.obj); }
    // free this car's own GPU resources (shared wheels/materials stay)
    const shared = new Set(Object.values(MATS));
    this.group.traverse((o) => {
      if (!o.isMesh || o.userData.ped) return;
      if (!o.geometry.userData.shared) o.geometry.dispose();
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!shared.has(m) && !m.userData.shared) m.dispose();
      }
    });
  }
}
