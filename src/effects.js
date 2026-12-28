import * as THREE from 'three';

// Partículas CPU dibujadas como Points con tamaño en metros (atenuado por distancia): chispas, spray de agua y estela del nitro.
export class Particles {
  constructor(scene, max, blending, depthTest = true) {
    this.max = max; this.n = 0; this.head = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.c0 = new Float32Array(max * 4); this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.grav = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.uniforms = { uScale: { value: 600 } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, depthTest, blending,
      vertexShader: 'attribute vec4 aColor; attribute float aSize; uniform float uScale; varying vec4 vC;\nvoid main(){ vC = aColor; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = max(aSize * uScale / -mv.z, 0.0); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec4 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, d); gl_FragColor = vec4(vC.rgb, vC.a * a * a); }',
    }));
    this.points.frustumCulled = false; scene.add(this.points);
    this.size.fill(0); this.life.fill(0);
  }
  emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, grav = 9) {
    const i = this.head; this.head = (this.head + 1) % this.max;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.c0.set([r, g, b, a], i * 4); this.grav[i] = grav;
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.size[i] = 0; continue; }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]), j = i * 3;
      this.vel[j + 1] -= this.grav[i] * dt;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] = Math.max(0.05, this.pos[j + 1] + this.vel[j + 1] * dt); this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.pos[j + 1] <= 0.05) { this.vel[j + 1] *= -0.25; this.vel[j] *= 0.8; this.vel[j + 2] *= 0.8; }
      this.size[i] = this.s1[i] + (this.s0[i] - this.s1[i]) * k;
      this.col[i * 4] = this.c0[i * 4]; this.col[i * 4 + 1] = this.c0[i * 4 + 1]; this.col[i * 4 + 2] = this.c0[i * 4 + 2]; this.col[i * 4 + 3] = this.c0[i * 4 + 3] * k;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = g.attributes.aColor.needsUpdate = g.attributes.aSize.needsUpdate = true;
  }
}

// Efectos del hovercar: chispas y spray de agua al derrapar, estela luminosa de las turbinas con nitro.
export class Effects {
  constructor(scene) {
    this.sparks = new Particles(scene, 300, THREE.AdditiveBlending);
    this.spray = new Particles(scene, 500, THREE.NormalBlending);
    this.trail = new Particles(scene, 260, THREE.AdditiveBlending);
    this.acc = { s: 0, w: 0, t: 0 };
  }
  setScale(renderer, camera) { // metros → píxeles
    const u = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    for (const p of [this.sparks, this.spray, this.trail]) p.uniforms.uScale.value = u;
  }
  update(dt, car) {
    const st = Math.sin(car.theta), ct = Math.cos(car.theta), sc = Math.sin(car.course), cc = Math.cos(car.course);
    const world = (lx, lz) => [car.x + lx * ct + lz * st, car.z - lx * st + lz * ct];
    const sp = Math.abs(car.v), drift = car.drifting && Math.abs(car.slip) > 0.1, R = Math.random;
    this.acc.s += (drift ? 70 : 0) * dt; this.acc.w += ((drift ? 130 : 0) + (sp > 22 ? (sp - 22) * 1.2 : 0)) * dt; this.acc.t += (car.turbo ? 110 : 0) * dt;
    const back = [-(-sc), -(-cc)];                 // opuesto al rumbo de la trayectoria
    while (this.acc.s >= 1) { // chispas desde las ruedas traseras, saltando hacia atrás/afuera
      this.acc.s--; const side = R() < 0.5 ? -1 : 1, [x, z] = world(side * 1.0, 1.6), k = 0.25 + R() * 0.3;
      this.sparks.emit(x, 0.12, z, back[0] * sp * k + (R() - 0.5) * 3 + ct * side * 2, 1.5 + R() * 3.5, back[1] * sp * k + (R() - 0.5) * 3 - st * side * 2, 0.35 + R() * 0.3, 0.1, 0.03, 1.8, 0.95 + R() * 0.4, 0.3, 1, 12);
    }
    while (this.acc.w >= 1) { // spray de agua: nube azulada baja detrás de las cuatro ruedas
      this.acc.w--; const side = R() < 0.5 ? -1 : 1, [x, z] = world(side * 1.05, R() < 0.6 ? 1.6 : -1.5), k = 0.15 + R() * 0.2;
      this.spray.emit(x, 0.15, z, back[0] * sp * k + (R() - 0.5) * 2 + ct * side * 2.5, 1 + R() * 2.2, back[1] * sp * k + (R() - 0.5) * 2 - st * side * 2.5, 0.5 + R() * 0.5, 0.3, 1.5, 0.55, 0.66, 0.8, 0.22, 3);
    }
    while (this.acc.t >= 1) { // estela del nitro desde las turbinas
      this.acc.t--; const side = R() < 0.5 ? -1 : 1, [x, z] = world(side * 0.55, 2.3);
      this.trail.emit(x, 0.62, z, -Math.sin(car.theta) * -3 + (R() - 0.5) * 0.4, (R() - 0.5) * 0.3, -Math.cos(car.theta) * -3 + (R() - 0.5) * 0.4, 0.3 + R() * 0.1, 0.3, 0.1, 1.2, 0.62, 0.22, 0.7, 0);
    }
    this.sparks.update(dt); this.spray.update(dt); this.trail.update(dt);
  }
}
