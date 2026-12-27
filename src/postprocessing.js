import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { GradingShader } from './grading.js';

// Cadena: RenderPass (HDR) -> UnrealBloomPass -> OutputPass (ACES Filmic + sRGB) -> ShaderPass de color grading.
// Bloom: strength 0.45, radius 0.4, threshold 0.9 (el auto y los faroles no se queman); ajustable con ?bloom=strength,radius,threshold
const [S, R, T] = (new URLSearchParams(location.search).get('bloom') || '0.45,0.4,0.9').split(',').map(Number);
export function createPost(renderer, scene, camera) {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), S, R, T);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradingShader);
  composer.addPass(grade);
  const resize = () => {
    composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
    const s = renderer.getDrawingBufferSize(new THREE.Vector2()); grade.uniforms.uRes.value = [s.x, s.y];
  };
  return { composer, bloom, grade, resize, baseBloom: { strength: S, radius: R } };
}
