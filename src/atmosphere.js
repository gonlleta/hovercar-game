import * as THREE from 'three';

export const FOG_COLOR = 0x141c26;      // gris azulado urbano
export const FOG_DENSITY = 0.0105;      // THREE.FogExp2

// Lluvia en diagonal (líneas con shader, animadas 100% en GPU) + salpicaduras en el asfalto (anillos instanciados).
export class Atmosphere {
  constructor(scene) {
    const N = 2600, pos = new Float32Array(N * 2 * 3), rain = new Float32Array(N * 2 * 4);
    for (let i = 0; i < N; i++) {
      const x = Math.random() * 2 - 1, seed = Math.random(), z = Math.random();
      for (let e = 0; e < 2; e++) rain.set([x, seed, z, e], (i * 2 + e) * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aRain', new THREE.BufferAttribute(rain, 4));
    this.u = {
      uTime: { value: 0 }, uCarSpeed: { value: 15 }, uCam: { value: new THREE.Vector3() }, uYaw: { value: 0 },
      uFall: { value: 16 }, uSlant: { value: -3.5 }, uH: { value: 22 }, uLen: { value: 0.9 },
      uFog: { value: FOG_DENSITY }, uColor: { value: new THREE.Color(0.5, 0.6, 0.75) }, uAlpha: { value: 0.2 },
    };
    this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        attribute vec4 aRain;
        uniform float uTime, uFall, uSlant, uH, uLen, uCarSpeed, uFog, uYaw;
        uniform vec3 uCam;
        varying float vA;
        void main() {
          float fall = mod( aRain.y * uH + uTime * uFall, uH );
          float t = fall / uFall;                                   // segundos desde que nació la gota
          vec3 p = vec3( aRain.x * 16.0 + uSlant * t, uH - fall, mix( -70.0, 4.0, aRain.z ) + uCarSpeed * t );
          vec3 vel = vec3( uSlant, -uFall, uCarSpeed );             // velocidad relativa al auto
          p -= normalize( vel ) * uLen * aRain.w;                   // la cola queda arriba/atrás: estela
          float cy = cos( uYaw ), sy = sin( uYaw );
          vec3 wp = vec3( uCam.x + p.x * cy + p.z * sy, p.y, uCam.z - p.x * sy + p.z * cy ); // la lluvia gira con la cámara
          float d = length( wp - cameraPosition );
          vA = ( 1.0 - aRain.w ) * exp( -pow( uFog * d, 2.0 ) ) * smoothstep( 1.0, 6.0, d ) * smoothstep( 0.0, 1.5, p.y );
          gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uColor; uniform float uAlpha; varying float vA;
        void main() { gl_FragColor = vec4( uColor, vA * uAlpha ); }`,
    }));
    this.rain.frustumCulled = false; scene.add(this.rain);

    const M = 140, seeds = new Float32Array(M).map(() => Math.random());
    const sg = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
    sg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    sg.instanceCount = M;
    this.su = { uTime: this.u.uTime, uSpeed: { value: 0 }, uFog: this.u.uFog, uCam: this.u.uCam, uYaw: this.u.uYaw, uRate: { value: 2.2 }, uDur: { value: 0.45 }, uAlpha: { value: 0.16 } };
    this.splash = new THREE.Mesh(sg, new THREE.ShaderMaterial({
      uniforms: this.su, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        attribute float aSeed;
        uniform float uTime, uSpeed, uRate, uDur, uYaw; uniform vec3 uCam;
        varying vec2 vUv; varying float vPh; varying float vDist;
        float hash( float n ) { return fract( sin( n * 127.1 ) * 43758.5453 ); }
        void main() {
          float c = uTime * uRate + aSeed * 50.0, cyc = floor( c ), ph = fract( c );
          float x = ( hash( cyc * 1.7 + aSeed * 91.0 ) - 0.5 ) * 30.0;
          float z0 = 4.0 - hash( cyc * 3.1 + aSeed * 17.0 ) * 52.0;
          float z = z0 + ph * uDur * uSpeed;                         // el asfalto avanza hacia la cámara
          vec2 off = position.xy * ( 0.3 + ph * 0.9 );
          float cy = cos( uYaw ), sy = sin( uYaw );
          vec2 lp = vec2( x + off.x, z + off.y );
          vec3 wp = vec3( uCam.x + lp.x * cy + lp.y * sy, 0.045, uCam.z - lp.x * sy + lp.y * cy );
          vUv = position.xy * 2.0; vPh = ph; vDist = length( wp - cameraPosition );
          gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
        }`,
      fragmentShader: /* glsl */`
        uniform float uAlpha, uFog; varying vec2 vUv; varying float vPh; varying float vDist;
        void main() {
          float d = length( vUv );
          float ring = smoothstep( 0.35, 0.8, d ) * ( 1.0 - smoothstep( 0.8, 1.0, d ) );
          float a = ring * ( 1.0 - vPh ) * uAlpha * exp( -pow( uFog * vDist, 2.0 ) );
          gl_FragColor = vec4( 0.6, 0.8, 1.0, a );
        }`,
    }));
    this.splash.rotation.x = 0; // el plano se orienta en el shader (xy -> xz)
    this.splash.frustumCulled = false; scene.add(this.splash);
  }
  update(time, camera, speedKmh, yaw = 0) {
    this.u.uTime.value = time;
    this.u.uCam.value.copy(camera.position); this.u.uYaw.value = yaw;
    this.u.uCarSpeed.value = Math.abs(speedKmh) / 3.6 * 0.25; // deriva artística de la lluvia hacia la cámara
    this.su.uSpeed.value = 0;
  }
}
