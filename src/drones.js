import * as THREE from 'three';
import { beamGeometry, beamMaterial, beamMatrix } from './beams.js';

// Drones de patrulla: vuelan a 28–48 m siguiendo el grafo de calles (entre los edificios) con un haz de luz que barre el asfalto.
// Todo instanciado (cuerpo, luz de posición parpadeante y haz): 3 draw calls.
const N = 9, UP = new THREE.Vector3(0, 1, 0);
export class Drones {
  constructor(scene, edges) {
    this.edges = edges; this.t = 0; this.list = [];
    this.body = new THREE.InstancedMesh(new THREE.BoxGeometry(1.7, 0.32, 1.2), new THREE.MeshStandardMaterial({ color: 0x1a1d24, metalness: 0.8, roughness: 0.4 }), N);
    this.wing = new THREE.InstancedMesh(new THREE.BoxGeometry(3.4, 0.07, 0.38), new THREE.MeshStandardMaterial({ color: 0x2a2f3a, metalness: 0.8, roughness: 0.4 }), N);
    this.led = new THREE.InstancedMesh(new THREE.SphereGeometry(0.14, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), N * 2);
    this.beam = new THREE.InstancedMesh(beamGeometry, beamMaterial({ intensity: 0.5, edge: 2.6, axis: 1.2 }), N);
    for (let i = 0; i < N; i++) this.beam.setColorAt(i, new THREE.Color(0.55, 0.8, 1));
    for (let i = 0; i < N * 2; i++) this.led.setColorAt(i, new THREE.Color(1, 0, 0));
    for (const o of [this.body, this.wing, this.led, this.beam]) { o.frustumCulled = false; scene.add(o); }
    for (let i = 0; i < N; i++) { const d = { i, v: 13 + Math.random() * 6, y: 28 + Math.random() * 20, ph: Math.random() * 6, side: (Math.random() - 0.5) * 8 }; this.list.push(d); this.place(d, 0, 0, 40, 320); }
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1); this._c = new THREE.Color();
  }
  place(d, cx, cz, dmin, dmax) {
    const ok = this.edges.filter(e => { const r = Math.hypot(e.mx - cx, e.mz - cz); return r > dmin && r < dmax; });
    const pool = ok.length ? ok : this.edges; d.e = pool[(Math.random() * pool.length) | 0]; d.next = d.e.next[(Math.random() * d.e.next.length) | 0] || d.e;
    d.s = Math.random() * d.e.len; this.pos(d);
  }
  pos(d) { const e = d.e; d.x = e.ax + e.dx * d.s + e.rx * d.side; d.z = e.az + e.dz * d.s + e.rz * d.side; d.th = Math.atan2(-e.dx, -e.dz); }
  update(dt, player) {
    this.t += dt; const m = this._m, q = this._q, p = this._p, S = this._s;
    for (const d of this.list) {
      d.s += d.v * dt;
      if (d.s > d.e.len) { d.s -= d.e.len; d.e = d.next; d.next = d.e.next[(Math.random() * d.e.next.length) | 0] || d.e; }
      this.pos(d);
      if ((d.x - player.x) ** 2 + (d.z - player.z) ** 2 > 420 * 420) this.place(d, player.x, player.z, 120, 320);
      const bob = Math.sin(this.t * 1.7 + d.ph) * 0.6, y = d.y + bob, fx = -Math.sin(d.th), fz = -Math.cos(d.th);
      q.setFromAxisAngle(UP, d.th); m.compose(p.set(d.x, y, d.z), q, S);
      this.body.setMatrixAt(d.i, m); this.wing.setMatrixAt(d.i, m);
      const sw = Math.sin(this.t * 0.9 + d.ph) * 0.35;   // el haz barre de lado a lado
      this.beam.setMatrixAt(d.i, beamMatrix(d.x, y - 0.2, d.z, fx * 0.2 - fz * sw, -1, fz * 0.2 + fx * sw, y * 1.15, 7));
      const on = Math.sin(this.t * 5 + d.ph) > 0.2 ? 1 : 0.08;
      for (let k = 0; k < 2; k++) {
        const sd = k ? 1 : -1; m.makeTranslation(d.x - fz * 1.7 * sd * -1 + 0, y + 0.1, d.z + fx * 1.7 * sd * -1);
        this.led.setMatrixAt(d.i * 2 + k, m); this.led.setColorAt(d.i * 2 + k, this._c.setRGB(k ? 0.1 : 3, k ? 2.6 : 0.1, 0.1).multiplyScalar(on));
      }
    }
    for (const o of [this.body, this.wing, this.led, this.beam]) o.instanceMatrix.needsUpdate = true;
    this.led.instanceColor.needsUpdate = true;
  }
}
