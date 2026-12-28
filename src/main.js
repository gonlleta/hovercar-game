import { logs } from './debuglog.js';
import * as THREE from 'three';
import { createScene } from './scene.js';
import { loadModels } from './models.js';
import { Car } from './car.js';
import { World } from './world.js';
import { Traffic } from './traffic.js';
import { createPost } from './postprocessing.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { Atmosphere } from './atmosphere.js';
import { NightLights } from './lights.js';
import { PlanarReflection } from './reflection.js';
import { collide, zoneName, POIS } from './map.js';
import { MapUI } from './mapui.js';
import { GameAudio } from './audio.js';
import { Effects } from './effects.js';
import { Objectives, MISSIONS } from './objectives.js';

const { renderer, scene, camera, updateCamera, cycleCamera, resize } = createScene();
renderer.info.autoReset = false;
const reflection = new PlanarReflection(renderer, { scale: 0.5, y: 0.03 });
// Modelos GLB de Blender: si alguno falla, el mundo/tráfico usan un fallback simple y el auto su modelo procedural
const models = await loadModels();
const car = new Car(scene), world = new World(scene, reflection, models), traffic = new Traffic(scene, models);
try { car.useModel(models.hovercar); } catch (e) { console.warn('[models] error integrando GLB', e); }
try { car.useFlame(models.nitro_flame); } catch (e) { console.warn('[models] error en llama de nitro', e); }
car.setPose(14, 24, 0);   // arranca en la 9 de Julio, mirando al Obelisco
world.stream(14, 24, 999);
const fx = new Effects(scene);
const lights = new NightLights(scene), atmosphere = new Atmosphere(scene);
const post = createPost(renderer, scene, camera);
const audio = new GameAudio(), hud = new Hud();
audio.onStation = n => hud.toast(n);
const obj = new Objectives(scene, {
  toast: (t, i) => hud.toast(t, i),
  onStart: () => { world.clearBeacon(); dest = null; hud.setDest(''); car.v = 0; },
  onTeleport: s => car.setPose(s.x, s.z, s.h),
});
const mapui = new MapUI({
  missions: MISSIONS, onMission: id => { obj.start(id); mapui.toggle(false); input.locked = false; },
  onTeleport: p => { car.setPose(p.pose.x, p.pose.z, p.pose.h); mapui.toggle(false); input.locked = false; },
  onDestination: p => { world.setBeacon(p.bx, p.bz); dest = { ...p }; mapui.toggle(false); input.locked = false; },
});
const setMap = open => { input.locked = mapui.toggle(open); };
const input = new Input({ onRadio: () => audio.nextStation(), onCamera: () => hud.toast(cycleCamera(), '◉'), onMap: () => setMap(), onEsc: () => { if (mapui.open) setMap(false); else if (obj.busy) obj.closeResult(); else obj.abandon(); }, onEnter: () => obj.busy && obj.restart() });
let dest = null;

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

let now0 = 0, shake = 0, frames = 0, lastLog = performance.now();
const dbg = new URLSearchParams(location.search).has('debug') ? Object.assign(document.createElement('pre'), { style: 'position:fixed;top:8px;left:8px;margin:0;color:#8f8;font:12px monospace' }) : null;
if (dbg) document.body.appendChild(dbg);
if (dbg) addEventListener('keydown', e => { // atajos de prueba (?debug): K = saltar al próximo checkpoint, N = simular casi choque
  if (e.key === 'k' && obj.active) { const a = obj.active, p = a.m.cps[a.i]; car.setPose(p.x, p.z, car.theta); }
  if (e.key === 'n') obj.nearMiss(car, 200);
});
const stats = { reflCalls: 0, fps: 0, sceneCalls: 0, totalCalls: 0, triangles: 0 };
const timer = new THREE.Timer();
function frame() {
  timer.update(); const dt = Math.min(timer.getDelta(), 0.05);
  car.update(dt, input, collide);
  const crash = traffic.update(dt, car); if (crash) shake = 0.3;
  obj.update(dt, car, traffic, crash);
  if (car.bumped > 0.6) shake = Math.max(shake, 0.15);
  const speed = Math.abs(car.v) * 3.6;
  world.stream(car.x, car.z);
  audio.update(dt, car, traffic, input);
  world.update(now0 || performance.now() / 1000);
  lights.update(world, car.x, car.z);
  const yaw = updateCamera(car, Math.min(1, Math.abs(car.v) / 42), dt, collide);
  fx.setScale(renderer, camera); fx.update(dt, car);
  hud.setNitro(car.nitro, car.turbo, car.nitroLock);
  atmosphere.update(performance.now() / 1000, camera, speed, yaw);
  shake = Math.max(0, shake - dt);
  if (shake) camera.position.add(new THREE.Vector3((Math.random() - .5) * shake, (Math.random() - .5) * shake, 0));
  hud.setSpeed(speed); hud.setZone(zoneName(car.x, car.z));
  if (dest) { // destino marcado: distancia en el HUD; se limpia al llegar
    const dd = Math.hypot(dest.bx - car.x, dest.bz - car.z);
    if (dd < 12) { world.clearBeacon(); dest = null; hud.setDest(''); } else hud.setDest(`DESTINO · ${dest.name.toUpperCase()} · ${Math.round(dd)} m`);
  }
  post.grade.uniforms.uTime.value = now0 = performance.now() / 1000;
  mapui.draw(car, traffic, now0, dest, obj);

  frames++;
  const now = performance.now(), perf = now - lastLog > 3000;
  reflection.uniforms.uTime.value = now / 1000;
  if (perf) renderer.info.reset();
  world.cull(camera.position, 85); reflection.render(scene, camera, [world.flat]); world.cull(camera.position, 170); // reflejo planar (0.5x) antes del render principal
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
window.__game = { audio, get speed() { return Math.abs(car.v) * 3.6; }, car, world, traffic, mapui, camera, stats, info: renderer.info, POIS };
document.getElementById('loading')?.remove();
