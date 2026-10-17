import * as THREE from 'three';
import { rand, rayCylinder, raySphere, rayAABB, chance } from '../utils.js';
import { GRAVITY } from '../config.js';

export const WEAPONS = {
  fist: { id: 'fist', name: 'Fist', slot: 1, melee: true, damage: 14, rate: 0.42 },
  pistol: { id: 'pistol', name: 'Pistol', slot: 2, damage: 30, rate: 0.18, clip: 17, reload: 1.1, spread: 0.006, range: 160, sound: 'pistol', pickup: 51, recoil: 0.018, kick: 0.045, shake: 0.22, knock: 0.9, fov: 2, flash: 1, shell: 'small' },
  uzi: { id: 'uzi', name: 'Micro SMG', slot: 3, damage: 17, rate: 0.065, clip: 50, reload: 1.4, spread: 0.032, range: 120, auto: true, sound: 'uzi', pickup: 150, recoil: 0.006, driveBy: true, kick: 0.018, shake: 0.14, knock: 0.6, fov: 0.7, flash: 0.8, shell: 'small' },
  shotgun: { id: 'shotgun', name: 'Pump Shotgun', slot: 4, damage: 14, pellets: 9, rate: 0.85, clip: 8, reload: 2.0, spread: 0.07, range: 60, sound: 'shotgun', pickup: 24, twoHanded: true, recoil: 0.06, kick: 0.12, shake: 0.65, knock: 1.6, fov: 6, flash: 1.9, shell: 'shell' },
  ak: { id: 'ak', name: 'Assault Rifle', slot: 5, damage: 34, rate: 0.1, clip: 30, reload: 1.7, spread: 0.013, range: 220, auto: true, sound: 'ak', pickup: 120, twoHanded: true, recoil: 0.012, kick: 0.035, shake: 0.24, knock: 1.4, fov: 1.4, flash: 1.3, shell: 'rifle' },
  minigun: { id: 'minigun', name: 'Minigun', slot: 6, damage: 26, rate: 0.035, noReload: true, spread: 0.03, range: 180, auto: true, sound: 'minigun', pickup: 500, twoHanded: true, recoil: 0.004, spinUp: 0.35, kick: 0.012, shake: 0.2, knock: 1.1, fov: 0.5, flash: 1.1, shell: 'rifle' },
  rpg: { id: 'rpg', name: 'Rocket Launcher', slot: 7, projectile: 'rocket', damage: 260, radius: 8, rate: 1.0, clip: 1, reload: 1.4, sound: 'rpg', pickup: 5, twoHanded: true, recoil: 0.08, kick: 0.12, shake: 0.7, fov: 7, flash: 2.4 },
  grenade: { id: 'grenade', name: 'Grenades', slot: 8, projectile: 'grenade', damage: 200, radius: 7.5, rate: 0.9, noReload: true, pickup: 8, thrown: true },
};
export const WEAPON_ORDER = ['fist', 'pistol', 'uzi', 'shotgun', 'ak', 'minigun', 'rpg', 'grenade'];

// ------------------------------------------------------------------ models
const M = {
  black: new THREE.MeshLambertMaterial({ color: 0x1a1a1a }),
  metal: new THREE.MeshPhongMaterial({ color: 0x3a3c40, shininess: 60 }),
  wood: new THREE.MeshLambertMaterial({ color: 0x7a4a22 }),
  olive: new THREE.MeshLambertMaterial({ color: 0x4a5a2a }),
  steel: new THREE.MeshPhongMaterial({ color: 0x8a8c90, shininess: 90 }),
};
for (const m of Object.values(M)) m.userData.shared = true;

