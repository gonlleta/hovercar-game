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
  const hemi = new THREE.HemisphereLight(0x6f86a8, 0x0d1016, 0.3); scene.add(hemi);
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
  // Cámara con 3 vistas (tecla C) y transición suave entre parámetros; sigue el rumbo del auto con yaw suavizado
  // y no atraviesa edificios (collide) salvo en la vista capó.
  const MODES = [
    { name: 'Tercera persona cercana', dist: 7.2, dsn: 1.8, h: 2.9, hsn: 0.5, look: 9, lookY: 1.3, fov: 62, fsn: 16, rate: 4.5 },
    { name: 'Tercera persona lejana', dist: 13.5, dsn: 3, h: 5.8, hsn: 1, look: 16, lookY: 1.0, fov: 56, fsn: 14, rate: 3.2 },
    { name: 'Vista capó', dist: -0.7, dsn: 0, h: 1.05, hsn: 0, look: 30, lookY: 1.05, fov: 74, fsn: 12, rate: 12 },
  ];
  let mode = 0; const cur = { ...MODES[0] }, KEYS = ['dist', 'dsn', 'h', 'hsn', 'look', 'lookY', 'fov', 'fsn', 'rate'];
  const state = { yaw: 0, init: false }, cp = { x: 0, z: 0 };
  function cycleCamera() { mode = (mode + 1) % MODES.length; return MODES[mode].name; }
  function updateCamera(car, speedNorm, dt, collide) {
    if (!state.init) { state.yaw = car.theta; state.init = true; }
    const kt = 1 - Math.exp(-5 * dt), M = MODES[mode];
    for (const k of KEYS) cur[k] += (M[k] - cur[k]) * kt;
    let d = car.theta - state.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    state.yaw += d * (1 - Math.exp(-cur.rate * dt));
    const dist = cur.dist + cur.dsn * speedNorm, sy = Math.sin(state.yaw), cyw = Math.cos(state.yaw);
    cp.x = car.x + sy * dist; cp.z = car.z + cyw * dist;
    if (dist > 2) collide?.(cp, 0.9);
    const tk = car.turboK || 0, tm = performance.now() * 0.001;
    const shake = 0.03 * tk;   // vibración muy sutil con nitro
    camera.position.set(cp.x + (Math.sin(tm * 53) + Math.sin(tm * 37)) * shake, cur.h + cur.hsn * speedNorm + Math.sin(tm * 61) * shake, cp.z + Math.sin(tm * 43) * shake);
    camera.lookAt(car.x - sy * cur.look, cur.lookY, car.z - cyw * cur.look);
    car.model.visible = dist > 2;   // en la vista capó se oculta la carrocería
    sky.position.copy(camera.position);
    const fov = cur.fov + cur.fsn * speedNorm + 14 * tk;   // el nitro abre el FOV
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    return state.yaw;
  }
  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  }
  return { renderer, scene, camera, updateCamera, cycleCamera, resize, hemi, sun, sky };
}
