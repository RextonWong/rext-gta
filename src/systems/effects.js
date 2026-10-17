import * as THREE from 'three';
import { rand } from '../utils.js';

const pVert = /* glsl */ `
attribute float size;
attribute float alpha;
attribute vec3 color;
varying float vAlpha;
varying vec3 vColor;
uniform float scale;
void main() {
  vAlpha = alpha;
  vColor = color;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * scale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const pFrag = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
uniform float soft;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;
  float a = vAlpha * mix(1.0, smoothstep(1.0, 0.0, d), soft);
  gl_FragColor = vec4(vColor, a);
  #include <colorspace_fragment>
}`;

class ParticlePool {
  constructor(scene, max, additive) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.a0 = new Float32Array(max);
    this.c0 = new Float32Array(max * 3);
    this.c1 = new Float32Array(max * 3);
    this.cursor = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: pVert, fragmentShader: pFrag,
      uniforms: { scale: { value: 600 }, soft: { value: additive ? 1 : 0.7 } },
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
    scene.add(this.points);
  }

  emit(x, y, z, vx, vy, vz, life, size, grow, c0, c1, alpha, grav, drag) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.life[i] = life; this.maxLife[i] = life;
    this.size[i] = size; this.grow[i] = grow;
    this.a0[i] = alpha; this.alpha[i] = alpha;
    this.grav[i] = grav; this.drag[i] = drag;
    this.c0[i3] = c0.r; this.c0[i3 + 1] = c0.g; this.c0[i3 + 2] = c0.b;
    this.c1[i3] = c1.r; this.c1[i3 + 1] = c1.g; this.c1[i3 + 2] = c1.b;
    this.col[i3] = c0.r; this.col[i3 + 1] = c0.g; this.col[i3 + 2] = c0.b;
  }

  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const i3 = i * 3;
      const t = 1 - Math.max(0, this.life[i]) / this.maxLife[i];
      const dr = Math.exp(-this.drag[i] * dt);
      this.vel[i3] *= dr; this.vel[i3 + 2] *= dr;
      this.vel[i3 + 1] = this.vel[i3 + 1] * dr - this.grav[i] * dt;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      if (this.pos[i3 + 1] < 0.02 && this.vel[i3 + 1] < 0) { this.pos[i3 + 1] = 0.02; this.vel[i3 + 1] *= -0.3; this.vel[i3] *= 0.6; this.vel[i3 + 2] *= 0.6; }
      this.size[i] += this.grow[i] * dt;
      this.alpha[i] = this.a0[i] * (1 - t * t);
      this.col[i3] = this.c0[i3] + (this.c1[i3] - this.c0[i3]) * t;
      this.col[i3 + 1] = this.c0[i3 + 1] + (this.c1[i3 + 1] - this.c0[i3 + 1]) * t;
      this.col[i3 + 2] = this.c0[i3 + 2] + (this.c1[i3 + 2] - this.c0[i3 + 2]) * t;
    }
    const a = this.geo.attributes;
    a.position.needsUpdate = a.color.needsUpdate = a.size.needsUpdate = a.alpha.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ canvas textures
function canvasTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const flashSideTex = () => canvasTex(128, (g, S) => {
  // elongated flame seen from the side
  const gr = g.createRadialGradient(S / 2, S * 0.85, 2, S / 2, S * 0.6, S * 0.55);
  gr.addColorStop(0, 'rgba(255,255,230,1)');
  gr.addColorStop(0.25, 'rgba(255,210,90,0.95)');
  gr.addColorStop(0.6, 'rgba(255,120,20,0.5)');
  gr.addColorStop(1, 'rgba(255,60,0,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(S / 2, 0);
  g.quadraticCurveTo(S * 0.82, S * 0.55, S / 2, S);
  g.quadraticCurveTo(S * 0.18, S * 0.55, S / 2, 0);
  g.fill();
});

const flashFrontTex = () => canvasTex(128, (g, S) => {
  g.translate(S / 2, S / 2);
  for (let i = 0; i < 6; i++) {
    g.rotate(Math.PI / 3);
    const gr = g.createLinearGradient(0, 0, 0, -S / 2);
    gr.addColorStop(0, 'rgba(255,240,180,1)');
    gr.addColorStop(1, 'rgba(255,120,0,0)');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(-9, 0); g.lineTo(0, -S / 2 + 4); g.lineTo(9, 0); g.fill();
  }
  const r = g.createRadialGradient(0, 0, 0, 0, 0, 28);
  r.addColorStop(0, 'rgba(255,255,240,1)'); r.addColorStop(1, 'rgba(255,180,60,0)');
  g.fillStyle = r; g.beginPath(); g.arc(0, 0, 28, 0, Math.PI * 2); g.fill();
});

const holeTex = () => canvasTex(64, (g, S) => {
  const c = S / 2;
  const r = g.createRadialGradient(c, c, 0, c, c, c);
  r.addColorStop(0, 'rgba(10,10,10,1)');
  r.addColorStop(0.22, 'rgba(25,22,20,1)');
  r.addColorStop(0.3, 'rgba(70,66,60,0.85)');
  r.addColorStop(0.6, 'rgba(60,56,50,0.35)');
  r.addColorStop(1, 'rgba(60,56,50,0)');
  g.fillStyle = r;
  g.beginPath();
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * Math.PI * 2, rr = c * (0.65 + Math.random() * 0.35);
    g[i ? 'lineTo' : 'moveTo'](c + Math.cos(a) * rr, c + Math.sin(a) * rr);
  }
  g.fill();
});

const bloodTex = () => canvasTex(128, (g, S) => {
  g.fillStyle = 'rgba(110,0,0,0.92)';
  const c = S / 2;
  g.beginPath(); g.arc(c, c, S * 0.2, 0, Math.PI * 2); g.fill();
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2, d = S * (0.12 + Math.random() * 0.34), r = 2 + Math.random() * 9;
    g.beginPath(); g.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, r * (1 - d / S), 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 7; i++) {
    const a = Math.random() * Math.PI * 2;
    g.strokeStyle = 'rgba(110,0,0,0.85)'; g.lineWidth = 3 + Math.random() * 4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(a) * S * 0.42, c + Math.sin(a) * S * 0.42); g.stroke();
  }
});

