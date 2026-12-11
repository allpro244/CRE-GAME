/**
 * THE CITY'S OWN FRAME (Ultra).
 *
 * On every other setting the city is drawn straight onto MapLibre's canvas,
 * already tone-mapped, and the finishing pass (post.ts) works on a copy of
 * that finished picture: it has colours and nothing else. Here the city is
 * drawn first into a buffer of its own — unclipped light values (half-float),
 * four samples a pixel, and its depth kept — and the picture is finished from
 * that:
 *
 *  - OCCLUSION from the real depth of every pixel (no second drawing of the
 *    city for it), measured in metres round the surface's own normal.
 *  - BLOOM from light that is actually brighter than white — a glint on
 *    glass or water — rather than from whatever is pale.
 *  - TONE MAPPING LAST, after the light has been added up.
 *  - DEPTH OF FIELD by distance from the camera's focus, not by height on
 *    the screen: a tower standing at the focus is sharp to its crown, and
 *    what is blurred is what is really nearer or farther.
 *  - THE SKY AND THE FAR SHORE behind everything (sky.ts), by the direction
 *    each pixel looks in.
 *  - A VIEW AT REST KEEPS IMPROVING. Each frame of a view that has not moved
 *    is drawn a fraction of a pixel aside (jitterProj), with its shadow,
 *    occlusion and mirror samples turned to a new angle, and the frames are
 *    averaged. Within a second an edge has dozens of samples a pixel, a
 *    shadow's soft edge is smooth and the mirrors have no grain. What moves
 *    in the view (traffic, water, people) is not smeared: the average is
 *    held to what this frame shows round each pixel. The moment the camera
 *    moves the average is dropped and the frame is drawn as before.
 *  - LIGHT THROWN BACK. What the sun falls on lights what stands near it: a
 *    sunlit brick wall warms the pavement at its foot and the shaded wall
 *    across the street. Each pixel gathers the light of the sunlit surfaces
 *    within a few tens of metres that face it, from the frame itself.
 *  - THE MAP'S GROUND TAKES THE SKY IT SEES (skylight.ts): a street between
 *    towers is dimmer than an avenue.
 *  - THE FRAME IS KEPT for the next one's mirrors (reflect.ts): its light
 *    values and how far away each pixel stands, at half size.
 *
 * MapLibre still paints whatever ground the city does not (its picture is
 * already on the canvas): the city is laid over it by coverage, so this works
 * the same whether the ground is the map's or the city's own.
 *
 * Looks only. Every strength here is a shape parameter set by eye on review
 * shots; nothing in this file is read by the engine.
 */
import * as THREE from "three";
import { SKY_GLSL, type SkyState } from "./sky";
import { SKYLIGHT_GLSL, SKYLIGHT_U } from "./skylight";

const VERT = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

/** Where a pixel is, in metres from the eye (x east, y north, z up). */
const POS_GLSL = `
uniform sampler2D tDepth;
uniform mat4 uInvProj;
uniform float uEyeZ;       // the eye's height over the street, metres
uniform vec2 uRange;       // the depth range the city was drawn through: its near end, and its width
vec3 rayAt(vec2 uv) {
  vec4 a = uInvProj * vec4(uv * 2.0 - 1.0, -1.0, 1.0);
  vec4 b = uInvProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  return normalize(b.xyz / b.w - a.xyz / a.w);
}
// the street under a pixel the city drew nothing on (the map's ground has no
// depth of its own): the view ray carried down to street level
vec3 groundAt(vec2 uv) {
  vec3 r = rayAt(uv);
  float t = r.z < -1e-4 ? min(-uEyeZ / r.z, 60000.0) : 60000.0;
  return r * t;
}
vec3 posAt(vec2 uv) {
  float d = (textureLod(tDepth, uv, 0.0).r - uRange.x) / uRange.y;
  if (d >= 0.99999) return groundAt(uv);
  vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}`;

const AO_FRAG = `
varying vec2 vUv;
uniform vec2 uTexel;
uniform mat4 uProj;
${POS_GLSL}
uniform float uFrame;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec3 p = posAt(vUv);
  float d0 = length(p);
  if (d0 > 30000.0) { gl_FragColor = vec4(1.0); return; }
  // the surface's normal from its neighbours' positions, each way taking the
  // nearer side so an edge does not bend it
  vec3 r1 = posAt(vUv + vec2(uTexel.x, 0.0)) - p, l1 = p - posAt(vUv - vec2(uTexel.x, 0.0));
  vec3 u1 = posAt(vUv + vec2(0.0, uTexel.y)) - p, b1 = p - posAt(vUv - vec2(0.0, uTexel.y));
  vec3 dx = dot(r1, r1) < dot(l1, l1) ? r1 : l1;
  vec3 dy = dot(u1, u1) < dot(b1, b1) ? u1 : b1;
  vec3 n = normalize(cross(dx, dy));
  if (dot(n, p) > 0.0) n = -n;
  // reach: a few metres up close (a sill, a doorway, a kerb), growing with
  // distance so a street canyon still reads from the island view
  float R = clamp(d0 * 0.014, 2.2, 45.0);
  vec3 t = normalize(abs(n.z) < 0.9 ? cross(n, vec3(0.0, 0.0, 1.0)) : cross(n, vec3(1.0, 0.0, 0.0)));
  vec3 b = cross(n, t);
  float rot = ign(gl_FragCoord.xy + 5.588238 * uFrame) * 6.2831853;
  float occ = 0.0;
  const int N = 16;
  for (int i = 0; i < N; i++) {
    float fi = (float(i) + 0.5) / float(N);
    // a cosine-weighted spiral over the hemisphere, nearer samples denser
    float ang = rot + float(i) * 2.399963;
    float rr = sqrt(fi);
    vec3 h = t * cos(ang) * rr + b * sin(ang) * rr + n * sqrt(max(0.0, 1.0 - fi));
    vec3 s = p + h * R * mix(0.12, 1.0, fi * fi) + n * (0.02 + 0.0008 * d0);
    vec4 c = uProj * vec4(s, 1.0);
    vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if (c.w <= 0.0 || uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
    vec3 q = posAt(uv);
    // something stands between the eye and the sample, and belongs to this
    // neighbourhood (a tower in front of a far block does not shade it)
    float gap = length(s) - length(q);
    occ += step(0.03 + 0.0015 * d0, gap) * (1.0 - smoothstep(R * 0.8, R * 2.2, gap));
  }
  gl_FragColor = vec4(vec3(1.0 - occ / float(N)), 1.0);
}`;

