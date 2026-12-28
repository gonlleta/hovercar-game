import * as THREE from 'three';

// Garaje: 2 vehículos jugables (Hovercar Deportivo / Hover-Taxi Porteño Tuneado), color de carrocería y de neones/turbinas.
// La selección se guarda en localStorage ('hc_garage'). El taxi adapta hover_taxi.glb (negro + techo amarillo) con alerón y luz de suelo.
export const VEHICLES = [{ id: 'sport', name: 'Hovercar Deportivo' }, { id: 'taxi', name: 'Hover-Taxi Porteño Tuneado' }];
export const BODY = ['', '#c01830', '#1a6bff', '#12c47a', '#f0f0f4', '#8a3cff', '#14161a', '#ff7a1a'];   // '' = original
export const NEON = ['', '#ff7a10', '#30e8ff', '#ff3aa8', '#7dff6a', '#ffe14a', '#8a5cff'];
const KEY = 'hc_garage';

export function loadLook() {
  let l = {}; try { l = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* sin storage */ }
  return { vehicle: VEHICLES.some(v => v.id === l.vehicle) ? l.vehicle : 'sport', body: typeof l.body === 'string' ? l.body : '', neon: typeof l.neon === 'string' ? l.neon : '' };
}
export function saveLook(l) { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* sin storage */ } }

function tuneTaxi(car) {
  const m = car.model, yellow = car.mats.taxi_yellow, glowM = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.8, 0.2), toneMapped: false });
  car.under = glowM;
  const add = (g, mat, x, y, z) => { const o = new THREE.Mesh(g, mat); o.position.set(x, y, z); m.add(o); return o; };
  add(new THREE.BoxGeometry(2.0, 0.06, 0.5), yellow, 0, 1.12, 2.3);                    // alerón
  for (const s of [-1, 1]) { add(new THREE.BoxGeometry(0.07, 0.32, 0.12), yellow, s * 0.72, 0.95, 2.28); add(new THREE.BoxGeometry(0.05, 0.05, 3.6), glowM, s * 0.93, 0.14, 0); }   // soportes + luz de suelo
  add(new THREE.BoxGeometry(1.8, 0.05, 0.05), glowM, 0, 0.14, 1.85); add(new THREE.BoxGeometry(1.8, 0.05, 0.05), glowM, 0, 0.14, -1.85);
}

// Aplica vehículo + colores al auto del jugador (re-clona el GLB sólo si cambia de vehículo)
export function applyLook(car, models, look) {
  if (car.vehicleId !== look.vehicle) {
    const root = look.vehicle === 'taxi' ? models.hover_taxi : models.hovercar;
    if (root) { car.useModel(root); car.vehicleId = look.vehicle; car.under = null; if (look.vehicle === 'taxi') { tuneTaxi(car); car.setNozzle(0.5, 0.5, 2.62); } else car.setNozzle(0.52, 0.45, 2.25); }
  }
  const paint = car.mats?.paint_red || car.mats?.paint;
  if (paint) paint.color.copy(look.body ? new THREE.Color(look.body) : car.orig[paint.name].c);
  const neon = look.neon ? new THREE.Color(look.neon) : null;
  for (const n of ['emit_amber', 'emit_cyan']) {
    const mt = car.mats?.[n]; if (!mt || (n === 'emit_cyan' && car.vehicleId === 'taxi')) continue;
    mt.color.copy(neon || car.orig[n].c); mt.emissive.copy(neon || car.orig[n].e);
  }
  if (car.under) car.under.color.copy(neon ? neon.clone().multiplyScalar(2.6) : new THREE.Color(3, 1.8, 0.2));
}
