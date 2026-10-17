import * as THREE from 'three';
import { Vehicle } from '../entities/vehicle.js';
import { Ped } from '../entities/ped.js';
import { DriverAI, randomLaneSpawn } from '../entities/traffic.js';
import { WEAPONS } from './weapons.js';
import { rand, pick, damp, dampAngle, clamp, chance } from '../utils.js';
import { GRAVITY } from '../config.js';
import { textDecal } from '../world/textures.js';

const CARS_FOR_LEVEL = [0, 1, 2, 3, 4, 6];

export function copWeaponFor(level) {
  if (level >= 5) return pick(['ak', 'ak', 'uzi']);
  if (level >= 4) return pick(['ak', 'uzi', 'shotgun']);
  if (level >= 3) return pick(['uzi', 'pistol', 'shotgun']);
  return 'pistol';
}

class Heli {
  constructor(game, light) {
    this.game = game;
    this.isHeli = true;
    this.health = 380;
    this.crashed = false;
    this.crashT = 0;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.heading = 0;
    this.orbit = Math.random() * 6.28;
    this.fireT = 2;
    this.burst = 0;
    this.leaving = false;
    this.light = light;
    const g = new THREE.Group();
    const dark = new THREE.MeshPhongMaterial({ color: 0x1c2a4a, shininess: 60 });
    const white = new THREE.MeshPhongMaterial({ color: 0xe8e8e8, shininess: 60 });
    const glass = new THREE.MeshPhongMaterial({ color: 0x1a2530, shininess: 120, specular: 0x8899aa });
    const black = new THREE.MeshLambertMaterial({ color: 0x111111 });
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
    add(new THREE.BoxGeometry(2.2, 1.8, 4.2), dark, 0, 0, 0);
    add(new THREE.BoxGeometry(2.22, 0.5, 4.0), white, 0, -0.55, 0);
    const nose = add(new THREE.SphereGeometry(1.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), glass, 0, -0.2, 2.1);
    nose.rotation.x = Math.PI / 2;
    add(new THREE.BoxGeometry(0.5, 0.5, 5), dark, 0, 0.3, -4.3);
    add(new THREE.BoxGeometry(0.15, 1.6, 0.9), dark, 0, 0.9, -6.6);
    add(new THREE.BoxGeometry(0.15, 0.15, 3.4), black, 0.9, -1.35, 0);
    add(new THREE.BoxGeometry(0.15, 0.15, 3.4), black, -0.9, -1.35, 0);
    for (const z of [-1, 1]) for (const x of [-0.9, 0.9]) add(new THREE.BoxGeometry(0.08, 0.5, 0.08), black, x, -1.1, z);
    const tex = textDecal('POLICE', '#ffffff', null, 256, 64, 'bold 50px Rubik, Arial');
    const dm = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
    for (const s of [-1, 1]) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), dm);
      d.position.set(s * 1.12, 0.2, -0.3);
      d.rotation.y = s * Math.PI / 2;
      g.add(d);
    }
    this.rotor = new THREE.Group();
    this.rotor.position.y = 1.15;
    const blade = new THREE.BoxGeometry(11, 0.06, 0.35);
    this.rotor.add(new THREE.Mesh(blade, black));
    const b2 = new THREE.Mesh(blade, black); b2.rotation.y = Math.PI / 2; this.rotor.add(b2);
    add(new THREE.CylinderGeometry(0.2, 0.2, 0.4, 8), black, 0, 1.0, 0);
    g.add(this.rotor);
    this.tailRotor = new THREE.Group();
    this.tailRotor.position.set(0.15, 0.9, -6.7);
    const tb = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.6, 0.18), black);
    this.tailRotor.add(tb);
    g.add(this.tailRotor);
    this.red = new THREE.MeshBasicMaterial({ color: 0xff2020 });
    this.beacon = add(new THREE.SphereGeometry(0.12, 6, 4), this.red, 0, -0.95, -1.5);
    // searchlight beam (visible at night)
    this.beamMat = new THREE.MeshBasicMaterial({ color: 0xfff6d0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.beam = new THREE.Mesh(new THREE.ConeGeometry(4, 1, 20, 1, true).translate(0, -0.5, 0), this.beamMat);
    game.scene.add(this.beam);
    this.group = g;
    game.scene.add(g);
    this.gunner = { isCop: true, isPed: true, pos: this.pos, vehicle: null };
  }

  takeDamage(amount, attacker) {
    if (this.crashed) return;
    this.health -= amount;
    if (this.health <= 0) {
      this.crashed = true;
      this.crashT = 0;
      this.vel.y = 0;
      this.spin = rand(2, 4) * (chance(0.5) ? 1 : -1);
      if (attacker && attacker.isPlayer) this.game.wanted.crime('killCop', this.pos);
      this.game.audio.explosion(this.pos, 0.6);
      this.game.effects.explosion(this.pos, 0.5);
    }
  }

  update(dt) {
    const g = this.game;
    const p = g.player;
    this.rotor.rotation.y += dt * (this.crashed ? 14 : 28);
    this.tailRotor.rotation.x += dt * 40;
    this.beacon.visible = Math.floor(g.time * 2) % 2 === 0;
    if (this.crashed) {
      this.crashT += dt;
      this.vel.y -= GRAVITY * 0.7 * dt;
      this.pos.addScaledVector(this.vel, dt);
      this.heading += this.spin * dt;
      g.effects.smoke(this.pos, true, 1.5);
      g.effects.fire(this.pos, 1.2);
      const gh = g.city.groundHeight(this.pos.x, this.pos.z);
      const roof = g.city.maxHeightNear(this.pos.x, this.pos.z, 1);
      if (this.pos.y < Math.max(gh, roof) + 1.5 && !this.boomed) {
        this.boomed = true;
        g.combat.explode(this.pos.clone(), 10, 200, null);
        this.vel.set(0, 0, 0);
      }
      if (this.boomed) { this.pos.y = Math.max(this.pos.y, Math.max(gh, roof) + 1); this.group.visible = this.crashT < 30; }
      this.beamMat.opacity = 0;
    } else {
      const tp = p.vehicle ? p.vehicle.pos : p.pos;
      let tx, ty, tz;
      if (this.leaving) {
        tx = this.pos.x + Math.sin(this.heading) * 100; tz = this.pos.z + Math.cos(this.heading) * 100; ty = 120;
      } else {
        this.orbit += dt * 0.22;
        tx = tp.x + Math.cos(this.orbit) * 28;
        tz = tp.z + Math.sin(this.orbit) * 28;
        // stay low enough to be a threat, only climbing over whatever tower is right below
        const under = Math.max(g.city.maxHeightNear(this.pos.x, this.pos.z, 6), g.city.maxHeightNear(tx, tz, 6));
        ty = Math.min(Math.max(28, under + 8), 110);
      }
      const ax = (tx - this.pos.x) * 0.9 - this.vel.x * 1.2;
      const ay = (ty - this.pos.y) * 1.2 - this.vel.y * 1.5;
      const az = (tz - this.pos.z) * 0.9 - this.vel.z * 1.2;
      this.vel.x += clamp(ax, -14, 14) * dt; this.vel.y += clamp(ay, -10, 10) * dt; this.vel.z += clamp(az, -14, 14) * dt;
      const hs = Math.hypot(this.vel.x, this.vel.z);
      if (hs > 32) { this.vel.x *= 32 / hs; this.vel.z *= 32 / hs; }
      this.pos.addScaledVector(this.vel, dt);
      const want = this.leaving ? this.heading : Math.atan2(tp.x - this.pos.x, tp.z - this.pos.z);
      this.heading = dampAngle(this.heading, want, 1.5, dt);

      // gunner
      const d = this.pos.distanceTo(tp);
      if (!this.leaving && g.wanted.level >= 4 && !p.dead && d < 100) {
        this.fireT -= dt;
        if (this.fireT <= 0) {
          const muzzle = new THREE.Vector3(this.pos.x, this.pos.y - 1.6, this.pos.z);
          if (g.city.lineOfSight(muzzle.x, muzzle.y, muzzle.z, tp.x, tp.y + 1, tp.z)) {
            const err = 0.6 + d * 0.035;
            const aim = new THREE.Vector3(tp.x + rand(-err, err), tp.y + 1 + rand(-err, err), tp.z + rand(-err, err));
            g.combat.fire(this.gunner, WEAPONS.uzi, muzzle, aim.sub(muzzle).normalize(), { damageMul: 0.3, spreadMul: 1.5 });
          }
          this.burst++;
          if (this.burst > 8) { this.burst = 0; this.fireT = rand(1.2, 2.2); } else this.fireT = 0.09;
        }
      }
      // searchlight at night
      const night = g.sky.night;
      this.beamMat.opacity = night * 0.12;
      if (night > 0.05) {
        const len = Math.max(1, this.pos.y - tp.y);
        this.beam.position.copy(this.pos).setY(this.pos.y - 1.4);
        this.beam.scale.set(1, len, 1);
        const dir = new THREE.Vector3(tp.x - this.pos.x, tp.y - this.pos.y, tp.z - this.pos.z).normalize();
        this.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
        this.beam.scale.y = this.pos.distanceTo(tp);
        this.light.position.copy(this.pos);
        this.light.target.position.copy(tp);
        this.light.intensity = night * 4000;
      } else this.light.intensity = 0;
    }
    this.group.position.copy(this.pos);
    this.group.rotation.set(this.crashed ? 0.3 : clamp(Math.hypot(this.vel.x, this.vel.z) * 0.012, 0, 0.3), this.heading, this.crashed ? 0.2 : 0, 'YXZ');
  }

  dispose() {
    this.game.scene.remove(this.group);
    this.game.scene.remove(this.beam);
    this.light.intensity = 0;
    const mats = new Set();
    for (const root of [this.group, this.beam]) {
      root.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); mats.add(o.material); } });
    }
    for (const m of mats) { if (m.map) m.map.dispose(); m.dispose(); }
  }
}

