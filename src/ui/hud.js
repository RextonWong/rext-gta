import { WEAPONS } from '../systems/weapons.js';
import { GRID, CELL, ROAD_W, HALF, ROADS } from '../config.js';
import { formatMoney } from '../utils.js';

const $ = (id) => document.getElementById(id);

function drawWeaponIcon(ctx, id) {
  const W = 80;
  ctx.clearRect(0, 0, W, W);
  ctx.save();
  ctx.translate(W / 2, W / 2);
  ctx.fillStyle = '#f2f2f2';
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 2;
  const R = (x, y, w, h) => { ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h); };
  switch (id) {
    case 'fist':
      ctx.beginPath();
      ctx.roundRect(-16, -14, 32, 26, 6); ctx.fill(); ctx.stroke();
      for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(-16 + i * 8, -14); ctx.lineTo(-16 + i * 8, -2); ctx.stroke(); }
      R(-20, -6, 8, 14);
      break;
    case 'pistol': R(-18, -10, 34, 9); R(-14, -1, 10, 16); break;
    case 'uzi': R(-16, -10, 32, 11); R(-4, 1, 7, 18); R(16, -7, 6, 4); break;
    case 'shotgun': R(-34, -6, 68, 6); R(-34, -2, 22, 10); R(0, 0, 14, 5); break;
    case 'ak': R(-34, -6, 58, 8); R(24, -4, 10, 3); R(-34, -4, 16, 10); R(0, 2, 7, 14); break;
    case 'minigun':
      for (let i = 0; i < 3; i++) R(-6, -10 + i * 5, 40, 4);
      R(-30, -12, 26, 18); R(-24, 6, 8, 8); break;
    case 'rpg':
      R(-36, -5, 64, 10);
      ctx.beginPath(); ctx.moveTo(28, -9); ctx.lineTo(38, 0); ctx.lineTo(28, 9); ctx.closePath(); ctx.fill(); ctx.stroke();
      R(-8, 5, 6, 10); break;
    case 'grenade':
      ctx.beginPath(); ctx.ellipse(0, 4, 13, 16, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      R(-5, -16, 10, 6); R(5, -15, 10, 3); break;
  }
  ctx.restore();
}

export class HUD {
  constructor(game) {
    this.game = game;
    this.el = {
      hud: $('hud'), clock: $('clock'), wname: $('weapon-name'), wammo: $('weapon-ammo'), wicon: $('weapon-icon'),
      health: $('health-fill'), armor: $('armor-fill'), money: $('money'), wanted: $('wanted'), radar: $('radar'),
      area: $('area-name'), vname: $('vehicle-name'), radio: $('radio-name'), notice: $('notice'), hint: $('hint'),
      vignette: $('damage-vignette'), big: $('big-text'), cross: $('crosshair'),
    };
    this.iconCanvas = document.createElement('canvas');
    this.iconCanvas.width = this.iconCanvas.height = 80;
    this.el.wicon.appendChild(this.iconCanvas);
    this.iconCtx = this.iconCanvas.getContext('2d');
    this.el.wanted.innerHTML = '<span>★</span>'.repeat(5);
    this.stars = [...this.el.wanted.children];
    this.radarCtx = this.el.radar.getContext('2d');
    this.shownMoney = 0;
    this.lastArea = '';
    this.timers = {};
    this.cache = {};
    this.lastIcon = '';
  }

  set(key, el, prop, value) {
    if (this.cache[key] !== value) { this.cache[key] = value; el[prop] = value; }
  }

  flashFor(el, key, ms) {
    el.classList.add('show');
    clearTimeout(this.timers[key]);
    this.timers[key] = setTimeout(() => el.classList.remove('show'), ms);
  }

  notice(html, ms = 3500) {
    this.el.notice.innerHTML = html;
    this.el.notice.style.opacity = 1;
    clearTimeout(this.timers.notice);
    this.timers.notice = setTimeout(() => { this.el.notice.style.opacity = 0; }, ms);
  }

  // ---------------------------------------------------------------- combat feedback
  hitmarker(kill = false, headshot = false) {
    const el = this.hm || (this.hm = $('hitmarker'));
    el.classList.remove('show', 'kill', 'head');
    void el.offsetWidth; // restart the CSS animation
    el.classList.add('show');
    if (kill) el.classList.add('kill');
    if (headshot) el.classList.add('head');
    clearTimeout(this.timers.hm);
    this.timers.hm = setTimeout(() => el.classList.remove('show'), kill ? 320 : 140);
    this.game.audio.hitmarker(kill);
  }

