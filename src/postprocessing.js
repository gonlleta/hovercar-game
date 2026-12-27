import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

// Calibración: threshold 1.5 sobre el buffer HDR => sólo brillan valores emisivos muy altos (>1.5: neón, ventanas, turbinas, luces);
// asfalto, edificios y reflejos tenues quedan por debajo y no se "queman". Ajustable con ?bloom=strength,radius,threshold
const [S, R, T] = (new URLSearchParams(location.search).get('bloom') || '0.6,0.35,1.5').split(',').map(Number);
export function createPost(renderer, scene, camera) {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), S, R, T);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  return { composer, bloom, resize() { composer.setSize(innerWidth, innerHeight); } };
}