// light thrown back by sunlit surfaces near a pixel and facing it
const BOUNCE_FRAG = `
varying vec2 vUv;
uniform sampler2D tHist;   // this frame's light (rgb), kept at half size
uniform vec2 uTexel;
uniform mat4 uProj;
uniform float uFrame;
uniform float uExposure;
${POS_GLSL}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec3 p = posAt(vUv);
  float d0 = length(p);
  if (d0 > 9000.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec3 r1 = posAt(vUv + vec2(uTexel.x, 0.0)) - p, l1 = p - posAt(vUv - vec2(uTexel.x, 0.0));
  vec3 u1 = posAt(vUv + vec2(0.0, uTexel.y)) - p, b1 = p - posAt(vUv - vec2(0.0, uTexel.y));
  vec3 dx = dot(r1, r1) < dot(l1, l1) ? r1 : l1;
  vec3 dy = dot(u1, u1) < dot(b1, b1) ? u1 : b1;
  vec3 n = normalize(cross(dx, dy));
  if (dot(n, p) > 0.0) n = -n;
  // across a street close in; a block's width from the island view
  float R = clamp(d0 * 0.05, 7.0, 45.0);
  vec3 t = normalize(abs(n.z) < 0.9 ? cross(n, vec3(0.0, 0.0, 1.0)) : cross(n, vec3(1.0, 0.0, 0.0)));
  vec3 b = cross(n, t);
  float rot = ign(gl_FragCoord.xy + 5.588238 * uFrame) * 6.2831853;
  vec3 sum = vec3(0.0);
  const int N = 10;
  for (int i = 0; i < N; i++) {
    float fi = (float(i) + 0.5) / float(N);
    float ang = rot + float(i) * 2.399963;
    float rr = sqrt(fi);
    vec3 h = t * cos(ang) * rr + b * sin(ang) * rr + n * sqrt(max(0.0, 1.0 - fi));
    vec3 s = p + h * R * mix(0.2, 1.0, fi);
    vec4 c = uProj * vec4(s, 1.0);
    vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if (c.w <= 0.0 || uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
    // what is really drawn there, and whether this surface faces it
    vec3 v = posAt(uv) - p;
    float dl = length(v);
    if (dl < 0.6) continue;
    float k = max(dot(n, v / dl), 0.0) * (1.0 - smoothstep(R, R * 2.0, dl));
    vec3 L = textureLod(tHist, uv, 0.0).rgb;
    // only what the sun is on throws light worth having: the shade's own
    // light is already in the sky's share
    float ln = dot(L, vec3(0.2126, 0.7152, 0.0722)) * uExposure / 0.6;
    sum += L * k * smoothstep(0.3, 0.75, ln);
  }
  gl_FragColor = vec4(sum / float(N), 1.0);
}`;

const BRIGHT_FRAG = `
varying vec2 vUv;
uniform sampler2D tScene;
uniform vec2 uTexel;
uniform float uExposure;
vec3 pick(vec2 uv) {
  vec3 c = texture2D(tScene, uv).rgb * uExposure;
  float l = max(c.r, max(c.g, c.b));
  // only what is brighter than paper white, with a soft knee
  float k = clamp((l - 1.0) / 0.9, 0.0, 1.0);
  return min(c * k * k, vec3(8.0));
}
void main() {
  vec3 c = pick(vUv + uTexel * vec2(-1.0, -1.0)) + pick(vUv + uTexel * vec2(1.0, -1.0))
         + pick(vUv + uTexel * vec2(-1.0, 1.0)) + pick(vUv + uTexel * vec2(1.0, 1.0));
  gl_FragColor = vec4(c * 0.25, 1.0);
}`;

const DOWN_FRAG = `
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uTexel;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(c / 8.0, 1.0);
}`;

const UP_FRAG = `
varying vec2 vUv;
uniform sampler2D tSrc;   // the smaller level, spread
uniform sampler2D tAdd;   // this level
uniform vec2 uTexel;
void main() {
  vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-1.0, 0.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 0.0)).rgb
         + texture2D(tSrc, vUv + uTexel * vec2(0.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.0, 1.0)).rgb;
  c = c * 0.125 + texture2D(tSrc, vUv).rgb * 0.5;
  gl_FragColor = vec4(c + texture2D(tAdd, vUv).rgb, 1.0);
}`;

