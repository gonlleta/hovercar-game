export class Hud {
  constructor() {
    this.el = document.getElementById('speed'); this.zone = document.getElementById('zone'); this.dest = document.getElementById('dest');
    this.last = -1; this.lastZone = ''; this.lastDest = '';
  }
  setSpeed(kmh) { const v = Math.round(kmh); if (v !== this.last) { this.last = v; this.el.textContent = v; } }
  setZone(name) { if (name !== this.lastZone) { this.lastZone = name; this.zone.textContent = name; } }
  setDest(text) { if (text !== this.lastDest) { this.lastDest = text; this.dest.textContent = text; this.dest.style.display = text ? 'block' : 'none'; } }
}
