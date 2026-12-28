import { XS, ZS, MEDIANS, POIS, HALF } from './map.js';

// Mapa táctico (tecla M): plano vectorial en canvas con el auto en vivo, tráfico cercano y puntos de interés.
const W = 560, H = 800, EX = HALF.x + 12, EZ = HALF.z + 12;   // tamaño del canvas y extensión mostrada del mundo (±EX, ±EZ)
const S = Math.min((W - 40) / (2 * EX), (H - 40) / (2 * EZ));
const px = x => W / 2 + x * S, py = z => H / 2 + z * S;

export class MapUI {
  constructor({ onTeleport, onDestination, missions = [], onMission }) {
    this.el = document.getElementById('map'); this.cv = document.getElementById('mapcv'); this.list = document.getElementById('maplist');
    this.cv.width = W; this.cv.height = H; this.ctx = this.cv.getContext('2d');
    this.open = false; this.sel = POIS[0].id; this.dest = null;
    this.list.innerHTML = '';
    for (const p of POIS) {
      const li = document.createElement('div'); li.className = 'poi'; li.dataset.id = p.id;
      li.innerHTML = `<b>${p.name}</b><div><button data-a="tp">Teletransportar</button><button data-a="dest">Marcar destino</button></div>`;
      li.addEventListener('click', e => {
        this.select(p.id);
        const a = e.target.dataset?.a;
        if (a === 'tp') onTeleport(p); else if (a === 'dest') onDestination(p);
      });
      this.list.appendChild(li);
    }
    this.missions = missions;
    const hd = document.createElement('div'); hd.className = 'mhead'; hd.textContent = 'MISIONES'; this.list.appendChild(hd);
    for (const m of missions) {
      const li = document.createElement('div'); li.className = 'poi mis'; li.dataset.id = m.id;
      li.innerHTML = `<b>${m.name}</b><div class="md">${m.desc}</div><div><button data-a="mis">Iniciar misión</button></div>`;
      li.addEventListener('click', e => { if (e.target.dataset?.a === 'mis') onMission(m.id); });
      this.list.appendChild(li);
    }
    this.cv.addEventListener('click', e => { // seleccionar POI tocando su marcador
      const r = this.cv.getBoundingClientRect(), k = W / r.width, mx = (e.clientX - r.left) * k, my = (e.clientY - r.top) * k;
      for (const p of POIS) if (Math.hypot(px(p.bx) - mx, py(p.bz) - my) < 18) this.select(p.id);
    });
    this.select(this.sel);
  }
  select(id) { this.sel = id; for (const li of this.list.children) if (!li.classList.contains('mis') && !li.classList.contains('mhead')) li.classList.toggle('sel', li.dataset.id === id); }
  toggle(force) { this.open = force ?? !this.open; this.el.classList.toggle('on', this.open); return this.open; }

