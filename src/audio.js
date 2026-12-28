// Audio 100% procedural (Web Audio API, sin archivos externos): motor/turbina, lluvia, whoosh de tráfico, bocinas y radio sintetizada.
// Se inicializa en la primera interacción del usuario (política de autoplay). Volumen y radio se guardan en localStorage
// para conectarlos luego al menú de pausa: audio.volume (get/set), audio.station / audio.setStation(i), audio.mute.
const KEY = 'hovercar.audio';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const STATIONS = ['Lo-Fi · Lluvia en Corrientes', 'Lo-Fi · Madrugada en el Obelisco', 'Lo-Fi · Café Tortoni', 'Radio OFF'];

export class GameAudio {
  constructor() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* sin storage */ }
    this._volume = clamp(Number(saved.volume ?? 0.7), 0, 1);
    this.station = Number.isInteger(saved.radio) && saved.radio >= 0 && saved.radio < STATIONS.length ? saved.radio : 0;
    this._radioVol = clamp(Number(saved.radioVol ?? 0.8), 0, 1); this.paused = false;
    this.ctx = null; this.ready = false; this.onStation = null;   // onStation(nombre): aviso en el HUD
    this.thr = 0; this.turbo = 0; this.gear = 0; this.shiftT = 0; this.turboWas = false; this.rpm = 900; this.gearNow = 1; this.prev = new Map(); this.hornT = 0; this.stepN = 0;
    const arm = () => this.init();
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) addEventListener(ev, arm, { passive: true });
    this._arm = arm;
  }

  get volume() { return this._volume; }
  set volume(v) { this._volume = clamp(v, 0, 1); this.save(); if (this.master) this.master.gain.setTargetAtTime(this._volume, this.ctx.currentTime, 0.05); }
  get radioVolume() { return this._radioVol; }
  set radioVolume(v) { this._radioVol = clamp(v, 0, 1); this.save(); if (this.radioOut) this.radioOut.gain.setTargetAtTime(this._radioVol, this.ctx.currentTime, 0.05); }
  get stationName() { return STATIONS[this.station]; }
  get trackLabel() { return this.station === 3 ? 'RADIO OFF' : STATIONS[this.station].replace('Lo-Fi · ', 'LO-FI · '); }
  setWeather(k) { this.rainK = k ?? 1; }
  save() { try { localStorage.setItem(KEY, JSON.stringify({ volume: this._volume, radio: this.station, radioVol: this._radioVol })); } catch { /* sin storage */ } }

  init() {
    if (this.ready) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!this.ctx) this.ctx = new AC();
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      if (!this.master) this.build();
      this.ready = true;
      for (const ev of ['pointerdown', 'keydown', 'touchstart']) removeEventListener(ev, this._arm);
      this.setStation(this.station, false);
    } catch (e) { console.warn('[audio] no se pudo iniciar el AudioContext', e); }
  }

  build() {
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = this._volume;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(c.destination);
    // buffers de ruido: blanco y marrón (rugido grave)
    const mk = (brown) => {
      const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); let l = 0;
      for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; if (brown) { l = (l + 0.02 * w) / 1.02; d[i] = l * 3.5; } else d[i] = w; }
      return b;
    };
    this.white = mk(false); this.brown = mk(true);
    const loop = (buf, dest) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.connect(dest); s.start(); return s; };
    const gain = (v, dest = this.master) => { const g = c.createGain(); g.gain.value = v; g.connect(dest); return g; };
    const filt = (type, f, q = 0.7, dest) => { const x = c.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; if (dest) x.connect(dest); return x; };
    // --- motor deportivo V6 (RPM dinámico, 6 marchas automáticas) + silbido de turbo ---
    this.engGain = gain(0.0);
    this.engLP = filt('lowpass', 400, 1.2, this.engGain);
    this.o1 = c.createOscillator(); this.o1.type = 'sawtooth'; this.o2 = c.createOscillator(); this.o2.type = 'square';
    this.whine = c.createOscillator(); this.whine.type = 'sine';
    this.whineG = gain(0.0, this.master);
    const g1 = gain(0.5, this.engLP), g2 = gain(0.45, this.engLP);
    this.o1.connect(g1); this.o2.connect(g2); this.whine.connect(this.whineG);
    for (const o of [this.o1, this.o2, this.whine]) o.start();
    // escape a fondo con turbo: rugido grave (ruido marrón + sub)
    this.rumbleG = gain(0.0);
    loop(this.brown, filt('lowpass', 180, 0.8, this.rumbleG));
    this.sub = c.createOscillator(); this.sub.type = 'sawtooth'; this.sub.frequency.value = 38; this.sub.connect(filt('lowpass', 120, 0.7, this.rumbleG)); this.sub.start();
    // derrape: chirrido de neumáticos (ruido con banda estrecha)
    this.screechG = gain(0.0);
    loop(this.white, filt('bandpass', 1700, 7, this.screechG));
    // --- lluvia constante (ruido filtrado suave) ---
    this.rainG = gain(0.085);
    loop(this.white, filt('highpass', 400, 0.5, filt('lowpass', 3200, 0.5, this.rainG)));
    this.roofG = gain(0.0); loop(this.brown, filt('bandpass', 900, 0.7, this.roofG)); this.rainK = this.rainK ?? 1;
    const rain2 = gain(0.05); loop(this.brown, filt('bandpass', 400, 0.4, rain2)); // retumbar lejano de ciudad
    // --- radio: bus con filtro y delay ---
    this.radio = c.createGain(); this.radio.gain.value = 0.0;
    this.radioOut = gain(this._radioVol, this.master); const rl = filt('lowpass', 7000, 0.5, this.radioOut); this.radio.connect(rl);
    const dl = c.createDelay(1); dl.delayTime.value = 0.3; const fb = gain(0.28, dl); dl.connect(fb); this.radio.connect(dl); dl.connect(rl);
    this.keys = c.createGain(); this.keys.gain.value = 1; const kf = filt('lowpass', 2200, 0.5, this.radio); this.keys.connect(kf);
    const trem = c.createOscillator(), tg = c.createGain(); trem.frequency.value = 4.2; tg.gain.value = 0.25; trem.connect(tg); tg.connect(this.keys.gain); trem.start();
    const hiss = gain(0.012, this.master); loop(this.white, filt('highpass', 4500, 0.5, hiss));
    this.timer = setInterval(() => this.tick(), 30);
  }

  // ---- utilidades de síntesis ----
  osc(type, f, t, dur, vol, dest, { atk = 0.005, cut = 0, q = 0.7, detune = 0 } = {}) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = f; o.detune.value = detune;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let out = o;
    if (cut) { const x = c.createBiquadFilter(); x.type = 'lowpass'; x.frequency.value = cut; x.Q.value = q; o.connect(x); out = x; }
    out.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }
  noise(t, dur, vol, type, f, dest, q = 1) {
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain(), x = c.createBiquadFilter();
    s.buffer = this.white; x.type = type; x.frequency.value = f; x.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(x); x.connect(g); g.connect(dest); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  kick(t, v = 0.55, dest = this.radio) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.3);
  }
  snare(t, v = 0.22, f = 2200) { this.noise(t, 0.16, v, 'bandpass', f, this.radio, 0.8); this.osc('triangle', 190, t, 0.1, v * 0.6, this.radio); }
  hat(t, v = 0.06, dur = 0.04) { this.noise(t, dur, v, 'highpass', 7500, this.radio, 0.5); }

  // ---- radio: secuenciador con lookahead (corcheas/semicorcheas programadas con tiempo de audio) ----
  setStation(i, toast = true) {
    this.station = ((i % STATIONS.length) + STATIONS.length) % STATIONS.length; this.save();
    this.stepN = 0; this.nextT = 0;
    if (this.ready) this.radio.gain.setTargetAtTime(this.station === 3 ? 0 : 0.8, this.ctx.currentTime, 0.08);
    if (toast) this.onStation?.(this.stationName);
  }
  nextStation() { if (!this.ready) { this.init(); } this.setStation(this.station + 1); }
  tick() {
    const c = this.ctx;
    if (!c || c.state !== 'running' || this.station === 3) return;
    const bpm = [72, 64, 80][this.station], sp = 60 / bpm / 4;
    if (!this.nextT || this.nextT < c.currentTime - 0.5) this.nextT = c.currentTime + 0.06;
    while (this.nextT < c.currentTime + 0.2) {
      const s = this.stepN % 16, bar = Math.floor(this.stepN / 16);
      let t = this.nextT;
      if (s % 2) t += sp * 0.3;   // swing lo-fi
      this.lofiBar(s, bar, t, sp);
      this.stepN++; this.nextT += sp;
    }
  }
  // Rhodes: seno + 2º parcial rápido + campanita, a través del bus de teclas (trémolo suave + lowpass cálido)
  rhodes(f, t, dur, v) {
    this.osc('sine', f, t, dur, v, this.keys, { atk: 0.008 });
    this.osc('sine', f * 2, t, dur * 0.35, v * 0.35, this.keys, { atk: 0.004 });
    this.osc('sine', f * 7.1, t, 0.12, v * 0.05, this.keys, { atk: 0.002 });
    this.osc('triangle', f * 1.003, t, dur * 0.8, v * 0.25, this.keys, { atk: 0.01, cut: 1800 });
  }
  lofiBar(s, bar, t, sp) {
    const N = n => 440 * Math.pow(2, (n - 69) / 12);   // MIDI → Hz
    // progresiones por estación: [bajo, acorde[]]
    const P = [
      [[38, [53, 57, 60, 64, 67]], [43, [53, 57, 59, 64]], [36, [52, 55, 59, 62]], [45, [52, 55, 60, 64]]],            // Dm9 G13 Cmaj9 Am9
      [[41, [57, 60, 64, 67]], [40, [55, 59, 62, 66]], [38, [53, 57, 60, 64]], [34, [57, 62, 65, 69]]],                // Fmaj9 Em7 Dm9 Bbmaj7
      [[36, [55, 59, 64, 67]], [33, [55, 61, 64, 67]], [38, [53, 57, 60, 64]], [43, [53, 55, 59, 65]]],                // Cmaj7 A7 Dm7 G7
    ][this.station][bar % 4];
    const [bass, ch] = P, st = this.station;
    if (s === 0 || (s === 10 && st !== 1)) this.kick(t, 0.28);
    if (s === 4 || s === 12) { this.noise(t, 0.12, 0.05, 'bandpass', 1800, this.radio, 0.6); }   // escobilla suave
    if (s % 2 === 0) this.hat(t, 0.012 + (s % 4 === 2 ? 0.01 : 0), 0.025);
    if (Math.random() < 0.5) this.noise(t, 0.01, 0.018, 'highpass', 3500, this.radio);          // crujido de vinilo
    if (s === 0 || s === (st === 2 ? 6 : 10)) ch.forEach((n, k) => this.rhodes(N(n), t + k * 0.022, sp * (s ? 6 : 10), 0.05));
    if (s === 0 || s === 7 || s === 11) this.osc('sine', N(bass), t, sp * 4, 0.2, this.radio, { cut: 350, atk: 0.01 });
    if (s % 4 === 2 && Math.random() < 0.35) this.rhodes(N(ch[(Math.random() * ch.length) | 0] + 12), t, sp * 3, 0.03);   // nota suelta de melodía
  }

  // ---- por frame: motor, whoosh y bocinas ----
  update(dt, car, traffic, input) {
    if (!this.ready || this.ctx.state !== 'running') return;
    if (this.paused) { const tp = this.ctx.currentTime; for (const g of [this.engGain, this.whineG, this.rumbleG, this.screechG]) g.gain.setTargetAtTime(0, tp, 0.05); return; }
    const c = this.ctx, now = c.currentTime, kmh = Math.abs(car.v) * 3.6, f = clamp(kmh / 260, 0, 1);
    this.thr += ((input.throttle ? 1 : 0) - this.thr) * Math.min(1, 5 * dt);
    this.turbo += ((car.turbo ? 1 : 0) - this.turbo) * Math.min(1, 6 * dt);
    // caja automática de 6 marchas por km/h: el régimen sube dentro de cada marcha y cae al subir de cambio
    const GEARS = [55, 95, 140, 190, 240, 300];
    let gear = GEARS.findIndex(m => kmh < m); if (gear < 0) gear = 5;
    if (gear !== this.gear) { if (gear > this.gear) this.shiftT = now + 0.10; this.gear = gear; }
    const frac = Math.min(1, kmh / GEARS[gear]), rpm = Math.max(900, 1000 + 6200 * frac * (0.82 + 0.18 * this.thr)), shifting = now < this.shiftT;
    const set = (p, v, tc = 0.06) => p.setTargetAtTime(v, now, tc);
    const hz = rpm / 60 * 3;                                  // V6: 3 explosiones por vuelta
    set(this.o1.frequency, hz, 0.03); set(this.o2.frequency, hz * 0.5, 0.03);
    set(this.whine.frequency, 2400 + 3200 * this.turbo + 900 * frac);
    set(this.engLP.frequency, 500 + rpm * 0.5 + 900 * this.thr, 0.05);
    const on = this.engineOn === false ? 0 : 1;
    set(this.engGain.gain, on * (shifting ? 0.01 : 0.03 + 0.035 * this.thr + 0.025 * frac + 0.04 * this.turbo), 0.08);
    set(this.whineG.gain, on * (0.001 * this.thr + 0.02 * this.turbo));
    set(this.rumbleG.gain, this.turbo * 0.3); set(this.sub.frequency, 34 + rpm / 220);
    if (this.turboWas && !car.turbo) this.noise(now + 0.01, 0.45, 0.18, 'bandpass', 2600, this.master, 1.6);   // blow-off al soltar el turbo
    if (!this.turboWas && car.turbo) this.noise(now, 0.25, 0.1, 'lowpass', 700, this.master, 0.8);             // golpe de escape al activar
    this.turboWas = car.turbo;
    this.rpm = rpm; this.gearNow = gear + 1;
    set(this.screechG.gain, car.drifting && Math.abs(car.slip) > 0.12 ? 0.05 + 0.1 * Math.min(1, Math.abs(car.slip) / 0.6) : 0, 0.05);
    const rk = this.rainK ?? 1; set(this.rainG.gain, (0.07 + 0.015 * f) * rk); set(this.roofG.gain, 0.05 * rk);
    if (Math.random() < dt * 14 * rk) this.noise(now, 0.012, 0.03, 'bandpass', 2500 + Math.random() * 2000, this.master, 2);   // gotas sueltas
    // tráfico cercano: whoosh al cruzarse a alta velocidad relativa, bocina de taxis/colectivos que se acercan por delante
    const fx = -Math.sin(car.theta), fz = -Math.cos(car.theta), pvx = fx * car.v, pvz = fz * car.v;
    this.hornT -= dt;
    for (const v of traffic.cars) {
      const dx = v.x - car.x, dz = v.z - car.z, d = Math.hypot(dx, dz), p = this.prev.get(v);
      this.prev.set(v, d);
      if (p === undefined) continue;
      const cvx = -Math.sin(v.th) * v.v, cvz = -Math.cos(v.th) * v.v, rel = Math.hypot(pvx - cvx, pvz - cvz);
      if (p < 9 && d > p && rel > 12 && !(v.wh > now)) {   // mínimo de distancia superado: pasó junto al auto
        v.wh = now + 1; this.whoosh(clamp(rel / 45, 0.25, 1) * clamp(1.2 - p / 9, 0.3, 1), dx * -fz + dz * fx);
      }
      const big = v.ty.def.model === 'taxi_ba' || v.ty.def.model === 'colectivo_ba';
      if (big && this.hornT <= 0 && d < 11 && car.v > 6 && (dx * fx + dz * fz) / (d || 1) > 0.6) { this.horn(v.ty.def.model === 'colectivo_ba'); this.hornT = 3; }
    }
  }
  whoosh(v, side) {
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), x = c.createBiquadFilter(), g = c.createGain(), pan = c.createStereoPanner();
    s.buffer = this.white; x.type = 'bandpass'; x.Q.value = 1.4;
    x.frequency.setValueAtTime(500, t); x.frequency.exponentialRampToValueAtTime(2600, t + 0.28); x.frequency.exponentialRampToValueAtTime(700, t + 0.7);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.35 * v, t + 0.22); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
    pan.pan.value = clamp(side * 0.2, -0.8, 0.8);
    s.connect(x); x.connect(g); g.connect(pan); pan.connect(this.master); s.start(t, Math.random()); s.stop(t + 0.8);
  }
  // trueno lejano: retumbo grave con varias ráfagas decrecientes (strength 0..1)
  thunder(strength = 1) {
    if (!this.ready || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime + 0.02, v = 0.3 * strength;
    this.noise(t, 3.6, v, 'lowpass', 170, this.master, 0.7); this.noise(t + 0.15, 2.2, v * 0.6, 'lowpass', 420, this.master, 0.6);
    for (const [dt, k] of [[0.7, 0.7], [1.5, 0.5], [2.3, 0.35]]) this.noise(t + dt, 1.6, v * k, 'lowpass', 140, this.master, 0.7);
    this.osc('sine', 44, t, 3, v * 0.5, this.master, { atk: 0.25 });
  }
  // choque: golpe metálico grave + arrastre de chapa + (opcional) crujido de vidrio astillado. strength 0..1.2
  crash(strength = 1, glass = false) {
    if (!this.ready || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime + 0.005, v = Math.min(1, strength);
    this.osc('sine', 85, t, 0.35, 0.55 * v, this.master, { atk: 0.002 }); this.osc('sine', 48, t, 0.5, 0.6 * v, this.master, { atk: 0.003 });
    this.noise(t, 0.28, 0.5 * v, 'lowpass', 520, this.master, 0.7);
    this.osc('triangle', 310 + Math.random() * 40, t, 0.35, 0.12 * v, this.master, { atk: 0.001 }); this.osc('square', 473, t, 0.2, 0.05 * v, this.master, { atk: 0.001, cut: 2400 });
    this.noise(t + 0.03, 0.35 + 0.5 * v, 0.28 * v, 'bandpass', 2600, this.master, 1.4);      // rayón / arrastre de chapa
    if (glass) for (let i = 0; i < 6; i++) this.noise(t + 0.02 + i * 0.045, 0.09, 0.22 * v, 'highpass', 5200 + Math.random() * 2500, this.master, 0.8);   // vidrio
  }
  wiperSwish(state) {
    if (!this._ok() || !state) return; const t = this.ctx.currentTime + 0.01;
    this.noise(t, 0.5, 0.05, 'bandpass', 1500, this.master, 0.5); this.osc('sine', 90, t + 0.5, 0.08, 0.05, this.master, { atk: 0.003 });
  }
  horn(big) {
    const t = this.ctx.currentTime, f = big ? [233, 294] : [370, 466], len = big ? 0.5 : 0.28;
    for (const hz of f) for (const [a, b] of [[0, len], [len + 0.12, len * 0.8]]) this.osc('square', hz, t + a, b, 0.07, this.master, { cut: 1800, atk: 0.01 });
  }

  // ---- taller: sonidos procedurales de reparación ----
  _ok() { return this.ready && this.ctx.state === 'running'; }
  wrench() {   // pistola neumática: ráfaga de 'tac-tac-tac' con silbido de aire
    if (!this._ok()) return; const t = this.ctx.currentTime + 0.02;
    for (let i = 0; i < 6; i++) { const a = t + i * 0.055; this.osc('square', 170 + Math.random() * 25, a, 0.05, 0.07, this.master, { cut: 1400, atk: 0.002 }); this.noise(a, 0.045, 0.16, 'bandpass', 2200, this.master, 1.2); }
    this.noise(t + 0.34, 0.25, 0.07, 'highpass', 4200, this.master, 0.7);
  }
  weld() {     // crepitar de soldadura
    if (!this._ok()) return; const t = this.ctx.currentTime + 0.02;
    for (let i = 0; i < 14; i++) this.noise(t + Math.random() * 0.45, 0.02 + Math.random() * 0.03, 0.12 + Math.random() * 0.1, 'highpass', 3000 + Math.random() * 3000, this.master, 0.8);
    this.osc('sawtooth', 100, t, 0.45, 0.025, this.master, { cut: 900, atk: 0.02 });
  }
  clank() {    // ajuste metálico
    if (!this._ok()) return; const t = this.ctx.currentTime + 0.02, f = 520 + Math.random() * 380;
    this.osc('triangle', f, t, 0.35, 0.1, this.master, { atk: 0.001 }); this.osc('sine', f * 2.76, t, 0.2, 0.05, this.master, { atk: 0.001 }); this.noise(t, 0.04, 0.2, 'bandpass', 3000, this.master, 2);
  }
  chime() {    // confirmación limpia al 100%
    if (!this._ok()) return; const t = this.ctx.currentTime + 0.02;
    [[659, 0], [880, 0.14], [1319, 0.3]].forEach(([f, d]) => { this.osc('sine', f, t + d, 0.9, 0.12, this.master, { atk: 0.01 }); this.osc('sine', f * 2, t + d, 0.5, 0.03, this.master, { atk: 0.01 }); });
  }
}
