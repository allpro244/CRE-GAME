/**
 * THE NEAR SHADOW (Ultra).
 *
 * The sun's shadow map covers the whole island once and never moves (see
 * fitShadow in RealCity: a map that followed the view flickered). The price
 * is detail: about a metre a texel on a 4 km island, half that on Max, so a
 * cornice, a fire escape, a parapet or a street tree casts a soft smear.
 *
 * Ultra adds a second map of the same sun over only the ground the camera is
 * looking at: a fixed 4096 over a box a few hundred metres across, so a
 * texel is 10-25 cm and a balcony rail casts its own line. Inside that box a
 * surface reads the near map; toward its edge it fades back to the island
 * map, which still covers everything else, so nothing is ever unshadowed.
 * The box only moves when the view has left its middle, moves in whole
 * texels of its own map, and comes in fixed sizes — the three things that
 * stop a moving shadow map from crawling.
 *
 * three.js has no notion of two maps for one light, so the near map rides a
 * second directional light that gives no light of its own (lit materials
 * skip it: the patched chunk below) and exists to carry its shadow map and
 * matrix into every shader.
 *
 * Looks only; nothing here is read by the engine.
 */
import * as THREE from "three";

// the sun's own lines in three's lights_fragment_begin (blank lines and
// indentation differ between three's source and its built module)
const LINES = [
  "#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )",
  "directionalLightShadow = directionalLightShadows[ i ];",
  "directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;",
  "#endif",
  "RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );",
];
const FIND = new RegExp(LINES.map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"));
const ORIGINAL = LINES.map((l) => "\t\t" + l).join("\n") + "\n";

// Two directional lights, both casting: light 0 is the sun with the island
// map, light 1 the same sun's near map. Light 0 takes the near map's shadow
// where the point lies inside the near box; light 1 lights nothing.
const PATCHED = `		#if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHTS == 2 ) && ( NUM_DIR_LIGHT_SHADOWS == 2 )
		#if UNROLLED_LOOP_INDEX == 0
		if ( directLight.visible && receiveShadow ) {
			directionalLightShadow = directionalLightShadows[ 0 ];
			float bwShadow = getShadow( directionalShadowMap[ 0 ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ 0 ] );
			vec3 bwP = vDirectionalShadowCoord[ 1 ].xyz / vDirectionalShadowCoord[ 1 ].w;
			float bwIn = min( min( bwP.x, 1.0 - bwP.x ), min( bwP.y, 1.0 - bwP.y ) );
			float bwK = smoothstep( 0.0, 0.07, bwIn ) * step( 0.0, bwP.z ) * step( bwP.z, 1.0 );
			if ( bwK > 0.0 ) {
				directionalLightShadow = directionalLightShadows[ 1 ];
				bwShadow = mix( bwShadow, getShadow( directionalShadowMap[ 1 ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ 1 ] ), bwK );
			}
			directLight.color *= bwShadow;
		}
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		#endif
		#else
${ORIGINAL}		#endif
`;

let patched: boolean | null = null;
/** Teach every lit material the near map. False if this three.js does not have the chunk as expected (then there is no near shadow). */
export function installNearShadowChunk(): boolean {
  if (patched !== null) return patched;
  const src = THREE.ShaderChunk.lights_fragment_begin;
  patched = FIND.test(src);
  if (patched) THREE.ShaderChunk.lights_fragment_begin = src.replace(FIND, () => PATCHED);
  else console.warn("near shadow: three.js light chunk not as expected; Ultra keeps the island shadow map only");
  return patched;
}

const SIZE = 4096;
/** How far from the box the light's eye stands, and how much depth the map keeps either side of the street. */
const EYE = 2600, DEPTH = 2200;

export class NearShadow {
  readonly light = new THREE.DirectionalLight(0xffffff, 0);
  private span = 0;
  private cu = 1e9; private cv = 0;
  private dir = new THREE.Vector3();
  on = false;

  constructor() {
    const l = this.light;
    l.castShadow = true;
    l.shadow.mapSize.set(SIZE, SIZE);
    l.shadow.radius = 1.7;
    l.shadow.autoUpdate = false;
  }

  /** Forget the fit: the next frame draws the map afresh (the sun moved, a building went up). */
  stale() { this.span = 0; }

  /**
   * Fit the box to the view. fx, fy the map's focus in local metres, distM the
   * camera's distance to it, fwd the unit ground direction the camera looks
   * along. Returns true if the map has to be drawn again this frame.
   */
  fit(sunDir: THREE.Vector3, fx: number, fy: number, distM: number, fwd: [number, number]): boolean {
    // sizes a quarter-octave apart, so the texel size only changes on a real zoom
    const want = Math.min(1100, Math.max(140, distM * 1.25));
    const span = 140 * Math.pow(2, Math.round(Math.log2(want / 140) * 4) / 4);
    const sunEye = new THREE.Vector3().copy(sunDir).multiplyScalar(EYE);
    const look = new THREE.Matrix4().lookAt(sunEye, new THREE.Vector3(), this.light.shadow.camera.up);
    const right = new THREE.Vector3().setFromMatrixColumn(look, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(look, 1);
    // more of what is on screen lies beyond the focus than short of it
    const px = fx + fwd[0] * span * 0.3, py = fy + fwd[1] * span * 0.3;
    const u = px * right.x + py * right.y, v = px * up.x + py * up.y;
    const moved = Math.max(Math.abs(u - this.cu), Math.abs(v - this.cv));
    if (span === this.span && moved < span * 0.3 && this.dir.equals(sunDir)) return false;
    const texel = (2 * span) / SIZE;
    this.cu = Math.round(u / texel) * texel; this.cv = Math.round(v / texel) * texel;
    this.span = span; this.dir.copy(sunDir);
    // the box's centre ON THE STREET: the snapped position across the light,
    // and along it the depth of the ground under the view (a map centred on
    // the plane through the map's origin had the ground, and everything
    // standing on it, off one end of its depth range)
    const f = new THREE.Vector3().addScaledVector(right, this.cu).addScaledVector(up, this.cv).addScaledVector(sunDir, px * sunDir.x + py * sunDir.y);
    const cam = this.light.shadow.camera;
    cam.left = -span; cam.right = span; cam.top = span; cam.bottom = -span;
    cam.near = EYE - DEPTH; cam.far = EYE + DEPTH;
    cam.updateProjectionMatrix();
    // offsets sized to this map's own texel (fitShadow does the same for the island's)
    this.light.shadow.normalBias = Math.max(0.05, texel * 1.5);
    this.light.shadow.bias = -0.00008;
    this.light.target.position.copy(f);
    this.light.position.copy(f).add(sunEye);
    this.light.target.updateMatrixWorld();
    this.light.updateMatrixWorld();
    this.light.shadow.needsUpdate = true;
    return true;
  }
}
