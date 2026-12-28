import * as THREE from 'three';
import { beamGeometry, beamMaterial, beamMatrix } from './beams.js';

const VMAX = 42, VMAX_TURBO = 84, VREV = -11;   // m/s: 150 km/h normal, ~290 km/h con nitro
const NITRO_DRAIN = 0.16, NITRO_REGEN = 0.05;     // barra 0..1 por segundo (turbo ≈ 6 s de barra llena; recarga lenta ≈ 20 s)
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };   // m/s (≈150 km/h adelante)

// Auto del jugador (auto real con ruedas apoyadas en y=0) en conducción libre: rumbo θ (adelante = (-sinθ, -cosθ)), velocidad con signo, giro suavizado,
// inclinación lateral (banking) y colisiones suaves contra manzanas, medianas, Obelisco y bordes del circuito.
export class Car {
  constructor(scene) {
    this.mesh = new THREE.Group();
    this.model = new THREE.Group();          // se reemplaza por el GLB de Blender (useModel)
    this.mesh.add(this.model);
    this.position = this.mesh.position;
    this.nitro = 1; this.nitroLock = false; this.turbo = false; this.turboK = 0; this.drifting = false; this.slip = 0; this.course = 0;
    this.x = 0; this.z = 0; this.theta = 0; this.v = 0; this.steer = 0; this.omega = 0; this.t = 0; this.bumped = 0;
    this.wheels = []; this.rearZ = 1.4; this.track = 0.8; this.roll = 0; this.pitch = 0; this.acc = 0; this.pop = 0; this.turboPrev = false;
    // faros delanteros: SpotLight que ilumina el asfalto mojado adelante (sin sombras: barato)
    this.head = new THREE.SpotLight(0xfff0d8, 70, 38, 0.52, 0.65, 1.4); this.head.position.set(0, 0.75, -1.6);
    this.head.target.position.set(0, 0, -14); this.mesh.add(this.head, this.head.target);
    this.tailLight = new THREE.PointLight(0xff1830, 4, 8, 2); this.tailLight.position.set(0, 0.7, 2.6); this.mesh.add(this.tailLight);   // resplandor rojo trasero
    // conos volumétricos de los faros y de las luces traseras
    const beam = (color, intensity, ...args) => {
      const b = new THREE.Mesh(beamGeometry, beamMaterial({ color, intensity }));
      b.matrixAutoUpdate = false; b.matrix.copy(beamMatrix(...args)); b.frustumCulled = false; this.mesh.add(b);
    };
    for (const x of [-0.55, 0.55]) beam([0.7, 0.95, 1], 0.12, x, 0.6, -2.2, 0, -0.05, -1, 20, 3.0);
    beam([1, 0.08, 0.12], 0.4, 0, 0.65, 2.25, 0, 0, 1, 4, 1.8);
    scene.add(this.mesh);
    this.setPose(0, 0, 0);
  }
  // Reemplaza el modelo por el GLB de Blender (frente -Z, neumáticos exactamente en y=0, escala 1).
  // Las ruedas (wheel_fl/fr/rl/rr, pivote en el eje) quedan fijas al piso y sólo giran/doblan; la carrocería cuelga de un
  // grupo `body` que se inclina levemente (suspensión: balanceo en curvas, cabeceo al acelerar/frenar).
  useModel(root) {
    if (!root) return;
    const m = root.clone(true);
    this.mats = {}; this.orig = {};
    m.traverse(o => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      const n = o.material.name; this.mats[n] = o.material; this.orig[n] = { c: o.material.color.clone(), e: o.material.emissive?.clone() };
      if (n.startsWith('emit_')) o.material.toneMapped = false;
      o.frustumCulled = false;
    });
    this.mesh.remove(this.model);
    const body = new THREE.Group(); body.position.y = 0.45;
    const wheels = [];
    for (const n of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) {
      const w = m.getObjectByName(n); if (!w) continue;
      const bb = new THREE.Box3().setFromObject(w);
      w.rotation.order = 'YXZ';
      wheels.push({ node: w, r: (bb.max.y - bb.min.y) / 2, front: n.startsWith('wheel_f'), spin: 0, y0: w.position.y, z: w.position.z, x: w.position.x });
    }
    for (const c of [...m.children]) if (!wheels.some(w => w.node === c)) { c.position.y -= 0.45; body.add(c); }
    m.add(body);
    this.body = body; this.wheels = wheels; this.model = m;
    const rear = wheels.filter(w => !w.front); this.rearZ = rear.length ? rear[0].z : 1.4; this.track = rear.length ? Math.abs(rear[0].x) : 0.8;
    const em = n => this.mats[n];
    this.model.userData = { head: em('emit_head'), tail: em('emit_tail'), brake: em('emit_brake'), amber: em('emit_amber'),
      base: { head: em('emit_head')?.emissiveIntensity ?? 3, tail: em('emit_tail')?.emissiveIntensity ?? 2.6, brake: em('emit_brake')?.emissiveIntensity ?? 1.2, amber: em('emit_amber')?.emissiveIntensity ?? 2.5 } };
    this.mesh.add(m);
    this.glb = true;
    this.onModel?.(this);   // el sistema de daño re-enlaza las piezas del nuevo modelo
  }
  setPose(x, z, theta) {
    this.x = x; this.z = z; this.theta = theta; this.course = theta; this.slip = 0; this.v = 0; this.steer = 0; this.omega = 0;
    this.mesh.position.set(x, 0, z); this.mesh.rotation.y = theta; this.acc = 0;
  }
  get forward() { return [-Math.sin(this.theta), -Math.cos(this.theta)]; }
  // choque con un vehículo/obstáculo: empuja y quita velocidad según el ángulo de impacto
  bump(nx, nz, force = 1, extra = 0) {
    const [ffx, ffz] = this.forward; this.onImpact?.(nx, nz, Math.max(0, -this.v * (ffx * nx + ffz * nz)), extra);   // daño: velocidad hacia la superficie
    const [fx, fz] = this.forward, along = Math.abs(fx * nx + fz * nz);
    this.v *= 1 - Math.min(0.75, 0.5 * along * force);
    this.bumped = Math.max(this.bumped, Math.min(1, Math.abs(this.v) / 15 + 0.2));
  }
  // in: {throttle, brake, steer(-1..1, + = izquierda)}; collide(p, r) → normal | null
  update(dt, input, collide, throttleOn = input.throttle) {
    this.t += dt;
    const brakeOn = input.brake;
    // nitro (Shift): consume la barra, que se recarga lento y más rápido derrapando o rozando autos de tráfico
    if (this.nitroLock && this.nitro > 0.15) this.nitroLock = false;
    this.turbo = !!input.turbo && !this.nitroLock && this.nitro > 0;
    if (this.turbo) { throttleOn = true; this.nitro -= NITRO_DRAIN * dt; if (this.nitro <= 0) { this.nitro = 0; this.nitroLock = true; this.turbo = false; } }
    else this.nitro = Math.min(1, this.nitro + NITRO_REGEN * dt);
    this.turboK += ((this.turbo ? 1 : 0) - this.turboK) * Math.min(1, 5 * dt);
    const vmax = this.turbo ? VMAX_TURBO : VMAX;
    if (throttleOn) this.v += (this.v < 0 ? 40 : (this.turbo ? 60 : 24) * Math.max(0.1, 1 - this.v / vmax)) * dt;
    if (brakeOn) this.v -= (this.v > 0.5 ? 42 : 14) * dt;
    if (!throttleOn && !brakeOn) this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), 4 * dt);
    this.v *= Math.exp(-0.05 * dt);
    if (!this.turbo && this.v > VMAX) this.v = Math.max(VMAX, this.v - 14 * dt);
    this.v = THREE.MathUtils.clamp(this.v, VREV, VMAX_TURBO);
    // drift (Espacio): la cola se desliza; el rumbo (theta) gira más que la trayectoria (course) que se agarra lento
    this.drifting = !!input.drift && this.v > 11;
    this.steer += (input.steer - this.steer) * Math.min(1, 7 * dt);
    const sp = Math.abs(this.v), dir = this.v >= 0 ? 1 : -1;
    const targetOmega = this.steer * 1.75 * (this.drifting ? 1.5 : 1) * Math.min(1, sp / 7) / (1 + sp / (this.drifting ? 70 : 32)) * dir;
    this.omega += (targetOmega - this.omega) * Math.min(1, 9 * dt);
    this.theta += this.omega * dt;
    this.course += wrap(this.theta - this.course) * (1 - Math.exp(-(this.drifting ? 2.2 : 11) * dt));
    this.slip = THREE.MathUtils.clamp(wrap(this.theta - this.course), -0.95, 0.95); this.course = this.theta - this.slip;
    this.v *= Math.exp(-0.4 * Math.abs(this.slip) * dt);
    if (this.drifting && Math.abs(this.slip) > 0.15) this.nitro = Math.min(1, this.nitro + 0.14 * dt);
    this.x += -Math.sin(this.course) * this.v * dt; this.z += -Math.cos(this.course) * this.v * dt;
    const p = { x: this.x, z: this.z }, hit = collide(p, 1.5);
    if (hit) { this.x = p.x; this.z = p.z; this.bump(hit.nx, hit.nz); }
    this.bumped = Math.max(0, this.bumped - dt * 2.5);
    this.position.set(this.x, 0, this.z);
    this.mesh.rotation.y = this.theta;
    // ruedas: giro según la velocidad real (v / radio) y dirección de las delanteras según el volante
    const steerAng = this.steer * 0.5 * (1 - Math.min(0.6, sp / 90));
    for (const w of this.wheels) {
      w.spin += this.v * dt / w.r; w.node.rotation.x = -w.spin % (Math.PI * 2);
      if (w.front) w.node.rotation.y = steerAng;
    }
    // suspensión: balanceo hacia afuera de la curva, cabeceo atrás al acelerar y adelante al frenar
    const a = (this.v - (this.vPrev ?? this.v)) / Math.max(dt, 1e-3); this.vPrev = this.v;
    this.acc += (THREE.MathUtils.clamp(a, -40, 40) - this.acc) * Math.min(1, dt * 6);
    const rollT = THREE.MathUtils.clamp(-this.omega * 0.05 * Math.min(1, sp / 14) - this.slip * 0.04, -0.075, 0.075);
    const pitchT = THREE.MathUtils.clamp(this.acc * 0.0017, -0.045, 0.05);
    this.roll += (rollT - this.roll) * Math.min(1, dt * 7); this.pitch += (pitchT - this.pitch) * Math.min(1, dt * 7);
    if (this.body) { this.body.rotation.z = this.roll; this.body.rotation.x = this.pitch; }
    const braking = (brakeOn && this.v > 0.5) || this.drifting, ud = this.model.userData;
    this.tailLight.intensity += ((braking ? 12 : 3) - this.tailLight.intensity) * Math.min(1, dt * 12);
    // backfire: chisporroteo de escape al activar/soltar el turbo y esporádico mientras está activo
    if (this.turbo !== this.turboPrev) { this.pop = 1; this.turboPrev = this.turbo; }
    else if (this.turbo && Math.random() < dt * 3) this.pop = 1;
    if (this.glb) {
      if (ud.head) ud.head.emissiveIntensity = ud.base.head * (this.lk?.white ?? 1);
      if (ud.tail) ud.tail.emissiveIntensity = ud.base.tail * (this.lk?.tail ?? 1);
      if (ud.brake) ud.brake.emissiveIntensity = ud.base.brake * (braking ? 3.0 : 1) * (this.lk?.tail ?? 1);
      if (ud.amber) ud.amber.emissiveIntensity = ud.base.amber * (this.lk?.amber ?? 1);
      this.head.intensity = 70 * (this.lk?.white ?? 1);
    }
  }
}
