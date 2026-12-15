// People (people.gd): the walk is done here. The mesh (blender/life_kit.py "person") marks
// its parts by vertex colour alpha (1 top, 0.75 trousers, 0.5 skin, 0 hair and shoes) and its
// limbs by UV (x = side -1/+1, y = 1 leg, 2 arm). INSTANCE_CUSTOM.rgb = the top's colour,
// .a = the walk's phase (0..1), plus 2 for someone standing still.
shader_type spatial;
render_mode cull_back;

varying vec4 vc;
varying vec3 top_col;
varying float seed;

float hash(float p) { return fract(sin(p * 127.1) * 43758.5453); }

void vertex() {
	vc = COLOR;
	top_col = INSTANCE_CUSTOM.rgb;
	float a = INSTANCE_CUSTOM.a;
	bool standing = a >= 2.0;
	float ph = fract(a);
	seed = ph;
	float side = UV.x;
	float limb = UV.y;
	float swing = standing ? 0.0 : sin(TIME * 7.2 + ph * 6.2831);
	float ang = 0.0;
	float pivot = 0.0;
	if (limb > 0.5 && limb < 1.5) { ang = 0.42 * swing * side; pivot = 0.92; }
	else if (limb > 1.5) { ang = -0.32 * swing * side; pivot = 1.42; }
	if (ang != 0.0) {
		float y = VERTEX.y - pivot;
		float z = VERTEX.z;
		VERTEX.y = pivot + y * cos(ang) - z * sin(ang);
		VERTEX.z = y * sin(ang) + z * cos(ang);
	}
	// a little bob in the stride, and people are not all one height
	float hscale = 0.92 + 0.14 * hash(ph * 3.7);
	VERTEX *= hscale;
	VERTEX.y += standing ? 0.0 : abs(swing) * 0.03;
}

void fragment() {
	float k = vc.a;
	vec3 c = vc.rgb;
	if (k > 0.875) {
		c = top_col;
	} else if (k > 0.625) {
		// trousers / skirts: denim, black, grey, khaki
		float r = hash(seed * 11.3);
		c = r < 0.35 ? vec3(0.1, 0.14, 0.24) : (r < 0.6 ? vec3(0.04) : (r < 0.8 ? vec3(0.25, 0.25, 0.27) : vec3(0.42, 0.36, 0.24)));
	} else if (k > 0.375) {
		float r = hash(seed * 5.1);
		c = mix(vec3(0.22, 0.13, 0.08), vec3(0.85, 0.66, 0.52), r);
	}
	ALBEDO = c;
	ROUGHNESS = 0.85;
}
