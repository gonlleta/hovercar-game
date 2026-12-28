import * as THREE from 'three';
import { upgradeCarMaterials } from './carmaterials.js';
import { needsPrep, prepareExternalCar, finishPrepared } from './carprep.js';
import { contactMaterial, contactGeometry } from './contact.js';
import { beamGeometry, beamMaterial, beamMatrix } from './beams.js';

const VMAX = 42, VMAX_TURBO = 84, VREV = -11;   // m/s: 150 km/h normal, ~290 km/h con nitro
// Dinámica (asfalto mojado): masa ~1500 kg, caja de 6 marchas, tracción trasera. MU = coeficiente de fricción de neumático en mojado.
const G = 9.81, MU = 0.8, WHEELBASE = 2.7;
const GEAR_UP = [55, 95, 140, 190, 240, 400];      // km/h donde termina cada marcha
const GEAR_A = [8.6, 6.9, 5.3, 4.1, 3.1, 2.3];     // aceleración pico por marcha (m/s²)
const clampN = (x, a, b) => Math.max(a, Math.min(b, x));
const NITRO_DRAIN = 0.16, NITRO_REGEN = 0.05;     // barra 0..1 por segundo (turbo ≈ 6 s de barra llena; recarga lenta ≈ 20 s)
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };   // m/s (≈150 km/h adelante)

// Auto del jugador (auto real con ruedas apoyadas en y=0) en conducción libre: rumbo θ (adelante = (-sinθ, -cosθ)), velocidad con signo, giro suavizado,
// inclinación lateral (banking) y colisiones suaves contra manzanas, medianas, Obelisco y bordes del circuito.
// Normaliza modelos externos (p.ej. descargados de Sketchfab): largo 4.4 m, frente hacia -Z, neumáticos apoyados en y=0.
// Si el modelo ya viene de Blender (userData.hcNormalized o largo ~4.4 m) no se toca.
function normalizeModel(m) {
  const bb = new THREE.Box3().setFromObject(m), sz = bb.getSize(new THREE.Vector3());
  if (sz.x > sz.z * 1.3) { const g = new THREE.Group(); m.rotation.y = Math.PI / 2; g.add(m); g.updateMatrixWorld(true); m = g; }   // largo sobre X -> sobre Z
  const b2 = new THREE.Box3().setFromObject(m), s2 = b2.getSize(new THREE.Vector3());
  if (Math.abs(s2.z - 4.4) > 0.6 && s2.z > 0.5) { const k = 4.4 / s2.z; m.scale.multiplyScalar(k); m.updateMatrixWorld(true); }
  const b3 = new THREE.Box3().setFromObject(m);
  if (Math.abs(b3.min.y) > 0.02) { m.position.y -= b3.min.y; m.updateMatrixWorld(true); }
  return m;
}
// Busca una rueda por nombre exacto o por patrones comunes (front_left, FL, wheel.001...) para modelos no generados por Blender
const WHEEL_RX = { wheel_fl: /(wheel|tire|tyre|rim).*(fl|front.?left|lf)\b/i, wheel_fr: /(wheel|tire|tyre|rim).*(fr|front.?right|rf)\b/i, wheel_rl: /(wheel|tire|tyre|rim).*(rl|rear.?left|lr|back.?left)\b/i, wheel_rr: /(wheel|tire|tyre|rim).*(rr|rear.?right|back.?right)\b/i };
function findWheel(m, n) {
  let w = m.getObjectByName(n); if (w) return w;
  m.traverse(o => { if (!w && o.name && WHEEL_RX[n].test(o.name)) w = o; });
  return w;
}

