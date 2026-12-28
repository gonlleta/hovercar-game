import * as THREE from 'three';
import { beamGeometry, beamMaterial, beamMatrix } from './beams.js';

// Objetivos y rejugabilidad: Casi Choque (combo), 3 misiones con checkpoints/arcos y récords en localStorage.
// El modo libre siempre está disponible: las misiones sólo se activan desde el mapa (M) o cruzando un arco.
const H = { E: -Math.PI / 2, N: 0, S: Math.PI, W: Math.PI / 2 };
export const MISSIONS = [
  { id: 'entrega', name: 'Entrega Express', desc: 'Contrarreloj: de Av. Corrientes al Obelisco', color: [1, 0.55, 0.1], limit: 40, mode: 'timed',
    arch: { x: -600, z: 4.5, h: H.E, w: 18 }, start: { x: -585, z: 4.5, h: H.E }, cps: [{ x: 0, z: 0, r: 24 }] },
  { id: 'sprint', name: 'Sprint 9 de Julio', desc: 'Carrera por checkpoints a lo largo de la avenida', color: [0.2, 0.9, 1], limit: 60, mode: 'race',
    arch: { x: 14, z: 800, h: H.N, w: 30 }, start: { x: 14, z: 785, h: H.N },
    cps: [640, 500, 360, 220, 80, -60, -200, -340, -480, -620].map(z => ({ x: 14, z, r: 20 })) },
  { id: 'circuito', name: 'Circuito Microcentro', desc: 'Corrientes, Obelisco, 9 de Julio, Lavalle y Cerrito', color: [1, 0.25, 0.7], limit: 80, mode: 'race',
    arch: { x: -300, z: 4.5, h: H.E, w: 18 }, start: { x: -285, z: 4.5, h: H.E },
    cps: [[-150, 4.5], [-14, 4.5], [14, -60], [14, -180], [-120, -180], [-120, -90], [-120, 4.5], [-30, 4.5], [14, 20]].map(([x, z]) => ({ x, z, r: 18 })) },
];
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } },
};
const el = (tag, id, parent = document.body) => { const e = document.createElement(tag); e.id = id; parent.appendChild(e); return e; };
const fmt = t => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const glow = (c, k) => new THREE.Color(c[0] * k, c[1] * k, c[2] * k);

