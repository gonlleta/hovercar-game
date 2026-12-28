import * as THREE from 'three';
import { bakeParts } from './models.js';
import { XS, ZS, BLOCKS, MEDIANS, HALF, SIDEWALK as SW, rng } from './map.js';
import { beamGeometry, beamMaterial, beamMatrix } from './beams.js';
import { asphaltMaterial, brickMaterial, concreteMaterial, windowMaterial, emissiveMaterial, tiledConcrete, groundMaterial } from './materials.js';
import { vertSign, marqueeSign } from './signs.js';

const BUILD_R = 200, DROP_R = 260;  // las manzanas se construyen / descartan según la distancia al jugador (streaming)
const DM = 14;                      // profundidad máxima de edificio (reserva en esquinas)
const DR = 3;                       // filas de módulos Blender con relieve por edificio (el resto del fuste es caja + ventanas)
const UP = new THREE.Vector3(0, 1, 0);
const TINT = new Set(['concrete', 'trim']);  // piezas de los módulos que toman el color del edificio
const WHITE = new THREE.Color(1, 1, 1);
const LAMP_COL = new THREE.Color(1, 0.72, 0.42);
const hsl = (h, s, l) => new THREE.Color().setHSL(h, s, l);
const LABELS = [['TEATRO', '#d98f9c'], ['PIZZERÍA', '#e0a458'], ['CAFÉ', '#e8d29a'], ['LIBRERÍA', '#a9cdd4'], ['KIOSCO 24 HS', '#a8cf9c'], ['EMPANADAS', '#d98a62'], ['HOTEL', '#c4b4d6'], ['BAR 24', '#e0b0a0']];
const TOWN_LABELS = [['PIZZA', '#e0a458'], ['BAR 24', '#e0b0a0'], ['HOTEL', '#a9cdd4'], ['CAFÉ', '#e8d29a'], ['RADIO', '#c4b4d6']];
const MODELS = ['building_a', 'building_b', 'building_c', 'building_d', 'tower_glass', 'tower_top', 'street_lamp', 'boca_subte', 'parada_metrobus',
  'tree', 'traffic_light', 'kiosco', 'banco', 'vereda_modulo'];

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
      im.castShadow = true; im.computeBoundingSphere(); group.add(im);
    }
  }
}

// Mundo estático de Buenos Aires: calles en grilla (planos), medianas, y manzanas construidas por streaming
// (veredas, árboles, semáforos, kioscos, bancos, farolas, subtes y edificios hechos con módulos de Blender, instanciados por manzana).
export class World {
  constructor(scene, reflection, models) {
    this.scene = scene; this.reflection = reflection; this.models = models;
    this.flat = new THREE.Group();   // asfalto + pintura vial: se oculta en el render del reflejo planar
    this.root = new THREE.Group();
    scene.add(this.flat, this.root);
    this.lamps = []; this.neons = []; this.cache = new Map();
    this.parts = {};
    for (const n of MODELS) this.parts[n] = models[n] ? bakeParts(models[n]) : null;
    this.parts.sign_bracket = models.sign_bracket ? bakeParts(models.sign_bracket, new THREE.Matrix4().makeRotationX(Math.PI / 2)) : null;
    this.unit = new THREE.BoxGeometry(1, 1, 1);
    this.brickM = brickMaterial(); this.concM = concreteMaterial(); this.winM = windowMaterial();
    this.fillM = new THREE.MeshStandardMaterial({ color: 0x14171d, roughness: 1 });
    this.beamM = beamMaterial({ intensity: 0.32 });
    this.vsign = LABELS.concat(TOWN_LABELS).map(([t, c]) => ({ mat: vertSign(t, c), color: new THREE.Color(c) }));
    this.msign = LABELS.map(([t, c]) => ({ mat: marqueeSign(t, c), color: new THREE.Color(c) }));
    this.planeV = new THREE.PlaneGeometry(2.2, 6.6); this.planeM = new THREE.PlaneGeometry(6.4, 1.6);
    this.buildGround(); this.buildRoads(); this.buildMarkings(); this.buildMedians(); this.buildObelisco(); this.buildBeacon();
  }

