// Corrección de color estilo cine cyberpunk (se ejecuta después de OutputPass, en espacio sRGB de pantalla).
export const GradingShader = {
  name: 'CyberpunkGrading',
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: [1280, 720] },
    uContrast: { value: 1.12 }, uSat: { value: 1.08 }, uShadowTint: { value: 1.0 }, uHighTint: { value: 1.0 },
    uVignette: { value: 0.38 }, uGrain: { value: 0.035 }, uCA: { value: 0.0012 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform vec2 uRes;
    uniform float uTime, uContrast, uSat, uShadowTint, uHighTint, uVignette, uGrain, uCA;
    varying vec2 vUv;
    float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
    void main() {
      vec2 d = vUv - 0.5;
      float r2 = dot( d * vec2( uRes.x / uRes.y, 1.0 ), d * vec2( uRes.x / uRes.y, 1.0 ) );
      // aberración cromática: nula en el centro, sólo se nota en los extremos
      vec2 off = d * uCA * smoothstep( 0.55, 0.85, r2 );
      vec3 col = vec3( texture2D( tDiffuse, vUv + off ).r, texture2D( tDiffuse, vUv ).g, texture2D( tDiffuse, vUv - off ).b );
      float l = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) );
      // contraste con curva en S suave alrededor del gris medio
      col = clamp( ( col - 0.5 ) * uContrast + 0.5, 0.0, 1.0 );
      // split toning: sombras hacia cian/azul, altas luces hacia ámbar
      float sh = 1.0 - smoothstep( 0.0, 0.5, l ), hi = smoothstep( 0.45, 1.0, l );
      col += vec3( -0.025, 0.012, 0.045 ) * sh * uShadowTint;
      col *= mix( vec3( 1.0 ), vec3( 1.10, 1.0, 0.84 ), hi * 0.6 * uHighTint );
      float g = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) );
      col = mix( vec3( g ), col, uSat );
      // viñeta sutil
      col *= 1.0 - uVignette * smoothstep( 0.18, 0.75, r2 );
      // grano fílmico mínimo (más visible en medios tonos)
      col += ( hash( vUv * uRes + fract( uTime ) * 91.7 ) - 0.5 ) * uGrain * ( 1.0 - 0.5 * abs( g - 0.5 ) * 2.0 );
      gl_FragColor = vec4( clamp( col, 0.0, 1.0 ), 1.0 );
    }`,
};