  /** red arc around the crosshair pointing at whoever hurt you */
  damageFrom(pos) {
    const g = this.game, p = g.player;
    const now = performance.now();
    if (now - (this.lastDir || 0) < 120) return;
    this.lastDir = now;
    const rig = g.rig;
    const fwd = Math.atan2(-Math.sin(rig.yaw), -Math.cos(rig.yaw));
    const src = Math.atan2(pos.x - p.pos.x, pos.z - p.pos.z);
    const rel = -(src - fwd);
    const d = document.createElement('div');
    d.className = 'dmg-dir';
    d.style.transform = `rotate(${rel}rad)`;
    $('dmg-dirs').appendChild(d);
    requestAnimationFrame(() => { d.style.opacity = '0'; });
    setTimeout(() => d.remove(), 1300);
    const bs = $('blood-screen');
    bs.style.transition = 'none';
    bs.style.opacity = String(Math.min(1, 0.35 + (100 - p.health) / 120));
    requestAnimationFrame(() => { bs.style.transition = 'opacity 1.6s'; bs.style.opacity = '0'; });
  }

  /** floating speech bubble above someone's head */
  say(entity, text) {
    const layer = this.speechLayer || (this.speechLayer = $('speech'));
    this.bubbles = this.bubbles || [];
    if (this.bubbles.length >= 5) { const b = this.bubbles.shift(); b.el.remove(); }
    const el = document.createElement('div');
    el.className = 'bubble' + (entity.isCop ? ' cop' : '');
    el.textContent = text;
    layer.appendChild(el);
    this.bubbles.push({ el, entity, life: 2.6 });
  }

