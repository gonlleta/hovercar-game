import { VEHICLES, BODY, NEON } from './garage.js';

// Pantallas: menú principal, controles, garaje y pausa. Todo DOM (sin dependencias); main.js decide el estado del juego.
const div = (id, html, cls = '') => { const e = document.createElement('div'); e.id = id; e.className = 'screen ' + cls; e.innerHTML = html; document.body.appendChild(e); return e; };
const sw = (list, kind) => list.map(c => `<button class="sw" data-k="${kind}" data-c="${c}" style="${c ? 'background:' + c : ''}" title="${c || 'Original'}">${c ? '' : '↺'}</button>`).join('');

export class UI {
  constructor({ audio, look, onLook, onPlay, onResume, onMenu, onAbandon, onQuality, quality }) {
    this.audio = audio; this.look = look; this.h = { onLook, onPlay, onResume, onMenu, onAbandon, onQuality };
    this.menu = div('menu', `<div class="title"><small>BUENOS AIRES · 2077</small><h1>HOVERCAR</h1><p>Microcentro bajo la lluvia</p></div>
      <div class="mbtns"><button data-a="play">Jugar</button><button data-a="garage">Garaje</button><button data-a="controls">Controles</button></div>`);
    this.controls = div('controls', `<div class="panel"><h2>CONTROLES</h2><table>
      <tr><td>W / ↑</td><td>Acelerar</td></tr><tr><td>S / ↓</td><td>Frenar / reversa</td></tr><tr><td>A D / ← →</td><td>Girar</td></tr>
      <tr><td>Shift</td><td>Nitro</td></tr><tr><td>Espacio</td><td>Drift</td></tr><tr><td>C</td><td>Cambiar cámara</td></tr>
      <tr><td>R</td><td>Radio</td></tr><tr><td>M</td><td>Mapa y misiones</td></tr><tr><td>E</td><td>Taller (dentro del box amarillo)</td></tr><tr><td>Esc</td><td>Pausa</td></tr><tr><td>Enter</td><td>Reiniciar misión (resultado)</td></tr></table>
      <div class="rb"><button data-a="menu">Volver</button></div></div>`);
    this.garage = div('garage', `<div class="panel side"><h2>GARAJE</h2>
      <div class="gl">Vehículo</div><div class="vh">${VEHICLES.map(v => `<button data-k="vehicle" data-c="${v.id}">${v.name}</button>`).join('')}</div>
      <div class="gl">Color de carrocería</div><div class="sws">${sw(BODY, 'body')}<input type="color" data-k="body" title="Personalizado"></div>
      <div class="gl">Neones / cálipers</div><div class="sws">${sw(NEON, 'neon')}<input type="color" data-k="neon" title="Personalizado"></div>
      <div class="rb"><button data-a="menu">Listo</button></div></div>`);
    this.pause = div('pause', `<div class="panel"><h2>PAUSA</h2>
      <label>Volumen general <input type="range" id="vol" min="0" max="100"><b id="volv"></b></label>
      <label>Volumen de radio <input type="range" id="rvol" min="0" max="100"><b id="rvolv"></b></label>
      <div class="rb"><button id="qbtn" data-a="quality">Calidad: ${quality}</button></div>
      <div class="rb col"><button data-a="resume">Retomar [Esc]</button><button data-a="abandon" id="abandon">Abandonar misión</button><button data-a="menu2">Volver al menú</button></div></div>`);
    for (const s of [this.menu, this.controls, this.garage, this.pause]) s.addEventListener('click', e => this.click(e));
    const bind = (id, get, set) => { const r = document.getElementById(id), v = document.getElementById(id + 'v'); r.value = Math.round(get() * 100); v.textContent = r.value + '%'; r.addEventListener('input', () => { set(r.value / 100); v.textContent = r.value + '%'; }); };
    bind('vol', () => audio.volume, v => { audio.volume = v; }); bind('rvol', () => audio.radioVolume, v => { audio.radioVolume = v; });
    this.garage.addEventListener('input', e => { const k = e.target.dataset?.k; if (k && e.target.type === 'color') this.set(k, e.target.value); });
    this.refresh();
  }
  click(e) {
    const t = e.target.closest('button'); if (!t) return;
    const a = t.dataset.a, k = t.dataset.k;
    if (k) { this.set(k, t.dataset.c); return; }
    if (a === 'play') this.h.onPlay(); else if (a === 'garage') this.h.onMenu('garage'); else if (a === 'controls') this.h.onMenu('controls');
    else if (a === 'menu') this.h.onMenu('menu'); else if (a === 'resume') this.h.onResume(); else if (a === 'abandon') this.h.onAbandon();
    else if (a === 'menu2') this.h.onMenu('menu', true); else if (a === 'quality') t.textContent = this.h.onQuality();
  }
  set(k, v) { this.look[k] = v; this.h.onLook(this.look); this.refresh(); }
  refresh() {
    for (const b of this.garage.querySelectorAll('button[data-k]')) b.classList.toggle('sel', this.look[b.dataset.k] === b.dataset.c);
  }
  show(name, extra = {}) {   // name: 'menu' | 'controls' | 'garage' | 'pause' | null
    for (const [k, s] of Object.entries({ menu: this.menu, controls: this.controls, garage: this.garage, pause: this.pause })) s.classList.toggle('on', k === name);
    if (name === 'pause') { document.getElementById('abandon').style.display = extra.mission ? '' : 'none'; document.getElementById('qbtn').textContent = extra.quality; }
  }
}
