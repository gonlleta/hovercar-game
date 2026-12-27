import * as THREE from 'three';
import { LANES } from './car.js';
import { beamGeometry, beamMaterial, beamMatrix } from './beams.js';
import { bakeParts } from './models.js';
import { TRAFFIC_TYPES, litMaterial, glowMaterial } from './vehicles.js';
const COLORS = [0xff4f6a, 0xffb020, 0x7a5cff, 0x40d080, 0xff7a30, 0x30a0ff].map(c => new THREE.Color(c));
const COUNT = 15;

// Tráfico instanciado: por tipo de vehículo hay 2 InstancedMesh (carrocería + brillos).
export class Traffic {
  constructor(scene) {
    this.scene = scene;
    this.types = TRAFFIC_TYPES.map(make => {
      const { lit, glow } = make();
      const n = Math.ceil(COUNT / TRAFFIC_TYPES.length);
      const l = new THREE.InstancedMesh(lit, litMaterial(), n);
      const g = new THREE.InstancedMesh(glow, glowMaterial(), n);
      l.setColorAt(0, COLORS[0]);
      for (const m of [l, g]) { m.frustumCulled = false; m.count = 0; scene.add(m); }
      return { l, g, parts: [{ im: l }, { im: g }], tint: l, cars: [] };
    });
    // focos (primeras COUNT instancias, hacia delante) y resplandor de luces traseras (siguientes COUNT, hacia atrás)
    this.beams = new THREE.InstancedMesh(beamGeometry, beamMaterial({ intensity: 0.3 }), COUNT * 2);
    for (let i = 0; i < COUNT; i++) { this.beams.setColorAt(i, new THREE.Color(1, 0.92, 0.75)); this.beams.setColorAt(COUNT + i, new THREE.Color(1, 0.08, 0.12)); }
    this.beams.frustumCulled = false; scene.add(this.beams);
    this.cars = [];
    for (let i = 0; i < COUNT; i++) {
      const t = this.types[i % this.types.length];
      const car = { type: t, slot: t.cars.length, x: 0, y: 0.35, z: 0, speed: 0 };
      t.cars.push(car); this.cars.push(car);
      this.respawn(car, -80 - i * 35);
    }
    this.t = 0;
  }
  // Sustituye los vehículos procedurales por los GLB de Blender (sedán y furgoneta), una InstancedMesh por material.
  useModels(sedan, van) {
    const roots = [sedan, van];
    if (!roots.every(Boolean)) return;
    for (const t of this.types) for (const p of t.parts) { p.im.parent?.remove(p.im); p.im.dispose(); }
    const n = Math.ceil(COUNT / 2);
    this.types = roots.map((root, i) => {
      const parts = bakeParts(root).map(p => {
        const paint = p.name === 'paint';
        if (paint) { p.material.color.set(0xffffff); }
        const im = new THREE.InstancedMesh(p.geometry, p.material, n);
        if (paint) im.setColorAt(0, COLORS[0]);
        im.frustumCulled = false; im.count = 0; this.scene.add(im);
        return { im, paint };
      });
      return { parts, tint: parts.find(p => p.paint)?.im, half: i ? 2.65 : 2.4, cars: [] };
    });
    this.cars = [];
    for (let i = 0; i < COUNT; i++) {
      const t = this.types[i % 2];
      const car = { type: t, slot: t.cars.length, x: 0, y: 0.35, z: 0, speed: 0 };
      t.cars.push(car); this.cars.push(car);
      this.respawn(car, -80 - i * 35);
    }
  }
  respawn(c, z) {
    for (let tries = 0; tries < 10; tries++) {
      const x = LANES[(Math.random() * LANES.length) | 0];
      const zz = z - Math.random() * 60;
      c.x = x; c.z = zz;
      if (!this.cars.some(o => o !== c && Math.abs(o.x - x) < 1 && Math.abs(o.z - zz) < 25)) break;
    }
    c.speed = 60 + Math.random() * 15; // km/h, siempre menor al mínimo del jugador
    if (c.type.tint) {
      c.type.tint.setColorAt(c.slot, COLORS[(Math.random() * COLORS.length) | 0]);
      c.type.tint.instanceColor.needsUpdate = true;
    }
  }
  // devuelve true si hubo colisión
  update(dt, playerKmh, player) {
    this.t += dt;
    let hit = false;
    const m = new THREE.Matrix4();
    for (let k = 0; k < this.cars.length; k++) {
      const c = this.cars[k];
      c.z += (playerKmh - c.speed) / 3.6 * dt;
      if (Math.abs(c.z) < 4 && Math.abs(c.x - player.position.x) < 1.8) { hit = true; this.respawn(c, -300); }
      else if (c.z > 20) this.respawn(c, -300);
      m.makeTranslation(c.x, 0.35 + Math.sin(this.t * 3 + c.slot) * 0.05, c.z);
      for (const p of c.type.parts) p.im.setMatrixAt(c.slot, m);
      const h = c.type.half || 2.3;
      this.beams.setMatrixAt(k, beamMatrix(c.x, 0.55, c.z - h, 0, -0.06, -1, 15, 3));
      this.beams.setMatrixAt(COUNT + k, beamMatrix(c.x, 0.6, c.z + h + 0.1, 0, 0, 1, 5, 1.5));
    }
    this.beams.instanceMatrix.needsUpdate = true;
    for (const t of this.types) {
      for (const p of t.parts) { p.im.count = t.cars.length; p.im.instanceMatrix.needsUpdate = true; }
    }
    return hit;
  }
}
