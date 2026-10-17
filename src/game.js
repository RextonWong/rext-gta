import * as THREE from 'three';
import { City } from './world/city.js';
import { Sky } from './world/sky.js';
import { setAnisotropy } from './world/textures.js';
import { Effects } from './systems/effects.js';
import { Audio } from './systems/audio.js';
import { Input } from './systems/input.js';
import { CameraRig } from './systems/camera.js';
import { Combat } from './systems/weapons.js';
import { Wanted } from './systems/wanted.js';
import { Police } from './systems/police.js';
import { Pickups } from './systems/pickups.js';
import { Cheats } from './systems/cheats.js';
import { Spawner } from './systems/spawner.js';
import { HUD } from './ui/hud.js';
import { Player } from './entities/player.js';
import { Props } from './world/props.js';
import { Weather } from './world/weather.js';
import { Interactions } from './systems/interactions.js';
import { Vehicle, CAR_SHARED } from './entities/vehicle.js';
import { rand, chance } from './utils.js';

export class Game {
  constructor(container) {
    this.container = container;
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;
    setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 2500);

    this.time = 0;
    this.frame = 0;
    this.timeScale = 1;
    this.peds = [];
    this.vehicles = [];
    this.dogs = [];
    this.lastPlayerCar = null;
    this.state = 'menu';
    this.deathT = 0;

    this.city = new City(this.scene);
    this.sky = new Sky(this.scene, renderer);
    this.effects = new Effects(this.scene, this.camera);
    this.effects.groundFn = (x, z) => this.city.groundHeight(x, z);
    this.effects.city = this.city;
    this.effects.onTink = (p, heavy) => this.audio.tink(p, heavy);
    this.props = new Props(this);
    this.traffic = this.props.lights;
    this.effects.setPixelScale(window.innerHeight);
    this.audio = new Audio();
    this.input = new Input(renderer.domElement);
    this.cheats = new Cheats(this);
    this.combat = new Combat(this);
    this.wanted = new Wanted(this);
    this.police = new Police(this);
    this.hud = new HUD(this);
    this.player = new Player(this);
    this.rig = new CameraRig(this.camera, this);
    this.pickups = new Pickups(this);
    this.spawner = new Spawner(this);
    this.weather = new Weather(this);
    this.interactions = new Interactions(this);

    this.headlight = new THREE.SpotLight(0xfff0d0, 0, 70, 0.55, 0.6, 1.4);
    this.scene.add(this.headlight, this.headlight.target);

    this.input.onType = (ch) => { if (this.state === 'play') this.cheats.type(ch); };

    // start on the central plaza, with a getaway car waiting
    const plaza = this.city.blocks.find((b) => b.type === 'plaza');
    const sx = plaza.x0 + 6, sz = plaza.z1 - 2;
    this.player.spawn(sx, sz, Math.PI);
    this.rig.yaw = 0;
    this.player.giveWeapon('pistol', 51);
    this.player.select('pistol');
    const car = new Vehicle('sports', 0xd01818);
    car.place(sx + 6, plaza.z1 + 6.5, Math.PI / 2);
    this.addVehicle(car);
    car.parked = true;
    this.pickups.add('uzi', sx - 3, sz - 3, { respawn: 30 });
    this.pickups.add('armor', sx + 3, sz - 3, { respawn: 60 });

    this.rig.update(0.016);
    this.spawnDepotTank();
    this.spawner.initial();
    this.hud.refreshWeapon();