export class Police {
  constructor(game) {
    this.game = game;
    this.heli = null;
    this.heliCooldown = 0;
    this.spawnT = 0;
    this.arrestT = 0;
    this.arrestStamp = -1;
    this.light = new THREE.SpotLight(0xfff4d8, 0, 160, 0.22, 0.5, 1.2);
    game.scene.add(this.light, this.light.target);
  }

  arrestAttempt(cop, dt) {
    const g = this.game;
    if (this.arrestStamp === g.frame) return;
    this.arrestStamp = g.frame;
    this.arrestT += dt;
    if (this.arrestT > 1.7) { this.arrestT = 0; g.player.arrest(); }
  }

  deploy(v) {
    if (!v.ai || v.ai.mode === 'deployed') return;
    v.ai.mode = 'deployed';
    v.ctrl.throttle = 0;
    const occ = [v.driver, v.passenger];
    occ.forEach((o, i) => {
      if (o && o.isCop && !o.dead) {
        o.exitVehicle(i === 0 ? 1 : -1);
        o.homeCar = v;
        o.setState('chase');
      }
    });
  }

  spawnTank() {
    const g = this.game;
    const p = g.player.vehicle ? g.player.vehicle.pos : g.player.pos;
    const s = randomLaneSpawn(g.city, p.x, p.z, 90, 170, (x, z) => !g.vehicles.some((v) => Math.hypot(v.pos.x - x, v.pos.z - z) < 12));
    if (!s) return false;
    const v = new Vehicle('tank');
    v.place(s.x, s.z, s.heading);
    v.isArmy = true;
    g.addVehicle(v);
    const c = new Ped(g, { soldier: true });
    g.peds.push(c);
    c.enterVehicle(v, false);
    c.homeCar = v;
    v.ai = new DriverAI(v, g, 'police');
    g.hud.notice('<b>The army has been deployed!</b>', 4000);
    return true;
  }

