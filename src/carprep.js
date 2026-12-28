import * as THREE from 'three';

// Adaptador para autos descargados (p.ej. Sketchfab / Draco) que NO traen la estructura que espera el juego:
//  · re-escala a 4.4 m de largo, frente hacia -Z, neumáticos apoyados exactamente en y=0
//  · separa las 4 ruedas (vienen fusionadas en pocas mallas) en pivotes wheel_fl/fr/rl/rr centrados en el eje
//  · agrupa piezas con los nombres del sistema de daño (body_main, bumper_front, bumper_rear)
//  · reasigna materiales por nombre (el GLB trae todos los materiales en gris liso) con nombres que entiende carmaterials.js
//  · genera morph targets de abolladura (damage_front/left/right/rear, con normales) en tiempo de carga
const LENGTH = 4.4;
const cache = new WeakMap();

const F32 = (a, n) => { const o = new Float32Array(a.count * n); for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) o[i * n + k] = a.getComponent(i, k); return new THREE.BufferAttribute(o, n); };
function cleanGeometry(g) {
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', F32(g.attributes.position, 3));
  if (g.attributes.normal) o.setAttribute('normal', F32(g.attributes.normal, 3));
  if (g.attributes.uv) o.setAttribute('uv', F32(g.attributes.uv, 2));
  if (g.index) o.setIndex(new THREE.BufferAttribute(new Uint32Array(g.index.array), 1));
  return o;
}
// reparte los triángulos por cuadrante (según el centroide) y devuelve 4 geometrías compactas (o null)
function splitQuadrants(g, cx, cz) {
  const pos = g.attributes.position, idx = g.index.array, lists = [[], [], [], []];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    const x = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    lists[(x > cx ? 1 : 0) + (z > cz ? 2 : 0)].push(a, b, c);   // 0 fl, 1 fr, 2 rl, 3 rr
  }
  return lists.map(l => {
    if (!l.length) return null;
    const map = new Map(), order = []; const ni = new Uint32Array(l.length);
    for (let i = 0; i < l.length; i++) { let v = map.get(l[i]); if (v === undefined) { v = order.length; map.set(l[i], v); order.push(l[i]); } ni[i] = v; }
    const o = new THREE.BufferGeometry();
    for (const [name, at] of Object.entries(g.attributes)) {
      const n = at.itemSize, arr = new Float32Array(order.length * n);
      for (let i = 0; i < order.length; i++) for (let k = 0; k < n; k++) arr[i * n + k] = at.getComponent(order[i], k);
      o.setAttribute(name, new THREE.BufferAttribute(arr, n));
    }
    o.setIndex(new THREE.BufferAttribute(ni, 1)); return o;
  });
}

