import { WEAPONS } from './weapons.js';
import { Vehicle } from '../entities/vehicle.js';

export class Cheats {
  constructor(game) {
    this.game = game;
    this.buffer = '';
    this.infiniteAmmo = false;
    this.god = false;
    this.neverWanted = false;
    this.explosiveAmmo = false;
    this.superPunch = false;
    this.slowmo = false;

    const allGuns = () => {
      const p = game.player;
      for (const id of ['pistol', 'uzi', 'shotgun', 'ak', 'rpg', 'grenade']) p.giveWeapon(id, WEAPONS[id].pickup * 2);
      p.select('ak');
      return 'Weapon set 1';
    };
    const heavy = () => {
      const p = game.player;
      p.giveWeapon('minigun', 1500);
      p.giveWeapon('rpg', 20);
      p.giveWeapon('grenade', 20);
      p.select('minigun');
      return 'Heavy weapons';
    };
    const spawnCar = (kind) => () => {
      const p = game.player;
      const yaw = game.rig.yaw;
      const x = p.pos.x - Math.sin(yaw) * 6, z = p.pos.z - Math.cos(yaw) * 6;
      const v = new Vehicle(kind);
      v.place(x, z, yaw + Math.PI / 2);
      game.city.resolveCircle(v.pos, kind === 'tank' ? 4 : 2.4, 0, 0);
      game.addVehicle(v);
      v.keep = true;
      return { police: 'Police car delivered', tank: 'Rhino tank delivered. Go wild.', bus: 'Next stop: chaos' }[kind] || 'Sports car delivered';
    };

    this.codes = {
      HESOYAM: () => {
        const p = game.player;
        p.health = 100; p.armor = 100; p.money += 250000;
        if (p.vehicle) p.vehicle.repair();
        return 'Health, armor, $250k';
      },
      LXGIWYL: allGuns, GUNS: allGuns, PROFESSIONALSKIT: allGuns,
      UZUMYMW: heavy, HEAVY: heavy,
      FULLCLIP: () => `Infinite ammo ${(this.infiniteAmmo = !this.infiniteAmmo) ? 'ON' : 'OFF'}`,
      BAGUVIX: () => `Invincibility ${(this.god = !this.god) ? 'ON' : 'OFF'}`,
      GODMODE: () => `Invincibility ${(this.god = !this.god) ? 'ON' : 'OFF'}`,
      AEZAKMI: () => {
        this.neverWanted = !this.neverWanted;
        if (this.neverWanted) game.wanted.setLevel(0);
        return `Never wanted ${this.neverWanted ? 'ON' : 'OFF'}`;
      },
      TURNUPTHEHEAT: () => { game.wanted.setLevel(game.wanted.level + 2); return 'Wanted level up'; },
      OSRBLHH: () => { game.wanted.setLevel(game.wanted.level + 2); return 'Wanted level up'; },
      BRINGITON: () => { game.wanted.setLevel(5); return 'Five stars. Good luck.'; },
      ASNAEB: () => { game.wanted.setLevel(0); return 'Wanted level cleared'; },
      TURNDOWNTHEHEAT: () => { game.wanted.setLevel(0); return 'Wanted level cleared'; },
      LEAVEMEALONE: () => { game.wanted.setLevel(0); return 'Wanted level cleared'; },
      CPKTNWT: () => this.boom(), BOOM: () => this.boom(),
      VROOM: spawnCar('sports'),
      COPCAR: spawnCar('police'),
      AIWPRTON: spawnCar('tank'),
      TANK: spawnCar('tank'),
      BUS: spawnCar('bus'),
      BOOMSTICK: () => `Explosive bullets ${(this.explosiveAmmo = !this.explosiveAmmo) ? 'ON' : 'OFF'}`,
      SUPERPUNCH: () => `Super punch ${(this.superPunch = !this.superPunch) ? 'ON' : 'OFF'}`,
      SLOWMO: () => { this.slowmo = !this.slowmo; game.timeScale = this.slowmo ? 0.45 : 1; return `Slow motion ${this.slowmo ? 'ON' : 'OFF'}`; },
      NIGHTTIME: () => { game.sky.time = 22; return 'Night time'; },
      AUIFRVQS: () => { game.weather.set('rain'); return 'Rainy weather'; },
      RAINYDAY: () => { game.weather.set('rain'); return 'Rainy weather'; },
      STORMY: () => { game.weather.set('storm'); return 'Thunderstorm'; },
      AFZLLQLL: () => { game.weather.set('clear'); return 'Sunny weather'; },
      SUNNYDAY: () => { game.weather.set('clear'); return 'Sunny weather'; },
      CFVFGMJ: () => { game.weather.set('fog'); return 'Foggy weather'; },
      FOGGY: () => { game.weather.set('fog'); return 'Foggy weather'; },
      DAYTIME: () => { game.sky.time = 11; return 'Day time'; },
    };
    this.sorted = Object.keys(this.codes).sort((a, b) => b.length - a.length);
  }

  boom() {
    const g = this.game;
    const p = g.player.pos;
    let n = 0;
    for (const v of g.vehicles) {
      if (v === g.player.vehicle || v.exploded) continue;
      if (Math.hypot(v.pos.x - p.x, v.pos.z - p.z) < 120) {
        setTimeout(() => v.explode(g), n * 120);
        n++;
      }
    }
    return `Boom (${n} cars)`;
  }

  type(ch) {
    this.buffer = (this.buffer + ch).slice(-20);
    for (const code of this.sorted) {
      if (this.buffer.endsWith(code)) {
        this.buffer = '';
        this.activate(code);
        return;
      }
    }
  }

  submit(text) {
    const code = text.toUpperCase().replace(/[^A-Z]/g, '');
    if (this.codes[code]) { this.activate(code); return true; }
    this.game.hud.notice(`Unknown cheat: ${code || '—'}`);
    return false;
  }

  activate(code) {
    const msg = this.codes[code]();
    this.game.audio.cheat();
    this.game.hud.notice(`<b>Cheat activated</b><br>${msg}`);
  }
}
