// Mapa lógico del Microcentro porteño (cyberpunk). Metros, Y arriba, X = este, Z = sur (el norte es -Z).
// Convención de rumbo del auto: rotation.y = θ, adelante = (-sinθ, -cosθ) → θ=0 mira al norte, θ=-π/2 al este.
// Circuito cerrado: Av. 9 de Julio (N-S) × Av. Corrientes (E-O) cruzándose en el Obelisco,
// cerrado por Cerrito (O), Av. Carlos Pellegrini (E), Calle Lavalle (N) y Av. de Mayo (S).

export const HALF = { x: 127, z: 187 };            // límites exteriores del circuito
export const NODES_X = [-120, 0, 120], NODES_Z = [-180, 0, 180];
export const SIDEWALK = 4;                         // ancho de vereda (m)

export const ROADS = [
  { name: 'AV. 9 DE JULIO', cx: 0, cz: 0, w: 40, d: 374, kind: '9j' },
  { name: 'AV. CORRIENTES', cx: -66.5, cz: 0, w: 93, d: 18, kind: 'cor' },
  { name: 'AV. CORRIENTES', cx: 66.5, cz: 0, w: 93, d: 18, kind: 'cor' },
  { name: 'CALLE LAVALLE', cx: -73.5, cz: -180, w: 107, d: 14, kind: 'per', axis: 'x' },
  { name: 'CALLE LAVALLE', cx: 73.5, cz: -180, w: 107, d: 14, kind: 'per', axis: 'x' },
  { name: 'AV. DE MAYO', cx: -73.5, cz: 180, w: 107, d: 14, kind: 'per', axis: 'x' },
  { name: 'AV. DE MAYO', cx: 73.5, cz: 180, w: 107, d: 14, kind: 'per', axis: 'x' },
  { name: 'CALLE CERRITO', cx: -120, cz: 0, w: 14, d: 346, kind: 'per', axis: 'z' },
  { name: 'AV. CARLOS PELLEGRINI', cx: 120, cz: 0, w: 14, d: 346, kind: 'per', axis: 'z' },
];

// Manzanas interiores (4) con edificios en sus 4 lados, y franjas exteriores con edificios sólo hacia el circuito.
// edges: lado del bloque → tipo de calle a la que da (define altura/estilo de los edificios)
export const INNER = [];
for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
  INNER.push({
    x0: sx < 0 ? -113 : 20, x1: sx < 0 ? -20 : 113, z0: sz < 0 ? -173 : 9, z1: sz < 0 ? -9 : 173,
    edges: { W: sx < 0 ? 'per' : '9j', E: sx < 0 ? '9j' : 'per', N: sz < 0 ? 'per' : 'cor', S: sz < 0 ? 'cor' : 'per' },
  });
}
export const OUTER = [
  { x0: -145, x1: -127, z0: -187, z1: 187, edges: { E: 'per' } },
  { x0: 127, x1: 145, z0: -187, z1: 187, edges: { W: 'per' } },
  { x0: -127, x1: 127, z0: -205, z1: -187, edges: { S: 'per' } },
  { x0: -127, x1: 127, z0: 187, z1: 205, edges: { N: 'per' } },
];
// Medianas de la 9 de Julio (con paradas de Metrobus); se interrumpen en el cruce con Corrientes
export const MEDIANS = [{ x0: -3, x1: 3, z0: -173, z1: -9 }, { x0: -3, x1: 3, z0: 9, z1: 173 }];
export const STOP_Z = [40, 90, 140];
const OBELISK = { x: 0, z: 0, r: 3.6 };

const RECTS = [...INNER, ...MEDIANS];