  updateSpeech(dt) {
    if (!this.bubbles || !this.bubbles.length) return;
    const g = this.game, cam = g.camera;
    const w = window.innerWidth, h = window.innerHeight;
    const v = this._sv || (this._sv = cam.position.clone());
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.life -= dt;
      const e = b.entity;
      const base = e.vehicle ? e.vehicle.pos : e.pos;
      v.set(base.x, base.y + (e.vehicle ? 2.2 : 2.05), base.z);
      const dist = v.distanceTo(cam.position);
      v.project(cam);
      const visible = b.life > 0 && !e.removed && v.z < 1 && dist < 40;
      if (!visible) {
        if (b.life <= 0 || e.removed) { b.el.remove(); this.bubbles.splice(i, 1); continue; }
        b.el.style.opacity = '0';
        continue;
      }
      b.el.style.opacity = b.life < 0.4 ? String(b.life / 0.4) : '1';
      b.el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%) scale(${Math.max(0.7, Math.min(1.1, 14 / dist))})`;
    }
  }

  /** circle showing where the tank barrel is actually pointing */
  tankReticle(world, ready) {
    const el = this.tr || (this.tr = $('tank-reticle'));
    const v = (this._tv || (this._tv = world.clone())).copy(world).project(this.game.camera);
    if (v.z > 1) { el.style.opacity = '0'; return; }
    el.style.opacity = '1';
    el.style.transform = `translate(${((v.x + 1) / 2) * window.innerWidth}px, ${((1 - v.y) / 2) * window.innerHeight}px) translate(-50%, -50%)`;
    el.classList.toggle('ready', ready);
    this.tankFrame = this.game.frame;
  }

  setHint(html) { this.forcedHint = html; }

  showShop(html) {
    const el = this.shopEl || (this.shopEl = $('shop'));
    if (this.shopHtml !== html) { el.innerHTML = html; this.shopHtml = html; }
    el.classList.remove('hidden');
  }

  hideShop() {
    if (this.shopEl && !this.shopEl.classList.contains('hidden')) { this.shopEl.classList.add('hidden'); this.shopHtml = ''; }
  }

  showVehicleName(n) { this.el.vname.textContent = n; this.flashFor(this.el.vname, 'v', 2500); }
  showRadio(n) { this.el.radio.textContent = n; this.flashFor(this.el.radio, 'r', 2500); }

  flashDamage(a) {
    this.el.vignette.style.opacity = Math.min(1, 0.35 + a);
    clearTimeout(this.timers.vig);
    this.timers.vig = setTimeout(() => { this.el.vignette.style.opacity = 0; }, 160);
  }

  bigText(text, cls) {
    const b = this.el.big;
    b.textContent = text;
    b.className = cls;
    b.style.opacity = 1;
  }
  hideBigText() { this.el.big.style.opacity = 0; }

  refreshWeapon() {
    const p = this.game.player;
    const id = p.current;
    const def = WEAPONS[id];
    const w = p.weapons[id];
    this.set('wname', this.el.wname, 'textContent', def.name);
    let ammo = '';
    if (!def.melee) {
      if (this.game.cheats.infiniteAmmo) ammo = '∞';
      else if (def.noReload) ammo = String(w.clip);
      else ammo = `${w.clip} / ${w.ammo}`;
    }
    this.set('wammo', this.el.wammo, 'textContent', ammo);
    if (this.lastIcon !== id) { drawWeaponIcon(this.iconCtx, id); this.lastIcon = id; }
  }

  update(dt) {
    const g = this.game, p = g.player;
    this.set('clock', this.el.clock, 'textContent', g.sky.clockString());
    this.el.health.style.width = Math.max(0, p.health) + '%';
    this.el.armor.parentElement.style.visibility = p.armor > 0 ? 'visible' : 'hidden';
    this.el.armor.style.width = p.armor + '%';
    this.el.health.parentElement.classList.toggle('low', p.health < 25);

    // money counter rolls up like the real thing
    const diff = p.money - this.shownMoney;
    this.shownMoney += Math.abs(diff) < 2 ? diff : diff * Math.min(1, dt * 6);
    this.set('money', this.el.money, 'textContent', formatMoney(this.shownMoney));

    const lvl = g.wanted.level;
    for (let i = 0; i < 5; i++) this.stars[i].classList.toggle('on', i < lvl);
    this.el.wanted.classList.toggle('search', g.wanted.searching);

    // area name
    const pp = p.vehicle ? p.vehicle.pos : p.pos;
    const area = g.city.districtName(pp.x, pp.z);
    if (area !== this.lastArea) {
      this.lastArea = area;
      this.el.area.textContent = area;
      this.flashFor(this.el.area, 'area', 3000);
    }

    // crosshair
    const def = WEAPONS[p.current];
    const showCross = !p.dead && !p.busted && ((!p.vehicle && (p.aiming || !def.melee)) || (p.vehicle && (def.driveBy || p.current === 'pistol' || p.vehicle.def.tracked)));
    if (this.tankFrame !== g.frame && this.tr) this.tr.style.opacity = '0';
    const vb = this.vb || (this.vb = { bar: $('veh-bar'), fill: $('veh-fill') });
    const veh = p.vehicle;
    vb.bar.style.display = veh ? 'block' : 'none';
    if (veh) vb.fill.style.width = Math.max(0, (veh.health / veh.maxHealth) * 100) + '%';
    this.el.cross.classList.toggle('hidden-ch', !showCross);
    this.el.cross.classList.toggle('target', !!p.aimTarget);
    const spread = (def.spread || 0) * (p.aiming && g.input.mouse.right ? 1 : 1.8) * 300 + (p.speed > 1 && !p.vehicle ? 4 : 0);
    this.el.cross.style.setProperty('--spread', Math.round(spread) + 'px');

    // context hint
    let hint = '';
    if (!p.vehicle && !p.dead && !p.ragdoll) {
      for (const v of g.vehicles) {
        if (v.exploded || v.speed > 6) continue;
        if (Math.hypot(v.pos.x - p.pos.x, v.pos.z - p.pos.z) < v.hl + 2.2) {
          hint = v.driver ? `Press <b>F</b> to steal the ${v.name}` : `Press <b>F</b> to enter the ${v.name}`;
          break;
        }
      }
    }
    if (p.reloadT > 0) hint = 'Reloading…';
    if (this.forcedHint) { hint = this.forcedHint; this.forcedHint = null; }
    if (this.cache.hint !== hint) {
      this.cache.hint = hint;
      this.el.hint.innerHTML = hint;
      this.el.hint.style.opacity = hint ? 1 : 0;
    }

    this.drawRadar();
    this.updateSpeech(dt);

    // the world drains of colour as you bleed out
    const canvas = g.renderer.domElement;
    const sat = p.dead || p.busted ? null : p.health < 35 ? `saturate(${0.25 + (p.health / 35) * 0.75})` : '';
    if (sat !== null && this.cache.sat !== sat) { this.cache.sat = sat; canvas.style.filter = sat; }
    if (sat === null && this.cache.sat !== null) { this.cache.sat = null; canvas.style.filter = ''; }
  }

  drawRadar() {
    const g = this.game, p = g.player;
    const ctx = this.radarCtx;
    const S = 220, C = S / 2;
    const range = p.vehicle ? 170 : 120;
    const k = C / range;
    const pp = p.vehicle ? p.vehicle.pos : p.pos;
    ctx.save();
    ctx.fillStyle = '#2a5578';
    ctx.fillRect(0, 0, S, S);
    ctx.translate(C, C);
    ctx.rotate(g.rig.yaw);
    ctx.scale(k, k);
    ctx.translate(-pp.x, -pp.z);
    const E = HALF + ROAD_W / 2 + 60;
    ctx.fillStyle = '#c9b88a';
    ctx.fillRect(-E, -E, 2 * E, 2 * E);
    ctx.fillStyle = '#7d7f7c';
    ctx.fillRect(-HALF - ROAD_W / 2, -HALF - ROAD_W / 2, 2 * HALF + ROAD_W, 2 * HALF + ROAD_W);
    // blocks
    for (const b of g.city.blocks) {
      if (Math.abs((b.x0 + b.x1) / 2 - pp.x) > range + 60 || Math.abs((b.z0 + b.z1) / 2 - pp.z) > range + 60) continue;
      ctx.fillStyle = b.type === 'park' ? '#3f7a3a' : b.type === 'plaza' ? '#a59a82' : b.type === 'residential' ? '#5c6e52' : '#4b5157';
      ctx.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
    }
    ctx.fillStyle = '#2d3238';
    for (const b of g.city.buildings) {
      if (Math.abs(b.minX - pp.x) > range + 40 || Math.abs(b.minZ - pp.z) > range + 40) continue;
      ctx.fillRect(b.minX, b.minZ, b.maxX - b.minX, b.maxZ - b.minZ);
    }
    // special places
    const icon = (x, z, bg, txt) => {
      ctx.save();
      ctx.translate(x, z);
      ctx.rotate(-g.rig.yaw);
      ctx.scale(1 / k, 1 / k);
      ctx.fillStyle = bg;
      ctx.fillRect(-8, -8, 16, 16);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px Rubik, Arial';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(txt, 0, 1);
      ctx.restore();
    };
    const h = g.city.hospital, ps = g.city.policeStation;
    if (h) icon(h.x, h.z - 20, '#d02020', 'H');
    if (ps) icon(ps.x, ps.z - 18, '#2050c0', 'P');
    const c = g.city;
    if (c.gunShop) icon(c.gunShop.x, c.gunShop.z - 6, '#c86a10', 'G');
    if (c.sprayShop) icon(c.sprayShop.x, c.sprayShop.z - 8, '#7a2ac0', 'S');
    if (c.armyDepot) icon(c.armyDepot.x, c.armyDepot.z, '#3a5a2a', 'A');
    if (c.landmark) icon(c.landmark.x, c.landmark.z, '#8a7a3a', '★');

    const dot = (x, z, r, color, square = false) => {
      ctx.fillStyle = color;
      if (square) ctx.fillRect(x - r / k, z - r / k, (2 * r) / k, (2 * r) / k);
      else { ctx.beginPath(); ctx.arc(x, z, r / k, 0, Math.PI * 2); ctx.fill(); }
    };
    for (const it of g.pickups.items) {
      if (!it.active || Math.abs(it.x - pp.x) > range || Math.abs(it.z - pp.z) > range) continue;
      dot(it.x, it.z, 3, it.kind === 'health' ? '#ff5050' : it.kind === 'armor' ? '#50a0ff' : it.kind === 'money' ? '#50ff70' : '#ffd040', true);
    }
    const flash = Math.floor(g.time * 4) % 2 === 0;
    for (const v of g.vehicles) {
      if (!v.isPolice || v.exploded || !v.driver || v.driver.isPlayer) continue;
      dot(v.pos.x, v.pos.z, 4.5, flash ? '#ff3030' : '#3060ff');
    }
    for (const c of g.peds) if (c.isCop && !c.dead && !c.vehicle) dot(c.pos.x, c.pos.z, 2.6, '#6fa0ff');
    for (const c of g.peds) if (!c.isCop && !c.dead && c.state === 'fight') dot(c.pos.x, c.pos.z, 2.6, '#ff4040');
    if (g.police.heli && !g.police.heli.crashed) dot(g.police.heli.pos.x, g.police.heli.pos.z, 6, flash ? '#ff3030' : '#3060ff');
    ctx.restore();

    // player arrow (always centred)
    ctx.save();
    ctx.translate(C, C);
    ctx.rotate(g.rig.yaw - (p.vehicle ? p.vehicle.heading : p.heading) + Math.PI);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -9); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // north marker
    ctx.save();
    ctx.translate(C, C);
    ctx.rotate(g.rig.yaw);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 14px Rubik, Arial';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.translate(0, -C + 14);
    ctx.rotate(-g.rig.yaw);
    ctx.fillText('N', 0, 0);
    ctx.restore();
  }
}
