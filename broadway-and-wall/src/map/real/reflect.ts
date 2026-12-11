/**
 * WHAT IS REALLY THERE, MIRRORED (Ultra).
 *
 * Glass and water reflected one picture of the skyline, taken from a single
 * point (the reflection probe): right for the far city and the sky, wrong for
 * anything near. The harbour did not show the towers standing on its own
 * quay, a canal did not show its bridge, and a curtain wall did not show the
 * building across the street.
 *
 * Ultra keeps the last finished frame (frame.ts: its light values, and how
 * far away each pixel is). A mirror-like surface follows its reflected ray
 * across that picture and, where the ray meets something that was on screen,
 * shows that: the actual tower, lit as it was drawn, in the right place.
 * Where the ray leaves the screen or passes behind something, the probe's
 * picture stands as before, so nothing ever reflects a hole.
 *
 * The frame mirrored is the one before this one. Standing still that is the
 * same picture; on the move it is carried to where it would be now (the last
 * frame's projection, shifted by how far the eye has moved).
 *
 * Looks only: step counts and reaches set by eye on review shots; nothing
 * here is read by the engine.
 */
import * as THREE from "three";

export const MIRROR_U = {
  /** The last frame: rgb its light values, a how far down the view axis each pixel stands (1 at the focus). */
  bwHist: { value: null as THREE.Texture | null },
  /** The last frame's projection, taking points measured from THIS frame's eye. */
  bwHistProj: { value: new THREE.Matrix4() },
  /** 1 while the city is being drawn into the Ultra frame and a last frame exists. */
  bwHistOn: { value: 0 },
  /** Which frame of a resting view this is (0 on the move): shifts where each ray's steps fall, so the averaged frames fill in. */
  bwJit: { value: 0 },
};

export const MIRROR_PARS = `
uniform sampler2D bwHist;
uniform mat4 bwHistProj;
uniform float bwHistOn;
uniform float bwJit;
// P the surface and R its mirrored ray, in the eye-centred space; reach in
// metres. rgb the light found, a how much of the reflection it answers for.
vec4 bwMirror(vec3 P, vec3 R, float reach) {
  if (bwHistOn < 0.5) return vec4(0.0);
  float d0 = length(P);
  vec4 c0 = bwHistProj * vec4(P + R * (0.3 + 0.004 * d0), 1.0);
  vec4 c1 = bwHistProj * vec4(P + R * reach, 1.0);
  if (c0.w <= 1e-4) return vec4(0.0);
  // a ray coming back past the eye stops just short of it
  if (c1.w < 1e-4) c1 = mix(c0, c1, (c0.w - 1e-4) / (c0.w - c1.w));
  // straight across the screen: x, y and 1/w all run evenly along it
  vec3 s0 = vec3(c0.xy / c0.w * 0.5 + 0.5, 1.0 / c0.w), s1 = vec3(c1.xy / c1.w * 0.5 + 0.5, 1.0 / c1.w);
  // only the part of the ray that is on the screen is worth walking
  vec2 dv = s1.xy - s0.xy;
  vec2 tx = mix((step(0.0, dv) - s0.xy) / (abs(dv) + 1e-7) * sign(dv), vec2(1.0), step(abs(dv), vec2(1e-7)));
  float tEnd = clamp(min(tx.x, tx.y), 0.0, 1.0);
  if (s0.x < 0.0 || s0.x > 1.0 || s0.y < 0.0 || s0.y > 1.0 || tEnd <= 0.0) return vec4(0.0);
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * bwJit, vec2(0.06711056, 0.00583715))));
  const int N = 40;
  float tPrev = 0.0;
  bool front = false;
  for (int i = 0; i < N; i++) {
    // short steps first: what a surface mirrors is mostly what stands next to it
    float u = (float(i) + jit) / float(N);
    float t = tEnd * u * u;
    vec3 s = mix(s0, s1, t);
    float gap = 1.0 / s.z - textureLod(bwHist, s.xy, 0.0).a;
    if (gap < 0.0) { front = true; tPrev = t; continue; }
    if (front) {
      // it went in somewhere between the last step and this one: close in on where
      float lo = tPrev, hi = t;
      for (int j = 0; j < 5; j++) {
        float mid = 0.5 * (lo + hi);
        vec3 m = mix(s0, s1, mid);
        if (1.0 / m.z - textureLod(bwHist, m.xy, 0.0).a < 0.0) lo = mid; else hi = mid;
      }
      vec3 h = mix(s0, s1, hi), l = mix(s0, s1, lo);
      float wRay = 1.0 / h.z;
      // a surface the ray met, or an edge it slipped behind? Met: the picture
      // is just behind the ray there. Slipped: it is a long way in front.
      float thick = 0.012 * wRay + 2.0 * abs(wRay - 1.0 / l.z);
      if (wRay - textureLod(bwHist, h.xy, 0.0).a < thick) {
        vec2 e = min(h.xy, 1.0 - h.xy);
        float k = smoothstep(0.0, 0.06, min(e.x, e.y)) * (1.0 - smoothstep(0.8, 1.0, hi));
        return vec4(textureLod(bwHist, h.xy, 0.0).rgb, k);
      }
      front = false;
    }
    tPrev = t;
  }
  return vec4(0.0);
}
`;

// a stock lit material: the environment's light swapped for what the ray found
const mirrorFrag = (water: boolean) => `
#if defined( RE_IndirectSpecular )
if (bwHistOn > 0.5 && material.roughness < 0.4) {
  vec3 bwR = reflect(-geometryViewDir, geometryNormal);
  ${water ? "bwR.z = abs(bwR.z) + 0.01; bwR = normalize(bwR);" : ""}
  vec4 bwH = bwMirror(-vViewPosition, bwR, ${water ? "2600.0" : "700.0"});
  radiance = mix(radiance, bwH.rgb, bwH.a * (1.0 - smoothstep(0.2, 0.4, material.roughness)));
}
#endif
`;

/** Add the mirror to a material's shader as it is compiled (for one with a hook of its own). */
export function mirrorShader(sh: { uniforms: Record<string, THREE.IUniform>; fragmentShader: string }, water: boolean) {
  Object.assign(sh.uniforms, MIRROR_U);
  sh.fragmentShader = sh.fragmentShader
    .replace("#include <common>", "#include <common>\n" + MIRROR_PARS)
    .replace("#include <lights_fragment_maps>", "#include <lights_fragment_maps>\n" + mirrorFrag(water));
}

/** A stock lit material that mirrors what is on screen. water: a level surface, whose ripples never send the ray down through it. */
export function addMirror<T extends THREE.Material>(mat: T, water: boolean): T {
  const prev = mat.onBeforeCompile;
  const k0 = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => { prev.call(mat, sh, r); mirrorShader(sh, water); };
  mat.customProgramCacheKey = () => k0 + "+mirror" + (water ? "w" : "");
  return mat;
}
