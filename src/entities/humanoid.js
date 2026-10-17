import * as THREE from 'three';
import { pick, rand, damp, chance, clamp } from '../utils.js';

/*
 * Procedural skinned humanoid.
 * Every character is ONE SkinnedMesh (one draw call) built from rounded primitives that are welded to an
 * 18-bone skeleton. Clothing, faces and accessories are baked into vertex colours, and the vertices near
 * knees/elbows/hips/shoulders are blended between two bones so joints bend smoothly.
 * Bind pose: standing, facing +Z, character's left = +X.
 */

const SKIN_MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
SKIN_MAT.userData.shared = true;

// unit primitives, transformed per part
const PRIM = {
  sphere: new THREE.SphereGeometry(1, 11, 8),
  tiny: new THREE.SphereGeometry(1, 6, 4),
  hemi: new THREE.SphereGeometry(1, 11, 5, 0, Math.PI * 2, 0, Math.PI * 0.5),
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 9),
  backHalf: new THREE.CylinderGeometry(1, 1, 1, 10, 1, true, Math.PI * 0.5, Math.PI),
};
const capsules = new Map();
function capsule(r, len) {
  const k = r.toFixed(3) + ':' + len.toFixed(3);
  if (!capsules.has(k)) capsules.set(k, new THREE.CapsuleGeometry(r, len, 4, 10));
  return capsules.get(k);
}
const taperCache = new Map();
function taper(rt, rb, h) {
  const k = [rt, rb, h].map((n) => n.toFixed(3)).join(':');
  if (!taperCache.has(k)) taperCache.set(k, new THREE.CylinderGeometry(rt, rb, h, 10, 1));
  return taperCache.get(k);
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _nm = new THREE.Matrix3();

class SkinBuilder {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.si = []; this.sw = []; this.idx = []; this.count = 0; }

  /**
   * geo: indexed primitive. t: {p:[x,y,z], s:[x,y,z]|number, r:[x,y,z]} transform. bone index.
   * blend: {bone, from, to, max} - vertices whose model-space y moves from `from` to `to` get up to `max`
   * weight on the second bone (smooth joints).
   */
  add(geo, t, color, bone, blend = null) {
    const s = typeof t.s === 'number' ? _s.setScalar(t.s) : _s.set(...(t.s || [1, 1, 1]));
    _q.setFromEuler(_e.set(...(t.r || [0, 0, 0])));
    _m.compose(_p.set(...t.p), _q, s);
    _nm.getNormalMatrix(_m);
    const P = geo.attributes.position, N = geo.attributes.normal;
    const c = color;
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i).applyMatrix4(_m);
      _n.fromBufferAttribute(N, i).applyMatrix3(_nm).normalize();
      this.pos.push(_v.x, _v.y, _v.z);
      this.nor.push(_n.x, _n.y, _n.z);
      const ao = (0.78 + 0.22 * Math.min(1, _v.y / 1.6)) * (0.82 + 0.18 * (_n.y * 0.5 + 0.5));
      this.col.push(c.r * ao, c.g * ao, c.b * ao);
      let w2 = 0;
      if (blend) w2 = clamp((_v.y - blend.from) / (blend.to - blend.from), 0, 1) * blend.max;
      this.si.push(bone, blend ? blend.bone : 0, 0, 0);
      this.sw.push(1 - w2, w2, 0, 0);
    }
    const I = geo.index.array;
    for (let i = 0; i < I.length; i++) this.idx.push(I[i] + this.count);
    this.count += P.count;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    return g;
  }
}

// ------------------------------------------------------------------ looks
const SKIN = [0xf3d0b0, 0xe8b894, 0xd29a70, 0xb07850, 0x8a5a3a, 0x6a4028, 0x4a2c1c];
const HAIR = [0x141210, 0x2a1a10, 0x4a2c18, 0x7a4a24, 0xc09050, 0xd8c08a, 0x8a2a14, 0x9a9a9a];
const TOPS = [0xc83c3c, 0x3c64c8, 0x3c9c5a, 0xe0b83c, 0xf0f0f0, 0x2a2a2a, 0x7c4cb4, 0xe07c34, 0x4cacc0, 0xb4b4b4, 0xd06c9c, 0x6c4c2c, 0x1c3c5c, 0x8c1c2c, 0x5c7c3c, 0xf0d8b0];
const PANTS = [0x23314e, 0x2e4468, 0x3a3a3a, 0x1e1e1e, 0x5a4a38, 0x7a6a50, 0x6a6a6a, 0xc8b890, 0x3a2a20, 0x4a5a6a];
const SHOES = [0x1a1a1a, 0x4a2e1a, 0xeeeeee, 0x8a2020, 0x2a3a6a, 0x7a6a5a];
const BAGS = [0x2a2a2a, 0x8a3a2a, 0x2a4a8a, 0xc8a050, 0x3a6a3a];

