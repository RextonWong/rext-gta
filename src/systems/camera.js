import * as THREE from 'three';
import { clamp, damp, dampAngle } from '../utils.js';

const SENS = 0.0023;

// cheap smooth noise from a few sines (for camera shake)
const wobble = (t, s) => Math.sin(t * 1.0 + s) * 0.5 + Math.sin(t * 2.3 + s * 1.7) * 0.3 + Math.sin(t * 4.1 + s * 2.9) * 0.2;

export class CameraRig {
  constructor(camera, game) {
    this.camera = camera;
    this.game = game;
    this.yaw = Math.PI;
    this.pitch = -0.12;
    this.dist = 4.4;
    this.shoulder = 0.45;
    this.fov = 70;
    this.lastLook = 0;
    this.pos = new THREE.Vector3();
    this.forward = new THREE.Vector3(0, 0, -1);
    this.pivot = new THREE.Vector3();
    this.inVehicle = false;
    // recoil spring state
    this.kp = 0; this.kpv = 0;   // pitch offset + velocity
    this.ky = 0; this.kyv = 0;   // yaw offset + velocity
    this.back = 0;               // camera pushed back along the view
    this.fovKick = 0;
    this.flinchRoll = 0;
  }

  look(dx, dy) {
    if (dx || dy) this.lastLook = this.game.time;
    this.yaw -= dx * SENS;
    this.pitch = clamp(this.pitch - dy * SENS, -1.25, 0.9);
  }

  /** weapon recoil: an impulse into a damped spring plus a little permanent climb */
  kick(pitch, yaw = 0, back = 0, fov = 0) {
    this.kpv += pitch * 26;
    this.kyv += yaw * 26;
    this.pitch = clamp(this.pitch + pitch * 0.22, -1.25, 0.9);
    this.back = Math.min(0.6, this.back + back);
    this.fovKick = Math.min(10, this.fovKick + fov);
  }

  /** getting hit jerks the view */
  flinch(side, amount) {
    this.kpv += amount * 1.2;
    this.kyv += side * amount * 1.5;
    this.flinchRoll += side * amount * 0.08;
  }

  update(dt) {
    const g = this.game;
    const p = g.player;
    const cam = this.camera;
    const v = p.vehicle;
    let targetDist, shoulder, fov, height;

    // springs
    const K = 220, C = 24;
    this.kpv += (-K * this.kp - C * this.kpv) * dt; this.kp += this.kpv * dt;
    this.kyv += (-K * this.ky - C * this.kyv) * dt; this.ky += this.kyv * dt;
    this.back = damp(this.back, 0, 14, dt);
    this.fovKick = damp(this.fovKick, 0, 10, dt);
    this.flinchRoll = damp(this.flinchRoll, 0, 6, dt);

    if (v) {
      if (!this.inVehicle) { this.inVehicle = true; this.yaw = v.heading + Math.PI; this.pitch = -0.2; }
      const sp = v.speed;
      if (g.time - this.lastLook > 1.3 && sp > 2 && !v.def.tracked) {
        const fwd = v.forwardSpeed >= -1 ? v.heading + Math.PI : v.heading;
        this.yaw = dampAngle(this.yaw, fwd, 2.5, dt);
        this.pitch = damp(this.pitch, -0.2, 2, dt);
      }
      targetDist = v.def.L * 1.25 + 3 + Math.min(2, sp * 0.05) + (v.def.tracked ? 3 : 0);
      height = v.height + 0.5 + (v.def.tracked ? 1 : 0);
      shoulder = 0;
      fov = 70 + Math.min(16, sp * 0.4);
      this.pivot.set(v.pos.x, v.pos.y + height, v.pos.z);
    } else {
      this.inVehicle = false;
      const aiming = p.aiming;
      targetDist = aiming ? 2.1 : 4.2;
      shoulder = aiming ? 0.6 : 0.42;
      fov = aiming ? 50 : 70;
      height = p.ragdoll || p.dead ? 0.9 : 1.6;
      this.pivot.set(p.pos.x, p.pos.y + height, p.pos.z);
    }
    this.dist = damp(this.dist, targetDist, 8, dt);
    this.shoulder = damp(this.shoulder, shoulder, 8, dt);
    this.fov = damp(this.fov, fov, 8, dt);
    const fovNow = this.fov + this.fovKick;
    if (Math.abs(cam.fov - fovNow) > 0.01) { cam.fov = fovNow; cam.updateProjectionMatrix(); g.effects.setPixelScale(g.renderer.domElement.clientHeight); }

    // trauma-style shake: smooth noise, squared intensity, includes roll
    const tr = Math.min(1.2, g.effects.shake), s2 = tr * tr;
    const tt = g.time * 22;
    const shP = wobble(tt, 1.3) * 0.05 * s2, shY = wobble(tt, 7.1) * 0.05 * s2, shR = wobble(tt, 3.7) * 0.07 * s2;

    const pitch = this.pitch + this.kp + shP, yaw = this.yaw + this.ky + shY;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const f = this.forward.set(-Math.sin(yaw) * cp, sp, -Math.cos(yaw) * cp);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const ox = this.pivot.x + rx * this.shoulder, oy = this.pivot.y, oz = this.pivot.z + rz * this.shoulder;

    let dist = this.dist + this.back;
    const hit = g.city.raycast(ox, oy, oz, -f.x, -f.y, -f.z, dist + 0.3, true);
    if (hit) dist = Math.max(0.3, hit.t - 0.3);
    let x = ox - f.x * dist, y = oy - f.y * dist, z = oz - f.z * dist;
    const gh = g.city.groundHeight(x, z) + 0.25;
    if (y < gh) y = gh;
    y += wobble(tt, 5.5) * 0.12 * s2;

    cam.position.set(x, y, z);
    this.pos.copy(cam.position);
    cam.lookAt(x + f.x, y + f.y, z + f.z);
    cam.rotateZ(shR + this.flinchRoll);
  }
}
