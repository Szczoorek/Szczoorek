/** Shader pieces shared by several materials. */
import * as THREE from 'three';

/** Uniforms every patched material reads. Updated once per frame. */
export const U = {
  uTime: { value: 0 },
  /** Chest of the player: things between it and the camera dissolve. */
  uFocus: { value: new THREE.Vector3() },
  uEye: { value: new THREE.Vector3() },
  /** 0 by day, 1 at night or underground: strength of lit windows and lamps. */
  uNight: { value: 0 },
  uReveal: { value: 1 },
  uSea: { value: 4 },
};

export const NOISE = /* glsl */`
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;
/** Dissolves fragments standing between the camera and the player. */
export const REVEAL = /* glsl */`
void reveal(vec3 wp){
  if (uReveal < 0.5) return;
  vec3 ab = uFocus - uEye; float L = length(ab); vec3 dir = ab / L;
  float along = dot(wp - uEye, dir);
  if (along > L - 0.9) return;
  float d = length(wp - uEye - dir * along);
  if (smoothstep(1.3, 2.7, d) < ign(gl_FragCoord.xy) * 0.9 + 0.05) discard;
}
`;
const PARS = 'uniform float uTime; uniform vec3 uFocus; uniform vec3 uEye; uniform float uNight; uniform float uReveal; uniform float uSea;\n';

/** Material for static props (BatchedMesh or Mesh with kit attributes): vertex colours, wind, glow, reveal. */
export function propMaterial(opts: { reveal?: boolean; fade?: { value: number } } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, opts.fade ? { uFade: opts.fade } : {});
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${PARS}attribute vec4 aux; varying vec3 vWp; varying float vGlow;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        mat4 toWorld = modelMatrix;
        #ifdef USE_BATCHING
          toWorld = modelMatrix * batchingMatrix;
        #endif
        #ifdef USE_INSTANCING
          toWorld = modelMatrix * instanceMatrix;
        #endif
        vec3 wp0 = (toWorld * vec4(transformed, 1.0)).xyz;
        if (aux.x > 0.0) {
          float ph = toWorld[3].x * 0.7 + toWorld[3].z * 0.9;
          vec3 w = vec3(sin(uTime * 1.3 + ph + wp0.y * 0.6), sin(uTime * 2.7 + ph * 2.0 + wp0.x) * 0.25, cos(uTime * 1.1 + ph + wp0.y * 0.5) * 0.7) * aux.x * 0.05;
          transformed += w * mat3(toWorld) / dot(toWorld[0], toWorld[0]);
          wp0 += w;
        }
        vWp = wp0; vGlow = aux.y;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}${opts.fade ? 'uniform float uFade;' : ''}varying vec3 vWp; varying float vGlow;\n${NOISE}${REVEAL}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${opts.reveal === false ? '' : 'reveal(vWp);'}\n${opts.fade ? 'if (uFade < ign(gl_FragCoord.xy) * 0.98 + 0.01) discard;' : ''}`)
      // Broad, soft brightness variation keeps large plain surfaces from looking flat.
      .replace('#include <color_fragment>', `#include <color_fragment>\n diffuseColor.rgb *= 0.92 + 0.16 * vnoise(vWp.xz * 1.7 + vWp.y * 2.3);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * vGlow * (vGlow > 1.5 ? 1.0 + uNight * 0.8 : 0.05 + uNight * 1.8);`);
  };
  m.customProgramCacheKey = () => `prop${opts.reveal === false ? 0 : 1}${opts.fade ? 1 : 0}`;
  return m;
}