export function randomLook(kind = 'civilian') {
  const sex = chance(0.5) ? 'm' : 'f';
  const age = chance(0.15) ? 'old' : chance(0.3) ? 'young' : 'adult';
  const L = {
    sex, age,
    skin: pick(SKIN),
    hair: age === 'old' ? pick([0x9a9a9a, 0xdedede, 0xb8b8b8]) : pick(HAIR),
    hairStyle: sex === 'm' ? pick(['short', 'short', 'buzz', 'bald', 'short', 'afro', 'long']) : pick(['long', 'long', 'bun', 'ponytail', 'short', 'afro']),
    facial: sex === 'm' && chance(0.35) ? pick(['beard', 'stubble', 'mustache']) : null,
    top: pick(['tee', 'tee', 'longsleeve', 'hoodie', 'jacket', 'tank', 'sweater', 'polo']),
    topColor: pick(TOPS), top2: pick(TOPS),
    bottom: sex === 'f' ? pick(['jeans', 'pants', 'skirt', 'skirt', 'shorts']) : pick(['jeans', 'jeans', 'pants', 'shorts']),
    bottomColor: pick(PANTS),
    shoes: pick(SHOES),
    hat: chance(sex === 'm' ? 0.45 : 0.14) ? pick(['cap', 'beanie', 'fedora']) : null, hatColor: pick(TOPS),
    glasses: chance(0.18),
    acc: chance(0.3) ? pick(['backpack', 'bag', 'bag']) : null, accColor: pick(BAGS),
    build: chance(0.18) ? 'heavy' : chance(0.25) ? 'slim' : 'avg',
    height: sex === 'm' ? rand(0.96, 1.08) : rand(0.9, 1.0),
  };
  if (L.bottom === 'skirt' && chance(0.4)) { L.top = 'dress'; L.bottomColor = L.topColor; }
  if (kind === 'business' || (L.age === 'adult' && chance(0.12))) {
    Object.assign(L, { top: 'suit', topColor: pick([0x1c1c24, 0x2a2e3c, 0x3c3c40, 0x4a3c30]), top2: 0xf2f2f2, tie: pick([0x8a1c1c, 0x1c2c6a, 0x2a2a2a, 0xc8a040]), bottom: 'pants', shoes: 0x1a1a1a, acc: chance(0.5) ? 'briefcase' : null, accColor: 0x3a2a1a, hat: null });
    L.bottomColor = L.topColor;
  }
  if (kind === 'jogger') Object.assign(L, { top: pick(['tank', 'tee']), bottom: 'shorts', bottomColor: pick([0x1a1a1a, 0x2a3a8a, 0x8a1a1a]), shoes: pick([0xeeeeee, 0xe04040, 0x40a0e0]), acc: null, hat: chance(0.3) ? 'cap' : null, build: 'slim', age: 'young' });
  if (kind === 'vendor') Object.assign(L, { top: 'tee', topColor: 0xf0f0f0, apron: 0xc83c3c, hat: 'cap', hatColor: 0xc83c3c, acc: null, bottom: 'pants' });
  if (L.age === 'old' && L.hairStyle === 'afro') L.hairStyle = 'short';
  return L;
}

export function copLook() {
  const L = {
    sex: chance(0.8) ? 'm' : 'f', age: 'adult', skin: pick(SKIN), hair: pick(HAIR), hairStyle: 'short', facial: 'cop',
    top: 'longsleeve', topColor: 0x1e2c4c, bottom: 'pants', bottomColor: 0x161e30, shoes: 0x111111,
    hat: 'police', hatColor: 0x121a2c, glasses: chance(0.2), acc: null, build: chance(0.3) ? 'heavy' : 'avg',
    height: rand(0.98, 1.06), cop: true,
  };
  L.facial = L.sex === 'm' && chance(0.3) ? 'mustache' : null;
  if (L.sex === 'f') L.hairStyle = 'bun';
  return L;
}

export function soldierLook() {
  return {
    sex: 'm', age: 'adult', skin: pick(SKIN), hair: 0x1a1a1a, hairStyle: 'buzz', facial: null,
    top: 'longsleeve', topColor: 0x4a5434, bottom: 'pants', bottomColor: 0x4a5434, shoes: 0x2a2418,
    hat: 'helmet', hatColor: 0x3c4428, glasses: false, acc: null, build: 'avg', height: rand(1.0, 1.06), vest: 0x3a3e2a,
  };
}

export function playerLook() {
  return {
    sex: 'm', age: 'adult', skin: 0x8a5a3a, hair: 0x141210, hairStyle: 'buzz', facial: 'stubble',
    top: 'jacket', topColor: 0xd9773f, top2: 0xf2f2f2, bottom: 'jeans', bottomColor: 0x2e4468, shoes: 0xeeeeee,
    hat: null, glasses: false, acc: null, build: 'avg', height: 1.02, chain: true,
  };
}

// ------------------------------------------------------------------ body builder
const B = { root: 0, hips: 1, spine: 2, chest: 3, neck: 4, head: 5, uaL: 6, faL: 7, hL: 8, uaR: 9, faR: 10, hR: 11, thL: 12, shL: 13, ftL: 14, thR: 15, shR: 16, ftR: 17 };

const col = (h) => new THREE.Color(h);