// the city over the map's ground, the light added up, then the tone curve
const COMP_FRAG = `
varying vec2 vUv;
uniform sampler2D tScene;   // the city: light values, colour premultiplied by coverage
uniform sampler2D tGround;  // the map's own picture, as displayed
uniform sampler2D tAO;
uniform sampler2D tBloom;
uniform vec2 uTexel;
uniform float uExposure;
uniform float uAO;
uniform float uBloom;
uniform float uAOView;
uniform float uSky;
uniform float uFocusD;   // the camera's distance to its focus, metres
uniform sampler2D tBounce;  // light thrown back by sunlit surfaces (BOUNCE_FRAG)
uniform float uBounceK;
uniform float uSkyGround;   // how much of the sky's closing-in the map's ground takes
uniform vec3 uEye;          // the eye, local metres
${POS_GLSL}
${SKY_GLSL}
${SKYLIGHT_GLSL}
vec3 RRTAndODTFit(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
// the same curve the other settings draw through (three's ACES filmic)
vec3 tone(vec3 c) {
  const mat3 IN = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 OUT = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  c *= uExposure / 0.6;
  c = OUT * RRTAndODTFit(IN * c);
  return clamp(c, 0.0, 1.0);
}
vec3 toDisplay(vec3 c) { return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308)))); }
void main() {
  vec4 s = texture2D(tScene, vUv);
  vec3 p = posAt(vUv);
  float d0 = length(p);
  // the occlusion, smoothed over the 4x4 block its sampling pattern repeats
  // on, among neighbours at this pixel's own distance only
  float ao = 0.0, w = 0.0;
  vec3 bn = vec3(0.0);
  for (int j = -2; j < 2; j++) for (int i = -2; i < 2; i++) {
    vec2 uv = vUv + (vec2(float(i), float(j)) + 0.5) * uTexel;
    float k = 1.0 - smoothstep(0.004 * d0, 0.02 * d0, abs(length(posAt(uv)) - d0));
    ao += textureLod(tAO, uv, 0.0).r * k; w += k;
    // the thrown-back light is at half size: spread wider, among the same neighbours
    bn += textureLod(tBounce, vUv + (vec2(float(i), float(j)) + 0.5) * uTexel * 2.0, 0.0).rgb * k;
  }
  ao = w > 0.0 ? ao / w : 1.0;
  bn = w > 0.0 ? bn / w * uBounceK : vec3(0.0);
  if (uAOView > 0.5) { gl_FragColor = vec4(vec3(ao), 1.0); return; }
  ao = mix(1.0, ao, uAO);
  vec3 bloom = texture2D(tBloom, vUv).rgb * uBloom;
  float a = clamp(s.a, 0.0, 1.0);
  vec3 city = a > 0.001 ? s.rgb / a : vec3(0.0);
  // a surface throws back its own colour's share of what reaches it (its
  // colour is read off its lit self: the frame keeps no paint, only light)
  float cmx = max(city.r, max(city.g, city.b));
  vec3 lit = toDisplay(tone(city * ao + (cmx > 1e-4 ? city / cmx : vec3(0.0)) * 0.55 * bn + bloom));
  // the open water has no depth of its own (it is drawn clear at the shore):
  // far out it mirrors the pale foot of the sky and went to milk under the
  // horizon. A sea darkens toward its horizon, where the swell tips it away
  // from the brightest sky, and that line is what the far shore stands on.
  bool open = (texture2D(tDepth, vUv).r - uRange.x) / uRange.y >= 0.99999;
  if (open) {
    vec3 r = rayAt(vUv);
    // over the same reach the haze comes in (RealCity hazeFor)
    if (r.z < 0.0) lit *= mix(vec3(1.0), vec3(0.64, 0.76, 0.88), smoothstep(0.85 * uFocusD, 3.4 * uFocusD + 600.0, -uEyeZ / r.z));
  }
  vec3 under = texture2D(tGround, vUv).rgb * ao;
  {
    // the map's ground is not lit by the city's lights: it takes the sky it
    // sees and the light thrown back onto it here
    vec3 gp = p + uEye;
    under *= 1.0 - uSkyGround * (1.0 - bwSkyOpen(vec3(gp.xy, 1.5)));
    under *= 1.0 + min(vec3(0.6), 3.0 * bn * uExposure / 0.6);
  }
  // above the land and the water the city drew nothing and the map has only
  // its flat sky: the real one, and the far shore under it
  if (uSky > 0.5 && open) {
    vec4 sk = skyAndShore(rayAt(vUv));
    under = mix(under, sk.rgb, sk.a);
  }
  under += toDisplay(tone(bloom)) * (1.0 - a);
  gl_FragColor = vec4(mix(under, lit, a), 1.0);
}`;

// the frames of a resting view, averaged. The running average is held to what
// this frame shows round the pixel (its mean, give or take its spread), so a
// car that has driven on or a ripple that has passed leaves nothing behind.
const ACC_FRAG = `
varying vec2 vUv;
uniform sampler2D tCur;
uniform sampler2D tHist;
uniform vec2 uTexel;
uniform float uAlpha;
void main() {
  vec3 c = texture2D(tCur, vUv).rgb;
  vec3 m1 = vec3(0.0), m2 = vec3(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec3 s = textureLod(tCur, vUv + vec2(float(i), float(j)) * uTexel, 0.0).rgb;
    m1 += s; m2 += s * s;
  }
  m1 /= 9.0; m2 /= 9.0;
  vec3 sd = sqrt(max(m2 - m1 * m1, vec3(0.0)));
  vec3 lo = min(c, m1 - 1.5 * sd) - 0.004, hi = max(c, m1 + 1.5 * sd) + 0.004;
  vec3 h = clamp(texture2D(tHist, vUv).rgb, lo, hi);
  gl_FragColor = vec4(mix(h, c, uAlpha), 1.0);
}`;

