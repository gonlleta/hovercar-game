import * as THREE from 'three';
import { createSky } from './sky.js';
import { FOG_COLOR, FOG_DENSITY } from './atmosphere.js';
export function createScene() {
  const canvas = document.getElementById('game');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // lo aplica OutputPass al final del composer
  renderer.toneMappingExposure = Number(new URLSearchParams(location.search).get('exposure') ?? 1.3);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(FOG_COLOR);
  scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY); // niebla densa azul-grisácea: funde los edificios lejanos
  const sky = createSky(); scene.add(sky);
  scene.add(new THREE.HemisphereLight(0x6f86a8, 0x0d1016, 0.3));
  // Environment map nocturno (PMREM): gradiente azul oscuro -> ámbar en el horizonte + paneles suaves y neones atenuados,
  // para que metales, pintura y vidrios de los .glb tengan reflejos creíbles
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; void main(){ float h = vP.y;
      vec3 top = vec3(0.012,0.025,0.05), hor = vec3(0.30,0.17,0.07), low = vec3(0.01,0.012,0.016);
      vec3 c = h > 0.0 ? mix(hor, top, pow(h, 0.45)) : mix(hor * 0.3, low, pow(-h, 0.5));
      gl_FragColor = vec4(c, 1.0); }`,
  })));
  const strip = (c, w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: c })); m.position.set(x, y, z); env.add(m); };
  strip(new THREE.Color(1.2, 0.9, 0.6), 30, 0.5, 0.5, 0, 16, -14);   // luminaria alta (ámbar)
  strip(new THREE.Color(0.25, 0.9, 1.2), 0.5, 22, 0.5, -16, 6, -4);  // neón cian
  strip(new THREE.Color(1.2, 0.4, 0.7), 0.5, 22, 0.5, 16, 6, -10);   // neón magenta (suave)
  strip(new THREE.Color(0.5, 0.55, 0.7), 24, 6, 0.4, 0, 12, 18);     // panel difuso frío
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(env, 0.03).texture;
  scene.environmentIntensity = 0.7;
  pmrem.dispose();
  const sun = new THREE.DirectionalLight(0x9ab0d0, 0.3);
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
    sky.position.copy(camera.position);
    const fov = 62 + speedNorm * 16;
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov += (fov - camera.fov) * k; camera.updateProjectionMatrix(); }
  }
  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  }
  return { renderer, scene, camera, updateCamera, resize };
}
