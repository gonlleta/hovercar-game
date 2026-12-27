import { ROADS, INNER, MEDIANS, POIS, HALF } from './map.js';

// Mapa táctico (tecla M): plano vectorial en canvas con el auto en vivo, tráfico cercano y puntos de interés.
const W = 560, H = 800, EX = 150, EZ = 210;   // tamaño del canvas y extensión mostrada del mundo (±EX, ±EZ)
const S = Math.min((W - 40) / (2 * EX), (H - 40) / (2 * EZ));
const px = x => W / 2 + x * S, py = z => H / 2 + z * S;

export class MapUI {
  constructor({ onTeleport, onDestination }) {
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
    this.cv.addEventListener('click', e => { // seleccionar POI tocando su marcador
      const r = this.cv.getBoundingClientRect(), k = W / r.width, mx = (e.clientX - r.left) * k, my = (e.clientY - r.top) * k;
      for (const p of POIS) if (Math.hypot(px(p.bx) - mx, py(p.bz) - my) < 18) this.select(p.id);
    });
    this.select(this.sel);
  }
  select(id) { this.sel = id; for (const li of this.list.children) li.classList.toggle('sel', li.dataset.id === id); }
  toggle(force) { this.open = force ?? !this.open; this.el.classList.toggle('on', this.open); return this.open; }

  draw(car, traffic, t, dest) {
    if (!this.open) return;
    const c = this.ctx;
    c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(6,12,22,0.78)'; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(48,232,255,0.07)'; c.lineWidth = 1; // grilla táctica
    for (let x = -EX; x <= EX; x += 30) { c.beginPath(); c.moveTo(px(x), 0); c.lineTo(px(x), H); c.stroke(); }
    for (let z = -EZ; z <= EZ; z += 30) { c.beginPath(); c.moveTo(0, py(z)); c.lineTo(W, py(z)); c.stroke(); }
    // manzanas
    for (const b of INNER) { c.fillStyle = 'rgba(40,60,90,0.35)'; c.fillRect(px(b.x0), py(b.z0), (b.x1 - b.x0) * S, (b.z1 - b.z0) * S); c.strokeStyle = 'rgba(120,150,200,0.25)'; c.strokeRect(px(b.x0), py(b.z0), (b.x1 - b.x0) * S, (b.z1 - b.z0) * S); }
    // calles
    c.shadowBlur = 8;
    for (const r of ROADS) {
      const col = r.kind === '9j' ? '#30e8ff' : r.kind === 'cor' ? '#ff3aa8' : '#a0b4d0';
      c.shadowColor = col; c.fillStyle = r.kind === '9j' ? 'rgba(48,232,255,0.20)' : r.kind === 'cor' ? 'rgba(255,58,168,0.22)' : 'rgba(160,180,210,0.16)';
      c.fillRect(px(r.cx - r.w / 2), py(r.cz - r.d / 2), r.w * S, r.d * S);
      c.strokeStyle = col; c.globalAlpha = 0.55; c.strokeRect(px(r.cx - r.w / 2), py(r.cz - r.d / 2), r.w * S, r.d * S); c.globalAlpha = 1;
    }
    c.shadowBlur = 0;
    for (const m of MEDIANS) { c.fillStyle = 'rgba(48,232,255,0.45)'; c.fillRect(px(m.x0), py(m.z0), (m.x1 - m.x0) * S, (m.z1 - m.z0) * S); }
    // nombres de calles
    c.fillStyle = 'rgba(230,240,255,0.8)'; c.font = '600 11px Inter, Arial, sans-serif'; c.textAlign = 'center';
    const label = (txt, x, z, rot = 0) => { c.save(); c.translate(px(x), py(z)); c.rotate(rot); c.fillText(txt, 0, 4); c.restore(); };
    label('AV. 9 DE JULIO', 0, -100, -Math.PI / 2); label('AV. 9 DE JULIO', 0, 105, -Math.PI / 2);
    label('AV. CORRIENTES', -66, -2.5); label('AV. CORRIENTES', 66, -2.5);
    label('CALLE CERRITO', -120, -90, -Math.PI / 2); label('AV. C. PELLEGRINI', 120, -90, -Math.PI / 2);
    label('CALLE LAVALLE', -66, -180); label('AV. DE MAYO', 66, 180);
    // Obelisco
    c.shadowColor = '#ffd890'; c.shadowBlur = 14; c.fillStyle = '#ffe2a8';
    c.beginPath(); c.moveTo(px(0), py(0) - 13); c.lineTo(px(0) + 5, py(0) + 6); c.lineTo(px(0) - 5, py(0) + 6); c.closePath(); c.fill(); c.shadowBlur = 0;
    // puntos de interés
    for (const p of POIS) {
      const sel = p.id === this.sel, x = px(p.bx), y = py(p.bz);
      c.strokeStyle = sel ? '#ffd34a' : '#30e8ff'; c.lineWidth = sel ? 2.5 : 1.5;
      c.beginPath(); c.arc(x, y, 9 + (sel ? 2 * Math.sin(t * 5) : 0), 0, 7); c.stroke();
      c.fillStyle = c.strokeStyle; c.beginPath(); c.arc(x, y, 3, 0, 7); c.fill();
    }
    // destino marcado
    if (dest) {
      const x = px(dest.x), y = py(dest.z), p = 0.5 + 0.5 * Math.sin(t * 4);
      c.strokeStyle = '#7dff6a'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 8 + 6 * p, 0, 7); c.stroke();
      c.beginPath(); c.moveTo(x - 10, y); c.lineTo(x + 10, y); c.moveTo(x, y - 10); c.lineTo(x, y + 10); c.stroke();
    }
    // tráfico cercano (puntos sutiles)
    c.fillStyle = 'rgba(255,190,90,0.7)';
    for (const v of traffic.cars) if (Math.hypot(v.x - car.x, v.z - car.z) < 110) { c.beginPath(); c.arc(px(v.x), py(v.z), 2, 0, 7); c.fill(); }
    // jugador: flecha en la dirección de marcha
    c.save(); c.translate(px(car.x), py(car.z)); c.rotate(-car.theta);
    c.shadowColor = '#ff4060'; c.shadowBlur = 12; c.fillStyle = '#ff5a70';
    c.beginPath(); c.moveTo(0, -11); c.lineTo(7, 8); c.lineTo(0, 4); c.lineTo(-7, 8); c.closePath(); c.fill();
    c.restore(); c.shadowBlur = 0;
  }
}
