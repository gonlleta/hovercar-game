// Cabina de primera persona (asiento izquierdo): modelo de Blender (cockpit.glb) + cámara con inercia de cabeza, volante animado,
// tablero vivo (CanvasTexture), 3 espejos retrovisores en tiempo real (render targets), lluvia en vidrios con limpiaparabrisas,
// capó con abolladuras (shape key damage_front) y parabrisas astillado según el daño frontal.
import * as THREE from 'three';

const EYE = new THREE.Vector3(-0.36, 1.24, 0.2);          // ojos del conductor (marco del auto, sobre el piso)
const WIPER = { l: { x: -0.62 }, r: { x: 0.0 } }, WN = new THREE.Vector3(0, 0.81, -0.58);   // pivotes (sobre el parabrisas) y su normal
const tm0 = () => performance.now() * 0.001;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const GLASS_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';
const GLASS_FS = `
varying vec2 vUv; uniform float uTime, uRain, uMode, uWipeAng, uWipeState, uGrow; uniform vec2 uSize;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float sweepVis(vec2 w, float rad, float len){ float a = atan(w.y, w.x); if (length(w) > len || w.y < -0.02) return 1.0;
  if (uWipeState < 0.5) return uGrow; if (uWipeState < 1.5) return a > uWipeAng ? 1.0 : 0.0; return 0.0; }
void main(){
  vec2 m = vUv*uSize;
  vec2 p = m*46.0; vec2 id = floor(p), f = fract(p)-0.5; float n = h21(id);
  vec2 off = (vec2(h21(id+1.3), h21(id+5.7))-0.5)*0.5; float life = fract(uTime*0.04 + n*7.0);
  float r = 0.07 + 0.22*n*n, on = step(0.64, h21(id+9.1));
  float bead = on*smoothstep(r, r*0.5, length(f-off))*smoothstep(0.0,0.1,life)*(1.0-smoothstep(0.85,1.0,life));
  vec2 q = vec2(m.x*30.0, m.y*30.0); float cid = floor(q.x), cn = h21(vec2(cid,3.3)), cf = fract(q.x)-0.5;
  float sp = (uMode < 0.5 ? 0.035 : 0.02) + 0.06*cn; float y = fract(1.0-(uTime*sp + cn*10.0));
  float dy = (vUv.y - y)*uSize.y*30.0; float xo = (h21(vec2(cid,8.1))-0.5)*0.5; float act = step(0.58, cn);
  float slide = act*smoothstep(0.24, 0.05, length(vec2(cf-xo, dy*0.8)));
  float trail = act*smoothstep(0.06, 0.0, abs(cf-xo))*step(0.0, dy)*smoothstep(6.0, 0.0, dy)*0.22;
  float mask = clamp(bead + slide + trail, 0.0, 1.0)*uRain;
  if (uMode < 0.5) {
    vec2 w = vec2(m.x - 0.86 + 0.62, m.y*0.5), w2 = vec2(m.x - 0.86, m.y*0.5);
    mask *= min(sweepVis(vec2(w.x, vUv.y*0.81), 0.0, 0.64), sweepVis(vec2(w2.x, vUv.y*0.81), 0.0, 0.54));
  }
  vec3 col = mix(vec3(0.10,0.14,0.2), vec3(0.78,0.88,1.0), mask);
  gl_FragColor = vec4(col, 0.05 + mask*0.5);
}`;