  draw(car, traffic, t, dest, obj) {
    if (!this.open) return;
    const c = this.ctx;
    c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(6,12,22,0.78)'; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(48,232,255,0.07)'; c.lineWidth = 1; // grilla táctica
    for (let x = -EX; x <= EX; x += 120) { c.beginPath(); c.moveTo(px(x), 0); c.lineTo(px(x), H); c.stroke(); }
    for (let z = -EZ; z <= EZ; z += 180) { c.beginPath(); c.moveTo(0, py(z)); c.lineTo(W, py(z)); c.stroke(); }
    // calles: Av. 9 de Julio (cian) y Av. Corrientes (magenta) resaltadas; el resto en gris azulado
    const road = (s, vertical) => {
      const col = s.kind === '9j' ? '#30e8ff' : s.kind === 'cor' ? '#ff3aa8' : '#a0b4d0';
      c.shadowBlur = s.kind === 'per' ? 0 : 8; c.shadowColor = col;
      c.fillStyle = s.kind === '9j' ? 'rgba(48,232,255,0.28)' : s.kind === 'cor' ? 'rgba(255,58,168,0.32)' : 'rgba(160,180,210,0.20)';
      if (vertical) c.fillRect(px(s.c - s.hw), py(-HALF.z), 2 * s.hw * S, 2 * HALF.z * S); else c.fillRect(px(-HALF.x), py(s.c - s.hw), 2 * HALF.x * S, 2 * s.hw * S);
    };
    for (const s of XS) road(s, true);
    for (const s of ZS) road(s, false);
    c.shadowBlur = 0;
    for (const m of MEDIANS) { c.fillStyle = 'rgba(48,232,255,0.55)'; c.fillRect(px(m.x0), py(m.z0), (m.x1 - m.x0) * S, (m.z1 - m.z0) * S); }
    // nombres de calles
    c.fillStyle = 'rgba(230,240,255,0.85)'; c.font = '600 9px Inter, Arial, sans-serif'; c.textAlign = 'center';
    const label = (txt, x, z, rot = 0) => { c.save(); c.translate(px(x), py(z)); c.rotate(rot); c.fillText(txt, 0, 3); c.restore(); };
    for (const s of XS) { label(s.name, s.c, -HALF.z * 0.55, -Math.PI / 2); label(s.name, s.c, HALF.z * 0.55, -Math.PI / 2); }
    for (const s of ZS) { label(s.name, -HALF.x * 0.55, s.c - 1); label(s.name, HALF.x * 0.55, s.c - 1); }
    // Obelisco
    c.shadowColor = '#ffd890'; c.shadowBlur = 14; c.fillStyle = '#ffe2a8';
    c.beginPath(); c.moveTo(px(0), py(0) - 13); c.lineTo(px(0) + 5, py(0) + 6); c.lineTo(px(0) - 5, py(0) + 6); c.closePath(); c.fill(); c.shadowBlur = 0;
    // puntos de interés
    for (const p of POIS) {
      const sel = p.id === this.sel, x = px(p.bx), y = py(p.bz);
      c.strokeStyle = sel ? '#ffd34a' : '#30e8ff'; c.lineWidth = sel ? 2.5 : 1.5;
      c.beginPath(); c.arc(x, y, 9 + (sel ? 2 * Math.sin(t * 5) : 0), 0, 7); c.stroke();
      c.fillStyle = c.strokeStyle; c.beginPath(); c.arc(x, y, 3, 0, 7); c.fill();
      if (p.icon === 'wrench') {   // llave inglesa del taller
        c.save(); c.translate(x, y); c.rotate(-0.8); c.fillStyle = c.strokeStyle = sel ? '#ffd34a' : '#ffb347'; c.lineWidth = 3; c.lineCap = 'round';
        c.beginPath(); c.moveTo(0, -3); c.lineTo(0, 8); c.stroke(); c.beginPath(); c.arc(0, -6, 4, 0.5, Math.PI * 2 - 0.5); c.stroke(); c.restore();
      }
    }
    // destino marcado
    if (dest) {
      const x = px(dest.x), y = py(dest.z), p = 0.5 + 0.5 * Math.sin(t * 4);
      c.strokeStyle = '#7dff6a'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 8 + 6 * p, 0, 7); c.stroke();
      c.beginPath(); c.moveTo(x - 10, y); c.lineTo(x + 10, y); c.moveTo(x, y - 10); c.lineTo(x, y + 10); c.stroke();
    }
    // misiones: arcos de inicio (rombos) y checkpoints de la misión activa
    for (const m of this.missions) {
      const x = px(m.arch.x), y = py(m.arch.z), col = `rgb(${m.color.map(v => v * 255 | 0)})`;
      c.fillStyle = col; c.shadowColor = col; c.shadowBlur = 8; c.beginPath(); c.moveTo(x, y - 8); c.lineTo(x + 6, y); c.lineTo(x, y + 8); c.lineTo(x - 6, y); c.closePath(); c.fill(); c.shadowBlur = 0;
    }
    const a = obj?.active;
    if (a) {
      c.strokeStyle = '#ffd34a'; c.lineWidth = 1.5; c.beginPath(); a.m.cps.forEach((p, i) => { i ? c.lineTo(px(p.x), py(p.z)) : c.moveTo(px(p.x), py(p.z)); }); c.stroke();
      a.m.cps.forEach((p, i) => { c.fillStyle = i < a.i ? '#506070' : i === a.i ? '#7dff6a' : '#ffd34a'; c.beginPath(); c.arc(px(p.x), py(p.z), i === a.i ? 5 : 3, 0, 7); c.fill(); });
    }
    // tráfico cercano (puntos sutiles)
    c.fillStyle = 'rgba(255,190,90,0.7)';
    for (const v of traffic.cars) if (Math.hypot(v.x - car.x, v.z - car.z) < 260) { c.beginPath(); c.arc(px(v.x), py(v.z), 2, 0, 7); c.fill(); }
    // jugador: flecha en la dirección de marcha
    c.save(); c.translate(px(car.x), py(car.z)); c.rotate(-car.theta);
    c.shadowColor = '#ff4060'; c.shadowBlur = 12; c.fillStyle = '#ff5a70';
    c.beginPath(); c.moveTo(0, -11); c.lineTo(7, 8); c.lineTo(0, 4); c.lineTo(-7, 8); c.closePath(); c.fill();
    c.restore(); c.shadowBlur = 0;
  }
}
