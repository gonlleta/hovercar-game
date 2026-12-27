export class Hud {
  constructor() { this.el = document.getElementById('speed'); this.last = -1; }
  setSpeed(kmh) { const v = Math.round(kmh); if (v !== this.last) { this.last = v; this.el.textContent = v; } }
}
