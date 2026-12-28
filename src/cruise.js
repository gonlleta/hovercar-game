// Modo Crucero / Piloto Automático (tecla P): el auto sigue el grafo de avenidas (el mismo que usa el tráfico) por su carril a ~55 km/h,
// dobla en las esquinas, frena detrás de otros autos y ante semáforos amarillos/rojos. Produce un "input virtual" para car.update().
const CRUISE_V = 55 / 3.6;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const dang = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

export class Cruise {
  constructor(traffic, signals) {
    this.traffic = traffic; this.signals = signals; this.on = false; this.edge = null; this.next = null; this.lane = 0; this.diff = 0;
    this.out = { throttle: false, brake: false, steer: 0, drift: false, turbo: false, throttleAmt: 1, brakeAmt: 1, locked: false, keys: new Set() };
  }
  // engancha el auto a la arista más cercana que apunte en su dirección; false si está fuera de las calles
  engage(car) {
    const fx = -Math.sin(car.theta), fz = -Math.cos(car.theta); let best = null, bd = 1e9;
    for (const e of this.traffic.edges) {
      if (e.dx * fx + e.dz * fz < 0.7) continue;
      const s = (car.x - e.ax) * e.dx + (car.z - e.az) * e.dz; if (s < -2 || s > e.len + 2) continue;
      const perp = (car.x - e.ax) * e.rx + (car.z - e.az) * e.rz;
      e.lanes.forEach((off, i) => { const d = Math.abs(perp - off); if (d < bd) { bd = d; best = { e, i }; } });
    }
    if (!best || bd > 7) return false;
    this.edge = best.e; this.lane = best.i; this.next = this.pick(best.e); this.on = true; return true;
  }
  disengage() { this.on = false; this.edge = null; this.out.throttle = this.out.brake = false; this.out.steer = 0; }
  pick(e) {   // prefiere seguir derecho (recorre la avenida); a veces dobla
    const n = e.next; if (!n.length) return null;
    const straight = n.find(o => o.dx * e.dx + o.dz * e.dz > 0.9);
    return straight && Math.random() < 0.7 ? straight : n[(Math.random() * n.length) | 0];
  }
  update(dt, car) {
    const o = this.out; let e = this.edge; if (!e) return o;
    let s = (car.x - e.ax) * e.dx + (car.z - e.az) * e.dz;
    if (s > e.len && this.next) {
      const perp = (car.x - this.next.ax) * this.next.rx + (car.z - this.next.az) * this.next.rz; let bi = 0, bd = 1e9;
      this.next.lanes.forEach((off, i) => { const d = Math.abs(perp - off); if (d < bd) { bd = d; bi = i; } });
      this.edge = e = this.next; this.lane = bi; this.next = this.pick(e); s = (car.x - e.ax) * e.dx + (car.z - e.az) * e.dz;
    } else if (s > e.len + 6 && !this.next) { this.disengage(); return o; }
    // punto adelantado sobre el carril
    const off = e.lanes[this.lane % e.lanes.length], LOOK = clamp(5 + Math.abs(car.v) * 0.55, 7, 14), tt = s + LOOK;
    let tx, tz;
    if (tt <= e.len || !this.next) { tx = e.ax + e.dx * tt + e.rx * off; tz = e.az + e.dz * tt + e.rz * off; }
    else { const n = this.next, o2 = n.lanes[this.lane % n.lanes.length], t2 = tt - e.len; tx = n.ax + n.dx * t2 + n.rx * o2; tz = n.az + n.dz * t2 + n.rz * o2; }
    const diff = dang(Math.atan2(-(tx - car.x), -(tz - car.z)), car.theta); this.diff = diff;
    o.steer = clamp(diff * 1.25, -1, 1);
    // velocidad objetivo: tranquila, más lenta en curvas, detrás de otros autos y ante semáforos
    let target = CRUISE_V * (Math.abs(diff) > 0.3 ? 0.55 : 1);
    const fx = -Math.sin(car.theta), fz = -Math.cos(car.theta);
    for (const c of this.traffic.cars) {
      const dx = c.x - car.x, dz = c.z - car.z, ahead = dx * fx + dz * fz, lat = Math.abs(dx * -fz + dz * fx);
      if (ahead > 1 && ahead < 26 && lat < 2.8) target = Math.min(target, Math.max(0, c.v) + CRUISE_V * clamp((ahead - 9) / 12, -1, 0));
    }
    const sg = this.signals?.get(e.bx, e.bz);
    if (sg) {
      const ax = e.dx !== 0 ? 'x' : 'z', st = this.signals.stateOf(sg, ax), stopD = e.len - s - (ax === 'x' ? sg.hwX : sg.hwZ) - 2 - 2.4;
      if (st > 0 && stopD > -1 && stopD < 40 && !(st === 1 && stopD < 8)) target = Math.min(target, CRUISE_V * clamp(stopD / 26, 0, 1));
    }
    target = Math.max(0, target);
    const v = car.v, err = target - v;
    o.throttle = err > 0.4 && target > 0.5; o.throttleAmt = clamp(err / 5, 0.12, 0.7);
    o.brake = v > 0.8 && err < -2.2; o.brakeAmt = clamp(-err / 14, 0.12, 0.6);
    return o;
  }
}
