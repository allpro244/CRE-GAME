// Diamond plate (streets: cellar doors, utility covers): worn steel with raised lozenges in
// a herringbone, polished where feet go, rust in the low corners.
shader_type spatial;
#include "res://city_light.gdshaderinc"

uniform sampler2D noise : filter_linear_mipmap, repeat_enable;
varying vec3 wp;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 q = wp.xz / 0.035;
	vec2 cell = floor(q);
	vec2 f = fract(q) - 0.5;
	// alternate the lozenge's direction cell by cell
	float flip = mod(cell.x + cell.y, 2.0) * 2.0 - 1.0;
	vec2 r = vec2(f.x + f.y * flip, f.x * flip - f.y) * 0.7071;
	float loz = 1.0 - smoothstep(0.08, 0.13, abs(r.y)) * 1.0;
	loz *= 1.0 - smoothstep(0.26, 0.32, abs(r.x));
	float n = texture(noise, wp.xz / 1.3).r;
	vec3 steel = vec3(0.4, 0.41, 0.42) * (0.8 + 0.3 * n);
	vec3 col = mix(steel * 0.75, steel * 1.25, loz);
	float rust = smoothstep(0.62, 0.8, texture(noise, wp.xz / 0.4 + 0.3).r);
	col = mix(col, vec3(0.32, 0.18, 0.1), rust * 0.5 * (1.0 - loz));
	ALBEDO = col;
	METALLIC = 0.75;
	ROUGHNESS = mix(0.55, 0.3, loz);
	NORMAL_MAP = vec3(0.5 + dFdx(loz) * 2.0, 0.5 + dFdy(loz) * 2.0, 1.0);
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, METALLIC, 1.0);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}