  spawnCar() {
    const g = this.game;
    const p = g.player.vehicle ? g.player.vehicle.pos : g.player.pos;
    const cam = g.rig;
    const s = randomLaneSpawn(g.city, p.x, p.z, 75, 150, (x, z) => {
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
      const vis = (dx * cam.forward.x + dz * cam.forward.z) / d;
      return (vis < 0.4 || d > 115) && !g.vehicles.some((v) => Math.hypot(v.pos.x - x, v.pos.z - z) < 9);
    });
    if (!s) return;
    const v = new Vehicle('police');
    v.place(s.x, s.z, s.heading);
    g.addVehicle(v);
    const lvl = g.wanted.level;
    const mk = (passenger) => {
      const c = new Ped(g, { cop: true });
      c.setWeapon(copWeaponFor(lvl));
      g.peds.push(c);
      c.enterVehicle(v, passenger);
      c.homeCar = v;
      return c;
    };
    mk(false);
    if (lvl >= 2) mk(true);
    v.ai = new DriverAI(v, g, 'police');
    v.siren = true;
  }

  update(dt) {
    const g = this.game;
    const lvl = g.wanted.level;
    const p = g.player;
    if (this.arrestStamp !== g.frame) this.arrestT = Math.max(0, this.arrestT - dt * 1.5);
    const pp = p.vehicle ? p.vehicle.pos : p.pos;

    let active = 0, nearest = 1e9;
    for (const v of g.vehicles) {
      if (v.isArmy && v.ai && v.ai.mode === 'police' && lvl < 5 && v.driver && !v.driver.dead) {
        const n = g.city.nearestNode(v.pos.x, v.pos.z);
        v.ai.mode = 'civil'; v.ai.path = []; v.ai.startOnEdge(n, [n[0] + (n[0] < 10 ? 1 : -1), n[1]]);
      }
      if (!v.isPolice || !v.ai || v.exploded) continue;
      const ai = v.ai;
      const d = Math.hypot(v.pos.x - pp.x, v.pos.z - pp.z);
      const copDriver = v.driver && v.driver.isCop && !v.driver.dead;
      if (lvl > 0) {
        if (ai.mode === 'civil' && copDriver && d < 220 && active < CARS_FOR_LEVEL[lvl]) { ai.mode = 'police'; ai.path = []; v.siren = true; }
        if (ai.mode === 'deployed' && copDriver) {
          // everyone who wants in is in -> chase again
          const waiting = g.peds.some((c) => c.homeCar === v && !c.vehicle && !c.dead && Math.hypot(c.pos.x - v.pos.x, c.pos.z - v.pos.z) < 25 && p.vehicle);
          if (p.vehicle && !waiting) { ai.mode = 'police'; ai.path = []; }
          if (!p.vehicle && d > 30) { ai.mode = 'police'; ai.path = []; }
        }
        if (ai.mode === 'police' || ai.mode === 'deployed') { if (d < 260) active++; }
      } else if (ai.mode === 'police' || ai.mode === 'deployed') {
        if (copDriver) {
          const n = g.city.nearestNode(v.pos.x, v.pos.z);
          const m = [n[0] + (n[0] < 10 ? 1 : -1), n[1]];
          ai.mode = 'civil'; ai.path = []; ai.startOnEdge(n, m);
          v.siren = false;
        }
      }
      if (v.siren && d < nearest) nearest = d;
    }

    if (lvl > 0 && !p.dead && !p.busted) {
      this.spawnT -= dt;
      if (active < CARS_FOR_LEVEL[lvl] && this.spawnT <= 0) {
        this.spawnCar();
        this.spawnT = 5 / lvl;
      }
      this.tankCooldown = (this.tankCooldown ?? 0) - dt;
      if (lvl >= 5 && this.tankCooldown <= 0) {
        const tanks = g.vehicles.filter((v) => v.isArmy && !v.exploded && v.ai && v.ai.mode === 'police').length;
        if (tanks < (g.wanted.heat > 500 ? 2 : 1)) this.tankCooldown = this.spawnTank() ? 25 : 1;
      }
      this.heliCooldown -= dt;
      if (lvl >= 4 && (!this.heli || (this.heli.crashed && this.heli.crashT > 25)) && this.heliCooldown <= 0) {
        if (this.heli) this.heli.dispose();
        this.heli = new Heli(g, this.light);
        const a = Math.random() * Math.PI * 2;
        this.heli.pos.set(pp.x + Math.cos(a) * 160, 70, pp.z + Math.sin(a) * 160);
        this.heliCooldown = 20;
        g.hud.notice('Police helicopter inbound!');
      }
    } else this.spawnT = 2.5;

    if (this.heli) {
      if (lvl < 4 && !this.heli.crashed) this.heli.leaving = true;
      this.heli.update(dt);
      if ((this.heli.leaving && this.heli.pos.distanceTo(pp) > 300) || (this.heli.crashed && this.heli.crashT > 40)) {
        this.heli.dispose();
        this.heli = null;
      }
    }
    const heliD = this.heli && !this.heli.crashed ? this.heli.pos.distanceTo(pp) : 1e9;
    g.audio.updateSiren(lvl > 0 ? clamp(1 - nearest / 160, 0, 1) : clamp(1 - nearest / 120, 0, 1) * 0.5);
    g.audio.updateHeli(clamp(1 - heliD / 220, 0, 1));
  }

  clearAll() {
    const g = this.game;
    for (const v of [...g.vehicles]) if ((v.isPolice || v.isArmy) && v.ai) g.removeVehicle(v);
    for (const c of [...g.peds]) if (c.isCop) g.removePed(c);
    if (this.heli) { this.heli.dispose(); this.heli = null; }
    this.arrestT = 0;
  }
}
