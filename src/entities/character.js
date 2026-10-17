import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { clamp, damp, pick, rand } from '../utils.js';

/*
 * Real rigged human models (glTF) driven by motion-capture clips, with a procedural layer on top:
 *  - Idle / Walk / Run mocap (from the Soldier model) retargeted onto every skeleton and blended by speed
 *  - two-bone IK for the arms (aiming rifles/pistols, punching, phone, talking...)
 *  - direction-based limb poses for driving, sitting, hands-up, cowering and lying dead
 * The returned object has the same shape the game used for the old procedural humanoid.
 */

const FILES = { soldier: 'Soldier.glb', female: 'Michelle.glb', male: 'readyplayer.me.glb' };
const BASES = {};
let READY = false;
export const charactersReady = () => READY;

const norm = (name) => name.replace(/^mixamorig[:_]?/, '');
const SKIP_TRACK = /(Thumb|Index|Middle|Ring|Pinky|_End|Eye)/;

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _m1 = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

// ------------------------------------------------------------------ loading + retargeting
export async function loadCharacters(onStatus = () => {}) {
  const loader = new GLTFLoader();
  const base = import.meta.env.BASE_URL || '/';
  const entries = await Promise.all(Object.entries(FILES).map(async ([k, f]) => {
    const gltf = await loader.loadAsync(base + 'models/' + f);
    onStatus(`Loaded ${f}`);
    return [k, gltf];
  }));
  for (const [k, gltf] of entries) BASES[k] = prepareBase(k, gltf);
  const src = BASES.soldier;
  for (const b of Object.values(BASES)) {
    b.clips = {};
    for (const name of ['Idle', 'Walk', 'Run']) {
      const clip = src.gltf.animations.find((a) => a.name === name);
      b.clips[name] = retarget(clip, src, b);
    }
  }
  READY = true;
}

/** record the rest (T-pose) transforms we need for retargeting and posing */
function prepareBase(kind, gltf) {
  const scene = gltf.scene;
  let skinned = null;
  scene.traverse((o) => { if (o.isSkinnedMesh && !skinned) skinned = o; });
  const tpose = gltf.animations.find((a) => a.name === 'TPose');
  if (tpose) {
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(tpose).play();
    mixer.update(0);
  } else skinned.skeleton.pose();
  scene.updateMatrixWorld(true);

  // Bind poses differ between rigs (T-pose, A-pose, slightly bent...). Force an exact T-pose so the
  // retargeting below compares like with like: arms straight out to the sides, legs straight down.
  const bones = {};
  scene.traverse((o) => { if (o.isBone) bones[norm(o.name)] = o; });
  const toe = bones.LeftToeBase || bones.LeftFoot, foot = bones.LeftFoot;
  const facingZ = toe.getWorldPosition(new THREE.Vector3()).z >= foot.getWorldPosition(new THREE.Vector3()).z ? 1 : -1;
  // turn every rig to face +Z first, so world-space deltas mean the same thing on all of them
  scene.rotation.y = facingZ > 0 ? 0 : Math.PI;
  scene.updateMatrixWorld(true);
  const L = new THREE.Vector3(1, 0, 0), R = L.clone().negate(), D = new THREE.Vector3(0, -1, 0);
  for (const [bone, child, dir] of [
    ['LeftArm', 'LeftForeArm', L], ['LeftForeArm', 'LeftHand', L], ['LeftHand', 'LeftHandMiddle1', L],
    ['RightArm', 'RightForeArm', R], ['RightForeArm', 'RightHand', R], ['RightHand', 'RightHandMiddle1', R],
    ['LeftUpLeg', 'LeftLeg', D], ['LeftLeg', 'LeftFoot', D], ['RightUpLeg', 'RightLeg', D], ['RightLeg', 'RightFoot', D],
  ]) pointBone(bones[bone], bones[child], dir);
  scene.updateMatrixWorld(true);

  const rest = {};
  scene.traverse((o) => {
    if (!o.isBone) return;
    rest[norm(o.name)] = {
      name: o.name,
      localQ: o.quaternion.clone(),
      parentWQ: o.parent.getWorldQuaternion(new THREE.Quaternion()),
      worldPos: o.getWorldPosition(new THREE.Vector3()),
      parentWM: o.parent.matrixWorld.clone(),
    };
  });
  // height from the skeleton (head top vs. shoe soles) - mesh bounds would include hats
  const top = (rest.HeadTop_End || rest.Head).worldPos.y + (rest.HeadTop_End ? 0 : 0.12 * (rest.Hips.worldPos.y / 0.95));
  const bottom = new THREE.Box3().setFromObject(scene).min.y;
  const height = top - bottom;
  return { kind, gltf, scene, rest, scale: 1.78 / height, yOffset: -bottom * (1.78 / height) };
}

