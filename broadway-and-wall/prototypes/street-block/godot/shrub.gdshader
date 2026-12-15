// Clipped shrubs (street kit planter, plaza planter): a mass of small leaves, read from the
// world position at two scales: leaf-sized mottling and dark gaps between them, a bumpy
// normal, the colour from the part's own green (two greens per shrub), with the season.
shader_type spatial;

uniform vec4 green : source_color = vec4(0.17, 0.3, 0.12, 1.0);
uniform sampler2D noise : filter_linear_mipmap, repeat_enable;
global uniform float city_season;
varying vec3 wp;
varying vec3 wn;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wn = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

float tri(vec3 p, float s) {
	vec3 w = abs(wn);
	w /= (w.x + w.y + w.z);
	return texture(noise, p.yz / s).r * w.x + texture(noise, p.xz / s).r * w.y + texture(noise, p.xy / s).r * w.z;
}

void fragment() {
	float leaf = tri(wp, 0.09);
	float big = tri(wp + 0.37, 0.6);
	vec3 c = green.rgb * (0.65 + 0.6 * leaf) * (0.85 + 0.3 * big);
	c = mix(c, c * vec3(1.15, 1.05, 0.7), smoothstep(0.5, 0.8, city_season) * 0.5);
	float gap = smoothstep(0.42, 0.3, leaf);
	c *= 1.0 - gap * 0.55;
	ALBEDO = c;
	ROUGHNESS = 0.85;
	NORMAL_MAP = vec3(0.5 + dFdx(leaf) * 6.0, 0.5 + dFdy(leaf) * 6.0, 1.0);
	NORMAL_MAP_DEPTH = 1.5;
	BACKLIGHT = vec3(0.08, 0.12, 0.04);
}
