# Grand Theft Rext

A small open-world GTA-style sandbox that runs in the browser (three.js + Vite). No story, no missions. You get a procedurally generated city, guns, cars to steal, pedestrians and a police force that hunts you down.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static build in dist/
```

## Features

- **San Claudio:** a 10×10-block procedural city with five districts. Downtown has skyscrapers and the 210 m **Opus Tower**. Opus Hills and Sonnet Heights are commercial, Haiku Gardens has gabled houses, and Token Docks has warehouses, containers, dock cranes and an **army depot** with a parked tank. There are parks, a plaza with a fountain, a hospital and a police HQ. A beach with palm trees and umbrellas leads to a **pier with a turning Ferris wheel**.
- **Streets:** ground-floor shops with striped awnings and neon or painted signs, rooftop billboards, water towers and bus stops. **Working traffic lights** make cars and pedestrians wait. Lamp posts, traffic lights, bins, mailboxes and newspaper boxes are **knockable**. **Fire hydrants** burst into geysers that can launch you, and **gas pumps explode** when shot.
- **Weather & time:** a day/night cycle with lit windows and neon. Clear, cloudy, rain, thunderstorm (with lightning) and fog. Roads shine when wet.
- **Characters:** every person is a single skinned mesh on an 18-bone skeleton, with tapered limbs, knees and elbows, faces, hair styles, beards and glasses. Clothing includes tees, hoodies, open jackets, suits with ties, dresses, skirts and shorts, and bodies vary in sex, age, build and height. Animations cover walking and running with real knee and elbow motion, rifle and pistol stances, punching, throwing, driving, sitting, cowering, hands-up, hit flinches and several death poses.
- **Life on the street:** people walk, jog, text while walking, smoke, stand and chat in groups, sit on benches and walk their dogs. They talk too, in speech bubbles: they react when you bump into them, aim at them, steal their car or start shooting. Timid people cower and tough ones fight back.
- **Gunplay:** fists, pistol, micro SMG, pump shotgun, assault rifle, minigun, rocket launcher and grenades. Every shot does several things:
  - kicks the camera on a spring, with a small permanent climb, an FOV punch and screen shake
  - recoils the character's arms and flashes a 3D muzzle flash
  - ejects brass casings that tink on the ground
  - sends glowing tracers along the bullet's path
  - leaves bullet holes and dust or sparks on walls, and sprays blood onto walls behind targets
  - knocks bodies back by the shot's momentum (shotguns send people flying)
  - shows hitmarkers, red on a kill
  - plays layered audio (crack, blast, sub thump and a city echo) delayed by distance, with pump and reload sounds, bullet whizzes past your head and muffled ringing ears after close explosions
- **Tanks:** steal the depot tank or type `AIWPRTON`. The turret follows your mouse. LMB fires the cannon and RMB the coax machine gun. Tanks crush cars and are near-immune to bullets. At 5 stars **the army sends tanks** after you, which hold position and shell you. Destroyed tanks blow their turret off.
- **Vehicles:** sedan, sports, muscle, taxi, van, pickup, bus, police cruiser and tank. All use arcade physics with drifting, damage, fire, explosions and skid marks, and every one can be carjacked.
- **Police:** five wanted stars. Cops arrest you at 1★ and shoot from 2★. Cruisers use road pathfinding, ram you and deploy officers. A helicopter joins at 4★ and army tanks at 5★. Break line of sight to escape, or use the **Respray** garage.
- **Shops:** **Bullet Barn** gun shop (buy weapons and armor with the number keys), **Respray** (new paint, repairs and clears your wanted level for $500), and hot dog carts (press `E` for +30 health).
- **Audio:** fully synthesised with WebAudio, with no sample files: weapons, explosions, engines (tanks rumble), siren, helicopter, rain and thunder, barking dogs and two procedural radio stations (press `N` in a car).

## Controls

| On foot | |
|---|---|
| WASD / Shift / Space | move / sprint / jump |
| Mouse, LMB, RMB | look, shoot or punch, aim |
| 1–8, wheel, Q/E, R | switch weapon, reload |
| F | enter / steal / exit a vehicle |

| Driving | |
|---|---|
| W/S, A/D | gas, brake/reverse, steer |
| Space, H, N, G | handbrake, horn, radio, siren (police car) |
| LMB | drive-by (pistol / SMG) |
| Tank | turret follows the mouse · LMB cannon · RMB machine gun |

`Enter` or `` ` `` opens the cheat console, or you can just type a code while playing. `F9` mutes and `Esc` pauses.

## Cheats

`AIWPRTON` / `TANK` spawns a tank · `BUS` · `RAINYDAY` · `STORMY` · `FOGGY` · `SUNNYDAY` · `HESOYAM` gives health, armor and $250k · `LXGIWYL` / `GUNS` gives all weapons · `UZUMYMW` / `HEAVY` gives the minigun and rockets · `FULLCLIP` gives infinite ammo · `BAGUVIX` / `GODMODE` makes you invincible · `TURNUPTHEHEAT` adds +2 stars · `BRINGITON` sets 5 stars · `ASNAEB` / `LEAVEMEALONE` clears your wanted level · `AEZAKMI` means never wanted · `CPKTNWT` / `BOOM` blows up nearby cars · `VROOM` spawns a sports car · `COPCAR` spawns a police car · `BOOMSTICK` gives explosive bullets · `SUPERPUNCH` · `SLOWMO` · `NIGHTTIME` · `DAYTIME`

## Code map

```
src/
  main.js            boot, menu/pause, game loop, cheat console
  game.js            owns every system; entity registry; car↔car / car↔ped collisions
  config.js          city + population constants
  world/             city generator (merged geometry, colliders, spatial hash, raycasts), procedural
                     canvas textures, sky + day/night, weather, knockable props + traffic lights
  entities/          skinned humanoid builder, player, pedestrians/cops/soldiers, dogs, vehicles
                     (incl. tanks), driving AI (traffic, police, army)
  systems/           weapons & combat, effects (particles, tracers, flashes, casings, decals, skids),
                     audio, police dispatch + helicopter + army, wanted level, pickups, shops, cheats,
                     spawner, camera (recoil springs), input
  ui/hud.js          HUD and radar
  dev.js             dev-only console helpers (window.dev), stripped from production builds
```

In dev builds, `window.game` and `window.dev` are available in the console. For example, `dev.step(600)` advances the simulation by 10 seconds, even while the tab is hidden.

## Play while developing

`npm run dev` hot-reloads on every edit. To play a stable copy at the same time:

```bash
npm run build:play   # snapshot into dist-play/
npm run play         # http://localhost:4173
```

## Credits

The characters are rigged glTF models from the [three.js examples](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf), in `public/models/`:

- `Soldier.glb` and `Michelle.glb` come from Adobe Mixamo. They are fine to use in projects, but don't redistribute them as standalone assets.
- `readyplayer.me.glb` is a Ready Player Me avatar.

The Idle, Walk and Run motion capture comes from `Soldier.glb`, retargeted at load time onto the other skeletons (`src/entities/character.js`). Everything else (city, cars, weapons, audio, textures) is generated in code.
