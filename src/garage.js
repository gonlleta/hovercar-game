import * as THREE from 'three';

// Garaje: 2 autos reales jugables (Cupé Deportivo / Taxi Porteño Tuneado), color de carrocería y de neones (luz de suelo + cálipers).
// La selección se guarda en localStorage ('hc_garage'). El taxi usa taxi_ba.glb (negro + techo amarillo) con alerón y luz de suelo.
export const VEHICLES = [{ id: 'sport', name: 'Cupé Deportivo' }, { id: 'taxi', name: 'Taxi Porteño Tuneado' }];
export const BODY = ['', '#c01830', '#1a6bff', '#12c47a', '#f0f0f4', '#8a3cff', '#14161a', '#ff7a1a'];   // '' = original
export const NEON = ['', '#ff7a10', '#30e8ff', '#ff3aa8', '#7dff6a', '#ffe14a', '#8a5cff'];
const KEY = 'hc_garage';

export function loadLook() {
  let l = {}; try { l = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* sin storage */ }
  return { vehicle: VEHICLES.some(v => v.id === l.vehicle) ? l.vehicle : 'sport', body: typeof l.body === 'string' ? l.body : '', neon: typeof l.neon === 'string' ? l.neon : '' };
}
export function saveLook(l) { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* sin storage */ } }

// Tuning: luz de suelo (neón bajo los faldones, sobre el asfalto) en ambos autos y alerón amarillo en el taxi
function tune(car, taxi) {
  const parent = car.body, glowM = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1, 0.1), toneMapped: false });
  car.under = glowM;
  const add = (g, mat, x, y, z) => { const o = new THREE.Mesh(g, mat); o.position.set(x, y - 0.45, z); parent.add(o); return o; };
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.04, 0.03, 2.6), glowM, s * 0.9, 0.1, 0);
  add(new THREE.BoxGeometry(1.2, 0.03, 0.04), glowM, 0, 0.1, 2.0); add(new THREE.BoxGeometry(1.2, 0.03, 0.04), glowM, 0, 0.1, -2.0);
  if (taxi) {   // alerón amarillo sobre el baúl
    const y = car.mats.taxi_yellow ?? car.mats.paint;
    add(new THREE.BoxGeometry(1.5, 0.04, 0.3), y, 0, 1.02, 1.95).rotation.x = 0.1;
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.04, 0.16, 0.2), y, s * 0.5, 0.94, 1.95);
  }
}

// Aplica vehículo + colores al auto del jugador (re-clona el GLB sólo si cambia de vehículo)
export function applyLook(car, models, look) {
  if (car.vehicleId !== look.vehicle) {
    const root = look.vehicle === 'taxi' ? models.taxi_ba : models.player_car;
    if (root) { car.useModel(root); car.vehicleId = look.vehicle; car.under = null; tune(car, look.vehicle === 'taxi'); }
  }
  const paint = car.mats?.paint_red || car.mats?.paint;
  if (paint) paint.color.copy(look.body ? new THREE.Color(look.body) : car.orig[paint.name].c);
  const neon = look.neon ? new THREE.Color(look.neon) : null;
  const cal = car.mats?.caliper; if (cal) cal.color.copy(neon || car.orig.caliper.c);
  if (car.under) car.under.color.copy(neon ? neon.clone().multiplyScalar(1.8) : look.vehicle === 'taxi' ? new THREE.Color(1.6, 1, 0.1) : new THREE.Color(0.2, 1.4, 1.6));
}