  // ---- streaming de manzanas ----
  stream(x, z, budget = 2) {
    if (this._sx !== undefined && Math.hypot(x - this._sx, z - this._sz) > 100) budget = 999;   // teletransporte
    this._sx = x; this._sz = z;
    let changed = false; const cand = [];
    for (const b of BLOCKS) {
      b.d = Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.z0 - z, 0, z - b.z1));
      if (b.group) { if (b.d > DROP_R) { this.unbuild(b); changed = true; } } else if (b.d < BUILD_R) cand.push(b);
    }
    cand.sort((a, c) => a.d - c.d);
    for (const b of cand.slice(0, budget)) { this.build(b); changed = true; }
    if (changed) {
      this.lamps = []; this.neons = [];
      for (const b of BLOCKS) if (b.group) { this.lamps.push(...b.lamps); this.neons.push(...b.neons); }
    }
  }
  build(b) {
    const cur = this.cur = { batch: new Batch(), group: new THREE.Group(), lamps: [], neons: [] };
    this.buildBlock(b);
    cur.batch.build(cur.group); this.root.add(cur.group);
    b.group = cur.group; b.lamps = cur.lamps; b.neons = cur.neons; this.cur = null;
  }
  unbuild(b) {
    this.root.remove(b.group);
    b.group.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
    b.group = null; b.lamps = b.neons = null;
  }
  // Oculta manzanas lejanas (la niebla ya las funde): más barato que dibujarlas
  cull(cam, radius) {
    this.ground.position.set(cam.x, -0.16, cam.z);
    for (const b of BLOCKS) {
      if (!b.group) continue;
      const d = Math.hypot(Math.max(b.x0 - cam.x, 0, cam.x - b.x1), Math.max(b.z0 - cam.z, 0, cam.z - b.z1));
      b.group.visible = d < radius;
    }
  }

  buildGround() {
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), groundMaterial());
    this.ground.rotation.x = -Math.PI / 2; this.ground.position.y = -0.16; this.root.add(this.ground);
  }

  // Una calzada continua por calle. Las Este-Oeste usan polygonOffset para no parpadear sobre las Norte-Sur en los cruces.
  buildRoads() {
    const mk = (len, wid, kind, alongX) => {
      const tint = kind === '9j' ? new THREE.Color(0.3, 0.31, 0.35) : kind === 'cor' ? new THREE.Color(0.32, 0.31, 0.34) : null;
      const mat = asphaltMaterial(len, this.reflection, { width: wid, plain: true, tint });
      const g = new THREE.PlaneGeometry(wid, len).rotateX(-Math.PI / 2);
      if (alongX) { g.rotateY(Math.PI / 2); mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -1; }
      const rm = new THREE.Mesh(g, mat); rm.receiveShadow = true; return rm;
    };
    for (const s of XS) { const m = mk(2 * HALF.z, 2 * s.hw, s.kind, false); m.position.set(s.c, 0.03, 0); this.flat.add(m); }
    for (const s of ZS) { const m = mk(2 * HALF.x, 2 * s.hw, s.kind, true); m.position.set(0, 0.03, s.c); this.flat.add(m); }
  }

  // Pintura vial (rectángulos planos instanciados): bus lanes del Metrobus, líneas, rayas centrales y cebras
  buildMarkings() {
    const L = { white: [], yellow: [], red: [], dim: [] };
    const rect = (k, cx, cz, sx, sz) => L[k].push([cx, cz, sx, sz]);
    const dashZ = (k, x, z0, z1, w = 0.18, dash = 3, gap = 5) => { for (let z = z0; z + dash <= z1; z += dash + gap) rect(k, x, z + dash / 2, w, dash); };
    const dashX = (k, z, x0, x1, w = 0.18, dash = 3, gap = 5) => { for (let x = x0; x + dash <= x1; x += dash + gap) rect(k, x + dash / 2, z, dash, w); };
    const rows = [], cols = [];
    for (let j = 0; j < 10; j++) rows.push([ZS[j].c + ZS[j].hw, ZS[j + 1].c - ZS[j + 1].hw]);
    for (let i = 0; i < 12; i++) cols.push([XS[i].c + XS[i].hw, XS[i + 1].c - XS[i + 1].hw]);
    for (const s of XS) for (const [z0, z1] of rows) {            // calles Norte-Sur, tramo a tramo
      const cz = (z0 + z1) / 2, len = z1 - z0;
      if (s.kind === '9j') {
        for (const q of [-1, 1]) {
          rect('red', s.c + q * 5.5, cz, 5, len);                  // carril exclusivo de Metrobus
          rect('white', s.c + q * 8.1, cz, 0.2, len); rect('white', s.c + q * 19.6, cz, 0.2, len);
          dashZ('white', s.c + q * 14, z0 + 4, z1 - 4);
        }
      } else dashZ('white', s.c, z0 + 4, z1 - 4);
    }
    for (const s of ZS) for (const [x0, x1] of cols) {            // calles Este-Oeste
      const cx = (x0 + x1) / 2, len = x1 - x0;
      if (s.kind === 'cor') {
        rect('yellow', cx, s.c - 0.18, len, 0.14); rect('yellow', cx, s.c + 0.18, len, 0.14);
        rect('white', cx, s.c - 8.6, len, 0.16); rect('white', cx, s.c + 8.6, len, 0.16);
      } else dashX('white', s.c, x0 + 4, x1 - 4);
    }
    // cebras en los cruces con la 9 de Julio o Corrientes (los 4 accesos de cada cruce)
    for (const sx of XS) for (const sz of ZS) {
      if (sx.kind === 'per' && sz.kind === 'per') continue;
      for (const q of [-1, 1]) {
        const zz = sz.c + q * (sz.hw + 2.6), xx = sx.c + q * (sx.hw + 2.6);
        for (let o = -sx.hw + 1; o <= sx.hw - 0.9; o += 1.1) rect('white', sx.c + o, zz, 0.55, 3.2);
        for (let o = -sz.hw + 1; o <= sz.hw - 0.9; o += 1.1) rect('white', xx, sz.c + o, 3.2, 0.55);
      }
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
    const glow = emissiveMaterial(1, 0.5); glow.color.setRGB(0.1, 0.35, 0.5);
    for (const m of MEDIANS) {
      const w = m.x1 - m.x0, d = m.z1 - m.z0;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.24, d), this.slabMat(w, d));
      slab.position.set((m.x0 + m.x1) / 2, 0.08, (m.z0 + m.z1) / 2); slab.receiveShadow = true; this.root.add(slab);
      for (const x of [m.x0 + 0.1, m.x1 - 0.1]) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, d - 0.4), glow); s.position.set(x, 0.24, (m.z0 + m.z1) / 2); this.root.add(s);
      }
    }
  }

  slabMat(w, d) { const k = `m${Math.round(w)}x${Math.round(d)}`; return this.cached(k, () => tiledConcrete(w, d)); }
  cached(k, make) { let v = this.cache.get(k); if (!v) this.cache.set(k, v = make()); return v; }

  // Manzana: losa de vereda, relleno interior y fila de edificios por cada lado que da a una calle
  buildBlock(b) {
    const w = b.x1 - b.x0, d = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, g = this.cur.group;
    const slab = new THREE.Mesh(this.cached(`sg${Math.round(w)}x${Math.round(d)}`, () => new THREE.BoxGeometry(w, 0.2, d)), this.slabMat(w, d));
    slab.position.set(cx, 0.05, cz); slab.receiveShadow = true; g.add(slab);
    if (b.inner) { // relleno oscuro para que no se vea el vacío entre las filas de edificios
      const fill = new THREE.Mesh(this.cached(`fg${Math.round(w)}x${Math.round(d)}`, () => new THREE.BoxGeometry(w - 2 * (SW + 7), 16, d - 2 * (SW + 7))), this.fillM);
      fill.position.set(cx, 8, cz); g.add(fill);
    }
    const seed = Math.round(b.x0 * 7 + b.z0 * 13 + w);
    for (const side of Object.keys(b.edges)) this.buildRow(b, side, b.edges[side], b.inner, rng(seed + side.charCodeAt(0) * 977));
    if (b.inner && b.i === 6 && this.parts.parada_metrobus) // paradas de Metrobus sobre la mediana de la 9 de Julio
      for (const dz of [-30, 30]) this.cur.batch.addModel('metrobus:', this.parts.parada_metrobus, mat4(0, 0.2, cz + dz, 0));
  }

  buildRow(b, side, kind, inner, r) {
    const nx = side === 'W' ? -1 : side === 'E' ? 1 : 0, nz = side === 'N' ? -1 : side === 'S' ? 1 : 0;
    const alongZ = side === 'W' || side === 'E';
    const phi = Math.atan2(nx, nz), lampPhi = Math.atan2(-nz, nx);
    const fixed = side === 'W' ? b.x0 + SW : side === 'E' ? b.x1 - SW : side === 'N' ? b.z0 + SW : b.z1 - SW;
    let t0 = alongZ ? b.z0 : b.x0 + SW, t1 = alongZ ? b.z1 : b.x1 - SW;
    const s0 = alongZ ? b.z0 + SW : b.x0 + SW, s1 = alongZ ? b.z1 - SW : b.x1 - SW;   // tramo de vereda sin esquinas
    if (alongZ && inner) { t0 += SW + DM; t1 -= SW + DM; }
    const at = t => alongZ ? [fixed, t] : [t, fixed];
    const P = this.parts, fac = P.building_a && P.building_b && P.building_c, B = this.cur.batch;
    let li = 0;
    for (let t = t0; t0 < t1 && t < t1 - 6;) {
      const bw = Math.min(9 + r() * 7, t1 - t), dep = 11 + r() * 3;
      const [fx, fz] = at(t + bw / 2);
      if (b.i === 6 && b.j === 5 && side === 'W' && fz + bw / 2 > 32 && fz - bw / 2 < 60) { t += bw; continue; }   // hueco para el Taller Mecánico
      const boost = 1 + 0.4 * Math.max(0, 1 - Math.hypot(fx, fz) / 350);
      const hbase = (kind === '9j' ? 26 + Math.pow(r(), 1.3) * 40 : kind === 'cor' ? 18 + r() * 20 : 14 + r() * 18) * boost;
      this.building(fx, fz, nx, nz, phi, bw, dep, hbase, kind, r, fac, li++);
      t += bw;
    }
    // veredas: módulos de Blender (cordón + baldosas) a lo largo de la línea de edificación
    if (P.vereda_modulo && s1 > s0 + 4) {
      const n = Math.ceil((s1 - s0) / 12.5), step = (s1 - s0) / n;
      for (let q = 0; q < n; q++) { const [fx, fz] = at(s0 + (q + 0.5) * step); B.addModel('vd:', P.vereda_modulo, mat4(fx, 0, fz, phi, step / 12.5, 1, 1), WHITE); }
    }
    // farolas (cada ~36 m), árboles intercalados, semáforo en la esquina, kiosco y banco
    for (let t = t0 + 10; t < t1 - 6; t += 36) {
      const [fx, fz] = at(t), lx = fx + nx * (SW - 1), lz = fz + nz * (SW - 1);
      if (P.street_lamp) B.addModel('lamp:', P.street_lamp, mat4(lx, 0.2, lz, lampPhi));
      const hx = lx + nx * 1.7, hz = lz + nz * 1.7;
      B.add('beam', beamGeometry, this.beamM, beamMatrix(hx, 9, hz, 0, -1, 0, 8.5, 3.2), LAMP_COL);
      this.cur.lamps.push({ x: hx, y: 8.6, z: hz });
    }
    if (P.tree) for (let t = t0 + 28; t < t1 - 6; t += 36) { const [fx, fz] = at(t); B.addModel('tree:', P.tree, mat4(fx + nx * 2.6, 0.2, fz + nz * 2.6, r() * 6.28)); }
    if (P.traffic_light) { const [fx, fz] = at(alongZ ? b.z0 + 2 : b.x0 + SW + 2); B.addModel('tl:', P.traffic_light, mat4(fx + nx * 3.3, 0.2, fz + nz * 3.3, lampPhi)); }
    if (P.kiosco && r() < 0.4 && t0 + 19 < t1 - 6) { const [fx, fz] = at(t0 + 19); B.addModel('kiosco:', P.kiosco, mat4(fx + nx * 1.9, 0.2, fz + nz * 1.9, phi)); }
    if (P.banco && r() < 0.6 && t0 + 37 < t1 - 4) { const [fx, fz] = at(t0 + 37); B.addModel('banco:', P.banco, mat4(fx + nx * 1.4, 0.2, fz + nz * 1.4, phi)); }
    // bocas de subte (en veredas de Corrientes y 9 de Julio)
    if ((kind === 'cor' || kind === '9j') && P.boca_subte && r() < 0.6) {
      const [fx, fz] = at((t0 + t1) / 2 + 8), sx = fx + nx * 2, sz = fz + nz * 2;
      B.addModel('subte:', P.boca_subte, mat4(sx, 0.2, sz, alongZ ? 0 : Math.PI / 2));
    }
  }

  building(fx, fz, nx, nz, phi, w, d, h, kind, r, fac, idx) {
    const ch = this.cur.batch, P = this.parts;
    const q = r();   // estilo: torre de vidrio / art déco / clásico
    const style = !fac ? 'plain' : kind === '9j' ? (q < 0.6 ? 'glass' : q < 0.85 ? 'deco' : 'plain') : kind === 'cor' ? (q < 0.2 ? 'glass' : q < 0.6 ? 'deco' : 'plain') : (q < 0.12 ? 'glass' : q < 0.45 ? 'deco' : 'plain');
    const glass = style === 'glass' && P.tower_glass && P.tower_top, deco = style === 'deco' && P.building_d;
    if (glass) h = Math.max(h, 30);
    const rows = Math.max(2, Math.floor((h - 3) / 3.4)), H = 3 + rows * 3.4, sxm = w / 12.5;
    const col = glass ? hsl(0.58 + r() * 0.1, 0.12, 0.28 + r() * 0.15) : hsl(0.55 + r() * 0.3, 0.1 + r() * 0.12, 0.6 + r() * 0.3), tint = col.clone().multiplyScalar(0.8);
    const brick = !glass && r() < 0.5;
    const back = d / 2 + 0.03 + (glass ? 0.3 : 0);    // las torres de vidrio hunden el cuerpo para que se vea el muro cortina
    const bx = fx - nx * back, bz = fz - nz * back;
    ch.add(brick ? 'brick' : 'conc', this.unit, brick ? this.brickM : this.concM, mat4(bx, H / 2, bz, phi, w, H, d), col);
    if (!glass && r() > 0.45) { // remate escalonado
      const h2 = 3 + r() * 10;
      ch.add(brick ? 'brick' : 'conc', this.unit, brick ? this.brickM : this.concM, mat4(bx - nx * 0.8, H + h2 / 2, bz - nz * 0.8, phi, w * 0.6, h2, d * 0.7), col);
    }
    const base = mat4(fx, 0, fz, phi);
    if (fac) {
      ch.addModel('A:', P.building_a, child(base, 0, 0, 0, sxm, 1, 1), tint);
      const mod = glass ? P.tower_glass : deco ? P.building_d : P.building_b, key = glass ? 'G:' : deco ? 'D:' : 'B:';
      for (let rr = 0; rr < Math.min(rows, DR); rr++) ch.addModel(key, mod, child(base, 0, 3 + rr * 3.4, 0, sxm, 1, 1), tint);
      ch.addModel(glass ? 'T:' : 'C:', glass ? P.tower_top : P.building_c, child(base, 0, H, 0, sxm, 1, 1), tint);
    }
    // ventanas emisivas (3 vanos por módulo), variando encendidas / apagadas
    for (let rr = 0; rr < Math.min(rows, 18); rr++) for (let c = 0; c < 3; c++) {
      const k = r(); if (k > 0.72) continue;
      const wc = k < 0.3 ? new THREE.Color(0.95, 0.7, 0.4) : k < 0.55 ? new THREE.Color(0.62, 0.78, 0.9) : new THREE.Color(0.95, 0.88, 0.74);
      ch.add('win', this.planeW || (this.planeW = new THREE.PlaneGeometry(1, 1)), this.winM, child(base, (-12.5 / 3 + c * 12.5 / 3) * sxm, 3 + rr * 3.4 + 0.8, glass ? 0.12 : 0.04, 1.8, 1.7, 1), wc);
    }
    // carteles: marquesinas luminosas (Corrientes) y banderas verticales con soporte mecánico
    const lab = idx % LABELS.length;
    if (kind === 'cor' && r() < 0.8) {
      const s = this.msign[lab], y = 3.9, px = fx + nx * 1.15, pz = fz + nz * 1.15;
      ch.add('msign' + lab, this.planeM, s.mat, mat4(px, y, pz, phi, Math.min(1, w / 8)), null);
      this.cur.neons.push({ x: px + nx * 2, y: y + 1, z: pz + nz * 2, color: s.color });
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
      if (kind === 'cor') this.cur.neons.push({ x: px + nx * 2, y: y + 3, z: pz + nz * 2, color: s.color });
    }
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
    const rmat = emissiveMaterial(1, 0.4); rmat.color.setRGB(0.3, 0.8, 0.95);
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