/** world-space-delta retarget: works across rigs with different bone axes as long as both rest in a T-pose */
function retarget(clip, S, T) {
  const tracks = [];
  for (const tr of clip.tracks) {
    const dot = tr.name.lastIndexOf('.');
    const node = tr.name.slice(0, dot), prop = tr.name.slice(dot + 1);
    const key = norm(node);
    if (SKIP_TRACK.test(key)) continue;
    const s = S.rest[key], t = T.rest[key];
    if (!s || !t) continue;
    if (prop === 'quaternion') {
      const A = t.parentWQ.clone().invert().multiply(s.parentWQ);
      const B = s.localQ.clone().invert().multiply(s.parentWQ.clone().invert()).multiply(t.parentWQ).multiply(t.localQ);
      const out = new Float32Array(tr.values.length);
      const q = new THREE.Quaternion();
      for (let i = 0; i < tr.values.length; i += 4) {
        q.fromArray(tr.values, i);
        q.premultiply(A).multiply(B);
        q.toArray(out, i);
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(t.name + '.quaternion', tr.times, out));
    } else if (prop === 'position' && key === 'Hips') {
      // keep the vertical bob only (animations play in place), scaled to the target's leg length
      const ratio = t.worldPos.y / s.worldPos.y;
      const inv = t.parentWM.clone().invert();
      const out = new Float32Array(tr.values.length);
      const p = new THREE.Vector3();
      for (let i = 0; i < tr.values.length; i += 3) {
        p.fromArray(tr.values, i).applyMatrix4(s.parentWM);
        const dy = (p.y - s.worldPos.y) * ratio;
        p.copy(t.worldPos).setY(t.worldPos.y + dy).applyMatrix4(inv);
        p.toArray(out, i);
      }
      tracks.push(new THREE.VectorKeyframeTrack(t.name + '.position', tr.times, out));
    }
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

// ------------------------------------------------------------------ instances
function pickBase(look) {
  if (look.cop || look.vest || look.hat === 'helmet') return 'soldier';
  return look.sex === 'f' ? 'female' : 'male';
}

const tmpColor = new THREE.Color();
function skinTint(hex) {
  // the textured skin is a light tone; multiply it towards the requested complexion
  tmpColor.setHex(hex);
  const l = (tmpColor.r + tmpColor.g + tmpColor.b) / 3;
  return new THREE.Color().setRGB(Math.min(1, tmpColor.r / 0.85), Math.min(1, tmpColor.g / 0.7), Math.min(1, tmpColor.b / 0.6)).lerp(new THREE.Color(1, 1, 1), 0.15 * (1 - l));
}

/**
 * The female model is a single textured mesh, so clothes can't be recoloured per part. Instead the shader
 * re-hues saturated yellows/reds (trousers, headphones, glasses) and tints the grey top - skin is left alone.
 * Parameters ride in the material's own colour uniforms (diffuse = hue shift / saturation / value,
 * emissive = top tint) so every instance shares one shader program.
 */
const OUTFITS = [];
for (const hue of [0, 0.3, 0.45, 0.55, 0.62, 0.78, 0.86, 0.95]) for (const top of [0x808080, 0xb04040, 0x4060b0, 0x40a060, 0xe0e0e0, 0x303030]) OUTFITS.push([hue, top, 0.6 + Math.random() * 0.45, 0.6 + Math.random() * 0.4]);

function outfitShader(m, outfit) {
  const [hue, top, sat, val] = outfit;
  m.color.setRGB(hue, sat, val, THREE.LinearSRGBColorSpace);
  m.emissive.setHex(top);
  m.customProgramCacheKey = () => 'outfit-hue';
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
vec3 hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * clamp(p - 1.0, 0.0, 1.0) * c.y + c.z * (1.0 - c.y);
}`)
      .replace('#include <map_fragment>', `
vec4 sampledDiffuseColor = texture2D( map, vMapUv );
vec3 c = sampledDiffuseColor.rgb;
vec3 hsv = rgb2hsv(c);
float yellow = smoothstep(0.55, 0.7, hsv.y) * smoothstep(0.25, 0.35, hsv.z) * (1.0 - smoothstep(0.03, 0.055, abs(hsv.x - 0.15)));
float red = smoothstep(0.7, 0.85, hsv.y) * max(1.0 - smoothstep(0.0, 0.035, hsv.x), smoothstep(0.96, 0.99, hsv.x));
float sel = max(yellow, red);
vec3 shifted = hsv2rgb(vec3(fract(hsv.x + diffuse.r), clamp(hsv.y * diffuse.g, 0.0, 1.0), hsv.z * diffuse.b));
c = mix(c, shifted, sel);
float grey = (1.0 - smoothstep(0.06, 0.12, hsv.y)) * smoothstep(0.1, 0.16, hsv.z) * (1.0 - smoothstep(0.55, 0.7, hsv.z));
vec3 tint = rgb2hsv(emissive);
c = mix(c, hsv2rgb(vec3(tint.x, tint.y * 0.75, hsv.z * (0.6 + tint.z * 0.8))), grey);
diffuseColor = vec4(c, opacity * sampledDiffuseColor.a);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = vec3(0.0);');
  };
}

