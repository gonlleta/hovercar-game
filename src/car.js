import * as THREE from 'three';
import { box, cyl, ring, merge, glowColor, litMaterial, glowMaterial } from './vehicles.js';
export const LANES = [-4.5, -1.5, 1.5, 4.5];

const BODY = new THREE.Color(0.85, 0.9, 1), DARK = new THREE.Color(0.03, 0.04, 0.09), METAL = new THREE.Color(0.25, 0.27, 0.35);

// Hovercar del jugador: 3 meshes fusionados (carrocería, brillos, barra de freno).
function buildPlayerModel() {
  const cy = glowColor(0x30e0ff, 2), mg = glowColor(0xff40d0, 2);
  const lit = merge([
    box(1.8, 0.45, 4, [0, 0.5, 0], BODY),
    box(1.2, 0.28, 1.7, [0, 0.43, -2.5], BODY, [0.14, 0, 0]),
    box(1.1, 0.38, 1.5, [0, 0.9, 0.3], DARK),
    // spoiler trasero
    box(1.9, 0.07, 0.5, [0, 1.05, 1.9], METAL),
    box(0.08, 0.35, 0.3, [-0.6, 0.85, 1.85], METAL),
    box(0.08, 0.35, 0.3, [0.6, 0.85, 1.85], METAL),
    // estabilizadores laterales
    box(0.35, 0.22, 2.6, [-1.5, 0.38, 0.3], METAL),
    box(0.35, 0.22, 2.6, [1.5, 0.38, 0.3], METAL),
    box(0.7, 0.07, 1.1, [-1.15, 0.5, 0.6], METAL),
    box(0.7, 0.07, 1.1, [1.15, 0.5, 0.6], METAL),
    box(0.06, 0.5, 0.9, [-1.62, 0.7, 1.3], METAL),
    box(0.06, 0.5, 0.9, [1.62, 0.7, 1.3], METAL),
    // carcasas de turbinas circulares
    cyl(0.34, 0.38, 0.7, [-0.8, 0.45, 2.1], METAL),
    cyl(0.34, 0.38, 0.7, [0.8, 0.45, 2.1], METAL),
  ]);
  const glow = merge([
    ring(0.28, 0.05, [-0.8, 0.45, 2.46], cy), ring(0.28, 0.05, [0.8, 0.45, 2.46], cy),
    ring(0.16, 0.04, [-0.8, 0.45, 2.44], cy), ring(0.16, 0.04, [0.8, 0.45, 2.44], cy),
    cyl(0.1, 0.1, 0.04, [-0.8, 0.45, 2.44], glowColor(0xffffff, 2.5)),
    cyl(0.1, 0.1, 0.04, [0.8, 0.45, 2.44], glowColor(0xffffff, 2.5)),
    box(1.5, 0.06, 3.4, [0, 0.2, 0], cy),
    box(0.05, 0.05, 3.4, [-0.93, 0.55, 0], cy), box(0.05, 0.05, 3.4, [0.93, 0.55, 0], cy),
    box(0.4, 0.05, 0.1, [-1.5, 0.38, -1.05], mg), box(0.4, 0.05, 0.1, [1.5, 0.38, -1.05], mg),
  ]);
  const tail = box(1.0, 0.09, 0.06, [0, 0.62, 2.03], new THREE.Color(1, 1, 1));
  const g = new THREE.Group();
  const litM = litMaterial(), glowM = glowMaterial(), tailM = new THREE.MeshBasicMaterial({ vertexColors: true });
  tailM.color.setRGB(2.2, 0.1, 0.2);
  g.add(new THREE.Mesh(lit, litM), new THREE.Mesh(glow, glowM), new THREE.Mesh(tail, tailM));
  g.userData = { glowM, tailM };
  return g;
}

export class Car {
  constructor(scene) {
    this.mesh = new THREE.Group();
    this.model = buildPlayerModel();
    this.mesh.add(this.model);
    this.position = this.mesh.position;
    this.lane = 1; this.x = LANES[1]; this.vx = 0; this.t = 0;
    scene.add(this.mesh);
  }
  changeLane(d) { this.lane = Math.max(0, Math.min(LANES.length - 1, this.lane + d)); }
  update(dt, throttle = 0, braking = false) {
    this.t += dt;
    const target = LANES[this.lane];
    this.vx += ((target - this.x) * 60 - this.vx * 12) * dt;
    this.x += this.vx * dt;
    this.position.x = this.x;
    this.position.y = 0.35 + Math.sin(this.t * 3) * 0.06;
    const roll = -THREE.MathUtils.clamp(this.vx * 0.05, -0.45, 0.45);
    this.model.rotation.z += (roll - this.model.rotation.z) * Math.min(1, dt * 10);
    this.model.rotation.y = -this.vx * 0.02;
    const { glowM, tailM } = this.model.userData;
    glowM.color.setScalar(1 + throttle * 0.8 + Math.sin(this.t * 25) * 0.05);
    tailM.color.setRGB(braking ? 5 : 2.2, braking ? 0.2 : 0.1, braking ? 0.3 : 0.2);
  }
}
