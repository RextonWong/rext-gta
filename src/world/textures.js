import * as THREE from 'three';
import { mulberry32 } from '../utils.js';

let maxAniso = 4;
export function setAnisotropy(a) { maxAniso = a; }

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function toTexture(canvas, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function noise(ctx, w, h, amount, rng = Math.random) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Building facade: 8 bays x 8 floors per texture. Returns { map, emissiveMap }.
 * Wall areas are light so per-building vertex colours can tint them.
 */
export function facadeTextures(style, seed = 1) {
  const rng = mulberry32(seed);
  const S = 512, N = 8, cell = S / N;
  const [c, g] = makeCanvas(S, S);
  const [ec, eg] = makeCanvas(S, S);
  eg.fillStyle = '#000';
  eg.fillRect(0, 0, S, S);

  const wall = { glass: '#c9d3dd', office: '#e2ddd3', brick: '#c98f74', concrete: '#d4d4d0', metal: '#cfd3d6' }[style];
  g.fillStyle = wall;
  g.fillRect(0, 0, S, S);

  if (style === 'metal') {
    // corrugated cladding, a row of high windows, and roller doors at street level.
    // texture v=0 is the bottom row of the canvas; warehouses are ~3 floors tall.
    for (let x = 0; x < S; x += 8) {
      g.fillStyle = 'rgba(0,0,0,0.13)'; g.fillRect(x, 0, 3, S);
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + 4, 0, 2, S);
    }
    noise(g, S, S, 14, rng);
    for (let fx = 0; fx < N; fx++) {
      const x0 = fx * cell;
      // high windows on the 3rd floor band
      g.fillStyle = '#3a4a58';
      g.fillRect(x0 + 8, 5 * cell + 18, cell - 16, 18);
      if (rng() < 0.35) { eg.fillStyle = '#d8c090'; eg.fillRect(x0 + 9, 5 * cell + 19, cell - 18, 16); }
      // roller doors on the ground floor
      if (fx % 3 === 1) {
        g.fillStyle = '#8a8e92';
        g.fillRect(x0 + 4, 7 * cell + 6, cell - 8, cell - 6);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        for (let y = 7 * cell + 8; y < S; y += 5) g.fillRect(x0 + 4, y, cell - 8, 1);
      }
    }
    // hazard stripe along the base
    g.fillStyle = '#d8b030'; g.fillRect(0, S - 6, S, 6);
    return { map: toTexture(c), emissiveMap: toTexture(ec) };
  }

  if (style === 'brick') {
    g.strokeStyle = 'rgba(80,50,40,0.35)';
    g.lineWidth = 1;
    for (let y = 0; y < S; y += 8) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke();
      for (let x = (y / 8) % 2 ? 0 : 8; x < S; x += 16) {
        g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 8); g.stroke();
      }
    }
  }
  noise(g, S, S, 18, rng);

  for (let fy = 0; fy < N; fy++) {
    for (let fx = 0; fx < N; fx++) {
      const x0 = fx * cell, y0 = fy * cell;
      let wx, wy, ww, wh;
      if (style === 'glass') { wx = x0 + 3; wy = y0 + 4; ww = cell - 6; wh = cell - 10; }
      else if (style === 'office') { wx = x0 + 10; wy = y0 + 14; ww = cell - 20; wh = cell - 26; }
      else if (style === 'brick') { wx = x0 + 18; wy = y0 + 14; ww = cell - 36; wh = cell - 26; }
      else { wx = x0; wy = y0 + 20; ww = cell; wh = cell - 34; }

      // glass with a vertical sky reflection gradient
      const gr = g.createLinearGradient(0, wy, 0, wy + wh);
      if (style === 'glass') {
        gr.addColorStop(0, '#5f86a8'); gr.addColorStop(1, '#1f3550');
      } else {
        gr.addColorStop(0, '#4a5e70'); gr.addColorStop(1, '#1b2530');
      }
      g.fillStyle = gr;
      g.fillRect(wx, wy, ww, wh);
      if (style === 'brick' || style === 'office') {
        g.strokeStyle = style === 'brick' ? '#ece6dc' : '#8a8a86';
        g.lineWidth = 3;
        g.strokeRect(wx, wy, ww, wh);
        g.beginPath(); g.moveTo(wx + ww / 2, wy); g.lineTo(wx + ww / 2, wy + wh); g.stroke();
      }
      if (style === 'concrete') {
        g.fillStyle = 'rgba(120,120,120,0.9)';
        for (let k = 1; k < 3; k++) g.fillRect(x0 + (cell * k) / 3 - 1, wy, 2, wh);
      }
      // random blinds / curtains
      if (rng() < 0.25) {
        g.fillStyle = `rgba(${200 + rng() * 50},${190 + rng() * 50},${160 + rng() * 60},0.55)`;
        g.fillRect(wx + 2, wy + 2, ww - 4, wh * (0.3 + rng() * 0.5));
      }
      // lit windows at night
      if (rng() < 0.38) {
        const warm = rng() < 0.75;
        const b = 0.55 + rng() * 0.45;
        eg.fillStyle = warm
          ? `rgb(${255 * b | 0},${205 * b | 0},${130 * b | 0})`
          : `rgb(${180 * b | 0},${215 * b | 0},${255 * b | 0})`;
        eg.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
      }
    }
  }
  return { map: toTexture(c), emissiveMap: toTexture(ec) };
}

