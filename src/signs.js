import * as THREE from 'three';
import { signMaterial } from './materials.js';

// Carteles de neón generados en canvas: cartel vertical (tipo "bandera") y marquesina horizontal.
const tex = c => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };

export function vertSign(text, color) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 384;
  const x = c.getContext('2d');
  x.fillStyle = '#0a0a16'; x.fillRect(0, 0, 128, 384);
  x.strokeStyle = color; x.lineWidth = 6; x.shadowColor = color; x.shadowBlur = 14; x.strokeRect(8, 8, 112, 368);
  const chars = [...text.replace(/ /g, '')];
  const step = 352 / chars.length;
  x.fillStyle = color; x.font = `bold ${Math.min(76, step * 0.85)}px Arial, sans-serif`;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  chars.forEach((ch, i) => x.fillText(ch, 64, 16 + step * (i + 0.5)));
  return signMaterial(tex(c));
}

export function marqueeSign(text, color) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#0b0a14'; x.fillRect(0, 0, 512, 128);
  x.strokeStyle = color; x.lineWidth = 7; x.shadowColor = color; x.shadowBlur = 16; x.strokeRect(8, 8, 496, 112);
  // bombitas de marquesina de teatro
  x.fillStyle = '#ffe2a0';
  for (let i = 0; i < 24; i++) { x.beginPath(); x.arc(20 + i * 20.4, 17, 3, 0, 7); x.arc(20 + i * 20.4, 111, 3, 0, 7); x.fill(); }
  x.fillStyle = color; x.textAlign = 'center'; x.textBaseline = 'middle';
  let fs = 74; x.font = `bold ${fs}px Arial, sans-serif`;
  while (x.measureText(text).width > 440 && fs > 24) { fs -= 4; x.font = `bold ${fs}px Arial, sans-serif`; }
  x.fillText(text, 256, 66);
  return signMaterial(tex(c));
}
