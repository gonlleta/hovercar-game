// Taller Mecánico 24 hs: modelo de Blender (taller_ba.glb) sobre el lateral este de la 9 de Julio, cerca de Corrientes.
// Al entrar en el box (auto dañado) o apretar E dentro, el auto se estaciona solo, arranca una cinemática de ~5 s
// (cámara orbital, chispas de soldadura, arco azul, vapor, audio) y la integridad sube hasta 100%.
import * as THREE from 'three';

export const TALLER = { x: 24, z: 46, park: { x: 32.5, z: 46, th: -Math.PI / 2 }, box: { x0: 12.5, x1: 19.5, z0: 41, z1: 51 }, out: { x: 15.5, z: 46 } };
const ZONES = ['front', 'left', 'right', 'rear'];
const T_IN = 1.7, T_WORK = 5.0, T_OUT = 1.9, COOLDOWN = 6;
const ease = t => t * t * (3 - 2 * t), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerpAng = (a, b, t) => { let d = ((b - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; return a + d * t; };

export class Taller {
  constructor({ scene, models, damage, audio, hud }) {
    this.damage = damage; this.audio = audio; this.hud = hud;
    this.phase = 'idle'; this.t = 0; this.cd = 0; this.wantE = false; this.start = null; this.fxT = 0; this.sndT = 0; this.inBoxPrev = false;
    const g = this.group = new THREE.Group(); g.position.set(TALLER.x, 0, TALLER.z); g.rotation.y = -Math.PI / 2;
    if (models.taller_ba) g.add(models.taller_ba);
    // luces interiores (tubos LED industriales): fijas, para no recompilar shaders
    this.lights = [];
    for (const [x, y, z] of [[-6, 6.3, -4], [0, 6.3, -8], [6, 6.3, -12], [0, 6.3, -3]]) {
      const l = new THREE.PointLight(0xe6f0ff, 26, 15, 1.6); l.position.set(x, y, z); g.add(l); this.lights.push(l);
    }
    const sign = new THREE.PointLight(0xffa84a, 8, 10, 1.8); sign.position.set(0, 5.5, 1.5); g.add(sign);
    this.arc = new THREE.PointLight(0xbfe0ff, 0, 9, 1.6); scene.add(this.arc);
    scene.add(g);
    this.buildBox(scene); this.buildOverlay();
  }

  buildBox(scene) {
    const { x0, x1, z0, z1 } = TALLER.box, w = x1 - x0, d = z1 - z0;
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 704; const c = cv.getContext('2d');
    c.clearRect(0, 0, 512, 704); c.strokeStyle = '#ffd34a'; c.lineWidth = 16; c.strokeRect(10, 10, 492, 684);
    c.fillStyle = 'rgba(255,211,74,.12)'; c.fillRect(10, 10, 492, 684);
    c.strokeStyle = 'rgba(255,211,74,.35)'; c.lineWidth = 22; for (let i = -700; i < 700; i += 70) { c.beginPath(); c.moveTo(i, 700); c.lineTo(i + 700, 0); c.stroke(); }
    c.save(); c.translate(256, 352); c.rotate(Math.PI / 2); c.fillStyle = '#ffd34a'; c.font = 'bold 92px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.shadowColor = '#000'; c.shadowBlur = 12;
    c.fillText('🔧 TALLER', 0, -34); c.font = 'bold 54px Arial'; c.fillText('[E] REPARAR', 0, 54); c.restore();
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    this.boxMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), this.boxMat); m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, 0.07, (z0 + z1) / 2);
    m.rotation.z = 0; scene.add(m); this.box = m;
  }

  buildOverlay() {
    const el = this.el = document.createElement('div'); el.id = 'repair';
    el.innerHTML = '<div class="rt">REPARANDO VEHÍCULO...</div><div class="rb"><i></i></div><div class="rp">0%</div>';
    document.body.appendChild(el); this.rt = el.querySelector('.rt'); this.rbar = el.querySelector('i'); this.rp = el.querySelector('.rp');
  }

  get active() { return this.phase !== 'idle'; }
  setVisible(v) { this.box.visible = v; }
  request() { this.wantE = true; }
  inBox(car) { const b = TALLER.box; return car.x > b.x0 && car.x < b.x1 && car.z > b.z0 && car.z < b.z1; }
  integrity() { return this.damage.has ? Math.round((1 - this.damage.total) * 100) : 100; }
  damaged() { return this.damage.total > 0.001 || this.damage.detached.length > 0; }

  // llamado cada frame mientras se juega (state === 'play'); si está activa la cinemática, el control es del taller
  update(dt, car, input, extraOk = true) {
    this.cd = Math.max(0, this.cd - dt);
    this.boxMat.opacity = 0.62 + 0.2 * Math.sin(performance.now() / 300);
    if (this.phase === 'idle') {
      const inb = this.inBox(car), e = this.wantE; this.wantE = false;
      if (!extraOk || this.cd > 0 || !inb) { this.inBoxPrev = inb; return; }
      if (this.damaged() || e) this.begin(car, input);
      else if (!this.inBoxPrev) { this.hud?.toast('TALLER · integridad 100%', '🔧'); }
      this.inBoxPrev = inb; return;
    }
    this.wantE = false; this.t += dt; this.step(dt, car);
  }

  begin(car, input) {
    this.phase = 'in'; this.t = 0; input.locked = true; input.keys.clear();
    this.start = { x: car.x, z: car.z, th: car.theta, z0: Object.fromEntries(ZONES.map(k => [k, this.damage.z[k]])), cam: null, p0: this.integrity() / 100 };
    car.v = 0; this.sndT = 0; this.fxT = 0; this.hasCam = false; this.input = input;
    this.el.classList.add('on'); this.rt.textContent = 'ENTRANDO AL TALLER...'; this.setBar(this.integrity());
    this.audio.clank();
  }

  setBar(pct) { this.rbar.style.width = pct + '%'; this.rp.textContent = Math.round(pct) + '%'; }

  step(dt, car) {
    const S = this.start, P = TALLER.park, d = this.damage;
    car.v = 0; car.omega = 0; car.steer = 0; if (car.model) car.model.visible = true; car.mesh.visible = true;
    if (this.phase === 'in') {
      const e = ease(clamp(this.t / T_IN, 0, 1));
      car.setPose(S.x + (P.x - S.x) * e, S.z + (P.z - S.z) * e, lerpAng(S.th, P.th, Math.min(1, e * 1.6)));
      if (this.t >= T_IN) { this.phase = 'work'; this.t = 0; this.rt.textContent = 'REPARANDO VEHÍCULO...'; this.audio.clank(); }
    } else if (this.phase === 'work') {
      car.setPose(P.x, P.z, P.th);
      const p = clamp(this.t / T_WORK, 0, 1), e = ease(p);
      for (const k of ZONES) d.z[k] = S.z0[k] * (1 - e);
      if (p > 0.5 && d.detached.length) { for (const q of [...d.detached]) d.restorePart(q); d.detached = d.detached.filter(q => q.off); this.audio.clank(); }
      const pct = S.p0 * 100 + (100 - S.p0 * 100) * e; this.setBar(p >= 1 ? 100 : pct);
      this.effects(dt, car, p);
      if (p >= 1) {
        for (const k of ZONES) d.z[k] = 0; d.reset(true);
        this.phase = 'out'; this.t = 0; this.rt.textContent = 'VEHÍCULO REPARADO'; this.rt.classList.add('ok'); this.setBar(100); this.audio.chime(); this.arc.intensity = 0;
      }
    } else if (this.phase === 'out') {
      const o = TALLER.out, e = ease(clamp(this.t / T_OUT, 0, 1));
      car.setPose(P.x + (o.x - P.x) * e, P.z + (o.z - P.z) * e, lerpAng(P.th, 0, ease(clamp((this.t / T_OUT - 0.45) / 0.55, 0, 1))));
      if (this.t >= T_OUT) this.finish(car);
    }
  }

  effects(dt, car, p) {
    const d = this.damage, sp = d.fx.sparks, [fx, fz] = car.forward, rx = -fz, rz = fx;   // frente / derecha del auto
    this.fxT -= dt; this.sndT -= dt;
    // zonas dañadas (según daño inicial) → puntos de soldadura sobre el auto
    const spots = [];
    const Z = this.start.z0;
    if (Z.front > 0.02) spots.push([fx * 2.1, 0.7, fz * 2.1]);
    if (Z.rear > 0.02) spots.push([-fx * 2.1, 0.7, -fz * 2.1]);
    if (Z.left > 0.02) spots.push([-rx * 0.95, 0.7, -rz * 0.95]);   // lado izquierdo = -derecha
    if (Z.right > 0.02) spots.push([rx * 0.95, 0.7, rz * 0.95]);
    if (!spots.length) spots.push([fx * 1.5, 0.7, fz * 1.5]);
    // ráfagas intermitentes: 0.35 s de arco, 0.2 s de pausa
    const burst = (this.t % 0.55) < 0.35; this.burst = burst;
    const idx = Math.floor(this.t / 0.55) % spots.length, s = spots[idx];
    if (burst) {
      for (let i = 0; i < 5; i++) {
        const a = Math.random() * 6.28, v = 1.5 + Math.random() * 3;
        sp.emit(car.x + s[0], s[1] + Math.random() * 0.2, car.z + s[2], Math.cos(a) * v, 1 + Math.random() * 3, Math.sin(a) * v, 0.3 + Math.random() * 0.4, 0.09, 0.02, 1.9, 1.1 + Math.random() * 0.3, 0.4, 1, 12);
      }
      this.arc.position.set(car.x + s[0] * 0.9, s[1] + 0.35, car.z + s[2] * 0.9); this.arc.intensity = (24 + Math.random() * 30) * (Math.random() < 0.3 ? 0.3 : 1);
    } else this.arc.intensity = 0.5 + Math.random() * 1.5;
    // vapor / aire comprimido en las ruedas
    if (this.t % 0.9 < 0.35) for (const [sx, sy] of [[1, 1.35], [1, -1.35], [-1, 1.35], [-1, -1.35]]) {
      if (Math.random() > 0.35) continue;
      d.smoke.emit(car.x + rx * sx * 0.95 + fx * sy, 0.4, car.z + rz * sx * 0.95 + fz * sy, rx * sx * (0.8 + Math.random()), 0.8 + Math.random() * 0.8, rz * sx * (0.8 + Math.random()), 0.9 + Math.random() * 0.6, 0.25, 1.6, 0.9, 0.95, 1.0, 0.35, -1.2);
    }
    if (this.sndT <= 0) {
      const r = Math.floor(this.t / 0.55);
      if (burst) this.audio.weld();
      if (r % 3 === 1) this.audio.wrench(); else if (r % 3 === 2) this.audio.clank();
      this.sndT = 0.55;
    }
  }

  reset() { this.phase = 'idle'; this.cd = 0; this.wantE = false; this.arc.intensity = 0; this.el.classList.remove('on'); this.rt.classList.remove('ok'); }

  finish(car) {
    this.phase = 'idle'; this.cd = COOLDOWN; this.input.locked = false; this.input.keys.clear(); this.arc.intensity = 0;
    this.el.classList.remove('on'); this.rt.classList.remove('ok'); this.hud?.toast('VEHÍCULO REPARADO · 100%', '🔧'); car.setPose(TALLER.out.x, TALLER.out.z, 0);
  }

  // cámara de la cinemática: órbita lenta alrededor del auto bajo las luces del taller (con entrada suave desde la cámara de juego)
  camera(camera, car, dt) {
    const total = T_IN + T_WORK + T_OUT, tt = (this.phase === 'in' ? this.t : this.phase === 'work' ? T_IN + this.t : T_IN + T_WORK + this.t);
    const a = -0.6 + (tt / total) * Math.PI * 1.25, r = 5.6 - 0.8 * Math.sin(tt / total * Math.PI);
    const cx = Math.min(car.x, TALLER.park.x), cz = car.z;
    const target = new THREE.Vector3(cx + Math.cos(a) * r * 0.9, 1.5 + 0.5 * Math.sin(tt * 0.7), cz + Math.sin(a) * r);
    if (this.phase === 'in' && !this.hasCam) { this.camPos = camera.position.clone(); this.hasCam = true; }
    const k = this.phase === 'in' ? 1 - Math.exp(-dt * 3) : 1 - Math.exp(-dt * 10);
    this.camPos = this.camPos || target.clone(); this.camPos.lerp(target, k);
    camera.position.copy(this.camPos); camera.lookAt(car.x, 0.7, car.z);
    if (Math.abs(camera.fov - 48) > 0.05) { camera.fov += (48 - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix(); }
  }
}
