import * as THREE from 'three';
// Texturas PBR generadas proceduralmente en canvas (color, roughness y normal). Sin imágenes externas.

function R(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const gray = v => `rgb(${v | 0},${v | 0},${v | 0})`;

function blot(ctx, w, h, x, y, r, rgb, a) {
  for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
    const px = x + dx, py = y + dy;
    if (px + r < 0 || px - r > w || py + r < 0 || py - r > h) continue;
    const g = ctx.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g; ctx.fillRect(px - r, py - r, 2 * r, 2 * r);
  }
}
function streak(ctx, x, y, len, wd, rgb, a) {
  const g = ctx.createLinearGradient(0, y, 0, y + len);
  g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g; ctx.fillRect(x, y, wd, len);
}
function speckle(ctx, w, h, n, rd, lo, hi, a, size = 2) {
  for (let i = 0; i < n; i++) {
    const v = lo + rd() * (hi - lo);
    ctx.fillStyle = `rgba(${v | 0},${v | 0},${v | 0},${a})`;
    ctx.fillRect(rd() * w, rd() * h, 1 + rd() * size, 1 + rd() * size);
  }
}
// mapa de altura -> mapa de normales (convención OpenGL, con wrap)
function toNormal(hc, strength) {
  const w = hc.width, h = hc.height, src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const [nc, nx] = mk(w, h), out = nx.createImageData(w, h), o = out.data;
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let dx = (H(x - 1, y) - H(x + 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    o[i] = (dx / l * 0.5 + 0.5) * 255; o[i + 1] = (dy / l * 0.5 + 0.5) * 255; o[i + 2] = (1 / l * 0.5 + 0.5) * 255; o[i + 3] = 255;
  }
  nx.putImageData(out, 0, 0); return nc;
}
function makeSet(color, rough, height, strength) {
  const t = (c, srgb) => { const x = new THREE.CanvasTexture(c); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.anisotropy = 8; if (srgb) x.colorSpace = THREE.SRGBColorSpace; return x; };
  return { map: t(color, true), roughnessMap: t(rough), normalMap: t(toNormal(height, strength)) };
}

export function brickSet() {
  const S = 512, [C, c] = mk(S, S), [Rg, r] = mk(S, S), [H, h] = mk(S, S), rd = R(11);
  c.fillStyle = '#8d877f'; c.fillRect(0, 0, S, S); r.fillStyle = gray(243); r.fillRect(0, 0, S, S); h.fillStyle = gray(40); h.fillRect(0, 0, S, S);
  const bw = 64, bh = 32;
  for (let row = 0; row < 16; row++) for (let col = -1; col < 9; col++) {
    const x = col * bw + (row % 2) * bw / 2, y = row * bh;
    c.fillStyle = `hsl(${6 + rd() * 12},${35 + rd() * 20}%,${24 + rd() * 16}%)`; c.fillRect(x + 2, y + 2, bw - 4, bh - 4);
    h.fillStyle = gray(190 + rd() * 50); h.fillRect(x + 2, y + 2, bw - 4, bh - 4);
    r.fillStyle = gray(205 + rd() * 35); r.fillRect(x + 2, y + 2, bw - 4, bh - 4);
  }
  speckle(c, S, S, 4000, rd, 0, 255, 0.1); speckle(h, S, S, 3000, rd, 60, 220, 0.25);
  for (let i = 0; i < 10; i++) { const x = rd() * S, y = rd() * S * 0.6, l = 150 + rd() * 230, w = 6 + rd() * 16; streak(c, x, y, l, w, '0,0,0', 0.35); streak(r, x, y, l, w, '40,40,40', 0.75); }
  for (let i = 0; i < 6; i++) { const x = rd() * S, y = rd() * S * 0.7, l = 100 + rd() * 150, w = 3 + rd() * 4; streak(c, x, y, l, w, '160,70,20', 0.55); streak(r, x, y, l, w, '120,120,120', 0.4); }
  for (let i = 0; i < 14; i++) blot(c, S, S, rd() * S, rd() * S, 20 + rd() * 40, '20,18,15', 0.35);
  return makeSet(C, Rg, H, 3);
}

export function concreteSet() {
  const S = 512, [C, c] = mk(S, S), [Rg, r] = mk(S, S), [H, h] = mk(S, S), rd = R(23);
  c.fillStyle = '#7d7f80'; c.fillRect(0, 0, S, S); r.fillStyle = gray(200); r.fillRect(0, 0, S, S); h.fillStyle = gray(128); h.fillRect(0, 0, S, S);
  for (let i = 0; i < 60; i++) { const g = 90 + rd() * 80; blot(c, S, S, rd() * S, rd() * S, 20 + rd() * 70, `${g | 0},${g | 0},${g | 0}`, 0.25); blot(h, S, S, rd() * S, rd() * S, 30 + rd() * 60, gray(rd() * 255).slice(4, -1), 0.2); }
  speckle(c, S, S, 6000, rd, 0, 255, 0.08); speckle(h, S, S, 5000, rd, 60, 200, 0.3);
  for (const p of [0, 256]) {
    c.fillStyle = 'rgba(20,20,20,.8)'; c.fillRect(p - 2, 0, 4, S); c.fillRect(0, p - 2, S, 4);
    h.fillStyle = gray(30); h.fillRect(p - 3, 0, 6, S); h.fillRect(0, p - 3, S, 6);
    streak(c, p - 3, 0, 200 + rd() * 200, 6, '150,70,25', 0.45);
  }
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    c.fillStyle = 'rgba(10,10,10,.8)'; c.beginPath(); c.arc(64 + i * 128, 64 + j * 128, 4, 0, 7); c.fill();
    h.fillStyle = gray(20); h.beginPath(); h.arc(64 + i * 128, 64 + j * 128, 4, 0, 7); h.fill();
  }
  for (let i = 0; i < 8; i++) { const x = rd() * S, y = rd() * S, rr = 40 + rd() * 60; blot(r, S, S, x, y, rr, '30,30,30', 0.8); blot(c, S, S, x, y, rr, '0,0,0', 0.3); }
  for (let i = 0; i < 10; i++) { const x = rd() * S, y = rd() * S * 0.7, l = 120 + rd() * 250; streak(c, x, y, l, 4 + rd() * 14, '0,0,0', 0.3); streak(r, x, y, l, 4 + rd() * 14, '60,60,60', 0.6); }
  return makeSet(C, Rg, H, 2.5);
}

