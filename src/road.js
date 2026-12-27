import * as THREE from 'three';
import { asphaltMaterial, emissiveMaterial, sidewalkMaterial, groundMaterial } from './materials.js';
export const ROAD_W = 12;
const LEN = 700;

// Calzada estática (el auto está fijo en z=0); la textura PBR del asfalto (con rayas pintadas) se desplaza por offset.
export class Road {
  constructor(scene, reflection) {
    const zc = -LEN / 2 + 60;
    this.mat = asphaltMaterial(LEN, reflection);
    const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, LEN), this.mat);
    road.rotation.x = -Math.PI / 2; road.position.set(0, 0.03, zc); scene.add(road); this.mesh = road;
    const box = (w, h, x, y, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, LEN), mat); m.position.set(x, y, zc); scene.add(m); };
    box(300, 0.02, 0, -0.16, groundMaterial()); // bien por debajo de la calzada: evita z-fighting a distancia
    const side = sidewalkMaterial(LEN), glow = emissiveMaterial(1, 0.5); glow.color.setRGB(0.16, 0.2, 0.28);
    for (const s of [-1, 1]) { box(4, 0.2, s * 8, 0.1, side); box(0.25, 0.15, s * (ROAD_W / 2), 0.1, glow); }
  }
  update(scroll) {
    const { scrollTextures, tileLen } = this.mat.userData;
    for (const t of scrollTextures) t.offset.y = (scroll / tileLen) % 1;
  }
}