// materials are shared between everyone wearing the same colours: fewer state changes when drawing crowds
const MAT_CACHE = new Map();
function cachedMaterial(key, make) {
  let m = MAT_CACHE.get(key);
  if (!m) { m = make(); m.userData.shared = true; MAT_CACHE.set(key, m); }
  return m;
}

function styleMaterials(model, kind, look) {
  const mats = [];
  const outfit = kind === 'female' ? pick(OUTFITS) : null;
  const hatCol = pick([0xffffff, 0x8a8a8a, 0x5a4a3a, 0x3a3a3a]);
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    o.frustumCulled = false; // culled per person in Game.characterLod
    const n = o.material.name || o.name;
    if (/Teeth/.test(n)) { o.visible = false; return; }
    if (/Beard/.test(n) && !(look.facial === 'beard' || look.facial === 'stubble' || look.facial === 'mustache')) o.visible = false;
    if (/Headwear/.test(n) && !look.hat) o.visible = false;
    let key = kind + '|' + n, setup = null;
    if (kind === 'male') {
      if (/Outfit_Top/.test(n)) { key += look.topColor; setup = (m) => { m.map = null; m.color.setHex(look.topColor ?? 0x777777); }; }
      else if (/Outfit_Bottom/.test(n)) { key += look.bottomColor; setup = (m) => { m.map = null; m.color.setHex(look.bottomColor ?? 0x333344); }; }
      else if (/Footwear/.test(n)) { key += look.shoes; setup = (m) => { m.map = null; m.color.setHex(look.shoes ?? 0x222222); }; }
      else if (/Headwear/.test(n)) { key += hatCol; setup = (m) => m.color.setHex(hatCol); }
      else if (/Skin|Body/.test(n)) { key += look.skin; setup = (m) => m.color.copy(skinTint(look.skin ?? 0xd8a888)); }
      else if (/Beard/.test(n)) { key += look.hair; setup = (m) => m.color.setHex(look.hair ?? 0x2a1a10).multiplyScalar(1.4); }
    } else if (kind === 'female') {
      key += outfit.join(',');
      setup = (m) => outfitShader(m, outfit);
    } else {
      key += look.cop ? 'cop' : 'army';
      setup = (m) => m.color.setHex(look.cop ? 0xb8c4e8 : 0xa8b48a);
    }
    o.material = cachedMaterial(key, () => {
      const m = o.material.clone();
      m.metalness = 0;
      m.roughness = Math.max(0.55, m.roughness ?? 0.8);
      if (setup) setup(m);
      m.needsUpdate = true;
      return m;
    });
  });
  return mats;
}

