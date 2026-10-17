import { STAR_HEAT } from '../config.js';
import { chance } from '../utils.js';

const HEAT = {
  kill: 18, killCop: 45, hurt: 2, hurtCop: 14, shootCop: 8, explosion: 12, jack: 6, jackCop: 30, hitCop: 6, shots: 1,
};

export class Wanted {
  constructor(game) {
    this.game = game;
    this.heat = 0;
    this.level = 0;
    this.searchT = 0;
    this.searching = false;
    this.seenT = 0;
    this.checkT = 0;
    this.seen = false;
    this.reportT = -1;
    this.freshT = 0;
  }

  levelFromHeat(h) {
    let l = 0;
    for (let i = 0; i < STAR_HEAT.length; i++) if (h >= STAR_HEAT[i]) l = i + 1;
    return l;
  }

  setLevel(l) {
    const g = this.game;
    l = Math.max(0, Math.min(5, l));
    this.heat = l === 0 ? 0 : Math.max(STAR_HEAT[l - 1], l < 5 ? Math.min(this.heat, STAR_HEAT[l] - 1) : this.heat);
    if (l === 0) this.heat = 0;
    const old = this.level;
    this.level = l;
    this.freshT = l > 0 ? 10 : 0;
    this.searchT = 0;
    this.searching = false;
    if (l > old) g.audio.star();
  }

  add(heat) {
    const g = this.game;
    if (g.cheats.neverWanted || g.player.dead || g.player.busted) return;
    this.heat += heat;
    this.freshT = 10; // the cops know where you are for a while after a crime
    const nl = Math.max(this.level, this.levelFromHeat(this.heat));
    if (nl > this.level) { this.level = nl; g.audio.star(); }
    this.searchT = 0;
    this.searching = false;
  }

  /** a crime is reported. Some crimes need a witness to count */
  crime(kind, pos) {
    const g = this.game;
    if (kind === 'jack' || kind === 'hurt') {
      // needs a cop nearby, or a civilian calling it in
      if (!this.copNear(pos, 45) && !chance(kind === 'jack' ? 0.35 : 0.5) && this.level === 0) return;
    }
    this.add(HEAT[kind] ?? 5);
  }

  shotsFired(pos) {
    if (this.level > 0) return;
    const g = this.game;
    if (this.copNear(pos, 50)) { this.add(1); return; }
    // somebody calls 911
    let witnesses = 0;
    for (const p of g.peds) if (!p.dead && Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z) < 35) witnesses++;
    if (witnesses && chance(0.06 + witnesses * 0.01)) this.add(1);
  }

  copNear(pos, r) {
    for (const p of this.game.peds) {
      if (p.isCop && !p.dead && Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z) < r) return true;
    }
    for (const v of this.game.vehicles) {
      if (v.isPolice && v.driver && v.driver.isCop && Math.hypot(v.pos.x - pos.x, v.pos.z - pos.z) < r) return true;
    }
    return false;
  }

  /** does any police unit currently see the player? */
  policeSeesPlayer() {
    const g = this.game;
    const p = g.player;
    const px = p.pos.x, py = p.pos.y + 1.2, pz = p.pos.z;
    const R = 75;
    for (const c of g.peds) {
      if (!c.isCop || c.dead) continue;
      const d = Math.hypot(c.pos.x - px, c.pos.z - pz);
      if (d < 12) return true;
      if (d < R && g.city.lineOfSight(c.pos.x, c.pos.y + 1.6, c.pos.z, px, py, pz)) return true;
    }
    for (const v of g.vehicles) {
      if (!v.isPolice || !v.driver || !v.driver.isCop) continue;
      const d = Math.hypot(v.pos.x - px, v.pos.z - pz);
      if (d < 15) return true;
      if (d < R && g.city.lineOfSight(v.pos.x, v.pos.y + 1.4, v.pos.z, px, py, pz)) return true;
    }
    const h = g.police.heli;
    if (h && !h.crashed) {
      const d = Math.hypot(h.pos.x - px, h.pos.z - pz);
      if (d < 140 && g.city.lineOfSight(h.pos.x, h.pos.y - 1.5, h.pos.z, px, py, pz)) return true;
    }
    return false;
  }

  update(dt) {
    if (this.level === 0) return;
    const g = this.game;
    if (g.player.dead || g.player.busted) return;
    this.checkT -= dt;
    this.freshT -= dt;
    if (this.checkT <= 0) {
      this.checkT = 0.3;
      this.seen = this.policeSeesPlayer();
    }
    if (this.seen || this.freshT > 0) {
      this.searchT = 0;
      this.searching = false;
    } else {
      this.searching = true;
      this.searchT += dt;
      if (this.searchT > this.escapeTime()) {
        this.setLevel(0);
        g.hud.notice('You lost the cops.');
      }
    }
  }

  escapeTime() { return 8 + this.level * 5; }
}
