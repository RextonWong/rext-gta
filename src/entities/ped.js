import * as THREE from 'three';
import { createHumanoid, animateHumanoid, disposeHumanoid, flinch, randomLook, copLook, soldierLook } from './characters.js';
import { createWeaponModel, WEAPONS } from '../systems/weapons.js';
import { rand, randInt, chance, dampAngle, damp, pick } from '../utils.js';
import { GRAVITY, GRID } from '../config.js';

// crossing a road from a block corner -> corner index on the neighbouring block
const CROSS = [
  { dx: 1, dz: 0, map: { 1: 0, 2: 3 } },
  { dx: -1, dz: 0, map: { 0: 1, 3: 2 } },
  { dx: 0, dz: -1, map: { 0: 3, 1: 2 } },
  { dx: 0, dz: 1, map: { 3: 0, 2: 1 } },
];

export const LINES = {
  flee: ['Help!', 'Run!', 'Oh my god!', "He's got a gun!", 'Somebody call the cops!', 'Aaaah!', 'Not today!', 'I knew I should have stayed home!'],
  handsup: ["Don't shoot!", 'Take whatever you want!', 'Please, I have kids!', 'Whoa, whoa, whoa!', 'Easy with that thing!'],
  jacked: ['My car!', "Hey! That's my ride!", 'Thief!', 'Are you crazy?!', 'I just paid that off!'],
  bumped: ['Hey, watch it!', 'Excuse you!', 'Rude.', 'Watch where you\'re going!', 'Easy, pal.', 'Personal space, buddy!'],
  fight: ['You want some?', 'Come on then!', 'Big mistake!', "You're gonna regret that!"],
  copChase: ['Freeze!', 'Police! Stop right there!', 'Get on the ground!', 'Suspect on foot!', 'Stop resisting!'],
  copShoot: ['Shots fired!', 'Take him down!', 'Open fire!', 'Need backup!'],
  hit: ['My leg!', 'Ow!', 'Ahh!', 'I need a doctor!'],
  chat: ['...and then he said...', 'No way!', 'Did you see the game?', 'Rent is insane here.', 'Haha, totally.', 'I love this city.'],
  greet: ['Nice jacket.', 'Lovely day, huh?', 'Hey.', 'Is that a gun?', 'You look familiar...', 'Sup.'],
};

const _v = new THREE.Vector3();
const _d = new THREE.Vector3();

export class Ped {
  /** opts: { cop, soldier, kind: 'civilian'|'jogger'|'business'|'vendor', look } */
  constructor(game, opts = {}) {
    this.game = game;
    this.isPed = true;
    this.isCop = !!opts.cop || !!opts.soldier;
    this.isSoldier = !!opts.soldier;
    this.kind = opts.kind || (this.isCop ? 'cop' : chance(0.1) ? 'jogger' : 'civilian');
    this.look = opts.look || (opts.soldier ? soldierLook() : this.isCop ? copLook() : randomLook(this.kind));
    this.idleKind = pick(['phone', 'talk', 'smoke', 'look', 'crossed', 'look']);
    this.phoneWalker = !this.isCop && this.kind === 'civilian' && chance(0.18);
    if (this.phoneWalker || this.idleKind === 'phone') this.look.phone = true;
    if (this.phoneWalker) this.idleKind = 'phone';
    this.model = createHumanoid(this.look);
    this.model.root.traverse((o) => { o.userData.ped = this; });
    this.pos = new THREE.Vector3();
    this.heading = 0;
    this.speed = 0;
    this.vel = new THREE.Vector3();
    this.maxHealth = this.isCop ? 100 : randInt(60, 100);
    this.health = this.maxHealth;
    this.dead = false;
    this.deadTime = 0;
    this.ragdoll = false;
    this.getUp = 0;
    this.state = 'wander';
    this.stateTime = 0;
    this.stateDur = 0;
    this.vehicle = null;
    this.tough = !this.isCop && chance(0.2);
    this.armed = !this.isCop && chance(0.07);
    this.timid = !this.isCop && chance(0.3);
    this.weaponId = null;
    this.weaponModel = null;
    this.weaponVisible = false;
    this.fireCooldown = rand(0.6, 1.4);
    this.burst = 0;
    const old = this.look.age === 'old';
    this.walkSpeed = this.kind === 'jogger' ? rand(3.4, 4.4) : old ? rand(0.9, 1.2) : this.phoneWalker ? rand(1.0, 1.3) : rand(1.25, 1.75);
    this.blk = null; this.ci = 0; this.ringDir = 1; this.target = null; this.crossing = false;
    this.fleeFrom = new THREE.Vector3();
    this.fleeTime = 0;
    this.idle = 0;
    this.punchT = 0;
    this.punchCooldown = 0;
    this.aiming = false;
    this.aimPitch = 0;
    this.stuckT = 0;
    this.progressRef = 1e9;
    this.detour = null;
    this.lastCarHit = 0;
    this.money = this.look.top === 'suit' ? randInt(60, 250) : randInt(8, 70);
    this.homeCar = null;
    this.handsUp = 0;
    this.cower = 0;
    this.sayT = 0;
    this.knockAcc = 0;
    this.knockFrame = -1;
    this.lookAt = null;
    this.seat = null;
    this.group = null;
    if (this.isSoldier) this.setWeapon('ak');
    else if (this.isCop) this.setWeapon('pistol');
    else if (this.armed) this.setWeapon(pick(['pistol', 'pistol', 'uzi']));
    this.showWeapon(false);
    game.scene.add(this.model.root);
  }

