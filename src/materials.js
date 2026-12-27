import * as THREE from 'three';
import { brickSet, concreteSet, rustSet, asphaltSet, paintSet, matteSet, mechSet, ASPHALT_TILE_LEN } from './textures.js';

// Parches de shader sobre MeshStandard/Physical:
//  - tile: UV en espacio-mundo para InstancedMesh (el patrón no se estira con la escala de cada instancia)
//  - emissive: emisión proporcional al color difuso (color por instancia / vértice, permite valores >1 para bloom)
function patch(mat, { tile = 0, emissive = 0 } = {}) {
  mat.customProgramCacheKey = () => `p${tile}_${emissive}`;
  mat.onBeforeCompile = sh => {
    if (tile) {
      sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_INSTANCING
  vec3 wIsc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vec3 wAn = abs(normal);
  vec2 wUv = wAn.x > 0.5 ? uv * wIsc.zy : ( wAn.y > 0.5 ? uv * wIsc.xz : uv * wIsc.xy );
  wUv /= ${tile.toFixed(3)};
  #ifdef USE_MAP
    vMapUv = wUv;
  #endif
  #ifdef USE_NORMALMAP
    vNormalMapUv = wUv;
  #endif
  #ifdef USE_ROUGHNESSMAP
    vRoughnessMapUv = wUv;
  #endif
#endif`);
    }
    if (emissive) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * ${emissive.toFixed(3)};`);
    }
  };
  return mat;
}

let S;
const sets = () => S || (S = { brick: brickSet(), concrete: concreteSet(), rust: rustSet(), asphalt: asphaltSet(), paint: paintSet(), matte: matteSet(), mech: mechSet() });
const cloneSet = (s, rx, ry) => {
  const o = {}; for (const k in s) { o[k] = s[k].clone(); o[k].needsUpdate = true; o[k].repeat.set(rx, ry); }
  return o;
};

export const brickMaterial = () => patch(new THREE.MeshStandardMaterial({ ...sets().brick, roughness: 1, metalness: 0.05, normalScale: new THREE.Vector2(1.3, 1.3) }), { tile: 4 });
export const concreteMaterial = () => patch(new THREE.MeshStandardMaterial({ ...sets().concrete, roughness: 1, metalness: 0.05 }), { tile: 6 });
export const rustMaterial = () => patch(new THREE.MeshStandardMaterial({ ...sets().rust, roughness: 1, metalness: 0.6 }), { tile: 3 });
export const emissiveMaterial = (k = 1, roughness = 0.4) => patch(new THREE.MeshStandardMaterial({ roughness, metalness: 0 }), { emissive: k });
export const windowMaterial = () => patch(new THREE.MeshStandardMaterial({ roughness: 0.15, metalness: 0.1 }), { emissive: 0.9 });
export const sidewalkMaterial = len => new THREE.MeshStandardMaterial({ ...cloneSet(sets().concrete, 0.7, len / 6), roughness: 1, metalness: 0.05 });
export const groundMaterial = () => new THREE.MeshStandardMaterial({ color: 0x0b0a16, roughness: 0.95, metalness: 0 });
export function signMaterial(map) {
  return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.45, metalness: 0.1 });
}

// Asfalto: el tile se desplaza con el avance del auto (offset de las tres texturas).
export function asphaltMaterial(roadLen) {
  const t = cloneSet(sets().asphalt, 1, roadLen / ASPHALT_TILE_LEN);
  const m = new THREE.MeshStandardMaterial({ ...t, roughness: 1, metalness: 0.15, normalScale: new THREE.Vector2(1.2, 1.2) });
  m.userData.scrollTextures = [t.map, t.roughnessMap, t.normalMap];
  m.userData.tileLen = ASPHALT_TILE_LEN;
  return m;
}

// Vehículos
export const paintMaterial = () => new THREE.MeshPhysicalMaterial({ ...sets().paint, vertexColors: true, roughness: 1, metalness: 0.9, clearcoat: 1, clearcoatRoughness: 0.08 });
export const matteMaterial = () => new THREE.MeshStandardMaterial({ ...sets().matte, vertexColors: true, roughness: 1, metalness: 0.15 });
export const mechMaterial = () => new THREE.MeshStandardMaterial({ ...sets().mech, vertexColors: true, roughness: 1, metalness: 0.95 });
export const vehicleGlowMaterial = () => patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0 }), { emissive: 1 });
