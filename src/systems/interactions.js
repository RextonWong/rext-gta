import { WEAPONS } from './weapons.js';
import { pick } from '../utils.js';

const GUN_STOCK = [
  { id: 'pistol', price: 300, ammo: 51 },
  { id: 'uzi', price: 800, ammo: 150 },
  { id: 'shotgun', price: 1000, ammo: 24 },
  { id: 'ak', price: 1800, ammo: 120 },
  { id: 'grenade', price: 600, ammo: 5 },
  { id: 'rpg', price: 4000, ammo: 4 },
  { id: 'armor', price: 500 },
  { id: 'minigun', price: 15000, ammo: 600 },
];

const PAINT = [0xc81e1e, 0x1e5ac8, 0x1e1e1e, 0xf0f0f0, 0xe8b020, 0x2a9a4a, 0x8a2ac8, 0xe86a1a, 0x5ac8e8, 0x6a6a6a];

/** shops and stalls the player can use: gun shop, respray garage, food carts */
export class Interactions {
  constructor(game) {
    this.game = game;
    this.near = null;
    this.blockKeys = false;
    this.sprayCooldown = 0;
    this.fade = document.createElement('div');
    Object.assign(this.fade.style, { position: 'fixed', inset: '0', background: '#000', opacity: '0', transition: 'opacity .6s', pointerEvents: 'none', zIndex: 15 });
    document.body.appendChild(this.fade);
  }

  update(dt) {
    const g = this.game, p = g.player;
    this.sprayCooldown -= dt;
    this.near = null;
    this.blockKeys = false;
    if (p.dead || p.busted) { g.hud.hideShop(); return; }
    const pp = p.vehicle ? p.vehicle.pos : p.pos;
    for (const s of g.city.shops) {
      if (Math.hypot(s.x - pp.x, s.z - pp.z) < s.r) { this.near = s; break; }
    }
    const s = this.near;
    if (!s) { g.hud.hideShop(); return; }

    if (s.type === 'gun' && !p.vehicle) {
      this.blockKeys = true;
      this.gunShop();
    } else g.hud.hideShop();

    if (s.type === 'spray' && p.vehicle && this.sprayCooldown <= 0 && p.vehicle.speed < 4) this.respray(p.vehicle);

    if (s.type === 'food' && !p.vehicle) {
      const vendor = g.peds.find((q) => q.vendorOf === s && !q.dead && q.state === 'idle');
      if (vendor) {
        this.blockKeys = true;
        g.hud.setHint(`Press <b>E</b> to buy a hot dog (<b>$8</b>, +30 health)`);
        if (g.input.hit('KeyE')) {
          if (p.money < 8) g.say(vendor, 'No money, no hot dog.');
          else if (p.health >= 100) g.say(vendor, "You look plenty healthy to me.");
          else {
            p.money -= 8;
            p.health = Math.min(100, p.health + 30);
            g.audio.buy();
            g.say(vendor, pick(['Enjoy!', 'Extra mustard, on the house.', 'Best dogs in San Claudio!', 'Come back soon!']));
          }
        }
      }
    }
  }

  gunShop() {
    const g = this.game, p = g.player;
    const rows = GUN_STOCK.map((it, i) => {
      const name = it.id === 'armor' ? 'Body Armor' : WEAPONS[it.id].name + (it.ammo ? ` <small>(${it.ammo} rds)</small>` : '');
      const poor = p.money < it.price ? ' poor' : '';
      return `<div class="row${poor}"><span><b>${i + 1}</b>${name}</span><span>$${it.price.toLocaleString()}</span></div>`;
    }).join('');
    g.hud.showShop(`<h2>Bullet Barn</h2>${rows}<div class="foot">Press a number to buy · walk away to leave</div>`);
    for (let i = 0; i < GUN_STOCK.length; i++) {
      if (!g.input.hit('Digit' + (i + 1))) continue;
      const it = GUN_STOCK[i];
      if (p.money < it.price) { g.hud.notice("You can't afford that."); g.audio.click(); continue; }
      if (it.id === 'armor') {
        if (p.armor >= 100) { g.hud.notice('Your armor is already full.'); continue; }
        p.armor = 100;
      } else p.giveWeapon(it.id, it.ammo);
      p.money -= it.price;
      g.audio.buy();
      g.hud.notice(`Bought <b>${it.id === 'armor' ? 'Body Armor' : WEAPONS[it.id].name}</b>`);
    }
  }

  respray(v) {
    const g = this.game, p = g.player;
    if (p.money < 500) {
      if (this.sprayCooldown < -3) g.hud.notice('A respray costs <b>$500</b>. Come back with cash.');
      this.sprayCooldown = 4;
      return;
    }
    this.sprayCooldown = 12;
    v.ctrl.throttle = 0; v.vx = v.vz = 0;
    this.fade.style.opacity = '1';
    g.audio.buy();
    setTimeout(() => {
      if (!v.exploded && v.parts.paint) v.parts.paint.color.setHex(pick(PAINT.filter((c) => c !== v.parts.paint.color.getHex())));
      v.repair();
      v.crush = 0;
      v.group.scale.y = 1;
      p.money -= 500;
      const hadWanted = g.wanted.level > 0;
      g.wanted.setLevel(0);
      g.hud.notice(hadWanted ? 'New paint job. The cops have <b>lost your trail</b>.' : 'New paint job, good as new.');
      this.fade.style.opacity = '0';
    }, 900);
  }
}
