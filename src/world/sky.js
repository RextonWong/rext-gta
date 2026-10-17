import * as THREE from 'three';
import { clamp, lerp } from '../utils.js';

const skyVert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w; // keep at far plane
}`;
const skyFrag = /* glsl */ `
uniform vec3 topColor;
uniform vec3 horizonColor;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform float stars;
varying vec3 vDir;
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(horizonColor, topColor, pow(h, 0.55));
  float s = max(dot(d, sunDir), 0.0);
  col += sunColor * (pow(s, 600.0) * 4.0 + pow(s, 12.0) * 0.35);
  if (stars > 0.01 && d.y > 0.0) {
    vec3 g = floor(d * 260.0);
    float st = step(0.9975, hash(g));
    col += vec3(st) * stars * h;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

// key frames over the day: [hour, top, horizon, sunColor, sunIntensity, hemiIntensity]
const KEYS = [
  [0, 0x060b1a, 0x141c30, 0x8096c8, 0.5, 0.7],
  [5, 0x0a1022, 0x2a2c48, 0x8090c0, 0.5, 0.72],
  [6.5, 0x3a5a8c, 0xf0a070, 0xffb070, 1.2, 0.8],
  [8, 0x3f7fcf, 0xbcd8f0, 0xfff0d8, 2.6, 1.3],
  [12, 0x3f7ad8, 0xc6def2, 0xffffff, 3.0, 1.45],
  [17, 0x4a7fc8, 0xd6dce0, 0xfff0d8, 2.6, 1.3],
  [18.8, 0x40508c, 0xf08850, 0xff9a50, 1.4, 0.85],
  [20, 0x101a38, 0x3a2c48, 0x8090c0, 0.55, 0.75],
  [24, 0x060b1a, 0x141c30, 0x8096c8, 0.5, 0.7],
];

export class Sky {
  constructor(scene, renderer) {
    this.scene = scene;
    this.time = 16.0; // hours
    this.speed = 1 / 60; // game hours per real second (1 game minute per second)
    this.uniforms = {
      topColor: { value: new THREE.Color() },
      horizonColor: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunColor: { value: new THREE.Color() },
      stars: { value: 0 },
    };
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1500, 32, 16),
      new THREE.ShaderMaterial({ vertexShader: skyVert, fragmentShader: skyFrag, uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false, fog: false })
    );
    dome.frustumCulled = false;
    dome.renderOrder = -10;
    this.dome = dome;
    scene.add(dome);

    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x5a5040, 1.2);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90; sc.near = 10; sc.far = 600;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun, this.sun.target);

    scene.fog = new THREE.Fog(0xc6def2, 120, 650);
    this.night = 0;
    this.tmpA = new THREE.Color(); this.tmpB = new THREE.Color();
  }

  sample(h) {
    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1][0] <= h) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const t = clamp((h - a[0]) / (b[0] - a[0]), 0, 1);
    return { a, b, t };
  }

  update(dt, focus) {
    this.time = (this.time + dt * this.speed) % 24;
    const h = this.time;
    const { a, b, t } = this.sample(h);
    const U = this.uniforms;
    U.topColor.value.setHex(a[1]).lerp(this.tmpA.setHex(b[1]), t);
    U.horizonColor.value.setHex(a[2]).lerp(this.tmpA.setHex(b[2]), t);
    U.sunColor.value.setHex(a[3]).lerp(this.tmpA.setHex(b[3]), t);
    const sunI = lerp(a[4], b[4], t), hemiI = lerp(a[5], b[5], t);

    // sun path: rises in the east (+x), sets in the west
    const ang = ((h - 6) / 12) * Math.PI;
    const sunDir = U.sunDir.value.set(Math.cos(ang), Math.sin(ang), 0.35).normalize();
    const day = sunDir.y > -0.05;
    // at night the directional light becomes the moon from the opposite side
    const lightDir = day ? sunDir.clone() : new THREE.Vector3(-sunDir.x, -sunDir.y, 0.35).normalize();
    if (lightDir.y < 0.25) { lightDir.y = 0.25; lightDir.normalize(); }

    this.night = clamp(1 - (sunDir.y + 0.08) / 0.3, 0, 1);
    U.stars.value = this.night;

    // weather: grey the sky out, hide the sun, pull the fog in, flash for lightning
    const oc = this.overcast || 0, fg = this.fogBoost || 0, lt = this.lightning || 0;
    if (oc > 0.01) {
      const grey = this.tmpB.setHex(0x7a828c).multiplyScalar(0.35 + (1 - this.night) * 0.65);
      U.topColor.value.lerp(grey, oc * 0.85);
      U.horizonColor.value.lerp(this.tmpB.setHex(0x9aa0a6).multiplyScalar(0.3 + (1 - this.night) * 0.7), oc * 0.8);
      U.sunColor.value.multiplyScalar(1 - oc * 0.9);
    }
    if (lt > 0) { U.topColor.value.lerp(this.tmpB.setHex(0xdde4ff), lt * 0.6); U.horizonColor.value.lerp(this.tmpB, lt * 0.5); }

    this.sun.color.copy(U.sunColor.value);
    this.sun.intensity = sunI * (1 - oc * 0.7);
    this.hemi.intensity = hemiI * (1 - oc * 0.15) + lt * 2.5;
    this.hemi.color.copy(U.topColor.value).lerp(this.tmpB.set(0xffffff), 0.45);
    this.hemi.groundColor.setHex(0x4a4238).multiplyScalar(0.5 + hemiI * 0.4);

    this.scene.fog.color.copy(U.horizonColor.value);
    this.scene.fog.near = lerp(lerp(140, 60, this.night), 10, fg * 0.8);
    this.scene.fog.far = lerp(lerp(700, 380, this.night), 140, fg * 0.85);

    // keep the shadow frustum centred on the player, snapped to texels to avoid shimmering
    const snap = 180 / 2048;
    const fx = Math.round(focus.x / snap) * snap, fz = Math.round(focus.z / snap) * snap;
    this.sun.position.set(fx + lightDir.x * 250, lightDir.y * 250, fz + lightDir.z * 250);
    this.sun.target.position.set(fx, 0, fz);
    this.dome.position.copy(focus);
  }

  clockString() {
    const hh = Math.floor(this.time), mm = Math.floor((this.time - hh) * 60);
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  }
}