  get alive() { return !this.dead; }

  say(cat, force = false) {
    if (this.dead || (!force && this.sayT > 0)) return;
    this.sayT = rand(4, 7);
    this.game.say(this, pick(LINES[cat]));
  }

  setWeapon(id) {
    if (this.weaponModel) this.model.weaponMount.remove(this.weaponModel);
    this.weaponId = id;
    this.weaponModel = id && id !== 'fist' ? createWeaponModel(id) : null;
    if (this.weaponModel) this.model.weaponMount.add(this.weaponModel);
    this.showWeapon(this.weaponVisible);
  }

  showWeapon(v) {
    this.weaponVisible = v;
    if (this.weaponModel) this.weaponModel.visible = v;
  }

  // ------------------------------------------------------------------ navigation
  corners(blk) {
    const i = 2;
    return [[blk.x0 + i, blk.z0 + i], [blk.x1 - i, blk.z0 + i], [blk.x1 - i, blk.z1 - i], [blk.x0 + i, blk.z1 - i]];
  }

  startWander() {
    const city = this.game.city;
    let blk = city.blockAt(this.pos.x, this.pos.z);
    if (!blk) {
      let best = 1e9;
      for (const [ox, oz] of [[4, 4], [-4, 4], [4, -4], [-4, -4], [10, 0], [-10, 0], [0, 10], [0, -10]]) {
        const b = city.blockAt(this.pos.x + ox, this.pos.z + oz);
        if (b) {
          const d = Math.hypot((b.x0 + b.x1) / 2 - this.pos.x, (b.z0 + b.z1) / 2 - this.pos.z);
          if (d < best) { best = d; blk = b; }
        }
      }
    }
    if (!blk) blk = city.blocks[Math.floor(Math.random() * city.blocks.length)];
    this.blk = blk;
    this.ringDir = chance(0.5) ? 1 : -1;
    const cs = this.corners(blk);
    let bi = 0, bd = 1e9;
    cs.forEach((c, i) => { const d = Math.hypot(c[0] - this.pos.x, c[1] - this.pos.z); if (d < bd) { bd = d; bi = i; } });
    this.ci = bi;
    this.target = { x: cs[bi][0], z: cs[bi][1] };
    this.crossing = false;
    this.leaveSeat();
    this.setState('wander');
  }

  nextWaypoint() {
    const city = this.game.city;
    if (!this.crossing && chance(0.28)) {
      const opts = [];
      for (const c of CROSS) {
        const nci = c.map[this.ci];
        if (nci === undefined) continue;
        const nbx = this.blk.bx + c.dx, nbz = this.blk.bz + c.dz;
        if (nbx < 0 || nbz < 0 || nbx >= GRID || nbz >= GRID) continue;
        opts.push([city.blocks[nbz * GRID + nbx], nci, c.dx !== 0]);
      }
      if (opts.length) {
        const [nb, nci, alongX] = pick(opts);
        this.blk = nb; this.ci = nci;
        const c = this.corners(nb)[nci];
        this.target = { x: c[0], z: c[1] };
        this.crossing = true;
        // wait for the walk signal (crossing along x = crossing a north-south road)
        this.crossAxis = alongX ? 'x' : 'z';
        return;
      }
    }
    this.crossing = false;
    this.ci = (this.ci + this.ringDir + 4) % 4;
    const c = this.corners(this.blk)[this.ci];
    this.target = { x: c[0], z: c[1] };
    if (this.kind !== 'jogger' && chance(0.1)) { this.idle = rand(2, 6); }
  }

