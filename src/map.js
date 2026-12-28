// Mapa lógico del Microcentro porteño (cyberpunk), en grilla grande. Metros, Y arriba, X = este, Z = sur (el norte es -Z).
// Convención de rumbo del auto: rotation.y = θ, adelante = (-sinθ, -cosθ) → θ=0 mira al norte, θ=-π/2 al este.
// 13 calles Norte-Sur (cada 120 m) × 11 calles Este-Oeste (cada 180 m); la Av. 9 de Julio (x=0) y la Av. Corrientes (z=0)
// se cruzan en el Obelisco. Todas las calles se conectan entre sí (sin callejones sin salida).

export const SIDEWALK = 4;                         // ancho de vereda (m)
const STEP_X = 120, STEP_Z = 180;
const NAMES_X = { '-6': 'MONTEVIDEO', '-5': 'PARANÁ', '-4': 'URUGUAY', '-3': 'TALCAHUANO', '-2': 'LIBERTAD', '-1': 'CERRITO', 0: 'AV. 9 DE JULIO', 1: 'AV. CARLOS PELLEGRINI', 2: 'ESMERALDA', 3: 'SUIPACHA', 4: 'FLORIDA', 5: 'SAN MARTÍN', 6: 'RECONQUISTA' };
const NAMES_Z = { '-5': 'PARAGUAY', '-4': 'AV. CÓRDOBA', '-3': 'VIAMONTE', '-2': 'TUCUMÁN', '-1': 'LAVALLE', 0: 'AV. CORRIENTES', 1: 'SARMIENTO', 2: 'PERÓN', 3: 'BARTOLOMÉ MITRE', 4: 'AV. RIVADAVIA', 5: 'AV. DE MAYO' };

// Calles: c = eje (m), hw = semiancho, kind: '9j' | 'cor' | 'per'
export const XS = [], ZS = [];
for (let k = -6; k <= 6; k++) XS.push({ c: k * STEP_X, hw: k === 0 ? 20 : 7, kind: k === 0 ? '9j' : 'per', name: NAMES_X[k], k });
for (let j = -5; j <= 5; j++) ZS.push({ c: j * STEP_Z, hw: j === 0 ? 9 : 7, kind: j === 0 ? 'cor' : 'per', name: NAMES_Z[j], j });
export const HALF = { x: XS[12].c + XS[12].hw, z: ZS[10].c + ZS[10].hw };   // límites exteriores del mapa

// Manzanas interiores (12 × 10) con edificios en sus 4 lados + franjas exteriores (edificios sólo hacia la calle del borde)
// edges: lado del bloque → tipo de calle a la que da (define altura/estilo de los edificios)
export const BLOCKS = [];
const colsX = [], rowsZ = [];
for (let i = 0; i < 12; i++) colsX.push({ x0: XS[i].c + XS[i].hw, x1: XS[i + 1].c - XS[i + 1].hw });
for (let j = 0; j < 10; j++) rowsZ.push({ z0: ZS[j].c + ZS[j].hw, z1: ZS[j + 1].c - ZS[j + 1].hw });
for (let i = 0; i < 12; i++) for (let j = 0; j < 10; j++) {
  BLOCKS.push({ ...colsX[i], ...rowsZ[j], inner: true, i, j, edges: { W: XS[i].kind, E: XS[i + 1].kind, N: ZS[j].kind, S: ZS[j + 1].kind } });
}
const OUT = 18;
for (let j = 0; j < 10; j++) {
  BLOCKS.push({ x0: HALF.x, x1: HALF.x + OUT, ...rowsZ[j], inner: false, i: 12, j, edges: { W: 'per' } });
  BLOCKS.push({ x0: -HALF.x - OUT, x1: -HALF.x, ...rowsZ[j], inner: false, i: -1, j, edges: { E: 'per' } });
}
for (let i = 0; i < 12; i++) {
  BLOCKS.push({ ...colsX[i], z0: HALF.z, z1: HALF.z + OUT, inner: false, i, j: 10, edges: { N: 'per' } });
  BLOCKS.push({ ...colsX[i], z0: -HALF.z - OUT, z1: -HALF.z, inner: false, i, j: -1, edges: { S: 'per' } });
}
// Medianas de la 9 de Julio (con paradas de Metrobus); una por tramo entre calles transversales
export const MEDIANS = rowsZ.map(r => ({ x0: -3, x1: 3, z0: r.z0, z1: r.z1 }));
const OBELISK = { x: 0, z: 0, r: 3.6 };

// círculo (p, r) contra un rectángulo; modifica p y devuelve la normal de contacto o null
function push(p, r, x0, x1, z0, z1) {
  const cx = Math.max(x0, Math.min(p.x, x1)), cz = Math.max(z0, Math.min(p.z, z1));
  let dx = p.x - cx, dz = p.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return null;
  if (d2 > 1e-8) { const d = Math.sqrt(d2); dx /= d; dz /= d; p.x = cx + dx * r; p.z = cz + dz * r; return { nx: dx, nz: dz }; }
  const l = p.x - x0, rr = x1 - p.x, t = p.z - z0, bb = z1 - p.z, m = Math.min(l, rr, t, bb); // centro dentro: salir por el lado más cercano
  if (m === l) { p.x = x0 - r; return { nx: -1, nz: 0 }; }
  if (m === rr) { p.x = x1 + r; return { nx: 1, nz: 0 }; }
  if (m === t) { p.z = z0 - r; return { nx: 0, nz: -1 }; }
  p.z = z1 + r; return { nx: 0, nz: 1 };
}