// ---- materiales por rol (el GLB original no trae colores) ----
const MATS = {
  paint_red:     { color: 0x9c1218, metalness: 0.55, roughness: 0.32 },
  black_matte:   { color: 0x0e0f11, metalness: 0.1, roughness: 0.7 },
  black_gloss:   { color: 0x08090a, metalness: 0.2, roughness: 0.22 },
  black_grill:   { color: 0x15161a, metalness: 0.6, roughness: 0.5 },
  glass_window:  { color: 0x0a0e12, metalness: 0, roughness: 0.03 },
  glass_lamp:    { color: 0xb8c4ce, metalness: 0, roughness: 0.03 },
  chrome_mirror: { color: 0xd4d8dc, metalness: 1, roughness: 0.08 },
  chrome_exhaust:{ color: 0xc8ccd0, metalness: 1, roughness: 0.12 },
  plate_white:   { color: 0xe6e6e2, metalness: 0, roughness: 0.55 },
  emit_head:     { color: 0xdfe8f0, emissive: 0xeaf2ff, emissiveIntensity: 2.4, metalness: 0, roughness: 0.2 },
  emit_tail:     { color: 0x300204, emissive: 0xff1018, emissiveIntensity: 1.8, metalness: 0, roughness: 0.3 },
  emit_brake:    { color: 0x300204, emissive: 0xff1018, emissiveIntensity: 1.2, metalness: 0, roughness: 0.3 },
  tire_rubber:   { color: 0x131314, metalness: 0, roughness: 0.9 },
  brake_disc:    { color: 0x8c8f93, metalness: 1, roughness: 0.42 },
  caliper:       { color: 0xb40f16, metalness: 0.2, roughness: 0.35 },
  rim_alloy:     { color: 0xb9bdc3, metalness: 1, roughness: 0.24 },
  rim_spoke:     { color: 0x3a3d42, metalness: 0.85, roughness: 0.38 },
  rim_dark:      { color: 0x202226, metalness: 0.85, roughness: 0.38 },
};
function roleOf(nm, mat) {
  if (/rubber/.test(nm)) return mat === 'Matte_Black' ? 'rim_dark' : mat === 'Material.003' ? 'brake_disc' : 'caliper';
  if (/spokes/.test(nm)) return 'rim_spoke';
  if (/hub/.test(nm)) return 'rim_dark';
  if (/wheels_cylinder/.test(nm)) return 'tire_rubber';
  switch (mat) {
    case 'Gloss_Red': return 'paint_red';
    case 'Windows.001': return 'glass_window';
    case 'Glass.001': case 'Glass.002': return 'glass_lamp';
    case 'Mirror': case 'Material.006': case 'Material.007': return 'chrome_mirror';
    case 'White_Light.001': case 'White_Light.003': return 'emit_head';
    case 'Gloss_Black': case 'Material.005': return 'black_gloss';
    case 'Material.001':
      if (/exhaust/.test(nm)) return 'chrome_exhaust';
      if (/plate/.test(nm)) return 'plate_white';
      if (/rear_splitters/.test(nm)) return 'black_matte';
      return 'black_grill';
    default: return 'black_matte';
  }
}
function partOf(nm) {
  if (/front_bumper|front_bottom_bumper|front_black_bits|grill|brake_vents|plane_plane|plane\.001_plane/.test(nm)) return 'bumper_front';
  if (/rear_splitters|rear_number_plate|exhaust/.test(nm)) return 'bumper_rear';
  return 'body_main';
}

