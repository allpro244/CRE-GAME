/**
 * THE SKY AND THE FAR SHORE (Ultra, drawn by frame.ts behind the city).
 *
 * Tipped toward the horizon the camera used to find a flat graded band and
 * nothing in it: the island stood in a void. This paints, by the direction
 * each pixel looks in, what is out there:
 *
 *  - the air: the haze the far city already fades into at the horizon, the
 *    blue of the open sky above it, warmer toward the sun's side;
 *  - banks of cumulus standing along the horizon, lit from the sun's side,
 *    filling in as the weather closes;
 *  - the far shore: two ridges of a mainland across the water on the
 *    landward side of the island (which side, and its profile, come from the
 *    city's seed), greyed by the air between, white under snow.
 *
 * The map camera only ever sees the lowest ten degrees or so of the sky, so
 * this is a picture of the horizon rather than of the whole dome. Colours are
 * as displayed (the haze colour is the one the city's own aerial perspective
 * uses, so the far city, the sea and the sky meet in the same air).
 *
 * Looks only: shape parameters set by eye on review shots; nothing here is
 * read by the engine.
 */
import * as THREE from "three";

export type SkyState = {
  /** Toward the sun (x east, y north, z up). */
  sunDir: THREE.Vector3;
  /** The haze colour, as displayed. */
  haze: THREE.Vector3;
  /** The city's seed: where the mainland lies and its profile. */
  seed: number;
  /** 0 in leaf .. 1 midwinter: the far hills go from green to brown. */
  season: number;
  /** Snow lying, 0..1. */
  snow: number;
  /** Seconds, for the drift of the cloud banks. */
  time: number;
  /** 0 clear .. 1 overcast. */
  overcast: number;
  /** How much far shore there is: 1 a hilly mainland, ~0.25 a low built-up shore. */
  shore: number;
};

export const SKY_GLSL = `
uniform vec3 uSunDir;
uniform vec3 uHaze;
uniform float uSeed, uSeason, uSnow, uTime, uOvercast, uShore;
float sHash(vec2 p) { p = 50.0 * fract(p * 0.3183099 + vec2(0.71, 0.113)); return fract(p.x * p.y * (p.x + p.y)); }
float sNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(sHash(i), sHash(i + vec2(1.0, 0.0)), u.x), mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float sFbm(vec2 p) { return 0.5 * sNoise(p) + 0.25 * sNoise(p * 2.03 + 7.1) + 0.125 * sNoise(p * 4.1 + 3.7) + 0.0625 * sNoise(p * 8.3 + 1.9); }
// noise round the compass with no seam at north: sampled on a circle
float ring(float az, float freq, float off) { return sFbm(vec2(cos(az), sin(az)) * freq + off); }
// rgb as displayed, a = how much of the pixel this replaces
vec4 skyAndShore(vec3 r) {
  float el = asin(clamp(r.z, -1.0, 1.0));
  float az = atan(r.y, r.x);
  // below the horizon only the sliver past the edge of the drawn sea
  float cover = r.z >= 0.0 ? 1.0 : smoothstep(22000.0, 29000.0, -uEyeZ / min(r.z, -1e-5));
  if (cover <= 0.0) return vec4(0.0);
  float aa = max(fwidth(el), 1e-5);
  vec2 rs = normalize(r.xy + 1e-6), ss = normalize(uSunDir.xy + 1e-6);
  float toSun = dot(rs, ss);
  // the air
  vec3 zen = mix(vec3(0.27, 0.51, 0.78), vec3(0.47, 0.53, 0.58), uOvercast);
  float up = clamp(el / 0.62, 0.0, 1.0);
  vec3 sky = mix(uHaze, zen, pow(up, 0.6));
  sky += vec3(0.10, 0.065, 0.02) * pow(max(toSun, 0.0), 5.0) * (1.0 - up) * (1.0 - uOvercast);
  // cumulus banked along the horizon: flat bases, billowed tops
  {
    float drift = uTime * 0.0012;
    float bank = ring(az + drift, 2.6, uSeed * 0.37);
    float top = 0.03 + 0.11 * smoothstep(0.42 - 0.3 * uOvercast, 0.78, bank);
    float billow = sFbm(vec2(az * 22.0 + drift * 9.0, el * 60.0) + uSeed);
    float body = smoothstep(top, top * 0.45, el + (billow - 0.5) * 0.035) * smoothstep(0.006, 0.02, el);
    body *= smoothstep(0.4 - 0.32 * uOvercast, 0.62 - 0.3 * uOvercast, bank + (billow - 0.5) * 0.3);
    // lit on the sun's side and on top, blue-grey underneath
    float lit = clamp(0.55 + 0.3 * toSun + 2.2 * (el / max(top, 0.01) - 0.5) + (billow - 0.5) * 0.6, 0.0, 1.0);
    vec3 cl = mix(mix(vec3(0.66, 0.71, 0.79), vec3(0.985, 0.97, 0.94), lit), vec3(0.6, 0.63, 0.67), uOvercast * 0.7);
    // the far ones stand in the same air as everything else
    cl = mix(cl, uHaze, 0.38 * (1.0 - smoothstep(0.02, 0.12, el)) + 0.12);
    sky = mix(sky, cl, body * 0.92);
  }
  // the mainland: on one side of the compass, tapering to nothing at its ends
  if (uShore > 0.0) {
    float a0 = uSeed * 2.399963;
    float side = smoothstep(-0.25, 0.35, cos(az - a0) + 0.45 * (ring(az, 1.3, uSeed) - 0.5)) * uShore;
    side = max(side, 0.22 * uShore * smoothstep(0.3, 0.6, ring(az, 2.1, uSeed + 9.0)));
    vec3 green = mix(vec3(0.33, 0.43, 0.30), vec3(0.44, 0.40, 0.31), uSeason);
    green = mix(green, vec3(0.90, 0.92, 0.95), uSnow * 0.85);
    // the far ridge, most of the way to the colour of the air
    float h1 = side * (0.006 + 0.030 * ring(az, 5.5, uSeed * 1.7) + 0.006 * ring(az, 23.0, uSeed));
    vec3 c1 = mix(green * vec3(0.8, 0.95, 1.15), uHaze, 0.62);
    sky = mix(sky, c1, smoothstep(h1 + aa, h1 - aa, el) * step(0.0005, h1));
    // the near ridge: lower, darker, its shade side away from the sun
    float n2 = ring(az, 11.0, uSeed * 3.1);
    float h2 = side * (0.003 + 0.015 * n2 + 0.003 * ring(az, 47.0, uSeed));
    float slope = ring(az + 0.01, 11.0, uSeed * 3.1) - n2;
    vec3 c2 = green * (0.82 + 0.5 * clamp(slope * 30.0 * sign(toSun + 0.2), -0.3, 0.3) + 0.25 * (el / max(h2, 1e-4)));
    c2 = mix(c2, uHaze, 0.36);
    sky = mix(sky, c2, smoothstep(h2 + aa, h2 - aa, el) * step(0.0005, h2));
    // the far waterline: a pale strand
    sky = mix(sky, mix(vec3(0.86, 0.84, 0.76), uHaze, 0.5), smoothstep(0.0016 + aa, 0.0016 - aa, el) * step(0.0005, h2) * 0.7);
  }
  if (r.z < 0.0) sky = mix(vec3(0.42, 0.56, 0.68), uHaze, 0.45);
  return vec4(sky, cover);
}`;
