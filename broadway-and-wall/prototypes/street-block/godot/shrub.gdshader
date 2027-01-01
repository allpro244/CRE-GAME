// Clipped shrubs (street kit planter, plaza planter): a mass of small leaves, read from the
// world position at two scales: leaf-sized mottling and dark gaps between them, a bumpy
// normal, the colour from the part's own green (two greens per shrub), with the season.
shader_type spatial;
#include "res://city_light.gdshaderinc"

uniform vec4 green : source_color = vec4(0.17, 0.3, 0.12, 1.0);
uniform sampler2D noise : filter_linear_mipmap, repeat_enable;
global uniform float city_season;
uniform bool fir = false;
varying float exposure;
varying vec3 wp;
varying vec3 wn;

void vertex() {
	exposure = 1.0;
	if (fir) {
		// Boughs are separate closed sprays. Stagger the tips without
		// moving their shared attachments at the trunk. Every tier keeps
		// the original material split, including its shaded underside.
		vec2 p = VERTEX.xz;
		float spread = length(p);
		float seed = fract(dot(MODEL_MATRIX[3].xz,vec2(0.2757,0.3171)));
		float limb = sin(dot(VERTEX,vec3(7.14,5.37,3.16))+seed*26.0);
		float reach = smoothstep(0.0,1.4,spread);
		VERTEX.xz *= 0.96 + 0.11*limb + 0.28*(seed-0.5);
		VERTEX.y += reach*(0.13*limb-0.036*spread);
		// Upper shoots and outer branch tips catch the light.
		exposure = 0.65 + 0.27*smoothstep(1.0,8.5,VERTEX.y) + 0.28*reach;
		NORMAL = normalize(mix(NORMAL,normalize(vec3(p.x,1.0,p.y)),0.36));
	}
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wn = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

float tri(vec3 p, float s) {
	vec3 w = abs(wn);
	w /= (w.x + w.y + w.z);
	return texture(noise, p.yz / s).r * w.x + texture(noise, p.xz / s).r * w.y + texture(noise, p.xy / s).r * w.z;
}

void fragment() {
	// Keep fine needle noise out of the distance. The coarser layer
	// tracks groups of shoots at the map camera.
	float leaf = tri(wp, fir ? 0.55 : 0.09);
	float big = tri(wp + 0.37, fir ? 6.0 : 0.6);
	vec3 c = green.rgb * (0.65 + 0.6 * leaf) * (0.85 + 0.3 * big);
	c = mix(c, c * vec3(1.15, 1.05, 0.7), smoothstep(0.5, 0.8, city_season) * 0.5);
	float gap = smoothstep(0.42, 0.3, leaf);
	c *= 1.0 - gap * 0.55;
	if (fir) {
		// The dense, permanently green interior is more neutral than
		// the growing tips. Avoid near-black cones in heavy shadow.
		c = mix(c,vec3(dot(c,vec3(0.24,0.60,0.16))),0.23);
		float pigment = fract(dot(MODEL_MATRIX[3].xz,vec2(0.31,0.147)));
		c *= mix(vec3(0.84,0.93,1.12),vec3(1.06,1.04,0.83),pigment);
		c *= exposure*(1.04+0.73*(big-0.5));
	}
	ALBEDO = c;
	ROUGHNESS = 0.85;
	NORMAL_MAP = vec3(0.5 + dFdx(leaf) * 6.0, 0.5 + dFdy(leaf) * 6.0, 1.0);
	NORMAL_MAP_DEPTH = fir ? 0.48 : 1.5;
	BACKLIGHT = vec3(0.08, 0.12, 0.04);
	IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
}