export function createCharacter(look) {
  const kind = pickBase(look);
  const base = BASES[kind];
  const model = skeletonClone(base.scene);
  model.scale.multiplyScalar(base.scale);
  model.position.y = base.yOffset; // (the clone keeps the base's facing fix)
  const mats = styleMaterials(model, kind, look);
  // the clone gives every sub-mesh its own Skeleton; meshes skinned to the same bones share one, so the
  // bone texture is computed and uploaded once per person instead of once per piece of clothing
  const skeletons = new Map(), eyes = [];
  model.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    if (/Eye/.test(o.material.name || o.name)) eyes.push(o);
    const key = o.skeleton.bones.map((b) => b.id).join(',');
    if (!skeletons.has(key)) skeletons.set(key, o.skeleton);
    else { o.skeleton.dispose(); o.skeleton = skeletons.get(key); }
  });

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  body.add(model);
  root.scale.setScalar(look.height || 1);

  const b = {};
  model.traverse((o) => { if (o.isBone) b[norm(o.name)] = o; });

  const mixer = new THREE.AnimationMixer(model);
  const act = {};
  for (const name of ['Idle', 'Walk', 'Run']) {
    const a = mixer.clipAction(base.clips[name]);
    a.play();
    a.setEffectiveWeight(name === 'Idle' ? 1 : 0);
    if (name !== 'Idle') a.setEffectiveTimeScale(0);
    act[name] = a;
  }
  act.Idle.time = Math.random() * base.clips.Idle.duration;

  const weaponMount = new THREE.Group();
  root.add(weaponMount);

  return {
    real: true, kind, root, body, model, b, mixer, act, weaponMount, look, mats, eyes, skeletons: [...skeletons.values()],
    hips: b.Hips, neck: b.Head, mesh: model,
    phase: Math.random(), t: Math.random() * 100, fall: 0, fallDir: -1,
    deathPose: Math.floor(Math.random() * 3), flinch: 0, flinchSide: 0, recoil: 0,
    crouch: 0, lod: 0, acc: 0, hidden: false,
  };
}

export function disposeCharacter(h) {
  h.mixer.stopAllAction();
  h.mixer.uncacheRoot(h.model);
  for (const s of h.skeletons) s.dispose();
}

// ------------------------------------------------------------------ posing helpers
/** rotate `bone` so the segment towards `child` points along worldDir (weight 0..1) */
function pointBone(bone, child, worldDir, w = 1) {
  if (!bone || !child) return;
  bone.getWorldPosition(_v1);
  child.getWorldPosition(_v2);
  _v2.sub(_v1);
  if (_v2.lengthSq() < 1e-10) return;
  _v2.normalize();
  _q1.setFromUnitVectors(_v2, worldDir);
  if (w < 1) _q1.slerp(_q3.identity(), 1 - w);
  bone.getWorldQuaternion(_q2);
  _q2.premultiply(_q1);
  bone.parent.getWorldQuaternion(_q3);
  bone.quaternion.copy(_q3.invert().multiply(_q2));
  bone.updateMatrixWorld(true);
}

function rotateBoneWorld(bone, axis, angle) {
  if (!bone || Math.abs(angle) < 1e-4) return;
  _q1.setFromAxisAngle(axis, angle);
  bone.getWorldQuaternion(_q2);
  _q2.premultiply(_q1);
  bone.parent.getWorldQuaternion(_q3);
  bone.quaternion.copy(_q3.invert().multiply(_q2));
  bone.updateMatrixWorld(true);
}

