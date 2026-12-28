import * as THREE from 'three';
import { beamGeometry, beamMaterial, beamMatrix } from './beams.js';
import { bakeParts } from './models.js';
import { buildGraph } from './map.js';
import { contactMaterial, contactGeometry } from './contact.js';

const PAINT = [0xb8bcc2, 0xe8e8ea, 0x2a2d33, 0x1f3a5c, 0x6b1f26, 0x8a8478].map(c => new THREE.Color(c));   // plata, blanco, grafito, azul oscuro, burdeos, beige
const UP = new THREE.Vector3(0, 1, 0);
// tipos de tráfico: modelo, cantidad, pintura teñible, largo medio y círculos de colisión (offsets a lo largo del auto)
const TYPES = [
  { model: 'traffic_sedan', n: 7, tint: 'paint', half: 2.5, hit: [0], r: 1.5, vmax: [9, 13] },
  { model: 'traffic_suv', n: 5, tint: 'paint', half: 2.45, hit: [0], r: 1.6, vmax: [8, 11] },
  { model: 'taxi_ba', n: 7, tint: null, half: 2.5, hit: [0], r: 1.5, vmax: [10, 14] },
  { model: 'colectivo_ba', n: 5, tint: null, half: 5.3, hit: [-2.8, 2.8], r: 1.7, vmax: [7, 10] },
];
const dang = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

