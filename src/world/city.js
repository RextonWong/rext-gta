import * as THREE from 'three';
import { GRID, CELL, ROAD_W, SIDEWALK_W, HALF, ROADS, CURB_H, WORLD_LIMIT } from '../config.js';
import { mulberry32, rayAABB, clamp } from '../utils.js';
import { GeoBuilder } from './geobuilder.js';
import * as TX from './textures.js';

const HASH_CELL = 16;
const HASH_MIN = -HALF - 48;
const HASH_N = Math.ceil((2 * HALF + 96) / HASH_CELL);

const C = (hex) => new THREE.Color(hex);
const GEO = {
  cyl: new THREE.CylinderGeometry(1, 1, 1, 14),
  cone: new THREE.ConeGeometry(1, 1, 12),
  box: new THREE.BoxGeometry(1, 1, 1),
};
const WHITE = C(0xffffff);

export const HOSPITAL_BLOCK = [2, 6];
export const POLICE_BLOCK = [6, 3];
const SPECIAL = { '5,3': 'landmark', '2,3': 'gas', '7,5': 'gunshop', '2,7': 'spray', '9,9': 'army' };
const E = HALF + ROAD_W / 2;          // outer edge of the road grid
export const PIER = { x0: 52, x1: 68, z0: E + 46, z1: E + 150 };

export class City {
  constructor(scene) {
    this.scene = scene;
    this.rng = mulberry32(1337);
    this.blocks = [];
    this.buildings = [];      // {minX,maxX,minZ,maxZ,maxY}
    this.circles = [];        // {x,z,r}
    this.hash = Array.from({ length: HASH_N * HASH_N }, () => []);
    this.circleHash = Array.from({ length: HASH_N * HASH_N }, () => []);
    this.stamp = new Uint32Array(0);
    this.stampId = 1;
    this.pickupSpots = [];
    this.lampPositions = [];
    this.materials = {};
    this.nightMaterials = [];
    this.shops = [];        // interaction points: gun shop, respray, food carts
    this.seats = [];        // bench seats peds can sit on
    this.propSpots = [];    // knockable street furniture
    this.foodStands = [];
    this.dynamic = [];      // things that animate (ferris wheel, beacons)
    this.build();
  }

  // ------------------------------------------------------------------ layout helpers
  static blockBounds(bx, bz) {
    return {
      x0: ROADS[bx] + ROAD_W / 2, x1: ROADS[bx + 1] - ROAD_W / 2,
      z0: ROADS[bz] + ROAD_W / 2, z1: ROADS[bz + 1] - ROAD_W / 2,
    };
  }

  blockAt(x, z) {
    const bx = Math.floor((x + HALF) / CELL), bz = Math.floor((z + HALF) / CELL);
    if (bx < 0 || bz < 0 || bx >= GRID || bz >= GRID) return null;
    return this.blocks[bz * GRID + bx];
  }

  /** true if (x,z) lies on a road surface (incl. intersections) */
  isRoad(x, z) {
    if (Math.abs(x) > HALF + ROAD_W / 2 || Math.abs(z) > HALF + ROAD_W / 2) return false;
    const lx = ((x + HALF) % CELL + CELL) % CELL;
    const lz = ((z + HALF) % CELL + CELL) % CELL;
    return lx < ROAD_W / 2 || lx > CELL - ROAD_W / 2 || lz < ROAD_W / 2 || lz > CELL - ROAD_W / 2;
  }

  groundHeight(x, z) {
    if (z > PIER.z0 && x > PIER.x0 && x < PIER.x1 && z < PIER.z1) return Math.min(0.6, ((z - PIER.z0) / 8) * 0.6);
    if (Math.abs(x) > HALF + ROAD_W / 2 || Math.abs(z) > HALF + ROAD_W / 2) return 0;
    return this.isRoad(x, z) ? 0 : CURB_H;
  }

  districtName(x, z) {
    const cx = (x + HALF) / CELL - GRID / 2, cz = (z + HALF) / CELL - GRID / 2;
    if (z > PIER.z0 && x > PIER.x0 - 2 && x < PIER.x1 + 2) return 'Opus Pier';
    if (x > HALF + 10 && z > 120) return 'Token Docks';
    if (Math.abs(x) > HALF + 10 || Math.abs(z) > HALF + 10) return 'San Claudio Beach';
    if (Math.max(Math.abs(cx), Math.abs(cz)) < 2) return 'Downtown';
    if (cx < 0 && cz < 0) return 'Sonnet Heights';
    if (cx >= 0 && cz < 0) return 'Opus Hills';
    if (cx < 0 && cz >= 0) return 'Haiku Gardens';
    return 'Token Docks';
  }

  nearestNode(x, z) {
    const i = clamp(Math.round((x + HALF) / CELL), 0, GRID);
    const j = clamp(Math.round((z + HALF) / CELL), 0, GRID);
    return [i, j];
  }

  // ------------------------------------------------------------------ build
  build() {
    const rng = this.rng;
    for (let bz = 0; bz < GRID; bz++) {
      for (let bx = 0; bx < GRID; bx++) {
        const cx = bx - (GRID - 1) / 2, cz = bz - (GRID - 1) / 2;
        const d = Math.max(Math.abs(cx), Math.abs(cz));
        let type;
        if (d < 1.6) type = 'downtown';
        else if (d < 3.1) type = 'commercial';
        else type = cx > 0 && cz > 0 ? 'industrial' : 'residential';
        if (type !== 'downtown' && type !== 'industrial' && rng() < 0.13) type = 'park';
        if (bx === 4 && bz === 4) type = 'plaza';
        if (bx === HOSPITAL_BLOCK[0] && bz === HOSPITAL_BLOCK[1]) type = 'hospital';
        if (bx === POLICE_BLOCK[0] && bz === POLICE_BLOCK[1]) type = 'police';
        if (SPECIAL[bx + ',' + bz]) type = SPECIAL[bx + ',' + bz];
        this.blocks.push({ bx, bz, type, ...City.blockBounds(bx, bz) });
      }
    }

    this.makeMaterials();
    const B = {
      glass: new GeoBuilder(), office: new GeoBuilder(), brick: new GeoBuilder(), concrete: new GeoBuilder(), metal: new GeoBuilder(),
      roof: new GeoBuilder(), sidewalk: new GeoBuilder(), grass: new GeoBuilder(), props: new GeoBuilder(),
      road: new GeoBuilder(), inter: new GeoBuilder(), cross: new GeoBuilder(),
      shop: new GeoBuilder(), sign: new GeoBuilder(), bill: new GeoBuilder(), awning: new GeoBuilder(), deco: new GeoBuilder(), glow: new GeoBuilder(),
    };
    this.B = B;
    this.trees = [];
    this.palms = [];
    this.signs = [];

    for (const blk of this.blocks) this.buildBlock(blk, B);
    this.buildRoads(B);
    this.buildSurroundings();

    const add = (geo, mat, cast = true, recv = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = cast; m.receiveShadow = recv;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      this.scene.add(m);
      return m;
    };
    for (const s of ['glass', 'office', 'brick', 'concrete', 'metal']) add(B[s].build(), this.materials[s]);
    add(B.roof.build(), this.materials.roof);
    add(B.props.build(), this.materials.props);
    add(B.sidewalk.build(), this.materials.sidewalk, false, true);
    add(B.grass.build(), this.materials.grass, false, true);
    add(B.road.build(), this.materials.road, false, true);
    add(B.inter.build(), this.materials.inter, false, true);
    add(B.cross.build(), this.materials.cross, false, true);
    this.buildBeach(B);
    add(B.shop.build(), this.materials.shop, false, true);
    add(B.sign.build(), this.materials.sign, false, false);
    add(B.bill.build(), this.materials.bill, true, false);
    add(B.awning.build(), this.materials.awning, true, true);
    add(B.deco.build(), this.materials.deco, true, true);
    add(B.glow.build(), this.materials.glow, false, false);

    this.buildTrees();
    this.buildPalms();
    for (const s of this.signs) this.scene.add(s);
    this.B = null;

    this.stamp = new Uint32Array(this.buildings.length + 1);
  }

