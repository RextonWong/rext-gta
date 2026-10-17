import * as THREE from 'three';
import { createWeaponModel, WEAPONS } from './weapons.js';
import { mulberry32 } from '../utils.js';

const TYPES = [
  ['pistol', 20], ['uzi', 14], ['shotgun', 13], ['ak', 11], ['rpg', 6], ['grenade', 9], ['minigun', 3], ['health', 14], ['armor', 10],
];
const COLORS = { health: 0xff3030, armor: 0x3080ff, money: 0x30e050, weapon: 0xffd040 };

const PG = {
  crossH: new THREE.BoxGeometry(0.5, 0.16, 0.16), crossV: new THREE.BoxGeometry(0.16, 0.5, 0.16),
  vest: new THREE.BoxGeometry(0.5, 0.6, 0.18), strap: new THREE.BoxGeometry(0.2, 0.18, 0.2),
  bill: new THREE.BoxGeometry(0.34, 0.04, 0.16),
};
const PM = {
  health: new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xff2020, emissiveIntensity: 0.6 }),
  armor: new THREE.MeshLambertMaterial({ color: 0x2a4a8a, emissive: 0x1a40ff, emissiveIntensity: 0.4 }),
  money: new THREE.MeshLambertMaterial({ color: 0x40a040, emissive: 0x20ff40, emissiveIntensity: 0.35 }),
};

function healthModel() {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(PG.crossH, PM.health));
  g.add(new THREE.Mesh(PG.crossV, PM.health));
  return g;
}

function armorModel() {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(PG.vest, PM.armor));
  const s = new THREE.Mesh(PG.strap, PM.armor);
  s.position.set(0.15, 0.32, 0); g.add(s);
  const s2 = s.clone(); s2.position.x = -0.15; g.add(s2);
  return g;
}

function moneyModel() {
  const g = new THREE.Group();
  const m = PM.money;
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(PG.bill, m);
    b.position.y = i * 0.045;
    b.rotation.y = i * 0.3;
    g.add(b);
  }
  return g;
}

const beamGeo = new THREE.CylinderGeometry(0.5, 0.5, 2.4, 16, 1, true).translate(0, 1.2, 0);

export class Pickups {
  constructor(game) {
    this.game = game;
    this.items = [];
    this.beamMats = {};
    const rng = mulberry32(99);
    const tot = TYPES.reduce((s, t) => s + t[1], 0);
    for (const spot of game.city.pickupSpots) {
      let r = rng() * tot, type = TYPES[0][0];
      for (const [t, w] of TYPES) { r -= w; if (r <= 0) { type = t; break; } }
      this.add(type, spot.x, spot.z, { respawn: 45 });
    }
  }

  beamMat(kind) {
    if (!this.beamMats[kind]) {
      this.beamMats[kind] = new THREE.MeshBasicMaterial({ color: COLORS[kind] ?? COLORS.weapon, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    }
    return this.beamMats[kind];
  }

  add(type, x, z, opts = {}) {
    const g = this.game;
    const group = new THREE.Group();
    let model;
    const kind = type === 'health' || type === 'armor' || type === 'money' ? type : 'weapon';
    if (type === 'health') model = healthModel();
    else if (type === 'armor') model = armorModel();
    else if (type === 'money') model = moneyModel();
    else {
      model = createWeaponModel(type);
      model.scale.setScalar(1.8);
      model.rotation.x = 0.0;
    }
    model.position.y = 0.9;
    group.add(model);
    if (type !== 'money') group.add(new THREE.Mesh(beamGeo, this.beamMat(kind)));
    const y = g.city.groundHeight(x, z);
    group.position.set(x, y, z);
    g.scene.add(group);
    const item = { type, kind, x, z, group, model, active: true, timer: 0, respawn: opts.respawn ?? 0, amount: opts.amount ?? 0, life: opts.life ?? Infinity, phase: Math.random() * 6 };
    this.items.push(item);
    return item;
  }

  spawnMoney(pos, amount) {
    this.add('money', pos.x + (Math.random() - 0.5), pos.z + (Math.random() - 0.5), { amount, life: 40 });
  }

  spawnWeaponDrop(pos, id) {
    this.add(id, pos.x + (Math.random() - 0.5) * 1.5, pos.z + (Math.random() - 0.5) * 1.5, { life: 40, amount: Math.ceil((WEAPONS[id].clip || 20) * 1.5) });
  }

  collect(item) {
    const g = this.game, p = g.player;
    switch (item.type) {
      case 'health':
        if (p.health >= 100) return false;
        p.health = 100;
        g.hud.notice('Health restored');
        break;
      case 'armor':
        if (p.armor >= 100) return false;
        p.armor = 100;
        g.hud.notice('Body armor');
        break;
      case 'money':
        p.money += item.amount;
        g.effects.money(item.group.position);
        break;
      default: {
        const def = WEAPONS[item.type];
        p.giveWeapon(item.type, item.amount || def.pickup);
        g.hud.notice(`Picked up <b>${def.name}</b>`);
      }
    }
    g.audio.pickup();
    return true;
  }

  update(dt) {
    const g = this.game, p = g.player;
    const pp = p.vehicle ? p.vehicle.pos : p.pos;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life -= dt;
      if (it.life <= 0) { g.scene.remove(it.group); this.items.splice(i, 1); continue; }
      if (!it.active) {
        it.timer -= dt;
        if (it.timer <= 0) { it.active = true; it.group.visible = true; }
        continue;
      }
      const dx = pp.x - it.x, dz = pp.z - it.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 160 * 160) { it.group.visible = false; continue; }
      it.group.visible = true;
      it.phase += dt;
      it.model.rotation.y += dt * 1.6;
      it.model.position.y = 0.85 + Math.sin(it.phase * 2.5) * 0.12;
      if (d2 < (p.vehicle ? 7 : 1.6) && !p.dead && Math.abs(pp.y - it.group.position.y) < 2) {
        if (this.collect(it)) {
          if (it.respawn > 0) { it.active = false; it.timer = it.respawn; it.group.visible = false; }
          else { g.scene.remove(it.group); this.items.splice(i, 1); }
        }
      }
    }
  }
}
