import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

// Iluminación basada en imagen (IBL): HDRI nocturno urbano (Poly Haven "Shanghai Bund", CC0, 1k) convertido con PMREMGenerator.
// Si el archivo no carga se usa un entorno equirectangular procedural neutro (gradiente gris-azulado + 2 luminarias cálidas).
// `scene.environmentIntensity` es el nivel global; los materiales de los autos lo multiplican con su propio envMapIntensity.
export const ENV_INTENSITY = 0.55;

function fallbackEnv(renderer) {
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; void main(){ float h = vP.y;
      vec3 top = vec3(0.015,0.022,0.035), hor = vec3(0.14,0.12,0.10), low = vec3(0.01,0.012,0.016);
      vec3 c = h > 0.0 ? mix(hor, top, pow(h, 0.45)) : mix(hor * 0.3, low, pow(-h, 0.5));
      gl_FragColor = vec4(c, 1.0); }`,
  })));
  for (const [x, z] of [[-14, -10], [16, 8]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(14, 0.5, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 0.85, 0.6) })); m.position.set(x, 15, z); env.add(m); }
  const pm = new THREE.PMREMGenerator(renderer), t = pm.fromScene(env, 0.03).texture; pm.dispose();
  return t;
}

export async function loadEnvironment(renderer, scene) {
  const base = import.meta.env.BASE_URL || '/';
  const pm = new THREE.PMREMGenerator(renderer);
  try {
    const hdr = await new HDRLoader().loadAsync(`${base}textures/night_city_1k.hdr`);
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = pm.fromEquirectangular(hdr).texture;
    hdr.dispose();
  } catch (e) {
    console.warn('[env] HDRI no disponible, uso entorno procedural', e);
    scene.environment = fallbackEnv(renderer);
  }
  pm.dispose();
  scene.environmentIntensity = ENV_INTENSITY;
}