  makeMaterials() {
    const M = this.materials;
    const facade = (style, seed) => {
      const t = TX.facadeTextures(style, seed);
      const m = new THREE.MeshLambertMaterial({
        map: t.map, emissiveMap: t.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true,
      });
      this.nightMaterials.push(m);
      return m;
    };
    M.glass = facade('glass', 11);
    M.office = facade('office', 22);
    M.brick = facade('brick', 33);
    M.concrete = facade('concrete', 44);
    M.metal = facade('metal', 55);
    M.roof = new THREE.MeshLambertMaterial({ map: TX.roofTexture(), vertexColors: true });
    M.props = new THREE.MeshLambertMaterial({ map: TX.roofTexture(), vertexColors: true });
    M.sidewalk = new THREE.MeshLambertMaterial({ map: TX.sidewalkTexture(), vertexColors: true });
    M.grass = new THREE.MeshLambertMaterial({ map: TX.grassTexture(), vertexColors: true });
    M.road = new THREE.MeshLambertMaterial({ map: TX.roadTexture(), vertexColors: true });
    M.inter = new THREE.MeshLambertMaterial({ map: TX.asphaltTexture(), vertexColors: true });
    M.cross = new THREE.MeshLambertMaterial({ map: TX.crosswalkTexture(), vertexColors: true, transparent: true, alphaTest: 0.4, depthWrite: false });
    M.cross.polygonOffset = true; M.cross.polygonOffsetFactor = -2;
    // roads get a specular response so rain can make them shine
    for (const k of ['road', 'inter', 'sidewalk']) {
      const old = M[k];
      M[k] = new THREE.MeshPhongMaterial({ map: old.map, vertexColors: true, specular: 0x000000, shininess: 60 });
    }
    const atlas = (tex) => {
      const m = new THREE.MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true });
      return m;
    };
    M.shop = atlas(TX.shopAtlas());
    M.sign = atlas(TX.signAtlas());
    M.bill = atlas(TX.billboardAtlas());
    M.sign.polygonOffset = M.shop.polygonOffset = true; M.sign.polygonOffsetFactor = M.shop.polygonOffsetFactor = -1;
    M.awning = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    M.deco = new THREE.MeshLambertMaterial({ vertexColors: true });
    M.glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  }

  addBuildingCollider(x0, x1, z0, z1, h) {
    const id = this.buildings.length;
    this.buildings.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, maxY: h });
    const i0 = Math.floor((x0 - HASH_MIN) / HASH_CELL), i1 = Math.floor((x1 - HASH_MIN) / HASH_CELL);
    const j0 = Math.floor((z0 - HASH_MIN) / HASH_CELL), j1 = Math.floor((z1 - HASH_MIN) / HASH_CELL);
    for (let j = Math.max(0, j0); j <= Math.min(HASH_N - 1, j1); j++)
      for (let i = Math.max(0, i0); i <= Math.min(HASH_N - 1, i1); i++) this.hash[j * HASH_N + i].push(id);
  }

  addCircleCollider(x, z, r, lamp = false) {
    return this.addCircleColliderObj({ x, z, r, lamp, off: false });
  }

  addCircleColliderObj(c) {
    this.circles.push(c);
    const i = Math.floor((c.x - HASH_MIN) / HASH_CELL), j = Math.floor((c.z - HASH_MIN) / HASH_CELL);
    if (i >= 0 && j >= 0 && i < HASH_N && j < HASH_N) this.circleHash[j * HASH_N + i].push(c);
    return c;
  }

  buildBlock(blk, B) {
    const rng = this.rng;
    const { x0, x1, z0, z1 } = blk;
    // raised sidewalk slab
    B.sidewalk.box(x0, x1, 0, CURB_H, z0, z1, WHITE, { faces: 'nsewt', topScale: 4, uS: 4, vS: 4 });
    const lot = { x0: x0 + SIDEWALK_W, x1: x1 - SIDEWALK_W, z0: z0 + SIDEWALK_W, z1: z1 - SIDEWALK_W };
    const ly = CURB_H + 0.01;

    // lamp posts along the 4 edges
    for (let k = 0; k < 3; k++) {
      const f = (k + 0.5) / 3;
      const lx = x0 + (x1 - x0) * f, lz = z0 + (z1 - z0) * f;
      this.lampPositions.push({ x: lx, z: z0 + 0.7, dx: 0, dz: -1 });
      this.lampPositions.push({ x: lx, z: z1 - 0.7, dx: 0, dz: 1 });
      this.lampPositions.push({ x: x0 + 0.7, z: lz, dx: -1, dz: 0 });
      this.lampPositions.push({ x: x1 - 0.7, z: lz, dx: 1, dz: 0 });
    }

    // occasional pickup spot on the sidewalk ring
    if (rng() < 0.45) {
      const side = Math.floor(rng() * 4), f = 0.2 + rng() * 0.6;
      const px = side < 2 ? x0 + (x1 - x0) * f : side === 2 ? x0 + 2 : x1 - 2;
      const pz = side >= 2 ? z0 + (z1 - z0) * f : side === 0 ? z0 + 2 : z1 - 2;
      this.pickupSpots.push({ x: px, z: pz });
    }

    this.streetFurniture(blk);

    switch (blk.type) {
      case 'park': return this.buildPark(blk, lot, B, ly);
      case 'plaza': return this.buildPlaza(blk, lot, B, ly);
      case 'hospital': return this.buildSpecial(blk, lot, B, 'hospital');
      case 'police': return this.buildSpecial(blk, lot, B, 'police');
      case 'landmark': return this.buildLandmark(blk, lot, B);
      case 'gas': return this.buildGasStation(blk, lot, B);
      case 'gunshop': return this.buildGunShop(blk, lot, B);
      case 'spray': return this.buildSprayShop(blk, lot, B);
      case 'army': return this.buildArmyBase(blk, lot, B);
    }

    if (blk.type === 'residential') B.grass.flat(lot.x0, lot.x1, lot.z0, lot.z1, ly, WHITE, 6);

    const depth = { downtown: 1 + (rng() < 0.5 ? 1 : 0), commercial: 2, residential: 3, industrial: 1 }[blk.type];
    const pieces = [];
    this.subdivide(lot, depth, pieces, blk.type === 'residential' ? 4 : 2.4);

    for (const p of pieces) {
      if (blk.type === 'residential') this.buildHouse(p, B);
      else this.buildTower(p, blk.type, B, lot);
    }

    if (blk.type === 'industrial') this.buildContainers(lot, pieces, B);
  }

  subdivide(r, depth, out, gap) {
    const rng = this.rng;
    const w = r.x1 - r.x0, d = r.z1 - r.z0;
    if (depth <= 0 || (w < 16 && d < 16)) { out.push(r); return; }
    const splitX = w > d * 1.15 ? true : d > w * 1.15 ? false : rng() < 0.5;
    const f = 0.38 + rng() * 0.24;
    const g = rng() < 0.6 ? gap : 0.8;
    if (splitX) {
      const m = r.x0 + w * f;
      this.subdivide({ x0: r.x0, x1: m - g / 2, z0: r.z0, z1: r.z1 }, depth - 1, out, gap);
      this.subdivide({ x0: m + g / 2, x1: r.x1, z0: r.z0, z1: r.z1 }, depth - 1, out, gap);
    } else {
      const m = r.z0 + d * f;
      this.subdivide({ x0: r.x0, x1: r.x1, z0: r.z0, z1: m - g / 2 }, depth - 1, out, gap);
      this.subdivide({ x0: r.x0, x1: r.x1, z0: m + g / 2, z1: r.z1 }, depth - 1, out, gap);
    }
  }

  buildTower(p, type, B, lot = null) {
    const rng = this.rng;
    const inset = type === 'industrial' ? 1.5 : 0.4 + rng() * 1.2;
    const x0 = p.x0 + inset, x1 = p.x1 - inset, z0 = p.z0 + inset, z1 = p.z1 - inset;
    if (x1 - x0 < 4 || z1 - z0 < 4) return;
    let h, style;
    if (type === 'downtown') {
      h = 34 + rng() * 64;
      style = rng() < 0.6 ? 'glass' : 'office';
    } else if (type === 'commercial') {
      h = 12 + rng() * 26;
      style = ['office', 'concrete', 'brick'][Math.floor(rng() * 3)];
    } else {
      h = 9 + rng() * 3;
      style = 'metal';
    }
    h = Math.round(h / 3.5) * 3.5 + CURB_H;
    const tintBase = {
      glass: [0xffffff, 0xdfe9f2, 0xd2e2ea, 0xe8e2d6],
      office: [0xffffff, 0xe9dcc8, 0xd6d9e0, 0xf0e6d8, 0xc8d2c0],
      brick: [0xffffff, 0xe6c4b0, 0xd8a890, 0xf2d6c4],
      concrete: [0xffffff, 0xd8d8e0, 0xe6dccc, 0xb8c4cc, 0xcfc6b4],
      metal: [0xffffff, 0xc8d4e0, 0xe0d0c0, 0xc8dcc8, 0xd8c8a8],
    }[style];
    const tint = C(tintBase[Math.floor(rng() * tintBase.length)]);
    if (type === 'industrial') h = Math.min(h, 10.5 + CURB_H);
    const uo = Math.floor(rng() * 8) / 8, vo = style === 'metal' ? 0 : Math.floor(rng() * 8) / 8;
    const bay = style === 'glass' ? 3 : 4;
    const opts = { faces: 'nsew', uS: bay * 8, vS: 3.5 * 8, uo, vo };

    // optional set-back tower on a podium for tall buildings
    if (type === 'downtown' && h > 50 && x1 - x0 > 16 && z1 - z0 > 16 && rng() < 0.6) {
      const ph = 10.5 + CURB_H + Math.floor(rng() * 3) * 3.5;
      B[style].box(x0, x1, CURB_H, ph, z0, z1, tint, opts);
      B.roof.box(x0, x1, ph, ph + 0.05, z0, z1, C(0x8a8a86), { faces: 't' });
      this.addBuildingCollider(x0, x1, z0, z1, ph);
      const s = 3 + rng() * 3;
      const tx0 = x0 + s, tx1 = x1 - s, tz0 = z0 + s, tz1 = z1 - s;
      B[style].box(tx0, tx1, ph, h, tz0, tz1, tint, opts);
      this.roofDetails(tx0, tx1, tz0, tz1, h, B, true);
      this.addBuildingCollider(tx0, tx1, tz0, tz1, h);
    } else {
      B[style].box(x0, x1, CURB_H, h, z0, z1, tint, opts);
      this.roofDetails(x0, x1, z0, z1, h, B, type === 'downtown');
      this.addBuildingCollider(x0, x1, z0, z1, h);
      if (type === 'commercial' && h < 45) {
        if (rng() < 0.3) this.billboard(x0, x1, z0, z1, h, B, lot);
        else if (rng() < 0.35 && style !== 'glass') this.waterTower((x0 + x1) / 2 + (rng() - 0.5) * 4, (z0 + z1) / 2 + (rng() - 0.5) * 4, h, B);
      }
    }
    // shops on the street side of commercial / downtown buildings
    if (lot && (type === 'commercial' || type === 'downtown')) {
      if (p.z1 === lot.z1) this.storefronts('s', z1, x0, x1, B);
      if (p.z0 === lot.z0) this.storefronts('n', z0, x0, x1, B);
      if (p.x1 === lot.x1) this.storefronts('e', x1, z0, z1, B);
      if (p.x0 === lot.x0) this.storefronts('w', x0, z0, z1, B);
    }
  }

  // ------------------------------------------------------------------ street-level dressing
  /** ground-floor shops: window, awning and a sign, along one face of a building */
  storefronts(side, plane, a, b, B, forced = null) {
    const rng = this.rng;
    const len = b - a - 1.2;
    if (len < 5) return;
    const n = Math.max(1, Math.round(len / 9));
    const w = len / n;
    const out = side === 's' || side === 'e' ? 1 : -1;
    const y0 = CURB_H, y1 = CURB_H + 3.3;
    const awnCols = [[0xc83030, 0xf0f0f0], [0x2a5a9a, 0xf0f0f0], [0x2a7a4a, 0xf0e8c8], [0x8a2a6a, 0xf8d8e8], [0xd8a020, 0x6a3a10], [0x333333, 0x666666]];
    for (let i = 0; i < n; i++) {
      const s0 = a + 0.6 + i * w + 0.15, s1 = s0 + w - 0.3;
      const cell = Math.floor(rng() * 16);
      const cu = (cell % 4) / 4, cv = 1 - Math.floor(cell / 4) / 4;
      B.shop.wall(side, plane + out * 0.03, s0, s1, y0, y1, [cu, cv - 0.25, cu + 0.25, cv], WHITE);
      // striped awning sloping out over the sidewalk
      const [c1, c2] = awnCols[Math.floor(rng() * awnCols.length)];
      const stripes = Math.max(2, Math.round((s1 - s0) / 0.8));
      const sw = (s1 - s0) / stripes;
      for (let k = 0; k < stripes; k++) {
        const ka = s0 + k * sw, kb = ka + sw;
        const col = C(k % 2 ? c2 : c1);
        const pIn = plane + out * 0.05, pOut = plane + out * 1.5;
        const yA = y1 + 0.75, yB = y1 + 0.15;
        if (side === 's' || side === 'n') {
          B.awning.quad([ka, yB, pOut], [kb, yB, pOut], [kb, yA, pIn], [ka, yA, pIn], [0, 0.8, out * 0.6], [0, 0, 1, 0, 1, 1, 0, 1], col);
          B.awning.quad([ka, yB - 0.3, pOut], [kb, yB - 0.3, pOut], [kb, yB, pOut], [ka, yB, pOut], [0, 0, out], [0, 0, 1, 0, 1, 1, 0, 1], col);
        } else {
          B.awning.quad([pOut, yB, ka], [pOut, yB, kb], [pIn, yA, kb], [pIn, yA, ka], [out * 0.6, 0.8, 0], [0, 0, 1, 0, 1, 1, 0, 1], col);
          B.awning.quad([pOut, yB - 0.3, ka], [pOut, yB - 0.3, kb], [pOut, yB, kb], [pOut, yB, ka], [out, 0, 0], [0, 0, 1, 0, 1, 1, 0, 1], col);
        }
      }
      // sign board above the awning (neon or painted)
      const si = forced ?? Math.floor(rng() * 64);
      const su = (si % 4) / 4, sv = 1 - Math.floor(si / 4) / 16;
      const sl = Math.min(s1 - s0 - 0.4, 6), sm = (s0 + s1) / 2;
      B.sign.wall(side, plane + out * 0.08, sm - sl / 2, sm + sl / 2, y1 + 0.95, y1 + 0.95 + sl / 4, [su, sv - 1 / 16, su + 0.25, sv], WHITE);
    }
  }

  billboard(x0, x1, z0, z1, h, B, lot) {
    const rng = this.rng;
    const ad = Math.floor(rng() * 8);
    const u = (ad % 2) / 2, v = 1 - Math.floor(ad / 2) / 4;
    const uv = [u, v - 0.25, u + 0.5, v];
    const W = Math.min(14, Math.max(x1 - x0, z1 - z0) - 2), H = W / 4;
    const legH = 3.5;
    const alongX = x1 - x0 >= z1 - z0;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const metal = C(0x4a4a48);
    if (alongX) {
      for (const s of [-0.35, 0.35]) B.deco.box(cx + s * W - 0.15, cx + s * W + 0.15, h, h + legH + H, cz - 0.15, cz + 0.15, metal);
      B.deco.box(cx - W / 2, cx + W / 2, h + legH - 0.2, h + legH, cz - 0.6, cz + 0.6, metal);
      B.bill.wall('s', cz + 0.2, cx - W / 2, cx + W / 2, h + legH, h + legH + H, uv, WHITE);
      B.bill.wall('n', cz - 0.2, cx - W / 2, cx + W / 2, h + legH, h + legH + H, uv, WHITE);
      B.deco.box(cx - W / 2, cx + W / 2, h + legH, h + legH + H, cz - 0.19, cz + 0.19, metal, { faces: 'ewt' });
    } else {
      for (const s of [-0.35, 0.35]) B.deco.box(cx - 0.15, cx + 0.15, h, h + legH + H, cz + s * W - 0.15, cz + s * W + 0.15, metal);
      B.deco.box(cx - 0.6, cx + 0.6, h + legH - 0.2, h + legH, cz - W / 2, cz + W / 2, metal);
      B.bill.wall('e', cx + 0.2, cz - W / 2, cz + W / 2, h + legH, h + legH + H, uv, WHITE);
      B.bill.wall('w', cx - 0.2, cz - W / 2, cz + W / 2, h + legH, h + legH + H, uv, WHITE);
      B.deco.box(cx - 0.19, cx + 0.19, h + legH, h + legH + H, cz - W / 2, cz + W / 2, metal, { faces: 'nst' });
    }
  }

  waterTower(x, z, h, B) {
    const wood = C(0x7a5434), metal = C(0x3a3a3a);
    for (const [dx, dz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) B.deco.box(x + dx - 0.1, x + dx + 0.1, h, h + 3.2, z + dz - 0.1, z + dz + 0.1, metal);
    B.deco.geo(GEO.cyl, x, h + 4.7, z, wood, { s: [1.9, 3, 1.9] });
    B.deco.geo(GEO.cone, x, h + 6.7, z, C(0x4a3a2a), { s: [2.1, 1, 2.1] });
    for (let i = 0; i < 3; i++) B.deco.geo(GEO.cyl, x, h + 3.6 + i * 1, z, metal, { s: [1.93, 0.08, 1.93] });
  }

  /** spots for hydrants, bins, mailboxes, bus stops... along the block's sidewalks */
  streetFurniture(blk) {
    const rng = this.rng;
    const { x0, x1, z0, z1 } = blk;
    const edge = (side, f, inset) => {
      if (side === 0) return { x: x0 + (x1 - x0) * f, z: z0 + inset, heading: Math.PI };
      if (side === 1) return { x: x0 + (x1 - x0) * f, z: z1 - inset, heading: 0 };
      if (side === 2) return { x: x0 + inset, z: z0 + (z1 - z0) * f, heading: -Math.PI / 2 };
      return { x: x1 - inset, z: z0 + (z1 - z0) * f, heading: Math.PI / 2 };
    };
    const add = (kind, side, f, inset = 1.25) => this.propSpots.push({ kind, ...edge(side, f, inset) });
    add('hydrant', Math.floor(rng() * 4), rng() < 0.5 ? 0.33 : 0.66);
    add('bin', 0, 0.06); add('bin', 1, 0.94);
    if (rng() < 0.5) add('mailbox', Math.floor(rng() * 4), 0.4);
    if (rng() < 0.4) add('newsbox', Math.floor(rng() * 4), 0.6);
    if (rng() < 0.25) add('bin', 2 + Math.floor(rng() * 2), 0.94);
    // bus stop with a shelter and a bench
    if (rng() < 0.3 && blk.type !== 'army') {
      const side = Math.floor(rng() * 4);
      const p = edge(side, 0.5, 1.6);
      this.busStop(p.x, p.z, side);
    }
    // hot dog carts in busy areas
    if ((blk.type === 'downtown' || blk.type === 'plaza' || blk.type === 'commercial') && rng() < 0.22) {
      const side = Math.floor(rng() * 4);
      const p = edge(side, 0.25, 1.4);
      this.foodCart(p.x, p.z, p.heading);
    }
  }

  busStop(x, z, side) {
    const B = this.B;
    const alongX = side < 2;
    const out = side === 0 || side === 2 ? -1 : 1; // towards the road
    const glass = C(0x8ab0c8), frame = C(0x3a4a5a);
    const L = 4.2, D = 1.4, H = 2.5;
    const ly = CURB_H;
    if (alongX) {
      B.deco.box(x - L / 2, x + L / 2, ly + H, ly + H + 0.12, z - D / 2, z + D / 2, frame);
      B.deco.box(x - L / 2, x + L / 2, ly, ly + H, z - out * D / 2 - 0.04, z - out * D / 2 + 0.04, glass, { faces: 'ns' });
      for (const s of [-1, 1]) B.deco.box(x + s * L / 2 - 0.06, x + s * L / 2 + 0.06, ly, ly + H, z - D / 2, z + D / 2, frame);
      this.bench(x, z - out * 0.25, true, B, ly);
      this.addBuildingCollider(x - L / 2, x + L / 2, z - out * D / 2 - 0.06, z - out * D / 2 + 0.06, ly + H);
    } else {
      B.deco.box(x - D / 2, x + D / 2, ly + H, ly + H + 0.12, z - L / 2, z + L / 2, frame);
      B.deco.box(x - out * D / 2 - 0.04, x - out * D / 2 + 0.04, ly, ly + H, z - L / 2, z + L / 2, glass, { faces: 'ew' });
      for (const s of [-1, 1]) B.deco.box(x - D / 2, x + D / 2, ly, ly + H, z + s * L / 2 - 0.06, z + s * L / 2 + 0.06, frame);
      this.bench(x - out * 0.25, z, false, B, ly);
      this.addBuildingCollider(x - out * D / 2 - 0.06, x - out * D / 2 + 0.06, z - L / 2, z + L / 2, ly + H);
    }
    // bus sign pole
    const sx = alongX ? x + L / 2 + 0.8 : x, sz = alongX ? z : z + L / 2 + 0.8;
    B.deco.box(sx - 0.04, sx + 0.04, ly, ly + 2.6, sz - 0.04, sz + 0.04, frame);
    B.deco.box(sx - 0.25, sx + 0.25, ly + 2.2, ly + 2.7, sz - 0.03, sz + 0.03, C(0x2a6ad0));
  }

  foodCart(x, z, heading) {
    const B = this.B;
    const ly = CURB_H;
    B.deco.box(x - 0.9, x + 0.9, ly + 0.35, ly + 1.15, z - 0.5, z + 0.5, C(0xd8d8d8));
    B.deco.box(x - 0.92, x + 0.92, ly + 1.15, ly + 1.2, z - 0.52, z + 0.52, C(0x888888));
    B.deco.geo(GEO.cyl, x - 0.6, ly + 0.25, z + 0.5, C(0x222222), { s: [0.25, 0.08, 0.25], rx: Math.PI / 2 });
    B.deco.geo(GEO.cyl, x + 0.6, ly + 0.25, z + 0.5, C(0x222222), { s: [0.25, 0.08, 0.25], rx: Math.PI / 2 });
    B.deco.box(x - 0.03, x + 0.03, ly + 1.2, ly + 2.4, z - 0.03, z + 0.03, C(0x777777));
    B.awning.geo(GEO.cone, x, ly + 2.55, z, C(0xe84a2a), { s: [1.4, 0.45, 1.4] });
    B.sign.wall('s', z + 0.52, x - 0.8, x + 0.8, ly + 0.55, ly + 0.95, [0.25, 1 - 7 / 16, 0.5, 1 - 6 / 16], WHITE);
    this.addCircleCollider(x, z, 0.8);
    this.foodStands.push({ x, z, vx: x, vz: z - 1.2 });
    this.shops.push({ type: 'food', x, z, r: 2.6 });
  }

  // ------------------------------------------------------------------ special blocks
  buildLandmark(blk, lot, B) {
    const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2;
    B.sidewalk.flat(lot.x0, lot.x1, lot.z0, lot.z1, CURB_H + 0.01, C(0xd8d0c4), 3);
    const tint = C(0xf0e2c0);
    const tiers = [[16, CURB_H, 45], [13.5, 45, 105], [11, 105, 150], [8, 150, 178]];
    const opts = (o) => ({ faces: 'nsew', uS: 24, vS: 28, uo: o, vo: 0 });
    tiers.forEach(([r, y0, y1], i) => {
      B.glass.box(cx - r, cx + r, y0, y1, cz - r, cz + r, tint, opts(i * 0.25));
      B.deco.box(cx - r - 0.3, cx + r + 0.3, y1, y1 + 0.6, cz - r - 0.3, cz + r + 0.3, C(0xc8b080));
      this.addBuildingCollider(cx - r, cx + r, cz - r, cz + r, y1 + 0.6);
    });
    // crown + spire
    for (let i = 0; i < 4; i++) B.deco.box(cx - 8 + i * 0.01, cx + 8, 178.6 + i * 3, 179.2 + i * 3, cz - 8, cz + 8, C(0xc8b080), { faces: 'nsew' });
    B.deco.box(cx - 0.6, cx + 0.6, 178, 212, cz - 0.6, cz + 0.6, C(0xb0b0b0));
    B.glow.box(cx - 0.5, cx + 0.5, 212, 213, cz - 0.5, cz + 0.5, C(0xff2020));
    B.glow.box(cx - 8.02, cx + 8.02, 186, 186.5, cz - 8.02, cz + 8.02, C(0xffe8a0), { faces: 'nsew' });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(16, 2.6), new THREE.MeshBasicMaterial({ map: TX.textDecal('OPUS TOWER', '#f5c86a', '#141414', 512, 96, 'bold 70px Rubik, Arial') }));
    sign.position.set(cx, 8, cz + 16.05);
    this.signs.push(sign);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      this.trees.push({ x: cx + Math.cos(a) * 23, z: cz + Math.sin(a) * 23, s: 0.9 });
    }
    this.landmark = { x: cx, z: cz };
  }

  buildGasStation(blk, lot, B) {
    B.sidewalk.flat(lot.x0, lot.x1, lot.z0, lot.z1, CURB_H + 0.01, C(0xb8b8b4), 3);
    const cx = (lot.x0 + lot.x1) / 2 - 4, cz = lot.z1 - 12;
    // canopy on pillars
    B.deco.box(cx - 11, cx + 11, CURB_H + 5, CURB_H + 5.8, cz - 6, cz + 6, C(0xf0f0f0));
    B.awning.box(cx - 11.05, cx + 11.05, CURB_H + 5.1, CURB_H + 5.6, cz - 6.05, cz + 6.05, C(0xd02828), { faces: 'nsew' });
    B.glow.box(cx - 10.8, cx + 10.8, CURB_H + 4.98, CURB_H + 5.0, cz - 5.8, cz + 5.8, C(0xfff4d8), { faces: 'b' });
    for (const [dx, dz] of [[-8, -3.5], [8, -3.5], [-8, 3.5], [8, 3.5]]) {
      B.deco.box(cx + dx - 0.25, cx + dx + 0.25, CURB_H, CURB_H + 5, cz + dz - 0.25, cz + dz + 0.25, C(0xd8d8d8));
      this.addBuildingCollider(cx + dx - 0.25, cx + dx + 0.25, cz + dz - 0.25, cz + dz + 0.25, CURB_H + 5);
    }
    this.pumpSpots = [];
    for (const dx of [-4, 4]) for (const dz of [-1.5, 1.5]) {
      B.deco.box(cx + dx - 0.9, cx + dx + 0.9, CURB_H, CURB_H + 0.2, cz + dz - 0.4, cz + dz + 0.4, C(0x888888));
      this.propSpots.push({ kind: 'pump', x: cx + dx, z: cz + dz, heading: 0 });
    }
    // shop
    const sx0 = lot.x1 - 16, sx1 = lot.x1 - 2, sz0 = lot.z0 + 4, sz1 = lot.z0 + 14;
    B.concrete.box(sx0, sx1, CURB_H, CURB_H + 4.5, sz0, sz1, C(0xf0ece4), { faces: 'nsew', uS: 32, vS: 28 });
    this.roofDetails(sx0, sx1, sz0, sz1, CURB_H + 4.5, B, false);
    this.addBuildingCollider(sx0, sx1, sz0, sz1, CURB_H + 4.5);
    this.storefronts('s', sz1, sx0, sx1, B, 10);
    // tall price sign
    B.deco.box(lot.x0 + 2, lot.x0 + 2.4, CURB_H, CURB_H + 8, lot.z1 - 2.4, lot.z1 - 2, C(0x666666));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), new THREE.MeshBasicMaterial({ map: TX.textDecal('GAS', '#ffffff', '#d02828', 256, 256, 'bold 120px Rubik, Arial'), side: THREE.DoubleSide }));
    sign.position.set(lot.x0 + 2.2, CURB_H + 9.4, lot.z1 - 2.2);
    this.signs.push(sign);
    this.trees.push({ x: lot.x1 - 3, z: lot.z1 - 3, s: 0.8 });
  }

  buildGunShop(blk, lot, B) {
    const mid = (lot.z0 + lot.z1) / 2;
    const pieces = [];
    this.subdivide({ x0: lot.x0, x1: lot.x1, z0: lot.z0, z1: mid - 1.5 }, 1, pieces, 2.4);
    for (const p of pieces) this.buildTower(p, 'commercial', B, { ...lot, z1: -1e9 });
    const x0 = lot.x0 + 3, x1 = lot.x0 + 25, z0 = mid + 2, z1 = lot.z1 - 0.5;
    B.brick.box(x0, x1, CURB_H, CURB_H + 5.5, z0, z1, C(0x9a8a7a), { faces: 'nsew', uS: 24, vS: 25.6 });
    this.roofDetails(x0, x1, z0, z1, CURB_H + 5.5, B, false);
    this.addBuildingCollider(x0, x1, z0, z1, CURB_H + 5.5);
    B.shop.wall('s', z1 + 0.03, x0 + 1, x1 - 1, CURB_H, CURB_H + 3.3, [0.75, 0.5, 1, 0.75], WHITE);
    B.awning.box(x0 + 0.5, x1 - 0.5, CURB_H + 3.4, CURB_H + 3.7, z1, z1 + 1.4, C(0x2a2a2a));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.2), new THREE.MeshBasicMaterial({ map: TX.textDecal('BULLET BARN', '#ffcc22', '#7a1010', 512, 80, 'bold 60px Rubik, Arial') }));
    sign.position.set((x0 + x1) / 2, CURB_H + 4.6, z1 + 0.06);
    this.signs.push(sign);
    this.shops.push({ type: 'gun', x: (x0 + x1) / 2, z: blk.z1 - 2, r: 2.4 });
    // parking with a couple of spaces
    B.sidewalk.flat(x1 + 1, lot.x1, mid + 1, lot.z1, CURB_H + 0.01, C(0x6a6a6a), 3);
    this.gunShop = { x: (x0 + x1) / 2, z: blk.z1 - 2 };
  }

  buildSprayShop(blk, lot, B) {
    const pieces = [];
    const mid = (lot.z0 + lot.z1) / 2;
    this.subdivide({ x0: lot.x0, x1: lot.x1, z0: lot.z0, z1: mid - 2 }, 1, pieces, 2.4);
    for (const p of pieces) this.buildTower(p, 'commercial', B, { ...lot, z1: -1e9 });
    // garage open to the south street
    const gx = (lot.x0 + lot.x1) / 2, w = 7, x0 = gx - w, x1 = gx + w, z0 = mid + 1, z1 = lot.z1 + SIDEWALK_W - 0.5, H = 5.5;
    const wall = C(0x9aa0a8);
    B.concrete.box(x0 - 0.4, x0, CURB_H, H, z0, z1, wall, { faces: 'nsewt', uS: 32, vS: 28 });
    B.concrete.box(x1, x1 + 0.4, CURB_H, H, z0, z1, wall, { faces: 'nsewt', uS: 32, vS: 28 });
    B.concrete.box(x0 - 0.4, x1 + 0.4, CURB_H, H, z0 - 0.4, z0, wall, { faces: 'nsewt', uS: 32, vS: 28 });
    B.roof.box(x0 - 0.4, x1 + 0.4, H, H + 0.4, z0 - 0.4, z1, C(0x6a6a70), { faces: 'nsewtb' });
    B.deco.box(x0, x1, CURB_H + 0.005, CURB_H + 0.02, z0, z1, C(0x2a2a30), { faces: 't' });
    B.glow.box(x0 + 1, x1 - 1, H - 0.05, H - 0.02, z0 + 2, z0 + 4, C(0xfff4e0), { faces: 'b' });
    this.addBuildingCollider(x0 - 0.4, x0, z0, z1, H);
    this.addBuildingCollider(x1, x1 + 0.4, z0, z1, H);
    this.addBuildingCollider(x0 - 0.4, x1 + 0.4, z0 - 0.4, z0, H);
    // stripes on the floor
    for (let i = 0; i < 6; i++) B.glow.box(x0 + 0.5, x0 + 1.2, CURB_H + 0.03, CURB_H + 0.04, z0 + 1 + i * 2.6, z0 + 2.2 + i * 2.6, C(0xd8b020), { faces: 't' });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(12, 1.8), new THREE.MeshBasicMaterial({ map: TX.textDecal('RESPRAY  $500', '#ffffff', '#6a2a9a', 512, 80, 'bold 56px Rubik, Arial') }));
    sign.position.set(gx, H - 0.6, z1 + 0.05);
    this.signs.push(sign);
    this.shops.push({ type: 'spray', x: gx, z: (z0 + z1) / 2 + 1, r: 3.8 });
    this.sprayShop = { x: gx, z: z1 };
  }

  buildArmyBase(blk, lot, B) {
    B.sidewalk.flat(lot.x0, lot.x1, lot.z0, lot.z1, CURB_H + 0.01, C(0xb8a888), 3);
    const fence = C(0x5a5e50), H = 3;
    const gx = (lot.x0 + lot.x1) / 2, gate = 7;
    const seg = (x0, x1, z0, z1) => { B.deco.box(x0, x1, CURB_H, H, z0, z1, fence); this.addBuildingCollider(x0, x1, z0, z1, H); };
    seg(lot.x0, gx - gate, lot.z0, lot.z0 + 0.25);
    seg(gx + gate, lot.x1, lot.z0, lot.z0 + 0.25);
    seg(lot.x0, lot.x1, lot.z1 - 0.25, lot.z1);
    seg(lot.x0, lot.x0 + 0.25, lot.z0, lot.z1);
    seg(lot.x1 - 0.25, lot.x1, lot.z0, lot.z1);
    // barbed wire
    B.deco.box(lot.x0, lot.x1, H, H + 0.25, lot.z1 - 0.2, lot.z1 - 0.05, C(0x2a2a2a), { faces: 'nst' });
    // barracks
    for (const [x0, z0] of [[lot.x0 + 3, lot.z0 + 22], [lot.x0 + 3, lot.z0 + 38]]) {
      B.metal.box(x0, x0 + 20, CURB_H, CURB_H + 5, z0, z0 + 10, C(0x9aa88a), { faces: 'nsew', uS: 32, vS: 28 });
      this.roofDetails(x0, x0 + 20, z0, z0 + 10, CURB_H + 5, B, false);
      this.addBuildingCollider(x0, x0 + 20, z0, z0 + 10, CURB_H + 5);
    }
    // watch tower
    const tx = lot.x1 - 5, tz = lot.z0 + 5;
    for (const [dx, dz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) B.deco.box(tx + dx - 0.12, tx + dx + 0.12, CURB_H, 8, tz + dz - 0.12, tz + dz + 0.12, C(0x5a4a34));
    B.deco.box(tx - 1.7, tx + 1.7, 8, 10.4, tz - 1.7, tz + 1.7, C(0x6a6a50));
    B.deco.box(tx - 2, tx + 2, 10.4, 10.7, tz - 2, tz + 2, C(0x4a4a3a));
    this.addBuildingCollider(tx - 1.4, tx + 1.4, tz - 1.4, tz + 1.4, 10.7);
    // sandbags at the gate
    for (const s of [-1, 1]) B.deco.box(gx + s * (gate + 0.2) - 1.5, gx + s * (gate + 0.2) + 1.5, CURB_H, CURB_H + 1, lot.z0 + 1, lot.z0 + 2.2, C(0x9a8a62));
    // flag
    B.deco.box(gx + 12, gx + 12.15, CURB_H, 12, lot.z0 + 12, lot.z0 + 12.15, C(0xaaaaaa));
    B.awning.box(gx + 12.15, gx + 15, 10, 11.8, lot.z0 + 12.05, lot.z0 + 12.1, C(0x2a5a2a));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.6), new THREE.MeshBasicMaterial({ map: TX.textDecal('ARMY DEPOT — KEEP OUT', '#ffffff', '#2a3a1a', 512, 80, 'bold 40px Rubik, Arial'), side: THREE.DoubleSide }));
    sign.position.set(gx + gate + 5, 4.2, lot.z0 - 0.1);
    this.signs.push(sign);
    this.armyDepot = { x: gx + 6, z: lot.z1 - 12, heading: Math.PI };
  }

  // ------------------------------------------------------------------ beach, pier, docks
  buildBeach(B) {
    const rng = this.rng;
    const sand = C(0xffffff);
    // boardwalk along the south beach
    B.deco.box(-E, E, -0.05, 0.12, E + 4, E + 9, C(0x9a7a56));
    for (let x = -E + 6; x < E; x += 14) this.palms.push({ x: x + rng() * 3, z: E + 12 + rng() * 3, s: 0.9 + rng() * 0.4, r: rng() * 6.28 });
    for (let z = -E + 10; z < 140; z += 16) this.palms.push({ x: E + 12 + rng() * 3, z, s: 0.9 + rng() * 0.4, r: rng() * 6.28 });
    for (let z = -E + 10; z < E; z += 16) this.palms.push({ x: -E - 12 - rng() * 3, z, s: 0.9 + rng() * 0.4, r: rng() * 6.28 });
    // umbrellas + towels
    const cols = [0xe84a2a, 0x2a8ae8, 0xf2c21a, 0x2ab86a, 0xe82a8a, 0xffffff];
    for (let i = 0; i < 26; i++) {
      const x = -E + 20 + rng() * (2 * E - 40), z = E + 22 + rng() * 26;
      if (x > PIER.x0 - 4 && x < PIER.x1 + 4) continue;
      const c = C(cols[Math.floor(rng() * cols.length)]);
      B.deco.box(x - 0.03, x + 0.03, -0.03, 2.3, z - 0.03, z + 0.03, C(0xdddddd));
      B.awning.geo(GEO.cone, x, 2.45, z, c, { s: [1.5, 0.5, 1.5] });
      B.deco.box(x - 0.9 + 1.2, x + 0.9 + 1.2, -0.02, 0.0, z - 0.45, z + 0.45, C(cols[Math.floor(rng() * cols.length)]), { faces: 't' });
    }
    // lifeguard tower
    const lx = -120, lz = E + 30;
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.deco.box(lx + dx - 0.08, lx + dx + 0.08, 0, 2.5, lz + dz - 0.08, lz + dz + 0.08, C(0xeeeeee));
    B.deco.box(lx - 1.4, lx + 1.4, 2.5, 4.4, lz - 1.4, lz + 1.4, C(0xd84a2a));
    B.deco.box(lx - 1.6, lx + 1.6, 4.4, 4.6, lz - 1.6, lz + 1.6, C(0xeeeeee));
    this.addBuildingCollider(lx - 1.2, lx + 1.2, lz - 1.2, lz + 1.2, 4.6);

    // pier on stilts with railings
    const p = PIER, dy = 0.6;
    B.deco.box(p.x0, p.x1, -0.6, dy, p.z0 + 8, p.z1, C(0x8a6a4a), { faces: 'nsewt', topScale: 2 });
    for (let z = p.z0 + 10; z < p.z1; z += 6) for (const x of [p.x0 + 0.4, p.x1 - 0.4]) B.deco.box(x - 0.2, x + 0.2, -3, dy, z - 0.2, z + 0.2, C(0x5a4030));
    for (const x of [p.x0, p.x1 - 0.15]) {
      B.deco.box(x, x + 0.15, dy, dy + 1.1, p.z0 + 8, p.z1, C(0xe8e8e8), { faces: 'nsewt' });
      this.addBuildingCollider(x, x + 0.15, p.z0 + 8, p.z1, dy + 1.1);
    }
    B.deco.box(p.x0, p.x1, dy, dy + 1.1, p.z1 - 0.15, p.z1, C(0xe8e8e8));
    this.addBuildingCollider(p.x0, p.x1, p.z1 - 0.15, p.z1, dy + 1.1);
    // the ramp from the sand
    B.deco.quad([p.x0, 0, p.z0 + 0], [p.x1, 0, p.z0 + 0], [p.x1, dy, p.z0 + 8], [p.x0, dy, p.z0 + 8], [0, 0.99, -0.07], [0, 0, 1, 0, 1, 1, 0, 1], C(0x8a6a4a));
    this.buildFerrisWheel((p.x0 + p.x1) / 2, p.z1 - 18, B, dy);

    // docks: concrete quay + container cranes
    B.sidewalk.flat(E, E + 58, 140, E + 40, 0.0, C(0xa8a8a4), 4);
    for (const z of [190, 250, 310]) this.crane(E + 40, z, B);
  }

  crane(x, z, B) {
    const col = C(0xd86a20), dark = C(0x3a3a3a);
    const legs = [[-8, -6], [8, -6], [-8, 6], [8, 6]];
    for (const [dx, dz] of legs) {
      B.deco.box(x + dx - 0.6, x + dx + 0.6, 0, 30, z + dz - 0.6, z + dz + 0.6, col);
      this.addBuildingCollider(x + dx - 0.6, x + dx + 0.6, z + dz - 0.6, z + dz + 0.6, 30);
    }
    B.deco.box(x - 9, x + 9, 28, 30.5, z - 7, z + 7, col);
    B.deco.box(x - 22, x + 60, 31, 33.5, z - 1.6, z + 1.6, col);
    B.deco.box(x - 3, x + 3, 33.5, 38, z - 3, z + 3, col);
    B.deco.box(x - 0.4, x + 0.4, 38, 46, z - 0.4, z + 0.4, col);
    B.deco.box(x + 20, x + 23, 24, 31, z - 1.4, z + 1.4, dark);
    B.deco.box(x + 21.4, x + 21.6, 14, 24, z - 0.1, z + 0.1, dark);
    B.deco.box(x - 3, x + 3, 0.6, 0.9, z - 6, z + 6, dark);
  }

  buildFerrisWheel(x, z, B, base) {
    const R = 17, hub = base + R + 4;
    const steel = C(0xe8e8f0);
    // A-frames in front of and behind the wheel
    for (const sz of [-1, 1]) for (const dx of [-1, 1]) {
      B.deco.geo(GEO.box, x + dx * 4.6, base + (hub - base) / 2, z + sz * 2.4, steel, { s: [0.5, hub - base + 1.5, 0.5], rz: dx * 0.36 });
    }
    B.deco.box(x - 0.4, x + 0.4, hub - 0.4, hub + 0.4, z - 2.8, z + 2.8, steel);
    this.addBuildingCollider(x - 9, x + 9, z - 3, z + 3, 4);
    const wheel = new THREE.Group();
    wheel.position.set(x, hub, z);
    const metal = new THREE.MeshLambertMaterial({ color: 0xf0f0f4 });
    for (const dz of [-0.9, 0.9]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.25, 6, 48), metal);
      rim.position.z = dz;
      wheel.add(rim);
    }
    const sb = new GeoBuilder();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      for (const sz of [-0.9, 0.9]) sb.geo(GEO.box, Math.cos(a) * R / 2, Math.sin(a) * R / 2, sz, steel, { s: [R, 0.12, 0.12], rz: a });
    }
    wheel.add(new THREE.Mesh(sb.build(), new THREE.MeshLambertMaterial({ vertexColors: true })));
    this.wheelLights = new THREE.MeshBasicMaterial({ color: 0xff40a0 });
    for (const dz of [-1.0, 1.0]) {
      const l = new THREE.Mesh(new THREE.TorusGeometry(R + 0.35, 0.12, 4, 64), this.wheelLights);
      l.position.z = dz;
      wheel.add(l);
    }
    const gondolas = [];
    const gcols = [0xe84a2a, 0x2a8ae8, 0xf2c21a, 0x2ab86a, 0xe82a8a, 0x8a4ae8];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const gnd = new THREE.Group();
      gnd.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.4, 1.5).translate(0, -1.2, 0), new THREE.MeshLambertMaterial({ color: gcols[i % gcols.length] }));
      const roof = new THREE.Mesh(new THREE.ConeGeometry(1.2, 0.5, 4).rotateY(Math.PI / 4).translate(0, -0.25, 0), metal);
      gnd.add(cab, roof);
      wheel.add(gnd);
      gondolas.push(gnd);
    }
    this.scene.add(wheel);
    this.wheel = { group: wheel, gondolas };
    this.dynamic.push((dt, t, night) => {
      wheel.rotation.z += dt * 0.06;
      for (const g of gondolas) g.rotation.z = -wheel.rotation.z;
      this.wheelLights.color.setHSL((t * 0.05) % 1, 1, 0.25 + night * 0.35);
    });
  }

  buildPalms() {
    const n = this.palms.length;
    if (!n) return;
    const tb = new GeoBuilder(), lb = new GeoBuilder();
    // gently curved trunk out of tapering segments
    for (let i = 0; i < 6; i++) {
      tb.geo(GEO.cyl, i * i * 0.04, 0.6 + i * 1.2, 0, C(0x8a6a4a), { s: [0.22 - i * 0.015, 1.25, 0.22 - i * 0.015], rz: -i * 0.04 });
    }
    const top = [1.0, 7.4, 0];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      lb.geo(GEO.box, top[0] + Math.cos(a) * 1.4, top[1] - 0.45, top[2] + Math.sin(a) * 1.4, C(0x3a8a3a), { s: [3.2, 0.06, 0.55], ry: -a, rz: -0.32 });
    }
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.3;
      lb.geo(GEO.box, top[0] + Math.cos(a) * 1.7, top[1] - 0.95, top[2] + Math.sin(a) * 1.7, C(0x2e7a30), { s: [2.4, 0.05, 0.45], ry: -a, rz: -0.7 });
    }
    const trunk = new THREE.InstancedMesh(tb.build(), new THREE.MeshLambertMaterial({ vertexColors: true }), n);
    const leaves = new THREE.InstancedMesh(lb.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    this.palms.forEach((p, i) => {
      q.setFromAxisAngle(up, p.r);
      m.compose(new THREE.Vector3(p.x, 0, p.z), q, new THREE.Vector3(p.s, p.s, p.s));
      trunk.setMatrixAt(i, m); leaves.setMatrixAt(i, m);
      this.addCircleCollider(p.x, p.z, 0.3);
    });
    trunk.castShadow = leaves.castShadow = true;
    this.scene.add(trunk, leaves);
  }

  update(dt, t, night) {
    for (const f of this.dynamic) f(dt, t, night);
  }

  roofDetails(x0, x1, z0, z1, h, B, tall) {
    const rng = this.rng;
    // parapet
    const pc = C(0x8c8c88);
    B.roof.box(x0, x1, h, h + 0.05, z0, z1, C(0x7a7a76), { faces: 't' });
    B.props.box(x0, x1, h, h + 0.8, z0, z0 + 0.3, pc, { faces: 'nsewt' });
    B.props.box(x0, x1, h, h + 0.8, z1 - 0.3, z1, pc, { faces: 'nsewt' });
    B.props.box(x0, x0 + 0.3, h, h + 0.8, z0, z1, pc, { faces: 'ewt' });
    B.props.box(x1 - 0.3, x1, h, h + 0.8, z0, z1, pc, { faces: 'ewt' });
    // AC units / sheds
    const n = 1 + Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      const w = 1.5 + rng() * 3, d = 1.5 + rng() * 3;
      const cx = x0 + 1 + rng() * Math.max(0.1, x1 - x0 - 2 - w), cz = z0 + 1 + rng() * Math.max(0.1, z1 - z0 - 2 - d);
      B.props.box(cx, cx + w, h, h + 1 + rng() * 2, cz, cz + d, C(0xb0b0aa));
    }
    if (tall && rng() < 0.5) {
      const ax = (x0 + x1) / 2, az = (z0 + z1) / 2;
      B.props.box(ax - 0.15, ax + 0.15, h, h + 6 + rng() * 8, az - 0.15, az + 0.15, C(0x555555));
    }
  }

  buildHouse(p, B) {
    const rng = this.rng;
    const inset = 1.5 + rng() * 1.5;
    let x0 = p.x0 + inset, x1 = p.x1 - inset, z0 = p.z0 + inset, z1 = p.z1 - inset;
    if (x1 - x0 < 5 || z1 - z0 < 5) return;
    // keep houses reasonably sized
    if (x1 - x0 > 14) { const c = (x0 + x1) / 2; x0 = c - 7; x1 = c + 7; }
    if (z1 - z0 > 14) { const c = (z0 + z1) / 2; z0 = c - 7; z1 = c + 7; }
    const floors = rng() < 0.6 ? 1 : 2;
    const h = CURB_H + floors * 3.2;
    const style = rng() < 0.55 ? 'brick' : 'concrete';
    const tints = style === 'brick' ? [0xffffff, 0xf0d0c0, 0xd8b8a8] : [0xfff4e0, 0xe0f0ff, 0xf6e0e8, 0xe0f4e0, 0xfff8c8];
    const tint = C(tints[Math.floor(rng() * tints.length)]);
    B[style].box(x0, x1, CURB_H, h, z0, z1, tint, { faces: 'nsew', uS: 3 * 8, vS: 3.2 * 8, uo: Math.floor(rng() * 8) / 8, vo: Math.floor(rng() * 8) / 8 });
    this.addBuildingCollider(x0, x1, z0, z1, h + 2);

    // gable roof
    const rc = C([0x8b3a2b, 0x5a4236, 0x46505c, 0x7a5030][Math.floor(rng() * 4)]);
    const o = 0.35;
    const w = x1 - x0, d = z1 - z0;
    const gc = tint.clone().multiplyScalar(0.9);
    if (w >= d) {
      const zm = (z0 + z1) / 2, rh = h + d * 0.38;
      const ny = (zm - z0), nz = (rh - h), L = Math.hypot(ny, nz);
      B.roof.quad([x1 + o, h, z0 - o], [x0 - o, h, z0 - o], [x0 - o, rh, zm], [x1 + o, rh, zm], [0, ny / L, -nz / L], [0, 0, 2, 0, 2, 1, 0, 1], rc);
      B.roof.quad([x0 - o, h, z1 + o], [x1 + o, h, z1 + o], [x1 + o, rh, zm], [x0 - o, rh, zm], [0, ny / L, nz / L], [0, 0, 2, 0, 2, 1, 0, 1], rc);
      B.props.quad([x1, h, z1], [x1, h, z0], [x1, rh, zm], [x1, rh, zm], [1, 0, 0], [0, 0, 1, 0, 0.5, 1, 0.5, 1], gc);
      B.props.quad([x0, h, z0], [x0, h, z1], [x0, rh, zm], [x0, rh, zm], [-1, 0, 0], [0, 0, 1, 0, 0.5, 1, 0.5, 1], gc);
    } else {
      const xm = (x0 + x1) / 2, rh = h + w * 0.38;
      const ny = (xm - x0), nx = (rh - h), L = Math.hypot(ny, nx);
      B.roof.quad([x0 - o, h, z0 - o], [x0 - o, h, z1 + o], [xm, rh, z1 + o], [xm, rh, z0 - o], [-nx / L, ny / L, 0], [0, 0, 2, 0, 2, 1, 0, 1], rc);
      B.roof.quad([x1 + o, h, z1 + o], [x1 + o, h, z0 - o], [xm, rh, z0 - o], [xm, rh, z1 + o], [nx / L, ny / L, 0], [0, 0, 2, 0, 2, 1, 0, 1], rc);
      B.props.quad([x0, h, z1], [x1, h, z1], [xm, rh, z1], [xm, rh, z1], [0, 0, 1], [0, 0, 1, 0, 0.5, 1, 0.5, 1], gc);
      B.props.quad([x1, h, z0], [x0, h, z0], [xm, rh, z0], [xm, rh, z0], [0, 0, -1], [0, 0, 1, 0, 0.5, 1, 0.5, 1], gc);
    }
    // front door
    B.props.box((x0 + x1) / 2 - 0.6, (x0 + x1) / 2 + 0.6, CURB_H, CURB_H + 2.2, z1, z1 + 0.08, C(0x4a3020), { faces: 'sewt' });
    // a tree in the yard
    if (rng() < 0.7) {
      const tx = rng() < 0.5 ? p.x0 + 1.2 : p.x1 - 1.2, tz = p.z0 + 1.2 + rng() * (p.z1 - p.z0 - 2.4);
      this.trees.push({ x: tx, z: tz, s: 0.7 + rng() * 0.5 });
    }
  }

  buildContainers(lot, pieces, B) {
    const rng = this.rng;
    const colors = [0xb83a2e, 0x2e6bb8, 0x2e9a5a, 0xd08a1e, 0x7a7a7a, 0x8a3ab8];
    for (let i = 0; i < 4; i++) {
      const horiz = rng() < 0.5;
      const w = horiz ? 6 : 2.4, d = horiz ? 2.4 : 6;
      const x = lot.x0 + rng() * (lot.x1 - lot.x0 - w), z = lot.z0 + rng() * (lot.z1 - lot.z0 - d);
      // skip if overlapping a building
      let ok = true;
      for (const p of pieces) if (x < p.x1 && x + w > p.x0 && z < p.z1 && z + d > p.z0) ok = false;
      if (!ok) continue;
      const stack = rng() < 0.4 ? 2 : 1;
      for (let s = 0; s < stack; s++) {
        B.props.box(x, x + w, CURB_H + s * 2.6, CURB_H + (s + 1) * 2.6, z, z + d, C(colors[Math.floor(rng() * colors.length)]), { faces: 'nsewt', uS: 0.5, vS: 2.6 });
      }
      this.addBuildingCollider(x, x + w, z, z + d, CURB_H + stack * 2.6);
    }
  }

  buildPark(blk, lot, B, ly) {
    const rng = this.rng;
    B.grass.flat(lot.x0, lot.x1, lot.z0, lot.z1, ly, WHITE, 6);
    // footpaths
    const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2;
    B.sidewalk.flat(cx - 1.5, cx + 1.5, lot.z0, lot.z1, ly + 0.01, C(0xd8ccb0), 4);
    B.sidewalk.flat(lot.x0, lot.x1, cz - 1.5, cz + 1.5, ly + 0.01, C(0xd8ccb0), 4);
    // pond
    if (rng() < 0.5) {
      const px = cx + (rng() < 0.5 ? -1 : 1) * 14, pz = cz + (rng() < 0.5 ? -1 : 1) * 14;
      B.props.box(px - 6, px + 6, ly - 0.02, ly + 0.03, pz - 5, pz + 5, C(0x3a6f9a), { faces: 't' });
    }
    // trees
    const n = 14 + Math.floor(rng() * 10);
    for (let i = 0; i < n; i++) {
      const x = lot.x0 + 2 + rng() * (lot.x1 - lot.x0 - 4), z = lot.z0 + 2 + rng() * (lot.z1 - lot.z0 - 4);
      if (Math.abs(x - cx) < 3 || Math.abs(z - cz) < 3) continue;
      this.trees.push({ x, z, s: 0.8 + rng() * 0.7 });
    }
    // benches
    for (let i = 0; i < 4; i++) {
      const bx = cx + (i < 2 ? (i ? 4 : -4) : 2.5), bz = cz + (i < 2 ? 2.5 : (i === 2 ? 4 : -4));
      this.bench(bx, bz, i < 2, B, ly);
    }
    this.pickupSpots.push({ x: cx + 0.01, z: cz + 0.01 });
  }

  buildPlaza(blk, lot, B, ly) {
    const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2;
    B.sidewalk.flat(lot.x0, lot.x1, lot.z0, lot.z1, ly, C(0xe8dcc6), 3);
    // fountain
    B.props.box(cx - 6, cx + 6, CURB_H, CURB_H + 0.7, cz - 6, cz + 6, C(0xcfc7b8), { uS: 2, vS: 2 });
    B.props.box(cx - 5.4, cx + 5.4, CURB_H + 0.6, CURB_H + 0.72, cz - 5.4, cz + 5.4, C(0x4a8ab8), { faces: 't' });
    B.props.box(cx - 0.8, cx + 0.8, CURB_H, CURB_H + 3.2, cz - 0.8, cz + 0.8, C(0xcfc7b8), { uS: 2, vS: 2 });
    this.addBuildingCollider(cx - 6, cx + 6, cz - 6, cz + 6, CURB_H + 0.7);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      this.trees.push({ x: cx + Math.cos(a) * 18, z: cz + Math.sin(a) * 18, s: 1 });
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      this.bench(cx + Math.cos(a) * 10, cz + Math.sin(a) * 10, i % 2 === 0, B, ly);
    }
    this.pickupSpots.push({ x: cx + 9, z: cz });
  }

  bench(x, z, alongX, B, ly) {
    const w = alongX ? 2 : 0.6, d = alongX ? 0.6 : 2;
    const facing = this.rng() < 0.5 ? 1 : -1;
    for (const o of [-0.5, 0.5]) {
      this.seats.push(alongX
        ? { x: x + o, z: z - facing * 0.12, heading: facing > 0 ? 0 : Math.PI, taken: null }
        : { x: x - facing * 0.12, z: z + o, heading: facing > 0 ? Math.PI / 2 : -Math.PI / 2, taken: null });
    }
    B.props.box(alongX ? x - w / 2 : x - facing * 0.32 - 0.05, alongX ? x + w / 2 : x - facing * 0.32 + 0.05, ly + 0.5, ly + 1.0, alongX ? z - facing * 0.32 - 0.05 : z - d / 2, alongX ? z - facing * 0.32 + 0.05 : z + d / 2, C(0x8a5a30));
    B.props.box(x - w / 2, x + w / 2, ly + 0.4, ly + 0.5, z - d / 2, z + d / 2, C(0x8a5a30));
    B.props.box(x - w / 2 + 0.1, x + w / 2 - 0.1, ly, ly + 0.4, z - d / 2 + 0.1, z + d / 2 - 0.1, C(0x333333), { faces: 'nsew' });
  }

  buildSpecial(blk, lot, B, kind) {
    const isH = kind === 'hospital';
    const x0 = lot.x0 + 6, x1 = lot.x1 - 6, z0 = lot.z0 + 4, z1 = lot.z1 - 10;
    const h = (isH ? 21 : 14) + CURB_H;
    const tint = C(isH ? 0xf4f4f4 : 0xa8b8d0);
    B[isH ? 'office' : 'concrete'].box(x0, x1, CURB_H, h, z0, z1, tint, { faces: 'nsew', uS: 32, vS: 28 });
    this.roofDetails(x0, x1, z0, z1, h, B, false);
    this.addBuildingCollider(x0, x1, z0, z1, h);
    // forecourt
    B.sidewalk.flat(lot.x0, lot.x1, z1, lot.z1, CURB_H + 0.01, C(isH ? 0xe8e8e8 : 0xc8ccd8), 3);
    // canopy over entrance
    const cx = (x0 + x1) / 2;
    B.props.box(cx - 5, cx + 5, CURB_H + 3.6, CURB_H + 4, z1, z1 + 4, C(isH ? 0xc83030 : 0x2a4a9a));
    B.props.box(cx - 4.9, cx - 4.6, CURB_H, CURB_H + 3.6, z1 + 3.5, z1 + 3.8, C(0x888888));
    B.props.box(cx + 4.6, cx + 4.9, CURB_H, CURB_H + 3.6, z1 + 3.5, z1 + 3.8, C(0x888888));

    const tex = isH
      ? TX.textDecal('+ HOSPITAL', '#d01e1e', '#ffffff', 512, 96, 'bold 70px Rubik, Arial')
      : TX.textDecal('POLICE', '#ffffff', '#1d3f9e', 512, 96, 'bold 76px Rubik, Arial');
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.6), new THREE.MeshBasicMaterial({ map: tex }));
    sign.position.set(cx, h - 3, z1 + 0.06);
    this.signs.push(sign);

    const spot = { x: cx, z: lot.z1 + 2, heading: 0 };
    if (isH) this.hospital = spot; else this.policeStation = spot;
  }

  buildRoads(B) {
    const hw = ROAD_W / 2;
    const grey = WHITE;
    for (let j = 0; j <= GRID; j++) {
      for (let i = 0; i <= GRID; i++) {
        const x = ROADS[i], z = ROADS[j];
        // intersection
        B.inter.flat(x - hw, x + hw, z - hw, z + hw, 0.0, grey, 16);
        // segment to the east (road along x at z)
        if (i < GRID) {
          const a = x + hw, b = ROADS[i + 1] - hw, L = (b - a) / 16;
          B.road.quad([a, 0, z + hw], [b, 0, z + hw], [b, 0, z - hw], [a, 0, z - hw], [0, 1, 0], [0, 0, 0, L, 1, L, 1, 0], grey);
          this.crosswalk(B, a, a + 3.2, z - hw, z + hw, true);
          this.crosswalk(B, b - 3.2, b, z - hw, z + hw, true);
        }
        // segment to the south (road along z at x)
        if (j < GRID) {
          const a = z + hw, b = ROADS[j + 1] - hw, L = (b - a) / 16;
          B.road.quad([x - hw, 0, b], [x + hw, 0, b], [x + hw, 0, a], [x - hw, 0, a], [0, 1, 0], [0, 0, 1, 0, 1, L, 0, L], grey);
          this.crosswalk(B, x - hw, x + hw, a, a + 3.2, false);
          this.crosswalk(B, x - hw, x + hw, b - 3.2, b, false);
        }
      }
    }
  }

  crosswalk(B, x0, x1, z0, z1, alongX) {
    const y = 0.012;
    // stripes run along the road direction and repeat across it
    if (alongX) B.cross.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], [0, 0, 0, 1, 2, 1, 2, 0], WHITE);
    else B.cross.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], [0, 0, 2, 0, 2, 1, 0, 1], WHITE);
  }

  buildSurroundings() {
    const E = HALF + ROAD_W / 2;
    // beach ring
    const sand = new THREE.MeshLambertMaterial({ map: TX.sandTexture() });
    sand.map.repeat.set(60, 60);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(2 * E + 120, 2 * E + 120), sand);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.03;
    ground.receiveShadow = true;
    this.scene.add(ground);
    // ocean
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(6000, 6000),
      new THREE.MeshPhongMaterial({ color: 0x1f5f86, shininess: 90, specular: 0x88aacc, transparent: true, opacity: 0.92 })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.5;
    this.scene.add(water);
    this.water = water;
    // a low sea wall so the beach edge reads clearly
    const wallMat = new THREE.MeshLambertMaterial({ color: 0x9a9488 });
    const L = 2 * E + 120;
    for (let s = 0; s < 4; s++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(s < 2 ? L : 1.2, 1.2, s < 2 ? 1.2 : L), wallMat);
      const off = E + 60;
      m.position.set(s === 2 ? -off : s === 3 ? off : 0, -0.2, s === 0 ? -off : s === 1 ? off : 0);
      this.scene.add(m);
    }
  }

  buildLamps() {
    const n = this.lampPositions.length;
    const poleGeo = new THREE.CylinderGeometry(0.07, 0.1, 6, 6).translate(0, 3, 0);
    const armGeo = new THREE.BoxGeometry(0.08, 0.08, 1.7).translate(0, 6, 0.8);
    const headGeo = new THREE.BoxGeometry(0.35, 0.14, 0.7).translate(0, 5.93, 1.55);
    const metal = new THREE.MeshLambertMaterial({ color: 0x3a3f44 });
    this.lampHeadMat = new THREE.MeshLambertMaterial({ color: 0xbbbbbb, emissive: 0xffd590, emissiveIntensity: 0 });
    const poles = new THREE.InstancedMesh(poleGeo, metal, n);
    const arms = new THREE.InstancedMesh(armGeo, metal, n);
    const heads = new THREE.InstancedMesh(headGeo, this.lampHeadMat, n);
    // glow pools on the road under each lamp
    const poolTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d');
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,220,150,0.9)'); gr.addColorStop(1, 'rgba(255,220,150,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(c);
    })();
    this.poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), this.poolMat, n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    this.lampPositions.forEach((l, i) => {
      q.setFromAxisAngle(up, Math.atan2(l.dx, l.dz));
      p.set(l.x, CURB_H, l.z);
      m.compose(p, q, s);
      poles.setMatrixAt(i, m); arms.setMatrixAt(i, m); heads.setMatrixAt(i, m);
      p.set(l.x + l.dx * 1.6, 0.03, l.z + l.dz * 1.6);
      m.compose(p, new THREE.Quaternion(), s);
      pools.setMatrixAt(i, m);
      this.addCircleCollider(l.x, l.z, 0.15, true);
    });
    poles.castShadow = true;
    for (const im of [poles, arms, heads, pools]) { im.instanceMatrix.needsUpdate = true; this.scene.add(im); }
    pools.renderOrder = 1;
  }

  buildTrees() {
    const n = this.trees.length;
    const trunkGeo = new THREE.CylinderGeometry(0.15, 0.22, 2.4, 6).translate(0, 1.2, 0);
    const leafGeo = new THREE.IcosahedronGeometry(1.7, 0).translate(0, 3.6, 0);
    const trunk = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x5a3d26 }), n);
    const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0);
    this.trees.forEach((t, i) => {
      q.setFromAxisAngle(up, this.rng() * 6.28);
      s.set(t.s, t.s * (0.85 + this.rng() * 0.4), t.s);
      p.set(t.x, CURB_H, t.z);
      m.compose(p, q, s);
      trunk.setMatrixAt(i, m);
      leaves.setMatrixAt(i, m);
      col.setHSL(0.24 + this.rng() * 0.1, 0.45 + this.rng() * 0.2, 0.25 + this.rng() * 0.12);
      leaves.setColorAt(i, col);
      this.addCircleCollider(t.x, t.z, 0.3 * t.s);
    });
    trunk.castShadow = leaves.castShadow = true;
    leaves.receiveShadow = true;
    this.scene.add(trunk, leaves);
  }

  // ------------------------------------------------------------------ night lighting
  setNight(f) {
    for (const m of this.nightMaterials) m.emissiveIntensity = f * 0.95;
    const M = this.materials;
    M.shop.emissiveIntensity = f * 0.9;
    M.sign.emissiveIntensity = 0.15 + f * 1.5;
    M.bill.emissiveIntensity = 0.05 + f * 0.85;
  }

  // ------------------------------------------------------------------ collision queries
  forEachBuildingNear(x, z, r, fn) {
    const i0 = Math.floor((x - r - HASH_MIN) / HASH_CELL), i1 = Math.floor((x + r - HASH_MIN) / HASH_CELL);
    const j0 = Math.floor((z - r - HASH_MIN) / HASH_CELL), j1 = Math.floor((z + r - HASH_MIN) / HASH_CELL);
    const sid = ++this.stampId;
    for (let j = Math.max(0, j0); j <= Math.min(HASH_N - 1, j1); j++) {
      for (let i = Math.max(0, i0); i <= Math.min(HASH_N - 1, i1); i++) {
        const list = this.hash[j * HASH_N + i];
        for (let k = 0; k < list.length; k++) {
          const id = list[k];
          if (this.stamp[id] === sid) continue;
          this.stamp[id] = sid;
          fn(this.buildings[id]);
        }
      }
    }
  }

  /**
   * Push a circle out of buildings / static circles / world bounds.
   * Returns null or {nx, nz, depth} of the deepest contact. `y` lets objects pass over low colliders.
   * circles: 0 = ignore trees/lamps, 1 = all, 2 = trees only (vehicles plough through lamp posts)
   */
  resolveCircle(pos, r, y = 0, circles = 1) {
    let best = null;
    for (let iter = 0; iter < 2; iter++) {
      this.forEachBuildingNear(pos.x, pos.z, r, (b) => {
        if (y > b.maxY - 0.3) return;
        const cx = clamp(pos.x, b.minX, b.maxX), cz = clamp(pos.z, b.minZ, b.maxZ);
        let dx = pos.x - cx, dz = pos.z - cz;
        let d2 = dx * dx + dz * dz;
        if (d2 >= r * r) return;
        let nx, nz, depth;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          nx = dx / d; nz = dz / d; depth = r - d;
        } else {
          // centre inside the box: push out along the shallowest axis
          const l = pos.x - b.minX, rr = b.maxX - pos.x, t = pos.z - b.minZ, bb = b.maxZ - pos.z;
          const m = Math.min(l, rr, t, bb);
          if (m === l) { nx = -1; nz = 0; depth = l + r; }
          else if (m === rr) { nx = 1; nz = 0; depth = rr + r; }
          else if (m === t) { nx = 0; nz = -1; depth = t + r; }
          else { nx = 0; nz = 1; depth = bb + r; }
        }
        pos.x += nx * depth; pos.z += nz * depth;
        if (!best || depth > best.depth) best = { nx, nz, depth };
      });
    }
    if (circles) {
      const i = Math.floor((pos.x - HASH_MIN) / HASH_CELL), j = Math.floor((pos.z - HASH_MIN) / HASH_CELL);
      for (let jj = j - 1; jj <= j + 1; jj++) for (let ii = i - 1; ii <= i + 1; ii++) {
        if (ii < 0 || jj < 0 || ii >= HASH_N || jj >= HASH_N) continue;
        for (const c of this.circleHash[jj * HASH_N + ii]) {
          if (c.off || (circles === 2 && c.lamp)) continue;
          const dx = pos.x - c.x, dz = pos.z - c.z, rr = r + c.r;
          const d2 = dx * dx + dz * dz;
          if (d2 < rr * rr && d2 > 1e-8) {
            const d = Math.sqrt(d2), depth = rr - d;
            pos.x += (dx / d) * depth; pos.z += (dz / d) * depth;
            if (!best || depth > best.depth) best = { nx: dx / d, nz: dz / d, depth };
          }
        }
      }
    }
    // world bounds (the pier sticks out past them into the sea)
    const L = WORLD_LIMIT;
    if (pos.x < -L) { pos.x = -L; best = best || { nx: 1, nz: 0, depth: 0.1 }; }
    if (pos.x > L) { pos.x = L; best = best || { nx: -1, nz: 0, depth: 0.1 }; }
    if (pos.z < -L) { pos.z = -L; best = best || { nx: 0, nz: 1, depth: 0.1 }; }
    const onPier = pos.x > PIER.x0 && pos.x < PIER.x1 && pos.z < PIER.z1;
    if (pos.z > L && !onPier) { pos.z = L; best = best || { nx: 0, nz: -1, depth: 0.1 }; }
    return best;
  }

  /** true if a circle at (x,z) overlaps any building */
  blocked(x, z, r) {
    let hit = false;
    this.forEachBuildingNear(x, z, r, (b) => {
      if (hit) return;
      const cx = clamp(x, b.minX, b.maxX), cz = clamp(z, b.minZ, b.maxZ);
      if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) hit = true;
    });
    return hit;
  }

  /**
   * Ray against buildings and the ground. dir must be normalised.
   * Returns {t, nx, ny, nz, type:'building'|'ground'} or null.
   */
  raycast(ox, oy, oz, dx, dy, dz, maxT, ignoreGround = false) {
    let best = maxT, nx = 0, ny = 0, nz = 0, type = null;
    if (!ignoreGround && dy < -1e-6) {
      const tg = (0 - oy) / dy;
      if (tg >= 0 && tg < best) { best = tg; nx = 0; ny = 1; nz = 0; type = 'ground'; }
    }
    // 2D DDA through the hash grid
    let ix = Math.floor((ox - HASH_MIN) / HASH_CELL), iz = Math.floor((oz - HASH_MIN) / HASH_CELL);
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const tDX = Math.abs(dx) > 1e-9 ? HASH_CELL / Math.abs(dx) : Infinity;
    const tDZ = Math.abs(dz) > 1e-9 ? HASH_CELL / Math.abs(dz) : Infinity;
    const nextBX = HASH_MIN + (ix + (dx > 0 ? 1 : 0)) * HASH_CELL;
    const nextBZ = HASH_MIN + (iz + (dz > 0 ? 1 : 0)) * HASH_CELL;
    let tMX = Math.abs(dx) > 1e-9 ? (nextBX - ox) / dx : Infinity;
    let tMZ = Math.abs(dz) > 1e-9 ? (nextBZ - oz) / dz : Infinity;
    const sid = ++this.stampId;
    const n = [0, 0, 0];
    let tCell = 0;
    for (let guard = 0; guard < 400; guard++) {
      if (ix >= 0 && iz >= 0 && ix < HASH_N && iz < HASH_N) {
        const list = this.hash[iz * HASH_N + ix];
        for (let k = 0; k < list.length; k++) {
          const id = list[k];
          if (this.stamp[id] === sid) continue;
          this.stamp[id] = sid;
          const b = this.buildings[id];
          const t = rayAABB(ox, oy, oz, dx, dy, dz, b.minX, -1, b.minZ, b.maxX, b.maxY, b.maxZ, best, n);
          if (t >= 0 && t < best) { best = t; nx = n[0]; ny = n[1]; nz = n[2]; type = 'building'; }
        }
      } else if (tCell > 0) break;
      tCell = Math.min(tMX, tMZ);
      if (tCell > best) break;
      if (tMX < tMZ) { ix += stepX; tMX += tDX; } else { iz += stepZ; tMZ += tDZ; }
    }
    if (!type) return null;
    return { t: best, nx, ny, nz, type };
  }

  lineOfSight(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const L = Math.hypot(dx, dy, dz);
    if (L < 0.01) return true;
    const h = this.raycast(ax, ay, az, dx / L, dy / L, dz / L, L, true);
    return !h;
  }

  /** maximum building height in a radius (for helicopter altitude) */
  maxHeightNear(x, z, r) {
    let h = 0;
    this.forEachBuildingNear(x, z, r, (b) => { if (b.maxY > h) h = b.maxY; });
    return h;
  }

  /** random point on a block's sidewalk ring */
  randomSidewalkPoint(blk, rng = Math.random) {
    const ins = 2;
    const side = Math.floor(rng() * 4), f = rng();
    const x0 = blk.x0 + ins, x1 = blk.x1 - ins, z0 = blk.z0 + ins, z1 = blk.z1 - ins;
    if (side === 0) return { x: x0 + (x1 - x0) * f, z: z0 };
    if (side === 1) return { x: x1, z: z0 + (z1 - z0) * f };
    if (side === 2) return { x: x1 - (x1 - x0) * f, z: z1 };
    return { x: x0, z: z1 - (z1 - z0) * f };
  }
}
