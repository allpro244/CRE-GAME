// The day's light for the materials (photo_look.gd sets it, the same numbers for all): city_air.gdshaderinc with them filled in.
#include "res://city_air.gdshaderinc"
global uniform vec4 day_sun;     // toward it; w how much of a lid the clouds are
global uniform vec4 day_beam;    // a quarter of the sun's light; w see day_sky's `gain`
global uniform vec4 day_low;     // what the air hands on: from below, from the horizon, more toward the sun; the sky's own two
                                 // (day_low.w: haze a metre where no pass lays it over the picture, on Low and Medium; 0 above)
global uniform vec4 day_level;
global uniform vec4 day_side;
global uniform vec4 day_sky_level;
global uniform vec4 day_sky_top;
global uniform vec4 day_dome;    // what the whole sky gives level ground; w how clear the air is

// Cameras draw a clear sky deeper than it measures. Against eight clear photos of New York whose place and lens are known, its
// red lies half as far again under the green as this air has it, and its blue half as far again over it.
vec3 sky_from(vec3 v) {
	vec3 c = day_sky(v, day_sun.xyz, day_beam.rgb, day_sky_level.rgb, day_sky_top.rgb, day_beam.w, day_sun.w, day_dome.w);
	float deeper = 0.5 * day_dome.w;
	return vec3(max(c.r + min(c.r - c.g, 0.0) * deeper, 0.0), c.g, c.b + max(c.b - c.g, 0.0) * deeper);
}

vec3 air_from(vec3 v) {
	return air_glow(v, day_sun.xyz, day_beam.rgb, day_low.rgb, day_level.rgb, day_side.rgb, day_dome.w);
}

// FOG for what is seen to the horizon: the haze between here and there, over what the surface's own FOG `over` says already.
// Above Medium the haze is a pass over the finished picture (city_air.gd) and this adds nothing.
vec4 haze_to(vec3 v, float way, vec4 over) {
	if (day_low.w <= 0.0) return over;
	vec3 air = 1.0 - exp(-day_low.w * way * air_takes(day_dome.w));
	float all = 1.0 - (1.0 - over.a) * (1.0 - air.g);
	return vec4((over.rgb * over.a * (1.0 - air) + air_from(v) * air) / max(all, 0.0001), all);
}

// Where a point of the sea's sheet lies. The sheet ends 20 km out, ten pixels under the true horizon from a skyline's height: its outer
// part is drawn on to 52 km, as far as the camera sees, and falls away with the earth like the far land (far_shore.gd height()).
vec3 sea_out(vec3 at) {
	at.xz *= mix(1.0, 2.6, smoothstep(9000.0, 20000.0, max(abs(at.x), abs(at.z))));
	float off = max(length(at.xz) - 4000.0, 0.0);
	at.y -= 6.7e-8 * off * off;
	return at;
}

// THE SEA. Its waves lean every way, by Cox and Munk's measure (1954, from photographs of the sun's glitter): the mean square
// slope is 0.003 + 0.00512 x the wind in m/s. Where they are smaller than a pixel, more of what one sees of them leans toward
// the eye than away, the more so the flatter the look: so far water mirrors the sky some way up and never the whole of it.
const vec3 SEA_BODY = vec3(0.020, 0.032, 0.024);   // what New York's harbour gives back of the light that goes in: green-grey

// the way such a sheet of small waves faces, seen along `v`: `up` how it lies as a whole, `spread` their mean square slope
vec3 sea_facing(vec3 v, vec3 up, float spread) {
	float flat_look = sqrt(max(1.0 - v.y * v.y, 0.0)) / max(-v.y, 0.002);
	float side = 0.5 * spread;      // each way
	float lean = side * flat_look / (1.0 + 0.8 * sqrt(side) * flat_look);
	return normalize(up - vec3(v.x, 0.0, v.z) * lean * inversesqrt(max(dot(v.xz, v.xz), 1e-4)));
}

float sea_mirror(vec3 v, vec3 n) { return 0.02 + 0.98 * pow(1.0 - clamp(-dot(v, n), 0.0, 1.0), 5.0); }

// the sun on it: every facet that leans the right way flashes; this is the mean of them
vec3 sun_on_sea(vec3 v, float spread) {
	vec3 facet = normalize(day_sun.xyz - v);
	float tilt = dot(facet.xz, facet.xz) / max(0.01, facet.y * facet.y);
	float share = exp(-tilt / spread) / (spread * pow(max(facet.y, 0.1), 4.0));
	float mirror = 0.02 + 0.98 * pow(1.0 - clamp(dot(facet, day_sun.xyz), 0.0, 1.0), 5.0);
	return 4.0 * day_beam.rgb * mirror * share / (4.0 * max(0.1, -v.y));
}

// open water too far off for single waves
vec3 sea_from(vec3 v) {
	vec3 n = sea_facing(v, vec3(0.0, 1.0, 0.0), 0.03);
	vec3 r = reflect(v, n);
	r.y = abs(r.y);
	float m = sea_mirror(v, n);
	vec3 light = 4.0 * day_beam.rgb * day_sun.y + day_dome.rgb;
	return mix(SEA_BODY * light, sky_from(normalize(r)), m) + min(sun_on_sea(v, 0.03), vec3(6.0));
}
