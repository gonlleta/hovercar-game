import * as THREE from 'three';
export function createScene() {
  const canvas = document.getElementById('game');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  const scene = new THREE.Scene();
  const sky = new THREE.Color(0x120a2a);
  scene.background = sky;
  scene.fog = new THREE.Fog(0x1a0e3a, 60, 330);
  scene.add(new THREE.HemisphereLight(0x8f7bff, 0x1a1030, 0.9));
  const sun = new THREE.DirectionalLight(0xff8ac8, 0.8);
  sun.position.set(-20, 30, -40); scene.add(sun);
  const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 500);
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