/** analytic two-bone IK: put the hand at `target`, bending the elbow towards `pole` */
function ik(upper, fore, hand, target, pole) {
  if (!upper || !fore || !hand) return;
  const S = upper.getWorldPosition(new THREE.Vector3());
  const E = fore.getWorldPosition(new THREE.Vector3());
  const H = hand.getWorldPosition(new THREE.Vector3());
  const a = S.distanceTo(E), c = E.distanceTo(H);
  const toT = target.clone().sub(S);
  const d = clamp(toT.length(), 0.05, a + c - 0.002);
  toT.normalize();
  const cosA = clamp((a * a + d * d - c * c) / (2 * a * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const p = pole.clone().addScaledVector(toT, -pole.dot(toT));
  if (p.lengthSq() < 1e-6) p.set(0, -1, 0);
  p.normalize();
  const elbow = S.clone().addScaledVector(toT, a * cosA).addScaledVector(p, a * sinA);
  pointBone(upper, fore, elbow.sub(S).normalize());
  const E2 = fore.getWorldPosition(new THREE.Vector3());
  const hand2 = S.clone().addScaledVector(toT, d).sub(E2).normalize();
  pointBone(fore, hand, hand2);
}

// limb directions in the character's own frame: +x left, +y up, +z forward
const POSES = {
  drive: { lUp: [0.12, -0.55, 0.83], lFo: [-0.12, -0.15, 1], rUp: [-0.12, -0.55, 0.83], rFo: [0.12, -0.15, 1], lTh: [0.12, -0.05, 1], lSh: [0, -1, 0.12], rTh: [-0.12, -0.05, 1], rSh: [0, -1, 0.12] },
  sit: { lUp: [0.1, -0.9, 0.35], lFo: [0, -0.35, 1], rUp: [-0.1, -0.9, 0.35], rFo: [0, -0.35, 1], lTh: [0.08, -0.05, 1], lSh: [0, -1, 0.1], rTh: [-0.08, -0.05, 1], rSh: [0, -1, 0.1] },
  handsup: { lUp: [0.55, 0.85, 0.1], lFo: [0.05, 1, 0.1], rUp: [-0.55, 0.85, 0.1], rFo: [-0.05, 1, 0.1] },
  cower: { lUp: [0.35, 0.75, 0.55], lFo: [-0.7, 0.35, 0.2], rUp: [-0.35, 0.75, 0.55], rFo: [0.7, 0.35, 0.2], lTh: [0.2, 0.25, 1], lSh: [0, -1, -0.35], rTh: [-0.2, 0.25, 1], rSh: [0, -1, -0.35] },
  down: { lUp: [0.35, 0.6, 0.7], lFo: [-0.5, 0.6, 0.3], rUp: [-0.35, 0.6, 0.7], rFo: [0.5, 0.6, 0.3], lTh: [0.15, -0.4, 0.9], lSh: [0, -1, -0.6], rTh: [-0.15, -0.5, 0.85], rSh: [0, -1, -0.5] },
  dead0: { lUp: [0.95, 0.3, 0], lFo: [0.8, 0.6, 0], rUp: [-0.95, 0.25, 0.1], rFo: [-0.9, -0.2, 0.2], lTh: [0.2, -1, 0.05], lSh: [0.15, -1, -0.15], rTh: [-0.12, -1, 0.1], rSh: [-0.1, -1, 0] },
  dead1: { lUp: [0.4, 0.9, 0.1], lFo: [0.2, 1, 0.2], rUp: [-0.7, -0.5, 0.5], rFo: [-0.3, -0.3, 1], lTh: [0.1, -0.7, 0.7], lSh: [0.1, -1, -0.5], rTh: [-0.15, -1, 0], rSh: [-0.15, -1, 0] },
  dead2: { lUp: [0.6, -0.8, 0.1], lFo: [0.3, -1, 0.3], rUp: [-0.6, -0.8, 0.1], rFo: [-0.3, -1, 0.3], lTh: [0.3, -1, 0], lSh: [0.35, -1, 0], rTh: [-0.05, -0.8, 0.6], rSh: [-0.05, -1, -0.3] },
};
const LIMBS = [['lUp', 'LeftArm', 'LeftForeArm'], ['lFo', 'LeftForeArm', 'LeftHand'], ['rUp', 'RightArm', 'RightForeArm'], ['rFo', 'RightForeArm', 'RightHand'],
  ['lTh', 'LeftUpLeg', 'LeftLeg'], ['lSh', 'LeftLeg', 'LeftFoot'], ['rTh', 'RightUpLeg', 'RightLeg'], ['rSh', 'RightLeg', 'RightFoot']];

function applyPose(h, pose, bodyQ, w = 1) {
  const dir = new THREE.Vector3();
  for (const [k, bone, child] of LIMBS) {
    const d = pose[k];
    if (!d) continue;
    dir.set(d[0], d[1], d[2]).normalize().applyQuaternion(bodyQ);
    pointBone(h.b[bone], h.b[child], dir, w);
  }
}

// ------------------------------------------------------------------ per-frame animation
const WALK_SPEED = 1.45, RUN_SPEED = 5.2;

/**
 * o: { speed, aim, aimDir (world), aimPitch, twoHanded, punch, throwing, idle, state, dead }
 * state: 'normal' | 'drive' | 'dead' | 'down' | 'handsup' | 'cower' | 'sit'
 */
export function animateCharacter(h, dt, o) {
  const st = o.state || 'normal';
  h.t += dt;
  if (h.hidden) {
    // off-screen: skip the skeleton entirely, but keep falls/crouches progressing
    h.acc += dt;
    const target = st === 'dead' || st === 'down' ? 1 : 0;
    h.fall = damp(h.fall, target, target ? 6 : 5, dt);
    h.body.rotation.x = h.fallDir * h.fall * (Math.PI / 2);
    h.body.position.y = h.fall * 0.12;
    return;
  }
  h.flinch = Math.max(0, h.flinch - dt * 4);
  h.recoil = Math.max(0, h.recoil - dt * 9);

  // ---- locomotion mocap, blended by speed and phase-locked so feet don't slide
  const moving = st === 'normal' ? (o.speed || 0) : 0;
  const idleW = clamp(1 - moving / 1.0, 0, 1);
  const runW = clamp((moving - 2.6) / 2.2, 0, 1);
  const walkW = (1 - idleW) * (1 - runW);
  const stride = THREE.MathUtils.lerp(WALK_SPEED * h.act.Walk.getClip().duration, RUN_SPEED * h.act.Run.getClip().duration, runW);
  h.phase = (h.phase + (moving * dt) / Math.max(0.5, stride)) % 1;
  h.act.Idle.setEffectiveWeight(idleW);
  h.act.Walk.setEffectiveWeight(walkW);
  h.act.Run.setEffectiveWeight(runW * (1 - idleW));
  h.act.Walk.time = h.phase * h.act.Walk.getClip().duration;
  h.act.Run.time = h.phase * h.act.Run.getClip().duration;
  h.act.Idle.setEffectiveTimeScale(st === 'dead' ? 0 : 1);
  // distant characters animate at a lower rate
  h.acc += dt;
  const step = h.lod > 1 ? 0.1 : h.lod > 0 ? 0.033 : 0;
  if (h.acc >= step) { h.mixer.update(h.acc); h.acc = 0; }
  h.root.updateMatrixWorld(true);

  // ---- falling over / crouching
  const target = st === 'dead' || st === 'down' ? 1 : 0;
  h.fall = damp(h.fall, target, target ? 6 : 5, dt);
  const crouch = st === 'sit' ? 0.43 : st === 'cower' ? 0.42 : 0;
  h.crouch = damp(h.crouch, crouch, 10, dt);
  h.body.rotation.x = h.fallDir * h.fall * (Math.PI / 2);
  h.body.position.y = h.fall * 0.12 - h.crouch * (1 - h.fall);
  h.body.updateMatrixWorld(true);

  if (h.lod > 1 && st === 'normal' && !o.aim && !o.punch) { placeWeapon(h, o, null); return; }

  const bodyQ = h.body.getWorldQuaternion(new THREE.Quaternion());
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(bodyQ);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(bodyQ);
  const left = new THREE.Vector3(1, 0, 0).applyQuaternion(bodyQ);
  const b = h.b;
  let aimDir = null;

  // relaxed civilian stance: the soldier's idle is a wide, bent-knee ready stance
  if (st === 'normal' && h.kind !== 'soldier' && idleW > 0.05 && !o.aim) {
    applyPose(h, { lTh: [0.05, -1, 0.04], lSh: [0, -1, -0.03], rTh: [-0.05, -1, 0.02], rSh: [0, -1, -0.03] }, bodyQ, idleW * 0.7);
  }

  if (st === 'drive') {
    applyPose(h, POSES.drive, bodyQ);
    if (o.dead) { rotateBoneWorld(b.Head, left, 0.6); rotateBoneWorld(b.Spine2, fwd, 0.25); }
  } else if (st === 'sit') applyPose(h, POSES.sit, bodyQ, 1 - h.fall);
  else if (st === 'handsup') applyPose(h, POSES.handsup, bodyQ);
  else if (st === 'cower') applyPose(h, POSES.cower, bodyQ);
  else if (st === 'down') applyPose(h, POSES.down, bodyQ, Math.min(1, h.fall * 1.5));
  else if (st === 'dead') applyPose(h, POSES['dead' + h.deathPose], bodyQ, Math.min(1, h.fall * 1.3));
  else {
    const rS = b.RightArm.getWorldPosition(new THREE.Vector3());
    const lS = b.LeftArm.getWorldPosition(new THREE.Vector3());
    const head = b.Head.getWorldPosition(new THREE.Vector3());
    const right = left.clone().negate(), down = up.clone().negate();
    if (o.aim) {
      aimDir = o.aimDir ? o.aimDir.clone() : new THREE.Vector3().copy(fwd).multiplyScalar(Math.cos(o.aimPitch || 0)).addScaledVector(UP, Math.sin(o.aimPitch || 0)).normalize();
      // look along the gun: bend the upper spine and tilt the head
      const pitch = Math.asin(clamp(aimDir.y, -1, 1));
      rotateBoneWorld(b.Spine1, left, -pitch * 0.25);
      rotateBoneWorld(b.Spine2, left, -pitch * 0.25);
      if (o.twoHanded) rotateBoneWorld(b.Spine2, UP, 0.25);
      rotateBoneWorld(b.Head, left, -pitch * 0.3);
      const rS2 = b.RightArm.getWorldPosition(new THREE.Vector3());
      const chest = b.Spine2.getWorldPosition(new THREE.Vector3()).lerp(rS2, 0.55);
      let tR, tL;
      if (o.twoHanded) {
        tR = chest.clone().addScaledVector(aimDir, 0.3).addScaledVector(right, 0.04).addScaledVector(down, 0.04);
        tL = tR.clone().addScaledVector(aimDir, 0.42).addScaledVector(down, 0.03);
      } else {
        tR = rS2.clone().addScaledVector(aimDir, 0.56).addScaledVector(right, -0.08);
        tL = tR.clone().addScaledVector(aimDir, -0.04).addScaledVector(left, 0.04).addScaledVector(down, 0.05);
      }
      tR.addScaledVector(aimDir, -h.recoil * 0.07).addScaledVector(UP, h.recoil * 0.04);
      ik(b.RightArm, b.RightForeArm, b.RightHand, tR, right.clone().add(down).add(fwd.clone().multiplyScalar(-0.3)));
      ik(b.LeftArm, b.LeftForeArm, b.LeftHand, tL, left.clone().multiplyScalar(0.4).add(down));
    } else if (o.punch > 0) {
      const p = Math.sin(o.punch * Math.PI);
      if (o.throwing) {
        const t = rS.clone().addScaledVector(up, 0.25 + 0.2 * p).addScaledVector(fwd, -0.35 + 0.8 * (1 - o.punch));
        ik(b.RightArm, b.RightForeArm, b.RightHand, t, right.clone().add(down));
      } else {
        rotateBoneWorld(b.Spine1, UP, 0.35 * p);
        const t = rS.clone().addScaledVector(fwd, 0.2 + 0.42 * p).addScaledVector(up, 0.08).addScaledVector(left, 0.08 * p);
        ik(b.RightArm, b.RightForeArm, b.RightHand, t, right.clone().add(down));
        ik(b.LeftArm, b.LeftForeArm, b.LeftHand, lS.clone().addScaledVector(fwd, 0.28).addScaledVector(down, 0.1).addScaledVector(right, 0.08), left.clone().add(down));
      }
    } else if (o.idle && moving < 1.6) {
      const t = h.t;
      switch (o.idle) {
        case 'phone':
          rotateBoneWorld(b.Head, left, 0.45);
          ik(b.RightArm, b.RightForeArm, b.RightHand, head.clone().addScaledVector(fwd, 0.3).addScaledVector(down, 0.32).addScaledVector(left, 0.05), right.clone().add(down));
          break;
        case 'talk': {
          const s1 = Math.sin(t * 2.3), s2 = Math.sin(t * 1.7 + 1);
          ik(b.RightArm, b.RightForeArm, b.RightHand, rS.clone().addScaledVector(fwd, 0.3 + s1 * 0.06).addScaledVector(down, 0.32 - s2 * 0.06).addScaledVector(right, 0.05), right.clone().add(down));
          ik(b.LeftArm, b.LeftForeArm, b.LeftHand, lS.clone().addScaledVector(fwd, 0.25 + s2 * 0.05).addScaledVector(down, 0.38 + s1 * 0.04), left.clone().add(down));
          rotateBoneWorld(b.Head, UP, Math.sin(t * 0.8) * 0.25);
          break;
        }
        case 'smoke': {
          const p = Math.max(0, Math.sin(t * 0.9)) ** 6;
          const mouth = head.clone().addScaledVector(fwd, 0.12).addScaledVector(down, 0.06);
          const rest = rS.clone().addScaledVector(down, 0.45).addScaledVector(fwd, 0.12);
          ik(b.RightArm, b.RightForeArm, b.RightHand, rest.lerp(mouth, p), right.clone().add(down));
          break;
        }
        case 'crossed':
          ik(b.RightArm, b.RightForeArm, b.RightHand, lS.clone().addScaledVector(down, 0.3).addScaledVector(fwd, 0.18).addScaledVector(right, 0.06), right.clone().add(down));
          ik(b.LeftArm, b.LeftForeArm, b.LeftHand, rS.clone().addScaledVector(down, 0.33).addScaledVector(fwd, 0.15).addScaledVector(left, 0.06), left.clone().add(down));
          break;
        case 'look':
          rotateBoneWorld(b.Head, UP, Math.sin(t * 0.45) * 0.6);
          break;
      }
    }
  }

  // hit reaction
  if (h.flinch > 0.01) {
    rotateBoneWorld(b.Spine1, left, -h.flinch * 0.3);
    rotateBoneWorld(b.Spine1, UP, h.flinch * 0.3 * h.flinchSide);
    rotateBoneWorld(b.Head, left, -h.flinch * 0.25);
  }
  placeWeapon(h, o, aimDir);
}

/** keep the held weapon in the right hand, pointing where the arm (or the aim) points */
function placeWeapon(h, o, aimDir) {
  const wm = h.weaponMount;
  if (!wm.children.length || !wm.children.some((c) => c.visible)) return;
  const hand = h.b.RightHand, fore = h.b.RightForeArm;
  const hp = hand.getWorldPosition(_v1);
  const fp = fore.getWorldPosition(_v2);
  const dir = aimDir ? _v3.copy(aimDir) : _v3.copy(hp).sub(fp).normalize();
  const pos = _v4.copy(hp).addScaledVector(dir, 0.06);
  const up = UP.clone().addScaledVector(dir, -dir.dot(UP));
  if (up.lengthSq() < 1e-4) up.set(0, 0, 1);
  up.normalize();
  const xAxis = new THREE.Vector3().crossVectors(up, dir).normalize();
  _m1.makeBasis(xAxis, up, dir);
  _q1.setFromRotationMatrix(_m1);
  h.root.getWorldQuaternion(_q2);
  wm.quaternion.copy(_q2.invert().multiply(_q1));
  if (aimDir && h.recoil > 0) wm.rotateX(-h.recoil * 0.25);
  h.root.worldToLocal(pos);
  wm.position.copy(pos);
  wm.scale.setScalar(1 / h.root.scale.x);
}
