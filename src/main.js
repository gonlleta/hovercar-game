import { logs } from './debuglog.js';
import * as THREE from 'three';
import { createScene } from './scene.js';
import { loadModels } from './models.js';
import { Car } from './car.js';
import { Road } from './road.js';
import { City } from './city.js';
import { Traffic } from './traffic.js';
import { createPost } from './postprocessing.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { Atmosphere } from './atmosphere.js';
import { NightLights } from './lights.js';
import { PlanarReflection } from './reflection.js';

const MIN = 80, MAX = 220;
const { renderer, scene, camera, updateCamera, resize } = createScene();
renderer.info.autoReset = false;
const reflection = new PlanarReflection(renderer, { scale: 0.5, y: 0.03 });
const car = new Car(scene), road = new Road(scene, reflection), city = new City(scene), traffic = new Traffic(scene);
// Modelos GLB de Blender: se cargan en segundo plano; mientras tanto se ve el modelo procedural (fallback)
loadModels().then(m => {
  try { car.useModel(m.hovercar); traffic.useModels(m.traffic_sedan, m.traffic_van); city.useModels(m.street_lamp, m.sign_bracket, m); }
  catch (e) { console.warn('[models] error integrando GLB', e); }
});
const lights = new NightLights(scene), atmosphere = new Atmosphere(scene);
const post = createPost(renderer, scene, camera);
const input = new Input(), hud = new Hud();

// Calidad Alta / Media: ajusta pixel ratio, resolución del reflejo y bloom (se recuerda en localStorage; ?q=media la fuerza)
const QUALITY = {
  Alta: { dpr: 1.5, reflect: 0.5, bloom: 1, label: 'Calidad: Alta' },
  Media: { dpr: 1, reflect: 0.33, bloom: 0.8, label: 'Calidad: Media' },
};
const qBtn = document.getElementById('quality');
let quality = new URLSearchParams(location.search).get('q') === 'media' ? 'Media' : (localStorage.getItem('quality') || 'Alta');
function applyQuality() {
  const q = QUALITY[quality] || QUALITY.Alta;
  renderer.setPixelRatio(Math.min(devicePixelRatio, q.dpr));
  reflection.scale = q.reflect;
  post.bloom.strength = post.baseBloom.strength * q.bloom;
  qBtn.textContent = q.label; localStorage.setItem('quality', quality);
  resize(); post.resize(); reflection.setSize();
}
qBtn.addEventListener('click', () => { quality = quality === 'Alta' ? 'Media' : 'Alta'; applyQuality(); qBtn.blur(); });
applyQuality();
addEventListener('resize', () => { resize(); post.resize(); reflection.setSize(); });

let now0 = 0, speed = 120, shake = 0, frames = 0, lastLog = performance.now();
const dbg = new URLSearchParams(location.search).has('debug') ? Object.assign(document.createElement('pre'), { style: 'position:fixed;top:8px;left:8px;margin:0;color:#8f8;font:12px monospace' }) : null;
if (dbg) document.body.appendChild(dbg);
const stats = { reflCalls: 0, fps: 0, sceneCalls: 0, totalCalls: 0, triangles: 0 };
const timer = new THREE.Timer();
function frame() {
  timer.update(); const dt = Math.min(timer.getDelta(), 0.05);
  if (input.up) speed += 50 * dt;
  if (input.down) speed -= 90 * dt;
  speed = THREE.MathUtils.clamp(speed, MIN, MAX);
  const d = input.consumeLane(); if (d) car.changeLane(d);
  car.update(dt, input.up ? 1 : 0, input.down);
  city.advance(speed / 3.6 * dt);
  road.update(city.scroll);
  lights.update(city.scroll);
  atmosphere.update(performance.now() / 1000, camera, speed);
  if (traffic.update(dt, speed, car)) { speed = Math.max(MIN, speed * 0.6); shake = 0.4; }
  shake = Math.max(0, shake - dt);
  updateCamera(car, (speed - MIN) / (MAX - MIN), dt);
  if (shake) camera.position.add(new THREE.Vector3((Math.random() - .5) * shake, (Math.random() - .5) * shake, 0));
  hud.setSpeed(speed);
  post.grade.uniforms.uTime.value = now0 = performance.now() / 1000;

  frames++;
  const now = performance.now(), perf = now - lastLog > 3000;
  reflection.uniforms.uTime.value = now / 1000;
  if (perf) renderer.info.reset();
  reflection.render(scene, camera, [road.mesh]); // reflejo planar (0.5x) antes del render principal
  if (perf) stats.reflCalls = renderer.info.render.calls;
  if (perf) { // medición: draw calls de la escena sola y totales con post-procesado
    renderer.info.reset(); renderer.render(scene, camera);
    stats.sceneCalls = renderer.info.render.calls; stats.triangles = renderer.info.render.triangles;
    stats.fps = Math.round(frames * 1000 / (now - lastLog));
    renderer.info.reset(); post.composer.render();
    stats.totalCalls = renderer.info.render.calls;
    console.info(`[perf] fps=${stats.fps} reflectionDrawCalls=${stats.reflCalls} sceneDrawCalls=${stats.sceneCalls} totalDrawCalls(con post)=${stats.totalCalls} triangles=${stats.triangles}`);
    if (dbg) dbg.textContent = `fps ${stats.fps}\nexposición ${renderer.toneMappingExposure} · calidad ${quality}\nbloom s/r/t ${post.bloom.strength}/${post.bloom.radius}/${post.bloom.threshold}\nreflection draw calls ${stats.reflCalls} (target ${reflection.target.width}x${reflection.target.height}, dpr ${renderer.getPixelRatio()})\nscene draw calls ${stats.sceneCalls}\ntotal draw calls (con post) ${stats.totalCalls}\ntriangles ${stats.triangles}\nprogramas ${renderer.info.programs.length} texturas ${renderer.info.memory.textures}\nwarnings/errores: ${logs.length}${logs.slice(0, 6).map(l => '\n' + l).join('')}`;
    frames = 0; lastLog = now;
  } else post.composer.render();
  requestAnimationFrame(frame);
}
frame();
window.__game = { get speed() { return speed; }, car, stats, info: renderer.info };
