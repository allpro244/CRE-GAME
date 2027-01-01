// The ploughed snow along a kerb (streets.gd _build_banks, built the first time snow lies):
// a strip 1.3 m across the gutter, five rows, whose vertices rise into a lumpy ridge 0.4-0.8 m
// high against the kerb as city_snow comes; grey and gritty on the road side where the
// plough threw it, white on top; flat and discarded without snow.
shader_type spatial;

#include "res://city_light.gdshaderinc"
global uniform float city_snow;
uniform sampler2D noise : filter_linear_mipmap, repeat_enable;
varying float hgt;
varying vec3 wp;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	float s = smoothstep(0.15, 0.6, city_snow);
	float lump = texture(noise, wp.xz / 6.0).r * 0.65 + texture(noise, wp.xz / 1.8 + 0.4).r * 0.35;
	// rising from the road to a crest a little short of the kerb, leaning on the kerb
	float y = UV.y;
	float prof = smoothstep(0.0, 0.72, y) * (1.0 - 0.45 * smoothstep(0.72, 1.0, y));
	hgt = s * prof * (0.4 + 0.5 * smoothstep(0.25, 0.75, lump));
	VERTEX.y += hgt;
}

void fragment() {
	if (city_snow < 0.15) discard;
	// facet normals from the surface itself (the rows are few; the ridge must still shade)
	vec3 n = normalize(cross(dFdx(VERTEX), dFdy(VERTEX)));
	if (dot(n, -VERTEX) < 0.0) n = -n;
	NORMAL = n;
	float g = texture(noise, wp.xz / 0.7).r;
	float g2 = texture(noise, wp.xz / 3.1 + 0.2).r;
	float clean = smoothstep(0.02, 0.42, UV.y + (g2 - 0.5) * 0.3);
	vec3 c = mix(vec3(0.42, 0.4, 0.37), vec3(0.9, 0.91, 0.94), clean);
	// grit and slush thrown up from the road: dark specks, thicker low down
	c *= 1.0 - (1.0 - clean) * smoothstep(0.55, 0.8, g) * 0.45;
	ALBEDO = c;
	ROUGHNESS = mix(0.45, 0.85, clean);
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, 0.0, 1.0);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}
