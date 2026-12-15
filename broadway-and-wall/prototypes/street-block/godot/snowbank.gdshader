// The ploughed snow along a kerb (streets.gd _snowbank): a strip across the gutter whose
// vertices rise into a lumpy ridge against the kerb as city_snow comes, white with grey
// grime on the road side; flat and discarded without snow.
shader_type spatial;

global uniform float city_snow;
uniform sampler2D noise : filter_linear_mipmap, repeat_enable;
varying float hgt;

void vertex() {
	float s = smoothstep(0.15, 0.6, city_snow);
	float lump = texture(noise, vec2(UV.x / 7.0, 0.3)).r * 0.7 + texture(noise, vec2(UV.x / 1.9, 0.7)).r * 0.3;
	// a ridge peaking a little short of the kerb
	float prof = sin(clamp(UV.y * 1.15, 0.0, 1.0) * 3.14159);
	hgt = s * prof * (0.18 + 0.35 * lump);
	VERTEX.y += hgt;
}

void fragment() {
	if (city_snow < 0.15) discard;
	float n = texture(noise, UV * vec2(0.5, 2.0)).r;
	vec3 c = mix(vec3(0.62, 0.6, 0.56), vec3(0.9, 0.91, 0.94), smoothstep(0.1, 0.7, UV.y + n * 0.2));
	ALBEDO = c;
	ROUGHNESS = 0.8;
}