function asphalt(g, S, rng) {
  g.fillStyle = '#3b3d40';
  g.fillRect(0, 0, S, S);
  noise(g, S, S, 22, rng);
  // patches / cracks
  for (let i = 0; i < 6; i++) {
    g.fillStyle = `rgba(0,0,0,${0.05 + rng() * 0.08})`;
    g.beginPath();
    g.ellipse(rng() * S, rng() * S, 10 + rng() * 40, 6 + rng() * 20, rng() * 3, 0, Math.PI * 2);
    g.fill();
  }
}

/** Road strip: u across the road (0..1 = 16 m), v along (1 repeat = 16 m). */
export function roadTexture() {
  const rng = mulberry32(42);
  const S = 256;
  const [c, g] = makeCanvas(S, S);
  asphalt(g, S, rng);
  // edge lines
  g.fillStyle = '#d8d8d0';
  g.fillRect(S * 0.03, 0, 3, S);
  g.fillRect(S * 0.97 - 3, 0, 3, S);
  // double yellow centre
  g.fillStyle = '#d9b33a';
  g.fillRect(S / 2 - 5, 0, 3, S);
  g.fillRect(S / 2 + 2, 0, 3, S);
  return toTexture(c);
}

export function asphaltTexture() {
  const rng = mulberry32(7);
  const S = 256;
  const [c, g] = makeCanvas(S, S);
  asphalt(g, S, rng);
  return toTexture(c);
}

export function crosswalkTexture() {
  const S = 128;
  const [c, g] = makeCanvas(S, S);
  g.fillStyle = '#000';
  g.clearRect(0, 0, S, S);
  g.fillStyle = 'rgba(235,235,230,0.92)';
  for (let i = 0; i < 8; i++) g.fillRect(i * 16 + 3, 0, 10, S);
  const t = toTexture(c);
  return t;
}

export function sidewalkTexture() {
  const rng = mulberry32(3);
  const S = 256;
  const [c, g] = makeCanvas(S, S);
  g.fillStyle = '#a9a7a2';
  g.fillRect(0, 0, S, S);
  noise(g, S, S, 16, rng);
  g.strokeStyle = 'rgba(60,60,60,0.35)';
  g.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, S); g.stroke();
    g.beginPath(); g.moveTo(0, i * 64); g.lineTo(S, i * 64); g.stroke();
  }
  return toTexture(c);
}

export function grassTexture() {
  const rng = mulberry32(11);
  const S = 256;
  const [c, g] = makeCanvas(S, S);
  g.fillStyle = '#4f7a35';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 3000; i++) {
    const v = rng();
    g.fillStyle = v < 0.5 ? 'rgba(40,80,25,0.5)' : 'rgba(110,150,60,0.45)';
    g.fillRect(rng() * S, rng() * S, 2, 3);
  }
  return toTexture(c);
}

export function sandTexture() {
  const rng = mulberry32(5);
  const S = 256;
  const [c, g] = makeCanvas(S, S);
  g.fillStyle = '#d6c08d';
  g.fillRect(0, 0, S, S);
  noise(g, S, S, 26, rng);
  return toTexture(c);
}

