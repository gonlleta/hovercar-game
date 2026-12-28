import { logs } from './debuglog.js';
import * as THREE from 'three';
import { createScene } from './scene.js';
import { Cockpit } from './cockpit.js';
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
import { Cruise } from './cruise.js';
import { Signals } from './signals.js';
import { Drones } from './drones.js';
import { Storm } from './storm.js';
import { Damage } from './damage.js';
import { Taller } from './taller.js';
import { UI } from './ui.js';
import { loadEnvironment } from './envmap.js';
import { loadLook, saveLook, applyLook } from './garage.js';

const { renderer, scene, camera, updateCamera, cycleCamera, isFP, resize, hemi, sun, sky, updateShadows } = createScene();
await loadEnvironment(renderer, scene);   // HDRI nocturno (IBL) antes de crear materiales y autos
renderer.info.autoReset = false;
const reflection = new PlanarReflection(renderer, { scale: 0.5, y: 0.03 });
// Modelos GLB de Blender: si alguno falla, el mundo/tráfico usan un fallback simple y el auto su modelo procedural
const models = await loadModels();
const car = new Car(scene), world = new World(scene, reflection, models), traffic = new Traffic(scene, models);
const look = loadLook();
try { applyLook(car, models, look); } catch (e) { console.warn('[models] error integrando GLB', e); }
car.setPose(14, 24, 0);   // arranca en la 9 de Julio, mirando al Obelisco
car.mesh.visible = false; // el juego arranca en el menú principal
world.stream(14, 24, 999);
const fx = new Effects(scene);
const lights = new NightLights(scene), atmosphere = new Atmosphere(scene);
const post = createPost(renderer, scene, camera);
const audio = new GameAudio(), hud = new Hud();
// vida urbana: semáforos, bocinas del tráfico, drones y tormenta
const signals = new Signals(scene), drones = new Drones(scene, traffic.edges), storm = new Storm({ scene, hemi, sun, sky, audio });
traffic.signals = signals;
traffic.onHonk = c => { if (audio.ready && Math.hypot(c.x - car.x, c.z - car.z) < 50) audio.horn(c.ty.def.model === 'colectivo_ba'); };
const GHOST = { x: 0, z: 200, v: 0, bump() {} };   // 'jugador' invisible para el tráfico mientras el menú está activo
audio.onStation = n => hud.toast(n);
// daño y choques: morph targets de Blender por zona, piezas sueltas, fallas eléctricas, humo y reparación (F / TALLER)
const damage = new Damage({ scene, fx, audio, hud, onShake: k => { shake = Math.max(shake, k); } });
car.onImpact = (nx, nz, into, extra) => { if (state === 'play') damage.impact(nx, nz, into, extra); };
car.onModel = () => damage.bind(car);
damage.bind(car);
const mapui = new MapUI({
  onTeleport: p => { car.setPose(p.pose.x, p.pose.z, p.pose.h); mapui.toggle(false); input.locked = false; },
  onDestination: p => { world.setBeacon(p.bx, p.bz); dest = { ...p }; mapui.toggle(false); input.locked = false; },
});
const setMap = open => { input.locked = mapui.toggle(open); };
const taller = new Taller({ scene, models, damage, audio, hud });   // taller mecánico 3D (E dentro del box o entrar dañado)
const cockpit = new Cockpit({ scene, renderer, camera, models, car, damage, quality: 'Alta' });
const input = new Input({ onRepair: () => state === 'play' && !taller.active && damage.repair(), onRadio: () => audio.nextStation(), onCamera: () => state === 'play' && !taller.active && hud.toast(cycleCamera(), '◉'), onMap: () => state === 'play' && !taller.active && setMap(), onInteract: () => state === 'play' && taller.request(),
  onEsc: () => {
    if (state === 'play') { if (mapui.open) setMap(false); else pause(); }
    else if (state === 'pause') resume(); else if (state === 'garage' || state === 'controls') toMenu();
  },
  onKey: k => relaxKey(k) });
let state = 'menu';
let dest = null;