// Colisiones suaves de un círculo contra manzanas (por índice de grilla), medianas, Obelisco y bordes del mapa.
export function collide(p, r) {
  let hit = null;
  for (let it = 0; it < 2; it++) {
    for (let i = 0; i < 12; i++) {
      const c = colsX[i];
      if (p.x <= c.x0 - r || p.x >= c.x1 + r) continue;
      for (let j = 0; j < 10; j++) {
        const w = rowsZ[j];
        if (p.z <= w.z0 - r || p.z >= w.z1 + r) continue;
        hit = push(p, r, c.x0, c.x1, w.z0, w.z1) || hit;
      }
    }
    if (Math.abs(p.x) < 3 + r) for (const m of MEDIANS) if (p.z > m.z0 - r && p.z < m.z1 + r) hit = push(p, r, m.x0, m.x1, m.z0, m.z1) || hit;
    const ox = p.x - OBELISK.x, oz = p.z - OBELISK.z, od = Math.hypot(ox, oz), R = OBELISK.r + r;
    if (od < R) { const k = od > 1e-6 ? 1 / od : 0; p.x = OBELISK.x + (od > 1e-6 ? ox * k : 1) * R; p.z = OBELISK.z + oz * k * R; hit = { nx: ox * k, nz: oz * k }; }
    const lx = HALF.x - r, lz = HALF.z - r;
    if (p.x < -lx) { p.x = -lx; hit = { nx: 1, nz: 0 }; } else if (p.x > lx) { p.x = lx; hit = { nx: -1, nz: 0 }; }
    if (p.z < -lz) { p.z = -lz; hit = { nx: 0, nz: 1 }; } else if (p.z > lz) { p.z = lz; hit = { nx: 0, nz: -1 }; }
  }
  return hit;
}

const label = s => (s.name.startsWith('AV.') ? s.name : 'CALLE ' + s.name);
export function zoneName(x, z) {
  if (Math.abs(x) < 26 && Math.abs(z) < 26) return 'AV. 9 DE JULIO — OBELISCO';
  let best = null, bd = 1e9;
  for (const s of XS) { const d = Math.abs(x - s.c) - s.hw - (s.kind === '9j' ? 6 : 0); if (d < bd) { bd = d; best = s; } }
  for (const s of ZS) { const d = Math.abs(z - s.c) - s.hw - (s.kind === 'cor' ? 4 : 0); if (d < bd) { bd = d; best = s; } }
  return best ? label(best) : 'MICROCENTRO';
}

// Puntos de interés del mapa: baliza (bx,bz) y pose de teletransporte (x, z, θ)
export const POIS = [
  { id: 'obelisco', name: 'Obelisco', bx: 0, bz: 0, pose: { x: 14, z: 24, h: 0 } },
  { id: 'teatros', name: 'Av. Corrientes - Teatros', bx: -70, bz: 0, pose: { x: -70, z: 4.5, h: -Math.PI / 2 } },
  { id: 'metrobus', name: 'Av. 9 de Julio - Metrobus', bx: 0, bz: -90, pose: { x: 11.5, z: -60, h: 0 } },
  { id: 'florida', name: 'Florida y Corrientes', bx: 480, bz: 0, pose: { x: 410, z: 4.5, h: -Math.PI / 2 } },
  { id: 'mayo', name: 'Av. de Mayo (extremo sur)', bx: -100, bz: 900, pose: { x: -190, z: 903.5, h: -Math.PI / 2 } },
  { id: 'cordoba', name: 'Av. Córdoba (extremo norte)', bx: 100, bz: -720, pose: { x: 11.5, z: -640, h: 0 } },
  { id: 'taller', name: 'Taller Mecánico 24 hs', bx: 32, bz: 46, pose: { x: 11.5, z: 75, h: 0 }, icon: 'wrench' },
];

// ---- Grafo de tráfico: grilla completa de nodos (calle × calle); sin callejones sin salida ----
const LANES = { '9j': [11.5, 16.5], cor: [4.5], per: [3.5] };
export function buildGraph() {
  const edges = [], from = new Map();
  const add = (ax, az, bx, bz, kind) => {
    const len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len;
    const e = { ax, az, bx, bz, len, dx, dz, rx: -dz, rz: dx, mx: (ax + bx) / 2, mz: (az + bz) / 2, lanes: LANES[kind], kind, next: [] };
    edges.push(e); const k = ax + ',' + az; (from.get(k) || from.set(k, []).get(k)).push(e);
  };
  for (const sx of XS) for (let j = 0; j < 10; j++) { add(sx.c, ZS[j].c, sx.c, ZS[j + 1].c, sx.kind); add(sx.c, ZS[j + 1].c, sx.c, ZS[j].c, sx.kind); }
  for (const sz of ZS) for (let i = 0; i < 12; i++) { add(XS[i].c, sz.c, XS[i + 1].c, sz.c, sz.kind); add(XS[i + 1].c, sz.c, XS[i].c, sz.c, sz.kind); }
  for (const e of edges) e.next = (from.get(e.bx + ',' + e.bz) || []).filter(o => !(o.bx === e.ax && o.bz === e.az));
  return edges;
}

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
