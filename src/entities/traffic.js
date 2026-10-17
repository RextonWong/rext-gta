import { ROADS, GRID, ROAD_W, LANE, HALF, CELL } from '../config.js';
import * as THREE from 'three';
import { clamp, rand, chance, angleDiff, pick } from '../utils.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const EDGE = ROAD_W / 2 + 1.5;

function nodePos(i, j) { return { x: ROADS[i], z: ROADS[j] }; }
function inGrid(i, j) { return i >= 0 && j >= 0 && i <= GRID && j <= GRID; }

/** lane points for travelling from node a to node b (right-hand traffic) */
function lanePoints(a, b, lane = LANE) {
  const A = nodePos(a[0], a[1]), B = nodePos(b[0], b[1]);
  const dx = Math.sign(b[0] - a[0]), dz = Math.sign(b[1] - a[1]);
  const rx = -dz, rz = dx; // right of travel direction
  return [
    { x: A.x + dx * EDGE + rx * lane, z: A.z + dz * EDGE + rz * lane },
    { x: B.x - dx * EDGE + rx * lane, z: B.z - dz * EDGE + rz * lane },
  ];
}

/** road nodes at the ends of the road segment containing (x,z) */
function roadEndpoints(x, z) {
  const fi = (x + HALF) / CELL, fj = (z + HALF) / CELL;
  const ri = clamp(Math.round(fi), 0, GRID), rj = clamp(Math.round(fj), 0, GRID);
  const onX = Math.abs(x - ROADS[ri]) < ROAD_W / 2 + 2;
  const onZ = Math.abs(z - ROADS[rj]) < ROAD_W / 2 + 2;
  if (onX && onZ) return [[ri, rj]];
  if (onX) { const j0 = clamp(Math.floor(fj), 0, GRID - 1); return [[ri, j0], [ri, j0 + 1]]; }
  if (onZ) { const i0 = clamp(Math.floor(fi), 0, GRID - 1); return [[i0, rj], [i0 + 1, rj]]; }
  return [[ri, rj]];
}

function bfs(start, goal) {
  const key = (n) => n[0] * 100 + n[1];
  const prev = new Map([[key(start), null]]);
  const q = [start];
  while (q.length) {
    const n = q.shift();
    if (n[0] === goal[0] && n[1] === goal[1]) break;
    for (const [dx, dz] of DIRS) {
      const m = [n[0] + dx, n[1] + dz];
      if (!inGrid(m[0], m[1]) || prev.has(key(m))) continue;
      prev.set(key(m), n);
      q.push(m);
    }
  }
  const path = [];
  let n = goal;
  if (!prev.has(key(goal))) return [start];
  while (n) { path.unshift(n); n = prev.get(key(n)); }
  return path;
}

export class DriverAI {
  constructor(vehicle, game, mode = 'civil') {
    this.v = vehicle;
    this.game = game;
    this.mode = mode;          // civil | parked | police | deployed
    this.path = [];
    this.k = 0;
    this.from = null; this.to = null;
    this.cruise = rand(10, 14.5);
    this.panic = 0;
    this.stuckT = 0;
    this.reverseT = 0;
    this.disabled = false;
    this.hornT = 0;
    this.repathT = 0;
    this.losT = 0;
    this.direct = false;
    this.stuckCount = 0;
    this.blockedT = 0;
  }

  /** start driving from a road segment between node a and b */
  startOnEdge(a, b) {
    this.from = a; this.to = b;
    this.path = lanePoints(a, b);
    this.k = 0;
  }

  extendCivil() {
    const a = this.from, b = this.to;
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const opts = [];
    for (const [ex, ez] of DIRS) {
      if (ex === -dx && ez === -dz) continue;
      const n = [b[0] + ex, b[1] + ez];
      if (!inGrid(n[0], n[1])) continue;
      const straight = ex === dx && ez === dz;
      opts.push({ n, w: straight ? 2 : 1 });
    }
    let next;
    if (!opts.length) next = a;
    else {
      const tot = opts.reduce((s, o) => s + o.w, 0);
      let r = Math.random() * tot;
      next = opts[0].n;
      for (const o of opts) { r -= o.w; if (r <= 0) { next = o.n; break; } }
    }
    this.from = b; this.to = next;
    this.path.push(...lanePoints(b, next));
    if (this.k > 2) { this.path.splice(0, this.k - 1); this.k = 1; }
  }

