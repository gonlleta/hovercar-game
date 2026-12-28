import * as THREE from 'three';
import { createSky } from './sky.js';
import { FOG_COLOR, FOG_DENSITY } from './atmosphere.js';
export function createScene() {
  const canvas = document.getElementById('game');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // lo aplica OutputPass al final del composer
  renderer.toneMappingExposure = Number(new URLSearchParams(location.search).get('exposure') ?? 1.0);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(FOG_COLOR);
  scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY); // niebla densa azul-grisácea: funde los edificios lejanos
  const sky = createSky(); scene.add(sky);
  const hemi = new THREE.HemisphereLight(0x6f86a8, 0x0d1016, 0.3); scene.add(hemi);
  // IBL: el HDRI se carga con loadEnvironment() (envmap.js) antes de arrancar el juego
  // Sombras: PCFShadowMap (en three r188 PCFSoft se fusionó en PCF, suavizado con shadow.radius). La 'luna' (luz direccional tenue, azulada, entre nubes) proyecta sombras limpias sobre
  // una ventana ortográfica de ±34 m que sigue al auto (se ajusta a la grilla de texels para que no parpadee).
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  const sun = new THREE.DirectionalLight(0xa8b8d0, 0.55);
  sun.position.set(-20, 30, -40); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04; sun.shadow.radius = 2.5;
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 140 });
  scene.add(sun, sun.target);
  const SUN_OFF = new THREE.Vector3(-30, 50, -45);
  function updateShadows(x, z) {   // centra la ventana de sombras en (x, z) y marca el shadow map para re-renderizar este frame
    const t = 68 / sun.shadow.mapSize.x;
    const sx = Math.round(x / t) * t, sz = Math.round(z / t) * t;
    sun.target.position.set(sx, 0, sz); sun.position.set(sx + SUN_OFF.x, SUN_OFF.y, sz + SUN_OFF.z);
    sun.target.updateMatrixWorld(); renderer.shadowMap.needsUpdate = true;
  }
  const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.3, 500);
  camera.position.set(0, 3, 8);
  // Cámara con 3 vistas (tecla C) y transición suave entre parámetros; sigue el rumbo del auto con yaw suavizado
  // y no atraviesa edificios (collide) salvo en la vista capó.
  const MODES = [
    { name: 'Primera persona', dist: 7.2, dsn: 1.8, h: 2.9, hsn: 0.5, look: 9, lookY: 1.3, fov: 62, fsn: 16, rate: 4.5, fp: true },
    { name: 'Tercera persona cercana', dist: 7.2, dsn: 1.8, h: 2.9, hsn: 0.5, look: 9, lookY: 1.3, fov: 62, fsn: 16, rate: 4.5 },
    { name: 'Tercera persona lejana', dist: 13.5, dsn: 3, h: 5.8, hsn: 1, look: 16, lookY: 1.0, fov: 56, fsn: 14, rate: 3.2 },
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
    const shake = 0.012 * tk + 0.006 * speedNorm * speedNorm;   // vibración muy sutil: turbo + irregularidades del asfalto a alta velocidad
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
  const isFP = () => !!MODES[mode].fp;
  return { renderer, scene, camera, updateCamera, cycleCamera, isFP, resize, hemi, sun, sky, updateShadows };
}