function buildBody(look) {
  const f = look.sex === 'f';
  const heavy = look.build === 'heavy' ? 1 : 0, slim = look.build === 'slim' ? 1 : 0;
  const W = 1 + heavy * 0.14 - slim * 0.07;
  const sw = f ? 0.165 : 0.185 + heavy * 0.01; // shoulder joint x
  const hw = f ? 0.098 : 0.092;               // hip joint x
  const skin = col(look.skin);
  const skinDark = skin.clone().multiplyScalar(0.82);
  const lips = skin.clone().lerp(col(0x9a3a3a), f ? 0.55 : 0.25);
  const hair = col(look.hair);
  const top = col(look.topColor);
  const inner = col(look.top2 ?? 0xf0f0f0);
  const pants = col(look.bottomColor);
  const shoe = col(look.shoes);
  const sole = shoe.clone().multiplyScalar(0.55);
  const dark = col(0x141414);

  const sleeveLong = ['longsleeve', 'hoodie', 'jacket', 'suit', 'sweater'].includes(look.top);
  const sleeveShort = ['tee', 'polo'].includes(look.top);
  const bareShoulders = look.top === 'tank' || look.top === 'dress';
  const legsBare = look.bottom === 'skirt';
  const shinColor = look.bottom === 'shorts' || legsBare ? skin : pants;

  const sb = new SkinBuilder();
  const S = PRIM;

  // ---- torso
  const cr = (f ? 0.15 : 0.17) * W, crb = (f ? 0.122 : 0.142) * W;
  sb.add(taper(cr, crb, 0.3), { p: [0, 1.36, 0], s: [1, 1, 0.64] }, top, B.chest);
  for (const s of [-1, 1]) sb.add(S.sphere, { p: [s * (sw - 0.022), 1.448, 0], s: [0.058 * W, 0.052 * W, 0.058 * W] }, bareShoulders ? skin : top, B.chest);
  if (f) sb.add(S.sphere, { p: [0, 1.36, 0.058], s: [0.115, 0.052, 0.042] }, top, B.chest);
  sb.add(taper(crb * 0.98, (f ? 0.118 : 0.138) * W, 0.22), { p: [0, 1.12, 0], s: [1, 1, 0.68] }, top, B.spine, { bone: B.chest, from: 1.12, to: 1.24, max: 0.5 });
  if (heavy) sb.add(S.sphere, { p: [0, 1.1, 0.045], s: [0.15, 0.13, 0.12] }, top, B.spine);
  // pelvis
  sb.add(taper((f ? 0.13 : 0.135) * W, (f ? 0.155 : 0.135) * W, 0.17), { p: [0, 0.965, 0], s: [1, 1, 0.72] }, look.top === 'dress' ? top : pants, B.hips);
  if (look.bottom !== 'skirt' && look.top !== 'dress') sb.add(taper(0.139 * W, 0.139 * W, 0.035), { p: [0, 1.04, 0], s: [1, 1, 0.73] }, look.cop ? dark : col(0x2a2018), B.hips);

  // open jacket / suit: shirt strip, lapels, tie
  if (look.top === 'jacket' || look.top === 'suit') {
    // open front: the shirt shows through a V that narrows towards the belt
    const z = cr * 0.64 - 0.012;
    sb.add(S.box, { p: [0, 1.31, z], s: [0.12, 0.4, 0.04] }, inner, B.chest);
    sb.add(S.box, { p: [0, 1.11, crb * 0.68 - 0.014], s: [0.07, 0.2, 0.04] }, inner, B.spine);
    if (look.tie) sb.add(S.box, { p: [0, 1.29, z + 0.022], s: [0.034, 0.34, 0.008] }, col(look.tie), B.chest);
  }
  if (look.chain) sb.add(taper(0.075, 0.09, 0.012), { p: [0, 1.48, 0.02], r: [0.5, 0, 0] }, col(0xe0c050), B.chest);
  if (look.top === 'hoodie') {
    sb.add(S.sphere, { p: [0, 1.5, -0.1], s: [0.12, 0.08, 0.07] }, top, B.chest);
    sb.add(S.box, { p: [0, 1.12, crb * 0.68], s: [0.18, 0.1, 0.02] }, top.clone().multiplyScalar(0.85), B.spine);
  }
  if (look.apron) sb.add(S.box, { p: [0, 1.15, crb * 0.68 + 0.01], s: [0.24, 0.42, 0.015] }, col(look.apron), B.spine);
  if (look.vest) sb.add(taper(cr + 0.02, crb + 0.02, 0.32), { p: [0, 1.32, 0], s: [1, 1, 0.68] }, col(look.vest), B.chest);
  if (look.cop) {
    sb.add(S.box, { p: [-0.075, 1.4, cr * 0.64 + 0.004], s: [0.04, 0.05, 0.01] }, col(0xe0c040), B.chest);
    sb.add(S.box, { p: [-0.15, 0.98, 0.02], s: [0.05, 0.12, 0.08] }, dark, B.hips);
    sb.add(S.box, { p: [0.12, 1.47, 0.05], s: [0.035, 0.06, 0.025] }, dark, B.chest);
  }

  // ---- neck & head
  sb.add(S.cyl, { p: [0, 1.545, 0.005], s: [0.048, 0.12, 0.05] }, skin, B.neck, { bone: B.chest, from: 1.53, to: 1.49, max: 0.5 });
  sb.add(S.sphere, { p: [0, 1.668, 0.008], s: [0.098, 0.118, 0.108] }, skin, B.head);
  sb.add(S.sphere, { p: [0, 1.603, 0.045], s: [0.068, 0.05, 0.065] }, skin, B.head); // jaw
  for (const s of [-1, 1]) {
    sb.add(S.tiny, { p: [s * 0.096, 1.665, 0], s: [0.012, 0.025, 0.02] }, skinDark, B.head);
    sb.add(S.tiny, { p: [s * 0.036, 1.682, 0.094], s: 0.0165 }, col(0xf4f4f0), B.head);
    sb.add(S.tiny, { p: [s * 0.036, 1.682, 0.106], s: 0.0085 }, col(0x241810), B.head);
    sb.add(S.box, { p: [s * 0.037, 1.708, 0.103], s: [0.036, 0.008, 0.012], r: [0, 0, s * -0.12] }, hair.clone().multiplyScalar(0.8), B.head);
  }
  sb.add(S.box, { p: [0, 1.66, 0.112], s: [0.022, 0.042, 0.03], r: [-0.25, 0, 0] }, skinDark, B.head);
  sb.add(S.box, { p: [0, 1.622, 0.1], s: [0.04, f ? 0.012 : 0.008, 0.012] }, lips, B.head);

  const hs = look.hairStyle;
  if (hs !== 'bald' && look.hat !== 'helmet') {
    const cap = hs === 'buzz' ? 1.01 : 1.07;
    const capY = look.hat ? 0.09 : 0.125 * cap; // keep hair under hats
    sb.add(S.hemi, { p: [0, 1.672, -0.004], s: [0.102 * cap, capY, 0.112 * cap], r: [-0.32, 0, 0] }, hair, B.head);
    if (hs === 'long') sb.add(S.backHalf, { p: [0, 1.56, -0.012], s: [0.108, 0.27, 0.112] }, hair, B.head);
    if (hs === 'bun') sb.add(S.sphere, { p: [0, 1.75, -0.085], s: 0.048 }, hair, B.head);
    if (hs === 'ponytail') sb.add(capsule(0.03, 0.16), { p: [0, 1.6, -0.13], r: [0.3, 0, 0] }, hair, B.head);
    if (hs === 'afro') sb.add(S.sphere, { p: [0, 1.715, -0.012], s: [0.14, 0.13, 0.14] }, hair, B.head);
  }
  if (look.facial === 'beard') sb.add(S.sphere, { p: [0, 1.6, 0.05], s: [0.074, 0.06, 0.07] }, hair, B.head);
  if (look.facial === 'stubble') sb.add(S.sphere, { p: [0, 1.6, 0.047], s: [0.07, 0.055, 0.066] }, skin.clone().lerp(hair, 0.35), B.head);
  if (look.facial === 'mustache' || look.facial === 'beard') sb.add(S.box, { p: [0, 1.636, 0.107], s: [0.05, 0.014, 0.014] }, hair, B.head);
  if (look.glasses) {
    sb.add(S.box, { p: [0, 1.684, 0.115], s: [0.115, 0.03, 0.01] }, col(0x111111), B.head);
    for (const s of [-1, 1]) sb.add(S.box, { p: [s * 0.1, 1.69, 0.06], s: [0.006, 0.008, 0.1] }, col(0x111111), B.head);
  }
  const hatc = col(look.hatColor ?? 0x222222);
  if (look.hat === 'cap') {
    sb.add(S.hemi, { p: [0, 1.69, 0], s: [0.112, 0.105, 0.12] }, hatc, B.head);
    sb.add(S.box, { p: [0, 1.69, 0.13], s: [0.17, 0.012, 0.09], r: [-0.1, 0, 0] }, hatc, B.head);
  } else if (look.hat === 'beanie') {
    sb.add(S.hemi, { p: [0, 1.682, -0.005], s: [0.114, 0.14, 0.122] }, hatc, B.head);
  } else if (look.hat === 'fedora') {
    sb.add(S.cyl, { p: [0, 1.73, 0], s: [0.17, 0.012, 0.17] }, hatc, B.head);
    sb.add(taper(0.09, 0.105, 0.1), { p: [0, 1.78, 0] }, hatc, B.head);
    sb.add(taper(0.106, 0.106, 0.02), { p: [0, 1.745, 0] }, dark, B.head);
  } else if (look.hat === 'police') {
    sb.add(taper(0.125, 0.105, 0.075), { p: [0, 1.76, 0] }, hatc, B.head);
    sb.add(S.box, { p: [0, 1.725, 0.11], s: [0.16, 0.012, 0.08], r: [-0.15, 0, 0] }, dark, B.head);
    sb.add(S.box, { p: [0, 1.765, 0.118], s: [0.03, 0.03, 0.01] }, col(0xe0c040), B.head);
  } else if (look.hat === 'helmet') {
    sb.add(S.hemi, { p: [0, 1.672, 0], s: [0.128, 0.14, 0.138] }, hatc, B.head);
  }

  // ---- arms
  for (const s of [-1, 1]) {
    const x = s * sw;
    const ua = s > 0 ? B.uaL : B.uaR, fa = s > 0 ? B.faL : B.faR, hd = s > 0 ? B.hL : B.hR;
    const armR = (f ? 0.044 : 0.05) * W;
    const upperC = sleeveLong ? top : skin, foreC = sleeveLong ? top : skin;
    // tapered upper arm (bicep -> elbow), elbow knuckle, tapered forearm (muscle -> wrist)
    sb.add(taper(armR * 1.1, armR * 0.82, 0.27), { p: [x, 1.305, 0], s: [1, 1, 1.05] }, upperC, ua, { bone: B.chest, from: 1.36, to: 1.46, max: 0.45 });
    if (sleeveShort) sb.add(taper(armR * 1.1 + 0.014, armR * 1.0 + 0.016, 0.13), { p: [x, 1.39, 0] }, top, ua, { bone: B.chest, from: 1.38, to: 1.46, max: 0.45 });
    sb.add(S.sphere, { p: [x, 1.162, -0.004], s: armR * 0.84 }, foreC, fa, { bone: ua, from: 1.13, to: 1.2, max: 0.5 });
    sb.add(taper(armR * 0.9, armR * 0.62, 0.24), { p: [x, 1.04, 0.004], s: [1, 1, 1.1] }, foreC, fa, { bone: ua, from: 1.11, to: 1.17, max: 0.4 });
    if (sleeveLong) sb.add(taper(armR * 0.72, armR * 0.76, 0.03), { p: [x, 0.93, 0.004] }, top.clone().multiplyScalar(0.85), fa);
    sb.add(S.sphere, { p: [x, 0.86, 0.008], s: [0.034, 0.055, 0.024] }, skin, hd);
    sb.add(S.tiny, { p: [x - s * 0.028, 0.885, 0.02], s: [0.012, 0.03, 0.012], r: [0, 0, s * 0.4] }, skin, hd);
  }

  // ---- legs
  for (const s of [-1, 1]) {
    const x = s * hw;
    const th = s > 0 ? B.thL : B.thR, sh = s > 0 ? B.shL : B.shR, ft = s > 0 ? B.ftL : B.ftR;
    const legR = (f ? 0.074 : 0.076) * W;
    const thighC = legsBare ? skin : pants;
    const baggy = look.bottom === 'jeans' || look.bottom === 'pants';
    // thigh tapers to the knee; the knee and calf give the lower leg a real silhouette
    sb.add(taper(legR * 1.12, legR * 0.8, 0.42), { p: [x, 0.71, 0], s: [1, 1, 1.05] }, thighC, th, { bone: B.hips, from: 0.84, to: 0.95, max: 0.5 });
    sb.add(S.sphere, { p: [x, 0.5, 0.008], s: [legR * 0.82, legR * 0.9, legR * 0.85] }, baggy ? pants : shinColor, sh, { bone: th, from: 0.46, to: 0.55, max: 0.5 });
    sb.add(taper(legR * (baggy ? 0.8 : 0.72), legR * (baggy ? 0.7 : 0.45), 0.4), { p: [x, 0.29, -0.004] }, shinColor, sh, { bone: th, from: 0.44, to: 0.52, max: 0.35 });
    if (!baggy) sb.add(S.sphere, { p: [x, 0.37, -0.02], s: [legR * 0.7, legR * 1.5, legR * 0.72] }, shinColor, sh);
    if (baggy) sb.add(taper(legR * 0.72, legR * 0.74, 0.04), { p: [x, 0.11, -0.004] }, pants.clone().multiplyScalar(0.85), sh);
    sb.add(S.sphere, { p: [x, 0.05, 0.075], s: [0.046, 0.04, 0.09] }, shoe, ft);
    sb.add(S.box, { p: [x, 0.045, -0.005], s: [0.084, 0.07, 0.12] }, shoe, ft);
    sb.add(S.box, { p: [x, 0.008, 0.045], s: [0.09, 0.016, 0.25] }, sole, ft);
  }
  if (look.bottom === 'skirt') sb.add(taper(0.15 * W, 0.215 * W, 0.36), { p: [0, 0.8, 0], s: [1, 1, 0.82] }, look.top === 'dress' ? top : pants, B.hips);

  // ---- accessories
  const acc = col(look.accColor ?? 0x333333);
  if (look.acc === 'backpack') {
    sb.add(S.box, { p: [0, 1.3, -0.15 * W], s: [0.26, 0.34, 0.12] }, acc, B.chest);
    for (const s of [-1, 1]) sb.add(S.box, { p: [s * 0.08, 1.38, 0.09 * W], s: [0.03, 0.28, 0.01] }, acc, B.chest);
  } else if (look.acc === 'bag') {
    sb.add(S.box, { p: [sw + 0.06, 0.98, 0.0], s: [0.06, 0.18, 0.24] }, acc, B.hips);
    sb.add(S.box, { p: [0, 1.32, 0.105 * W], s: [0.02, 0.5, 0.01], r: [0, 0, 0.7] }, acc, B.chest);
  } else if (look.acc === 'briefcase') {
    sb.add(S.box, { p: [sw, 0.68, 0], s: [0.07, 0.27, 0.38] }, acc, B.hL);
  }
  if (look.phone) sb.add(S.box, { p: [-sw, 0.83, 0.03], s: [0.04, 0.075, 0.008] }, col(0x111111), B.hR);
  return sb.build();
}