  setState(s) {
    if (this.state !== s) { this.state = s; this.stateTime = 0; this.detour = null; this.progressRef = 1e9; this.stuckT = 0; }
  }

  faceTowards(x, z, dt, rate = 10) {
    this.heading = dampAngle(this.heading, Math.atan2(x - this.pos.x, z - this.pos.z), rate, dt);
  }

  /** walk/run towards a point with a simple stuck-detour. returns remaining distance */
  moveTo(tx, tz, speed, dt, stopDist = 0) {
    let gx = tx, gz = tz;
    if (this.detour) {
      this.detour.t -= dt;
      if (this.detour.t <= 0) this.detour = null;
      else { gx = this.detour.x; gz = this.detour.z; }
    }
    const dx = gx - this.pos.x, dz = gz - this.pos.z;
    const d = Math.hypot(dx, dz);
    const real = Math.hypot(tx - this.pos.x, tz - this.pos.z);
    if (real <= stopDist) return real;
    if (d > 0.05) {
      this.faceTowards(gx, gz, dt, 10);
      const step = Math.min(d, speed * dt);
      this.pos.x += (dx / d) * step;
      this.pos.z += (dz / d) * step;
      this.speed = speed;
    }
    this.stuckT += dt;
    if (this.stuckT > 0.8) {
      if (real > this.progressRef - 0.4 && !this.detour && real > 2) {
        const side = chance(0.5) ? 1 : -1;
        const nx = (tx - this.pos.x) / (real || 1), nz = (tz - this.pos.z) / (real || 1);
        this.detour = { x: this.pos.x - nz * side * 8 - nx * 2, z: this.pos.z + nx * side * 8 - nz * 2, t: 1.4 };
      }
      this.progressRef = real;
      this.stuckT = 0;
    }
    return real;
  }

  // ------------------------------------------------------------------ ambient behaviours
  /** stand around doing something for a while */
  startIdle(dur = rand(8, 25), kind = null) {
    if (kind) this.idleKind = kind;
    this.stateDur = dur;
    this.setState('idle');
  }

  sitOn(seat) {
    this.seat = seat;
    seat.taken = this;
    this.pos.set(seat.x, this.game.city.groundHeight(seat.x, seat.z), seat.z);
    this.heading = seat.heading;
    this.stateDur = rand(20, 60);
    this.setState('sit');
  }

  leaveSeat() {
    if (this.seat) { this.seat.taken = null; this.seat = null; }
  }

  joinGroup(group) {
    this.group = group;
    this.idleKind = 'talk';
    this.stateDur = rand(25, 60);
    this.setState('group');
  }

  // ------------------------------------------------------------------ main update
  update(dt) {
    const g = this.game;
    this.punchT = Math.max(0, this.punchT - dt * 3);
    this.punchCooldown -= dt;
    this.sayT -= dt;
    if (this.vehicle) {
      animateHumanoid(this.model, dt, { state: 'drive', dead: this.dead });
      return;
    }
    if (this.dead) {
      this.deadTime += dt;
      if (this.ragdoll) this.updateRagdoll(dt);
      animateHumanoid(this.model, dt, { state: 'dead' });
      this.sync();
      return;
    }
    if (this.ragdoll) {
      this.updateRagdoll(dt);
      animateHumanoid(this.model, dt, { state: 'down' });
      this.sync();
      return;
    }
    this.stateTime += dt;
    this.speed = 0;
    this.aiming = false;
    if (this.isCop) this.updateCop(dt);
    else this.updateCivilian(dt);

    if (this.state !== 'sit') {
      g.city.resolveCircle(this.pos, 0.3, this.pos.y, 1);
      this.pushOutOfVehicles();
    }
    this.pos.y = damp(this.pos.y, g.city.groundHeight(this.pos.x, this.pos.z), 18, dt);

    const w = this.weaponId ? WEAPONS[this.weaponId] : null;
    let state = 'normal';
    if (this.handsUp > 0) state = 'handsup';
    else if (this.cower > 0) state = 'cower';
    else if (this.state === 'sit') state = 'sit';
    const idleNow = this.state === 'idle' || this.state === 'group' || this.state === 'sit' || this.idle > 0 || this.phoneWalker;
    animateHumanoid(this.model, dt, {
      speed: this.speed,
      aim: this.aiming && this.weaponVisible,
      aimPitch: this.aimPitch,
      twoHanded: w && w.twoHanded,
      punch: this.punchT,
      state,
      idle: idleNow ? this.idleKind : null,
    });
    this.sync();
  }

