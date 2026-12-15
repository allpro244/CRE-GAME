// The crowd (people.gd), skinned on the GPU. The meshes and clips come from
// blender/people_kit.py (assets/life/people.bin): each vertex carries its four bones
// (CUSTOM0) and weights (CUSTOM1); `anim` holds every clip's bone matrices, one row a
// frame, three texels (the rows of a 3x4 matrix) a bone. UV = (side, part): part 3 bag,
// 4 phone, 5 umbrella, 6 long hair, 7 skirt, 8 backpack, 10 short hair may be hidden per
// person. UV2.x = whose colour a part wears (people_kit.py: TOP .. SLEEVE).
// INSTANCE_CUSTOM.rgb = the top's colour; .a = the seed (0..1), + 2 standing, + 4 talking.
// city_wet (atmosphere.gd's global): in the rain most walkers carry an umbrella.
shader_type spatial;
render_mode cull_back;

global uniform float city_wet;
uniform sampler2D anim : filter_nearest;
uniform bool fem = false;
uniform int clip_start[6];
uniform int clip_len[6];

varying flat vec3 top_col;
varying flat float seed;
varying flat float region;
varying float rest_y;          // the rest pose's height: the waistband and collar decided per pixel

float hash(float p) { return fract(sin(p * 127.1 + 3.7) * 43758.5453); }
vec3 srgb(vec3 c) { return pow(c, vec3(2.2)); }

mat4 bone(int b, int row) {
	vec4 r0 = texelFetch(anim, ivec2(b * 3, row), 0);
	vec4 r1 = texelFetch(anim, ivec2(b * 3 + 1, row), 0);
	vec4 r2 = texelFetch(anim, ivec2(b * 3 + 2, row), 0);
	return mat4(vec4(r0.x, r1.x, r2.x, 0.0), vec4(r0.y, r1.y, r2.y, 0.0), vec4(r0.z, r1.z, r2.z, 0.0), vec4(r0.w, r1.w, r2.w, 1.0));
}

void vertex() {
	top_col = INSTANCE_CUSTOM.rgb;
	float a = INSTANCE_CUSTOM.a;
	bool talking = a >= 4.0;
	bool standing = a >= 2.0;
	float ph = fract(a);
	seed = ph;
	region = UV2.x;
	rest_y = VERTEX.y / (fem ? 0.95 : 1.0);
	// who they are, from the seed (people.gd uses the same seed for the build and pace)
	bool skirt = fem && hash(ph * 2.3) < 0.45;
	bool long_hair = fem ? hash(ph * 4.1) < 0.72 : hash(ph * 4.1) < 0.07;
	bool bag = hash(ph * 8.9) < (fem ? 0.4 : 0.18);
	bool pack = !bag && hash(ph * 9.7) < 0.18;
	bool umbrella = !standing && city_wet > 0.35 && hash(ph * 12.1) < 0.75;
	bool phone = !umbrella && !talking && hash(ph * 13.3) < (standing ? 0.4 : 0.14);
	float part = UV.y;
	bool hide = (part > 2.5 && part < 3.5 && !bag) || (part > 3.5 && part < 4.5 && !phone)
		|| (part > 4.5 && part < 5.5 && !umbrella) || (part > 5.5 && part < 6.5 && !long_hair)
		|| (part > 6.5 && part < 7.5 && !skirt) || (part > 7.5 && part < 8.5 && !pack)
		|| (part > 9.5 && long_hair);
	// the clip and where in it: a walk cycle is two steps, ~1.44 m; the pace is people.gd's
	int clip = standing ? (talking ? 4 : (phone ? 5 : 3)) : (umbrella ? 2 : (phone ? 1 : 0));
	float pace = 1.1 + 0.45 * fract(ph * 7.0);
	float rate = standing ? (talking ? 0.22 : 0.12) : pace / 1.44;
	int n = clip_len[clip];
	float f = fract(TIME * rate + ph * 5.0) * float(n);
	int f0 = int(floor(f));
	int f1 = (f0 + 1) % n;
	float t = fract(f);
	int r0 = clip_start[clip] + f0;
	int r1 = clip_start[clip] + f1;
	vec4 v = vec4(VERTEX, 1.0);
	vec3 p = vec3(0.0);
	vec3 nn = vec3(0.0);
	for (int k = 0; k < 4; k++) {
		float w = CUSTOM1[k];
		if (w <= 0.0) continue;
		int b = int(CUSTOM0[k] + 0.5);
		mat4 m = bone(b, r0) * (1.0 - t) + bone(b, r1) * t;
		p += w * (m * v).xyz;
		nn += w * (mat3(m) * NORMAL);
	}
	// people are not all one height or one build
	float hs = 0.93 + 0.12 * hash(ph * 3.7);
	float ws = 0.92 + 0.18 * hash(ph * 5.3);
	VERTEX = hide ? vec3(0.0, 1.0, 0.0) : p * vec3(ws, 1.0, ws) * hs;
	NORMAL = normalize(nn);
}

