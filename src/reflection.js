import * as THREE from 'three';

// Reflexión planar en tiempo real (basada en el algoritmo de Reflector): cámara virtual espejada,
// recorte oblicuo del plano cercano y render target a fracción de la resolución del drawing buffer.
// A diferencia de Reflector, no es un material espejo propio: el asfalto PBR muestrea este render target
// (ver asphaltMaterial en materials.js) y lo mezcla con rugosidad, normal map y distorsión de charcos.
export class PlanarReflection {
  constructor(renderer, { scale = 0.5, y = 0.03, clipBias = 0.003 } = {}) {
    this.renderer = renderer; this.scale = scale; this.y = y; this.clipBias = clipBias;
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }); // HDR: conserva emisivos >1
    this.uniforms = {
      tReflect: { value: this.target.texture }, reflectMatrix: { value: new THREE.Matrix4() },
      uTime: { value: 0 }, uDistort: { value: 0.03 }, uReflect: { value: 1.0 },
    };
    this.vcam = new THREE.PerspectiveCamera();
    this.normal = new THREE.Vector3(0, 1, 0); this.pos = new THREE.Vector3(0, y, 0);
    this._v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this._rot = new THREE.Matrix4(); this._plane = new THREE.Plane(); this._clip = new THREE.Vector4(); this._q = new THREE.Vector4();
    this.setSize();
  }
  setSize() {
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target.setSize(Math.max(2, Math.floor(s.x * this.scale)), Math.max(2, Math.floor(s.y * this.scale)));
  }
  render(scene, camera, hide = []) {
    const [view, camPos, lookAt, tgt] = this._v, { vcam, normal, pos, renderer } = this;
    camera.updateMatrixWorld();
    camPos.setFromMatrixPosition(camera.matrixWorld);
    view.subVectors(pos, camPos);
    if (view.dot(normal) > 0) return;
    view.reflect(normal).negate().add(pos);
    this._rot.extractRotation(camera.matrixWorld);
    lookAt.set(0, 0, -1).applyMatrix4(this._rot).add(camPos);
    tgt.subVectors(pos, lookAt).reflect(normal).negate().add(pos);
    vcam.position.copy(view);
    vcam.up.set(0, 1, 0).applyMatrix4(this._rot).reflect(normal);
    vcam.lookAt(tgt); vcam.near = camera.near; vcam.far = camera.far;
    vcam.updateMatrixWorld(); vcam.projectionMatrix.copy(camera.projectionMatrix);

    const m = this.uniforms.reflectMatrix.value;
    m.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    m.multiply(vcam.projectionMatrix).multiply(vcam.matrixWorldInverse);

    // recorte oblicuo: descarta todo lo que queda bajo el plano de la calle
    this._plane.setFromNormalAndCoplanarPoint(normal, pos).applyMatrix4(vcam.matrixWorldInverse);
    const c = this._clip.set(this._plane.normal.x, this._plane.normal.y, this._plane.normal.z, this._plane.constant), p = vcam.projectionMatrix, q = this._q;
    q.x = (Math.sign(c.x) + p.elements[8]) / p.elements[0]; q.y = (Math.sign(c.y) + p.elements[9]) / p.elements[5];
    q.z = -1; q.w = (1 + p.elements[10]) / p.elements[14];
    c.multiplyScalar(2 / c.dot(q));
    p.elements[2] = c.x; p.elements[6] = c.y; p.elements[10] = c.z + 1 - this.clipBias; p.elements[14] = c.w;

    const prev = renderer.getRenderTarget(), vis = hide.map(o => o.visible);
    hide.forEach(o => (o.visible = false));
    renderer.setRenderTarget(this.target);
    renderer.state.buffers.depth.setMask(true);
    renderer.clear();
    renderer.render(scene, vcam);
    hide.forEach((o, i) => (o.visible = vis[i]));
    renderer.setRenderTarget(prev);
  }
}
