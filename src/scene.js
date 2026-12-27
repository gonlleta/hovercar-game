import * as THREE from 'three';
import { FOG_COLOR, FOG_DENSITY } from './atmosphere.js';
export function createScene() {
  const canvas = document.getElementById('game');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // lo aplica OutputPass al final del composer
  renderer.toneMappingExposure = Number(new URLSearchParams(location.search).get('exposure') ?? 1.3);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(FOG_COLOR); // el horizonte se funde con la niebla
  scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);
  scene.add(new THREE.HemisphereLight(0x8f7bff, 0x1a1030, 0.5));
  // Entorno procedural (IBL) con tiras neón para que metales y charcos tengan algo que reflejar
  const env = new THREE.Scene(); env.background = new THREE.Color(0x0a0618);
  const strip = (c, w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: c })); m.position.set(x, y, z); env.add(m); };
  strip(new THREE.Color(6, 1.2, 4.5), 40, 0.6, 0.6, 0, 14, -20);
  strip(new THREE.Color(1, 4.5, 6), 0.6, 30, 0.6, -18, 6, 0);
  strip(new THREE.Color(6, 3.5, 1), 0.6, 30, 0.6, 18, 6, 6);
  strip(new THREE.Color(3, 3, 5), 30, 0.4, 0.4, 0, 20, 10);
  strip(new THREE.Color(1.2, 0.5, 3), 40, 6, 0.6, 0, 3, -30);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(env, 0.04).texture;
  scene.environmentIntensity = 0.9;
  pmrem.dispose();
  const sun = new THREE.DirectionalLight(0xff8ac8, 0.8);
  sun.position.set(-20, 30, -40); scene.add(sun);
  const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.3, 500);
  camera.position.set(0, 3, 8);
  const lookTarget = new THREE.Vector3();
  function updateCamera(car, speedNorm, dt) {
    const k = 1 - Math.exp(-4 * dt);
    const tx = car.position.x * 0.6, ty = 2.8 + speedNorm * 0.4, tz = 7 + speedNorm * 1.5;
    camera.position.x += (tx - camera.position.x) * k;
    camera.position.y += (ty - camera.position.y) * k;
    camera.position.z += (tz - camera.position.z) * k;
    lookTarget.x += (car.position.x * 0.85 - lookTarget.x) * k;
    lookTarget.set(lookTarget.x, 1.2, -20);
    camera.lookAt(lookTarget);
    const fov = 62 + speedNorm * 16;
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov += (fov - camera.fov) * k; camera.updateProjectionMatrix(); }
  }
  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  }
  return { renderer, scene, camera, updateCamera, resize };
}
