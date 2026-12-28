import * as THREE from 'three';

// Materiales automotrices fotorrealistas. Se clasifican por NOMBRE de material/malla (con tolerancia para modelos descargados de
// Sketchfab: "CarPaint", "Glass", "Tyre", "Rim", "Chrome", "BrakeDisc"...), y se reemplazan por MeshPhysicalMaterial conservando
// color, mapas, emisivos y vertex colors del original:
//   pintura  -> clearcoat 1.0 / clearcoatRoughness 0.04 sobre base metálica (metalness/roughness físicos)
//   vidrio   -> oscuro, rugosidad ~0, reflectividad alta (ior 1.52), ligeramente translúcido (?glass=transmission usa transmisión real)
//   caucho   -> mate rugoso (0.92) · discos de freno / llantas / cromo -> metal puro con rugosidades distintas
const TRANSMISSION = new URLSearchParams(location.search).get('glass') === 'transmission';
export const PAINT_ENV = 1.25;

export function classify(mat, mesh) {
  const n = `${mat.name || ''} ${mesh?.name || ''}`.toLowerCase();
  if (/emit|headl|taill|brake_?light|led|lamp|libre/.test(n) && (mat.emissive?.getHex?.() > 0 || mat.emissiveIntensity > 0 && /emit/.test(n))) return 'light';
  if (/glass|window|windshield|windscreen|vidrio|cristal/.test(n) && !/crack/.test(n)) return 'glass';
  if (/crack/.test(n)) return 'crack';
  if (/tire|tyre|rubber|caucho|goma/.test(n)) return 'tire';
  if (/disc|rotor|brake_?d/.test(n)) return 'disc';
  if (/caliper|calip/.test(n)) return 'caliper';
  if (/chrome|cromo|exhaust|escape/.test(n)) return 'chrome';
  if (/rim_dark|spoke/.test(n)) return 'rimdark';
  if (/rim|alloy|llanta|wheel_?metal/.test(n)) return 'rim';
  if (/paint|carpaint|body|carroc|yellow|lacquer|bodywork/.test(n)) return 'paint';
  if (/^(body_main|hood|bumper_|fender_|door|roof|trunk|spoiler_)/.test(mesh?.name?.toLowerCase() || '') && !/black|matte|plate|liner|dark/.test(n)) return 'paint';
  return 'other';
}

const COPY = ['color', 'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissive', 'emissiveMap', 'emissiveIntensity', 'alphaMap', 'side', 'vertexColors', 'transparent', 'opacity', 'alphaTest', 'toneMapped', 'flatShading'];
function toPhysical(m) {
  if (m.isMeshPhysicalMaterial) return m.clone();
  const p = new THREE.MeshPhysicalMaterial({ name: m.name });
  for (const k of COPY) if (m[k] !== undefined && m[k] !== null) p[k] = m[k]?.clone ? m[k].clone() : m[k];
  if (m.normalScale) p.normalScale.copy(m.normalScale);
  p.metalness = m.metalness ?? 0; p.roughness = m.roughness ?? 0.5; p.userData = { ...m.userData };
  return p;
}

export function upgradeMaterial(m, mesh) {
  const kind = classify(m, mesh), p = toPhysical(m);
  p.userData.kind = kind;
  switch (kind) {
    case 'paint':
      p.metalness = Math.min(0.8, Math.max(0.15, m.metalness ?? 0.6)); p.roughness = THREE.MathUtils.clamp(m.roughness ?? 0.3, 0.26, 0.45);
      p.clearcoat = 1; p.clearcoatRoughness = 0.04; p.ior = 1.5; p.envMapIntensity = PAINT_ENV; break;
    case 'glass':
      p.color.set(0x070b10); p.metalness = 0; p.roughness = 0.02; p.ior = 1.52; p.specularIntensity = 1; p.clearcoat = 1; p.clearcoatRoughness = 0;
      p.envMapIntensity = 2.0;
      if (TRANSMISSION) { p.transmission = 0.85; p.thickness = 0.05; } else { p.transparent = true; p.opacity = 0.82; }
      break;
    case 'tire': p.color.multiplyScalar(0.8); p.metalness = 0; p.roughness = 0.92; p.envMapIntensity = 0.25; break;
    case 'disc': p.metalness = 1; p.roughness = 0.42; p.color.set(0x8c8f93); p.envMapIntensity = 1.0; break;
    case 'caliper': p.metalness = 0.2; p.roughness = 0.35; p.clearcoat = 0.8; p.clearcoatRoughness = 0.1; break;
    case 'chrome': p.metalness = 1; p.roughness = 0.06; p.envMapIntensity = 1.4; break;
    case 'rim': p.metalness = 1; p.roughness = 0.24; p.envMapIntensity = 1.3; break;
    case 'rimdark': p.metalness = 0.85; p.roughness = 0.38; break;
    case 'light': p.envMapIntensity = 0.6; break;
    case 'crack': p.envMapIntensity = 1.0; break;
    default: p.envMapIntensity = 0.8;
  }
  return p;
}

// Recorre un modelo y reemplaza todos sus materiales (devuelve el mismo root)
export function upgradeCarMaterials(root) {
  const cache = new Map();
  root.traverse(o => {
    if (!o.isMesh) return;
    const conv = m => { const k = m.uuid; if (!cache.has(k)) cache.set(k, upgradeMaterial(m, o)); return cache.get(k); };
    o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
    o.castShadow = true; o.receiveShadow = true;
  });
  return root;
}
