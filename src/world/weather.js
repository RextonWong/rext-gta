import * as THREE from 'three';
import { clamp, damp, rand, pick } from '../utils.js';

// [rain, overcast, fog, storm]
const TYPES = {
  clear: [0, 0, 0, 0],
  cloudy: [0, 0.65, 0.1, 0],
  rain: [0.7, 0.85, 0.35, 0],
  storm: [1, 1, 0.5, 1],
  fog: [0, 0.5, 1, 0],
};
const WEIGHTS = [['clear', 45], ['cloudy', 20], ['rain', 18], ['storm', 9], ['fog', 8]];

const rainVert = /* glsl */ `
attribute vec3 seed;
attribute float tail;
uniform vec3 center;
uniform float time;
uniform float speed;
uniform vec2 wind;
varying float vTail;
void main() {
  vec3 box = vec3(60.0, 34.0, 60.0);
  vec3 p = seed * box;
  p.y = mod(p.y - time * speed, box.y);
  p.xz += wind * (box.y - p.y) * 0.05;
  vec3 origin = center - box * 0.5;
  vec3 world = origin + vec3(mod(p.x - origin.x, box.x), p.y, mod(p.z - origin.z, box.z));
  world += vec3(wind.x, -speed, wind.y) * 0.035 * tail;
  vTail = tail;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;
const rainFrag = /* glsl */ `
uniform float opacity;
uniform vec3 color;
varying float vTail;
void main() {
  gl_FragColor = vec4(color, opacity * (1.0 - vTail * 0.7));
  #include <colorspace_fragment>
}`;

export class Weather {
  constructor(game) {
    this.game = game;
    this.type = 'clear';
    this.cur = [0, 0, 0, 0];
    this.target = [0, 0, 0, 0];
    this.timer = rand(140, 260);
    this.wet = 0;
    this.flash = 0;
    this.nextBolt = 6;

    const N = 7000;
    const seed = new Float32Array(N * 2 * 3), tail = new Float32Array(N * 2), pos = new Float32Array(N * 2 * 3);
    for (let i = 0; i < N; i++) {
      const s = [Math.random(), Math.random(), Math.random()];
      seed.set(s, i * 6); seed.set(s, i * 6 + 3);
      tail[i * 2] = 0; tail[i * 2 + 1] = 1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
    geo.setAttribute('tail', new THREE.BufferAttribute(tail, 1));
    this.uniforms = {
      center: { value: new THREE.Vector3() }, time: { value: 0 }, speed: { value: 26 },
      wind: { value: new THREE.Vector2(2, 1) }, opacity: { value: 0 }, color: { value: new THREE.Color(0xaabbcc) },
    };
    this.rain = new THREE.LineSegments(geo, new THREE.ShaderMaterial({
      vertexShader: rainVert, fragmentShader: rainFrag, uniforms: this.uniforms, transparent: true, depthWrite: false,
    }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    game.scene.add(this.rain);
  }

  set(type, instant = false) {
    this.type = type;
    this.target = TYPES[type].slice();
    if (instant) this.cur = this.target.slice();
    this.timer = rand(150, 300);
  }

  update(dt) {
    const g = this.game;
    this.timer -= dt;
    if (this.timer <= 0) {
      const tot = WEIGHTS.reduce((s, w) => s + w[1], 0);
      let r = Math.random() * tot, next = 'clear';
      for (const [t, w] of WEIGHTS) { r -= w; if (r <= 0) { next = t; break; } }
      this.set(next);
    }
    for (let i = 0; i < 4; i++) this.cur[i] = damp(this.cur[i], this.target[i], 0.12, dt);
    const [rain, overcast, fog, storm] = this.cur;

    // roads get wet quickly and dry slowly
    this.wet = rain > this.wet ? damp(this.wet, rain, 0.5, dt) : damp(this.wet, rain, 0.04, dt);

    const U = this.uniforms;
    U.time.value += dt;
    U.center.value.copy(g.camera.position);
    U.opacity.value = rain * 0.5;
    U.speed.value = 24 + storm * 10;
    U.wind.value.set(2 + storm * 6, 1 + storm * 3);
    this.rain.visible = rain > 0.02;

    // feed the sky / lighting
    g.sky.overcast = overcast;
    g.sky.fogBoost = fog;
    const M = g.city.materials;
    const spec = this.wet * 0.45;
    for (const k of ['road', 'inter', 'sidewalk']) M[k].specular.setScalar(k === 'sidewalk' ? spec * 0.5 : spec);
    g.audio.updateRain(rain);

    // splashes around the player
    if (rain > 0.1) {
      const p = g.player.vehicle ? g.player.vehicle.pos : g.player.pos;
      const n = Math.floor(rain * 6);
      for (let i = 0; i < n; i++) {
        const x = p.x + rand(-14, 14), z = p.z + rand(-14, 14);
        g.effects.norm.emit(x, g.city.groundHeight(x, z) + 0.03, z, rand(-0.5, 0.5), rand(0.8, 1.6), rand(-0.5, 0.5), 0.25, 0.05, 0.1, SPLASH0, SPLASH1, 0.6, 9, 1);
      }
    }

    // lightning
    this.flash = Math.max(0, this.flash - dt * 5);
    if (storm > 0.6) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.nextBolt = rand(5, 16);
        this.flash = 1;
        setTimeout(() => { this.flash = 0.8; }, 120);
        g.audio.thunder(Math.random());
      }
    }
    g.sky.lightning = this.flash;
  }
}

const SPLASH0 = new THREE.Color(0xd8e8f4), SPLASH1 = new THREE.Color(0x9ab0c0);