// ------------------------------------------------------------------ skeleton
function rest(look) {
  const f = look.sex === 'f', heavy = look.build === 'heavy';
  const sw = f ? 0.165 : 0.185 + (heavy ? 0.01 : 0), hw = f ? 0.098 : 0.092;
  return [
    ['root', -1, [0, 0, 0]],
    ['hips', 0, [0, 0.95, 0]],
    ['spine', 1, [0, 1.06, 0]],
    ['chest', 2, [0, 1.24, 0]],
    ['neck', 3, [0, 1.49, 0]],
    ['head', 4, [0, 1.58, 0]],
    ['uaL', 3, [sw, 1.45, 0]],
    ['faL', 6, [sw, 1.16, 0]],
    ['hL', 7, [sw, 0.91, 0]],
    ['uaR', 3, [-sw, 1.45, 0]],
    ['faR', 9, [-sw, 1.16, 0]],
    ['hR', 10, [-sw, 0.91, 0]],
    ['thL', 1, [hw, 0.92, 0]],
    ['shL', 12, [hw, 0.5, 0]],
    ['ftL', 13, [hw, 0.08, 0]],
    ['thR', 1, [-hw, 0.92, 0]],
    ['shR', 15, [-hw, 0.5, 0]],
    ['ftR', 16, [-hw, 0.08, 0]],
  ];
}

