import * as THREE from 'three';

// Iluminación nocturna sutil que acompaña a las fuentes emisivas: pocas luces puntuales (cada una cuesta en todos los
// shaders) que se reasignan a los faroles y carteles de neón más cercanos al jugador.
export class NightLights {
  constructor(scene) {
    this.lamps = Array.from({ length: 4 }, () => { const l = new THREE.PointLight(0xffc088, 12, 30, 2); scene.add(l); return l; });
    this.neons = Array.from({ length: 2 }, () => { const l = new THREE.PointLight(0xffd8b0, 12, 30, 2); scene.add(l); return l; });
    this.n = 0;
  }
  update(world, x, z) {
    if (this.n++ % 6) return;
    const nearest = (list, count) => list.map(p => ({ p, d: (p.x - x) ** 2 + (p.z - z) ** 2 })).sort((a, b) => a.d - b.d).slice(0, count);
    nearest(world.lamps, this.lamps.length).forEach(({ p }, i) => this.lamps[i].position.set(p.x, p.y, p.z));
    nearest(world.neons, this.neons.length).forEach(({ p }, i) => { this.neons[i].position.set(p.x, p.y, p.z); this.neons[i].color.copy(p.color).lerp(new THREE.Color(1, 0.85, 0.7), 0.5); });
  }
}
