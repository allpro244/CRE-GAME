// THE SKY AND THE AIR OF A NEW YORK DAY, from one and the same air: what lights the shade (city_light.gd), what one sees
// overhead (sky.gdshader), what stands between here and there (city_air.gd) and what glass and water mirror. photo_look.gd has
// the numbers. The sun's light once scattered is worked out here; what the air hands on after that comes from tables of the
// full sum over all directions. Haze throws light mostly onwards (Henyey-Greenstein, g 0.65), clean air evenly (Rayleigh).
// Units: a white wall square to a light of 1 looks 1 bright.
const vec3 CLEAN_AIR = vec3(0.062, 0.097, 0.192);   // how much of a beam straight up is lost to the air itself: red, green, blue
const vec3 HAZE_AIR = vec3(0.153, 0.182, 0.237);    // and to New York's haze, 24 km of visibility; of the clearest hours 0.36 as much
const vec3 OZONE = vec3(0.030, 0.024, 0.003);

float air_onward(float c) { return 0.5775 * pow(max(1.4225 - 1.3 * c, 0.05), -1.5); }

// how much air a look at this height goes through, 1 straight up
float air_mass(float up) { return inversesqrt(up * up + 0.0025); }

// The sky from direction `v`, up. `beam` a quarter of the sun's light, `level` and `top` what the air hands on at the horizon
// and overhead, `gain` the share of the single scattering that the measurements leave, `deck` how thick a lid of cloud lies on
// it, `clear` 0 for the middle of New York's clear hours and 1 for the clearest (photo_look.gd AIRS).
vec3 day_sky(vec3 v, vec3 sun, vec3 beam, vec3 level, vec3 top, float gain, float deck, float clear) {
	vec3 haze = HAZE_AIR * mix(1.0, 0.358, clear);
	float up = max(v.y, 0.0);
	float c = dot(v, sun);
	float m = air_mass(up);
	vec3 through = (CLEAN_AIR + haze + deck) * m;
	vec3 past = through - (CLEAN_AIR + haze + OZONE) * air_mass(max(sun.y, 0.0));
	past = mix(past, vec3(0.002), lessThan(abs(past), vec3(0.002)));
	vec3 once = beam * gain * m * (CLEAN_AIR * 0.75 * (1.0 + c * c) + haze * 0.95 * air_onward(c)) * (1.0 - exp(-past)) / past;
	return once + mix(level, top, 1.0 - exp(-3.0 * up)) * (1.0 - exp(-through));
}

// The light of the air itself from direction `v` (from the eye outwards), for all the light that so much air takes away: bright
// toward the sun, half as bright away from it, dim looking down, where what it hands on comes up from the streets. `low` what
// comes from straight below, `level` from the horizon on the side away from the sun, `side` what the sunward side has more.
//
// Cameras draw it cooler than it measures, as they do the sky (day_light.gdshaderinc): in eight clear photos of New York the haze
// over the horizon is blue-grey, by the evening's low sun too, where worked out like this alone it is cream.
vec3 air_drawn(vec3 beam) { return vec3(0.90, 1.0, 1.0) * mix(vec3(1.0), beam.g / beam, 0.10); }

vec3 air_glow(vec3 v, vec3 sun, vec3 beam, vec3 low, vec3 level, vec3 side, float clear) {
	float clean = mix(0.07, 0.24, clear);      // the clean air's part of it
	float c = dot(v, sun);
	float toward = max(dot(v.xz, sun.xz) * inversesqrt(max(dot(v.xz, v.xz) * dot(sun.xz, sun.xz), 1e-6)), 0.0);
	return air_drawn(beam) * (beam * ((1.0 - clean) * 0.95 * air_onward(c) + clean * 0.75 * (1.0 + c * c)) + mix(low, level + side * toward * toward, exp(2.7 * min(v.y, 0.0))));
}

// how fast each colour goes on its way, against green: small particles take more blue than red, clean air still more so
vec3 air_takes(float clear) { return mix(vec3(0.83, 1.0, 1.35), vec3(0.79, 1.0, 1.46), clear); }