// Tráfico instanciado (una InstancedMesh por material de cada modelo) que recorre el grafo de calles con persecución
// de punto adelantado (pure pursuit): dobla en las esquinas, elige calles al azar y frena detrás de otros autos.
export class Traffic {
  constructor(scene, models) {
    this.edges = buildGraph(); this.cars = []; this.t = 0; this.signals = null; this.onHonk = null;
    const total = TYPES.reduce((a, t) => a + t.n, 0);
    this.types = TYPES.map(def => {
      const root = models[def.model];
      let parts;
      if (root) parts = bakeParts(root);
      else { // fallback mientras no hay GLB: caja simple
        const g = new THREE.BoxGeometry(2, 1, def.half * 2).translate(0, 0.6, 0);
        parts = [{ name: 'paint', geometry: g, material: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.6 }) }];
      }
      const meshes = parts.map(p => {
        const tinted = def.tint && p.name === def.tint;
        if (tinted) p.material.color.set(0xffffff);
        const im = new THREE.InstancedMesh(p.geometry, p.material, def.n);
        if (tinted) for (let i = 0; i < def.n; i++) im.setColorAt(i, PAINT[i % PAINT.length]);
        im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true; scene.add(im);
        return im;
      });
      return { def, meshes, cars: [] };
    });
    // sombras de contacto instanciadas (una por auto)
    this.contact = new THREE.InstancedMesh(contactGeometry(), contactMaterial(0.75), total); this.contact.frustumCulled = false; this.contact.renderOrder = 1; scene.add(this.contact);
    this.beams = new THREE.InstancedMesh(beamGeometry, beamMaterial({ intensity: 0.3 }), total * 2);
    for (let i = 0; i < total; i++) { this.beams.setColorAt(i, new THREE.Color(1, 0.92, 0.75)); this.beams.setColorAt(total + i, new THREE.Color(1, 0.08, 0.12)); }
    this.beams.frustumCulled = false; scene.add(this.beams); this.total = total;
    let k = 0;
    for (const ty of this.types) for (let i = 0; i < ty.def.n; i++) {
      const c = { ty, slot: i, k: k++, x: 0, z: 0, th: 0, v: 0, vmax: 0, edge: null, next: null, lane: 0, stuck: 0, free: 0 };
      ty.cars.push(c); this.cars.push(c); this.place(c, 0, 0, 20, 300);
    }
    this._m = new THREE.Matrix4(); this._cm = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1);
  }
  pick(e) { return e.next[(Math.random() * e.next.length) | 0]; }
  // Coloca un auto en una arista aleatoria entre dmin y dmax metros de (cx, cz): mantiene el tráfico cerca del jugador
  place(c, cx, cz, dmin, dmax) {
    const ok = this.edges.filter(e => { const d = Math.hypot(e.mx - cx, e.mz - cz); return d > dmin && d < dmax; });
    const pool = ok.length ? ok : this.edges, e = pool[(Math.random() * pool.length) | 0];
    c.edge = e; c.next = this.pick(e); c.lane = (Math.random() * 2) | 0;
    const s = e.len * (0.1 + 0.8 * Math.random()), off = e.lanes[c.lane % e.lanes.length];
    c.x = e.ax + e.dx * s + e.rx * off; c.z = e.az + e.dz * s + e.rz * off;
    c.th = Math.atan2(-e.dx, -e.dz);
    const [a, b] = c.ty.def.vmax; c.vmax = a + Math.random() * (b - a); c.v = c.vmax * 0.6;
  }
  update(dt, player) {
    this.t += dt;
    let hit = false;
    const LOOK = 9, cars = this.cars, total = this.total;
    for (const c of cars) {
      if ((c.x - player.x) ** 2 + (c.z - player.z) ** 2 > 360 * 360) { this.place(c, player.x, player.z, 150, 300); continue; }   // tráfico lejano: reaparece cerca
      let e = c.edge, s = (c.x - e.ax) * e.dx + (c.z - e.az) * e.dz;
      if (s > e.len) { // llegó al nodo: pasa a la arista siguiente
        c.edge = e = c.next; c.next = this.pick(e); c.lane = (Math.random() * 2) | 0;
        s = (c.x - e.ax) * e.dx + (c.z - e.az) * e.dz;
      }
      const off = e.lanes[c.lane % e.lanes.length], tt = s + LOOK;
      let tx, tz;
      if (tt <= e.len || !c.next) { tx = e.ax + e.dx * tt + e.rx * off; tz = e.az + e.dz * tt + e.rz * off; }
      else {
        const n = c.next, o2 = n.lanes[c.lane % n.lanes.length], t2 = tt - e.len;
        tx = n.ax + n.dx * t2 + n.rx * o2; tz = n.az + n.dz * t2 + n.rz * o2;
      }
      const want = Math.atan2(-(tx - c.x), -(tz - c.z)), diff = dang(want, c.th);
      c.th += THREE.MathUtils.clamp(diff, -1.9 * dt, 1.9 * dt);
      // velocidad: más lenta en curvas y frenando detrás de otros vehículos / del jugador
      let target = c.vmax * (Math.abs(diff) > 0.35 ? 0.55 : 1);
      const fx = -Math.sin(c.th), fz = -Math.cos(c.th);
      if (c.free <= 0) {
        const check = (ox, oz) => {
          const dx = ox - c.x, dz = oz - c.z, ahead = dx * fx + dz * fz, lat = Math.abs(dx * -fz + dz * fx);
          if (ahead > 1 && ahead < 16 && lat < 2.8) target = Math.min(target, c.vmax * Math.max(0, (ahead - 6.5) / 9.5));
        };
        const hornCheck = () => { // el jugador se cruza por delante: frena y toca bocina
          const dx = player.x - c.x, dz = player.z - c.z, ahead = dx * fx + dz * fz, lat = Math.abs(dx * -fz + dz * fx);
          if (ahead > 1 && ahead < 14 && lat < 3.2 && c.v > 3 && !(c.hk > this.t)) { c.hk = this.t + 4; this.onHonk?.(c); }
        };
        for (const o of cars) if (o !== c) check(o.x, o.z);
        check(player.x, player.z); hornCheck();
      } else c.free -= dt;
      const sg = this.signals?.get(e.bx, e.bz);
      if (sg) { // semáforo al final de la arista: frena ante amarillo/rojo
        const ax = e.dx !== 0 ? 'x' : 'z', st = this.signals.stateOf(sg, ax), stopD = e.len - s - (ax === 'x' ? sg.hwX : sg.hwZ) - 2 - c.ty.def.half;
        if (st > 0 && stopD > -1 && stopD < 32 && !(st === 1 && stopD < 7)) target = Math.min(target, c.vmax * Math.max(0, stopD / 24));
      }
      c.v += (target - c.v) * Math.min(1, 2.2 * dt);
      c.stuck = c.v < 0.4 ? c.stuck + dt : 0;
      if (c.stuck > 3) { c.free = 2.5; c.stuck = 0; }
      c.x += fx * c.v * dt; c.z += fz * c.v * dt;
    }
    // colisión jugador ↔ tráfico (círculos): empuja al jugador y lo frena
    for (const c of cars) for (const off of c.ty.def.hit) {
      const fx = -Math.sin(c.th), fz = -Math.cos(c.th), cx = c.x + fx * off, cz = c.z + fz * off;
      const dx = player.x - cx, dz = player.z - cz, d = Math.hypot(dx, dz), R = 1.5 + c.ty.def.r;
      if (d < R && d > 1e-4) {
        const nx = dx / d, nz = dz / d;
        player.x += nx * (R - d); player.z += nz * (R - d); player.bump(nx, nz, 1.2, Math.max(0, c.v)); hit = true;
        c.v *= 0.6;
      }
    }
    const m = this._m, q = this._q, p = this._p, S = this._s;
    for (const c of cars) {
      q.setFromAxisAngle(UP, c.th);
      m.compose(p.set(c.x, 0, c.z), q, S);
      for (const im of c.ty.meshes) im.setMatrixAt(c.slot, m);
      this.contact.setMatrixAt(c.k, m.clone().multiply(this._cm.makeScale(2.5, 1, c.ty.def.half * 2 + 0.5).setPosition(0, 0.045, 0)));
      const h = c.ty.def.half, fx = -Math.sin(c.th), fz = -Math.cos(c.th);
      this.beams.setMatrixAt(c.k, beamMatrix(c.x + fx * h, 0.55, c.z + fz * h, fx, -0.06, fz, 15, 3));
      this.beams.setMatrixAt(total + c.k, beamMatrix(c.x - fx * (h + 0.1), 0.6, c.z - fz * (h + 0.1), -fx, 0, -fz, 5, 1.5));
    }
    for (const ty of this.types) for (const im of ty.meshes) im.instanceMatrix.needsUpdate = true;
    this.beams.instanceMatrix.needsUpdate = true; this.contact.instanceMatrix.needsUpdate = true;
    return hit;
  }
}