export function createHumanoid(look) {
  const root = new THREE.Group();
  const mesh = new THREE.SkinnedMesh(buildBody(look), SKIN_MAT);
  mesh.castShadow = true;
  const R = rest(look);
  const bones = [], b = {};
  for (const [name, parent, abs] of R) {
    const bone = new THREE.Bone();
    bone.name = name;
    const pa = parent >= 0 ? R[parent][2] : [0, 0, 0];
    bone.position.set(abs[0] - pa[0], abs[1] - pa[1], abs[2] - pa[2]);
    if (parent >= 0) bones[parent].add(bone);
    bones.push(bone);
    b[name] = bone;
  }
  mesh.add(bones[0]);
  mesh.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  mesh.bind(skeleton);
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2.3);
  root.add(mesh);

  const weaponMount = new THREE.Group();
  weaponMount.position.set(0, -0.06, 0.025);
  weaponMount.rotation.x = Math.PI / 2;
  b.hR.add(weaponMount);

  root.scale.setScalar(look.height || 1);
  return {
    root, mesh, skeleton, b, weaponMount, look,
    body: b.root, hips: b.hips, neck: b.head,
    phase: Math.random() * 6.28, t: Math.random() * 100, fall: 0, fallDir: -1,
    deathPose: Math.floor(Math.random() * 3), flinch: 0, flinchSide: 0, recoil: 0,
    stoop: look.age === 'old' ? 0.18 : 0,
  };
}

