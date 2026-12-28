import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

// Carga de los .glb exportados desde Blender (tools/blender/build_models.py).
// Si un archivo falla, se devuelve null y el juego sigue con el modelo procedural.
// GLTFLoader + DRACOLoader: acepta tanto los .glb de Blender (sin comprimir) como modelos descargados con compresión Draco
// (decoders en public/draco/, copiados de three/examples/jsm/libs/draco/gltf).
const loader = new GLTFLoader();
const draco = new DRACOLoader(); draco.setDecoderPath(`${import.meta.env.BASE_URL || '/'}draco/`);
loader.setDRACOLoader(draco);
const NAMES = ['player_car', 'cockpit', 'traffic_sedan', 'traffic_suv', 'taxi_ba', 'colectivo_ba', 'street_lamp', 'sign_bracket', 'building_a', 'building_b', 'building_c',
  'obelisco', 'boca_subte', 'parada_metrobus',
  'building_d', 'tower_glass', 'tower_top', 'tree', 'traffic_light', 'kiosco', 'banco', 'vereda_modulo', 'taller_ba'];

export async function loadModels() {
  const base = import.meta.env.BASE_URL || '/';
  const out = {};
  await Promise.all(NAMES.map(async n => {
    try { out[n] = (await loader.loadAsync(`${base}models/${n}.glb`)).scene; }
    catch (e) { console.warn(`[models] no se pudo cargar ${n}.glb, uso fallback procedural`, e); out[n] = null; }
  }));
  return out;
}

// Aplana un modelo en partes {name, geometry, material} con la transformación del nodo ya aplicada
// a la geometría (para usar con InstancedMesh). `pre` es una matriz opcional extra.
export function bakeParts(root, pre) {
  root.updateMatrixWorld(true);
  const parts = [];
  root.traverse(o => {
    if (!o.isMesh) return;
    if (o.name.startsWith('windshield_crack')) return;   // el parabrisas astillado sólo se usa en el auto del jugador
    const g = o.geometry.clone();
    g.morphAttributes = {}; g.morphTargetsRelative = false;   // el tráfico instancia sin morph targets (las abolladuras son sólo del auto del jugador)
    const m = o.matrixWorld.clone();
    if (pre) m.premultiply(pre);
    g.applyMatrix4(m);
    const mat = o.material.clone();
    mat.toneMapped = !(mat.emissiveIntensity > 1);
    parts.push({ name: o.material.name || o.name, geometry: g, material: mat });
  });
  return parts;
}
