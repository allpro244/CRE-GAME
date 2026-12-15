// Ground surfaces for streets.gd: textured paving with variation that does not tile
// (large and middle-scale tone from noise), and on carriageways repair patches and
// sealed cracks; procedural grass and sand. World-space UVs (x, z), metres.
shader_type spatial;

uniform sampler2D tex_diff : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_nor : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_arm : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D noise : filter_linear_mipmap, repeat_enable;
uniform sampler2D patch_tex : filter_linear_mipmap, repeat_enable;
uniform float tex_m = 4.0;
uniform vec4 tint : source_color = vec4(1.0);
uniform float var_amt = 0.3;
uniform float road = 0.0;
uniform float grass = 0.0;
uniform float sand = 0.0;
uniform float stain = 0.0;

varying vec3 wp;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

float hash(vec2 p) {
	return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void fragment() {
	vec2 uv = wp.xz / tex_m;
	float n1 = texture(noise, wp.xz / 210.0).r;
	float n2 = texture(noise, wp.xz / 27.0 + 0.37).r;
	float n3 = texture(noise, wp.xz / 4.0 + 0.71).r;
	vec3 col;
	float rough = 0.9;
	float ao = 1.0;
	if (grass > 0.5) {
		// two greens and some dry straw, mottled at three scales, with mown bands
		vec3 g1 = tint.rgb;
		vec3 g2 = tint.rgb * vec3(0.75, 0.9, 0.7);
		vec3 dry = vec3(0.5, 0.47, 0.28);
		col = mix(g1, g2, smoothstep(0.35, 0.65, n2));
		col = mix(col, dry, smoothstep(0.62, 0.85, n1) * 0.35);
		col *= 0.88 + 0.24 * n3;
		col *= 1.0 + 0.05 * sign(sin(wp.x * 0.7 + wp.z * 0.25));
		rough = 0.95;
		NORMAL_MAP = vec3(0.5 + (n3 - 0.5) * 0.3, 0.5 + (n2 - 0.5) * 0.3, 1.0);
	} else if (sand > 0.5) {
		float rip = sin(wp.x * 1.3 + wp.z * 0.4 + n2 * 9.0);
		col = tint.rgb * (0.92 + 0.1 * n3 + 0.03 * rip);
		col = mix(col, col * 0.85, smoothstep(0.55, 0.8, n1) * 0.5);
		rough = 0.95;
		NORMAL_MAP = vec3(0.5 + rip * 0.06, 0.5, 1.0);
	} else {
		col = texture(tex_diff, uv).rgb * tint.rgb;
		vec3 arm = texture(tex_arm, uv).rgb;
		ao = arm.r;
		rough = arm.g;
		NORMAL_MAP = texture(tex_nor, uv).rgb;
	}
	col *= 1.0 + (n1 - 0.5) * var_amt + (n2 - 0.5) * var_amt * 0.5;
	if (road > 0.5) {
		// repair patches: a rectangle in some cells of a 9 x 5.5 m grid, fresh tar or old
		vec2 g = wp.xz / vec2(9.0, 5.5);
		vec2 id = floor(g);
		vec2 f = fract(g);
		float h = hash(id);
		vec2 sz = vec2(0.25 + 0.6 * hash(id + 3.1), 0.25 + 0.6 * hash(id + 7.7));
		vec2 o = vec2(hash(id + 1.3), hash(id + 2.9)) * (1.0 - sz);
		vec2 e = min(f - o, o + sz - f);
		float inside = step(0.0, min(e.x, e.y));
		if (h < 0.1) { col = mix(col, col * 0.62, inside); rough = mix(rough, 0.7, inside); }
		else if (h < 0.15) { col = mix(col, col * 1.15 + 0.02, inside); }
		// sealed cracks: thin dark lines along noise iso-lines
		float pn = texture(patch_tex, wp.xz / 36.0).r;
		float crack = 1.0 - smoothstep(0.0, 0.006, abs(pn - 0.5));
		crack *= smoothstep(0.4, 0.6, texture(noise, wp.xz / 60.0 + 0.5).r);
		col = mix(col, vec3(0.04), crack * 0.75);
		rough = mix(rough, 0.45, crack * 0.75);
	}
	if (stain > 0.5) {
		// gum spots and old stains on a footway
		float sp = texture(noise, wp.xz / 1.3 + 0.11).r;
		col *= 1.0 - smoothstep(0.7, 0.76, sp) * 0.25;
		col *= 1.0 - smoothstep(0.6, 0.8, n2) * 0.12;
	}
	ALBEDO = col;
	ROUGHNESS = rough;
	AO = ao;
}
