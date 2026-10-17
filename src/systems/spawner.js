import { Vehicle, CIVILIAN_TYPES } from '../entities/vehicle.js';
import { Ped } from '../entities/ped.js';
import { Dog } from '../entities/dog.js';
import { DriverAI, randomLaneSpawn, randomParkingSpot } from '../entities/traffic.js';
import {
  PED_TARGET, TRAFFIC_TARGET, PED_SPAWN_MIN, PED_SPAWN_MAX, PED_DESPAWN, CAR_SPAWN_MIN, CAR_SPAWN_MAX, CAR_DESPAWN, GRID,
} from '../config.js';
import { pick, chance, rand } from '../utils.js';

export class Spawner {
  constructor(game) {
    this.game = game;
    this.t = 0;
  }

  visible(x, z, margin = 0.35) {
    const rig = this.game.rig;
    const dx = x - rig.pos.x, dz = z - rig.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    return (dx * rig.forward.x + dz * rig.forward.z) / d > margin;
  }

  /** fill the city around the player right at the start */
  initial() {
    for (let i = 0; i < PED_TARGET; i++) this.spawnPed(8, PED_SPAWN_MAX, false);
    for (let i = 0; i < TRAFFIC_TARGET; i++) this.spawnCar(20, CAR_SPAWN_MAX, false);
    for (let i = 0; i < 10; i++) this.spawnParked(10, 110, false);
  }

  center() {
    const p = this.game.player;
    return p.vehicle ? p.vehicle.pos : p.pos;
  }

