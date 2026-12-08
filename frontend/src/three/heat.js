import * as THREE from 'three';
import { HEAT_GLSL } from './tempField.js';

// Shared uniforms: uX = x of rear/mid/front sensors, uT = their temperatures, uHeat = overlay strength.
export const makeHeatUniforms = () => ({
  uHeat: { value: 0 },
  uX: { value: new THREE.Vector3(-2.5, 0, 2.8) },
  uT: { value: new THREE.Vector3(-18, -18, -18) },
});

// Tints a standard material by the interpolated temperature at each fragment's x position.
export function applyHeat(mat, u) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHeat = u.uHeat;
    shader.uniforms.uX = u.uX;
    shader.uniforms.uT = u.uT;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vWx;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWx = (modelMatrix * vec4(transformed, 1.0)).x;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vWx;\nuniform float uHeat;\nuniform vec3 uX;\nuniform vec3 uT;\n${HEAT_GLSL}`)
      .replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb = mix(diffuseColor.rgb, heatColor(fieldT(vWx)), uHeat * 0.62);');
  };
  mat.customProgramCacheKey = () => 'fg-heat';
  return mat;
}