/** instanced flat decals that stick to surfaces (bullet holes, blood) */
class DecalPool {
  constructor(scene, max, tex, opts = {}) {
    this.max = max;
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, alphaTest: 0.02, ...opts }), max);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, zero);
    this.cursor = 0;
    scene.add(this.mesh);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._n = new THREE.Vector3();
  }

  add(p, nx, ny, nz, size) {
    const i = this.cursor;
    this.cursor = (i + 1) % this.max;
    this._n.set(nx, ny, nz);
    this._q.setFromUnitVectors(Z, this._n);
    this._q2.setFromAxisAngle(Z, Math.random() * Math.PI * 2);
    this._q.multiply(this._q2);
    this._m.compose(new THREE.Vector3(p.x + nx * 0.012, p.y + ny * 0.012, p.z + nz * 0.012), this._q, this._s.set(size, size, 1));
    this.mesh.setMatrixAt(i, this._m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const Z = new THREE.Vector3(0, 0, 1);
const col = (h) => new THREE.Color(h);
const COLORS = {
  spark0: col(0xfff2a0), spark1: col(0xff6a00),
  fire0: col(0xffe08a), fire1: col(0xb02a00),
  smoke0: col(0x555555), smoke1: col(0x2a2a2a),
  dsmoke0: col(0x222222), dsmoke1: col(0x111111),
  lsmoke0: col(0xbbbbbb), lsmoke1: col(0x888888),
  blood0: col(0x8a0000), blood1: col(0x4a0000),
  dust0: col(0xb0a28c), dust1: col(0x80786a),
  chip0: col(0x5a564e), chip1: col(0x3a3630),
  glass0: col(0xbfe0ff), glass1: col(0x6a8aa0),
  debris0: col(0x333333), debris1: col(0x1a1a1a),
  water0: col(0xcfe8ff), water1: col(0x8ab0d0),
  money0: col(0x3aa84a), money1: col(0x2a7a3a),
};

export class Effects {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.add = new ParticlePool(scene, 3000, true);
    this.norm = new ParticlePool(scene, 3500, false);
    this.onTink = null;

    // ---- travelling tracers: bright streaks that fly from the muzzle to the impact
    this.maxTracers = 64;
    this.tracerMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(1, 1, 1, 5, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.5),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
      this.maxTracers);
    this.tracerMesh.frustumCulled = false;
    this.tracerData = [];
    for (let i = 0; i < this.maxTracers; i++) {
      this.tracerData.push({ active: false, a: new THREE.Vector3(), dir: new THREE.Vector3(), len: 0, s: 0, speed: 0, streak: 0, w: 0 });
      this.tracerMesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
      this.tracerMesh.setColorAt(i, new THREE.Color(0xffd890));
    }
    this.tracerCursor = 0;
    scene.add(this.tracerMesh);

    // ---- muzzle flash meshes
    const sideT = flashSideTex(), frontT = flashFrontTex();
    const fm = (t) => new THREE.MeshBasicMaterial({ map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flashes = [];
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      const side = new THREE.PlaneGeometry(0.22, 0.5).rotateX(-Math.PI / 2).translate(0, 0, 0.22);
      const a = new THREE.Mesh(side, fm(sideT));
      const b = new THREE.Mesh(side, a.material); b.rotation.z = Math.PI / 2;
      const f = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), fm(frontT));
      f.position.z = 0.03;
      g.add(a, b, f);
      g.visible = false;
      g.userData.life = 0;
      scene.add(g);
      this.flashes.push(g);
    }
    this.flashCursor = 0;

    // ---- ejected shell casings
    this.maxShells = 80;
    this.shellMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.011, 0.011, 0.045, 6).rotateZ(Math.PI / 2),
      new THREE.MeshPhongMaterial({ color: 0xd8a83a, shininess: 90, specular: 0xffeeaa }), this.maxShells);
    this.shellMesh.frustumCulled = false;
    this.shellMesh.castShadow = false;
    this.shells = [];
    for (let i = 0; i < this.maxShells; i++) {
      this.shells.push({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: 1, bounced: 0 });
      this.shellMesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
      this.shellMesh.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.shellCursor = 0;
    scene.add(this.shellMesh);

    // ---- surface decals
    this.holes = new DecalPool(scene, 350, holeTex());
    this.bloodSplats = new DecalPool(scene, 90, bloodTex());

    // ---- explosion parts: fireballs, shockwave rings, flying debris
    this.fireballs = [];
    const fbMat = () => new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), fbMat());
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff0d0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = ring.visible = false;
      scene.add(m, ring);
      this.fireballs.push({ m, ring, life: 0, max: 1, r: 1 });
    }
    this.fbCursor = 0;
    this.maxDebris = 60;
    this.debrisMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), this.maxDebris);
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.castShadow = true;
    this.debris = [];
    for (let i = 0; i < this.maxDebris; i++) {
      this.debris.push({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1) });
      this.debrisMesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
      this.debrisMesh.setColorAt(i, new THREE.Color(0x333333));
    }
    this.debrisCursor = 0;
    scene.add(this.debrisMesh);

    // flash lights pool
    this.lights = [];
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 18, 2);
      l.userData.life = 0; l.userData.max = 1; l.userData.peak = 0;
      scene.add(l);
      this.lights.push(l);
    }
    this.lightCursor = 0;

    // ground decals (blood pools, scorch marks)
    this.decals = [];
    this.decalGeo = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2);
    this.bloodMat = new THREE.MeshLambertMaterial({ color: 0x5a0000, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    this.scorchMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });

    // skid marks
    this.maxSkids = 1200;
    this.skidPos = new Float32Array(this.maxSkids * 4 * 3);
    const sidx = [];
    for (let i = 0; i < this.maxSkids; i++) { const b = i * 4; sidx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.skidPos, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setIndex(sidx);
    this.skidGeo = sg;
    this.skidCursor = 0;
    this.skids = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, side: THREE.DoubleSide }));
    this.skids.frustumCulled = false;
    scene.add(this.skids);

    this.shake = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3();
  }

  setPixelScale(h) {
    const s = h / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.add.mat.uniforms.scale.value = s;
    this.norm.mat.uniforms.scale.value = s;
  }

  // ---------------------------------------------------------------- presets
  sparks(p, n = 8, nx = 0, ny = 1, nz = 0) {
    for (let i = 0; i < n; i++) {
      const s = rand(2, 7);
      this.add.emit(p.x, p.y, p.z, nx * s + rand(-3, 3), ny * s + rand(0, 4), nz * s + rand(-3, 3),
        rand(0.15, 0.45), rand(0.04, 0.09), -0.1, COLORS.spark0, COLORS.spark1, 1, 14, 1);
    }
  }

  dust(p, n = 6, nx = 0, ny = 1, nz = 0) {
    for (let i = 0; i < n; i++) {
      this.norm.emit(p.x, p.y, p.z, nx * 1.5 + rand(-1, 1), ny * 1.5 + rand(0, 1.5), nz * 1.5 + rand(-1, 1),
        rand(0.5, 1.1), rand(0.15, 0.3), 1.0, COLORS.dust0, COLORS.dust1, 0.6, 2, 3);
    }
  }

  /** bullet hitting a hard surface: puff, chips, sparks and a hole */
  impact(p, nx, ny, nz, surface = 'concrete') {
    const metal = surface === 'metal';
    // puff of pulverised material blown back out of the hole
    for (let i = 0; i < 5; i++) {
      const s = rand(1, 3.5);
      this.norm.emit(p.x + nx * 0.05, p.y + ny * 0.05, p.z + nz * 0.05, nx * s + rand(-0.6, 0.6), ny * s + rand(0, 1), nz * s + rand(-0.6, 0.6),
        rand(0.5, 1.0), rand(0.12, 0.25), 1.3, COLORS.dust0, COLORS.dust1, 0.55, -0.4, 4);
    }
    for (let i = 0; i < 7; i++) {
      const s = rand(3, 7);
      this.norm.emit(p.x, p.y, p.z, nx * s + rand(-2.5, 2.5), ny * s + rand(1, 4), nz * s + rand(-2.5, 2.5),
        rand(0.4, 0.8), rand(0.03, 0.06), 0, COLORS.chip0, COLORS.chip1, 1, 16, 0.5);
    }
    this.sparks(p, metal ? 10 : 3, nx, ny, nz);
    this.holes.add(p, nx, ny, nz, rand(0.09, 0.14));
  }

  blood(p, n = 10, dir) {
    for (let i = 0; i < n; i++) {
      const s = rand(1, 4);
      this.norm.emit(p.x, p.y, p.z, (dir ? dir.x * s : 0) + rand(-1.5, 1.5), rand(0, 3), (dir ? dir.z * s : 0) + rand(-1.5, 1.5),
        rand(0.3, 0.7), rand(0.06, 0.14), 0.05, COLORS.blood0, COLORS.blood1, 0.95, 14, 1);
    }
    // fine mist
    for (let i = 0; i < 3; i++) {
      this.norm.emit(p.x, p.y, p.z, (dir ? dir.x * 2 : 0) + rand(-0.4, 0.4), rand(0, 0.6), (dir ? dir.z * 2 : 0) + rand(-0.4, 0.4),
        rand(0.3, 0.5), rand(0.2, 0.35), 1.2, COLORS.blood0, COLORS.blood1, 0.45, 0, 4);
    }
  }

  /** exit spray: paint whatever is behind the target */
  bloodSplatter(p, dir) {
    if (!this.city) return;
    const h = this.city.raycast(p.x, p.y, p.z, dir.x, dir.y - 0.15, dir.z, 3.2);
    if (h) this.bloodSplats.add({ x: p.x + dir.x * h.t, y: p.y + (dir.y - 0.15) * h.t, z: p.z + dir.z * h.t }, h.nx, h.ny, h.nz, rand(0.35, 0.8));
    else if (Math.random() < 0.5) this.bloodSplats.add({ x: p.x + dir.x * rand(0.5, 1.6), y: this.groundFn(p.x, p.z), z: p.z + dir.z * rand(0.5, 1.6) }, 0, 1, 0, rand(0.3, 0.6));
  }

  glass(p, n = 14) {
    for (let i = 0; i < n; i++) {
      this.add.emit(p.x, p.y, p.z, rand(-3, 3), rand(0, 4), rand(-3, 3), rand(0.4, 0.9), rand(0.04, 0.08), 0, COLORS.glass0, COLORS.glass1, 0.8, 14, 0.5);
    }
  }

  /** big bright flash meshes + sparks + light at the muzzle */
  muzzle(p, dir, big = 1) {
    const g = this.flashes[this.flashCursor];
    this.flashCursor = (this.flashCursor + 1) % this.flashes.length;
    g.position.copy(p);
    g.quaternion.setFromUnitVectors(Z, dir);
    g.rotateZ(Math.random() * Math.PI);
    const s = big * rand(0.8, 1.25);
    g.scale.set(s, s, s * rand(0.8, 1.3));
    g.visible = true;
    g.userData.life = 0.045;
    for (let i = 0; i < 3; i++) {
      const sp = rand(3, 10);
      this.add.emit(p.x, p.y, p.z, dir.x * sp + rand(-1, 1), dir.y * sp + rand(-1, 1), dir.z * sp + rand(-1, 1), 0.06, 0.05, 0, COLORS.spark0, COLORS.spark1, 1, 0, 2);
    }
    this.norm.emit(p.x, p.y, p.z, dir.x * 1.2 + rand(-0.3, 0.3), 0.5, dir.z * 1.2 + rand(-0.3, 0.3), 0.8, 0.1 * big, 1.1, COLORS.lsmoke0, COLORS.lsmoke1, 0.3, -0.5, 2);
    this.flash(p, 0xffb050, 60 * big, 0.06, 14);
  }

  /** brass flying out of the ejection port */
  shell(p, right, kind = 'small') {
    const s = this.shells[this.shellCursor];
    const i = this.shellCursor;
    this.shellCursor = (i + 1) % this.maxShells;
    s.life = 4;
    s.p.copy(p);
    s.v.set(right.x * rand(2, 3.5) + rand(-0.4, 0.4), rand(1.8, 3.2), right.z * rand(2, 3.5) + rand(-0.4, 0.4));
    s.w.set(rand(-25, 25), rand(-25, 25), rand(-25, 25));
    s.s = kind === 'shell' ? 2.3 : kind === 'rifle' ? 1.5 : 1;
    s.bounced = 0;
    this.shellMesh.setColorAt(i, new THREE.Color(kind === 'shell' ? 0xc02020 : 0xffffff));
    this.shellMesh.instanceColor.needsUpdate = true;
  }

  smoke(p, dark = false, amount = 1) {
    this.norm.emit(p.x + rand(-0.2, 0.2), p.y, p.z + rand(-0.2, 0.2), rand(-0.3, 0.3), rand(1, 2.2), rand(-0.3, 0.3),
      rand(1.2, 2.2), rand(0.4, 0.7) * amount, 1.2, dark ? COLORS.dsmoke0 : COLORS.smoke0, dark ? COLORS.dsmoke1 : COLORS.smoke1, dark ? 0.7 : 0.45, -0.5, 0.8);
  }

  fire(p, amount = 1) {
    this.add.emit(p.x + rand(-0.4, 0.4) * amount, p.y, p.z + rand(-0.4, 0.4) * amount, rand(-0.3, 0.3), rand(1.5, 3), rand(-0.3, 0.3),
      rand(0.3, 0.6), rand(0.5, 0.9) * amount, -0.6, COLORS.fire0, COLORS.fire1, 0.9, -1, 0.5);
  }

  trail(p, rocket = true) {
    this.norm.emit(p.x, p.y, p.z, rand(-0.3, 0.3), rand(0.2, 0.6), rand(-0.3, 0.3), rand(0.8, 1.5), rocket ? 0.35 : 0.12, 1.3, COLORS.lsmoke0, COLORS.lsmoke1, 0.5, -0.3, 1);
    if (rocket) this.add.emit(p.x, p.y, p.z, 0, 0, 0, 0.08, 0.4, -1, COLORS.fire0, COLORS.spark1, 1, 0, 0);
  }

  money(p) {
    for (let i = 0; i < 6; i++) this.norm.emit(p.x, p.y + 0.5, p.z, rand(-1, 1), rand(2, 4), rand(-1, 1), 0.7, 0.12, 0, COLORS.money0, COLORS.money1, 1, 8, 1);
  }

  splash(p, n = 20) {
    for (let i = 0; i < n; i++) this.norm.emit(p.x, p.y, p.z, rand(-2, 2), rand(3, 7), rand(-2, 2), 0.8, 0.2, 0.2, COLORS.water0, COLORS.water1, 0.8, 14, 0.5);
  }

  water(p, up = 9) {
    this.norm.emit(p.x + rand(-0.1, 0.1), p.y, p.z + rand(-0.1, 0.1), rand(-0.8, 0.8), up + rand(-1.5, 1.5), rand(-0.8, 0.8), rand(0.8, 1.3), rand(0.12, 0.25), 0.5, COLORS.water0, COLORS.water1, 0.7, 14, 0.2);
  }

  explosion(p, scale = 1) {
    // volumetric-looking fireball + shockwave ring
    const fb = this.fireballs[this.fbCursor];
    this.fbCursor = (this.fbCursor + 1) % this.fireballs.length;
    fb.m.position.set(p.x, p.y + 0.8 * scale, p.z);
    fb.ring.position.set(p.x, this.groundFn(p.x, p.z) + 0.15, p.z);
    fb.life = fb.max = 0.55; fb.r = 4.2 * scale;
    fb.m.visible = fb.ring.visible = true;

    for (let i = 0; i < 70 * scale; i++) {
      const a = Math.random() * Math.PI * 2, e = Math.random() * Math.PI * 0.5, s = rand(3, 13) * scale;
      this.add.emit(p.x, p.y + 0.5, p.z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s * 0.9 + 2, Math.sin(a) * Math.cos(e) * s,
        rand(0.35, 0.95), rand(1.2, 2.8) * scale, 1.5, COLORS.fire0, COLORS.fire1, 1, -2, 3.5);
    }
    for (let i = 0; i < 45 * scale; i++) {
      const a = Math.random() * Math.PI * 2, s = rand(1, 5) * scale;
      this.norm.emit(p.x + rand(-1, 1), p.y + rand(0.5, 2.5), p.z + rand(-1, 1), Math.cos(a) * s, rand(2, 7), Math.sin(a) * s,
        rand(1.8, 3.5), rand(1, 2) * scale, 1.6, COLORS.smoke0, COLORS.dsmoke1, 0.55, -0.6, 1.2);
    }
    for (let i = 0; i < 30 * scale; i++) {
      this.add.emit(p.x, p.y + 0.5, p.z, rand(-16, 16), rand(5, 20), rand(-16, 16), rand(0.6, 1.8), rand(0.07, 0.15), 0, COLORS.spark0, COLORS.spark1, 1, 18, 0.3);
    }
    // chunks of stuff
    const nd = Math.round(10 * scale);
    for (let i = 0; i < nd; i++) {
      const d = this.debris[this.debrisCursor];
      const di = this.debrisCursor;
      this.debrisCursor = (di + 1) % this.maxDebris;
      d.life = rand(2.5, 4);
      d.p.set(p.x + rand(-0.5, 0.5), p.y + rand(0.3, 1), p.z + rand(-0.5, 0.5));
      d.v.set(rand(-11, 11), rand(6, 17), rand(-11, 11));
      d.w.set(rand(-12, 12), rand(-12, 12), rand(-12, 12));
      d.s.set(rand(0.08, 0.35), rand(0.05, 0.2), rand(0.08, 0.4));
      this.debrisMesh.setColorAt(di, new THREE.Color().setHSL(0, 0, rand(0.08, 0.3)));
    }
    this.debrisMesh.instanceColor.needsUpdate = true;
    this.flash(p, 0xff8a3a, 1400 * scale, 0.6, 45);
    this.decal(p.x, p.z, 2.8 * scale, this.scorchMat, 30);
  }

  // ---------------------------------------------------------------- lights, tracers, decals
  flash(p, color, intensity, dur, dist = 15) {
    const l = this.lights[this.lightCursor];
    this.lightCursor = (this.lightCursor + 1) % this.lights.length;
    l.position.set(p.x, p.y + 0.3, p.z);
    l.color.setHex(color);
    l.distance = dist;
    l.userData.life = dur; l.userData.max = dur; l.userData.peak = intensity;
    l.intensity = intensity;
  }

  /** a glowing bullet streak that travels from a to b */
  tracer(a, b, color = 0xffd890, width = 1) {
    const i = this.tracerCursor;
    this.tracerCursor = (i + 1) % this.maxTracers;
    const t = this.tracerData[i];
    t.active = true;
    t.a.copy(a);
    t.dir.subVectors(b, a);
    t.len = t.dir.length();
    if (t.len < 0.5) { t.active = false; return; }
    t.dir.divideScalar(t.len);
    t.s = Math.min(1.5, t.len * 0.2);
    t.speed = 420;
    t.streak = Math.min(t.len, 3 + Math.random() * 3);
    t.w = 0.016 * width;
    this.tracerMesh.setColorAt(i, new THREE.Color(color));
    this.tracerMesh.instanceColor.needsUpdate = true;
  }

  decal(x, z, r, mat, life = 40, grow = 0) {
    let d;
    if (this.decals.length >= 40) {
      d = this.decals.shift();
      d.material = mat;
    } else {
      d = new THREE.Mesh(this.decalGeo, mat);
      d.renderOrder = 1;
      this.scene.add(d);
    }
    d.position.set(x, this.groundFn(x, z) + 0.03 + Math.random() * 0.01, z);
    d.scale.setScalar(grow ? 0.1 : r);
    d.userData = { life, r, grow };
    d.visible = true;
    this.decals.push(d);
    return d;
  }

  groundFn() { return 0; }

  skid(ax, az, bx, bz, w = 0.25) {
    const dx = bx - ax, dz = bz - az;
    const L = Math.hypot(dx, dz);
    if (L < 0.05 || L > 3) return;
    const nx = (-dz / L) * w * 0.5, nz = (dx / L) * w * 0.5;
    const i = this.skidCursor;
    this.skidCursor = (i + 1) % this.maxSkids;
    const o = i * 12, y = this.groundFn(ax, az) + 0.02;
    this.skidPos.set([ax - nx, y, az - nz, ax + nx, y, az + nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz], o);
    this.skidDirty = true;
  }

  update(dt) {
    this.add.update(dt);
    this.norm.update(dt);
    const M = this._m, Q = this._q, S = this._s, P = this._p;

    // tracers
    let dirty = false;
    for (let i = 0; i < this.maxTracers; i++) {
      const t = this.tracerData[i];
      if (!t.active) continue;
      dirty = true;
      t.s += t.speed * dt;
      const head = Math.min(t.s, t.len), tail = Math.max(0, head - t.streak);
      if (t.s - t.streak >= t.len) {
        t.active = false;
        this.tracerMesh.setMatrixAt(i, M.makeScale(0, 0, 0));
        continue;
      }
      P.copy(t.a).addScaledVector(t.dir, head);
      Q.setFromUnitVectors(Z, t.dir);
      M.compose(P, Q, S.set(t.w, t.w, Math.max(0.01, head - tail)));
      this.tracerMesh.setMatrixAt(i, M);
    }
    if (dirty) this.tracerMesh.instanceMatrix.needsUpdate = true;

    // muzzle flashes
    for (const f of this.flashes) {
      if (!f.visible) continue;
      f.userData.life -= dt;
      if (f.userData.life <= 0) f.visible = false;
    }

    // shells
    let sd = false;
    for (let i = 0; i < this.maxShells; i++) {
      const s = this.shells[i];
      if (s.life <= 0) continue;
      sd = true;
      s.life -= dt;
      s.v.y -= 20 * dt;
      s.p.addScaledVector(s.v, dt);
      const gy = this.groundFn(s.p.x, s.p.z) + 0.01;
      if (s.p.y < gy) {
        s.p.y = gy;
        if (s.v.y < -1) {
          s.v.y *= -0.35; s.v.x *= 0.5; s.v.z *= 0.5; s.w.multiplyScalar(0.5);
          if (s.bounced++ < 2 && this.onTink) this.onTink(s.p, s.s > 2);
        } else { s.v.set(0, 0, 0); s.w.set(0, 0, 0); }
      }
      s.r.x += s.w.x * dt; s.r.y += s.w.y * dt; s.r.z += s.w.z * dt;
      Q.setFromEuler(s.r);
      M.compose(s.p, Q, S.setScalar(s.life > 0 ? s.s : 0));
      this.shellMesh.setMatrixAt(i, M);
    }
    if (sd) this.shellMesh.instanceMatrix.needsUpdate = true;

    // fireballs
    for (const f of this.fireballs) {
      if (f.life <= 0) continue;
      f.life -= dt;
      const t = 1 - Math.max(0, f.life) / f.max;
      const r = f.r * (0.35 + Math.sqrt(t) * 0.75);
      f.m.scale.setScalar(r);
      f.m.material.opacity = Math.max(0, 1 - t * 1.4) * 0.9;
      f.m.material.color.setHSL(0.08 - t * 0.06, 1, 0.6 - t * 0.3);
      f.ring.scale.setScalar(f.r * (0.4 + t * 3));
      f.ring.material.opacity = Math.max(0, 0.7 * (1 - t * 1.6));
      if (f.life <= 0) f.m.visible = f.ring.visible = false;
    }

    // debris
    let dd = false;
    for (let i = 0; i < this.maxDebris; i++) {
      const d = this.debris[i];
      if (d.life <= 0) continue;
      dd = true;
      d.life -= dt;
      d.v.y -= 22 * dt;
      d.p.addScaledVector(d.v, dt);
      const gy = this.groundFn(d.p.x, d.p.z) + d.s.y * 0.5;
      if (d.p.y < gy) { d.p.y = gy; d.v.y *= -0.3; d.v.x *= 0.6; d.v.z *= 0.6; d.w.multiplyScalar(0.6); }
      else if (Math.random() < 0.3 && d.v.lengthSq() > 30) this.norm.emit(d.p.x, d.p.y, d.p.z, 0, 0.3, 0, 0.6, 0.15, 0.6, COLORS.dsmoke0, COLORS.dsmoke1, 0.5, 0, 1);
      d.r.x += d.w.x * dt; d.r.y += d.w.y * dt; d.r.z += d.w.z * dt;
      Q.setFromEuler(d.r);
      M.compose(d.p, Q, d.life > 0 ? d.s : S.set(0, 0, 0));
      this.debrisMesh.setMatrixAt(i, M);
    }
    if (dd) this.debrisMesh.instanceMatrix.needsUpdate = true;

    for (const l of this.lights) {
      if (l.userData.life > 0) {
        l.userData.life -= dt;
        l.intensity = Math.max(0, l.userData.peak * (l.userData.life / l.userData.max) ** 2);
      } else if (l.intensity !== 0) l.intensity = 0;
    }
    for (const d of this.decals) {
      const u = d.userData;
      if (u.grow && d.scale.x < u.r) d.scale.setScalar(Math.min(u.r, d.scale.x + dt * u.grow));
      u.life -= dt;
      if (u.life < 0) d.visible = false;
    }
    if (this.skidDirty) { this.skidGeo.attributes.position.needsUpdate = true; this.skidDirty = false; }
    this.shake = Math.max(0, this.shake - dt * 1.8);
  }
}