// Resuelve colisiones suaves de un círculo (p.x, p.z, radio r) contra manzanas, medianas, Obelisco y bordes del circuito.
// Modifica p y devuelve la normal de contacto {nx, nz} (o null si no hubo contacto).
export function collide(p, r) {
  let hit = null;
  for (let it = 0; it < 2; it++) {
    for (const b of RECTS) {
      const cx = Math.max(b.x0, Math.min(p.x, b.x1)), cz = Math.max(b.z0, Math.min(p.z, b.z1));
      let dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) { const d = Math.sqrt(d2); dx /= d; dz /= d; p.x = cx + dx * r; p.z = cz + dz * r; hit = { nx: dx, nz: dz }; }
      else { // centro dentro del rectángulo: salir por el lado más cercano
        const l = p.x - b.x0, rr = b.x1 - p.x, t = p.z - b.z0, bb = b.z1 - p.z, m = Math.min(l, rr, t, bb);
        if (m === l) { p.x = b.x0 - r; hit = { nx: -1, nz: 0 }; } else if (m === rr) { p.x = b.x1 + r; hit = { nx: 1, nz: 0 }; }
        else if (m === t) { p.z = b.z0 - r; hit = { nx: 0, nz: -1 }; } else { p.z = b.z1 + r; hit = { nx: 0, nz: 1 }; }
      }
    }
    const ox = p.x - OBELISK.x, oz = p.z - OBELISK.z, od = Math.hypot(ox, oz), R = OBELISK.r + r;
    if (od < R) { const k = od > 1e-6 ? 1 / od : 0; p.x = OBELISK.x + (od > 1e-6 ? ox * k : 1) * R; p.z = OBELISK.z + oz * k * R; hit = { nx: ox * k, nz: oz * k }; }
    const lx = HALF.x - r, lz = HALF.z - r;
    if (p.x < -lx) { p.x = -lx; hit = { nx: 1, nz: 0 }; } else if (p.x > lx) { p.x = lx; hit = { nx: -1, nz: 0 }; }
    if (p.z < -lz) { p.z = -lz; hit = { nx: 0, nz: 1 }; } else if (p.z > lz) { p.z = lz; hit = { nx: 0, nz: -1 }; }
  }
  return hit;
}

export function zoneName(x, z) {
  if (Math.abs(x) < 26 && Math.abs(z) < 26) return 'AV. 9 DE JULIO — OBELISCO';
  if (Math.abs(x) < 20) return 'AV. 9 DE JULIO';
  if (Math.abs(z) < 9 && Math.abs(x) < 113) return 'AV. CORRIENTES';
  if (x < -113) return 'CALLE CERRITO';
  if (x > 113) return 'AV. CARLOS PELLEGRINI';
  if (z < -173) return 'CALLE LAVALLE';
  if (z > 173) return 'AV. DE MAYO';
  return 'MICROCENTRO';
}

// Puntos de interés del mapa: baliza (bx,bz) y pose de teletransporte (x, z, θ)
export const POIS = [
  { id: 'obelisco', name: 'Obelisco', bx: 0, bz: 0, pose: { x: 14, z: 24, h: 0 } },
  { id: 'teatros', name: 'Av. Corrientes - Teatros', bx: -70, bz: 0, pose: { x: -70, z: 4.5, h: -Math.PI / 2 } },
  { id: 'metrobus', name: 'Av. 9 de Julio - Metrobus', bx: 0, bz: -90, pose: { x: 11.5, z: -60, h: 0 } },
];

// ---- Grafo de tráfico: aristas dirigidas entre nodos de la grilla 3×3 (sin callejones sin salida) ----
const LANES = { '9j': [11.5, 16.5], cor: [4.5], per: [3.5] };
export function buildGraph() {
  const edges = [];
  const add = (ax, az, bx, bz, kind) => {
    const len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len;
    edges.push({ ax, az, bx, bz, len, dx, dz, rx: -dz, rz: dx, lanes: LANES[kind], kind, next: [] });
  };
  for (const x of NODES_X) for (let i = 0; i < 2; i++) {
    const kind = x === 0 ? '9j' : 'per', a = NODES_Z[i], b = NODES_Z[i + 1];
    add(x, a, x, b, kind); add(x, b, x, a, kind);
  }
  for (const z of NODES_Z) for (let i = 0; i < 2; i++) {
    const kind = z === 0 ? 'cor' : 'per', a = NODES_X[i], b = NODES_X[i + 1];
    add(a, z, b, z, kind); add(b, z, a, z, kind);
  }
  for (const e of edges) e.next = edges.filter(o => o.ax === e.bx && o.az === e.bz && !(o.bx === e.ax && o.bz === e.az));
  return edges;
}

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
