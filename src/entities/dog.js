import * as THREE from 'three';
import { rand, damp, dampAngle, pick, chance } from '../utils.js';
import { GRAVITY } from '../config.js';

const FUR = [0x8a5a2a, 0x2a2a2a, 0xe8d8b8, 0x6a4a3a, 0xc89a5a, 0xf0f0f0, 0x4a3a2a];
const geo = {
  body: new THREE.BoxGeometry(0.28, 0.26, 0.62),
  chest: new THREE.BoxGeometry(0.3, 0.3, 0.2),
  head: new THREE.BoxGeometry(0.22, 0.22, 0.24),
  snout: new THREE.BoxGeometry(0.12, 0.1, 0.14),
  ear: new THREE.BoxGeometry(0.06, 0.1, 0.04),
  leg: new THREE.BoxGeometry(0.08, 0.32, 0.08).translate(0, -0.16, 0),
  tail: new THREE.BoxGeometry(0.05, 0.05, 0.3).translate(0, 0, -0.15),
  nose: new THREE.BoxGeometry(0.05, 0.04, 0.03),
};

/** a dog walking with its owner */
export class Dog {
  constructor(game, owner) {
    this.game = game;
    this.owner = owner;
    this.pos = new THREE.Vector3();
    this.heading = 0;
    this.phase = 0;
    this.dead = false;
    this.health = 30;
    this.state = 'follow';
    this.barkT = rand(3, 8);
    this.vel = new THREE.Vector3();
    const fur = new THREE.MeshLambertMaterial({ color: pick(FUR) });
    const dark = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });
    const s = rand(0.8, 1.25);
    const g = new THREE.Group();
    const body = new THREE.Group();
    body.position.y = 0.42 * s;
    g.add(body);
    const add = (gm, mat, x, y, z, parent = body) => { const m = new THREE.Mesh(gm, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
    add(geo.body, fur, 0, 0, 0);
    add(geo.chest, fur, 0, 0.02, 0.28);
    this.head = new THREE.Group();
    this.head.position.set(0, 0.16, 0.38);
    body.add(this.head);
    add(geo.head, fur, 0, 0.04, 0.06, this.head);
    add(geo.snout, fur, 0, -0.02, 0.22, this.head);
    add(geo.nose, dark, 0, 0.01, 0.3, this.head);
    for (const sx of [-1, 1]) add(geo.ear, dark, sx * 0.08, 0.18, 0.02, this.head);
    this.legs = [];
    for (const [x, z] of [[0.1, 0.24], [-0.1, 0.24], [0.1, -0.24], [-0.1, -0.24]]) {
      const l = new THREE.Group();
      l.position.set(x, -0.08, z);
      add(geo.leg, fur, 0, 0, 0, l);
      body.add(l);
      this.legs.push(l);
    }
    this.tail = new THREE.Group();
    this.tail.position.set(0, 0.1, -0.3);
    add(geo.tail, fur, 0, 0, 0, this.tail);
    this.tail.rotation.x = -0.6;
    body.add(this.tail);
    g.scale.setScalar(s);
    this.body = body;
    this.group = g;
    this.mats = [fur, dark];
    game.scene.add(g);
  }

  takeDamage(amount, info = {}) {
    if (this.dead) return;
    this.health -= amount;
    this.game.effects.blood(this.pos.clone().setY(0.5), 6, info.dir);
    if (this.health <= 0) {
      this.dead = true;
      this.body.rotation.z = Math.PI / 2;
      this.body.position.y = 0.15;
    } else this.state = 'flee';
  }

  update(dt) {
    if (this.dead) return;
    const g = this.game, o = this.owner;
    let speed = 0;
    if (!o || o.removed || o.dead || o.vehicle) this.state = 'flee';
    else if (o.state === 'flee' || o.cower > 0) this.state = 'flee';
    if (this.state === 'follow') {
      // trot along at the owner's side
      const side = 0.9;
      const tx = o.pos.x + Math.cos(o.heading) * side + Math.sin(o.heading) * 0.6;
      const tz = o.pos.z - Math.sin(o.heading) * side + Math.cos(o.heading) * 0.6;
      const dx = tx - this.pos.x, dz = tz - this.pos.z, d = Math.hypot(dx, dz);
      if (d > 0.25) {
        speed = Math.min(5, d * 2.2);
        this.heading = dampAngle(this.heading, Math.atan2(dx, dz), 8, dt);
        this.pos.x += (dx / d) * Math.min(d, speed * dt);
        this.pos.z += (dz / d) * Math.min(d, speed * dt);
      } else this.heading = dampAngle(this.heading, o.heading, 3, dt);
      // bark at the player when he's waving a gun around
      this.barkT -= dt;
      const p = g.player;
      if (this.barkT <= 0) {
        this.barkT = rand(4, 10);
        if (!p.vehicle && Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z) < 8 && (p.aiming || chance(0.3))) g.audio.bark(this.pos);
      }
    } else {
      const from = g.player.pos;
      const dx = this.pos.x - from.x, dz = this.pos.z - from.z, d = Math.hypot(dx, dz) || 1;
      speed = 7;
      this.heading = dampAngle(this.heading, Math.atan2(dx, dz), 6, dt);
      this.pos.x += (dx / d) * speed * dt;
      this.pos.z += (dz / d) * speed * dt;
      if (Math.random() < dt * 0.6) g.audio.bark(this.pos);
    }
    g.city.resolveCircle(this.pos, 0.3, this.pos.y, 1);
    this.pos.y = damp(this.pos.y, g.city.groundHeight(this.pos.x, this.pos.z), 15, dt);
    this.phase += dt * (4 + speed * 2.2);
    const amp = Math.min(1, speed / 2) * 0.7;
    this.legs.forEach((l, i) => { l.rotation.x = Math.sin(this.phase + (i === 0 || i === 3 ? 0 : Math.PI)) * amp; });
    this.tail.rotation.y = Math.sin(this.phase * (speed > 0.5 ? 1 : 2.5)) * 0.5;
    this.body.position.y = 0.42 + Math.abs(Math.sin(this.phase)) * 0.03 * amp;
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.heading;
  }

  dispose() {
    this.game.scene.remove(this.group);
    for (const m of this.mats) m.dispose();
  }
}
