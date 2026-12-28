import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { N8AOPass } from 'n8ao';
import { GradingShader } from './grading.js';

// Cadena: N8AOPass (render HDR + AO) -> UnrealBloomPass -> OutputPass (ACES Filmic + sRGB) -> ShaderPass de color grading.
// Bloom: strength 0.28, radius 0.3, threshold 1.0 (sólo faros LED, frenos y semáforos superan el umbral); ajustable con ?bloom=strength,radius,threshold
const [S, R, T] = (new URLSearchParams(location.search).get('bloom') || '0.28,0.3,1.0').split(',').map(Number);
export function createPost(renderer, scene, camera) {
  const composer = new EffectComposer(renderer);
  // Oclusión ambiental N8AO (SSAO de alta calidad): radio corto para esquinas, ruedas y bajos de edificios; half-res para rendimiento
  const ao = new N8AOPass(scene, camera, innerWidth, innerHeight);
  Object.assign(ao.configuration, { aoRadius: 2.2, distanceFalloff: 1.0, intensity: 2.4, color: new THREE.Color(0, 0, 0), halfRes: true, aoSamples: 10, denoiseSamples: 6, denoiseRadius: 10, transparencyAware: true, gammaCorrection: false });   // gammaCorrection off: el OutputPass posterior hace ACES + sRGB
  ao.setQualityMode('Medium');
  composer.addPass(ao);   // N8AO renderiza la escena (reemplaza al RenderPass) y aplica el AO
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), S, R, T);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradingShader);
  composer.addPass(grade);
  const resize = () => {
    composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
    const s = renderer.getDrawingBufferSize(new THREE.Vector2()); grade.uniforms.uRes.value = [s.x, s.y];
  };
  return { composer, bloom, grade, ao, resize, baseBloom: { strength: S, radius: R } };
}
