export class Hud {
  constructor() {
    this.el = document.getElementById('speed'); this.zone = document.getElementById('zone'); this.dest = document.getElementById('dest');
    this.last = -1; this.lastZone = ''; this.lastDest = '';
  }
  setNitro(v, on, locked) {
    const el = this.nitroEl || (this.nitroEl = document.getElementById('nitro')); if (!el) return;
    el.firstElementChild.style.width = (v * 100).toFixed(0) + '%';
    el.classList.toggle('on', on); el.classList.toggle('low', locked);
  }
  toast(text, icon = '♪') { // aviso breve (nombre de la estación de radio)
    const el = document.getElementById('radio'); if (!el) return;
    el.textContent = icon + ' ' + text; el.classList.add('on'); clearTimeout(this._tt); this._tt = setTimeout(() => el.classList.remove('on'), 2600);
  }
  setSpeed(kmh) { const v = Math.round(kmh); if (v !== this.last) { this.last = v; this.el.textContent = v; } }
  setZone(name) { if (name !== this.lastZone) { this.lastZone = name; this.zone.textContent = name; } }
  setDest(text) { if (text !== this.lastDest) { this.lastDest = text; this.dest.textContent = text; this.dest.style.display = text ? 'block' : 'none'; } }
}