// ---- abolladuras procedurales (morph targets relativos con normales) ----
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf), L = THREE.MathUtils.lerp;
  const h = (a, b, c) => hash(xi + a, yi + b, zi + c);
  return L(L(L(h(0, 0, 0), h(1, 0, 0), u), L(h(0, 1, 0), h(1, 1, 0), u), v), L(L(h(0, 0, 1), h(1, 0, 1), u), L(h(0, 1, 1), h(1, 1, 1), u), v), w);
}
const sat = x => Math.max(0, Math.min(1, x)), sstep = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const DENT = {
  // devuelve el desplazamiento [dx,dy,dz] de un vértice (x derecha, y arriba, z hacia atrás)
  front(x, y, z) {
    const s = sstep(-0.7, -2.15, z); if (s <= 0) return null;
    const n = vnoise(x * 3.2, y * 3.2, z * 2), fold = Math.sin(y * 17 + x * 5 + n * 4) * 0.035;
    const hood = sstep(0.45, 0.8, y);
    return [-x * 0.1 * s + (n - 0.5) * 0.05 * s, -hood * 0.16 * s * (0.5 + n), s * (0.18 + 0.5 * n * s) + fold * s];
  },
  rear(x, y, z) {
    const s = sstep(0.7, 2.15, z); if (s <= 0) return null;
    const n = vnoise(x * 3.2, y * 3.2, z * 2 + 9), fold = Math.sin(y * 15 - x * 6 + n * 4) * 0.035;
    return [-x * 0.09 * s + (n - 0.5) * 0.05 * s, -sstep(0.5, 0.8, y) * 0.1 * s * (0.5 + n), -(s * (0.14 + 0.42 * n * s) + fold * s)];
  },
  side(sign) {
    return (x, y, z) => {
      const s = sstep(0.45, 0.98, x * sign); if (s <= 0) return null;
      const g = Math.exp(-Math.pow((z + 0.2) / 1.25, 2)), n = vnoise(z * 2.6, y * 3.4, x * 2 + 4 * sign), fold = Math.sin(z * 11 + y * 7 + n * 5) * 0.03;
      return [-sign * s * g * (0.1 + 0.3 * n + fold * 2), -s * g * 0.03 * n, (n - 0.5) * 0.12 * s * g];
    };
  },
};
function addMorphs(mesh) {
  const g = mesh.geometry, pos = g.attributes.position, nor = g.attributes.normal; if (!nor) return;
  const names = ['damage_front', 'damage_left', 'damage_right', 'damage_rear'], fns = [DENT.front, DENT.side(-1), DENT.side(1), DENT.rear];
  const base = g.clone(); base.deleteAttribute('normal'); base.computeVertexNormals();
  g.morphAttributes.position = []; g.morphAttributes.normal = []; g.morphTargetsRelative = true;
  const v = new THREE.Vector3(), n = pos.count;
  fns.forEach((fn, k) => {
    const dp = new Float32Array(n * 3), moved = base.clone(), mp = moved.attributes.position;
    let any = false;
    for (let i = 0; i < n; i++) {
      const d = fn(pos.getX(i), pos.getY(i), pos.getZ(i)); if (!d) continue; any = true;
      dp[i * 3] = d[0]; dp[i * 3 + 1] = d[1]; dp[i * 3 + 2] = d[2]; mp.setXYZ(i, pos.getX(i) + d[0], pos.getY(i) + d[1], pos.getZ(i) + d[2]);
    }
    const dn = new Float32Array(n * 3);
    if (any) { moved.computeVertexNormals(); const a = base.attributes.normal, b = moved.attributes.normal; for (let i = 0; i < n * 3; i++) dn[i] = b.array[i] - a.array[i]; }
    const pa = new THREE.BufferAttribute(dp, 3), na = new THREE.BufferAttribute(dn, 3); pa.name = na.name = names[k];
    g.morphAttributes.position.push(pa); g.morphAttributes.normal.push(na);
    moved.dispose();
  });
  base.dispose(); void v;
  mesh.updateMorphTargets();
}

