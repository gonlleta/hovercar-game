import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Helpers para construir vehículos como geometrías fusionadas con color por vértice.
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1);
function finish(g, pos, color, rot) {
  _e.set(rot[0], rot[1], rot[2]); _q.setFromEuler(_e);
  g.applyMatrix4(_m.compose(new THREE.Vector3(...pos), _q, _s));
  const c = color instanceof THREE.Color ? color : new THREE.Color(color);
  const n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
export const box = (w, h, d, pos, color, rot = [0, 0, 0]) => finish(new THREE.BoxGeometry(w, h, d), pos, color, rot);
export const cyl = (rt, rb, h, pos, color, rot = [Math.PI / 2, 0, 0]) => finish(new THREE.CylinderGeometry(rt, rb, h, 16), pos, color, rot);
export const ring = (R, r, pos, color, rot = [0, 0, 0]) => finish(new THREE.TorusGeometry(R, r, 8, 20), pos, color, rot);
export const merge = list => mergeGeometries(list);
export const glowColor = (hex, k) => new THREE.Color(hex).multiplyScalar(k);

export const litMaterial = () => new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.3 });
export const glowMaterial = () => new THREE.MeshBasicMaterial({ vertexColors: true });

const DARK = new THREE.Color(0.03, 0.04, 0.09);
const WHITE = new THREE.Color(1, 1, 1);

// Tipos de vehículo de tráfico (frente = -z). Devuelven { lit, glow }.
export const TRAFFIC_TYPES = [
  () => ({ // sedán
    lit: merge([
      box(1.8, 0.45, 4, [0, 0.5, 0], WHITE),
      box(1.2, 0.28, 1.5, [0, 0.45, -2.5], WHITE, [0.12, 0, 0]),
      box(1.1, 0.36, 1.4, [0, 0.9, 0.2], DARK),
      box(1.9, 0.06, 0.4, [0, 0.95, 1.85], WHITE),
    ]),
    glow: merge([
      box(1.5, 0.06, 3.4, [0, 0.2, 0], glowColor(0xff3090, 1.8)),
      box(1.4, 0.08, 0.05, [0, 0.62, 2.02], glowColor(0xff1030, 2.6)),
    ]),
  }),
  () => ({ // furgoneta
    lit: merge([
      box(2.0, 0.8, 4.8, [0, 0.75, 0], WHITE),
      box(1.6, 0.2, 2.6, [0, 1.25, 0.3], WHITE),
      box(1.6, 0.35, 0.05, [0, 1.0, 2.42], DARK),
    ]),
    glow: merge([
      box(1.7, 0.06, 4, [0, 0.25, 0], glowColor(0x30e0ff, 1.8)),
      box(0.1, 0.5, 0.05, [-0.9, 0.8, 2.42], glowColor(0xff1030, 2.6)),
      box(0.1, 0.5, 0.05, [0.9, 0.8, 2.42], glowColor(0xff1030, 2.6)),
    ]),
  }),
  () => ({ // cápsula con turbina
    lit: merge([
      box(1.2, 0.5, 3.2, [0, 0.55, 0], WHITE),
      box(0.8, 0.3, 1.0, [0, 0.95, -0.2], DARK),
      cyl(0.4, 0.45, 0.5, [0, 0.55, 1.7], DARK),
    ]),
    glow: merge([
      ring(0.33, 0.05, [0, 0.55, 1.97], glowColor(0xffa030, 2.2)),
      box(0.9, 0.07, 0.05, [0, 0.95, 1.62], glowColor(0xff1030, 2.6)),
      box(1.0, 0.05, 2.8, [0, 0.25, 0], glowColor(0x8a5cff, 1.8)),
    ]),
  }),
];