export function rustSet() {
  const S = 512, [C, c] = mk(S, S), [Rg, r] = mk(S, S), [H, h] = mk(S, S), rd = R(37);
  c.fillStyle = '#5b6168'; c.fillRect(0, 0, S, S); r.fillStyle = gray(130); r.fillRect(0, 0, S, S); h.fillStyle = gray(128); h.fillRect(0, 0, S, S);
  for (let i = 0; i < 45; i++) { const x = rd() * S, y = rd() * S, rr = 15 + rd() * 50; blot(c, S, S, x, y, rr, '160,72,25', 0.65); blot(r, S, S, x, y, rr, '235,235,235', 0.7); blot(h, S, S, x, y, rr, '210,210,210', 0.4); }
  speckle(c, S, S, 6000, rd, 0, 255, 0.1); speckle(h, S, S, 6000, rd, 80, 200, 0.3);
  for (let p = 0; p < S; p += 128) {
    c.fillStyle = 'rgba(10,10,12,.8)'; c.fillRect(p - 1, 0, 3, S); c.fillRect(0, p - 1, S, 3);
    h.fillStyle = gray(25); h.fillRect(p - 2, 0, 5, S); h.fillRect(0, p - 2, S, 5);
    for (let q = 8; q < S; q += 32) for (const [x, y] of [[p + 7, q], [q, p + 7]]) {
      c.fillStyle = 'rgba(190,190,195,.8)'; c.beginPath(); c.arc(x, y, 2.5, 0, 7); c.fill();
      h.fillStyle = gray(240); h.beginPath(); h.arc(x, y, 2.5, 0, 7); h.fill();
    }
  }
  for (let i = 0; i < 80; i++) { const x = rd() * S, y = rd() * S, a = rd() * 6.28, l = 10 + rd() * 40; for (const [ctx, col] of [[c, 'rgba(200,200,205,.35)'], [h, 'rgba(60,60,60,.8)']]) { ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke(); } }
  return makeSet(C, Rg, H, 3);
}