function build(src) {
  src.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(src.matrixWorld).invert(), items = [];
  src.traverse(o => {
    if (!o.isMesh) return;
    let nm = ''; for (let p = o; p && p !== src; p = p.parent) nm += ' ' + (p.name || '');
    nm = nm.toLowerCase();
    if (/bolt|arches/.test(nm)) return;   // tornillos: 1.3 M de vértices sin aporte visual · arcos de rueda sueltos
    const g = cleanGeometry(o.geometry); g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    items.push({ nm, g, mat: o.material?.name || 'None', wheel: /wheels_cylinder|spokes|rubber|hub/.test(nm) });
  });
  // escala a 4.4 m, centrado en X/Z y neumáticos en y=0
  const all = new THREE.Box3(); for (const it of items) { it.g.computeBoundingBox(); all.union(it.g.boundingBox); }
  const k = LENGTH / (all.max.z - all.min.z), tires = new THREE.Box3();
  for (const it of items) if (/wheels_cylinder/.test(it.nm)) tires.union(it.g.boundingBox);
  const T = new THREE.Matrix4().makeScale(k, k, k).premultiply(new THREE.Matrix4().makeTranslation(-(all.min.x + all.max.x) / 2 * k, -tires.min.y * k, -(all.min.z + all.max.z) / 2 * k));
  for (const it of items) { it.g.applyMatrix4(T); it.g.computeBoundingBox(); }

  const root = new THREE.Group(); root.name = 'player_car_ext'; root.userData.hcPrepared = true;
  const matCache = new Map(), mat = role => { if (!matCache.has(role)) matCache.set(role, new THREE.MeshStandardMaterial({ name: role, ...MATS[role] })); return matCache.get(role); };
  const groups = {}; for (const n of ['body_main', 'bumper_front', 'bumper_rear']) { groups[n] = new THREE.Group(); groups[n].name = n; root.add(groups[n]); }
  const mk = (g, role) => { const m = new THREE.Mesh(g, mat(role)); m.name = role; return m; };

  // carrocería
  for (const it of items.filter(i => !i.wheel)) {
    const role = roleOf(it.nm, it.mat), m = mk(it.g, role); groups[partOf(it.nm)].add(m); addMorphs(m);
  }
  // ruedas: separar cada malla fusionada en 4 cuadrantes
  const wb = new THREE.Box3(); for (const it of items.filter(i => i.wheel)) wb.union(it.g.boundingBox);
  const cx = (wb.min.x + wb.max.x) / 2, cz = (wb.min.z + wb.max.z) / 2, parts = [[], [], [], []];
  for (const it of items.filter(i => i.wheel)) {
    const role = roleOf(it.nm, it.mat); splitQuadrants(it.g, cx, cz).forEach((g, q) => { if (g) parts[q].push({ g, role }); });
  }
  ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].forEach((name, q) => {
    const bb = new THREE.Box3(); for (const p of parts[q]) { p.g.computeBoundingBox(); bb.union(p.g.boundingBox); }
    // el centro del eje se toma de los neumáticos (los herrajes de un solo lado sesgarían el bbox)
    const tb = new THREE.Box3(); for (const p of parts[q]) if (p.role === 'tire_rubber') tb.union(p.g.boundingBox);
    const c = (tb.isEmpty() ? bb : tb).getCenter(new THREE.Vector3()), w = new THREE.Group(); w.name = name; w.position.copy(c);
    for (const p of parts[q]) { p.g.translate(-c.x, -c.y, -c.z); const m = mk(p.g, p.role); w.add(m); }
    root.add(w);
  });
  addTailLights(root, all, k, T);
  return root;
}

// luces traseras: el GLB no trae ópticas traseras → dos barras LED emisivas sobre la cola, con material de freno separado
function addTailLights(root, all, k, T) {
  const body = root.getObjectByName('body_main'), bb = new THREE.Box3().setFromObject(root);
  const zr = bb.max.z - 0.02, y = 0.82, group = new THREE.Group(); group.name = 'taillights';
  for (const s of [-1, 1]) {
    const geo = new THREE.BoxGeometry(0.46, 0.07, 0.04); geo.translate(s * 0.62, y, zr);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ name: 'emit_tail', ...MATS.emit_tail })); m.name = 'emit_tail'; group.add(m);
    const g2 = new THREE.BoxGeometry(0.2, 0.05, 0.04); g2.translate(s * 0.62, y - 0.09, zr);
    const m2 = new THREE.Mesh(g2, new THREE.MeshStandardMaterial({ name: 'emit_brake', ...MATS.emit_brake })); m2.name = 'emit_brake'; group.add(m2);
  }
  body.add(group); void T; void k;
}

// Prepara una vez (cacheado) y devuelve una copia lista para usar
export function prepareExternalCar(src) {
  if (!cache.has(src)) cache.set(src, build(src));
  return cache.get(src).clone(true);
}
export const needsPrep = root => !root.getObjectByName('wheel_fl');
// vidrio de ópticas más transparente (carmaterials lo trata como vidrio de ventanas)
export function finishPrepared(m) {
  m.traverse(o => { if (o.isMesh && o.material?.name === 'glass_lamp') { const t = o.material; t.color.set(0xb8c4ce); t.opacity = 0.22; t.transparent = true; t.depthWrite = false; } });
}
