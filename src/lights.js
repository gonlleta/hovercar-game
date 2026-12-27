import * as THREE from 'three';

// Iluminación nocturna sutil que acompaña a las fuentes emisivas: pocas luces puntuales (cada una cuesta en todos los
// shaders) que se reciclan junto con los postes (cada 25 m) y los carteles de neón (cada 50 m).
const POLE = 25, NEON = 50;
export class NightLights {
  constructor(scene) {
    this.lamps = Array.from({ length: 4 }, () => {
      const l = new THREE.PointLight(0xffb878, 26, 32, 2); scene.add(l); return l;
    });
    this.neons = Array.from({ length: 2 }, () => {
      const l = new THREE.PointLight(0xff30d0, 55, 40, 2); scene.add(l); return l;
    });
  }
  update(scroll) {
    const pc = Math.floor(scroll / POLE), ph = scroll % POLE;
    this.lamps.forEach((l, i) => {
      const side = (pc + i) % 2 === 0 ? 1 : -1;
      l.position.set(side * 5.2, 8.6, ph - POLE / 2 - POLE * i);
      l.intensity = 26 * (i === 3 ? 1 - ph / POLE : 1); // el más lejano aparece con fundido
    });
    const nc = Math.floor(scroll / NEON), np = scroll % NEON;
    this.neons.forEach((l, k) => {
      const n = nc + k, odd = Math.abs(n) % 2 === 1;
      l.color.setHex(odd ? 0x30e0ff : 0xff30d0);
      l.position.set((odd ? -1 : 1) * 9.5, 11, np - NEON / 2 - NEON * k);
      l.intensity = 55 * (k === 1 ? 1 - np / NEON : 1);
    });
  }
}