    window.addEventListener('resize', () => this.resize());
  }

  /** the army keeps a tank parked at the depot in the docks */
  spawnDepotTank() {
    const d = this.city.armyDepot;
    if (!d) return;
    const v = new Vehicle('tank');
    v.place(d.x, d.z, d.heading);
    v.depot = true;
    v.parked = true;
    this.addVehicle(v);
    this.depotTank = v;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.effects.setPixelScale(h);
  }

  // ------------------------------------------------------------------ registry
  addVehicle(v) {
    this.vehicles.push(v);
    this.scene.add(v.group);
  }

  removeVehicle(v) {
    for (const o of [v.driver, v.passenger]) if (o && !o.isPlayer) this.removePed(o);
    v.dispose(this.scene);
    const i = this.vehicles.indexOf(v);
    if (i >= 0) this.vehicles.splice(i, 1);
    if (this.lastPlayerCar === v) this.lastPlayerCar = null;
  }

  removePed(p) {
    p.dispose();
    const i = this.peds.indexOf(p);
    if (i >= 0) this.peds.splice(i, 1);
  }

  /** something scary happened: civilians flee, drivers panic */
  alert(pos, radius, source, honk = false) {
    for (const p of this.peds) {
      if (p.dead || p.isCop) continue;
      const d = Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z);
      if (d > radius) continue;
      if (p.vehicle) {
        if (!honk && p.vehicle.ai && p.vehicle.driver === p) p.vehicle.ai.panic = rand(8, 14);
        continue;
      }
      if (honk) { if (d < 6) p.flee(pos, 1.5); continue; }
      if (source && source.isPlayer && (p.tough || p.armed) && d < 12 && chance(0.4)) p.provoke();
      else p.flee(pos);
    }
  }

  cameraShake(a) { this.effects.shake = Math.min(1.3, Math.max(this.effects.shake, a)); }

  say(entity, text) { this.hud.say(entity, text); }

  onEnterVehicle(v) {
    v.parked = false;
    v.keep = false;
    this.lastPlayerCar = v;
  }

  onPlayerDeath() {
    this.deathT = 0;
    this.hud.bigText('WASTED', 'wasted');
    this.container.classList.add('wasted');
    this.timeScale = 0.35;
    this.audio.wasted();
    this.audio.setRadio(false);
  }

  onPlayerBusted() {
    this.deathT = 0;
    this.hud.bigText('BUSTED', 'busted');
    this.container.classList.add('wasted');
    this.timeScale = 0.6;
    this.audio.wasted();
    this.audio.setRadio(false);
  }

  respawn() {
    const p = this.player;
    const busted = p.busted;
    const spot = busted ? this.city.policeStation : this.city.hospital;
    this.police.clearAll();
    this.wanted.setLevel(0);
    const fee = Math.min(p.money, busted ? 1500 : 1000);
    p.money -= fee;
    if (busted) p.clearWeapons();
    p.health = 100;
    p.armor = 0;
    p.spawn(spot.x, spot.z, 0);
    this.rig.yaw = Math.PI;
    this.rig.pitch = -0.1;
    this.timeScale = this.cheats.slowmo ? 0.45 : 1;
    this.container.classList.remove('wasted');
    this.hud.hideBigText();
    this.hud.notice(busted
      ? `The cops confiscated your weapons and fined you <b>$${fee}</b>.`
      : `Hospital bill: <b>$${fee}</b>. Try to be more careful.`, 5000);
    this.hud.refreshWeapon();
  }

  // ------------------------------------------------------------------ physics between entities
  vehicleCollisions() {
    const vs = this.vehicles;
    const fA = { x: 0, z: 0 }, fB = { x: 0, z: 0 };
    for (let i = 0; i < vs.length; i++) {
      const A = vs[i];
      for (let j = i + 1; j < vs.length; j++) {
        const B = vs[j];
        const dx = A.pos.x - B.pos.x, dz = A.pos.z - B.pos.z;
        const R = A.hl + B.hl;
        if (dx * dx + dz * dz > R * R) continue;
        if (Math.abs(A.pos.y - B.pos.y) > 1.6) continue;
        fA.x = Math.sin(A.heading); fA.z = Math.cos(A.heading);
        fB.x = Math.sin(B.heading); fB.z = Math.cos(B.heading);
        let best = 0, nx = 0, nz = 0, cx = 0, cz = 0;
        for (const oa of A.circleOffsets) {
          const ax = A.pos.x + fA.x * oa, az = A.pos.z + fA.z * oa;
          for (const ob of B.circleOffsets) {
            const bx = B.pos.x + fB.x * ob, bz = B.pos.z + fB.z * ob;
            const ddx = ax - bx, ddz = az - bz;
            const d = Math.hypot(ddx, ddz);
            const pen = A.radius + B.radius - d;
            if (pen > best && d > 1e-4) { best = pen; nx = ddx / d; nz = ddz / d; cx = (ax + bx) / 2; cz = (az + bz) / 2; }
          }
        }
        if (best <= 0) continue;
        // tanks grind cars into scrap
        if (A.def.tracked !== B.def.tracked) {
          const tank = A.def.tracked ? A : B, car = tank === A ? B : A;
          if (tank.speed > 1.2 || Math.abs(tank.angVel) > 0.3) {
            car.takeDamage(1.1, tank.driver, this);
            car.crush = Math.min(1, car.crush + 0.02);
            car.group.scale.y = 1 - car.crush * 0.45;
            if (this.frame % 12 === 0) { this.audio.crash(car.pos, 0.5); this.effects.sparks({ x: cx, y: car.pos.y + 0.5, z: cz }, 5, nx, 0.5, nz); }
            if (car.driver && !car.driver.isPlayer && car.ai && car.ai.mode === 'civil') car.ai.panic = 10;
          }
        }
        const mA = A.def.mass, mB = B.def.mass, mt = mA + mB;
        A.pos.x += nx * best * (mB / mt); A.pos.z += nz * best * (mB / mt);
        B.pos.x -= nx * best * (mA / mt); B.pos.z -= nz * best * (mA / mt);
        const vn = (A.vx - B.vx) * nx + (A.vz - B.vz) * nz;
        if (vn >= 0) continue;
        const e = 0.3;
        const jimp = (-(1 + e) * vn) / (1 / mA + 1 / mB);
        A.vx += (nx * jimp) / mA; A.vz += (nz * jimp) / mA;
        B.vx -= (nx * jimp) / mB; B.vz -= (nz * jimp) / mB;
        const rAx = cx - A.pos.x, rAz = cz - A.pos.z, rBx = cx - B.pos.x, rBz = cz - B.pos.z;
        A.angVel -= (rAz * nx - rAx * nz) * (jimp / mA) * 0.25;
        B.angVel += (rBz * nx - rBx * nz) * (jimp / mB) * 0.25;
        const impact = -vn;
        if (impact > 3.5) {
          A.takeDamage((impact - 3.5) * 1.7 * (mB / mt) * 2, B.driver, this);
          B.takeDamage((impact - 3.5) * 1.7 * (mA / mt) * 2, A.driver, this);
          if (A.crashCooldown <= 0 || B.crashCooldown <= 0) {
            this.audio.crash({ x: cx, z: cz }, impact / 12);
            this.effects.sparks({ x: cx, y: A.pos.y + 0.6, z: cz }, 10, nx, 0.6, nz);
            A.crashCooldown = B.crashCooldown = 0.3;
          }
          const pl = A.driver && A.driver.isPlayer ? A : B.driver && B.driver.isPlayer ? B : null;
          if (pl) {
            this.cameraShake(Math.min(0.8, impact / 18));
            const other = pl === A ? B : A;
            if (other.isPolice && other.driver && other.driver.isCop && impact > 6) this.wanted.crime('hitCop', other.pos);
            if (other.ai && other.ai.mode === 'civil') other.ai.panic = 10;
          }
        }
      }
    }

    // vehicles hitting people
    const humans = this.peds;
    for (const v of vs) {
      const sp = v.speed;
      if (sp < 3.5) continue;
      const test = (h) => {
        if (h.vehicle || (h.dead && !h.ragdoll && h.deadTime > 3)) return;
        const dx = h.pos.x - v.pos.x, dz = h.pos.z - v.pos.z;
        if (dx * dx + dz * dz > (v.hl + 1) ** 2) return;
        if (h.pos.y > v.pos.y + v.height - 0.4) return;
        const l = v.worldToLocal(h.pos.x, h.pos.z);
        if (Math.abs(l.x) < v.hw + 0.35 && Math.abs(l.z) < v.hl + 0.35) {
          h.hitByCar(v, sp);
          v.vx *= 0.94; v.vz *= 0.94;
          if (v.driver && v.driver.isPlayer) this.cameraShake(0.15);
        }
      };
      for (const h of humans) test(h);
      if (v.driver !== this.player) test(this.player);
    }
  }

  separatePeople() {
    const list = this.peds;
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const a = list[i];
      if (a.vehicle || a.dead || a.ragdoll) continue;
      for (let j = i + 1; j < n; j++) {
        const b = list[j];
        if (b.vehicle || b.dead || b.ragdoll) continue;
        const dx = a.pos.x - b.pos.x, dz = a.pos.z - b.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 0.36 && d2 > 1e-6) {
          const d = Math.sqrt(d2), push = (0.6 - d) / 2;
          a.pos.x += (dx / d) * push; a.pos.z += (dz / d) * push;
          b.pos.x -= (dx / d) * push; b.pos.z -= (dz / d) * push;
        }
      }
      const p = this.player;
      if (!p.vehicle && !p.dead) {
        const dx = a.pos.x - p.pos.x, dz = a.pos.z - p.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 0.42 && d2 > 1e-6) {
          const d = Math.sqrt(d2), push = 0.65 - d;
          a.pos.x += (dx / d) * push; a.pos.z += (dz / d) * push;
          if (p.speed > 3 && !a.isCop) a.bumped();
        }
      }
    }
  }

  /**
   * Level of detail for the rigged characters, every frame: cull people outside the view or far away,
   * pick an animation rate by distance, and keep shadows / eyeballs for the ones close to the camera.
   */
  characterLod() {
    const cam = this.camera;
    this._frustum = this._frustum || new THREE.Frustum();
    this._pm = this._pm || new THREE.Matrix4();
    this._sph = this._sph || new THREE.Sphere(new THREE.Vector3(), 1.4);
    this._pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this._frustum.setFromProjectionMatrix(this._pm);
    const set = (h, pos, inCar, always) => {
      const d = cam.position.distanceTo(pos);
      this._sph.center.set(pos.x, pos.y + 1, pos.z);
      const visible = inCar === 'tank' ? false : always || (d < (inCar ? 30 : 80) && this._frustum.intersectsSphere(this._sph));
      h.hidden = !visible;
      if (h.root.visible !== visible) h.root.visible = visible;
      h.lod = always || d < 22 ? 0 : d < 55 ? 1 : 2;
      const shadow = visible && d < 20;
      if (h.shadowOn !== shadow) {
        h.shadowOn = shadow;
        h.model.traverse((o) => { if (o.isMesh) o.castShadow = shadow; });
      }
      const eyes = visible && d < 16;
      if (h.eyesOn !== eyes) { h.eyesOn = eyes; for (const e of h.eyes) e.visible = eyes; }
    };
    for (const p of this.peds) {
      if (!p.model.real) continue;
      set(p.model, p.vehicle ? p.vehicle.pos : p.pos, p.vehicle ? (p.vehicle.def.tracked ? 'tank' : true) : false, false);
    }
    const pl = this.player;
    if (pl.model.real) set(pl.model, pl.pos, pl.vehicle && pl.vehicle.def.tracked ? 'tank' : false, !(pl.vehicle && pl.vehicle.def.tracked));
  }

  /** only things near the camera cast shadows: halves the shadow-pass draw calls in busy streets */
  shadowLod() {
    const c = this.camera.position;
    const set = (root, on) => {
      if (root.userData.shadowOn === on) return;
      root.userData.shadowOn = on;
      root.traverse((o) => {
        if (!o.isMesh) return;
        if (o.userData.castsShadow === undefined) o.userData.castsShadow = o.castShadow; // remember the original
        o.castShadow = on && o.userData.castsShadow;
      });
    };
    for (const p of this.peds) if (!p.vehicle && !p.model.real) set(p.model.root, p.pos.distanceToSquared(c) < 45 * 45);
    for (const v of this.vehicles) set(v.group, v.pos.distanceToSquared(c) < 90 * 90);
  }

  // ------------------------------------------------------------------ main update
  update(dt, realDt) {
    this.time += dt;
    this.frame++;
    const p = this.player;

    if (this.state === 'play') this.rig.look(this.input.mouse.dx, this.input.mouse.dy);
    p.update(dt);

    for (const v of this.vehicles) if (v.ai) v.ai.update(dt);
    const pp = p.vehicle ? p.vehicle.pos : p.pos;
    for (const v of this.vehicles) {
      const d = Math.abs(v.pos.x - pp.x) + Math.abs(v.pos.z - pp.z);
      if (d < 320 || v.isPolice) v.update(dt, this);
    }
    this.vehicleCollisions();
    this.characterLod();
    for (const ped of this.peds) ped.update(dt);
    for (const dog of this.dogs) dog.update(dt);
    if (this.frame % 15 === 0) this.shadowLod();
    this.separatePeople();
    this.combat.update(dt);
    this.wanted.update(dt);
    this.police.update(dt);
    this.pickups.update(dt);
    this.props.update(dt);
    this.interactions.update(dt);
    this.weather.update(dt);
    this.spawner.update(dt);
    // restock the army depot once the old tank is gone and nobody is watching
    if (this.frame % 300 === 0 && this.city.armyDepot) {
      const t = this.depotTank, d = this.city.armyDepot;
      const gone = !t || !this.vehicles.includes(t) || t.exploded || Math.hypot(t.pos.x - d.x, t.pos.z - d.z) > 40;
      const away = Math.hypot(pp.x - d.x, pp.z - d.z) > 120;
      if (gone && away && !(t && this.player.vehicle === t)) {
        if (t && this.vehicles.includes(t) && t.exploded) this.removeVehicle(t);
        if (t) t.depot = false;
        this.spawnDepotTank();
      }
    }
    this.effects.update(dt);

    this.sky.update(dt, pp);
    const night = this.sky.night;
    this.city.setNight(night);
    this.props.setNight(night);
    this.city.update(dt, this.time, night);
    CAR_SHARED.head.emissiveIntensity = 0.2 + night * 2.6;
    CAR_SHARED.taxiSign.emissiveIntensity = 0.3 + night * 1.5;
    if (p.vehicle && night > 0.05) {
      const v = p.vehicle;
      v.localToWorld(0, 0.8, v.hl + 0.2, this.headlight.position);
      v.localToWorld(0, -1, v.hl + 18, this.headlight.target.position);
      this.headlight.intensity = night * 260;
    } else this.headlight.intensity = 0;

    this.rig.update(realDt);
    this.audio.setListener(this.camera.position.x, this.camera.position.z, this.rig.yaw);
    this.hud.update(realDt);

    if (p.dead || p.busted) {
      this.deathT += realDt;
      if (this.deathT > 5) this.respawn();
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
