// The day's light for the materials (photo_look.gd sets it, the same numbers for all): city_air.gdshaderinc with them filled in.
#include "res://city_air.gdshaderinc"
global uniform vec4 day_sun;     // toward it; w how much of a lid the clouds are
global uniform vec4 day_beam;    // a quarter of the sun's light; w see day_sky's `gain`
global uniform vec4 day_low;     // what the air hands on: from below, from the horizon, more toward the sun; the sky's own two
                                 // (day_low.w: haze a metre where no pass lays it over the picture, on Low and Medium, and 0 above;
                                 // day_side.w: how far off it begins there, city_air.gd CLEARED)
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

// its green alone, which a camera draws as it measures
float sky_green(vec3 v) {
	float up = max(v.y, 0.0);
	float c = dot(v, day_sun.xyz);
	float m = air_mass(up);
	float air = CLEAN_AIR.g + HAZE_AIR.g * mix(1.0, 0.358, day_dome.w);
	float through = (air + day_sun.w) * m;
	float past = through - (air + OZONE.g) * air_mass(max(day_sun.y, 0.0));
	past = abs(past) < 0.002 ? 0.002 : past;
	float once = day_beam.g * day_beam.w * m * (CLEAN_AIR.g * 0.75 * (1.0 + c * c) + HAZE_AIR.g * mix(1.0, 0.358, day_dome.w) * 0.95 * air_onward(c)) * (1.0 - exp(-past)) / past;
	return once + mix(day_sky_level.g, day_sky_top.g, 1.0 - exp(-3.0 * up)) * (1.0 - exp(-through));
}

vec3 air_from(vec3 v) {
	return air_glow(v, day_sun.xyz, day_beam.rgb, day_low.rgb, day_level.rgb, day_side.rgb, day_dome.w);
}

// FOG for what is seen to the horizon: the haze between here and there, over what the surface's own FOG `over` says already.
// Above Medium the haze is a pass over the finished picture (city_air.gd) and this adds nothing.
vec4 haze_to(vec3 v, float way, vec4 over) {
	if (day_low.w <= 0.0) return over;
	vec3 air = 1.0 - exp(-day_low.w * max(way - day_side.w, 0.0) * air_takes(day_dome.w));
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
// slope is 0.003 + 0.00512 x the wind in m/s, 0.026 in the light breeze of a fine day. Where they are smaller than a pixel, one sees
// more of those that lean toward the eye, the more so the flatter the look: so far water mirrors a third of the sky, and that
// from 11 degrees up, where a still pond mirrors nearly all of it from the horizon. Both fits below are to the full sum over the slopes
// (Fresnel's law for water, 1.5 to 75 degrees down, slopes of 0.002 to 0.05): within 3 parts in a hundred.
//
// Its two tones are fitted to the water of six clear photos of New York whose place, lens and sun are known, 1 to 39 degrees down:
// olive brown under the eye and a pale grey far out, blue over red from 0.6 to 1.5. The harbour gives back 3 to 4 parts in a hundred
// of the light that goes in, less of the blue (silt, and what the rivers bring from the woods). And looked down on, the sky in it is
// far paler than over it. Far out on a clear day it is blue: two clear photos from the air have a color 22 and 33 strong there (CIELAB,
// L* 47 and 52), hazier ones 4 to 11; with three quarters of the blue taken out it came to 6 on the clearest day, a slate grey.
const vec3 SEA_BODY = vec3(0.0365, 0.0378, 0.0258);
const float SEA_SLOPES = 0.026;
const float SEA_PALE = 0.20;      // how far the blue and the red of the sky in it go to its green; under the eye 0.75 (sea.gdshader)

// how much of the sky waves of mean square slope `spread` mirror, seen at `c`, the cosine to their mean slope's normal
float sea_mirror(float c, float spread) {
	float s = sqrt(spread);
	float still = 1.25 * s / (1.0 + 2.0 * s);
	return 0.02 + 0.98 * pow(1.0 - clamp(c * (1.06 - 0.30 * c) + still * exp(-c / (0.06 + 0.8 * still)), 0.0, 1.0), 5.0);
}

// and which: the sky in direction `r` of a mirror, moved up to where it is as bright as the whole that they mirror
vec3 sea_sky(vec3 r, float spread) {
	float s = sqrt(spread);
	float up = abs(r.y) * (0.84 - 2.45 * s + 0.45 * abs(r.y));
	up = min(sqrt(0.25 * s + up * up), 0.9999);
	return vec3(r.xz * sqrt((1.0 - up * up) / max(dot(r.xz, r.xz), 1e-6)), up).xzy;
}

// How much of what they mirror is not sky but what stands `high` over the water that way, the sine of the angle: houses on the
// shore are drawn out into long soft columns. `up` how far a mirror there would look up (the full sum again, within 4 parts in
// a hundred on the whole).
float sea_hidden(float high, float up, float spread) {
	float s = sqrt(spread);
	float sharp = 1.7 / (s * (1.83 - 1.29 * up));
	return (1.0 - exp(-high * sharp)) / (1.0 + exp((1.04 * up - 0.47 * s - high) * sharp));      // (one power: two apart came to 0 times infinity in calm water)
}

// The sun on them: every facet that leans the right way flashes, and this is the mean of them. `slope` the pixel's own. Of its
// disc the clouds let exp(-day_sun.w) through: none under a closed sky, which so has nothing to flash with.
float sun_on_sea(vec3 v, vec3 sun, vec2 slope, float spread) {
	vec3 facet = normalize(sun - v);
	vec2 lean = -facet.xz / max(facet.y, 0.1) - slope;
	float mirror = 0.02 + 0.98 * pow(1.0 - clamp(dot(facet, sun), 0.0, 1.0), 5.0);
	return exp(-day_sun.w) * min(mirror * exp(-dot(lean, lean) / spread) / (spread * pow(max(facet.y, 0.1), 4.0) * 4.0 * max(0.1, -v.y)), 4.0);
}

// open water too far off for single waves: all of its light
vec3 sea_from(vec3 v) {
	float m = sea_mirror(-v.y, SEA_SLOPES);
	vec3 light = 4.0 * day_beam.rgb * day_sun.y + day_dome.rgb;
	vec3 sky = sky_from(sea_sky(vec3(v.x, -v.y, v.z), SEA_SLOPES));
	return SEA_BODY * (1.0 - m) * light + m * mix(sky, sky.ggg, SEA_PALE)
		+ 4.0 * day_beam.rgb * min(sun_on_sea(v, day_sun.xyz, vec2(0.0), SEA_SLOPES), 2.0);
}
