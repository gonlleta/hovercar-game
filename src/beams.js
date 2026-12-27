import * as THREE from 'three';
import { FOG_DENSITY } from './atmosphere.js';

// Haces de luz volumétricos "baratos": conos abiertos con shader aditivo, sin raymarching.
// Opacidad = fade por ángulo (borde suave vía |N·V|) * fade axial (intenso en el origen, se apaga al final)
//          * atenuación por niebla exponencial * fade cercano a cámara. Color/instancia vía instanceColor.
export const beamGain = { value: Number(new URLSearchParams(location.search).get('beams') ?? 1) }; // ?beams=0 los apaga

const vertexShader = /* glsl */`
varying vec3 vN; varying vec3 vV; varying float vAx; varying vec3 vCol; varying float vDist; varying float vWy;
uniform vec3 uColor;
void main() {
  mat4 m = modelMatrix;
  #ifdef USE_INSTANCING
    m = modelMatrix * instanceMatrix;
  #endif
  vec4 wp = m * vec4( position, 1.0 );
  vec3 toCam = cameraPosition - wp.xyz;
  vWy = wp.y;
  vDist = length( toCam ); vV = toCam / max( vDist, 1e-4 );
  vN = normalize( mat3( m ) * normal );
  vAx = uv.y; // 1 en el vértice (origen de la luz), 0 en la base del cono
  #ifdef USE_INSTANCING_COLOR
    vCol = instanceColor * uColor;
  #else
    vCol = uColor;
  #endif
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const fragmentShader = /* glsl */`
varying vec3 vN; varying vec3 vV; varying float vAx; varying vec3 vCol; varying float vDist; varying float vWy;
uniform float uIntensity, uEdge, uAxis, uFog, uGain;
void main() {
  float edge = pow( abs( dot( normalize( vN ), normalize( vV ) ) ), uEdge );
  float axial = pow( clamp( vAx, 0.0, 1.0 ), uAxis );
  float fog = exp( -pow( uFog * vDist, 2.0 ) );
  float nearFade = smoothstep( 1.5, 9.0, vDist );
  float ground = smoothstep( 0.0, 1.6, vWy ); // se apaga al acercarse al asfalto: sin corte duro donde el cono lo atraviesa
  edge = smoothstep( 0.0, 0.7, edge ); // borde radial suave, sin aristas duras
  float a = edge * axial * fog * nearFade * ground * uIntensity * uGain;
  gl_FragColor = vec4( vCol, a ); // AdditiveBlending: dst += rgb * a
}`;

export const beamGeometry = new THREE.ConeGeometry(1, 1, 24, 1, true); // vértice arriba (+y), base abajo

export function beamMaterial({ color = [1, 1, 1], intensity = 0.3, edge = 3.6, axis = 2.2 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(...color) }, uIntensity: { value: intensity }, uEdge: { value: edge },
      uAxis: { value: axis }, uFog: { value: FOG_DENSITY }, uGain: beamGain,
    },
    vertexShader, fragmentShader, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

const _down = new THREE.Vector3(0, -1, 0), _dir = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();
// Matriz de un cono con el vértice en (ax,ay,az), apuntando en (dx,dy,dz), con largo y radio de base dados.
export function beamMatrix(ax, ay, az, dx, dy, dz, len, rad) {
  _dir.set(dx, dy, dz).normalize(); _q.setFromUnitVectors(_down, _dir);
  _p.set(ax, ay, az).addScaledVector(_dir, len / 2);
  return _m.compose(_p, _q, _s.set(rad, len, rad));
}
