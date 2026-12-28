import * as THREE from 'three';
import { box, cyl, ring, merge, glowColor } from './vehicles.js';
import { beamGeometry, beamMaterial, beamMatrix } from './beams.js';
import { paintMaterial, matteMaterial, mechMaterial, vehicleGlowMaterial } from './materials.js';

const BODY = new THREE.Color(0.85, 0.9, 1), MATTE = new THREE.Color(0.1, 0.11, 0.14), MECH = new THREE.Color(0.6, 0.62, 0.68);

// Hovercar del jugador: carrocería metálica con clearcoat, paneles mate, mecánica cepillada, brillos y barra de freno.
function buildPlayerModel() {
  const cy = glowColor(0x30e0ff, 2.3), mg = glowColor(0xff40d0, 3);
  const paint = merge([
    box(1.8, 0.45, 4, [0, 0.5, 0], BODY),
    box(1.2, 0.28, 1.7, [0, 0.43, -2.5], BODY, [0.14, 0, 0]),
  ]);
  const matte = merge([
    box(1.1, 0.38, 1.5, [0, 0.9, 0.3], new THREE.Color(0.03, 0.04, 0.09)),
    box(1.9, 0.07, 0.5, [0, 1.05, 1.9], MATTE),
    box(0.08, 0.35, 0.3, [-0.6, 0.85, 1.85], MATTE), box(0.08, 0.35, 0.3, [0.6, 0.85, 1.85], MATTE),
    // estabilizadores laterales
    box(0.35, 0.22, 2.6, [-1.5, 0.38, 0.3], MATTE), box(0.35, 0.22, 2.6, [1.5, 0.38, 0.3], MATTE),
    box(0.7, 0.07, 1.1, [-1.15, 0.5, 0.6], MATTE), box(0.7, 0.07, 1.1, [1.15, 0.5, 0.6], MATTE),
    box(0.06, 0.5, 0.9, [-1.62, 0.7, 1.3], MATTE), box(0.06, 0.5, 0.9, [1.62, 0.7, 1.3], MATTE),
  ]);
  const mechParts = [];
  for (const tx of [-0.8, 0.8]) {
    mechParts.push(cyl(0.34, 0.38, 0.7, [tx, 0.45, 2.1], MECH));
    for (let i = 0; i < 8; i++) { // álabes de la turbina
      const a = i / 8 * Math.PI * 2;
      mechParts.push(box(0.035, 0.2, 0.05, [tx + Math.cos(a) * 0.14, 0.45 + Math.sin(a) * 0.14, 2.42], MECH, [0, 0, a - Math.PI / 2 + 0.35]));
    }
    for (let i = 0; i < 10; i++) { // tornillos del aro
      const a = i / 10 * Math.PI * 2;
      mechParts.push(cyl(0.022, 0.022, 0.06, [tx + Math.cos(a) * 0.36, 0.45 + Math.sin(a) * 0.36, 2.44], MECH));
    }
  }
  const mech = merge(mechParts);
  const glow = merge([
    ring(0.28, 0.05, [-0.8, 0.45, 2.46], cy), ring(0.28, 0.05, [0.8, 0.45, 2.46], cy),
    cyl(0.07, 0.07, 0.04, [-0.8, 0.45, 2.46], glowColor(0xffffff, 1.6)), cyl(0.07, 0.07, 0.04, [0.8, 0.45, 2.46], glowColor(0xffffff, 4)),
    box(1.5, 0.06, 3.4, [0, 0.2, 0], cy),
    box(0.05, 0.05, 3.4, [-0.93, 0.55, 0], cy), box(0.05, 0.05, 3.4, [0.93, 0.55, 0], cy),
    box(0.4, 0.05, 0.1, [-1.5, 0.38, -1.05], mg), box(0.4, 0.05, 0.1, [1.5, 0.38, -1.05], mg),
  ]);
  const tail = box(1.0, 0.09, 0.06, [0, 0.62, 2.03], new THREE.Color(1, 1, 1));
  const g = new THREE.Group();
  const glowM = vehicleGlowMaterial(), tailM = vehicleGlowMaterial();
  tailM.color.setRGB(3.2, 0.1, 0.2);
  g.add(new THREE.Mesh(paint, paintMaterial()), new THREE.Mesh(matte, matteMaterial()), new THREE.Mesh(mech, mechMaterial()),
    new THREE.Mesh(glow, glowM), new THREE.Mesh(tail, tailM));
  g.userData = { glowM, tailM };
  return g;
}

