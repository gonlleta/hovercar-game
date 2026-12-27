import * as THREE from 'three';
import { LANES } from './car.js';
import { TRAFFIC_TYPES, litMaterial, glowMaterial } from './vehicles.js';
const COLORS = [0xff4f6a, 0xffb020, 0x7a5cff, 0x40d080, 0xff7a30, 0x30a0ff].map(c => new THREE.Color(c));
const COUNT = 15;

// Tráfico instanciado: por tipo de vehículo hay 2 InstancedMesh (carrocería + brillos).
export class Traffic {
  constructor(scene) {
    this.types = TRAFFIC_TYPES.map(make => {
      const { lit, glow } = make();
      const n = Math.ceil(COUNT / TRAFFIC_TYPES.length);
      const l = new THREE.InstancedMesh(lit, litMaterial(), n);
      const g = new THREE.InstancedMesh(glow, glowMaterial(), n);
      l.setColorAt(0, COLORS[0]);
      for (const m of [l, g]) { m.frustumCulled = false; m.count = 0; scene.add(m); }
      return { l, g, cars: [] };
    });
    this.cars = [];
    for (let i = 0; i < COUNT; i++) {
      const t = this.types[i % this.types.length];
      const car = { type: t, slot: t.cars.length, x: 0, y: 0.35, z: 0, speed: 0 };
      t.cars.push(car); this.cars.push(car);
      this.respawn(car, -80 - i * 35);
    }
    this.t = 0;
  }
  respawn(c, z) {
    for (let tries = 0; tries < 10; tries++) {
      const x = LANES[(Math.random() * LANES.length) | 0];
      const zz = z - Math.random() * 60;
      c.x = x; c.z = zz;
      if (!this.cars.some(o => o !== c && Math.abs(o.x - x) < 1 && Math.abs(o.z - zz) < 25)) break;
    }
    c.speed = 60 + Math.random() * 15; // km/h, siempre menor al mínimo del jugador
    c.type.l.setColorAt(c.slot, COLORS[(Math.random() * COLORS.length) | 0]);
    c.type.l.instanceColor.needsUpdate = true;
  }
  // devuelve true si hubo colisión
  update(dt, playerKmh, player) {
    this.t += dt;
    let hit = false;
    const m = new THREE.Matrix4();
    for (const c of this.cars) {
      c.z += (playerKmh - c.speed) / 3.6 * dt;
      if (Math.abs(c.z) < 4 && Math.abs(c.x - player.position.x) < 1.8) { hit = true; this.respawn(c, -300); }
      else if (c.z > 20) this.respawn(c, -300);
      m.makeTranslation(c.x, 0.35 + Math.sin(this.t * 3 + c.slot) * 0.05, c.z);
      c.type.l.setMatrixAt(c.slot, m); c.type.g.setMatrixAt(c.slot, m);
    }
    for (const t of this.types) {
      t.l.count = t.g.count = t.cars.length;
      t.l.instanceMatrix.needsUpdate = t.g.instanceMatrix.needsUpdate = true;
    }
    return hit;
  }
}
