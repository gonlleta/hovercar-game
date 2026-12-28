// Teclado: W/↑ acelerar, S/↓ frenar/reversa, A/D o ←/→ girar. Shift: nitro. Espacio: drift. C: cámara. M abre/cierra el mapa, Esc lo cierra. R cambia de estación de radio.
export class Input {
  constructor({ onMap, onEsc, onRadio, onCamera, onEnter, onRepair, onInteract, onKey } = {}) {
    this.keys = new Set(); this.locked = false;
    const norm = e => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
    addEventListener('keydown', e => {
      const k = norm(e);
      if ('hpitv'.includes(k) && k.length === 1) { if (!e.repeat) onKey?.(k); return; }   // H HUD · P crucero · I motor · T clima · V limpiaparabrisas
      if (k === 'm' && !e.repeat) { onMap?.(); return; }
      if (k === 'r' && !e.repeat) { onRadio?.(); return; }
      if (k === 'f' && !e.repeat) { onRepair?.(); return; }
      if (k === 'e') { this.keys.add('e'); if (!e.repeat) onInteract?.(); return; }
      if (k === 'c' && !e.repeat) { onCamera?.(); return; }
      if (k === 'Enter' && !e.repeat) { onEnter?.(); return; }
      if (k === ' ') e.preventDefault();
      if (k === 'Escape' && !e.repeat) { onEsc?.(); return; }
      this.keys.add(k);
      if (k.startsWith('Arrow')) e.preventDefault();
    });
    addEventListener('keyup', e => this.keys.delete(norm(e)));
    addEventListener('blur', () => this.keys.clear());
  }
  get throttle() { return !this.locked && (this.keys.has('w') || this.keys.has('ArrowUp')); }
  get drift() { return !this.locked && this.keys.has(' '); }
  get turbo() { return !this.locked && this.keys.has('Shift'); }
  get brake() { return !this.locked && (this.keys.has('s') || this.keys.has('ArrowDown')); }
  get steer() { // + = izquierda
    if (this.locked) return 0;
    return ((this.keys.has('a') || this.keys.has('ArrowLeft')) ? 1 : 0) - ((this.keys.has('d') || this.keys.has('ArrowRight')) ? 1 : 0);
  }
}