// depth of field, then the grade (the same grade as post.ts, so the two paths agree)
const FINAL_FRAG = `
varying vec2 vUv;
uniform sampler2D tFrame;
uniform vec2 uTexel;
uniform float uBlur;       // the largest blur radius, px
uniform float uFocus;      // the focus distance, metres
uniform float uGrade;
uniform float uToy;
uniform float uWinter;     // snow lying, 0-1: the grade goes cold and crisp
uniform float uClarity;
${POS_GLSL}
vec3 tap(vec2 uv) { return texture2D(tFrame, clamp(uv, uTexel, 1.0 - uTexel)).rgb; }
// how far out of focus a point is, 0..1: sharp through a band round the
// focus, then growing with how much nearer or farther it stands
float cocAt(vec2 uv) {
  float d = length(posAt(uv));
  // what stands nearer than the focus blurs more gently than a lens would
  // have it: a tower in the foreground is still something to read.
  // THE FAR CITY STAYS READABLE (owner, 2026-12-11: "want to see the city
  // from a farther distance at a higher resolution"): past the focus the
  // blur had grown to its full radius by twice the focus distance, so the
  // skyline behind the block in view was a smear. It now tops out at about a
  // fifth of the radius, a softness and no more. A looks choice.
  float x = d > uFocus ? 0.25 * (d - uFocus) / max(d, 1.0) : 0.42 * (uFocus - d) / uFocus;
  return smoothstep(0.1, 0.52, x);
}
vec2 disc(int i) {
  float fi = float(i) + 0.5;
  float r = sqrt(fi / 24.0), a = fi * 2.399963;
  return vec2(cos(a), sin(a)) * r;
}
void main() {
  vec3 c = tap(vUv);
  float coc = cocAt(vUv);
  float r = uBlur * coc;
  if (r > 0.4) {
    vec3 acc = c; float w = 1.0;
    for (int i = 0; i < 24; i++) {
      vec2 o = disc(i);
      vec2 uv = vUv + o * r * uTexel;
      // a sharp neighbour keeps its edge: it only spreads as far as its own blur
      float k = clamp(cocAt(uv) * uBlur - length(o) * r * 0.6 + 1.0, 0.0, 1.0);
      acc += tap(uv) * k; w += k;
    }
    c = acc / w;
  }
  if (uClarity > 0.0) {
    vec3 m = vec3(0.0);
    for (int i = 0; i < 8; i++) { float a = float(i) * 0.7853982; m += tap(vUv + vec2(cos(a), sin(a)) * 7.0 * uTexel); }
    float sharp = 1.0 - smoothstep(0.35, 1.5, r);
    c += clamp(c - m / 8.0, -0.12, 0.12) * uClarity * sharp;
  }
  if (uGrade > 0.0) {
    vec3 g = c;
    float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
    g = mix(vec3(l), g, 1.0 + (0.22 + 0.26 * uToy) * uGrade);
    vec3 warm = mix(vec3(1.035, 1.0, 0.95), vec3(1.05, 1.0, 0.93), uToy);
    vec3 cool = mix(vec3(0.95, 0.99, 1.06), vec3(0.9, 0.97, 1.12), uToy);
    // UNDER SNOW THE HIGHLIGHTS ARE WHITE, NOT CREAM. The warm lift the grade
    // gives the brightest tones turned every snowfield beige; with snow lying
    // the light end is held neutral-to-cold, the whole frame a little
    // greyer (a winter day's colour), the shadows bluer.
    warm = mix(warm, vec3(0.985, 1.0, 1.035), 0.65 * uWinter);
    cool = mix(cool, cool * vec3(0.97, 0.995, 1.05), uWinter);
    g = mix(g, vec3(l), 0.07 * uWinter);
    g *= mix(cool, warm, smoothstep(0.15, 0.75, l));
    g += uToy * (1.0 - smoothstep(0.0, 0.55, l)) * vec3(0.035, 0.05, 0.085);
    g = mix(g, g * g * (3.0 - 2.0 * g), (0.34 - 0.16 * uToy) * uGrade);
    c = mix(c, g, uGrade);
  }
  vec2 q = vUv - 0.5;
  c *= 1.0 - (0.16 + 0.06 * uToy) * uGrade * smoothstep(0.4, 1.0, dot(q, q) * 2.2);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

// the frame kept for the next one's mirrors: the city's light over the map's
// ground (turned back from a displayed colour into light), and in alpha how
// far down the view axis the pixel stands (1 at the camera's focus)
const HIST_FRAG = `
varying vec2 vUv;
uniform sampler2D tScene;
uniform sampler2D tGround;
uniform mat4 uProj;
uniform float uWK;
uniform float uExposure;
${POS_GLSL}
// the tone curve of COMP_FRAG run backwards (displayToScene below, per pixel)
vec3 toScene(vec3 c) {
  c = mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, vec3(lessThanEqual(c, vec3(0.04045))));
  c = clamp(c, 0.0, 0.985);
  const mat3 OUT_I = mat3(vec3(0.643038, 0.0592687, 0.0059619), vec3(0.311187, 0.931436, 0.063929), vec3(0.0457755, 0.00929492, 0.930118));
  const mat3 IN_I = mat3(vec3(1.76474, -0.147028, -0.0363368), vec3(-0.675778, 1.16025, -0.162436), vec3(-0.0889633, -0.0132237, 1.19877));
  vec3 y = OUT_I * c;
  vec3 a = 1.0 - 0.983729 * y, b = 0.0245786 - 0.432951 * y, k = -(0.000090537 + 0.238081 * y);
  vec3 x = (-b + sqrt(max(b * b - 4.0 * a * k, vec3(0.0)))) / (2.0 * a);
  return max(IN_I * x, vec3(0.0)) * 0.6 / uExposure;
}
void main() {
  vec4 s = texture2D(tScene, vUv);
  float a = clamp(s.a, 0.0, 1.0);
  vec3 c = s.rgb + toScene(texture2D(tGround, vUv).rgb) * (1.0 - a);
  float w = (uProj * vec4(posAt(vUv), 1.0)).w * uWK;
  gl_FragColor = vec4(min(c, vec3(48.0)), clamp(w, 0.0, 30000.0));
}`;

const BLOOM_LEVELS = 5;

/**
 * Move a projection a fraction of a pixel aside: frame n of a resting view
 * (n >= 1) on a w x h picture. Sixteen offsets spread evenly over the pixel
 * (the Halton sequence in bases 2 and 3), so the averaged frames sample every
 * part of it.
 */
export function jitterProj(m: THREE.Matrix4, n: number, w: number, h: number) {
  const halton = (i: number, b: number) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
  const k = ((n - 1) % 16) + 1;
  const jx = (halton(k, 2) - 0.5) * 2 / w, jy = (halton(k, 3) - 0.5) * 2 / h;
  const e = m.elements;
  // clip x and y each take that share of w
  e[0] += jx * e[3]; e[4] += jx * e[7]; e[8] += jx * e[11]; e[12] += jx * e[15];
  e[1] += jy * e[3]; e[5] += jy * e[7]; e[9] += jy * e[11]; e[13] += jy * e[15];
}

/**
 * A colour as displayed, turned back into the light value that the tone
 * curve above displays as that colour. The city's haze colour is a display
 * colour (its shaders mix it in after their own tone mapping); drawn into
 * this frame, where the curve comes last, it has to go in as light.
 */
export function displayToScene(c: THREE.Color, exposure: number, out = new THREE.Color()): THREE.Color {
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const d = [lin(c.r), lin(c.g), lin(c.b)].map((v) => Math.min(0.985, Math.max(0, v)));
  // the inverses of the curve's two matrices (three's ACES filmic fit)
  const OUT_I = [[0.643038, 0.0592687, 0.0059619], [0.311187, 0.931436, 0.063929], [0.0457755, 0.00929492, 0.930118]];
  const IN_I = [[1.76474, -0.147028, -0.0363368], [-0.675778, 1.16025, -0.162436], [-0.0889633, -0.0132237, 1.19877]];
  const mul = (m: number[][], v: number[]) => [0, 1, 2].map((i) => m[0][i] * v[0] + m[1][i] * v[1] + m[2][i] * v[2]);
  const y = mul(OUT_I, d);
  // y = (x(x + 0.0245786) - 0.000090537) / (x(0.983729x + 0.4329510) + 0.238081), solved for x
  const x = y.map((v) => {
    const a = 1 - 0.983729 * v, b = 0.0245786 - 0.432951 * v, k = -(0.000090537 + 0.238081 * v);
    return Math.abs(a) < 1e-6 ? -k / b : (-b + Math.sqrt(Math.max(0, b * b - 4 * a * k))) / (2 * a);
  });
  const s = mul(IN_I, x).map((v) => Math.max(0, v) * 0.6 / exposure);
  return out.setRGB(s[0], s[1], s[2]);
}

/**
 * Push the far clipping plane of a combined projection out to farM metres.
 * MapLibre cuts its own a little past the last ground it draws, which is
 * short of the horizon; the sea and the far city have to reach it. w0 is the
 * matrix's w at a point distM metres down the view axis (the map's focus).
 * Returns false, changing nothing, if the matrix is not a plain perspective.
 */
export function extendFar(m: THREE.Matrix4, focus: THREE.Vector3, distM: number, farM: number): boolean {
  const e = m.elements;
  const z = [e[2], e[6], e[10], e[14]], w = [e[3], e[7], e[11], e[15]];
  let k = 0;
  for (let i = 1; i < 3; i++) if (Math.abs(w[i]) > Math.abs(w[k])) k = i;
  if (Math.abs(w[k]) < 1e-12) return false;
  // clip z = a * w + b for every point: read a and b back out of the rows
  const a = z[k] / w[k], b = z[3] - a * w[3];
  for (let i = 0; i < 3; i++) if (Math.abs(z[i] - a * w[i]) > 1e-6 * (Math.abs(z[k]) + 1e-9)) return false;
  const near = -b / (a + 1), far = -b / (a - 1);
  const w0 = w[0] * focus.x + w[1] * focus.y + w[2] * focus.z + w[3];
  if (!(near > 0) || !(far > near) || !(w0 > 0) || !(distM > 0)) return false;
  const want = (farM / distM) * w0;
  if (want <= far) return true;
  const a2 = (want + near) / (want - near), b2 = (-2 * want * near) / (want - near);
  e[2] = a2 * w[0]; e[6] = a2 * w[1]; e[10] = a2 * w[2]; e[14] = a2 * w[3] + b2;
  return true;
}

export class HdrFrame {
  /** The diorama look, as post.ts has it: 1 on, 0 the classic grade. */
  toy = 1;
  /** Snow lying, 0-1 (the winter grade). */
  winter = 0;
  /** Whether the sky and far shore are drawn behind the city (sky.ts). */
  sky: SkyState | null = null;
  private rt: THREE.WebGLRenderTarget | null = null;
  private ground: THREE.FramebufferTexture | null = null;
  private aoRT: THREE.WebGLRenderTarget | null = null;
  private compRT: THREE.WebGLRenderTarget | null = null;
  /** The last frame, kept for the mirrors (reflect.ts), and the camera it was drawn from. */
  private histRT: THREE.WebGLRenderTarget | null = null;
  private histOk = false;
  private readonly histProj = new THREE.Matrix4();
  private readonly histCam = new THREE.Matrix4();
  private readonly histEye = new THREE.Vector3();
  /** Whether the next frame's mirrors want this one kept. */
  keep = true;
  /** How strongly sunlit surfaces light their neighbours, 0 off. */
  bounce = 2.0;
  private bounceRT: THREE.WebGLRenderTarget | null = null;
  /** The running average of a resting view's frames, and the buffer the next average is written to. */
  private acc: THREE.WebGLRenderTarget[] = [];
  private accOk = false;
  private bloom: THREE.WebGLRenderTarget[] = [];
  private bloomUp: THREE.WebGLRenderTarget[] = [];
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;
  private readonly mats: Record<"ao" | "bright" | "down" | "up" | "comp" | "final" | "hist" | "acc" | "bounce", THREE.ShaderMaterial>;
  private supported: boolean | null = null;
  private w = 0; private h = 0;
  private prevClear = new THREE.Color(); private prevAlpha = 1;
  private range = new THREE.Vector2(0, 1);
  private readonly aoView = typeof location !== "undefined" && new URLSearchParams(location.search).get("post") === "aoview";
  private readonly samples = (() => {
    const v = typeof location !== "undefined" ? Number(new URLSearchParams(location.search).get("msaa") ?? NaN) : NaN;
    return Number.isFinite(v) ? Math.max(0, Math.min(8, v)) : 4;
  })();

  constructor() {
    const mk = (frag: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({
      uniforms, vertexShader: VERT, fragmentShader: frag, depthTest: false, depthWrite: false, toneMapped: false,
    });
    const pos = () => ({ tDepth: { value: null }, uInvProj: { value: new THREE.Matrix4() }, uEyeZ: { value: 100 }, uRange: { value: new THREE.Vector2(0, 1) } });
    this.mats = {
      ao: mk(AO_FRAG, { ...pos(), uTexel: { value: new THREE.Vector2() }, uProj: { value: new THREE.Matrix4() }, uFrame: { value: 0 } }),
      bounce: mk(BOUNCE_FRAG, { ...pos(), tHist: { value: null }, uTexel: { value: new THREE.Vector2() }, uProj: { value: new THREE.Matrix4() }, uFrame: { value: 0 }, uExposure: { value: 1 } }),
      acc: mk(ACC_FRAG, { tCur: { value: null }, tHist: { value: null }, uTexel: { value: new THREE.Vector2() }, uAlpha: { value: 1 } }),
      bright: mk(BRIGHT_FRAG, { tScene: { value: null }, uTexel: { value: new THREE.Vector2() }, uExposure: { value: 1 } }),
      down: mk(DOWN_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }),
      up: mk(UP_FRAG, { tSrc: { value: null }, tAdd: { value: null }, uTexel: { value: new THREE.Vector2() } }),
      comp: mk(COMP_FRAG, {
        ...pos(), tScene: { value: null }, tGround: { value: null }, tAO: { value: null }, tBloom: { value: null },
        uTexel: { value: new THREE.Vector2() }, uExposure: { value: 1 }, uAO: { value: 1 }, uBloom: { value: 0.3 }, uAOView: { value: 0 },
        uSky: { value: 0 }, uSunDir: { value: new THREE.Vector3(0.4, 0.3, 0.86) },
        uHaze: { value: new THREE.Vector3(0.75, 0.82, 0.9) }, uSeed: { value: 1 }, uSeason: { value: 0 }, uSnow: { value: 0 }, uTime: { value: 0 },
        uOvercast: { value: 0 }, uShore: { value: 1 }, uFocusD: { value: 500 },
        tBounce: { value: null }, uBounceK: { value: 0 }, uSkyGround: { value: 0.4 }, uEye: { value: new THREE.Vector3() }, ...SKYLIGHT_U,
      }),
      final: mk(FINAL_FRAG, {
        ...pos(), tFrame: { value: null }, uTexel: { value: new THREE.Vector2() }, uBlur: { value: 0 }, uFocus: { value: 500 },
        uGrade: { value: 1 }, uToy: { value: 1 }, uWinter: { value: 0 }, uClarity: { value: 0 },
      }),
      hist: mk(HIST_FRAG, { ...pos(), tScene: { value: null }, tGround: { value: null }, uProj: { value: new THREE.Matrix4() }, uWK: { value: 1 }, uExposure: { value: 1 } }),
    };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mats.comp);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Half-float colour buffers are an extension; without it Ultra draws as Extreme does. */
  ok(renderer: THREE.WebGLRenderer): boolean {
    if (this.supported === null) {
      const gl = renderer.getContext();
      this.supported = renderer.capabilities.isWebGL2 !== false && !!gl.getExtension("EXT_color_buffer_float") || !!gl.getExtension("EXT_color_buffer_half_float");
    }
    return this.supported;
  }

  private size(renderer: THREE.WebGLRenderer) {
    const gl = renderer.getContext();
    const w = Math.max(2, gl.drawingBufferWidth), h = Math.max(2, gl.drawingBufferHeight);
    if (this.rt && w === this.w && h === this.h) return;
    this.disposeTargets();
    this.w = w; this.h = h;
    const depth = new THREE.DepthTexture(w, h);
    depth.type = THREE.UnsignedIntType;
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      depthBuffer: true, depthTexture: depth, samples: this.samples, generateMipmaps: false,
    });
    this.ground = new THREE.FramebufferTexture(w, h);
    this.ground.minFilter = this.ground.magFilter = THREE.LinearFilter;
    const plain = (ww: number, hh: number, type: THREE.TextureDataType) => new THREE.WebGLRenderTarget(ww, hh, {
      type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false,
    });
    this.aoRT = plain(w, h, THREE.UnsignedByteType);
    this.compRT = plain(w, h, THREE.UnsignedByteType);
    this.histRT = plain(Math.max(2, w >> 1), Math.max(2, h >> 1), THREE.HalfFloatType);
    // a distance is not something to average across an edge
    this.histRT.texture.minFilter = this.histRT.texture.magFilter = THREE.NearestFilter;
    this.histOk = false;
    this.bounceRT = plain(Math.max(2, w >> 1), Math.max(2, h >> 1), THREE.HalfFloatType);
    this.acc = [plain(w, h, THREE.HalfFloatType), plain(w, h, THREE.HalfFloatType)];
    for (const a of this.acc) a.texture.minFilter = a.texture.magFilter = THREE.NearestFilter;
    this.accOk = false;
    let bw = w, bh = h;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1);
      this.bloom.push(plain(bw, bh, THREE.HalfFloatType));
      if (i < BLOOM_LEVELS - 1) this.bloomUp.push(plain(bw, bh, THREE.HalfFloatType));
    }
  }

  /**
   * Before the city is drawn: keep the map's ground, and point the renderer
   * at the city's own buffer. Whatever is drawn until end() lands there.
   */
  begin(renderer: THREE.WebGLRenderer) {
    this.size(renderer);
    const gl = renderer.getContext();
    // the map's picture so far (the ground, the map's water and sky)
    renderer.copyFramebufferToTexture(this.ground!);
    // MapLibre draws each layer through a depth range of its own, and the
    // city has to be drawn through the one it was given: widened to the full
    // range here, the sun's shadow maps came back empty and every shadow in
    // town went with them. So the range is left alone, and read, and the
    // passes below undo it when they turn a depth back into a position.
    const dr = gl.getParameter(gl.DEPTH_RANGE) as Float32Array;
    this.range.set(dr[0], Math.max(1e-6, dr[1] - dr[0]));
    renderer.getClearColor(this.prevClear); this.prevAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);
  }

  /**
   * The last frame for this one's mirrors, or null if there is none. Call
   * after begin(). eye is this frame's eye in local metres; out receives the
   * last frame's projection for points measured from it.
   */
  mirror(eye: THREE.Vector3, out: THREE.Matrix4): THREE.Texture | null {
    if (!this.histOk || !this.histRT) return null;
    out.copy(this.histProj).multiply(new THREE.Matrix4().makeTranslation(eye.x - this.histEye.x, eye.y - this.histEye.y, eye.z - this.histEye.z));
    return this.histRT.texture;
  }

  private pass(renderer: THREE.WebGLRenderer, mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.cam);
  }

  /**
   * After the city is drawn: finish the picture onto the canvas.
   * pitch in radians, distM the camera's distance to its focus, eye where it
   * stands in local metres (z its height over the street), focus the map's
   * focus measured from it, exposure the renderer's tone-mapping exposure.
   * still: how many frames in a row the view has stood exactly here before
   * this one (0: it has just moved, or frames are not being averaged).
   * Returns true if this frame's mirrors were drawn from a picture taken
   * somewhere else (or from none): one more frame from here sets them right.
   */
  end(renderer: THREE.WebGLRenderer, camera: THREE.Camera, pitch: number, distM: number, eye: THREE.Vector3, focus: THREE.Vector3, exposure: number, still = 0): boolean {
    const m = this.mats, w = this.w, h = this.h, rt = this.rt!, eyeZ = eye.z;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    const depth = rt.depthTexture;
    for (const k of ["ao", "comp", "final", "hist", "bounce"] as const) {
      m[k].uniforms.tDepth.value = depth;
      m[k].uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
      m[k].uniforms.uEyeZ.value = eyeZ;
      m[k].uniforms.uRange.value.copy(this.range);
    }
    // keep this frame's light for the next one's mirrors, and for the light thrown back in this one
    let stale = false;
    if ((this.keep || this.bounce > 0) && this.histRT) {
      const pe = camera.projectionMatrix.elements;
      const w0 = pe[3] * focus.x + pe[7] * focus.y + pe[11] * focus.z + pe[15];
      if (w0 > 0) {
        stale = !this.histOk || !this.histCam.equals(camera.projectionMatrix) || !this.histEye.equals(eye);
        const u = m.hist.uniforms;
        u.tScene.value = rt.texture; u.tGround.value = this.ground;
        u.uProj.value.copy(camera.projectionMatrix); u.uWK.value = 1 / w0; u.uExposure.value = exposure;
        this.pass(renderer, m.hist, this.histRT);
        this.histCam.copy(camera.projectionMatrix);
        this.histProj.copy(camera.projectionMatrix).multiplyScalar(1 / w0);
        this.histEye.copy(eye);
        this.histOk = true;
      } else this.histOk = false;
    } else this.histOk = false;
    // light thrown back by what the sun is on
    const bouncing = this.bounce > 0 && this.histOk && !!this.bounceRT && !this.aoView;
    if (bouncing) {
      const u = m.bounce.uniforms;
      u.tHist.value = this.histRT!.texture;
      u.uTexel.value.set(1 / w, 1 / h);
      u.uProj.value.copy(camera.projectionMatrix);
      u.uFrame.value = still % 64; u.uExposure.value = exposure;
      this.pass(renderer, m.bounce, this.bounceRT);
    }
    // occlusion
    m.ao.uniforms.uTexel.value.set(1 / w, 1 / h);
    m.ao.uniforms.uProj.value.copy(camera.projectionMatrix);
    m.ao.uniforms.uFrame.value = still % 64;
    this.pass(renderer, m.ao, this.aoRT);
    // bloom: the over-bright light, spread through a chain of halvings
    m.bright.uniforms.tScene.value = rt.texture;
    m.bright.uniforms.uTexel.value.set(0.5 / w, 0.5 / h);
    m.bright.uniforms.uExposure.value = exposure / 0.6;
    this.pass(renderer, m.bright, this.bloom[0]);
    for (let i = 1; i < BLOOM_LEVELS; i++) {
      const src = this.bloom[i - 1];
      m.down.uniforms.tSrc.value = src.texture;
      m.down.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      this.pass(renderer, m.down, this.bloom[i]);
    }
    let small = this.bloom[BLOOM_LEVELS - 1];
    for (let i = BLOOM_LEVELS - 2; i >= 0; i--) {
      m.up.uniforms.tSrc.value = small.texture;
      m.up.uniforms.tAdd.value = this.bloom[i].texture;
      m.up.uniforms.uTexel.value.set(1 / small.width, 1 / small.height);
      this.pass(renderer, m.up, this.bloomUp[i]);
      small = this.bloomUp[i];
    }
    // the city over the ground, toned
    const c = m.comp.uniforms;
    c.tScene.value = rt.texture; c.tGround.value = this.ground; c.tAO.value = this.aoRT!.texture; c.tBloom.value = small.texture;
    c.uTexel.value.set(1 / w, 1 / h);
    c.uExposure.value = exposure;
    c.uFocusD.value = distM;
    c.uAO.value = 0.8 + 0.1 * this.toy;
    // eased from 0.22 (owner, 2026-12-11: "the bloom is probably too much")
    c.uBloom.value = 0.15 / BLOOM_LEVELS;
    c.uAOView.value = this.aoView ? 1 : 0;
    c.tBounce.value = bouncing ? this.bounceRT!.texture : null; c.uBounceK.value = bouncing ? this.bounce : 0;
    c.uEye.value.copy(eye);
    const sk = this.sky;
    c.uSky.value = sk ? 1 : 0;
    if (sk) {
      c.uSunDir.value.copy(sk.sunDir); c.uHaze.value.copy(sk.haze);
      c.uSeed.value = sk.seed; c.uSeason.value = sk.season; c.uSnow.value = sk.snow; c.uTime.value = sk.time; c.uOvercast.value = sk.overcast;
      c.uShore.value = sk.shore;
    }
    this.pass(renderer, m.comp, this.compRT);
    // a view at rest: this frame joins the average of the ones before it
    let shown = this.compRT!.texture;
    if (still > 0 && this.accOk && !this.aoView) {
      const a = m.acc.uniforms;
      a.tCur.value = shown; a.tHist.value = this.acc[0].texture;
      a.uTexel.value.set(1 / w, 1 / h);
      a.uAlpha.value = Math.max(1 / (still + 1), 0.05);
      this.pass(renderer, m.acc, this.acc[1]);
      this.acc.reverse();
      shown = this.acc[0].texture;
    } else if (this.acc.length) {
      // the first frame of a view is the whole of its average
      const a = m.acc.uniforms;
      a.tCur.value = shown; a.tHist.value = shown;
      a.uTexel.value.set(1 / w, 1 / h);
      a.uAlpha.value = 1;
      this.pass(renderer, m.acc, this.acc[0]);
      this.accOk = true;
    }
    // depth of field and the grade, onto the canvas
    const steep = Math.min(1, Math.max(0, (pitch - 0.35) / 0.6));
    const close = Math.min(1, Math.max(0, (2600 - distM) / 2000));
    const f = m.final.uniforms, toy = this.toy;
    f.tFrame.value = shown;
    f.uTexel.value.set(1 / w, 1 / h);
    f.uBlur.value = this.aoView ? 0 : (4.5 + 2.5 * toy) * (h / 1000) * steep * Math.max(close, 0.6 * toy);
    f.uFocus.value = distM;
    f.uToy.value = toy;
    f.uWinter.value = this.winter;
    f.uClarity.value = this.aoView ? 0 : 0.55 - 0.2 * toy;
    f.uGrade.value = this.aoView ? 0 : 1;
    this.pass(renderer, m.final, null);
    renderer.autoClear = auto;
    renderer.setClearColor(this.prevClear, this.prevAlpha);
    return stale;
  }

  private disposeTargets() {
    this.rt?.depthTexture?.dispose(); this.rt?.dispose(); this.ground?.dispose(); this.aoRT?.dispose(); this.compRT?.dispose(); this.histRT?.dispose(); this.bounceRT?.dispose(); this.bounceRT = null;
    this.histRT = null; this.histOk = false;
    for (const a of this.acc) a.dispose();
    this.acc = []; this.accOk = false;
    for (const t of this.bloom) t.dispose();
    for (const t of this.bloomUp) t.dispose();
    this.bloom = []; this.bloomUp = [];
    this.rt = null;
  }
  dispose() { this.disposeTargets(); for (const k of Object.values(this.mats)) k.dispose(); this.quad.geometry.dispose(); }
}
