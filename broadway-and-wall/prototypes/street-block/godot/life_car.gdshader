// Cars (traffic.gd): one material for every model. The mesh's vertex colour says what
// each part is (blender/life_kit.py): alpha 1 paint, 0.75 glass, 0.5 headlamp, 0.25 tail lamp,
// 0 matte. INSTANCE_CUSTOM.rgb = this car's paint, .a = 1 while it is braking.
shader_type spatial;
render_mode cull_back;

varying vec4 vc;
varying vec4 ic;

// a cyclist's legs (blender/life_kit.py bike: UV part 1, side UV.x; glTF keeps V as 1 - v)
// swing about the hip over the crank, the two legs half a turn apart
vec3 pedal(vec3 v, vec2 uv, float t) {
	if (abs(uv.y) < 0.5 && uv.x != 0.0) {
		float ang = 0.5 * sin(t * 7.0 + (uv.x > 0.0 ? 0.0 : 3.14159));
		float y = v.y - 0.92;
		float z = v.z - 0.16;
		v.y = 0.92 + y * cos(ang) - z * sin(ang);
		v.z = 0.16 + y * sin(ang) + z * cos(ang);
	}
	return v;
}

void vertex() {
	vc = COLOR;
	VERTEX = pedal(VERTEX, UV, TIME);
	ic = INSTANCE_CUSTOM;
}

void fragment() {
	float k = vc.a;
	vec3 base = vc.rgb;
	float rough = 0.8;
	float metal = 0.0;
	vec3 em = vec3(0.0);
	if (k > 0.875) {
		base = ic.rgb;
		// car paint: a metallic base under a clear coat
		rough = 0.32;
		metal = 0.45;
		CLEARCOAT = 1.0;
		CLEARCOAT_ROUGHNESS = 0.06;
	} else if (k > 0.625) {
		base = vec3(0.015, 0.02, 0.025);
		rough = 0.03;
		metal = 0.85;
	} else if (k > 0.375) {
		rough = 0.15;
		em = vc.rgb * 0.15;
	} else if (k > 0.125) {
		em = vec3(1.0, 0.04, 0.02) * (ic.a * 2.0);
	}
	ALBEDO = base;
	ROUGHNESS = rough;
	METALLIC = metal;
	EMISSION = em;
}
