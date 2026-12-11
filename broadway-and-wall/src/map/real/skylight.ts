/**
 * HOW MUCH SKY A PLACE SEES (Ultra).
 *
 * The sky lit every surface in town by the same amount: the floor of a canyon
 * between forty-storey towers as much as a rooftop or the middle of an
 * avenue. The sun's shadows were right and the shade inside them was flat,
 * which is most of why the city read as a model under a lamp.
 *
 * Here the city is looked at once from straight above (a picture of how high
 * everything stands), and from that, for every point of the map and at four
 * heights over the street, the share of the sky left open by what stands
 * round it is worked out: twelve bearings, looking out to 160 m along each for
 * the highest thing in the way. That is kept as one small texture (a channel
 * a height) and every lit surface reads it at a point a few metres out from
 * itself, and takes that share of the sky's light. The map's own ground, which
 * the city does not light, takes it in the frame (frame.ts).
 *
 * The field is the city's shape and nothing else, so it is worked out again
 * only when a building goes up or comes down.
 *
 * Looks only: the heights, reach and strength are shape parameters set by eye
 * on review shots; nothing here is read by the engine.
 */
import * as THREE from "three";

/** The heights over the street the field is kept at, metres. */
const LEVELS = [1.5, 9, 28, 75];
/** Above the last level the sky opens out to full by this height. */
const OPEN_BY = 220;

export const SKYLIGHT_U = {
  /** r, g, b, a: the open share of the sky at the four LEVELS. */
  bwSkyField: { value: null as THREE.Texture | null },
  /** The field's corner (x, y) in local metres, and one over its size. */
  bwSkyBox: { value: new THREE.Vector4(0, 0, 1, 1) },
  /** How much of the closing-in is applied, 0 none (and no field). */
  bwSkyOn: { value: 0 },
};

/** For any shader: the open share of the sky at a world point (x east, y north, z up, local metres). */
export const SKYLIGHT_GLSL = `
uniform sampler2D bwSkyField;
uniform vec4 bwSkyBox;
uniform float bwSkyOn;
float bwSkyOpen(vec3 p) {
  vec2 uv = (p.xy - bwSkyBox.xy) * bwSkyBox.zw;
  if (bwSkyOn <= 0.0 || uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 1.0;
  vec4 f = textureLod(bwSkyField, uv, 0.0);
  float z = p.z;
  float v = z < ${LEVELS[1].toFixed(1)} ? mix(f.r, f.g, clamp((z - ${LEVELS[0].toFixed(1)}) / ${(LEVELS[1] - LEVELS[0]).toFixed(1)}, 0.0, 1.0))
    : z < ${LEVELS[2].toFixed(1)} ? mix(f.g, f.b, (z - ${LEVELS[1].toFixed(1)}) / ${(LEVELS[2] - LEVELS[1]).toFixed(1)})
    : z < ${LEVELS[3].toFixed(1)} ? mix(f.b, f.a, (z - ${LEVELS[2].toFixed(1)}) / ${(LEVELS[3] - LEVELS[2]).toFixed(1)})
    : mix(f.a, 1.0, clamp((z - ${LEVELS[3].toFixed(1)}) / ${(OPEN_BY - LEVELS[3]).toFixed(1)}, 0.0, 1.0));
  return mix(1.0, v, bwSkyOn);
}
`;

// the city from straight above: how high the highest thing at each point stands
const HEIGHT_VERT = `
#include <common>
uniform float uTop;
varying float vH;
void main() {
  #include <begin_vertex>
  #include <project_vertex>
  // the camera hangs unturned at uTop, looking down: depth below it is height above the street
  vH = mvPosition.z + uTop;
}`;
const HEIGHT_FRAG = "varying float vH; void main() { gl_FragColor = vec4(max(vH, 0.0), 0.0, 0.0, 1.0); }";

const FIELD_FRAG = `
varying vec2 vUv;
uniform sampler2D tH;
uniform vec2 uSizeM;    // the field's size on the ground, metres
uniform float uTexelM;  // metres a texel
// the share of an upward-facing surface's sky that is open at height z here
float open(float z) {
  float acc = 0.0;
  for (int a = 0; a < 12; a++) {
    float ang = (float(a) + 0.5) * 0.5235988;
    vec2 dir = vec2(cos(ang), sin(ang));
    // the steepest line to anything standing along this bearing
    float t = 0.0;
    for (int j = 0; j < 7; j++) {
      float d = max(2.5 * exp2(float(j)), 1.5 * uTexelM);
      float h = textureLod(tH, vUv + dir * d / uSizeM, 0.0).r;
      t = max(t, (h - z) / d);
    }
    // sky above a horizon at that slope, weighted as light falling on a level surface
    acc += 1.0 / (1.0 + t * t);
  }
  return acc / 12.0;
}
void main() {
  // under a roof or a tree the field is taken from just above it, so a wall
  // reading across its own edge finds daylight rather than the inside of a building
  float h0 = texture2D(tH, vUv).r + 0.5;
  gl_FragColor = vec4(open(max(${LEVELS[0].toFixed(1)}, h0)), open(max(${LEVELS[1].toFixed(1)}, h0)), open(max(${LEVELS[2].toFixed(1)}, h0)), open(max(${LEVELS[3].toFixed(1)}, h0)));
}`;

