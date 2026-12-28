import * as THREE from 'three';
import { FOG_COLOR } from './atmosphere.js';

// Relámpagos ocasionales: doble/triple destello que ilumina el cielo, la niebla y el Obelisco (luz direccional + hemisférica
// + color de niebla) y trueno lejano sintetizado con retraso proporcional a la distancia.
export class Storm {
  constructor({ scene, hemi, sun, sky, audio }) {
    Object.assign(this, { scene, hemi, sun, sky, audio });
    this.h0 = hemi.intensity; this.s0 = sun.intensity; this.sc0 = sun.color.clone(); this.p0 = sun.position.clone();
    this.fog0 = new THREE.Color(FOG_COLOR); this.fogF = new THREE.Color(0x7d93bd); this.tmp = new THREE.Color();
    this.mode = 0; this.next = 6 + Math.random() * 8; this.f = null; this.e = 0; this.thunder = [];
  }
  strike() { this.f = { t: 0 }; this.sun.position.set((Math.random() - 0.5) * 80, 40 + Math.random() * 30, (Math.random() - 0.5) * 80); this.thunder.push({ t: 1 + Math.random() * 3.5, s: 0.5 + Math.random() * 0.5 }); }
  update(dt) {
    this.next -= dt; if (this.next <= 0 && !this.f) { if (this.mode === 1) this.strike(); this.next = 24 + Math.random() * 30; }
    let e = 0;
    if (this.f) {
      const t = this.f.t += dt;
      e = Math.max(Math.exp(-t * 10), t > 0.13 ? 0.85 * Math.exp(-(t - 0.13) * 7) : 0, t > 0.34 ? 0.5 * Math.exp(-(t - 0.34) * 6) : 0);
      if (t > 1.2) { this.f = null; e = 0; this.sun.position.copy(this.p0); }
    }
    for (let i = this.thunder.length - 1; i >= 0; i--) { const th = this.thunder[i]; if ((th.t -= dt) <= 0) { this.audio?.thunder(th.s); this.thunder.splice(i, 1); } }
    if (Math.abs(e - this.e) < 1e-3 && e === 0) return; this.e = e;
    this.hemi.intensity = this.h0 + 2.6 * e; this.sun.intensity = this.s0 + 4 * e; this.sun.color.copy(this.sc0).lerp(this.tmp.set(0xc8d8ff), e);
    this.tmp.copy(this.fog0).lerp(this.fogF, e * 0.7); this.scene.fog.color.copy(this.tmp); this.scene.background.copy(this.tmp);
    this.sky.material.uniforms.uFog.value.copy(this.tmp); this.sky.material.uniforms.uFlash.value = e;
  }
}