// Asfalto: 12 m de ancho x 40 m de largo por tile; rayas viales gastadas, grietas, charcos en los surcos y zonas secas/pulidas.
export const ASPHALT_TILE_LEN = 40;
export function asphaltSet(marks = true) {
  const W = 512, Hh = 1707, ppm = W / 12, [C, c] = mk(W, Hh), [Rg, r] = mk(W, Hh), [H, h] = mk(W, Hh), rd = R(53);
  c.fillStyle = '#1c1c22'; c.fillRect(0, 0, W, Hh); r.fillStyle = gray(215); r.fillRect(0, 0, W, Hh); h.fillStyle = gray(128); h.fillRect(0, 0, W, Hh);
  speckle(c, W, Hh, 30000, rd, 30, 140, 0.22, 1.5); speckle(h, W, Hh, 30000, rd, 40, 220, 0.35, 1.5);
  for (let i = 0; i < 40; i++) { const g = rd() < 0.5 ? 255 : 150; blot(r, W, Hh, rd() * W, rd() * Hh, 40 + rd() * 120, `${g},${g},${g}`, 0.22); }
  for (let i = 0; i < 5; i++) { // parches de reparación
    const x = rd() * W * 0.8, y = rd() * Hh, w = 60 + rd() * 120, hh = 80 + rd() * 160;
    c.fillStyle = 'rgba(255,255,255,.04)'; c.fillRect(x, y, w, hh); r.fillStyle = 'rgba(245,245,245,.7)'; r.fillRect(x, y, w, hh);
    h.fillStyle = 'rgba(150,150,150,.5)'; h.fillRect(x, y, w, hh);
  }
  const lanes = [-4.5, -1.5, 1.5, 4.5], tracks = lanes.flatMap(x => [x - 0.75, x + 0.75]);
  for (const xm of tracks) { const x = (xm + 6) * ppm - 11; c.fillStyle = 'rgba(0,0,0,.22)'; c.fillRect(x, 0, 22, Hh); r.fillStyle = 'rgba(130,130,130,.55)'; r.fillRect(x, 0, 22, Hh); }
  for (let i = 0; i < 45; i++) { // grietas
    let x = rd() * W, y = rd() * Hh, a = rd() * 6.28;
    const pts = [[x, y]]; for (let s = 0; s < 20 + rd() * 40; s++) { a += (rd() - 0.5) * 1.1; x += Math.cos(a) * (5 + rd() * 9); y += Math.sin(a) * (5 + rd() * 9); pts.push([x, y]); }
    for (const [ctx, col, lw] of [[h, gray(15), 4], [c, 'rgba(4,4,6,.95)', 1.6]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.beginPath(); pts.forEach(([px, py], k) => k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)); ctx.stroke(); }
  }
  // líneas viales gastadas (en canvas aparte para poder desgastarlas)
  const [M, m] = mk(W, Hh), period = Hh / 4;
  for (const xm of (marks ? [-3, 0, 3] : [])) for (let k = 0; k < 4; k++) { m.fillStyle = 'rgba(228,230,240,.92)'; m.fillRect((xm + 6) * ppm - 3, 25 + k * period, 6, 4 * ppm); }
  m.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 2500; i++) { m.fillStyle = `rgba(0,0,0,${0.3 + rd() * 0.7})`; m.fillRect(rd() * W, rd() * Hh, 1 + rd() * 4, 1 + rd() * 8); }
  c.drawImage(M, 0, 0); h.globalAlpha = 0.15; h.drawImage(M, 0, 0); h.globalAlpha = 1;
  for (let i = 0; i < 16; i++) { // charcos en los surcos
    const x = (tracks[(rd() * tracks.length) | 0] + 6) * ppm, y = rd() * Hh, rx = 12 + rd() * 14, ry = 70 + rd() * 170;
    for (const [ctx, rgb] of [[r, '5,5,5'], [c, '6,8,14'], [h, '128,128,128']]) {
      ctx.save(); ctx.translate(x, y); ctx.scale(rx / ry, 1);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, ry); g.addColorStop(0, `rgba(${rgb},1)`); g.addColorStop(0.65, `rgba(${rgb},.9)`); g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, ry, 0, 7); ctx.fill(); ctx.restore();
    }
  }
  return makeSet(C, Rg, H, 2.2);
}

