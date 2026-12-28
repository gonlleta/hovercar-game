import * as THREE from 'three';

// Sombra de contacto: plano oscuro con borde difuso (rectángulo redondeado blureado) bajo cada auto. Da peso visual y apoyo
// sobre el pavimento además del shadow map, que a esa escala no resuelve bien el oscurecimiento bajo el chasis.
let tex;
export function contactTexture() {
  if (tex) return tex;
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const x = c.getContext('2d');
  x.filter = 'blur(10px)'; x.fillStyle = '#fff';
  x.beginPath(); x.roundRect(30, 38, 68, 180, 26); x.fill();
  x.filter = 'blur(4px)'; x.globalAlpha = 0.6; x.beginPath(); x.roundRect(40, 50, 48, 156, 18); x.fill();   // núcleo más oscuro bajo el chasis
  tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.NoColorSpace;
  return tex;
}
export function contactMaterial(opacity = 0.75) {
  return new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: contactTexture(), transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false });
}
// plano 1x1 acostado, largo en Z (el auto mira a -Z); se escala a (ancho, largo) del vehículo
export const contactGeometry = () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