  /** police: rebuild route to the target */
  repath(tx, tz) {
    const city = this.game.city;
    const v = this.v;
    const goal = city.nearestNode(tx, tz);
    // candidate start nodes: the ends of the road segment we are on. Score them by route length,
    // penalising U-turns, so the choice doesn't flip-flop while the car is turning.
    let best = null, bestCost = Infinity;
    for (const s of roadEndpoints(v.pos.x, v.pos.z)) {
      const np = nodePos(s[0], s[1]);
      const dx = np.x - v.pos.x, dz = np.z - v.pos.z, d = Math.hypot(dx, dz);
      const behind = d > 10 && (dx * v.fx + dz * v.fz) < 0 && v.speed > 4;
      const cost = d + (bfs(s, goal).length - 1) * CELL + (behind ? 45 : 0);
      if (cost < bestCost) { bestCost = cost; best = s; }
    }
    const nodes = bfs(best, goal);
    // already at the first node? skip it
    if (nodes.length > 1) {
      const n0 = nodePos(nodes[0][0], nodes[0][1]);
      if (Math.hypot(n0.x - v.pos.x, n0.z - v.pos.z) < 9) nodes.shift();
    }
    this.path = [{ x: v.pos.x, z: v.pos.z }];
    for (const n of nodes) {
      const p = nodePos(n[0], n[1]);
      this.path.push({ x: p.x, z: p.z, node: true });
    }
    this.path.push({ x: tx, z: tz });
    this.k = 0;
  }

  /** advance along the polyline and return a look-ahead point */
  followPath(lookahead) {
    const v = this.v;
    const P = this.path;
    while (this.k < P.length - 1) {
      const a = P[this.k], b = P[this.k + 1];
      const abx = b.x - a.x, abz = b.z - a.z;
      const L2 = abx * abx + abz * abz || 1;
      const t = ((v.pos.x - a.x) * abx + (v.pos.z - a.z) * abz) / L2;
      const reach = this.mode === 'police' ? 8 : 3.5;
      if (t > 1 || L2 < 4 || (this.k < P.length - 2 && Math.hypot(b.x - v.pos.x, b.z - v.pos.z) < reach)) this.k++;
      else break;
    }
    if (this.k >= P.length - 1) return null;
    // project and walk forward
    let a = P[this.k], b = P[this.k + 1];
    let abx = b.x - a.x, abz = b.z - a.z, L = Math.hypot(abx, abz) || 1;
    let t = clamp(((v.pos.x - a.x) * abx + (v.pos.z - a.z) * abz) / (L * L), 0, 1);
    let rem = lookahead + (1 - t) * 0;
    let px = a.x + abx * t, pz = a.z + abz * t;
    let seg = this.k;
    let left = L * (1 - t);
    let turnAhead = 0;
    while (rem > left && seg < P.length - 2) {
      rem -= left;
      seg++;
      const na = P[seg], nb = P[seg + 1];
      const nx = nb.x - na.x, nz = nb.z - na.z;
      const nL = Math.hypot(nx, nz) || 1;
      const turn = Math.abs(angleDiff(Math.atan2(abx, abz), Math.atan2(nx, nz)));
      if (turn > 0.5) turnAhead = Math.max(turnAhead, turn);
      abx = nx; abz = nz; L = nL; px = na.x; pz = na.z; left = nL;
    }
    const f = Math.min(rem, left) / L;
    return { x: px + abx * f, z: pz + abz * f, turnAhead };
  }

  /** speed limit from things in front of us */
  obstacleLimit(desired) {
    const g = this.game, v = this.v;
    let lim = desired;
    const look = 8 + v.speed * 1.2;
    for (const o of g.vehicles) {
      if (o === v) continue;
      const dx = o.pos.x - v.pos.x, dz = o.pos.z - v.pos.z;
      if (dx * dx + dz * dz > (look + 6) ** 2) continue;
      const l = v.worldToLocal(o.pos.x, o.pos.z);
      if (l.z > 0 && l.z < look && Math.abs(l.x) < v.hw + o.hw + 0.3) {
        const gap = l.z - v.hl - o.hl;
        lim = Math.min(lim, Math.max(0, (gap - (this.panic > 0 ? 1 : 2.5)) * 0.9 + Math.max(0, o.forwardSpeed) * 0.6));
        if (o.driver && o.driver.isPlayer && gap < 6 && this.hornT <= 0 && this.mode === 'civil') {
          g.audio.horn(v.pos, 0.35);
          this.hornT = rand(2, 4);
        }
      }
    }
    const humans = g.peds;
    const checkHuman = (h) => {
      if (h.vehicle || (h.dead && this.mode === 'police')) return;
      const dx = h.pos.x - v.pos.x, dz = h.pos.z - v.pos.z;
      if (dx * dx + dz * dz > 400) return;
      const l = v.worldToLocal(h.pos.x, h.pos.z);
      if (l.z > 0 && l.z < 4 + v.speed * 0.8 && Math.abs(l.x) < v.hw + 0.6) {
        lim = Math.min(lim, Math.max(0, (l.z - v.hl - 1.5) * 0.8));
        if (h.isPlayer && this.hornT <= 0) { g.audio.horn(v.pos, 0.5); this.hornT = rand(2, 4); }
      }
    };
    if (this.panic <= 0) for (const h of humans) checkHuman(h);
    if (this.mode !== 'police') checkHuman(g.player);
    return lim;
  }