// Pintura metálica con micro-rayaduras
export function paintSet() {
  const S = 256, [C, c] = mk(S, S), [Rg, r] = mk(S, S), [H, h] = mk(S, S), rd = R(71);
  c.fillStyle = gray(236); c.fillRect(0, 0, S, S); r.fillStyle = gray(60); r.fillRect(0, 0, S, S); h.fillStyle = gray(128); h.fillRect(0, 0, S, S);
  for (let i = 0; i < 40; i++) blot(c, S, S, rd() * S, rd() * S, 20 + rd() * 50, '170,175,190', 0.2);
  speckle(r, S, S, 2000, rd, 30, 110, 0.4, 2);
  for (let i = 0; i < 260; i++) {
    const x = rd() * S, y = rd() * S, a = rd() * 6.28, l = 8 + rd() * 40, e = [x + Math.cos(a) * l, y + Math.sin(a) * l];
    for (const [ctx, col, lw] of [[r, `rgba(${(110 + rd() * 90) | 0},${(110 + rd() * 90) | 0},${(110 + rd() * 90) | 0},.7)`, 1], [h, 'rgba(50,50,50,.7)', 1], [c, 'rgba(255,255,255,.16)', 0.7]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(e[0], e[1]); ctx.stroke(); }
  }
  return makeSet(C, Rg, H, 1.5);
}

// Panel oscuro mate (fibra de carbono)
export function matteSet() {
  const S = 256, [C, c] = mk(S, S), [Rg, r] = mk(S, S), [H, h] = mk(S, S), rd = R(83), cell = 16;
  c.fillStyle = gray(210); c.fillRect(0, 0, S, S); r.fillStyle = gray(190); r.fillRect(0, 0, S, S);
  for (let i = 0; i < S / cell; i++) for (let j = 0; j < S / cell; j++) {
    const v = (i + j) % 2, x = i * cell, y = j * cell;
    h.fillStyle = gray(v ? 160 : 100); h.fillRect(x, y, cell, cell);
    for (let k = 0; k < 4; k++) { h.fillStyle = gray(v ? 200 : 130); if (v) h.fillRect(x, y + k * 4, cell, 2); else h.fillRect(x + k * 4, y, 2, cell); }
    c.fillStyle = v ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.18)'; c.fillRect(x, y, cell, cell);
  }
  speckle(r, S, S, 1500, rd, 150, 230, 0.4);
  return makeSet(C, Rg, H, 2.2);
}

// Metal cepillado con juntas y tornillos (turbinas y mecánica)
export function mechSet() {
  const S = 256, [C, c] = mk(S, S), [Rg, r] = mk(S, S), [H, h] = mk(S, S), rd = R(97);
  c.fillStyle = gray(205); c.fillRect(0, 0, S, S); r.fillStyle = gray(110); r.fillRect(0, 0, S, S); h.fillStyle = gray(128); h.fillRect(0, 0, S, S);
  for (let i = 0; i < 1500; i++) {
    const x = rd() * S, y = rd() * S, l = 40 + rd() * 160, v = rd() < 0.5 ? 255 : 0;
    c.fillStyle = `rgba(${v},${v},${v},.07)`; c.fillRect(x, y, l, 1);
    r.fillStyle = gray(70 + rd() * 80); r.globalAlpha = 0.5; r.fillRect(x, y, l, 1); r.globalAlpha = 1;
    h.fillStyle = gray(90 + rd() * 90); h.globalAlpha = 0.5; h.fillRect(x, y, l, 1); h.globalAlpha = 1;
  }
  for (const p of [0, 128]) {
    c.fillStyle = 'rgba(15,15,18,.85)'; c.fillRect(0, p - 1, S, 3); c.fillRect(p - 1, 0, 3, S);
    h.fillStyle = gray(20); h.fillRect(0, p - 2, S, 5); h.fillRect(p - 2, 0, 5, S);
    for (let q = 16; q < S; q += 32) for (const [x, y] of [[q, p + 8], [p + 8, q]]) {
      c.fillStyle = 'rgba(235,235,240,.9)'; c.beginPath(); c.arc(x, y, 3, 0, 7); c.fill();
      h.fillStyle = gray(250); h.beginPath(); h.arc(x, y, 3, 0, 7); h.fill();
    }
  }
  return makeSet(C, Rg, H, 3);
}
