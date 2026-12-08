// The people on the street: their figure, their clothes and their walk.
// Split out of RealCity.ts; looks only.
import * as THREE from "three";

/**
 * PEOPLE WHO LOOK LIKE PEOPLE. The walkers were a stack of boxes in one
 * skin tone, one hair colour and the same grey trousers on everybody, with
 * only the coat changing. Now a figure has a human taper (shoulders wider
 * than the waist, limbs narrowing to the wrist and ankle, hands, a neck, a
 * head a little longer than it is wide) and each person is dressed apart:
 * their own skin tone, hair (short or long, black to blond to grey),
 * trousers (denim, black, khaki, grey, or bare legs under a skirt) and
 * shoes, some with a bag over the shoulder. The parts are tagged (aPart)
 * and the shader dresses each one from the person's own number (aLook, or
 * where they stand for someone standing still); the coat is still the
 * instance colour. Proportions are an adult's at ~1.72 m before PERSON_S.
 */
// the parts, as the shader reads them
const PP = { COAT: 0, SKIN: 1, HAIR: 2, LEGL: 3, LEGR: 4, SHOEL: 5, SHOER: 6, ARML: 7, ARMR: 8, HANDL: 9, HANDR: 10, LONGHAIR: 11, BAG: 12, HIPS: 13 } as const;
export function person(): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, number][] = [];
  const at = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z);
  // a limb: a tapered cylinder from z0 up to z1 (radii at the bottom and top), stood upright
  const limb = (rb: number, rt: number, z0: number, z1: number, x: number, y: number, seg = 6) =>
    at(new THREE.CylinderGeometry(rt, rb, z1 - z0, seg).rotateX(Math.PI / 2), x, y, (z0 + z1) / 2);
  for (const [sd, leg, shoe] of [[-1, PP.LEGL, PP.SHOEL], [1, PP.LEGR, PP.SHOER]] as const) {
    parts.push([limb(0.05, 0.078, 0.07, 0.86, 0, sd * 0.09), leg]);
    parts.push([at(new THREE.BoxGeometry(0.25, 0.1, 0.08), 0.045, sd * 0.09, 0.04), shoe]);
  }
  parts.push([at(new THREE.BoxGeometry(0.2, 0.33, 0.16), 0, 0, 0.88), PP.HIPS]);
  // the torso: wider at the shoulders, flattened front to back
  parts.push([at(new THREE.CylinderGeometry(0.205, 0.165, 0.56, 8).rotateX(Math.PI / 2).scale(0.6, 1, 1), 0, 0, 1.2), PP.COAT]);
  parts.push([at(new THREE.SphereGeometry(0.205, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(0.6, 1, 0.35), 0, 0, 1.48), PP.COAT]);
  for (const [sd, arm, hand] of [[-1, PP.ARML, PP.HANDL], [1, PP.ARMR, PP.HANDR]] as const) {
    parts.push([limb(0.04, 0.055, 0.9, 1.47, 0, sd * 0.235), arm]);
    parts.push([at(new THREE.SphereGeometry(0.045, 6, 4).scale(1, 0.8, 1.3), 0, sd * 0.235, 0.86), hand]);
  }
  parts.push([limb(0.05, 0.045, 1.46, 1.56, 0, 0), PP.SKIN]);
  parts.push([at(new THREE.SphereGeometry(0.1, 10, 8).scale(1.05, 0.9, 1.15), 0.005, 0, 1.66), PP.SKIN]);
  parts.push([at(new THREE.SphereGeometry(0.108, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1.08, 0.95, 1.1), -0.01, 0, 1.675), PP.HAIR]);
  // long hair down the back to the shoulders (folded away on those who wear it short)
  parts.push([at(new THREE.BoxGeometry(0.1, 0.2, 0.26), -0.075, 0, 1.44), PP.LONGHAIR]);
  // a bag on the right shoulder (folded away on most)
  parts.push([at(new THREE.BoxGeometry(0.28, 0.08, 0.22), 0.02, 0.29, 0.92), PP.BAG]);
  const pos: number[] = [], nrm: number[] = [], col: number[] = [], part: number[] = [];
  for (const [g0, k] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    const P = g.getAttribute("position").array as Float32Array, N = g.getAttribute("normal").array as Float32Array;
    for (let i = 0; i < P.length; i += 3) { pos.push(P[i], P[i + 1], P[i + 2]); nrm.push(N[i], N[i + 1], N[i + 2]); col.push(1, 1, 1); part.push(k); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("aPart", new THREE.Float32BufferAttribute(part, 1));
  return g;
}
/** A person's own number (0-1), from the draw that already decides when they are out: stable for as long as they are. */
export function lookOf(m: { draw?: number }): number { const d = m.draw ?? 0.5; return (d * 9301 + 0.137) % 1; }
/** The walkers' clock (seconds), shared by every person material: the gait reads it. */
export const PERSON_GAIT = { value: 0 };
/**
 * The material that dresses a person (see person()). `walking`: the legs
 * swing from the hip and the arms from the shoulder, opposite, about two
 * steps a second, each person on their own phase.
 */
export function personMat(walking: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGait = PERSON_GAIT;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
uniform float uGait;
attribute float aPart;
attribute float aLook;
${walking ? "attribute vec2 aGait;" : ""}
varying float vPart;
varying float vLook;
float pHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
vPart = aPart;
#ifdef USE_INSTANCING
  // a walker carries their own number; someone standing still is known by where they stand
  vLook = aLook > 0.0 ? aLook : pHash(instanceMatrix[3].xy * 3.7 + 0.5);
#else
  vLook = 0.5;
#endif
float lk2 = fract(vLook * 7.13), lk3 = fract(vLook * 13.7);
// long hair on about four in ten, a bag on about a quarter: the rest fold theirs away
if ((abs(aPart - 11.0) < 0.5 && lk2 > 0.4) || (abs(aPart - 12.0) < 0.5 && lk3 > 0.26)) transformed = vec3(0.0, 0.0, 1.2);
${walking ? `#ifdef USE_INSTANCING
{
  // THE WALK CYCLE. aGait.x is how far through their stride this person is
  // (radians, from the ground they have actually covered, so a foot planted
  // stays planted); aGait.y is 1 walking, 0 standing. Each leg turns at the
  // hip about ±22°, the knee folds the shin back while that leg swings
  // through, the arms swing from the shoulder against the legs, and the
  // whole figure rises over the planted foot and dips as the stride opens.
  float ph = aGait.x, amp = aGait.y;
  float sL = sin(ph);
  bool legL = abs(aPart - 3.0) < 0.5 || abs(aPart - 5.0) < 0.5, legR = abs(aPart - 4.0) < 0.5 || abs(aPart - 6.0) < 0.5;
  bool armL = abs(aPart - 7.0) < 0.5 || abs(aPart - 9.0) < 0.5, armR = abs(aPart - 8.0) < 0.5 || abs(aPart - 10.0) < 0.5;
  if (legL || legR) {
    // each leg on its own half of the cycle (the right is the left, half a stride on)
    float pl = legL ? ph : ph + 3.14159265;
    float th = (0.31 * sin(pl) + 0.03) * amp;                 // hip: ~18° forward, ~16° back
    // the knee folds hardest just after the toes leave the ground, while the
    // leg is still behind and starting forward, and is straight again by the
    // time the heel comes down
    float swing = max(0.0, cos(pl + 0.6));
    float kn = (0.8 * swing * swing + 0.06) * amp;
    vec3 q = transformed;
    if (q.z < 0.47) {
      // the shin about the knee, back and up
      vec2 r = vec2(q.x, q.z - 0.47);
      q.x = r.x * cos(kn) + r.y * sin(kn);
      q.z = 0.47 - r.x * sin(kn) + r.y * cos(kn);
    }
    vec2 r = vec2(q.x, q.z - 0.9);
    q.x = r.x * cos(th) - r.y * sin(th);
    q.z = 0.9 + r.x * sin(th) + r.y * cos(th);
    transformed = q;
  }
  if (armL || armR) {
    float sd = armL ? -1.0 : 1.0;                             // against the leg on the same side
    float th = 0.36 * sd * sL * amp;
    vec2 r = vec2(transformed.x, transformed.z - 1.45);
    transformed.x = r.x * cos(th) - r.y * sin(th);
    transformed.z = 1.45 + r.x * sin(th) + r.y * cos(th);
  }
  // the rise and fall, twice a stride, and a little weight shift side to side
  transformed.z += 0.022 * cos(2.0 * ph) * amp;
  transformed.y += 0.012 * sL * amp;
}
#endif` : ""}`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
varying float vPart;
varying float vLook;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
{
  float pt = floor(vPart + 0.5);
  float a = vLook, b = fract(vLook * 7.13), c = fract(vLook * 31.7), d = fract(vLook * 57.3);
  // skin: the range a city's crowd has, darkest to fairest
  vec3 skin = a < 0.16 ? vec3(0.27, 0.17, 0.12) : a < 0.32 ? vec3(0.42, 0.28, 0.19) : a < 0.5 ? vec3(0.6, 0.43, 0.32) : a < 0.72 ? vec3(0.76, 0.58, 0.46) : a < 0.9 ? vec3(0.86, 0.68, 0.56) : vec3(0.92, 0.76, 0.66);
  // hair: black and dark brown most, then brown, blond, red, and grey
  vec3 hair = c < 0.38 ? vec3(0.04, 0.035, 0.03) : c < 0.64 ? vec3(0.15, 0.09, 0.05) : c < 0.8 ? vec3(0.32, 0.2, 0.11) : c < 0.89 ? vec3(0.72, 0.58, 0.34) : c < 0.93 ? vec3(0.5, 0.2, 0.08) : vec3(0.62, 0.6, 0.58);
  // below the waist: denim, black, khaki, grey, navy, or bare legs under a skirt
  bool skirt = d > 0.88;
  vec3 legs = d < 0.34 ? vec3(0.16, 0.24, 0.38) : d < 0.56 ? vec3(0.06, 0.06, 0.07) : d < 0.68 ? vec3(0.6, 0.53, 0.38) : d < 0.8 ? vec3(0.35, 0.36, 0.38) : d < 0.88 ? vec3(0.1, 0.12, 0.22) : skin;
  vec3 shoe = b < 0.5 ? vec3(0.05, 0.04, 0.04) : b < 0.75 ? vec3(0.85, 0.85, 0.83) : vec3(0.3, 0.2, 0.12);
  vec3 bag = b < 0.4 ? vec3(0.08, 0.07, 0.07) : b < 0.75 ? vec3(0.36, 0.22, 0.12) : vec3(0.55, 0.5, 0.44);
  // the palette is written as it looks (sRGB); the shader works in linear light
  skin = pow(skin, vec3(2.2)); hair = pow(hair, vec3(2.2)); legs = pow(legs, vec3(2.2)); shoe = pow(shoe, vec3(2.2)); bag = pow(bag, vec3(2.2));
  if (pt == 1.0 || pt == 9.0 || pt == 10.0) diffuseColor.rgb = skin;
  else if (pt == 2.0 || pt == 11.0) diffuseColor.rgb = hair;
  else if (pt == 3.0 || pt == 4.0) diffuseColor.rgb = legs;
  else if (pt == 13.0) diffuseColor.rgb = skirt ? diffuseColor.rgb * 0.7 : legs;
  else if (pt == 5.0 || pt == 6.0) diffuseColor.rgb = shoe;
  else if (pt == 12.0) diffuseColor.rgb = bag;
}`);
  };
  m.customProgramCacheKey = () => "bw-person" + (walking ? "-walk" : "");
  return m;
}