  update(dt) {
    const v = this.v, g = this.game;
    this.hornT -= dt;
    this.panic -= dt;
    if (this.disabled || !v.driver || v.driver.dead || v.exploded) {
      v.ctrl.throttle = 0; v.ctrl.steer = 0; v.ctrl.handbrake = !v.driver || v.driver.dead ? false : true;
      return;
    }
    if (this.mode === 'parked' || this.mode === 'deployed') {
      v.ctrl.throttle = 0; v.ctrl.steer = 0; v.ctrl.handbrake = true;
      return;
    }

    let desired, target;
    if (this.mode === 'police') {
      const r = this.policeTarget(dt);
      target = r.target; desired = r.speed;
      if (v.def.tracked) this.tankCombat(dt);
    } else {
      if (this.path.length === 0 || this.k >= this.path.length - 2) this.extendCivil();
      const la = clamp(v.speed * 0.55, 5, 13);
      target = this.followPath(la);
      if (!target) { this.extendCivil(); target = this.followPath(la); }
      desired = this.panic > 0 ? 24 : this.cruise;
      if (target && target.turnAhead > 0.6) desired = Math.min(desired, this.panic > 0 ? 13 : 7.5);
      if (this.panic <= 0) desired = Math.min(desired, g.traffic.stopLimit(v));
      desired = this.obstacleLimit(desired);
    }
    if (!target) { v.ctrl.throttle = 0; v.ctrl.handbrake = true; return; }

    const want = Math.atan2(target.x - v.pos.x, target.z - v.pos.z);
    const diff = angleDiff(v.heading, want);
    const fs = v.forwardSpeed;

    // reversing out of a jam
    if (this.reverseT > 0) {
      this.reverseT -= dt;
      v.ctrl.throttle = -1;
      v.ctrl.steer = clamp(diff * 2, -1, 1);
      v.ctrl.handbrake = false;
      return;
    }
    if (Math.abs(diff) > 1.5 && this.mode !== 'police') desired = Math.min(desired, 4);
    if (Math.abs(diff) > 0.9 && this.mode === 'police') desired = Math.min(desired, 6 + 4 / Math.abs(diff));

    v.ctrl.steer = clamp(-diff * 2.4, -1, 1);
    const err = desired - fs;
    v.ctrl.throttle = clamp(err * 0.35, -1, 1);
    v.ctrl.handbrake = this.mode === 'police' && Math.abs(diff) > 1.1 && fs > 12;

    // stuck detection
    if (desired > 2 && v.speed < 0.8) {
      this.stuckT += dt;
      if (this.stuckT > (this.mode === 'police' ? 1.2 : 2.5)) {
        this.reverseT = rand(1.0, 1.6);
        this.stuckT = 0;
        this.stuckCount++;
      }
    } else this.stuckT = Math.max(0, this.stuckT - dt);
  }

  /** army tank: track the player with the turret, lob shells, hose with the MG up close */
  tankCombat(dt) {
    const g = this.game, v = this.v, p = g.player;
    if (p.dead || p.busted || v.exploded) return;
    const pv = p.vehicle;
    const tp = pv ? pv.pos : p.pos;
    const dx = tp.x - v.pos.x, dz = tp.z - v.pos.z, d = Math.hypot(dx, dz);
    this.aimT = (this.aimT ?? 0) - dt;
    if (this.aimT <= 0) {
      this.aimT = 2.5;
      const e = 0.8 + d * 0.035;
      this.aimOff = { x: rand(-e, e), z: rand(-e, e) };
    }
    const lead = pv ? d / 130 : 0;
    const tx = tp.x + this.aimOff.x + (pv ? pv.vx * lead : 0), tz = tp.z + this.aimOff.z + (pv ? pv.vz * lead : 0);
    const yaw = Math.atan2(tx - v.pos.x, tz - v.pos.z);
    const pitch = Math.atan2(tp.y + 0.8 - (v.pos.y + 2.2), d) + d * 0.00018;
    const err = v.aimTurret(yaw, pitch, dt, 0.75);
    const shooter = v.driver || { isCop: true, pos: v.pos };
    if (this.direct && err < 0.05 && d < 130 && d > 9) v.fireCannon(g, shooter);
    // machine gun bursts
    this.mgT = (this.mgT ?? 0) - dt;
    if (this.direct && d < 55 && this.mgT <= 0) {
      this.burst = (this.burst ?? 0) + 1;
      this.mgT = this.burst > 10 ? (this.burst = 0, rand(1.2, 2.2)) : 0.09;
      const mp = v.parts.mg.getWorldPosition(new THREE.Vector3());
      const e = 0.6 + d * 0.04;
      const dir = new THREE.Vector3(tp.x + rand(-e, e) - mp.x, tp.y + 1.1 + rand(-e, e) * 0.5 - mp.y, tp.z + rand(-e, e) - mp.z).normalize();
      v.mgCD = 0;
      v.fireMG(g, shooter, dir);
    }
  }