const TOP = 1500;

export class SkyLight {
  private heightRT: THREE.WebGLRenderTarget | null = null;
  private fieldRT: THREE.WebGLRenderTarget | null = null;
  private size = 0;
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, TOP + 100);
  private readonly heightMat = new THREE.ShaderMaterial({ uniforms: { uTop: { value: TOP } }, vertexShader: HEIGHT_VERT, fragmentShader: HEIGHT_FRAG });
  private readonly fieldMat = new THREE.ShaderMaterial({
    uniforms: { tH: { value: null }, uSizeM: { value: new THREE.Vector2(1, 1) }, uTexelM: { value: 1 } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: FIELD_FRAG, depthTest: false, depthWrite: false, toneMapped: false,
  });
  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.fieldMat);

  constructor() { this.quad.frustumCulled = false; this.quadScene.add(this.quad); }

  /**
   * Work the field out afresh. box: the ground it covers (local metres).
   * skip: whether an object is left out of the picture from above (water, the
   * shadow catcher, the weather, anything that moves).
   */
  build(renderer: THREE.WebGLRenderer, scene: THREE.Scene, box: { x0: number; y0: number; x1: number; y1: number }, skip: (o: THREE.Object3D) => boolean, sizeHint = 0) {
    const w = box.x1 - box.x0, h = box.y1 - box.y0;
    if (!(w > 10) || !(h > 10)) return;
    // about 2.5 m a texel, within what a card holds comfortably
    const size = sizeHint || Math.min(2048, Math.max(512, 2 ** Math.round(Math.log2(Math.max(w, h) / 2.5))));
    if (size !== this.size) {
      this.heightRT?.dispose(); this.fieldRT?.dispose();
      this.heightRT = new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, generateMipmaps: false });
      this.fieldRT = new THREE.WebGLRenderTarget(size, size, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false });
      this.size = size;
    }
    const cam = this.cam;
    cam.left = -w / 2; cam.right = w / 2; cam.top = h / 2; cam.bottom = -h / 2;
    cam.position.set((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, TOP);
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    // the city from above, with what is not the city's shape left out
    const hidden: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (!o.visible) return;
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      const one = Array.isArray(m) ? m[0] : m;
      const flat = !(o as THREE.Mesh).isMesh ? (o as THREE.Line).isLine || (o as THREE.Points).isPoints : !!one && (one.transparent || !one.depthWrite);
      if (flat || skip(o)) { o.visible = false; hidden.push(o); }
    });
    const sm = renderer.shadowMap, auto = sm.autoUpdate, due = sm.needsUpdate;
    sm.autoUpdate = false; sm.needsUpdate = false;
    const target = renderer.getRenderTarget(), clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), autoClear = renderer.autoClear;
    const over = scene.overrideMaterial;
    scene.overrideMaterial = this.heightMat;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.heightRT);
    renderer.setClearColor(0x000000, 0);
    renderer.render(scene, cam);
    scene.overrideMaterial = over;
    for (const o of hidden) o.visible = true;
    sm.autoUpdate = auto; sm.needsUpdate = due;
    // and from that, the open share of the sky
    const u = this.fieldMat.uniforms;
    u.tH.value = this.heightRT!.texture; u.uSizeM.value.set(w, h); u.uTexelM.value = Math.max(w, h) / size;
    renderer.setRenderTarget(this.fieldRT);
    renderer.render(this.quadScene, this.quadCam);
    renderer.setRenderTarget(target);
    renderer.setClearColor(clear, alpha);
    renderer.autoClear = autoClear;
    SKYLIGHT_U.bwSkyField.value = this.fieldRT!.texture;
    SKYLIGHT_U.bwSkyBox.value.set(box.x0, box.y0, 1 / w, 1 / h);
  }

  get ready() { return !!this.fieldRT && SKYLIGHT_U.bwSkyField.value === this.fieldRT.texture; }

  dispose() {
    this.heightRT?.dispose(); this.fieldRT?.dispose(); this.heightMat.dispose(); this.fieldMat.dispose(); this.quad.geometry.dispose();
    this.heightRT = this.fieldRT = null; this.size = 0;
    SKYLIGHT_U.bwSkyField.value = null; SKYLIGHT_U.bwSkyOn.value = 0;
  }
}