const VMAX = 42, VMAX_TURBO = 84, VREV = -11;   // m/s: 150 km/h normal, ~290 km/h con nitro
const NITRO_DRAIN = 0.16, NITRO_REGEN = 0.05;     // barra 0..1 por segundo (turbo ≈ 6 s de barra llena; recarga lenta ≈ 20 s)
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };   // m/s (≈150 km/h adelante)

// Auto del jugador en conducción libre: rumbo θ (adelante = (-sinθ, -cosθ)), velocidad con signo, giro suavizado,
// inclinación lateral (banking) y colisiones suaves contra manzanas, medianas, Obelisco y bordes del circuito.
export class Car {
  constructor(scene) {
    this.mesh = new THREE.Group();
    this.model = buildPlayerModel();
    this.mesh.add(this.model);
    this.position = this.mesh.position;
    this.nitro = 1; this.nitroLock = false; this.turbo = false; this.turboK = 0; this.drifting = false; this.slip = 0; this.course = 0;
    this.x = 0; this.z = 0; this.theta = 0; this.v = 0; this.steer = 0; this.omega = 0; this.t = 0; this.bumped = 0;
    this.light = new THREE.PointLight(0x30e0ff, 18, 16, 2); this.light.position.set(0, 0.6, 0); this.mesh.add(this.light);
    this.tailLight = new THREE.PointLight(0xff1830, 5, 9, 2); this.tailLight.position.set(0, 0.7, 3.2); this.mesh.add(this.tailLight); // resplandor rojo trasero
    // faros delanteros y resplandor trasero (conos volumétricos)
    const beam = (color, intensity, ...args) => {
      const b = new THREE.Mesh(beamGeometry, beamMaterial({ color, intensity }));
      b.matrixAutoUpdate = false; b.matrix.copy(beamMatrix(...args)); b.frustumCulled = false; this.mesh.add(b);
    };
    for (const x of [-0.55, 0.55]) beam([0.7, 0.95, 1], 0.14, x, 0.55, -2.3, 0, -0.05, -1, 22, 3.4);
    beam([1, 0.08, 0.12], 0.5, 0, 0.65, 2.1, 0, 0, 1, 5, 2);
    scene.add(this.mesh);
    this.setPose(0, 0, 0);
  }
  // Reemplaza el modelo procedural por el GLB de Blender (frente -Z, base en y=0, ~4.4 m)
  useModel(root) {
    if (!root) return;
    const m = root.clone(true);
    const emit = {}; this.mats = {}; this.orig = {};
    m.traverse(o => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      const n = o.material.name; this.mats[n] = o.material; this.orig[n] = { c: o.material.color.clone(), e: o.material.emissive?.clone() };
      if (n.startsWith('emit_')) { o.material.toneMapped = false; emit[n] = o.material; }
      o.frustumCulled = false;
    });
    this.mesh.remove(this.model);
    m.position.y = 0.05;
    this.model = m;
    this.model.userData = { amber: emit.emit_amber, tail: emit.emit_tail, base: { amber: emit.emit_amber?.emissiveIntensity ?? 6, tail: emit.emit_tail?.emissiveIntensity ?? 8 } };
    this.mesh.add(m);
    this.tailLight.position.set(0, 0.7, 2.4);
    this.glb = true;
    this.onModel?.(this);   // el sistema de daño re-enlaza las piezas del nuevo modelo
  }
  // Llamas de nitro modeladas en Blender (nitro_flame.glb): una por turbina, aditivas y con degradado
  // brillante en la boquilla -> transparente en la punta. Escala/parpadeo según turboK.
  useFlame(root) {
    if (!root) return;
    this.flames = [];
    const gain = { flame_outer: 0.9, flame_mid: 0.95, flame_core: 1.0, flame_diamond: 1.0 };
    for (const side of [-1, 1]) {
      const f = root.clone(true);
      f.traverse(o => {
        if (!o.isMesh) return;
        const base = o.material.emissive?.clone() ?? new THREE.Color(1, 0.5, 0.1), g = gain[o.material.name] ?? 1;
        o.geometry = o.geometry.clone();
        const pos = o.geometry.attributes.position, col = new Float32Array(pos.count * 4);
        let zmax = 0.001; for (let i = 0; i < pos.count; i++) zmax = Math.max(zmax, pos.getZ(i));
        for (let i = 0; i < pos.count; i++) {
          const k = Math.pow(1 - pos.getZ(i) / zmax, 1.3);
          col.set([base.r * g, base.g * g, base.b * g, k], i * 4);
        }
        o.geometry.setAttribute('color', new THREE.BufferAttribute(col, 4));
        o.material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
        o.material.opacity = 0.9; o.frustumCulled = false;
      });
      f.userData.side = side; f.position.set(side * 0.52, 0.45, 2.25); f.visible = false; f.userData.ph = Math.random() * 6;
      this.mesh.add(f); this.flames.push(f);
    }
  }
  setNozzle(x, y, z) { for (const f of this.flames || []) f.position.set(f.userData.side * x, y, z); }
  updateFlame() {
    if (!this.flames) return;
    const k = this.turboK, show = k > 0.03;
    for (const f of this.flames) {
      f.visible = show && this.model.visible;
      if (!show) continue;
      const fl = 1 + 0.12 * Math.sin(this.t * 41 + f.userData.ph) + 0.06 * Math.sin(this.t * 73 + f.userData.ph * 2);
      f.scale.set(0.6 + 0.5 * k, 0.6 + 0.5 * k, k * fl * 1.1);
    }
  }
  setPose(x, z, theta) {
    this.x = x; this.z = z; this.theta = theta; this.course = theta; this.slip = 0; this.v = 0; this.steer = 0; this.omega = 0;
    this.mesh.position.set(x, 0.35, z); this.mesh.rotation.y = theta;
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
    this.position.set(this.x, 0.35 + Math.sin(this.t * 3) * 0.06, this.z);
    this.mesh.rotation.y = this.theta;
    // banking: se inclina hacia adentro de la curva; leve guiñada visual extra
    const roll = THREE.MathUtils.clamp(this.omega * 0.2 * Math.min(1, sp / 14), -0.38, 0.38);
    this.model.rotation.z += (roll - this.model.rotation.z) * Math.min(1, dt * 10);
    this.model.rotation.y = -this.omega * 0.05;
    const braking = brakeOn && this.v > 0.5, ud = this.model.userData;
    this.tailLight.intensity += ((braking ? 16 : 5) - this.tailLight.intensity) * Math.min(1, dt * 12);
    const thr = throttleOn ? 1 : 0;
    this.updateFlame();
    if (this.glb) {
      if (ud.amber) ud.amber.emissiveIntensity = ud.base.amber * (1 + thr * 0.8 + this.turboK * 1.1 + Math.sin(this.t * 25) * 0.05) * (this.lk?.amber ?? 1);
      if (ud.tail) ud.tail.emissiveIntensity = ud.base.tail * (braking ? 1.8 : 1) * (this.lk?.tail ?? 1);
      return;
    }
    ud.glowM.color.setScalar(1 + thr * 0.8 + Math.sin(this.t * 25) * 0.05);
    ud.tailM.color.setRGB(braking ? 6 : 3.2, braking ? 0.2 : 0.1, braking ? 0.3 : 0.2);
  }
}
