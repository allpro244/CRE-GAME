// People (people.gd): who each one is and how they walk, all decided here from one seed.
// The mesh (blender/life_kit.py "person") marks whose colour a part wears by vertex-colour
// alpha (1 top, 0.75 bottoms, 0.5 skin, 0.25 hair, 0 its own rgb), its side by UV.x and
// what it is by UV.y: 0 body, 1 leg, 2 arm, 3 shoulder bag, 4 phone, 5 umbrella,
// 6 long hair, 7 skirt, 8 backpack, 9 coat, 10 short hair.
// INSTANCE_CUSTOM.rgb = the top's colour, .a = the seed (0..1) + 2 for someone standing.
// wet: the weather's city_wet (atmosphere.gd), copied in by life.gd; in the rain most
// people carry an umbrella.
shader_type spatial;
render_mode cull_back;

uniform float wet = 0.0;

varying vec4 vc;
varying vec3 top_col;
varying float seed;
varying float bottoms;

float hash(float p) { return fract(sin(p * 127.1 + 3.7) * 43758.5453); }

vec3 srgb(vec3 c) { return pow(c, vec3(2.2)); }

void vertex() {
	vc = COLOR;
	top_col = INSTANCE_CUSTOM.rgb;
	float a = INSTANCE_CUSTOM.a;
	bool standing = a >= 2.0;
	float ph = fract(a);
	seed = ph;
	// who they are: a few traits drawn from the seed, kept consistent with each other
	bool skirt = hash(ph * 2.3) < 0.22;
	bool long_hair = skirt ? hash(ph * 4.1) < 0.8 : hash(ph * 4.1) < 0.2;
	bool coat = !skirt && hash(ph * 6.7) < 0.2;
	bool bag = hash(ph * 8.9) < 0.28;
	bool pack = !bag && hash(ph * 9.7) < 0.16;
	bool umbrella = wet > 0.35 && hash(ph * 12.1) < 0.75;
	bool phone = !umbrella && hash(ph * 13.3) < (standing ? 0.35 : 0.18);
	bottoms = hash(ph * 11.3);
	// glTF stores V flipped (1 - v): Blender's part code comes back as 1 - UV.y
	float part = 1.0 - UV.y;
	float side = UV.x;
	bool hide = (part > 2.5 && part < 3.5 && !bag) || (part > 3.5 && part < 4.5 && !phone)
		|| (part > 4.5 && part < 5.5 && !umbrella) || (part > 5.5 && part < 6.5 && !long_hair)
		|| (part > 6.5 && part < 7.5 && !skirt) || (part > 7.5 && part < 8.5 && !pack)
		|| (part > 8.5 && part < 9.5 && !coat) || (part > 9.5 && long_hair);
	// the walk: legs and arms swing about hip and shoulder; standing people shift a little
	float pace = 6.6 + 1.4 * hash(ph * 1.9);
	float swing = standing ? 0.0 : sin(TIME * pace + ph * 6.2831);
	float idle = standing ? sin(TIME * 0.9 + ph * 40.0) : 0.0;
	float ang = 0.0;
	float pivot = 0.0;
	if (part > 0.5 && part < 1.5) { ang = 0.42 * swing * side; pivot = 0.92; }
	else if (part > 1.5 && part < 2.5) {
		ang = -0.3 * swing * side + 0.06 * idle * side;
		pivot = 1.42;
		// the right arm (+x) holds the phone up to read it, or the umbrella over the head
		if (side > 0.0 && phone) ang = 0.9;
		if (side > 0.0 && umbrella) ang = 0.55;
	}
	if (ang != 0.0) {
		float y = VERTEX.y - pivot;
		float z = VERTEX.z;
		// the model faces -z: a positive angle lifts the arm forward
		VERTEX.y = pivot + y * cos(ang) - z * sin(ang);
		VERTEX.z = y * sin(ang) + z * cos(ang);
	}
	if (hide) VERTEX = vec3(0.0, 1.1, 0.0);
	// a little bob in the stride; people are not all one height or one build
	float hscale = 0.9 + 0.16 * hash(ph * 3.7);
	float wscale = 0.9 + 0.2 * hash(ph * 5.3);
	VERTEX *= vec3(wscale, 1.0, wscale) * hscale;
	VERTEX.y += standing ? 0.0 : abs(swing) * 0.03;
}

void fragment() {
	float k = vc.a;
	vec3 c = vc.rgb;
	float rough = 0.85;
	if (k > 0.875) {
		c = top_col;
	} else if (k > 0.625) {
		// trousers, skirts: denim, black, charcoal, khaki, navy, a few brighter
		float r = bottoms;
		c = r < 0.3 ? srgb(vec3(0.27, 0.35, 0.5)) : (r < 0.52 ? srgb(vec3(0.08)) : (r < 0.68 ? srgb(vec3(0.3, 0.3, 0.32))
			: (r < 0.8 ? srgb(vec3(0.66, 0.6, 0.45)) : (r < 0.92 ? srgb(vec3(0.12, 0.15, 0.27)) : srgb(vec3(0.55, 0.2, 0.22))))));
	} else if (k > 0.375) {
		// skin: six tones across the range
		float r = hash(seed * 5.1);
		vec3 t = r < 0.17 ? vec3(0.96, 0.8, 0.69) : (r < 0.34 ? vec3(0.9, 0.72, 0.6) : (r < 0.5 ? vec3(0.78, 0.58, 0.44)
			: (r < 0.67 ? vec3(0.63, 0.45, 0.32) : (r < 0.84 ? vec3(0.45, 0.31, 0.22) : vec3(0.3, 0.2, 0.15)))));
		c = srgb(t);
		rough = 0.6;
	} else if (k > 0.125) {
		// hair: black, dark brown, brown, blond, grey, auburn
		float r = hash(seed * 7.7);
		vec3 h = r < 0.3 ? vec3(0.05, 0.04, 0.04) : (r < 0.55 ? vec3(0.17, 0.11, 0.07) : (r < 0.72 ? vec3(0.33, 0.22, 0.13)
			: (r < 0.84 ? vec3(0.72, 0.6, 0.38) : (r < 0.94 ? vec3(0.6, 0.6, 0.6) : vec3(0.45, 0.18, 0.08)))));
		c = srgb(h);
		rough = 0.55;
	}
	ALBEDO = c;
	ROUGHNESS = rough;
}
