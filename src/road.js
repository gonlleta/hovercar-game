import * as THREE from 'three';
export const ROAD_W = 12;
const LEN = 700, DASH_PERIOD = 10;

// Calzada estática (el auto está fijo en z=0); sólo las rayas se desplazan, con una instancia por raya.
export class Road {
  constructor(scene) {
    const mk = (w, d, color, y, x = 0, h = 0.02, mat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat || new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.4 }));
      m.position.set(x, y, -LEN / 2 + 60); scene.add(m); return m;
    };
    mk(ROAD_W, LEN, 0x15151f, 0);
    mk(300, LEN, 0x0b0a16, -0.06);
    for (const s of [-1, 1]) {
      mk(4, LEN, 0x2a2840, 0.1, s * 8, 0.2);
      mk(0.25, LEN, 0, 0.1, s * (ROAD_W / 2), 0.15, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.3, 1.5) }));
    }
    const lines = [-3, 0, 3], per = Math.ceil(LEN / DASH_PERIOD);
    this.dashes = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.15, 4), new THREE.MeshBasicMaterial({ color: 0xcfd8ff }), lines.length * per);
    const m = new THREE.Matrix4(), rot = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    let k = 0;
    for (const x of lines) for (let i = 0; i < per; i++)
      this.dashes.setMatrixAt(k++, m.compose(new THREE.Vector3(x, 0.03, 80 - i * DASH_PERIOD), rot, new THREE.Vector3(1, 1, 1)));
    this.dashes.frustumCulled = false;
    scene.add(this.dashes);
  }
  update(scroll) { this.dashes.position.z = scroll % DASH_PERIOD; }
}