export function roofTexture() {
  const rng = mulberry32(9);
  const S = 128;
  const [c, g] = makeCanvas(S, S);
  g.fillStyle = '#6d6d6a';
  g.fillRect(0, 0, S, S);
  noise(g, S, S, 30, rng);
  return toTexture(c);
}

export function textDecal(text, fg = '#1d3f9e', bg = null, w = 256, h = 64, font = 'bold 44px Rubik, Arial') {
  const [c, g] = makeCanvas(w, h);
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.fillStyle = fg;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  return t;
}

// ------------------------------------------------------------------ city dressing atlases
export const SIGN_NAMES = ['PIZZA', 'DONUTS', 'PAWN SHOP', 'LIQUOR', 'PHARMACY', 'TACOS', 'SUSHI', 'LAUNDROMAT', 'BAR', 'CAFÉ', '24/7', 'BARBER',
  'TATTOO', 'BOOKS', 'ELECTRONICS', 'NAILS', 'GYM', 'DINER', 'NOODLES', 'VINYL', 'BAKERY', 'FLOWERS', 'HOTEL', 'CINEMA',
  'ARCADE', 'BURGERS', 'COMICS', 'PETS', 'SHOES', 'JEWELRY', 'BANK', 'POKER'];

function atlasTexture(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  return t;
}

/** 4x4 storefront windows, 256x128 each. Interiors are bright so they glow at night. */
export function shopAtlas() {
  const rng = mulberry32(77);
  const [c, g] = makeCanvas(1024, 512);
  const interiors = ['#f3e2b8', '#d8ecf4', '#f8d0d0', '#e0f4d8', '#fff0c0', '#e8dcf8'];
  for (let i = 0; i < 16; i++) {
    const x0 = (i % 4) * 256, y0 = Math.floor(i / 4) * 128;
    g.fillStyle = ['#2a2a2e', '#3a2c22', '#1e2a36', '#40403a'][i % 4];
    g.fillRect(x0, y0, 256, 128);
    const door = rng() < 0.5 ? 'left' : 'right';
    const wx = x0 + (door === 'left' ? 54 : 8), ww = 194;
    // window interior
    const inter = interiors[Math.floor(rng() * interiors.length)];
    const gr = g.createLinearGradient(0, y0 + 12, 0, y0 + 120);
    gr.addColorStop(0, inter); gr.addColorStop(1, '#8a8070');
    g.fillStyle = gr;
    g.fillRect(wx, y0 + 12, ww, 104);
    // shelves / products / racks
    const kind = i % 4;
    for (let s = 0; s < 3; s++) {
      const sy = y0 + 40 + s * 26;
      if (kind === 0) { // shelves of products
        g.fillStyle = '#5a4a3a'; g.fillRect(wx + 6, sy + 16, ww - 12, 3);
        for (let k = 0; k < 18; k++) { g.fillStyle = `hsl(${rng() * 360},60%,${45 + rng() * 25}%)`; g.fillRect(wx + 10 + k * 10, sy + 4, 7, 12); }
      } else if (kind === 1 && s === 1) { // clothes rack
        g.fillStyle = '#333'; g.fillRect(wx + 10, sy - 6, ww - 20, 2);
        for (let k = 0; k < 12; k++) { g.fillStyle = `hsl(${rng() * 360},55%,50%)`; g.fillRect(wx + 14 + k * 15, sy - 4, 11, 34); }
      } else if (kind === 2 && s === 2) { // diner tables
        for (let k = 0; k < 4; k++) { g.fillStyle = '#c03030'; g.fillRect(wx + 12 + k * 46, sy, 30, 6); g.fillStyle = '#555'; g.fillRect(wx + 25 + k * 46, sy + 6, 4, 18); }
      } else if (kind === 3 && s === 0) { // posters
        for (let k = 0; k < 5; k++) { g.fillStyle = `hsl(${rng() * 360},50%,55%)`; g.fillRect(wx + 12 + k * 37, sy - 18, 26, 36); }
      }
    }
    // mullions + reflection
    g.fillStyle = 'rgba(30,30,30,0.9)';
    g.fillRect(wx + ww / 2 - 2, y0 + 12, 4, 104);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.beginPath(); g.moveTo(wx + 20, y0 + 12); g.lineTo(wx + 70, y0 + 12); g.lineTo(wx + 20, y0 + 80); g.fill();
    // door
    const dx = door === 'left' ? x0 + 8 : x0 + 206;
    g.fillStyle = '#1a1a1a'; g.fillRect(dx, y0 + 18, 42, 110);
    g.fillStyle = inter; g.fillRect(dx + 6, y0 + 24, 30, 60);
    g.fillStyle = '#c8a040'; g.fillRect(dx + 32, y0 + 80, 4, 10);
    // little neon OPEN sign
    if (rng() < 0.6) {
      g.font = 'bold 16px Arial'; g.fillStyle = '#ff4060';
      g.fillText('OPEN', wx + ww - 52, y0 + 32);
    }
  }
  return atlasTexture(c);
}