function buildWeaponModel(id) {
  const g = new THREE.Group();
  const box = (w, h, d, mat, x, y, z, rx = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    g.add(m);
    return m;
  };
  let muzzle = 0.2;
  switch (id) {
    case 'pistol':
      box(0.04, 0.11, 0.06, M.black, 0, -0.06, -0.01, 0.2);
      box(0.045, 0.055, 0.21, M.metal, 0, 0.0, 0.06);
      muzzle = 0.17; break;
    case 'uzi':
      box(0.05, 0.08, 0.26, M.black, 0, 0, 0.06);
      box(0.035, 0.16, 0.045, M.black, 0, -0.1, 0.02);
      box(0.02, 0.02, 0.06, M.metal, 0, 0.01, 0.22);
      muzzle = 0.25; break;
    case 'shotgun':
      box(0.05, 0.05, 0.72, M.metal, 0, 0.02, 0.22);
      box(0.06, 0.06, 0.24, M.wood, 0, -0.03, 0.28);
      box(0.05, 0.1, 0.32, M.wood, 0, -0.04, -0.2);
      muzzle = 0.58; break;
    case 'ak':
      box(0.05, 0.09, 0.5, M.metal, 0, 0, 0.08);
      box(0.04, 0.18, 0.07, M.black, 0, -0.12, 0.12, 0.3);
      box(0.05, 0.1, 0.3, M.wood, 0, -0.03, -0.3);
      box(0.05, 0.06, 0.2, M.wood, 0, -0.02, 0.32);
      box(0.02, 0.02, 0.2, M.black, 0, 0.02, 0.48);
      muzzle = 0.58; break;
    case 'minigun': {
      box(0.16, 0.16, 0.4, M.metal, 0, 0, -0.05);
      const barrels = new THREE.Group();
      barrels.position.z = 0.35;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.6, 5).rotateX(Math.PI / 2), M.steel);
        b.position.set(Math.cos(a) * 0.045, Math.sin(a) * 0.045, 0);
        barrels.add(b);
      }
      barrels.name = 'barrels';
      g.add(barrels);
      box(0.04, 0.12, 0.04, M.black, 0, 0.12, -0.05);
      muzzle = 0.68; break;
    }
    case 'rpg': {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.1, 10).rotateX(Math.PI / 2), M.olive);
      t.position.set(0, 0.08, 0.1);
      g.add(t);
      const w = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.25, 8).rotateX(Math.PI / 2), M.olive);
      w.position.set(0, 0.08, 0.76);
      g.add(w);
      box(0.04, 0.12, 0.05, M.black, 0, -0.04, 0.0);
      muzzle = 0.7; break;
    }
    case 'grenade': {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), M.olive);
      s.position.z = 0.02;
      g.add(s);
      box(0.02, 0.04, 0.03, M.metal, 0, 0.06, 0.02);
      muzzle = 0.05; break;
    }
    default:
      break;
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.geometry.userData.shared = true; } });
  const mz = new THREE.Object3D();
  mz.name = 'muzzle';
  mz.position.z = muzzle;
  g.add(mz);
  return g;
}

// one template per weapon; instances are clones that share geometry + materials
const templates = {};
export function createWeaponModel(id) {
  if (!templates[id]) templates[id] = buildWeaponModel(id);
  const m = templates[id].clone();
  m.scale.setScalar(1.3); // a touch oversized so guns read clearly in third person
  m.userData.muzzle = m.getObjectByName('muzzle');
  m.userData.barrels = m.getObjectByName('barrels') || null;
  return m;
}

