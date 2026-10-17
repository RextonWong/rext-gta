import * as THREE from 'three';
import { createHumanoid, animateHumanoid, playerLook } from './characters.js';
import { createWeaponModel, WEAPONS, WEAPON_ORDER } from '../systems/weapons.js';
import { clamp, damp, dampAngle, rand, chance } from '../utils.js';
import { GRAVITY } from '../config.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3();

export class Player {
  constructor(game) {
    this.game = game;
    this.isPlayer = true;
    this.model = createHumanoid(playerLook());
    game.scene.add(this.model.root);
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.heading = 0;
    this.vy = 0;
    this.onGround = true;
    this.speed = 0;
    this.health = 100;
    this.armor = 0;
    this.money = 500;
    this.weapons = { fist: { clip: Infinity, ammo: Infinity } };
    this.current = 'fist';
    this.weaponModel = null;
    this.fireCooldown = 0;
    this.reloadT = 0;
    this.spin = 0;
    this.punchT = 0;
    this.aiming = false;
    this.aimPitch = 0;
    this.vehicle = null;
    this.dead = false;
    this.deadTime = 0;
    this.busted = false;
    this.ragdoll = false;
    this.getUp = 0;
    this.lastHurt = 0;
    this.aimTarget = null;
    this.aimCheckT = 0;
    this.lastCarHit = 0;
    this.enterCooldown = 0;
    this.bailing = false;
  }

  spawn(x, z, heading = 0) {
    this.pos.set(x, this.game.city.groundHeight(x, z), z);
    this.heading = heading;
    this.vel.set(0, 0, 0);
    this.vy = 0;
    this.dead = false;
    this.busted = false;
    this.ragdoll = false;
    this.model.fall = 0;
    this.model.body.rotation.set(0, 0, 0);
    if (!this.model.root.parent) this.game.scene.add(this.model.root);
    this.sync();
  }

  // ------------------------------------------------------------------ inventory
  hasWeapon(id) {
    const w = this.weapons[id];
    return !!w && (id === 'fist' || w.clip > 0 || w.ammo > 0);
  }

  giveWeapon(id, ammo) {
    const def = WEAPONS[id];
    let w = this.weapons[id];
    const isNew = !w;
    if (!w) w = this.weapons[id] = { clip: 0, ammo: 0 };
    if (def.noReload) w.clip += ammo;
    else w.ammo += ammo;
    if (!def.noReload && w.clip === 0) {
      const n = Math.min(def.clip, w.ammo);
      w.clip = n; w.ammo -= n;
    }
    if (isNew && (this.current === 'fist' || WEAPON_ORDER.indexOf(id) > WEAPON_ORDER.indexOf(this.current)) && id !== 'grenade') this.select(id);
    this.game.hud.refreshWeapon();
  }

  clearWeapons() {
    this.weapons = { fist: { clip: Infinity, ammo: Infinity } };
    this.select('fist');
  }

  select(id) {
    if (!this.hasWeapon(id)) return;
    this.current = id;
    this.reloadT = 0;
    this.spin = 0;
    if (this.weaponModel) this.model.weaponMount.remove(this.weaponModel);
    this.weaponModel = id !== 'fist' ? createWeaponModel(id) : null;
    if (this.weaponModel) this.model.weaponMount.add(this.weaponModel);
    this.game.hud.refreshWeapon();
  }

  cycle(dir) {
    const owned = WEAPON_ORDER.filter((id) => this.hasWeapon(id));
    let i = owned.indexOf(this.current);
    i = (i + dir + owned.length) % owned.length;
    this.select(owned[i]);
  }

  reload() {
    const def = WEAPONS[this.current];
    const w = this.weapons[this.current];
    if (!def || def.melee || def.noReload || this.reloadT > 0) return;
    if (w.clip >= def.clip || w.ammo <= 0) return;
    this.reloadT = def.reload;
    this.game.audio.reload(def.reload);
  }