export function disposeHumanoid(h) {
  h.mesh.geometry.dispose();
  h.skeleton.dispose();
}

// ------------------------------------------------------------------ animation
function P(bone, x, y, z, k, dt) {
  const r = bone.rotation;
  r.x = damp(r.x, x, k, dt);
  r.y = damp(r.y, y, k, dt);
  r.z = damp(r.z, z, k, dt);
}

/**
 * Pose the humanoid.
 * o: { speed, aim, aimPitch, twoHanded, punch (0..1), throwing, idle ('phone'|'talk'|'smoke'|'look'|'crossed'), state }
 * state: 'normal' | 'drive' | 'dead' | 'down' | 'handsup' | 'cower' | 'sit'
 */
export function animateHumanoid(h, dt, o) {
  const b = h.b;
  const st = o.state || 'normal';
  h.t += dt;
  const t = h.t;
  h.flinch = Math.max(0, h.flinch - dt * 4);
  h.recoil = Math.max(0, h.recoil - dt * 9);
  const k = 13;

  let hipsY = 0.95, hipsRz = 0, hipsRy = 0;
  let spX = h.stoop, spY = 0, chX = 0, chY = 0, nkX = h.stoop * 0.5, hdX = 0, hdY = 0;
  let uaL = [0, 0, 0.07], uaR = [0, 0, -0.07], faL = [-0.12, 0, 0], faR = [-0.12, 0, 0], hL = [0, 0, 0], hR = [0, 0, 0];
  let thL = 0, thR = 0, shL = 0, shR = 0, ftL = 0, ftR = 0, thLz = 0, thRz = 0;

  if (st === 'normal') {
    const speed = o.speed || 0;
    const run = clamp((speed - 2.6) / 4, 0, 1);
    const amp = clamp(speed / 1.4, 0, 1);
    const stride = 1.45 + run * 1.5;
    if (speed > 0.15) h.phase += (dt * Math.PI * 2 * speed) / stride;
    const s = Math.sin(h.phase), c = Math.cos(h.phase);
    const A = (0.42 + 0.38 * run) * amp;
    thL = -s * A; thR = s * A;
    const K = 0.55 + 1.0 * run;
    shL = (Math.max(0, c) * K + 0.06) * amp;
    shR = (Math.max(0, -c) * K + 0.06) * amp;
    ftL = -(thL + shL) * 0.6; ftR = -(thR + shR) * 0.6;
    const aA = (0.32 + 0.4 * run) * amp;
    uaL = [s * aA, 0, 0.07 + run * 0.05]; uaR = [-s * aA, 0, -0.07 - run * 0.05];
    faL = [-0.15 - 0.9 * run - Math.max(0, -s) * 0.25 * amp, 0, 0];
    faR = [-0.15 - 0.9 * run - Math.max(0, s) * 0.25 * amp, 0, 0];
    hipsY = 0.95 + (Math.abs(c) - 0.6) * 0.045 * amp - run * 0.035;
    hipsRy = -s * 0.1 * amp; chY = s * 0.13 * amp; hdY = -chY * 0.7;
    hipsRz = (h.look.sex === 'f' ? s * 0.06 : s * 0.025) * amp * (1 - run);
    spX += 0.04 * amp + 0.16 * run;
    nkX -= 0.1 * run;

    if (amp < 0.3) {
      // idle life: breathing, weight shift and little behaviours
      chX += Math.sin(t * 1.7) * 0.015;
      hipsRz += Math.sin(t * 0.37) * 0.025;
      thL += Math.sin(t * 0.37) * 0.03; thR -= Math.sin(t * 0.37) * 0.03;
      switch (o.idle) {
        case 'phone': uaR = [-0.4, 0.15, -0.12]; faR = [-1.55, 0, 0]; hR = [-0.3, 0, 0]; hdX = 0.4; break;
        case 'talk':
          uaR = [-0.35 + Math.sin(t * 2.3) * 0.22, 0, -0.15]; faR = [-1.1 + Math.sin(t * 3.1) * 0.35, 0, 0];
          uaL = [-0.2 + Math.sin(t * 1.7 + 1) * 0.15, 0, 0.12]; faL = [-0.9 + Math.sin(t * 2.6) * 0.3, 0, 0];
          hdY = Math.sin(t * 0.8) * 0.25; hdX = Math.sin(t * 1.9) * 0.05; break;
        case 'smoke': {
          const p = Math.max(0, Math.sin(t * 0.9)) ** 6;
          uaR = [-0.35 - p * 0.5, 0.3 * p, -0.15]; faR = [-1.0 - p * 1.1, 0, 0]; hdX = -p * 0.1; break;
        }
        case 'crossed': uaL = [-0.45, 0, -0.18]; uaR = [-0.45, 0, 0.18]; faL = [-1.75, 0.4, 0]; faR = [-1.75, -0.4, 0]; break;
        case 'look': hdY = Math.sin(t * 0.45) * 0.7; hdX = Math.sin(t * 0.3) * 0.1; break;
      }
    } else if (o.idle === 'phone' && run < 0.1) {
      // texting while walking
      uaR = [-0.4, 0.15, -0.12]; faR = [-1.5, 0, 0]; hdX = 0.35;
    }

    if (o.aim) {
      const pt = o.aimPitch || 0;
      if (o.twoHanded) {
        uaR = [-1.05 - pt, 0, -0.32]; faR = [-0.55, 0, 0]; hR = [0, 0, 0];
        uaL = [-1.22 - pt, 0, -0.42]; faL = [-0.48, 0, 0]; hL = [0, 0, 0.4];
        spX += 0.06; chY -= 0.08; hdY += 0.08;
      } else {
        uaR = [-1.52 - pt, 0, -0.05]; faR = [-0.04, 0, 0];
        uaL = [-1.3 - pt, 0, -0.62]; faL = [-0.35, 0, 0];
      }
      hdX = -pt * 0.75; nkX = 0;
      uaR[0] -= h.recoil * 0.32; faR[0] -= h.recoil * 0.12; chX -= h.recoil * 0.06;
      if (o.twoHanded) uaL[0] -= h.recoil * 0.25;
    }
    if (o.punch > 0) {
      const p = Math.sin(o.punch * Math.PI);
      if (o.throwing) { uaR = [-2.7 * p - 0.2, 0, -0.2]; faR = [-0.6 * (1 - p) - 0.2, 0, 0]; chX -= 0.15 * p; }
      else {
        uaR = [-1.45 * p - 0.25, 0, -0.1]; faR = [-1.5 * (1 - p) - 0.08, 0, 0];
        uaL = [-0.9, 0, 0.15]; faL = [-1.9, 0, 0];
        chY = -0.4 * p; hipsRy = -0.15 * p; spX += 0.1;
      }
    }
  } else if (st === 'drive') {
    thL = thR = -1.48; shL = shR = 1.42; ftL = ftR = 0.1;
    uaL = [-0.75, 0, -0.1]; uaR = [-0.75, 0, 0.1]; faL = [-0.75, 0, 0]; faR = [-0.75, 0, 0];
    thLz = 0.06; thRz = -0.06;
  } else if (st === 'sit') {
    hipsY = 0.53;
    thL = thR = -1.52; shL = shR = 1.5; ftL = ftR = 0.05; thLz = 0.07; thRz = -0.07;
    uaL = [-0.35, 0, 0.12]; uaR = [-0.35, 0, -0.12]; faL = [-0.95, 0, 0]; faR = [-0.95, 0, 0];
    spX = 0.08 + h.stoop; hdX = 0.06 + Math.sin(t * 0.3) * 0.08; hdY = Math.sin(t * 0.21) * 0.4;
    if (o.idle === 'phone') { uaR = [-0.3, 0.1, -0.1]; faR = [-1.5, 0, 0]; hdX = 0.45; hdY = 0; }
  } else if (st === 'handsup') {
    uaL = [-2.75, 0, 0.42]; uaR = [-2.75, 0, -0.42]; faL = [-0.55, 0, 0]; faR = [-0.55, 0, 0];
    hdX = Math.sin(t * 6) * 0.03;
  } else if (st === 'cower') {
    hipsY = 0.5;
    thL = thR = -1.9; shL = shR = 2.35; ftL = ftR = -0.4; thLz = 0.15; thRz = -0.15;
    spX = 0.55; hdX = 0.4;
    uaL = [-2.3, 0, 0.35]; uaR = [-2.3, 0, -0.35]; faL = [-2.1, 0, 0]; faR = [-2.1, 0, 0];
  } else if (st === 'dead' || st === 'down') {
    const dp = h.deathPose;
    if (st === 'down') {
      thL = -0.7; thR = -0.9; shL = 1.1; shR = 1.3;
      uaL = [-2.0, 0, 0.3]; uaR = [-2.0, 0, -0.3]; faL = [-1.8, 0, 0]; faR = [-1.8, 0, 0];
    } else if (dp === 0) {
      uaL = [-0.3, 0, 1.25]; uaR = [0.2, 0, -1.1]; faL = [-0.6, 0, 0]; faR = [-0.2, 0, 0];
      thL = 0.15; thR = -0.25; shL = 0.5; shR = 0.15; thLz = 0.12; thRz = -0.1;
    } else if (dp === 1) {
      uaL = [-2.6, 0, 0.3]; uaR = [-1.2, 0, -0.6]; faL = [-0.3, 0, 0]; faR = [-1.2, 0, 0];
      thL = -0.5; thR = 0.1; shL = 1.2; shR = 0.3; hdY = 0.6;
    } else {
      uaL = [0.1, 0, 0.5]; uaR = [0.1, 0, -0.5]; faL = [-0.3, 0, 0]; faR = [-0.3, 0, 0];
      thL = -0.15; thR = -0.05; shL = 0.7; shR = 0.2; thRz = -0.2; hdY = -0.5;
    }
  }

  if (h.flinch > 0) {
    chX -= h.flinch * 0.35; spY += h.flinch * 0.35 * h.flinchSide; hdX -= h.flinch * 0.3;
    uaL[0] -= h.flinch * 0.3; uaR[0] -= h.flinch * 0.3;
  }

  const ka = o.aim ? 30 : k;
  P(b.hips, 0, hipsRy, hipsRz, k, dt);
  b.hips.position.y = damp(b.hips.position.y, hipsY, k, dt);
  P(b.spine, spX, spY, 0, k, dt);
  P(b.chest, chX, chY, 0, k, dt);
  P(b.neck, nkX, 0, 0, k, dt);
  P(b.head, hdX, hdY, 0, k, dt);
  P(b.uaL, uaL[0], uaL[1], uaL[2], ka, dt);
  P(b.uaR, uaR[0], uaR[1], uaR[2], ka, dt);
  P(b.faL, faL[0], faL[1], faL[2], ka, dt);
  P(b.faR, faR[0], faR[1], faR[2], ka, dt);
  P(b.hL, hL[0], hL[1], hL[2], k, dt);
  P(b.hR, hR[0], hR[1], hR[2], k, dt);
  const kl = st === 'normal' ? 22 : k;
  P(b.thL, thL, 0, thLz, kl, dt);
  P(b.thR, thR, 0, thRz, kl, dt);
  P(b.shL, shL, 0, 0, kl, dt);
  P(b.shR, shR, 0, 0, kl, dt);
  P(b.ftL, ftL, 0, 0, kl, dt);
  P(b.ftR, ftR, 0, 0, kl, dt);

  // falling over (the root bone pivots at the feet)
  const target = st === 'dead' || st === 'down' ? 1 : 0;
  h.fall = damp(h.fall, target, target ? 6 : 5, dt);
  b.root.rotation.x = h.fallDir * h.fall * (Math.PI / 2);
  b.root.position.y = h.fall * 0.13;
}

/** a jolt when hit; side = -1..1 */
export function flinch(h, side = 0, amount = 1) {
  h.flinch = Math.min(1, h.flinch + amount);
  h.flinchSide = side;
}