function crackTexture() {   // astillado: grietas radiales con ramificaciones + anillos irregulares y trama fina
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512; const c = cv.getContext('2d');
  let seed = 12345; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cx = 600, cy = 250; c.lineCap = 'round';
  const line = (x0, y0, a, len, w, depth) => {
    const x1 = x0 + Math.cos(a) * len, y1 = y0 + Math.sin(a) * len;
    c.lineWidth = w; c.strokeStyle = `rgba(235,245,255,${0.35 + 0.5 * w / 3})`; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    if (depth > 0 && len > 30) { line(x1, y1, a + (rnd() - 0.5) * 0.6, len * (0.55 + rnd() * 0.3), w * 0.75, depth - 1); if (rnd() < 0.7) line(x0 + (x1 - x0) * 0.5, y0 + (y1 - y0) * 0.5, a + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.7), len * 0.4, w * 0.6, depth - 1); }
  };
  for (let i = 0; i < 22; i++) line(cx, cy, (i / 22) * 6.283 + (rnd() - 0.5) * 0.25, 90 + rnd() * 260, 1.2 + rnd() * 1.8, 3);
  for (const R of [26, 52, 92, 150, 230]) { c.lineWidth = 1; c.strokeStyle = 'rgba(225,238,255,.45)'; c.beginPath(); for (let a = 0; a <= 6.4; a += 0.18) { const rr = R * (0.85 + rnd() * 0.3); const x = cx + Math.cos(a) * rr * 1.4, y = cy + Math.sin(a) * rr; a ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke(); }
  const g = c.createRadialGradient(cx, cy, 0, cx, cy, 36); g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(cx - 40, cy - 40, 80, 80);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Cockpit {
  constructor({ scene, renderer, camera, models, car, damage, quality }) {
    this.scene = scene; this.renderer = renderer; this.camera = camera; this.car = car; this.damage = damage; this.f = 0;
    this.on = false; this.look = { yaw: 0, pitch: 0, my: 0, mp: 0, idle: 0 }; this.head = new THREE.Vector3(); this.headV = new THREE.Vector3();
    this.wipe = { t: 0, state: 0, ang: 0, grow: 1 }; this.mouseOn = false; this.quality = quality || 'Alta';
    this.wrap = new THREE.Group(); this.wrap.visible = false; scene.add(this.wrap);
    const root = this.root = models.cockpit; this.ok = !!root;
    if (!root) return;
    root.position.y = -0.45; this.wrap.add(root);
    root.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false; } });
    this.setupMaterials(root); this.setupDash(); this.setupStereo(); this.setupMirrors(); this.setupWipers(); this.setupCracks();
    const l = this.light = new THREE.PointLight(0xff9a50, 0.9, 2.6, 1.8); l.position.set(-0.1, 1.1, -0.35); root.add(l);
    addEventListener('mousemove', e => { if (!this.on || !this.mouseOn) return; const L = this.look; L.my -= (e.movementX || 0) * 0.0032; L.mp -= (e.movementY || 0) * 0.0026; L.idle = 0; });
  }

  setupMaterials(root) {
    this.glassFront = new THREE.ShaderMaterial({ vertexShader: GLASS_VS, fragmentShader: GLASS_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uRain: { value: 1 }, uMode: { value: 0 }, uWipeAng: { value: 0 }, uWipeState: { value: 0 }, uGrow: { value: 1 }, uSize: { value: new THREE.Vector2(1.72, 0.81) } } });
    this.glassSide = this.glassFront.clone(); this.glassSide.uniforms = THREE.UniformsUtils.clone(this.glassFront.uniforms); this.glassSide.uniforms.uMode.value = 1; this.glassSide.uniforms.uSize.value.set(1.4, 0.44);
    this.mats = {};
    root.traverse(o => {
      if (!o.isMesh) return; const n = o.material.name;
      if (n === 'glass_front') { o.material = this.glassFront; o.renderOrder = 5; this.windshield = o; }
      else if (n === 'glass_side') { o.material = this.glassSide; o.renderOrder = 5; }
      else if (n === 'carbon') { o.material = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0d, metalness: 0.5, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 }); }
      else if (n.startsWith('emit_')) { o.material.toneMapped = false; o.material.emissiveIntensity = Math.min(o.material.emissiveIntensity, 0.9); }
      else if (n === 'paint_hood') this.hood = o;
      if (o.material.envMapIntensity !== undefined && !o.material.isShaderMaterial) o.material.envMapIntensity = 0.55;
      if (n === 'steering_wheel' || o.parent?.name === 'steering_wheel') { /* material propio */ }
    });
    this.wheel = root.getObjectByName('steering_wheel'); if (this.wheel) this.wheelQ0 = this.wheel.quaternion.clone();
    this.pend = root.getObjectByName('pendant'); this.pa = { th: 0, thv: 0, ph: 0, phv: 0 };   // colgante del retrovisor: péndulo (cabeceo + balanceo)
    this.wiperMode = 0; this.rainK = 1; this.track = ''; this.stF = 0;
  }

  setupDash() {
    const cv = this.dashCv = document.createElement('canvas'); cv.width = 576; cv.height = 192; this.dashC = cv.getContext('2d');
    const tex = this.dashTex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    this.root.traverse(o => { if (o.isMesh && o.material.name === 'dash_screen') { o.material = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }); this.dash = o; } });
  }

  drawDash() {
    const c = this.dashC, car = this.car, W = 576, H = 192, kmh = Math.abs(car.v) * 3.6, rpm = car.rpm ?? 1000;
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0c0805'); g.addColorStop(1, '#140d08'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    if (car.engineOn === false) { c.fillStyle = '#0a0705'; c.fillRect(0, 0, W, H); c.fillStyle = 'rgba(255,160,70,.55)'; c.font = '600 22px Arial'; c.textAlign = 'center'; c.fillText('MOTOR APAGADO  ·  [I] ENCENDER', W / 2, H / 2); this.dashTex.needsUpdate = true; return; }
    const ice = '#ffe3bd', amb = '#ff9d3c', dim = 'rgba(255,205,150,.34)';
    // tacómetro (arco 0-8 ×1000 rpm, zona roja desde 6.5)
    const cx = 118, cy = 104, R = 78, a0 = Math.PI * 0.78, a1 = Math.PI * 2.22, ang = v => a0 + (a1 - a0) * clamp(v / 8000, 0, 1);
    c.lineWidth = 6; c.lineCap = 'butt'; c.strokeStyle = 'rgba(255,205,150,.14)'; c.beginPath(); c.arc(cx, cy, R, a0, a1); c.stroke();
    c.strokeStyle = '#d63a3a'; c.beginPath(); c.arc(cx, cy, R, ang(6500), a1); c.stroke();
    c.strokeStyle = ice; c.beginPath(); c.arc(cx, cy, R, a0, ang(rpm)); c.stroke();
    c.font = '600 13px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let k = 0; k <= 8; k++) { const a = ang(k * 1000), r1 = R - 10, r2 = R - 18; c.strokeStyle = k >= 7 ? '#d63a3a' : dim; c.lineWidth = 2; c.beginPath(); c.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); c.lineTo(cx + Math.cos(a) * (R - 15), cy + Math.sin(a) * (R - 15)); c.stroke(); c.fillStyle = k >= 7 ? '#d63a3a' : dim; c.fillText(k, cx + Math.cos(a) * (R - 28), cy + Math.sin(a) * (R - 28)); }
    const na = ang(rpm); c.strokeStyle = amb; c.lineWidth = 3; c.beginPath(); c.moveTo(cx + Math.cos(na) * 20, cy + Math.sin(na) * 20); c.lineTo(cx + Math.cos(na) * (R - 4), cy + Math.sin(na) * (R - 4)); c.stroke();
    c.fillStyle = '#140d08'; c.beginPath(); c.arc(cx, cy, 17, 0, 7); c.fill();
    const gear = car.v < -0.5 ? 'R' : kmh < 1 && !(car.gear > 1) ? 'N' : String(car.gear ?? 1);
    c.fillStyle = amb; c.font = '700 30px Arial'; c.fillText(gear, cx, cy + 2); c.fillStyle = dim; c.font = '600 11px Arial'; c.fillText('x1000 rpm', cx, cy + 40);
    // velocímetro digital
    c.fillStyle = ice; c.font = '300 88px Arial'; c.textAlign = 'center'; c.fillText(Math.round(kmh), 330, 88);
    c.fillStyle = dim; c.font = '600 16px Arial'; c.fillText('km/h', 330, 140);
    // nitro + integridad
    const bx = 436, bw = 118; c.textAlign = 'left'; c.font = '600 12px Arial'; c.fillStyle = dim; c.fillText('NITRO', bx, 40);
    c.strokeStyle = 'rgba(255,205,150,.4)'; c.lineWidth = 1; c.strokeRect(bx, 50, bw, 13); c.fillStyle = car.turbo ? '#7ad8ff' : '#3fa8d8'; c.fillRect(bx + 2, 52, (bw - 4) * clamp(car.nitro ?? 0, 0, 1), 9);
    const integ = Math.round((1 - this.damage.total) * 100); c.fillStyle = dim; c.fillText('INTEGRIDAD', bx, 96);
    c.font = '600 34px Arial'; c.fillStyle = integ > 60 ? ice : integ > 30 ? amb : '#e05050'; c.fillText(integ + '%', bx, 128);
    c.strokeStyle = 'rgba(255,205,150,.4)'; c.strokeRect(bx, 144, bw, 8); c.fillStyle = integ > 60 ? '#59d98e' : integ > 30 ? amb : '#e05050'; c.fillRect(bx + 1, 145, (bw - 2) * integ / 100, 6);
    c.fillStyle = 'rgba(255,205,150,.25)'; c.fillRect(268, 20, 1, 150); c.fillRect(420, 20, 1, 150);
    this.dashTex.needsUpdate = true;
  }

  // estéreo del tablero: pantallita ámbar con el nombre del track Lo-Fi (y barras de ecualizador)
  setupStereo() {
    const cv = this.stCv = document.createElement('canvas'); cv.width = 256; cv.height = 60; this.stC = cv.getContext('2d');
    const tex = this.stTex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    this.root.traverse(o => { if (o.isMesh && o.material.name === 'stereo_screen') o.material = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }); });
  }
  drawStereo(t) {
    const c = this.stC, W = 256, H = 60, txt = this.track || 'RADIO OFF', on = !!this.track && this.track !== 'RADIO OFF';
    c.fillStyle = '#100803'; c.fillRect(0, 0, W, H); c.fillStyle = on ? '#ff9d3c' : 'rgba(255,157,60,.4)'; c.font = '600 20px monospace'; c.textBaseline = 'middle'; c.textAlign = 'left';
    const w = c.measureText(txt).width, x = w > W - 52 ? 44 - ((t * 28) % (w + 60)) : 44;
    c.save(); c.beginPath(); c.rect(40, 0, W - 44, H); c.clip(); c.fillText(txt, x, 22); if (w > W - 52) c.fillText(txt, x + w + 60, 22); c.restore();
    c.font = '11px monospace'; c.fillStyle = 'rgba(255,157,60,.6)'; c.fillText('♪ LO-FI FM', 44, 47);
    for (let i = 0; i < 5; i++) { const h = on ? 4 + 12 * (0.5 + 0.5 * Math.sin(t * (3 + i * 1.7) + i)) : 2; c.fillStyle = '#ff9d3c'; c.fillRect(8 + i * 6, 40 - h, 4, h); }
    this.stTex.needsUpdate = true;
  }

  setupMirrors() {
    const mk = (w, h) => { const t = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: true }); t.texture.wrapS = THREE.RepeatWrapping; t.texture.repeat.x = -1; t.texture.offset.x = 1; return t; };
    this.mir = {
      center: { rt: mk(320, 96), cam: new THREE.PerspectiveCamera(48, 320 / 96, 0.3, 400), at: new THREE.Vector3(-0.04, 1.3, 0.1), dir: new THREE.Vector3(0.0, -0.02, 1) },
      left: { rt: mk(192, 128), cam: new THREE.PerspectiveCamera(36, 192 / 128, 0.3, 400), at: new THREE.Vector3(-1.1, 1.0, -0.75), dir: new THREE.Vector3(-0.28, -0.03, 1) },
      right: { rt: mk(192, 128), cam: new THREE.PerspectiveCamera(36, 192 / 128, 0.3, 400), at: new THREE.Vector3(1.1, 1.0, -0.92), dir: new THREE.Vector3(0.28, -0.03, 1) },
    };
    this.root.traverse(o => {
      if (!o.isMesh) return; const k = { mirror_center: 'center', mirror_left: 'left', mirror_right: 'right' }[o.material.name]; if (!k) return;
      o.material = new THREE.MeshBasicMaterial({ map: this.mir[k].rt.texture, toneMapped: false, color: 0xe6ecf5 }); this.mir[k].mesh = o;
    });
  }

  renderMirrors() {
    if (!this.on || !this.ok) return; const f = ++this.f, r = this.renderer;
    const k = f % 2 === 0 ? 'center' : f % 4 === 1 ? 'left' : 'right', M = this.mir[k], car = this.car;
    car.mesh.updateMatrixWorld(true);
    M.cam.position.copy(M.at).applyMatrix4(car.mesh.matrixWorld);
    const d = M.dir.clone().transformDirection(car.mesh.matrixWorld); M.cam.lookAt(M.cam.position.clone().add(d));
    const prev = r.getRenderTarget(), vis = this.wrap.visible; this.wrap.visible = false;
    const sh = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    r.setRenderTarget(M.rt); r.clear(); r.render(this.scene, M.cam); r.setRenderTarget(prev);
    r.shadowMap.autoUpdate = sh; this.wrap.visible = vis;
  }

  setupWipers() {
    this.wipers = [];
    for (const [nm, key] of [['wiper_l', 'l'], ['wiper_r', 'r']]) {
      const n = this.root.getObjectByName(nm); if (!n) continue;
      const base = new THREE.Vector3(WIPER[key].x, 0.935 + 0.012 * 0.81, -(0.985 + 0.012 * 0.58)), piv = new THREE.Group(); piv.position.copy(base).add(new THREE.Vector3(0, -0.45 + 0.45, 0));
      this.root.add(piv); n.removeFromParent(); n.position.sub(base); piv.add(n); this.wipers.push(piv);
    }
  }

  setupCracks() {
    if (!this.windshield) return;
    this.crackMat = new THREE.MeshBasicMaterial({ map: crackTexture(), transparent: true, opacity: 0, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.crack = new THREE.Mesh(this.windshield.geometry, this.crackMat); this.crack.renderOrder = 6; this.crack.frustumCulled = false; this.windshield.parent.add(this.crack);
  }

  setActive(on) {
    if (on === this.on) return; this.on = on; this.wrap.visible = on && this.ok;
    this.camera.near = on ? 0.05 : 0.3; this.camera.updateProjectionMatrix();
    document.body.classList.toggle('fp', on);
    if (!on) { this.look.yaw = this.look.pitch = this.look.my = this.look.mp = 0; }
  }

  // actualiza la cabina y coloca la cámara en los ojos del conductor; devuelve el rumbo (yaw) para el resto del juego
  update(dt, input, { inTaller = false, speedNorm = 0, track = '' } = {}) {
    this.track = track; if ((this.f & 3) === 0) this.drawStereo(tm0());
    const car = this.car, cam = this.camera, L = this.look, tm = performance.now() * 0.001, t = dt;
    // suspensión: la cabina acompaña al grupo `body` del auto (cabeceo/balanceo)
    const b = car.body; this.wrap.position.set(car.x, b ? b.position.y : 0.45, car.z);
    this.wrap.rotation.set(b ? b.rotation.x : 0, car.theta, b ? b.rotation.z : 0, 'YXZ');
    this.wrap.updateMatrixWorld(true);
    // mirar a los costados: Q izquierda · E derecha (si no estás en el box del taller) · mouse con retorno suave
    const k = input.keys, want = (k.has('q') ? 1 : 0) - (k.has('e') && !inTaller ? 1 : 0);
    L.idle += dt; if (L.idle > 0.35) { const r = 1 - Math.exp(-2.2 * dt); L.my -= L.my * r; L.mp -= L.mp * r; }
    L.my = clamp(L.my, -1.4, 1.4); L.mp = clamp(L.mp, -0.5, 0.5);
    const ty = want * 1.15 + L.my, tp = L.mp + (want ? -0.04 : 0), kk = 1 - Math.exp(-(want ? 9 : 5) * dt);
    L.yaw += (ty - L.yaw) * kk; L.pitch += (tp - L.pitch) * kk;
    // inercia de la cabeza: se echa hacia atrás al acelerar, adelante al frenar y hacia afuera en las curvas
    const target = new THREE.Vector3(clamp(-(car.latAcc || 0) * 0.0028, -0.08, 0.08), -clamp(Math.abs(car.acc || 0) * 0.0004, 0, 0.01), clamp((car.acc || 0) * 0.0026, -0.06, 0.07));
    this.headV.addScaledVector(target.clone().sub(this.head), 60 * dt).multiplyScalar(Math.exp(-9 * dt)); this.head.addScaledVector(this.headV, dt);
    const tk = car.turboK || 0, sh = 0.0035 * tk + 0.0012 * speedNorm;
    const eye = EYE.clone().add(this.head); eye.x += Math.sin(tm * 53) * sh; eye.y += Math.sin(tm * 61) * sh * 1.2;
    if (L.yaw) { eye.x += Math.sin(L.yaw) * -0.04; eye.z -= (1 - Math.cos(L.yaw)) * 0.05; }
    const pos = this.root.localToWorld(eye); cam.position.copy(pos);
    const bx = b ? b.rotation.x * 0.55 : 0, bz = b ? b.rotation.z * 0.35 : 0;
    cam.rotation.set(bx - 0.07 + L.pitch + this.head.z * -0.4, car.theta + L.yaw, bz, 'YXZ');
    const fov = 78 + 10 * speedNorm + 12 * tk; if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    // volante sincronizado con el giro real de las ruedas delanteras (hasta ±3.6 rad ≈ ±206°)
    if (this.wheel) { const a = (car.steerAng ?? 0) / 0.55 * 3.6; this.wheel.quaternion.copy(this.wheelQ0).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a)); }
    // capó abollado / parabrisas astillado según el daño frontal
    const df = this.damage.infl?.front ?? 0;
    if (this.hood) {
      const p = car.mats?.paint_red || car.mats?.taxi_yellow || car.mats?.paint; if (p && this.hood.material !== p) this.hood.material = p;
      if (this.hood.morphTargetInfluences) { const i = this.hood.morphTargetDictionary?.damage_front ?? 0; this.hood.morphTargetInfluences[i] = clamp(df * 1.05, 0, 1); }
    }
    if (this.crackMat) this.crackMat.opacity = clamp((df - 0.38) / 0.25, 0, 1) * 0.95;
    // lluvia + limpiaparabrisas (ciclo de ~3.6 s: sube, baja, descansa y las gotas vuelven a crecer)
    const W = this.wipe, wm = this.wiperMode;
    if (wm === 0) { W.ang += (0 - W.ang) * Math.min(1, 6 * dt); W.state = 0; W.grow = Math.min(1, W.grow + dt / 5); }
    else {
      const P = wm === 1 ? 6.4 : 3.6, gt = P - 1.5; W.t += dt; const ph = W.t % P;
      if (ph < 0.75) { W.state = 1; W.ang = Math.sin(ph / 0.75 * Math.PI / 2) * 1.25; W.grow = 0; }
      else if (ph < 1.5) { W.state = 2; W.ang = Math.cos((ph - 0.75) / 0.75 * Math.PI / 2) * 1.25; W.grow = 0; }
      else { W.state = 0; W.ang = 0; W.grow = clamp((ph - 1.5) / gt, 0, 1); }
    }
    if (W.state !== this._ws) { if (W.state) this.onWipe?.(W.state); this._ws = W.state; }
    for (const g of [this.glassFront, this.glassSide]) { const u = g.uniforms; u.uTime.value = tm; u.uWipeAng.value = W.ang; u.uWipeState.value = W.state; u.uGrow.value = W.grow; u.uRain.value = this.rainK; }
    for (const w of this.wipers) w.quaternion.setFromAxisAngle(WN, -W.ang);
    this.light.intensity = 0.8 + 0.25 * Math.min(1, speedNorm);
    // colgante del retrovisor: péndulo amortiguado excitado por la aceleración lateral/longitudinal y las vibraciones del asfalto
    if (this.pend) {
      const A = this.pa, Lp = 0.2, g = 9.81, k = g / Lp, cdp = 1.5, n = 3, h = dt / n, al = clamp(car.latAcc || 0, -14, 14), ac = clamp(car.acc || 0, -14, 10), vb = (car.vib || 0) * 260;
      for (let i = 0; i < n; i++) {
        A.phv += (-k * Math.sin(A.ph) - cdp * A.phv + al / Lp * 0.9 + vb) * h; A.ph = clamp(A.ph + A.phv * h, -1.0, 1.0);
        A.thv += (-k * Math.sin(A.th) - cdp * A.thv - ac / Lp * 0.9) * h; A.th = clamp(A.th + A.thv * h, -1.0, 1.0);
      }
      this.pend.rotation.set(A.th, 0, A.ph);
    }
    if ((this.f & 1) === 0) this.drawDash();
    return car.theta + L.yaw;
  }
}