  // ------------------------------------------------------------------ update
  update(dt) {
    const g = this.game;
    const input = g.input;
    this.fireCooldown -= dt;
    this.punchT = Math.max(0, this.punchT - dt * 3.2);
    this.enterCooldown -= dt;

    if (this.dead || this.busted) {
      this.deadTime += dt;
      if (this.ragdoll) this.updateRagdoll(dt);
      animateHumanoid(this.model, dt, { state: this.dead ? 'dead' : 'handsup' });
      this.sync();
      return;
    }

    // heartbeat when badly hurt
    if (this.health < 30) {
      this.hbT = (this.hbT ?? 0) - dt;
      if (this.hbT <= 0) { g.audio.heartbeat(); this.hbT = 0.75 + this.health / 50; }
    }

    // reload progress
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        const def = WEAPONS[this.current], w = this.weapons[this.current];
        const n = Math.min(def.clip - w.clip, g.cheats.infiniteAmmo ? def.clip : w.ammo);
        w.clip += n;
        if (!g.cheats.infiniteAmmo) w.ammo -= n;
        g.hud.refreshWeapon();
      }
    }

    // weapon switching (shops borrow the number keys and E)
    if (!g.interactions.blockKeys) {
      for (let i = 0; i < WEAPON_ORDER.length; i++) if (input.hit('Digit' + (i + 1))) this.select(WEAPON_ORDER[i]);
      if (input.hit('KeyE')) this.cycle(1);
      if (input.hit('KeyQ')) this.cycle(-1);
    }
    if (input.mouse.wheel) this.cycle(input.mouse.wheel > 0 ? 1 : -1);
    if (input.hit('KeyR')) this.reload();

    if (this.vehicle) this.updateDriving(dt);
    else if (this.ragdoll) {
      this.updateRagdoll(dt);
      animateHumanoid(this.model, dt, { state: 'down' });
      this.sync();
    } else this.updateOnFoot(dt);

    if (input.hit('KeyF') && this.enterCooldown <= 0 && !this.ragdoll) {
      if (this.vehicle) this.exitVehicle();
      else this.tryEnterVehicle();
    }
  }

  updateOnFoot(dt) {
    const g = this.game, input = g.input, rig = g.rig;
    const yaw = rig.yaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    let ix = 0, iz = 0;
    if (input.down('KeyW')) iz += 1;
    if (input.down('KeyS')) iz -= 1;
    if (input.down('KeyD')) ix += 1;
    if (input.down('KeyA')) ix -= 1;
    let wx = fx * iz + rx * ix, wz = fz * iz + rz * ix;
    const wl = Math.hypot(wx, wz);
    if (wl > 0) { wx /= wl; wz /= wl; }

    const def = WEAPONS[this.current];
    const firing = input.mouse.left;
    this.aiming = !def.melee && (input.mouse.right || firing || this.recentlyFired);
    const sprint = input.down('ShiftLeft') || input.down('ShiftRight');
    const maxSpeed = this.aiming ? 3.3 : sprint ? 8.4 : 5.4;
    this.vel.x = damp(this.vel.x, wx * maxSpeed, 12, dt);
    this.vel.z = damp(this.vel.z, wz * maxSpeed, 12, dt);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.speed = Math.hypot(this.vel.x, this.vel.z);

    if (this.aiming || this.punchT > 0) this.heading = dampAngle(this.heading, Math.atan2(fx, fz), 22, dt);
    else if (this.speed > 0.3) this.heading = dampAngle(this.heading, Math.atan2(this.vel.x, this.vel.z), 12, dt);

    // jump & gravity
    const gh = g.city.groundHeight(this.pos.x, this.pos.z);
    if (input.hit('Space') && this.onGround) { this.vy = 7; this.onGround = false; }
    this.vy -= GRAVITY * dt;
    this.pos.y += this.vy * dt;
    if (this.pos.y <= gh) {
      if (!this.onGround && this.vy < -14) this.takeDamage((-this.vy - 14) * 5, { type: 'fall' });
      this.pos.y = this.pos.y < gh - 0.3 ? gh : damp(this.pos.y, gh, 30, dt);
      if (this.pos.y < gh) this.pos.y = gh;
      this.vy = 0; this.onGround = true;
    } else if (this.pos.y > gh + 0.2) this.onGround = false;

    g.city.resolveCircle(this.pos, 0.32, this.pos.y, 1);
    this.pushOutOfVehicles();

    // aim pitch for the arm
    this.aimPitch = clamp(rig.pitch + 0.08, -1.1, 1.1);
    this.handleWeapon(dt, firing);
    this.updateAimTarget(dt);

    animateHumanoid(this.model, dt, {
      speed: this.speed, aim: this.aiming && !def.melee && !def.thrown, aimPitch: this.aimPitch, aimDir: g.rig.forward,
      twoHanded: def.twoHanded, punch: this.punchT, throwing: !!def.thrown,
    });
    if (this.weaponModel && this.weaponModel.userData.barrels) this.weaponModel.userData.barrels.rotation.z += this.spin * dt * 40;
    this.sync();
  }

  pushOutOfVehicles() {
    for (const v of this.game.vehicles) {
      const dx = this.pos.x - v.pos.x, dz = this.pos.z - v.pos.z;
      if (dx * dx + dz * dz > (v.hl + 1) ** 2) continue;
      const l = v.worldToLocal(this.pos.x, this.pos.z);
      const ex = v.hw + 0.32, ez = v.hl + 0.32;
      if (Math.abs(l.x) < ex && Math.abs(l.z) < ez) {
        // let the player stand on cars when jumping on them
        if (this.pos.y > v.pos.y + v.height - 0.5) {
          const top = v.pos.y + v.height - 0.1;
          if (this.pos.y <= top) { this.pos.y = top; this.vy = Math.max(0, this.vy); this.onGround = true; }
          continue;
        }
        const px = ex - Math.abs(l.x), pz = ez - Math.abs(l.z);
        if (px < pz) l.x = Math.sign(l.x || 1) * ex; else l.z = Math.sign(l.z || 1) * ez;
        const wp = v.localToWorld(l.x, 0, l.z, _v);
        this.pos.x = wp.x; this.pos.z = wp.z;
      }
    }
  }

  get recentlyFired() { return this.game.time - (this.lastShot || -10) < 0.6; }

  /** where the crosshair points in the world */
  aimPoint(maxT = 250) {
    const rig = this.game.rig;
    const o = rig.pos, f = rig.forward;
    const hit = this.game.combat.raycastAll(o, f, maxT, this, this.vehicle);
    return hit ? hit.point : o.clone().addScaledVector(f, maxT);
  }

  muzzlePos(out) {
    if (this.weaponModel) {
      this.model.root.updateMatrixWorld(true);
      return this.weaponModel.userData.muzzle.getWorldPosition(out);
    }
    return out.set(this.pos.x, this.pos.y + 1.4, this.pos.z);
  }

  handleWeapon(dt, firing) {
    const g = this.game;
    const def = WEAPONS[this.current];
    const w = this.weapons[this.current];
    if (def.spinUp) this.spin = firing ? Math.min(1, this.spin + dt / def.spinUp) : Math.max(0, this.spin - dt * 1.5);
    if (!firing || this.fireCooldown > 0 || this.reloadT > 0) return;
    if (!def.auto && !g.input.mouse.leftPressed && !def.melee) return;
    if (def.melee) {
      if (!g.input.mouse.leftPressed && this.fireCooldown > -0.05) return;
      this.punchT = 1;
      this.fireCooldown = def.rate;
      const dir = new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
      setTimeout(() => g.combat.melee(this, dir, def.damage, g.cheats.superPunch), 120);
      return;
    }
    if (def.spinUp && this.spin < 1) return;
    if (w.clip <= 0) {
      if (w.ammo > 0 || g.cheats.infiniteAmmo) this.reload();
      else { g.audio.click(); this.fireCooldown = 0.3; if (def.thrown || def.noReload) this.cycle(-1); }
      return;
    }
    this.shoot(def, w);
  }

  shoot(def, w, fromVehicle = null) {
    const g = this.game;
    const muzzle = fromVehicle
      ? fromVehicle.localToWorld(fromVehicle.hw + 0.25, fromVehicle.def.bodyH + 0.75, 0.2, new THREE.Vector3())
      : this.muzzlePos(new THREE.Vector3());
    const target = this.aimPoint(def.range || 200);
    const dir = target.clone().sub(muzzle);
    if (dir.lengthSq() < 0.01) dir.copy(g.rig.forward);
    dir.normalize();
    if (def.thrown) {
      const d = g.rig.forward.clone();
      d.y = Math.max(d.y, -0.2);
      g.combat.fire(this, def, muzzle.set(this.pos.x, this.pos.y + 1.6, this.pos.z).addScaledVector(d, 0.5), d.normalize(), { power: 1 });
      this.punchT = 1;
    } else {
      const moving = this.speed > 1 ? 1.5 : 1;
      const port = muzzle.clone().addScaledVector(dir, def.twoHanded ? -0.38 : -0.12);
      g.combat.fire(this, def, muzzle, dir, { spreadMul: (this.aiming && !g.input.mouse.right ? 1.8 : 1) * moving, ignoreVehicle: fromVehicle });
      // feel: camera kick on a spring, a little permanent climb, screen shake, FOV punch, arm recoil
      const ads = g.input.mouse.right ? 0.75 : 1;
      const kick = def.kick ?? def.recoil;
      g.rig.kick(kick * ads * (0.8 + Math.random() * 0.4), (Math.random() - 0.5) * kick * 0.8, (def.shake ?? 0.1) * 0.3, def.fov ?? 0);
      g.cameraShake((def.shake ?? 0.1) * (fromVehicle ? 0.6 : 1));
      this.model.recoil = 1;
      if (def.shell && !fromVehicle) {
        const right = new THREE.Vector3(Math.cos(g.rig.yaw), 0, -Math.sin(g.rig.yaw));
        if (def.id === 'shotgun') setTimeout(() => g.effects.shell(port, right, 'shell'), 400);
        else g.effects.shell(port, right, def.shell);
      }
    }
    this.lastShot = g.time;
    this.fireCooldown = def.rate;
    if (!g.cheats.infiniteAmmo) w.clip--;
    if (w.clip <= 0 && !def.noReload && w.ammo > 0) setTimeout(() => this.reload(), 200);
    g.hud.refreshWeapon();
  }

  updateAimTarget(dt) {
    this.aimCheckT -= dt;
    if (this.aimCheckT > 0) return;
    this.aimCheckT = 0.12;
    this.aimTarget = null;
    if (!this.aiming && !this.vehicle) return;
    const rig = this.game.rig;
    const hit = this.game.combat.raycastAll(rig.pos, rig.forward, 80, this, this.vehicle);
    if (hit && (hit.type === 'ped' || hit.type === 'heli' || (hit.type === 'vehicle' && hit.entity.isPolice))) {
      this.aimTarget = hit;
      if (hit.type === 'ped' && WEAPONS[this.current].melee === undefined && hit.t < 25) hit.entity.threaten();
    }
  }

  // ------------------------------------------------------------------ driving
  updateDriving(dt) {
    const g = this.game, input = g.input, v = this.vehicle;
    let thr = 0, steer = 0;
    if (input.down('KeyW') || input.down('ArrowUp')) thr += 1;
    if (input.down('KeyS') || input.down('ArrowDown')) thr -= 1;
    if (input.down('KeyD') || input.down('ArrowRight')) steer += 1;
    if (input.down('KeyA') || input.down('ArrowLeft')) steer -= 1;
    v.ctrl.throttle = thr;
    v.ctrl.steer = steer;
    v.ctrl.handbrake = input.down('Space');
    this.pos.copy(v.pos);
    this.speed = v.speed;
    this.heading = v.heading;
    if (input.hit('KeyH')) {
      g.audio.horn(v.pos, 0.5);
      g.alert(v.pos.clone().addScaledVector(new THREE.Vector3(v.fx, 0, v.fz), 6), 10, this, true);
    }
    if (v.isPolice && input.hit('KeyG')) v.siren = !v.siren;
    if (input.hit('KeyN')) g.hud.showRadio(g.audio.nextStation());

    // engine sound with fake gears
    const fs = Math.abs(v.forwardSpeed);
    const gearSpan = v.def.maxSpeed / 5;
    const gear = Math.min(4, Math.floor(fs / gearSpan));
    const rpm = clamp((fs - gear * gearSpan) / gearSpan, 0, 1) * 0.7 + (gear > 0 ? 0.3 : 0) * 0.9 + Math.abs(thr) * 0.05;
    g.audio.updateEngine(!v.exploded, v.def.tracked ? 0.3 + fs / 15 : rpm, Math.abs(thr) + Math.abs(steer) * (v.def.tracked ? 0.6 : 0), !!v.def.tracked);
    g.audio.updateScreech(v.skidding ? Math.min(1, v.slip / 8 + 0.3) : 0);

    if (v.def.tracked) {
      // turret follows the camera; LMB main gun, RMB coaxial machine gun
      const rig = g.rig;
      v.aimTurret(rig.yaw + Math.PI, rig.pitch + 0.06, dt, 1.4);
      if (input.mouse.left) v.fireCannon(g, this);
      if (input.mouse.right) {
        const mp = v.parts.mg.getWorldPosition(new THREE.Vector3());
        const dir = this.aimPoint(220).sub(mp).normalize();
        v.fireMG(g, this, dir);
      }
      const bp = new THREE.Vector3(), bd = new THREE.Vector3();
      v.barrelRay(bp, bd);
      const hit = g.combat.raycastAll(bp, bd, 260, this, v);
      g.hud.tankReticle(hit ? hit.point : bp.addScaledVector(bd, 260), v.cannonCD <= 0);
      this.aiming = false;
      if (v.exploded) this.exitVehicle(true);
      return;
    }

    // drive-by
    const def = WEAPONS[this.current];
    const w = this.weapons[this.current];
    this.aiming = false;
    if ((def.driveBy || this.current === 'pistol') && input.mouse.left && this.fireCooldown <= 0 && this.reloadT <= 0) {
      if (def.auto || input.mouse.leftPressed) {
        if (w.clip > 0) this.shoot(def, w, v);
        else this.reload();
      }
    }
    this.updateAimTarget(dt);
    if (v.exploded) this.exitVehicle(true);
  }

  tryEnterVehicle() {
    const g = this.game;
    let best = null, bd = 1e9;
    for (const v of g.vehicles) {
      if (v.exploded) continue;
      const d = Math.hypot(v.pos.x - this.pos.x, v.pos.z - this.pos.z);
      if (d < v.hl + 2.2 && d < bd && v.speed < 6) { bd = d; best = v; }
    }
    if (!best) return;
    const v = best;
    const occupant = v.driver;
    if (occupant && !occupant.isPlayer) {
      occupant.jacked(1);
      if (v.passenger && v.passenger.isCop) v.passenger.jacked(-1);
      g.wanted.crime(occupant.isCop ? 'jackCop' : 'jack', v.pos);
      g.audio.thud(v.pos, 0.5);
    } else if (v.passenger && !v.passenger.isPlayer) {
      v.passenger.jacked(-1);
    }
    if (v.ai) { v.ai = null; }
    g.scene.remove(this.model.root);
    v.seat(this, false);
    this.vehicle = v;
    this.enterCooldown = 0.5;
    this.ragdoll = false;
    this.model.fall = 0;
    animateHumanoid(this.model, 1, { state: 'drive' });
    g.hud.showVehicleName(v.name);
    g.audio.setRadio(true);
    if (g.audio.station >= 0) g.hud.showRadio(g.audio.stationName());
    g.onEnterVehicle(v);
  }

  exitVehicle(force = false) {
    const g = this.game, v = this.vehicle;
    if (!v) return;
    const fast = v.speed > 11;
    v.unseat(this, g.scene);
    v.ctrl.throttle = 0; v.ctrl.steer = 0; v.ctrl.handbrake = false;
    this.vehicle = null;
    this.enterCooldown = 0.5;
    // pick a door that is not blocked by a wall
    let d = v.doorPos(1);
    if (g.city.blocked(d.x, d.z, 0.35)) d = v.doorPos(-1);
    this.pos.set(d.x, v.pos.y, d.z);
    g.city.resolveCircle(this.pos, 0.32, 0, 1);
    this.heading = v.heading;
    this.vel.set(0, 0, 0);
    g.audio.updateEngine(false, 0, 0);
    g.audio.updateScreech(0);
    g.audio.setRadio(false);
    if (fast || force) {
      this.vel.set(v.vx * 0.6, 0, v.vz * 0.6);
      this.launch(new THREE.Vector3(v.vx, 0, v.vz).normalize(), v.speed * 0.5);
      if (fast) this.takeDamage(Math.min(30, v.speed), { type: 'fall' });
    }
    this.sync();
  }

  // ------------------------------------------------------------------ damage
  takeDamage(amount, info = {}) {
    const g = this.game;
    if (this.dead || this.busted) return;
    if (g.cheats.god) return;
    if (info.attacker === this && info.type === 'bullet') return;
    let a = amount;
    if (this.armor > 0 && info.type !== 'fall') {
      const absorbed = Math.min(this.armor, a * 0.75);
      this.armor -= absorbed;
      a -= absorbed;
    }
    this.health -= a;
    this.lastHurt = g.time;
    g.hud.flashDamage(Math.min(1, amount / 30));
    if (info.attacker && info.attacker.pos && info.attacker !== this) g.hud.damageFrom(info.attacker.pos);
    g.rig.flinch(Math.random() < 0.5 ? -1 : 1, Math.min(1, amount / 25) * 0.05);
    if (info.type === 'bullet' || info.type === 'melee') g.effects.blood(_w.set(this.pos.x, this.pos.y + 1.2, this.pos.z), 5, info.dir);
    if (amount > 4) g.audio.hurt();
    if (info.force && !this.vehicle) this.launch(info.dir, info.force);
    if (this.health <= 0) this.die();
  }

  hitByCar(v, speed) {
    const g = this.game;
    if (g.time - this.lastCarHit < 0.8) return;
    this.lastCarHit = g.time;
    g.audio.thud(this.pos, 1, 110);
    this.takeDamage(speed * speed * 0.2, { type: 'car', attacker: v.driver });
    this.vel.set(v.vx * 0.8, 0, v.vz * 0.8);
    this.launch(new THREE.Vector3(v.vx, 0, v.vz).normalize(), speed * 0.7);
  }

  launch(dir, force) {
    if (this.vehicle || this.dead) return;
    const d = dir || new THREE.Vector3(1, 0, 0);
    this.ragdollVel = new THREE.Vector3(d.x * force, 3 + force * 0.3, d.z * force);
    this.ragdoll = true;
    this.getUp = 0;
    this.model.fallDir = Math.sin(this.heading) * d.x + Math.cos(this.heading) * d.z > 0 ? 1 : -1;
    this.pos.y += 0.05;
  }

  updateRagdoll(dt) {
    const g = this.game;
    const v = this.ragdollVel || (this.ragdollVel = new THREE.Vector3());
    v.y -= GRAVITY * dt;
    this.pos.addScaledVector(v, dt);
    const hit = g.city.resolveCircle(this.pos, 0.3, this.pos.y, 0);
    if (hit) {
      const vn = v.x * hit.nx + v.z * hit.nz;
      if (vn < 0) { v.x -= 1.5 * vn * hit.nx; v.z -= 1.5 * vn * hit.nz; }
    }
    const gh = g.city.groundHeight(this.pos.x, this.pos.z);
    if (this.pos.y <= gh) {
      this.pos.y = gh;
      v.y = v.y < -3 ? -v.y * 0.25 : 0;
      v.x *= Math.exp(-6 * dt); v.z *= Math.exp(-6 * dt);
    }
    if (this.pos.y > gh + 0.3) this.heading += dt * 3;
    this.speed = 0;
    if (!this.dead && this.pos.y <= gh + 0.01 && Math.hypot(v.x, v.z) < 0.5) {
      this.getUp += dt;
      if (this.getUp > 1.0) { this.ragdoll = false; this.model.fall = 0.6; }
    }
  }

  die() {
    const g = this.game;
    this.dead = true;
    this.deadTime = 0;
    this.health = 0;
    if (this.vehicle) {
      const v = this.vehicle;
      v.unseat(this, g.scene);
      v.ctrl.throttle = 0; v.ctrl.steer = 0;
      this.vehicle = null;
      const d = v.doorPos(1);
      this.pos.set(d.x, 0, d.z);
      g.audio.setRadio(false);
      g.audio.updateEngine(false, 0, 0);
    }
    this.model.fallDir = -1;
    g.onPlayerDeath();
  }

  arrest() {
    const g = this.game;
    if (this.dead || this.busted) return;
    this.busted = true;
    this.deadTime = 0;
    if (this.vehicle) {
      const v = this.vehicle;
      v.unseat(this, g.scene);
      this.vehicle = null;
      const d = v.doorPos(1);
      this.pos.set(d.x, v.pos.y, d.z);
      g.audio.setRadio(false);
      g.audio.updateEngine(false, 0, 0);
      g.audio.updateScreech(0);
    }
    g.onPlayerBusted();
  }

  sync() {
    if (this.vehicle) return;
    const r = this.model.root;
    r.position.copy(this.pos);
    r.rotation.set(0, this.heading, 0);
  }
}