/** 4 x 16 shop signs (256x64): first 32 neon on dark, next 32 painted boards */
export function signAtlas() {
  const rng = mulberry32(31);
  const [c, g] = makeCanvas(1024, 1024);
  const neon = ['#ff3a6a', '#3af0ff', '#ffe23a', '#7aff5a', '#ff8a2a', '#c86aff'];
  for (let i = 0; i < 64; i++) {
    const x0 = (i % 4) * 256, y0 = Math.floor(i / 4) * 64;
    const name = SIGN_NAMES[i % 32];
    g.save();
    if (i < 32) {
      g.fillStyle = '#121216'; g.fillRect(x0, y0, 256, 64);
      g.strokeStyle = '#333'; g.lineWidth = 4; g.strokeRect(x0 + 2, y0 + 2, 252, 60);
      const col = neon[Math.floor(rng() * neon.length)];
      g.shadowColor = col; g.shadowBlur = 14;
      g.fillStyle = col;
    } else {
      const bg = `hsl(${rng() * 360},${40 + rng() * 30}%,${35 + rng() * 25}%)`;
      g.fillStyle = bg; g.fillRect(x0, y0, 256, 64);
      g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(x0, y0, 256, 8);
      g.fillStyle = '#fbf6e8';
    }
    g.font = `bold ${name.length > 9 ? 30 : 40}px Rubik, Arial`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(name, x0 + 128, y0 + 34);
    g.restore();
  }
  return atlasTexture(c);
}

const ADS = [
  ['CLAUDE COLA', 'Refreshingly helpful.', '#c81e28', '#ffffff'],
  ['OPUS ENERGY', 'Think harder. Drink faster.', '#1a1a2e', '#f5a623'],
  ['TOKEN BANK', 'We count everything.', '#0f5a3a', '#e8f4e0'],
  ['HAIKU SPA', 'Five. Seven. Five. Relax.', '#e8dcc8', '#4a3a2a'],
  ['SONNET FM 101.5', 'Fourteen lines of hits.', '#3a1a5a', '#ffd84a'],
  ['REXT MOTORS', 'Drive it like you stole it.', '#101010', '#ff5a2a'],
  ['BURGER BYTE', 'Byte me.', '#f2c21a', '#b0141a'],
  ['SAN CLAUDIO', 'Have a nice day. Or else.', '#2a7ad0', '#ffffff'],
];

/** 2 x 4 billboard ads (512x128) */
export function billboardAtlas() {
  const [c, g] = makeCanvas(1024, 512);
  ADS.forEach(([title, tag, bg, fg], i) => {
    const x0 = (i % 2) * 512, y0 = Math.floor(i / 2) * 128;
    const gr = g.createLinearGradient(x0, y0, x0 + 512, y0 + 128);
    gr.addColorStop(0, bg); gr.addColorStop(1, '#000000');
    g.fillStyle = bg; g.fillRect(x0, y0, 512, 128);
    g.globalAlpha = 0.35; g.fillStyle = gr; g.fillRect(x0, y0, 512, 128); g.globalAlpha = 1;
    g.fillStyle = fg;
    g.font = 'bold 58px Rubik, Arial'; g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillText(title, x0 + 24, y0 + 52);
    g.font = 'italic 24px Rubik, Arial';
    g.fillText(tag, x0 + 26, y0 + 100);
    g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 6; g.strokeRect(x0 + 3, y0 + 3, 506, 122);
  });
  return atlasTexture(c);
}