export class Objectives {
  constructor(scene, { onStart, onTeleport, toast } = {}) {
    this.onStart = onStart; this.onTeleport = onTeleport; this.toast = toast;
    this.records = store.get('hc_missions', {}); this.best = store.get('hc_bestscore', 0);
    this.score = 0; this.combo = 0; this.comboT = 0; this.active = null; this.result = null; this.cool = 0; this.t = 0;
    // HUD
    this.elScore = el('div', 'score'); this.elNm = el('div', 'nm'); this.elMis = el('div', 'mission'); this.elRes = el('div', 'result');
    this.elArrow = el('div', 'guide'); this.elArrow.innerHTML = '<i></i><span></span>';
    this.elRes.addEventListener('click', e => { const a = e.target.dataset?.a; if (a === 'again') this.restart(); else if (a === 'close') this.closeResult(); });
    this.renderScore();
    // arcos de inicio
    this.group = new THREE.Group(); scene.add(this.group); this.arches = [];
    for (const m of MISSIONS) this.arches.push(this.buildArch(m));
    // checkpoint activo: haz + anillo del radio de captura
    this.cp = new THREE.Group(); this.cp.visible = false; this.cpBeam = beamMaterial({ color: [1, 0.8, 0.2], intensity: 1, edge: 1.6, axis: 0.8 });
    const cone = new THREE.Mesh(beamGeometry, this.cpBeam); cone.matrixAutoUpdate = false; cone.matrix.copy(beamMatrix(0, 1.7, 0, 0, 1, 0, 140, 5)); cone.frustumCulled = false;
    this.cpRingMat = new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    this.cpRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.012, 8, 64), this.cpRingMat); this.cpRing.rotation.x = Math.PI / 2; this.cpRing.position.y = 0.4;
    this.cp.add(cone, this.cpRing); scene.add(this.cp);
  }
  buildArch(m) {
    const { x, z, h, w } = m.arch, g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = h;
    const mat = new THREE.MeshBasicMaterial({ color: glow(m.color, 2.2), toneMapped: false });
    const post = new THREE.BoxGeometry(0.45, 10, 0.45), bar = new THREE.BoxGeometry(w + 0.45, 0.45, 0.45);
    for (const s of [-1, 1]) { const p = new THREE.Mesh(post, mat); p.position.set(s * w / 2, 5, 0); g.add(p); }
    const b = new THREE.Mesh(bar, mat); b.position.y = 10; g.add(b);
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, 0.12), mat); b2.position.y = 9.2; g.add(b2);
    const cur = new THREE.Mesh(new THREE.PlaneGeometry(w, 9.6), new THREE.MeshBasicMaterial({ color: glow(m.color, 0.22), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    cur.position.y = 4.8; g.add(cur);
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96; const c = cv.getContext('2d');
    c.font = '600 46px Inter, Arial, sans-serif'; c.textAlign = 'center'; c.fillStyle = '#fff'; c.shadowColor = `rgb(${m.color.map(v => v * 255 | 0)})`; c.shadowBlur = 16; c.fillText(m.name.toUpperCase(), 256, 62);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, toneMapped: false, fog: false }));
    sp.scale.set(15, 2.8, 1); sp.position.y = 12.8; g.add(sp);
    this.group.add(g); return g;
  }
  renderScore() { this.elScore.innerHTML = `PUNTOS <b>${this.score}</b><small>MEJOR ${Math.max(this.best, this.score)}</small>`; }

  // ---- misiones ----
  start(id) {
    const m = MISSIONS.find(x => x.id === id); if (!m) return;
    this.closeResult(); this.onStart?.(m); this.onTeleport?.(m.start);
    this.active = { m, i: 0, t: 0, pts: 0 }; this.cool = 1.5; this.setCp();
    this.toast?.(`${m.name.toUpperCase()} · ¡YA!`, '▶');
  }
  restart() { const id = this.result?.m.id ?? this.active?.m.id; if (id) this.start(id); }
  abandon() { if (!this.active) return false; this.active = null; this.cp.visible = false; this.elMis.classList.remove('on'); this.elArrow.classList.remove('on'); this.toast?.('MISIÓN ABANDONADA', '■'); return true; }
  closeResult() { this.result = null; this.elRes.classList.remove('on'); }
  get busy() { return !!this.result; }
  setCp() {
    const a = this.active, cp = a.m.cps[a.i], last = a.i === a.m.cps.length - 1, col = last ? [0.3, 1, 0.4] : [1, 0.8, 0.2];
    this.cp.position.set(cp.x, 0, cp.z); this.cp.visible = true; this.cpRing.scale.setScalar(cp.r);
    this.cpRingMat.color.copy(glow(col, 1.8)); this.cpBeam.uniforms.uColor.value.set(...col);
  }
  finish(ok) {
    const a = this.active, m = a.m; this.active = null; this.cp.visible = false; this.elMis.classList.remove('on'); this.elArrow.classList.remove('on');
    const bonus = ok ? Math.round(Math.max(0, m.limit - a.t) * 25) : 0, total = a.pts + bonus, rec = this.records[m.id] || {};
    const newT = ok && (!rec.time || a.t < rec.time), newS = ok && total > (rec.score || 0);
    if (ok) { this.records[m.id] = { time: newT ? a.t : rec.time, score: newS ? total : rec.score }; store.set('hc_missions', this.records); this.addScore(total); }
    this.result = { m, ok, t: a.t, total };
    const r = this.records[m.id] || {};
    this.elRes.innerHTML = `<h2 class="${ok ? 'ok' : 'bad'}">${ok ? 'MISIÓN COMPLETADA' : 'TIEMPO AGOTADO'}</h2><div class="rn">${m.name.toUpperCase()}</div>
      <table><tr><td>Tiempo</td><td>${fmt(a.t)}${newT ? ' <em>¡RÉCORD!</em>' : ''}</td></tr>
      <tr><td>Casi choques</td><td>${a.pts}</td></tr><tr><td>Bonus de tiempo</td><td>${bonus}</td></tr>
      <tr><td>Puntaje</td><td><b>${total}</b>${newS ? ' <em>¡RÉCORD!</em>' : ''}</td></tr>
      <tr><td>Mejor tiempo</td><td>${r.time ? fmt(r.time) : '—'}</td></tr><tr><td>Mejor puntaje</td><td>${r.score ?? '—'}</td></tr></table>
      <div class="rb"><button data-a="again">Reiniciar [Enter]</button><button data-a="close">Seguir en modo libre [Esc]</button></div>`;
    this.elRes.classList.add('on');
  }
  addScore(p) { this.score += p; if (this.score > this.best) { this.best = this.score; store.set('hc_bestscore', this.best); } this.renderScore(); }

  // ---- bucle ----
  update(dt, car, traffic, hit) {
    this.t += dt; this.cool = Math.max(0, this.cool - dt);
    const kmh = Math.abs(car.v) * 3.6, fwd = [-Math.sin(car.theta), -Math.cos(car.theta)];
    // Casi choque: pasar a < 2.5 m (borde a borde) de un hover-taxi o colectivo a > 160 km/h sin tocarlo
    if (hit) { this.combo = 0; this.comboT = 0; for (const c of traffic.cars) c.nmin = undefined; }
    for (const c of traffic.cars) {
      const mdl = c.ty.def.model; if (mdl !== 'hover_taxi' && mdl !== 'colectivo_futurista') continue;
      let d = 1e9; for (const off of c.ty.def.hit) d = Math.min(d, Math.hypot(c.x - Math.sin(c.th) * off - car.x, c.z - Math.cos(c.th) * off - car.z));
      const gap = d - (1.5 + c.ty.def.r);
      if (gap < 2.5 && gap > 0) { if (c.nmin === undefined) c.nmin = { gap, kmh: 0 }; if (gap < c.nmin.gap) c.nmin.gap = gap; c.nmin.kmh = Math.max(c.nmin.kmh, kmh); }
      else if (c.nmin !== undefined) { const n = c.nmin; c.nmin = undefined; if (gap > 0 && n.kmh > 160) this.nearMiss(car, n.kmh); }
    }
    if (this.comboT > 0 && (this.comboT -= dt) <= 0) this.combo = 0;
    // misión
    const a = this.active;
    if (a) {
      a.t += dt; const cp = a.m.cps[a.i], dx = cp.x - car.x, dz = cp.z - car.z, dist = Math.hypot(dx, dz);
      if (dist < cp.r) { a.i++; if (a.i >= a.m.cps.length) { this.finish(true); return; } this.setCp(); this.toast?.(`CHECKPOINT ${a.i}/${a.m.cps.length}`, '◆'); }
      else if (a.t > a.m.limit) { this.finish(false); return; }
      const left = Math.max(0, a.m.limit - a.t), n = a.m.cps.length;
      this.elMis.classList.add('on'); this.elMis.classList.toggle('low', left < 10);
      this.elMis.innerHTML = `<b>${a.m.name.toUpperCase()}</b><div class="tm">${fmt(a.t)}<small> / ${fmt(a.m.limit)}</small></div><div>CHECKPOINT ${Math.min(a.i + 1, n)}/${n} · PUNTOS ${a.pts}</div>`;
      const ang = Math.atan2(-dx * fwd[1] + dz * fwd[0], dx * fwd[0] + dz * fwd[1]);
      this.elArrow.classList.add('on'); this.elArrow.firstElementChild.style.transform = `rotate(${ang}rad)`; this.elArrow.lastElementChild.textContent = `${Math.round(dist)} m`;
      this.cpRing.scale.setScalar(cp.r * (1 + 0.04 * Math.sin(this.t * 5)));
    } else {
      // arcos: cruzarlos inicia la misión
      if (!this.result && this.cool <= 0) for (const m of MISSIONS) if (Math.hypot(m.arch.x - car.x, m.arch.z - car.z) < m.arch.w / 2 && kmh > 5) { this.start(m.id); break; }
    }
  }
  nearMiss(car, kmh) {
    this.combo++; this.comboT = 4;
    const mult = Math.min(this.combo, 9), pts = (50 + Math.round((kmh - 160) / 10) * 5) * mult;
    this.addScore(pts); if (this.active) this.active.pts += pts;
    car.nitro = Math.min(1, car.nitro + 0.1 + 0.03 * mult);
    this.elNm.textContent = `+${pts} CASI CHOQUE x${mult}`; this.elNm.classList.remove('on'); void this.elNm.offsetWidth; this.elNm.classList.add('on');
  }
}