  policeTarget(dt) {
    const g = this.game, v = this.v, p = g.player;
    const tp = p.vehicle ? p.vehicle.pos : p.pos;
    const d = Math.hypot(tp.x - v.pos.x, tp.z - v.pos.z);
    this.losT -= dt;
    if (this.losT <= 0) {
      this.losT = 0.4;
      this.direct = d < 50 && g.city.lineOfSight(v.pos.x, v.pos.y + 1, v.pos.z, tp.x, tp.y + 1, tp.z);
    }
    let speed = v.def.maxSpeed;
    if (this.direct) {
      const pv = p.vehicle;
      const lead = pv ? 0.5 : 0;
      const target = { x: tp.x + (pv ? pv.vx * lead : 0), z: tp.z + (pv ? pv.vz * lead : 0) };
      if (v.def.tracked) {
        // tanks hold position at a stand-off range and let the gun do the work
        speed = d > 34 ? v.def.maxSpeed : 0;
      } else if (!pv) {
        // brake near a suspect on foot and let the officers out
        speed = Math.max(0, (d - 9) * 1.2);
        if (d < 15 && v.speed < 2) g.police.deploy(v);
      } else {
        speed = Math.max(12, pv.speed + 8);
      }
      return { target, speed };
    }
    this.repathT -= dt;
    const goal = g.city.nearestNode(tp.x, tp.z);
    const goalKey = goal[0] * 100 + goal[1];
    if (this.repathT <= 0 || this.path.length === 0 || goalKey !== this.goalKey) { this.repath(tp.x, tp.z); this.repathT = 4; this.goalKey = goalKey; }
    const target = this.followPath(clamp(v.speed * 0.6, 6, 16));
    if (!target) return { target: { x: tp.x, z: tp.z }, speed: 10 };
    if (target.turnAhead > 0.6) speed = Math.min(speed, 14);
    // stuck behind traffic? swing into the other lane and blast past
    const lim = this.obstacleLimit(speed);
    if (lim < speed * 0.6) {
      target.x += Math.cos(v.heading) * 4.5;
      target.z -= Math.sin(v.heading) * 4.5;
      speed = Math.max(lim, 11);
    }
    return { target, speed };
  }
}

/** random lane start (node pair) near a point, at distance between min and max */
export function randomLaneSpawn(city, cx, cz, min, max, avoidFn) {
  for (let tries = 0; tries < 30; tries++) {
    const horizontal = chance(0.5);
    const i = Math.floor(Math.random() * GRID), j = Math.floor(Math.random() * (GRID + 1));
    let a, b;
    if (horizontal) { a = [i, j]; b = [i + 1, j]; } else { a = [j, i]; b = [j, i + 1]; }
    if (chance(0.5)) [a, b] = [b, a];
    const pts = lanePoints(a, b);
    const t = rand(0.15, 0.85);
    const x = pts[0].x + (pts[1].x - pts[0].x) * t, z = pts[0].z + (pts[1].z - pts[0].z) * t;
    const d = Math.hypot(x - cx, z - cz);
    if (d < min || d > max) continue;
    if (avoidFn && !avoidFn(x, z)) continue;
    const heading = Math.atan2(b[0] - a[0], b[1] - a[1]);
    return { a, b, x, z, heading, lane: pts };
  }
  return null;
}

/** a curbside parking spot near a point */
export function randomParkingSpot(city, cx, cz, min, max) {
  const s = randomLaneSpawn(city, cx, cz, min, max);
  if (!s) return null;
  const dx = Math.sin(s.heading), dz = Math.cos(s.heading);
  const rx = -dz, rz = dx;
  return { x: s.x + rx * 2.6, z: s.z + rz * 2.6, heading: s.heading };
}

export { nodePos, lanePoints, HALF, CELL };