  spawnPed(min = PED_SPAWN_MIN, max = PED_SPAWN_MAX, hide = true) {
    const g = this.game, c = this.center();
    for (let tries = 0; tries < 12; tries++) {
      const a = Math.random() * Math.PI * 2, r = rand(min, max);
      const blk = g.city.blockAt(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r);
      if (!blk) continue;
      const pt = g.city.randomSidewalkPoint(blk);
      const d = Math.hypot(pt.x - c.x, pt.z - c.z);
      if (d < min || d > max) continue;
      if (hide && d < 80 && this.visible(pt.x, pt.z)) continue;
      const night = g.sky.night;
      const cop = chance(0.06);
      const p = this.makePed(pt.x, pt.z, { cop });
      if (night > 0.5 && chance(0.3)) p.walkSpeed *= 1.2;
      if (cop || p.kind === 'jogger') return p;
      // give the street some life: loiterers, chatting groups, dog walkers, bench sitters
      const roll = Math.random();
      if (roll < 0.13) {
        p.startIdle(rand(10, 35));
        p.heading = rand(0, 6.28);
      } else if (roll < 0.22) {
        const group = { x: pt.x + rand(-0.4, 0.4), z: pt.z + rand(-0.4, 0.4) };
        const n = chance(0.5) ? 2 : 3;
        const members = [p];
        for (let i = 1; i < n; i++) members.push(this.makePed(pt.x, pt.z, {}));
        members.forEach((m, i) => {
          const a = (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
          m.pos.set(group.x + Math.cos(a) * 0.75, m.pos.y, group.z + Math.sin(a) * 0.75);
          m.joinGroup(group);
          m.heading = Math.atan2(group.x - m.pos.x, group.z - m.pos.z);
          m.sync();
        });
      } else if (roll < 0.3 && !night) {
        const seat = g.city.seats.find((s) => !s.taken && Math.hypot(s.x - c.x, s.z - c.z) > min * 0.6 && Math.hypot(s.x - c.x, s.z - c.z) < max && (!hide || !this.visible(s.x, s.z)));
        if (seat) { p.sitOn(seat); p.idleKind = pick(['phone', 'look', 'look']); p.sync(); }
      } else if (roll < 0.36 && g.dogs.length < 6) {
        const dog = new Dog(g, p);
        dog.pos.copy(p.pos).add({ x: 0.8, y: 0, z: 0.4 });
        g.dogs.push(dog);
        p.walkSpeed = Math.min(p.walkSpeed, 1.4);
      }
      return p;
    }
    return null;
  }

  makePed(x, z, opts) {
    const g = this.game;
    const p = new Ped(g, opts);
    p.pos.set(x, g.city.groundHeight(x, z), z);
    p.startWander();
    p.heading = rand(0, 6.28);
    p.sync();
    g.peds.push(p);
    return p;
  }

  /** hot dog vendors stay at their carts while the player is around */
  staffStands() {
    const g = this.game, c = this.center();
    for (const s of g.city.foodStands) {
      const d = Math.hypot(s.x - c.x, s.z - c.z);
      const shop = g.city.shops.find((q) => q.type === 'food' && q.x === s.x && q.z === s.z);
      if (d > 110 || !shop) continue;
      if (g.peds.some((q) => q.vendorOf === shop && !q.dead)) continue;
      if (shop.restaffT && g.time < shop.restaffT) continue;
      if (d < 50 && this.visible(s.x, s.z)) continue;
      const v = new Ped(g, { kind: 'vendor' });
      v.vendorOf = shop;
      v.pos.set(s.vx, g.city.groundHeight(s.vx, s.vz), s.vz);
      v.startIdle(1e9, pick(['crossed', 'look', 'phone']));
      v.heading = Math.atan2(s.x - s.vx, s.z - s.vz);
      v.sync();
      v.money = 120;
      g.peds.push(v);
      shop.restaffT = g.time + 60;
    }
  }

  spawnCar(min = CAR_SPAWN_MIN, max = CAR_SPAWN_MAX, hide = true) {
    const g = this.game, c = this.center();
    const s = randomLaneSpawn(g.city, c.x, c.z, min, max, (x, z) => {
      if (hide && Math.hypot(x - c.x, z - c.z) < 110 && this.visible(x, z, 0.3)) return false;
      return !g.vehicles.some((v) => Math.hypot(v.pos.x - x, v.pos.z - z) < 12);
    });
    if (!s) return null;
    const kind = chance(0.04) ? 'police' : pick(CIVILIAN_TYPES);
    const v = new Vehicle(kind);
    v.place(s.x, s.z, s.heading);
    g.addVehicle(v);
    const d = new Ped(g, { cop: kind === 'police' });
    g.peds.push(d);
    d.enterVehicle(v, false);
    if (kind === 'police') d.homeCar = v;
    v.ai = new DriverAI(v, g, 'civil');
    v.ai.startOnEdge(s.a, s.b);
    const sp = v.ai.cruise * 0.8;
    v.vx = Math.sin(s.heading) * sp; v.vz = Math.cos(s.heading) * sp;
    return v;
  }

  spawnParked(min, max, hide = true) {
    const g = this.game, c = this.center();
    const s = randomParkingSpot(g.city, c.x, c.z, min, max);
    if (!s) return null;
    if (hide && this.visible(s.x, s.z, 0.3) && Math.hypot(s.x - c.x, s.z - c.z) < 100) return null;
    if (g.vehicles.some((v) => Math.hypot(v.pos.x - s.x, v.pos.z - s.z) < 7)) return null;
    const v = new Vehicle(pick(CIVILIAN_TYPES));
    v.place(s.x, s.z, s.heading);
    g.addVehicle(v);
    v.parked = true;
    return v;
  }

  update(dt) {
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.35;
    const g = this.game, c = this.center();
    const night = g.sky.night;

    // ---- despawn far things
    for (const p of [...g.peds]) {
      if (p.vehicle) continue;
      const d = Math.hypot(p.pos.x - c.x, p.pos.z - c.z);
      const far = d > PED_DESPAWN || (p.dead && p.deadTime > 50 && !this.visible(p.pos.x, p.pos.z));
      if (p.vendorOf && d < 130 && !p.dead) continue;
      if (far && !(p.isCop && g.wanted.level > 0 && d < 200)) g.removePed(p);
    }
    for (const dog of [...g.dogs]) {
      const d = Math.hypot(dog.pos.x - c.x, dog.pos.z - c.z);
      if (d > PED_DESPAWN || (dog.dead && d > 60)) { dog.dispose(); g.dogs.splice(g.dogs.indexOf(dog), 1); }
    }
    this.staffStands();
    for (const v of [...g.vehicles]) {
      if (v === g.player.vehicle || v.keep && Math.hypot(v.pos.x - c.x, v.pos.z - c.z) < 300) continue;
      const d = Math.hypot(v.pos.x - c.x, v.pos.z - c.z);
      let remove = d > CAR_DESPAWN;
      if (v === g.lastPlayerCar && d < 280) remove = false;
      if ((v.isPolice || v.isArmy) && v.ai && g.wanted.level > 0 && d < 260) remove = false;
      if (v.depot && d < 400) remove = false;
      if (v.exploded && v.deadTime > 40 && !this.visible(v.pos.x, v.pos.z)) remove = true;
      if (v.ai && v.ai.stuckCount > 4 && !this.visible(v.pos.x, v.pos.z) && d > 40) remove = true;
      if (remove) g.removeVehicle(v);
    }

    // ---- populate
    const pedTarget = Math.round(PED_TARGET * (1 - night * 0.45));
    let peds = 0;
    for (const p of g.peds) if (!p.vehicle && !p.dead && !(p.isCop && p.homeCar) && !p.vendorOf) peds++;
    if (peds < pedTarget) this.spawnPed();

    let cars = 0, parked = 0;
    for (const v of g.vehicles) {
      if (v.ai && v.ai.mode === 'civil') cars++;
      if (v.parked) parked++;
    }
    if (cars < TRAFFIC_TARGET) this.spawnCar();
    if (parked < 10 && chance(0.3)) this.spawnParked(CAR_SPAWN_MIN - 20, CAR_SPAWN_MAX - 20);
  }
}