// Calidad Alta / Media: ajusta pixel ratio, resolución del reflejo y bloom (se recuerda en localStorage; ?q=media la fuerza)
const QUALITY = {
  Alta: { dpr: 1.5, reflect: 0.5, bloom: 1, ao: true, label: 'Calidad: Alta' },
  Media: { dpr: 1, reflect: 0.33, bloom: 0.8, ao: false, label: 'Calidad: Media' },
};
const qBtn = document.getElementById('quality');
let quality = new URLSearchParams(location.search).get('q') === 'media' ? 'Media' : (localStorage.getItem('quality') || 'Alta');
function applyQuality() {
  const q = QUALITY[quality] || QUALITY.Alta;
  renderer.setPixelRatio(Math.min(devicePixelRatio, q.dpr));
  reflection.scale = q.reflect; post.ao.enabled = q.ao; car.head.castShadow = q.ao;
  post.bloom.strength = post.baseBloom.strength * q.bloom;
  qBtn.textContent = q.label; localStorage.setItem('quality', quality);
  resize(); post.resize(); reflection.setSize();
}
function toggleQuality() { quality = quality === 'Alta' ? 'Media' : 'Alta'; applyQuality(); return QUALITY[quality].label; }
qBtn.addEventListener('click', () => { toggleQuality(); qBtn.blur(); });
applyQuality();
addEventListener('resize', () => { resize(); post.resize(); reflection.setSize(); });

// ---- estados: menu (cámara orbitando el Obelisco) · garage · controls · play · pause ----
const ui = new UI({
  audio, look, quality, onQuality: toggleQuality, onLook: l => { saveLook(l); applyLook(car, models, l); },
  onPlay: () => play(), onResume: () => resume(), 
  onMenu: name => (name === 'garage' ? openGarage() : name === 'controls' ? openControls() : toMenu()),
});
const setState = (st, screen) => { state = st; document.body.className = st === 'menu' || st === 'controls' ? 'st-menu' : st === 'garage' ? 'st-garage' : ''; ui.show(screen, { quality: QUALITY[quality].label }); audio.paused = st !== 'play'; };
function toMenu() { taller.reset(); cruise.disengage(); mapui.toggle(false); input.locked = true; car.mesh.visible = false; setState('menu', 'menu'); }
function openControls() { setState('controls', 'controls'); }
function openGarage() { car.setPose(14, 24, 0.5); car.turboK = 0; car.mesh.visible = true; input.locked = true; setState('garage', 'garage'); }
cockpit.onWipe = st => audio.wiperSwish(st);
function play() { taller.reset(); damage.reset(true); cruise.disengage(); car.engineOn = true; car.setPose(14, 24, 0); car.nitro = 1; car.mesh.visible = true; input.locked = false; input.keys.clear(); world.stream(14, 24, 999); setState('play', null); hud.toast('H HUD · P crucero · I motor · T clima · V limpiaparabrisas · R radio', '☂'); }
function pause() { input.locked = true; input.keys.clear(); setState('pause', 'pause'); }
function resume() { input.locked = taller.active; setState('play', null); }
const SHOT = new URLSearchParams(location.search).get('shot');
let camT = 0;
function cinematic(dt) {   // menú: órbita lenta alrededor del Obelisco · garaje: órbita alrededor del auto
  camT += dt; let tx, tz, fov;
  if (state === 'garage') { const a = camT * 0.35; camera.position.set(car.x + Math.cos(a) * 8.5, 2.6, car.z + Math.sin(a) * 8.5); camera.lookAt(car.x, 0.9, car.z); tx = car.x; tz = car.z; fov = 45; }
  else { const a = camT * 0.06; camera.position.set(Math.cos(a) * 62, 40 + Math.sin(camT * 0.2) * 4, Math.sin(a) * 62); camera.lookAt(0, 38, 0); tx = 0; tz = 0; fov = 55; }
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  sky.position.copy(camera.position);
  return Math.atan2(camera.position.x - tx, camera.position.z - tz);
}