export class Car {
  constructor(scene) {
    this.mesh = new THREE.Group();
    this.model = new THREE.Group();          // se reemplaza por el GLB de Blender (useModel)
    this.mesh.add(this.model);
    this.position = this.mesh.position;
    this.nitro = 1; this.nitroLock = false; this.turbo = false; this.turboK = 0; this.drifting = false; this.slip = 0; this.course = 0;
    this.x = 0; this.z = 0; this.theta = 0; this.v = 0; this.steer = 0; this.omega = 0; this.t = 0; this.bumped = 0;
    this.engineOn = true; this.thrK = 0; this.gear = 1; this.shiftT = 0; this.brakeK = 0; this.tl = 0; this.latAcc = 0; this.rv = 0; this.pv = 0; this.bounce = 0; this.bv = 0; this.bumpT = 1;
    this.wheels = []; this.rearZ = 1.4; this.track = 0.8; this.roll = 0; this.pitch = 0; this.acc = 0; this.pop = 0; this.turboPrev = false;
    // faros delanteros: SpotLight que ilumina el asfalto mojado adelante (sin sombras: barato)
    this.head = new THREE.SpotLight(0xfff0d8, 38, 38, 0.52, 0.65, 1.4); this.head.position.set(0, 0.75, -1.6);
    this.head.position.set(0, 0.7, -2.5); this.head.target.position.set(0, 0, -14);
    this.head.castShadow = true; this.head.shadow.mapSize.set(1024, 1024); this.head.shadow.camera.near = 0.4; this.head.shadow.camera.far = 40; this.head.shadow.bias = -0.0006; this.head.shadow.normalBias = 0.03;
    // sombra de contacto bajo el chasis
    this.contact = new THREE.Mesh(contactGeometry(), contactMaterial(0.8)); this.contact.scale.set(2.5, 1, 5.4); this.contact.position.y = 0.045; this.contact.renderOrder = 1; this.mesh.add(this.contact); this.mesh.add(this.head, this.head.target);
    this.tailLight = new THREE.PointLight(0xff1830, 4, 8, 2); this.tailLight.position.set(0, 0.7, 2.6); this.mesh.add(this.tailLight);   // resplandor rojo trasero
    // conos volumétricos de los faros y de las luces traseras
    const beam = (color, intensity, ...args) => {
      const b = new THREE.Mesh(beamGeometry, beamMaterial({ color, intensity }));
      b.matrixAutoUpdate = false; b.matrix.copy(beamMatrix(...args)); b.frustumCulled = false; this.mesh.add(b);
    };
    for (const x of [-0.55, 0.55]) beam([0.8, 0.9, 1], 0.045, x, 0.6, -2.2, 0, -0.05, -1, 20, 3.0);
    beam([1, 0.08, 0.12], 0.16, 0, 0.65, 2.25, 0, 0, 1, 4, 1.8);
    scene.add(this.mesh);
    this.setPose(0, 0, 0);
  }
  // Reemplaza el modelo por el GLB de Blender (frente -Z, neumáticos exactamente en y=0, escala 1).
  // Las ruedas (wheel_fl/fr/rl/rr, pivote en el eje) quedan fijas al piso y sólo giran/doblan; la carrocería cuelga de un
  // grupo `body` que se inclina levemente (suspensión: balanceo en curvas, cabeceo al acelerar/frenar).
  useModel(root) {
    if (!root) return;
    // modelos externos (sin ruedas separadas ni piezas nombradas) se adaptan primero; los de Blender sólo se normalizan
    const ext = needsPrep(root), m = ext ? prepareExternalCar(root) : normalizeModel(root.clone(true));
    upgradeCarMaterials(m); if (ext) finishPrepared(m);   // MeshPhysicalMaterial: clearcoat, vidrio, caucho, discos... (un material por original, compartido entre mallas)
    this.mats = {}; this.orig = {};
    m.traverse(o => {
      if (!o.isMesh) return;
      const n = o.material.name; this.mats[n] = o.material; this.orig[n] = { c: o.material.color.clone(), e: o.material.emissive?.clone() };
      if (n.startsWith('emit_') || /emit/.test(n)) o.material.toneMapped = false;
      o.frustumCulled = false;
    });
    this.mesh.remove(this.model);
    const body = new THREE.Group(); body.position.y = 0.45;
    const wheels = [];
    for (const n of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) {
      const w = findWheel(m, n); if (!w) continue;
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
    // ---- caja automática de 6 marchas con histéresis; al subir hay un corte de torque de 0.2 s ----
    const sp0 = Math.abs(this.v), kmh = sp0 * 3.6;
    let g = this.gear;
    while (g < 6 && kmh > GEAR_UP[g - 1]) g++;
    while (g > 1 && kmh < GEAR_UP[g - 2] * 0.9) g--;
    if (g > this.gear) this.shiftT = 0.2;
    this.gear = g; this.shiftT = Math.max(0, this.shiftT - dt);
    const lo = g > 1 ? GEAR_UP[g - 2] / 3.6 : 0, hi = GEAR_UP[g - 1] / 3.6, frac = clampN((sp0 - lo) / (hi - lo), 0, 1);
    this.rpm = 1000 + 6000 * frac + (this.shiftT > 0 ? -1500 : 0);
    // ---- longitudinal: aceleración progresiva por marcha limitada por la tracción (mojado), freno con rampa, freno motor y resistencia ----
    const brakeTarget = brakeOn && this.v > 0.5 ? 1 : 0;
    this.brakeK += (brakeTarget - this.brakeK) * Math.min(1, 7 * dt);
    // pedal progresivo + curva suave: entre 40 y 90 km/h el auto empuja con calma (≈55%); pasando los 90 km/h recupera toda la potencia si el jugador insiste
    this.thrK += (((throttleOn ? 1 : 0) * (input.throttleAmt ?? 1)) - this.thrK) * Math.min(1, 1.7 * dt);
    const soft = this.turbo ? 1 : (0.55 + 0.45 * clampN((kmh - 90) / 70, 0, 1)) * (0.35 + 0.65 * this.thrK);
    let aLong = 0, tlT = 0;
    if (throttleOn && this.v >= 0) {
      const a = GEAR_A[g - 1] * soft * (1 - 0.35 * frac) * (this.shiftT > 0 ? 0.15 : 1) * (this.turbo ? 1.8 : 1) * clampN((vmax - this.v) / 5, 0, 1);
      const cap = MU * G * (this.turbo ? 1.5 : 1.0) * 0.85;
      tlT = clampN((a - cap) / cap, 0, 1); aLong = Math.min(a, cap * 1.12);
    } else if (throttleOn) aLong = 9;                                          // viene marcha atrás: acelerar frena
    else if (brakeOn && this.v <= 0.5) aLong = this.v > VREV ? -3.8 : 0;   // marcha atrás
    else if (!brakeOn && !throttleOn) aLong = -Math.sign(this.v) * 1.3;        // freno motor
    if (this.v > 0.3) aLong -= this.brakeK * 10.5 * (input.brakeAmt ?? 1);                              // frenos (ABS, mojado)
    aLong -= Math.sign(this.v) * (0.25 + 0.00045 * this.v * this.v);            // rodadura + aerodinámica
    this.tl += (tlT - this.tl) * Math.min(1, 8 * dt);
    const v0 = this.v; this.v += aLong * dt;
    if ((brakeTarget || (!throttleOn && !brakeOn)) && v0 > 0 && this.v < 0) this.v = 0;
    if (!throttleOn && !brakeOn && v0 < 0 && this.v > 0) this.v = 0;
    if (!this.turbo && this.v > VMAX) this.v = Math.max(VMAX, this.v - 14 * dt);
    this.v = THREE.MathUtils.clamp(this.v, VREV, VMAX_TURBO);
    // ---- lateral: ángulo de volante (menor a alta velocidad) -> velocidad de giro cinemática; el límite de agarre del eje delantero
    // produce subviraje, y el del eje trasero (descargado al frenar / levantar el pie, cargado al acelerar) produce sobreviraje ----
    this.drifting = !!input.drift && this.v > 11;
    this.steer += (input.steer - this.steer) * Math.min(1, 5.5 * dt);
    const sp = Math.abs(this.v), dir = this.v >= 0 ? 1 : -1, thr = throttleOn ? 1 : 0;
    this.delta = this.steer * 0.6 / (1 + (sp / 24) ** 2);
    const wDes = sp * Math.tan(this.delta) / WHEELBASE * dir * (this.drifting ? 1.3 : 1) * Math.min(1, sp / 2.5);
    const MG = MU * G, circle = Math.sqrt(Math.max(0.05, 1 - (0.65 * Math.min(1, Math.abs(aLong) / (MG * 1.4))) ** 2));
    const frontMax = MG * circle * (1 + 0.12 * this.brakeK - 0.1 * thr);
    let rearMax = MG * circle * (1 - 0.38 * this.brakeK + 0.06 * thr - 0.55 * this.tl - (!thr && !brakeOn ? 0.1 : 0));
    rearMax = Math.max(MG * 0.15, rearMax) * (this.drifting ? 0.3 : 1);
    const wLim = sp > 0.5 ? frontMax / sp : 99;
    let wAch = Math.sign(wDes) * Math.min(Math.abs(wDes), wLim);
    this.under = Math.max(0, Math.abs(wDes) - wLim);   // >0: el frente se abre (subviraje)
    const rearRatio = clampN(rearMax / Math.max(1e-3, sp * Math.abs(wAch)), 0.12, 1);
    wAch *= 1 + 0.35 * (1 - rearRatio);                // cola cargada de más: la nariz gira más (sobreviraje)
    this.omega += (wAch - this.omega) * Math.min(1, 6.5 * dt);
    this.theta += this.omega * dt;
    const kc = Math.max(this.drifting ? 2.2 : 1.8, 11 * Math.pow(rearRatio, 1.3));   // qué rápido la trayectoria sigue al rumbo
    this.course += wrap(this.theta - this.course) * (1 - Math.exp(-kc * dt));
    this.slip = THREE.MathUtils.clamp(wrap(this.theta - this.course), -0.95, 0.95); this.course = this.theta - this.slip;
    this.latAcc = this.v * this.omega;
    this.v *= Math.exp(-(0.9 * Math.abs(this.slip) + 0.05 * this.under) * dt);
    if (this.drifting && Math.abs(this.slip) > 0.15) this.nitro = Math.min(1, this.nitro + 0.14 * dt);
    this.x += -Math.sin(this.course) * this.v * dt; this.z += -Math.cos(this.course) * this.v * dt;
    const p = { x: this.x, z: this.z }, hit = collide(p, 1.5);
    if (hit) { this.x = p.x; this.z = p.z; this.bump(hit.nx, hit.nz); }
    this.bumped = Math.max(0, this.bumped - dt * 2.5);
    this.position.set(this.x, 0, this.z);
    this.mesh.rotation.y = this.theta;
    // ruedas: giro según la velocidad real (v / radio) y dirección de las delanteras según el volante
    const steerAng = THREE.MathUtils.clamp(this.delta, -0.55, 0.55); this.steerAng = steerAng;
    for (const w of this.wheels) {
      w.spin += this.v * dt / w.r; w.node.rotation.x = -w.spin % (Math.PI * 2);
      if (w.front) w.node.rotation.y = steerAng;
    }
    // suspensión (resortes amortiguados con rebote): cabeceo por aceleración longitudinal (se hunde al frenar, se agacha atrás al acelerar),
    // balanceo por aceleración lateral, y vibración fina del asfalto + baches ocasionales (tapas de alcantarilla) proporcionales a la velocidad
    const a = (this.v - (this.vPrev ?? this.v)) / Math.max(dt, 1e-3); this.vPrev = this.v;
    this.acc += (THREE.MathUtils.clamp(a, -16, 12) - this.acc) * Math.min(1, dt * 8);
    const rollT = THREE.MathUtils.clamp(-this.latAcc * 0.0105 - this.slip * 0.02, -0.09, 0.09);
    const pitchT = THREE.MathUtils.clamp(this.acc * 0.0068, -0.075, 0.05);
    const spring = (x, vel, target, k, c) => { vel += (k * (target - x) - c * vel) * dt; return [x + vel * dt, vel]; };
    [this.roll, this.rv] = spring(this.roll, this.rv, rollT, 70, 9);
    [this.pitch, this.pv] = spring(this.pitch, this.pv, pitchT, 60, 8.5);
    this.bumpT -= dt * Math.min(1, sp / 15);
    if (this.bumpT < 0) { this.bumpT = 1.2 + Math.random() * 2.5; this.bv += (0.18 + Math.random() * 0.25) * Math.min(1, sp / 25); }
    [this.bounce, this.bv] = spring(this.bounce, this.bv, 0, 140, 11);
    const tm = this.t, vib = Math.min(1, sp / 30);
    this.vib = (Math.sin(tm * 71) + Math.sin(tm * 113.3) * 0.6) * 0.0012 * vib;
    if (this.body) { this.body.rotation.z = this.roll + this.vib * 0.5; this.body.rotation.x = this.pitch + this.vib * 0.3; this.body.position.y = 0.45 + this.bounce * 0.05 + this.vib; }
    const braking = (brakeOn && this.v > 0.5) || this.drifting, ud = this.model.userData;
    this.tailLight.intensity += ((braking ? 7 : 2) - this.tailLight.intensity) * Math.min(1, dt * 12);
    // backfire: chisporroteo de escape al activar/soltar el turbo y esporádico mientras está activo
    if (this.turbo !== this.turboPrev) { this.pop = 1; this.turboPrev = this.turbo; }
    else if (this.turbo && Math.random() < dt * 3) this.pop = 1;
    if (this.glb) {
      if (ud.head) ud.head.emissiveIntensity = ud.base.head * (this.lk?.white ?? 1);
      if (ud.tail) ud.tail.emissiveIntensity = ud.base.tail * (this.lk?.tail ?? 1);
      if (ud.brake) ud.brake.emissiveIntensity = ud.base.brake * (braking ? 3.0 : 1) * (this.lk?.tail ?? 1);
      if (ud.amber) ud.amber.emissiveIntensity = ud.base.amber * (this.lk?.amber ?? 1);
      this.head.intensity = 38 * (this.lk?.white ?? 1);
    }
  }
}
