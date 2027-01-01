// One opaque surface for the distant wood and foliage. Only the crown
// contracts in autumn. Forks stay open against the winter sky and snow.
shader_type spatial;
#include "res://city_light.gdshaderinc"
render_mode cull_disabled;
global uniform float city_season;
global uniform float city_snow;
uniform vec4 leaf : source_color;
uniform vec3 crown;
uniform sampler2D canopy_noise : repeat_enable, filter_linear_mipmap;
varying vec3 shade;
varying vec2 canopy_uv;

void vertex() {
	canopy_uv = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xz / 34.0;
	if (UV.x > 0.5) {
		// Same planting-dependent pigment as the card meshes.
		float form = fract(dot(MODEL_MATRIX[3].xz,vec2(0.3721,0.1277)));
		float offset = (fract(dot(MODEL_MATRIX[3].xz,vec2(0.1831,0.2719)))-0.5)*0.135;
		float turn = smoothstep(0.38, 0.63, city_season + offset);
		float fall = smoothstep(0.62, 0.95, city_season);
		VERTEX = mix(VERTEX, crown, fall);
		vec3 green = leaf.rgb * mix(vec3(1.05,1.15,0.7), vec3(1.0), smoothstep(0.0,0.22,city_season));
		shade = mix(green, vec3(0.46,0.265,0.079), turn) * COLOR.rgb * UV.y;
		shade *= mix(vec3(0.90,0.92,0.94),vec3(1.07,1.04,0.94),form);
		shade = mix(shade,vec3(dot(shade,vec3(0.25,0.62,0.13))),0.20);
	} else {
		shade = mix(vec3(0.095,0.077,0.064), vec3(0.29,0.28,0.27), city_snow * UV.y);
	}
}

void fragment() {
	// Keep the upward lighting on both sides of thin limbs.
	if (!FRONT_FACING) NORMAL = -NORMAL;
	float mottling = texture(canopy_noise, canopy_uv).r;
	vec3 filtered = shade * vec3(0.48,0.58,0.55) * (0.68+0.60*mottling);
	ALBEDO = mix(shade,filtered,UV.x);
	ROUGHNESS = 0.86;
	SPECULAR = 0.18;
	IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
}
