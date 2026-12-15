// The harbour, the shallows, creeks and ponds (streets.gd): two drifting wave normals at
// different scales, a deep-to-shallow tone that wanders, low roughness so the sky and the
// city reflect (SSR on the high tier). Opaque: no sorting, cheap.
shader_type spatial;

uniform sampler2D wave_a : hint_normal, filter_linear_mipmap, repeat_enable;
uniform sampler2D wave_b : hint_normal, filter_linear_mipmap, repeat_enable;
uniform sampler2D foam_noise : filter_linear_mipmap, repeat_enable;
uniform vec4 deep : source_color = vec4(0.04, 0.14, 0.19, 1.0);
uniform vec4 shallow : source_color = vec4(0.09, 0.27, 0.3, 1.0);
uniform float chop = 0.55;

varying vec3 wp;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 p = wp.xz;
	vec3 na = texture(wave_a, p / 46.0 + TIME * vec2(0.011, 0.006)).rgb * 2.0 - 1.0;
	vec3 nb = texture(wave_b, p / 13.0 - TIME * vec2(0.009, -0.014)).rgb * 2.0 - 1.0;
	vec3 nc = texture(wave_a, p / 4.5 + TIME * vec2(-0.02, 0.017)).rgb * 2.0 - 1.0;
	vec3 n = normalize(vec3(na.xy + nb.xy * 0.8 + nc.xy * 0.4, na.z * nb.z * nc.z));
	NORMAL_MAP = n * 0.5 + 0.5;
	NORMAL_MAP_DEPTH = chop;
	float big = texture(foam_noise, p / 420.0).r;
	float mid = texture(foam_noise, p / 60.0 + 0.3).r;
	vec3 col = mix(deep.rgb, shallow.rgb, smoothstep(0.3, 0.75, big) * 0.8 + (mid - 0.5) * 0.2);
	// a little light scattered back through the wave crests
	float crest = clamp(na.x * 0.5 + nb.y * 0.5, 0.0, 1.0);
	col += shallow.rgb * crest * 0.25;
	ALBEDO = col;
	ROUGHNESS = 0.04;
	METALLIC = 0.0;
	SPECULAR = 0.65;
}
