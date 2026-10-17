import * as THREE from 'three';

/** Accumulates quads/boxes into a single indexed BufferGeometry (with uvs + vertex colours). */
export class GeoBuilder {
  constructor() {
    this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = [];
    this.count = 0;
  }

  /** p0..p3 counter-clockwise when seen from the front; uvs: [u0,v0,u1,v1,u2,v2,u3,v3] */
  quad(p0, p1, p2, p3, n, uvs, color) {
    const b = this.count;
    this.pos.push(...p0, ...p1, ...p2, ...p3);
    for (let i = 0; i < 4; i++) {
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(color.r, color.g, color.b);
    }
    this.uv.push(...uvs);
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    this.count += 4;
  }

  /** Horizontal rectangle facing up at height y. uvScale = metres per texture repeat. */
  flat(x0, x1, z0, z1, y, color, uvScale = 1, uvRot = false) {
    const u0 = x0 / uvScale, u1 = x1 / uvScale, v0 = -z1 / uvScale, v1 = -z0 / uvScale;
    const uvs = uvRot
      ? [v0, u0, v0, u1, v1, u1, v1, u0]
      : [u0, v0, u1, v0, u1, v1, u0, v1];
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], uvs, color);
  }

  /**
   * Axis aligned box. faces: string containing any of 'nsewtb' (north -z, south +z, east +x, west -x, top, bottom).
   * Wall uv: u = horizontal metres / uS, v = height metres / vS (+ offsets).
   */
  box(x0, x1, y0, y1, z0, z1, color, opts = {}) {
    const faces = opts.faces ?? 'nsewt';
    const uS = opts.uS ?? 1, vS = opts.vS ?? 1;
    const uo = opts.uo ?? 0, vo = opts.vo ?? 0;
    const w = x1 - x0, d = z1 - z0;
    const va = vo + y0 / vS, vb = vo + y1 / vS;
    if (faces.includes('s')) {
      const ua = uo, ub = uo + w / uS;
      this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [ua, va, ub, va, ub, vb, ua, vb], color);
    }
    if (faces.includes('n')) {
      const ua = uo + 0.37, ub = ua + w / uS;
      this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [ua, va, ub, va, ub, vb, ua, vb], color);
    }
    if (faces.includes('e')) {
      const ua = uo + 0.61, ub = ua + d / uS;
      this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [ua, va, ub, va, ub, vb, ua, vb], color);
    }
    if (faces.includes('w')) {
      const ua = uo + 0.23, ub = ua + d / uS;
      this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [ua, va, ub, va, ub, vb, ua, vb], color);
    }
    if (faces.includes('t')) {
      const ts = opts.topScale ?? 4;
      this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0],
        [x0 / ts, -z1 / ts, x1 / ts, -z1 / ts, x1 / ts, -z0 / ts, x0 / ts, -z0 / ts], color);
    }
    if (faces.includes('b')) {
      this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [0, 0, 1, 0, 1, 1, 0, 1], color);
    }
  }

  /** merge any (indexed or not) BufferGeometry, transformed by position / Euler rotation / scale */
  geo(geometry, x, y, z, color, opts = {}) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(opts.rx || 0, opts.ry || 0, opts.rz || 0)),
      new THREE.Vector3(...(Array.isArray(opts.s) ? opts.s : [opts.s ?? 1, opts.s ?? 1, opts.s ?? 1])));
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const P = geometry.attributes.position, N = geometry.attributes.normal, U = geometry.attributes.uv;
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    const b = this.count;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m);
      n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      this.pos.push(v.x, v.y, v.z);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push(U ? U.getX(i) * (opts.uS ?? 1) : 0, U ? U.getY(i) * (opts.vS ?? 1) : 0);
      this.col.push(color.r, color.g, color.b);
    }
    if (geometry.index) for (let i = 0; i < geometry.index.count; i++) this.idx.push(geometry.index.getX(i) + b);
    else for (let i = 0; i < P.count; i++) this.idx.push(b + i);
    this.count += P.count;
  }

  /** a textured quad on a vertical wall. side: n|s|e|w, plane coordinate, along-wall range a0..a1, uv rect */
  wall(side, plane, a0, a1, y0, y1, uv, color) {
    const [u0, v0, u1, v1] = uv;
    const UV = [u0, v0, u1, v0, u1, v1, u0, v1];
    if (side === 's') this.quad([a0, y0, plane], [a1, y0, plane], [a1, y1, plane], [a0, y1, plane], [0, 0, 1], UV, color);
    else if (side === 'n') this.quad([a1, y0, plane], [a0, y0, plane], [a0, y1, plane], [a1, y1, plane], [0, 0, -1], UV, color);
    else if (side === 'e') this.quad([plane, y0, a1], [plane, y0, a0], [plane, y1, a0], [plane, y1, a1], [1, 0, 0], UV, color);
    else this.quad([plane, y0, a0], [plane, y0, a1], [plane, y1, a1], [plane, y1, a0], [-1, 0, 0], UV, color);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
