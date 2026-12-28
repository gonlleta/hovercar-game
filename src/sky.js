import * as THREE from 'three';
import { FOG_COLOR } from './atmosphere.js';

// Cielo nocturno nublado/urbano: cúpula con ruido fbm (nubes bajas iluminadas por la ciudad), resplandor ámbar en el
// horizonte que se funde con la niebla. Sin estrellas. No usa niebla propia (el color del horizonte ya coincide con FOG_COLOR).
export function createSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uFog: { value: new THREE.Color(FOG_COLOR) }, uFlash: { value: 0 } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      uniform vec3 uFog; uniform float uFlash; varying vec3 vD;
      float h( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
      float n( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
        return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + vec2( 1, 1 ) ), f.x ), f.y ); }
      float fbm( vec2 p ) { float a = 0.5, s = 0.0; for ( int i = 0; i < 5; i++ ) { s += a * n( p ); p *= 2.03; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize( vD ); float y = max( d.y, 0.0 );
        vec2 uv = d.xz / ( y + 0.25 ) * 1.4;
        float c = smoothstep( 0.35, 0.8, fbm( uv ) );
        vec3 top = vec3( 0.012, 0.018, 0.03 ), glow = vec3( 0.20, 0.12, 0.06 );
        vec3 sky = mix( uFog, top, smoothstep( 0.0, 0.55, y ) );
        sky += glow * exp( -y * 5.0 ) * 0.7;
        sky = mix( sky, sky * 0.55 + glow * 0.5 * ( 1.0 - y ), c * smoothstep( 0.0, 0.25, y ) );
        sky += vec3( 0.55, 0.65, 0.95 ) * uFlash * ( 0.35 + c * 0.9 ) * smoothstep( 0.0, 0.3, y );   // relámpago: ilumina las nubes
        sky = mix( uFog, sky, smoothstep( -0.02, 0.1, d.y ) );
        gl_FragColor = vec4( sky, 1.0 );
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), mat);
  m.frustumCulled = false; m.renderOrder = -10;
  return m;
}