// ------------------------------------------------------------------ combat system
const _v = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Combat {
  constructor(game) {
    this.game = game;
    this.projectiles = [];
    this.rocketGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.6, 8).rotateX(Math.PI / 2);
    this.grenadeGeo = new THREE.SphereGeometry(0.08, 8, 6);
    this.shellGeo = new THREE.CylinderGeometry(0.09, 0.09, 1.2, 6).rotateX(Math.PI / 2);
    this.shellMat = new THREE.MeshBasicMaterial({ color: 0xffd080, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    this.mgDef = { id: 'mg', name: 'Coax MG', damage: 30, rate: 0.085, spread: 0.018, range: 220, auto: true, sound: 'mg', knock: 1.3, flash: 1.1 };
  }

  /** tank main gun round */
  spawnShell(shooter, origin, dir, vehicle) {
    const g = this.game;
    const mesh = new THREE.Mesh(this.shellGeo, this.shellMat);
    mesh.position.copy(origin);
    mesh.lookAt(_v.copy(origin).add(dir));
    g.scene.add(mesh);
    this.projectiles.push({ kind: 'shell', mesh, pos: origin.clone(), vel: dir.clone().multiplyScalar(130), life: 3, shooter, ignoreVehicle: vehicle });
  }

  spreadDir(dir, s, out = new THREE.Vector3()) {
    out.copy(dir);
    if (s <= 0) return out;
    _r.crossVectors(dir, UP);
    if (_r.lengthSq() < 1e-6) _r.set(1, 0, 0);
    _r.normalize();
    _u.crossVectors(_r, dir).normalize();
    const a = Math.random() * Math.PI * 2, m = Math.sqrt(Math.random()) * s;
    out.addScaledVector(_r, Math.cos(a) * m).addScaledVector(_u, Math.sin(a) * m).normalize();
    return out;
  }

  /** nearest hit along a ray against world + all dynamic entities */
  raycastAll(o, d, maxT, ignore = null, ignoreVehicle = null) {
    const g = this.game;
    let best = maxT, hit = null;
    const wh = g.city.raycast(o.x, o.y, o.z, d.x, d.y, d.z, maxT);
    if (wh) { best = wh.t; hit = { type: wh.type, t: wh.t, nx: wh.nx, ny: wh.ny, nz: wh.nz }; }

    for (const v of g.vehicles) {
      if (v === ignoreVehicle) continue;
      const px = v.pos.x - o.x, py = v.pos.y - o.y, pz = v.pos.z - o.z;
      const t0 = px * d.x + py * d.y + pz * d.z;
      if (t0 < -v.hl - 1 || t0 > best + v.hl + 1) continue;
      const d2 = px * px + py * py + pz * pz - t0 * t0;
      if (d2 > (v.hl + 1.5) ** 2) continue;
      const t = v.raycast(o.x, o.y, o.z, d.x, d.y, d.z, best, rayAABB);
      if (t >= 0 && t < best) { best = t; hit = { type: 'vehicle', t, entity: v }; }
    }
    const testHuman = (h, type) => {
      if (h === ignore || h.dead && h.deadTime > 0.5 || h.vehicle) return;
      const px = h.pos.x - o.x, pz = h.pos.z - o.z;
      const t0 = px * d.x + pz * d.z;
      if (t0 < -2 || t0 > best + 2) return;
      let t;
      if (h.ragdoll || h.dead) t = rayCylinder(o.x, o.y, o.z, d.x, d.y, d.z, h.pos.x, h.pos.z, 0.7, h.pos.y, h.pos.y + 0.45, best);
      else t = rayCylinder(o.x, o.y, o.z, d.x, d.y, d.z, h.pos.x, h.pos.z, 0.32, h.pos.y, h.pos.y + 1.85, best);
      if (t >= 0 && t < best) {
        best = t;
        const y = o.y + d.y * t;
        hit = { type, t, entity: h, headshot: !h.ragdoll && y > h.pos.y + 1.52 };
      }
    };
    for (const p of g.peds) testHuman(p, 'ped');
    for (const dg of g.dogs) {
      if (dg.dead) continue;
      const t = raySphere(o.x, o.y, o.z, d.x, d.y, d.z, dg.pos.x, dg.pos.y + 0.45, dg.pos.z, 0.4, best);
      if (t >= 0 && t < best) { best = t; hit = { type: 'dog', t, entity: dg }; }
    }
    testHuman(g.player, 'player');
    if (g.props) {
      const ph = g.props.raycast(o, d, best);
      if (ph) { best = ph.t; hit = { type: 'prop', t: ph.t, entity: ph.prop }; }
    }
    const heli = g.police.heli;
    if (heli && !heli.crashed && ignore !== heli.gunner) {
      const t = raySphere(o.x, o.y, o.z, d.x, d.y, d.z, heli.pos.x, heli.pos.y, heli.pos.z, 2.6, best);
      if (t >= 0 && t < best) { best = t; hit = { type: 'heli', t, entity: heli }; }
    }
    if (hit) hit.point = new THREE.Vector3(o.x + d.x * hit.t, o.y + d.y * hit.t, o.z + d.z * hit.t);
    return hit;
  }

  /** fire weapon w from origin along dir (normalised). shooter: player or ped */
  fire(shooter, w, origin, dir, opts = {}) {
    const g = this.game;
    if (w.projectile === 'rocket') {
      this.spawnRocket(shooter, origin, dir);
    } else if (w.projectile === 'grenade') {
      this.spawnGrenade(shooter, origin, dir, opts.power ?? 1);
    } else {
      const pellets = w.pellets || 1;
      const spread = (w.spread || 0) * (opts.spreadMul ?? 1);
      const d = new THREE.Vector3();
      const pl = g.player;
      for (let i = 0; i < pellets; i++) {
        this.spreadDir(dir, spread, d);
        const hit = this.raycastAll(origin, d, w.range, shooter, opts.ignoreVehicle);
        const end = hit ? hit.point : _v.copy(origin).addScaledVector(d, w.range).clone();
        if (i < 4 || chance(0.4)) g.effects.tracer(origin, end, shooter.isPlayer ? 0xffd890 : 0xffb070, w.id === 'minigun' || w.id === 'ak' ? 1.2 : 1);
        if (hit) this.applyBulletHit(hit, w.damage * (opts.damageMul ?? 1), shooter, d, w);
        // enemy rounds cracking past your head
        if (!shooter.isPlayer && i === 0 && !pl.dead) {
          const hx = pl.pos.x - origin.x, hy = pl.pos.y + 1.6 - origin.y, hz = pl.pos.z - origin.z;
          const along = hx * d.x + hy * d.y + hz * d.z;
          const reach = hit ? hit.t : w.range;
          if (along > 4 && along < reach + 2) {
            const cx = origin.x + d.x * along - pl.pos.x, cy = origin.y + d.y * along - pl.pos.y - 1.6, cz = origin.z + d.z * along - pl.pos.z;
            if (cx * cx + cy * cy + cz * cz < 6 && !(hit && hit.type === 'player')) g.audio.whiz(_v.set(origin.x + d.x * along, 0, origin.z + d.z * along));
          }
        }
      }
      g.effects.muzzle(origin, dir, w.flash ?? 1);
    }
    g.audio.shot(opts.sound || (shooter.isCop && w.id === 'pistol' ? 'cop' : w.sound), origin, !!shooter.isPlayer);
    if (w.id !== 'grenade') g.alert(origin, 45, shooter);
    if (shooter.isPlayer) g.wanted.shotsFired(origin);
  }

  applyBulletHit(hit, dmg, shooter, d, w = null) {
    const g = this.game;
    const p = hit.point;
    const knock = w ? w.knock || 0 : 0;
    switch (hit.type) {
      case 'building':
      case 'ground':
        g.effects.impact(p, hit.nx, hit.ny, hit.nz, 'concrete');
        g.audio.impact(p, 'concrete');
        break;
      case 'prop':
        g.effects.sparks(p, 6, -d.x, 0.3, -d.z);
        g.audio.impact(p, 'metal');
        hit.entity.shot(d, dmg, shooter);
        break;
      case 'vehicle': {
        const v = hit.entity;
        g.effects.sparks(p, 8, -d.x, 0.3, -d.z);
        g.audio.impact(p, 'metal');
        if (shooter.isPlayer) g.hud.hitmarker(false, false);
        v.takeDamage(dmg * 0.11 * (v.def.armor ?? 1), shooter, g);
        // bullets through the windows can hit the occupants
        const local = p.y - v.pos.y;
        if (local > 0.28 + v.def.bodyH && chance(0.25)) {
          g.effects.glass(p, 8);
          g.audio.impact(p, 'glass');
          const occ = v.driver && !v.driver.isPlayer ? v.driver : null;
          if (occ) occ.takeDamage(dmg * 0.8, { attacker: shooter, dir: d, type: 'bullet' });
          else if (v.driver && v.driver.isPlayer && !shooter.isPlayer) v.driver.takeDamage(dmg * 0.35, { attacker: shooter, type: 'bullet' });
        }
        if (shooter.isPlayer) {
          if (v.isPolice) g.wanted.crime('shootCop', p);
          if (v.ai && v.driver && !v.driver.isPlayer) v.ai.panic = 12;
        }
        break;
      }
      case 'ped': {
        const ped = hit.entity;
        const wasDead = ped.dead;
        ped.takeDamage(hit.headshot ? dmg * 3 : dmg, { attacker: shooter, dir: d, type: 'bullet', point: p, headshot: hit.headshot, knock });
        g.audio.impact(p, 'flesh');
        if (shooter.isPlayer && !wasDead) g.hud.hitmarker(ped.dead, hit.headshot);
        break;
      }
      case 'player':
        hit.entity.takeDamage(dmg, { attacker: shooter, dir: d, type: 'bullet' });
        break;
      case 'dog':
        hit.entity.takeDamage(dmg, { dir: d });
        g.audio.impact(p, 'flesh');
        if (shooter.isPlayer) { g.hud.hitmarker(hit.entity.dead, false); g.wanted.crime('hurt', p); }
        break;
      case 'heli':
        g.effects.sparks(p, 8, -d.x, -d.y, -d.z);
        g.audio.impact(p, 'metal');
        if (shooter.isPlayer) g.hud.hitmarker(false, false);
        hit.entity.takeDamage(dmg, shooter);
        break;
    }
    if (shooter.isPlayer && g.cheats.explosiveAmmo) this.explode(p, 3.5, 70, shooter);
  }

  melee(shooter, dir, damage, superPunch = false) {
    const g = this.game;
    const o = shooter.pos;
    let hitSomething = false;
    const tryHit = (h) => {
      if (h === shooter || h.dead || h.vehicle) return;
      const dx = h.pos.x - o.x, dz = h.pos.z - o.z;
      const dd = Math.hypot(dx, dz);
      if (dd > 1.7 || Math.abs(h.pos.y - o.y) > 1.2) return;
      if (dd > 0.2 && (dx * dir.x + dz * dir.z) / dd < 0.35) return;
      hitSomething = true;
      const hd = new THREE.Vector3(dir.x, 0, dir.z).normalize();
      const wasDead = h.dead;
      h.takeDamage(superPunch ? 500 : damage, { attacker: shooter, dir: hd, type: 'melee', force: superPunch ? 26 : 0 });
      g.audio.punch(h.pos, superPunch ? 2 : 1);
      if (shooter.isPlayer) {
        g.rig.kick(0.015, (Math.random() - 0.5) * 0.02, 0, 0);
        g.cameraShake(superPunch ? 0.6 : 0.18);
        if (!wasDead) g.hud.hitmarker(h.dead, false);
      }
      if (superPunch) g.effects.dust(h.pos.clone().setY(1), 12);
    };
    for (const p of g.peds) tryHit(p);
    tryHit(g.player);
    if (superPunch) {
      for (const v of g.vehicles) {
        const dx = v.pos.x - o.x, dz = v.pos.z - o.z;
        if (Math.hypot(dx, dz) < v.hl + 1.2 && (dx * dir.x + dz * dir.z) > 0) {
          v.vx += dir.x * 18; v.vz += dir.z * 18; v.vy = 6; v.airborne = true;
          v.takeDamage(40, shooter, g);
          g.audio.crash(v.pos, 1.2);
          hitSomething = true;
        }
      }
    }
    if (!hitSomething) g.audio.thud(o, 0.15, 300);
    return hitSomething;
  }

  spawnRocket(shooter, origin, dir) {
    const g = this.game;
    const mesh = new THREE.Mesh(this.rocketGeo, M.olive);
    mesh.position.copy(origin);
    mesh.lookAt(_v.copy(origin).add(dir));
    g.scene.add(mesh);
    this.projectiles.push({ kind: 'rocket', mesh, pos: origin.clone(), vel: dir.clone().multiplyScalar(48), life: 5, shooter, ignoreVehicle: shooter.vehicle });
    g.effects.muzzle(origin, dir, 2);
  }

  spawnGrenade(shooter, origin, dir, power) {
    const g = this.game;
    const mesh = new THREE.Mesh(this.grenadeGeo, M.olive);
    mesh.position.copy(origin);
    mesh.castShadow = true;
    g.scene.add(mesh);
    const v = dir.clone().multiplyScalar(17 * power);
    v.y += 4.5;
    this.projectiles.push({ kind: 'grenade', mesh, pos: origin.clone(), vel: v, life: 2.4, shooter });
  }

  update(dt) {
    const g = this.game;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      let boom = p.life <= 0;
      if (p.kind === 'shell' && !boom) {
        p.vel.y -= 3 * dt;
        const step = p.vel.length() * dt;
        const d = _v.copy(p.vel).normalize().clone();
        const hit = this.raycastAll(p.pos, d, step, p.shooter, p.ignoreVehicle);
        if (hit) { p.pos.copy(hit.point).addScaledVector(d, -0.4); boom = true; }
        else p.pos.addScaledVector(p.vel, dt);
        p.mesh.lookAt(_v.copy(p.pos).add(d));
        if (Math.random() < 0.7) g.effects.trail(p.pos, false);
        if (p.pos.y < 0.05) boom = true;
      } else if (p.kind === 'rocket' && !boom) {
        const step = p.vel.length() * dt;
        const d = _v.copy(p.vel).normalize().clone();
        const hit = this.raycastAll(p.pos, d, step, p.shooter, p.ignoreVehicle);
        if (hit) { p.pos.copy(hit.point).addScaledVector(d, -0.3); boom = true; }
        else p.pos.addScaledVector(p.vel, dt);
        g.effects.trail(p.pos, true);
        if (p.pos.y < 0.05) boom = true;
      } else if (p.kind === 'grenade' && !boom) {
        p.vel.y -= GRAVITY * dt;
        const L = p.vel.length() * dt;
        if (L > 1e-4) {
          const d = _v.copy(p.vel).normalize();
          const wh = g.city.raycast(p.pos.x, p.pos.y, p.pos.z, d.x, d.y, d.z, L + 0.08, false);
          if (wh) {
            // reflect
            const vn = p.vel.x * wh.nx + p.vel.y * wh.ny + p.vel.z * wh.nz;
            p.vel.x -= 1.5 * vn * wh.nx; p.vel.y -= 1.5 * vn * wh.ny; p.vel.z -= 1.5 * vn * wh.nz;
            p.vel.multiplyScalar(0.6);
            if (Math.abs(vn) > 2) g.audio.thud(p.pos, 0.15, 500);
          } else p.pos.addScaledVector(p.vel, dt);
        }
        const gh = g.city.groundHeight(p.pos.x, p.pos.z) + 0.08;
        if (p.pos.y < gh) { p.pos.y = gh; p.vel.y = Math.abs(p.vel.y) * 0.35; p.vel.x *= 0.7; p.vel.z *= 0.7; }
        p.mesh.rotation.x += dt * 8;
        if (Math.random() < 0.3) g.effects.trail(p.pos, false);
      }
      p.mesh.position.copy(p.pos);
      if (boom) {
        g.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
        if (p.kind === 'shell') this.explode(p.pos.clone(), 7.5, 320, p.shooter);
        else {
          const w = p.kind === 'rocket' ? WEAPONS.rpg : WEAPONS.grenade;
          this.explode(p.pos.clone(), w.radius, w.damage, p.shooter);
        }
      }
    }
  }

  explode(pos, radius, damage, attacker, sourceVehicle = null) {
    const g = this.game;
    const scale = radius / 7;
    g.effects.explosion(pos, Math.max(0.45, scale));
    g.audio.explosion(pos, Math.max(0.5, scale));
    const cd = g.camera.position.distanceTo(pos);
    g.cameraShake(Math.max(0, 1.5 - cd / 45) * Math.max(0.6, scale));
    g.audio.concussion(Math.max(0, 1 - cd / (22 * Math.max(0.6, scale))));
    if (cd < 30) g.rig.kick(0.05 * (1 - cd / 30), (Math.random() - 0.5) * 0.06, 0, 4 * (1 - cd / 30));
    if (pos.y < 0.3 && (Math.abs(pos.x) > 470 || Math.abs(pos.z) > 470)) g.effects.splash(pos);

    const hurt = (h) => {
      if (h.vehicle || (h.dead && h.deadTime > 2)) return;
      const dx = h.pos.x - pos.x, dy = h.pos.y + 0.9 - pos.y, dz = h.pos.z - pos.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > radius) return;
      if (d > 1.5 && !g.city.lineOfSight(pos.x, pos.y + 0.3, pos.z, h.pos.x, h.pos.y + 1, h.pos.z)) return;
      const f = 1 - d / radius;
      const n = new THREE.Vector3(dx, 0, dz);
      if (n.lengthSq() < 1e-4) n.set(rand(-1, 1), 0, rand(-1, 1));
      n.normalize();
      h.takeDamage(damage * (0.25 + f * 0.9), { attacker, dir: n, type: 'explosion', force: 6 + f * 14 });
    };
    for (const p of g.peds) hurt(p);
    hurt(g.player);
    for (const v of g.vehicles) {
      if (v === sourceVehicle) continue;
      const dx = v.pos.x - pos.x, dz = v.pos.z - pos.z;
      const d = Math.hypot(dx, dz, v.pos.y + 0.6 - pos.y);
      if (d > radius * 1.2) continue;
      const f = 1 - d / (radius * 1.2);
      v.takeDamage(damage * f * 1.3 * (v.def.blastArmor ?? 1), attacker, g);
      const L = Math.hypot(dx, dz) || 1;
      if (!v.exploded && !v.def.tracked) {
        v.vx += (dx / L) * f * 10; v.vz += (dz / L) * f * 10;
        v.vy = Math.max(v.vy, f * 6); v.airborne = true;
        v.angVel += rand(-2, 2) * f;
      }
      if (v.driver && v.driver.isPlayer) v.driver.takeDamage(damage * f * 0.15, { attacker, type: 'explosion' });
    }
    const heli = g.police.heli;
    if (heli && !heli.crashed && heli.pos.distanceTo(pos) < radius + 2.5) heli.takeDamage(damage * 1.5, attacker);
    if (g.props) g.props.blast(pos, radius);
    g.alert(pos, 80, attacker);
    if (attacker && attacker.isPlayer) g.wanted.crime('explosion', pos);
  }
}