const IDLE = { throttle: false, brake: false, steer: 0, drift: false, turbo: false, locked: true, keys: new Set() };   // motor apagado: sin pedales
let driveIn = input;
const cruise = new Cruise(traffic, signals);
// ---- modo relajado: H HUD · P crucero · I motor · T clima · V limpiaparabrisas ----
car.engineOn = true;
const WEATHER = [
  { name: 'Lluvia suave de madrugada', rain: 0.75, ripple: 0.75, fog: 0.0105, rate: 1.6, glass: 0.8, audio: 0.75, storm: false },
  { name: 'Tormenta tranquila', rain: 1.5, ripple: 1.2, fog: 0.012, rate: 3.0, glass: 1.25, audio: 1.35, storm: true },
  { name: 'Post-lluvia con neblina', rain: 0.1, ripple: 0.3, fog: 0.019, rate: 0.5, glass: 0.25, audio: 0.22, storm: false },
];
let weather = 0; const A0 = atmosphere.u.uAlpha.value, R0 = atmosphere.su.uAlpha.value;
function applyWeather(i, toast = true) {
  weather = i; const w = WEATHER[i];
  atmosphere.u.uAlpha.value = A0 * w.rain; atmosphere.su.uAlpha.value = R0 * w.ripple; atmosphere.su.uRate.value = w.rate; atmosphere.u.uFog.value = w.fog;
  scene.fog.density = w.fog; storm.mode = w.storm ? 1 : 0; cockpit.rainK = w.glass; audio.setWeather(w.audio);
  if (toast) hud.toast(w.name, '☂');
}
const WIPER_NAMES = ['Limpiaparabrisas: apagado', 'Limpiaparabrisas: lento', 'Limpiaparabrisas: normal'];
function relaxKey(k) {
  if (state !== 'play' || taller.active) return;
  if (k === 'h') document.body.classList.toggle('nohud');
  else if (k === 'v') { cockpit.wiperMode = (cockpit.wiperMode + 1) % 3; cockpit.wipe.t = 0; hud.toast(WIPER_NAMES[cockpit.wiperMode], '◉'); audio.wiperMode = cockpit.wiperMode; }
  else if (k === 't') applyWeather((weather + 1) % WEATHER.length);
  else if (k === 'p') {
    if (cruise.on) { cruise.disengage(); hud.toast('Piloto automático desactivado', '◉'); }
    else if (!car.engineOn) hud.toast('Encendé el motor primero [I]', '◉');
    else if (cruise.engage(car)) hud.toast('Piloto automático · 55 km/h · A/D o S para retomar', '◉');
    else hud.toast('Ubicate sobre una avenida para activar el piloto automático', '◉');
  } else if (k === 'i') {
    if (car.engineOn && Math.abs(car.v) > 1.2) hud.toast('Frená del todo para apagar el motor', '◉');
    else { car.engineOn = !car.engineOn; cruise.disengage(); hud.toast(car.engineOn ? 'Motor encendido' : 'Motor apagado · sólo lluvia y radio', '◉'); }
  }
}
let now0 = 0, shake = 0, lastYaw = 0, frames = 0, lastLog = performance.now();
const dbg = new URLSearchParams(location.search).has('debug') ? Object.assign(document.createElement('pre'), { style: 'position:fixed;top:8px;left:8px;margin:0;color:#8f8;font:12px monospace' }) : null;
if (dbg) document.body.appendChild(dbg);
const dbgD = dbg && Object.assign(document.createElement('pre'), { style: 'position:fixed;top:8px;right:8px;margin:0;color:#ff9;font:12px monospace;max-width:46vw;white-space:pre-wrap;text-align:right;pointer-events:none' });
if (dbgD) document.body.appendChild(dbgD);
if (dbg) addEventListener('keydown', e => { // atajos de prueba (?debug): K = saltar al próximo checkpoint, N = simular casi choque
  if (e.key === 'l') storm.strike();
  if ('1234'.includes(e.key) && state === 'play') { // 1 frontal · 2 lateral izq · 3 lateral der · 4 trasero (a ~126 km/h)
    const [fx_, fz_] = car.forward, rx = -fz_, rz = fx_, n = { 1: [-fx_, -fz_], 2: [rx, rz], 3: [-rx, -rz], 4: [fx_, fz_] }[e.key];
    damage.cool = 0; damage.impact(n[0], n[1], 35);
  }
});
const stats = { reflCalls: 0, fps: 0, sceneCalls: 0, totalCalls: 0, triangles: 0 };
const timer = new THREE.Timer();
function frame() {
  timer.update(); const dt = Math.min(timer.getDelta(), 0.05);
  const sim = state === 'play';
  if (sim) {
    const tk = taller.active;   // cinemática del taller: el auto lo mueve el taller, el tráfico lo ignora
    let drive = input;
    if (!car.engineOn) drive = IDLE;
    else if (cruise.on) {
      drive = cruise.update(dt, car);
      if (!cruise.on || input.brake || input.steer || car.bumped > 0.5 || tk) { cruise.disengage(); hud.toast('Piloto automático desactivado', '◉'); drive = input; }
    }
    driveIn = drive;
    if (!tk) car.update(dt, drive, collide);
    damage.update(dt, car, true);
    const crash = traffic.update(dt, tk ? GHOST : car); if (crash) shake = 0.3;
    if (car.bumped > 0.6 && !tk) shake = Math.max(shake, 0.15);
    signals.update(dt); drones.update(dt, car);
    taller.update(dt, car, input, !mapui.open);
  } else if (state === 'menu' || state === 'controls') { traffic.update(dt, GHOST); signals.update(dt); drones.update(dt, GHOST); }
  taller.setVisible(state === 'play' || state === 'pause');
  storm.update(state === 'pause' ? 0 : dt);
  const speed = Math.abs(car.v) * 3.6, fx0 = state === 'menu' || state === 'controls' ? GHOST : car;
  world.stream(fx0 === GHOST ? 0 : car.x, fx0 === GHOST ? 0 : car.z);
  if (sim) { audio.engineOn = car.engineOn; audio.update(dt, car, traffic, driveIn); }
  world.update(now0 || performance.now() / 1000);
  lights.update(world, fx0 === GHOST ? 0 : car.x, fx0 === GHOST ? 0 : car.z);
  const fpOn = (state === 'play' || state === 'pause') && isFP() && !taller.active, fp = state === 'play' && fpOn && !taller.active && cockpit.ready !== false;
  cockpit.setActive(fpOn); cockpit.mouseOn = fp; document.body.classList.toggle('fp', fpOn);
  if (fpOn) car.model.visible = false;
  const yaw = fp ? (cockpit.update(dt, input, { inTaller: taller.inBox(car), speedNorm: Math.min(1, Math.abs(car.v) / 42), track: audio.trackLabel }), sky.position.copy(camera.position), car.theta) : sim ? (taller.active ? (taller.camera(camera, car, dt), sky.position.copy(camera.position), lastYaw) : updateCamera(car, Math.min(1, Math.abs(car.v) / 42), dt, collide)) : state === 'pause' ? lastYaw : cinematic(dt);
  lastYaw = yaw;
  if (SHOT && sim) {   // ?shot=front|rear|side|drive: planos fijos de verificación visual del auto (sólo para pruebas)
    if (SHOT === 'drive') { car.v = Math.max(car.v, 24); }
    else if (['front', 'rear', 'side'].includes(SHOT)) {
      const [fx, fz] = car.forward, rx = -fz, rz = fx, P = { front: [fx * 5.4 + rx * 1.6, 1.0, fz * 5.4 + rz * 1.6], rear: [-fx * 5.2 + rx * 3.2, 1.5, -fz * 5.2 + rz * 3.2], side: [rx * 6.2, 1.0, rz * 6.2] }[SHOT];
      camera.position.set(car.x + P[0], P[1], car.z + P[2]); camera.lookAt(car.x, 0.65, car.z); camera.fov = 38; camera.updateProjectionMatrix();
    }
  }
  fx.setScale(renderer, camera); if (sim) fx.update(dt, car);
  hud.setNitro(car.nitro, car.turbo, car.nitroLock);
  atmosphere.update(performance.now() / 1000, camera, speed, yaw);
  shake = Math.max(0, shake - dt);
  if (shake) camera.position.add(new THREE.Vector3((Math.random() - .5) * shake, (Math.random() - .5) * shake, 0));
  if (dbgD) dbgD.textContent = damage.info;
  hud.setSpeed(speed); hud.setZone(zoneName(car.x, car.z));
  if (dest) { // destino marcado: distancia en el HUD; se limpia al llegar
    const dd = Math.hypot(dest.bx - car.x, dest.bz - car.z);
    if (dd < 12) { world.clearBeacon(); dest = null; hud.setDest(''); } else hud.setDest(`DESTINO · ${dest.name.toUpperCase()} · ${Math.round(dd)} m`);
  }
  post.grade.uniforms.uTime.value = now0 = performance.now() / 1000;
  mapui.draw(car, traffic, now0, dest, null);

  frames++;
  const now = performance.now(), perf = now - lastLog > 3000;
  reflection.uniforms.uTime.value = now / 1000;
  if (perf) renderer.info.reset();
  updateShadows(fx0 === GHOST ? 0 : car.x, fx0 === GHOST ? 0 : car.z);   // shadow map: una vez por frame (el reflejo y la escena lo reutilizan)
  world.cull(camera.position, 85); reflection.render(scene, camera, [world.flat]); world.cull(camera.position, 170); cockpit.renderMirrors(); // reflejo planar (0.5x) antes del render principal
  if (perf) stats.reflCalls = renderer.info.render.calls;
  if (perf) { // medición: draw calls de la escena sola y totales con post-procesado
    renderer.info.reset(); renderer.render(scene, camera);
    stats.sceneCalls = renderer.info.render.calls; stats.triangles = renderer.info.render.triangles;
    stats.fps = Math.round(frames * 1000 / (now - lastLog));
    renderer.info.reset(); post.composer.render();
    stats.totalCalls = renderer.info.render.calls;
    console.info(`[perf] fps=${stats.fps} reflectionDrawCalls=${stats.reflCalls} sceneDrawCalls=${stats.sceneCalls} totalDrawCalls(con post)=${stats.totalCalls} triangles=${stats.triangles}`);
    if (dbg) dbg.textContent = `fps ${stats.fps}\nexposición ${renderer.toneMappingExposure} · calidad ${quality}\nbloom s/r/t ${post.bloom.strength}/${post.bloom.radius}/${post.bloom.threshold}\nreflection draw calls ${stats.reflCalls} (target ${reflection.target.width}x${reflection.target.height}, dpr ${renderer.getPixelRatio()})\nscene draw calls ${stats.sceneCalls}\ntotal draw calls (con post) ${stats.totalCalls}\ntriangles ${stats.triangles}\nprogramas ${renderer.info.programs.length} texturas ${renderer.info.memory.textures}\nestado ${state} · semáforo(0,0) z=${signals.stateOf(signals.get(0, 0), 'z')} x=${signals.stateOf(signals.get(0, 0), 'x')} · rayo ${storm.e.toFixed(2)} · look ${look.vehicle}/${look.body || '-'}/${look.neon || '-'}\nwarnings/errores: ${logs.length}${logs.slice(0, 6).map(l => '\n' + l).join('')}`;
    frames = 0; lastLog = now;
  } else post.composer.render();
  requestAnimationFrame(frame);
}
frame();
window.__game = { cruise, applyWeather, relaxKey, get state() { return state; }, audio, get speed() { return Math.abs(car.v) * 3.6; }, car, damage, taller, cockpit, world, traffic, mapui, camera, stats, info: renderer.info, POIS };
applyWeather(0, false); toMenu();
if (SHOT) play();
document.getElementById('loading')?.remove();
