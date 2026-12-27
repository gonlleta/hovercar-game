import * as THREE from 'three';
import { bakeParts } from './models.js';
import { ROADS, INNER, OUTER, MEDIANS, STOP_Z, SIDEWALK as SW, rng } from './map.js';
import { beamGeometry, beamMaterial, beamMatrix } from './beams.js';
import { asphaltMaterial, brickMaterial, concreteMaterial, windowMaterial, emissiveMaterial, tiledConcrete, groundMaterial } from './materials.js';
import { vertSign, marqueeSign } from './signs.js';

const CH = 100;                    // lado de cada chunk de instancias (frustum culling + descarte por distancia)
const DM = 14;                     // profundidad máxima de edificio (reserva en esquinas)
const UP = new THREE.Vector3(0, 1, 0);
const TINT = new Set(['concrete', 'trim']);  // piezas de los módulos que toman el color del edificio
const WHITE = new THREE.Color(1, 1, 1);
const LAMP_COL = new THREE.Color(1, 0.72, 0.42);
const hsl = (h, s, l) => new THREE.Color().setHSL(h, s, l);
const LABELS = [['TEATRO', '#ff3aa8'], ['PIZZERÍA', '#ff9a30'], ['CAFÉ', '#ffd34a'], ['LIBRERÍA', '#30e8ff'], ['KIOSCO 24 HS', '#7dff6a'], ['EMPANADAS', '#ff6a3a'], ['HOTEL', '#b060ff'], ['BAR 24', '#ff30c8']];
const TOWN_LABELS = [['PIZZA', '#ff9a30'], ['BAR 24', '#ff30c8'], ['HOTEL', '#30e8ff'], ['CAFÉ', '#7dff6a'], ['RADIO', '#b060ff']];

const mat4 = (px, py, pz, ry = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), new THREE.Quaternion().setFromAxisAngle(UP, ry), new THREE.Vector3(sx, sy, sz));
// matriz de un hijo definido en el marco local (lx,ly,lz) de `base`
const child = (base, lx, ly, lz, sx = 1, sy = 1, sz = 1) =>
  base.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(lx, ly, lz), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz)));

// Acumula instancias por (geometría, material) y crea un InstancedMesh exacto por clave al finalizar.
class Batch {
  constructor() { this.map = new Map(); }
  add(key, geo, mat, m, color) {
    let e = this.map.get(key);
    if (!e) this.map.set(key, e = { geo, mat, m: [], c: [], colored: !!color });
    e.m.push(m); e.c.push(color || WHITE);
  }
  addModel(key, parts, m, tint) { for (const p of parts) this.add(key + p.name, p.geometry, p.material, m, TINT.has(p.name) ? tint : null); }
  build(group) {
    for (const e of this.map.values()) {
      const im = new THREE.InstancedMesh(e.geo, e.mat, e.m.length);
      e.m.forEach((m, i) => { im.setMatrixAt(i, m); if (e.colored) im.setColorAt(i, e.c[i]); });
      im.computeBoundingSphere(); group.add(im);
    }
  }
}

// Mundo estático del Microcentro: calles, veredas, manzanas con edificios (instanciados por chunks), farolas,
// bocas de subte, paradas de Metrobus, carteles de Corrientes y el Obelisco.
export class World {
  constructor(scene, reflection, models) {
    this.scene = scene; this.reflection = reflection; this.models = models;
    this.flat = new THREE.Group();   // asfalto + pintura vial: se oculta en el render del reflejo planar
    this.root = new THREE.Group();
    scene.add(this.flat, this.root);
    this.chunks = new Map(); this.lamps = []; this.neons = [];
    this.parts = {};
    const bake = (n, pre) => (models[n] ? bakeParts(models[n], pre) : null);
    for (const n of ['building_a', 'building_b', 'building_c', 'street_lamp', 'boca_subte', 'parada_metrobus']) this.parts[n] = bake(n);
    this.parts.sign_bracket = bake('sign_bracket', new THREE.Matrix4().makeRotationX(Math.PI / 2));
    this.unit = new THREE.BoxGeometry(1, 1, 1);
    this.brickM = brickMaterial(); this.concM = concreteMaterial(); this.winM = windowMaterial();
    this.beamM = beamMaterial({ intensity: 0.32 });
    this.vsign = LABELS.concat(TOWN_LABELS).map(([t, c]) => ({ mat: vertSign(t, c), color: new THREE.Color(c) }));
    this.msign = LABELS.map(([t, c]) => ({ mat: marqueeSign(t, c), color: new THREE.Color(c) }));
    this.planeV = new THREE.PlaneGeometry(2.2, 6.6); this.planeM = new THREE.PlaneGeometry(6.4, 1.6);
    this.buildGround(); this.buildRoads(); this.buildMarkings(); this.buildMedians();
    for (const b of INNER) this.buildBlock(b, true);
    for (const b of OUTER) this.buildBlock(b, false);
    this.buildProps(); this.buildObelisco(); this.buildBeacon();
    for (const c of this.chunks.values()) { c.group = new THREE.Group(); c.batch.build(c.group); this.root.add(c.group); }
  }

