import * as THREE from 'three';
import { XS, ZS } from './map.js';

// Semáforos funcionales en los cruces principales (Av. 9 de Julio y Av. Corrientes): 4 postes por cruce.
// Ciclo de 22 s: eje Z verde 8 s → amarillo 2 s → todo rojo 1 s → eje X verde 8 s → amarillo 2 s → todo rojo 1 s.
// El tráfico (traffic.js) consulta state() para frenar ante rojo/amarillo.
const T = 22, DIM = new THREE.Color(0.06, 0.06, 0.07);
const COL = [new THREE.Color(0.15, 2.6, 0.7), new THREE.Color(3, 1.9, 0.15), new THREE.Color(3, 0.18, 0.2)];   // verde, amarillo, rojo (HDR)

export class Signals {
  constructor(scene) {
    this.nodes = new Map(); const poles = [];
    let k = 0;
    for (const sx of XS) for (const sz of ZS) {
      if (sx.kind !== '9j' && sz.kind !== 'cor') continue;
      const n = { x: sx.c, z: sz.c, hwX: sx.hw, hwZ: sz.hw, off: (k++ * 7.3) % T, last: [-1, -1], poles: [] };
      this.nodes.set(sx.c + ',' + sz.c, n);
      for (const [a, b] of [[1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const p = { x: n.x + a * (sx.hw + 1.3), z: n.z + b * (sz.hw + 1.3), axis: a === b ? 'z' : 'x', idx: poles.length };
        n.poles.push(p); poles.push(p);
      }
    }
    const N = poles.length, m = new THREE.Matrix4();
    const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.12, 6.2, 6).translate(0, 3.1, 0), new THREE.MeshStandardMaterial({ color: 0x20242c, metalness: 0.8, roughness: 0.5 }), N);
    const head = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 1.7, 0.5).translate(0, 6.6, 0), new THREE.MeshStandardMaterial({ color: 0x0b0d12, metalness: 0.4, roughness: 0.6 }), N);
    this.lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshBasicMaterial({ toneMapped: false }), N * 3);
    poles.forEach((p, i) => {
      m.makeTranslation(p.x, 0, p.z); pole.setMatrixAt(i, m); head.setMatrixAt(i, m);
      for (let l = 0; l < 3; l++) { m.makeTranslation(p.x, 7.1 - l * 0.5, p.z + 0.27); this.lamps.setMatrixAt(i * 3 + l, m); this.lamps.setColorAt(i * 3 + l, DIM); }
    });
    for (const o of [pole, head, this.lamps]) { o.frustumCulled = false; scene.add(o); }
    this.t = 0;
  }
  get(x, z) { return this.nodes.get(x + ',' + z); }
  // estado del eje ('x' | 'z') en el nodo: 0 verde, 1 amarillo, 2 rojo
  stateOf(n, axis) {
    const ph = (this.t + n.off) % T, base = axis === 'z' ? 0 : 11, q = (ph - base + T) % T;
    return q < 8 ? 0 : q < 10 ? 1 : 2;
  }
  update(dt) {
    this.t += dt; let dirty = false;
    for (const n of this.nodes.values()) {
      const sz = this.stateOf(n, 'z'), sx = this.stateOf(n, 'x');
      if (sz === n.last[0] && sx === n.last[1]) continue;
      n.last = [sz, sx]; dirty = true;
      for (const p of n.poles) { const s = p.axis === 'z' ? sz : sx; for (let l = 0; l < 3; l++) this.lamps.setColorAt(p.idx * 3 + l, l === (s === 0 ? 2 : s === 1 ? 1 : 0) ? COL[s] : DIM); }
    }
    if (dirty) this.lamps.instanceColor.needsUpdate = true;
  }
}