void fragment() {
	int r = int(region + 0.5);
	// the trunk's edges run level: the waistband at 0.985 m, the collar at 1.465 m (rest pose)
	if (r == 0 || r == 1) r = rest_y < 0.985 ? 1 : (rest_y > 1.465 ? 2 : 0);
	else if (r == 2 && rest_y > 1.36 && rest_y < 1.465) r = 0;
	vec3 c = vec3(0.5);
	float rough = 0.85;
	float sh = 0.5;
	// skin: six tones across the range
	float rs = hash(seed * 5.1);
	vec3 skin = srgb(rs < 0.17 ? vec3(0.96, 0.8, 0.69) : (rs < 0.34 ? vec3(0.9, 0.72, 0.6) : (rs < 0.5 ? vec3(0.78, 0.58, 0.44)
		: (rs < 0.67 ? vec3(0.63, 0.45, 0.32) : (rs < 0.84 ? vec3(0.45, 0.31, 0.22) : vec3(0.3, 0.2, 0.15))))));
	if (r == 0) {
		c = top_col; rough = 0.8;
	} else if (r == 12) {
		// long sleeves mostly; short sleeves show the arm
		c = hash(seed * 15.7) < 0.75 ? top_col : skin;
	} else if (r == 1) {
		float b = hash(seed * 11.3);
		c = srgb(b < 0.3 ? vec3(0.27, 0.35, 0.5) : (b < 0.52 ? vec3(0.08) : (b < 0.68 ? vec3(0.3, 0.3, 0.32)
			: (b < 0.8 ? vec3(0.66, 0.6, 0.45) : (b < 0.92 ? vec3(0.12, 0.15, 0.27) : vec3(0.55, 0.2, 0.22))))));
	} else if (r == 2) {
		c = skin; rough = 0.55; sh = 0.35;
	} else if (r == 3) {
		float h = hash(seed * 7.7);
		c = srgb(h < 0.3 ? vec3(0.05, 0.04, 0.04) : (h < 0.55 ? vec3(0.17, 0.11, 0.07) : (h < 0.72 ? vec3(0.33, 0.22, 0.13)
			: (h < 0.84 ? vec3(0.72, 0.6, 0.38) : (h < 0.94 ? vec3(0.6, 0.6, 0.6) : vec3(0.45, 0.18, 0.08))))));
		rough = 0.45; sh = 0.6;
	} else if (r == 4) {
		float s = hash(seed * 17.9);
		c = srgb(s < 0.45 ? vec3(0.06) : (s < 0.75 ? vec3(0.28, 0.17, 0.1) : vec3(0.88, 0.88, 0.86)));
		rough = 0.5;
	} else if (r == 5) {
		c = srgb(hash(seed * 19.1) < 0.5 ? vec3(0.36, 0.2, 0.1) : vec3(0.08)); rough = 0.5;
	} else if (r == 6) {
		c = srgb(hash(seed * 21.3) < 0.5 ? vec3(0.1, 0.12, 0.16) : vec3(0.35, 0.1, 0.08));
	} else if (r == 7) {
		c = vec3(0.01); rough = 0.2;
	} else if (r == 8) {
		float u = hash(seed * 23.9);
		c = srgb(u < 0.6 ? vec3(0.04) : (u < 0.8 ? vec3(0.08, 0.1, 0.25) : vec3(0.55, 0.1, 0.1))); rough = 0.4;
	} else if (r == 9) {
		c = vec3(0.3); rough = 0.3;
	} else if (r == 10) {
		c = vec3(0.02); rough = 0.15;
	} else if (r == 11) {
		c = skin * vec3(0.85, 0.62, 0.6);
	}
	ALBEDO = c;
	ROUGHNESS = rough;
	SPECULAR = sh;
}
