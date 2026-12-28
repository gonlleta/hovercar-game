import * as THREE from 'three';
import { Particles } from './effects.js';

// Sistema de daño direccional. Usa las piezas y Shape Keys exportadas desde Blender (hovercar.glb / hover_taxi.glb):
// body_main, hood, bumper_*, fender_*, spoiler_rear, stabilizer_*, windshield, windshield_crack, thruster_*
// con morph targets damage_front / damage_left / damage_right / damage_rear.
const ZONES = ['front', 'left', 'right', 'rear'];
const KEYS = { front: 'damage_front', left: 'damage_left', right: 'damage_right', rear: 'damage_rear' };
const DETACH = { front: ['bumper_front'], rear: ['spoiler_rear', 'bumper_rear'], left: ['stabilizer_left'], right: ['stabilizer_right'] };
const TALLER = { x: 14, z: 40, r: 8 };
const SCRATCH_MATS = ['paint_red', 'paint', 'black_matte', 'taxi_yellow'];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class Damage {
  constructor({ scene, fx, audio, hud, onShake }) {
    Object.assign(this, { scene, fx, audio, hud, onShake });
    this.z = { front: 0, left: 0, right: 0, rear: 0 };   // daño objetivo por zona (0..1)
    this.infl = { front: 0, left: 0, right: 0, rear: 0 }; // influencia mostrada (suavizada)
    this.parts = {}; this.detached = []; this.meshes = []; this.cool = 0; this.rep = 0; this.t = 0; this.flick = { amber: 0, tail: 0, white: 0 };
    this.smoke = new Particles(scene, 220, THREE.NormalBlending);
    this.uDmg = { value: new THREE.Vector4() }; this.uTotal = { value: 0 };
    this.mask = new THREE.TextureLoader().load('/textures/damage_mask.png'); this.mask.wrapS = this.mask.wrapT = THREE.RepeatWrapping; this.mask.colorSpace = THREE.NoColorSpace;
    this.lastImpact = null; this.hits = 0; this.lk = { amber: 1, tail: 1, white: 1 };
    this.buildHud(); this.buildTaller();
  }
  get total() { const v = ZONES.map(k => this.z[k]); return Math.min(1, 0.55 * Math.max(...v) + 0.45 * v.reduce((a, b) => a + b, 0) / 4); }

  // ---- enlace con el modelo cargado (se llama tras car.useModel) ----
  bind(car) {
    this.restoreAll(); this.car = car; this.parts = {}; this.meshes = [];
    const model = car.model;
    for (const n of ['body_main', 'hood', 'bumper_front', 'bumper_rear', 'fender_left', 'fender_right', 'spoiler_rear', 'stabilizer_left', 'stabilizer_right', 'windshield', 'thruster_left', 'thruster_right', 'windshield_crack']) {
      const node = model.getObjectByName(n); if (!node) continue;
      const meshes = []; node.traverse(o => { if (o.isMesh) meshes.push(o); });
      this.parts[n] = { name: n, node, meshes, parent: node.parent, pos: node.position.clone(), quat: node.quaternion.clone(), off: false };
      this.meshes.push(...meshes);
    }
    this.has = !!this.parts.body_main && this.meshes.some(m => m.morphTargetInfluences?.length);
    if (this.parts.windshield_crack) this.parts.windshield_crack.node.visible = false;
    // capa PBR de daño (rayones con metal desnudo, hollín) sobre pintura/negro mate; la máscara viene de Blender
    for (const n of SCRATCH_MATS) { const mt = car.mats?.[n]; if (mt) this.patchMaterial(mt); }
    this.reset(true);
  }
  patchMaterial(mt) {
    if (mt.userData.dmgPatched) return; mt.userData.dmgPatched = true;
    const U = { uDmg: this.uDmg, uMask: { value: this.mask } };
    mt.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vDmgPos;').replace('#include <project_vertex>', 'vDmgPos = transformed;\n#include <project_vertex>');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vDmgPos; uniform vec4 uDmg; uniform sampler2D uMask;\nfloat dmgW; vec3 dmgM;')
        .replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 p = vDmgPos; vec3 a = texture2D(uMask, p.xz * 0.9 + p.y * 0.35).rgb, b = texture2D(uMask, p.xy * 1.3 + p.z * 0.5).rgb, c = texture2D(uMask, p.zy * 1.1).rgb;
          dmgM = vec3(max(a.r, max(b.r, c.r)), (a.g + b.g + c.g) / 3.0, (a.b + b.b + c.b) / 3.0);
          dmgW = max(max(uDmg.x * smoothstep(-0.2, -1.9, p.z), uDmg.w * smoothstep(0.2, 1.9, p.z)), max(uDmg.y * smoothstep(0.2, 1.0, -p.x), uDmg.z * smoothstep(0.2, 1.0, p.x)));
          float sc = smoothstep(0.35, 0.8, dmgM.x) * clamp(dmgW * 1.6, 0.0, 1.0), soot = clamp(dmgM.y * 1.3, 0.0, 1.0) * dmgW;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.58), sc);
          diffuseColor.rgb *= 1.0 - soot * 0.75; dmgW = sc; dmgM.y = soot; }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.35, dmgW); roughnessFactor = mix(roughnessFactor, 0.9, dmgM.y * 0.6);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.9, dmgW);');
    };
    mt.customProgramCacheKey = () => 'dmg1'; mt.needsUpdate = true;
  }

  // ---- impacto: normal (n) apunta del obstáculo hacia el auto; speed = velocidad hacia la superficie (m/s) ----
  impact(nx, nz, into, extra = 0) {
    const car = this.car; if (!car || !this.has || this.cool > 0) return;
    const s = into + extra * 0.5;
    if (s < 4) return;
    this.cool = 0.25;
    const [fx, fz] = car.forward, rx = -fz, rz = fx, dF = -(nx * fx + nz * fz), dR = -(nx * rx + nz * rz);
    const zone = Math.abs(dF) >= Math.abs(dR) ? (dF > 0 ? 'front' : 'rear') : (dR > 0 ? 'right' : 'left');
    const sev = clamp(s / 35, 0, 1.2), kmh = s * 3.6;
    this.z[zone] = Math.min(1, this.z[zone] + clamp((s - 4) / 38, 0.03, 0.55));
    this.hits++; this.lastImpact = { zone, kmh: Math.round(kmh), t: this.t };
    const strong = kmh > 110 || this.z[zone] > 0.7;
    if (strong) this.detachFor(zone, car, nx, nz, s);
    // efectos: ráfaga de chispas hacia afuera del obstáculo, destello, vibración de cámara, sonido
    const cx = car.x - nx * 1.7, cz = car.z - nz * 1.7, n = Math.round(14 + sev * 46);
    for (let i = 0; i < n; i++) {
      const sp = 4 + Math.random() * 10 * (0.6 + sev), a = Math.random() * 6.28, up = 1 + Math.random() * 6 * sev;
      this.fx.sparks.emit(cx + (Math.random() - .5) * .8, 0.25 + Math.random() * 0.7, cz + (Math.random() - .5) * .8, nx * sp * 0.7 + Math.cos(a) * sp * .45, up, nz * sp * 0.7 + Math.sin(a) * sp * .45, 0.3 + Math.random() * 0.5, 0.14, 0.03, 1.9, 1.0 + Math.random() * 0.3, 0.3, 1, 14);
    }
    this.onShake?.(0.08 + sev * 0.4);
    const f = document.getElementById('impact'); if (f) { f.style.setProperty('--k', Math.min(0.55, 0.12 + sev * 0.4)); f.classList.remove('hit'); void f.offsetWidth; f.classList.add('hit'); }
    this.audio?.crash?.(sev, this.z.front > 0.4 && zone === 'front');
    this.hud?.toast(`IMPACTO ${zone === 'front' ? 'FRONTAL' : zone === 'rear' ? 'TRASERO' : zone === 'left' ? 'IZQUIERDO' : 'DERECHO'} · ${Math.round(kmh)} km/h`, '⚠');
  }

  detachFor(zone, car, nx, nz, s) {
    for (const name of DETACH[zone]) {
      const p = this.parts[name]; if (!p || p.off) continue;
      this.detach(p, car, nx, nz, s); return;
    }
  }
  detach(p, car, nx, nz, s) {
    const node = p.node; node.updateWorldMatrix(true, true);
    const box = new THREE.Box3(); for (const m of p.meshes) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); }
    const c = box.getCenter(new THREE.Vector3()), wp = c.clone().applyMatrix4(node.matrixWorld), wq = new THREE.Quaternion(); node.matrixWorld.decompose(new THREE.Vector3(), wq, new THREE.Vector3());
    const piv = new THREE.Group(); piv.position.copy(wp); piv.quaternion.copy(wq); this.scene.add(piv);
    p.parent.remove(node); node.position.copy(c).multiplyScalar(-1); node.quaternion.identity(); piv.add(node);
    const [fx, fz] = car.forward, v = car.v;
    piv.userData = {
      vel: new THREE.Vector3(fx * v * 0.6 + nx * s * 0.5 + (Math.random() - .5) * 4, 3 + Math.random() * 4 + s * 0.12, fz * v * 0.6 + nz * s * 0.5 + (Math.random() - .5) * 4),
      ang: new THREE.Vector3((Math.random() - .5) * 14, (Math.random() - .5) * 14, (Math.random() - .5) * 14), h: Math.max(0.06, (box.max.y - box.min.y) * 0.5), rest: false,
    };
    p.off = true; p.piv = piv; this.detached.push(p);
    car.mesh.updateMatrixWorld();
  }
  restorePart(p) {
    if (!p.off) return; p.piv.remove(p.node); this.scene.remove(p.piv);
    p.parent.add(p.node); p.node.position.copy(p.pos); p.node.quaternion.copy(p.quat); p.off = false; p.piv = null;
  }
  restoreAll() { for (const p of Object.values(this.parts)) this.restorePart(p); this.detached = []; }

  repair() { if (this.total > 0 || this.detached.length) { this.rep = 1; this.hud?.toast('REPARANDO…', '🔧'); } }
  reset(silent) {
    this.restoreAll(); for (const k of ZONES) this.z[k] = this.infl[k] = 0; this.rep = 0; this.apply(); this.lk = { amber: 1, tail: 1, white: 1 }; if (!silent) this.hud?.toast('VEHÍCULO REPARADO', '🔧');
  }

  apply() {
    for (const m of this.meshes) {
      const d = m.morphTargetDictionary; if (!d) continue;
      for (const k of ZONES) { const i = d[KEYS[k]]; if (i !== undefined) m.morphTargetInfluences[i] = this.infl[k]; }
    }
    const cr = this.parts.windshield_crack; if (cr) cr.node.visible = this.infl.front > 0.4;
    this.uDmg.value.set(this.infl.front, this.infl.left, this.infl.right, this.infl.rear);
  }

  update(dt, car, active) {
    if (!this.car || !this.has) return;
    this.t += dt; this.cool = Math.max(0, this.cool - dt);
    if (active) {
      const dx = car.x - TALLER.x, dz = car.z - TALLER.z, inT = Math.hypot(dx, dz) < TALLER.r;
      if (inT && this.total > 0.001 && !this.rep) { this.rep = 1; this.hud?.toast('TALLER · REPARANDO…', '🔧'); }
    }
    if (this.rep) {
      let left = 0; for (const k of ZONES) { this.z[k] = Math.max(0, this.z[k] - dt / 1.6); left += this.z[k]; }
      if (this.total < 0.2) for (const p of [...this.detached]) this.restorePart(p);
      this.detached = this.detached.filter(p => p.off);
      if (left <= 0 && !this.detached.length) { this.rep = 0; this.hud?.toast('VEHÍCULO REPARADO', '🔧'); }
    }
    let ch = false;
    for (const k of ZONES) { const d = this.z[k] - this.infl[k]; if (Math.abs(d) > 0.0005) { this.infl[k] += d * Math.min(1, dt * (d > 0 ? 9 : 3)); ch = true; } }
    if (ch) this.apply();
    this.lights(dt, car); this.fxLoop(dt, car); this.physics(dt); this.smoke.update(dt); this.hudUpdate();
  }

  // ---- fallas eléctricas: turbinas/luces parpadean con cortocircuitos y se apagan con daño alto ----
  lights(dt, car) {
    const T = this.total, ud = car.model.userData;
    const fail = (id, d) => {
      let f = this.flick[id];
      if (f > 0) { this.flick[id] = f - dt; return d > 0.85 ? 0 : 0.08 + Math.random() * 0.3; }
      if (d > 0.3 && Math.random() < (d - 0.25) * dt * 2.2) this.flick[id] = 0.05 + Math.random() * 0.25;   // cortocircuito
      return d > 0.85 ? 0 : 1;
    };
    this.lk.amber = fail('amber', Math.max(this.infl.rear, T * 0.9, Math.max(this.infl.left, this.infl.right) * 0.8));
    this.lk.tail = fail('tail', this.infl.rear);
    this.lk.white = fail('white', this.infl.front);
    car.lk = this.lk;
    const w = car.mats?.emit_white; if (w) { if (w.userData.b === undefined) w.userData.b = w.emissiveIntensity; w.emissiveIntensity = w.userData.b * this.lk.white; }
    const hl = car.mats?.emit_head; if (hl) { if (hl.userData.b === undefined) hl.userData.b = hl.emissiveIntensity; hl.emissiveIntensity = hl.userData.b * this.lk.white; }
  }

  // ---- humo gris/oscuro y chispas ocasionales con >50% de daño total ----
  fxLoop(dt, car) {
    const T = this.total; this.smoke.uniforms.uScale.value = this.fx.sparks.uniforms.uScale.value;
    if (T <= 0.5 || !car.mesh.visible) return;
    const k = (T - 0.5) * 2, st = Math.sin(car.theta), ct = Math.cos(car.theta);
    const front = this.infl.front >= this.infl.rear, lz = front ? -1.3 : 2.0, lx = (Math.random() - .5) * 0.7;
    this.sm = (this.sm || 0) + (7 + k * 28) * dt;
    while (this.sm >= 1) {
      this.sm--; const g = 0.1 + Math.random() * 0.18, wx = car.x + lx * ct + lz * st, wz = car.z - lx * st + lz * ct;
      this.smoke.emit(wx, 0.55 + Math.random() * 0.2, wz, (Math.random() - .5) * 0.8 + st * -car.v * 0.12, 1.4 + Math.random() * 1.2, (Math.random() - .5) * 0.8 + ct * -car.v * 0.12, 1.4 + Math.random() * 0.9, 0.35, 1.9, g, g, g * 1.05, 0.5, -1.2);
    }
    if (Math.random() < (0.5 + k * 2.5) * dt) {
      const x = car.x + (Math.random() - .5) * 0.8 * ct + 2.0 * st, z = car.z - (Math.random() - .5) * 0.8 * st + 2.0 * ct;
      for (let i = 0; i < 6; i++) this.fx.sparks.emit(x, 0.45, z, (Math.random() - .5) * 4, 1 + Math.random() * 3, (Math.random() - .5) * 4, 0.25 + Math.random() * 0.3, 0.1, 0.03, 1.8, 1.0, 0.35, 1, 12);
    }
  }

  // ---- piezas desprendidas: gravedad, rebote en el asfalto mojado y chispas ----
  physics(dt) {
    for (const p of this.detached) {
      const o = p.piv; if (!o) continue; const u = o.userData; if (u.rest) continue;
      u.vel.y -= 18 * dt; o.position.addScaledVector(u.vel, dt);
      o.rotation.x += u.ang.x * dt; o.rotation.y += u.ang.y * dt; o.rotation.z += u.ang.z * dt;
      if (o.position.y < u.h + 0.05) {
        o.position.y = u.h + 0.05; const sp = u.vel.length();
        if (sp > 2.5) for (let i = 0; i < 8; i++) this.fx.sparks.emit(o.position.x, 0.1, o.position.z, (Math.random() - .5) * 5 + u.vel.x * 0.2, 1 + Math.random() * 3, (Math.random() - .5) * 5 + u.vel.z * 0.2, 0.3 + Math.random() * 0.3, 0.1, 0.03, 1.8, 1.0, 0.35, 1, 12);
        if (sp > 5) this.audio?.crash?.(clamp(sp / 30, 0.15, 0.5), false);
        u.vel.y *= -0.35; u.vel.x *= 0.72; u.vel.z *= 0.72; u.ang.multiplyScalar(0.6);
        if (Math.abs(u.vel.y) < 1 && Math.hypot(u.vel.x, u.vel.z) < 1.2) { u.rest = true; }
      }
    }
  }

  // ---- HUD: silueta compacta con 4 zonas verde/amarillo/rojo + % de integridad ----
  buildHud() {
    const el = document.getElementById('integrity'); if (!el) return;
    this.hudEl = el; this.zEls = {}; for (const k of ZONES) this.zEls[k] = el.querySelector('.z-' + k); this.pctEl = el.querySelector('b'); this.last = '';
  }
  hudUpdate() {
    if (!this.hudEl) return;
    const col = d => (d < 0.35 ? '#35f08a' : d < 0.7 ? '#ffcf3a' : '#ff3b4a'), T = this.total;
    const key = ZONES.map(k => col(this.z[k])).join() + Math.round((1 - T) * 100);
    if (key === this.last) return; this.last = key;
    for (const k of ZONES) this.zEls[k].style.fill = col(this.z[k]);
    this.pctEl.textContent = Math.round((1 - T) * 100) + '%'; this.hudEl.classList.toggle('bad', T > 0.5);
  }

  // ---- zona TALLER: aro + haz de luz cerca del Obelisco; repara al entrar ----
  buildTaller() {
    const g = new THREE.Group(); g.position.set(TALLER.x, 0, TALLER.z);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.4, 1.2), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(TALLER.r - 0.5, TALLER.r, 64), mat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08; g.add(ring);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(TALLER.r - 0.3, TALLER.r - 0.3, 14, 48, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.7, 0.8), transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
    beam.position.y = 7; g.add(beam);
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; const x = cv.getContext('2d');
    x.fillStyle = '#30ffe0'; x.font = 'bold 84px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.shadowColor = '#30ffe0'; x.shadowBlur = 24; x.fillText('🔧 TALLER', 256, 68);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false })); sp.scale.set(10, 2.5, 1); sp.position.y = 9; g.add(sp);
    this.taller = g; this.tallerMat = mat; this.scene.add(g);
  }
  setTallerVisible(v) { if (this.taller) this.taller.visible = v; }
  pulse(t) { if (this.tallerMat) this.tallerMat.opacity = 0.55 + 0.3 * Math.sin(t * 3); }
  get info() { return `daño F${this.z.front.toFixed(2)} I${this.z.left.toFixed(2)} D${this.z.right.toFixed(2)} T${this.z.rear.toFixed(2)} · total ${Math.round(this.total * 100)}% · piezas sueltas [${this.detached.map(p => p.name)}] · humo ${this.total > 0.5 ? 'sí' : 'no'} · parabrisas ${this.parts.windshield_crack?.node.visible ? 'astillado' : 'ok'} · último ${this.lastImpact ? this.lastImpact.zone + ' ' + this.lastImpact.kmh + 'km/h' : '-'}`; }
}