  sync() {
    const r = this.model.root;
    r.position.copy(this.pos);
    r.rotation.y = this.heading;
  }

  pushOutOfVehicles() {
    for (const v of this.game.vehicles) {
      const dx = this.pos.x - v.pos.x, dz = this.pos.z - v.pos.z;
      if (dx * dx + dz * dz > (v.hl + 1) ** 2) continue;
      const l = v.worldToLocal(this.pos.x, this.pos.z);
      const ex = v.hw + 0.3, ez = v.hl + 0.3;
      if (Math.abs(l.x) < ex && Math.abs(l.z) < ez) {
        const px = ex - Math.abs(l.x), pz = ez - Math.abs(l.z);
        if (px < pz) l.x = Math.sign(l.x || 1) * ex; else l.z = Math.sign(l.z || 1) * ez;
        const wp = v.localToWorld(l.x, 0, l.z, _v);
        this.pos.x = wp.x; this.pos.z = wp.z;
      }
    }
  }

  updateCivilian(dt) {
    const g = this.game;
    if (this.handsUp > 0) {
      this.handsUp -= dt;
      this.faceTowards(g.player.pos.x, g.player.pos.z, dt, 6);
      if (this.handsUp <= 0) this.flee(g.player.pos, rand(5, 9));
      return;
    }
    if (this.cower > 0) {
      this.cower -= dt;
      if (this.cower <= 0) this.flee(this.fleeFrom, rand(5, 9), true);
      return;
    }
    switch (this.state) {
      case 'wander': {
        if (!this.target || !this.blk) { this.startWander(); break; }
        if (this.idle > 0) { this.idle -= dt; break; }
        // wait at the kerb for the walk signal
        if (this.crossing && this.crossAxis && this.stateTime > 0.1 && !g.traffic.canCross(this.pos.x, this.pos.z, this.crossAxis)) {
          const d0 = Math.hypot(this.target.x - this.pos.x, this.target.z - this.pos.z);
          if (d0 > 17 && g.city.isRoad(this.pos.x + (this.target.x - this.pos.x) / d0 * 2.5, this.pos.z + (this.target.z - this.pos.z) / d0 * 2.5)) {
            this.faceTowards(this.target.x, this.target.z, dt, 4);
            break;
          }
        }
        const d = this.moveTo(this.target.x, this.target.z, this.crossing ? Math.max(this.walkSpeed, 1.6) * 1.25 : this.walkSpeed, dt);
        if (d < 0.6) { this.nextWaypoint(); if (this.crossing) this.crossAxis = this.crossAxis; }
        this.maybeGreet();
        break;
      }
      case 'idle': {
        if (this.stateTime > this.stateDur) { this.startWander(); break; }
        break;
      }
      case 'group': {
        const gr = this.group;
        if (!gr || this.stateTime > this.stateDur) { this.group = null; this.startWander(); break; }
        this.faceTowards(gr.x, gr.z, dt, 3);
        if (Math.random() < dt * 0.04) g.say(this, pick(LINES.chat), true);
        break;
      }
      case 'sit': {
        if (this.stateTime > this.stateDur) { this.startWander(); break; }
        break;
      }
      case 'flee': {
        _d.set(this.pos.x - this.fleeFrom.x, 0, this.pos.z - this.fleeFrom.z);
        if (_d.lengthSq() < 0.01) _d.set(rand(-1, 1), 0, rand(-1, 1));
        _d.normalize();
        this.moveTo(this.pos.x + _d.x * 10, this.pos.z + _d.z * 10, this.look.age === 'old' ? 3.8 : 6.2, dt);
        if (this.stateTime > this.fleeTime) this.startWander();
        break;
      }
      case 'fight': {
        const p = g.player;
        const tgt = p.vehicle ? p.vehicle.pos : p.pos;
        const d = Math.hypot(tgt.x - this.pos.x, tgt.z - this.pos.z);
        if (p.dead || d > 45 || this.stateTime > 30) { this.showWeapon(false); this.startWander(); break; }
        if (this.weaponId && this.armed) this.gunfight(dt, tgt, d, 16);
        else if (p.vehicle) { this.flee(tgt, 6); }
        else {
          if (d > 1.1) this.moveTo(tgt.x, tgt.z, 5.2, dt);
          else this.faceTowards(tgt.x, tgt.z, dt);
          if (d < 1.4 && this.punchCooldown <= 0) {
            this.punchT = 1; this.punchCooldown = 0.9;
            setTimeout(() => {
              if (!this.dead && !this.ragdoll && Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z) < 1.6 && !p.vehicle) {
                p.takeDamage(7, { attacker: this, type: 'melee', dir: new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading)) });
                g.audio.punch(p.pos);
              }
            }, 150);
          }
        }
        break;
      }
      default:
        this.startWander();
    }
  }

  maybeGreet() {
    const p = this.game.player;
    if (p.vehicle || this.sayT > 0 || Math.random() > 0.004) return;
    if (Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z) < 3.5) {
      this.say(p.weaponModel && p.aiming ? 'handsup' : 'greet');
    }
  }

  /** stand and shoot at a target position (cops & armed civilians) */
  gunfight(dt, tgt, d, range) {
    const g = this.game;
    const los = d < range && g.city.lineOfSight(this.pos.x, this.pos.y + 1.5, this.pos.z, tgt.x, tgt.y + 1.2, tgt.z);
    this.showWeapon(true);
    if (!los) { this.moveTo(tgt.x, tgt.z, 5.6, dt, 2); return; }
    this.faceTowards(tgt.x, tgt.z, dt, 12);
    this.aiming = true;
    this.aimPitch = Math.atan2(tgt.y + 1.1 - (this.pos.y + 1.45), d);
    const st = Math.sin(this.stateTime * 0.7 + this.model.phase) * 1.2;
    this.pos.x += Math.cos(this.heading) * st * dt;
    this.pos.z -= Math.sin(this.heading) * st * dt;
    this.speed = Math.abs(st);
    this.fireCooldown -= dt;
    if (this.fireCooldown <= 0) this.shootAt(tgt, d);
  }

  shootAt(tgt, d) {
    const g = this.game;
    const w = WEAPONS[this.weaponId];
    if (!w) return;
    const p = g.player;
    const muzzle = this.muzzlePos(_v.clone());
    const pv = p.vehicle ? Math.hypot(p.vehicle.vx, p.vehicle.vz) : p.speed;
    const err = 0.4 + d * 0.045 + pv * 0.09 + (this.isCop ? 0 : 0.35);
    const aim = new THREE.Vector3(tgt.x + rand(-err, err), tgt.y + 1.1 + rand(-err, err) * 0.6, tgt.z + rand(-err, err));
    const dir = aim.sub(muzzle).normalize();
    g.combat.fire(this, w, muzzle, dir, { damageMul: 0.22, spreadMul: 1.5 });
    this.model.recoil = 1;
    if (this.isCop && chance(0.08)) this.say('copShoot');
    if (w.auto) {
      this.burst++;
      if (this.burst >= randInt(3, 6)) { this.burst = 0; this.fireCooldown = rand(0.7, 1.3); }
      else this.fireCooldown = w.rate * 1.3;
    } else this.fireCooldown = rand(0.8, 1.6) + w.rate;
  }

  muzzlePos(out) {
    if (this.weaponModel && this.weaponModel.visible) {
      this.model.root.updateMatrixWorld(true);
      return this.weaponModel.userData.muzzle.getWorldPosition(out);
    }
    return out.set(this.pos.x + Math.sin(this.heading) * 0.5, this.pos.y + 1.4, this.pos.z + Math.cos(this.heading) * 0.5);
  }

  updateCop(dt) {
    const g = this.game;
    const wanted = g.wanted.level;
    const p = g.player;
    if (wanted === 0 || p.dead || p.busted) {
      this.showWeapon(false);
      if (this.homeCar && !this.homeCar.exploded && !this.homeCar.driver) {
        const door = this.homeCar.doorPos(1);
        const d = this.moveTo(door.x, door.z, 3, dt);
        if (d < 1.3) this.enterVehicle(this.homeCar, false);
        if (this.stateTime > 25) this.homeCar = null;
        return;
      }
      if (this.state !== 'wander') this.startWander();
      if (this.target) {
        const d = this.moveTo(this.target.x, this.target.z, this.walkSpeed, dt);
        if (d < 0.6) this.nextWaypoint();
      }
      return;
    }
    if (this.state === 'wander' || this.state === 'idle') { this.setState('chase'); if (chance(0.5)) this.say('copChase'); }

    const tgt = p.vehicle ? p.vehicle.pos : p.pos;
    const d = Math.hypot(tgt.x - this.pos.x, tgt.z - this.pos.z);

    const car = this.homeCar;
    if (p.vehicle && car && !car.exploded && car !== p.vehicle && d > 20) {
      const seatFree = !car.driver || !car.passenger;
      const door = car.doorPos(car.driver ? -1 : 1);
      const cd = Math.hypot(door.x - this.pos.x, door.z - this.pos.z);
      if (seatFree && cd < 50) {
        this.showWeapon(false);
        const r = this.moveTo(door.x, door.z, 6, dt);
        if (r < 1.3) this.enterVehicle(car, !!car.driver);
        return;
      }
    }

    if (wanted === 1 && !p.vehicle && !this.isSoldier) {
      this.showWeapon(false);
      if (d > 1.15) this.moveTo(tgt.x, tgt.z, 5.8, dt, 1.0);
      else { this.faceTowards(tgt.x, tgt.z, dt); g.police.arrestAttempt(this, dt); if (chance(0.01)) g.say(this, "You're under arrest!"); }
      return;
    }
    if (d < 1.6 && !p.vehicle && p.speed < 1.5 && !this.isSoldier) g.police.arrestAttempt(this, dt);
    if (p.vehicle && d < 3.2 && p.vehicle.speed < 1.2 && !this.isSoldier) g.police.arrestAttempt(this, dt);
    const range = wanted >= 4 ? 30 : 22;
    if (d > range) { this.showWeapon(wanted >= 2); this.moveTo(tgt.x, tgt.z, 6, dt, 2); return; }
    this.gunfight(dt, tgt, d, range);
  }

  // ------------------------------------------------------------------ reactions
  flee(from, time = rand(6, 11), noCower = false) {
    if (this.dead || this.vehicle || this.isCop) return;
    if (this.state === 'fight') return;
    this.leaveSeat();
    this.group = null;
    this.fleeFrom.copy(from);
    this.handsUp = 0;
    if (!noCower && this.timid && this.cower <= 0 && this.state !== 'flee') {
      this.cower = rand(2.5, 5);
      this.say('flee');
      return;
    }
    if (this.state !== 'flee' && chance(0.5)) this.say('flee');
    this.fleeTime = time;
    this.setState('flee');
  }

  provoke() {
    if (this.dead || this.isCop || this.vehicle) return;
    this.leaveSeat();
    if (this.tough || this.armed) {
      if (this.state !== 'fight') this.say('fight');
      this.setState('fight');
      if (this.armed) this.showWeapon(true);
    } else this.flee(this.game.player.pos);
  }

  threaten() {
    if (this.dead || this.isCop || this.vehicle || this.ragdoll) return;
    if (this.state === 'fight') return;
    if (this.armed) { this.provoke(); return; }
    if (this.state !== 'flee' && this.handsUp <= 0 && this.cower <= 0) {
      this.leaveSeat();
      this.handsUp = rand(2, 4);
      this.say('handsup');
    }
  }

  bumped() {
    if (this.dead || this.isCop || this.vehicle || this.state === 'flee' || this.state === 'fight') return;
    this.say('bumped');
    if (this.tough && chance(0.25)) this.provoke();
  }

  takeDamage(amount, info = {}) {
    const g = this.game;
    const dir = info.dir;
    if (this.dead) {
      // bodies still react to hits
      if (info.force) this.launch(dir, info.force);
      else if (dir && info.knock && this.deadTime < 0.3) { this.vel.x += dir.x * info.knock; this.vel.z += dir.z * info.knock; if (!this.ragdoll) this.launchSoft(); }
      return;
    }
    this.health -= amount;
    const hp = info.point || _v.set(this.pos.x, this.pos.y + 1.2, this.pos.z);
    if (info.type !== 'explosion' && info.type !== 'fall') {
      g.effects.blood(hp, info.headshot ? 22 : 10, dir);
      if (dir) g.effects.bloodSplatter(hp, dir);
    }
    // flinch away from the hit
    if (dir) {
      const side = Math.cos(this.heading) * dir.x - Math.sin(this.heading) * dir.z;
      flinch(this.model, Math.sign(side), info.type === 'melee' ? 1 : 0.8);
      if (!this.vehicle) { this.pos.x += dir.x * 0.12; this.pos.z += dir.z * 0.12; }
    }
    // shotgun pellets in the same frame add up
    if (this.knockFrame !== g.frame) { this.knockFrame = g.frame; this.knockAcc = 0; }
    this.knockAcc += info.knock || 0;
    const byPlayer = info.attacker && info.attacker.isPlayer;
    if (this.health <= 0) {
      this.die(info);
      if (byPlayer) g.wanted.crime(this.isCop ? 'killCop' : 'kill', this.pos);
      return;
    }
    if (byPlayer) g.wanted.crime(this.isCop ? 'hurtCop' : 'hurt', this.pos);
    if (info.force) this.launch(dir, info.force);
    else if (this.knockAcc > 7 && dir) this.launch(dir, this.knockAcc * 0.8);
    else if (info.type === 'melee' && dir && chance(0.25)) this.launch(dir, 3);
    if (this.vehicle) return;
    if (info.type === 'car') this.say('hit', true);
    if (byPlayer) this.provoke();
    else if (!this.isCop) this.flee(info.attacker ? info.attacker.pos : this.pos);
  }

  die(info = {}) {
    const g = this.game;
    this.dead = true;
    this.deadTime = 0;
    this.health = 0;
    this.handsUp = 0;
    this.cower = 0;
    this.leaveSeat();
    this.showWeapon(false);
    this.model.fallDir = chance(0.5) ? 1 : -1;
    const dir = info.dir;
    if (dir) {
      const fwd = Math.sin(this.heading) * dir.x + Math.cos(this.heading) * dir.z;
      this.model.fallDir = fwd > 0 ? 1 : -1;
    }
    if (this.vehicle) {
      const v = this.vehicle;
      if (v.driver === this && v.ai) { v.ai.disabled = true; v.ctrl.throttle = 0; v.ctrl.steer = 0; }
      return;
    }
    if (info.force) this.launch(dir, info.force);
    else if (dir && info.type === 'bullet') {
      // carried by the shot's momentum
      this.vel.set(dir.x * (1.5 + this.knockAcc * 0.9), 0.8, dir.z * (1.5 + this.knockAcc * 0.9));
      this.launchSoft();
    }
    const pos = this.pos.clone();
    setTimeout(() => {
      if (!this.removed) g.effects.decal(this.pos.x, this.pos.z, rand(0.9, 1.4), g.effects.bloodMat, 45, 0.6);
    }, 600);
    if (this.money > 0) g.pickups.spawnMoney(pos, this.isCop ? this.money + 40 : this.money);
    if (this.isCop && this.weaponId && chance(0.6)) g.pickups.spawnWeaponDrop(pos, this.weaponId);
    else if (this.armed && this.weaponId) g.pickups.spawnWeaponDrop(pos, this.weaponId);
  }

  launch(dir, force) {
    if (this.vehicle) return;
    const d = dir || new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)).normalize();
    this.vel.set(d.x * force, 3 + force * 0.35, d.z * force);
    this.ragdoll = true;
    this.getUp = 0;
    this.handsUp = 0;
    this.cower = 0;
    this.leaveSeat();
    this.model.fallDir = Math.sin(this.heading) * d.x + Math.cos(this.heading) * d.z > 0 ? 1 : -1;
    this.pos.y += 0.05;
  }

  /** stagger/slide using whatever velocity is already set */
  launchSoft() {
    this.ragdoll = true;
    this.getUp = 0;
    this.pos.y += 0.02;
  }

  hitByCar(v, speed) {
    const now = this.game.time;
    if (now - this.lastCarHit < 0.6) return;
    this.lastCarHit = now;
    const g = this.game;
    const dmg = v.def.tracked ? 999 : speed * speed * 0.32;
    const d = new THREE.Vector3(v.vx, 0, v.vz).normalize();
    g.audio.punch(this.pos, 1.3);
    g.effects.blood(_v.set(this.pos.x, this.pos.y + 1, this.pos.z), 10, d);
    this.takeDamage(dmg, { attacker: v.driver, dir: d, type: 'car', force: 0 });
    this.vel.set(v.vx * 0.85 + rand(-1, 1), 2.5 + speed * 0.28, v.vz * 0.85 + rand(-1, 1));
    this.ragdoll = true;
    this.getUp = 0;
    this.model.fallDir = -1;
    this.pos.y += 0.1;
  }

  updateRagdoll(dt) {
    const g = this.game;
    this.vel.y -= GRAVITY * dt;
    this.pos.addScaledVector(this.vel, dt);
    const hit = g.city.resolveCircle(this.pos, 0.3, this.pos.y, 0);
    if (hit) {
      const vn = this.vel.x * hit.nx + this.vel.z * hit.nz;
      if (vn < 0) { this.vel.x -= 1.5 * vn * hit.nx; this.vel.z -= 1.5 * vn * hit.nz; }
      if (vn < -8 && !this.dead) this.takeDamage(-vn * 3, { type: 'fall' });
    }
    const gh = g.city.groundHeight(this.pos.x, this.pos.z);
    if (this.pos.y <= gh) {
      this.pos.y = gh;
      if (this.vel.y < -9 && !this.dead) this.takeDamage((-this.vel.y - 9) * 6, { type: 'fall' });
      this.vel.y = this.vel.y < -3 ? -this.vel.y * 0.25 : 0;
      this.vel.x *= Math.exp(-5 * dt); this.vel.z *= Math.exp(-5 * dt);
    }
    if (this.pos.y > gh + 0.3) this.heading += dt * 3;
    if (!this.dead && this.pos.y <= gh + 0.01 && Math.hypot(this.vel.x, this.vel.z) < 0.5) {
      this.getUp += dt;
      if (this.getUp > 1.4) {
        this.ragdoll = false;
        if (this.isCop) this.setState('chase');
        else if (this.state !== 'fight') this.flee(g.player.pos, rand(6, 10), true);
      }
    }
    if (this.dead && this.pos.y <= gh + 0.01 && Math.hypot(this.vel.x, this.vel.z) < 0.3) this.ragdoll = false;
  }

  // ------------------------------------------------------------------ vehicles
  enterVehicle(v, passenger = false) {
    this.leaveSeat();
    this.game.scene.remove(this.model.root);
    v.seat(this, passenger);
    this.vehicle = v;
    this.showWeapon(false);
    this.setState('inCar');
  }

  exitVehicle(side = 1) {
    const v = this.vehicle;
    if (!v) return;
    v.unseat(this, this.game.scene);
    this.vehicle = null;
    const d = v.doorPos(side);
    this.pos.set(d.x, v.pos.y, d.z);
    this.game.city.resolveCircle(this.pos, 0.3, 0, 1);
    this.heading = v.heading + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
    this.model.root.rotation.set(0, this.heading, 0);
    if (this.dead) { this.model.fall = 1; this.model.fallDir = -1; }
    this.sync();
  }

  /** pulled from the car by the player */
  jacked(side) {
    this.exitVehicle(side);
    if (this.dead) return;
    const g = this.game;
    this.launch(new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading)), 2.5);
    this.say('jacked', true);
    if (this.isCop) { this.setState('chase'); return; }
    if (this.tough || this.armed) { this.setState('fight'); if (this.armed) this.showWeapon(true); }
    else this.flee(g.player.pos, rand(8, 12), true);
  }

  dispose() {
    this.removed = true;
    this.leaveSeat();
    if (this.vehicle) this.vehicle.unseat(this, this.game.scene);
    this.game.scene.remove(this.model.root);
    disposeHumanoid(this.model);
  }
}