  chunk(x, z) {
    const i = Math.floor(x / CH), j = Math.floor(z / CH), k = i + ',' + j;
    let c = this.chunks.get(k);
    if (!c) this.chunks.set(k, c = { batch: new Batch(), x: (i + 0.5) * CH, z: (j + 0.5) * CH });
    return c.batch;
  }
  // Oculta chunks lejanos (la niebla ya los funde): más barato que dibujarlos
  cull(cam, radius) {
    for (const c of this.chunks.values()) {
      if (c.group) c.group.visible = Math.hypot(cam.x - c.x, cam.z - c.z) - CH * 0.75 < radius;
    }
  }

  buildGround() {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), groundMaterial());
    g.rotation.x = -Math.PI / 2; g.position.y = -0.16; this.root.add(g);
  }

  buildRoads() {
    this.roadMeshes = [];
    for (const r of ROADS) {
      const tint = r.kind === '9j' ? new THREE.Color(0.3, 0.31, 0.35) : r.kind === 'cor' ? new THREE.Color(0.32, 0.31, 0.34) : null;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.d), asphaltMaterial(r.d, this.reflection, { width: r.w, plain: true, tint }));
      m.rotation.x = -Math.PI / 2; m.position.set(r.cx, 0.03, r.cz); this.flat.add(m); this.roadMeshes.push(m);
    }
  }

  // Pintura vial (rectángulos planos instanciados): bus lanes del Metrobus, líneas, rayas centrales y cebras
  buildMarkings() {
    const L = { white: [], yellow: [], red: [], dim: [] };
    const rect = (k, cx, cz, sx, sz) => L[k].push([cx, cz, sx, sz]);
    const dashZ = (k, x, z0, z1, w = 0.18, dash = 3, gap = 5) => { for (let z = z0; z + dash <= z1; z += dash + gap) rect(k, x, z + dash / 2, w, dash); };
    const dashX = (k, z, x0, x1, w = 0.18, dash = 3, gap = 5) => { for (let x = x0; x + dash <= x1; x += dash + gap) rect(k, x + dash / 2, z, dash, w); };
    for (const s of [-1, 1]) for (const [z0, z1] of [[-173, -9], [9, 173]]) { // 9 de Julio
      const cz = (z0 + z1) / 2, len = z1 - z0;
      rect('red', s * 5.5, cz, 5, len);               // carril exclusivo de Metrobus
      rect('white', s * 8.1, cz, 0.2, len);
      rect('white', s * 19.6, cz, 0.2, len);
      dashZ('white', s * 14, z0 + 4, z1 - 4);
    }
    for (const s of [-1, 1]) { // Corrientes: doble amarilla central + bordes
      rect('yellow', s * 66.5, -0.18, 93, 0.14); rect('yellow', s * 66.5, 0.18, 93, 0.14);
      rect('white', s * 66.5, -8.6, 93, 0.16); rect('white', s * 66.5, 8.6, 93, 0.16);
      for (let z = -7.5; z <= 7.5; z += 1.1) rect('white', s * 22.5, z, 3.2, 0.55); // cebra
    }
    for (const s of [-1, 1]) { // perímetro: eje discontinuo
      dashX('white', s * 180, 24, 108); dashX('white', s * 180, -108, -24);
      dashZ('white', s * 120, 12, 164); dashZ('white', s * 120, -164, -12);
    }
    const flatGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mats = {
      white: new THREE.Color(0.62, 0.64, 0.68), yellow: new THREE.Color(0.75, 0.58, 0.12), red: new THREE.Color(0.42, 0.06, 0.07), dim: new THREE.Color(0.2, 0.2, 0.22),
    };
    let po = -2;
    for (const k in L) {
      if (!L[k].length) continue;
      const m = new THREE.MeshBasicMaterial({ color: mats[k], transparent: k === 'red', opacity: k === 'red' ? 0.75 : 1, polygonOffset: true, polygonOffsetFactor: po, polygonOffsetUnits: po, depthWrite: false });
      po -= 1;
      const im = new THREE.InstancedMesh(flatGeo, m, L[k].length);
      L[k].forEach(([cx, cz, sx, sz], i) => im.setMatrixAt(i, mat4(cx, 0.036, cz, 0, sx, 1, sz)));
      im.frustumCulled = false; this.flat.add(im);
    }
  }

  buildMedians() {
    const glow = emissiveMaterial(1, 0.5); glow.color.setRGB(0.08, 0.5, 0.8);
    for (const m of MEDIANS) {
      const w = m.x1 - m.x0, d = m.z1 - m.z0;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.24, d), tiledConcrete(w, d));
      slab.position.set((m.x0 + m.x1) / 2, 0.08, (m.z0 + m.z1) / 2); this.root.add(slab);
      for (const x of [m.x0 + 0.1, m.x1 - 0.1]) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, d - 0.4), glow); s.position.set(x, 0.24, (m.z0 + m.z1) / 2); this.root.add(s);
      }
    }
  }

  // Manzana: losa de vereda, relleno interior y fila de edificios por cada lado que da a una calle
  buildBlock(b, inner) {
    const w = b.x1 - b.x0, d = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, d), tiledConcrete(w, d));
    slab.position.set(cx, 0.05, cz); this.root.add(slab);
    if (inner) { // relleno oscuro para que no se vea el vacío entre las filas de edificios
      const fill = new THREE.Mesh(new THREE.BoxGeometry(w - 2 * (SW + 7), 16, d - 2 * (SW + 7)), new THREE.MeshStandardMaterial({ color: 0x14171d, roughness: 1 }));
      fill.position.set(cx, 8, cz); this.root.add(fill);
    }
    const seed = Math.round(b.x0 * 7 + b.z0 * 13 + w);
    for (const side of Object.keys(b.edges)) this.buildRow(b, side, b.edges[side], inner, rng(seed + side.charCodeAt(0) * 977));
  }

  buildRow(b, side, kind, inner, r) {
    const nx = side === 'W' ? -1 : side === 'E' ? 1 : 0, nz = side === 'N' ? -1 : side === 'S' ? 1 : 0;
    const alongZ = side === 'W' || side === 'E';
    const phi = Math.atan2(nx, nz), lampPhi = Math.atan2(-nz, nx);
    const fixed = side === 'W' ? b.x0 + SW : side === 'E' ? b.x1 - SW : side === 'N' ? b.z0 + SW : b.z1 - SW;
    let t0 = alongZ ? b.z0 : b.x0 + SW, t1 = alongZ ? b.z1 : b.x1 - SW;
    if (alongZ && inner) { t0 += SW + DM; t1 -= SW + DM; }
    const at = t => alongZ ? [fixed, t] : [t, fixed];
    const P = this.parts, fac = P.building_a && P.building_b && P.building_c;
    let li = 0;
    for (let t = t0; t0 < t1 && t < t1 - 6;) {
      const bw = Math.min(9 + r() * 7, t1 - t), dep = 11 + r() * 3;
      const [fx, fz] = at(t + bw / 2);
      const hbase = kind === '9j' ? 26 + Math.pow(r(), 1.3) * 40 : kind === 'cor' ? 18 + r() * 20 : 14 + r() * 18;
      this.building(fx, fz, nx, nz, phi, bw, dep, hbase, kind, r, fac, li++);
      t += bw;
    }
    // farolas a lo largo de la vereda (cada ~36 m)
    for (let t = t0 + 10; t < t1 - 6; t += 36) {
      const [fx, fz] = at(t), lx = fx + nx * (SW - 1), lz = fz + nz * (SW - 1);
      if (P.street_lamp) this.chunk(lx, lz).addModel('lamp:', P.street_lamp, mat4(lx, 0, lz, lampPhi));
      const hx = lx + nx * 1.7, hz = lz + nz * 1.7;
      this.chunk(hx, hz).add('beam', beamGeometry, this.beamM, beamMatrix(hx, 8.8, hz, 0, -1, 0, 8.5, 3.2), LAMP_COL);
      this.lamps.push({ x: hx, y: 8.4, z: hz });
    }
    // bocas de subte (en veredas de Corrientes y 9 de Julio)
    if ((kind === 'cor' || kind === '9j') && P.boca_subte) {
      const t = alongZ ? (b.z0 < 0 ? b.z1 - 36 : b.z0 + 36) : (b.x0 < 0 ? b.x1 - 30 : b.x0 + 30);
      const [fx, fz] = at(t), sx = fx + nx * 2, sz = fz + nz * 2;
      this.chunk(sx, sz).addModel('subte:', P.boca_subte, mat4(sx, 0.15, sz, alongZ ? 0 : Math.PI / 2));
    }
  }

  building(fx, fz, nx, nz, phi, w, d, h, kind, r, fac, idx) {
    const ch = this.chunk(fx, fz), P = this.parts;
    const rows = Math.max(2, Math.floor((h - 3) / 3.4)), H = 3 + rows * 3.4, sxm = w / 12.5;
    const col = hsl(0.55 + r() * 0.3, 0.1 + r() * 0.12, 0.6 + r() * 0.3), tint = col.clone().multiplyScalar(0.8);
    const brick = r() < 0.5;
    const bx = fx - nx * (d / 2 + 0.03), bz = fz - nz * (d / 2 + 0.03);
    ch.add(brick ? 'brick' : 'conc', this.unit, brick ? this.brickM : this.concM, mat4(bx, H / 2, bz, phi, w, H, d), col);
    if (r() > 0.45) { // remate escalonado
      const h2 = 3 + r() * 10;
      ch.add(brick ? 'brick' : 'conc', this.unit, brick ? this.brickM : this.concM, mat4(bx - nx * 0.8, H + h2 / 2, bz - nz * 0.8, phi, w * 0.6, h2, d * 0.7), col);
    }
    const base = mat4(fx, 0, fz, phi);
    if (fac) {
      ch.addModel('A:', P.building_a, child(base, 0, 0, 0, sxm, 1, 1), tint);
      for (let rr = 0; rr < Math.min(rows, 5); rr++) ch.addModel('B:', P.building_b, child(base, 0, 3 + rr * 3.4, 0, sxm, 1, 1), tint);
      ch.addModel('C:', P.building_c, child(base, 0, H, 0, sxm, 1, 1), tint);
    }
    // ventanas emisivas (3 vanos por módulo), variando encendidas / apagadas
    for (let rr = 0; rr < Math.min(rows, 18); rr++) for (let c = 0; c < 3; c++) {
      const k = r(); if (k > 0.72) continue;
      const wc = k < 0.3 ? new THREE.Color(1.6, 1.2, 0.6) : k < 0.55 ? new THREE.Color(0.5, 1.4, 1.9) : new THREE.Color(1.5, 1.35, 1.15);
      ch.add('win', this.planeW || (this.planeW = new THREE.PlaneGeometry(1, 1)), this.winM, child(base, (-12.5 / 3 + c * 12.5 / 3) * sxm, 3 + rr * 3.4 + 0.8, 0.04, 1.8, 1.7, 1), wc);
    }
    // carteles: marquesinas luminosas (Corrientes) y banderas verticales con soporte mecánico
    const lab = idx % LABELS.length;
    if (kind === 'cor' && r() < 0.8) {
      const s = this.msign[lab], y = 3.9, px = fx + nx * 1.15, pz = fz + nz * 1.15;
      ch.add('msign' + lab, this.planeM, s.mat, mat4(px, y, pz, phi, Math.min(1, w / 8)), null);
      this.neons.push({ x: px + nx * 2, y: y + 1, z: pz + nz * 2, color: s.color });
      ch.add('beam', beamGeometry, this.beamM, beamMatrix(px, y - 0.4, pz, nx, -0.35, nz, 9, 3.6), s.color);
    }
    if (h > 16 && r() < (kind === 'cor' ? 0.55 : 0.3)) {
      const li = kind === 'cor' ? (idx * 3 + 1) % LABELS.length : LABELS.length + ((r() * TOWN_LABELS.length) | 0);
      const s = this.vsign[li], y = 7 + r() * Math.min(10, h - 14), off = (r() - 0.5) * (w - 3);
      const ax = -nz, az = nx, px = fx + nx * 0.8 + ax * off, pz = fz + nz * 0.8 + az * off;
      const m = mat4(px, y + 3.3, pz, phi);
      ch.add('vsign' + li, this.planeV, s.mat, m, null);
      if (P.sign_bracket) ch.addModel('bracket:', P.sign_bracket, m);
      ch.add('beam', beamGeometry, this.beamM, beamMatrix(px + nx * 0.2, y + 3.3, pz + nz * 0.2, nx, -0.3, nz, 11, 4.5), s.color);
      if (kind === 'cor') this.neons.push({ x: px + nx * 2, y: y + 3, z: pz + nz * 2, color: s.color });
    }
  }

  buildProps() {
    const P = this.parts;
    if (!P.parada_metrobus) return;
    for (const z of STOP_Z) for (const s of [-1, 1]) this.chunk(0, s * z).addModel('metrobus:', P.parada_metrobus, mat4(0, 0.2, s * z, 0));
  }

  buildObelisco() {
    this.obelisk = new THREE.Group();
    const root = this.models.obelisco;
    if (root) for (const p of bakeParts(root)) this.obelisk.add(new THREE.Mesh(p.geometry, p.material));
    else { const m = new THREE.Mesh(new THREE.BoxGeometry(6, 67, 6), new THREE.MeshStandardMaterial({ color: 0x9aa0aa })); m.position.y = 33; this.obelisk.add(m); }
    this.obelisk.position.y = 0.03; this.root.add(this.obelisk);
    // reflectores que iluminan el fuste hacia arriba, perdiéndose en la niebla
    const b = new THREE.InstancedMesh(beamGeometry, beamMaterial({ intensity: 0.28 }), 4);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz], i) => { b.setMatrixAt(i, beamMatrix(sx * 5.4, 0.5, sz * 5.4, -sx * 0.06, 1, -sz * 0.06, 55, 5)); b.setColorAt(i, new THREE.Color(1, 0.86, 0.62)); });
    b.frustumCulled = false; this.root.add(b);
    this.obeliskLight = new THREE.PointLight(0xffc890, 60, 40, 2); this.obeliskLight.position.set(0, 6, 0); this.root.add(this.obeliskLight);
  }

  // Baliza de destino: haz vertical pulsante + anillo emisivo en el suelo
  buildBeacon() {
    this.beacon = new THREE.Group(); this.beacon.visible = false;
    this.beaconMat = beamMaterial({ color: [0.2, 0.95, 1], intensity: 0.9, edge: 1.6, axis: 0.8 });
    const cone = new THREE.Mesh(beamGeometry, this.beaconMat);
    cone.matrixAutoUpdate = false; cone.matrix.copy(beamMatrix(0, 1.7, 0, 0, 1, 0, 120, 3.2)); cone.frustumCulled = false;
    const rmat = emissiveMaterial(1, 0.4); rmat.color.setRGB(0.2, 2.2, 3);
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.12, 8, 40), rmat); this.ring.rotation.x = Math.PI / 2; this.ring.position.y = 0.35;
    this.beacon.add(cone, this.ring); this.scene.add(this.beacon);
  }
  setBeacon(x, z) { this.beacon.position.set(x, 0, z); this.beacon.visible = true; this.dest = { x, z }; }
  clearBeacon() { this.beacon.visible = false; this.dest = null; }
  update(t) {
    if (!this.beacon.visible) return;
    const p = 0.75 + 0.25 * Math.sin(t * 3);
    this.beaconMat.uniforms.uIntensity.value = 0.9 * p; this.ring.scale.setScalar(0.9 + 0.15 * Math.sin(t * 3));
  }
}
