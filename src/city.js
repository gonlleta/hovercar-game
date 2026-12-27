import * as THREE from 'three';
import { bakeParts } from './models.js';
import { ROAD_W } from './road.js';
import { beamGeometry, beamMaterial, beamMatrix } from './beams.js';
import { brickMaterial, concreteMaterial, rustMaterial, emissiveMaterial, windowMaterial, signMaterial } from './materials.js';

const L = 50, S = 10;            // longitud de segmento y cantidad de segmentos en el anillo
const REBASE = 400;              // segmentos tras los cuales se reinicia el scroll (evita pérdida de precisión)
const SIGNS = ['PIZZA', 'BAR 24', 'HOTEL', 'CAFÉ', 'RADIO'];
const SIGN_COLORS = ['#ff9a30', '#ff30c8', '#30e8ff', '#7dff6a', '#b060ff'];
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler(), _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);
const mat = (px, py, pz, sx, sy, sz, ry = 0) => _m.compose(_p.set(px, py, pz), _q.setFromEuler(_e.set(0, ry, 0)), _s.set(sx, sy, sz));

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Una capa = un InstancedMesh con una reserva fija de instancias por segmento.
class Layer {
  constructor(geo, mat, perSeg, colored = true) {
    this.perSeg = perSeg; this.colored = colored;
    this.mesh = new THREE.InstancedMesh(geo, mat, perSeg * S);
    this.mesh.frustumCulled = false;
    if (colored) this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    for (let i = 0; i < perSeg * S; i++) this.mesh.setMatrixAt(i, ZERO);
  }
  begin(slot) { this.base = slot * this.perSeg; this.n = 0; }
  add(matrix, color) {
    if (this.n >= this.perSeg) return;
    const i = this.base + this.n++;
    this.mesh.setMatrixAt(i, matrix);
    if (this.colored && color) this.mesh.setColorAt(i, color);
  }
  end() {
    for (; this.n < this.perSeg; this.n++) this.mesh.setMatrixAt(this.base + this.n, ZERO);
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

function signTexture(text, color) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 384;
  const x = c.getContext('2d');
  x.fillStyle = '#0a0a16'; x.fillRect(0, 0, 128, 384);
  x.strokeStyle = color; x.lineWidth = 6; x.shadowColor = color; x.shadowBlur = 14; x.strokeRect(8, 8, 112, 368);
  const chars = [...text.replace(' ', '')];
  const step = 352 / chars.length;
  x.fillStyle = color; x.font = `bold ${Math.min(76, step * 0.85)}px Arial, sans-serif`;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  chars.forEach((ch, i) => x.fillText(ch, 64, 16 + step * (i + 0.5)));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const SIGN_COLS = SIGN_COLORS.map(c => new THREE.Color(c)), LAMP_COL = new THREE.Color(1, 0.72, 0.42);
const hsl = (h, s, l) => new THREE.Color().setHSL(h, s, l);

export class City {
  constructor(scene) {
    this.group = new THREE.Group(); scene.add(this.group);
    this.scroll = 0; this.gBase = 0;
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
    this.brick = new Layer(unitBox, brickMaterial(), 16);                        // edificios de ladrillo
    this.conc = new Layer(unitBox, concreteMaterial(), 32);                      // edificios de hormigón + cornisas
    this.misc = new Layer(unitBox, rustMaterial(), 32);                          // aires acondicionados y brazos (metal oxidado)
    this.cylLit = new Layer(unitCyl, rustMaterial(), 24);                        // tuberías y postes
    this.boxBasic = new Layer(unitBox, emissiveMaterial(1, 0.5), 64);            // lámparas y cables
    this.windows = new Layer(new THREE.PlaneGeometry(1, 1), windowMaterial(), 450);
    this.signs = SIGNS.map((t, i) => new Layer(new THREE.PlaneGeometry(2.2, 6.6), signMaterial(signTexture(t, SIGN_COLORS[i])), 3, false));
    this.beams = new Layer(beamGeometry, beamMaterial({ intensity: 0.32 }), 24);   // haces volumétricos de faroles y carteles
    this.layers = [this.brick, this.conc, this.misc, this.cylLit, this.boxBasic, this.windows, ...this.signs, this.beams];
    for (const l of this.layers) this.group.add(l.mesh);
    this.g = Array.from({ length: S }, (_, i) => i - 1);
    for (let i = 0; i < S; i++) this.regen(i);
  }

  // Sustituye postes y estructuras de carteles por los GLB de Blender (instanciados, una capa por material)
  useModels(lamp, bracket, all = {}) {
    const TINT = new Set(['concrete', 'trim']);   // piezas que toman el color del edificio (instanceColor)
    const make = (root, perSeg, pre) => {
      if (!root) return null;
      const subs = bakeParts(root, pre).map(p => new Layer(p.geometry, p.material, perSeg, TINT.has(p.name)));
      for (const l of subs) { this.layers.push(l); this.group.add(l.mesh); }
      return { add: (m, c) => subs.forEach(l => l.add(m, c)) };
    };
    // módulos de fachada con relieve real (Blender): planta baja + pisos apilados + remate
    if (all.building_a && all.building_b && all.building_c) {
      this.facA = make(all.building_a, 8); this.facB = make(all.building_b, 80); this.facC = make(all.building_c, 16);
    }
    this.lampM = make(lamp, 4);
    this.bracketM = make(bracket, 8, new THREE.Matrix4().makeRotationX(Math.PI / 2)); // marco local del cartel: alto en Y, normal +Z
    for (let i = 0; i < S; i++) this.regen(i);
  }

  advance(dist) {
    this.scroll += dist;
    for (let i = 0; i < S; i++) {
      if (this.scroll - (this.g[i] + 1) * L > 20) { this.g[i] += S; this.regen(i); }
    }
    if (this.scroll > L * REBASE) { // los segmentos se regeneran con la misma semilla: sin saltos visibles
      this.scroll -= L * REBASE; this.gBase += REBASE;
      for (let i = 0; i < S; i++) { this.g[i] -= REBASE; this.regen(i); }
    }
    this.group.position.z = this.scroll;
  }

  regen(slot) {
    const g = this.g[slot], z0 = -g * L;
    const r = rng((g + this.gBase) * 374761393 + 1013904223);
    for (const l of this.layers) l.begin(slot);
    const { brick, conc, misc, cylLit, boxBasic, windows, beams } = this;

    for (const side of [-1, 1]) {
      const ry = -side * Math.PI / 2; // orienta planos hacia la avenida
      for (let b = 0; b < 4; b++) {
        const zc = z0 - 6.25 - b * 12.5;
        const dz = 9 + r() * 3, dx = 8 + r() * 10;
        const xin = side * (ROAD_W / 2 + 5 + r() * 2.5);
        const h = 12 + Math.pow(r(), 1.6) * 55;
        const cx = xin + side * dx / 2;
        const col = hsl(0.55 + r() * 0.3, 0.1 + r() * 0.12, 0.6 + r() * 0.3);
        const body = r() < 0.5 ? brick : conc, cornice = new THREE.Color(0.7, 0.7, 0.75);
        body.add(mat(cx, h / 2, zc, dx, h, dz), col);
        if (!this.facC) conc.add(mat(cx, h + 0.3, zc, dx + 0.6, 0.6, dz + 0.6), cornice);
        if (r() > 0.45) { // remate escalonado
          const h2 = 4 + r() * 14, dx2 = dx * 0.6, dz2 = dz * 0.8;
          const cx2 = xin + side * (dx - dx2 / 2 - 0.5);
          body.add(mat(cx2, h + 0.6 + h2 / 2, zc, dx2, h2, dz2), col);
          if (!this.facC) conc.add(mat(cx2, h + 0.6 + h2 + 0.3, zc, dx2 + 0.6, 0.6, dz2 + 0.6), cornice);
        }
        // ventanas en grilla sobre la fachada que da a la avenida
        const fac = !!this.facB;
        const cols = fac ? 3 : Math.max(2, Math.floor(dz / 2.7)), rows = Math.min(fac ? 11 : 14, Math.floor((h - 3) / 3.4)), sp = dz / cols;
        if (fac) { // módulos con relieve: base con marquesina, pisos con marcos/balcones/cañerías, cornisa
          const tint = col.clone().multiplyScalar(0.8), sxm = dz / 12.5;
          this.facA.add(mat(xin, 0, zc, sxm, 1, 1, ry), tint);
          for (let rr = 0; rr < rows; rr++) this.facB.add(mat(xin, 3 + rr * 3.4, zc, sxm, 1, 1, ry), tint);
          this.facC.add(mat(xin, h, zc, sxm, 1, 1, ry), tint);
        }
        for (let rr = 0; rr < rows; rr++) for (let c = 0; c < cols; c++) {
          const k = r(); if (k > 0.72) continue;
          const wc = k < 0.3 ? new THREE.Color(1.6, 1.2, 0.6) : k < 0.55 ? new THREE.Color(0.5, 1.4, 1.9) : new THREE.Color(1.5, 1.35, 1.15);
          windows.add(mat(xin - side * 0.03, 3 + rr * 3.4 + 0.8, zc - dz / 2 + sp * (c + 0.5), fac ? 1.8 : 1.3, 1.7, 1, ry), wc);
        }
        // aires acondicionados
        const nAc = this.facB ? 0 : 1 + ((r() * 3) | 0);
        for (let a = 0; a < nAc; a++)
          misc.add(mat(xin - side * 0.45, 4 + r() * (h - 6), zc + (r() - 0.5) * (dz - 2), 0.9, 0.6, 1.3), new THREE.Color(0.35, 0.37, 0.42));
        // tuberías verticales
        if (!this.facB) for (const e of [-1, 1])
          cylLit.add(mat(xin - side * 0.2, h / 2, zc + e * (dz / 2 - 0.4), 0.22, h, 0.22), new THREE.Color(0.3, 0.17, 0.12));
        // carteles verticales
        if (h > 16 && r() < 0.45) {
          const si = (r() * SIGNS.length) | 0;
          const y = Math.min(7 + r() * (h - 14), 38);
          const sz = zc + (r() - 0.5) * (dz - 3);
          const sm = mat(xin - side * 0.8, y + 3.3, sz, 1, 1, 1, ry);
          this.signs[si].add(sm);
          if (this.bracketM) this.bracketM.add(sm);
          beams.add(beamMatrix(xin - side * 1.0, y + 3.3, sz, -side, -0.3, 0, 11, 4.5), SIGN_COLS[si]);
        }
      }
      // postes de luz + cables aéreos
      const px = side * (ROAD_W / 2 + 0.8);
      for (let j = 0; j < 2; j++) {
        const pz = z0 - 12.5 - j * 25;
        if (this.lampM) this.lampM.add(mat(px, 0, pz, 1, 1, 1, side > 0 ? Math.PI : 0)); // brazo hacia la avenida
        else {
          cylLit.add(mat(px, 4.5, pz, 0.25, 9, 0.25), new THREE.Color(0.2, 0.2, 0.26));
          misc.add(mat(px - side * 0.9, 9, pz, 1.8, 0.15, 0.15), new THREE.Color(0.2, 0.2, 0.26));
          boxBasic.add(mat(px - side * 1.7, 8.9, pz, 0.9, 0.15, 0.5), new THREE.Color(2.0, 1.55, 0.95));
        }
        beams.add(beamMatrix(px - side * 1.7, 8.8, pz, 0, -1, 0, 8.5, 3.2), LAMP_COL);
        for (const o of [-0.35, 0.35]) // dos hilos hasta el poste siguiente
          this.cable(boxBasic, new THREE.Vector3(px + o, 8.4, pz), new THREE.Vector3(px + o, 8.4, pz - 25), 0.6);
        if (side === -1) // cable transversal sobre la avenida
          this.cable(boxBasic, new THREE.Vector3(-px, 8.0, pz), new THREE.Vector3(px, 8.0, pz), 0.9);
      }
    }
    for (const l of this.layers) l.end();
  }

  cable(layer, a, b, sag) {
    const N = 4, col = new THREE.Color(0.1, 0.1, 0.16);
    const pt = t => new THREE.Vector3().lerpVectors(a, b, t).setY(a.y - sag * 4 * t * (1 - t));
    let prev = pt(0);
    for (let i = 1; i <= N; i++) {
      const cur = pt(i / N), len = prev.distanceTo(cur);
      _q.setFromRotationMatrix(_m.lookAt(prev, cur, UP));
      layer.add(_m.compose(_p.addVectors(prev, cur).multiplyScalar(0.5), _q, _s.set(0.05, 0.05, len)), col);
      prev = cur;
    }
  }
}
