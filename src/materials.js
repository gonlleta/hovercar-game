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
const sets = () => S || (S = { brick: brickSet(), concrete: concreteSet(), rust: rustSet(), asphalt: asphaltSet(), asphaltPlain: asphaltSet(false), paint: paintSet(), matte: matteSet(), mech: mechSet() });
const cloneSet = (s, rx, ry) => {
  const o = {}; for (const k in s) { o[k] = s[k].clone(); o[k].needsUpdate = true; o[k].repeat.set(rx, ry); }
  return o;
};

export const brickMaterial = () => patch(new THREE.MeshStandardMaterial({ ...sets().brick, roughness: 1, metalness: 0.05, normalScale: new THREE.Vector2(1.3, 1.3) }), { tile: 4 });
export const concreteMaterial = () => patch(new THREE.MeshStandardMaterial({ ...sets().concrete, roughness: 1, metalness: 0.05 }), { tile: 6 });
export const rustMaterial = () => patch(new THREE.MeshStandardMaterial({ ...sets().rust, roughness: 1, metalness: 0.6 }), { tile: 3 });
const unmapped = m => { m.toneMapped = false; return m; }; // los emisivos no se comprimen por tone mapping: conservan valores HDR para el bloom
export const emissiveMaterial = (k = 1, roughness = 0.4) => unmapped(patch(new THREE.MeshStandardMaterial({ roughness, metalness: 0 }), { emissive: k }));
export const windowMaterial = () => unmapped(patch(new THREE.MeshStandardMaterial({ roughness: 0.15, metalness: 0.1 }), { emissive: 1.0 }));
export const sidewalkMaterial = len => new THREE.MeshStandardMaterial({ ...cloneSet(sets().concrete, 0.7, len / 6), roughness: 1, metalness: 0.05 });
// Hormigón de vereda/mediana con repetición según el tamaño en metros
export const tiledConcrete = (w, d) => new THREE.MeshStandardMaterial({ ...cloneSet(sets().concrete, w / 6, d / 6), roughness: 1, metalness: 0.05 });
export const groundMaterial = () => new THREE.MeshStandardMaterial({ color: 0x080a0d, roughness: 0.95, metalness: 0 });
export function signMaterial(map) {
  return unmapped(new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 2.4, roughness: 0.45, metalness: 0.1 }));
}

// Asfalto mojado: el tile se desplaza con el avance del auto (offset de las tres texturas) y el shader mezcla
// la reflexión planar (uniforms de PlanarReflection) usando roughnessMap + normalMap para distorsionar y desenfocar.
// opts: width (m, repite la textura de 12 m en X), plain (sin rayas pintadas: las dibuja el mapa), tint (Color)
export function asphaltMaterial(roadLen, refl, { width = 12, plain = false, tint = null } = {}) {
  const t = cloneSet(plain ? sets().asphaltPlain : sets().asphalt, width / 12, roadLen / ASPHALT_TILE_LEN);
  const m = new THREE.MeshStandardMaterial({ ...t, color: tint || new THREE.Color(0.34, 0.35, 0.38), roughness: 0.6, metalness: 0.1, normalScale: new THREE.Vector2(1.2, 1.2) });
  m.userData.scrollTextures = [t.map, t.roughnessMap, t.normalMap];
  m.userData.tileLen = ASPHALT_TILE_LEN;
  m.customProgramCacheKey = () => 'wetAsphalt';
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, refl.uniforms);
    const pars = 'varying vec4 vReflUv; varying vec3 vReflWorld;';
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${pars}\nuniform mat4 reflectMatrix;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vec4 rw = modelMatrix * vec4( transformed, 1.0 ); vReflUv = reflectMatrix * rw; vReflWorld = rw.xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${pars}\nuniform sampler2D tReflect; uniform float uTime, uDistort, uReflect;`)
      .replace('#include <opaque_fragment>', `{
  vec3 nm = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
  float puddle = smoothstep( 0.35, 0.02, roughnessFactor );
  vec2 rip = vec2( sin( vReflWorld.x * 9.0 + vReflWorld.z * 7.0 + uTime * 3.0 ), cos( vReflWorld.z * 8.0 - vReflWorld.x * 6.0 + uTime * 2.6 ) );
  vec2 ruv = vReflUv.xy / vReflUv.w + nm.xy * uDistort * ( 0.4 + 0.6 * puddle ) + rip * 0.0025 * puddle;
  float b = roughnessFactor * 0.012;
  vec3 refl = texture2D( tReflect, ruv ).rgb * 0.28;
  refl += texture2D( tReflect, ruv + vec2( b, 0.0 ) ).rgb * 0.14;
  refl += texture2D( tReflect, ruv - vec2( b, 0.0 ) ).rgb * 0.14;
  refl += texture2D( tReflect, ruv + vec2( 0.0, b ) ).rgb * 0.14;
  refl += texture2D( tReflect, ruv - vec2( 0.0, b ) ).rgb * 0.14;
  refl += texture2D( tReflect, ruv + vec2( b, b ) ).rgb * 0.04;
  refl += texture2D( tReflect, ruv - vec2( b, b ) ).rgb * 0.04;
  refl += texture2D( tReflect, ruv + vec2( b, -b ) ).rgb * 0.04;
  refl += texture2D( tReflect, ruv - vec2( b, -b ) ).rgb * 0.04;
  float NdV = saturate( dot( normalize( normal ), normalize( vViewPosition ) ) );
  float fres = mix( 0.35, 1.0, pow( 1.0 - NdV, 3.0 ) );
  float k = pow( saturate( 1.0 - roughnessFactor ), 1.5 ) * fres * uReflect;
  outgoingLight += refl * k;
}
#include <opaque_fragment>`);
  };
  return m;
}

// Vehículos
export const paintMaterial = () => new THREE.MeshPhysicalMaterial({ ...sets().paint, vertexColors: true, roughness: 1, metalness: 0.9, clearcoat: 1, clearcoatRoughness: 0.08 });
export const matteMaterial = () => new THREE.MeshStandardMaterial({ ...sets().matte, vertexColors: true, roughness: 1, metalness: 0.15 });
export const mechMaterial = () => new THREE.MeshStandardMaterial({ ...sets().mech, vertexColors: true, roughness: 1, metalness: 0.95 });
export const vehicleGlowMaterial = () => unmapped(patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0 }), { emissive: 1 }));
