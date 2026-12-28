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

// Efectos del auto: spray de agua detrás de las ruedas traseras (proporcional a la velocidad), humo/chirrido de goma al derrapar
// y llamarada de escape (backfire) al activar/soltar el turbo.
export class Effects {
  constructor(scene) {
    this.sparks = new Particles(scene, 300, THREE.AdditiveBlending);
    this.spray = new Particles(scene, 600, THREE.NormalBlending);
    this.trail = new Particles(scene, 200, THREE.AdditiveBlending);
    this.acc = { s: 0, w: 0, t: 0, d: 0 };
  }
  setScale(renderer, camera) { // metros → píxeles
    const u = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    for (const p of [this.sparks, this.spray, this.trail]) p.uniforms.uScale.value = u;
  }
  update(dt, car) {
    const st = Math.sin(car.theta), ct = Math.cos(car.theta), sc = Math.sin(car.course), cc = Math.cos(car.course);
    const world = (lx, lz) => [car.x + lx * ct + lz * st, car.z - lx * st + lz * ct];
    const sp = Math.abs(car.v), drift = car.drifting && Math.abs(car.slip) > 0.1, R = Math.random, rz = car.rearZ, tr = car.track;
    this.acc.w += (sp > 6 ? Math.min(160, (sp - 6) * 3.2) : 0) * dt; this.acc.d += (drift ? 110 : 0) * dt; this.acc.t += (car.turbo ? 35 : 0) * dt;
    const back = [sc, cc];                         // opuesto al rumbo de la trayectoria
    while (this.acc.w >= 1) { // spray de lluvia: nube azulada baja detrás de las ruedas traseras
      this.acc.w--; const side = R() < 0.5 ? -1 : 1, [x, z] = world(side * tr, rz + 0.3), k = 0.12 + R() * 0.16;
      this.spray.emit(x, 0.12, z, back[0] * sp * k + (R() - 0.5) * 1.6 + ct * side * 1.2, 0.8 + R() * 1.6 + sp * 0.03, back[1] * sp * k + (R() - 0.5) * 1.6 - st * side * 1.2, 0.45 + R() * 0.45, 0.25, 1.1, 0.6, 0.7, 0.82, 0.16, 3);
    }
    while (this.acc.d >= 1) { // humo de goma al derrapar (blanco-grisáceo, más denso)
      this.acc.d--; const side = R() < 0.5 ? -1 : 1, [x, z] = world(side * tr, rz), k = 0.05 + R() * 0.1;
      this.spray.emit(x, 0.1, z, back[0] * sp * k + (R() - 0.5), 0.5 + R() * 1.2, back[1] * sp * k + (R() - 0.5), 0.8 + R() * 0.7, 0.35, 1.9, 0.82, 0.82, 0.85, 0.34, -0.4);
    }
    while (this.acc.t >= 1) { // llama baja de escape con nitro
      this.acc.t--; const side = R() < 0.5 ? -1 : 1, [x, z] = world(side * 0.34, rz + 1.0);
      this.trail.emit(x, 0.33, z, -sc * -4 + (R() - 0.5) * 0.4, (R() - 0.5) * 0.4, -cc * -4 + (R() - 0.5) * 0.4, 0.12 + R() * 0.08, 0.25, 0.08, 1.4, 0.55, 0.15, 0.7, 0);
    }
    if (car.pop > 0) { // backfire: destello naranja + chispas desde los caños
      car.pop = 0;
      for (const side of [-1, 1]) {
        const [x, z] = world(side * 0.34, rz + 1.1);
        this.trail.emit(x, 0.33, z, back[0] * 2, 0.3, back[1] * 2, 0.14, 0.7, 0.2, 1.6, 0.7, 0.2, 0.9, 0);
        for (let i = 0; i < 6; i++) this.sparks.emit(x, 0.33, z, back[0] * (3 + R() * 5) + (R() - 0.5) * 2, 0.5 + R() * 2, back[1] * (3 + R() * 5) + (R() - 0.5) * 2, 0.2 + R() * 0.2, 0.07, 0.02, 1.8, 0.9, 0.35, 1, 10);
      }
    }
    this.sparks.update(dt); this.spray.update(dt); this.trail.update(dt);
  }
}
